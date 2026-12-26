import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  X,
  Filter,
  Eye,
  Download,
  Edit,
  PlusCircle,
  Shield,
  FileText,
  Calendar,
  CalendarPlus,
  ClipboardCheck,
  Printer,
  Building2,
  Lock,
  ArrowUpDown,
  Table as TableIcon,
  LayoutGrid,
  FileSpreadsheet,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  MessageCircle,
  Trash2,
  AlertTriangle,
  AlertOctagon,
  Clock,
  CheckCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Archive,
  MapPin,
  Navigation,
  Compass,
  MoreHorizontal,
} from 'lucide-react';
import { JudicialMeasure, PermissionSet, UserProfile } from '../types';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import { VictimLocationModal } from './VictimLocationModal';
import { RenewMeasureModal, ControlLogModal } from './MeasureQuickActionModals';
import { getMeasureExpirationInfo, parseDateFlexible } from '../utils/dateCalculations';
import { resolveMeasureLocation, GeoLocation, isValidGpsCoordinate } from '../utils/geoUtils';

interface JudicialMeasuresExplorerProps {
  measures: JudicialMeasure[];
  userPermissions: PermissionSet;
  currentUser: UserProfile;
  onViewPdf: (measure: JudicialMeasure) => void;
  onDownloadPdf: (measure: JudicialMeasure) => void;
  onOpenCreate: () => void;
  onOpenEdit: (measure: JudicialMeasure) => void;
  onDeleteMeasure?: (measure: JudicialMeasure) => void;
  onBulkDeleteExpired?: (measures: JudicialMeasure[]) => void;
  onOpenMapTab?: (measure: JudicialMeasure) => void;
  onOpenPoliceMemo?: (measure: JudicialMeasure) => void;
  onUpdateMeasure?: (updated: JudicialMeasure) => Promise<void> | void;
  userLocation?: GeoLocation | null;
  onUpdateMeasureLocation?: (
    measure: JudicialMeasure,
    updated: {
      domicilioVictima: string;
      ciudadVictima: string;
      latVictima: number;
      lngVictima: number;
      radioExclusionMetros: number;
    }
  ) => Promise<void> | void;
}

