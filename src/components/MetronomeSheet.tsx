import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  metronomeEngine, 
  MetronomeSound, 
  Subdivision 
} from '../utils/metronomeEngine';
import { 
  Play, 
  Pause, 
  X, 
  Volume2, 
  Minus, 
  Plus, 
  HandMetal, 
  Sparkles, 
  Activity, 
  Clock, 
  RotateCcw,
  Sliders,
  ChevronDown
} from 'lucide-react';

interface MetronomeSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

interface TimeSignaturePreset {
  label: string;
  beats: number;
  unit: number;
  description: string;
}

const TIME_SIGNATURE_PRESETS: TimeSignaturePreset[] = [
  { label: '4/4', beats: 4, unit: 4, description: 'Standard / Pop / Rock' },
  { label: '3/4', beats: 3, unit: 4, description: 'Valse / Ballade' },
  { label: '2/4', beats: 2, unit: 4, description: 'Marche / Polka' },
  { label: '6/8', beats: 6, unit: 8, description: 'Ternaire / Blues' },
  { label: '5/4', beats: 5, unit: 4, description: 'Asymétrique / Jazz' },
  { label: '7/8', beats: 7, unit: 8, description: 'Balkan / Progressif' },
  { label: '1/4', beats: 1, unit: 4, description: 'Pulsation pure' }
];

const SOUND_OPTIONS: { id: MetronomeSound; label: string; sub: string; icon: string }[] = [
  { id: 'wood', label: 'Bois / Clave', sub: 'Acoustique chaud', icon: '🪵' },
  { id: 'mechanical', label: 'Mécanique', sub: 'Balancier vintage', icon: '⚙️' },
  { id: 'digital', label: 'Digital Studio', sub: 'Bip DAW moderne', icon: '🎛️' },
  { id: 'drumsticks', label: 'Baguettes', sub: 'Frappe de batterie', icon: '🥁' }
];

const SUBDIVISION_OPTIONS: { value: Subdivision; label: string; notation: string }[] = [
  { value: 1, label: 'Noires', notation: '♩' },
  { value: 2, label: 'Croches', notation: '♫' },
  { value: 3, label: 'Triolets', notation: '3' },
  { value: 4, label: 'Doubles', notation: '♬' }
];

