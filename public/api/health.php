<?php
require_once __DIR__ . '/db.php';

function safeJsonCount($filename) {
    $path = getJsonDataPath($filename);
    if (!file_exists($path)) {
        return 0;
    }
    $content = @file_get_contents($path);
    $decoded = $content ? json_decode($content, true) : null;
    return is_array($decoded) ? count($decoded) : 0;
}

echo json_encode([
    'status' => 'ok',
    'serverTime' => date('c'),
    'engine' => 'php',
    'storageMode' => $dbMode,
    'dataDir' => is_dir(getDataDir()),
    'usersCount' => safeJsonCount('users.json'),
    'identificationsCount' => safeJsonCount('identifications.json'),
    'measuresCount' => safeJsonCount('measures.json')
]);
