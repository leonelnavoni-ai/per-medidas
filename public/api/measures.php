<?php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/delete-pdf.php';

$authCtx = requireAuthPhp($pdo);
$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'DELETE' && !userCanDeleteMeasuresPhp($authCtx['user'])) {
    http_response_code(403);
    echo json_encode(['error' => 'Permisos insuficientes para eliminar medidas judiciales.', 'code' => 'FORBIDDEN']);
    exit();
}
if ($method === 'POST' && !userCanEditMeasuresPhp($authCtx['user'])) {
    http_response_code(403);
    echo json_encode(['error' => 'Permisos insuficientes para modificar medidas judiciales.', 'code' => 'FORBIDDEN']);
    exit();
}

function getRequestedMeasureId() {
    if (!empty($_GET['id'])) {
        return trim($_GET['id']);
    }
    $raw = file_get_contents('php://input');
    if ($raw) {
        $data = json_decode($raw, true);
        if (is_array($data) && !empty($data['id'])) {
            return trim($data['id']);
        }
    }
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $parts = explode('/', trim($path, '/'));
    $last = end($parts);
    if ($last && $last !== 'measures.php' && $last !== 'measures') {
        return urldecode($last);
    }
    return null;
}

function getDeletePdfHints() {
    $hints = [];
    $raw = file_get_contents('php://input');
    $data = $raw ? json_decode($raw, true) : [];
    if (!is_array($data)) {
        $data = [];
    }
    $serverPdfUrl = $data['serverPdfUrl'] ?? $_GET['serverPdfUrl'] ?? '';
    $pdfFileName = $data['pdfFileName'] ?? $_GET['pdfFileName'] ?? '';
    if (is_string($serverPdfUrl) && trim($serverPdfUrl) !== '') {
        $hints[] = trim($serverPdfUrl);
    }
    if (is_string($pdfFileName) && trim($pdfFileName) !== '') {
        $hints[] = trim($pdfFileName);
    }
    return $hints;
}

function cleanupMeasurePdfsPhp($removedMeasures, $remainingMeasures, $extraHints, $pdo) {
    $candidates = [];
    foreach ($removedMeasures as $m) {
        if (!is_array($m)) {
            continue;
        }
        if (!empty($m['serverPdfUrl'])) {
            $candidates[] = $m['serverPdfUrl'];
        }
        if (!empty($m['pdfFileName'])) {
            $candidates[] = $m['pdfFileName'];
        }
        if (!empty($m['datosExtra'])) {
            $extra = is_string($m['datosExtra']) ? json_decode($m['datosExtra'], true) : $m['datosExtra'];
            if (is_array($extra)) {
                if (!empty($extra['serverPdfUrl'])) {
                    $candidates[] = $extra['serverPdfUrl'];
                }
                if (!empty($extra['pdfFileName'])) {
                    $candidates[] = $extra['pdfFileName'];
                }
            }
        }
    }
    foreach ($extraHints as $h) {
        $candidates[] = $h;
    }

    $candidates = array_values(array_unique($candidates));
    $deletedCount = 0;
    foreach ($candidates as $ref) {
        if (deletePdfFileIfUnusedPhp($ref, $remainingMeasures, $pdo)) {
            $deletedCount++;
        }
    }
    return $deletedCount;
}