export const JudicialMeasuresExplorer: React.FC<JudicialMeasuresExplorerProps> = ({
  measures,
  userPermissions,
  currentUser,
  onViewPdf,
  onDownloadPdf,
  onOpenCreate,
  onOpenEdit,
  onDeleteMeasure,
  onBulkDeleteExpired,
  onOpenMapTab,
  onOpenPoliceMemo,
  onUpdateMeasure,
  userLocation = null,
  onUpdateMeasureLocation,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [locationModalMeasure, setLocationModalMeasure] = useState<JudicialMeasure | null>(null);
  const [renewModalMeasure, setRenewModalMeasure] = useState<JudicialMeasure | null>(null);
  const [controlModalMeasure, setControlModalMeasure] = useState<JudicialMeasure | null>(null);
  const [filterTipo, setFilterTipo] = useState('Todos');
  const [filterJuzgado, setFilterJuzgado] = useState('Todos');
  const [filterReciproca, setFilterReciproca] = useState('Todos');
  const [filterVigencia, setFilterVigencia] = useState('Todos');
  const [filterPdf, setFilterPdf] = useState<'Todos' | 'con_pdf' | 'sin_pdf'>('Todos');
  const [filterGps, setFilterGps] = useState<'Todos' | 'con_gps' | 'sin_gps'>('Todos');
  const [sortBy, setSortBy] = useState<'exp_asc' | 'newest' | 'oldest' | 'victima_asc' | 'oficio_asc'>('exp_asc');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('cards');
  const [currentPage, setCurrentPage] = useState(1);
  const [whatsAppMeasure, setWhatsAppMeasure] = useState<JudicialMeasure | null>(null);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const [showExpiredPanel, setShowExpiredPanel] = useState(true);
  const [showExpiredListDetail, setShowExpiredListDetail] = useState(true);
  const [dismissedExpiredIds, setDismissedExpiredIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('police_dismissed_expired_measures');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const itemsPerPage = 15;

  // Keyboard shortcuts: / or Ctrl+K focuses search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      const isInput = tag === 'input' || tag === 'textarea' || tag === 'select';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '/' && !isInput && !whatsAppMeasure && !locationModalMeasure && !renewModalMeasure && !controlModalMeasure) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsAppMeasure, locationModalMeasure, renewModalMeasure, controlModalMeasure]);

  useEffect(() => {
    if (!openCardMenuId) return;
    const closeMenu = () => setOpenCardMenuId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCardMenuId(null);
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', onKey);
    };
  }, [openCardMenuId]);

  // Determine Administrator privileges (Exclusive for measure deletion and management)
  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
  // Only editor, admin, or superadmin can load, modify, or renew judicial measures
  const canModifyMeasures =
    (currentUser.role === 'editor' || currentUser.role === 'admin' || currentUser.role === 'superadmin') &&
    (userPermissions.canEdit || userPermissions.canUpload);

  // Server-persisted archived IDs combined with any legacy localStorage IDs
  const archivedIdSet = useMemo(() => {
    const s = new Set<string>(dismissedExpiredIds);
    measures.forEach((m) => {
      if (m.expiredStatus === 'archived') s.add(m.id);
    });
    return s;
  }, [measures, dismissedExpiredIds]);

  // Expired, Expiring Soon, and Active measures categorization
  const expiredMeasures = useMemo(() => {
    return measures.filter((m) => getMeasureExpirationInfo(m.fechaHasta).isExpired);
  }, [measures]);

  const expiringSoonMeasures = useMemo(() => {
    return measures.filter((m) => getMeasureExpirationInfo(m.fechaHasta).isExpiringSoon);
  }, [measures]);

  const activeMeasures = useMemo(() => {
    return measures.filter((m) => {
      const exp = getMeasureExpirationInfo(m.fechaHasta);
      return exp.status === 'vigente' || exp.status === 'duracion_causa';
    });
  }, [measures]);

  const missingPdfCount = useMemo(() => measures.filter((m) => !m.hasCustomPdf).length, [measures]);
  const missingGpsCount = useMemo(
    () => measures.filter((m) => !isValidGpsCoordinate(m.latVictima, m.lngVictima)).length,
    [measures]
  );

  // Handle keeping an expired measure in archive without deleting (persisted to server!)
  const handleKeepSingleExpired = async (id: string) => {
    setDismissedExpiredIds((prev) => {
      const updated = Array.from(new Set([...prev, id]));
      try {
        localStorage.setItem('police_dismissed_expired_measures', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    const target = measures.find((m) => m.id === id);
    if (target && onUpdateMeasure) {
      await onUpdateMeasure({
        ...target,
        expiredStatus: 'archived',
        archivedAt: new Date().toISOString(),
        archivedBy: currentUser.name,
      });
    }
  };

  // Handle keeping all expired measures
  const handleKeepAllExpired = async () => {
    const allIds = expiredMeasures.map((m) => m.id);
    setDismissedExpiredIds((prev) => {
      const updated = Array.from(new Set([...prev, ...allIds]));
      try {
        localStorage.setItem('police_dismissed_expired_measures', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (onUpdateMeasure) {
      for (const m of expiredMeasures) {
        if (m.expiredStatus !== 'archived') {
          await onUpdateMeasure({
            ...m,
            expiredStatus: 'archived',
            archivedAt: new Date().toISOString(),
            archivedBy: currentUser.name,
          });
        }
      }
    }
    setShowExpiredPanel(false);
  };

  // Measures that still need admin review
  const unreviewedExpiredCount = expiredMeasures.filter((m) => !archivedIdSet.has(m.id)).length;

  // Extract unique Courts
  const courtOptions = useMemo(() => {
    const set = new Set<string>();
    measures.forEach((m) => {
      if (m.provenienteDe) set.add(m.provenienteDe.trim());
    });
    return Array.from(set).sort();
  }, [measures]);

  // Extract unique Types
  const measureTypes = useMemo(() => {
    const set = new Set<string>();
    measures.forEach((m) => {
      if (m.tipoMedida) set.add(m.tipoMedida.trim());
    });
    return Array.from(set).sort();
  }, [measures]);

  // Filter and Search logic
  const filteredMeasures = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();

    return measures.filter((m) => {
      // Search matching
      if (q) {
        const matchesVictima = m.victima.toLowerCase().includes(q);
        const matchesVictimario = m.victimario.toLowerCase().includes(q);
        const matchesOficio = m.nroOficio.toLowerCase().includes(q);
        const matchesJuzgado = m.provenienteDe.toLowerCase().includes(q);
        const matchesTipo = m.tipoMedida.toLowerCase().includes(q);
        const matchesFechas = 
          m.fechaDesde.toLowerCase().includes(q) || 
          m.fechaHasta.toLowerCase().includes(q) ||
          m.timestamp.toLowerCase().includes(q);
        const matchesPdfName = m.pdfFileName?.toLowerCase().includes(q) || false;
        const matchesFolder = m.driveFolder?.toLowerCase().includes(q) || false;

        if (
          !matchesVictima &&
          !matchesVictimario &&
          !matchesOficio &&
          !matchesJuzgado &&
          !matchesTipo &&
          !matchesFechas &&
          !matchesPdfName &&
          !matchesFolder
        ) {
          return false;
        }
      }

      // Filter Tipo
      if (filterTipo !== 'Todos' && m.tipoMedida !== filterTipo) {
        return false;
      }

      // Filter Juzgado
      if (filterJuzgado !== 'Todos' && m.provenienteDe !== filterJuzgado) {
        return false;
      }

      // Filter Recíproca
      if (filterReciproca === 'Si' && m.medidaReciproca !== 'Si') {
        return false;
      }
      if (filterReciproca === 'No' && m.medidaReciproca === 'Si') {
        return false;
      }

      // Filter Vigencia / Estado de Expiración
      if (filterVigencia === 'por_vencer') {
        const exp = getMeasureExpirationInfo(m.fechaHasta);
        if (!exp.isExpiringSoon) return false;
      } else if (filterVigencia === 'vencida') {
        const exp = getMeasureExpirationInfo(m.fechaHasta);
        if (!exp.isExpired) return false;
      } else if (filterVigencia === 'vigente') {
        const exp = getMeasureExpirationInfo(m.fechaHasta);
        if (exp.status !== 'vigente' && exp.status !== 'duracion_causa') return false;
      } else if (filterVigencia === 'causa') {
        const exp = getMeasureExpirationInfo(m.fechaHasta);
        if (exp.status !== 'duracion_causa') return false;
      } else if (filterVigencia === 'fecha') {
        const exp = getMeasureExpirationInfo(m.fechaHasta);
        if (exp.status === 'duracion_causa' || exp.status === 'sin_fecha') return false;
      }

      // Filter PDF en Servidor
      if (filterPdf === 'con_pdf' && !m.hasCustomPdf) {
        return false;
      }
      if (filterPdf === 'sin_pdf' && m.hasCustomPdf) {
        return false;
      }

      // Filter GPS fijado
      const hasGps = isValidGpsCoordinate(m.latVictima, m.lngVictima);
      if (filterGps === 'con_gps' && !hasGps) {
        return false;
      }
      if (filterGps === 'sin_gps' && hasGps) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      if (sortBy === 'victima_asc') {
        return (a.victima || '').localeCompare(b.victima || '', 'es');
      }
      if (sortBy === 'oficio_asc') {
        return (a.nroOficio || '').localeCompare(b.nroOficio || '', 'es', { numeric: true });
      }
      if (sortBy === 'oldest' || sortBy === 'newest') {
        const ta = parseDateFlexible(a.fechaDesde || a.timestamp)?.getTime() || 0;
        const tb = parseDateFlexible(b.fechaDesde || b.timestamp)?.getTime() || 0;
        return sortBy === 'newest' ? tb - ta : ta - tb;
      }
      // Default: exp_asc (próximas a vencer primero)
      const ea = getMeasureExpirationInfo(a.fechaHasta);
      const eb = getMeasureExpirationInfo(b.fechaHasta);
      const rank = (e: ReturnType<typeof getMeasureExpirationInfo>) => {
        if (e.isExpiringSoon) return 0;
        if (e.status === 'vigente') return 1;
        if (e.status === 'duracion_causa') return 2;
        if (e.isExpired) return 3;
        return 4;
      };
      const ra = rank(ea);
      const rb = rank(eb);
      if (ra !== rb) return ra - rb;
      const da = parseDateFlexible(a.fechaHasta)?.getTime() || Number.MAX_SAFE_INTEGER;
      const db = parseDateFlexible(b.fechaHasta)?.getTime() || Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }, [measures, searchTerm, filterTipo, filterJuzgado, filterReciproca, filterVigencia, filterPdf, filterGps, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredMeasures.length / itemsPerPage) || 1;
  const paginatedMeasures = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredMeasures.slice(start, start + itemsPerPage);
  }, [filteredMeasures, currentPage]);

  const resetFilters = () => {
    setSearchTerm('');
    setFilterTipo('Todos');
    setFilterJuzgado('Todos');
    setFilterReciproca('Todos');
    setFilterVigencia('Todos');
    setFilterPdf('Todos');
    setFilterGps('Todos');
    setSortBy('exp_asc');
    setCurrentPage(1);
  };

  const isFiltered =
    searchTerm.trim() !== '' ||
    filterTipo !== 'Todos' ||
    filterJuzgado !== 'Todos' ||
    filterReciproca !== 'Todos' ||
    filterVigencia !== 'Todos' ||
    filterPdf !== 'Todos' ||
    filterGps !== 'Todos';

  const printShiftSheet = () => {
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const win = window.open('', '_blank', 'width=1024,height=768');
    if (!win) {
      alert('Permití las ventanas emergentes para imprimir el parte de recorrida.');
      return;
    }
    const rowsHtml = filteredMeasures
      .map(
        (m, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(m.nroOficio)}</strong></td>
        <td>${esc(m.victima)}</td>
        <td>${esc(m.victimario)}</td>
        <td>${esc(m.tipoMedida)}</td>
        <td>${esc(m.domicilioVictima || 'Sin domicilio')} (${esc(m.ciudadVictima || 'Victoria')})</td>
        <td>${esc(m.fechaHasta || 'S/F')}</td>
        <td style="width:90px"></td>
      </tr>`
      )
      .join('');
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Parte de Recorrida - PER-Medidas</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 18px; color: #111; }
        h1 { font-size: 16px; margin: 0 0 4px; }
        .meta { font-size: 11px; color: #555; margin-bottom: 12px; }
        table { width: 100%; border-collapse: collapse; font-size: 10px; }
        th, td { border: 1px solid #999; padding: 5px 6px; text-align: left; vertical-align: top; }
        th { background: #e9eef5; font-weight: bold; }
        @media print { .no-print { display: none; } body { margin: 8px; } }
      </style></head><body>
      <div class="no-print" style="margin-bottom:10px"><button onclick="window.print()" style="padding:6px 12px;font-weight:bold;cursor:pointer">Imprimir / Guardar PDF</button></div>
      <h1>Comisaría de Minoridad y Violencia Familiar — Parte de Recorrida de Medidas</h1>
      <div class="meta">Fecha: ${esc(new Date().toLocaleString('es-AR'))} • Funcionario: ${esc(currentUser.name)} • Total en listado: ${filteredMeasures.length}</div>
      <table><thead><tr><th>#</th><th>Oficio</th><th>Víctima</th><th>Victimario</th><th>Medida</th><th>Domicilio / Zona</th><th>Vence</th><th>Control / Firma</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="8">Sin registros para los filtros seleccionados.</td></tr>'}</tbody></table>
      </body></html>`);
    win.document.close();
  };

  const exportToCsv = () => {
    const csvCell = (val: unknown) => {
      const str = String(val ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };

    const headers = [
      'Fecha Carga',
      'Apellido y Nombre de la víctima',
      'Tipo de Medida',
      'Fecha Vigente desde',
      'Fecha vigente hasta',
      'Apellido y Nombres del Victimario',
      'N° de Oficio',
      'Proveniente de:',
      'MEDIDA RECIPROCAS',
    ];

    const rows = filteredMeasures.map((m) => [
      csvCell(m.timestamp),
      csvCell(m.victima),
      csvCell(m.tipoMedida),
      csvCell(m.fechaDesde),
      csvCell(m.fechaHasta),
      csvCell(m.victimario),
      csvCell(m.nroOficio),
      csvCell(m.provenienteDe),
      csvCell(m.medidaReciproca),
    ]);

    const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `registro_medidas_judiciales_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getMeasureBadgeStyle = (tipo?: string | null) => {
    const t = (tipo || '').toLowerCase();
    if (t.includes('exclusion') || t.includes('exclusión')) {
      return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900';
    }
    if (t.includes('malos tratos')) {
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900';
    }
    return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900';
  };

  return (
    <div className="space-y-4">
      
      {/* Top Banner / Summary metrics */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400">
                <Shield className="w-5 h-5" />
              </span>
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Registro Oficial de Medidas Judiciales y Cautelares
              </h1>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Base de datos predeterminada para búsqueda rápida, visualización de oficios PDF y registro de medidas.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {/* Create New Measure Button */}
            {canModifyMeasures ? (
              <button
                id="btn-cargar-nueva-medida"
                onClick={onOpenCreate}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm shadow-blue-500/20 flex items-center gap-1.5 transition-all cursor-pointer"
                title="Registrar y cargar una nueva medida judicial en el sistema"
              >
                <PlusCircle className="w-4 h-4" />
                <span>+ Cargar Nueva Medida</span>
              </button>
            ) : (
              <div 
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 text-xs font-medium flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                title="Modo sólo lectura: Tu rol actual no tiene permisos para cargar ni editar registros"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Solo Visualización</span>
              </div>
            )}

            {/* Export filtered to CSV */}
            <button
              onClick={exportToCsv}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              title="Exportar resultados filtrados a hoja de cálculo CSV"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">Exportar CSV</span>
            </button>

            {/* Print shift report */}
            <button
              onClick={printShiftSheet}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              title="Imprimir parte de recorrida con las medidas filtradas"
            >
              <Printer className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Imprimir Parte</span>
            </button>

            {/* View Switcher */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
              <button
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title="Vista de Tabla detallada"
              >
                <TableIcon className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs'
                    : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
                title="Vista en Tarjetas"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Quick Statistics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 text-xs">
          <button
            onClick={() => {
              setFilterVigencia('Todos');
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
              filterVigencia === 'Todos'
                ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 ring-2 ring-blue-400/20'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/60 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Ver todas las medidas registradas"
          >
            <span className="text-slate-400 block text-[11px]">Total Registradas</span>
            <span className="text-base font-bold text-slate-900 dark:text-slate-100">
              {measures.length}
            </span>
            <span className="text-[10px] text-slate-400 ml-1">medidas</span>
          </button>

          {/* Medidas Próximas a Vencer */}
          <button
            onClick={() => {
              setFilterVigencia('por_vencer');
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer relative overflow-hidden ${
              filterVigencia === 'por_vencer'
                ? 'bg-amber-100/90 dark:bg-amber-950/60 border-amber-400 dark:border-amber-600 ring-2 ring-amber-400/30'
                : 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100/70'
            }`}
            title="Filtrar medidas que vencen en los próximos 7 días"
          >
            <div className="flex items-center justify-between">
              <span className="text-amber-800 dark:text-amber-300 block text-[11px] font-bold flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400 animate-pulse" />
                <span>Por Vencer (7d)</span>
              </span>
              {expiringSoonMeasures.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-amber-400 text-amber-950 animate-pulse">
                  ALERTA
                </span>
              )}
            </div>
            <span className="text-base font-black text-amber-950 dark:text-amber-100">
              {expiringSoonMeasures.length}
            </span>
            <span className="text-[10px] text-amber-700/80 dark:text-amber-400 ml-1">próximas</span>
          </button>

          {/* Medidas Vencidas */}
          <button
            onClick={() => {
              setFilterVigencia('vencida');
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer relative overflow-hidden ${
              filterVigencia === 'vencida'
                ? 'bg-rose-100/90 dark:bg-rose-950/60 border-rose-400 dark:border-rose-600 ring-2 ring-rose-400/30'
                : 'bg-rose-50/60 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 hover:bg-rose-100/70'
            }`}
            title="Filtrar medidas con fecha expirada"
          >
            <div className="flex items-center justify-between">
              <span className="text-rose-700 dark:text-rose-300 block text-[11px] font-bold flex items-center gap-1">
                <AlertOctagon className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                <span>Vencidas</span>
              </span>
              {expiredMeasures.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-600 text-white">
                  EXPIRADAS
                </span>
              )}
            </div>
            <span className="text-base font-black text-rose-950 dark:text-rose-100">
              {expiredMeasures.length}
            </span>
            <span className="text-[10px] text-rose-700/80 dark:text-rose-400 ml-1">medidas</span>
          </button>

          {/* Vigentes Activas */}
          <button
            onClick={() => {
              setFilterVigencia('vigente');
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
              filterVigencia === 'vigente'
                ? 'bg-emerald-100/90 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-400/30'
                : 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/70'
            }`}
            title="Filtrar medidas activas con vigencia"
          >
            <span className="text-emerald-700 dark:text-emerald-300 block text-[11px] font-bold">Vigentes Activas</span>
            <span className="text-base font-bold text-emerald-950 dark:text-emerald-100">
              {activeMeasures.length}
            </span>
            <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400 ml-1">en curso</span>
          </button>

          {/* PDFs en Servidor */}
          <button
            onClick={() => {
              setFilterPdf(filterPdf === 'con_pdf' ? 'Todos' : 'con_pdf');
              setCurrentPage(1);
            }}
            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
              filterPdf === 'con_pdf'
                ? 'bg-blue-100/90 dark:bg-blue-950/60 border-blue-400 dark:border-blue-600 ring-2 ring-blue-400/30'
                : 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-100 dark:border-blue-900/50 hover:bg-blue-100/70'
            }`}
            title="Filtrar medidas con oficio original en el servidor"
          >
            <span className="text-blue-600 dark:text-blue-400 block text-[11px] font-bold flex items-center gap-1">
              <FileText className="w-3 h-3 text-blue-600 dark:text-blue-400" />
              <span>PDFs en Servidor</span>
            </span>
            <span className="text-base font-bold text-blue-900 dark:text-blue-200">
              {measures.filter((m) => m.hasCustomPdf).length}
            </span>
            <span className="text-[10px] text-blue-600/80 dark:text-blue-400 ml-1">adjuntos</span>
          </button>
        </div>

        {/* Audit Quick Filter Chips (Missing PDF / Missing GPS) */}
        <div className="flex flex-wrap items-center gap-2 pt-3 text-[11px]">
          <span className="text-slate-400 font-semibold">Faltantes:</span>
          <button
            type="button"
            onClick={() => {
              setFilterPdf(filterPdf === 'sin_pdf' ? 'Todos' : 'sin_pdf');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-full font-semibold border transition-all cursor-pointer ${
              filterPdf === 'sin_pdf'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100'
            }`}
          >
            Sin PDF adjunto ({missingPdfCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterGps(filterGps === 'sin_gps' ? 'Todos' : 'sin_gps');
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 rounded-full font-semibold border transition-all cursor-pointer ${
              filterGps === 'sin_gps'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/60 hover:bg-rose-100'
            }`}
          >
            Sin GPS fijado ({missingGpsCount})
          </button>
          <span className="ml-auto hidden sm:inline text-slate-400">
            Atajos: <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px]">/</kbd> buscar • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px]">Enter</kbd> abrir único PDF
          </span>
        </div>
      </div>

      {/* PANEL EXCLUSIVO PARA ADMINISTRADORES: GESTIÓN DE MEDIDAS VENCIDAS (BORRAR O DEJARLAS) */}
      {isAdmin && expiredMeasures.length > 0 && showExpiredPanel && (
        <div className="bg-gradient-to-r from-rose-900/10 via-amber-900/10 to-rose-900/10 dark:from-rose-950/40 dark:via-amber-950/30 dark:to-rose-950/40 border-2 border-rose-300 dark:border-rose-700/70 rounded-2xl p-4 sm:p-5 shadow-md space-y-3.5 transition-all">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-rose-200 dark:border-rose-800/60">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 shrink-0 shadow-xs">
                <AlertOctagon className="w-6 h-6 text-rose-600 dark:text-rose-400" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>Gestión de Medidas Vencidas</span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-600 text-white shadow-xs">
                      {expiredMeasures.length} vencidas
                    </span>
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
                    Panel Exclusivo de Administrador
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                  Se detectaron medidas judiciales con plazo vencido. Como administrador, puede <strong>dejarlas en el archivo histórico</strong> para consulta o <strong>borrarlas definitivamente</strong> del servidor policial.
                </p>
              </div>
            </div>

            {/* Global Actions for Administrator */}
            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
              <button
                onClick={handleKeepAllExpired}
                className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold border border-slate-300 dark:border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                title="Conservar todas las medidas vencidas en el archivo histórico sin eliminarlas"
              >
                <CheckCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Dejarlas Todas (Mantener en Archivo)</span>
              </button>

              {onBulkDeleteExpired && (
                <button
                  onClick={() => onBulkDeleteExpired(expiredMeasures)}
                  className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Eliminar masivamente todas las medidas vencidas del sistema"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Borrar Todas las Vencidas ({expiredMeasures.length})</span>
                </button>
              )}

              <button
                onClick={() => setShowExpiredListDetail(!showExpiredListDetail)}
                className="p-2 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                title={showExpiredListDetail ? 'Ocultar listado detallado' : 'Mostrar listado detallado'}
              >
                {showExpiredListDetail ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Collapsible detailed review list of expired measures */}
          {showExpiredListDetail && (
            <div className="space-y-2 pt-1 max-h-80 overflow-y-auto pr-1">
              {expiredMeasures.map((m) => {
                const exp = getMeasureExpirationInfo(m.fechaHasta);
                const isDismissed = archivedIdSet.has(m.id);

                return (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs transition-colors ${
                      isDismissed
                        ? 'bg-slate-50/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-75'
                        : 'bg-white dark:bg-slate-900/90 border-rose-200 dark:border-rose-900/60 shadow-xs'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-slate-900 dark:text-slate-100">
                          {m.victima}
                        </span>
                        <span className="text-slate-400">c/</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {m.victimario}
                        </span>
                        <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          Oficio: {m.nroOficio}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800">
                          {exp.badgeLabel}
                        </span>
                        {isDismissed && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                            ✓ Conservada en Archivo
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-3 flex-wrap">
                        <span>Medida: <strong className="text-slate-700 dark:text-slate-300">{m.tipoMedida}</strong></span>
                        <span>Juzgado: <strong className="text-slate-700 dark:text-slate-300">{m.provenienteDe}</strong></span>
                        <span>Venció el: <strong className="text-rose-600 dark:text-rose-400">{exp.formattedExpiryDate}</strong> ({Math.abs(exp.daysDiff || 0)} días atrás)</span>
                      </div>
                    </div>

                    {/* Actions per measure */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onViewPdf(m)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                        title="Ver oficio judicial en visor integrado"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ver Oficio</span>
                      </button>

                      {!isDismissed ? (
                        <button
                          onClick={() => handleKeepSingleExpired(m.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Dejar esta medida en el archivo histórico sin borrarla"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Dejarla (Conservar)</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setDismissedExpiredIds((prev) => prev.filter((id) => id !== m.id));
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-500 text-xs font-medium border border-slate-200 dark:border-slate-700 cursor-pointer"
                          title="Volver a marcar como pendiente de revisión"
                        >
                          Pendiente
                        </button>
                      )}

                      {onDeleteMeasure && (
                        <button
                          onClick={() => onDeleteMeasure(m)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold flex items-center gap-1 transition-colors cursor-pointer shadow-xs"
                          title="Borrar definitivamente esta medida del sistema"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Borrar</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Search & Filters Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
        
        {/* Search Input */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-5 h-5" />
            </div>
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredMeasures.length === 1) {
                  e.preventDefault();
                  onViewPdf(filteredMeasures[0]);
                }
              }}
              placeholder="Buscar por Víctima, Victimario, N° de Oficio, Expediente, Juzgado, Fecha o archivo PDF... (/ o Ctrl+K)"
              className="w-full pl-10 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
            />
            {searchTerm && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 justify-between sm:justify-start">
            {isFiltered && (
              <button
                onClick={resetFilters}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Limpiar Filtros</span>
              </button>
            )}

            <div className="text-xs text-slate-500 dark:text-slate-400 font-medium px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <span className="font-bold text-slate-900 dark:text-slate-100">{filteredMeasures.length}</span> de {measures.length} medidas
            </div>
          </div>
        </div>

        {/* Filter Dropdowns Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1 text-xs">
          
          {/* Tipo de Medida */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Tipo de Medida:
            </label>
            <select
              value={filterTipo}
              onChange={(e) => {
                setFilterTipo(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="Todos">Todos los tipos</option>
              {measureTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          {/* Juzgado / Origen */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Organismo / Juzgado:
            </label>
            <select
              value={filterJuzgado}
              onChange={(e) => {
                setFilterJuzgado(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="Todos">Todos los juzgados</option>
              {courtOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Medida Recíproca */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Medida Recíproca:
            </label>
            <select
              value={filterReciproca}
              onChange={(e) => {
                setFilterReciproca(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="Todos">Todas (Sí y No)</option>
              <option value="Si">Solo Recíprocas (Sí)</option>
              <option value="No">No Recíprocas</option>
            </select>
          </div>

          {/* Vigencia */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Vigencia / Plazo:
            </label>
            <select
              value={filterVigencia}
              onChange={(e) => {
                setFilterVigencia(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
            >
              <option value="Todos">Todos los plazos ({measures.length})</option>
              <option value="por_vencer">⚠️ Próximas a Vencer ({expiringSoonMeasures.length})</option>
              <option value="vencida">🛑 Medidas Vencidas ({expiredMeasures.length})</option>
              <option value="vigente">🟢 Vigentes Activas ({activeMeasures.length})</option>
              <option value="causa">⚖️ Durante la Causa</option>
              <option value="fecha">📅 Con fecha límite fija</option>
            </select>
          </div>

          {/* Documento PDF en Servidor */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Oficio en Servidor:
            </label>
            <select
              value={filterPdf}
              onChange={(e) => {
                setFilterPdf(e.target.value as any);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="Todos">Todos los oficios</option>
              <option value="con_pdf">Con PDF en servidor</option>
              <option value="sin_pdf">Sin PDF adjunto</option>
            </select>
          </div>

          {/* Ordenamiento */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              Ordenar por:
            </label>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as any);
                setCurrentPage(1);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              <option value="exp_asc">Próximas a vencer</option>
              <option value="newest">Más recientes</option>
              <option value="oldest">Más antiguas</option>
              <option value="victima_asc">Víctima (A-Z)</option>
              <option value="oficio_asc">N° de Oficio</option>
            </select>
          </div>

        </div>

      </div>

      {/* Results View: Table Mode */}
      {viewMode === 'table' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 uppercase text-[10px] tracking-wider font-semibold">
                  <th className="py-3 px-3.5">Fecha Carga</th>
                  <th className="py-3 px-3.5">Víctima</th>
                  <th className="py-3 px-3.5">Denunciado / Victimario</th>
                  <th className="py-3 px-3.5">Medida Dispuesta</th>
                  <th className="py-3 px-3.5">N° Oficio / Causa</th>
                  <th className="py-3 px-3.5">Juzgado Emisor</th>
                  <th className="py-3 px-3.5">Vigencia</th>
                  <th className="py-3 px-3.5 text-center">Recíproca</th>
                  <th className="py-3 px-3.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedMeasures.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      <p className="font-semibold text-sm">No se encontraron medidas coincidentes</p>
                      <p className="text-xs text-slate-500 mt-1">
                        Intenta ajustar los filtros de búsqueda o restablecerlos.
                      </p>
                    </td>
                  </tr>
                ) : (
                  paginatedMeasures.map((m) => {
                    const exp = getMeasureExpirationInfo(m.fechaHasta);
                    const rowHighlightClass = exp.isExpiringSoon
                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-l-4 border-l-amber-500 hover:bg-amber-100/60 dark:hover:bg-amber-900/40 transition-colors'
                      : exp.isExpired
                      ? 'bg-rose-50/60 dark:bg-rose-950/20 border-l-4 border-l-rose-500 hover:bg-rose-100/50 dark:hover:bg-rose-900/30 transition-colors'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors';

                    return (
                      <tr 
                        key={m.id} 
                        className={rowHighlightClass}
                      >
                        <td className="py-3 px-3.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {m.timestamp.split(' ')[0]}
                        </td>

                        <td className="py-3 px-3.5 font-semibold text-slate-900 dark:text-slate-100 max-w-[200px] truncate" title={m.victima}>
                          {m.victima}
                        </td>

                        <td className="py-3 px-3.5 text-slate-700 dark:text-slate-300 max-w-[200px] truncate" title={m.victimario}>
                          {m.victimario}
                        </td>

                        <td className="py-3 px-3.5">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium border ${getMeasureBadgeStyle(m.tipoMedida)}`}>
                            {m.tipoMedida}
                          </span>
                        </td>

                        <td className="py-3 px-3.5 font-mono font-medium text-slate-800 dark:text-slate-200">
                          <div>
                            <span>{m.nroOficio}</span>
                            {m.hasCustomPdf && (
                              <div className="mt-0.5">
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                  title={`PDF alojado en servidor policial${m.pdfFileName ? ` (${m.pdfFileName})` : ''}`}
                                >
                                  <FileText className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>Servidor</span>
                                </span>
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {m.provenienteDe}
                        </td>

                        {/* Vigencia con remarcado visual */}
                        <td className="py-3 px-3.5 text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <div className="flex flex-col">
                            <div className="flex items-center gap-1">
                              <span className="text-slate-400">Hasta:</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {m.fechaHasta || 'No fijada'}
                              </span>
                            </div>
                            <div className="mt-1">
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${exp.badgeClass}`}>
                                {exp.isExpiringSoon && <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400 animate-pulse" />}
                                {exp.isExpired && <AlertOctagon className="w-3 h-3 text-rose-600 dark:text-rose-400" />}
                                <span>{exp.badgeLabel}</span>
                              </span>
                            </div>
                            {m.fechaDesde && (
                              <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                                <span>Desde: {m.fechaDesde}</span>
                                {m.diasVigencia ? (
                                  <span className="text-blue-500 font-medium">({m.diasVigencia}d)</span>
                                ) : null}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 text-center">
                          {m.medidaReciproca === 'Si' ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              SÍ
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px]">No</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Ver y Modificar Ubicación en Google Maps */}
                            <button
                              onClick={() => setLocationModalMeasure(m)}
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer"
                              title="Ver y Modificar Ubicación de la Víctima en Google Maps"
                            >
                              <MapPin className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                            </button>

                            {/* Ver en Mapa Operativo Policial */}
                            {onOpenMapTab && (
                              <button
                                onClick={() => onOpenMapTab(m)}
                                className="p-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                title="Ver en el mapa operativo policial y trazar recorrido de patrulla"
                              >
                                <Navigation className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                              </button>
                            )}

                            {/* Generar Memo Policial */}
                            {onOpenPoliceMemo && (
                              <button
                                onClick={() => onOpenPoliceMemo(m)}
                                className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 transition-colors cursor-pointer"
                                title="Generar memo policial de comisión para esta medida"
                              >
                                <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              </button>
                            )}

                            {/* Enviar datos de la medida y oficio por WhatsApp */}
                            <button
                              onClick={() => setWhatsAppMeasure(m)}
                              className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60 border border-emerald-200/80 dark:border-emerald-800/80 transition-colors cursor-pointer"
                              title="Enviar datos de la medida judicial y oficio por WhatsApp"
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            </button>

                            {/* Visualizar Oficio PDF */}
                            <button
                              onClick={() => onViewPdf(m)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                m.hasCustomPdf
                                  ? 'bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-900/50 dark:text-blue-200'
                                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/60'
                              }`}
                              title={
                                m.hasCustomPdf
                                  ? `Visualizar PDF oficial alojado en el servidor${m.pdfFileName ? ` (${m.pdfFileName})` : ''}`
                                  : 'Visualizar Oficio Judicial en visor PDF integrado'
                              }
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* Descargar PDF */}
                            <button
                              onClick={() => onDownloadPdf(m)}
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                              title={
                                m.hasCustomPdf
                                  ? `Descargar archivo PDF oficial (${m.pdfFileName || m.nroOficio})`
                                  : 'Descargar Oficio Judicial en PDF'
                              }
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>

                            {/* Controles de consigna / recorrida */}
                            {onUpdateMeasure && (
                              <button
                                onClick={() => setControlModalMeasure(m)}
                                className="p-1.5 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800 transition-colors cursor-pointer relative"
                                title={`Registrar / ver controles de consigna (${m.controlLogs?.length || 0})`}
                              >
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                {(m.controlLogs?.length || 0) > 0 && (
                                  <span className="absolute -top-1.5 -right-1.5 text-[9px] font-bold bg-teal-600 text-white rounded-full px-1 leading-tight">
                                    {m.controlLogs?.length}
                                  </span>
                                )}
                              </button>
                            )}

                            {/* Prorrogar / Renovar en 1 clic (Solo Editor / Administrador) */}
                            {canModifyMeasures && onUpdateMeasure && (
                              <button
                                onClick={() => setRenewModalMeasure(m)}
                                className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
                                title="Prorrogar / renovar medida (+30 / +60 / +90 días)"
                              >
                                <CalendarPlus className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Actualizar / Editar (Solo Editor / Administrador) */}
                            {canModifyMeasures && (
                              <button
                                onClick={() => onOpenEdit(m)}
                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
                                title="Actualizar datos de la medida / Cargar PDF al servidor"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Eliminar Medida (Exclusivo para Administradores) */}
                            {isAdmin && onDeleteMeasure && (
                              <button
                                onClick={() => onDeleteMeasure(m)}
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer"
                                title={`Eliminar medida Oficio N° ${m.nroOficio} definitivamente (Acción exclusiva de Administrador)`}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <div>
                Página <span className="font-bold text-slate-800 dark:text-slate-200">{currentPage}</span> de <span className="font-bold text-slate-800 dark:text-slate-200">{totalPages}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Anterior
                </button>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Results View: Card Mode */
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {paginatedMeasures.map((m) => {
              const exp = getMeasureExpirationInfo(m.fechaHasta);
              const urgencyAccent = exp.isExpired
                ? 'border-l-4 border-l-rose-500'
                : exp.isExpiringSoon
                ? 'border-l-4 border-l-amber-500'
                : exp.status === 'vigente' || exp.status === 'duracion_causa'
                ? 'border-l-4 border-l-emerald-500'
                : 'border-l-4 border-l-slate-300 dark:border-l-slate-700';

              const cardBorderClass = exp.isExpiringSoon
                ? `border border-amber-300 dark:border-amber-600 shadow-md shadow-amber-500/10 ${urgencyAccent}`
                : exp.isExpired
                ? `border border-rose-300 dark:border-rose-700 shadow-xs ${urgencyAccent}`
                : `border border-slate-200 dark:border-slate-800 ${urgencyAccent}`;

              return (
                <div 
                  key={m.id}
                  className={`bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between space-y-3 ${cardBorderClass}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getMeasureBadgeStyle(m.tipoMedida)}`}>
                          {m.tipoMedida}
                        </span>
                        {exp.isExpiringSoon && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
                            <Clock className="w-2.5 h-2.5 text-amber-600 animate-pulse" />
                            <span>Vence {exp.daysDiff === 0 ? 'hoy' : exp.daysDiff === 1 ? 'mañana' : `en ${exp.daysDiff}d`}</span>
                          </span>
                        )}
                        {exp.isExpired && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-900 dark:text-rose-200 border border-rose-300 dark:border-rose-700">
                            <AlertOctagon className="w-2.5 h-2.5 text-rose-600" />
                            <span>Vencida</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {m.hasCustomPdf && (
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                            title={`PDF oficial alojado en servidor policial${m.pdfFileName ? ` (${m.pdfFileName})` : ''}`}
                          >
                            <FileText className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Servidor</span>
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {m.nroOficio}
                        </span>
                      </div>
                    </div>

                    {/* Banner de aviso especial para medidas próximas a vencer */}
                    {exp.isExpiringSoon && (
                      <div className="mt-2.5 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs">
                        <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-200 font-bold text-[11px]">
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 animate-pulse" />
                          <span>Próxima a Vencer ({exp.daysDiff === 0 ? 'HOY' : exp.daysDiff === 1 ? 'MAÑANA' : `en ${exp.daysDiff} días`})</span>
                        </div>
                        <p className="text-[10.5px] text-amber-800 dark:text-amber-300/90 mt-0.5">
                          Fecha límite: <strong>{exp.formattedExpiryDate}</strong>
                        </p>
                      </div>
                    )}

                    {/* Banner de aviso especial para medidas vencidas con opción rápida para admin */}
                    {exp.isExpired && (
                      <div className="mt-2.5 p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-rose-900 dark:text-rose-200">
                          <AlertOctagon className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          <div>
                            <span className="font-bold text-[11px] block">Medida Judicial Vencida</span>
                            <span className="text-[10px] text-rose-700 dark:text-rose-300">
                              Expiró el {exp.formattedExpiryDate} ({Math.abs(exp.daysDiff || 0)} días atrás)
                            </span>
                          </div>
                        </div>

                        {isAdmin && onDeleteMeasure && (
                          <button
                            onClick={() => onDeleteMeasure(m)}
                            className="shrink-0 px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                            title="Borrar medida vencida definitivamente"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Borrar</span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="mt-2.5 space-y-1.5 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Víctima & Domicilio Protegido</span>
                        <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                          {m.victima}
                        </p>
                        {(() => {
                          const loc = resolveMeasureLocation(m);
                          return (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5" title="Domicilio protegido">
                              <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                              <span className="truncate">{loc.direccion}, {loc.ciudad}</span>
                              <span className="text-blue-500 font-mono text-[10px] shrink-0">({loc.radioMetros}m)</span>
                            </p>
                          );
                        })()}
                      </div>

                      <div>
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider block">Denunciado / Victimario</span>
                        <p className="font-medium text-slate-700 dark:text-slate-300">
                          {m.victimario}
                        </p>
                      </div>

                      <div className="pt-2 grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/40 p-2 rounded-xl border border-slate-100 dark:border-slate-800">
                        <div>
                          <span className="text-slate-400 block">Juzgado:</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">{m.provenienteDe}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Vigente hasta:</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">{m.fechaHasta || 'No fijada'}</span>
                          {m.diasVigencia ? (
                            <span className="text-[10px] text-blue-500 block font-medium">Plazo: {m.diasVigencia} días</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {m.medidaReciproca === 'Si' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                          Recíproca
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">{m.timestamp.split(' ')[0]}</span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap relative">
                      <button
                        onClick={() => onViewPdf(m)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold flex items-center gap-1 hover:bg-blue-500 transition-colors cursor-pointer shadow-xs"
                        title={
                          m.hasCustomPdf
                            ? 'Visualizar PDF oficial alojado en el servidor'
                            : 'Visualizar Oficio Judicial'
                        }
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{m.hasCustomPdf ? 'Ver PDF' : 'Ver Oficio'}</span>
                      </button>

                      {onUpdateMeasure && (
                        <button
                          onClick={() => setControlModalMeasure(m)}
                          className="px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-700 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Registrar / ver controles de consigna"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Control{(m.controlLogs?.length || 0) > 0 ? ` (${m.controlLogs?.length})` : ''}</span>
                        </button>
                      )}

                      {canModifyMeasures && onUpdateMeasure && (
                        <button
                          onClick={() => setRenewModalMeasure(m)}
                          className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Prorrogar / renovar medida (+30 / +60 / +90 días)"
                        >
                          <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                          <span>Prorrogar</span>
                        </button>
                      )}

                      {/* Menú compacto de acciones secundarias */}
                      <div className="relative" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenCardMenuId((prev) => (prev === m.id ? null : m.id))}
                          className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                          title="Más acciones (Ubicación, Ruta, Memo, WhatsApp, Descargar, Editar)"
                          aria-expanded={openCardMenuId === m.id}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {openCardMenuId === m.id && (
                          <div className="absolute right-0 bottom-full mb-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-30 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                setLocationModalMeasure(m);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              <span>Ubicación (Google Maps)</span>
                            </button>

                            {onOpenMapTab && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  onOpenMapTab(m);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                <Navigation className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <span>Ver ruta en Mapa</span>
                              </button>
                            )}

                            {onOpenPoliceMemo && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  onOpenPoliceMemo(m);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                <span>Generar Memo Policial</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                setWhatsAppMeasure(m);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-medium cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Compartir por WhatsApp</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                onDownloadPdf(m);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span>Descargar PDF</span>
                            </button>

                            {canModifyMeasures && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  onOpenEdit(m);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-slate-700 dark:text-slate-200 border-t border-slate-100 dark:border-slate-800 mt-1 pt-2 cursor-pointer"
                              >
                                <Edit className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Editar medida / PDF</span>
                              </button>
                            )}

                            {isAdmin && onDeleteMeasure && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  onDeleteMeasure(m);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>Eliminar medida</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-between text-xs text-slate-500">
              <div>
                Página {currentPage} de {totalPages}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Compartir Medida por WhatsApp */}
      <WhatsAppShareModal
        isOpen={Boolean(whatsAppMeasure)}
        onClose={() => setWhatsAppMeasure(null)}
        measure={whatsAppMeasure}
        currentUser={currentUser}
      />

      {/* Modal de Ubicación y Ruta hacia la Víctima */}
      {locationModalMeasure && (
        <VictimLocationModal
          isOpen={Boolean(locationModalMeasure)}
          onClose={() => setLocationModalMeasure(null)}
          measure={locationModalMeasure}
          userLocation={userLocation}
          onOpenPoliceMemo={onOpenPoliceMemo}
          onOpenMapTab={onOpenMapTab}
          onSaveLocation={onUpdateMeasureLocation}
        />
      )}

      {/* Modal de Prórroga / Renovación rápida (Solo Editor / Administrador) */}
      {canModifyMeasures && renewModalMeasure && onUpdateMeasure && (
        <RenewMeasureModal
          measure={renewModalMeasure}
          currentUser={currentUser}
          onClose={() => setRenewModalMeasure(null)}
          onConfirmRenew={onUpdateMeasure}
        />
      )}

      {/* Modal de Controles de Consigna / Recorrida */}
      {controlModalMeasure && onUpdateMeasure && (
        <ControlLogModal
          measure={controlModalMeasure}
          currentUser={currentUser}
          onClose={() => setControlModalMeasure(null)}
          onSaveControl={onUpdateMeasure}
        />
      )}
    </div>
  );
};
