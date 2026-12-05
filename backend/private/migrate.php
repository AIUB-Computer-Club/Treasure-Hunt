<?php
// CLI migration runner: creates database if needed and applies backend/private/migrations/*.sql

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

$configFile = file_exists(__DIR__ . '/config.php') ? __DIR__ . '/config.php' : __DIR__ . '/config.example.php';
require_once $configFile;

$dsnNoDb = sprintf('mysql:host=%s;port=%s;charset=utf8mb4', DB_HOST, DB_PORT);
$pdo = new PDO($dsnNoDb, DB_USER, DB_PASSWORD, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);

$dbName = preg_replace('/[^a-zA-Z0-9_]/', '', DB_NAME);
$pdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo->exec("USE `{$dbName}`");

$files = glob(__DIR__ . '/migrations/*.sql');
sort($files);

foreach ($files as $file) {
    $sql = file_get_contents($file);
    $pdo->exec($sql);
    echo "Applied migration: " . basename($file) . PHP_EOL;
}
