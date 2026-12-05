<?php
// CLI helper: php backend/private/create-admin.php <username> <password> [super|operator]

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

require_once __DIR__ . '/bootstrap.php';

$username = $argv[1] ?? '';
$password = $argv[2] ?? '';
$role = ($argv[3] ?? 'super') === 'operator' ? 'operator' : 'super';

if (!$username || !$password) {
    fwrite(STDERR, "Usage: php create-admin.php <username> <password> [super|operator]\n");
    exit(1);
}

$hash = password_hash($password, PASSWORD_BCRYPT);
$stmt = db()->prepare('
    INSERT INTO admins (username, password_hash, role)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role)
');
$stmt->execute([$username, $hash, $role]);
echo "Admin '{$username}' ({$role}) ready.\n";
