import React, { useMemo, useState } from 'react';
import {
  Car,
  Plus,
  Search,
  MessageCircle,
  Copy,
  Check,
  Edit3,
  Trash2,
  UserCheck,
  X,
  Bike,
  Truck,
} from 'lucide-react';
import { IdentifiedPerson, VehicleIdentification } from '../types';

interface VehicleExplorerProps {
  vehicles: VehicleIdentification[];
  identifications: IdentifiedPerson[];
  onSaveVehicle: (vehicle: VehicleIdentification) => void;
  onDeleteVehicle: (id: string) => void;
  canEdit?: boolean;
  canDelete?: boolean;
  isAdmin?: boolean;
  currentUserName?: string;
}

const EMPTY_FORM: Omit<VehicleIdentification, 'id' | 'timestamp'> = {
  tipoVehiculo: 'Auto',
  patente: '',
  marca: '',
  modelo: '',
  color: '',
  estado: 'Normal',
  conductorNombre: '',
  conductorDni: '',
  personId: undefined,
  observaciones: '',
};

const normalizeText = (val: unknown) =>
  String(val ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const VehicleExplorer: React.FC<VehicleExplorerProps> = ({
  vehicles,
  identifications,
  onSaveVehicle,
  onDeleteVehicle,
  canEdit = true,
  canDelete = true,
  isAdmin = false,
  currentUserName,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const findMatchedPerson = (dni: string, nombre: string): IdentifiedPerson | undefined => {
    const cleanDni = dni.replace(/\D/g, '');
    if (cleanDni.length >= 6) {
      const byDni = identifications.find((p) => (p.dni || '').replace(/\D/g, '') === cleanDni);
      if (byDni) return byDni;
    }
    const cleanName = normalizeText(nombre).trim();
    if (cleanName.length >= 4) {
      return identifications.find((p) => normalizeText(p.apellidoNombre) === cleanName);
    }
    return undefined;
  };

  const matchedPerson = useMemo(
    () => findMatchedPerson(form.conductorDni, form.conductorNombre),
    [form.conductorDni, form.conductorNombre, identifications]
  );

  const filteredVehicles = useMemo(() => {
    const terms = normalizeText(searchTerm.trim()).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return vehicles;

    return vehicles.filter((v) => {
      const haystack = normalizeText(
        [
          v.tipoVehiculo,
          v.patente,
          v.marca,
          v.modelo,
          v.color,
          v.estado,
          v.conductorNombre,
          v.conductorDni,
          v.observaciones,
        ]
          .filter(Boolean)
          .join(' ')
      );
      return terms.every((t) => haystack.includes(t));
    });
  }, [vehicles, searchTerm]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setIsModalOpen(true);
  };

  const openEdit = (v: VehicleIdentification) => {
    setEditingId(v.id);
    setForm({
      tipoVehiculo: v.tipoVehiculo,
      patente: v.patente,
      marca: v.marca,
      modelo: v.modelo,
      color: v.color,
      estado: v.estado,
      conductorNombre: v.conductorNombre,
      conductorDni: v.conductorDni,
      personId: v.personId,
      observaciones: v.observaciones || '',
    });
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patente.trim()) return;

    const linked = findMatchedPerson(form.conductorDni, form.conductorNombre);
    const vehicle: VehicleIdentification = {
      id: editingId || `veh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      tipoVehiculo: form.tipoVehiculo,
      patente: form.patente.toUpperCase().replace(/\s+/g, ''),
      marca: form.marca.trim(),
      modelo: form.modelo.trim(),
      color: form.color.trim(),
      estado: form.estado,
      conductorNombre: (form.conductorNombre || linked?.apellidoNombre || '').trim(),
      conductorDni: (form.conductorDni || linked?.dni || '').trim(),
      personId: linked?.id,
      observaciones: form.observaciones?.trim() || '',
      timestamp: new Date().toISOString(),
      createdBy: currentUserName,
    };

    onSaveVehicle(vehicle);
    setIsModalOpen(false);
  };

  const buildShareText = (v: VehicleIdentification) => {
    const lines = [
      `🚓 *IDENTIFICACIÓN DE VEHÍCULO - PER*`,
      `• *Tipo:* ${v.tipoVehiculo}`,
      `• *Dominio / Patente:* ${v.patente}`,
      `• *Marca / Modelo:* ${[v.marca, v.modelo].filter(Boolean).join(' ') || 'N/D'}`,
      `• *Color:* ${v.color || 'N/D'}`,
      `• *Estado:* ${v.estado}`,
      `• *Conductor:* ${v.conductorNombre || 'N/D'}`,
      `• *DNI:* ${v.conductorDni || 'N/D'}`,
    ];
    if (v.observaciones) lines.push(`• *Observaciones:* ${v.observaciones}`);
    return lines.join('\n');
  };

  const handleCopy = async (v: VehicleIdentification) => {
    try {
      await navigator.clipboard.writeText(buildShareText(v));
      setCopiedId(v.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleWhatsApp = (v: VehicleIdentification) => {
    const url = `https://wa.me/?text=${encodeURIComponent(buildShareText(v))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const getEstadoBadge = (estado: VehicleIdentification['estado']) => {
    switch (estado) {
      case 'Normal':
        return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
      case 'Pedido de Secuestro':
        return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
      case 'Retenido / Secuestrado':
        return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
      default:
        return 'bg-orange-500/15 text-orange-400 border-orange-500/30';
    }
  };

  const getVehicleIcon = (tipo: VehicleIdentification['tipoVehiculo']) => {
    if (tipo === 'Moto') return <Bike className="w-5 h-5" />;
    if (tipo === 'Camioneta') return <Truck className="w-5 h-5" />;
    return <Car className="w-5 h-5" />;
  };

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Car className="w-5 h-5 text-blue-500" />
              Identificación de Vehículos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Registro de autos, motos y conductores con cruce automático en Identificaciones.
            </p>
          </div>
          {canEdit && (
            <button
              onClick={openCreate}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm shadow-blue-500/20 flex items-center gap-1.5 transition-all cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              Registrar Vehículo
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por patente, marca, modelo, color, conductor o DNI..."
            className="w-full pl-9 pr-4 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      </div>

      {/* Grid */}
      {filteredVehicles.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No hay vehículos registrados que coincidan con la búsqueda.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredVehicles.map((v) => {
            const linkedPerson =
              identifications.find((p) => p.id === v.personId) ||
              findMatchedPerson(v.conductorDni, v.conductorNombre);

            return (
              <div
                key={v.id}
                className="group relative overflow-hidden bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 hover:border-blue-400 dark:hover:border-blue-500/60 rounded-2xl p-4 pt-5 shadow-sm hover:shadow-lg transition-all flex flex-col justify-between gap-3"
              >
                <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-500 opacity-80" />

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      {getVehicleIcon(v.tipoVehiculo)}
                      {v.tipoVehiculo}
                    </span>
                    <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getEstadoBadge(v.estado)}`}>
                      {v.estado}
                    </span>
                  </div>

                  <div>
                    <div className="text-lg font-extrabold tracking-wider text-slate-900 dark:text-white">
                      {v.patente}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      {[v.marca, v.modelo].filter(Boolean).join(' ') || 'Sin marca/modelo'}
                      {v.color ? ` • Color: ${v.color}` : ''}
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 font-semibold">Conductor:</span>
                      {linkedPerson && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                          <UserCheck className="w-3 h-3" />
                          Identificado
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-100">
                      {v.conductorNombre || 'Sin nombre'} {v.conductorDni ? `(DNI ${v.conductorDni})` : ''}
                    </div>
                  </div>

                  {v.observaciones && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{v.observaciones}</p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleWhatsApp(v)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                      title="Enviar por WhatsApp"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp
                    </button>
                    <button
                      onClick={() => handleCopy(v)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                      title="Copiar información"
                    >
                      {copiedId === v.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === v.id ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {(isAdmin || (v.createdBy && currentUserName && v.createdBy === currentUserName)) && canEdit && (
                      <button
                        onClick={() => openEdit(v)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 transition-colors cursor-pointer"
                        title="Editar"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {(isAdmin || (v.createdBy && currentUserName && v.createdBy === currentUserName)) && canDelete && (
                      <button
                        onClick={() => onDeleteVehicle(v.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        title="Eliminar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Car className="w-5 h-5 text-blue-500" />
                {editingId ? 'Editar Vehículo' : 'Registrar Vehículo'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Tipo de Vehículo</label>
                  <select
                    value={form.tipoVehiculo}
                    onChange={(e) => setForm({ ...form, tipoVehiculo: e.target.value as VehicleIdentification['tipoVehiculo'] })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    <option value="Auto">Auto</option>
                    <option value="Moto">Moto</option>
                    <option value="Camioneta">Camioneta</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Patente / Dominio *</label>
                  <input
                    required
                    type="text"
                    value={form.patente}
                    onChange={(e) => setForm({ ...form, patente: e.target.value.toUpperCase() })}
                    placeholder="Ej: AB123CD"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Marca</label>
                  <input
                    type="text"
                    value={form.marca}
                    onChange={(e) => setForm({ ...form, marca: e.target.value })}
                    placeholder="Ej: Honda"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Modelo</label>
                  <input
                    type="text"
                    value={form.modelo}
                    onChange={(e) => setForm({ ...form, modelo: e.target.value })}
                    placeholder="Ej: Wave 110"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Color</label>
                  <input
                    type="text"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    placeholder="Ej: Negro"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Estado</label>
                <select
                  value={form.estado}
                  onChange={(e) => setForm({ ...form, estado: e.target.value as VehicleIdentification['estado'] })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="Normal">Normal</option>
                  <option value="Retenido / Secuestrado">Retenido / Secuestrado</option>
                  <option value="Pedido de Secuestro">Pedido de Secuestro</option>
                  <option value="Falta Documentación">Falta Documentación</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">DNI Conductor</label>
                  <input
                    type="text"
                    value={form.conductorDni}
                    onChange={(e) => setForm({ ...form, conductorDni: e.target.value })}
                    placeholder="Sin puntos"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Nombre Conductor</label>
                  <input
                    type="text"
                    value={form.conductorNombre}
                    onChange={(e) => setForm({ ...form, conductorNombre: e.target.value })}
                    placeholder="Apellido y Nombre"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {matchedPerson && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Cruce automático: vinculado a <strong>{matchedPerson.apellidoNombre}</strong> (DNI {matchedPerson.dni}).
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Observaciones</label>
                <textarea
                  rows={2}
                  value={form.observaciones}
                  onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                  placeholder="Detalles del control, lugar, documentación..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                >
                  Guardar Vehículo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
