<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use App\Services\AuditLogger;
use PDO;

class PermissionController
{
    public function __construct(private PDO $pdo)
    {
    }

    /**
     * Role default permissions, adjusted by any per-user overrides.
     *
     * @return array<int, string>
     */
    public static function resolveForUser(PDO $pdo, int $userId, string $role): array
    {
        $roleStmt = $pdo->prepare('SELECT permission_code FROM role_permissions WHERE role = :role');
        $roleStmt->execute(['role' => $role]);
        $codes = array_flip($roleStmt->fetchAll(PDO::FETCH_COLUMN));

        $overrideStmt = $pdo->prepare('SELECT permission_code, allowed FROM user_permission_overrides WHERE user_id = :uid');
        $overrideStmt->execute(['uid' => $userId]);
        foreach ($overrideStmt->fetchAll() as $row) {
            if ((int) $row['allowed'] === 1) {
                $codes[$row['permission_code']] = true;
            } else {
                unset($codes[$row['permission_code']]);
            }
        }

        return array_values(array_keys($codes));
    }

    /** GET /api/permissions — the full catalog, for building the matrix UI. */
    public function index(): void
    {
        AuthMiddleware::authenticate();
        $stmt = $this->pdo->query('SELECT * FROM permissions ORDER BY category, sort_order');
        Response::json($stmt->fetchAll());
    }

    /** GET /api/role-permissions — {admin:[...], manager:[...], cashier:[...]} */
    public function roleMatrix(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');

        $stmt = $this->pdo->query('SELECT role, permission_code FROM role_permissions');
        $matrix = ['admin' => [], 'manager' => [], 'cashier' => []];
        foreach ($stmt->fetchAll() as $row) {
            $matrix[$row['role']][] = $row['permission_code'];
        }
        Response::json($matrix);
    }

    /** PUT /api/role-permissions — body: {role, permission_code, allowed} toggles one cell. */
    public function updateRoleMatrix(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        $body = json_decode(file_get_contents('php://input'), true) ?? [];

        $role = $body['role'] ?? '';
        $code = $body['permission_code'] ?? '';
        if (!in_array($role, ['admin', 'manager', 'cashier'], true) || $code === '') {
            Response::error('role and permission_code are required', 422);
        }
        if ($role === 'admin') {
            Response::error('The admin role always has every permission', 422);
        }

        $permCheck = $this->pdo->prepare('SELECT 1 FROM permissions WHERE code = :code');
        $permCheck->execute(['code' => $code]);
        if (!$permCheck->fetchColumn()) {
            Response::error('Invalid permission_code', 422);
        }

        $allowed = !empty($body['allowed']);
        if ($allowed) {
            $this->pdo->prepare('INSERT IGNORE INTO role_permissions (role, permission_code) VALUES (:role, :code)')
                ->execute(['role' => $role, 'code' => $code]);
        } else {
            $this->pdo->prepare('DELETE FROM role_permissions WHERE role = :role AND permission_code = :code')
                ->execute(['role' => $role, 'code' => $code]);
        }

        AuditLogger::log($this->pdo, $claims, $allowed ? 'grant' : 'revoke', 'role_permissions', null, [
            'role' => $role,
            'permission_code' => $code,
            'allowed' => $allowed,
        ]);

        Response::json(['ok' => true]);
    }

    /** GET /api/users/{id}/permissions — role defaults + this user's overrides. */
    public function userOverrides(string $userId): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');

        if (!ctype_digit($userId) || (int) $userId <= 0) {
            Response::error('Invalid user ID', 422);
        }
        $userStmt = $this->pdo->prepare('SELECT id FROM users WHERE id = :uid');
        $userStmt->execute(['uid' => (int) $userId]);
        if (!$userStmt->fetchColumn()) {
            Response::error('User not found', 404);
        }

        $stmt = $this->pdo->prepare('SELECT permission_code, allowed FROM user_permission_overrides WHERE user_id = :uid');
        $stmt->execute(['uid' => (int) $userId]);
        Response::json($stmt->fetchAll());
    }

    /** PUT /api/users/{id}/permissions — body: {permission_code, allowed: true|false|null}. null clears the override. */
    public function setUserOverride(string $userId): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'users.manage');
        if (!ctype_digit($userId) || (int) $userId <= 0) {
            Response::error('Invalid user ID', 422);
        }
        $userStmt = $this->pdo->prepare('SELECT id, role FROM users WHERE id = :uid');
        $userStmt->execute(['uid' => (int) $userId]);
        $targetUser = $userStmt->fetch();
        if (!$targetUser) {
            Response::error('User not found', 404);
        }

        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        $code = trim((string) ($body['permission_code'] ?? ''));
        if ($code === '') {
            Response::error('permission_code is required', 422);
        }
        $permCheck = $this->pdo->prepare('SELECT 1 FROM permissions WHERE code = :code');
        $permCheck->execute(['code' => $code]);
        if (!$permCheck->fetchColumn()) {
            Response::error('Invalid permission_code', 422);
        }

        if (!array_key_exists('allowed', $body) || $body['allowed'] === null) {
            $this->pdo->prepare('DELETE FROM user_permission_overrides WHERE user_id = :uid AND permission_code = :code')
                ->execute(['uid' => (int) $userId, 'code' => $code]);
            $action = 'clear';
            $allowedVal = null;
        } else {
            $allowedVal = !empty($body['allowed']) ? 1 : 0;
            if ($targetUser['role'] === 'admin' && $allowedVal === 0) {
                Response::error('Cannot revoke permissions from an admin user', 422);
            }
            $this->pdo->prepare(
                'INSERT INTO user_permission_overrides (user_id, permission_code, allowed) VALUES (:uid, :code, :allowed)
                 ON DUPLICATE KEY UPDATE allowed = :allowed2'
            )->execute([
                'uid' => (int) $userId,
                'code' => $code,
                'allowed' => $allowedVal,
                'allowed2' => $allowedVal,
            ]);
            $action = $allowedVal === 1 ? 'grant' : 'revoke';
        }

        AuditLogger::log($this->pdo, $claims, $action, 'user_permission_overrides', (int) $userId, [
            'permission_code' => $code,
            'allowed' => $allowedVal,
        ]);

        Response::json(['ok' => true]);
    }
}
