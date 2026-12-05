<?php
$bootstrap = file_exists(dirname(__DIR__) . '/private/bootstrap.php')
    ? dirname(__DIR__) . '/private/bootstrap.php'
    : dirname(__DIR__, 2) . '/private/bootstrap.php';
require_once $bootstrap;

try {
    db()->query('SELECT 1');
    json_response(['ok' => true, 'db' => true, 'time' => date('c')]);
} catch (Throwable $e) {
    json_response(['ok' => false, 'db' => false], 500);
}
