import React, { useState } from 'react';
import { InstrumentPreset, InstrumentString, PitchDetectionResult, TunerSettings } from '../types/tuner';
import { NeedleGauge } from './NeedleGauge';
import { StrobeVisualizer } from './StrobeVisualizer';
import { StringSelector } from './StringSelector';
import { InteractiveInstrumentTuner } from './InteractiveInstrumentTuner';
import { TRANSPOSING_INSTRUMENTS } from '../utils/transpositionData';
import {
  Mic,
  MicOff,
  Settings,
  ShieldAlert,
  Sparkles,
  SlidersHorizontal,
  ArrowLeftRight,
  Guitar,
  Wifi,
  WifiOff,
  RefreshCw,
  Cloud,
  Check,
  X,
  Save
} from 'lucide-react';
import { GoogleUserProfile } from '../utils/googleDriveSync';
import { OfflineSyncSnapshot } from '../utils/offlineSyncManager';

interface TunerDisplayProps {
  isListening: boolean;
  onToggleListening: () => void;
  pitchResult: PitchDetectionResult | null;
  livePitchRef?: React.MutableRefObject<PitchDetectionResult | null>;
  settings: TunerSettings;
  currentInstrument: InstrumentPreset;
  selectedStringId: string | null;
  autoStringId?: string | null;
  onSelectString: (stringId: string | null) => void;
  tunedStringIds: Set<string>;
  onPlayStringReference: (str: InstrumentString) => void;
  onOpenInstrumentSheet: () => void;
  onOpenTemperamentSheet: () => void;
  onOpenTranspositionSheet: () => void;
  onOpenToneGenSheet: () => void;
  onOpenJournalSheet: () => void;
  onOpenChordLibrary: () => void;
  onOpenChordChart?: () => void;
  onOpenScaleLibrary?: () => void;
  onOpenStudio?: () => void;
  onOpenMetronome?: () => void;
  onOpenSettings: () => void;
  onSaveCurrentSession: () => void;
  canSaveCurrentSession: boolean;
  hasMicPermissionError: boolean;
  onSimulateSound?: () => void;
  selectedCapoFret: number;
  mediaStream: MediaStream | null;
  googleUser?: GoogleUserProfile | null;
  hasDriveToken?: boolean;
  isGoogleSyncing?: boolean;
  onQuickGoogleConnect?: () => void;
  driveRestoreNotice?: { type: 'success' | 'info' | 'error'; message: string } | null;
  onDismissDriveNotice?: () => void;
  hasUpdateAvailable?: boolean;
  offlineSync?: OfflineSyncSnapshot;
}

