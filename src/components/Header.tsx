import React, { useState } from 'react';
import {
  FileText,
  HardDrive,
  Shield,
  Download,
  CheckCircle2,
  Users,
  ChevronDown,
  LogOut,
  UserCheck,
  RefreshCw,
  MapPin,
  Compass,
  Navigation,
  Car,
} from 'lucide-react';
import { UserProfile, DriveConnectionState, PermissionSet } from '../types';
import { PoliceLogo } from './PoliceLogo';

export type AppTabType = 'measures' | 'map' | 'memos' | 'identifications' | 'vehicles' | 'files' | 'admin' | 'audit';

interface HeaderProps {
  currentTab: AppTabType;
  setCurrentTab: (tab: AppTabType) => void;
  currentUser: UserProfile;
  allUsers?: UserProfile[];
  onSwitchUser?: (user: UserProfile) => void;
  userPermissions: PermissionSet;
  driveState: DriveConnectionState;
  onConnectDrive: () => void;
  onDisconnectDrive: () => void;
  onOpenUpload: () => void;
  onInstallPwa: () => void;
  isInstallable: boolean;
  isPwaInstalled: boolean;
  fileCount: number;
  measuresCount: number;
  identificationsCount?: number;
  vehiclesCount?: number;
  isLogoApplied?: boolean;
  onOpenLogoPreview?: () => void;
  logoVariant?: 'adapted' | 'original';
  onLogout?: () => void;
  isServerSyncing?: boolean;
  serverOnline?: boolean;
  onManualSync?: () => void;
  pendingSyncCount?: number;
  onQuickCreateMeasure?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  setCurrentTab,
  currentUser,
  userPermissions,
  onInstallPwa,
  isInstallable,
  isPwaInstalled,
  measuresCount,
  identificationsCount = 0,
  vehiclesCount = 0,
  logoVariant = 'adapted',
  onLogout,
  isServerSyncing = false,
  onManualSync,
  pendingSyncCount = 0,
  onQuickCreateMeasure,
}) => {
  const [showDriveMenu, setShowDriveMenu] = useState(false);

  const getRoleName = (role: string) => {
    switch (role) {
      case 'superadmin': return 'Super Admin';
      case 'admin': return 'Admin';
      case 'editor': return 'Editor';
      case 'viewer': return 'Lector';
      default: return role;
    }
  };

  const navBtnClass = (tab: AppTabType) =>
    `px-2 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
      currentTab === tab
        ? 'bg-blue-600 text-white shadow-sm'
        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 bg-slate-900/95 border-b border-slate-800 text-white shadow-lg backdrop-blur-md w-full">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 lg:px-6">
          <div className="flex items-center justify-between min-h-[3.5rem] py-1.5 gap-2 lg:gap-4">
            {/* App Brand & Identity */}
            <div
              className="flex items-center gap-2 cursor-pointer shrink-0"
              onClick={() => setCurrentTab('measures')}
              title="Comisaría de Minoridad y Violencia Familiar - Policía de Entre Ríos"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center filter drop-shadow-md">
                <PoliceLogo className="w-8 h-8 sm:w-9 sm:h-9" variant={logoVariant} />
              </div>
              <div className="leading-tight">
                <div className="font-bold text-xs sm:text-sm tracking-tight text-white whitespace-nowrap">
                  PER VICTORIA
                </div>
                <div className="text-[10px] text-blue-300/90 font-medium whitespace-nowrap hidden sm:block">
                  Minoridad y V. Familiar
                </div>
              </div>
            </div>

            {/* Desktop Navigation Controls (all options visible) */}
            <nav className="hidden md:flex flex-wrap items-center gap-1">
              <button
                id="nav-tab-measures"
                onClick={() => setCurrentTab('measures')}
                className={navBtnClass('measures')}
              >
                <Shield className="w-4 h-4 shrink-0" />
                <span>Medidas</span>
                <span className="text-[11px] bg-black/25 px-1.5 py-0.2 rounded-full font-mono">
                  {measuresCount}
                </span>
              </button>

              <button
                id="nav-tab-map"
                onClick={() => setCurrentTab('map')}
                className={navBtnClass('map')}
              >
                <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Mapa</span>
              </button>

              <button
                id="nav-tab-memos"
                onClick={() => setCurrentTab('memos')}
                className={navBtnClass('memos')}
              >
                <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Memos</span>
              </button>

              <button
                id="nav-tab-identifications"
                onClick={() => setCurrentTab('identifications')}
                className={navBtnClass('identifications')}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline">Identificaciones</span>
                <span className="lg:hidden">ID</span>
                <span className="text-[11px] bg-black/25 px-1.5 py-0.2 rounded-full font-mono">
                  {identificationsCount}
                </span>
              </button>

              <button
                id="nav-tab-vehicles"
                onClick={() => setCurrentTab('vehicles')}
                className={navBtnClass('vehicles')}
              >
                <Car className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline">Vehículos</span>
                <span className="lg:hidden">Veh.</span>
                <span className="text-[11px] bg-black/25 px-1.5 py-0.2 rounded-full font-mono">
                  {vehiclesCount}
                </span>
              </button>

              {userPermissions.canManageUsers && (
                <button
                  id="nav-tab-admin"
                  onClick={() => setCurrentTab('admin')}
                  className={navBtnClass('admin')}
                >
                  <Users className="w-4 h-4 shrink-0" />
                  <span>Admin</span>
                </button>
              )}
            </nav>

            {/* Action Buttons & Status */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Offline Sync Queue badge */}
              {pendingSyncCount > 0 && (
                <button
                  type="button"
                  onClick={onManualSync}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-200 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                  title="Hay cambios locales pendientes de enviar al servidor. Tocá para reintentar."
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  <span>{pendingSyncCount} pend.</span>
                </button>
              )}

              {/* PWA Download / Install App Button */}
              {(isInstallable || !isPwaInstalled) && (
                <button
                  id="header-install-pwa-btn"
                  onClick={onInstallPwa}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer whitespace-nowrap"
                  title="Instalar la aplicación en tu computadora o móvil"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden 2xl:inline">Instalar App</span>
                </button>
              )}

              {/* Server Sync trigger */}
              {onManualSync && (
                <button
                  id="header-server-sync-btn"
                  onClick={onManualSync}
                  disabled={isServerSyncing}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-slate-200 text-xs transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  title="Sincronizar datos con el servidor policial"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-blue-400 shrink-0 ${isServerSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden 2xl:inline text-[11px] font-medium">
                    {isServerSyncing ? 'Sincronizando...' : 'Sincronizar'}
                  </span>
                </button>
              )}

              {/* Current User Badge */}
              <div
                id="header-current-user-badge"
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl bg-slate-800/90 border border-slate-700/80 text-xs shrink-0"
                title={`Usuario activo: ${currentUser.name} (${currentUser.username ? `@${currentUser.username}` : currentUser.email})`}
              >
                <div className="w-7 h-7 rounded-lg bg-blue-700 flex items-center justify-center text-white font-bold text-xs shadow-inner shrink-0">
                  {currentUser.name.charAt(0)}
                </div>
                <div className="text-left hidden sm:block leading-tight">
                  <div className="text-[11px] font-semibold text-slate-100 whitespace-nowrap max-w-[165px] truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-[10px] text-slate-400 whitespace-nowrap">
                    {getRoleName(currentUser.role)}
                  </div>
                </div>
              </div>

              {/* Logout Button */}
              {onLogout && (
                <button
                  id="btn-quick-logout"
                  onClick={onLogout}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-900/80 text-rose-200 hover:text-white border border-rose-700/60 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
                  title="Cerrar sesión del sistema policial"
                >
                  <LogOut className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="hidden lg:inline">Salir</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Fixed Bottom Mobile Navigation Bar (one-handed patrol operation) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 border-t border-slate-800 backdrop-blur-md px-1 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-2xl"
        aria-label="Navegación móvil"
      >
        <button
          onClick={() => setCurrentTab('measures')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
            currentTab === 'measures' ? 'text-blue-400 bg-blue-950/60' : 'text-slate-400'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>Medidas</span>
        </button>
        <button
          onClick={() => setCurrentTab('map')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
            currentTab === 'map' ? 'text-amber-400 bg-amber-950/50' : 'text-slate-400'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>Mapa</span>
        </button>
        {onQuickCreateMeasure &&
          userPermissions.canUpload &&
          (currentUser.role === 'editor' || currentUser.role === 'admin' || currentUser.role === 'superadmin') && (
          <button
            onClick={onQuickCreateMeasure}
            className="flex items-center justify-center w-11 h-11 -mt-5 rounded-full bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/40 border-2 border-slate-900 cursor-pointer text-xl font-bold leading-none"
            title="Cargar nueva medida"
          >
            +
          </button>
        )}
        <button
          onClick={() => setCurrentTab('memos')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
            currentTab === 'memos' ? 'text-emerald-400 bg-emerald-950/50' : 'text-slate-400'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Memos</span>
        </button>
        <button
          onClick={() => setCurrentTab('identifications')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
            currentTab === 'identifications' ? 'text-blue-400 bg-blue-950/60' : 'text-slate-400'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>ID</span>
        </button>
        <button
          onClick={() => setCurrentTab('vehicles')}
          className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
            currentTab === 'vehicles' ? 'text-blue-400 bg-blue-950/60' : 'text-slate-400'
          }`}
        >
          <Car className="w-4 h-4" />
          <span>Veh.</span>
        </button>
        {userPermissions.canManageUsers && (
          <button
            onClick={() => setCurrentTab('admin')}
            className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-xl text-[10px] font-semibold min-w-[54px] cursor-pointer ${
              currentTab === 'admin' ? 'text-purple-400 bg-purple-950/50' : 'text-slate-400'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Admin</span>
          </button>
        )}
      </nav>
    </>
  );
};

