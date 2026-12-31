/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  InstrumentPreset,
  InstrumentString,
  PitchDetectionResult,
  StringTuningRecord,
  TransposingInstrument,
  TunerSettings
} from './types/tuner';
import { DEFAULT_INSTRUMENTS, getAllInstruments, saveCustomTuning } from './utils/instrumentsData';
import {
  frequencyToPitch,
  getTemperamentFrequency,
  SOLFEGE_MAP
} from './utils/temperaments';
import { TRANSPOSING_INSTRUMENTS, transposeNote } from './utils/transpositionData';
import { saveTuningSession } from './utils/tuningLogStorage';
import { AudioPitchEngine } from './utils/audioPitchDetector';
import { toneGenerator } from './utils/audioToneGenerator';

import { TunerDisplay } from './components/TunerDisplay';
import { BottomTabBar, TabId } from './components/BottomTabBar';
import { InstrumentSheet } from './components/InstrumentSheet';
import { CustomTuningModal } from './components/CustomTuningModal';
import { TemperamentsSheet } from './components/TemperamentsSheet';
import { ToneGeneratorSheet } from './components/ToneGeneratorSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { TuningLogSheet } from './components/TuningLogSheet';
import { KeyConversionSheet } from './components/KeyConversionSheet';
import { ChordLibrarySheet } from './components/ChordLibrarySheet';
import { LiveSessionRecorderSheet } from './components/LiveSessionRecorderSheet';
import { MetronomeSheet } from './components/MetronomeSheet';
import { ScaleLibrarySheet } from './components/ScaleLibrarySheet';
import { UltimateChordChartSheet } from './components/UltimateChordChartSheet';
import { SongTabsSheet } from './components/SongTabsSheet';
import {
  initGoogleAuth,
  GoogleUserProfile,
  signInWithGoogleDrive,
  autoRestoreFromDriveOnLogin,
  DataRestoredEventDetail
} from './utils/googleDriveSync';
import { checkGithubReleaseUpdate, getConfiguredGithubRepo, GithubReleaseUpdateInfo } from './utils/githubUpdater';
import { offlineSyncManager, OfflineSyncSnapshot } from './utils/offlineSyncManager';

const SETTINGS_STORAGE_KEY = 'accordeur_virtuose_settings_v3';
const INSTRUMENT_STORAGE_KEY = 'accordeur_virtuose_current_instrument';

const DEFAULT_SETTINGS: TunerSettings = {
  a4Frequency: 440,
  temperamentId: 'equal',
  temperamentRoot: 'C',
  notation: 'international',
  toleranceCents: 3,
  displayMode: 'needle',
  sensitivity: 0.7,
  autoStringDetect: true,
  transpositionKey: 'C',
  transpositionSemitones: 0,
  transpositionInstrumentId: 'concert-c'
};

