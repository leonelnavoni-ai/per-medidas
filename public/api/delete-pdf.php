<?php
// ==========================================================
// ELIMINACIÓN SEGURA DE ARCHIVOS PDF EN EL SERVIDOR (cPanel)
// Solo elimina el archivo si ninguna otra medida lo referencia
// ==========================================================

require_once __DIR__ . '/db.php';

function extractSafePdfName($raw) {
    if (!is_string($raw) || trim($raw) === '') {
        return '';
    }
    $decoded = rawurldecode(trim($raw));
    $path = parse_url($decoded, PHP_URL_PATH);
    $base = basename($path !== null && $path !== false ? $path : $decoded);
    $base = str_replace(["\r", "\n", '"', "\0"], '', $base);
    if ($base === '' || $base === '.' || $base === '..') {
        return '';
    }
    return $base;
}

function getAllPdfUploadDirs() {
    return [
        dirname(__DIR__) . '/uploads/pdfs',
        dirname(__DIR__, 2) . '/uploads/pdfs',
        __DIR__ . '/../uploads/pdfs',
        __DIR__ . '/uploads/pdfs',
    ];
}

function deletePdfFileIfUnusedPhp($rawRef, $remainingMeasures, $pdo = null) {
    $fileName = extractSafePdfName($rawRef);
    if ($fileName === '') {
        return false;
    }

    foreach ($remainingMeasures as $m) {
        if (!is_array($m)) {
            continue;
        }
        $mUrlFile = extractSafePdfName($m['serverPdfUrl'] ?? '');
        $mFileName = extractSafePdfName($m['pdfFileName'] ?? '');
        if (($mUrlFile !== '' && $mUrlFile === $fileName) || ($mFileName !== '' && $mFileName === $fileName)) {
            return false;
        }
    }

    $deletedAny = false;
    $checkedRealPaths = [];
    foreach (getAllPdfUploadDirs() as $dir) {
        $realDir = realpath($dir);
        if (!$realDir || !is_dir($realDir)) {
            continue;
        }
        $candidate = $realDir . DIRECTORY_SEPARATOR . $fileName;
        $realCandidate = realpath($candidate);
        if (!$realCandidate || dirname($realCandidate) !== $realDir) {
            continue;
        }
        if (isset($checkedRealPaths[$realCandidate])) {
            continue;
        }
        $checkedRealPaths[$realCandidate] = true;

        if (is_file($realCandidate)) {
            if (@unlink($realCandidate)) {
                $deletedAny = true;
            }
        }
    }

    // Limpiar también de documents.json
    $docs = readJsonData('documents.json', []);
    $nextDocs = array_values(array_filter($docs, function ($d) use ($fileName) {
        if (!is_array($d)) {
            return false;
        }
        $docUrlFile = extractSafePdfName($d['serverPdfUrl'] ?? $d['fileUrl'] ?? '');
        return $docUrlFile !== $fileName;
    }));
    if (count($nextDocs) !== count($docs)) {
        writeJsonData('documents.json', $nextDocs);
    }

    if ($pdo !== null) {
        try {
            $escapedName = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $fileName);
            $stmt = $pdo->prepare("DELETE FROM documentos_pdf WHERE file_url LIKE :pattern ESCAPE '\\\\'");
            $stmt->execute([':pattern' => '%/' . $escapedName]);
        } catch (Exception $e) {}
    }

    return $deletedAny;
}

// Solo ejecutar respuesta HTTP si este archivo es llamado directamente
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === 'delete-pdf.php') {
    $authCtx = requireAuthPhp($pdo);
    if (!userCanEditMeasuresPhp($authCtx['user'])) {
        http_response_code(403);
        echo json_encode(['error' => 'Permisos insuficientes para eliminar PDFs.', 'code' => 'FORBIDDEN']);
        exit();
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' && $_SERVER['REQUEST_METHOD'] !== 'DELETE') {
        http_response_code(405);
        echo json_encode(['error' => 'Método no permitido. Utilice POST o DELETE.']);
        exit();
    }

    $raw = file_get_contents('php://input');
    $body = $raw ? json_decode($raw, true) : [];
    if (!is_array($body)) {
        $body = [];
    }

    $target = $body['fileUrl'] ?? $body['fileName'] ?? $body['file'] ?? $_GET['fileUrl'] ?? $_GET['fileName'] ?? $_GET['file'] ?? '';
    $excludeMeasureId = trim((string)($body['measureId'] ?? $_GET['measureId'] ?? ''));

    $fileName = extractSafePdfName($target);
    if ($fileName === '') {
        http_response_code(400);
        echo json_encode(['error' => 'Se requiere el nombre o URL del archivo PDF a eliminar.']);
        exit();
    }

    $measuresPath = getJsonDataPath('measures.json');
    if (file_exists($measuresPath)) {
        $rawMeasures = @file_get_contents($measuresPath);
        $decodedMeasures = ($rawMeasures !== false) ? json_decode($rawMeasures, true) : null;
        if (!is_array($decodedMeasures)) {
            http_response_code(500);
            echo json_encode(['error' => 'No se pudo leer measures.json de forma segura para verificar referencias.']);
            exit();
        }
        $measures = $decodedMeasures;
    } else {
        $measures = [];
    }

    $remaining = $excludeMeasureId !== ''
        ? array_values(array_filter($measures, function ($m) use ($excludeMeasureId) {
            return ($m['id'] ?? '') !== $excludeMeasureId;
        }))
        : $measures;

    $deleted = deletePdfFileIfUnusedPhp($fileName, $remaining, $pdo);
    echo json_encode([
        'success' => true,
        'deleted' => $deleted,
        'fileName' => $fileName
    ]);
    exit();
}