export const TunerDisplay: React.FC<TunerDisplayProps> = ({
  isListening,
  onToggleListening,
  pitchResult,
  livePitchRef,
  settings,
  currentInstrument,
  selectedStringId,
  autoStringId = null,
  onSelectString,
  tunedStringIds,
  onPlayStringReference,
  onOpenInstrumentSheet,
  onOpenTranspositionSheet,
  onOpenSettings,
  onSaveCurrentSession,
  canSaveCurrentSession,
  hasMicPermissionError,
  onSimulateSound,
  selectedCapoFret,
  googleUser = null,
  hasDriveToken = false,
  isGoogleSyncing = false,
  onQuickGoogleConnect,
  driveRestoreNotice = null,
  onDismissDriveNotice,
  hasUpdateAvailable = false,
  offlineSync
}) => {
  const [displayView, setDisplayView] = useState<'instrument' | 'gauge'>('instrument');

  const activeTransInst =
    TRANSPOSING_INSTRUMENTS.find((i) => i.id === settings.transpositionInstrumentId) ||
    TRANSPOSING_INSTRUMENTS[0];
  const hasTransposition = activeTransInst.semitonesFromConcert !== 0 || selectedCapoFret > 0;

  const isActive = isListening && pitchResult !== null && pitchResult.frequency > 0;
  const pendingCount = offlineSync?.pendingCount || 0;
  const isOnline = offlineSync?.isOnline ?? true;
  const isDriveReady = Boolean(googleUser && hasDriveToken);

  const micCtaButton = (compact = false) => (
    <div className="flex flex-col items-center w-full">
      <button
        onClick={onToggleListening}
        className={`w-full ${compact ? 'max-w-sm h-12' : 'max-w-md h-12 sm:h-13'} rounded-2xl font-bold text-sm flex items-center justify-center gap-2.5 transition-all shadow-lg active:scale-[0.985] ${
          isListening
            ? 'bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 text-white shadow-rose-500/20 ring-2 ring-rose-500/20'
            : 'bg-gradient-to-r from-emerald-500 to-teal-400 hover:from-emerald-400 hover:to-teal-300 text-neutral-950 shadow-emerald-500/20 ring-2 ring-emerald-500/20'
        }`}
        aria-label={isListening ? "Arrêter l'accordeur" : "Activer l'accordeur"}
      >
        {isListening ? (
          <>
            <MicOff className="w-4.5 h-4.5 shrink-0" />
            <span>Arrêter l&apos;écoute</span>
          </>
        ) : (
          <>
            <Mic className="w-4.5 h-4.5 shrink-0" />
            <span>Activer l&apos;accordeur</span>
          </>
        )}
      </button>
      <span className="text-[10px] text-neutral-500 mt-1 font-mono tracking-tight">
        {isListening
          ? 'Écoute continue ultra-sensible active'
          : 'Appuyez pour lancer la détection acoustique'}
      </span>
    </div>
  );

  return (
    <div className="flex flex-col min-h-[calc(100dvh-3.75rem)] max-w-lg md:max-w-3xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full px-2.5 sm:px-4 lg:px-6 pt-safe-header pb-[72px] sm:pb-[78px]">
      {/* Compact Top Bar: Brand + Desktop Quick Tools + Google Drive Quick Connect + Settings */}
      <header className="flex items-center justify-between gap-2 py-1.5 sm:py-2 border-b border-neutral-800/70 mb-2">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <img
            src="/icon-192.png"
            alt="Accordia"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg shadow-sm ring-1 ring-white/10 shrink-0 object-cover"
          />
          <div className="flex flex-col min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white leading-none truncate">
              ACCORDIA
            </h1>
            <span className="hidden sm:block text-[9px] font-mono uppercase tracking-[0.14em] text-emerald-400/80 mt-0.5 leading-none">
              Studio &amp; Tuner
            </span>
          </div>
        </div>

        {/* Right Actions: Quick Google Drive Connect/Avatar + Settings */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onQuickGoogleConnect && (
            <button
              onClick={onQuickGoogleConnect}
              disabled={isGoogleSyncing || (!isDriveReady && !isOnline)}
              className={`min-h-[34px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 transition-all disabled:opacity-50 ${
                isDriveReady
                  ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-200 hover:bg-emerald-950/60'
                  : 'bg-neutral-900/90 border-neutral-800 text-neutral-200 hover:border-sky-500/45 hover:bg-sky-950/30'
              }`}
              title={
                isDriveReady
                  ? `Connecté à Google Drive (${googleUser?.email || 'Compte Google'})`
                  : 'Se connecter à Google Drive et restaurer automatiquement vos données'
              }
            >
              {isGoogleSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />
              ) : googleUser?.photoURL && isDriveReady ? (
                <img
                  src={googleUser.photoURL}
                  alt={googleUser.displayName || 'Google'}
                  className="w-4 h-4 rounded-full object-cover shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Cloud className={`w-3.5 h-3.5 shrink-0 ${isDriveReady ? 'text-emerald-400' : 'text-sky-400'}`} />
              )}
              <span className="hidden sm:inline truncate max-w-[110px]">
                {isGoogleSyncing
                  ? 'Restauration...'
                  : isDriveReady
                  ? googleUser?.displayName?.split(' ')[0] || 'Drive actif'
                  : 'Google Drive'}
              </span>
              {isDriveReady && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              )}
            </button>
          )}

          {canSaveCurrentSession && (
            <button
              onClick={onSaveCurrentSession}
              className="hidden sm:flex min-h-[34px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[11px] font-semibold items-center gap-1 transition-colors"
              title="Enregistrer cette session dans le journal"
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">Sauver</span>
            </button>
          )}

          <button
            onClick={onOpenSettings}
            className="relative min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center bg-neutral-900/80 border border-neutral-800 text-neutral-300 hover:text-white hover:border-neutral-700 hover:bg-neutral-800 transition-colors"
            title="Paramètres, Google Drive & Mises à jour"
            aria-label="Paramètres"
          >
            <Settings className="w-4 h-4" />
            {hasUpdateAvailable && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-sky-400 animate-ping" />
            )}
          </button>
        </div>
      </header>

      {/* Auto-Restore Toast Banner */}
      {driveRestoreNotice && (
        <div
          className={`mb-2 px-3 py-1.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] animate-in fade-in ${
            driveRestoreNotice.type === 'success'
              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
              : driveRestoreNotice.type === 'error'
              ? 'bg-rose-950/60 border-rose-500/40 text-rose-200'
              : 'bg-sky-950/50 border-sky-500/35 text-sky-200'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {driveRestoreNotice.type === 'success' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : driveRestoreNotice.type === 'error' ? (
              <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            ) : (
              <Cloud className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="truncate">{driveRestoreNotice.message}</span>
          </span>
          {onDismissDriveNotice && (
            <button
              onClick={onDismissDriveNotice}
              className="p-0.5 text-neutral-400 hover:text-white shrink-0"
              aria-label="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Network & Offline Google Drive Sync Notification Strip */}
      {googleUser && pendingCount > 0 && (
        <button
          onClick={onOpenSettings}
          className={`mb-2 px-3 py-1.5 rounded-xl border flex items-center justify-between text-[11px] transition-colors text-left ${
            isOnline
              ? 'bg-sky-950/40 border-sky-500/35 text-sky-200 hover:bg-sky-950/60'
              : 'bg-amber-950/35 border-amber-500/30 text-amber-200'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span className="truncate">
              {isOnline
                ? `${offlineSync?.networkLabel || 'Connecté'} · ${pendingCount} modif(s) à synchroniser`
                : `Hors-ligne · ${pendingCount} modif(s) locales`}
            </span>
          </span>
          {isOnline && (
            <span className="flex items-center gap-1 text-[10px] font-bold text-sky-300 shrink-0 ml-2">
              <RefreshCw className="w-3 h-3" />
              Synchro
            </span>
          )}
        </button>
      )}

      {/* Unified Compact Control Bar: Instrument Selector + Calibration Chips + View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 mb-2">
        <button
          onClick={onOpenInstrumentSheet}
          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-neutral-900/90 border border-neutral-800/90 hover:border-neutral-700 flex items-center justify-between text-left transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Guitar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[10px] text-neutral-500 uppercase font-mono hidden md:inline shrink-0">
              Instrument :
            </span>
            <span className="text-xs font-bold text-neutral-100 truncate">
              {currentInstrument.name}
            </span>
          </div>
          <span className="text-[10px] text-emerald-400 font-mono ml-2 shrink-0">
            Changer
          </span>
        </button>

        {/* Calibration & Tolerance Chips on Tablet/Desktop */}
        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <button
            onClick={onOpenSettings}
            className="h-[38px] px-2.5 rounded-xl bg-neutral-900/80 border border-neutral-800/90 hover:border-neutral-700 text-[11px] font-mono text-neutral-300 hover:text-white transition-colors"
            title="Calibrage La4"
          >
            A4 <span className="text-emerald-400 font-bold">{settings.a4Frequency}</span>
          </button>
          <button
            onClick={onOpenSettings}
            className="h-[38px] px-2.5 rounded-xl bg-neutral-900/80 border border-neutral-800/90 hover:border-neutral-700 text-[11px] font-mono text-neutral-300 hover:text-white transition-colors"
            title="Seuil de tolérance"
          >
            ±<span className="text-emerald-400 font-bold">{settings.toleranceCents}¢</span>
          </button>
        </div>

        {/* View Switcher: Vue Instrument & Cordes vs Vue Cadran */}
        <div className="flex items-center justify-center bg-neutral-900/90 p-0.5 rounded-xl border border-neutral-800/90 shrink-0 self-center sm:self-auto">
          <button
            onClick={() => setDisplayView('instrument')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all ${
              displayView === 'instrument'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35 shadow-sm'
                : 'text-neutral-400 hover:text-white border border-transparent'
            }`}
            title="Afficher l'instrument avec les cordes et le meter"
          >
            <Guitar className="w-3.5 h-3.5 text-amber-400" />
            <span>Instrument</span>
          </button>

          <button
            onClick={() => setDisplayView('gauge')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all ${
              displayView === 'gauge'
                ? 'bg-neutral-800 text-emerald-300 border border-neutral-700 shadow-sm'
                : 'text-neutral-400 hover:text-white border border-transparent'
            }`}
            title="Afficher le cadran d'aiguille classique"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Cadran</span>
          </button>
        </div>
      </div>

      {/* Active Transposition / Capo Notice */}
      {hasTransposition && (
        <div className="mb-2 px-3 py-1 rounded-xl bg-sky-950/40 border border-sky-500/30 flex items-center justify-between text-[11px] text-sky-200">
          <div className="flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>
              {selectedCapoFret > 0
                ? `Capodastre Case ${selectedCapoFret} (+${selectedCapoFret} demi-tons)`
                : `Transposition : ${activeTransInst.name}`}
            </span>
          </div>
          <button
            onClick={onOpenTranspositionSheet}
            className="text-[10px] text-sky-300 font-mono underline hover:text-white"
          >
            Modifier
          </button>
        </div>
      )}

      {/* Mic Permission Warning if Denied */}
      {hasMicPermissionError && (
        <div className="mb-2.5 p-3 rounded-2xl bg-rose-950/40 border border-rose-500/45 text-rose-200 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-4.5 h-4.5 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-bold text-rose-300">Accès microphone nécessaire</div>
            <p className="mt-0.5 text-neutral-300 text-[11px]">
              Autorisez l&apos;accès au microphone dans votre navigateur ou sous Windows pour accorder en continu.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={onToggleListening}
                className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 rounded-lg text-[11px] font-semibold flex items-center gap-1.5"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Réessayer le micro</span>
              </button>
              {onSimulateSound && (
                <button
                  onClick={onSimulateSound}
                  className="px-2.5 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 rounded-lg text-[11px] font-semibold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Tester une note</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Stage */}
      {displayView === 'instrument' ? (
        <div className="w-full flex-1 flex flex-col justify-center">
          <InteractiveInstrumentTuner
            currentInstrument={currentInstrument}
            pitchResult={pitchResult}
            livePitchRef={livePitchRef}
            isListening={isListening}
            settings={settings}
            selectedStringId={selectedStringId}
            autoStringId={autoStringId}
            onSelectString={onSelectString}
            tunedStringIds={tunedStringIds}
            onPlayStringReference={onPlayStringReference}
            selectedCapoFret={selectedCapoFret}
            desktopMicCta={micCtaButton(false)}
          />
          {/* Mobile-only Mic CTA below card */}
          <div className="lg:hidden mt-2 pt-1 flex flex-col items-center">
            {micCtaButton(true)}
          </div>
        </div>
      ) : (
        <div className="w-full flex-1 studio-panel border border-neutral-800/90 rounded-3xl p-3.5 sm:p-5 lg:p-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] gap-4 lg:gap-8 items-center">
          <div className="flex flex-col items-center justify-center">
            {(settings.displayMode === 'needle' || settings.displayMode === 'both') && (
              <NeedleGauge
                cents={pitchResult?.cents ?? 0}
                inTune={pitchResult?.inTune ?? false}
                tolerance={settings.toleranceCents}
                isActive={isActive}
                noteName={pitchResult?.note ?? 'A'}
                octave={pitchResult?.octave ?? 4}
                solfege={pitchResult?.solfege ?? 'La'}
                frequency={pitchResult?.frequency ?? 0}
                targetFrequency={pitchResult?.targetFrequency ?? 440}
                notation={settings.notation}
                trendCentsPerSec={pitchResult?.trendCentsPerSec ?? 0}
                isHolding={pitchResult?.isHolding ?? false}
                livePitchRef={livePitchRef}
              />
            )}

            {(settings.displayMode === 'strobe' || settings.displayMode === 'both') && (
              <div className="w-full mt-2">
                <StrobeVisualizer
                  cents={pitchResult?.cents ?? 0}
                  inTune={pitchResult?.inTune ?? false}
                  isActive={isActive}
                />
              </div>
            )}
          </div>

          <div className="flex flex-col items-center justify-center gap-4 lg:border-l lg:border-neutral-800/70 lg:pl-8">
            <StringSelector
              instrument={currentInstrument}
              selectedStringId={selectedStringId}
              autoStringId={autoStringId}
              onSelectString={onSelectString}
              tunedStringIds={tunedStringIds}
              notation={settings.notation}
              onPlayStringReference={onPlayStringReference}
            />

            <div className="w-full pt-2 flex flex-col items-center">
              {micCtaButton(true)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
