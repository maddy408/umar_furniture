<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use PDO;

class CategoryController
{
    private const VALID_BUSINESS_TYPES = ['mobile', 'furniture', 'food'];

    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        AuthMiddleware::authenticate();
        $cols = $this->pdo->query('DESCRIBE categories')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $hasActive = in_array('is_active', $cols, true);

        $where = 'WHERE 1=1';
        $params = [];
        if (!empty($_GET['business_type'])) {
            $where .= ' AND business_type = :bt';
            $params['bt'] = $_GET['business_type'];
        }
        if ($hasActive && isset($_GET['is_active']) && $_GET['is_active'] !== '') {
            $where .= ' AND is_active = :ia';
            $params['ia'] = (int) $_GET['is_active'];
        }
        $stmt = $this->pdo->prepare("SELECT * FROM categories {$where} ORDER BY business_type, name");
        $stmt->execute($params);
        Response::json($stmt->fetchAll());
    }

    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'products.manage');
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $name = trim((string) ($body['name'] ?? ''));
        $bt = (string) ($body['business_type'] ?? '');

        if ($name === '' || $bt === '') {
            Response::error('name and business_type are required', 422);
        }
        if (!in_array($bt, self::VALID_BUSINESS_TYPES, true)) {
            Response::error('Invalid business_type. Must be mobile, furniture, or food', 422);
        }

        $parentId = !empty($body['parent_id']) ? (int) $body['parent_id'] : null;
        if ($parentId !== null) {
            $pChk = $this->pdo->prepare('SELECT id FROM categories WHERE id = :pid');
            $pChk->execute(['pid' => $parentId]);
            if (!$pChk->fetchColumn()) {
                Response::error('Parent category not found', 422);
            }
        }

        $dup = $this->pdo->prepare(
            'SELECT id FROM categories WHERE business_type = :bt AND LOWER(name) = LOWER(:name) AND COALESCE(parent_id, 0) = :pid'
        );
        $dup->execute(['bt' => $bt, 'name' => $name, 'pid' => $parentId ?? 0]);
        if ($dup->fetchColumn()) {
            Response::error('Category already exists for this business type', 422);
        }

        $cols = $this->pdo->query('DESCRIBE categories')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $fields = ['business_type', 'name'];
        $values = [':bt', ':name'];
        $params = ['bt' => $bt, 'name' => $name];

        if (in_array('parent_id', $cols, true)) {
            $fields[] = 'parent_id';
            $values[] = ':parent_id';
            $params['parent_id'] = $parentId;
        }

        if (in_array('is_active', $cols, true)) {
            $fields[] = 'is_active';
            $values[] = ':is_active';
            $params['is_active'] = isset($body['is_active']) ? ((int) $body['is_active'] ? 1 : 0) : 1;
        }

        $sql = 'INSERT INTO categories (' . implode(', ', $fields) . ') VALUES (' . implode(', ', $values) . ')';
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        Response::json(['id' => (int) $this->pdo->lastInsertId()], 201);
    }

    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'products.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid category ID', 422);
        }
        $catId = (int) $id;

        $existingStmt = $this->pdo->prepare('SELECT * FROM categories WHERE id = :id');
        $existingStmt->execute(['id' => $catId]);
        $existing = $existingStmt->fetch();
        if (!$existing) {
            Response::error('Category not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $name = array_key_exists('name', $body) ? trim((string) $body['name']) : $existing['name'];
        if ($name === '') {
            Response::error('Category name cannot be empty', 422);
        }

        $bt = array_key_exists('business_type', $body) ? (string) $body['business_type'] : $existing['business_type'];
        if (!in_array($bt, self::VALID_BUSINESS_TYPES, true)) {
            Response::error('Invalid business_type. Must be mobile, furniture, or food', 422);
        }

        $parentId = array_key_exists('parent_id', $body)
            ? (!empty($body['parent_id']) ? (int) $body['parent_id'] : null)
            : ($existing['parent_id'] !== null ? (int) $existing['parent_id'] : null);

        if ($parentId !== null) {
            if ($parentId === $catId) {
                Response::error('Category cannot be its own parent', 422);
            }
            $pChk = $this->pdo->prepare('SELECT id FROM categories WHERE id = :pid');
            $pChk->execute(['pid' => $parentId]);
            if (!$pChk->fetchColumn()) {
                Response::error('Parent category not found', 422);
            }
        }

        $dup = $this->pdo->prepare(
            'SELECT id FROM categories WHERE business_type = :bt AND LOWER(name) = LOWER(:name) AND COALESCE(parent_id, 0) = :pid AND id != :id'
        );
        $dup->execute(['bt' => $bt, 'name' => $name, 'pid' => $parentId ?? 0, 'id' => $catId]);
        if ($dup->fetchColumn()) {
            Response::error('Category already exists for this business type', 422);
        }

        $cols = $this->pdo->query('DESCRIBE categories')->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $sets = ['name = :name', 'business_type = :bt'];
        $params = [
            'name' => $name,
            'bt' => $bt,
            'id' => $catId,
        ];

        if (in_array('parent_id', $cols, true)) {
            $sets[] = 'parent_id = :parent_id';
            $params['parent_id'] = $parentId;
        }

        if (in_array('is_active', $cols, true)) {
            $isActive = array_key_exists('is_active', $body)
                ? ((int) $body['is_active'] ? 1 : 0)
                : (int) ($existing['is_active'] ?? 1);
            $sets[] = 'is_active = :is_active';
            $params['is_active'] = $isActive;
        }

        $sql = 'UPDATE categories SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        Response::json(['ok' => true]);
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'products.manage');
        $this->pdo->prepare('DELETE FROM categories WHERE id = :id')->execute(['id' => $id]);
        Response::json(['ok' => true]);
    }
}
