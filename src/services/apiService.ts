import { UserProfile, JudicialMeasure, IdentifiedPerson, DriveFile, AuditLog } from '../types';
import { INITIAL_USERS, INITIAL_AUDIT_LOGS } from '../data/initialData';
import { DEFAULT_JUDICIAL_MEASURES } from '../data/defaultMeasures';
import { INITIAL_IDENTIFIED_PERSONS } from '../data/initialIdentifications';

export interface UploadResponse {
  success: boolean;
  fileUrl: string;
  fileName: string;
  originalName: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
}

async function safeJson<T = any>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('La respuesta del servidor no es JSON (posible hosting estático).');
  }
  return await res.json();
}

// Smart fetcher that ensures real-time sync with server and no caching
function getPhpEquivalentUrl(endpoint: string): string {
  if (endpoint.includes('.php')) return endpoint;
  const [path, queryString] = endpoint.split('?');
  const query = queryString ? `?${queryString}` : '';

  // Special handling for backup endpoints
  if (path.startsWith('/api/backup')) {
    const action = path.includes('restore') ? 'restore' : 'export';
    const sep = queryString ? '&' : '?';
    return `/api/backup.php?action=${action}${queryString ? sep + queryString : ''}`;
  }

  // Extract base route e.g. /api/users, /api/identifications, /api/measures
  const match = path.match(/^\/api\/([a-zA-Z0-9_-]+)(?:\/([a-zA-Z0-9_.-]+))?$/);
  if (match) {
    const route = match[1]; // e.g. 'users', 'identifications', 'health'
    const param = match[2]; // e.g. 'usr-123'
    if (param && param !== 'save') {
      const sep = queryString ? '&' : '?';
      return `/api/${route}.php?id=${encodeURIComponent(param)}${queryString ? sep + queryString : ''}`;
    }
    return `/api/${route}.php${query}`;
  }
  return path.replace('/api/', '/api/').split('?')[0] + '.php' + query;
}

const AUTH_TOKEN_KEY = 'per_auth_token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null | undefined): void {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {}
}

export function clearAuthToken(): void {
  setAuthToken(null);
}

export async function fetchWithPhpFallback(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const baseHeaders: Record<string, string> = {
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
  };
  if (token) {
    baseHeaders['Authorization'] = `Bearer ${token}`;
  }
  const mergedOptions: RequestInit = {
    ...options,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: {
      ...baseHeaders,
      ...(options.headers || {}),
    },
  };

  try {
    const res = await fetch(endpoint, mergedOptions);
    const contentType = res.headers.get('content-type') || '';
    
    // If the server answered with JSON (200, 400, 401, 403, 500), return the response immediately
    if (contentType.includes('application/json')) {
      return res;
    }

    // If not JSON (e.g. 404 or static SPA index.html), try PHP fallback if not already a .php url
    if (!endpoint.includes('.php')) {
      const phpEndpoint = getPhpEquivalentUrl(endpoint);
      const phpRes = await fetch(phpEndpoint, mergedOptions);
      const phpContentType = phpRes.headers.get('content-type') || '';
      if (phpContentType.includes('application/json')) {
        return phpRes;
      }
    }
    return res;
  } catch (e) {
    if (!endpoint.includes('.php')) {
      const phpEndpoint = getPhpEquivalentUrl(endpoint);
      try {
        return await fetch(phpEndpoint, mergedOptions);
      } catch {}
    }
    throw e;
  }
}

