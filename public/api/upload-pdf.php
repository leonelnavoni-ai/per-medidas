<?php
// ==========================================================
// SUBIDA DE ARCHIVOS PDF AL SERVIDOR WEB (cPanel / Apache / LiteSpeed)
// Valida cabecera %PDF, límites PHP y guarda en uploads/pdfs/
// ==========================================================

require_once __DIR__ . '/db.php';

$authCtx = requireAuthPhp($pdo);
if (!userCanEditMeasuresPhp($authCtx['user'])) {
    http_response_code(403);
    echo json_encode(['error' => 'Permisos insuficientes para subir archivos PDF.', 'code' => 'FORBIDDEN']);
    exit();
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Método no permitido. Utilice POST con multipart/form-data.']);
    exit();
}

// Detectar si el POST excedió post_max_size de PHP (cuando $_FILES y $_POST llegan vacíos)
$contentLength = isset($_SERVER['CONTENT_LENGTH']) ? (int)$_SERVER['CONTENT_LENGTH'] : 0;
if (empty($_FILES) && empty($_POST) && $contentLength > 0) {
    $postMax = ini_get('post_max_size') ?: 'desconocido';
    http_response_code(413);
    echo json_encode([
        'error' => "El archivo supera el límite post_max_size del servidor cPanel ({$postMax}). Reduzca el tamaño del PDF o aumente post_max_size / upload_max_filesize en cPanel > MultiPHP INI Editor."
    ]);
    exit();
}

if (!isset($_FILES['pdf'])) {
    http_response_code(400);
    echo json_encode(['error' => 'No se recibió ningún archivo en el campo "pdf".']);
    exit();
}

$file = $_FILES['pdf'];
if ($file['error'] !== UPLOAD_ERR_OK) {
    $uploadMax = ini_get('upload_max_filesize') ?: 'desconocido';
    $errorMessages = [
        UPLOAD_ERR_INI_SIZE   => "El PDF supera el límite upload_max_filesize del servidor cPanel ({$uploadMax}).",
        UPLOAD_ERR_FORM_SIZE  => 'El PDF supera el tamaño máximo permitido por el formulario.',
        UPLOAD_ERR_PARTIAL    => 'El archivo PDF se subió de forma incompleta. Intente nuevamente.',
        UPLOAD_ERR_NO_FILE    => 'No se seleccionó ningún archivo PDF para subir.',
        UPLOAD_ERR_NO_TMP_DIR => 'Falta el directorio temporal en el servidor PHP.',
        UPLOAD_ERR_CANT_WRITE => 'No se pudo escribir el archivo PDF en el disco del servidor.',
        UPLOAD_ERR_EXTENSION  => 'Una extensión de PHP detuvo la subida del archivo.',
    ];
    $code = ($file['error'] === UPLOAD_ERR_INI_SIZE || $file['error'] === UPLOAD_ERR_FORM_SIZE) ? 413 : 400;
    http_response_code($code);
    echo json_encode([
        'error' => $errorMessages[$file['error']] ?? ('Error de subida PHP (código ' . $file['error'] . ').')
    ]);
    exit();
}

$origName = basename($file['name'] ?? 'documento.pdf');
$ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
$maxBytes = 50 * 1024 * 1024; // 50 MB

if ($ext !== 'pdf') {
    http_response_code(400);
    echo json_encode(['error' => 'Solo se permiten archivos en formato PDF (.pdf).']);
    exit();
}

if ((int)$file['size'] <= 0) {
    http_response_code(400);
    echo json_encode(['error' => 'El archivo PDF está vacío (0 bytes).']);
    exit();
}

if ((int)$file['size'] > $maxBytes) {
    http_response_code(413);
    echo json_encode(['error' => 'El archivo PDF supera el límite máximo permitido de 50 MB.']);
    exit();
}

// Validar firma mágica %PDF real
$fh = @fopen($file['tmp_name'], 'rb');
$magic = $fh ? fread($fh, 5) : '';
if ($fh) {
    fclose($fh);
}
if (strpos($magic, '%PDF') !== 0) {
    http_response_code(400);
    echo json_encode(['error' => 'El archivo seleccionado no es un documento PDF válido (falta cabecera %PDF).']);
    exit();
}

// Directorios en el servidor web (public_html/uploads/pdfs y respaldo)
$primaryDir = dirname(__DIR__) . '/uploads/pdfs';
$secondaryDir = dirname(__DIR__, 2) . '/uploads/pdfs';

