<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

$pdo = db();
$eventId = trim($_GET['eventId'] ?? '');

if ($eventId === '') {
    $active = $pdo->query("SELECT id FROM events WHERE status = 'active' LIMIT 1")->fetch();
    $eventId = $active['id'] ?? '';
}

if ($eventId === '') {
    json_response(['ok' => true, 'leaderboard' => [], 'totalMissions' => 0]);
}

$totalStmt = $pdo->prepare('SELECT COUNT(*) AS cnt FROM missions WHERE event_id = ?');
$totalStmt->execute([$eventId]);
$totalMissions = (int) ($totalStmt->fetch()['cnt'] ?? 0);

// 1 point per completed mission minus any penalty
$sql = "
    SELECT 
        t.id,
        t.name,
        GREATEST(0, COUNT(c.mission_id) - COALESCE(p.points, 0)) AS total_points,
        COUNT(c.mission_id) AS completed_count,
        vf.verified_at,
        MAX(c.scanned_at) AS last_scanned_at
    FROM teams t
    LEFT JOIN team_completions c ON t.event_id = c.event_id AND t.id = c.team_id
    LEFT JOIN penalties p ON t.event_id = p.event_id AND t.id = p.team_id
    LEFT JOIN verified_finishes vf ON t.event_id = vf.event_id AND t.id = vf.team_id
    WHERE t.event_id = ?
    GROUP BY t.id, t.name, p.points, vf.verified_at
    ORDER BY total_points DESC, completed_count DESC, COALESCE(vf.verified_at, 9999999999999) ASC, COALESCE(last_scanned_at, 9999999999999) ASC
";

$stmt = $pdo->prepare($sql);
$stmt->execute([$eventId]);
$rows = $stmt->fetchAll();

$leaderboard = array_map(function ($row, $index) use ($totalMissions) {
    $done = (int) $row['completed_count'];
    return [
        'rank' => $index + 1,
        'id' => $row['id'],
        'name' => $row['name'],
        'points' => (int) $row['total_points'],
        'completedCount' => $done,
        'totalMissions' => $totalMissions,
        'verifiedAt' => $row['verified_at'] ? (int) $row['verified_at'] : null,
        'lastScannedAt' => $row['last_scanned_at'] ? (int) $row['last_scanned_at'] : null,
    ];
}, $rows, array_keys($rows));

json_response(['ok' => true, 'eventId' => $eventId, 'totalMissions' => $totalMissions, 'leaderboard' => $leaderboard]);
