<?php

declare(strict_types=1);

namespace App\Middleware;

class CorsMiddleware
{
    public static function handle(): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        $envOrigins = getenv('CORS_ALLOWED_ORIGINS') ?: ($_ENV['CORS_ALLOWED_ORIGINS'] ?? '');
        $configured = $envOrigins !== ''
            ? array_filter(array_map('trim', explode(',', $envOrigins)))
            : [];
        $devDefaults = [
            'http://localhost:5175',
            'http://127.0.0.1:5175',
            'http://localhost:5179',
            'http://127.0.0.1:5179',
            'http://localhost:4173',
            'http://127.0.0.1:4173',
        ];
        $allowedOrigins = array_unique(array_merge($devDefaults, $configured));

        header('Vary: Origin');
        if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Access-Control-Allow-Credentials: true');
        }
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Authorization');

        if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
    }
}
