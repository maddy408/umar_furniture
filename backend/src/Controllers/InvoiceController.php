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

class InvoiceController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        $cols = $this->pdo->query('DESCRIBE invoices')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $hasCustNameCol = in_array('customer_name', $cols, true);

        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['search'])) {
            $term = '%' . trim($_GET['search']) . '%';
            if ($hasCustNameCol) {
                $where .= ' AND (i.invoice_no LIKE :s1 OR c.name LIKE :s2 OR c.phone LIKE :s3 OR i.customer_name LIKE :s4)';
                $params['s1'] = $term;
                $params['s2'] = $term;
                $params['s3'] = $term;
                $params['s4'] = $term;
            } else {
                $where .= ' AND (i.invoice_no LIKE :s1 OR c.name LIKE :s2 OR c.phone LIKE :s3)';
                $params['s1'] = $term;
                $params['s2'] = $term;
                $params['s3'] = $term;
            }
        }
        if (!empty($_GET['status'])) {
            $where .= ' AND i.status = :status';
            $params['status'] = $_GET['status'];
        }
        if (!empty($_GET['customer_id'])) {
            $where .= ' AND i.customer_id = :customer_id';
            $params['customer_id'] = $_GET['customer_id'];
        }
        if (!empty($_GET['from'])) {
            $where .= ' AND i.created_at >= :from';
            $params['from'] = $_GET['from'] . ' 00:00:00';
        }
        if (!empty($_GET['to'])) {
            $where .= ' AND i.created_at <= :to';
            $params['to'] = $_GET['to'] . ' 23:59:59';
        }

        $page = isset($_GET['page']) ? max(1, (int) $_GET['page']) : 1;
        $limit = max(1, min(1000, (int) ($_GET['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $countStmt = $this->pdo->prepare("SELECT COUNT(*) FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id {$where}");
        $countStmt->execute($params);
        $total = (int) $countStmt->fetchColumn();

        $sql = "SELECT i.*, c.name AS customer_name
                FROM invoices i
                LEFT JOIN customers c ON c.id = i.customer_id
                {$where}
                ORDER BY i.created_at DESC, i.id DESC
                LIMIT {$limit} OFFSET {$offset}";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);

        Response::json([
            'data' => $stmt->fetchAll(),
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'total_pages' => (int) ceil($total / $limit),
        ]);
    }

    public function show(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        $invoice = $this->fetchInvoice($this->resolveId($id));
        if (!$invoice) {
            Response::error('Invoice not found', 404);
        }
        Response::json($invoice);
    }

    public function print(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        $invoice = $this->fetchInvoice($this->resolveId($id));
        if (!$invoice) {
            Response::error('Invoice not found', 404);
        }
        $settings = $this->pdo->query('SELECT * FROM business_settings WHERE id = 1')->fetch();
        Response::json(['invoice' => $invoice, 'settings' => $settings]);
    }

    /**
     * Creates (or, if a matching uuid already exists, returns) an invoice.
     * Idempotent so the offline sync queue can safely retry/replay.
     */
    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        try {
            [$invoice, $status] = $this->createFromSync($body, $claims);
            Response::json($invoice, $status);
        } catch (ValidationException $e) {
            Response::error($e->getMessage(), 422);
        } catch (PermissionDeniedException $e) {
            Response::error($e->getMessage(), 403);
        } catch (\Throwable $e) {
            Response::error('Failed to save invoice: ' . $e->getMessage(), 500);
        }
    }

    /**
     * Idempotent create used by both the direct REST endpoint and the
     * offline sync queue. Returns [invoiceArray, httpStatus]; throws
     * ValidationException on bad input — callers decide how to surface it.
     *
     * @param array<string, mixed> $body
     * @param array<string, mixed> $claims
     * @return array{0: array<string, mixed>, 1: int}
     */
    public function createFromSync(array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, 'pos.access');
        $hasDiscount = (float) ($body['discount_amount'] ?? 0) > 0
            || array_reduce($body['items'] ?? [], fn ($carry, $item) => $carry || (float) ($item['discount_amount'] ?? 0) > 0, false);
        if ($hasDiscount) {
            PermissionMiddleware::requireOrThrow($claims, 'pos.apply_discount');
        }

        $uuid = $body['uuid'] ?? UuidHelper::v4();
        $existing = $this->pdo->prepare('SELECT id FROM invoices WHERE uuid = :uuid');
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [$this->fetchInvoice((int) $row['id']), 200];
        }

        $this->ensurePaymentColumns();
        $this->pdo->beginTransaction();
        try {
            $id = $this->createInvoice($uuid, $body, $claims);
            $this->pdo->commit();
            return [$this->fetchInvoice($id), 201];
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    /** PUT /api/invoices/{id} — updates an existing invoice, adjusts stock & re-calculates balances. */
    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        $invoiceId = $this->resolveId($id);

        $stmt = $this->pdo->prepare('SELECT * FROM invoices WHERE id = :id');
        $stmt->execute(['id' => $invoiceId]);
        $existingInvoice = $stmt->fetch();
        if (!$existingInvoice) {
            Response::error('Invoice not found', 404);
        }
        if ($existingInvoice['status'] === 'cancelled') {
            Response::error('Cancelled invoices cannot be edited', 422);
        }

        $retChk = $this->pdo->prepare('SELECT COUNT(*) FROM sales_returns WHERE invoice_id = :id');
        $retChk->execute(['id' => $invoiceId]);
        if ((int) $retChk->fetchColumn() > 0) {
            Response::error('Cannot edit invoice because sales returns exist for this invoice', 422);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $items = $body['items'] ?? [];
        if (empty($items)) {
            Response::error('Invoice must have at least one item', 422);
        }

        $hasDiscount = (float) ($body['discount_amount'] ?? 0) > 0
            || array_reduce($items, fn ($carry, $item) => $carry || (float) ($item['discount_amount'] ?? 0) > 0, false);
        if ($hasDiscount) {
            PermissionMiddleware::require($claims, 'pos.apply_discount');
        }

        $this->ensurePaymentColumns();
        $this->pdo->beginTransaction();
        try {
            // 1. Fetch old invoice items and return their deducted stock
            $oldItemsStmt = $this->pdo->prepare('SELECT * FROM invoice_items WHERE invoice_id = :id');
            $oldItemsStmt->execute(['id' => $invoiceId]);
            $oldItems = $oldItemsStmt->fetchAll();

            foreach ($oldItems as $oldItem) {
                if ($oldItem['product_id']) {
                    $this->restock(
                        (int) $oldItem['product_id'],
                        (float) $oldItem['qty'],
                        'sale_return',
                        'invoices',
                        $invoiceId,
                        $oldItem['serial_id'] ? (int) $oldItem['serial_id'] : null
                    );
                }
            }

            // 2. Reverse customer balance change from old invoice
            if ($existingInvoice['customer_id'] && (float) $existingInvoice['balance_amount'] > 0) {
                $this->pdo->prepare('UPDATE customers SET balance = balance - :amt WHERE id = :id')
                    ->execute(['amt' => (float) $existingInvoice['balance_amount'], 'id' => $existingInvoice['customer_id']]);
            }

            // 3. Delete existing invoice items
            $this->pdo->prepare('DELETE FROM invoice_items WHERE invoice_id = :id')->execute(['id' => $invoiceId]);

            // 4. Calculate new totals and re-insert items
            $subtotal = 0.0;
            $discountTotal = 0.0;
            $taxTotal = 0.0;
            $lineRows = [];

            foreach ($items as $item) {
                $qty = (float) ($item['qty'] ?? 0);
                if ($qty <= 0) {
                    throw new ValidationException('Item quantity must be greater than zero');
                }
                $unitPrice = (float) ($item['unit_price'] ?? 0);
                $addonsTotal = 0.0;
                foreach ($item['addons'] ?? [] as $addon) {
                    $addonsTotal += (float) ($addon['price'] ?? 0);
                }
                $lineBase = ($unitPrice + $addonsTotal) * $qty;
                $discountAmount = (float) ($item['discount_amount'] ?? 0);
                $taxAmount = (float) ($item['tax_amount'] ?? 0);
                $lineTotal = round($lineBase - $discountAmount + $taxAmount, 2);

                $subtotal += $lineBase;
                $discountTotal += $discountAmount;
                $taxTotal += $taxAmount;

                $lineRows[] = [
                    'product_id' => $item['product_id'] ?? null,
                    'variant_id' => $item['variant_id'] ?? null,
                    'serial_id' => $item['serial_id'] ?? null,
                    'product_name_snapshot' => $item['product_name'] ?? ($item['product_name_snapshot'] ?? 'Item'),
                    'qty' => $qty,
                    'unit_price' => $unitPrice,
                    'discount_amount' => $discountAmount,
                    'tax_amount' => $taxAmount,
                    'line_total' => $lineTotal,
                    'addons' => !empty($item['addons']) ? (is_string($item['addons']) ? $item['addons'] : json_encode($item['addons'], JSON_UNESCAPED_UNICODE)) : null,
                    'customization' => !empty($item['customization']) ? (is_string($item['customization']) ? $item['customization'] : json_encode($item['customization'], JSON_UNESCAPED_UNICODE)) : null,
                ];
            }

            $billDiscount = (float) ($body['discount_amount'] ?? 0);
            $subtotal = round($subtotal, 2);
            $discountTotal = round($discountTotal + $billDiscount, 2);
            $taxTotal = round($taxTotal, 2);
            $grandTotal = round($subtotal - $discountTotal + $taxTotal, 2);

            $paidAmount = isset($body['paid_amount']) ? (float) $body['paid_amount'] : (float) $existingInvoice['paid_amount'];
            if (array_key_exists('payments', $body) && is_array($body['payments'])) {
                $this->ensurePaymentColumns();
                $oldPayStmt = $this->pdo->prepare('SELECT payment_method_id, bank_account_id, amount FROM invoice_payments WHERE invoice_id = :id');
                $oldPayStmt->execute(['id' => $invoiceId]);
                foreach ($oldPayStmt->fetchAll() as $op) {
                    $this->adjustBankBalance($op['bank_account_id'] ? (int) $op['bank_account_id'] : null, -(float) $op['amount'], (int) $op['payment_method_id']);
                }
                $this->pdo->prepare('DELETE FROM invoice_payments WHERE invoice_id = :id')->execute(['id' => $invoiceId]);
                $paymentsSum = 0.0;
                foreach ($body['payments'] as $p) {
                    $methodCode = $p['payment_method'] ?? $p['code'] ?? 'cash';
                    $methodId = $this->resolvePaymentMethodId($methodCode);
                    $amount = (float) ($p['amount'] ?? 0);
                    if ($amount <= 0) {
                        continue;
                    }
                    $bankId = !empty($p['bank_account_id']) ? (int) $p['bank_account_id'] : null;
                    $paymentsSum += $amount;
                    $this->pdo->prepare(
                        'INSERT INTO invoice_payments (invoice_id, payment_method_id, bank_account_id, is_advance, amount, reference_no)
                         VALUES (:invoice_id, :method_id, :bank_id, :is_advance, :amount, :ref)'
                    )->execute([
                        'invoice_id' => $invoiceId,
                        'method_id' => $methodId,
                        'bank_id' => $bankId,
                        'is_advance' => !empty($p['is_advance']) ? 1 : 0,
                        'amount' => $amount,
                        'ref' => $p['reference_no'] ?? null,
                    ]);
                    $this->adjustBankBalance($bankId, $amount, $methodId);
                }
                if (!isset($body['paid_amount'])) {
                    $paidAmount = round($paymentsSum + (float) ($existingInvoice['advance_amount'] ?? 0), 2);
                }
            }
            $balanceAmount = round(max(0, $grandTotal - $paidAmount), 2);

            // 5. Update invoice record
            $customerId = $body['customer_id'] ?? $existingInvoice['customer_id'];
            $this->pdo->prepare(
                'UPDATE invoices SET
                    customer_id = :customer_id,
                    subtotal = :subtotal,
                    discount_amount = :discount_amount,
                    tax_amount = :tax_amount,
                    grand_total = :grand_total,
                    paid_amount = :paid_amount,
                    balance_amount = :balance_amount,
                    slogan = :slogan,
                    customer_type = :customer_type
                 WHERE id = :id'
            )->execute([
                'customer_id' => $customerId,
                'subtotal' => $subtotal,
                'discount_amount' => $discountTotal,
                'tax_amount' => $taxTotal,
                'grand_total' => $grandTotal,
                'paid_amount' => $paidAmount,
                'balance_amount' => $balanceAmount,
                'slogan' => $body['slogan'] ?? $existingInvoice['slogan'],
                'customer_type' => $body['customer_type'] ?? $existingInvoice['customer_type'],
                'id' => $invoiceId,
            ]);

            // 6. Insert new items and deduct stock
            $insertItem = $this->pdo->prepare(
                'INSERT INTO invoice_items
                    (invoice_id, product_id, variant_id, serial_id, product_name_snapshot, qty, unit_price,
                     discount_amount, tax_amount, line_total, addons, customization)
                 VALUES
                    (:invoice_id, :product_id, :variant_id, :serial_id, :name, :qty, :unit_price,
                     :discount_amount, :tax_amount, :line_total, :addons, :customization)'
            );
            foreach ($lineRows as $line) {
                $insertItem->execute([
                    'invoice_id' => $invoiceId,
                    'product_id' => $line['product_id'],
                    'variant_id' => $line['variant_id'],
                    'serial_id' => $line['serial_id'],
                    'name' => $line['product_name_snapshot'],
                    'qty' => $line['qty'],
                    'unit_price' => $line['unit_price'],
                    'discount_amount' => $line['discount_amount'],
                    'tax_amount' => $line['tax_amount'],
                    'line_total' => $line['line_total'],
                    'addons' => $line['addons'],
                    'customization' => $line['customization'],
                ]);

                if ($line['product_id']) {
                    $this->deductStock(
                        (int) $line['product_id'],
                        (float) $line['qty'],
                        'online',
                        $invoiceId,
                        $line['serial_id'] ? (int) $line['serial_id'] : null,
                        (int) $claims['uid']
                    );
                }
            }

            // 7. Update customer balance if applicable
            if ($customerId && $balanceAmount > 0) {
                $this->pdo->prepare('UPDATE customers SET balance = balance + :amt WHERE id = :id')
                    ->execute(['amt' => $balanceAmount, 'id' => $customerId]);
            }

            $this->pdo->commit();
            AuditLogger::log($this->pdo, $claims, 'update', 'invoices', $invoiceId, [
                'invoice_no' => $existingInvoice['invoice_no'],
                'grand_total' => $grandTotal,
            ]);
            Response::json($this->fetchInvoice($invoiceId));
        } catch (ValidationException $e) {
            $this->pdo->rollBack();
            Response::error($e->getMessage(), 422);
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            Response::error('Failed to update invoice: ' . $e->getMessage(), 500);
        }
    }

    /** POST /api/invoices/{id}/cancel — reverses stock and marks cancelled. */
    public function cancel(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.cancel_invoice');
        $invoiceId = $this->resolveId($id);

        $stmt = $this->pdo->prepare('SELECT * FROM invoices WHERE id = :id');
        $stmt->execute(['id' => $invoiceId]);
        $invoice = $stmt->fetch();
        if (!$invoice) {
            Response::error('Invoice not found', 404);
        }
        if ($invoice['status'] === 'cancelled') {
            Response::json($this->fetchInvoice($invoiceId));
        }

        $retChk = $this->pdo->prepare('SELECT COUNT(*) FROM sales_returns WHERE invoice_id = :id');
        $retChk->execute(['id' => $invoiceId]);
        if ((int) $retChk->fetchColumn() > 0) {
            Response::error('Cannot cancel invoice because sales returns exist for this invoice', 422);
        }

        $this->ensurePaymentColumns();
        $this->pdo->beginTransaction();
        try {
            $items = $this->pdo->prepare('SELECT * FROM invoice_items WHERE invoice_id = :id');
            $items->execute(['id' => $invoiceId]);
            foreach ($items->fetchAll() as $item) {
                if ($item['product_id']) {
                    $this->restock((int) $item['product_id'], (float) $item['qty'], 'sale_return', 'invoices', $invoiceId, $item['serial_id'] ? (int) $item['serial_id'] : null);
                }
            }

            if ($invoice['customer_id'] && (float) $invoice['balance_amount'] > 0) {
                $this->pdo->prepare('UPDATE customers SET balance = balance - :amt WHERE id = :id')
                    ->execute(['amt' => (float) $invoice['balance_amount'], 'id' => $invoice['customer_id']]);
            }

            $this->ensurePaymentColumns();
            $payStmt = $this->pdo->prepare('SELECT payment_method_id, bank_account_id, amount FROM invoice_payments WHERE invoice_id = :id');
            $payStmt->execute(['id' => $invoiceId]);
            foreach ($payStmt->fetchAll() as $ip) {
                $this->adjustBankBalance($ip['bank_account_id'] ? (int) $ip['bank_account_id'] : null, -(float) $ip['amount'], (int) $ip['payment_method_id']);
            }

            $this->pdo->prepare("UPDATE customer_payments SET invoice_id = NULL WHERE invoice_id = :id AND payment_type = 'advance'")
                ->execute(['id' => $invoiceId]);

            $this->pdo->prepare("UPDATE invoices SET status = 'cancelled' WHERE id = :id")->execute(['id' => $invoiceId]);
            $this->pdo->commit();
            AuditLogger::log($this->pdo, $claims, 'cancel', 'invoices', $invoiceId, ['invoice_no' => $invoice['invoice_no']]);
            Response::json($this->fetchInvoice($invoiceId));
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            Response::error('Failed to cancel invoice: ' . $e->getMessage(), 500);
        }
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, mixed> $claims
     */
    private function createInvoice(string $uuid, array $body, array $claims): int
    {
        $items = $body['items'] ?? [];
        if (empty($items)) {
            throw new ValidationException('Invoice must have at least one item');
        }
        $source = ($body['source'] ?? 'online') === 'offline' ? 'offline' : 'online';

        $settingsStmt = $this->pdo->prepare('SELECT * FROM business_settings WHERE id = 1 FOR UPDATE');
        $settingsStmt->execute();
        $settings = $settingsStmt->fetch();
        $invoiceNo = $settings['invoice_prefix'] . '-' . str_pad((string) $settings['invoice_next_number'], 6, '0', STR_PAD_LEFT);
        $this->pdo->prepare('UPDATE business_settings SET invoice_next_number = invoice_next_number + 1 WHERE id = 1')->execute();

        $subtotal = 0.0;
        $discountTotal = 0.0;
        $taxTotal = 0.0;
        $lineRows = [];

        foreach ($items as $item) {
            $qty = (float) ($item['qty'] ?? 0);
            if ($qty <= 0) {
                throw new ValidationException('Item quantity must be greater than zero');
            }
            $unitPrice = (float) ($item['unit_price'] ?? 0);
            $addonsTotal = 0.0;
            foreach ($item['addons'] ?? [] as $addon) {
                $addonsTotal += (float) ($addon['price'] ?? 0);
            }
            $lineBase = ($unitPrice + $addonsTotal) * $qty;
            $discountAmount = (float) ($item['discount_amount'] ?? 0);
            $taxAmount = (float) ($item['tax_amount'] ?? 0);
            $lineTotal = round($lineBase - $discountAmount + $taxAmount, 2);

            $subtotal += $lineBase;
            $discountTotal += $discountAmount;
            $taxTotal += $taxAmount;

            $lineRows[] = [
                'product_id' => $item['product_id'] ?? null,
                'variant_id' => $item['variant_id'] ?? null,
                'serial_id' => $item['serial_id'] ?? null,
                'product_name_snapshot' => $item['product_name'] ?? ($item['product_name_snapshot'] ?? 'Item'),
                'qty' => $qty,
                'unit_price' => $unitPrice,
                'discount_amount' => $discountAmount,
                'tax_amount' => $taxAmount,
                'line_total' => $lineTotal,
                'addons' => !empty($item['addons']) ? json_encode($item['addons'], JSON_UNESCAPED_UNICODE) : null,
                'customization' => !empty($item['customization']) ? json_encode($item['customization'], JSON_UNESCAPED_UNICODE) : null,
            ];
        }

        $billDiscount = (float) ($body['discount_amount'] ?? 0);
        $subtotal = round($subtotal, 2);
        $discountTotal = round($discountTotal + $billDiscount, 2);
        $taxTotal = round($taxTotal, 2);
        $grandTotal = round($subtotal - $discountTotal + $taxTotal, 2);

        $this->ensurePaymentColumns();

        $preRecordedAdvance = null;
        $advPayId = !empty($body['advance_payment_id']) ? (int) $body['advance_payment_id'] : null;
        $advPayUuid = !empty($body['advance_payment_uuid']) ? trim((string) $body['advance_payment_uuid']) : null;
        if ($advPayId || $advPayUuid) {
            $advStmt = $advPayId
                ? $this->pdo->prepare('SELECT * FROM customer_payments WHERE id = :id FOR UPDATE')
                : $this->pdo->prepare('SELECT * FROM customer_payments WHERE uuid = :uuid FOR UPDATE');
            $advStmt->execute($advPayId ? ['id' => $advPayId] : ['uuid' => $advPayUuid]);
            $preRecordedAdvance = $advStmt->fetch();
            if (!$preRecordedAdvance) {
                throw new ValidationException('Referenced advance payment not found');
            }
            if (!empty($preRecordedAdvance['invoice_id'])) {
                throw new ValidationException('This advance payment has already been applied to an invoice');
            }
        }

        $inlineAdvanceAmount = $preRecordedAdvance
            ? 0.0
            : round(max(0.0, (float) ($body['advance_amount'] ?? 0)), 2);
        $advanceAmount = $preRecordedAdvance
            ? round((float) $preRecordedAdvance['amount'], 2)
            : $inlineAdvanceAmount;

        $advanceMethod = (string) ($body['advance_payment_method'] ?? 'cash');
        $advanceBankId = !empty($body['advance_bank_account_id']) ? (int) $body['advance_bank_account_id'] : null;
        if ($inlineAdvanceAmount > 0 && $source === 'online' && in_array($advanceMethod, ['upi', 'bank_transfer'], true)) {
            $this->requireValidBankAccountIfConfigured($advanceBankId, 'receiving bank account for advance payment');
        }

        $payments = $body['payments'] ?? [];
        if (empty($payments) && !empty($body['payment_method'])) {
            $remainingTarget = max(0.0, round($grandTotal - $advanceAmount, 2));
            $singleAmount = $body['payment_method'] === 'credit'
                ? 0.0
                : (isset($body['final_paid_amount'])
                    ? (float) $body['final_paid_amount']
                    : (float) ($body['paid_amount'] ?? $remainingTarget));
            $payments = [
                [
                    'payment_method' => $body['payment_method'],
                    'bank_account_id' => !empty($body['bank_account_id']) ? (int) $body['bank_account_id'] : null,
                    'amount' => max(0.0, $singleAmount),
                ],
            ];
        }

        $finalPaidAmount = 0.0;
        foreach ($payments as $p) {
            $pCode = $p['payment_method'] ?? $p['code'] ?? '';
            $pAmt = (float) ($p['amount'] ?? 0);
            if ($pCode !== 'credit' && $pAmt > 0) {
                $finalPaidAmount += $pAmt;
                if ($source === 'online' && in_array($pCode, ['upi', 'bank_transfer'], true)) {
                    $pBankId = !empty($p['bank_account_id']) ? (int) $p['bank_account_id'] : null;
                    $this->requireValidBankAccountIfConfigured($pBankId, 'receiving bank account for ' . strtoupper($pCode) . ' payment');
                }
            }
        }
        $paidAmount = round($advanceAmount + $finalPaidAmount, 2);
        $balanceAmount = round(max(0, $grandTotal - $paidAmount), 2);

        // Offline clients send JS Date.toISOString() ('...T...Z'); MySQL DATETIME needs 'Y-m-d H:i:s'.
        $createdAt = date('Y-m-d H:i:s');
        if ($source === 'offline' && !empty($body['created_at'])) {
            try {
                $createdAt = (new \DateTime($body['created_at']))->format('Y-m-d H:i:s');
            } catch (\Throwable) {
                // Keep the server time if the client sent something unparsable.
            }
        }

        $customerType = in_array($body['customer_type'] ?? '', ['retail', 'wholesale', 'regular'], true) ? $body['customer_type'] : 'retail';
        $slogan = $body['slogan'] ?? null;
        $customerId = !empty($body['customer_id']) ? (int) $body['customer_id'] : null;

        $invCols = $this->pdo->query('DESCRIBE invoices')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $hasCustNameCol = in_array('customer_name', $invCols, true);

        $customerNameSnapshot = null;
        if ($hasCustNameCol) {
            if ($customerId) {
                $cStmt = $this->pdo->prepare('SELECT name FROM customers WHERE id = :id');
                $cStmt->execute(['id' => $customerId]);
                $customerNameSnapshot = $cStmt->fetchColumn() ?: ($body['customer_name'] ?? null);
            } else {
                $customerNameSnapshot = $body['customer_name'] ?? null;
            }
        }

        if ($hasCustNameCol) {
            $stmt = $this->pdo->prepare(
                'INSERT INTO invoices
                    (uuid, invoice_no, customer_id, customer_name, user_id, subtotal, discount_amount, tax_amount, grand_total,
                     advance_amount, paid_amount, balance_amount, status, slogan, customer_type, source, created_at)
                 VALUES
                    (:uuid, :invoice_no, :customer_id, :customer_name, :user_id, :subtotal, :discount_amount, :tax_amount, :grand_total,
                     :advance_amount, :paid_amount, :balance_amount, \'completed\', :slogan, :customer_type, :source, :created_at)'
            );
            $stmt->execute([
                'uuid' => $uuid,
                'invoice_no' => $invoiceNo,
                'customer_id' => $customerId,
                'customer_name' => $customerNameSnapshot,
                'user_id' => $claims['uid'],
                'subtotal' => $subtotal,
                'discount_amount' => $discountTotal,
                'tax_amount' => $taxTotal,
                'grand_total' => $grandTotal,
                'advance_amount' => $advanceAmount,
                'paid_amount' => $paidAmount,
                'balance_amount' => $balanceAmount,
                'slogan' => $slogan,
                'customer_type' => $customerType,
                'source' => $source,
                'created_at' => $createdAt,
            ]);
        } else {
            $stmt = $this->pdo->prepare(
                'INSERT INTO invoices
                    (uuid, invoice_no, customer_id, user_id, subtotal, discount_amount, tax_amount, grand_total,
                     advance_amount, paid_amount, balance_amount, status, slogan, customer_type, source, created_at)
                 VALUES
                    (:uuid, :invoice_no, :customer_id, :user_id, :subtotal, :discount_amount, :tax_amount, :grand_total,
                     :advance_amount, :paid_amount, :balance_amount, \'completed\', :slogan, :customer_type, :source, :created_at)'
            );
            $stmt->execute([
                'uuid' => $uuid,
                'invoice_no' => $invoiceNo,
                'customer_id' => $customerId,
                'user_id' => $claims['uid'],
                'subtotal' => $subtotal,
                'discount_amount' => $discountTotal,
                'tax_amount' => $taxTotal,
                'grand_total' => $grandTotal,
                'advance_amount' => $advanceAmount,
                'paid_amount' => $paidAmount,
                'balance_amount' => $balanceAmount,
                'slogan' => $slogan,
                'customer_type' => $customerType,
                'source' => $source,
                'created_at' => $createdAt,
            ]);
        }
        $invoiceId = (int) $this->pdo->lastInsertId();

        $insertItem = $this->pdo->prepare(
            'INSERT INTO invoice_items
                (invoice_id, product_id, variant_id, serial_id, product_name_snapshot, qty, unit_price,
                 discount_amount, tax_amount, line_total, addons, customization)
             VALUES
                (:invoice_id, :product_id, :variant_id, :serial_id, :name, :qty, :unit_price,
                 :discount_amount, :tax_amount, :line_total, :addons, :customization)'
        );
        foreach ($lineRows as $line) {
            $insertItem->execute([
                'invoice_id' => $invoiceId,
                'product_id' => $line['product_id'],
                'variant_id' => $line['variant_id'],
                'serial_id' => $line['serial_id'],
                'name' => $line['product_name_snapshot'],
                'qty' => $line['qty'],
                'unit_price' => $line['unit_price'],
                'discount_amount' => $line['discount_amount'],
                'tax_amount' => $line['tax_amount'],
                'line_total' => $line['line_total'],
                'addons' => $line['addons'],
                'customization' => $line['customization'],
            ]);

            if ($line['product_id']) {
                $this->deductStock((int) $line['product_id'], (float) $line['qty'], $source, $invoiceId, $line['serial_id'] ? (int) $line['serial_id'] : null, (int) $claims['uid']);
            }
        }

        if ($preRecordedAdvance) {
            $this->pdo->prepare('UPDATE customer_payments SET invoice_id = :inv_id WHERE id = :id')
                ->execute(['inv_id' => $invoiceId, 'id' => (int) $preRecordedAdvance['id']]);
        } elseif ($inlineAdvanceAmount > 0) {
            $advMethodId = $this->resolvePaymentMethodId($advanceMethod);
            $this->pdo->prepare(
                'INSERT INTO invoice_payments (invoice_id, payment_method_id, bank_account_id, is_advance, amount, reference_no)
                 VALUES (:invoice_id, :method_id, :bank_id, 1, :amount, :ref)'
            )->execute([
                'invoice_id' => $invoiceId,
                'method_id' => $advMethodId,
                'bank_id' => $advanceBankId,
                'amount' => $inlineAdvanceAmount,
                'ref' => $body['advance_reference_no'] ?? 'Advance Paid',
            ]);
            $this->adjustBankBalance($advanceBankId, $inlineAdvanceAmount, $advMethodId);
        }

        foreach ($payments as $p) {
            $pCode = $p['payment_method'] ?? $p['code'] ?? 'cash';
            $methodId = $this->resolvePaymentMethodId($pCode);
            $amount = (float) ($p['amount'] ?? 0);
            if ($amount <= 0 || $pCode === 'credit') {
                continue;
            }
            $bankId = !empty($p['bank_account_id']) ? (int) $p['bank_account_id'] : null;
            $this->pdo->prepare(
                'INSERT INTO invoice_payments (invoice_id, payment_method_id, bank_account_id, is_advance, amount, reference_no)
                 VALUES (:invoice_id, :method_id, :bank_id, 0, :amount, :ref)'
            )->execute([
                'invoice_id' => $invoiceId,
                'method_id' => $methodId,
                'bank_id' => $bankId,
                'amount' => $amount,
                'ref' => $p['reference_no'] ?? null,
            ]);
            $this->adjustBankBalance($bankId, $amount, $methodId);
        }

        if ($body['customer_id'] ?? null) {
            $this->pdo->prepare('UPDATE customers SET balance = balance + :amt WHERE id = :id')
                ->execute(['amt' => $balanceAmount, 'id' => $body['customer_id']]);
        }

        return $invoiceId;
    }

    /**
     * Atomically decrements product stock and writes the movement ledger row.
     * Online sales are stock-checked (a live register can warn the cashier);
     * offline sales being replayed from the sync queue already happened in
     * the real world, so they are applied even if they drive stock negative
     * — the movement ledger is the record of truth for reconciling that later.
     */
    private function deductStock(int $productId, float $qty, string $source, int $invoiceId, ?int $serialId, int $userId): void
    {
        $lock = $this->pdo->prepare('SELECT stock_qty, track_serial FROM products WHERE id = :id FOR UPDATE');
        $lock->execute(['id' => $productId]);
        $product = $lock->fetch();
        if (!$product) {
            return;
        }

        if ($source === 'online' && (float) $product['stock_qty'] < $qty && !$serialId) {
            throw new ValidationException('Insufficient stock for the selected product');
        }

        if ($serialId) {
            $serialStmt = $this->pdo->prepare("SELECT status FROM product_serials WHERE id = :id FOR UPDATE");
            $serialStmt->execute(['id' => $serialId]);
            $serial = $serialStmt->fetch();
            if ($source === 'online' && (!$serial || $serial['status'] !== 'in_stock')) {
                throw new ValidationException('Selected IMEI/serial is not available in stock');
            }
            $this->pdo->prepare("UPDATE product_serials SET status = 'sold', invoice_item_id = NULL WHERE id = :id")
                ->execute(['id' => $serialId]);
        }

        $this->pdo->prepare('UPDATE products SET stock_qty = stock_qty - :qty WHERE id = :id')
            ->execute(['qty' => $qty, 'id' => $productId]);

        $this->pdo->prepare(
            "INSERT INTO stock_movements (uuid, product_id, serial_id, qty_change, movement_type, ref_type, ref_id, user_id)
             VALUES (:uuid, :pid, :serial_id, :qty, 'sale', 'invoices', :ref_id, :user_id)"
        )->execute([
            'uuid' => UuidHelper::v4(),
            'pid' => $productId,
            'serial_id' => $serialId,
            'qty' => -$qty,
            'ref_id' => $invoiceId,
            'user_id' => $userId,
        ]);
    }

    private function restock(int $productId, float $qty, string $movementType, string $refType, int $refId, ?int $serialId): void
    {
        $this->pdo->prepare('UPDATE products SET stock_qty = stock_qty + :qty WHERE id = :id')
            ->execute(['qty' => $qty, 'id' => $productId]);

        if ($serialId) {
            $this->pdo->prepare("UPDATE product_serials SET status = 'in_stock' WHERE id = :id")->execute(['id' => $serialId]);
        }

        $this->pdo->prepare(
            "INSERT INTO stock_movements (uuid, product_id, serial_id, qty_change, movement_type, ref_type, ref_id)
             VALUES (:uuid, :pid, :serial_id, :qty, :type, :ref_type, :ref_id)"
        )->execute([
            'uuid' => UuidHelper::v4(),
            'pid' => $productId,
            'serial_id' => $serialId,
            'qty' => $qty,
            'type' => $movementType,
            'ref_type' => $refType,
            'ref_id' => $refId,
        ]);
    }

    private function resolvePaymentMethodId(string $code): int
    {
        $stmt = $this->pdo->prepare('SELECT id FROM payment_methods WHERE code = :code');
        $stmt->execute(['code' => $code]);
        $row = $stmt->fetch();
        return $row ? (int) $row['id'] : 1;
    }

    /** Accepts either a numeric id or a uuid, so offline clients can reference invoices by uuid. */
    private function resolveId(string $id): int
    {
        if (ctype_digit($id)) {
            return (int) $id;
        }
        $stmt = $this->pdo->prepare('SELECT id FROM invoices WHERE uuid = :uuid');
        $stmt->execute(['uuid' => $id]);
        $row = $stmt->fetch();
        return $row ? (int) $row['id'] : 0;
    }

    private function fetchInvoice(int $id): ?array
    {
        if ($id <= 0) {
            return null;
        }
        $cols = $this->pdo->query('DESCRIBE invoices')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $hasCustNameCol = in_array('customer_name', $cols, true);
        $custNameExpr = $hasCustNameCol
            ? "COALESCE(NULLIF(i.customer_name, ''), c.name) AS customer_name"
            : "c.name AS customer_name";

        $stmt = $this->pdo->prepare(
            "SELECT i.*, {$custNameExpr}, c.phone AS customer_phone,
                    c.address AS customer_address, c.gstin AS customer_gstin
             FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = :id"
        );
        $stmt->execute(['id' => $id]);
        $invoice = $stmt->fetch();
        if (!$invoice) {
            return null;
        }

        $items = $this->pdo->prepare(
            'SELECT ii.*, p.hsn_code, u.short_code AS unit_code, tr.percent AS tax_percent
             FROM invoice_items ii
             LEFT JOIN products p ON p.id = ii.product_id
             LEFT JOIN units u ON u.id = p.unit_id
             LEFT JOIN tax_rates tr ON tr.id = p.tax_rate_id
             WHERE ii.invoice_id = :id'
        );
        $items->execute(['id' => $id]);
        $invoice['items'] = array_map(function ($row) {
            $row['addons'] = $row['addons'] ? json_decode((string) $row['addons'], true) : [];
            $row['customization'] = $row['customization'] ? json_decode((string) $row['customization'], true) : [];
            return $row;
        }, $items->fetchAll());

        $this->ensurePaymentColumns();
        $payments = $this->pdo->prepare(
            'SELECT ip.*, pm.code, pm.name AS method_name,
                    ba.account_name, ba.bank_name, ba.account_number
             FROM invoice_payments ip
             JOIN payment_methods pm ON pm.id = ip.payment_method_id
             LEFT JOIN bank_accounts ba ON ba.id = ip.bank_account_id
             WHERE ip.invoice_id = :id'
        );
        $payments->execute(['id' => $id]);
        $invoice['payments'] = $payments->fetchAll();

        $advStmt = $this->pdo->prepare(
            "SELECT cp.*, pm.code, pm.name AS method_name,
                    ba.account_name, ba.bank_name, ba.account_number
             FROM customer_payments cp
             LEFT JOIN payment_methods pm ON pm.id = cp.payment_method_id
             LEFT JOIN bank_accounts ba ON ba.id = cp.bank_account_id
             WHERE cp.invoice_id = :id AND cp.payment_type = 'advance'"
        );
        $advStmt->execute(['id' => $id]);
        $invoice['advance_payments'] = $advStmt->fetchAll();

        return $invoice;
    }

    private function ensurePaymentColumns(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $invCols = $this->pdo->query('DESCRIBE invoices')->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!in_array('advance_amount', $invCols, true)) {
                $this->pdo->exec('ALTER TABLE invoices ADD COLUMN advance_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 AFTER grand_total');
            }
            $ipCols = $this->pdo->query('DESCRIBE invoice_payments')->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!in_array('bank_account_id', $ipCols, true)) {
                $this->pdo->exec('ALTER TABLE invoice_payments ADD COLUMN bank_account_id INT NULL AFTER payment_method_id');
            }
            if (!in_array('is_advance', $ipCols, true)) {
                $this->pdo->exec('ALTER TABLE invoice_payments ADD COLUMN is_advance TINYINT(1) NOT NULL DEFAULT 0 AFTER bank_account_id');
            }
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

    private function requireValidBankAccountIfConfigured(?int $bankAccountId, string $label): void
    {
        $hasBank = (int) $this->pdo->query('SELECT COUNT(*) FROM bank_accounts WHERE is_active = 1 AND is_default_cash = 0')->fetchColumn();
        if ($hasBank === 0) {
            return;
        }
        if (!$bankAccountId) {
            throw new ValidationException("Please select a {$label}");
        }
        $chk = $this->pdo->prepare('SELECT id FROM bank_accounts WHERE id = :id AND is_active = 1');
        $chk->execute(['id' => $bankAccountId]);
        if (!$chk->fetchColumn()) {
            throw new ValidationException("Selected {$label} is invalid or inactive");
        }
    }

    private function adjustBankBalance(?int $bankAccountId, float $delta, int $paymentMethodId = 1): void
    {
        if (abs($delta) < 0.001) {
            return;
        }
        $targetId = $bankAccountId;
        if (!$targetId) {
            $pmStmt = $this->pdo->prepare('SELECT code FROM payment_methods WHERE id = :id');
            $pmStmt->execute(['id' => $paymentMethodId]);
            $code = (string) ($pmStmt->fetchColumn() ?: '');
            if ($code === 'cash') {
                $cashId = $this->pdo->query('SELECT id FROM bank_accounts WHERE is_default_cash = 1 AND is_active = 1 ORDER BY id ASC LIMIT 1')->fetchColumn();
                if ($cashId) {
                    $targetId = (int) $cashId;
                }
            }
        }
        if ($targetId) {
            $this->pdo->prepare('UPDATE bank_accounts SET balance = ROUND(balance + :delta, 2) WHERE id = :id')
                ->execute(['delta' => $delta, 'id' => $targetId]);
        }
    }
}
