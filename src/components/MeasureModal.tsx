import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  PlusCircle,
  Save,
  Shield,
  Calendar,
  Building2,
  FileCheck,
  User,
  UserX,
  AlertCircle,
  AlertTriangle,
  UploadCloud,
  FileText,
  Trash2,
  Server,
  Eye,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Clock,
  CalendarDays,
  CalendarCheck,
  Calculator,
  Sparkles,
  MessageCircle,
  MapPin,
  ExternalLink,
  Compass,
  Camera,
  Image as ImageIcon,
} from 'lucide-react';
import { JudicialMeasure, DriveConnectionState, UserProfile } from '../types';
import { WhatsAppShareModal } from './WhatsAppShareModal';
import { EditVictimLocationModal } from './EditVictimLocationModal';
import { formatBytes } from '../utils/formatters';
import { imagesToPdfFile } from '../utils/imagesToPdf';
import {
  parseDateFlexible,
  formatToDDMMYYYY,
  formatToInputDate,
  addDays,
  calculateDaysDiff,
  formatFriendlySpanishDate,
} from '../utils/dateCalculations';
import {
  geocodeVictoriaAddress,
  parseCoordsOrGoogleMapsLink,
  isValidGpsCoordinate,
  getGoogleMapsPlaceUrl,
  reverseGeocodeOnline,
} from '../utils/geoUtils';

interface MeasureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    measure: JudicialMeasure,
    attachedFile?: File | null,
    folderName?: string,
    removeExistingPdf?: boolean
  ) => Promise<void> | void;
  initialMeasure?: JudicialMeasure | null;
  mode: 'create' | 'edit';
  driveState?: DriveConnectionState;
  onViewExistingPdf?: (measure: JudicialMeasure) => void;
  currentUser?: UserProfile;
  existingMeasures?: JudicialMeasure[];
}

const MEASURE_TYPES = [
  'Prohibición de acercamiento',
  'Exclusión',
  'Prohibición malos tratos',
  'Prohibición de acercamiento y malos tratos',
  'Prohibición de acercamiento al domicilio y lugares de concurrencia',
  'Exclusión del hogar y prohibición de acercamiento',
  'Otra medida judicial',
];

const COURTS = [
  'JDO FLIA',
  'JDO. GARANTIAS',
  'JDO. GTIAS. VICTORIA',
  'JUZGADO DE PAZ',
  'JDO FLIA NOGOYA',
  'JDO. N°3',
];

