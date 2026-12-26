export type RoleType = 'superadmin' | 'admin' | 'editor' | 'viewer';

export interface PermissionSet {
  canSearch: boolean;
  canView: boolean;
  canDownload: boolean;
  canUpload: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canManageUsers: boolean;
  canConfigureDrive: boolean;
  canViewAuditLogs: boolean;
  canIdentifyPerson: boolean;
}

export const ROLE_DEFAULT_PERMISSIONS: Record<RoleType, PermissionSet> = {
  superadmin: {
    canSearch: true,
    canView: true,
    canDownload: true,
    canUpload: true,
    canEdit: true,
    canDelete: true,
    canManageUsers: true,
    canConfigureDrive: true,
    canViewAuditLogs: true,
    canIdentifyPerson: true,
  },
  admin: {
    canSearch: true,
    canView: true,
    canDownload: true,
    canUpload: true,
    canEdit: true,
    canDelete: true,
    canManageUsers: true,
    canConfigureDrive: true,
    canViewAuditLogs: true,
    canIdentifyPerson: true,
  },
  editor: {
    canSearch: true,
    canView: true,
    canDownload: true,
    canUpload: true,
    canEdit: true,
    canDelete: false,
    canManageUsers: false,
    canConfigureDrive: false,
    canViewAuditLogs: false,
    canIdentifyPerson: true,
  },
  viewer: {
    canSearch: true,
    canView: true,
    canDownload: true,
    canUpload: false,
    canEdit: false,
    canDelete: false,
    canManageUsers: false,
    canConfigureDrive: false,
    canViewAuditLogs: false,
    canIdentifyPerson: true,
  },
};

export interface JudicialMeasure {
  id: string;
  timestamp: string; // Columna 1 (Fecha/Hora de Carga)
  victima: string; // Apellido y Nombre de la víctima
  tipoMedida: string; // Tipo de Medida (Prohibición de acercamiento, Exclusión, Prohibición malos tratos, etc.)
  fechaDesde: string; // Fecha Vigente desde
  fechaHasta: string; // Fecha vigente hasta
  diasVigencia?: number; // Cantidad de días de vigencia (calculado o especificado)
  victimario: string; // Apellido y Nombres del Victimario
  nroOficio: string; // N° de Oficio / Expediente
  provenienteDe: string; // Proveniente de (JDO FLIA, JDO. GARANTIAS, JUZGADO DE PAZ, etc.)
  medidaReciproca: 'Si' | 'No' | string; // MEDIDA RECIPROCAS
  estadoVigencia?: 'Vigente' | 'Vencida' | 'Duración de la Causa' | 'No especificado';
  observaciones?: string;
  isOfficialRegistry?: boolean;
  pdfBlobUrl?: string;
  lastUpdated?: string;
  updatedBy?: string;
  // Ubicación y geolocalización policial
  domicilioVictima?: string;
  ciudadVictima?: string;
  latVictima?: number;
  lngVictima?: number;
  radioExclusionMetros?: number;
  domicilioVictimario?: string;
  telefonoVictima?: string;
  // Historial de prórrogas, controles de consigna y archivo histórico (persistido en servidor)
  extensionHistory?: MeasureExtensionRecord[];
  controlLogs?: MeasureControlLog[];
  expiredStatus?: 'pending' | 'archived';
  archivedAt?: string;
  archivedBy?: string;
  // Custom uploaded PDF & Google Drive metadata
  hasCustomPdf?: boolean;
  serverPdfUrl?: string;
  pdfBase64?: string;
  pdfFileName?: string;
  pdfFileSize?: number;
  driveFileId?: string;
  driveFolder?: string;
  driveWebViewLink?: string;
  uploadedAt?: string;
}

export interface MeasureExtensionRecord {
  id: string;
  extendedAt: string;
  extendedBy: string;
  previousFechaDesde: string;
  previousFechaHasta: string;
  newFechaDesde: string;
  newFechaHasta: string;
  addedDays: number;
  newNroOficio?: string;
  note?: string;
  previousPdfUrl?: string;
  previousPdfName?: string;
}

