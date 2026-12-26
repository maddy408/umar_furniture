<?php

declare(strict_types=1);

namespace App\Middleware;

use App\Controllers\PermissionController;
use App\Helpers\JwtHelper;
use App\Helpers\Response;

class AuthMiddleware
{
    /** @return array<string, mixed> */
    public static function authenticate(): array
    {
        $header = self::getAuthorizationHeader();

        if (!preg_match('/Bearer\s+(\S+)/i', $header, $matches)) {
            Response::error('Missing or malformed Authorization header', 401);
        }

        try {
            $claims = JwtHelper::verify($matches[1]);
        } catch (\Throwable $e) {
            Response::error('Invalid or expired token', 401);
        }

        $uid = (int) ($claims['uid'] ?? 0);
        if ($uid <= 0) {
            Response::error('Invalid token subject', 401);
        }

        $pdo = \get_pdo();
        $stmt = $pdo->prepare('SELECT id, username, full_name, role, is_active FROM users WHERE id = :id');
        $stmt->execute(['id' => $uid]);
        $user = $stmt->fetch();

        if (!$user || (int) $user['is_active'] !== 1) {
            Response::error('Account is inactive or not found', 401);
        }

        $claims['uid'] = (int) $user['id'];
        $claims['username'] = $user['username'];
        $claims['full_name'] = $user['full_name'];
        $claims['role'] = $user['role'];
        $claims['permissions'] = PermissionController::resolveForUser($pdo, (int) $user['id'], $user['role']);

        return $claims;
    }

    private static function getAuthorizationHeader(): string
    {
        if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
            return $_SERVER['HTTP_AUTHORIZATION'];
        }
        if (!empty($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
            return $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
        }
        if (function_exists('getallheaders')) {
            foreach (getallheaders() as $key => $value) {
                if (strtolower((string) $key) === 'authorization') {
                    return $value;
                }
            }
        }
        return '';
    }

    /** @param array<string, mixed> $claims @param array<int, string> $roles */
    public static function requireRole(array $claims, array $roles): void
    {
        if (!in_array($claims['role'] ?? '', $roles, true)) {
            Response::error('Forbidden — insufficient role', 403);
        }
    }
}
