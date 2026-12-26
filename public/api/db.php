<?php
// ==========================================================
// CONFIGURACIÓN DE BASE DE DATOS Y MOTOR DE PERSISTENCIA
// Compatible con cPanel / Hosting compartido (MySQL y JSON)
// ==========================================================

ini_set('display_errors', '0');

header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, Cache-Control, Pragma");
header("Content-Type: application/json; charset=UTF-8");
header("Cache-Control: no-cache, no-store, must-revalidate, max-age=0");
header("Pragma: no-cache");

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// Configuración opcional cargada desde config.php o variables de entorno
$configPath = __DIR__ . '/config.php';
if (file_exists($configPath)) {
    @include_once $configPath;
}

$DB_HOST = defined('DB_HOST') ? DB_HOST : (getenv('DB_HOST') ?: 'localhost');
$DB_NAME = defined('DB_NAME') ? DB_NAME : (getenv('DB_NAME') ?: 'per_medidas_db');
$DB_USER = defined('DB_USER') ? DB_USER : (getenv('DB_USER') ?: 'root');
$DB_PASS = defined('DB_PASS') ? DB_PASS : (getenv('DB_PASS') ?: '');

$pdo = null;
$dbMode = 'json'; // 'mysql' | 'json'

// Intento de conexión a MySQL solo si no está explícitamente desactivado
$disableSql = defined('DISABLE_SQL') ? DISABLE_SQL : (getenv('DISABLE_SQL') === 'true');

if (!$disableSql) {
    try {
        $pdo = new PDO("mysql:host={$DB_HOST};dbname={$DB_NAME};charset=utf8mb4", $DB_USER, $DB_PASS, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_TIMEOUT => 2,
        ]);
        $dbMode = 'mysql';
    } catch (PDOException $e) {
        // En caso de que MySQL no esté configurado en el hosting (ej. error 1045 access denied),
        // no rompemos la aplicación con un HTTP 500. Pasamos automáticamente al motor JSON nativo
        // garantizando persistencia inmediata en el servidor sin configuración requerida.
        $pdo = null;
        $dbMode = 'json';
    }
}

// ==========================================================
// FUNCIONES DEL MOTOR DE PERSISTENCIA EN DISCO (JSON)
// ==========================================================
function getDataDir() {
    $dir = __DIR__ . '/data';
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    return $dir;
}

function getJsonDataPath($filename) {
    return getDataDir() . '/' . $filename;
}

function readJsonData($filename, $default = []) {
    $path = getJsonDataPath($filename);
    if (!file_exists($path)) {
        writeJsonData($filename, $default);
        return $default;
    }
    $content = @file_get_contents($path);
    if ($content === false || trim($content) === '') {
        return $default;
    }
    $decoded = json_decode($content, true);
    return is_array($decoded) ? $decoded : $default;
}

function writeJsonData($filename, $data) {
    $path = getJsonDataPath($filename);
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    $tmp = $path . '.tmp.' . uniqid();
    if (@file_put_contents($tmp, $json, LOCK_EX) !== false) {
        @rename($tmp, $path);
        @chmod($path, 0640);
        return true;
    }
    return @file_put_contents($path, $json, LOCK_EX) !== false;
}

function isPhpListArray($arr) {
    if (!is_array($arr)) {
        return false;
    }
    if ($arr === []) {
        return true;
    }
    return array_keys($arr) === range(0, count($arr) - 1);
}

function parseSqlDateSafe($raw, $withTime = false) {
    if (!is_string($raw) || trim($raw) === '') {
        return null;
    }
    $s = trim($raw);
    if (preg_match('/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/', $s, $m)) {
        $day = (int)$m[1];
        $month = (int)$m[2];
        $year = (int)$m[3];
        if (!checkdate($month, $day, $year)) {
            return null;
        }
        $datePart = sprintf('%04d-%02d-%02d', $year, $month, $day);
        if ($withTime) {
            $hour = isset($m[4]) ? (int)$m[4] : 0;
            $min = isset($m[5]) ? (int)$m[5] : 0;
            $sec = isset($m[6]) ? (int)$m[6] : 0;
            return sprintf('%s %02d:%02d:%02d', $datePart, $hour, $min, $sec);
        }
        return $datePart;
    }
    $ts = strtotime($s);
    if ($ts === false || $ts <= 0) {
        return null;
    }
    return date($withTime ? 'Y-m-d H:i:s' : 'Y-m-d', $ts);
}

// ==========================================================
// AUTENTICACIÓN, SESIONES FIRMADAS (HMAC-SHA256) Y ROLES
// ==========================================================
define('PER_SESSION_COOKIE', 'per_session');
define('PER_SESSION_TTL', 86400);

function getSessionSecretPhp() {
    $envSecret = getenv('SESSION_SECRET');
    if (is_string($envSecret) && strlen($envSecret) >= 16) {
        return $envSecret;
    }
    $path = getJsonDataPath('session.secret');
    if (file_exists($path)) {
        $existing = trim((string)@file_get_contents($path));
        if (strlen($existing) >= 32) {
            return $existing;
        }
    }
    $generated = bin2hex(random_bytes(32));
    @file_put_contents($path, $generated, LOCK_EX);
    @chmod($path, 0600);
    return $generated;
}