export type MeasureControlStatus =
  | 'Sin novedad'
  | 'No se encontró'
  | 'Se entrevistó víctima'
  | 'Incumplimiento';

export interface MeasureControlLog {
  id: string;
  timestamp: string;
  officerName: string;
  officerBadge?: string;
  status: MeasureControlStatus;
  note?: string;
}

export type TipoComisionPolicial =
  | 'llamado_comisaria'
  | 'comision_911'
  | 'otra_comision'
  | 'verificacion_domicilio'
  | 'recorrida_preventiva'
  | 'incumplimiento_perimetral'
  | 'notificacion_judicial'
  | 'exclusion_hogar'
  | 'asistencia_911'
  | 'entrevista_victima'
  | 'otro';

export interface PoliceMemo {
  id: string;
  numeroMemo: string; // Ej: "MEMO N° 084/2026 - D.M.V.F."
  fechaHora: string;
  dependencia: string; // Ej: "Comisaría de Minoridad y Violencia Familiar - Jefatura Dptal. Victoria"
  jefatura: string; // Ej: "Policía de Entre Ríos"
  tipoComision: TipoComisionPolicial;
  measureId?: string;
  nroOficio?: string;
  victima: string;
  victimario: string;
  domicilioComision: string;
  ciudadComision: string;
  juzgadoInterviniente: string;
  // Dotación policial interviniente
  movilPolicial: string;
  oficialACargo: string;
  personalAcompaniante?: string;
  jerarquia?: string;
  nombre?: string;
  legajo?: string;
  // Contenido del parte policial
  motivoComision: string;
  relatoHechos: string;
  resultadoIntervencion: string;
  intervencionFiscalia?: string;
  observaciones?: string;
  // Campos específicos del formato operativo Victoria (DGDP Victoria / Comisarías / Hecho / Sinopsis)
  dgdpEncabezado?: string; // Ej: "DGDP- D VICTORIA." o "DGPD - D Victoria"
  divisionEncabezado?: string; // Ej: "DIV. OP. Y SEGURIDAD PUBLICA" o "Div. Operaciones y Seguridad Publica - Comisaría Quinto Cuartel"
  hecho?: string; // Ej: "ROBO C/A/D" o "Sup. Desobediencia Judicial..."
  sinopsis?: string; // Síntesis circunstanciada o descripción de lo sucedido
  damnificado?: string; // Ej: "CHEVASCO BERNARDO DAMIAN, DNI 34.605.353, de 36 años."
  tipoPersona?: string; // Ej: 'DAMNIFICADO', 'Detenido', 'Aprehendido', 'Imputado', 'Denunciante'
  personaDetalle?: string; // Nombre, DNI, edad
  tipoRelato?: string; // Ej: '"SINOPSIS"', 'DESCRIPCIÓN DE LO SUCEDIDO:', 'RESEÑA:'
  tipoCierre?: 'cca' | 'fdo'; // 'cca' (*Cca. Sub Comisario...*) o 'fdo' (*14 de Julio de 2026*\nFdo...)
  cargoFirmante?: string; // Ej: "Jefe de Comisaría Quinto Cuartel"
  estiloEncabezado?: 'tres_lineas' | 'dos_lineas_combinadas';
  ordenInvolucrado?: 'arriba' | 'abajo';
  creadoPor: string;
  creadoPorId?: string;
  creadoPorLegajo?: string;
  creadoPorRole?: RoleType;
  createdAt: string;
}

export interface VehicleIdentification {
  id: string;
  tipoVehiculo: 'Auto' | 'Moto' | 'Camioneta' | 'Otro';
  patente: string;
  marca: string;
  modelo: string;
  color: string;
  estado: 'Normal' | 'Retenido / Secuestrado' | 'Pedido de Secuestro' | 'Falta Documentación';
  conductorNombre: string;
  conductorDni: string;
  personId?: string;
  observaciones?: string;
  timestamp: string;
  createdBy?: string;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  createdTime: string;
  modifiedTime: string;
  webViewLink?: string;
  webContentLink?: string;
  thumbnailLink?: string;
  category: string;
  tags: string[];
  isHostedLocal?: boolean;
  serverPdfUrl?: string;
  localBlobUrl?: string;
  description?: string;
  uploadedBy?: string;
  folderPath?: string;
  driveId?: string;
  measureData?: JudicialMeasure;
  pdfBase64?: string;
}