if (!is_dir($primaryDir)) {
    @mkdir($primaryDir, 0755, true);
}
if (!is_dir($secondaryDir)) {
    @mkdir($secondaryDir, 0755, true);
}

$rawBase = pathinfo($origName, PATHINFO_FILENAME);
if (function_exists('iconv')) {
    $ascii = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $rawBase);
    if ($ascii !== false) {
        $rawBase = $ascii;
    }
}
$safeBase = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $rawBase);
$safeBase = trim(substr($safeBase, 0, 50), '_');
if ($safeBase === '') {
    $safeBase = 'oficio';
}
$uniqueName = time() . '_' . rand(100, 999) . '_' . $safeBase . '.pdf';
$targetFilePath = $primaryDir . '/' . $uniqueName;

$saved = false;
if (is_dir($primaryDir) && is_writable($primaryDir)) {
    $saved = @move_uploaded_file($file['tmp_name'], $targetFilePath);
}

if (!$saved && is_dir($secondaryDir) && is_writable($secondaryDir)) {
    $targetFilePath = $secondaryDir . '/' . $uniqueName;
    $saved = @move_uploaded_file($file['tmp_name'], $targetFilePath);
} elseif ($saved && is_dir($secondaryDir) && is_writable($secondaryDir)) {
    @copy($targetFilePath, $secondaryDir . '/' . $uniqueName);
}

if (!$saved) {
    http_response_code(500);
    echo json_encode([
        'error' => 'No se pudo guardar el archivo PDF en uploads/pdfs/. Verifique en cPanel que la carpeta exista y tenga permisos de escritura (755).'
    ]);
    exit();
}

@chmod($targetFilePath, 0644);

$fileUrl = '/uploads/pdfs/' . $uniqueName;
$fileSize = @filesize($targetFilePath) ?: (int)$file['size'];
$measureId = isset($_POST['measureId']) ? trim((string)$_POST['measureId']) : '';
$docId = $measureId !== '' ? ('measure-pdf-' . preg_replace('/[^a-zA-Z0-9_\-]/', '_', $measureId)) : ('doc-' . time() . '-' . rand(100, 999));

$newDoc = [
    'id' => $docId,
    'name' => $origName,
    'mimeType' => 'application/pdf',
    'size' => $fileSize,
    'createdTime' => date('c'),
    'modifiedTime' => date('c'),
    'category' => 'Medidas Judiciales',
    'tags' => ['PDF Servidor', $origName],
    'isHostedLocal' => true,
    'serverPdfUrl' => $fileUrl,
    'fileUrl' => $fileUrl,
    'originalName' => $origName,
    'description' => 'Archivo PDF subido y alojado en servidor policial (/uploads/pdfs).',
    'uploadedBy' => 'Operador Policial',
    'folderPath' => 'Servidor Policial / Documentos',
    'createdAt' => date('c'),
];

// Guardar en documents.json sin duplicar el mismo id/archivo
$currDocs = readJsonData('documents.json', []);
$filteredDocs = array_values(array_filter($currDocs, function ($d) use ($docId, $uniqueName) {
    if (($d['id'] ?? '') === $docId) {
        return false;
    }
    $existingUrl = $d['serverPdfUrl'] ?? $d['fileUrl'] ?? '';
    return basename(parse_url($existingUrl, PHP_URL_PATH) ?: '') !== $uniqueName;
}));
array_unshift($filteredDocs, $newDoc);
writeJsonData('documents.json', $filteredDocs);

if ($pdo !== null) {
    try {
        $stmt = $pdo->prepare("
            INSERT INTO documentos_pdf (id, name, file_url, size, mime_type, original_name, created_at)
            VALUES (:id, :name, :file_url, :size, 'application/pdf', :orig_name, NOW())
            ON DUPLICATE KEY UPDATE
              name = VALUES(name),
              file_url = VALUES(file_url),
              size = VALUES(size),
              original_name = VALUES(original_name)
        ");
        $stmt->execute([
            ':id' => $docId,
            ':name' => $origName,
            ':file_url' => $fileUrl,
            ':size' => $fileSize,
            ':orig_name' => $origName
        ]);
    } catch (Exception $e) {}
}

echo json_encode([
    'success' => true,
    'id' => $docId,
    'fileUrl' => $fileUrl,
    'fileName' => $uniqueName,
    'originalName' => $origName,
    'fileSize' => $fileSize,
    'mimeType' => 'application/pdf',
    'uploadedAt' => date('c')
]);
