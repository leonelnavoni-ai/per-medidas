<?php
require_once __DIR__ . '/db.php';

$authCtx = requireAuthPhp($pdo);
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $vehicles = readJsonData('vehicles.json', []);
    echo json_encode(is_array($vehicles) ? $vehicles : []);
    exit();
}

if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    $vehicle = json_decode($raw, true);
    if (!is_array($vehicle) || empty($vehicle['id'])) {
        http_response_code(400);
        echo json_encode(['error' => 'Datos de vehículo inválidos']);
        exit();
    }

    $current = readJsonData('vehicles.json', []);
    if (!is_array($current)) {
        $current = [];
    }

    $found = false;
    $next = [];
    foreach ($current as $v) {
        if (is_array($v) && ($v['id'] ?? '') === $vehicle['id']) {
            $next[] = $vehicle;
            $found = true;
        } else {
            $next[] = $v;
        }
    }
    if (!$found) {
        array_unshift($next, $vehicle);
    }

    writeJsonData('vehicles.json', $next);
    echo json_encode(['success' => true, 'vehicle' => $vehicle]);
    exit();
}

if ($method === 'DELETE') {
    $id = trim($_GET['id'] ?? '');
    if ($id === '') {
        $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
        $parts = explode('/', trim($path, '/'));
        $last = end($parts);
        if ($last && $last !== 'vehicles.php' && $last !== 'vehicles') {
            $id = urldecode($last);
        }
    }

    if ($id === '') {
        http_response_code(400);
        echo json_encode(['error' => 'ID requerido']);
        exit();
    }

    $current = readJsonData('vehicles.json', []);
    if (!is_array($current)) {
        $current = [];
    }
    $next = array_values(array_filter($current, function ($v) use ($id) {
        return is_array($v) && ($v['id'] ?? '') !== $id;
    }));

    writeJsonData('vehicles.json', $next);
    echo json_encode(['success' => true]);
    exit();
}

http_response_code(405);
echo json_encode(['error' => 'Método no permitido']);
