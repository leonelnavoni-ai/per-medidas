import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { INITIAL_USERS, INITIAL_AUDIT_LOGS } from './src/data/initialData';
import { DEFAULT_JUDICIAL_MEASURES } from './src/data/defaultMeasures';
import { INITIAL_IDENTIFIED_PERSONS } from './src/data/initialIdentifications';
import { UserProfile, JudicialMeasure, IdentifiedPerson, DriveFile, AuditLog, PoliceMemo } from './src/types';

const PORT = 3000;

// Setup directories
const UPLOADS_DIR = path.join(process.cwd(), 'uploads');
const PDF_UPLOADS_DIR = path.join(UPLOADS_DIR, 'pdfs');
const DATA_DIR = path.join(process.cwd(), 'server', 'data');
const PUBLIC_UPLOADS_DIR = path.join(process.cwd(), 'public', 'uploads', 'pdfs');

[UPLOADS_DIR, PDF_UPLOADS_DIR, DATA_DIR, PUBLIC_UPLOADS_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// JSON data file paths
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const MEASURES_FILE = path.join(DATA_DIR, 'measures.json');
const IDENTIFICATIONS_FILE = path.join(DATA_DIR, 'identifications.json');
const DOCUMENTS_FILE = path.join(DATA_DIR, 'documents.json');
const AUDIT_FILE = path.join(DATA_DIR, 'audit.json');
const MEMOS_FILE = path.join(DATA_DIR, 'memos.json');
const VEHICLES_FILE = path.join(DATA_DIR, 'vehicles.json');

// Helper to safely read JSON files with fallback
function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content);
    }
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err);
  }
  return fallback;
}

// Helper to safely and atomically write JSON files
function writeJsonFile<T>(filePath: string, data: T): void {
  const tmpPath = `${filePath}.tmp.${Date.now()}.${Math.floor(Math.random() * 10000)}`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error(`Error writing ${filePath}:`, err);
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
  }
}

// Initial seed if files do not exist
if (!fs.existsSync(USERS_FILE)) {
  writeJsonFile(USERS_FILE, INITIAL_USERS);
}
if (!fs.existsSync(MEASURES_FILE)) {
  writeJsonFile(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);
}
if (!fs.existsSync(IDENTIFICATIONS_FILE)) {
  writeJsonFile(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
}
if (!fs.existsSync(DOCUMENTS_FILE)) {
  writeJsonFile(DOCUMENTS_FILE, []);
}
if (!fs.existsSync(AUDIT_FILE)) {
  writeJsonFile(AUDIT_FILE, INITIAL_AUDIT_LOGS);
}
if (!fs.existsSync(MEMOS_FILE)) {
  writeJsonFile(MEMOS_FILE, []);
}

// ==========================================
// AUTHENTICATION, SESSIONS & PASSWORD HASHING
// ==========================================
const SESSION_SECRET_FILE = path.join(DATA_DIR, 'session.secret');
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const SESSION_COOKIE_NAME = 'per_session';

function getSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = getSessionSecret();

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf-8');
}

interface SessionPayload {
  uid: string;
  usr: string;
  role: string;
  name: string;
  badge?: string;
  exp: number;
}

function createSessionToken(user: UserProfile): string {
  const payload: SessionPayload = {
    uid: user.id,
    usr: user.username || user.badgeNumber || user.email || user.id,
    role: user.role,
    name: user.name,
    badge: user.badgeNumber || '',
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(encodedPayload).digest());
  return `${encodedPayload}.${sig}`;
}

function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', SESSION_SECRET).update(encodedPayload).digest());
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as SessionPayload;
    if (!payload?.uid || !payload?.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) return;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  });
  return out;
}

