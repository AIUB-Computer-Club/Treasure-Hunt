<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$pdo = db();

if ($method === 'GET' && $action === 'me') {
    $activeEvent = $pdo->query("SELECT id, title, subtitle, logo_data_url, status, clock_status, clock_started_at, duration_minutes, clock_paused_at, pause_elapsed_seconds FROM events WHERE status = 'active' LIMIT 1")->fetch();
    json_response([
        'ok' => true,
        'user' => $_SESSION['user'] ?? null,
        'activeEvent' => $activeEvent ?: null,
    ]);
}

if ($method !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$input = json_input();

if ($action === 'admin-login') {
    $username = trim($input['username'] ?? '');
    $password = (string) ($input['password'] ?? '');
    $stmt = $pdo->prepare('SELECT id, username, password_hash, role FROM admins WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $admin = $stmt->fetch();

    if (!$admin || !password_verify($password, $admin['password_hash'])) {
        json_response(['ok' => false, 'error' => 'Invalid admin credentials.'], 401);
    }

    $_SESSION['user'] = [
        'type' => 'admin',
        'id' => (int) $admin['id'],
        'username' => $admin['username'],
        'role' => $admin['role'],
    ];
    json_response(['ok' => true, 'user' => $_SESSION['user']]);
}

if ($action === 'team-login') {
    $teamId = trim($input['teamId'] ?? '');
    $password = (string) ($input['password'] ?? '');
    $deviceId = trim($input['deviceId'] ?? '');
    $deviceModel = trim($input['deviceModel'] ?? 'Browser');

    $activeEvent = $pdo->query("SELECT id, title FROM events WHERE status = 'active' LIMIT 1")->fetch();
    if (!$activeEvent) {
        json_response(['ok' => false, 'error' => 'No active Treasure Hunt event right now.'], 403);
    }

    $stmt = $pdo->prepare('SELECT id, event_id, name, password_hash, secret, device_id FROM teams WHERE event_id = ? AND LOWER(id) = LOWER(?) LIMIT 1');
    $stmt->execute([$activeEvent['id'], $teamId]);
    $team = $stmt->fetch();

    if (!$team || !password_verify($password, $team['password_hash'])) {
        json_response(['ok' => false, 'error' => 'Team ID or password is incorrect.'], 401);
    }

    // Single-Device Binding Check
    if ($deviceId !== '') {
        if ($team['device_id'] && $team['device_id'] !== $deviceId) {
            json_response([
                'ok' => false,
                'error' => 'This team is already bound to another device. Ask the Super Admin to unbind if your phone died.',
            ], 403);
        }
        if (!$team['device_id']) {
            $bindStmt = $pdo->prepare('UPDATE teams SET device_id = ?, device_model = ?, bound_at = ? WHERE event_id = ? AND id = ?');
            $bindStmt->execute([$deviceId, $deviceModel, time() * 1000, $activeEvent['id'], $team['id']]);
        }
    }

    $_SESSION['user'] = [
        'type' => 'team',
        'eventId' => $activeEvent['id'],
        'teamId' => $team['id'],
        'teamName' => $team['name'],
    ];
    json_response(['ok' => true, 'user' => $_SESSION['user']]);
}

if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
    }
    session_destroy();
    json_response(['ok' => true]);
}

json_response(['ok' => false, 'error' => 'Unknown auth action.'], 400);
