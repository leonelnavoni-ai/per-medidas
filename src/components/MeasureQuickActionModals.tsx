import React, { useState, useEffect } from 'react';
import {
  X,
  CalendarPlus,
  ClipboardCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  History,
  UserCheck,
  Loader2,
} from 'lucide-react';
import {
  JudicialMeasure,
  MeasureControlLog,
  MeasureControlStatus,
  MeasureExtensionRecord,
  UserProfile,
} from '../types';
import {
  parseDateFlexible,
  formatToDDMMYYYY,
  formatToInputDate,
  addDays,
  calculateDaysDiff,
} from '../utils/dateCalculations';

interface RenewMeasureModalProps {
  measure: JudicialMeasure | null;
  currentUser: UserProfile;
  onClose: () => void;
  onConfirmRenew: (updated: JudicialMeasure) => Promise<void> | void;
}

export const RenewMeasureModal: React.FC<RenewMeasureModalProps> = ({
  measure,
  currentUser,
  onClose,
  onConfirmRenew,
}) => {
  const [addedDays, setAddedDays] = useState<number>(30);
  const [customDate, setCustomDate] = useState('');
  const [newNroOficio, setNewNroOficio] = useState('');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!measure) return;
    setAddedDays(30);
    setNewNroOficio(measure.nroOficio || '');
    setNote('');
    const base = parseDateFlexible(measure.fechaHasta) || new Date();
    const startBase = base.getTime() < Date.now() ? new Date() : base;
    setCustomDate(formatToInputDate(addDays(startBase, 30)));
  }, [measure]);

  useEffect(() => {
    if (!measure) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [measure, isSaving, onClose]);

  if (!measure) return null;

  const applyPreset = (days: number) => {
    setAddedDays(days);
    const parsed = parseDateFlexible(measure.fechaHasta);
    const startBase = !parsed || parsed.getTime() < Date.now() ? new Date() : parsed;
    setCustomDate(formatToInputDate(addDays(startBase, days)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customDate) return;
    const [y, m, d] = customDate.split('-').map(Number);
    const targetDate = new Date(y, (m || 1) - 1, d || 1);
    const now = new Date();
    const parsedPrevEnd = parseDateFlexible(measure.fechaHasta);
    const baseStart = !parsedPrevEnd || parsedPrevEnd.getTime() < now.getTime() ? now : parsedPrevEnd;
    const actualAddedDays = Math.max(1, calculateDaysDiff(baseStart, targetDate));

    const newRecord: MeasureExtensionRecord = {
      id: `ext-${Date.now()}`,
      extendedAt: now.toISOString(),
      extendedBy: currentUser.name,
      previousFechaDesde: measure.fechaDesde || '',
      previousFechaHasta: measure.fechaHasta || '',
      newFechaDesde: measure.fechaDesde || formatToDDMMYYYY(now),
      newFechaHasta: formatToDDMMYYYY(targetDate),
      addedDays: actualAddedDays,
      newNroOficio: newNroOficio.trim() || undefined,
      note: note.trim() || undefined,
      previousPdfUrl: measure.serverPdfUrl,
      previousPdfName: measure.pdfFileName,
    };

    const updated: JudicialMeasure = {
      ...measure,
      nroOficio: newNroOficio.trim() || measure.nroOficio,
      fechaHasta: formatToDDMMYYYY(targetDate),
      diasVigencia: (measure.diasVigencia || 0) + actualAddedDays,
      estadoVigencia: 'Vigente',
      expiredStatus: undefined,
      archivedAt: undefined,
      archivedBy: undefined,
      extensionHistory: [newRecord, ...(measure.extensionHistory || [])],
      lastUpdated: now.toISOString(),
      updatedBy: currentUser.name,
    };

    setIsSaving(true);
    try {
      await onConfirmRenew(updated);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const history = measure.extensionHistory || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-indigo-600 to-blue-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CalendarPlus className="w-5 h-5" />
            <div>
              <h3 className="text-sm font-bold">Prorrogar / Renovar Medida</h3>
              <p className="text-[11px] text-indigo-100">
                Oficio N° {measure.nroOficio} • {measure.victima}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Vencimiento actual:</span>
            <span className="font-bold text-slate-900 dark:text-slate-100">{measure.fechaHasta || 'Sin fecha'}</span>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
              Extensión rápida:
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[30, 60, 90].map((d) => (
                <button
                  type="button"
                  key={d}
                  onClick={() => applyPreset(d)}
                  className={`py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    addedDays === d
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                  }`}
                >
                  +{d} días
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                Nueva fecha límite *
              </label>
              <input
                type="date"
                required
                value={customDate}
                onChange={(e) => {
                  setCustomDate(e.target.value);
                  setAddedDays(0);
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                N° Oficio prórroga (opcional)
              </label>
              <input
                type="text"
                value={newNroOficio}
                onChange={(e) => setNewNroOficio(e.target.value)}
                placeholder="Mismo oficio si no cambia"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1">
              Nota / Juzgado que ordena (opcional)
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ej: Prórroga dispuesta por Jdo. Familia por 60 días..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 resize-none"
            />
          </div>

          {history.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <History className="w-3.5 h-3.5" />
                Historial de prórrogas ({history.length})
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="text-[11px] p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-700 dark:text-slate-200">
                      <span>+{h.addedDays}d ({h.previousFechaHasta || 'S/F'} → {h.newFechaHasta})</span>
                      <span className="text-[10px] text-slate-400">{new Date(h.extendedAt).toLocaleDateString('es-AR')}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      Por {h.extendedBy}{h.note ? ` • ${h.note}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Confirmar prórroga
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ControlLogModalProps {
  measure: JudicialMeasure | null;
  currentUser: UserProfile;
  onClose: () => void;
  onSaveControl: (updated: JudicialMeasure) => Promise<void> | void;
}

const CONTROL_STATUS_OPTIONS: MeasureControlStatus[] = [
  'Sin novedad',
  'Se entrevistó víctima',
  'No se encontró',
  'Incumplimiento',
];

export const ControlLogModal: React.FC<ControlLogModalProps> = ({
  measure,
  currentUser,
  onClose,
  onSaveControl,
}) => {
  const [status, setStatus] = useState<MeasureControlStatus>('Sin novedad');
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!measure) return;
    setStatus('Sin novedad');
    setNote('');
  }, [measure]);

  useEffect(() => {
    if (!measure) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [measure, isSaving, onClose]);

  if (!measure) return null;

  const logs = measure.controlLogs || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entry: MeasureControlLog = {
      id: `ctrl-${Date.now()}`,
      timestamp: new Date().toISOString(),
      officerName: currentUser.name,
      officerBadge: currentUser.badgeNumber,
      status,
      note: note.trim() || undefined,
    };
    const updated: JudicialMeasure = {
      ...measure,
      controlLogs: [entry, ...logs],
      lastUpdated: new Date().toISOString(),
      updatedBy: currentUser.name,
    };
    setIsSaving(true);
    try {
      await onSaveControl(updated);
      setNote('');
      setStatus('Sin novedad');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="w-5 h-5" />
            <div>
              <h3 className="text-sm font-bold">Controles de Consigna / Recorrida</h3>
              <p className="text-[11px] text-emerald-100">
                Oficio N° {measure.nroOficio} • {measure.victima}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1.5">
                Resultado del control:
              </label>
              <div className="grid grid-cols-2 gap-2">
                {CONTROL_STATUS_OPTIONS.map((opt) => (
                  <button
                    type="button"
                    key={opt}
                    onClick={() => setStatus(opt)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all text-left flex items-center gap-1.5 cursor-pointer ${
                      status === opt
                        ? opt === 'Incumplimiento'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {opt === 'Incumplimiento' ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{opt}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block mb-1">
                Observación / Móvil (opcional)
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej: Móvil 125, recorrida por domicilio, sin novedad..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 resize-none"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <UserCheck className="w-3.5 h-3.5" />
                {currentUser.name}
              </span>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
                Registrar control
              </button>
            </div>
          </form>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Historial de controles ({logs.length})
            </div>
            {logs.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Todavía no hay controles registrados para esta medida.</p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className={`p-2.5 rounded-xl border text-xs ${
                      l.status === 'Incumplimiento'
                        ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span className={l.status === 'Incumplimiento' ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}>
                        {l.status}
                      </span>
                      <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        {new Date(l.timestamp).toLocaleString('es-AR')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      {l.officerName}{l.officerBadge ? ` (Leg. ${l.officerBadge})` : ''}
                      {l.note ? ` — ${l.note}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
