<?php
require_once __DIR__ . '/db.php';

clearSessionCookiePhp();
echo json_encode(['success' => true]);
