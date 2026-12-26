<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use App\Services\AuditLogger;
use PDO;

class UserController
{
    private const VALID_ROLES = ['admin', 'manager', 'cashier'];

    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        $stmt = $this->pdo->query('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id');
        Response::json($stmt->fetchAll());
    }

    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $username = trim((string) ($body['username'] ?? ''));
        $password = (string) ($body['password'] ?? '');
        $fullName = trim((string) ($body['full_name'] ?? ''));

        if ($username === '' || $password === '' || $fullName === '') {
            Response::error('username, password and full_name are required', 422);
        }
        if (strlen($password) < 6) {
            Response::error('Password must be at least 6 characters', 422);
        }

        $role = $body['role'] ?? 'cashier';
        if (!in_array($role, self::VALID_ROLES, true)) {
            Response::error('Invalid role. Must be admin, manager, or cashier', 422);
        }

        $exists = $this->pdo->prepare('SELECT id FROM users WHERE username = :u');
        $exists->execute(['u' => $username]);
        if ($exists->fetch()) {
            Response::error('Username already exists', 422);
        }

        $stmt = $this->pdo->prepare(
            'INSERT INTO users (username, password_hash, full_name, role, is_active) VALUES (:username, :hash, :full_name, :role, :is_active)'
        );
        $stmt->execute([
            'username' => $username,
            'hash' => password_hash($password, PASSWORD_BCRYPT),
            'full_name' => $fullName,
            'role' => $role,
            'is_active' => isset($body['is_active']) ? ((int) $body['is_active'] ? 1 : 0) : 1,
        ]);
        $id = (int) $this->pdo->lastInsertId();
        AuditLogger::log($this->pdo, $claims, 'create', 'users', $id, ['username' => $username, 'role' => $role]);
        Response::json(['id' => $id], 201);
    }

    public function update(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid user ID', 422);
        }

        $existingStmt = $this->pdo->prepare('SELECT id, full_name, role, is_active FROM users WHERE id = :id');
        $existingStmt->execute(['id' => (int) $id]);
        $existing = $existingStmt->fetch();
        if (!$existing) {
            Response::error('User not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $fullName = array_key_exists('full_name', $body)
            ? trim((string) $body['full_name'])
            : $existing['full_name'];
        if ($fullName === '') {
            Response::error('full_name cannot be empty', 422);
        }

        $role = array_key_exists('role', $body) ? (string) $body['role'] : $existing['role'];
        if (!in_array($role, self::VALID_ROLES, true)) {
            Response::error('Invalid role. Must be admin, manager, or cashier', 422);
        }

        $isActiveVal = (int) $existing['is_active'];
        if (array_key_exists('is_active', $body)) {
            $isActiveVal = ($body['is_active'] === true || $body['is_active'] === 1 || $body['is_active'] === '1') ? 1 : 0;
        }
        if ((int) $id === (int) $claims['uid'] && $isActiveVal === 0) {
            Response::error('You cannot deactivate your own account', 422);
        }

        $sets = ['full_name = :full_name', 'role = :role', 'is_active = :is_active'];
        $params = [
            'full_name' => $fullName,
            'role' => $role,
            'is_active' => $isActiveVal,
            'id' => (int) $id,
        ];
        if (!empty($body['password'])) {
            if (strlen((string) $body['password']) < 6) {
                Response::error('Password must be at least 6 characters', 422);
            }
            $sets[] = 'password_hash = :password_hash';
            $params['password_hash'] = password_hash((string) $body['password'], PASSWORD_BCRYPT);
        }

        $sql = 'UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = :id';
        $this->pdo->prepare($sql)->execute($params);
        AuditLogger::log($this->pdo, $claims, 'update', 'users', (int) $id, ['role' => $role, 'is_active' => $isActiveVal]);
        Response::json(['ok' => true]);
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        if (!ctype_digit($id) || (int) $id <= 0) {
            Response::error('Invalid user ID', 422);
        }
        if ((int) $id === (int) $claims['uid']) {
            Response::error('You cannot deactivate your own account', 422);
        }
        $stmt = $this->pdo->prepare('UPDATE users SET is_active = 0 WHERE id = :id');
        $stmt->execute(['id' => (int) $id]);
        if ($stmt->rowCount() === 0) {
            Response::error('User not found', 404);
        }
        AuditLogger::log($this->pdo, $claims, 'delete', 'users', (int) $id);
        Response::json(['ok' => true]);
    }
}
