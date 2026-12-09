<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'];
$pdo = db();

function load_full_event(PDO $pdo, array $ev): array {
    $eid = $ev['id'];

    $mStmt = $pdo->prepare('SELECT id, name, sort_order AS `order` FROM missions WHERE event_id = ? ORDER BY sort_order ASC, id ASC');
    $mStmt->execute([$eid]);
    $missions = array_map(fn($m) => ['id' => (int)$m['id'], 'name' => $m['name'], 'order' => (int)$m['order']], $mStmt->fetchAll());

    $rStmt = $pdo->prepare('SELECT id, mission_id AS missionId, title, location, content, answer FROM riddles WHERE event_id = ?');
    $rStmt->execute([$eid]);
    $riddleBank = array_map(fn($r) => [
        'id' => $r['id'],
        'missionId' => (int)$r['missionId'],
        'title' => $r['title'],
        'location' => $r['location'],
        'content' => $r['content'],
        'answer' => $r['answer'],
    ], $rStmt->fetchAll());

    $pStmt = $pdo->prepare('SELECT id, name, email, phone, status, is_new, team_id FROM participants WHERE event_id = ?');
    $pStmt->execute([$eid]);
    $participants = array_map(fn($p) => [
        'id' => $p['id'],
        'name' => $p['name'],
        'email' => $p['email'],
        'phone' => $p['phone'],
        'status' => $p['status'],
        'isNew' => (bool)$p['is_new'],
        'teamId' => $p['team_id'],
    ], $pStmt->fetchAll());

    $cStmt = $pdo->prepare('SELECT team_id, mission_id FROM team_completions WHERE event_id = ? ORDER BY scanned_at ASC');
    $cStmt->execute([$eid]);
    $completionsByTeam = [];
    foreach ($cStmt->fetchAll() as $c) {
        $completionsByTeam[$c['team_id']][] = (int)$c['mission_id'];
    }

    $tStmt = $pdo->prepare('SELECT id, name, access_code, secret, device_id, device_model, bound_at, ready_at, members_json FROM teams WHERE event_id = ? ORDER BY id ASC');
    $tStmt->execute([$eid]);
    $teams = [];
    $deviceBindings = [];
    foreach ($tStmt->fetchAll() as $t) {
        $members = $t['members_json'] ? json_decode($t['members_json'], true) : [];
        $teams[] = [
            'id' => $t['id'],
            'name' => $t['name'],
            'password' => $t['access_code'] ?: '',
            'secret' => $t['secret'],
            'completed' => $completionsByTeam[$t['id']] ?? [],
            'members' => is_array($members) ? $members : [],
            'readyAt' => $t['ready_at'] ? (int)$t['ready_at'] : null,
            'riddleOverrides' => (object)[],
        ];
        if ($t['device_id']) {
            $deviceBindings[$t['id']] = [
                'deviceId' => $t['device_id'],
                'model' => $t['device_model'] ?: 'Browser',
                'boundAt' => $t['bound_at'] ? (int)$t['bound_at'] : null,
            ];
        }
    }

    $aStmt = $pdo->prepare('SELECT team_id, mission_id, riddle_id FROM team_allocations WHERE event_id = ?');
    $aStmt->execute([$eid]);
    $allocations = [];
    foreach ($aStmt->fetchAll() as $a) {
        $allocations[$a['team_id']][(int)$a['mission_id']] = $a['riddle_id'];
    }

    $vStmt = $pdo->prepare('SELECT team_id, secret_word, is_correct, verified_at FROM verified_finishes WHERE event_id = ?');
    $vStmt->execute([$eid]);
    $verifiedFinishes = [];
    foreach ($vStmt->fetchAll() as $v) {
        $tRow = array_values(array_filter($teams, fn($x) => $x['id'] === $v['team_id']))[0] ?? null;
        $verifiedFinishes[$v['team_id']] = [
            'teamId' => $v['team_id'],
            'teamName' => $tRow['name'] ?? $v['team_id'],
            'secretWord' => $v['secret_word'],
            'isCorrect' => (bool)$v['is_correct'],
            'verifiedAt' => (int)$v['verified_at'],
        ];
    }

    $penStmt = $pdo->prepare('SELECT team_id, points FROM penalties WHERE event_id = ?');
    $penStmt->execute([$eid]);
    $penalties = [];
    foreach ($penStmt->fetchAll() as $pen) {
        $penalties[$pen['team_id']] = (int)$pen['points'];
    }

    return [
        'id' => $ev['id'],
        'title' => $ev['title'],
        'subtitle' => $ev['subtitle'],
        'logoDataUrl' => $ev['logo_data_url'] ?: '/brand/acc-logo.png',
        'status' => $ev['status'],
        'missions' => $missions,
        'riddleBank' => $riddleBank,
        'participants' => $participants,
        'teams' => $teams,
        'allocations' => $allocations ?: (object)[],
        'printedSnapshots' => (object)[],
        'penalties' => $penalties ?: (object)[],
        'gameClock' => [
            'status' => $ev['clock_status'],
            'startedAt' => $ev['clock_started_at'] ? (int)$ev['clock_started_at'] : null,
            'durationMinutes' => (int)$ev['duration_minutes'],
            'pausedAt' => $ev['clock_paused_at'] ? (int)$ev['clock_paused_at'] : null,
            'pauseElapsedSeconds' => (int)$ev['pause_elapsed_seconds'],
        ],
        'deviceBindings' => $deviceBindings ?: (object)[],
        'verifiedFinishes' => $verifiedFinishes ?: (object)[],
    ];
}