export const MeasureModal: React.FC<MeasureModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialMeasure,
  mode,
  driveState,
  onViewExistingPdf,
  currentUser,
  existingMeasures = [],
}) => {
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const [formData, setFormData] = useState<Partial<JudicialMeasure>>({
    victima: '',
    victimario: '',
    tipoMedida: 'Prohibición de acercamiento',
    nroOficio: '',
    provenienteDe: 'JDO FLIA',
    fechaDesde: '',
    fechaHasta: '',
    medidaReciproca: 'No',
    observaciones: '',
  });

  const [isDuracionCausa, setIsDuracionCausa] = useState(false);
  const [daysCount, setDaysCount] = useState<number | ''>(90);
  const [showManualDateOverride, setShowManualDateOverride] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // PDF Upload states (Server-side storage)
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [removeExistingPdf, setRemoveExistingPdf] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isConvertingPhotos, setIsConvertingPhotos] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const normalizeText = (s?: string) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  const duplicateMatches = useMemo(() => {
    const qVic = normalizeText(formData.victima);
    const qAg = normalizeText(formData.victimario);
    const qOf = normalizeText(formData.nroOficio);
    if (qVic.length < 4 && qAg.length < 4 && qOf.length < 3) return [];

    return existingMeasures
      .filter((m) => {
        if (mode === 'edit' && initialMeasure?.id && m.id === initialMeasure.id) return false;
        const mVic = normalizeText(m.victima);
        const mAg = normalizeText(m.victimario);
        const mOf = normalizeText(m.nroOficio);
        const oficioHit = qOf.length >= 3 && mOf === qOf;
        const bothPeopleHit = qVic.length >= 4 && qAg.length >= 4 && mVic.includes(qVic) && mAg.includes(qAg);
        const victimExact = qVic.length >= 6 && mVic === qVic;
        return oficioHit || bothPeopleHit || victimExact;
      })
      .slice(0, 4);
  }, [existingMeasures, formData.victima, formData.victimario, formData.nroOficio, mode, initialMeasure?.id]);

  const reusableLocationMatch = useMemo(() => {
    if (formData.domicilioVictima && isValidGpsCoordinate(formData.latVictima, formData.lngVictima)) {
      return null;
    }
    return duplicateMatches.find(
      (m) => Boolean(m.domicilioVictima) || isValidGpsCoordinate(m.latVictima, m.lngVictima)
    ) || null;
  }, [duplicateMatches, formData.domicilioVictima, formData.latVictima, formData.lngVictima]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showWhatsApp && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, showWhatsApp, isSaving]);

  // Google Maps / Location picker states
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [googlePasteInput, setGooglePasteInput] = useState('');
  const [locationNotice, setLocationNotice] = useState<string | null>(null);

  const handleApplyGoogleMapsInForm = () => {
    if (!googlePasteInput.trim()) return;
    const parsed = parseCoordsOrGoogleMapsLink(googlePasteInput);
    if (parsed) {
      setFormData((prev) => ({
        ...prev,
        latVictima: parsed.lat,
        lngVictima: parsed.lng,
      }));
      setLocationNotice('¡Punto de Google Maps fijado correctamente!');
      reverseGeocodeOnline(parsed.lat, parsed.lng).then((street) => {
        if (street) {
          setFormData((prev) => ({
            ...prev,
            domicilioVictima: street,
          }));
        }
      });
      setGooglePasteInput('');
      setTimeout(() => setLocationNotice(null), 4000);
    } else {
      setLocationNotice('No se reconocieron coordenadas en el enlace o texto.');
      setTimeout(() => setLocationNotice(null), 3000);
    }
  };

  useEffect(() => {
    if (initialMeasure && mode === 'edit') {
      const cleanCity = initialMeasure.ciudadVictima?.trim() || 'Victoria';
      setFormData({
        ...initialMeasure,
        ciudadVictima: cleanCity,
        radioExclusionMetros: initialMeasure.radioExclusionMetros || 200,
        domicilioVictima: initialMeasure.domicilioVictima || '',
        domicilioVictimario: initialMeasure.domicilioVictimario || '',
      });
      const isCausa =
        initialMeasure.fechaHasta?.toUpperCase().includes('DURACION') ||
        initialMeasure.fechaHasta?.toUpperCase().includes('FINALIZAR') ||
        false;
      setIsDuracionCausa(isCausa);

      if (!isCausa) {
        if (typeof initialMeasure.diasVigencia === 'number' && initialMeasure.diasVigencia > 0) {
          setDaysCount(initialMeasure.diasVigencia);
        } else {
          const s = parseDateFlexible(initialMeasure.fechaDesde);
          const e = parseDateFlexible(initialMeasure.fechaHasta);
          if (s && e) {
            const diff = calculateDaysDiff(s, e);
            setDaysCount(diff >= 0 ? diff : 90);
          } else {
            setDaysCount(90);
          }
        }
      } else {
        setDaysCount(90);
      }

      setAttachedFile(null);
      setRemoveExistingPdf(false);
      setShowManualDateOverride(false);
    } else {
      const now = new Date();
      const todayStr = formatToDDMMYYYY(now);
      const in90Days = addDays(now, 90);
      const expiryStr = formatToDDMMYYYY(in90Days);
      const pad = (n: number) => n.toString().padStart(2, '0');
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

      setDaysCount(90);
      setFormData({
        id: `med-${Date.now()}`,
        timestamp: `${todayStr} ${timeStr}`,
        victima: '',
        victimario: '',
        tipoMedida: 'Prohibición de acercamiento',
        nroOficio: '',
        provenienteDe: 'JDO FLIA',
        fechaDesde: todayStr,
        fechaHasta: expiryStr,
        diasVigencia: 90,
        medidaReciproca: 'No',
        observaciones: '',
        domicilioVictima: '',
        ciudadVictima: 'Victoria',
        radioExclusionMetros: 200,
        domicilioVictimario: '',
      });
      setIsDuracionCausa(false);
      setAttachedFile(null);
      setRemoveExistingPdf(false);
      setShowManualDateOverride(false);
    }
    setErrors({});
    setIsSaving(false);
  }, [initialMeasure, mode, isOpen]);

  // Handler when user updates days count
  const handleDaysChange = (val: number | '') => {
    setDaysCount(val);
    if (val === '' || isDuracionCausa) return;
    const days = Number(val);
    if (days >= 0) {
      const startDate = parseDateFlexible(formData.fechaDesde) || new Date();
      const calculatedEnd = addDays(startDate, days);
      const calculatedEndStr = formatToDDMMYYYY(calculatedEnd);
      setFormData((prev) => ({
        ...prev,
        fechaHasta: calculatedEndStr,
        diasVigencia: days,
      }));
    }
  };

  // Handler when user updates start date (A partir de cuándo)
  const handleFechaDesdeChange = (newDateStr: string) => {
    const parsedStart = parseDateFlexible(newDateStr);
    if (parsedStart && daysCount !== '' && Number(daysCount) >= 0 && !isDuracionCausa) {
      const calculatedEnd = addDays(parsedStart, Number(daysCount));
      const calculatedEndStr = formatToDDMMYYYY(calculatedEnd);
      setFormData((prev) => ({
        ...prev,
        fechaDesde: newDateStr,
        fechaHasta: calculatedEndStr,
        diasVigencia: Number(daysCount),
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        fechaDesde: newDateStr,
      }));
    }
  };

  // Handler for native datepicker selection on start date
  const handleNativeStartDateSelect = (isoDateStr: string) => {
    const d = parseDateFlexible(isoDateStr);
    if (d) {
      handleFechaDesdeChange(formatToDDMMYYYY(d));
    }
  };

  // Quick preset actions for start date
  const handleQuickStartSelect = (type: 'today' | 'yesterday') => {
    const d = type === 'today' ? new Date() : addDays(new Date(), -1);
    handleFechaDesdeChange(formatToDDMMYYYY(d));
  };

  // Handler when user directly alters end date
  const handleFechaHastaChange = (newDateStr: string) => {
    setIsDuracionCausa(false);
    const parsedStart = parseDateFlexible(formData.fechaDesde);
    const parsedEnd = parseDateFlexible(newDateStr);
    if (parsedStart && parsedEnd) {
      const diff = calculateDaysDiff(parsedStart, parsedEnd);
      if (diff >= 0) {
        setDaysCount(diff);
        setFormData((prev) => ({
          ...prev,
          fechaHasta: newDateStr,
          diasVigencia: diff,
        }));
        return;
      }
    }
    setFormData((prev) => ({
      ...prev,
      fechaHasta: newDateStr,
    }));
  };

  // Toggle Duracion de la Causa
  const handleToggleDuracionCausa = (checked: boolean) => {
    setIsDuracionCausa(checked);
    if (checked) {
      setFormData((prev) => ({
        ...prev,
        fechaHasta: 'DURACION DE LA CAUSA',
        diasVigencia: undefined,
      }));
    } else {
      const days = typeof daysCount === 'number' && daysCount > 0 ? daysCount : 90;
      setDaysCount(days);
      const start = parseDateFlexible(formData.fechaDesde) || new Date();
      const end = addDays(start, days);
      setFormData((prev) => ({
        ...prev,
        fechaHasta: formatToDDMMYYYY(end),
        diasVigencia: days,
      }));
    }
  };

  // Computed properties for date pickers and preview
  const startDateForPicker = React.useMemo(() => {
    const d = parseDateFlexible(formData.fechaDesde);
    return d ? formatToInputDate(d) : '';
  }, [formData.fechaDesde]);

  const endDateForPicker = React.useMemo(() => {
    if (isDuracionCausa) return '';
    const d = parseDateFlexible(formData.fechaHasta);
    return d ? formatToInputDate(d) : '';
  }, [formData.fechaHasta, isDuracionCausa]);

  const calculatedEndPreview = React.useMemo(() => {
    if (isDuracionCausa) return null;
    const startDate = parseDateFlexible(formData.fechaDesde);
    const endDate = parseDateFlexible(formData.fechaHasta);
    if (!startDate || !endDate) return null;
    const diff = calculateDaysDiff(startDate, endDate);
    return {
      friendlyText: formatFriendlySpanishDate(endDate),
      daysText: `${diff} ${diff === 1 ? 'día corrido' : 'días corridos'}`,
      diff,
    };
  }, [formData.fechaDesde, formData.fechaHasta, isDuracionCausa]);

  if (!isOpen) return null;

  const handleFileSelect = async (file: File) => {
    const MAX_PDF_SIZE = 50 * 1024 * 1024;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrors((prev) => ({ ...prev, file: 'Solo se admiten documentos en formato PDF (.pdf)' }));
      return;
    }
    if (file.size <= 0) {
      setErrors((prev) => ({ ...prev, file: 'El archivo PDF seleccionado está vacío (0 bytes).' }));
      return;
    }
    if (file.size > MAX_PDF_SIZE) {
      setErrors((prev) => ({ ...prev, file: 'El archivo PDF supera el límite máximo permitido de 50 MB.' }));
      return;
    }
    try {
      const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      const isPdf = header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46;
      if (!isPdf) {
        setErrors((prev) => ({ ...prev, file: 'El archivo no tiene una estructura PDF válida (falta cabecera %PDF).' }));
        return;
      }
    } catch {
      // Allow server-side validation if slice/arrayBuffer fails in legacy WebView
    }
    setErrors((prev) => {
      const updated = { ...prev };
      delete updated.file;
      return updated;
    });
    setAttachedFile(file);
    setRemoveExistingPdf(false);
  };

  const handlePhotosSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const images = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) {
      setErrors((prev) => ({ ...prev, file: 'Seleccioná imágenes válidas (JPG, PNG, WebP).' }));
      return;
    }
    setIsConvertingPhotos(true);
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.file;
      return copy;
    });
    try {
      const base = `oficio_${formData.nroOficio || 'foto'}`;
      const pdfFile = await imagesToPdfFile(images, base);
      await handleFileSelect(pdfFile);
    } catch (err: any) {
      setErrors((prev) => ({ ...prev, file: err?.message || 'Error al convertir las fotos a PDF.' }));
    } finally {
      setIsConvertingPhotos(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!formData.victima?.trim()) {
      errs.victima = 'El nombre y apellido de la víctima es obligatorio';
    }
    if (!formData.victimario?.trim()) {
      errs.victimario = 'El nombre y apellido del denunciado/victimario es obligatorio';
    }
    if (!formData.tipoMedida?.trim()) {
      errs.tipoMedida = 'Debe indicar el tipo de medida';
    }
    if (!formData.nroOficio?.trim()) {
      errs.nroOficio = 'Indique el N° de Oficio o Expediente';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate() || isSaving) return;

    setIsSaving(true);
    try {
      const cityToSave = formData.ciudadVictima?.trim() || 'Victoria';
      const addressToSave = formData.domicilioVictima?.trim();

      // Prioritize explicit GPS coordinates selected on Google Maps / map picker by the user
      // NO CARGAR UBICACIÓN AUTOMÁTICAMENTE: solo si el usuario fijó el punto o coordenadas
      const hasExplicitCoords =
        typeof formData.latVictima === 'number' &&
        typeof formData.lngVictima === 'number' &&
        isValidGpsCoordinate(formData.latVictima, formData.lngVictima);

      const finalLat = hasExplicitCoords ? formData.latVictima : undefined;
      const finalLng = hasExplicitCoords ? formData.lngVictima : undefined;

      const measureToSave: JudicialMeasure = {
        ...(initialMeasure || {}),
        ...formData,
        id: formData.id || `med-${Date.now()}`,
        timestamp: formData.timestamp || initialMeasure?.timestamp || new Date().toLocaleString(),
        victima: formData.victima?.trim().toUpperCase() || '',
        victimario: formData.victimario?.trim().toUpperCase() || '',
        tipoMedida: formData.tipoMedida || 'Prohibición de acercamiento',
        nroOficio: formData.nroOficio?.trim().toUpperCase() || 'S/N',
        provenienteDe: formData.provenienteDe || 'JDO FLIA',
        fechaDesde: formData.fechaDesde?.trim() || '',
        fechaHasta: isDuracionCausa ? 'DURACION DE LA CAUSA' : (formData.fechaHasta?.trim() || ''),
        diasVigencia: isDuracionCausa ? undefined : (typeof daysCount === 'number' && daysCount >= 0 ? daysCount : undefined),
        medidaReciproca: formData.medidaReciproca === 'Si' ? 'Si' : 'No',
        observaciones: formData.observaciones?.trim(),
        domicilioVictima: addressToSave,
        ciudadVictima: cityToSave,
        radioExclusionMetros: Number(formData.radioExclusionMetros) || 200,
        domicilioVictimario: formData.domicilioVictimario?.trim(),
        latVictima: finalLat,
        lngVictima: finalLng,
        // PRESERVAR EXPLÍCITAMENTE TODOS LOS ARCHIVOS PDF SUBIDOS
        hasCustomPdf: initialMeasure?.hasCustomPdf ?? formData.hasCustomPdf,
        pdfBlobUrl: initialMeasure?.pdfBlobUrl ?? formData.pdfBlobUrl,
        serverPdfUrl: initialMeasure?.serverPdfUrl ?? formData.serverPdfUrl,
        pdfBase64: initialMeasure?.pdfBase64 ?? formData.pdfBase64,
        pdfFileName: initialMeasure?.pdfFileName ?? formData.pdfFileName,
        pdfFileSize: initialMeasure?.pdfFileSize ?? formData.pdfFileSize,
        uploadedAt: initialMeasure?.uploadedAt ?? formData.uploadedAt,
        driveFileId: initialMeasure?.driveFileId ?? formData.driveFileId,
        driveFolder: initialMeasure?.driveFolder ?? formData.driveFolder,
        driveWebViewLink: initialMeasure?.driveWebViewLink ?? formData.driveWebViewLink,
        isOfficialRegistry: true,
        lastUpdated: new Date().toLocaleString(),
      };

      await onSave(measureToSave, attachedFile, undefined, removeExistingPdf);
      onClose();
    } catch (err: any) {
      console.error('Error al guardar medida judicial:', err);
      setErrors((prev) => ({ ...prev, form: err.message || 'Error al guardar los datos' }));
    } finally {
      setIsSaving(false);
    }
  };

  const hasExistingCustomPdf = Boolean(initialMeasure?.hasCustomPdf && !removeExistingPdf);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div 
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold">
                {mode === 'create' ? 'Cargar Nueva Medida Judicial' : 'Actualizar Datos de la Medida'}
              </h2>
              <p className="text-xs text-slate-400">
                {mode === 'create' 
                  ? 'Registra una nueva medida cautelar y guarda su oficio PDF en el servidor'
                  : 'Modifica los datos del oficio y actualiza o adjunta el documento PDF en el servidor'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSaving}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 flex-1">
          {errors.form && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errors.form}</span>
            </div>
          )}

          {/* Víctima & Denunciado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Apellido y Nombre de la Víctima *
              </label>
              <input
                type="text"
                value={formData.victima || ''}
                onChange={(e) => setFormData({ ...formData, victima: e.target.value })}
                placeholder="Ej. GARCIA MARIA VALERIA"
                className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.victima ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                }`}
              />
              {errors.victima && (
                <p className="text-[11px] text-red-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {errors.victima}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <UserX className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                Apellido y Nombres del Denunciado / Victimario *
              </label>
              <input
                type="text"
                value={formData.victimario || ''}
                onChange={(e) => setFormData({ ...formData, victimario: e.target.value })}
                placeholder="Ej. LOPEZ CARLOS ALBERTO"
                className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.victimario ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                }`}
              />
              {errors.victimario && (
                <p className="text-[11px] text-red-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {errors.victimario}
                </p>
              )}
            </div>
          </div>

          {/* Tipo de Medida & Medida Recíproca */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Tipo de Medida Judicial *
              </label>
              <select
                value={formData.tipoMedida || 'Prohibición de acercamiento'}
                onChange={(e) => setFormData({ ...formData, tipoMedida: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {MEASURE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                ¿Medida Recíproca?
              </label>
              <div className="flex items-center gap-4 mt-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="radio"
                    name="reciproca"
                    value="No"
                    checked={formData.medidaReciproca !== 'Si'}
                    onChange={() => setFormData({ ...formData, medidaReciproca: 'No' })}
                    className="text-blue-600 focus:ring-blue-500"
                  />
                  <span>No</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="radio"
                    name="reciproca"
                    value="Si"
                    checked={formData.medidaReciproca === 'Si'}
                    onChange={() => setFormData({ ...formData, medidaReciproca: 'Si' })}
                    className="text-blue-600 focus:ring-blue-500"
                  />
                  <span className="font-semibold text-purple-600 dark:text-purple-400">Sí (Recíproca)</span>
                </label>
              </div>
            </div>
          </div>

          {/* N° Oficio & Proveniente De */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <FileCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                N° de Oficio / Causa *
              </label>
              <input
                type="text"
                value={formData.nroOficio || ''}
                onChange={(e) => setFormData({ ...formData, nroOficio: e.target.value })}
                placeholder="Ej. 1422 o EXPTE-2024-89"
                className={`w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  errors.nroOficio ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                }`}
              />
              {errors.nroOficio && (
                <p className="text-[11px] text-red-500 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {errors.nroOficio}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Juzgado / Organismo Proveniente
              </label>
              <input
                type="text"
                list="courts-list"
                value={formData.provenienteDe || ''}
                onChange={(e) => setFormData({ ...formData, provenienteDe: e.target.value })}
                placeholder="Ej. JDO FLIA, JUZGADO DE PAZ..."
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <datalist id="courts-list">
                {COURTS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Duplicate detection & GPS reuse banner */}
          {duplicateMatches.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/70 rounded-xl space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-amber-900 dark:text-amber-200 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {duplicateMatches.length === 1
                      ? 'Posible antecedente o medida similar encontrada'
                      : `${duplicateMatches.length} medidas similares encontradas`}
                  </span>
                </div>
                {reusableLocationMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({
                        ...prev,
                        domicilioVictima: prev.domicilioVictima || reusableLocationMatch.domicilioVictima,
                        ciudadVictima: reusableLocationMatch.ciudadVictima || prev.ciudadVictima || 'Victoria',
                        latVictima: isValidGpsCoordinate(reusableLocationMatch.latVictima, reusableLocationMatch.lngVictima)
                          ? reusableLocationMatch.latVictima
                          : prev.latVictima,
                        lngVictima: isValidGpsCoordinate(reusableLocationMatch.latVictima, reusableLocationMatch.lngVictima)
                          ? reusableLocationMatch.lngVictima
                          : prev.lngVictima,
                        radioExclusionMetros: prev.radioExclusionMetros || reusableLocationMatch.radioExclusionMetros,
                      }));
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                  >
                    <MapPin className="w-3 h-3" />
                    Reutilizar domicilio y GPS
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {duplicateMatches.map((m) => (
                  <div
                    key={m.id}
                    className="text-[11px] text-amber-800 dark:text-amber-300 bg-white/70 dark:bg-slate-900/50 rounded-lg px-2.5 py-1.5 border border-amber-200/80 dark:border-amber-900/50 flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-semibold">
                      Of. {m.nroOficio} — {m.victima} c/ {m.victimario}
                    </span>
                    <span className="text-[10px] opacity-90">
                      {m.tipoMedida} • {m.fechaDesde || 'S/F'} → {m.fechaHasta || 'S/F'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* SECTION: DOMICILIO DE LA VÍCTIMA & PERÍMETRO POLICIAL */}
          {/* ========================================================================= */}
          <div className="p-4 bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/60">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-rose-600/10 border border-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    Ubicación Protegida de la Víctima (Geolocalización & Navegación GPS)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ubicá a la víctima en Google Maps para que el móvil policial llegue a la puerta exacta.
                  </p>
                </div>
              </div>

              {/* Botón para abrir el selector interactivo en Google Maps */}
              <button
                type="button"
                onClick={() => setIsLocationModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer self-start sm:self-auto"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>🗺️ Abrir Selector en Google Maps / Satélite</span>
              </button>
            </div>

            {/* GPS coordinates status and quick Google Maps paste strip */}
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Coordenadas GPS:</span>
                  {typeof formData.latVictima === 'number' && typeof formData.lngVictima === 'number' ? (
                    <span className="px-2 py-0.5 rounded font-mono font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      {formData.latVictima.toFixed(5)}, {formData.lngVictima.toFixed(5)}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[11px]">
                      ⚠️ Sin coordenadas GPS fijadas (Marcar en mapa o pegar enlace)
                    </span>
                  )}
                </div>

                {typeof formData.latVictima === 'number' && typeof formData.lngVictima === 'number' && (
                  <a
                    href={getGoogleMapsPlaceUrl(formData.latVictima, formData.lngVictima)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 text-[11px] font-semibold"
                  >
                    <span>Ver punto en Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {/* Input rápido para pegar link de Google Maps o coordenadas */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Pegar enlace o coordenadas Google Maps:
                </span>
                <div className="flex items-center gap-1 flex-1">
                  <input
                    type="text"
                    value={googlePasteInput}
                    onChange={(e) => setGooglePasteInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleApplyGoogleMapsInForm())}
                    placeholder="Ej. -32.6184, -60.1558 o enlace maps.google.com"
                    className="flex-1 px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleApplyGoogleMapsInForm}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-xs cursor-pointer transition-colors"
                  >
                    Aplicar
                  </button>
                </div>
                {locationNotice && (
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    {locationNotice}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Domicilio Protegido de la Víctima:
                </label>
                <input
                  type="text"
                  value={formData.domicilioVictima || ''}
                  onChange={(e) => setFormData({ ...formData, domicilioVictima: e.target.value })}
                  placeholder="Ej. San Martín 450, Bv. Eva Perón o B° Quinto Cuartel"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Ciudad / Localidad:
                  </label>
                  {(formData.ciudadVictima || 'Victoria') !== 'Victoria' && (
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, ciudadVictima: 'Victoria' })}
                      className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                    >
                      Restablecer Victoria
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={formData.ciudadVictima ?? ''}
                  onChange={(e) => setFormData({ ...formData, ciudadVictima: e.target.value })}
                  placeholder="Victoria"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {/* Localidades del Departamento Victoria */}
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {['Victoria', 'Rincón del Doll', 'Molino Doll', 'Antelo', 'Laguna del Pescado'].map((locName) => {
                    const isSelected = (formData.ciudadVictima || 'Victoria').toLowerCase() === locName.toLowerCase();
                    return (
                      <button
                        key={locName}
                        type="button"
                        onClick={() => setFormData({ ...formData, ciudadVictima: locName })}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white font-bold'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600'
                        }`}
                      >
                        {locName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Radio de Exclusión (Perímetro):
                </label>
                <select
                  value={formData.radioExclusionMetros || 200}
                  onChange={(e) => setFormData({ ...formData, radioExclusionMetros: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value={100}>100 metros</option>
                  <option value={200}>200 metros (Estándar)</option>
                  <option value={300}>300 metros</option>
                  <option value={500}>500 metros</option>
                  <option value={1000}>1000 metros (1 km)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Domicilio del Denunciado (Opcional):
                </label>
                <input
                  type="text"
                  value={formData.domicilioVictimario || ''}
                  onChange={(e) => setFormData({ ...formData, domicilioVictimario: e.target.value })}
                  placeholder="Ej. Residencia particular o laboral del denunciado"
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {/* ========================================================================= */}
          {/* SECTION: VIGENCIA Y CÁLCULO AUTOMÁTICO DE PLAZO */}
          {/* ========================================================================= */}
          <div className="p-4 bg-slate-50/80 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-4">
            
            {/* Header with Title & Duracion de la Causa option */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/60">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-600/10 border border-blue-500/20 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <CalendarDays className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>Vigencia y Plazo de la Medida</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1">
                      <Calculator className="w-2.5 h-2.5" />
                      Cálculo Automático
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Definí fecha de inicio y cantidad de días para calcular automáticamente el vencimiento.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 font-medium px-2.5 py-1.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer shadow-2xs hover:border-blue-300 dark:hover:border-blue-700 transition-colors">
                <input
                  type="checkbox"
                  checked={isDuracionCausa}
                  onChange={(e) => handleToggleDuracionCausa(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                />
                <span className={isDuracionCausa ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>
                  Duración de la causa (sin plazo en días)
                </span>
              </label>
            </div>

            {isDuracionCausa ? (
              /* MODO DURACIÓN DE LA CAUSA */
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      A partir de cuándo (Fecha de Inicio / Notificación):
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={formData.fechaDesde || ''}
                        onChange={(e) => handleFechaDesdeChange(e.target.value)}
                        placeholder="DD/MM/AAAA"
                        className="w-full pl-3 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <input
                        type="date"
                        value={startDateForPicker}
                        onChange={(e) => handleNativeStartDateSelect(e.target.value)}
                        className="absolute right-2 opacity-60 hover:opacity-100 cursor-pointer w-5 h-5"
                        title="Seleccionar en calendario"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <button
                        type="button"
                        onClick={() => handleQuickStartSelect('today')}
                        className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors cursor-pointer"
                      >
                        Hoy
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickStartSelect('yesterday')}
                        className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors cursor-pointer"
                      >
                        Ayer
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Fecha de Finalización:
                    </label>
                    <div className="px-3.5 py-2 bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 rounded-xl text-xs text-blue-800 dark:text-blue-300 font-bold flex items-center gap-2">
                      <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>DURACION DE LA CAUSA</span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1.5">
                      La medida rige de forma continua mientras dure el trámite del expediente judicial.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* MODO CÁLCULO AUTOMÁTICO POR DÍAS */
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Campo 1: A partir de cuándo (Fecha de Inicio) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        A partir de cuándo (Fecha de inicio):
                      </span>
                      <span className="text-[10px] text-slate-400 font-normal">DD/MM/AAAA</span>
                    </label>
                    
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={formData.fechaDesde || ''}
                        onChange={(e) => handleFechaDesdeChange(e.target.value)}
                        placeholder="DD/MM/AAAA"
                        className="w-full pl-3 pr-8 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                      />
                      <input
                        type="date"
                        value={startDateForPicker}
                        onChange={(e) => handleNativeStartDateSelect(e.target.value)}
                        className="absolute right-2 opacity-60 hover:opacity-100 cursor-pointer w-5 h-5"
                        title="Seleccionar en calendario"
                      />
                    </div>

                    {/* Botones de selección rápida */}
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] text-slate-400">Atajo:</span>
                      <button
                        type="button"
                        onClick={() => handleQuickStartSelect('today')}
                        className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-blue-100 hover:text-blue-700 dark:hover:bg-blue-900/40 dark:hover:text-blue-300 transition-colors cursor-pointer"
                      >
                        Hoy ({formatToDDMMYYYY(new Date())})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickStartSelect('yesterday')}
                        className="px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors cursor-pointer"
                      >
                        Ayer
                      </button>
                    </div>
                  </div>

                  {/* Campo 2: Cantidad de Días */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        Cantidad de días de vigencia:
                      </span>
                      <span className="text-[10px] text-slate-400 font-normal">Plazo en días</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          min="1"
                          max="3650"
                          value={daysCount}
                          onChange={(e) => handleDaysChange(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                          placeholder="Ej. 90"
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-blue-600 dark:text-blue-400 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                        />
                      </div>
                      <span className="text-xs text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                        días corridos
                      </span>
                    </div>

                    {/* Presets de plazos usuales */}
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {[30, 60, 90, 120, 180, 365].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleDaysChange(preset)}
                          className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition-all cursor-pointer ${
                            daysCount === preset
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-600'
                          }`}
                        >
                          {preset}d{preset === 365 ? ' (1 año)' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Tarjeta Destacada: Cálculo Automático de Finalización */}
                <div className="p-3.5 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-blue-500/10 dark:from-emerald-950/40 dark:via-slate-850 dark:to-blue-950/30 rounded-xl border border-emerald-500/30 dark:border-emerald-700/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                        <CalendarCheck className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Fecha de Finalización Calculada:
                          </span>
                          <span className="text-sm font-black font-mono text-emerald-600 dark:text-emerald-400 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-lg border border-emerald-300 dark:border-emerald-800">
                            {formData.fechaHasta || 'Indique fecha y días'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowManualDateOverride(!showManualDateOverride)}
                      className="text-[11px] text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 underline decoration-dotted cursor-pointer transition-colors"
                    >
                      {showManualDateOverride ? 'Ocultar ajuste manual' : '¿Ajustar fecha manualmente?'}
                    </button>
                  </div>

                  {calculatedEndPreview && (
                    <div className="text-xs text-slate-600 dark:text-slate-300 pl-9 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <p>
                        Finaliza el <strong className="text-slate-900 dark:text-white">{calculatedEndPreview.friendlyText}</strong> (plazo de <strong>{calculatedEndPreview.daysText}</strong>).
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        Cálculo automático exacto
                      </span>
                    </div>
                  )}

                  {showManualDateOverride && (
                    <div className="pt-2 mt-2 border-t border-emerald-500/20 dark:border-emerald-800/40 flex items-center gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Modificar manualmente:
                      </span>
                      <div className="relative flex items-center max-w-[160px]">
                        <input
                          type="text"
                          value={formData.fechaHasta || ''}
                          onChange={(e) => handleFechaHastaChange(e.target.value)}
                          placeholder="DD/MM/AAAA"
                          className="w-full pl-2 pr-7 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <input
                          type="date"
                          value={endDateForPicker}
                          onChange={(e) => {
                            const d = parseDateFlexible(e.target.value);
                            if (d) handleFechaHastaChange(formatToDDMMYYYY(d));
                          }}
                          className="absolute right-1 opacity-60 hover:opacity-100 cursor-pointer w-4 h-4"
                          title="Seleccionar en calendario"
                        />
                      </div>
                      <span className="text-[10px] text-slate-400 italic">
                        (Al editar manualmente se recalcula la cantidad de días)
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ========================================================================= */}
          {/* SECTION: CARGAR PDF AL SERVIDOR POLICIAL */}
          {/* ========================================================================= */}
          <div className="p-4 bg-gradient-to-br from-blue-50/70 via-slate-50 to-indigo-50/40 dark:from-slate-800/80 dark:via-slate-850 dark:to-blue-950/30 rounded-2xl border border-blue-200 dark:border-blue-800/60 space-y-3">
            
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <Server className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <span>Cargar Oficio o Resolución en PDF</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                      Servidor Policial
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    El archivo se guardará directamente en el servidor seguro de la Comisaría para su visualización y descarga en las búsquedas.
                  </p>
                </div>
              </div>

              {/* Status badge */}
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                Almacenamiento en Servidor
              </span>
            </div>

            {/* Official Storage Destination in Server */}
            <div className="p-2.5 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-xl space-y-1">
              <div className="flex items-center gap-1.5 text-blue-900 dark:text-blue-200 font-semibold text-[11px]">
                <Server className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Almacenamiento exclusivo en Servidor de la Comisaría:</span>
              </div>
              <p className="text-[10px] text-blue-700/80 dark:text-blue-300/80">
                Los archivos PDF se guardan de forma permanente y confidencial en el disco local del servidor (/uploads/pdfs). No se utilizan carpetas externas ni Google Drive.
              </p>
            </div>

            {/* File input (Hidden, triggered by button or drop) */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,application/pdf"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileSelect(e.target.files[0]);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              type="file"
              ref={cameraInputRef}
              accept="image/*"
              capture="environment"
              onChange={(e) => {
                handlePhotosSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <input
              type="file"
              ref={galleryInputRef}
              accept="image/*"
              multiple
              onChange={(e) => {
                handlePhotosSelected(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />

            {/* Quick Camera / Images -> PDF toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isConvertingPhotos}
                onClick={() => cameraInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isConvertingPhotos ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                <span>Sacar foto al oficio → PDF</span>
              </button>
              <button
                type="button"
                disabled={isConvertingPhotos}
                onClick={() => galleryInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Varias fotos → PDF único</span>
              </button>
              {isConvertingPhotos && (
                <span className="text-[11px] text-blue-700 dark:text-blue-300 font-medium">
                  Generando PDF optimizado...
                </span>
              )}
            </div>

            {/* Existing File Display (if editing and measure already had a custom PDF) */}
            {hasExistingCustomPdf && !attachedFile && (
              <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-xl flex items-center justify-between gap-2 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0 font-bold text-[10px]">
                    PDF
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {initialMeasure?.pdfFileName || `Oficio_${initialMeasure?.nroOficio}.pdf`}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span>Alojado en: <strong>Servidor Policial</strong></span>
                      {initialMeasure?.pdfFileSize && (
                        <span>• {formatBytes(initialMeasure.pdfFileSize)}</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onViewExistingPdf && initialMeasure && (
                    <button
                      type="button"
                      onClick={() => onViewExistingPdf(initialMeasure)}
                      className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 hover:bg-blue-100 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      title="Previsualizar PDF actual"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Ver</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Reemplazar por otro archivo PDF"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reemplazar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoveExistingPdf(true)}
                    className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                    title="Desvincular PDF de esta medida"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* If user marked existing PDF to be removed */}
            {removeExistingPdf && !attachedFile && (
              <div className="p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
                <span>El PDF adjunto se eliminará de este registro al guardar.</span>
                <button
                  type="button"
                  onClick={() => setRemoveExistingPdf(false)}
                  className="text-[11px] font-bold underline cursor-pointer ml-2"
                >
                  Deshacer
                </button>
              </div>
            )}

            {/* Selected New File Display */}
            {attachedFile ? (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800/80 rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {attachedFile.name}
                      </p>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-600 text-white">
                        Listo
                      </span>
                    </div>
                    <p className="text-[10px] text-emerald-800 dark:text-emerald-300">
                      {formatBytes(attachedFile.size)} • Se guardará en el servidor policial
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    Cambiar
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttachedFile(null)}
                    className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    title="Quitar archivo seleccionado"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              /* Dropzone if no new file is selected */
              (!hasExistingCustomPdf || removeExistingPdf) && (
                <div
                  onDrop={handleDrop}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-all ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                      : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 bg-white/70 dark:bg-slate-900/50'
                  }`}
                >
                  <div className="flex flex-col items-center justify-center gap-1.5">
                    <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-950 flex items-center justify-center text-blue-600 dark:text-blue-400">
                      <UploadCloud className="w-4 h-4" />
                    </div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Arrastra el oficio en PDF aquí o <span className="text-blue-600 dark:text-blue-400 underline">haz clic para examinar</span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Archivos PDF escaneados o digitales de hasta 50 MB
                    </p>
                  </div>
                </div>
              )
            )}

            {errors.file && (
              <p className="text-[11px] text-red-500 flex items-center gap-1">
                <AlertCircle className="w-3 h-3" /> {errors.file}
              </p>
            )}
          </div>

          {/* Observaciones */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
              Observaciones Adicionales (Opcional):
            </label>
            <textarea
              value={formData.observaciones || ''}
              onChange={(e) => setFormData({ ...formData, observaciones: e.target.value })}
              rows={2}
              placeholder="Detalles sobre domicilios especificados, intervención policial o medidas cautelares complementarias..."
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="pt-1">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              * Al guardar, los datos se registrarán en la base de datos oficial. Si adjuntaste un PDF, se guardará en el servidor local seguro de la Comisaría y estará disponible para visualización y descarga directa.
            </p>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              {initialMeasure && currentUser && (
                <button
                  type="button"
                  onClick={() => setShowWhatsApp(true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                  title="Enviar datos y oficio por WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Compartir por WhatsApp</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-500/20 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Guardando en el servidor...</span>
                  </>
                ) : mode === 'create' ? (
                  <>
                    <PlusCircle className="w-4 h-4" />
                    <span>Cargar y Registrar Medida</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Guardar Datos y Cargar PDF</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

      </div>

      {/* WhatsApp Share Modal */}
      {initialMeasure && currentUser && (
        <WhatsAppShareModal
          isOpen={showWhatsApp}
          onClose={() => setShowWhatsApp(false)}
          measure={initialMeasure}
          currentUser={currentUser}
        />
      )}

      {/* Selector interactivo de Ubicación en Google Maps */}
      {isLocationModalOpen && (
        <EditVictimLocationModal
          isOpen={isLocationModalOpen}
          onClose={() => setIsLocationModalOpen(false)}
          measure={{
            ...formData,
            id: formData.id || 'temp',
            victima: formData.victima || 'Víctima',
            victimario: formData.victimario || 'Denunciado',
            nroOficio: formData.nroOficio || 'S/N',
            tipoMedida: formData.tipoMedida || 'Medida',
            provenienteDe: formData.provenienteDe || 'JDO FLIA',
            fechaDesde: formData.fechaDesde || '',
            fechaHasta: formData.fechaHasta || '',
            medidaReciproca: 'No',
            timestamp: '',
          }}
          onSaveLocation={({ domicilioVictima, ciudadVictima, latVictima, lngVictima, radioExclusionMetros }) => {
            setFormData((prev) => ({
              ...prev,
              domicilioVictima,
              ciudadVictima,
              latVictima,
              lngVictima,
              radioExclusionMetros,
            }));
            setLocationNotice('¡Ubicación actualizada desde el mapa!');
            setTimeout(() => setLocationNotice(null), 4000);
          }}
        />
      )}
    </div>
  );
};