function deleteMeasureByIdPhp($delId, $extraHints, $pdo) {
    $current = readJsonData('measures.json', []);
    $removed = [];
    $filtered = [];

    foreach ($current as $m) {
        if (($m['id'] ?? '') === $delId) {
            $removed[] = $m;
        } else {
            $filtered[] = $m;
        }
    }

    if ($pdo !== null) {
        try {
            $fetchStmt = $pdo->prepare("SELECT id, datos_extra as datosExtra FROM medidas_judiciales WHERE id = :id");
            $fetchStmt->execute([':id' => $delId]);
            $row = $fetchStmt->fetch();
            if ($row) {
                $removed[] = $row;
            }
            $stmt = $pdo->prepare("DELETE FROM medidas_judiciales WHERE id = :id");
            $stmt->execute([':id' => $delId]);
        } catch (Exception $e) {}
    }

    writeJsonData('measures.json', array_values($filtered));

    // Combinar medidas restantes de SQL si corresponde para no borrar PDFs compartidos
    $remainingForCheck = $filtered;
    if ($pdo !== null) {
        try {
            $rows = $pdo->query("SELECT id, datos_extra as datosExtra FROM medidas_judiciales")->fetchAll();
            foreach ($rows as $r) {
                if (!empty($r['datosExtra'])) {
                    $decoded = json_decode($r['datosExtra'], true);
                    if (is_array($decoded)) {
                        $remainingForCheck[] = $decoded;
                    }
                }
            }
        } catch (Exception $e) {}
    }

    return cleanupMeasurePdfsPhp($removed, $remainingForCheck, $extraHints, $pdo);
}

