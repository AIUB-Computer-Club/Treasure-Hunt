<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

$pdo = db();
$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'POST' && $action === 'set-ready') {
    $user = require_auth('team');
    $input = json_input();
    $isReady = !empty($input['ready']);
    $readyAt = $isReady ? (int) round(microtime(true) * 1000) : null;

    $stmt = $pdo->prepare('UPDATE teams SET ready_at = ? WHERE event_id = ? AND id = ?');
    $stmt->execute([$readyAt, $user['eventId'], $user['teamId']]);
    json_response(['ok' => true, 'readyAt' => $readyAt]);
}

$ev = $pdo->query("SELECT id, title, subtitle, logo_data_url, status, clock_status, clock_started_at, duration_minutes, clock_paused_at, pause_elapsed_seconds FROM events WHERE status = 'active' LIMIT 1")->fetch();

if (!$ev) {
    json_response(['ok' => true, 'activeEvent' => null]);
}

$eid = $ev['id'];
$mStmt = $pdo->prepare('SELECT id, name, sort_order AS `order` FROM missions WHERE event_id = ? ORDER BY sort_order ASC, id ASC');
$mStmt->execute([$eid]);
$missions = array_map(fn($m) => ['id' => (int)$m['id'], 'name' => $m['name'], 'order' => (int)$m['order']], $mStmt->fetchAll());

$responseEvent = [
    'id' => $ev['id'],
    'title' => $ev['title'],
    'subtitle' => $ev['subtitle'],
    'logoDataUrl' => $ev['logo_data_url'] ?: '/brand/acc-logo.png',
    'status' => $ev['status'],
    'missions' => $missions,
    'gameClock' => [
        'status' => $ev['clock_status'],
        'startedAt' => $ev['clock_started_at'] ? (int)$ev['clock_started_at'] : null,
        'durationMinutes' => (int)$ev['duration_minutes'],
        'pausedAt' => $ev['clock_paused_at'] ? (int)$ev['clock_paused_at'] : null,
        'pauseElapsedSeconds' => (int)$ev['pause_elapsed_seconds'],
    ],
];

$user = $_SESSION['user'] ?? null;
if ($user && ($user['type'] ?? '') === 'team' && ($user['eventId'] ?? '') === $eid) {
    $tid = $user['teamId'];
    $tStmt = $pdo->prepare('SELECT id, name, secret, ready_at, members_json FROM teams WHERE event_id = ? AND id = ? LIMIT 1');
    $tStmt->execute([$eid, $tid]);
    $t = $tStmt->fetch();

    if ($t) {
        $cStmt = $pdo->prepare('SELECT mission_id FROM team_completions WHERE event_id = ? AND team_id = ? ORDER BY scanned_at ASC');
        $cStmt->execute([$eid, $tid]);
        $completed = array_map(fn($r) => (int)$r['mission_id'], $cStmt->fetchAll());

        $allocs = [];
        $riddleBankSafe = [];

        // Only reveal unlocked mission riddles after kickoff (never before kickoff, never locked future riddles, and never answer locations!)
        if ($ev['clock_status'] !== 'idle' && !empty($missions)) {
            $unlockedCount = min(count($completed) + 1, count($missions));
            $unlockedIds = array_map(fn($m) => $m['id'], array_slice($missions, 0, $unlockedCount));
            $placeholders = implode(',', array_fill(0, count($unlockedIds), '?'));
            $aStmt = $pdo->prepare("
                SELECT a.mission_id, r.id AS riddle_id, r.content
                FROM team_allocations a
                JOIN riddles r ON a.riddle_id = r.id AND a.event_id = r.event_id
                WHERE a.event_id = ? AND a.team_id = ? AND a.mission_id IN ($placeholders)
            ");
            $aStmt->execute(array_merge([$eid, $tid], $unlockedIds));
            foreach ($aStmt->fetchAll() as $row) {
                $allocs[(int)$row['mission_id']] = $row['riddle_id'];
                $riddleBankSafe[] = [
                    'id' => $row['riddle_id'],
                    'missionId' => (int)$row['mission_id'],
                    'content' => $row['content'],
                ];
            }
        }

        $responseEvent['teams'] = [[
            'id' => $t['id'],
            'name' => $t['name'],
            'secret' => $t['secret'],
            'readyAt' => $t['ready_at'] ? (int)$t['ready_at'] : null,
            'completed' => $completed,
            'members' => $t['members_json'] ? json_decode($t['members_json'], true) : [],
            'riddleOverrides' => (object)[],
        ]];
        $responseEvent['allocations'] = [$tid => $allocs];
        $responseEvent['riddleBank'] = $riddleBankSafe;
    }
}

json_response(['ok' => true, 'activeEvent' => $responseEvent]);