export default function App() {
  // Navigation & Sheets state
  const [activeTab, setActiveTab] = useState<TabId>('tuner');
  const [isInstrumentSheetOpen, setIsInstrumentSheetOpen] = useState(false);
  const [isTemperamentSheetOpen, setIsTemperamentSheetOpen] = useState(false);
  const [isToneGenSheetOpen, setIsToneGenSheetOpen] = useState(false);
  const [isJournalSheetOpen, setIsJournalSheetOpen] = useState(false);
  const [isTranspositionSheetOpen, setIsTranspositionSheetOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [isChordLibraryOpen, setIsChordLibraryOpen] = useState(false);
  const [isLiveSessionRecorderOpen, setIsLiveSessionRecorderOpen] = useState(false);
  const [isMetronomeOpen, setIsMetronomeOpen] = useState(false);
  const [isScaleLibraryOpen, setIsScaleLibraryOpen] = useState(false);
  const [isUltimateChartOpen, setIsUltimateChartOpen] = useState(false);
  const [isSongTabsOpen, setIsSongTabsOpen] = useState(false);

  // Google Account, Offline Sync & GitHub OTA Update state
  const [googleUser, setGoogleUser] = useState<GoogleUserProfile | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState<boolean>(false);
  const [isGoogleSyncing, setIsGoogleSyncing] = useState<boolean>(false);
  const [driveRestoreNotice, setDriveRestoreNotice] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
  const [availableGithubUpdate, setAvailableGithubUpdate] = useState<GithubReleaseUpdateInfo | null>(null);
  const [offlineSync, setOfflineSync] = useState<OfflineSyncSnapshot>(() =>
    offlineSyncManager.getSnapshot()
  );

  // Capo state
  const [selectedCapoFret, setSelectedCapoFret] = useState<number>(0);

  // Settings state (Defaults to International notation: C, D, E, F, G, A, B & high mobile sensitivity)
  const [settings, setSettings] = useState<TunerSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      }
    } catch {
      // Ignore
    }
    return DEFAULT_SETTINGS;
  });

  // Current Instrument
  const [currentInstrument, setCurrentInstrument] = useState<InstrumentPreset>(() => {
    try {
      const savedId = localStorage.getItem(INSTRUMENT_STORAGE_KEY);
      if (savedId) {
        const found = getAllInstruments().find((i) => i.id === savedId);
        if (found) return found;
      }
    } catch {
      // Ignore
    }
    return DEFAULT_INSTRUMENTS[1]; // Guitar standard
  });

  // Selected string to tune (null = auto detect)
  const [selectedStringId, setSelectedStringId] = useState<string | null>(null);
  const [tunedStringIds, setTunedStringIds] = useState<Set<string>>(new Set());

  // In-session measured frequencies for the journal
  const sessionStringRecordsRef = useRef<Map<string, StringTuningRecord>>(new Map());
  const [recordsCount, setRecordsCount] = useState<number>(0);

  // Tuner engine & 60fps audio state
  const [isListening, setIsListening] = useState(false);
  const [pitchResult, setPitchResult] = useState<PitchDetectionResult | null>(null);
  const livePitchRef = useRef<PitchDetectionResult | null>(null);
  const [hasMicPermissionError, setHasMicPermissionError] = useState(false);

  const engineRef = useRef<AudioPitchEngine | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const userStoppedRef = useRef(false);
  const autoActivatedMicRef = useRef(false);
  const lastUiPublishedAtRef = useRef<number>(0);
  const lastPublishedRef = useRef<PitchDetectionResult | null>(null);
  const lastSoundAtRef = useRef(0);
  const autoLockRef = useRef<string | null>(null);
  const autoPendingRef = useRef<{ id: string | null; count: number }>({ id: null, count: 0 });
  const [autoStringId, setAutoStringId] = useState<string | null>(null);

  // Subscribe to offline/online/Wi-Fi/Mobile sync status
  useEffect(() => {
    return offlineSyncManager.subscribe(setOfflineSync);
  }, []);

  // Save settings locally & mark pending sync
  const handleUpdateSettings = (newSettings: Partial<TunerSettings>) => {
    setSettings((prev) => {
      const updated = { ...prev, ...newSettings };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));
        offlineSyncManager.markLocalChange();
      } catch {
        // Ignore
      }
      return updated;
    });
  };

  const handleSelectInstrument = (inst: InstrumentPreset) => {
    setCurrentInstrument(inst);
    setSelectedStringId(null);
    autoLockRef.current = null;
    setAutoStringId(null);
    setTunedStringIds(new Set());
    sessionStringRecordsRef.current.clear();
    setRecordsCount(0);
    try {
      localStorage.setItem(INSTRUMENT_STORAGE_KEY, inst.id);
      offlineSyncManager.markLocalChange();
    } catch {
      // Ignore
    }
  };

  const handleSelectInstrumentById = (instId: string) => {
    const found = getAllInstruments().find((i) => i.id === instId);
    if (found) {
      setCurrentInstrument(found);
      try {
        localStorage.setItem(INSTRUMENT_STORAGE_KEY, found.id);
      } catch {
        // Ignore
      }
    }
  };

  const handleSaveCustomTuning = (preset: InstrumentPreset) => {
    saveCustomTuning(preset);
    handleSelectInstrument(preset);
  };

  const handleSelectTranspositionInstrument = (inst: TransposingInstrument) => {
    handleUpdateSettings({
      transpositionInstrumentId: inst.id,
      transpositionSemitones: inst.semitonesFromConcert,
      transpositionKey: inst.keyNote
    });
  };

  // Play string reference tone with authentic instrument timbre
  const handlePlayStringReference = (str: InstrumentString) => {
    const targetFreq = getTemperamentFrequency(
      str.note,
      str.octave,
      settings.a4Frequency,
      settings.temperamentId,
      settings.temperamentRoot
    );

    let timbre: 'guitar' | 'violin' | 'bass' | 'diapason' | 'ukulele' = 'guitar';
    if (currentInstrument.category === 'bass') {
      timbre = 'bass';
    } else if (currentInstrument.category === 'strings') {
      timbre = 'violin';
    } else if (currentInstrument.category === 'folk') {
      timbre = currentInstrument.id.includes('ukulele') ? 'ukulele' : 'guitar';
    } else if (currentInstrument.category === 'chromatic') {
      timbre = 'diapason';
    }

    toneGenerator.playTone(targetFreq, 2400, timbre, 0.65);
  };

  // Save current tuning session to the journal
  const handleSaveCurrentSession = () => {
    const records = Array.from(sessionStringRecordsRef.current.values());
    if (records.length === 0) return;

    const avgDrift = records.reduce((sum, r) => sum + Math.abs(r.centsDeviation), 0) / records.length;
    const maxDrift = Math.max(...records.map((r) => Math.abs(r.centsDeviation)));

    let status: 'optimal' | 'slight_drift' | 'detuned' = 'optimal';
    if (avgDrift > 5) status = 'detuned';
    else if (avgDrift > 2) status = 'slight_drift';

    saveTuningSession({
      instrumentId: currentInstrument.id,
      instrumentName: currentInstrument.name,
      temperamentId: settings.temperamentId,
      temperamentName:
        settings.temperamentId === 'equal' ? 'Tempérament Égal (12-TET)' : settings.temperamentId,
      a4Frequency: settings.a4Frequency,
      strings: records,
      averageCentsDeviation: avgDrift,
      maxCentsDeviation: maxDrift,
      stabilityStatus: status,
      notes: `Session d'accordage pour ${currentInstrument.name} (tolérance ±${settings.toleranceCents}¢)`
    });

    setIsJournalSheetOpen(true);
  };

  const isMicAccessIssue = (err: unknown): boolean => {
    if (err instanceof DOMException) {
      return (
        err.name === 'NotAllowedError' ||
        err.name === 'PermissionDeniedError' ||
        err.name === 'NotFoundError' ||
        err.name === 'NotReadableError' ||
        err.name === 'AbortError'
      );
    }
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    return msg.includes('permission') || msg.includes('denied') || msg.includes('not allowed');
  };

  // Start microphone engine (auto-called when permission is granted, or on explicit user tap)
  const startListening = async (options?: { silent?: boolean }) => {
    try {
      setHasMicPermissionError(false);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!options?.silent) {
          setHasMicPermissionError(true);
        }
        setIsListening(false);
        return;
      }
      if (!engineRef.current) {
        engineRef.current = new AudioPitchEngine();
      }
      await engineRef.current.start();
      autoActivatedMicRef.current = true;
      setIsListening(true);
    } catch (err) {
      setIsListening(false);
      if (!isMicAccessIssue(err)) {
        console.warn('Microphone error:', err);
      }
      if (!options?.silent) {
        setHasMicPermissionError(true);
      }
    }
  };

  // Toggle audio detection loop
  const toggleListening = async () => {
    if (isListening) {
      userStoppedRef.current = true;
      if (engineRef.current) {
        engineRef.current.stop();
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      livePitchRef.current = null;
      setIsListening(false);
      setPitchResult(null);
      setAutoStringId(null);
    } else {
      userStoppedRef.current = false;
      await startListening({ silent: false });
    }
  };

  // Auto-start listening only if microphone permission is already granted (avoids Permission denied errors on boot)
  useEffect(() => {
    let active = true;
    let permissionStatus: PermissionStatus | null = null;

    const initMicIfGranted = async () => {
      if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
        return;
      }
      try {
        permissionStatus = await navigator.permissions.query({
          name: 'microphone' as PermissionName
        });
        if (!active) return;

        if (permissionStatus.state === 'granted' && !userStoppedRef.current) {
          await startListening({ silent: true });
        }

        permissionStatus.onchange = () => {
          if (!active || !permissionStatus) return;
          if (permissionStatus.state === 'granted' && !userStoppedRef.current) {
            startListening({ silent: true }).catch(() => undefined);
          } else if (permissionStatus.state === 'denied') {
            autoActivatedMicRef.current = false;
            setIsListening(false);
          }
        };
      } catch {
        // Permissions API for 'microphone' is unsupported in this browser; wait for user gesture
      }
    };

    initMicIfGranted();

    return () => {
      active = false;
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the microphone alive continuously on mobile once activated (resume AudioContext / recover stream)
  useEffect(() => {
    const check = () => {
      if (userStoppedRef.current) return;
      if (isListening) {
        engineRef.current?.keepAlive().catch(() => undefined);
      } else if (!hasMicPermissionError && autoActivatedMicRef.current) {
        startListening({ silent: true }).catch(() => undefined);
      }
    };

    const interval = window.setInterval(check, 1800);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    window.addEventListener('pointerdown', check);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
      window.removeEventListener('pointerdown', check);
    };
  }, [isListening, hasMicPermissionError]);

  const totalTransposition = (settings.transpositionSemitones || 0) + selectedCapoFret;

  // Full 60fps zero-lag continuous pitch analysis loop
  useEffect(() => {
    if (!isListening) return;

    let active = true;
    const transpositionFactor = Math.pow(2, totalTransposition / 12);

    const publish = (next: PitchDetectionResult, now: number) => {
      // Always push instantaneously to livePitchRef so the SVG needle animates at full 60fps
      livePitchRef.current = next;

      const prev = lastPublishedRef.current;
      const discreteChanged =
        !prev ||
        prev.note !== next.note ||
        prev.octave !== next.octave ||
        prev.inTune !== next.inTune ||
        prev.isHolding !== next.isHolding;

      // Throttle React text re-renders to ~15fps unless note/state changed, keeping digits readable and CPU cool
      if (!discreteChanged && now - lastUiPublishedAtRef.current < 65) {
        return;
      }
      if (
        !discreteChanged &&
        prev &&
        Math.abs(prev.cents - next.cents) < 0.3 &&
        Math.abs((prev.trendCentsPerSec || 0) - (next.trendCentsPerSec || 0)) < 4
      ) {
        return;
      }

      lastUiPublishedAtRef.current = now;
      lastPublishedRef.current = next;
      setPitchResult(next);
    };

    const findNearestString = (freq: number) => {
      let best: { str: InstrumentString; targetFreq: number; cents: number } | null = null;
      for (const str of currentInstrument.strings) {
        const targetFreq =
          getTemperamentFrequency(
            str.note,
            str.octave,
            settings.a4Frequency,
            settings.temperamentId,
            settings.temperamentRoot
          ) * transpositionFactor;
        const cents = 1200 * (Math.log(freq / targetFreq) / Math.LN2);
        if (!best || Math.abs(cents) < Math.abs(best.cents)) {
          best = { str, targetFreq, cents };
        }
      }
      return best;
    };

    const manualSelectedStr = selectedStringId
      ? currentInstrument.strings.find((s) => s.id === selectedStringId) || null
      : null;
    const manualHintFreq = manualSelectedStr
      ? getTemperamentFrequency(
          manualSelectedStr.note,
          manualSelectedStr.octave,
          settings.a4Frequency,
          settings.temperamentId,
          settings.temperamentRoot
        ) * transpositionFactor
      : undefined;

    const loop = (now: number) => {
      if (!active || !engineRef.current) return;
      animFrameRef.current = requestAnimationFrame(loop);

      const detected = engineRef.current.detectPitch(settings.sensitivity, manualHintFreq);

      if (!detected || detected.frequency <= 0) {
        livePitchRef.current = null;
        if (lastPublishedRef.current !== null) {
          lastPublishedRef.current = null;
          setPitchResult(null);
        }
        if (autoLockRef.current && now - lastSoundAtRef.current > 900) {
          autoLockRef.current = null;
          autoPendingRef.current = { id: null, count: 0 };
          setAutoStringId(null);
        }
        return;
      }
      lastSoundAtRef.current = now;

      let tuningString: InstrumentString | null = null;
      let targetFreq = 0;
      let cents = 0;

      if (manualSelectedStr && manualHintFreq) {
        tuningString = manualSelectedStr;
        targetFreq = manualHintFreq;
        cents = 1200 * (Math.log(detected.frequency / targetFreq) / Math.LN2);
      } else if (currentInstrument.strings.length > 0) {
        const nearest = findNearestString(detected.frequency);
        if (nearest && Math.abs(nearest.cents) <= 350) {
          const locked = autoLockRef.current;
          if (!locked || nearest.str.id === locked) {
            autoLockRef.current = nearest.str.id;
            autoPendingRef.current = { id: null, count: 0 };
          } else {
            const pending = autoPendingRef.current;
            const count = pending.id === nearest.str.id ? pending.count + 1 : 1;
            autoPendingRef.current = { id: nearest.str.id, count };
            if (count >= 2) {
              autoLockRef.current = nearest.str.id;
              autoPendingRef.current = { id: null, count: 0 };
            }
          }
          const lockedId = autoLockRef.current;
          const lockedStr = currentInstrument.strings.find((s) => s.id === lockedId) || nearest.str;
          setAutoStringId((prev) => (prev !== lockedStr.id ? lockedStr.id : prev));
          tuningString = lockedStr;
          targetFreq =
            getTemperamentFrequency(
              lockedStr.note,
              lockedStr.octave,
              settings.a4Frequency,
              settings.temperamentId,
              settings.temperamentRoot
            ) * transpositionFactor;
          cents = 1200 * (Math.log(detected.frequency / targetFreq) / Math.LN2);
        }
      }

      if (tuningString) {
        const inTune = Math.abs(cents) <= settings.toleranceCents;
        const str = tuningString;

        if (inTune && !detected.isHolding) {
          setTunedStringIds((prev) => {
            if (prev.has(str.id)) return prev;
            const next = new Set(prev);
            next.add(str.id);
            return next;
          });
        }

        if (!detected.isHolding) {
          sessionStringRecordsRef.current.set(str.id, {
            stringId: str.id,
            stringName: str.name,
            note: str.note,
            octave: str.octave,
            measuredFrequency: detected.frequency,
            targetFrequency: targetFreq,
            centsDeviation: cents
          });
          const currSize = sessionStringRecordsRef.current.size;
          setRecordsCount((prev) => (prev !== currSize ? currSize : prev));
        }

        publish(
          {
            frequency: detected.frequency,
            note: str.note,
            octave: str.octave,
            cents,
            targetFrequency: targetFreq,
            clarity: detected.clarity,
            volume: detected.volumeRms,
            inTune,
            solfege: SOLFEGE_MAP[str.note] || str.note,
            displayNote:
              settings.notation === 'solfege' ? SOLFEGE_MAP[str.note] || str.note : str.note,
            isHolding: detected.isHolding,
            trendCentsPerSec: detected.trendCentsPerSec
          },
          now
        );
        return;
      }

      // Chromatic mode
      const pitch = frequencyToPitch(
        detected.frequency,
        settings.a4Frequency,
        settings.temperamentId,
        settings.temperamentRoot
      );
      if (!pitch) return;

      let noteToDisplay = pitch.note;
      if (totalTransposition !== 0) {
        noteToDisplay = transposeNote(pitch.note, -totalTransposition);
      }
      const inTune = Math.abs(pitch.cents) <= settings.toleranceCents;

      publish(
        {
          frequency: detected.frequency,
          note: noteToDisplay,
          octave: pitch.octave,
          cents: pitch.cents,
          targetFrequency: pitch.targetFrequency,
          clarity: detected.clarity,
          volume: detected.volumeRms,
          inTune,
          solfege: SOLFEGE_MAP[noteToDisplay] || noteToDisplay,
          displayNote:
            settings.notation === 'solfege'
              ? SOLFEGE_MAP[noteToDisplay] || noteToDisplay
              : noteToDisplay,
          isHolding: detected.isHolding,
          trendCentsPerSec: detected.trendCentsPerSec
        },
        now
      );
    };

    animFrameRef.current = requestAnimationFrame(loop);

    return () => {
      active = false;
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [
    isListening,
    settings.sensitivity,
    settings.a4Frequency,
    settings.temperamentId,
    settings.temperamentRoot,
    settings.toleranceCents,
    settings.notation,
    settings.transpositionSemitones,
    selectedCapoFret,
    totalTransposition,
    selectedStringId,
    currentInstrument
  ]);

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.stop();
      }
      toneGenerator.stopTone();
    };
  }, []);

  // Initialize Google Auth, listen for Drive restores, & quiet startup GitHub Release check
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (profile, tokenReady) => {
        setGoogleUser(profile);
        setHasDriveToken(tokenReady);
      },
      () => {
        setGoogleUser(null);
        setHasDriveToken(false);
      }
    );

    const handleDataRestored = (e: Event) => {
      const detail = (e as CustomEvent<DataRestoredEventDetail>).detail;
      if (!detail) return;
      if (detail.settings) {
        setSettings((prev) => {
          const merged = { ...prev, ...detail.settings };
          try {
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // Ignore
          }
          return merged;
        });
      }
      if (detail.currentInstrumentId) {
        const found = getAllInstruments().find((i) => i.id === detail.currentInstrumentId);
        if (found) {
          setCurrentInstrument(found);
          try {
            localStorage.setItem(INSTRUMENT_STORAGE_KEY, found.id);
          } catch {
            // Ignore
          }
        }
      }
    };

    window.addEventListener('accordia:data-restored', handleDataRestored);

    if (getConfiguredGithubRepo()) {
      checkGithubReleaseUpdate()
        .then((info) => {
          if (info.hasUpdate) {
            setAvailableGithubUpdate(info);
          }
        })
        .catch(() => {
          // Offline or no GitHub release yet
        });
    }

    return () => {
      unsubscribe();
      window.removeEventListener('accordia:data-restored', handleDataRestored);
    };
  }, []);

  // Quick Google Drive connect & automatic restore from top header
  const handleQuickGoogleConnect = async () => {
    if (googleUser && hasDriveToken) {
      setIsSettingsOpen(true);
      return;
    }
    setIsGoogleSyncing(true);
    setDriveRestoreNotice(null);
    try {
      const res = await signInWithGoogleDrive();
      setGoogleUser(res.user);
      setHasDriveToken(true);
      setDriveRestoreNotice({
        type: 'info',
        message: 'Connecté à Google Drive. Restauration automatique des données...'
      });

      const autoRes = await autoRestoreFromDriveOnLogin(settings, currentInstrument.id, res.accessToken);
      if (autoRes.restored && autoRes.result) {
        setDriveRestoreNotice({
          type: 'success',
          message: `Restauré automatiquement : ${autoRes.result.songsCount} tab(s), ${autoRes.result.recordingsCount} enregistrement(s), ${autoRes.result.instrumentsCount} accordage(s).`
        });
      } else {
        setDriveRestoreNotice({
          type: 'info',
          message: `Connecté (${res.user.email || 'Google'}). Aucune sauvegarde Drive existante trouvée.`
        });
      }
      window.setTimeout(() => setDriveRestoreNotice(null), 6000);
    } catch (err: any) {
      setDriveRestoreNotice({
        type: 'error',
        message: err?.message || 'Connexion Google Drive annulée ou échouée.'
      });
      window.setTimeout(() => setDriveRestoreNotice(null), 6000);
    } finally {
      setIsGoogleSyncing(false);
    }
  };

  // Simulator helper
  const handleSimulateSound = () => {
    const baseFreq = 440;
    const testFreq = baseFreq * Math.pow(2, -5 / 1200);

    toneGenerator.playTone(testFreq, 2000, 'acoustic', 0.5);

    const flatRes: PitchDetectionResult = {
      frequency: testFreq,
      note: 'A',
      octave: 4,
      cents: -5,
      targetFrequency: 440,
      clarity: 0.95,
      volume: 0.08,
      inTune: false,
      solfege: 'La',
      displayNote: settings.notation === 'solfege' ? 'La' : 'A',
      trendCentsPerSec: 8
    };
    livePitchRef.current = flatRes;
    setPitchResult(flatRes);

    setTimeout(() => {
      const tuneRes: PitchDetectionResult = {
        frequency: 440.1,
        note: 'A',
        octave: 4,
        cents: 0.3,
        targetFrequency: 440,
        clarity: 0.99,
        volume: 0.07,
        inTune: true,
        solfege: 'La',
        displayNote: settings.notation === 'solfege' ? 'La' : 'A',
        trendCentsPerSec: 0
      };
      livePitchRef.current = tuneRes;
      setPitchResult(tuneRes);
    }, 1100);
  };

  // Route bottom tab clicks — seamlessly switch between main tabs while keeping BottomTabBar always visible
  const handleTabChange = (tab: TabId) => {
    setActiveTab(tab);

    const isMainTab =
      tab === 'tuner' ||
      tab === 'chords' ||
      tab === 'chordChart' ||
      tab === 'scales' ||
      tab === 'songTabs' ||
      tab === 'recorder';

    if (isMainTab) {
      setIsChordLibraryOpen(tab === 'chords');
      setIsUltimateChartOpen(tab === 'chordChart' || tab === 'scales');
      setIsSongTabsOpen(tab === 'songTabs');
      setIsLiveSessionRecorderOpen(tab === 'recorder');
      return;
    }

    if (tab === 'instruments') {
      setIsInstrumentSheetOpen(true);
    } else if (tab === 'journal') {
      setIsJournalSheetOpen(true);
    } else if (tab === 'transposition') {
      setIsTranspositionSheetOpen(true);
    } else if (tab === 'temperaments') {
      setIsTemperamentSheetOpen(true);
    }
  };

  return (
    <div className="min-h-dvh text-neutral-100 flex flex-col font-sans antialiased overflow-x-hidden">
      {/* Main Tuner Stage */}
      <main className="flex-1 flex flex-col">
        <TunerDisplay
          isListening={isListening}
          onToggleListening={toggleListening}
          pitchResult={pitchResult}
          livePitchRef={livePitchRef}
          settings={settings}
          currentInstrument={currentInstrument}
          selectedStringId={selectedStringId}
          autoStringId={autoStringId}
          onSelectString={setSelectedStringId}
          tunedStringIds={tunedStringIds}
          onPlayStringReference={handlePlayStringReference}
          onOpenInstrumentSheet={() => setIsInstrumentSheetOpen(true)}
          onOpenTemperamentSheet={() => setIsTemperamentSheetOpen(true)}
          onOpenTranspositionSheet={() => setIsTranspositionSheetOpen(true)}
          onOpenToneGenSheet={() => setIsToneGenSheetOpen(true)}
          onOpenJournalSheet={() => setIsJournalSheetOpen(true)}
          onOpenChordLibrary={() => setIsChordLibraryOpen(true)}
          onOpenChordChart={() => setIsUltimateChartOpen(true)}
          onOpenScaleLibrary={() => setIsUltimateChartOpen(true)}
          onOpenStudio={() => setIsLiveSessionRecorderOpen(true)}
          onOpenMetronome={() => setIsMetronomeOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onSaveCurrentSession={handleSaveCurrentSession}
          canSaveCurrentSession={recordsCount > 0}
          hasMicPermissionError={hasMicPermissionError}
          onSimulateSound={handleSimulateSound}
          selectedCapoFret={selectedCapoFret}
          mediaStream={engineRef.current ? engineRef.current.getMediaStream() : null}
          googleUser={googleUser}
          hasDriveToken={hasDriveToken}
          isGoogleSyncing={isGoogleSyncing}
          onQuickGoogleConnect={handleQuickGoogleConnect}
          driveRestoreNotice={driveRestoreNotice}
          onDismissDriveNotice={() => setDriveRestoreNotice(null)}
          hasUpdateAvailable={Boolean(availableGithubUpdate?.hasUpdate)}
          offlineSync={offlineSync}
        />
      </main>

      <MetronomeSheet isOpen={isMetronomeOpen} onClose={() => setIsMetronomeOpen(false)} />

      <LiveSessionRecorderSheet
        isOpen={isLiveSessionRecorderOpen}
        onClose={() => {
          setIsLiveSessionRecorderOpen(false);
          setActiveTab('tuner');
        }}
        notation={settings.notation}
        instrumentName={currentInstrument.name}
        mediaStream={engineRef.current ? engineRef.current.getMediaStream() : null}
        audioContext={engineRef.current ? engineRef.current.getAudioContext() : null}
      />

      <ChordLibrarySheet
        isOpen={isChordLibraryOpen}
        onClose={() => {
          setIsChordLibraryOpen(false);
          setActiveTab('tuner');
        }}
        notation={settings.notation}
        a4Frequency={settings.a4Frequency}
        initialInstrument={
          currentInstrument.category === 'bass'
            ? 'bass'
            : currentInstrument.id.includes('ukulele')
            ? 'ukulele'
            : 'guitar'
        }
      />

      <InstrumentSheet
        currentInstrument={currentInstrument}
        onSelectInstrument={handleSelectInstrument}
        notation={settings.notation}
        onOpenCustomModal={() => {
          setIsInstrumentSheetOpen(false);
          setIsCustomModalOpen(true);
        }}
        isOpen={isInstrumentSheetOpen}
        onClose={() => {
          setIsInstrumentSheetOpen(false);
          setActiveTab('tuner');
        }}
      />

      <CustomTuningModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onSave={handleSaveCustomTuning}
        notation={settings.notation}
      />

      <TuningLogSheet
        isOpen={isJournalSheetOpen}
        onClose={() => {
          setIsJournalSheetOpen(false);
          setActiveTab('tuner');
        }}
        notation={settings.notation}
        onSaveCurrentSession={handleSaveCurrentSession}
        canSaveCurrentSession={recordsCount > 0}
      />

      <KeyConversionSheet
        isOpen={isTranspositionSheetOpen}
        onClose={() => {
          setIsTranspositionSheetOpen(false);
          setActiveTab('tuner');
        }}
        notation={settings.notation}
        activeTranspositionInstrumentId={settings.transpositionInstrumentId || 'concert-c'}
        onSelectTranspositionInstrument={handleSelectTranspositionInstrument}
        selectedCapoFret={selectedCapoFret}
        onSelectCapoFret={setSelectedCapoFret}
      />

      <TemperamentsSheet
        currentTemperamentId={settings.temperamentId}
        onSelectTemperament={(id) => handleUpdateSettings({ temperamentId: id })}
        rootNote={settings.temperamentRoot}
        onSelectRootNote={(root) => handleUpdateSettings({ temperamentRoot: root })}
        notation={settings.notation}
        a4Frequency={settings.a4Frequency}
        isOpen={isTemperamentSheetOpen}
        onClose={() => {
          setIsTemperamentSheetOpen(false);
          setActiveTab('tuner');
        }}
      />

      <ToneGeneratorSheet
        notation={settings.notation}
        a4Frequency={settings.a4Frequency}
        temperamentId={settings.temperamentId}
        temperamentRoot={settings.temperamentRoot}
        isOpen={isToneGenSheetOpen}
        onClose={() => {
          setIsToneGenSheetOpen(false);
        }}
      />

      <SettingsSheet
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        currentInstrumentId={currentInstrument.id}
        onSelectInstrumentId={handleSelectInstrumentById}
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        googleUser={googleUser}
        hasDriveToken={hasDriveToken}
        onGoogleAuthUpdated={(user, tokenReady) => {
          setGoogleUser(user);
          setHasDriveToken(tokenReady);
        }}
        initialAvailableUpdate={availableGithubUpdate}
        offlineSync={offlineSync}
      />

      <ScaleLibrarySheet
        isOpen={isScaleLibraryOpen}
        onClose={() => {
          setIsScaleLibraryOpen(false);
          setActiveTab('tuner');
        }}
        currentInstrument={currentInstrument}
        notation={settings.notation}
        a4Frequency={settings.a4Frequency}
      />

      <UltimateChordChartSheet
        isOpen={isUltimateChartOpen}
        onClose={() => {
          setIsUltimateChartOpen(false);
          setActiveTab('tuner');
        }}
        a4Frequency={settings.a4Frequency}
        notation={settings.notation}
      />

      <SongTabsSheet
        isOpen={isSongTabsOpen}
        onClose={() => {
          setIsSongTabsOpen(false);
          setActiveTab('tuner');
        }}
        a4Frequency={settings.a4Frequency}
        googleUser={googleUser}
        hasDriveToken={hasDriveToken}
        onGoogleAuthUpdated={(user, tokenReady) => {
          setGoogleUser(user);
          setHasDriveToken(tokenReady);
        }}
        settings={settings}
        currentInstrumentId={currentInstrument.id}
      />

      <BottomTabBar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />
    </div>
  );
}