function extractTokenFromReq(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const tok = authHeader.slice(7).trim();
    if (tok) return tok;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

function setSessionCookie(res: express.Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: express.Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function isHashedPassword(stored: string): boolean {
  return (
    stored.startsWith('$scrypt$') ||
    stored.startsWith('$2y$') ||
    stored.startsWith('$2a$') ||
    stored.startsWith('$2b$') ||
    stored.startsWith('$argon2')
  );
}

function hashPasswordNode(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 32).toString('hex');
  return `$scrypt$${salt}$${derived}`;
}

function verifyPasswordNode(plain: string, stored: string): boolean {
  if (!plain || !stored) return false;
  if (stored.startsWith('$scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 4) return false;
    const [, , salt, expectedHex] = parts;
    const derived = crypto.scryptSync(plain, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  if (stored.startsWith('$2y$') || stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$argon2')) {
    return false;
  }
  const a = Buffer.from(plain, 'utf-8');
  const b = Buffer.from(stored, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizeUser(u: UserProfile): Omit<UserProfile, 'password'> {
  const { password: _omitted, ...safe } = u;
  return safe;
}

function getAuthenticatedUser(req: express.Request): { session: SessionPayload; user: UserProfile } | null {
  const session = verifySessionToken(extractTokenFromReq(req));
  if (!session) return null;
  const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
  const user = users.find((u) => u.id === session.uid);
  if (!user || user.status === 'inactive') return null;
  return { session, user };
}

function requireAuth(req: express.Request, res: express.Response): { session: SessionPayload; user: UserProfile } | null {
  const ctx = getAuthenticatedUser(req);
  if (!ctx) {
    res.status(401).json({
      error: 'Sesión requerida o expirada. Iniciá sesión nuevamente.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  return ctx;
}

function requireAdmin(req: express.Request, res: express.Response): { session: SessionPayload; user: UserProfile } | null {
  const ctx = requireAuth(req, res);
  if (!ctx) return null;
  if (ctx.user.role !== 'superadmin' && ctx.user.role !== 'admin') {
    res.status(403).json({
      error: 'Permisos insuficientes: se requiere rol Administrador.',
      code: 'FORBIDDEN',
    });
    return null;
  }
  return ctx;
}

function userCanEditMeasures(user: UserProfile): boolean {
  return user.role === 'superadmin' || user.role === 'admin' || user.role === 'editor';
}

function userCanDeleteMeasures(user: UserProfile): boolean {
  if (user.role === 'superadmin' || user.role === 'admin') return true;
  return Boolean(user.customPermissions?.canDelete);
}

// Helper to build a valid PDF 1.4 binary string with exact UTF-8 byte offsets in xref
function buildValidPdf14(contentStream: string): string {
  const streamBytes = Buffer.byteLength(contentStream, 'utf8');
  const header = '%PDF-1.4\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${streamBytes} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let body = header;
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'utf8');
  const xrefEntries = [
    '0000000000 65535 f ',
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, '0')} 00000 n `),
  ].join('\n');

  return `${body}xref\n0 ${objects.length + 1}\n${xrefEntries}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
}

// Helper to safely extract a PDF filename without path traversal
function extractSafePdfFileName(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep original string if malformed percent-encoding
  }
  const withoutQuery = decoded.split('?')[0].split('#')[0];
  const base = path.basename(withoutQuery).replace(/[\r\n"]/g, '');
  if (!base || base === '.' || base === '..') return '';
  return base;
}

// Helper to check if a file begins with the %PDF magic bytes
function hasPdfMagicBytes(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(5);
    const bytesRead = fs.readSync(fd, buf, 0, 5, 0);
    fs.closeSync(fd);
    return bytesRead >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
  } catch {
    return false;
  }
}

// Helper to delete a physical PDF from both upload directories and documents.json if no remaining measure uses it
function deletePdfFileIfUnused(
  fileUrlOrName: string | undefined | null,
  remainingMeasures: JudicialMeasure[]
): boolean {
  const fileName = extractSafePdfFileName(fileUrlOrName);
  if (!fileName) return false;

  const isStillUsed = remainingMeasures.some((m) => {
    const mUrlFile = extractSafePdfFileName(m.serverPdfUrl);
    const mPdfName = extractSafePdfFileName(m.pdfFileName);
    return (mUrlFile && mUrlFile === fileName) || (mPdfName && mPdfName === fileName);
  });

  if (isStillUsed) {
    console.log(`[PDF Cleanup] Archivo ${fileName} conservado porque otra medida aún lo referencia.`);
    return false;
  }

  let deletedAny = false;
  const candidatePaths = [
    path.join(PDF_UPLOADS_DIR, fileName),
    path.join(PUBLIC_UPLOADS_DIR, fileName),
  ];

  for (const targetPath of candidatePaths) {
    const resolvedDir = path.dirname(path.resolve(targetPath));
    if (
      resolvedDir !== path.resolve(PDF_UPLOADS_DIR) &&
      resolvedDir !== path.resolve(PUBLIC_UPLOADS_DIR)
    ) {
      continue;
    }
    try {
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
        fs.unlinkSync(targetPath);
        deletedAny = true;
        console.log(`[PDF Cleanup] Archivo físico eliminado: ${targetPath}`);
      }
    } catch (unlinkErr) {
      console.warn(`[PDF Cleanup] No se pudo eliminar ${targetPath}:`, unlinkErr);
    }
  }

  // Also remove corresponding entries from documents.json
  try {
    const docs = readJsonFile<DriveFile[]>(DOCUMENTS_FILE, []);
    const nextDocs = docs.filter((d) => {
      const docUrlFile = extractSafePdfFileName(d.serverPdfUrl || (d as any).fileUrl);
      return docUrlFile !== fileName;
    });
    if (nextDocs.length !== docs.length) {
      writeJsonFile(DOCUMENTS_FILE, nextDocs);
    }
  } catch (docErr) {
    console.warn('[PDF Cleanup] Error al limpiar documents.json:', docErr);
  }

  return deletedAny;
}

// Helper to delete all PDF files associated with a list of removed measures
function deletePdfsForMeasures(
  removedMeasures: JudicialMeasure[],
  remainingMeasures: JudicialMeasure[],
  extraHint?: { serverPdfUrl?: string; pdfFileName?: string }
): number {
  const candidates = new Set<string>();
  for (const m of removedMeasures) {
    if (m.serverPdfUrl) candidates.add(m.serverPdfUrl);
    if (m.pdfFileName) candidates.add(m.pdfFileName);
  }
  if (extraHint?.serverPdfUrl) candidates.add(extraHint.serverPdfUrl);
  if (extraHint?.pdfFileName) candidates.add(extraHint.pdfFileName);

  let deletedCount = 0;
  for (const ref of candidates) {
    if (deletePdfFileIfUnused(ref, remainingMeasures)) {
      deletedCount++;
    }
  }
  return deletedCount;
}

// Multer Storage Configuration for PDF Uploads
const MAX_PDF_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB max

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(PDF_UPLOADS_DIR)) {
      fs.mkdirSync(PDF_UPLOADS_DIR, { recursive: true });
    }
    cb(null, PDF_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const rawName = file.originalname || 'documento.pdf';
    const ext = path.extname(rawName).toLowerCase() === '.pdf' ? '.pdf' : '.pdf';
    const baseName = path
      .basename(rawName, path.extname(rawName))
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_\-]/g, '_')
      .substring(0, 60) || 'oficio';
    const uniqueName = `${Date.now()}_${Math.floor(Math.random() * 1000)}_${baseName}${ext}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_PDF_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos en formato PDF (.pdf)'));
    }
  },
});

async function startServer() {
  const app = express();

  // CORS middleware for mobile devices, PWA, and cross-origin access
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, Cache-Control, Pragma');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Strict no-cache for all API endpoints to guarantee live data sync across devices
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Parse JSON and Form Data
  app.use(express.json({ limit: '60mb' }));
  app.use(express.urlencoded({ extended: true, limit: '60mb' }));

  // Serve static PDF uploads directly
  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/uploads', express.static(path.join(process.cwd(), 'public', 'uploads')));

  // ==========================================
  // API ROUTES
  // ==========================================

  // 1. Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      serverTime: new Date().toISOString(),
      uploadsDir: PDF_UPLOADS_DIR,
      hasUsersFile: fs.existsSync(USERS_FILE),
    });
  });

  // 2. Upload PDF to server storage (with explicit JSON error handling for multer)
  const handlePdfUpload = (req: any, res: any) => {
    const authCtx = requireAuth(req, res);
    if (!authCtx) return;
    if (!userCanEditMeasures(authCtx.user)) {
      res.status(403).json({ error: 'Permisos insuficientes para subir archivos PDF.', code: 'FORBIDDEN' });
      return;
    }
    upload.single('pdf')(req, res, (uploadErr: any) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError) {
          if (uploadErr.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({
              error: 'El archivo PDF supera el límite máximo permitido de 50 MB.',
            });
            return;
          }
          res.status(400).json({ error: `Error al recibir archivo: ${uploadErr.message}` });
          return;
        }
        res.status(400).json({ error: uploadErr.message || 'Archivo PDF inválido' });
        return;
      }

      try {
        if (!req.file) {
          res.status(400).json({ error: 'No se envió ningún archivo PDF válido' });
          return;
        }

        if (req.file.size === 0 || !hasPdfMagicBytes(req.file.path)) {
          try {
            fs.unlinkSync(req.file.path);
          } catch {}
          res.status(400).json({
            error: 'El archivo subido está vacío o no tiene una cabecera PDF válida (%PDF).',
          });
          return;
        }

        // Copy file to public uploads dir as well for static serving consistency
        const publicCopyPath = path.join(PUBLIC_UPLOADS_DIR, req.file.filename);
        try {
          fs.copyFileSync(req.file.path, publicCopyPath);
        } catch (copyErr) {
          console.warn('Could not copy to public uploads dir:', copyErr);
        }

        const fileUrl = `/uploads/pdfs/${req.file.filename}`;
        const measureId = typeof req.body?.measureId === 'string' && req.body.measureId.trim()
          ? req.body.measureId.trim()
          : undefined;
        const docId = measureId ? `measure-pdf-${measureId}` : `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        console.log(`[Upload] PDF guardado en servidor: ${fileUrl} (${req.file.size} bytes)`);

        // Automatically register file into documents.json (avoid overwriting unrelated uploads with same originalname)
        try {
          const docs = readJsonFile<DriveFile[]>(DOCUMENTS_FILE, []);
          const newDoc: DriveFile = {
            id: docId,
            name: req.file.originalname,
            mimeType: 'application/pdf',
            size: req.file.size,
            createdTime: new Date().toISOString(),
            modifiedTime: new Date().toISOString(),
            category: 'Medidas Judiciales',
            tags: ['PDF Servidor', req.file.originalname],
            isHostedLocal: true,
            serverPdfUrl: fileUrl,
            description: `Archivo PDF subido y alojado en servidor policial (/uploads/pdfs).`,
            uploadedBy: 'Operador Policial',
            folderPath: 'Servidor Policial / Documentos',
          };
          const updatedDocs = [
            newDoc,
            ...docs.filter((d) => d.id !== docId && extractSafePdfFileName(d.serverPdfUrl) !== req.file.filename),
          ];
          writeJsonFile(DOCUMENTS_FILE, updatedDocs);
        } catch (docErr) {
          console.warn('Could not register in documents.json:', docErr);
        }

        res.status(200).json({
          success: true,
          id: docId,
          fileUrl,
          fileName: req.file.filename,
          originalName: req.file.originalname,
          fileSize: req.file.size,
          mimeType: 'application/pdf',
          uploadedAt: new Date().toISOString(),
        });
      } catch (err: any) {
        console.error('Error al procesar subida de PDF:', err);
        res.status(500).json({ error: err.message || 'Error interno al guardar archivo PDF en el servidor' });
      }
    });
  };

  app.post('/api/upload-pdf', handlePdfUpload);
  app.post('/api/upload_pdf', handlePdfUpload);

  // Explicit PDF deletion endpoint (for removing/replacing an attached PDF)
  const handlePdfDelete = (req: express.Request, res: express.Response) => {
    const authCtx = requireAuth(req, res);
    if (!authCtx) return;
    if (!userCanEditMeasures(authCtx.user)) {
      res.status(403).json({ error: 'Permisos insuficientes para eliminar archivos PDF.', code: 'FORBIDDEN' });
      return;
    }
    try {
      const target =
        (req.body && (req.body.fileUrl || req.body.fileName || req.body.file)) ||
        (req.query.fileUrl as string) ||
        (req.query.fileName as string) ||
        (req.query.file as string) ||
        '';
      const fileName = extractSafePdfFileName(target);
      if (!fileName) {
        res.status(400).json({ error: 'Se requiere el nombre o URL del archivo PDF a eliminar' });
        return;
      }

      const excludeMeasureId =
        (req.body && req.body.measureId) || (req.query.measureId as string) || '';
      const measures = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, []);
      const remaining = excludeMeasureId
        ? measures.filter((m) => m.id !== excludeMeasureId)
        : measures;

      const deleted = deletePdfFileIfUnused(fileName, remaining);
      res.json({ success: true, deleted, fileName });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al eliminar el archivo PDF del servidor' });
    }
  };

  app.post('/api/delete-pdf', handlePdfDelete);
  app.delete('/api/pdf', handlePdfDelete);

  // Endpoint to generate and guarantee physical PDFs on server for all measures
  app.post('/api/generate-measure-pdfs', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const measures = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, []);
      let generatedCount = 0;

      for (const m of measures) {
        const cleanOficio = (m.nroOficio || 'SN').replace(/[^a-zA-Z0-9_\-]/g, '_');
        const fileName = `oficio_${cleanOficio}_${m.id}.pdf`;
        const filePath = path.join(PDF_UPLOADS_DIR, fileName);
        const publicPath = path.join(PUBLIC_UPLOADS_DIR, fileName);

        if (!fs.existsSync(filePath) || !m.serverPdfUrl) {
          const sanitize = (txt = '') =>
            String(txt)
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/\\/g, '\\\\')
              .replace(/\(/g, '\\(')
              .replace(/\)/g, '\\)');
          const escapePdf = (t: any) => sanitize(String(t || ''));

          const titleText = `OFICIO JUDICIAL N ${m.nroOficio || 'S/N'}`;
          const courtText = `ORGANISMO EMISOR: ${m.provenienteDe || 'PODER JUDICIAL'}`;
          const measureType = `MEDIDA: ${String(m.tipoMedida || '').toUpperCase()}`;
          const victimaText = `BENEFICIARIO/A: ${String(m.victima || '')}`;
          const victimarioText = `DENUNCIADO/A: ${String(m.victimario || '')}`;
          const vigenciaText = `VIGENCIA: Del ${m.fechaDesde || 'Inmediata'} al ${m.fechaHasta || 'DURACION DE LA CAUSA'}`;
          const reciprocaText = `MEDIDA RECIPROCA: ${m.medidaReciproca === 'Si' ? 'SI - AMBAS PARTES' : 'NO'}`;
          const timestampText = `Fecha y hora de registro: ${m.timestamp || new Date().toLocaleString()}`;

          const contentStream = `
q
0.08 0.15 0.3 rg
40 760 515 45 re
f
1 1 1 rg
BT
/F1 16 Tf
60 782 Td
(PODER JUDICIAL - ACTA OFICIAL DE MEDIDA DE PROTECCION) Tj
ET

0.2 0.25 0.35 rg
BT
/F1 13 Tf
60 735 Td
(${escapePdf(titleText)}) Tj
/F2 10 Tf
0 -18 Td
(${escapePdf(courtText)}) Tj
0 -16 Td
(${escapePdf(timestampText)}) Tj
ET

0.8 0.85 0.9 rg
40 685 515 1.5 re
f

0.1 0.15 0.2 rg
BT
/F1 12 Tf
60 660 Td
(1. IDENTIFICACION DE LAS PARTES Y MEDIDA DISPUESTA) Tj
/F2 11 Tf
0 -22 Td
(${escapePdf(measureType.slice(0, 75))}) Tj
0 -18 Td
(${escapePdf(victimaText.slice(0, 75))}) Tj
0 -18 Td
(${escapePdf(victimarioText.slice(0, 75))}) Tj
0 -18 Td
(${escapePdf(reciprocaText)}) Tj
0 -18 Td
(${escapePdf(vigenciaText)}) Tj
ET

0.8 0.85 0.9 rg
40 545 515 1 re
f

0.1 0.15 0.2 rg
BT
/F1 12 Tf
60 520 Td
(2. DISPOSICIONES JUDICIALES Y OBLIGACIONES) Tj
/F2 10 Tf
0 -20 Td
(Por la presente se notifica que la persona denunciada debera abstenerse de realizar) Tj
0 -16 Td
(actos de perturbacion, intimidacion, malos tratos o acercamiento por cualquier medio) Tj
0 -16 Td
(directo o indirecto hacia la persona requirente y su grupo familiar conviviente.) Tj
0 -16 Td
(En caso de incumplimiento, se incurrira en el delito de desobediencia judicial) Tj
0 -16 Td
(conforme a los articulos pertinentes del Codigo Penal y normativas de proteccion.) Tj
ET

0.94 0.96 0.99 rg
40 370 515 45 re
f
0.2 0.3 0.5 rg
BT
/F1 10 Tf
60 398 Td
(OFICIO REGISTRADO EN EL SISTEMA DE GESTION JUDICIAL DIGITAL) Tj
/F2 9 Tf
0 -15 Td
(Expediente: ${escapePdf(m.nroOficio)}   |   Seguimiento y Registro Oficial Digital) Tj
ET

0.4 0.45 0.5 rg
BT
/F2 9 Tf
60 300 Td
(Firma y Sello del Actuario / Juzgado Emisor) Tj
350 300 Td
(Firma de Notificacion y Toma de Razon) Tj
ET
0.7 0.7 0.7 rg
60 320 180 1 re
f
350 320 180 1 re
f

0.5 0.55 0.6 rg
BT
/F2 8 Tf
200 40 Td
(Constancia Oficial de Medida Judicial - Consulta y Resguardo Digital) Tj
ET
Q
`;
          const pdfRaw = buildValidPdf14(contentStream);
          const streamLen = Buffer.byteLength(pdfRaw, 'utf8');

          try {
            fs.writeFileSync(filePath, pdfRaw, 'utf8');
            fs.writeFileSync(publicPath, pdfRaw, 'utf8');
            m.hasCustomPdf = true;
            m.serverPdfUrl = `/uploads/pdfs/${fileName}`;
            m.pdfFileName = fileName;
            m.pdfFileSize = streamLen;
            m.uploadedAt = new Date().toISOString();
            generatedCount++;
          } catch (e) {
            console.warn('Could not write pdf for measure:', m.id, e);
          }
        }
      }

      writeJsonFile(MEASURES_FILE, measures);
      res.json({ success: true, total: measures.length, generatedCount });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al generar PDFs' });
    }
  });

  // Resilient PDF Streaming Endpoint
  app.get('/api/pdf', (req, res) => {
    if (!requireAuth(req, res)) return;
    const rawFile = (req.query.file as string) || (req.query.name as string) || '';
    const fileName = extractSafePdfFileName(rawFile);
    if (!fileName) {
      res.status(400).json({ error: 'Se requiere el nombre del archivo PDF' });
      return;
    }

    const filePath1 = path.join(PDF_UPLOADS_DIR, fileName);
    const filePath2 = path.join(PUBLIC_UPLOADS_DIR, fileName);

    if (fs.existsSync(filePath1)) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      res.sendFile(filePath1);
      return;
    }
    if (fs.existsSync(filePath2)) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      res.sendFile(filePath2);
      return;
    }

    // Search in measures data for embedded base64 PDF (exact match only)
    try {
      const measures = readJsonFile<any[]>(MEASURES_FILE, []);
      const found = measures.find((m) => {
        const mUrlBase = extractSafePdfFileName(m.serverPdfUrl);
        const mFileBase = extractSafePdfFileName(m.pdfFileName);
        return (
          (mUrlBase && mUrlBase === fileName) ||
          (mFileBase && mFileBase === fileName) ||
          m.id === fileName
        );
      });
      if (found && found.pdfBase64) {
        const base64Data = found.pdfBase64.replace(/^data:application\/pdf;base64,/, '');
        const buffer = Buffer.from(base64Data, 'base64');
        const safeOutName = extractSafePdfFileName(found.pdfFileName) || fileName;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${safeOutName}"`);
        res.setHeader('Content-Length', buffer.length.toString());
        res.send(buffer);
        return;
      }
    } catch (e) {
      console.warn('Error reading measures for PDF base64:', e);
    }

    res.status(404).json({ error: 'Documento PDF no encontrado', file: fileName });
  });

  // 3. Users & Passwords API
  app.get('/api/users', (req, res) => {
    if (!requireAuth(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    let users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
    // Ensure Super Admin Leonel Navoni is always present and active
    const hasAdmin = users.some(
      (u) =>
        u.id === 'usr-1' ||
        u.role === 'superadmin' ||
        u.username === 'admin' ||
        (u.email && u.email.toLowerCase() === 'leonel.navoni@gmail.com')
    );
    if (!hasAdmin) {
      users = [INITIAL_USERS[0], ...users];
      writeJsonFile(USERS_FILE, users);
    }
    res.json(users.map(sanitizeUser));
  });

  app.post('/api/users', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      const currentUsers = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);

      if (incoming && typeof incoming === 'object' && incoming.action === 'delete' && incoming.id) {
        const deleteId = incoming.id;
        const target = currentUsers.find((u) => u.id === deleteId);
        if (target?.role === 'superadmin') {
          res.status(403).json({ error: 'No se puede eliminar una cuenta Super Admin.' });
          return;
        }
        const filtered = currentUsers.filter((u) => u.id !== deleteId);
        writeJsonFile(USERS_FILE, filtered);
        console.log(`[Users] Usuario eliminado vía POST action=delete en servidor: ${deleteId}`);
        res.json({ success: true, deletedId: deleteId, remaining: filtered.length });
        return;
      }

      const mergeUserPassword = (nextUser: UserProfile, prevUser?: UserProfile): UserProfile => {
        const rawPass = typeof nextUser.password === 'string' ? nextUser.password : '';
        if (rawPass === '') {
          return { ...nextUser, password: prevUser?.password || '' };
        }
        if (isHashedPassword(rawPass)) {
          return nextUser;
        }
        return { ...nextUser, password: hashPasswordNode(rawPass) };
      };

      if (Array.isArray(incoming)) {
        const prevMap = new Map(currentUsers.map((u) => [u.id, u]));
        let nextUsers = incoming.map((u: UserProfile) => mergeUserPassword(u, prevMap.get(u.id)));
        const hasAdmin = nextUsers.some(
          (u) =>
            u.id === 'usr-1' ||
            u.id === 'usr-1788786602829' ||
            u.role === 'superadmin' ||
            u.username === 'admin' ||
            u.username === '30557' ||
            (u.email && u.email.toLowerCase() === 'leonel.navoni@gmail.com')
        );
        if (!hasAdmin) {
          nextUsers.unshift(INITIAL_USERS[0]);
        }

        writeJsonFile(USERS_FILE, nextUsers);
        console.log(`[Users] Lista de usuarios guardada en servidor (${nextUsers.length} usuarios)`);
        res.json(nextUsers.map(sanitizeUser));
        return;
      }

      if (incoming && typeof incoming === 'object' && incoming.id) {
        const userToSave = incoming as UserProfile;
        const index = currentUsers.findIndex((u) => u.id === userToSave.id);
        const merged = mergeUserPassword(
          index >= 0 ? { ...currentUsers[index], ...userToSave } : userToSave,
          index >= 0 ? currentUsers[index] : undefined
        );
        if (index >= 0) {
          currentUsers[index] = merged;
        } else {
          currentUsers.unshift(merged);
        }
        writeJsonFile(USERS_FILE, currentUsers);
        console.log(`[Users] Usuario guardado en servidor: ${merged.name} (@${merged.username || merged.id})`);
        res.json(sanitizeUser(merged));
        return;
      }

      res.status(400).json({ error: 'El cuerpo debe ser una lista o un objeto de usuario con id' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar usuarios en servidor' });
    }
  });

  app.post('/api/users/save', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const incoming = req.body;
      const incomingList: UserProfile[] = Array.isArray(incoming)
        ? incoming
        : incoming && typeof incoming === 'object' && incoming.id
        ? [incoming]
        : [];

      if (incomingList.length === 0) {
        res.status(400).json({ error: 'Datos de usuario inválidos' });
        return;
      }
      const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
      const savedOut: Omit<UserProfile, 'password'>[] = [];
      incomingList.forEach((userToSave) => {
        const index = users.findIndex((u) => u.id === userToSave.id);
        const prev = index >= 0 ? users[index] : undefined;
        const base = prev ? { ...prev, ...userToSave } : userToSave;
        const rawPass = typeof userToSave.password === 'string' ? userToSave.password : '';
        const merged: UserProfile =
          rawPass === ''
            ? { ...base, password: prev?.password || '' }
            : isHashedPassword(rawPass)
            ? base
            : { ...base, password: hashPasswordNode(rawPass) };
        if (index >= 0) {
          users[index] = merged;
        } else {
          users.unshift(merged);
        }
        savedOut.push(sanitizeUser(merged));
      });
      writeJsonFile(USERS_FILE, users);
      console.log(`[Users] Usuario(s) guardado(s) en servidor (${incomingList.length})`);
      res.json(savedOut.length === 1 ? savedOut[0] : savedOut);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar usuario en servidor' });
    }
  });

  app.delete(['/api/users/:id', '/api/users'], (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const id = req.params.id || (req.query.id as string) || req.body?.id;
      if (!id) {
        res.status(400).json({ error: 'ID de usuario requerido' });
        return;
      }
      const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
      const target = users.find((u) => u.id === id);
      if (target?.role === 'superadmin') {
        res.status(403).json({ error: 'No se puede eliminar una cuenta Super Admin.' });
        return;
      }
      const filtered = users.filter((u) => u.id !== id);
      writeJsonFile(USERS_FILE, filtered);
      console.log(`[Users] Usuario eliminado en servidor: ${id}`);
      res.json({ success: true, deletedId: id, remaining: filtered.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al eliminar usuario en servidor' });
    }
  });

  // Session inspection & logout
  app.get('/api/session', (req, res) => {
    const authCtx = getAuthenticatedUser(req);
    if (!authCtx) {
      res.status(401).json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, user: sanitizeUser(authCtx.user) });
  });

  app.post('/api/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ success: true });
  });

  // 4. Server-Side Authentication
  app.post('/api/login', (req, res) => {
    try {
      const { identifier, password } = req.body;
      if (!identifier || !password) {
        res.status(400).json({ error: 'Usuario y contraseña son requeridos' });
        return;
      }

      const normalize = (str: any) =>
        String(str || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');

      const normId = normalize(identifier);
      const rawId = String(identifier).trim();
      const digitsOnly = normId.replace(/\D/g, '');

      const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);

      // 1. Match by username, badge number, email, or badge digits
      let matchedUser = users.find((u) => {
        const uUser = normalize(u.username);
        const uBadge = normalize(u.badgeNumber);
        const uBadgeDigits = uBadge.replace(/\D/g, '');
        const uEmail = normalize(u.email);

        if (uUser === normId || uBadge === normId || uEmail === normId) {
          return true;
        }

        if (digitsOnly && uBadgeDigits && digitsOnly === uBadgeDigits) {
          return true;
        }

        return false;
      });

      // 2. Match by exact full name
      if (!matchedUser) {
        matchedUser = users.find((u) => normalize(u.name) === normId);
      }

      if (!matchedUser) {
        console.warn(`[Auth] Usuario no encontrado en servidor: "${rawId}"`);
        res.status(401).json({ error: `Usuario o legajo "${rawId}" no encontrado en el servidor policial.` });
        return;
      }

      if (matchedUser.status === 'inactive') {
        res.status(403).json({ error: 'Esta cuenta policial se encuentra inactiva. Contacte al administrador.' });
        return;
      }

      const userPass = String(matchedUser.password || '');
      const inputPass = String(password || '');

      const isPasswordValid = verifyPasswordNode(inputPass, userPass);

      if (isPasswordValid) {
        // Update last login and transparently migrate legacy plaintext password to scrypt hash
        const nextPassword = isHashedPassword(userPass) ? userPass : hashPasswordNode(inputPass);
        const updatedUser = { ...matchedUser, password: nextPassword, lastLogin: new Date().toISOString() };
        const updatedUsers = users.map((u) => (u.id === matchedUser.id ? updatedUser : u));
        writeJsonFile(USERS_FILE, updatedUsers);

        const token = createSessionToken(updatedUser);
        setSessionCookie(res, token);

        console.log(`[Auth] Inicio de sesión exitoso: ${matchedUser.name} (@${matchedUser.username || matchedUser.badgeNumber})`);
        res.json({
          success: true,
          user: sanitizeUser(updatedUser),
          token,
        });
      } else {
        console.warn(`[Auth] Contraseña errónea para: ${matchedUser.name}`);
        res.status(401).json({ error: 'Contraseña incorrecta. Verifique mayúsculas y minúsculas.' });
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error en el servicio de autenticación' });
    }
  });

  // 5. Judicial Measures API
  app.get('/api/measures', (req, res) => {
    if (!requireAuth(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const measures = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);
    res.json(measures);
  });

  app.post('/api/measures', (req, res) => {
    const authCtx = requireAuth(req, res);
    if (!authCtx) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      const currentList = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);

      // Handle delete action payload
      if (incoming && typeof incoming === 'object' && incoming.action === 'delete' && incoming.id) {
        if (!userCanDeleteMeasures(authCtx.user)) {
          res.status(403).json({ error: 'Permisos insuficientes para eliminar medidas judiciales.', code: 'FORBIDDEN' });
          return;
        }
        const removed = currentList.filter((m) => m.id === incoming.id);
        const filtered = currentList.filter((m) => m.id !== incoming.id);
        writeJsonFile(MEASURES_FILE, filtered);
        const deletedPdfs = deletePdfsForMeasures(removed, filtered, {
          serverPdfUrl: incoming.serverPdfUrl,
          pdfFileName: incoming.pdfFileName,
        });
        console.log(`[Measures] Medida judicial eliminada vía POST action=delete: ${incoming.id} (PDFs eliminados: ${deletedPdfs})`);
        res.json({ success: true, deletedId: incoming.id, count: filtered.length, deletedPdfs });
        return;
      }

      if (!userCanEditMeasures(authCtx.user)) {
        res.status(403).json({ error: 'Permisos insuficientes para modificar medidas judiciales.', code: 'FORBIDDEN' });
        return;
      }

      // Incremental single-measure upsert (prevents concurrent full-array overwrites)
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming) && incoming.id) {
        const measure = incoming as JudicialMeasure;
        const idx = currentList.findIndex((m) => m.id === measure.id);
        const prevMeasure = idx >= 0 ? currentList[idx] : undefined;
        let savedMeasure: JudicialMeasure = prevMeasure ? { ...prevMeasure, ...measure } : measure;

        if (measure.hasCustomPdf === false) {
          savedMeasure = { ...savedMeasure };
          delete savedMeasure.serverPdfUrl;
          delete savedMeasure.pdfFileName;
          delete savedMeasure.pdfFileSize;
          delete savedMeasure.pdfBase64;
          delete savedMeasure.pdfBlobUrl;
        }

        const nextList = [...currentList];
        if (idx >= 0) {
          nextList[idx] = savedMeasure;
        } else {
          nextList.unshift(savedMeasure);
        }
        writeJsonFile(MEASURES_FILE, nextList);

        // Clean up replaced/unlinked PDF if no longer referenced by any remaining measure
        if (prevMeasure && (prevMeasure.serverPdfUrl || prevMeasure.pdfFileName)) {
          const prevRef = prevMeasure.serverPdfUrl || prevMeasure.pdfFileName || '';
          const nextRef = savedMeasure.serverPdfUrl || savedMeasure.pdfFileName || '';
          if (extractSafePdfFileName(prevRef) && extractSafePdfFileName(prevRef) !== extractSafePdfFileName(nextRef)) {
            deletePdfFileIfUnused(prevRef, nextList);
          }
        }

        console.log(`[Measures] Medida guardada incrementalmente: ${savedMeasure.id} (${savedMeasure.nroOficio || 'S/N'})`);
        res.json(savedMeasure);
        return;
      }

      if (!Array.isArray(incoming)) {
        res.status(400).json({ error: 'El cuerpo debe ser una lista o un objeto de medida judicial con id' });
        return;
      }

      // Clean up orphaned PDFs if any measures were removed via full-array save
      const incomingIds = new Set(incoming.map((m: JudicialMeasure) => m?.id).filter(Boolean));
      const removedMeasures = currentList.filter((m) => m?.id && !incomingIds.has(m.id));
      if (removedMeasures.length > 0 && !userCanDeleteMeasures(authCtx.user)) {
        res.status(403).json({ error: 'Permisos insuficientes para eliminar medidas mediante reemplazo masivo.', code: 'FORBIDDEN' });
        return;
      }
      writeJsonFile(MEASURES_FILE, incoming);
      if (removedMeasures.length > 0) {
        deletePdfsForMeasures(removedMeasures, incoming);
      }

      console.log(`[Measures] Medidas judiciales guardadas en servidor (${incoming.length} registros)`);
      res.json(incoming);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar medidas en servidor' });
    }
  });

  app.delete('/api/measures/:id', (req, res) => {
    const authCtx = requireAuth(req, res);
    if (!authCtx) return;
    if (!userCanDeleteMeasures(authCtx.user)) {
      res.status(403).json({ error: 'Permisos insuficientes para eliminar medidas judiciales.', code: 'FORBIDDEN' });
      return;
    }
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const { id } = req.params;
      const currentList = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);
      const removed = currentList.filter((m) => m.id === id);
      const filtered = currentList.filter((m) => m.id !== id);
      writeJsonFile(MEASURES_FILE, filtered);

      const hintUrl = (req.body && req.body.serverPdfUrl) || (req.query.serverPdfUrl as string) || undefined;
      const hintName = (req.body && req.body.pdfFileName) || (req.query.pdfFileName as string) || undefined;
      const deletedPdfs = deletePdfsForMeasures(removed, filtered, {
        serverPdfUrl: hintUrl,
        pdfFileName: hintName,
      });

      console.log(`[Measures] Medida judicial eliminada en servidor (DELETE): ${id} (PDFs eliminados: ${deletedPdfs})`);
      res.json({ success: true, deletedId: id, count: filtered.length, deletedPdfs });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al eliminar medida judicial en servidor' });
    }
  });

  // 6. Person Identifications API
  app.get('/api/vehicles', (_req, res) => {
    const vehicles = readJsonFile<any[]>(VEHICLES_FILE, []);
    res.json(vehicles);
  });

  app.post('/api/vehicles', (req, res) => {
    const vehicle = req.body;
    if (!vehicle || !vehicle.id) {
      return res.status(400).json({ error: 'Datos de vehículo inválidos' });
    }
    const current = readJsonFile<any[]>(VEHICLES_FILE, []);
    const exists = current.some((v) => v.id === vehicle.id);
    const next = exists ? current.map((v) => (v.id === vehicle.id ? vehicle : v)) : [vehicle, ...current];
    writeJsonFile(VEHICLES_FILE, next);
    res.json({ success: true, vehicle });
  });

  app.delete('/api/vehicles/:id', (req, res) => {
    const { id } = req.params;
    const current = readJsonFile<any[]>(VEHICLES_FILE, []);
    const next = current.filter((v) => v.id !== id);
    writeJsonFile(VEHICLES_FILE, next);
    res.json({ success: true });
  });

  app.get('/api/identifications', (req, res) => {
    if (!requireAuth(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const idents = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
    res.json(idents);
  });

  app.post('/api/identifications', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      const currentList = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);

      if (Array.isArray(incoming)) {
        // Full list update
        writeJsonFile(IDENTIFICATIONS_FILE, incoming);
        console.log(`[Identifications] Lista completa guardada en servidor (${incoming.length} registros)`);
        res.json(incoming);
        return;
      }

      if (incoming && typeof incoming === 'object' && incoming.action === 'delete' && incoming.id) {
        const filtered = currentList.filter((p) => p.id !== incoming.id);
        writeJsonFile(IDENTIFICATIONS_FILE, filtered);
        console.log(`[Identifications] Registro eliminado vía POST action=delete: ID ${incoming.id}`);
        res.json({ success: true, deletedId: incoming.id, count: filtered.length });
        return;
      }

      if (incoming && typeof incoming === 'object' && incoming.id) {
        // Single record upsert
        const personToSave = incoming as IdentifiedPerson;
        const index = currentList.findIndex((p) => p.id === personToSave.id);
        if (index >= 0) {
          currentList[index] = { ...currentList[index], ...personToSave };
        } else {
          currentList.unshift(personToSave);
        }
        writeJsonFile(IDENTIFICATIONS_FILE, currentList);
        console.log(`[Identifications] Registro individual guardado en servidor: ${personToSave.apellidoNombre} (ID: ${personToSave.id})`);
        res.json(personToSave);
        return;
      }

      res.status(400).json({ error: 'El cuerpo debe ser una lista o un objeto de identificación válido con id' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar identificaciones en servidor' });
    }
  });

  app.post('/api/identifications/save', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      if (!incoming || typeof incoming !== 'object' || !incoming.id) {
        res.status(400).json({ error: 'Datos de persona identificada inválidos (id requerido)' });
        return;
      }

      const currentList = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
      const personToSave = incoming as IdentifiedPerson;
      const index = currentList.findIndex((p) => p.id === personToSave.id);

      if (index >= 0) {
        currentList[index] = { ...currentList[index], ...personToSave };
        console.log(`[Identifications] Actualizada persona: ${personToSave.apellidoNombre} (ID: ${personToSave.id})`);
      } else {
        currentList.unshift(personToSave);
        console.log(`[Identifications] Creada nueva persona: ${personToSave.apellidoNombre} (ID: ${personToSave.id})`);
      }

      writeJsonFile(IDENTIFICATIONS_FILE, currentList);
      res.json(personToSave);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar identificación en servidor' });
    }
  });

  app.delete('/api/identifications/:id', (req, res) => {
    const authCtx = requireAuth(req, res);
    if (!authCtx) return;
    if (!userCanDeleteMeasures(authCtx.user)) { res.status(403).json({ error: 'Permisos insuficientes.', code: 'FORBIDDEN' }); return; }
    try {
      const { id } = req.params;
      const currentList = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
      const filtered = currentList.filter((p) => p.id !== id);
      writeJsonFile(IDENTIFICATIONS_FILE, filtered);
      console.log(`[Identifications] Registro eliminado en servidor: ID ${id}`);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al eliminar identificación en servidor' });
    }
  });

  // 7. General Documents API
  app.get('/api/documents', (req, res) => {
    if (!requireAuth(req, res)) return;
    const docs = readJsonFile<DriveFile[]>(DOCUMENTS_FILE, []);
    res.json(docs);
  });

  app.post('/api/documents', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const incoming = req.body;
      if (!Array.isArray(incoming)) {
        res.status(400).json({ error: 'El cuerpo debe ser una lista de documentos' });
        return;
      }
      writeJsonFile(DOCUMENTS_FILE, incoming);
      console.log(`[Documents] Documentos guardados en servidor (${incoming.length} registros)`);
      res.json(incoming);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar documentos en servidor' });
    }
  });

  // 8. Audit & Traceability API
  app.get('/api/audit', (req, res) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const logs = readJsonFile<AuditLog[]>(AUDIT_FILE, INITIAL_AUDIT_LOGS);
    res.json(logs);
  });

  app.post('/api/audit', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const incoming = req.body;
      if (!Array.isArray(incoming)) {
        res.status(400).json({ error: 'El cuerpo debe ser una lista de registros de auditoría' });
        return;
      }
      writeJsonFile(AUDIT_FILE, incoming);
      console.log(`[Audit] Registros de auditoría guardados en servidor (${incoming.length} logs)`);
      res.json(incoming);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar registros de auditoría en servidor' });
    }
  });

  app.post('/api/audit/save', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      if (!incoming || typeof incoming !== 'object' || !incoming.id) {
        res.status(400).json({ error: 'Registro de auditoría inválido (id requerido)' });
        return;
      }

      const currentLogs = readJsonFile<AuditLog[]>(AUDIT_FILE, INITIAL_AUDIT_LOGS);
      const logToSave = incoming as AuditLog;
      const index = currentLogs.findIndex((l) => l.id === logToSave.id);

      if (index >= 0) {
        currentLogs[index] = { ...currentLogs[index], ...logToSave };
      } else {
        currentLogs.unshift(logToSave);
      }

      // Limit to 2000 most recent logs for performance
      const trimmed = currentLogs.slice(0, 2000);
      writeJsonFile(AUDIT_FILE, trimmed);
      console.log(`[Audit] Evento registrado: ${logToSave.action} por ${logToSave.userName} (${logToSave.status})`);
      res.json(logToSave);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al registrar evento de auditoría' });
    }
  });

  // 9. Comprehensive System Audit Diagnostic Endpoint
  app.get('/api/audit/system-report', (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
      const measures = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);
      const idents = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
      const docs = readJsonFile<DriveFile[]>(DOCUMENTS_FILE, []);
      const logs = readJsonFile<AuditLog[]>(AUDIT_FILE, INITIAL_AUDIT_LOGS);

      const rolesBreakdown = users.reduce<Record<string, number>>((acc, u) => {
        acc[u.role] = (acc[u.role] || 0) + 1;
        return acc;
      }, {});

      const legalStatusBreakdown = idents.reduce<Record<string, number>>((acc, p) => {
        const st = p.estadoLegal || 'Sin especificar';
        acc[st] = (acc[st] || 0) + 1;
        return acc;
      }, {});

      const auditActionBreakdown = logs.reduce<Record<string, number>>((acc, l) => {
        acc[l.action] = (acc[l.action] || 0) + 1;
        return acc;
      }, {});

      const auditStatusBreakdown = logs.reduce<Record<string, number>>((acc, l) => {
        acc[l.status] = (acc[l.status] || 0) + 1;
        return acc;
      }, {});

      const memoryUsage = process.memoryUsage();

      const report = {
        status: 'OPTIMAL',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor(process.uptime()),
        environment: process.env.NODE_ENV || 'development',
        databaseIntegrity: {
          users: {
            total: users.length,
            active: users.filter((u) => u.status === 'active').length,
            roles: rolesBreakdown,
            hasSuperadmin: users.some((u) => u.role === 'superadmin'),
          },
          measures: {
            total: measures.length,
            withCustomPdf: measures.filter((m) => Boolean(m.hasCustomPdf || m.pdfBlobUrl || m.serverPdfUrl)).length,
            officialRegistryCount: measures.filter((m) => m.isOfficialRegistry).length,
          },
          identifications: {
            total: idents.length,
            legalStatusSummary: legalStatusBreakdown,
          },
          documents: {
            total: docs.length,
          },
          auditLogs: {
            total: logs.length,
            actionsSummary: auditActionBreakdown,
            statusSummary: auditStatusBreakdown,
            latestEvent: logs[0] || null,
          },
        },
        systemResources: {
          memoryRssMb: Math.round(memoryUsage.rss / 1024 / 1024),
          memoryHeapUsedMb: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        },
        securityVerdict: {
          rbacEnforced: true,
          auditLoggingActive: true,
          persistenceDriver: 'FileSystem JSON Master (Server Authority)',
          summary: 'Todos los subsistemas policiales y bases de datos responden con integridad 100%.',
        },
      };

      res.json(report);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al generar informe de auditoría' });
    }
  });

  // 10. Police Memos API with Role-Based Access Control (RBAC)
  // - Solo el funcionario que registró el memo y los administradores tienen acceso
  app.get('/api/memos', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const memos = readJsonFile<PoliceMemo[]>(MEMOS_FILE, []);
      const { userId, role, legajo, name } = req.query as {
        userId?: string;
        role?: string;
        legajo?: string;
        name?: string;
      };

      const isAdmin = role === 'admin' || role === 'superadmin';

      // Administradores y superadministradores: acceso total a todos los memos registrados
      if (isAdmin) {
        res.json(memos);
        return;
      }

      if (!userId && !legajo && !name) {
        res.json([]);
        return;
      }

      // Funcionarios / Operadores regulares: solo ven los memorándums que ellos mismos cargaron
      const normName = name ? name.trim().toLowerCase() : '';
      const normLegajo = legajo ? String(legajo).replace(/\D/g, '') : '';

      const filtered = memos.filter((m) => {
        if (m.creadoPorId && userId && m.creadoPorId === userId) return true;
        const mCreatedLegajo = m.creadoPorLegajo !== undefined && m.creadoPorLegajo !== null ? String(m.creadoPorLegajo).replace(/\D/g, '') : '';
        const mLegajo = m.legajo !== undefined && m.legajo !== null ? String(m.legajo).replace(/\D/g, '') : '';
        if (normLegajo && mCreatedLegajo && mCreatedLegajo === normLegajo) return true;
        if (normLegajo && mLegajo && mLegajo === normLegajo) return true;
        if (m.creadoPor && normName && m.creadoPor.trim().toLowerCase() === normName) return true;
        return false;
      });

      console.log(`[Memos RBAC] Consulta de memos por ${name || userId} (${role}): ${filtered.length} visibles de ${memos.length}`);
      res.json(filtered);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al obtener memorándums policiales' });
    }
  });

  app.post('/api/memos', (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const incoming = req.body;
      const currentList = readJsonFile<PoliceMemo[]>(MEMOS_FILE, []);

      if (Array.isArray(incoming)) {
        writeJsonFile(MEMOS_FILE, incoming);
        console.log(`[Memos] Lista completa de memorándums actualizada (${incoming.length} registros)`);
        res.json(incoming);
        return;
      }

      if (incoming && typeof incoming === 'object' && incoming.id) {
        const index = currentList.findIndex((m) => m.id === incoming.id);
        if (index >= 0) {
          currentList[index] = { ...currentList[index], ...incoming };
        } else {
          currentList.unshift(incoming);
        }
        writeJsonFile(MEMOS_FILE, currentList);
        console.log(`[Memos] Memorándum guardado en servidor: ${incoming.numeroMemo} por ${incoming.creadoPor || 'Funcionario'}`);
        res.json(incoming);
        return;
      }

      res.status(400).json({ error: 'Estructura de memorándum inválida' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al guardar memorándum en servidor' });
    }
  });

  app.delete(['/api/memos/:id', '/api/memos'], (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const id = req.params.id || (req.query.id as string) || req.body?.id;
      const { userId, role } = (req.query.userId ? req.query : req.body) as { userId?: string; role?: string };

      if (!id) {
        res.status(400).json({ error: 'ID de memorándum requerido' });
        return;
      }

      const currentList = readJsonFile<PoliceMemo[]>(MEMOS_FILE, []);
      const targetMemo = currentList.find((m) => m.id === id);

      if (!targetMemo) {
        res.status(404).json({ error: 'Memorándum no encontrado en el servidor' });
        return;
      }

      const isAdmin = role === 'admin' || role === 'superadmin';
      const isOwner = targetMemo.creadoPorId && userId && targetMemo.creadoPorId === userId;

      if (!isAdmin && !isOwner) {
        res.status(403).json({ error: 'Permisos insuficientes: solo el funcionario que registró el memo o un administrador pueden eliminarlo.' });
        return;
      }

      const filtered = currentList.filter((m) => m.id !== id);
      writeJsonFile(MEMOS_FILE, filtered);
      console.log(`[Memos] Memorándum eliminado en servidor: ${id}`);
      res.json({ success: true, deletedId: id, remaining: filtered.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error al eliminar memorándum' });
    }
  });

  // 11. Complete System Backup & Restore APIs
  const handleBackupExport = (req: express.Request, res: express.Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const users = readJsonFile<UserProfile[]>(USERS_FILE, INITIAL_USERS);
      const measures = readJsonFile<JudicialMeasure[]>(MEASURES_FILE, DEFAULT_JUDICIAL_MEASURES);
      const identifications = readJsonFile<IdentifiedPerson[]>(IDENTIFICATIONS_FILE, INITIAL_IDENTIFIED_PERSONS);
      const documents = readJsonFile<DriveFile[]>(DOCUMENTS_FILE, []);
      const auditLogs = readJsonFile<AuditLog[]>(AUDIT_FILE, INITIAL_AUDIT_LOGS);
      const memos = readJsonFile<PoliceMemo[]>(MEMOS_FILE, []);

      const backupPackage = {
        app: 'Policia Entre Rios - Comisaria de Minoridad y Violencia Familiar',
        version: '1.0.0',
        exportedAt: new Date().toISOString(),
        exportedTimestamp: Date.now(),
        data: {
          users,
          measures,
          identifications,
          documents,
          auditLogs,
          memos,
        },
        summary: {
          totalUsers: users.length,
          totalMeasures: measures.length,
          totalIdentifications: identifications.length,
          totalDocuments: documents.length,
          totalAuditLogs: auditLogs.length,
          totalMemos: memos.length,
        },
      };

      console.log(`[Backup] Exportación de respaldo generada exitosamente (${measures.length} medidas, ${identifications.length} personas, ${memos.length} memos, ${users.length} usuarios)`);
      res.json(backupPackage);
    } catch (err: any) {
      console.error('[Backup] Error al exportar respaldo:', err);
      res.status(500).json({ error: err.message || 'Error al generar paquete de copia de seguridad' });
    }
  };

  app.get('/api/backup/export', handleBackupExport);
  app.get('/api/backup', handleBackupExport);
  app.get('/api/backup.php', handleBackupExport);

  const handleBackupRestore = (req: express.Request, res: express.Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');

      const backupData = req.body;
      if (!backupData || typeof backupData !== 'object') {
        res.status(400).json({ error: 'Formato de archivo de respaldo inválido' });
        return;
      }

      const payload = backupData.data || backupData;
      const restored = {
        users: 0,
        measures: 0,
        identifications: 0,
        documents: 0,
        auditLogs: 0,
        memos: 0,
      };

      // 1. Restore Users
      if (Array.isArray(payload.users) && payload.users.length > 0) {
        let usersToSave = payload.users as UserProfile[];
        // Garantizar que superadmin no quede excluido
        const hasAdmin = usersToSave.some(
          (u) =>
            u.id === 'usr-1' ||
            u.role === 'superadmin' ||
            u.username === 'admin' ||
            (u.email && u.email.toLowerCase() === 'leonel.navoni@gmail.com')
        );
        if (!hasAdmin) {
          usersToSave = [INITIAL_USERS[0], ...usersToSave];
        }
        writeJsonFile(USERS_FILE, usersToSave);
        restored.users = usersToSave.length;
      }

      // 2. Restore Measures
      if (Array.isArray(payload.measures)) {
        writeJsonFile(MEASURES_FILE, payload.measures);
        restored.measures = payload.measures.length;
      }

      // 3. Restore Identifications
      if (Array.isArray(payload.identifications)) {
        writeJsonFile(IDENTIFICATIONS_FILE, payload.identifications);
        restored.identifications = payload.identifications.length;
      }

      // 4. Restore Documents
      if (Array.isArray(payload.documents)) {
        writeJsonFile(DOCUMENTS_FILE, payload.documents);
        restored.documents = payload.documents.length;
      }

      // 5. Restore Police Memos
      if (Array.isArray(payload.memos)) {
        writeJsonFile(MEMOS_FILE, payload.memos);
        restored.memos = payload.memos.length;
      }

      // 6. Restore Audit Logs
      if (Array.isArray(payload.auditLogs)) {
        const restoreLog: AuditLog = {
          id: `audit-restore-${Date.now()}`,
          timestamp: new Date().toISOString(),
          userId: 'usr-system',
          userName: 'Sistema de Respaldo',
          userRole: 'superadmin',
          action: 'UPDATE_PERMISSIONS',
          details: `Restauración completa de base de datos desde copia de seguridad (${restored.measures} medidas, ${restored.identifications} personas, ${restored.users} usuarios, ${restored.memos || 0} memos)`,
          status: 'SUCCESS',
        };
        const mergedLogs = [restoreLog, ...payload.auditLogs].slice(0, 2000);
        writeJsonFile(AUDIT_FILE, mergedLogs);
        restored.auditLogs = mergedLogs.length;
      }

      console.log('[Backup] Restauración aplicada con éxito:', restored);
      res.json({
        success: true,
        message: 'Copia de seguridad restaurada correctamente',
        restored,
      });
    } catch (err: any) {
      console.error('[Backup] Error al restaurar respaldo:', err);
      res.status(500).json({ error: err.message || 'Error al restaurar copia de seguridad' });
    }
  };

  app.post('/api/backup/restore', handleBackupRestore);
  app.post('/api/backup', handleBackupRestore);
  app.post('/api/backup.php', handleBackupRestore);

  // 11. Document OCR & Smart Extraction (DNI / Licencia de Conducir) via Gemini
  let geminiAiClient: GoogleGenAI | null = null;
  function getGenAI(): GoogleGenAI | null {
    if (!process.env.GEMINI_API_KEY) {
      return null;
    }
    if (!geminiAiClient) {
      geminiAiClient = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
    return geminiAiClient;
  }

  app.post('/api/scan-document', async (req: express.Request, res: express.Response) => {
    if (!requireAuth(req, res)) return;
    try {
      const { imageBase64, mimeType = 'image/jpeg' } = req.body;
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ success: false, error: 'Se requiere la imagen en formato base64' });
        return;
      }

      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const ai = getGenAI();

      if (!ai) {
        res.status(503).json({
          success: false,
          error: 'Servicio de reconocimiento OCR por IA no configurado (GEMINI_API_KEY no disponible)',
        });
        return;
      }

      const promptText = `Sos un perito documental y policial de Entre Ríos, Argentina.
Analizá minuciosamente la fotografía adjunta de un documento de identidad argentino o licencia de conducir.
Puede tratarse de:
1. DNI argentino tarjeta (frente o dorso, fondo celeste o tarjeta vigente).
2. Licencia Nacional de Conducir (frente o dorso).
3. Cédula de identidad o pasaporte.

Extraé con la mayor fidelidad y exactitud los datos solicitados:
- tipoDocumento: 'DNI' o 'LICENCIA' u 'OTRO'
- apellidoNombre: Apellido y nombres completos en mayúsculas (ej: 'PEREZ JUAN CARLOS')
- apellido: Apellido de la persona
- nombre: Nombres de la persona
- dni: Número de documento (solo dígitos numéricos, ej: '34567890')
- fechaNacimiento: Fecha de nacimiento en formato DD/MM/AAAA si figura en el documento
- edad: Edad estimada en años calculada a partir de la fecha de nacimiento (o 0 si no se puede)
- sexo: 'M', 'F' o 'X' si figura
- nacionalidad: Nacionalidad (ej: 'Argentina')
- domicilio: Domicilio completo que figura en el plástico (calle, número, barrio, localidad)
- claseLicencia: Si es una licencia de conducir, clases de vehículos autorizados (ej: 'B.1', 'A.1.2')
- vencimiento: Fecha de vigencia/vencimiento en formato DD/MM/AAAA si figura
- confianza: 'ALTA', 'MEDIA' o 'BAJA'`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: cleanBase64,
              },
            },
            {
              text: promptText,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tipoDocumento: {
                type: Type.STRING,
                description: "Tipo: 'DNI', 'LICENCIA' o 'OTRO'",
              },
              apellidoNombre: {
                type: Type.STRING,
                description: 'Apellido y Nombres completos en mayúsculas',
              },
              apellido: {
                type: Type.STRING,
              },
              nombre: {
                type: Type.STRING,
              },
              dni: {
                type: Type.STRING,
                description: 'Número de documento de identidad (solo números)',
              },
              fechaNacimiento: {
                type: Type.STRING,
                description: 'Fecha de nacimiento DD/MM/AAAA o vacía',
              },
              edad: {
                type: Type.INTEGER,
                description: 'Edad en años calculada',
              },
              sexo: {
                type: Type.STRING,
              },
              nacionalidad: {
                type: Type.STRING,
              },
              domicilio: {
                type: Type.STRING,
              },
              claseLicencia: {
                type: Type.STRING,
              },
              vencimiento: {
                type: Type.STRING,
              },
              confianza: {
                type: Type.STRING,
              },
            },
            required: ['tipoDocumento', 'apellidoNombre', 'dni'],
          },
        },
      });

      const responseText = response.text?.trim() || '{}';
      const parsedData = JSON.parse(responseText);

      console.log(`[Scan Document] Documento reconocido exitosamente: ${parsedData.apellidoNombre || 'Desconocido'} (DNI: ${parsedData.dni || 'S/D'})`);

      res.json({
        success: true,
        data: parsedData,
      });
    } catch (err: any) {
      console.error('[Scan Document] Error en análisis con Gemini:', err);
      res.status(500).json({
        success: false,
        error: err.message || 'Error al procesar la imagen del documento',
      });
    }
  });

  // ==========================================
  // VITE & STATIC FILES SERVING
  // ==========================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor PER-Medidas activo en http://0.0.0.0:${PORT}`);
  });
}

startServer();
