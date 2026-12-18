import React, { useState } from 'react';
import { InstrumentPreset, InstrumentString, PitchDetectionResult, TunerSettings } from '../types/tuner';
import { NeedleGauge } from './NeedleGauge';
import { StrobeVisualizer } from './StrobeVisualizer';
import { StringSelector } from './StringSelector';
import { InteractiveInstrumentTuner } from './InteractiveInstrumentTuner';
import { getTemperamentById, SOLFEGE_MAP } from '../utils/temperaments';
import { TRANSPOSING_INSTRUMENTS } from '../utils/transpositionData';
import {
  Mic,
  MicOff,
  Settings,
  ShieldAlert,
  Sparkles,
  SlidersHorizontal,
  BookmarkPlus,
  ArrowLeftRight,
  Music,
  Guitar,
  LayoutGrid,
  Cloud,
  Wifi,
  WifiOff,
  RefreshCw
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
  onOpenTemperamentSheet,
  onOpenTranspositionSheet,
  onOpenChordLibrary,
  onOpenChordChart,
  onOpenScaleLibrary,
  onOpenStudio,
  onOpenSettings,
  onSaveCurrentSession,
  canSaveCurrentSession,
  hasMicPermissionError,
  onSimulateSound,
  selectedCapoFret,
  googleUser = null,
  hasUpdateAvailable = false,
  offlineSync
}) => {
  const [displayView, setDisplayView] = useState<'instrument' | 'gauge'>('instrument');

  const currentTemp = getTemperamentById(settings.temperamentId);
  const activeRootLabel =
    settings.notation === 'solfege'
      ? SOLFEGE_MAP[settings.temperamentRoot]
      : settings.temperamentRoot;

  const activeTransInst =
    TRANSPOSING_INSTRUMENTS.find((i) => i.id === settings.transpositionInstrumentId) ||
    TRANSPOSING_INSTRUMENTS[0];
  const hasTransposition = activeTransInst.semitonesFromConcert !== 0 || selectedCapoFret > 0;

  const isActive = isListening && pitchResult !== null && pitchResult.frequency > 0;
  const pendingCount = offlineSync?.pendingCount || 0;
  const isOnline = offlineSync?.isOnline ?? true;

  return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)] max-w-lg md:max-w-2xl mx-auto w-full px-3 sm:px-5 pt-safe-header pb-24">
      {/* Top Bar Contract: Brand + Uncluttered Quick Actions (Protected from mobile status bar) */}
      <header className="flex items-center justify-between gap-2 py-2 border-b border-neutral-800/80 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icon-192.png"
            alt="Accordia"
            className="w-8 h-8 rounded-lg shadow-sm shrink-0 object-cover"
          />
          <div className="flex flex-col min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-white flex items-center gap-1.5 truncate">
              <span className="truncate">ACCORDIA</span>
            </h1>
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-neutral-400 font-mono truncate">
              <span>{settings.a4Frequency} Hz</span>
              <span>·</span>
              <span className="truncate">{currentTemp.shortName}</span>
              {hasTransposition && (
                <>
                  <span>·</span>
                  <span className="text-sky-400 shrink-0">
                    {selectedCapoFret > 0 ? `Capo ${selectedCapoFret}` : activeTransInst.keyName}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Header Right Actions (Compact on mobile, expanded on tablet/desktop) */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            onClick={onOpenStudio}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 active:scale-95 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-all min-h-[36px]"
            title="Studio d'Enregistrement & Détection d'Accords"
          >
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>Studio</span>
          </button>

          <button
            onClick={onOpenChordLibrary}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 active:scale-95 text-amber-300 border border-amber-500/30 text-xs font-semibold transition-all min-h-[36px]"
            title="Dictionnaire d'Accords Multi-Instruments"
          >
            <Music className="w-4 h-4 text-amber-400" />
            <span>Accords</span>
          </button>

          <button
            onClick={onOpenChordChart || onOpenScaleLibrary}
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 active:scale-95 text-purple-300 border border-purple-500/30 text-xs font-semibold transition-all min-h-[36px]"
            title="Chart avec tous les accords (Grille 132 & accords par gamme)"
          >
            <LayoutGrid className="w-4 h-4 text-purple-400" />
            <span>Chart</span>
          </button>

          {/* Google Account / Offline / Drive Sync indicator button */}
          <button
            onClick={onOpenSettings}
            className={`relative min-h-[36px] px-2 rounded-xl flex items-center justify-center gap-1 border transition-colors ${
              !isOnline
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : googleUser
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
            }`}
            title={
              !isOnline
                ? 'Mode hors-ligne (données locales actives)'
                : googleUser
                ? `Connecté : ${googleUser.email || 'Google Drive'}`
                : 'Connexion Google Drive & Hors-ligne'
            }
            aria-label="Compte Google"
          >
            {!isOnline ? <WifiOff className="w-3.5 h-3.5" /> : <Cloud className="w-3.5 h-3.5" />}
            <span className="text-[10px] font-bold hidden sm:inline">
              {!isOnline ? 'Hors-ligne' : googleUser ? 'Drive' : 'Compte'}
            </span>
            {pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-neutral-950 text-[9px] font-black flex items-center justify-center">
                {pendingCount > 9 ? '9+' : pendingCount}
              </span>
            )}
          </button>

          <button
            onClick={onOpenSettings}
            className="relative min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800/80 transition-colors"
            title="Paramètres, Google Drive & Mises à jour"
            aria-label="Paramètres"
          >
            <Settings className="w-4 h-4" />
            {hasUpdateAvailable && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-sky-400 animate-ping" />
            )}
          </button>
        </div>
      </header>

      {/* Network & Offline Google Drive Sync Notification Strip (when pending edits exist) */}
      {googleUser && pendingCount > 0 && (
        <button
          onClick={onOpenSettings}
          className={`mb-2.5 px-3 py-1.5 rounded-xl border flex items-center justify-between text-[11px] transition-colors text-left ${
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
                ? `${offlineSync?.networkLabel || 'Connecté'} · ${pendingCount} ajout(s)/modif(s) prêts à synchroniser`
                : `Hors-ligne · ${pendingCount} modif(s) sauvegardées localement`}
            </span>
          </span>
          {isOnline && (
            <span className="flex items-center gap-1 text-[10px] font-bold text-sky-300 shrink-0 ml-2">
              <RefreshCw className="w-3 h-3" />
              Synchroniser
            </span>
          )}
        </button>
      )}

      {/* Quick Selectors Pill Strip (Instrument & Temperament) */}
      <div className="grid grid-cols-2 gap-2 mb-2.5">
        <button
          onClick={onOpenInstrumentSheet}
          className="min-h-[42px] px-3 py-1.5 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 flex items-center justify-between text-left transition-colors"
        >
          <div className="truncate">
            <span className="text-[10px] text-neutral-500 uppercase font-mono block leading-none">
              Instrument
            </span>
            <span className="text-xs font-bold text-neutral-200 truncate block mt-0.5">
              {currentInstrument.name}
            </span>
          </div>
          <span className="text-[10px] text-emerald-400 font-mono ml-2 shrink-0">
            Changer
          </span>
        </button>

        <button
          onClick={onOpenTemperamentSheet}
          className="min-h-[42px] px-3 py-1.5 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 flex items-center justify-between text-left transition-colors"
        >
          <div className="truncate">
            <span className="text-[10px] text-amber-500/80 uppercase font-mono block leading-none">
              Tempérament ({activeRootLabel})
            </span>
            <span className="text-xs font-bold text-neutral-200 truncate block mt-0.5">
              {currentTemp.shortName}
            </span>
          </div>
          <span className="text-[10px] text-amber-400 font-mono ml-2 shrink-0">
            Régler
          </span>
        </button>
      </div>

      {/* Active Transposition / Capo Notice */}
      {hasTransposition && (
        <div className="mb-2.5 px-3 py-1.5 rounded-xl bg-sky-950/40 border border-sky-500/30 flex items-center justify-between text-xs text-sky-200">
          <div className="flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>
              {selectedCapoFret > 0
                ? `Capodastre Case ${selectedCapoFret} (+${selectedCapoFret} demi-tons)`
                : `Transposition active : ${activeTransInst.name}`}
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
        <div className="mb-4 p-3.5 rounded-2xl bg-rose-950/40 border border-rose-500/50 text-rose-200 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-bold text-rose-300">Accès microphone nécessaire</div>
            <p className="mt-0.5 text-neutral-300">
              Veuillez autoriser l&apos;accès au microphone dans votre navigateur ou sur votre mobile pour détecter l&apos;instrument en continu.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                onClick={onToggleListening}
                className="px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Réessayer le micro</span>
              </button>
              {onSimulateSound && (
                <button
                  onClick={onSimulateSound}
                  className="px-3 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Tester avec une note synthétique</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* View Switcher: Vue Instrument & Cordes vs Vue Cadran */}
      <div className="flex items-center justify-between mb-2 px-1">
        <div className="flex items-center gap-1 bg-neutral-900/90 p-1 rounded-2xl border border-neutral-800">
          <button
            onClick={() => setDisplayView('instrument')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
              displayView === 'instrument'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                : 'text-neutral-400 hover:text-white'
            }`}
            title="Afficher l'instrument avec les cordes et le meter"
          >
            <Guitar className="w-3.5 h-3.5 text-amber-400" />
            <span>Vue Instrument</span>
          </button>

          <button
            onClick={() => setDisplayView('gauge')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
              displayView === 'gauge'
                ? 'bg-neutral-800 text-emerald-300 border border-neutral-700 shadow-sm'
                : 'text-neutral-400 hover:text-white'
            }`}
            title="Afficher le cadran d'aiguille classique"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Vue Cadran</span>
          </button>
        </div>

        {/* Ambient Signal Meter & Direct Save into Journal */}
        <div className="flex items-center gap-2">
          {isListening ? (
            <div className="flex items-center gap-2 px-2.5 py-1 bg-neutral-900/60 rounded-full border border-neutral-800 text-[11px] text-neutral-400 font-mono">
              <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-600'}`} />
              <span>{isActive ? `${Math.round((pitchResult?.clarity ?? 0) * 100)}%` : 'Écoute'}</span>
            </div>
          ) : (
            <div className="text-[11px] text-neutral-500 font-mono">Micro arrêté</div>
          )}

          {canSaveCurrentSession && (
            <button
              onClick={onSaveCurrentSession}
              className="px-2.5 py-1 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold flex items-center gap-1 transition-colors"
              title="Enregistrer cet accordage dans le journal de stabilité"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sauvegarder</span>
            </button>
          )}
        </div>
      </div>

      {displayView === 'instrument' ? (
        <div className="w-full flex-1 flex flex-col justify-center my-1">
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
          />
        </div>
      ) : (
        <>
          <div className="relative flex-1 flex flex-col justify-center items-center py-2">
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
              <div className="w-full mt-3">
                <StrobeVisualizer
                  cents={pitchResult?.cents ?? 0}
                  inTune={pitchResult?.inTune ?? false}
                  isActive={isActive}
                />
              </div>
            )}
          </div>

          <div className="my-2">
            <StringSelector
              instrument={currentInstrument}
              selectedStringId={selectedStringId}
              autoStringId={autoStringId}
              onSelectString={onSelectString}
              tunedStringIds={tunedStringIds}
              notation={settings.notation}
              onPlayStringReference={onPlayStringReference}
            />
          </div>
        </>
      )}

      {/* Primary Microphone CTA Button */}
      <div className="mt-auto pt-2 flex flex-col items-center">
        <button
          onClick={onToggleListening}
          className={`w-full max-w-sm h-14 rounded-2xl font-bold text-sm flex items-center justify-center gap-2.5 transition-all shadow-xl active:scale-[0.98] ${
            isListening
              ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/20 ring-4 ring-rose-500/10'
              : 'bg-emerald-500 hover:bg-emerald-400 text-neutral-950 shadow-emerald-500/20 ring-4 ring-emerald-500/10'
          }`}
          aria-label={isListening ? "Arrêter l'accordeur" : "Activer l'accordeur"}
        >
          {isListening ? (
            <>
              <MicOff className="w-5 h-5" />
              <span>Arrêter l&apos;écoute</span>
            </>
          ) : (
            <>
              <Mic className="w-5 h-5 animate-bounce" />
              <span>Activer l&apos;accordeur (Microphone)</span>
            </>
          )}
        </button>

        <span className="text-[11px] text-neutral-500 mt-2 font-mono">
          {isListening
            ? 'Écoute continue ultra-sensible active'
            : 'Appuyez pour lancer la détection acoustique'}
        </span>
      </div>
    </div>
  );
};
