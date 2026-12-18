import React, { useState, useEffect, useRef } from 'react';
import { NoteName, NotationSystem } from '../types/tuner';
import { realtimeChordDetector, LiveChordResult } from '../utils/chordDetector';
import { ChordFretboardDiagram } from './ChordFretboardDiagram';
import { getChordDetails, ChordInstrumentId } from '../utils/chordDatabase';
import { 
  sessionRecorderDB, 
  MusicSessionRecord, 
  RecordedChordEvent 
} from '../utils/sessionRecorderStorage';
import { 
  Mic, 
  MicOff, 
  Square, 
  Play, 
  Pause, 
  RotateCcw, 
  Download, 
  Trash2, 
  Sparkles, 
  Music, 
  Radio, 
  Layers, 
  Share2, 
  Copy, 
  Check, 
  Clock, 
  Flame, 
  Activity, 
  X,
  Volume2
} from 'lucide-react';
import { SOLFEGE_MAP } from '../utils/temperaments';

interface LiveSessionRecorderSheetProps {
  isOpen: boolean;
  onClose: () => void;
  notation: NotationSystem;
  instrumentName: string;
  mediaStream: MediaStream | null;
  audioContext: AudioContext | null;
}

export const LiveSessionRecorderSheet: React.FC<LiveSessionRecorderSheetProps> = ({
  isOpen,
  onClose,
  notation,
  instrumentName,
  mediaStream: externalMediaStream,
  audioContext: externalAudioContext
}) => {
  // Audio state
  const [internalStream, setInternalStream] = useState<MediaStream | null>(null);
  const [isAudioRunning, setIsAudioRunning] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);

  // Live chord detection state
  const [liveChord, setLiveChord] = useState<LiveChordResult | null>(null);
  const [liveChroma, setLiveChroma] = useState<number[]>(new Array(12).fill(0));
  const [audioLevel, setAudioLevel] = useState<number>(0);

  // Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [recordedChordEvents, setRecordedChordEvents] = useState<RecordedChordEvent[]>([]);

  // Saved sessions list
  const [sessions, setSessions] = useState<MusicSessionRecord[]>([]);
  const [playingSessionId, setPlayingSessionId] = useState<string | null>(null);
  const [copiedProgression, setCopiedProgression] = useState<boolean>(false);

  // References
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const internalCtxRef = useRef<AudioContext | null>(null);
  const lastLoggedChordRef = useRef<string | null>(null);

  // Load saved sessions on mount
  useEffect(() => {
    setSessions(sessionRecorderDB.getSessionsList());
  }, []);

  // Map instrument category to chord diagram instrument
  const chordInstrument: ChordInstrumentId = instrumentName.toLowerCase().includes('bass')
    ? 'bass'
    : instrumentName.toLowerCase().includes('ukulele')
    ? 'ukulele'
    : instrumentName.toLowerCase().includes('piano')
    ? 'piano'
    : 'guitar';

  // Setup live audio analysis
  const startLiveAudioAnalysis = async () => {
    try {
      setMicError(null);
      let stream = externalMediaStream || internalStream;
      if (!stream) {
        if (!navigator.mediaDevices?.getUserMedia) {
          setMicError('Microphone indisponible dans cet environnement.');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        });
        setInternalStream(stream);
      }

      let ctx = externalAudioContext || internalCtxRef.current;
      if (!ctx || ctx.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AudioCtx();
        internalCtxRef.current = ctx;
      }

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096; // High frequency resolution for accurate chord detection
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      analyserRef.current = analyser;

      realtimeChordDetector.setup(analyser, ctx.sampleRate);
      setIsAudioRunning(true);

      // Start live analysis loop
      let active = true;
      const loop = () => {
        if (!active) return;

        const result = realtimeChordDetector.detectChord(notation);
        if (result) {
          setLiveChord(result);
          setLiveChroma(result.chroma);
          setAudioLevel(Math.min(1, result.volumeRms * 15));

          // If currently recording and chord changed, append to session chord timeline
          if (isRecording && result.symbol !== lastLoggedChordRef.current && result.confidence > 0.65) {
            lastLoggedChordRef.current = result.symbol;
            const m = Math.floor(recordingSeconds / 60);
            const s = recordingSeconds % 60;
            const timeFormatted = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;

            setRecordedChordEvents((prev) => [
              ...prev,
              {
                timeSec: recordingSeconds,
                timeFormatted,
                chordSymbol: result.symbol,
                chordName: result.chordName,
                confidence: result.confidence
              }
            ]);
          }
        } else {
          setAudioLevel((prev) => Math.max(0, prev * 0.85));
        }

        animFrameRef.current = requestAnimationFrame(loop);
      };

      animFrameRef.current = requestAnimationFrame(loop);
    } catch (err: unknown) {
      console.warn('Audio capture unavailable:', err);
      setMicError('Veuillez autoriser l\'accès au microphone pour détecter les accords.');
    }
  };

  // Auto-start analysis when sheet opens
  useEffect(() => {
    if (isOpen) {
      startLiveAudioAnalysis();
    } else {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    }

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isOpen, externalMediaStream, notation]);

  // Start Session Recording
  const handleStartSessionRecord = async () => {
    try {
      let stream = externalMediaStream || internalStream;
      if (!stream) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setInternalStream(stream);
      }

      audioChunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const sessionId = `session_${Date.now()}`;
        await sessionRecorderDB.saveAudioTake(sessionId, blob);

        const newSession: MusicSessionRecord = {
          id: sessionId,
          title: `Séance Musique ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          createdAt: new Date().toISOString(),
          durationSec: recordingSeconds || 5,
          instrumentName,
          detectedChords: recordedChordEvents,
          audioMimeType: mimeType
        };

        sessionRecorderDB.saveSessionMetadata(newSession);
        setSessions(sessionRecorderDB.getSessionsList());
        setIsRecording(false);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(200);
      setIsRecording(true);
      setRecordingSeconds(0);
      setRecordedChordEvents([]);
      lastLoggedChordRef.current = null;

      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      console.error('Failed to start session recording', err);
    }
  };

  // Stop Session Recording
  const handleStopSessionRecord = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  // Play a saved session take
  const handlePlaySavedSession = async (session: MusicSessionRecord) => {
    if (playingSessionId === session.id) {
      if (audioElementRef.current) {
        audioElementRef.current.pause();
      }
      setPlayingSessionId(null);
      return;
    }

    const blob = await sessionRecorderDB.getAudioTake(session.id);
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    if (audioElementRef.current) {
      audioElementRef.current.pause();
    }

    const audio = new Audio(url);
    audioElementRef.current = audio;
    audio.onended = () => {
      setPlayingSessionId(null);
      URL.revokeObjectURL(url);
    };

    audio.play().then(() => {
      setPlayingSessionId(session.id);
    }).catch(console.error);
  };

  // Download take as audio file
  const handleDownloadSession = async (session: MusicSessionRecord) => {
    const blob = await sessionRecorderDB.getAudioTake(session.id);
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.title.replace(/\s+/g, '_')}.webm`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Delete take
  const handleDeleteSession = (id: string) => {
    if (playingSessionId === id && audioElementRef.current) {
      audioElementRef.current.pause();
      setPlayingSessionId(null);
    }
    sessionRecorderDB.deleteSession(id);
    setSessions(sessionRecorderDB.getSessionsList());
  };

  // Copy chord progression text
  const handleCopyProgression = () => {
    if (recordedChordEvents.length === 0) return;
    const text = recordedChordEvents
      .map((e) => `[${e.timeFormatted}] ${e.chordSymbol} (${e.chordName})`)
      .join(' ➔ ');
    navigator.clipboard.writeText(text);
    setCopiedProgression(true);
    setTimeout(() => setCopiedProgression(false), 2500);
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  // Active chord diagram data if chord detected
  const activeChordDetails = liveChord
    ? getChordDetails(liveChord.root, liveChord.quality, notation)
    : null;
  const activeVoicing = activeChordDetails
    ? activeChordDetails.voicings[chordInstrument]?.[0]
    : null;

  const CHROMATIC_SCALE: NoteName[] = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-neutral-900 border-t sm:border border-neutral-800 rounded-t-3xl sm:rounded-3xl w-full max-w-xl max-h-[95vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <Radio className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>Studio & Détection d'Accords</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono font-semibold">
                  Live
                </span>
              </h2>
              <p className="text-xs text-neutral-400">
                Reconnaissance d'accords en direct et enregistrement de séances
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {micError && (
            <div className="p-3 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-xs text-amber-200">
              {micError}
            </div>
          )}

          {/* 1. LIVE CHORD DETECTION MONITOR CARD */}
          <div className="p-4 rounded-3xl bg-neutral-950 border border-neutral-800 shadow-xl relative overflow-hidden">
            {/* Audio VU bar */}
            <div className="absolute top-0 left-0 right-0 h-1 bg-neutral-800">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-all duration-75"
                style={{ width: `${Math.min(100, audioLevel * 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${audioLevel > 0.05 ? 'bg-emerald-400 animate-pulse' : 'bg-neutral-600'}`} />
                <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                  Accord détecté en direct
                </span>
              </div>

              {liveChord && (
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Confiance : {Math.round(liveChord.confidence * 100)}%
                </span>
              )}
            </div>

            {/* Big Chord Center Display */}
            {liveChord ? (
              <div className="text-center py-2">
                <div className="text-4xl sm:text-5xl font-black font-mono text-white tracking-tight">
                  {liveChord.symbol}
                </div>
                <div className="text-sm font-semibold text-emerald-400 mt-1">
                  {liveChord.chordName}
                </div>
                <div className="text-xs font-mono text-neutral-400 mt-1 flex items-center justify-center gap-2">
                  <span>Notes : {liveChord.notes.map(n => notation === 'solfege' ? SOLFEGE_MAP[n] : n).join(' - ')}</span>
                  {liveChord.bassNote && (
                    <span>· Basse : {notation === 'solfege' ? SOLFEGE_MAP[liveChord.bassNote] : liveChord.bassNote}</span>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center py-6 text-neutral-500">
                <Music className="w-8 h-8 mx-auto mb-2 opacity-40 animate-pulse" />
                <span className="text-xs font-medium block">
                  Jouez un accord sur votre instrument pour le détecter...
                </span>
                <span className="text-[10px] opacity-60 block mt-0.5">
                  Microphone à l'écoute en temps réel
                </span>
              </div>
            )}

            {/* Chromagram Equalizer Bars (12 chromatic degrees C to B) */}
            <div className="mt-3 pt-3 border-t border-neutral-850">
              <div className="flex items-end justify-between gap-1 h-12 px-1">
                {CHROMATIC_SCALE.map((note, idx) => {
                  const val = liveChroma[idx] || 0;
                  const isChordNote = liveChord ? liveChord.notes.includes(note) : false;
                  const label = notation === 'solfege' ? SOLFEGE_MAP[note] : note;

                  return (
                    <div key={note} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                      <div
                        className={`w-full rounded-t transition-all duration-75 ${
                          isChordNote
                            ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50'
                            : val > 0.3
                            ? 'bg-sky-500/80'
                            : 'bg-neutral-800'
                        }`}
                        style={{ height: `${Math.max(4, val * 100)}%` }}
                      />
                      <span className={`text-[8px] font-mono leading-none ${isChordNote ? 'text-emerald-300 font-bold' : 'text-neutral-500'}`}>
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. MASTER RECORDING DECK */}
          <div className="p-4 rounded-3xl bg-neutral-950/80 border border-neutral-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={isRecording ? handleStopSessionRecord : handleStartSessionRecord}
                className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shadow-xl active:scale-95 ${
                  isRecording
                    ? 'bg-rose-500 text-white animate-pulse ring-4 ring-rose-500/30'
                    : 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30'
                }`}
                title={isRecording ? "Arrêter la séance" : "Enregistrer la séance de musique"}
              >
                {isRecording ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-6 h-6" />}
              </button>

              <div>
                <span className="text-xs uppercase font-mono font-bold tracking-wider block text-white">
                  {isRecording ? 'Enregistrement de séance' : 'Prêt à enregistrer'}
                </span>
                <span className="text-lg font-mono font-bold text-rose-400">
                  {formatTimer(recordingSeconds)}
                </span>
              </div>
            </div>

            <div className="text-right">
              <span className="text-[10px] text-neutral-500 font-mono block">Instrument</span>
              <span className="text-xs font-semibold text-neutral-300">{instrumentName}</span>
            </div>
          </div>

          {/* 3. LIVE CHORD PROGRESSION TIMELINE */}
          {recordedChordEvents.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-neutral-300 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>Grille d'accords détectée ({recordedChordEvents.length})</span>
                </span>

                <button
                  onClick={handleCopyProgression}
                  className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white px-2 py-1 rounded bg-neutral-900 border border-neutral-800"
                >
                  {copiedProgression ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedProgression ? 'Copié !' : 'Copier la grille'}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none">
                {recordedChordEvents.map((evt, i) => (
                  <div
                    key={i}
                    className="p-2 rounded-xl bg-neutral-900 border border-neutral-800 shrink-0 text-center min-w-[70px]"
                  >
                    <span className="text-xs font-bold font-mono text-emerald-300 block">
                      {evt.chordSymbol}
                    </span>
                    <span className="text-[9px] font-mono text-neutral-500 block mt-0.5">
                      {evt.timeFormatted}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. SAVED SESSIONS LIBRARY */}
          <div>
            <span className="text-xs font-bold text-neutral-400 uppercase font-mono block mb-2">
              Prises & Séances Enregistrées ({sessions.length})
            </span>

            {sessions.length === 0 ? (
              <div className="p-4 rounded-2xl bg-neutral-950/60 border border-neutral-850 text-center text-xs text-neutral-500">
                Aucune séance enregistrée pour l'instant. Démarrez l'enregistrement ci-dessus !
              </div>
            ) : (
              <div className="space-y-2">
                {sessions.map((session) => {
                  const isPlayingThis = playingSessionId === session.id;

                  return (
                    <div
                      key={session.id}
                      className="p-3 rounded-2xl bg-neutral-950 border border-neutral-800 hover:border-neutral-700 transition-all flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            onClick={() => handlePlaySavedSession(session)}
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                              isPlayingThis
                                ? 'bg-emerald-500 text-neutral-950'
                                : 'bg-neutral-850 hover:bg-neutral-800 text-neutral-200'
                            }`}
                          >
                            {isPlayingThis ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                          </button>

                          <div className="truncate">
                            <span className="text-xs font-bold text-white block truncate">
                              {session.title}
                            </span>
                            <span className="text-[10px] text-neutral-500 font-mono block">
                              {new Date(session.createdAt).toLocaleDateString()} · {formatTimer(session.durationSec)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleDownloadSession(session)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-sky-300 hover:bg-neutral-900"
                            title="Télécharger l'enregistrement audio"
                          >
                            <Download className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleDeleteSession(session.id)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-500 hover:text-rose-400 hover:bg-neutral-900"
                            title="Supprimer la prise"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Display detected chords if any */}
                      {session.detectedChords && session.detectedChords.length > 0 && (
                        <div className="flex items-center gap-1 overflow-x-auto pt-1 border-t border-neutral-900">
                          <span className="text-[9px] font-mono text-neutral-500 shrink-0 mr-1">
                            Accords :
                          </span>
                          {session.detectedChords.slice(0, 8).map((c, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 rounded bg-neutral-900 text-emerald-400 font-mono text-[9px] border border-neutral-800 shrink-0 font-bold"
                            >
                              {c.chordSymbol}
                            </span>
                          ))}
                          {session.detectedChords.length > 8 && (
                            <span className="text-[9px] font-mono text-neutral-500">
                              +{session.detectedChords.length - 8}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-neutral-800 flex items-center justify-between text-xs text-neutral-500 font-mono">
          <span>Détection temps réel FFT 4096 bins</span>
          <span>{instrumentName}</span>
        </div>
      </div>
    </div>
  );
};