if ($method === 'GET' && $action === 'bootstrap') {
    require_auth('admin');
    $rows = $pdo->query('SELECT * FROM events ORDER BY created_at DESC')->fetchAll();
    $events = array_map(fn($ev) => load_full_event($pdo, $ev), $rows);
    $active = array_values(array_filter($events, fn($e) => $e['status'] === 'active'))[0] ?? null;
    json_response([
        'ok' => true,
        'events' => $events,
        'activeEventId' => $active['id'] ?? null,
    ]);
}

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

if ($action === 'save-event') {
    require_admin_role('super');
    $ev = $input['event'] ?? null;
    if (!is_array($ev) || empty($ev['id']) || empty($ev['title'])) {
        json_response(['ok' => false, 'error' => 'Valid event payload required.'], 400);
    }

    $eid = $ev['id'];
    $clock = $ev['gameClock'] ?? [];

    $pdo->beginTransaction();
    try {
        $stmtEv = $pdo->prepare('
            INSERT INTO events (id, title, subtitle, logo_data_url, status, clock_status, clock_started_at, duration_minutes, clock_paused_at, pause_elapsed_seconds)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              title = VALUES(title),
              subtitle = VALUES(subtitle),
              logo_data_url = VALUES(logo_data_url),
              clock_status = VALUES(clock_status),
              clock_started_at = VALUES(clock_started_at),
              duration_minutes = VALUES(duration_minutes),
              clock_paused_at = VALUES(clock_paused_at),
              pause_elapsed_seconds = VALUES(pause_elapsed_seconds)
        ');
        $stmtEv->execute([
            $eid,
            trim($ev['title']),
            trim($ev['subtitle'] ?? 'AIUB COMPUTER CLUB'),
            $ev['logoDataUrl'] ?? '/brand/acc-logo.png',
            in_array($ev['status'] ?? 'draft', ['draft', 'active', 'archived'], true) ? $ev['status'] : 'draft',
            in_array($clock['status'] ?? 'idle', ['idle', 'running', 'paused', 'finished'], true) ? $clock['status'] : 'idle',
            $clock['startedAt'] ?? null,
            max(1, (int)($clock['durationMinutes'] ?? 60)),
            $clock['pausedAt'] ?? null,
            (int)($clock['pauseElapsedSeconds'] ?? 0),
        ]);

        // Sync missions and keep mapping from client missionId -> DB missionId
        $existingMissionIds = $pdo->prepare('SELECT id FROM missions WHERE event_id = ?');
        $existingMissionIds->execute([$eid]);
        $dbMissionIdSet = array_flip(array_map(fn($r) => (int)$r['id'], $existingMissionIds->fetchAll()));

        $incomingMissions = $ev['missions'] ?? [];
        $missionIdMap = [];
        $keptDbMissionIds = [];

        $updMission = $pdo->prepare('UPDATE missions SET name = ?, sort_order = ? WHERE id = ? AND event_id = ?');
        $insMission = $pdo->prepare('INSERT INTO missions (event_id, name, sort_order) VALUES (?, ?, ?)');

        foreach ($incomingMissions as $idx => $m) {
            $cid = (int)($m['id'] ?? 0);
            $name = trim($m['name'] ?? ("Mission " . ($idx + 1)));
            $order = (int)($m['order'] ?? ($idx + 1));

            if ($cid > 0 && isset($dbMissionIdSet[$cid])) {
                $updMission->execute([$name, $order, $cid, $eid]);
                $missionIdMap[$cid] = $cid;
                $keptDbMissionIds[] = $cid;
            } else {
                $insMission->execute([$eid, $name, $order]);
                $newDbId = (int)$pdo->lastInsertId();
                $missionIdMap[$cid] = $newDbId;
                $keptDbMissionIds[] = $newDbId;
            }
        }

        // Delete removed missions
        if (empty($keptDbMissionIds)) {
            $pdo->prepare('DELETE FROM missions WHERE event_id = ?')->execute([$eid]);
        } else {
            $placeholders = implode(',', array_fill(0, count($keptDbMissionIds), '?'));
            $delM = $pdo->prepare("DELETE FROM missions WHERE event_id = ? AND id NOT IN ($placeholders)");
            $delM->execute(array_merge([$eid], $keptDbMissionIds));
        }

        // Sync riddles
        $pdo->prepare('DELETE FROM riddles WHERE event_id = ?')->execute([$eid]);
        $insRiddle = $pdo->prepare('INSERT INTO riddles (id, event_id, mission_id, title, location, content, answer) VALUES (?, ?, ?, ?, ?, ?, ?)');
        foreach (($ev['riddleBank'] ?? []) as $r) {
            $mappedMid = $missionIdMap[(int)($r['missionId'] ?? 0)] ?? ($keptDbMissionIds[0] ?? null);
            if (!$mappedMid) continue;
            $insRiddle->execute([
                $r['id'],
                $eid,
                $mappedMid,
                trim($r['title'] ?? ''),
                trim($r['location'] ?? ''),
                trim($r['content'] ?? ''),
                strtoupper(trim($r['answer'] ?? '')),
            ]);
        }

        // Sync participants
        $pdo->prepare('DELETE FROM participants WHERE event_id = ?')->execute([$eid]);
        $insPart = $pdo->prepare('INSERT INTO participants (id, event_id, name, email, phone, status, is_new, team_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        foreach (($ev['participants'] ?? []) as $p) {
            $insPart->execute([
                $p['id'],
                $eid,
                trim($p['name'] ?? $p['id']),
                trim($p['email'] ?? ''),
                trim($p['phone'] ?? ''),
                ($p['status'] ?? 'active') === 'removed' ? 'removed' : 'active',
                !empty($p['isNew']) ? 1 : 0,
                $p['teamId'] ?? null,
            ]);
        }

        // Sync teams (preserve device_id unless unbound)
        $existingTeamsStmt = $pdo->prepare('SELECT id, password_hash, access_code, device_id, device_model, bound_at FROM teams WHERE event_id = ?');
        $existingTeamsStmt->execute([$eid]);
        $existingTeams = [];
        foreach ($existingTeamsStmt->fetchAll() as $et) {
            $existingTeams[$et['id']] = $et;
        }

        $keptTeamIds = [];
        $upsertTeam = $pdo->prepare('
            INSERT INTO teams (id, event_id, name, password_hash, access_code, secret, members_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
              name = VALUES(name),
              password_hash = VALUES(password_hash),
              access_code = VALUES(access_code),
              secret = VALUES(secret),
              members_json = VALUES(members_json)
        ');

        foreach (($ev['teams'] ?? []) as $t) {
            $tid = trim($t['id'] ?? '');
            if ($tid === '') continue;
            $keptTeamIds[] = $tid;
            $plainPw = trim($t['password'] ?? '');
            $prev = $existingTeams[$tid] ?? null;

            if ($plainPw !== '' && (!$prev || $plainPw !== $prev['access_code'])) {
                $hash = password_hash($plainPw, PASSWORD_BCRYPT);
                $accessCode = $plainPw;
            } elseif ($prev) {
                $hash = $prev['password_hash'];
                $accessCode = $prev['access_code'];
            } else {
                $accessCode = 'team123';
                $hash = password_hash($accessCode, PASSWORD_BCRYPT);
            }

            $upsertTeam->execute([
                $tid,
                $eid,
                trim($t['name'] ?? $tid),
                $hash,
                $accessCode,
                $t['secret'] ?? bin2hex(random_bytes(5)),
                json_encode($t['members'] ?? [], JSON_UNESCAPED_UNICODE),
            ]);
        }

        if (empty($keptTeamIds)) {
            $pdo->prepare('DELETE FROM teams WHERE event_id = ?')->execute([$eid]);
        } else {
            $placeholders = implode(',', array_fill(0, count($keptTeamIds), '?'));
            $pdo->prepare("DELETE FROM teams WHERE event_id = ? AND id NOT IN ($placeholders)")->execute(array_merge([$eid], $keptTeamIds));
        }

        // Sync allocations
        $pdo->prepare('DELETE FROM team_allocations WHERE event_id = ?')->execute([$eid]);
        $insAlloc = $pdo->prepare('INSERT INTO team_allocations (event_id, team_id, mission_id, riddle_id) VALUES (?, ?, ?, ?)');
        foreach (($ev['allocations'] ?? []) as $tid => $mMap) {
            if (!is_array($mMap)) continue;
            foreach ($mMap as $cid => $ridId) {
                $mappedMid = $missionIdMap[(int)$cid] ?? null;
                if ($mappedMid && $ridId) {
                    $insAlloc->execute([$eid, $tid, $mappedMid, $ridId]);
                }
            }
        }

        $pdo->commit();

        $savedRow = $pdo->prepare('SELECT * FROM events WHERE id = ?');
        $savedRow->execute([$eid]);
        $savedEvent = load_full_event($pdo, $savedRow->fetch());
        json_response(['ok' => true, 'event' => $savedEvent]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        error_log('[save-event] ' . $e->getMessage());
        json_response(['ok' => false, 'error' => 'Failed to save event to database.'], 500);
    }
}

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
    require_auth('admin');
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

if ($action === 'deactivate-events') {
    require_admin_role('super');
    $pdo->exec("UPDATE events SET status = 'archived' WHERE status = 'active'");
    json_response(['ok' => true]);
}

if ($action === 'reset-progress') {
    require_admin_role('super');
    $eventId = trim($input['eventId'] ?? '');
    if (!$eventId) {
        json_response(['ok' => false, 'error' => 'eventId required.'], 400);
    }

    $pdo->beginTransaction();
    try {
        $pdo->prepare('DELETE FROM team_completions WHERE event_id = ?')->execute([$eventId]);
        $pdo->prepare('DELETE FROM verified_finishes WHERE event_id = ?')->execute([$eventId]);
        $pdo->prepare('DELETE FROM penalties WHERE event_id = ?')->execute([$eventId]);
        $pdo->prepare('UPDATE teams SET ready_at = NULL, device_id = NULL, device_model = NULL, bound_at = NULL WHERE event_id = ?')->execute([$eventId]);
        $pdo->prepare("UPDATE events SET clock_status = 'idle', clock_started_at = NULL, clock_paused_at = NULL, pause_elapsed_seconds = 0 WHERE id = ?")->execute([$eventId]);
        $pdo->commit();

        $savedRow = $pdo->prepare('SELECT * FROM events WHERE id = ?');
        $savedRow->execute([$eventId]);
        $row = $savedRow->fetch();
        $resetEvent = $row ? load_full_event($pdo, $row) : null;
        json_response(['ok' => true, 'event' => $resetEvent]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        json_response(['ok' => false, 'error' => 'Failed to reset event progress.'], 500);
    }
}

json_response(['ok' => false, 'error' => 'Unknown admin action.'], 400);
