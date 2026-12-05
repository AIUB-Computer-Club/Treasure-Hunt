<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$pdo = db();

if ($method === 'GET' && $action === 'events') {
    require_auth('admin');
    $events = $pdo->query('SELECT * FROM events ORDER BY created_at DESC')->fetchAll();
    json_response(['ok' => true, 'events' => $events]);
}

if ($method === 'GET' && $action === 'admins') {
    require_admin_role('super');
    $admins = $pdo->query('SELECT id, username, role, created_at FROM admins ORDER BY id ASC')->fetchAll();
    json_response(['ok' => true, 'admins' => $admins]);
}

if ($method !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$input = json_input();

if ($action === 'create-admin') {
    require_admin_role('super');
    $username = trim($input['username'] ?? '');
    $password = (string) ($input['password'] ?? '');
    $role = ($input['role'] ?? 'operator') === 'super' ? 'super' : 'operator';

    if ($username === '' || strlen($password) < 6) {
        json_response(['ok' => false, 'error' => 'Username and password (min 6 chars) are required.'], 400);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $stmt = $pdo->prepare('
        INSERT INTO admins (username, password_hash, role)
        VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role)
    ');
    $stmt->execute([$username, $hash, $role]);
    json_response(['ok' => true]);
}

if ($action === 'delete-admin') {
    $current = require_admin_role('super');
    $id = (int) ($input['id'] ?? 0);
    if ($id <= 0) {
        json_response(['ok' => false, 'error' => 'Invalid admin ID.'], 400);
    }
    if ($id === (int) ($current['id'] ?? 0)) {
        json_response(['ok' => false, 'error' => 'You cannot delete your own active account.'], 400);
    }
    $stmt = $pdo->prepare('DELETE FROM admins WHERE id = ?');
    $stmt->execute([$id]);
    json_response(['ok' => true]);
}

if ($action === 'verify-finish') {
    require_auth('admin'); // Allowed for both super and operator
    $eventId = trim($input['eventId'] ?? '');
    $teamId = trim($input['teamId'] ?? '');
    $secretWord = strtoupper(trim($input['secretWord'] ?? ''));
    $isCorrect = !empty($input['isCorrect']) ? 1 : 0;
    $verifiedAt = (int) ($input['verifiedAt'] ?? time() * 1000);

    if (!$eventId || !$teamId || !$secretWord) {
        json_response(['ok' => false, 'error' => 'Missing required verification fields.'], 400);
    }

    $stmt = $pdo->prepare('
        INSERT INTO verified_finishes (event_id, team_id, secret_word, is_correct, verified_at)
        VALUES (?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE secret_word = VALUES(secret_word), is_correct = VALUES(is_correct), verified_at = VALUES(verified_at)
    ');
    $stmt->execute([$eventId, $teamId, $secretWord, $isCorrect, $verifiedAt]);
    json_response(['ok' => true]);
}

if ($action === 'unbind-device') {
    require_admin_role('super');
    $eventId = trim($input['eventId'] ?? '');
    $teamId = trim($input['teamId'] ?? '');
    if (!$eventId || !$teamId) {
        json_response(['ok' => false, 'error' => 'eventId and teamId required.'], 400);
    }
    $stmt = $pdo->prepare('UPDATE teams SET device_id = NULL, device_model = NULL, bound_at = NULL WHERE event_id = ? AND id = ?');
    $stmt->execute([$eventId, $teamId]);
    json_response(['ok' => true]);
}

if ($action === 'activate-event') {
    require_admin_role('super');
    $eventId = trim($input['eventId'] ?? '');
    if (!$eventId) {
        json_response(['ok' => false, 'error' => 'eventId required.'], 400);
    }
    $pdo->beginTransaction();
    try {
        $pdo->exec("UPDATE events SET status = 'archived' WHERE status = 'active'");
        $stmt = $pdo->prepare("UPDATE events SET status = 'active' WHERE id = ?");
        $stmt->execute([$eventId]);
        $pdo->commit();
        json_response(['ok' => true]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        json_response(['ok' => false, 'error' => 'Failed to activate event.'], 500);
    }
}

json_response(['ok' => false, 'error' => 'Unknown admin action.'], 400);