function base64UrlEncodePhp($data) {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecodePhp($data) {
    $remainder = strlen($data) % 4;
    if ($remainder) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($data, '-_', '+/'));
}

function createSessionTokenPhp($user) {
    $payload = [
        'uid' => $user['id'] ?? '',
        'usr' => $user['username'] ?? $user['badgeNumber'] ?? $user['email'] ?? '',
        'role' => $user['role'] ?? 'viewer',
        'name' => $user['name'] ?? '',
        'badge' => $user['badgeNumber'] ?? $user['badge_number'] ?? '',
        'exp' => time() + PER_SESSION_TTL,
    ];
    $encoded = base64UrlEncodePhp(json_encode($payload));
    $sig = base64UrlEncodePhp(hash_hmac('sha256', $encoded, getSessionSecretPhp(), true));
    return $encoded . '.' . $sig;
}

function verifySessionTokenPhp($token) {
    if (!is_string($token) || trim($token) === '') {
        return null;
    }
    $parts = explode('.', trim($token));
    if (count($parts) !== 2) {
        return null;
    }
    [$encoded, $sig] = $parts;
    $expected = base64UrlEncodePhp(hash_hmac('sha256', $encoded, getSessionSecretPhp(), true));
    if (!hash_equals($expected, $sig)) {
        return null;
    }
    $decoded = json_decode(base64UrlDecodePhp($encoded), true);
    if (!is_array($decoded) || empty($decoded['uid']) || empty($decoded['exp']) || (int)$decoded['exp'] < time()) {
        return null;
    }
    return $decoded;
}

function extractTokenFromRequestPhp() {
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!$auth && function_exists('getallheaders')) {
        $headers = getallheaders();
        foreach ($headers as $k => $v) {
            if (strtolower($k) === 'authorization') {
                $auth = $v;
                break;
            }
        }
    }
    if (is_string($auth) && stripos($auth, 'Bearer ') === 0) {
        $tok = trim(substr($auth, 7));
        if ($tok !== '') {
            return $tok;
        }
    }
    if (!empty($_COOKIE[PER_SESSION_COOKIE])) {
        return (string)$_COOKIE[PER_SESSION_COOKIE];
    }
    return null;
}

function setSessionCookiePhp($token) {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
    setcookie(PER_SESSION_COOKIE, $token, [
        'expires' => time() + PER_SESSION_TTL,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
}

function clearSessionCookiePhp() {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') === '443');
    setcookie(PER_SESSION_COOKIE, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $isHttps,
    ]);
}

function isHashedPasswordPhp($stored) {
    return strpos($stored, '$2y$') === 0 || strpos($stored, '$2a$') === 0 || strpos($stored, '$2b$') === 0 || strpos($stored, '$argon2') === 0;
}

function sanitizeUserPhp($user) {
    unset($user['password']);
    return $user;
}

function getAuthenticatedUserPhp($pdo = null) {
    $session = verifySessionTokenPhp(extractTokenFromRequestPhp());
    if (!$session) {
        return null;
    }
    $uid = $session['uid'];
    $found = null;
    if ($pdo !== null) {
        try {
            $stmt = $pdo->prepare("SELECT id, username, name, email, role, badge_number as badgeNumber, department, status, created_at as createdAt, last_login as lastLogin FROM usuarios WHERE id = :id LIMIT 1");
            $stmt->execute([':id' => $uid]);
            $row = $stmt->fetch();
            if ($row) {
                $found = $row;
            }
        } catch (Exception $e) {}
    }
    if (!$found) {
        $users = readJsonData('users.json', []);
        foreach ($users as $u) {
            if (($u['id'] ?? '') === $uid) {
                $found = $u;
                break;
            }
        }
    }
    if (!$found || ($found['status'] ?? 'active') !== 'active') {
        return null;
    }
    return ['session' => $session, 'user' => $found];
}

function requireAuthPhp($pdo = null) {
    $ctx = getAuthenticatedUserPhp($pdo);
    if (!$ctx) {
        http_response_code(401);
        echo json_encode([
            'error' => 'Sesión requerida o expirada. Iniciá sesión nuevamente.',
            'code' => 'AUTH_REQUIRED',
        ]);
        exit();
    }
    return $ctx;
}

function requireAdminPhp($pdo = null) {
    $ctx = requireAuthPhp($pdo);
    $role = $ctx['user']['role'] ?? 'viewer';
    if ($role !== 'superadmin' && $role !== 'admin') {
        http_response_code(403);
        echo json_encode([
            'error' => 'Permisos insuficientes: se requiere rol Administrador.',
            'code' => 'FORBIDDEN',
        ]);
        exit();
    }
    return $ctx;
}

function userCanEditMeasuresPhp($user) {
    $role = $user['role'] ?? 'viewer';
    return $role === 'superadmin' || $role === 'admin' || $role === 'editor';
}

function userCanDeleteMeasuresPhp($user) {
    $role = $user['role'] ?? 'viewer';
    if ($role === 'superadmin' || $role === 'admin') {
        return true;
    }
    $perms = $user['customPermissions'] ?? [];
    return !empty($perms['canDelete']);
}

