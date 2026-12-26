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

class SupplierController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        $claims = AuthMiddleware::authenticate();
        if (!PermissionMiddleware::has($claims, 'suppliers.manage') && !PermissionMiddleware::has($claims, 'purchases.manage')) {
            Response::error('Forbidden — missing permission: suppliers.manage', 403);
        }
        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['search'])) {
            $term = '%' . trim($_GET['search']) . '%';
            $where .= ' AND (name LIKE :s1 OR phone LIKE :s2 OR email LIKE :s3)';
            $params['s1'] = $term;
            $params['s2'] = $term;
            $params['s3'] = $term;
        }
        $stmt = $this->pdo->prepare("SELECT * FROM suppliers {$where} ORDER BY name ASC");
        $stmt->execute($params);
        Response::json($stmt->fetchAll());
    }

    public function show(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        if (!PermissionMiddleware::has($claims, 'suppliers.manage') && !PermissionMiddleware::has($claims, 'purchases.manage')) {
            Response::error('Forbidden — missing permission: suppliers.manage', 403);
        }
        $stmt = $this->pdo->prepare('SELECT * FROM suppliers WHERE id = :id');
        $stmt->execute(['id' => $id]);
        $supplier = $stmt->fetch();
        if (!$supplier) {
            Response::error('Supplier not found', 404);
        }

        $purchases = $this->pdo->prepare(
            'SELECT id, purchase_no, grand_total, paid_amount, created_at FROM purchases WHERE supplier_id = :id ORDER BY created_at DESC LIMIT 20'
        );
        $purchases->execute(['id' => $id]);

        $payments = $this->pdo->prepare(
            'SELECT p.*, pm.name AS payment_method_name FROM supplier_payments p
             JOIN payment_methods pm ON pm.id = p.payment_method_id
             WHERE p.supplier_id = :id ORDER BY p.created_at DESC LIMIT 20'
        );
        $payments->execute(['id' => $id]);

        $supplier['purchase_history'] = $purchases->fetchAll();
        $supplier['payment_history'] = $payments->fetchAll();
        Response::json($supplier);
    }

    /** Idempotent by uuid — safe to replay from the offline outbox. */
    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            [$result, $status] = $this->createFromSync($body, $claims);
            Response::json($result, $status);
        } catch (PermissionDeniedException $e) {
            Response::error($e->getMessage(), 403);
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 422);
        }
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function createFromSync(array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, 'suppliers.manage');
        if (empty($body['name'])) {
            throw new \RuntimeException('Supplier name is required');
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare('SELECT * FROM suppliers WHERE uuid = :uuid');
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [$row, 200];
        }

        $openingBalance = (float) ($body['opening_balance'] ?? 0);
        $initialBalance = (float) ($body['balance'] ?? $openingBalance);

        $cols = $this->pdo->query('DESCRIBE suppliers')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $hasOpening = in_array('opening_balance', $cols, true);

        if ($hasOpening) {
            $stmt = $this->pdo->prepare(
                'INSERT INTO suppliers (uuid, name, phone, email, address, gstin, opening_balance, balance)
                 VALUES (:uuid, :name, :phone, :email, :address, :gstin, :opening_balance, :balance)'
            );
            $stmt->execute([
                'uuid' => $uuid,
                'name' => $body['name'],
                'phone' => $body['phone'] ?? null,
                'email' => $body['email'] ?? null,
                'address' => $body['address'] ?? null,
                'gstin' => $body['gstin'] ?? null,
                'opening_balance' => $openingBalance,
                'balance' => $initialBalance,
            ]);
        } else {
            $stmt = $this->pdo->prepare(
                'INSERT INTO suppliers (uuid, name, phone, email, address, gstin, balance)
                 VALUES (:uuid, :name, :phone, :email, :address, :gstin, :balance)'
            );
            $stmt->execute([
                'uuid' => $uuid,
                'name' => $body['name'],
                'phone' => $body['phone'] ?? null,
                'email' => $body['email'] ?? null,
                'address' => $body['address'] ?? null,
                'gstin' => $body['gstin'] ?? null,
                'balance' => $initialBalance,
            ]);
        }
        $id = (int) $this->pdo->lastInsertId();
        $fetch = $this->pdo->prepare('SELECT * FROM suppliers WHERE id = :id');
        $fetch->execute(['id' => $id]);
        return [$fetch->fetch(), 201];
    }

    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'suppliers.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid supplier ID', 422);
        }
        $supId = (int) $id;
        $existingStmt = $this->pdo->prepare('SELECT * FROM suppliers WHERE id = :id');
        $existingStmt->execute(['id' => $supId]);
        $existing = $existingStmt->fetch();
        if (!$existing) {
            Response::error('Supplier not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $name = array_key_exists('name', $body) ? trim((string) $body['name']) : $existing['name'];
        if ($name === '') {
            Response::error('Supplier name cannot be empty', 422);
        }

        $cols = $this->pdo->query('DESCRIBE suppliers')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $sets = [
            'name = :name',
            'phone = :phone',
            'email = :email',
            'address = :address',
            'gstin = :gstin',
        ];
        $params = [
            'name' => $name,
            'phone' => array_key_exists('phone', $body) ? $body['phone'] : $existing['phone'],
            'email' => array_key_exists('email', $body) ? $body['email'] : $existing['email'],
            'address' => array_key_exists('address', $body) ? $body['address'] : $existing['address'],
            'gstin' => array_key_exists('gstin', $body) ? $body['gstin'] : $existing['gstin'],
            'id' => $supId,
        ];

        if (in_array('opening_balance', $cols, true) && isset($body['opening_balance'])) {
            $sets[] = 'opening_balance = :opening_balance';
            $params['opening_balance'] = (float) $body['opening_balance'];
        }

        if (isset($body['balance'])) {
            $sets[] = 'balance = :balance';
            $params['balance'] = (float) $body['balance'];
        }

        if (in_array('is_active', $cols, true)) {
            $sets[] = 'is_active = COALESCE(:is_active, is_active)';
            $params['is_active'] = isset($body['is_active']) ? (int) $body['is_active'] : null;
        }

        $sql = 'UPDATE suppliers SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        Response::json(['ok' => true]);
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'suppliers.manage');

        // Check if supplier has linked purchases
        $chk = $this->pdo->prepare('SELECT COUNT(*) FROM purchases WHERE supplier_id = :id');
        $chk->execute(['id' => $id]);
        if ((int) $chk->fetchColumn() > 0) {
            Response::error('Cannot delete supplier because purchase records exist for this supplier.', 422);
        }

        $stmt = $this->pdo->prepare('DELETE FROM suppliers WHERE id = :id');
        $stmt->execute(['id' => $id]);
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
        } catch (\Throwable $e) {
            Response::error($e->getMessage(), 500);
        }
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function recordPaymentFromSync(string $id, array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, 'suppliers.manage');
        $amount = (float) ($body['amount'] ?? 0);
        if ($amount <= 0) {
            throw new ValidationException('Amount must be positive');
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare('SELECT id FROM supplier_payments WHERE uuid = :uuid');
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [['ok' => true, 'payment_id' => (int) $row['id'], 'uuid' => $uuid, 'duplicate' => true], 200];
        }

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare('SELECT balance FROM suppliers WHERE id = :id FOR UPDATE');
            $stmt->execute(['id' => $id]);
            $supplier = $stmt->fetch();
            if (!$supplier) {
                throw new ValidationException('Supplier not found');
            }
            $currentSupplierBalance = (float) $supplier['balance'];
            if ($currentSupplierBalance <= 0 || $amount > $currentSupplierBalance + 0.0001) {
                throw new ValidationException('Payment amount cannot exceed supplier outstanding balance');
            }

            $purchaseId = !empty($body['purchase_id']) ? (int) $body['purchase_id'] : null;

            // 1. Update purchase balance if purchase_id given
            if ($purchaseId) {
                $pStmt = $this->pdo->prepare('SELECT balance_amount, paid_amount FROM purchases WHERE id = :pid AND supplier_id = :sid FOR UPDATE');
                $pStmt->execute(['pid' => $purchaseId, 'sid' => $id]);
                $pRow = $pStmt->fetch();
                if ($pRow) {
                    $pBal = (float) $pRow['balance_amount'];
                    $pPaid = (float) $pRow['paid_amount'];
                    $reduceAmt = min($amount, $pBal);
                    $newPBal = max(0.0, $pBal - $reduceAmt);
                    $newPPaid = $pPaid + $reduceAmt;
                    $this->pdo->prepare('UPDATE purchases SET balance_amount = :bal, paid_amount = :paid WHERE id = :pid')
                        ->execute(['bal' => $newPBal, 'paid' => $newPPaid, 'pid' => $purchaseId]);
                }
            } else {
                // FIFO settlement across open unpaid purchases of this supplier
                $openStmt = $this->pdo->prepare('SELECT id, balance_amount, paid_amount FROM purchases WHERE supplier_id = :sid AND balance_amount > 0 ORDER BY id ASC FOR UPDATE');
                $openStmt->execute(['sid' => $id]);
                $openPurchases = $openStmt->fetchAll();
                $remainingSettlement = $amount;
                foreach ($openPurchases as $oP) {
                    if ($remainingSettlement <= 0) break;
                    $oBal = (float) $oP['balance_amount'];
                    $oPaid = (float) $oP['paid_amount'];
                    $alloc = min($remainingSettlement, $oBal);
                    $newOBal = max(0.0, $oBal - $alloc);
                    $newOPaid = $oPaid + $alloc;
                    $this->pdo->prepare('UPDATE purchases SET balance_amount = :bal, paid_amount = :paid WHERE id = :pid')
                        ->execute(['bal' => $newOBal, 'paid' => $newOPaid, 'pid' => $oP['id']]);
                    $remainingSettlement -= $alloc;
                }
            }

            // 2. Adjust supplier balance
            $this->pdo->prepare('UPDATE suppliers SET balance = balance - :amount WHERE id = :id')
                ->execute(['amount' => $amount, 'id' => $id]);

            // 3. Resolve payment method id
            $pmCode = $body['payment_method'] ?? 'cash';
            $pmStmt = $this->pdo->prepare('SELECT id FROM payment_methods WHERE code = :code');
            $pmStmt->execute(['code' => $pmCode]);
            $pmId = $pmStmt->fetchColumn() ?: 1;

            // 4. Record supplier payment ledger entry
            $this->pdo->prepare(
                'INSERT INTO supplier_payments (uuid, supplier_id, purchase_id, amount, payment_method_id, notes)
                 VALUES (:uuid, :sid, :pid, :amount, :pm, :notes)'
            )->execute([
                'uuid' => $uuid,
                'sid' => $id,
                'pid' => $purchaseId,
                'amount' => $amount,
                'pm' => $pmId,
                'notes' => $body['notes'] ?? 'Supplier payment recorded',
            ]);
            $paymentId = (int) $this->pdo->lastInsertId();

            $this->pdo->commit();
            return [[
                'ok' => true,
                'payment_id' => $paymentId,
                'uuid' => $uuid,
            ], 201];
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
