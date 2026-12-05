<?php
// Shared setup for every API endpoint and CLI tool. Direct HTTP access to private/ is denied.

$configFile = file_exists(__DIR__ . '/config.php') ? __DIR__ . '/config.php' : __DIR__ . '/config.example.php';
require_once $configFile;

const APP_TIMEZONE = 'Asia/Dhaka';
date_default_timezone_set(APP_TIMEZONE);
const SESSION_LIFETIME_SECONDS = 12 * 3600; // 12 hours

if (PHP_SAPI !== 'cli') {
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: same-origin');

    set_exception_handler(function ($error) {
        error_log('[treasure_hunt] ' . $error->getMessage());
        if (!headers_sent()) {
            http_response_code(500);
            header('Content-Type: application/json; charset=utf-8');
        }
        echo json_encode(['ok' => false, 'error' => 'Internal server error.']);
        exit;
    });

    // Store sessions in private/data/sessions so shared hosting cleaners don't expire logins mid-event
    $sessionDir = __DIR__ . '/data/sessions';
    if (!is_dir($sessionDir)) {
        @mkdir($sessionDir, 0700, true);
    }
    if (is_dir($sessionDir) && is_writable($sessionDir)) {
        session_save_path($sessionDir);
    }
    ini_set('session.gc_maxlifetime', (string) SESSION_LIFETIME_SECONDS);
    ini_set('session.cookie_lifetime', (string) SESSION_LIFETIME_SECONDS);

    if (session_status() === PHP_SESSION_NONE) {
        session_start([
            'cookie_lifetime' => SESSION_LIFETIME_SECONDS,
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
        ]);
    }
}

function db(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', DB_HOST, DB_PORT, DB_NAME);
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ];

    $pdo = new PDO($dsn, DB_USER, DB_PASSWORD, $options);
    return $pdo;
}

function sign_auth_token(array $payload, int $ttlSeconds = SESSION_LIFETIME_SECONDS): string {
    $data = $payload;
    $data['exp'] = time() + $ttlSeconds;
    $encoded = rtrim(strtr(base64_encode(json_encode($data)), '+/', '-_'), '=');
    $sig = hash_hmac('sha256', $encoded, QR_SALT);
    return $encoded . '.' . $sig;
}

function verify_auth_token(string $token): ?array {
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) return null;
    [$encoded, $sig] = $parts;
    $expected = hash_hmac('sha256', $encoded, QR_SALT);
    if (!hash_equals($expected, $sig)) return null;
    $json = base64_decode(strtr($encoded, '-_', '+/'));
    $data = json_decode($json, true);
    if (!is_array($data) || ($data['exp'] ?? 0) < time()) return null;
    return $data;
}

function json_input(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function json_response(array $data, int $status = 200): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function require_auth(?string $requiredType = null): array {
    $user = $_SESSION['user'] ?? null;
    if (!$user) {
        json_response(['ok' => false, 'error' => 'Authentication required.'], 401);
    }
    if ($requiredType && ($user['type'] ?? '') !== $requiredType) {
        json_response(['ok' => false, 'error' => 'Forbidden.'], 403);
    }
    return $user;
}

function require_admin_role(string $role = 'super'): array {
    $user = require_auth('admin');
    if (($user['role'] ?? '') !== $role) {
        json_response(['ok' => false, 'error' => 'Super Admin permission required.'], 403);
    }
    return $user;
}
