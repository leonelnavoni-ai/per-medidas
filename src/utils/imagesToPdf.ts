/**
 * Pure TypeScript utility to convert 1 or more camera/gallery images into
 * a valid multi-page PDF 1.4 file (JPEG DCTDecode) with exact byte offsets.
 * Zero external dependencies — ideal for mobile field capture on 4G.
 */

interface EncodedPage {
  jpegBytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  pageWidthPt: number;
  pageHeightPt: number;
}

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;
const MAX_IMAGE_DIM = 1600;
const JPEG_QUALITY = 0.82;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`No se pudo leer la imagen "${file.name}".`));
    };
    img.src = url;
  });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function encodeFileToJpegPage(file: File): Promise<EncodedPage> {
  const img = await loadImage(file);
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width <= 0 || height <= 0) {
    throw new Error(`La imagen "${file.name}" tiene dimensiones inválidas.`);
  }

  // Scale down large phone photos to keep PDF fast to upload on cPanel/4G
  const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para generar el PDF.');
  }
  // White background in case of transparent PNG/WebP
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const jpegBytes = dataUrlToUint8Array(dataUrl);

  // Use landscape A4 if the photo is landscape, otherwise portrait A4
  const isLandscape = width > height;
  return {
    jpegBytes,
    pixelWidth: width,
    pixelHeight: height,
    pageWidthPt: isLandscape ? A4_HEIGHT_PT : A4_WIDTH_PT,
    pageHeightPt: isLandscape ? A4_WIDTH_PT : A4_HEIGHT_PT,
  };
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export async function imagesToPdfFile(files: File[], outputBaseName = 'oficio_foto'): Promise<File> {
  if (!files || files.length === 0) {
    throw new Error('Seleccioná al menos una imagen para convertir a PDF.');
  }

  const encoder = new TextEncoder();
  const pages: EncodedPage[] = [];
  for (const f of files) {
    pages.push(await encodeFileToJpegPage(f));
  }

  // Object layout:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..n-1):
  //   pageObj = 3 + i*3
  //   imgObj  = 4 + i*3
  //   cntObj  = 5 + i*3
  const chunks: Uint8Array[] = [];
  let cursor = 0;
  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushText = (text: string) => pushBytes(encoder.encode(text));

  const offsets: number[] = [0]; // index 0 unused
  const pageIds = pages.map((_, i) => 3 + i * 3);

  // Binary marker comment after header (standard PDF 1.4 binary hint)
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Obj 1: Catalog
  offsets.push(cursor);
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets.push(cursor);
  pushText(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);

  pages.forEach((page, i) => {
    const pageObj = 3 + i * 3;
    const imgObj = 4 + i * 3;
    const cntObj = 5 + i * 3;
    const imgName = `Im${i + 1}`;

    // Fit image inside A4 page keeping aspect ratio with small margin
    const margin = 18;
    const availW = page.pageWidthPt - margin * 2;
    const availH = page.pageHeightPt - margin * 2;
    const ratio = Math.min(availW / page.pixelWidth, availH / page.pixelHeight);
    const drawW = page.pixelWidth * ratio;
    const drawH = page.pixelHeight * ratio;
    const posX = (page.pageWidthPt - drawW) / 2;
    const posY = (page.pageHeightPt - drawH) / 2;

    const contentStream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${posX.toFixed(2)} ${posY.toFixed(2)} cm\n/${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    // Page object
    offsets.push(cursor);
    pushText(
      `${pageObj} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.pageWidthPt.toFixed(2)} ${page.pageHeightPt.toFixed(2)}] ` +
        `/Resources << /XObject << /${imgName} ${imgObj} 0 R >> >> /Contents ${cntObj} 0 R >>\n` +
        `endobj\n`
    );

    // Image XObject
    offsets.push(cursor);
    pushText(
      `${imgObj} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushText('\nendstream\nendobj\n');

    // Content stream object
    offsets.push(cursor);
    pushText(`${cntObj} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText('endstream\nendobj\n');
  });

  const xrefOffset = cursor;
  pushText(`xref\n0 ${offsets.length}\n`);
  pushText('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushText(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const pdfBytes = concatUint8Arrays(chunks);
  const safeName =
    outputBaseName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_\-]/g, '_')
      .slice(0, 50) || 'oficio_foto';

  return new File([pdfBytes.buffer as ArrayBuffer], `${safeName}_${Date.now()}.pdf`, { type: 'application/pdf' });
}
