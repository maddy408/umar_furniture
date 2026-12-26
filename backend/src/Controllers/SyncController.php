<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Helpers\ValidationException;
use App\Middleware\AuthMiddleware;
use PDO;

/**
 * Batch endpoint for the offline outbox. Each queued operation is applied
 * independently and idempotently (by its own uuid) so a partial failure
 * never blocks the rest of the batch, and a retried batch never double-applies.
 */
class SyncController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function push(): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $operations = $body['operations'] ?? [];

        $products = new ProductController($this->pdo);
        $invoices = new InvoiceController($this->pdo);
        $purchases = new PurchaseController($this->pdo);
        $customers = new CustomerController($this->pdo);
        $suppliers = new SupplierController($this->pdo);
        $stock = new StockController($this->pdo);
        $ledger = new LedgerEntryController($this->pdo);
        $vanOrders = new VanOrderController($this->pdo);
        $dayReturns = new DayReturnController($this->pdo);
        $orders = new OrderController($this->pdo);
        $vanStock = new VanStockController($this->pdo);
        $heldBills = new HeldBillController($this->pdo);

        $results = [];
        foreach ($operations as $op) {
            $clientId = $op['client_id'] ?? $op['uuid'] ?? null;
            $type = $op['type'] ?? '';
            $payload = $op['payload'] ?? [];

            try {
                [$data, $status] = match ($type) {
                    'product' => $products->createFromSync($payload, $claims),
                    'invoice' => $invoices->createFromSync($payload, $claims),
                    'purchase' => $purchases->createFromSync($payload, $claims),
                    'customer' => $customers->createFromSync($payload, $claims),
                    'supplier' => $suppliers->createFromSync($payload, $claims),
                    'stock_adjustment' => $stock->adjustFromSync($payload, $claims),
                    'expense' => $ledger->createFromSync('expenses', $payload, $claims),
                    'income' => $ledger->createFromSync('income', $payload, $claims),
                    'van_order' => $vanOrders->createFromSync($payload, $claims),
                    'day_return' => $dayReturns->createFromSync($payload, $claims),
                    'order' => $orders->createFromSync($payload, $claims),
                    'van_stock_adjustment' => $vanStock->adjustFromSync($payload, $claims),
                    'customer_payment' => $customers->recordPaymentFromSync((string) ($payload['customer_id'] ?? ''), $payload, $claims),
                    'supplier_payment' => $suppliers->recordPaymentFromSync((string) ($payload['supplier_id'] ?? ''), $payload, $claims),
                    'held_bill' => $heldBills->createFromSync($payload, $claims),
                    'delete_held_bill' => $heldBills->destroyFromSync($payload),
                    default => throw new ValidationException("Unknown sync operation type: {$type}"),
                };
                $results[] = [
                    'client_id' => $clientId,
                    'type' => $type,
                    'status' => 'applied',
                    'http_status' => $status,
                    'data' => $data,
                ];
            } catch (ValidationException $e) {
                $results[] = ['client_id' => $clientId, 'type' => $type, 'status' => 'failed', 'error' => $e->getMessage()];
            } catch (\Throwable $e) {
                $results[] = ['client_id' => $clientId, 'type' => $type, 'status' => 'failed', 'error' => $e->getMessage()];
            }
        }

        Response::json(['results' => $results, 'synced_at' => date('c')]);
    }

    /** GET /api/sync/pull?since=2026-01-01T00:00:00 — deltas for the offline cache. */
    public function pull(): void
    {
        AuthMiddleware::authenticate();
        $since = $_GET['since'] ?? '1970-01-01 00:00:00';

        $products = $this->pdo->prepare('SELECT * FROM products WHERE updated_at > :since');
        $products->execute(['since' => $since]);
        $productRows = $products->fetchAll();
        foreach ($productRows as &$row) {
            $row['attributes'] = $row['attributes'] ? json_decode((string) $row['attributes'], true) : [];
        }

        $customers = $this->pdo->prepare('SELECT * FROM customers WHERE created_at > :since');
        $customers->execute(['since' => $since]);

        $suppliers = $this->pdo->prepare('SELECT * FROM suppliers WHERE created_at > :since');
        $suppliers->execute(['since' => $since]);

        $settings = $this->pdo->query('SELECT * FROM business_settings WHERE id = 1')->fetch();

        // Masters change rarely and have no updated_at column — cheap enough
        // to send in full every pull so offline screens always have the
        // current category/brand/unit/tax/payment-method lists to pick from.
        $categories = $this->pdo->query('SELECT * FROM categories')->fetchAll();
        $brands = $this->pdo->query('SELECT * FROM brands')->fetchAll();
        $units = $this->pdo->query('SELECT * FROM units')->fetchAll();
        $taxRates = $this->pdo->query('SELECT * FROM tax_rates')->fetchAll();
        $paymentMethods = $this->pdo->query('SELECT * FROM payment_methods')->fetchAll();
        $vehicles = $this->pdo->query('SELECT * FROM vehicles')->fetchAll();
        $bankAccounts = [];
        try {
            $bankAccounts = $this->pdo->query('SELECT * FROM bank_accounts ORDER BY is_default_cash DESC, id ASC')->fetchAll();
        } catch (\Throwable) {}

        Response::json([
            'server_time' => date('c'),
            'products' => $productRows,
            'customers' => $customers->fetchAll(),
            'suppliers' => $suppliers->fetchAll(),
            'categories' => $categories,
            'brands' => $brands,
            'units' => $units,
            'tax_rates' => $taxRates,
            'payment_methods' => $paymentMethods,
            'vehicles' => $vehicles,
            'bank_accounts' => $bankAccounts,
            'settings' => $settings,
        ]);
    }
}