export const MetronomeSheet: React.FC<MetronomeSheetProps> = ({
  isOpen,
  onClose
}) => {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [bpm, setBpm] = useState<number>(120);
  const [selectedSignature, setSelectedSignature] = useState<TimeSignaturePreset>(TIME_SIGNATURE_PRESETS[0]);
  const [subdivision, setSubdivision] = useState<Subdivision>(1);
  const [sound, setSound] = useState<MetronomeSound>('wood');
  const [volume, setVolume] = useState<number>(0.85);

  // Active beat flash state
  const [activeBeat, setActiveBeat] = useState<number>(-1);
  const [isAccentFlash, setIsAccentFlash] = useState<boolean>(false);

  // Tap tempo state
  const tapTimesRef = useRef<number[]>([]);

  // Update metronome engine settings
  useEffect(() => {
    metronomeEngine.setBpm(bpm);
  }, [bpm]);

  useEffect(() => {
    metronomeEngine.setTimeSignature(selectedSignature.beats, selectedSignature.unit);
  }, [selectedSignature]);

  useEffect(() => {
    metronomeEngine.setSubdivision(subdivision);
  }, [subdivision]);

  useEffect(() => {
    metronomeEngine.setSound(sound);
  }, [sound]);

  useEffect(() => {
    metronomeEngine.setVolume(volume);
  }, [volume]);

  // Synchronized visual beat flash
  useEffect(() => {
    metronomeEngine.setOnBeatCallback((beatIdx, isAccent, isSub) => {
      if (!isSub) {
        setActiveBeat(beatIdx);
        setIsAccentFlash(isAccent);
      }
    });

    return () => {
      metronomeEngine.setOnBeatCallback(() => {});
    };
  }, []);

  // Keyboard shortcut (Space to toggle)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isOpen && e.code === 'Space' && e.target === document.body) {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPlaying]);

  // Handle play/stop
  const handleTogglePlay = () => {
    const nextState = metronomeEngine.toggle();
    setIsPlaying(nextState);
    if (!nextState) {
      setActiveBeat(-1);
      setIsAccentFlash(false);
    }
  };

  const handleClose = () => {
    if (isPlaying) {
      metronomeEngine.stop();
      setIsPlaying(false);
      setActiveBeat(-1);
    }
    onClose();
  };

  // Tap tempo handler
  const handleTapTempo = () => {
    const now = performance.now();
    const taps = tapTimesRef.current;

    // Reset if last tap was more than 2.5 seconds ago
    if (taps.length > 0 && now - taps[taps.length - 1] > 2500) {
      taps.length = 0;
    }

    taps.push(now);
    if (taps.length > 5) {
      taps.shift();
    }

    if (taps.length >= 2) {
      let totalInterval = 0;
      for (let i = 1; i < taps.length; i++) {
        totalInterval += taps[i] - taps[i - 1];
      }
      const avgIntervalMs = totalInterval / (taps.length - 1);
      const computedBpm = Math.round(60000 / avgIntervalMs);
      const clampedBpm = Math.max(30, Math.min(280, computedBpm));
      setBpm(clampedBpm);
    }
  };

  // Italian tempo label
  const getTempoTerm = (tempo: number) => {
    if (tempo < 45) return 'Grave';
    if (tempo < 60) return 'Largo';
    if (tempo < 66) return 'Larghetto';
    if (tempo < 76) return 'Adagio';
    if (tempo < 108) return 'Andante';
    if (tempo < 120) return 'Moderato';
    if (tempo < 156) return 'Allegro';
    if (tempo < 176) return 'Vivace';
    if (tempo < 200) return 'Presto';
    return 'Prestissimo';
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-lg lg:max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>Métronome</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-semibold">
                  {selectedSignature.label}
                </span>
              </h2>
              <p className="text-xs text-neutral-400">
                {getTempoTerm(bpm)} · {selectedSignature.description}
              </p>
            </div>
          </div>

          <button
            onClick={handleClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. VISUAL BEAT PULSE DISPLAY */}
          <div className="p-4 rounded-3xl bg-neutral-950 border border-neutral-800 flex flex-col items-center justify-center">
            {/* Beat indicators row */}
            <div className="flex items-center justify-center gap-2.5 py-2 w-full max-w-xs">
              {Array.from({ length: selectedSignature.beats }).map((_, idx) => {
                const isActive = activeBeat === idx;
                const isFirstBeat = idx === 0;

                return (
                  <div
                    key={idx}
                    className="flex-1 flex flex-col items-center gap-1.5 transition-all duration-75"
                  >
                    <div
                      className={`w-full aspect-square max-w-[52px] rounded-2xl border flex items-center justify-center font-mono font-bold transition-all duration-75 ${
                        isActive
                          ? isFirstBeat
                            ? 'bg-rose-500 border-rose-400 text-white scale-110 shadow-lg shadow-rose-500/50 ring-4 ring-rose-500/20'
                            : 'bg-amber-400 border-amber-300 text-neutral-950 scale-105 shadow-md shadow-amber-400/40'
                          : isFirstBeat
                          ? 'bg-neutral-900 border-rose-500/40 text-rose-300/80'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-500'
                      }`}
                    >
                      <span className="text-sm sm:text-base">{idx + 1}</span>
                    </div>

                    <span className={`text-[9px] font-mono ${isFirstBeat ? 'text-rose-400 font-bold' : 'text-neutral-500'}`}>
                      {isFirstBeat ? 'Accent' : 'Temps'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. LARGE BPM DISPLAY & QUICK ADJUSTERS */}
          <div className="p-4 rounded-3xl bg-neutral-950/70 border border-neutral-800 flex flex-col items-center">
            {/* Big BPM Number */}
            <div className="flex items-baseline justify-center gap-2">
              <span className="text-6xl sm:text-7xl font-black font-mono tracking-tight text-white">
                {bpm}
              </span>
              <span className="text-sm font-mono font-bold text-amber-400 uppercase tracking-widest">
                BPM
              </span>
            </div>

            <div className="text-xs text-neutral-400 font-medium mt-0.5">
              {getTempoTerm(bpm)}
            </div>

            {/* BPM Slider */}
            <div className="w-full mt-4 px-2">
              <input
                type="range"
                min={30}
                max={260}
                value={bpm}
                onChange={(e) => setBpm(Number(e.target.value))}
                className="w-full h-2 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
              />
              <div className="flex justify-between text-[10px] font-mono text-neutral-500 mt-1">
                <span>30</span>
                <span>80</span>
                <span>120</span>
                <span>160</span>
                <span>200</span>
                <span>260</span>
              </div>
            </div>

            {/* Stepper buttons & Tap Tempo */}
            <div className="grid grid-cols-5 gap-2 w-full mt-3">
              <button
                onClick={() => setBpm((b) => Math.max(30, b - 5))}
                className="py-2 rounded-xl bg-neutral-900 hover:bg-neutral-850 active:scale-95 text-neutral-300 font-mono text-xs font-bold border border-neutral-800 transition-all min-h-[40px]"
              >
                -5
              </button>

              <button
                onClick={() => setBpm((b) => Math.max(30, b - 1))}
                className="py-2 rounded-xl bg-neutral-900 hover:bg-neutral-850 active:scale-95 text-neutral-300 font-mono text-xs font-bold border border-neutral-800 transition-all min-h-[40px]"
              >
                -1
              </button>

              {/* Tap Tempo Button */}
              <button
                onClick={handleTapTempo}
                className="py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 active:scale-95 text-amber-300 font-mono text-xs font-bold border border-amber-500/30 transition-all flex flex-col items-center justify-center min-h-[40px]"
                title="Tapez en rythme pour mesurer le tempo"
              >
                <span className="text-[11px] leading-tight font-black uppercase">TAP</span>
              </button>

              <button
                onClick={() => setBpm((b) => Math.min(280, b + 1))}
                className="py-2 rounded-xl bg-neutral-900 hover:bg-neutral-850 active:scale-95 text-neutral-300 font-mono text-xs font-bold border border-neutral-800 transition-all min-h-[40px]"
              >
                +1
              </button>

              <button
                onClick={() => setBpm((b) => Math.min(280, b + 5))}
                className="py-2 rounded-xl bg-neutral-900 hover:bg-neutral-850 active:scale-95 text-neutral-300 font-mono text-xs font-bold border border-neutral-800 transition-all min-h-[40px]"
              >
                +5
              </button>
            </div>
          </div>

          {/* 3. TIME SIGNATURE SELECTOR (Signatures rythmiques) */}
          <div>
            <label className="text-xs font-semibold text-neutral-400 block mb-2">
              Signature Rythmique
            </label>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {TIME_SIGNATURE_PRESETS.map((preset) => {
                const isSelected = selectedSignature.label === preset.label;

                return (
                  <button
                    key={preset.label}
                    onClick={() => setSelectedSignature(preset)}
                    className={`py-2 px-1 rounded-xl text-center border transition-all min-h-[46px] flex flex-col items-center justify-center ${
                      isSelected
                        ? 'bg-amber-500 text-neutral-950 border-amber-400 font-bold shadow-md shadow-amber-500/20'
                        : 'bg-neutral-950 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                    }`}
                  >
                    <span className="text-xs font-mono font-bold leading-tight">
                      {preset.label}
                    </span>
                    <span className={`text-[8.5px] truncate max-w-full leading-tight mt-0.5 ${isSelected ? 'text-neutral-900 font-medium' : 'text-neutral-500'}`}>
                      {preset.beats}t
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. SUBDIVISIONS & CLICK TIMBRE */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Subdivisions */}
            <div className="p-3 rounded-2xl bg-neutral-950 border border-neutral-800">
              <label className="text-xs font-semibold text-neutral-400 block mb-2">
                Découpage / Subdivisions
              </label>
              <div className="grid grid-cols-4 gap-1">
                {SUBDIVISION_OPTIONS.map((sub) => {
                  const isSelected = subdivision === sub.value;

                  return (
                    <button
                      key={sub.value}
                      onClick={() => setSubdivision(sub.value)}
                      className={`p-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center min-h-[44px] ${
                        isSelected
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300 font-bold'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <span className="text-sm font-bold leading-none">{sub.notation}</span>
                      <span className="text-[9px] mt-1 truncate">{sub.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Click Sound */}
            <div className="p-3 rounded-2xl bg-neutral-950 border border-neutral-800">
              <label className="text-xs font-semibold text-neutral-400 block mb-2">
                Son du Clic
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {SOUND_OPTIONS.map((s) => {
                  const isSelected = sound === s.id;

                  return (
                    <button
                      key={s.id}
                      onClick={() => setSound(s.id)}
                      className={`p-1.5 px-2 rounded-xl border text-left transition-all min-h-[44px] flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300 font-bold'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      <span className="text-sm">{s.icon}</span>
                      <div className="truncate">
                        <span className="text-xs font-semibold block truncate leading-tight">{s.label}</span>
                        <span className="text-[8.5px] text-neutral-500 block truncate leading-tight">{s.sub}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 5. VOLUME SLIDER */}
          <div className="flex items-center gap-3 px-3 py-2 rounded-2xl bg-neutral-950 border border-neutral-800">
            <Volume2 className="w-4 h-4 text-neutral-400 shrink-0" />
            <div className="flex-1">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="w-full h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-amber-400"
              />
            </div>
            <span className="text-xs font-mono text-neutral-400 shrink-0 w-8 text-right">
              {Math.round(volume * 100)}%
            </span>
          </div>
        </div>

        {/* Footer with Master START / STOP Button */}
        <div className="p-4 border-t border-neutral-800 flex items-center justify-between gap-3 bg-neutral-950">
          <div className="text-[11px] text-neutral-500 font-mono hidden sm:block">
            Raccourci : <kbd className="px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-300">Espace</kbd>
          </div>

          <button
            onClick={handleTogglePlay}
            className={`flex-1 sm:flex-initial sm:px-12 py-3 rounded-2xl font-bold text-sm flex items-center justify-center gap-2.5 transition-all shadow-xl active:scale-95 min-h-[48px] ${
              isPlaying
                ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-rose-500/30 animate-pulse'
                : 'bg-emerald-500 hover:bg-emerald-400 text-neutral-950 shadow-emerald-500/25'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-5 h-5 fill-current" />
                <span>Arrêter le Métronome</span>
              </>
            ) : (
              <>
                <Play className="w-5 h-5 fill-current ml-0.5" />
                <span>Démarrer ({bpm} BPM)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
