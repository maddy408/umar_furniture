<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use App\Services\AuditLogger;
use PDO;

class SettingsController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function show(): void
    {
        AuthMiddleware::authenticate();
        $stmt = $this->pdo->query('SELECT * FROM business_settings WHERE id = 1');
        Response::json($stmt->fetch());
    }

    public function update(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'settings.manage');
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        if (array_key_exists('business_type', $body) && !in_array($body['business_type'], ['mobile', 'furniture', 'food'], true)) {
            Response::error('Invalid business_type. Must be mobile, furniture, or food', 422);
        }
        if (array_key_exists('invoice_prefix', $body)) {
            $prefix = trim((string) $body['invoice_prefix']);
            if ($prefix === '' || strlen($prefix) > 10) {
                Response::error('invoice_prefix must be 1 to 10 characters', 422);
            }
            $body['invoice_prefix'] = $prefix;
        }
        if (array_key_exists('currency_symbol', $body)) {
            $sym = trim((string) $body['currency_symbol']);
            if ($sym === '' || mb_strlen($sym) > 5) {
                Response::error('currency_symbol must be 1 to 5 characters', 422);
            }
            $body['currency_symbol'] = $sym;
        }
        if (array_key_exists('low_stock_threshold', $body)) {
            if (!is_numeric($body['low_stock_threshold']) || (float) $body['low_stock_threshold'] < 0) {
                Response::error('low_stock_threshold must be a non-negative number', 422);
            }
        }
        if (array_key_exists('default_language', $body) && !in_array($body['default_language'], ['en', 'ta'], true)) {
            Response::error('Invalid default_language. Must be en or ta', 422);
        }
        if (array_key_exists('default_theme', $body) && !in_array($body['default_theme'], ['light', 'dark'], true)) {
            Response::error('Invalid default_theme. Must be light or dark', 422);
        }
        if (array_key_exists('receipt_paper_width', $body) && !in_array($body['receipt_paper_width'], ['58mm', '80mm', 'a5'], true)) {
            Response::error('Invalid receipt_paper_width. Must be 58mm, 80mm, or a5', 422);
        }
        if (array_key_exists('barcode_scanner_mode', $body) && !in_array($body['barcode_scanner_mode'], ['keyboard_wedge', 'camera'], true)) {
            Response::error('Invalid barcode_scanner_mode. Must be keyboard_wedge or camera', 422);
        }
        foreach (['tax_inclusive', 'auto_print_on_sale'] as $boolField) {
            if (array_key_exists($boolField, $body)) {
                $body[$boolField] = !empty($body[$boolField]) ? 1 : 0;
            }
        }

        $allowed = [
            'business_type', 'company_name', 'company_address', 'company_phone', 'company_gstin',
            'invoice_prefix', 'currency_symbol', 'tax_inclusive', 'low_stock_threshold',
            'default_language', 'default_theme',
            'receipt_paper_width', 'auto_print_on_sale', 'barcode_scanner_mode',
        ];
        $sets = [];
        $params = ['id' => 1];
        foreach ($allowed as $field) {
            if (array_key_exists($field, $body)) {
                $sets[] = "$field = :$field";
                $params[$field] = $body[$field];
            }
        }

        if (!empty($sets)) {
            $sql = 'UPDATE business_settings SET ' . implode(', ', $sets) . ' WHERE id = :id';
            $this->pdo->prepare($sql)->execute($params);
            AuditLogger::log($this->pdo, $claims, 'update', 'business_settings', 1, array_intersect_key($body, array_flip($allowed)));
        }

        $stmt = $this->pdo->query('SELECT * FROM business_settings WHERE id = 1');
        Response::json($stmt->fetch());
    }

    /** GET /api/settings/attribute-fields?business_type=mobile */
    public function attributeFields(): void
    {
        AuthMiddleware::authenticate();
        $businessType = $_GET['business_type'] ?? null;

        if ($businessType) {
            $stmt = $this->pdo->prepare(
                'SELECT * FROM business_attribute_fields WHERE business_type = :bt ORDER BY sort_order ASC'
            );
            $stmt->execute(['bt' => $businessType]);
        } else {
            $stmt = $this->pdo->query('SELECT * FROM business_attribute_fields ORDER BY business_type, sort_order ASC');
        }

        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['options'] = $row['options'] ? json_decode((string) $row['options'], true) : null;
            $row['is_required'] = (bool) $row['is_required'];
            $row['is_variant_attribute'] = (bool) $row['is_variant_attribute'];
        }
        Response::json($rows);
    }
}
