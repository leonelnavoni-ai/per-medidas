<?php
// PER-Medidas: Backend PHP para cPanel y hosting compartido
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$dataDir = __DIR__ . '/data';
$uploadsDir = __DIR__ . '/../uploads/pdfs';

if (!file_exists($dataDir)) {
    mkdir($dataDir, 0755, true);
}
if (!file_exists($uploadsDir)) {
    mkdir($uploadsDir, 0755, true);
}

// Determinar el endpoint solicitado
$uri = $_SERVER['REQUEST_URI'] ?? '';
$path = parse_url($uri, PHP_URL_PATH);
$route = basename($path);

// 1. Subida de PDF: /api/upload-pdf
if ($route === 'upload-pdf' || $route === 'upload_pdf' || strpos($path, 'upload-pdf') !== false || strpos($path, 'upload_pdf') !== false) {
    require_once __DIR__ . '/upload-pdf.php';
    exit;
}

// 1b. Eliminación de PDF: /api/delete-pdf
if ($route === 'delete-pdf' || strpos($path, 'delete-pdf') !== false) {
    $_SERVER['SCRIPT_FILENAME'] = __DIR__ . '/delete-pdf.php';
    require_once __DIR__ . '/delete-pdf.php';
    exit;
}

// Funciones para leer/guardar JSON en el servidor
function getJsonPath($name) {
    global $dataDir;
    return $dataDir . '/' . $name . '.json';
}

function readData($name, $fallback = []) {
    $file = getJsonPath($name);
    if (file_exists($file)) {
        $content = file_get_contents($file);
        $decoded = json_decode($content, true);
        if ($decoded !== null) return $decoded;
    }
    return $fallback;
}

function writeData($name, $data) {
    $file = getJsonPath($name);
    return file_put_contents($file, json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
}

// 2. Usuarios y contraseñas: /api/users
if ($route === 'users' || strpos($path, '/users') !== false) {
    require_once __DIR__ . '/users.php';
    exit;
}

// 2b. Login / Logout
if ($route === 'login' || strpos($path, '/login') !== false) {
    require_once __DIR__ . '/login.php';
    exit;
}
if ($route === 'logout' || strpos($path, '/logout') !== false) {
    require_once __DIR__ . '/logout.php';
    exit;
}

// 3. Medidas Judiciales: /api/measures
if ($route === 'measures' || strpos($path, '/measures') !== false) {
    require_once __DIR__ . '/measures.php';
    exit;
}

// 4. Identificaciones: /api/identifications
if ($route === 'identifications' || strpos($path, '/identifications') !== false) {
    require_once __DIR__ . '/identifications.php';
    exit;
}

// 5. Documentos generales: /api/documents
if ($route === 'documents' || strpos($path, '/documents') !== false) {
    require_once __DIR__ . '/documents.php';
    exit;
}

if ($route === 'audit' || strpos($path, '/audit') !== false) {
    require_once __DIR__ . '/audit.php';
    exit;
}

if ($route === 'backup' || strpos($path, '/backup') !== false) {
    require_once __DIR__ . '/backup.php';
    exit;
}

if ($route === 'memos' || strpos($path, '/memos') !== false) {
    require_once __DIR__ . '/memos.php';
    exit;
}

if ($route === 'pdf' || strpos($path, '/pdf') !== false) {
    require_once __DIR__ . '/pdf.php';
    exit;
}

// Fallback health
echo json_encode(['status' => 'ok', 'server' => 'PHP cPanel API', 'time' => date('c')]);