try {
    // 1. LISTAR MEDIDAS (GET)
    if ($method === 'GET') {
        $items = [];
        if ($pdo !== null) {
            try {
                $stmt = $pdo->query("SELECT id, caratula, expediente, juzgado, tipo_medida as tipoMedida, estado, fecha_inicio as fechaInicio, fecha_vencimiento as fechaVencimiento, notificados, observaciones, datos_extra as datosExtra, created_at as createdAt FROM medidas_judiciales ORDER BY created_at DESC");
                $rows = $stmt->fetchAll();
                $items = array_map(function($m) {
                    if (!empty($m['datosExtra'])) {
                        $decoded = json_decode($m['datosExtra'], true);
                        if (is_array($decoded)) {
                            unset($m['datosExtra']);
                            return array_merge($m, $decoded);
                        }
                    }
                    unset($m['datosExtra']);
                    return $m;
                }, $rows);
            } catch (Exception $e) {
                $items = readJsonData('measures.json', []);
            }
        } else {
            $items = readJsonData('measures.json', []);
        }

        echo json_encode($items);
        exit();
    }

    // 2. GUARDAR MEDIDAS (POST)
    if ($method === 'POST') {
        $raw = file_get_contents('php://input');
        $data = json_decode($raw, true);

        if (!is_array($data)) {
            http_response_code(400);
            echo json_encode(['error' => 'Formato JSON inválido']);
            exit();
        }

        // A. Acción de borrado vía POST: { "action": "delete", "id": "..." }
        if (isset($data['action']) && $data['action'] === 'delete' && !empty($data['id'])) {
            if (!userCanDeleteMeasuresPhp($authCtx['user'])) {
                http_response_code(403);
                echo json_encode(['error' => 'Permisos insuficientes para eliminar medidas judiciales.', 'code' => 'FORBIDDEN']);
                exit();
            }
            $delId = trim($data['id']);
            $extraHints = [];
            if (!empty($data['serverPdfUrl'])) {
                $extraHints[] = trim((string)$data['serverPdfUrl']);
            }
            if (!empty($data['pdfFileName'])) {
                $extraHints[] = trim((string)$data['pdfFileName']);
            }
            $deletedPdfs = deleteMeasureByIdPhp($delId, $extraHints, $pdo);

            echo json_encode([
                'success' => true,
                'deletedId' => $delId,
                'deletedPdfs' => $deletedPdfs
            ]);
            exit();
        }

        // B. Lista completa de medidas (Array, incluyendo [] vacío)
        $isList = isPhpListArray($data);
        if ($isList) {
            $measuresList = $data;
            $previousMeasures = readJsonData('measures.json', []);
            $newIds = [];
            foreach ($measuresList as $m) {
                if (is_array($m) && !empty($m['id'])) {
                    $newIds[$m['id']] = true;
                }
            }
            $removedMeasures = array_values(array_filter($previousMeasures, function ($m) use ($newIds) {
                return is_array($m) && !empty($m['id']) && !isset($newIds[$m['id']]);
            }));

            writeJsonData('measures.json', $measuresList);

            if ($pdo !== null) {
                try {
                    $validIds = [];
                    $stmt = $pdo->prepare("
                        INSERT INTO medidas_judiciales (id, caratula, expediente, juzgado, tipo_medida, estado, fecha_inicio, fecha_vencimiento, notificados, observaciones, datos_extra, created_at)
                        VALUES (:id, :caratula, :expediente, :juzgado, :tipo_medida, :estado, :fecha_inicio, :fecha_vencimiento, :notificados, :observaciones, :datos_extra, NOW())
                        ON DUPLICATE KEY UPDATE
                          caratula = VALUES(caratula),
                          expediente = VALUES(expediente),
                          juzgado = VALUES(juzgado),
                          tipo_medida = VALUES(tipo_medida),
                          estado = VALUES(estado),
                          fecha_inicio = VALUES(fecha_inicio),
                          fecha_vencimiento = VALUES(fecha_vencimiento),
                          notificados = VALUES(notificados),
                          observaciones = VALUES(observaciones),
                          datos_extra = VALUES(datos_extra)
                    ");

                    foreach ($measuresList as $m) {
                        $mId = $m['id'] ?? ('med-' . bin2hex(random_bytes(6)));
                        $validIds[] = $mId;
                        $stmt->execute([
                            ':id' => $mId,
                            ':caratula' => $m['caratula'] ?? ($m['victima'] ?? 'Sin carátula'),
                            ':expediente' => $m['expediente'] ?? ($m['nroOficio'] ?? null),
                            ':juzgado' => $m['juzgado'] ?? ($m['provenienteDe'] ?? null),
                            ':tipo_medida' => $m['tipoMedida'] ?? $m['tipo_medida'] ?? 'Medida Cautelar',
                            ':estado' => $m['estado'] ?? ($m['estadoVigencia'] ?? 'vigente'),
                            ':fecha_inicio' => parseSqlDateSafe($m['fechaInicio'] ?? $m['fechaDesde'] ?? ''),
                            ':fecha_vencimiento' => parseSqlDateSafe($m['fechaVencimiento'] ?? $m['fechaHasta'] ?? ''),
                            ':notificados' => !empty($m['notificados']) ? (is_array($m['notificados']) ? json_encode($m['notificados']) : $m['notificados']) : null,
                            ':observaciones' => $m['observaciones'] ?? null,
                            ':datos_extra' => json_encode($m)
                        ]);
                    }

                    if (!empty($validIds)) {
                        $placeholders = implode(',', array_fill(0, count($validIds), '?'));
                        $delStmt = $pdo->prepare("DELETE FROM medidas_judiciales WHERE id NOT IN ($placeholders)");
                        $delStmt->execute($validIds);
                    } else {
                        $pdo->exec("DELETE FROM medidas_judiciales");
                    }
                } catch (Exception $e) {}
            }

            // Limpiar PDFs huérfanos si se eliminaron medidas desde la lista completa
            if (count($removedMeasures) > 0) {
                cleanupMeasurePdfsPhp($removedMeasures, $measuresList, [], $pdo);
            }

            echo json_encode($measuresList);
            exit();
        }

        // C. Medida individual (Objeto único)
        if (isset($data['id']) || isset($data['caratula']) || isset($data['victima'])) {
            $measure = $data;
            if (empty($measure['id'])) {
                $measure['id'] = 'med-' . bin2hex(random_bytes(6));
            }

            $current = readJsonData('measures.json', []);
            $found = false;
            $oldPdfCandidates = [];
            foreach ($current as &$m) {
                if (($m['id'] ?? '') === $measure['id']) {
                    // Si se desvincula explícitamente el PDF, limpiar sus campos en ambos objetos y borrar el archivo luego
                    if (array_key_exists('hasCustomPdf', $measure) && $measure['hasCustomPdf'] === false) {
                        if (!empty($m['serverPdfUrl'])) $oldPdfCandidates[] = $m['serverPdfUrl'];
                        if (!empty($m['pdfFileName'])) $oldPdfCandidates[] = $m['pdfFileName'];
                        unset($m['serverPdfUrl'], $m['pdfFileName'], $m['pdfBlobUrl'], $m['pdfBase64'], $m['pdfFileSize']);
                        unset($measure['serverPdfUrl'], $measure['pdfFileName'], $measure['pdfBlobUrl'], $measure['pdfBase64'], $measure['pdfFileSize']);
                    }
                    $m = array_merge($m, $measure);
                    $found = true;
                    break;
                }
            }
            unset($m);
            if (!$found) {
                array_unshift($current, $measure);
            }
            writeJsonData('measures.json', $current);

            if ($pdo !== null) {
                try {
                    $stmt = $pdo->prepare("
                        INSERT INTO medidas_judiciales (id, caratula, expediente, juzgado, tipo_medida, estado, fecha_inicio, fecha_vencimiento, notificados, observaciones, datos_extra, created_at)
                        VALUES (:id, :caratula, :expediente, :juzgado, :tipo_medida, :estado, :fecha_inicio, :fecha_vencimiento, :notificados, :observaciones, :datos_extra, NOW())
                        ON DUPLICATE KEY UPDATE
                          caratula = VALUES(caratula),
                          expediente = VALUES(expediente),
                          juzgado = VALUES(juzgado),
                          tipo_medida = VALUES(tipo_medida),
                          estado = VALUES(estado),
                          fecha_inicio = VALUES(fecha_inicio),
                          fecha_vencimiento = VALUES(fecha_vencimiento),
                          notificados = VALUES(notificados),
                          observaciones = VALUES(observaciones),
                          datos_extra = VALUES(datos_extra)
                    ");
                    $stmt->execute([
                        ':id' => $measure['id'],
                        ':caratula' => $measure['caratula'] ?? ($measure['victima'] ?? 'Sin carátula'),
                        ':expediente' => $measure['expediente'] ?? ($measure['nroOficio'] ?? null),
                        ':juzgado' => $measure['juzgado'] ?? ($measure['provenienteDe'] ?? null),
                        ':tipo_medida' => $measure['tipoMedida'] ?? $measure['tipo_medida'] ?? 'Medida Cautelar',
                        ':estado' => $measure['estado'] ?? ($measure['estadoVigencia'] ?? 'vigente'),
                        ':fecha_inicio' => parseSqlDateSafe($measure['fechaInicio'] ?? $measure['fechaDesde'] ?? ''),
                        ':fecha_vencimiento' => parseSqlDateSafe($measure['fechaVencimiento'] ?? $measure['fechaHasta'] ?? ''),
                        ':notificados' => !empty($measure['notificados']) ? (is_array($measure['notificados']) ? json_encode($measure['notificados']) : $measure['notificados']) : null,
                        ':observaciones' => $measure['observaciones'] ?? null,
                        ':datos_extra' => json_encode($measure)
                    ]);
                } catch (Exception $e) {}
            }

            if (count($oldPdfCandidates) > 0) {
                cleanupMeasurePdfsPhp([], $current, $oldPdfCandidates, $pdo);
            }

            echo json_encode($measure);
            exit();
        }

        http_response_code(400);
        echo json_encode(['error' => 'Formato no reconocido']);
        exit();
    }

    // 3. ELIMINAR MEDIDA (DELETE)
    if ($method === 'DELETE') {
        $mId = getRequestedMeasureId();
        if (!$mId) {
            http_response_code(400);
            echo json_encode(['error' => 'Se requiere el ID de la medida a eliminar']);
            exit();
        }

        $extraHints = getDeletePdfHints();
        $deletedPdfs = deleteMeasureByIdPhp($mId, $extraHints, $pdo);

        echo json_encode([
            'success' => true,
            'deletedId' => $mId,
            'deletedPdfs' => $deletedPdfs
        ]);
        exit();
    }

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => 'Error en el servidor: ' . $e->getMessage()]);
}
