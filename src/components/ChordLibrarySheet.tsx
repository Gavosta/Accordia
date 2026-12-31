import React, { useState, useMemo, useRef, useEffect } from 'react';
import { NoteName, NotationSystem } from '../types/tuner';
import { ChordQuality, CHORD_QUALITIES, ChordQualityInfo } from '../utils/chordDatabase';
import { NOTE_NAMES, SOLFEGE_MAP } from '../utils/temperaments';
import { 
  getGuitarVoicingsForChord, 
  GuitarChordVoicing 
} from '../utils/guitarVoicingsDatabase';
import { toneGenerator } from '../utils/audioToneGenerator';
import { 
  Settings, 
  Volume2, 
  Play, 
  ChevronUp, 
  ChevronDown, 
  Music,
  Sparkles,
  Sliders
} from 'lucide-react';

interface ChordLibrarySheetProps {
  isOpen: boolean;
  onClose: () => void;
  notation: NotationSystem;
  a4Frequency: number;
  initialInstrument?: string;
}

export const ChordLibrarySheet: React.FC<ChordLibrarySheetProps> = ({
  isOpen,
  onClose,
  notation,
  a4Frequency,
  initialInstrument
}) => {
  // Selected chord state
  const [selectedRoot, setSelectedRoot] = useState<NoteName>('G');
  const [selectedQuality, setSelectedQuality] = useState<ChordQuality>('major');
  const [selectedVoicingIndex, setSelectedVoicingIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [showChordPicker, setShowChordPicker] = useState<boolean>(false);

  const rightListRef = useRef<HTMLDivElement>(null);

  // Fetch all voicings across frets for the active chord
  const voicings = useMemo(() => {
    return getGuitarVoicingsForChord(selectedRoot, selectedQuality);
  }, [selectedRoot, selectedQuality]);

  // Keep selected voicing index within bounds
  const currentVoicing: GuitarChordVoicing = useMemo(() => {
    if (voicings.length === 0) {
      return {
        id: 'fallback',
        fretLabel: '1 fret',
        baseFret: 1,
        frets: [3, 2, 0, 0, 0, 3],
        fingers: [2, 1, 0, 0, 0, 3],
        notes: []
      };
    }
    const idx = Math.min(selectedVoicingIndex, voicings.length - 1);
    return voicings[idx];
  }, [voicings, selectedVoicingIndex]);

  // When changing root or quality, reset to first voicing and auto-play
  const handleSelectChord = (root: NoteName, quality: ChordQuality) => {
    setSelectedRoot(root);
    setSelectedQuality(quality);
    setSelectedVoicingIndex(0);
    setShowChordPicker(false);
  };

  // Play strummed chord sound
  const handlePlayChord = (voicing: GuitarChordVoicing) => {
    setIsPlaying(true);
    toneGenerator.playChord(voicing.notes, 'guitar', false, a4Frequency);
    setTimeout(() => setIsPlaying(false), 800);
  };

  // Select a voicing from the right list
  const handleSelectVoicing = (idx: number) => {
    setSelectedVoicingIndex(idx);
    handlePlayChord(voicings[idx]);
  };

  // Scroll buttons for the right list
  const handleScrollRightList = (direction: 'up' | 'down') => {
    if (rightListRef.current) {
      const offset = direction === 'up' ? -180 : 180;
      rightListRef.current.scrollBy({ top: offset, behavior: 'smooth' });
    }
  };

  if (!isOpen) return null;

  // Chord symbol display (e.g. G, C, Am, D7...)
  const qualityInfo = CHORD_QUALITIES.find((q: ChordQualityInfo) => q.id === selectedQuality);
  const suffix = qualityInfo ? qualityInfo.suffix : '';
  const displayRoot = notation === 'solfege' ? SOLFEGE_MAP[selectedRoot] : selectedRoot;
  const chordSymbol = `${displayRoot}${suffix}`;

  // Frets to display on the main fretboard:
  // Determine fret range based on current voicing
  const minFret = Math.max(0, Math.min(...currentVoicing.frets.filter(f => f >= 0)));
  const maxFret = Math.max(4, ...currentVoicing.frets);
  
  // Show a generous slice of the neck (e.g. 10 to 14 frets)
  const neckStartFret = Math.max(1, Math.min(minFret, currentVoicing.baseFret));
  const totalFretsToShow = 12; // Realistic 12 visible frets
  const neckEndFret = neckStartFret + totalFretsToShow - 1;

  // Fret markers dots positions
  const FRET_MARKERS: Record<number, 'single' | 'double'> = {
    3: 'single',
    5: 'single',
    7: 'single',
    9: 'single',
    12: 'double',
    15: 'single',
    17: 'single',
    19: 'single'
  };

  return (
    <div className="fixed top-0 left-0 right-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-40 flex flex-col bg-[#121212] text-white animate-in fade-in duration-150">
      {/* 1. TOP APP BAR (Chord Library ⚙️) */}
      <header className="pt-safe-header min-h-14 py-1.5 px-4 flex items-center justify-between border-b border-neutral-800/80 bg-[#161616] shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <Music className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white">
            Chord Library
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {/* Audio Strum Button */}
          <button
            onClick={() => handlePlayChord(currentVoicing)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all ${
              isPlaying
                ? 'bg-sky-500/30 border-sky-400 text-sky-300'
                : 'bg-neutral-800 border-neutral-700 text-neutral-200 hover:bg-neutral-700'
            }`}
            title="Écouter l'accord"
          >
            <Volume2 className="w-4 h-4 text-sky-400" />
            <span className="hidden sm:inline">Écouter</span>
          </button>

          {/* Quick Chord Picker Toggle */}
          <button
            onClick={() => setShowChordPicker(prev => !prev)}
            className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-bold text-white border border-neutral-700 flex items-center gap-1.5"
            title="Changer d'accord"
          >
            <span className="font-mono text-sky-400 font-extrabold">{chordSymbol}</span>
            <span className="text-[10px] text-neutral-400">▼</span>
          </button>

          {/* Gear / Settings */}
          <button
            onClick={() => setShowChordPicker(prev => !prev)}
            className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
            title="Options d'accords"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* CHORD PICKER DRAWER / OVERLAY */}
      {showChordPicker && (
        <div className="bg-[#1a1a1a] border-b border-neutral-800 p-4 space-y-3 shadow-2xl z-20 shrink-0">
          <div>
            <span className="text-[11px] font-mono uppercase text-neutral-400 block mb-1.5 font-bold">
              1. Choisissez la Tonique (Note fondamentale)
            </span>
            <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
              {NOTE_NAMES.map(note => {
                const isSelected = selectedRoot === note;
                const label = notation === 'solfege' ? SOLFEGE_MAP[note] : note;
                return (
                  <button
                    key={note}
                    onClick={() => handleSelectChord(note, selectedQuality)}
                    className={`py-2 rounded-xl text-xs font-mono font-bold transition-all border ${
                      isSelected
                        ? 'bg-sky-500 text-neutral-950 border-sky-400 shadow-md'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-800'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="text-[11px] font-mono uppercase text-neutral-400 block mb-1.5 font-bold">
              2. Type d'Accord (Majeur, Mineur, 7ème...)
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {CHORD_QUALITIES.map((q: ChordQualityInfo) => {
                const isSelected = selectedQuality === q.id;
                return (
                  <button
                    key={q.id}
                    onClick={() => handleSelectChord(selectedRoot, q.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                      isSelected
                        ? 'bg-sky-500 text-neutral-950 border-sky-400 font-bold'
                        : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-800'
                    }`}
                  >
                    <span>{q.label}</span>
                    <span className="ml-1 text-[10px] opacity-75 font-mono">({q.suffix || 'Maj'})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2. SPLIT LAYOUT: MAIN FRETBOARD (Left) & THUMBNAIL VOICINGS STRIP (Right) */}
      <div className="flex-1 flex overflow-hidden">
        {/* LEFT / CENTER: FULL-LENGTH PHOTOREALISTIC VERTICAL FRETBOARD */}
        <div 
          onClick={() => handlePlayChord(currentVoicing)}
          className="flex-1 flex flex-col items-center justify-start relative overflow-y-auto select-none cursor-pointer bg-[#0e0e0e]"
          title="Appuyez sur le manche pour faire sonner l'accord"
        >
          {/* Realistic Wooden Neck Canvas Container */}
          <div className="w-full max-w-[360px] sm:max-w-[420px] h-full flex flex-col items-center relative py-2">
            <svg
              className="w-full h-full max-h-[86vh]"
              viewBox="0 0 280 820"
              preserveAspectRatio="xMidYMid meet"
              style={{ filter: 'drop-shadow(0 4px 20px rgba(0,0,0,0.8))' }}
            >
              <defs>
                {/* Dark Rosewood Wood Texture Gradient */}
                <linearGradient id="rosewoodNeck" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#1a1818" />
                  <stop offset="25%" stopColor="#292626" />
                  <stop offset="50%" stopColor="#222020" />
                  <stop offset="75%" stopColor="#2b2828" />
                  <stop offset="100%" stopColor="#1a1818" />
                </linearGradient>

                {/* Silver Metallic Fret Wire Gradient */}
                <linearGradient id="fretWire" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#f8fafc" />
                  <stop offset="40%" stopColor="#cbd5e1" />
                  <stop offset="80%" stopColor="#64748b" />
                  <stop offset="100%" stopColor="#1e293b" />
                </linearGradient>

                {/* Wound Steel String Gradient */}
                <linearGradient id="woundString" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#64748b" />
                  <stop offset="50%" stopColor="#f1f5f9" />
                  <stop offset="100%" stopColor="#475569" />
                </linearGradient>

                {/* Finger circle glow filter */}
                <filter id="blueDotGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0284c7" floodOpacity="0.6" />
                </filter>
              </defs>

              {/* FRETBOARD NECK BASE */}
              <rect
                x="30"
                y="30"
                width="220"
                height="740"
                fill="url(#rosewoodNeck)"
                stroke="#111111"
                strokeWidth="2"
              />

              {/* Fretboard wood fiber grain vertical lines */}
              {[45, 65, 95, 125, 155, 185, 215, 235].map(x => (
                <line
                  key={x}
                  x1={x}
                  y1={30}
                  x2={x}
                  y2={770}
                  stroke="#333030"
                  strokeWidth="0.8"
                  opacity="0.35"
                />
              ))}

              {/* BONE NUT (at the very top if fret 1 is visible) */}
              <rect
                x="28"
                y="30"
                width="224"
                height="12"
                fill="#f8fafc"
                stroke="#94a3b8"
                strokeWidth="1.5"
                rx="1"
              />

              {/* HORIZONTAL METALLIC FRETS (11 frets) */}
              {Array.from({ length: 11 }).map((_, fIdx) => {
                const fretNumber = fIdx + 1;
                const fretY = 42 + (fretNumber * 65); // Fret spacing

                return (
                  <g key={fretNumber}>
                    {/* Fret wire highlight & body */}
                    <rect
                      x="28"
                      y={fretY - 2.5}
                      width="224"
                      height="5"
                      fill="url(#fretWire)"
                      rx="1"
                    />

                    {/* Fret position mother-of-pearl markers */}
                    {FRET_MARKERS[fretNumber] === 'single' && (
                      <circle
                        cx="140"
                        cy={fretY - 32}
                        r="6"
                        fill="#64748b"
                        opacity="0.45"
                      />
                    )}

                    {FRET_MARKERS[fretNumber] === 'double' && (
                      <g opacity="0.5">
                        <circle cx="95" cy={fretY - 32} r="5.5" fill="#64748b" />
                        <circle cx="185" cy={fretY - 32} r="5.5" fill="#64748b" />
                      </g>
                    )}

                    {/* Fret number watermark on the side */}
                    <text
                      x="18"
                      y={fretY - 28}
                      fill="#52525b"
                      fontSize="9"
                      fontFamily="monospace"
                      textAnchor="middle"
                    >
                      {fretNumber}
                    </text>
                  </g>
                );
              })}

              {/* VERTICAL GUITAR STRINGS (6 Strings: Low E to High E) */}
              {Array.from({ length: 6 }).map((_, sIdx) => {
                // String X positions: 6 strings distributed across neck (52 to 228)
                const stringX = 52 + sIdx * 35.2;
                // String thickness from thickest Low E (sIdx 0) to thinnest High E (sIdx 5)
                const strokeWidth = [3.4, 2.8, 2.2, 1.7, 1.2, 0.9][sIdx];

                const fretVal = currentVoicing.frets[sIdx];

                return (
                  <g key={sIdx}>
                    {/* String line */}
                    <line
                      x1={stringX}
                      y1="42"
                      x2={stringX}
                      y2="770"
                      stroke="url(#woundString)"
                      strokeWidth={strokeWidth}
                    />

                    {/* Nut Open (O) or Muted (X) marker at top */}
                    {fretVal === 0 && (
                      <circle
                        cx={stringX}
                        cy="18"
                        r="6"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="2"
                      />
                    )}
                    {fretVal === -1 && (
                      <g stroke="#ef4444" strokeWidth="2">
                        <line x1={stringX - 4} y1="14" x2={stringX + 4} y2="22" />
                        <line x1={stringX + 4} y1="14" x2={stringX - 4} y2="22" />
                      </g>
                    )}
                  </g>
                );
              })}

              {/* BARRE CHORD (Horizontal Blue Rounded Bar) if applicable */}
              {currentVoicing.barre && (
                (() => {
                  const b = currentVoicing.barre;
                  const barreY = 42 + (b.fret * 65) - 32.5;
                  const fromX = 52 + (6 - b.toString) * 35.2;
                  const toX = 52 + (6 - b.fromString) * 35.2;
                  const width = Math.abs(toX - fromX) + 24;
                  const startX = Math.min(fromX, toX) - 12;

                  return (
                    <g filter="url(#blueDotGlow)">
                      <rect
                        x={startX}
                        y={barreY - 12}
                        width={width}
                        height="24"
                        rx="12"
                        fill="#0284c7"
                        stroke="#38bdf8"
                        strokeWidth="1.5"
                      />
                      <text
                        x={startX + 12}
                        y={barreY + 4}
                        fill="#ffffff"
                        fontSize="13"
                        fontFamily="sans-serif"
                        fontWeight="bold"
                        textAnchor="middle"
                      >
                        1
                      </text>
                    </g>
                  );
                })()
              )}

              {/* FINGER POSITION CIRCLES (Blue Circles with bold numbers 1, 2, 3, 4) */}
              {currentVoicing.frets.map((fret, sIdx) => {
                if (fret <= 0) return null; // Open or muted

                const stringX = 52 + sIdx * 35.2;
                // Place finger halfway between this fret and previous fret
                const fingerY = 42 + (fret * 65) - 32.5;
                const fingerNum = currentVoicing.fingers[sIdx] || '';

                // If this is part of the barre chord, don't draw duplicate circle unless finger > 1
                const isUnderBarre = currentVoicing.barre && 
                  currentVoicing.barre.fret === fret && 
                  (fingerNum === 1 || fingerNum === 0);

                if (isUnderBarre) return null;

                return (
                  <g key={sIdx} filter="url(#blueDotGlow)">
                    <circle
                      cx={stringX}
                      cy={fingerY}
                      r="12.5"
                      fill="#0284c7"
                      stroke="#38bdf8"
                      strokeWidth="1.5"
                    />
                    <text
                      x={stringX}
                      y={fingerY + 4.5}
                      fill="#ffffff"
                      fontSize="13.5"
                      fontFamily="sans-serif"
                      fontWeight="bold"
                      textAnchor="middle"
                    >
                      {fingerNum}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* BOTTOM CHORD NAME BADGE (Floating translucent black card with bold Chord symbol) */}
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-[#121214]/95 border border-neutral-800/90 rounded-2xl px-8 py-2.5 shadow-2xl flex items-center justify-center gap-2 backdrop-blur-md">
              <span className="text-2xl sm:text-3xl font-black font-sans text-white tracking-wide">
                {chordSymbol}
              </span>
              <span className="text-xs text-sky-400 font-mono font-bold ml-1">
                {currentVoicing.fretLabel}
              </span>
            </div>
          </div>
        </div>

        {/* RIGHT SIDEBAR: VERTICAL SCROLLABLE VOICINGS STRIP */}
        <aside className="w-20 sm:w-28 bg-[#18181b] border-l border-neutral-800 flex flex-col shrink-0 select-none">
          {/* Scroll Up Button */}
          <button
            onClick={() => handleScrollRightList('up')}
            className="h-7 w-full flex items-center justify-center text-neutral-400 hover:text-white bg-[#141417] hover:bg-neutral-800 transition-colors shrink-0"
            aria-label="Défiler vers le haut"
          >
            <ChevronUp className="w-4 h-4" />
          </button>

          {/* Scrollable list of thumbnails */}
          <div
            ref={rightListRef}
            className="flex-1 overflow-y-auto overflow-x-hidden p-1 space-y-2 scrollbar-none"
          >
            {voicings.map((v, idx) => {
              const isSelected = selectedVoicingIndex === idx;

              return (
                <div
                  key={v.id || idx}
                  onClick={() => handleSelectVoicing(idx)}
                  className={`p-1 rounded-xl transition-all cursor-pointer flex flex-col items-center border ${
                    isSelected
                      ? 'bg-neutral-900 border-sky-400 ring-2 ring-sky-500/30 shadow-lg'
                      : 'bg-[#121214] border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-850'
                  }`}
                  title={`${v.name || 'Voicing'} (${v.fretLabel})`}
                >
                  {/* Fret label at top (e.g. "1 fret", "3 fret", "5 fret" - identical to user screenshot!) */}
                  <span className={`text-[9.5px] font-sans font-medium mb-1 truncate ${
                    isSelected ? 'text-sky-300 font-bold' : 'text-neutral-400'
                  }`}>
                    {v.fretLabel}
                  </span>

                  {/* Mini chord box SVG diagram */}
                  <svg className="w-14 sm:w-18 aspect-[1/1.1]" viewBox="0 0 60 70">
                    {/* Background box */}
                    <rect x="5" y="10" width="50" height="55" fill="#18181b" stroke="#3f3f46" strokeWidth="1" />

                    {/* Vertical string lines (6 strings) */}
                    {[5, 15, 25, 35, 45, 55].map(x => (
                      <line key={x} x1={x} y1="10" x2={x} y2="65" stroke="#71717a" strokeWidth="0.8" />
                    ))}

                    {/* Horizontal fret lines (5 frets) */}
                    {[21, 32, 43, 54].map(y => (
                      <line key={y} x1="5" y1={y} x2="55" y2={y} stroke="#52525b" strokeWidth="0.8" />
                    ))}

                    {/* Top Nut or base fret indicator */}
                    {v.baseFret === 1 ? (
                      <rect x="5" y="9" width="50" height="2.5" fill="#f4f4f5" />
                    ) : (
                      <text x="2" y="18" fill="#a1a1aa" fontSize="7" fontFamily="sans-serif">
                        {v.baseFret}
                      </text>
                    )}

                    {/* Mini Barre line if applicable */}
                    {v.barre && (
                      (() => {
                        const bFretRel = v.barre.fret - (v.baseFret - 1);
                        const bY = 10 + bFretRel * 11 - 5.5;
                        const fromX = 5 + (6 - v.barre.toString) * 10;
                        const toX = 5 + (6 - v.barre.fromString) * 10;

                        return (
                          <rect
                            x={Math.min(fromX, toX) - 2}
                            y={bY - 2}
                            width={Math.abs(toX - fromX) + 4}
                            height="4"
                            rx="2"
                            fill="#0284c7"
                          />
                        );
                      })()
                    )}

                    {/* Mini Blue Dots for finger positions */}
                    {v.frets.map((f, sIdx) => {
                      if (f <= 0) return null;
                      const relFret = f - (v.baseFret - 1);
                      if (relFret < 1 || relFret > 5) return null;

                      const dotX = 5 + sIdx * 10;
                      const dotY = 10 + relFret * 11 - 5.5;

                      return (
                        <circle
                          key={sIdx}
                          cx={dotX}
                          cy={dotY}
                          r="3"
                          fill="#38bdf8"
                        />
                      );
                    })}
                  </svg>
                </div>
              );
            })}
          </div>

          {/* Scroll Down Button */}
          <button
            onClick={() => handleScrollRightList('down')}
            className="h-7 w-full flex items-center justify-center text-neutral-400 hover:text-white bg-[#141417] hover:bg-neutral-800 transition-colors shrink-0"
            aria-label="Défiler vers le bas"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        </aside>
      </div>
    </div>
  );
};
