<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\PermissionDeniedException;
use App\Helpers\Response;
use App\Helpers\UuidHelper;
use App\Helpers\ValidationException;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use App\Services\AuditLogger;
use PDO;

/**
 * Shared implementation for Expenses and Income — identical shape
 * (category, amount, payment method, date, notes), so one controller
 * parameterised by table name avoids duplicating the same CRUD twice.
 */
class LedgerEntryController
{
    /** @var array<string, array{table: string, date_col: string, category_table: string}> */
    private const KINDS = [
        'expenses' => ['table' => 'expenses', 'date_col' => 'expense_date', 'category_table' => 'expense_categories'],
        'income' => ['table' => 'income', 'date_col' => 'income_date', 'category_table' => 'income_categories'],
    ];

    public function __construct(private PDO $pdo)
    {
    }

    public function index(string $kind): void
    {
        AuthMiddleware::authenticate();
        $k = self::KINDS[$kind];
        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['from'])) {
            $where .= " AND e.{$k['date_col']} >= :from";
            $params['from'] = $_GET['from'];
        }
        if (!empty($_GET['to'])) {
            $where .= " AND e.{$k['date_col']} <= :to";
            $params['to'] = $_GET['to'];
        }
        $stmt = $this->pdo->prepare(
            "SELECT e.*, c.name AS category_name FROM {$k['table']} e
             LEFT JOIN {$k['category_table']} c ON c.id = e.category_id
             {$where} ORDER BY e.{$k['date_col']} DESC, e.id DESC LIMIT 1000"
        );
        $stmt->execute($params);
        Response::json($stmt->fetchAll());
    }

    private function permissionFor(string $kind): string
    {
        return $kind === 'expenses' ? 'expenses.manage' : 'income.manage';
    }

    public function store(string $kind): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            [$result, $status] = $this->createFromSync($kind, $body, $claims);
            Response::json($result, $status);
        } catch (PermissionDeniedException $e) {
            Response::error($e->getMessage(), 403);
        } catch (ValidationException $e) {
            Response::error($e->getMessage(), 422);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 500);
        }
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function createFromSync(string $kind, array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, $this->permissionFor($kind));
        $k = self::KINDS[$kind];
        $amount = (float) ($body['amount'] ?? 0);
        if ($amount <= 0) {
            throw new ValidationException('Amount must be greater than zero');
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare("SELECT id FROM {$k['table']} WHERE uuid = :uuid");
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [['id' => $row['id'], 'uuid' => $uuid], 200];
        }

        $dateCol = $k['date_col'];
        $categoryId = !empty($body['category_id']) && ctype_digit((string) $body['category_id'])
            ? (int) $body['category_id']
            : null;
        $bankAccountId = ($kind === 'expenses' && !empty($body['bank_account_id']) && ctype_digit((string) $body['bank_account_id']))
            ? (int) $body['bank_account_id']
            : null;

        $this->pdo->beginTransaction();
        try {
            if ($kind === 'expenses' && $this->hasExpenseBankColumn()) {
                $stmt = $this->pdo->prepare(
                    "INSERT INTO {$k['table']} (uuid, category_id, amount, payment_method_id, bank_account_id, notes, {$dateCol}, user_id)
                     VALUES (:uuid, :category_id, :amount, :payment_method_id, :bank_account_id, :notes, :date, :user_id)"
                );
                $stmt->execute([
                    'uuid' => $uuid,
                    'category_id' => $categoryId,
                    'amount' => $amount,
                    'payment_method_id' => $body['payment_method_id'] ?? null,
                    'bank_account_id' => $bankAccountId,
                    'notes' => $body['notes'] ?? null,
                    'date' => $body['date'] ?? date('Y-m-d'),
                    'user_id' => $claims['uid'],
                ]);
            } else {
                $stmt = $this->pdo->prepare(
                    "INSERT INTO {$k['table']} (uuid, category_id, amount, payment_method_id, notes, {$dateCol}, user_id)
                     VALUES (:uuid, :category_id, :amount, :payment_method_id, :notes, :date, :user_id)"
                );
                $stmt->execute([
                    'uuid' => $uuid,
                    'category_id' => $categoryId,
                    'amount' => $amount,
                    'payment_method_id' => $body['payment_method_id'] ?? null,
                    'notes' => $body['notes'] ?? null,
                    'date' => $body['date'] ?? date('Y-m-d'),
                    'user_id' => $claims['uid'],
                ]);
            }
            $newId = (int) $this->pdo->lastInsertId();

            if ($kind === 'expenses' && $bankAccountId !== null) {
                $this->adjustBankBalance($bankAccountId, -$amount);
            }

            AuditLogger::log($this->pdo, $claims, 'create', $k['table'], $newId, [
                'amount' => $amount,
                'category_id' => $categoryId,
                'bank_account_id' => $bankAccountId,
            ]);

            $this->pdo->commit();
            return [['id' => $newId, 'uuid' => $uuid], 201];
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function update(string $kind, string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, $this->permissionFor($kind));
        $k = self::KINDS[$kind];
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $amount = (float) ($body['amount'] ?? 0);
        if ($amount <= 0) {
            Response::error('Amount must be greater than zero', 422);
        }

        $oldStmt = $this->pdo->prepare("SELECT * FROM {$k['table']} WHERE id = :id");
        $oldStmt->execute(['id' => $id]);
        $existing = $oldStmt->fetch();
        if (!$existing) {
            Response::error('Record not found', 404);
        }

        $dateCol = $k['date_col'];
        $dateVal = $body['date'] ?? $body[$dateCol] ?? date('Y-m-d');
        $categoryId = !empty($body['category_id']) && ctype_digit((string) $body['category_id'])
            ? (int) $body['category_id']
            : null;
        $oldBankId = !empty($existing['bank_account_id']) ? (int) $existing['bank_account_id'] : null;
        $newBankId = array_key_exists('bank_account_id', $body)
            ? (!empty($body['bank_account_id']) && ctype_digit((string) $body['bank_account_id']) ? (int) $body['bank_account_id'] : null)
            : $oldBankId;

        $this->pdo->beginTransaction();
        try {
            if ($kind === 'expenses' && $this->hasExpenseBankColumn()) {
                $stmt = $this->pdo->prepare(
                    "UPDATE {$k['table']} SET
                        category_id = :category_id,
                        amount = :amount,
                        bank_account_id = :bank_account_id,
                        notes = :notes,
                        {$dateCol} = :date
                     WHERE id = :id"
                );
                $stmt->execute([
                    'category_id' => $categoryId,
                    'amount' => $amount,
                    'bank_account_id' => $newBankId,
                    'notes' => $body['notes'] ?? null,
                    'date' => $dateVal,
                    'id' => $id,
                ]);
                if ($oldBankId !== null) {
                    $this->adjustBankBalance($oldBankId, (float) $existing['amount']);
                }
                if ($newBankId !== null) {
                    $this->adjustBankBalance($newBankId, -$amount);
                }
            } else {
                $stmt = $this->pdo->prepare(
                    "UPDATE {$k['table']} SET
                        category_id = :category_id,
                        amount = :amount,
                        notes = :notes,
                        {$dateCol} = :date
                     WHERE id = :id"
                );
                $stmt->execute([
                    'category_id' => $categoryId,
                    'amount' => $amount,
                    'notes' => $body['notes'] ?? null,
                    'date' => $dateVal,
                    'id' => $id,
                ]);
            }
            AuditLogger::log($this->pdo, $claims, 'update', $k['table'], (int) $id, [
                'amount' => $amount,
                'category_id' => $categoryId,
                'bank_account_id' => $newBankId,
            ]);
            $this->pdo->commit();
            Response::json(['ok' => true]);
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            Response::error('Failed to update record: ' . $e->getMessage(), 500);
        }
    }

    public function destroy(string $kind, string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, $this->permissionFor($kind));
        $k = self::KINDS[$kind];

        $oldStmt = $this->pdo->prepare("SELECT * FROM {$k['table']} WHERE id = :id");
        $oldStmt->execute(['id' => $id]);
        $existing = $oldStmt->fetch();
        if (!$existing) {
            Response::error('Record not found', 404);
        }

        $this->pdo->beginTransaction();
        try {
            if ($kind === 'expenses' && !empty($existing['bank_account_id'])) {
                $this->adjustBankBalance((int) $existing['bank_account_id'], (float) $existing['amount']);
            }
            $this->pdo->prepare("DELETE FROM {$k['table']} WHERE id = :id")->execute(['id' => $id]);
            AuditLogger::log($this->pdo, $claims, 'delete', $k['table'], (int) $id, [
                'amount' => (float) $existing['amount'],
            ]);
            $this->pdo->commit();
            Response::json(['ok' => true]);
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            Response::error('Failed to delete record: ' . $e->getMessage(), 500);
        }
    }

    private function hasExpenseBankColumn(): bool
    {
        static $has = null;
        if ($has === null) {
            try {
                $cols = $this->pdo->query('DESCRIBE expenses')->fetchAll(PDO::FETCH_COLUMN) ?: [];
                $has = in_array('bank_account_id', $cols, true);
            } catch (\Throwable) {
                $has = false;
            }
        }
        return $has;
    }

    private function adjustBankBalance(int $bankAccountId, float $delta): void
    {
        $this->pdo->prepare('UPDATE bank_accounts SET balance = ROUND(balance + :delta, 2) WHERE id = :id')
            ->execute(['delta' => $delta, 'id' => $bankAccountId]);
    }
}
