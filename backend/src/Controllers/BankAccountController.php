<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Helpers\UuidHelper;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use App\Services\AuditLogger;
use PDO;

class BankAccountController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        AuthMiddleware::authenticate();
        $showAll = !empty($_GET['all']);
        $where = $showAll ? '' : 'WHERE is_active = 1';
        $stmt = $this->pdo->query("SELECT * FROM bank_accounts {$where} ORDER BY is_default_cash DESC, id ASC");
        Response::json($stmt->fetchAll());
    }

    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'settings.manage');
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $accountName = trim((string) ($body['account_name'] ?? ''));
        $bankName = trim((string) ($body['bank_name'] ?? ''));
        $accountNumber = trim((string) ($body['account_number'] ?? ''));
        $openingBalance = isset($body['opening_balance']) && $body['opening_balance'] !== '' ? (float) $body['opening_balance'] : 0.0;

        if ($accountName === '' || $bankName === '') {
            Response::error('account_name and bank_name are required', 422);
        }
        if ($openingBalance < 0) {
            Response::error('opening_balance cannot be negative', 422);
        }

        $dup = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE LOWER(account_name) = LOWER(:name)');
        $dup->execute(['name' => $accountName]);
        if ($dup->fetchColumn()) {
            Response::error('Bank account with this name already exists', 422);
        }
        if ($accountNumber !== '') {
            $dupNum = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE LOWER(account_number) = LOWER(:num)');
            $dupNum->execute(['num' => $accountNumber]);
            if ($dupNum->fetchColumn()) {
                Response::error('Bank account with this account number already exists', 422);
            }
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $stmt = $this->pdo->prepare(
            'INSERT INTO bank_accounts (uuid, account_name, bank_name, account_number, opening_balance, balance, is_default_cash, is_active)
             VALUES (:uuid, :account_name, :bank_name, :account_number, :opening_balance, :balance, 0, 1)'
        );
        $stmt->execute([
            'uuid' => $uuid,
            'account_name' => $accountName,
            'bank_name' => $bankName,
            'account_number' => $accountNumber !== '' ? $accountNumber : null,
            'opening_balance' => $openingBalance,
            'balance' => $openingBalance,
        ]);
        $id = (int) $this->pdo->lastInsertId();
        AuditLogger::log($this->pdo, $claims, 'create', 'bank_accounts', $id, ['account_name' => $accountName]);

        $row = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $row->execute(['id' => $id]);
        Response::json($row->fetch(), 201);
    }

    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'settings.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid bank account ID', 422);
        }
        $accId = (int) $id;

        $stmt = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $stmt->execute(['id' => $accId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Response::error('Bank account not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $accountName = array_key_exists('account_name', $body) ? trim((string) $body['account_name']) : $existing['account_name'];
        $bankName = array_key_exists('bank_name', $body) ? trim((string) $body['bank_name']) : $existing['bank_name'];
        if ($accountName === '' || $bankName === '') {
            Response::error('account_name and bank_name cannot be empty', 422);
        }

        $dup = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE LOWER(account_name) = LOWER(:name) AND id != :id');
        $dup->execute(['name' => $accountName, 'id' => $accId]);
        if ($dup->fetchColumn()) {
            Response::error('Bank account with this name already exists', 422);
        }

        $accountNumber = array_key_exists('account_number', $body)
            ? (trim((string) $body['account_number']) ?: null)
            : $existing['account_number'];
        if ($accountNumber !== null) {
            $dupNum = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE LOWER(account_number) = LOWER(:num) AND id != :id');
            $dupNum->execute(['num' => $accountNumber, 'id' => $accId]);
            if ($dupNum->fetchColumn()) {
                Response::error('Bank account with this account number already exists', 422);
            }
        }
        $isActive = array_key_exists('is_active', $body)
            ? ((int) $body['is_active'] ? 1 : 0)
            : (int) $existing['is_active'];

        if ((int) $existing['is_default_cash'] === 1 && $isActive === 0) {
            Response::error('Cannot deactivate default Office Cash account', 422);
        }

        $openingBalance = array_key_exists('opening_balance', $body)
            ? (float) $body['opening_balance']
            : (float) $existing['opening_balance'];
        if ($openingBalance < 0) {
            Response::error('opening_balance cannot be negative', 422);
        }
        $openingDelta = $openingBalance - (float) $existing['opening_balance'];
        $balance = array_key_exists('balance', $body)
            ? (float) $body['balance']
            : ((float) $existing['balance'] + $openingDelta);

        $this->pdo->prepare(
            'UPDATE bank_accounts SET account_name = :account_name, bank_name = :bank_name, account_number = :account_number,
             opening_balance = :opening_balance, balance = :balance, is_active = :is_active WHERE id = :id'
        )->execute([
            'account_name' => $accountName,
            'bank_name' => $bankName,
            'account_number' => $accountNumber,
            'opening_balance' => $openingBalance,
            'balance' => round($balance, 2),
            'is_active' => $isActive,
            'id' => $accId,
        ]);

        AuditLogger::log($this->pdo, $claims, 'update', 'bank_accounts', $accId, ['account_name' => $accountName, 'is_active' => $isActive]);
        $row = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $row->execute(['id' => $accId]);
        Response::json($row->fetch());
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'settings.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid bank account ID', 422);
        }
        $accId = (int) $id;

        $stmt = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $stmt->execute(['id' => $accId]);
        $existing = $stmt->fetch();
        if (!$existing) {
            Response::error('Bank account not found', 404);
        }
        if ((int) $existing['is_default_cash'] === 1) {
            Response::error('Cannot delete default Office Cash account', 422);
        }

        try {
            $expCols = $this->pdo->query('DESCRIBE expenses')->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (in_array('bank_account_id', $expCols, true)) {
                $refStmt = $this->pdo->prepare('SELECT COUNT(*) FROM expenses WHERE bank_account_id = :id');
                $refStmt->execute(['id' => $accId]);
                if ((int) $refStmt->fetchColumn() > 0) {
                    Response::error('Cannot delete bank account because expense records reference it. Deactivate it instead.', 422);
                }
            }
        } catch (\Throwable) {}

        $this->pdo->prepare('DELETE FROM bank_accounts WHERE id = :id')->execute(['id' => $accId]);
        AuditLogger::log($this->pdo, $claims, 'delete', 'bank_accounts', $accId, ['account_name' => $existing['account_name']]);
        Response::json(['ok' => true]);
    }

    public function adjust(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        if (
            !PermissionMiddleware::has($claims, 'settings.manage')
            && !PermissionMiddleware::has($claims, 'expenses.manage')
            && !PermissionMiddleware::has($claims, 'orders.manage_status')
        ) {
            Response::error('Forbidden — insufficient permissions to adjust bank balance', 403);
        }
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid bank account ID', 422);
        }
        $accId = (int) $id;
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $delta = (float) ($body['delta'] ?? 0);
        if ($delta === 0.0) {
            Response::error('Non-zero delta is required', 422);
        }

        $stmt = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $stmt->execute(['id' => $accId]);
        if (!$stmt->fetch()) {
            Response::error('Bank account not found', 404);
        }

        $this->pdo->prepare('UPDATE bank_accounts SET balance = ROUND(balance + :delta, 2) WHERE id = :id')
            ->execute(['delta' => $delta, 'id' => $accId]);

        $row = $this->pdo->prepare('SELECT * FROM bank_accounts WHERE id = :id');
        $row->execute(['id' => $accId]);
        Response::json($row->fetch());
    }
}
