<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\PermissionDeniedException;
use App\Helpers\Response;
use App\Helpers\UuidHelper;
use App\Helpers\ValidationException;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use PDO;

class CustomerController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        AuthMiddleware::authenticate();
        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['search'])) {
            $term = '%' . trim($_GET['search']) . '%';
            $where .= ' AND (name LIKE :s1 OR phone LIKE :s2 OR email LIKE :s3)';
            $params['s1'] = $term;
            $params['s2'] = $term;
            $params['s3'] = $term;
        }
        if (!empty($_GET['updated_since'])) {
            $where .= ' AND created_at > :updated_since';
            $params['updated_since'] = $_GET['updated_since'];
        }
        $stmt = $this->pdo->prepare("SELECT * FROM customers {$where} ORDER BY name ASC LIMIT 1000");
        $stmt->execute($params);
        Response::json($stmt->fetchAll());
    }

    public function show(string $id): void
    {
        AuthMiddleware::authenticate();
        $stmt = $this->pdo->prepare('SELECT * FROM customers WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $customer = $stmt->fetch();
        if (!$customer) {
            Response::error('Customer not found', 404);
        }
        Response::json($customer);
    }

    /** Idempotent by uuid — safe to replay from the offline outbox. */
    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            [$customer, $status] = $this->createFromSync($body, $claims);
            Response::json($customer, $status);
        } catch (PermissionDeniedException $e) {
            Response::error($e->getMessage(), 403);
        } catch (ValidationException $e) {
            Response::error($e->getMessage(), 422);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 500);
        }
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function createFromSync(array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, 'customers.manage');
        $name = trim((string) ($body['name'] ?? ''));
        if ($name === '') {
            throw new ValidationException('Customer name is required');
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare('SELECT * FROM customers WHERE uuid = :uuid');
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [$row, 200];
        }

        $phone = isset($body['phone']) && trim((string) $body['phone']) !== '' ? trim((string) $body['phone']) : null;
        $email = isset($body['email']) && trim((string) $body['email']) !== '' ? trim((string) $body['email']) : null;
        $address = isset($body['address']) && trim((string) $body['address']) !== '' ? trim((string) $body['address']) : null;
        $gstin = isset($body['gstin']) && trim((string) $body['gstin']) !== '' ? trim((string) $body['gstin']) : null;

        if ($email !== null && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new ValidationException('Invalid email address');
        }

        $openingBalance = (float) ($body['opening_balance'] ?? 0);
        $creditLimit = (float) ($body['credit_limit'] ?? 0);
        if ($openingBalance < 0) {
            throw new ValidationException('Opening balance cannot be negative');
        }
        if ($creditLimit < 0) {
            throw new ValidationException('Credit limit cannot be negative');
        }

        if ($phone !== null) {
            $dup = $this->pdo->prepare('SELECT id FROM customers WHERE phone = :phone LIMIT 1');
            $dup->execute(['phone' => $phone]);
            if ($dup->fetchColumn()) {
                throw new ValidationException('A customer with this phone number already exists');
            }
        }

        $initialBalance = (float) ($body['balance'] ?? $openingBalance);

        $stmt = $this->pdo->prepare(
            'INSERT INTO customers (uuid, name, phone, email, address, gstin, opening_balance, credit_limit, balance)
             VALUES (:uuid, :name, :phone, :email, :address, :gstin, :opening_balance, :credit_limit, :balance)'
        );
        $stmt->execute([
            'uuid' => $uuid,
            'name' => $name,
            'phone' => $phone,
            'email' => $email,
            'address' => $address,
            'gstin' => $gstin,
            'opening_balance' => $openingBalance,
            'credit_limit' => $creditLimit,
            'balance' => $initialBalance,
        ]);
        $id = (int) $this->pdo->lastInsertId();

        $fetch = $this->pdo->prepare('SELECT * FROM customers WHERE id = :id');
        $fetch->execute(['id' => $id]);
        return [$fetch->fetch(), 201];
    }

    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'customers.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid customer ID', 422);
        }
        $custId = (int) $id;

        $existingStmt = $this->pdo->prepare('SELECT * FROM customers WHERE id = :id');
        $existingStmt->execute(['id' => $custId]);
        $existing = $existingStmt->fetch();
        if (!$existing) {
            Response::error('Customer not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $name = array_key_exists('name', $body) ? trim((string) $body['name']) : $existing['name'];
        if ($name === '') {
            Response::error('Customer name is required', 422);
        }

        $phone = array_key_exists('phone', $body)
            ? (trim((string) ($body['phone'] ?? '')) !== '' ? trim((string) $body['phone']) : null)
            : $existing['phone'];
        $email = array_key_exists('email', $body)
            ? (trim((string) ($body['email'] ?? '')) !== '' ? trim((string) $body['email']) : null)
            : $existing['email'];
        $address = array_key_exists('address', $body)
            ? (trim((string) ($body['address'] ?? '')) !== '' ? trim((string) $body['address']) : null)
            : $existing['address'];
        $gstin = array_key_exists('gstin', $body)
            ? (trim((string) ($body['gstin'] ?? '')) !== '' ? trim((string) $body['gstin']) : null)
            : $existing['gstin'];

        if ($email !== null && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            Response::error('Invalid email address', 422);
        }

        if ($phone !== null) {
            $dup = $this->pdo->prepare('SELECT id FROM customers WHERE phone = :phone AND id != :id LIMIT 1');
            $dup->execute(['phone' => $phone, 'id' => $custId]);
            if ($dup->fetchColumn()) {
                Response::error('A customer with this phone number already exists', 422);
            }
        }

        $creditLimit = array_key_exists('credit_limit', $body)
            ? (float) $body['credit_limit']
            : (float) $existing['credit_limit'];
        $openingBalance = array_key_exists('opening_balance', $body)
            ? (float) $body['opening_balance']
            : (float) $existing['opening_balance'];

        if ($openingBalance < 0) {
            Response::error('Opening balance cannot be negative', 422);
        }
        if ($creditLimit < 0) {
            Response::error('Credit limit cannot be negative', 422);
        }

        $openingDelta = $openingBalance - (float) $existing['opening_balance'];
        $balance = array_key_exists('balance', $body)
            ? (float) $body['balance']
            : max(0.0, (float) $existing['balance'] + $openingDelta);

        $stmt = $this->pdo->prepare(
            'UPDATE customers SET name = :name, phone = :phone, email = :email,
             address = :address, gstin = :gstin, credit_limit = :credit_limit,
             opening_balance = :opening_balance, balance = :balance
             WHERE id = :id'
        );
        $stmt->execute([
            'name' => $name,
            'phone' => $phone,
            'email' => $email,
            'address' => $address,
            'gstin' => $gstin,
            'credit_limit' => $creditLimit,
            'opening_balance' => $openingBalance,
            'balance' => round($balance, 2),
            'id' => $custId,
        ]);

        $fetch = $this->pdo->prepare('SELECT * FROM customers WHERE id = :id');
        $fetch->execute(['id' => $custId]);
        Response::json($fetch->fetch());
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'customers.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid customer ID', 422);
        }
        $custId = (int) $id;

        $existing = $this->pdo->prepare('SELECT id FROM customers WHERE id = :id');
        $existing->execute(['id' => $custId]);
        if (!$existing->fetchColumn()) {
            Response::error('Customer not found', 404);
        }

        $checks = [
            'SELECT COUNT(*) FROM invoices WHERE customer_id = :id',
            'SELECT COUNT(*) FROM customer_payments WHERE customer_id = :id',
            'SELECT COUNT(*) FROM orders WHERE customer_id = :id',
        ];
        foreach ($checks as $sql) {
            try {
                $chk = $this->pdo->prepare($sql);
                $chk->execute(['id' => $custId]);
                if ((int) $chk->fetchColumn() > 0) {
                    Response::error('Cannot delete customer because linked invoices, payments, or orders exist.', 422);
                }
            } catch (\Throwable) {}
        }

        $this->pdo->prepare('DELETE FROM customers WHERE id = :id')->execute(['id' => $custId]);
        Response::json(['ok' => true]);
    }

    /** Idempotent by uuid — safe to replay from the offline outbox. */
    public function recordPayment(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            [$result, $status] = $this->recordPaymentFromSync($id, $body, $claims);
            Response::json($result, $status);
        } catch (PermissionDeniedException $e) {
            Response::error($e->getMessage(), 403);
        } catch (ValidationException $e) {
            Response::error($e->getMessage(), 422);
        } catch (\RuntimeException $e) {
            $status = stripos($e->getMessage(), 'not found') !== false ? 404 : 422;
            Response::error($e->getMessage(), $status);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 500);
        }
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function recordPaymentFromSync(string $id, array $body, array $claims): array
    {
        $paymentType = ($body['payment_type'] ?? 'collection') === 'advance' ? 'advance' : 'collection';
        if ($paymentType === 'advance') {
            if (!PermissionMiddleware::has($claims, 'customers.manage') && !PermissionMiddleware::has($claims, 'pos.access')) {
                throw new PermissionDeniedException('Insufficient permissions to record advance payment');
            }
        } else {
            PermissionMiddleware::requireOrThrow($claims, 'customers.manage');
        }

        $this->ensureCustomerPaymentColumns();

        $amount = (float) ($body['amount'] ?? 0);
        if ($amount <= 0) {
            throw new ValidationException('Amount must be positive');
        }

        $pmId = !empty($body['payment_method_id'])
            ? (int) $body['payment_method_id']
            : $this->resolvePaymentMethodId((string) ($body['payment_method'] ?? 'cash'));
        $pmCode = $this->resolvePaymentMethodCode($pmId);
        $bankAccountId = !empty($body['bank_account_id']) ? (int) $body['bank_account_id'] : null;

        if ($paymentType === 'advance' && in_array($pmCode, ['upi', 'bank_transfer'], true)) {
            $hasBank = (int) $this->pdo->query('SELECT COUNT(*) FROM bank_accounts WHERE is_active = 1 AND is_default_cash = 0')->fetchColumn();
            if ($hasBank > 0) {
                if (!$bankAccountId) {
                    throw new ValidationException('Please select a receiving bank account for advance payment');
                }
                $chk = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE id = :id AND is_active = 1');
                $chk->execute(['id' => $bankAccountId]);
                if (!$chk->fetchColumn()) {
                    throw new ValidationException('Selected receiving bank account is invalid or inactive');
                }
            }
        }

        $cpayUuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare('SELECT id FROM customer_payments WHERE uuid = :uuid');
        $existing->execute(['uuid' => $cpayUuid]);
        if ($row = $existing->fetch()) {
            return [['ok' => true, 'payment_id' => (int) $row['id'], 'uuid' => $cpayUuid, 'duplicate' => true], 200];
        }

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT balance FROM customers WHERE id = :id FOR UPDATE');
            $stmt->execute(['id' => $id]);
            $c = $stmt->fetch();
            if (!$c) {
                throw new \RuntimeException('Customer not found');
            }

            if ($paymentType === 'advance') {
                $this->pdo->prepare(
                    'INSERT INTO customer_payments (uuid, customer_id, invoice_id, payment_method_id, bank_account_id, payment_type, amount, reference_no, notes)
                     VALUES (:uuid, :cid, NULL, :pm, :bank_id, \'advance\', :amount, :ref, :notes)'
                )->execute([
                    'uuid' => $cpayUuid,
                    'cid' => $id,
                    'pm' => $pmId,
                    'bank_id' => $bankAccountId,
                    'amount' => $amount,
                    'ref' => $body['reference_no'] ?? null,
                    'notes' => $body['notes'] ?? 'Advance Payment',
                ]);
                $paymentId = (int) $this->pdo->lastInsertId();
                $this->adjustBankBalance($bankAccountId, $amount, $pmCode);
                $this->pdo->commit();
                return [[
                    'ok' => true,
                    'payment_id' => $paymentId,
                    'uuid' => $cpayUuid,
                    'payment_type' => 'advance',
                    'amount' => $amount,
                    'payment_method_id' => $pmId,
                    'payment_method' => $pmCode,
                    'bank_account_id' => $bankAccountId,
                ], 201];
            }

            $currentBalance = (float) $c['balance'];
            $invoiceId = !empty($body['invoice_id']) ? (int) $body['invoice_id'] : null;

            // If an invoice is specified, update that invoice's balance as well
            if ($invoiceId) {
                $invStmt = $this->pdo->prepare('SELECT balance_amount, paid_amount FROM invoices WHERE id = :inv_id AND customer_id = :cid FOR UPDATE');
                $invStmt->execute(['inv_id' => $invoiceId, 'cid' => $id]);
                $inv = $invStmt->fetch();
                if ($inv) {
                    $invBalance = (float) $inv['balance_amount'];
                    $invPaid = (float) $inv['paid_amount'];
                    $reduceInv = min($amount, $invBalance);
                    $newInvBalance = max(0.0, $invBalance - $reduceInv);
                    $newInvPaid = $invPaid + $reduceInv;
                    $this->pdo->prepare('UPDATE invoices SET balance_amount = :bal, paid_amount = :paid WHERE id = :inv_id')
                        ->execute(['bal' => $newInvBalance, 'paid' => $newInvPaid, 'inv_id' => $invoiceId]);
                }
            } else {
                // FIFO settlement across open credit invoices of this customer
                $openInvoicesStmt = $this->pdo->prepare('SELECT id, balance_amount, paid_amount FROM invoices WHERE customer_id = :cid AND balance_amount > 0 AND status = "completed" ORDER BY id ASC FOR UPDATE');
                $openInvoicesStmt->execute(['cid' => $id]);
                $openInvoices = $openInvoicesStmt->fetchAll();
                $remainingSettlement = $amount;
                foreach ($openInvoices as $oInv) {
                    if ($remainingSettlement <= 0) break;
                    $oBal = (float) $oInv['balance_amount'];
                    $oPaid = (float) $oInv['paid_amount'];
                    $alloc = min($remainingSettlement, $oBal);
                    $newOBal = max(0.0, $oBal - $alloc);
                    $newOPaid = $oPaid + $alloc;
                    $this->pdo->prepare('UPDATE invoices SET balance_amount = :bal, paid_amount = :paid WHERE id = :inv_id')
                        ->execute(['bal' => $newOBal, 'paid' => $newOPaid, 'inv_id' => $oInv['id']]);
                    $remainingSettlement -= $alloc;
                }
            }

            // Customer balance adjustment:
            // e.g. Customer owed 2500, paid 200 => balance becomes 2300.
            // If customer owed 2500, paid 2700 => balance becomes 0, and extra 200 is credited to Other Income!
            $extraIncome = 0.0;
            if ($amount > $currentBalance && $currentBalance > 0) {
                $extraIncome = $amount - $currentBalance;
                $this->pdo->prepare('UPDATE customers SET balance = 0 WHERE id = :id')
                    ->execute(['id' => $id]);
            } else if ($currentBalance <= 0) {
                // If customer had zero debt and paid extra, the entire amount goes to Income
                $extraIncome = $amount;
            } else {
                $this->pdo->prepare('UPDATE customers SET balance = balance - :amount WHERE id = :id')
                    ->execute(['amount' => $amount, 'id' => $id]);
            }

            $this->pdo->prepare(
                'INSERT INTO customer_payments (uuid, customer_id, invoice_id, payment_method_id, bank_account_id, payment_type, amount, notes)
                 VALUES (:uuid, :cid, :inv_id, :pm, :bank_id, \'collection\', :amount, :notes)'
            )->execute([
                'uuid' => $cpayUuid,
                'cid' => $id,
                'inv_id' => $invoiceId,
                'pm' => $pmId,
                'bank_id' => $bankAccountId,
                'amount' => $amount,
                'notes' => $body['notes'] ?? 'Manual customer credit collection',
            ]);
            $paymentId = (int) $this->pdo->lastInsertId();
            $this->adjustBankBalance($bankAccountId, $amount, $pmCode);

            // If extra amount was paid above outstanding debt, record directly in income table for profit & reporting!
            if ($extraIncome > 0) {
                $incCatStmt = $this->pdo->query("SELECT id FROM income_categories WHERE name LIKE '%Other%' OR name LIKE '%Credit%' LIMIT 1");
                $incCatId = $incCatStmt ? $incCatStmt->fetchColumn() : null;
                if (!$incCatId) {
                    $this->pdo->exec("INSERT INTO income_categories (name) VALUES ('Customer Extra / Tip Income')");
                    $incCatId = (int) $this->pdo->lastInsertId();
                }

                $this->pdo->prepare(
                    'INSERT INTO income (uuid, category_id, amount, payment_method_id, notes, income_date, user_id)
                     VALUES (:uuid, :cat_id, :amount, :pm, :notes, :income_date, :uid)'
                )->execute([
                    'uuid' => UuidHelper::v4(),
                    'cat_id' => $incCatId,
                    'amount' => $extraIncome,
                    'pm' => $body['payment_method_id'] ?? 1,
                    'notes' => 'Customer Extra Credit Payment (Customer ID #' . $id . ')',
                    'income_date' => date('Y-m-d'),
                    'uid' => $claims['uid'],
                ]);
            }

            $this->pdo->commit();
            return [[
                'ok' => true,
                'payment_id' => $paymentId,
                'uuid' => $cpayUuid,
                'extra_income_credited' => $extraIncome,
            ], 201];
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /** Returns all customer credit collections with customer name, payment method and invoice info. */
    public function paymentsList(): void
    {
        AuthMiddleware::authenticate();
        $this->ensureCustomerPaymentColumns();
        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['customer_id'])) {
            $where .= ' AND cp.customer_id = :cid';
            $params['cid'] = (int) $_GET['customer_id'];
        }
        if (!empty($_GET['payment_type'])) {
            $where .= ' AND cp.payment_type = :ptype';
            $params['ptype'] = $_GET['payment_type'];
        }
        if (!empty($_GET['unapplied'])) {
            $where .= ' AND cp.invoice_id IS NULL';
        }
        if (!empty($_GET['from'])) {
            $where .= ' AND cp.created_at >= :from';
            $params['from'] = $_GET['from'] . ' 00:00:00';
        }
        if (!empty($_GET['to'])) {
            $where .= ' AND cp.created_at <= :to';
            $params['to'] = $_GET['to'] . ' 23:59:59';
        }

        $stmt = $this->pdo->prepare(
            "SELECT cp.*, c.name AS customer_name, c.phone AS customer_phone,
                    pm.name AS payment_method_name, pm.code AS payment_method_code,
                    ba.account_name, ba.bank_name, ba.account_number,
                    i.invoice_no
             FROM customer_payments cp
             JOIN customers c ON c.id = cp.customer_id
             LEFT JOIN payment_methods pm ON pm.id = cp.payment_method_id
             LEFT JOIN bank_accounts ba ON ba.id = cp.bank_account_id
             LEFT JOIN invoices i ON i.id = cp.invoice_id
             {$where}
             ORDER BY cp.created_at DESC, cp.id DESC
             LIMIT 500"
        );
        $stmt->execute($params);
        Response::json($stmt->fetchAll());
    }

    private function ensureCustomerPaymentColumns(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $cpCols = $this->pdo->query('DESCRIBE customer_payments')->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!in_array('bank_account_id', $cpCols, true)) {
                $this->pdo->exec('ALTER TABLE customer_payments ADD COLUMN bank_account_id INT NULL AFTER payment_method_id');
            }
            if (!in_array('payment_type', $cpCols, true)) {
                $this->pdo->exec("ALTER TABLE customer_payments ADD COLUMN payment_type VARCHAR(20) NOT NULL DEFAULT 'collection' AFTER bank_account_id");
            }
        } catch (\Throwable) {
        }
    }

    private function resolvePaymentMethodId(string $code): int
    {
        $stmt = $this->pdo->prepare('SELECT id FROM payment_methods WHERE code = :code');
        $stmt->execute(['code' => $code]);
        $row = $stmt->fetch();
        return $row ? (int) $row['id'] : 1;
    }

    private function resolvePaymentMethodCode(int $id): string
    {
        $stmt = $this->pdo->prepare('SELECT code FROM payment_methods WHERE id = :id');
        $stmt->execute(['id' => $id]);
        return (string) ($stmt->fetchColumn() ?: 'cash');
    }

    private function adjustBankBalance(?int $bankAccountId, float $delta, string $pmCode): void
    {
        if (abs($delta) < 0.001) {
            return;
        }
        $targetId = $bankAccountId;
        if (!$targetId && $pmCode === 'cash') {
            $cashId = $this->pdo->query('SELECT id FROM bank_accounts WHERE is_default_cash = 1 AND is_active = 1 ORDER BY id ASC LIMIT 1')->fetchColumn();
            if ($cashId) {
                $targetId = (int) $cashId;
            }
        }
        if ($targetId) {
            $this->pdo->prepare('UPDATE bank_accounts SET balance = ROUND(balance + :delta, 2) WHERE id = :id')
                ->execute(['delta' => $delta, 'id' => $targetId]);
        }
    }
}
