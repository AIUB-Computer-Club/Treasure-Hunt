<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_response(['ok' => false, 'error' => 'Method not allowed.'], 405);
}

$input = json_input();
$batch = $input['batch'] ?? [];

if (!is_array($batch) || empty($batch)) {
    json_response(['ok' => true, 'syncedIds' => [], 'message' => 'Empty batch.']);
}

$pdo = db();
$activeEvent = $pdo->query("SELECT id FROM events WHERE status = 'active' LIMIT 1")->fetch();
$fallbackEventId = $activeEvent['id'] ?? null;

$syncedIds = [];

$pdo->beginTransaction();
try {
    $stmtTeam = $pdo->prepare('SELECT id FROM teams WHERE event_id = ? AND id = ?');
    $stmtMission = $pdo->prepare('SELECT id FROM missions WHERE event_id = ? AND id = ?');
    $stmtInsert = $pdo->prepare('
        INSERT INTO team_completions (id, event_id, team_id, mission_id, token, scanned_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE received_at = CURRENT_TIMESTAMP
    ');

    foreach ($batch as $record) {
        $recordId = $record['id'] ?? null;
        $eventId = $record['eventId'] ?? $fallbackEventId;
        $teamId = $record['teamId'] ?? null;
        $missionId = (int) ($record['stageId'] ?? $record['missionId'] ?? 0);
        $token = trim($record['token'] ?? '');
        $scannedAt = (int) ($record['scannedAt'] ?? time() * 1000);

        if (!$recordId || !$eventId || !$teamId || !$missionId || !$token) {
            continue;
        }

        $stmtTeam->execute([$eventId, $teamId]);
        if (!$stmtTeam->fetch()) continue;

        $stmtMission->execute([$eventId, $missionId]);
        if (!$stmtMission->fetch()) continue;

        $stmtInsert->execute([$recordId, $eventId, $teamId, $missionId, $token, $scannedAt]);
        $syncedIds[] = $recordId;
    }

    $pdo->commit();
    json_response(['ok' => true, 'syncedIds' => $syncedIds]);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_response(['ok' => false, 'error' => 'Sync failed.'], 500);
}
