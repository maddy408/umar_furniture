<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Helpers\UuidHelper;
use App\Middleware\AuthMiddleware;
use App\Middleware\PermissionMiddleware;
use PDO;

class HeldBillController
{
    public function __construct(private PDO $pdo)
    {
    }

    public function index(): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        $stmt = $this->pdo->query(
            'SELECT h.*, c.name AS customer_name FROM held_bills h
             LEFT JOIN customers c ON c.id = h.customer_id ORDER BY h.created_at DESC'
        );
        $rows = $stmt->fetchAll();
        foreach ($rows as &$row) {
            $row['payload'] = json_decode((string) $row['payload'], true);
        }
        Response::json($rows);
    }

    /** Idempotent by uuid — safe to replay from the offline outbox. */
    public function store(): void
    {
        $claims = AuthMiddleware::authenticate();
        $body = json_decode(file_get_contents('php://input'), true) ?? [];
        [$result, $status] = $this->createFromSync($body, $claims);
        Response::json($result, $status);
    }

    /** @param array<string, mixed> $body @param array<string, mixed> $claims @return array{0: array<string, mixed>, 1: int} */
    public function createFromSync(array $body, array $claims): array
    {
        PermissionMiddleware::requireOrThrow($claims, 'pos.access');
        $uuid = $body['uuid'] ?? UuidHelper::v4();

        $existing = $this->pdo->prepare('SELECT id FROM held_bills WHERE uuid = :uuid');
        $existing->execute(['uuid' => $uuid]);
        if ($row = $existing->fetch()) {
            return [['id' => $row['id'], 'uuid' => $uuid], 200];
        }

        $stmt = $this->pdo->prepare(
            'INSERT INTO held_bills (uuid, label, customer_id, payload, user_id)
             VALUES (:uuid, :label, :customer_id, :payload, :user_id)'
        );
        $stmt->execute([
            'uuid' => $uuid,
            'label' => $body['label'] ?? null,
            'customer_id' => $body['customer_id'] ?? null,
            'payload' => json_encode($body['payload'] ?? [], JSON_UNESCAPED_UNICODE),
            'user_id' => $claims['uid'],
        ]);
        return [['id' => (int) $this->pdo->lastInsertId(), 'uuid' => $uuid], 201];
    }

    public function destroy(string $id): void
    {
        $claims = AuthMiddleware::authenticate();
        PermissionMiddleware::require($claims, 'pos.access');
        [$result, $status] = $this->destroyFromSync(['uuid' => $id]);
        Response::json($result, $status);
    }

    /** @param array<string, mixed> $body @return array{0: array<string, mixed>, 1: int} */
    public function destroyFromSync(array $body): array
    {
        $id = $body['uuid'] ?? $body['id'] ?? null;
        if (!$id) {
            throw new \RuntimeException('uuid is required');
        }
        $where = ctype_digit((string) $id) ? 'id = :id' : 'uuid = :id';
        $this->pdo->prepare("DELETE FROM held_bills WHERE {$where}")->execute(['id' => $id]);
        return [['ok' => true], 200];
    }
}