export class ApiService {
  // ---- HEALTH CHECK ----
  static async checkHealth(): Promise<boolean> {
    try {
      const res = await fetchWithPhpFallback(`/api/health?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  // ---- LOGIN WITH SQL DATABASE ----
  static async login(identifier: string, password: string): Promise<{ success: boolean; user: UserProfile; token?: string; message?: string }> {
    const res = await fetchWithPhpFallback(`/api/login?_t=${Date.now()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: JSON.stringify({ identifier, password }),
    });

    const data = await safeJson(res);
    if (!res.ok) {
      throw new Error(data.error || 'Error al autenticar con el servidor');
    }
    if (data?.token) {
      setAuthToken(data.token);
    }
    return data;
  }

  static async logout(): Promise<void> {
    try {
      await fetchWithPhpFallback(`/api/logout?_t=${Date.now()}`, {
        method: 'POST',
      });
    } catch {}
    clearAuthToken();
  }
  // ---- PDF FILE UPLOAD ----
  static async uploadPdf(file: File, measureId?: string): Promise<UploadResponse> {
    const formData = new FormData();
    formData.append('pdf', file);
    if (measureId) {
      formData.append('measureId', measureId);
    }

    const res = await fetchWithPhpFallback('/api/upload-pdf', {
      method: 'POST',
      body: formData,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      if (contentType.includes('application/json')) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Error del servidor (${res.status}) al subir el PDF.`);
      }
      throw new Error(
        `El servidor respondió con un error inesperado (HTTP ${res.status}) al subir el PDF. ` +
        `Verifique en cPanel los límites upload_max_filesize / post_max_size y permisos de uploads/pdfs/.`
      );
    }

    return await safeJson<UploadResponse>(res);
  }

  // ---- PDF FILE DELETE ----
  static async deletePdf(fileUrlOrName: string, measureId?: string): Promise<{ success: boolean; deleted: boolean }> {
    try {
      const res = await fetchWithPhpFallback('/api/delete-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileUrl: fileUrlOrName, measureId }),
      });
      if (!res.ok) {
        return { success: false, deleted: false };
      }
      return await safeJson(res);
    } catch (e) {
      console.warn('No se pudo eliminar el PDF físico en el servidor:', e);
      return { success: false, deleted: false };
    }
  }

  // ---- USERS & PASSWORDS ----
  static async getUsers(): Promise<UserProfile[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/users?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('No se pudo obtener usuarios del servidor');
      const data = await safeJson(res);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('Fallo al obtener usuarios del servidor:', e);
      throw e;
    }
  }

  static async saveUsers(users: UserProfile[]): Promise<UserProfile[]> {
    const res = await fetchWithPhpFallback(`/api/users?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(users),
    });
    if (!res.ok) {
      throw new Error('Error al guardar usuarios en el servidor');
    }
    return await safeJson(res);
  }

  static async saveSingleUser(user: UserProfile): Promise<UserProfile> {
    try {
      const res = await fetchWithPhpFallback(`/api/users/save?_t=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(user),
      });
      if (res.ok) {
        return await safeJson(res);
      }
    } catch (e) {
      console.warn('Fallback a /api/users para guardar usuario individual:', e);
    }

    // Fallback: use /api/users
    const fallbackRes = await fetchWithPhpFallback(`/api/users?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(user),
    });
    if (!fallbackRes.ok) {
      throw new Error('Error al guardar el usuario en el servidor');
    }
    const data = await safeJson(fallbackRes);
    return Array.isArray(data) ? data.find((u) => u.id === user.id) || user : data;
  }

  static async deleteUser(userId: string): Promise<boolean> {
    try {
      const res = await fetchWithPhpFallback(`/api/users/${encodeURIComponent(userId)}?_t=${Date.now()}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        return true;
      }
    } catch (e) {
      console.warn('DELETE /api/users falló, intentando POST action=delete:', e);
    }

    // Fallback con POST action=delete compatible con todos los entornos PHP/cPanel
    const postRes = await fetchWithPhpFallback(`/api/users?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id: userId }),
    });
    if (!postRes.ok) {
      const errData = await postRes.json().catch(() => ({}));
      throw new Error(errData.error || 'Error al eliminar el usuario en el servidor');
    }
    return true;
  }

  // ---- JUDICIAL MEASURES ----
  static async getMeasures(): Promise<JudicialMeasure[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/measures?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('No se pudo obtener medidas del servidor');
      const data = await safeJson(res);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('Fallo al obtener medidas del servidor:', e);
      throw e;
    }
  }

  static async saveSingleMeasure(measure: JudicialMeasure): Promise<JudicialMeasure> {
    const res = await fetchWithPhpFallback(`/api/measures?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(measure),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Error al guardar la medida en el servidor');
    }
    return await safeJson(res);
  }

  static async saveMeasures(measures: JudicialMeasure[]): Promise<JudicialMeasure[]> {
    const res = await fetchWithPhpFallback(`/api/measures?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(measures),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Error al guardar medidas en el servidor');
    }
    return await safeJson(res);
  }

  static async deleteMeasure(
    measureId: string,
    pdfInfo?: { serverPdfUrl?: string; pdfFileName?: string }
  ): Promise<boolean> {
    const params = new URLSearchParams({ _t: String(Date.now()) });
    if (pdfInfo?.serverPdfUrl) params.set('serverPdfUrl', pdfInfo.serverPdfUrl);
    if (pdfInfo?.pdfFileName) params.set('pdfFileName', pdfInfo.pdfFileName);

    try {
      const res = await fetchWithPhpFallback(
        `/api/measures/${encodeURIComponent(measureId)}?${params.toString()}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: measureId,
            serverPdfUrl: pdfInfo?.serverPdfUrl,
            pdfFileName: pdfInfo?.pdfFileName,
          }),
        }
      );
      if (res.ok) {
        return true;
      }
    } catch (e) {
      console.warn('DELETE /api/measures falló, intentando POST action=delete:', e);
    }

    const postRes = await fetchWithPhpFallback(`/api/measures?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete',
        id: measureId,
        serverPdfUrl: pdfInfo?.serverPdfUrl,
        pdfFileName: pdfInfo?.pdfFileName,
      }),
    });
    if (!postRes.ok) {
      const errData = await postRes.json().catch(() => ({}));
      throw new Error(errData.error || 'Error al eliminar la medida judicial en el servidor');
    }
    return true;
  }

  // ---- PERSON IDENTIFICATIONS ----
  static async getVehicles(): Promise<any[]> {
    const res = await fetch('/api/vehicles.php', {
      credentials: 'include',
    });
    if (!res.ok) throw new Error('Error al obtener vehículos');
    return res.json();
  }

  static async saveVehicle(vehicle: any): Promise<boolean> {
    const res = await fetch('/api/vehicles.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(vehicle),
    });
    return res.ok;
  }

  static async deleteVehicle(id: string): Promise<boolean> {
    const res = await fetch(`/api/vehicles.php?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    return res.ok;
  }

  static async getIdentifications(): Promise<IdentifiedPerson[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/identifications?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('No se pudo obtener identificaciones del servidor');
      const data = await safeJson(res);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('Fallo al obtener identificaciones del servidor:', e);
      throw e;
    }
  }

  static async saveIdentifications(identifications: IdentifiedPerson[]): Promise<IdentifiedPerson[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/identifications?_t=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(identifications),
      });
      if (!res.ok) {
        throw new Error('Error al guardar identificaciones en el servidor');
      }
      return await safeJson(res);
    } catch (e) {
      console.warn('Fallo guardando identificaciones en backend:', e);
      return identifications;
    }
  }

  static async saveSingleIdentification(person: IdentifiedPerson): Promise<IdentifiedPerson> {
    try {
      const res = await fetchWithPhpFallback(`/api/identifications/save?_t=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(person),
      });
      if (res.ok) {
        return await safeJson(res);
      }
    } catch (e) {
      console.warn('Fallback al guardar identificación individual:', e);
    }

    // Fallback: /api/identifications
    const fallbackRes = await fetchWithPhpFallback(`/api/identifications?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(person),
    });
    if (!fallbackRes.ok) {
      throw new Error('Error al guardar identificación en el servidor');
    }
    return await safeJson(fallbackRes);
  }

  static async deleteIdentification(personId: string): Promise<boolean> {
    try {
      const res = await fetchWithPhpFallback(`/api/identifications/${encodeURIComponent(personId)}?_t=${Date.now()}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        return true;
      }
    } catch (e) {
      console.warn('DELETE /api/identifications falló, intentando POST action=delete:', e);
    }

    const postRes = await fetchWithPhpFallback(`/api/identifications?_t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', id: personId }),
    });
    if (!postRes.ok) {
      const errData = await postRes.json().catch(() => ({}));
      throw new Error(errData.error || 'Error al eliminar el registro de identificación en el servidor');
    }
    return true;
  }

  // ---- DOCUMENTS / REPOSITORY FILES ----
  static async getDocuments(): Promise<DriveFile[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/documents?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('No se pudo obtener documentos del servidor');
      const data = await safeJson(res);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('Fallo al obtener documentos del servidor:', e);
      throw e;
    }
  }

  static async saveDocuments(documents: DriveFile[]): Promise<DriveFile[]> {
    try {
      const res = await fetchWithPhpFallback('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(documents),
      });
      if (!res.ok) {
        throw new Error('Error al guardar documentos en el servidor');
      }
      return await safeJson(res);
    } catch (e) {
      console.warn('Fallo guardando documentos en backend:', e);
      return documents;
    }
  }

  // Force physical PDF generation on server for all measures
  static async generateMeasurePdfs(): Promise<{ success: boolean; total: number; generatedCount: number }> {
    try {
      const res = await fetchWithPhpFallback('/api/generate-measure-pdfs', {
        method: 'POST',
      });
      if (!res.ok) throw new Error('Error al sincronizar PDFs en el servidor');
      return await safeJson(res);
    } catch (e) {
      console.warn('Error en generateMeasurePdfs:', e);
      return { success: false, total: 0, generatedCount: 0 };
    }
  }

  // ---- AUDIT & TRACEABILITY LOGS ----
  static async getAuditLogs(): Promise<AuditLog[]> {
    try {
      const res = await fetchWithPhpFallback(`/api/audit?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) throw new Error('No se pudo obtener logs de auditoría del servidor');
      const data = await safeJson(res);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('Fallo al obtener logs de auditoría del servidor:', e);
      throw e;
    }
  }

  static async saveAuditLogs(logs: AuditLog[]): Promise<AuditLog[]> {
    try {
      const res = await fetchWithPhpFallback('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(logs),
      });
      if (!res.ok) {
        throw new Error('Error al guardar logs de auditoría en el servidor');
      }
      return await safeJson(res);
    } catch (e) {
      console.warn('Fallo guardando logs de auditoría en backend:', e);
      return logs;
    }
  }

  static async recordAuditLog(log: AuditLog): Promise<AuditLog> {
    try {
      const res = await fetchWithPhpFallback('/api/audit/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(log),
      });
      if (!res.ok) {
        throw new Error('Error al registrar evento de auditoría en el servidor');
      }
      return await safeJson(res);
    } catch (e) {
      console.warn('Fallo registrando evento individual de auditoría en backend:', e);
      return log;
    }
  }

  static async getSystemAuditReport(): Promise<any> {
    const res = await fetchWithPhpFallback(`/api/audit/system-report?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) {
      throw new Error('Error al generar reporte de auditoría del sistema');
    }
    return await safeJson(res);
  }

  // ---- LOCAL STORAGE & CLIENT FALLBACKS ----
  static getLocalUsersFallback(): UserProfile[] {
    try {
      const cached = localStorage.getItem('police_app_users_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return INITIAL_USERS;
  }

  static getLocalMeasuresFallback(): JudicialMeasure[] {
    try {
      const cached = localStorage.getItem('police_app_measures_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return DEFAULT_JUDICIAL_MEASURES;
  }

  static getLocalIdentificationsFallback(): IdentifiedPerson[] {
    try {
      const cached = localStorage.getItem('police_app_persons_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return INITIAL_IDENTIFIED_PERSONS;
  }

  static getLocalAuditLogsFallback(): AuditLog[] {
    try {
      const cached = localStorage.getItem('police_app_audit_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return INITIAL_AUDIT_LOGS;
  }

  // ---- COMPLETE SYSTEM BACKUP & RESTORE ----
  static async exportBackup(fallbackData?: {
    measures?: JudicialMeasure[];
    identifications?: IdentifiedPerson[];
    users?: UserProfile[];
    auditLogs?: AuditLog[];
    documents?: DriveFile[];
  }): Promise<any> {
    // 1. Intentar descargar desde el servidor Node.js o PHP
    try {
      const res = await fetchWithPhpFallback(`/api/backup/export?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data && (data.data || data.summary || Array.isArray(data.measures))) {
          return data;
        }
      }
    } catch (err) {
      console.warn('Backend exportBackup no devolvió JSON directo o está en hosting estático. Probando respaldo local resiliente:', err);
    }

    // 2. Intentar endpoint secundario PHP directo
    try {
      const phpRes = await fetch(`/api/backup.php?action=export&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      const contentType = phpRes.headers.get('content-type') || '';
      if (phpRes.ok && contentType.includes('application/json')) {
        const data = await phpRes.json();
        if (data && (data.data || data.summary)) {
          return data;
        }
      }
    } catch (e) {
      console.warn('Fallback PHP export direct no disponible:', e);
    }

    // 3. Fallback Seguro y Completo: Generar la copia de seguridad directamente desde los datos activos
    // Esto garantiza que en hosting estático, cortes de red o servidores sin PHP/Node, la copia NUNCA se cancele.
    const users = fallbackData?.users && fallbackData.users.length > 0
      ? fallbackData.users
      : ApiService.getLocalUsersFallback();
    const measures = fallbackData?.measures && fallbackData.measures.length > 0
      ? fallbackData.measures
      : ApiService.getLocalMeasuresFallback();
    const identifications = fallbackData?.identifications && fallbackData.identifications.length > 0
      ? fallbackData.identifications
      : ApiService.getLocalIdentificationsFallback();
    const auditLogs = fallbackData?.auditLogs && fallbackData.auditLogs.length > 0
      ? fallbackData.auditLogs
      : ApiService.getLocalAuditLogsFallback();
    const documents = fallbackData?.documents || [];

    const backupPackage = {
      app: 'Policia Entre Rios - Comisaria de Minoridad y Violencia Familiar',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedTimestamp: Date.now(),
      mode: 'client_secure_storage',
      data: {
        users,
        measures,
        identifications,
        documents,
        auditLogs,
      },
      summary: {
        totalUsers: users.length,
        totalMeasures: measures.length,
        totalIdentifications: identifications.length,
        totalDocuments: documents.length,
        totalAuditLogs: auditLogs.length,
      },
    };

    console.info(`[Backup] Copia de seguridad generada con éxito (${measures.length} medidas, ${identifications.length} personas, ${users.length} usuarios)`);
    return backupPackage;
  }

  static async restoreBackup(
    backupData: any,
    localRestoreCallback?: (payload: {
      users?: UserProfile[];
      measures?: JudicialMeasure[];
      identifications?: IdentifiedPerson[];
      auditLogs?: AuditLog[];
      documents?: DriveFile[];
    }) => void
  ): Promise<{ success: boolean; message: string; restored: any; localOnly?: boolean }> {
    if (!backupData || typeof backupData !== 'object') {
      throw new Error('El archivo seleccionado no tiene un formato de respaldo JSON válido.');
    }

    const payload = backupData.data || backupData;
    const restored = {
      users: Array.isArray(payload.users) ? payload.users.length : 0,
      measures: Array.isArray(payload.measures) ? payload.measures.length : 0,
      identifications: Array.isArray(payload.identifications) ? payload.identifications.length : 0,
      documents: Array.isArray(payload.documents) ? payload.documents.length : 0,
      auditLogs: Array.isArray(payload.auditLogs) ? payload.auditLogs.length : 0,
    };

    // 1. Intentar enviar al backend principal
    try {
      const res = await fetchWithPhpFallback('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backupData),
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const json = await res.json();
        if (localRestoreCallback) {
          localRestoreCallback(payload);
        }
        return json;
      }
    } catch (serverErr) {
      console.warn('Restauración remota no respondió JSON (posible hosting estático o sin conexión). Procediendo a integración local:', serverErr);
    }

    // 2. Intentar endpoint secundario PHP directo
    try {
      const phpRes = await fetch('/api/backup.php?action=restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backupData),
      });
      const contentType = phpRes.headers.get('content-type') || '';
      if (phpRes.ok && contentType.includes('application/json')) {
        const json = await phpRes.json();
        if (localRestoreCallback) {
          localRestoreCallback(payload);
        }
        return json;
      }
    } catch (phpErr) {
      console.warn('Fallback PHP restore no disponible:', phpErr);
    }

    // 3. Restauración local directa y persistente
    if (localRestoreCallback) {
      localRestoreCallback(payload);
    }

    // Guardar en almacenamiento local del navegador
    try {
      if (Array.isArray(payload.users)) {
        localStorage.setItem('police_app_users_cache', JSON.stringify(payload.users));
      }
      if (Array.isArray(payload.measures)) {
        localStorage.setItem('police_app_measures_cache', JSON.stringify(payload.measures));
      }
      if (Array.isArray(payload.identifications)) {
        localStorage.setItem('police_app_persons_cache', JSON.stringify(payload.identifications));
      }
      if (Array.isArray(payload.auditLogs)) {
        localStorage.setItem('police_app_audit_cache', JSON.stringify(payload.auditLogs));
      }
    } catch (e) {
      console.warn('Error al almacenar copias locales de respaldo:', e);
    }

    return {
      success: true,
      message: 'Copia de seguridad restaurada e integrada correctamente en la aplicación (almacenamiento seguro del sistema).',
      restored,
      localOnly: true,
    };
  }
}

