<?php
// ==========================================================
// MEMORÁNDUMS POLICIALES (cPanel / PHP)
// ==========================================================
require_once __DIR__ . '/db.php';

$authCtx = requireAuthPhp($pdo);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

function getMemoIdFromRequest($body = null) {
    if (!empty($_GET['id'])) {
        return trim((string)$_GET['id']);
    }
    if (is_array($body) && !empty($body['id'])) {
        return trim((string)$body['id']);
    }
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) ?: '';
    $parts = explode('/', trim($path, '/'));
    $last = end($parts);
    if ($last && $last !== 'memos.php' && $last !== 'memos' && $last !== 'save') {
        return rawurldecode($last);
    }
    return null;
}

function canViewOrDeleteMemo($memo, $userId, $role, $legajo) {
    $roleLower = strtolower(trim((string)$role));
    if ($roleLower === 'admin' || $roleLower === 'superadmin') {
        return true;
    }
    $mUserId = trim((string)($memo['creadoPorId'] ?? ''));
    $mLegajo = preg_replace('/\D/', '', (string)($memo['creadoPorLegajo'] ?? $memo['legajo'] ?? ''));
    $cleanLegajo = preg_replace('/\D/', '', (string)$legajo);

    if ($userId !== '' && $mUserId !== '' && $mUserId === $userId) {
        return true;
    }
    if ($cleanLegajo !== '' && $mLegajo !== '' && $mLegajo === $cleanLegajo) {
        return true;
    }
    return false;
}

try {
    if ($method === 'GET') {
        $memos = readJsonData('memos.json', []);
        $role = trim((string)($_GET['role'] ?? ''));
        $userId = trim((string)($_GET['userId'] ?? ''));
        $legajo = trim((string)($_GET['legajo'] ?? ''));

        if ($role === '' && $userId === '' && $legajo === '') {
            echo json_encode([]);
            exit();
        }

        $filtered = array_values(array_filter($memos, function ($m) use ($userId, $role, $legajo) {
            return is_array($m) && canViewOrDeleteMemo($m, $userId, $role, $legajo);
        }));
        echo json_encode($filtered);
        exit();
    }

    if ($method === 'POST') {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            http_response_code(400);
            echo json_encode(['error' => 'Formato JSON inválido']);
            exit();
        }

        if (isPhpListArray($data)) {
            writeJsonData('memos.json', $data);
            echo json_encode($data);
            exit();
        }

        if (!empty($data['id'])) {
            $current = readJsonData('memos.json', []);
            $found = false;
            foreach ($current as &$m) {
                if (($m['id'] ?? '') === $data['id']) {
                    $m = array_merge($m, $data);
                    $found = true;
                    break;
                }
            }
            unset($m);
            if (!$found) {
                array_unshift($current, $data);
            }
            writeJsonData('memos.json', $current);
            echo json_encode($data);
            exit();
        }

        http_response_code(400);
        echo json_encode(['error' => 'Estructura de memorándum inválida']);
        exit();
    }

    if ($method === 'DELETE') {
        $raw = file_get_contents('php://input');
        $body = $raw ? json_decode($raw, true) : [];
        if (!is_array($body)) {
            $body = [];
        }
        $id = getMemoIdFromRequest($body);
        if (!$id) {
            http_response_code(400);
            echo json_encode(['error' => 'ID de memorándum requerido']);
            exit();
        }

        $current = readJsonData('memos.json', []);
        $target = null;
        foreach ($current as $m) {
            if (($m['id'] ?? '') === $id) {
                $target = $m;
                break;
            }
        }
        if (!$target) {
            http_response_code(404);
            echo json_encode(['error' => 'Memorándum no encontrado']);
            exit();
        }

        $userId = trim((string)($_GET['userId'] ?? $body['userId'] ?? ''));
        $role = trim((string)($_GET['role'] ?? $body['role'] ?? ''));
        $legajo = trim((string)($_GET['legajo'] ?? $body['legajo'] ?? ''));
        if (!canViewOrDeleteMemo($target, $userId, $role, $legajo)) {
            http_response_code(403);
            echo json_encode(['error' => 'Permisos insuficientes para eliminar este memorándum.']);
            exit();
        }

        $filtered = array_values(array_filter($current, function ($m) use ($id) {
            return ($m['id'] ?? '') !== $id;
        }));
        writeJsonData('memos.json', $filtered);
        echo json_encode(['success' => true, 'deletedId' => $id]);
        exit();
    }

    http_response_code(405);
    echo json_encode(['error' => 'Método no permitido']);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Error en el servidor: ' . $e->getMessage()]);
}