export interface UserProfile {
  id: string;
  username?: string;
  password?: string;
  name: string;
  email: string;
  role: RoleType;
  badgeNumber?: string; // Legajo o DNI Policial
  department?: string;  // Dependencia o Comisaría
  status: 'active' | 'inactive';
  avatarUrl?: string;
  customPermissions?: Partial<PermissionSet>;
  createdAt: string;
  lastLogin?: string;
}

export type LegalStatusType = 
  | 'Sin impedimento'
  | 'Con medida cautelar'
  | 'Pedido de captura / paradero'
  | 'En averiguación'
  | 'Demorado';

export interface IdentifiedPerson {
  id: string;
  fechaHora: string; // Fecha y hora del control (ej: "2026-09-07T10:30:00")
  apellidoNombre: string;
  dni: string;
  alias?: string;
  edad?: number | string;
  fechaNacimiento?: string;
  nacionalidad?: string;
  domicilio?: string;
  telefono?: string;
  motivo: string; // ej: "Control en vía pública", "Actitud sospechosa", "Control vehicular", etc.
  lugar: string; // Intersección, calle o barrio donde se realizó el control
  interviniente: string; // Funcionario policial o dotación
  dependencia: string; // Comisaría o división actuante
  estadoLegal: LegalStatusType;
  observaciones?: string;
  vehiculo?: string; // Dominio, marca y modelo si se desplazaba en vehículo
  fotoBase64?: string;
  fotoDocumentoBase64?: string; // Foto del documento escaneado (DNI / Licencia de conducir)
  tipoDocumentoIdentificado?: 'DNI' | 'LICENCIA' | 'OTRO';
  claseLicencia?: string;
  createdAt: string;
  createdBy: string;
}

export type AuditAction = 
  | 'LOGIN'
  | 'LOGOUT'
  | 'VIEW' 
  | 'DOWNLOAD' 
  | 'UPLOAD' 
  | 'CREATE_MEASURE'
  | 'UPDATE_MEASURE'
  | 'DELETE_MEASURE'
  | 'DELETE' 
  | 'SEARCH' 
  | 'CONNECT_DRIVE' 
  | 'DISCONNECT_DRIVE'
  | 'UPDATE_PERMISSIONS' 
  | 'CREATE_USER'
  | 'UPDATE_USER'
  | 'DELETE_USER'
  | 'GENERATE_PASSWORD'
  | 'INSTALL_PWA'
  | 'CREATE_PERSON_IDENTIFICATION'
  | 'UPDATE_PERSON_IDENTIFICATION'
  | 'DELETE_PERSON_IDENTIFICATION'
  | 'CREATE_POLICE_MEMO'
  | 'UPDATE_POLICE_MEMO'
  | 'DELETE_POLICE_MEMO';

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: RoleType;
  action: AuditAction;
  targetFileName?: string;
  details: string;
  timestamp: string;
  status: 'SUCCESS' | 'DENIED' | 'WARNING';
}

export interface FilterOptions {
  query: string;
  category: string;
  datePreset: 'all' | 'today' | 'week' | 'month' | 'year';
  sizePreset: 'all' | 'small' | 'medium' | 'large'; // <1MB, 1-5MB, >5MB
  sortBy: 'date_desc' | 'date_asc' | 'name_asc' | 'name_desc' | 'size_desc' | 'size_asc';
}

export interface DriveConnectionState {
  isConnected: boolean;
  accessToken: string | null;
  tokenExpiry: number | null;
  userEmail: string | null;
  userName: string | null;
  userPhoto: string | null;
  folderId: string | null; // legacy alias for search folder
  searchFolderId: string | null; // Pre-configured folder to search & index from
  uploadFolderId: string | null; // Pre-configured folder to save new documents to
  folderName: string | null;
  isLoading: boolean;
  error: string | null;
}
