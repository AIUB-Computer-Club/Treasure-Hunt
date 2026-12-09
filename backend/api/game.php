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

function imul32(int $a, int $b): int {
    $a &= 0xFFFFFFFF;
    $b &= 0xFFFFFFFF;
    $ah = ($a >> 16) & 0xFFFF;
    $al = $a & 0xFFFF;
    $bh = ($b >> 16) & 0xFFFF;
    $bl = $b & 0xFFFF;
    $res = ($al * $bl) + ((($ah * $bl + $al * $bh) & 0xFFFF) << 16);
    $res &= 0xFFFFFFFF;
    return ($res & 0x80000000) ? $res - 0x100000000 : $res;
}

function cyrb53_php(string $str, int $seed = 0x4a52): int {
    $h1 = 0xdeadbeef ^ $seed;
    $h2 = 0x41c6ce57 ^ $seed;
    // Match JS charCodeAt (UTF-16 code units) for ASCII/BMP strings
    $utf16 = mb_convert_encoding($str, 'UTF-16BE', 'UTF-8');
    $len = strlen($utf16);
    for ($i = 0; $i < $len; $i += 2) {
        $ch = (ord($utf16[$i]) << 8) | ord($utf16[$i + 1]);
        $h1 = imul32($h1 ^ $ch, 2654435761);
        $h2 = imul32($h2 ^ $ch, 1597334677);
    }
    $h1 = imul32($h1 ^ (($h1 & 0xFFFFFFFF) >> 16), 2246822507) ^ imul32($h2 ^ (($h2 & 0xFFFFFFFF) >> 13), 3266489909);
    $h2 = imul32($h2 ^ (($h2 & 0xFFFFFFFF) >> 16), 2246822507) ^ imul32($h1 ^ (($h1 & 0xFFFFFFFF) >> 13), 3266489909);
    return 4294967296 * (2097151 & $h2) + ($h1 & 0xFFFFFFFF);
}

function token_for_php(string $secretOrId, int $stageId, string $salt = 'jarvis5-qr-salt'): string {
    $hash = cyrb53_php("{$secretOrId}:{$stageId}:{$salt}", 0x4a52);
    $b36 = strtoupper(str_pad(base_convert((string)$hash, 10, 36), 10, '0', STR_PAD_LEFT));
    return substr($b36, -10);
}

function encrypt_riddle_with_token(string $plainText, string $token, string $teamId, int $missionId, string $salt = 'jarvis5-qr-salt'): string {
    if ($plainText === '' || $token === '') return '';
    $len = strlen($plainText);
    $out = '';
    $block = '';
    for ($i = 0; $i < $len; $i++) {
        $pos = $i % 32;
        if ($pos === 0) {
            $counter = intdiv($i, 32);
            $block = hash('sha256', "{$token}:{$teamId}:{$missionId}:{$salt}:{$counter}", true);
        }
        $out .= chr(ord($plainText[$i]) ^ ord($block[$pos]));
    }
    return base64_encode($out);
}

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
        $encryptedRiddles = [];

        // Only reveal unlocked mission riddles in plaintext; lock future riddles with previous QR's token for 100% offline unlock
        if ($ev['clock_status'] !== 'idle' && !empty($missions)) {
            $unlockedCount = min(count($completed) + 1, count($missions));
            $unlockedIds = array_map(fn($m) => $m['id'], array_slice($missions, 0, $unlockedCount));

            $aStmt = $pdo->prepare('
                SELECT a.mission_id, r.id AS riddle_id, r.content
                FROM team_allocations a
                JOIN riddles r ON a.riddle_id = r.id AND a.event_id = r.event_id
                WHERE a.event_id = ? AND a.team_id = ?
            ');
            $aStmt->execute([$eid, $tid]);
            $byMission = [];
            foreach ($aStmt->fetchAll() as $row) {
                $byMission[(int)$row['mission_id']] = $row;
            }

            $secretOrId = $t['secret'] ?: $tid;
            foreach ($missions as $idx => $m) {
                $mid = (int)$m['id'];
                if (!isset($byMission[$mid])) continue;
                $row = $byMission[$mid];
                $allocs[$mid] = $row['riddle_id'];

                if (in_array($mid, $unlockedIds, true)) {
                    $riddleBankSafe[] = [
                        'id' => $row['riddle_id'],
                        'missionId' => $mid,
                        'content' => $row['content'],
                    ];
                }

                if ($idx > 0) {
                    $prevMid = (int)$missions[$idx - 1]['id'];
                    $prevToken = token_for_php($secretOrId, $prevMid);
                    $encryptedRiddles[(string)$mid] = encrypt_riddle_with_token($row['content'], $prevToken, $tid, $mid);
                }
            }
        }

        $responseEvent['teams'] = [[
            'id' => $t['id'],
            'name' => $t['name'],
            'secret' => $t['secret'],
            'readyAt' => $t['ready_at'] ? (int)$t['ready_at'] : null,
            'completed' => $completed,
            'members' => $t['members_json'] ? json_decode($t['members_json'], true) : [],
            'encryptedRiddles' => $encryptedRiddles ?: (object)[],
            'riddleOverrides' => (object)[],
        ]];
        $responseEvent['allocations'] = [$tid => $allocs];
        $responseEvent['riddleBank'] = $riddleBankSafe;
    }
}

json_response(['ok' => true, 'activeEvent' => $responseEvent]);
