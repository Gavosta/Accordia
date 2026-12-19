import React, { useState, useMemo } from 'react';
import { 
  CHART_KEYS, 
  CHROMATIC_KEYS,
  CHART_TYPES, 
  getUltimateChartChord, 
  UltimateChordEntry,
  HARMONIZED_KEY_CHORDS,
  KeyScaleChords
} from '../utils/ultimateChordChartData';
import { toneGenerator } from '../utils/audioToneGenerator';
import { NOTE_NAMES, SOLFEGE_MAP } from '../utils/temperaments';
import { NoteName, NotationSystem } from '../types/tuner';
import { 
  X, 
  Search, 
  Volume2, 
  Sparkles, 
  Music,
  LayoutGrid,
  ListMusic,
  Play,
  Info,
  GitFork
} from 'lucide-react';
import { D3ChordProgressionMap } from './D3ChordProgressionMap';

interface UltimateChordChartSheetProps {
  isOpen: boolean;
  onClose: () => void;
  a4Frequency: number;
  notation?: NotationSystem;
}

const GUITAR_TUNING_MIDI = [40, 45, 50, 55, 59, 64]; // E2, A2, D3, G3, B3, E4

export const UltimateChordChartSheet: React.FC<UltimateChordChartSheetProps> = ({
  isOpen,
  onClose,
  a4Frequency,
  notation = 'international'
}) => {
  const [activeChartTab, setActiveChartTab] = useState<'poster132' | 'byScale' | 'd3Map'>('poster132');
  const [selectedKeyFilter, setSelectedKeyFilter] = useState<string>('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activePlayedChord, setActivePlayedChord] = useState<string | null>(null);
  const [zoomLevel] = useState<'normal' | 'large'>('normal');
  const [isDarkTheme] = useState<boolean>(false);
  const [selectedHarmonizedKey, setSelectedHarmonizedKey] = useState<string>('C');
  const [isPlayingProgression, setIsPlayingProgression] = useState<boolean>(false);

  // Filter keys and types for the 132 poster grid
  const displayedKeys = useMemo(() => {
    if (selectedKeyFilter !== 'all') return [selectedKeyFilter];
    return CHART_KEYS;
  }, [selectedKeyFilter]);

  const displayedTypes = useMemo(() => {
    if (selectedTypeFilter !== 'all') return [selectedTypeFilter];
    return CHART_TYPES;
  }, [selectedTypeFilter]);

  // Selected harmonized key data
  const currentHarmonizedKeyData = useMemo(() => {
    return HARMONIZED_KEY_CHORDS.find(k => k.key === selectedHarmonizedKey) || HARMONIZED_KEY_CHORDS[0];
  }, [selectedHarmonizedKey]);

  // Play chord audio on click
  const handlePlayChord = (entry: UltimateChordEntry) => {
    setActivePlayedChord(entry.symbol);
    const pitches: { note: NoteName; octave: number }[] = [];

    entry.frets.forEach((f, sIdx) => {
      if (f >= 0) {
        const midi = GUITAR_TUNING_MIDI[sIdx] + f;
        const noteIdx = midi % 12;
        const octave = Math.floor(midi / 12) - 1;
        pitches.push({ note: NOTE_NAMES[noteIdx], octave });
      }
    });

    toneGenerator.playChord(pitches, 'guitar', false, a4Frequency);
    setTimeout(() => {
      setActivePlayedChord(null);
    }, 600);
  };

  // Play a full chord progression in rhythm
  const handlePlayProgression = (chordSymbols: string[]) => {
    if (isPlayingProgression) return;
    setIsPlayingProgression(true);

    chordSymbols.forEach((symbol, index) => {
      setTimeout(() => {
        // Find chord entry
        const entry = currentHarmonizedKeyData.chords.find(c => c.entry.symbol === symbol)?.entry
          || getUltimateChartChord(symbol.replace(/m|dim|7|\+/g, ''), symbol.includes('m') ? 'Minor' : 'Major');
        
        if (entry) {
          handlePlayChord(entry);
        }

        if (index === chordSymbols.length - 1) {
          setTimeout(() => {
            setIsPlayingProgression(false);
          }, 800);
        }
      }, index * 900);
    });
  };

  if (!isOpen) return null;

  return (
    <div className={`fixed inset-0 z-50 flex flex-col ${isDarkTheme ? 'bg-[#0f1117] text-white' : 'bg-slate-50 text-slate-900'} animate-in fade-in duration-150`}>
      {/* 1. TOP HEADER BANNER */}
      <header className="pt-safe-header bg-gradient-to-r from-purple-950 via-indigo-950 to-purple-950 border-b border-purple-800/40 px-4 py-3 shrink-0 shadow-lg text-white">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-purple-300">
                <LayoutGrid className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-white uppercase font-sans">
                  The Ultimate Guitar Chord Chart
                </h1>
              </div>
            </div>

            <button
              onClick={onClose}
              className="md:hidden w-8 h-8 rounded-full flex items-center justify-center text-purple-200 hover:text-white hover:bg-purple-900/50"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Controls: Mode switcher + Search + Theme + Close */}
          <div className="flex items-center flex-wrap gap-2">
            {/* View Switcher: Poster 132 vs Accords par Gamme */}
            <div className="flex items-center bg-purple-950/80 border border-purple-800/80 rounded-xl p-0.5 text-xs">
              <button
                onClick={() => setActiveChartTab('poster132')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                  activeChartTab === 'poster132'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-purple-300 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Grille 132</span>
              </button>
              <button
                onClick={() => setActiveChartTab('byScale')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                  activeChartTab === 'byScale'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-purple-300 hover:text-white'
                }`}
              >
                <ListMusic className="w-3.5 h-3.5" />
                <span>Accords par Gamme</span>
              </button>
              <button
                onClick={() => setActiveChartTab('d3Map')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all ${
                  activeChartTab === 'd3Map'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-purple-300 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>Carte D3</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Chercher (ex: C, Am, G7)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl bg-purple-950/60 border border-purple-800/60 text-xs text-white placeholder-purple-400/60 focus:outline-none focus:border-purple-400 w-36 sm:w-44"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-purple-400 hover:text-white"
                >
                  ✕
                </button>
              )}
            </div>

            <button
              onClick={onClose}
              className="hidden md:flex w-8 h-8 rounded-xl bg-purple-900/50 border border-purple-700/50 items-center justify-center text-purple-300 hover:text-white transition-colors"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2. SUB-BAR: QUICK FILTERS */}
        {activeChartTab === 'poster132' ? (
          <div className="max-w-7xl mx-auto flex items-center gap-2 mt-2 pt-2 border-t border-purple-900/40 overflow-x-auto scrollbar-none text-xs">
            <span className="text-[11px] font-mono text-purple-300 uppercase font-semibold shrink-0">
              Tonalité :
            </span>
            <button
              onClick={() => setSelectedKeyFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold shrink-0 transition-all ${
                selectedKeyFilter === 'all'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-purple-950/50 text-purple-300 hover:text-white'
              }`}
            >
              Toutes (12)
            </button>
            {CHART_KEYS.map(k => (
              <button
                key={k}
                onClick={() => setSelectedKeyFilter(k)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold shrink-0 transition-all ${
                  selectedKeyFilter === k
                    ? 'bg-purple-500 text-white shadow-sm'
                    : 'bg-purple-950/40 text-purple-300 hover:bg-purple-900/60'
                }`}
              >
                {k}
              </button>
            ))}

            <div className="h-4 w-[1px] bg-purple-800/50 mx-1 shrink-0" />

            <span className="text-[11px] font-mono text-purple-300 uppercase font-semibold shrink-0">
              Type :
            </span>
            <button
              onClick={() => setSelectedTypeFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold shrink-0 transition-all ${
                selectedTypeFilter === 'all'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-purple-950/50 text-purple-300 hover:text-white'
              }`}
            >
              Tous (11)
            </button>
            {CHART_TYPES.map(t => (
              <button
                key={t}
                onClick={() => setSelectedTypeFilter(t)}
                className={`px-2 py-1 rounded-lg text-xs font-sans font-semibold shrink-0 transition-all ${
                  selectedTypeFilter === t
                    ? 'bg-purple-500 text-white shadow-sm'
                    : 'bg-purple-950/40 text-purple-300 hover:bg-purple-900/60'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        ) : activeChartTab === 'byScale' ? (
          <div className="max-w-7xl mx-auto flex items-center gap-2 mt-2 pt-2 border-t border-purple-900/40 overflow-x-auto scrollbar-none text-xs">
            <span className="text-[11px] font-mono text-purple-300 uppercase font-semibold shrink-0">
              Choisir la gamme :
            </span>
            {HARMONIZED_KEY_CHORDS.map(k => (
              <button
                key={k.key}
                onClick={() => setSelectedHarmonizedKey(k.key)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold shrink-0 transition-all ${
                  selectedHarmonizedKey === k.key
                    ? 'bg-amber-400 text-neutral-950 font-bold shadow-md'
                    : 'bg-purple-950/40 text-purple-200 hover:bg-purple-900/60'
                }`}
              >
                {k.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 mt-2 pt-2 border-t border-purple-900/40 text-xs">
            <div className="flex items-center gap-2 text-purple-300">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-medium text-[11px]">
                Graphe interactif D3 : explorez les cycles harmoniques, ajoutez des accords ou écoutez la suite animée.
              </span>
            </div>
            <button
              onClick={() => setActiveChartTab('poster132')}
              className="text-purple-300 hover:text-white font-semibold underline text-xs shrink-0"
            >
              ← Voir tous les 132 accords
            </button>
          </div>
        )}
      </header>

      {/* 3. MAIN CONTENT CONTAINER */}
      <div className={`flex-1 overflow-auto p-3 sm:p-5 ${isDarkTheme ? 'bg-[#0f1117] text-white' : 'bg-white text-neutral-900'}`}>
        {activeChartTab === 'poster132' ? (
          /* ============================================================== */
          /* MODE 1: GRILLE POSTER 132 ACCORDS (TRUEFIRE STYLE)            */
          /* ============================================================== */
          <div className="max-w-7xl mx-auto min-w-[840px]">
            {/* Header Row: Chord Types (Major, Minor, 6, 7, 9, m6, m7, maj7, dim, aug, sus4) */}
            <div className={`grid grid-cols-[60px_repeat(11,1fr)] gap-2 pb-2 mb-3 border-b-2 ${
              isDarkTheme ? 'border-neutral-800 bg-[#0f1117]/95' : 'border-neutral-300 bg-white/95'
            } items-end sticky top-0 backdrop-blur-sm z-10`}>
              <div className="text-center font-bold text-xs font-mono text-neutral-500">
                Key
              </div>
              {displayedTypes.map(t => (
                <div key={t} className="text-center">
                  <span className={`text-xs font-black uppercase tracking-wider block ${
                    isDarkTheme ? 'text-neutral-300' : 'text-neutral-800'
                  }`}>
                    {t}
                  </span>
                </div>
              ))}
            </div>

            {/* Body: 12 Key Rows */}
            <div className="space-y-4">
              {displayedKeys.map(k => {
                // Check if matches search query
                const matchesSearch = !searchQuery || displayedTypes.some(t => {
                  const chord = getUltimateChartChord(k, t);
                  return chord.symbol.toLowerCase().includes(searchQuery.toLowerCase());
                });

                if (!matchesSearch) return null;

                return (
                  <div 
                    key={k} 
                    className={`grid grid-cols-[60px_repeat(11,1fr)] gap-2 items-center py-1 border-b ${
                      isDarkTheme ? 'border-neutral-800/80' : 'border-neutral-200'
                    }`}
                  >
                    {/* Row Key Label (Ab, A, Bb, B...) */}
                    <div className="flex flex-col items-center justify-center">
                      <span className={`text-xl sm:text-2xl font-black font-sans tracking-tight ${
                        isDarkTheme ? 'text-white' : 'text-neutral-950'
                      }`}>
                        {k}
                      </span>
                    </div>

                    {/* 11 Chord Cells for this Key */}
                    {displayedTypes.map(t => {
                      const chord = getUltimateChartChord(k, t);
                      const isPlaying = activePlayedChord === chord.symbol;

                      return (
                        <div
                          key={t}
                          onClick={() => handlePlayChord(chord)}
                          className={`flex flex-col items-center p-1.5 rounded-xl transition-all cursor-pointer select-none group border ${
                            isPlaying
                              ? 'bg-purple-100 border-purple-600 scale-105 shadow-md ring-2 ring-purple-400 dark:bg-purple-950/80 dark:border-purple-400'
                              : isDarkTheme
                              ? 'bg-[#181a24] hover:bg-purple-950/40 border-neutral-800 hover:border-purple-600/50'
                              : 'bg-white hover:bg-purple-50/70 border-neutral-200 hover:border-purple-300 shadow-xs'
                          }`}
                          title={`Cliquez pour écouter l'accord ${chord.symbol}`}
                        >
                          {/* Chord Name Header (e.g. Ab, Abm, Ab6, Ab7, Ab9...) */}
                          <div className={`text-center font-bold font-sans text-xs sm:text-[13px] leading-tight mb-1 ${
                            isDarkTheme ? 'text-white' : 'text-neutral-950'
                          }`}>
                            {chord.symbol}
                          </div>

                          {/* Mini Fretboard Grid SVG */}
                          <div className={`relative w-full ${zoomLevel === 'large' ? 'max-w-[90px]' : 'max-w-[70px]'} aspect-[1/1.1]`}>
                            <svg className="w-full h-full overflow-visible" viewBox="0 0 64 74">
                              {/* Open (o) and Muted (x) string indicators above nut */}
                              {chord.frets.map((f, sIdx) => {
                                const x = 7 + sIdx * 10;
                                if (f === 0) {
                                  return (
                                    <circle
                                      key={sIdx}
                                      cx={x}
                                      cy="4"
                                      r="2.5"
                                      fill="none"
                                      stroke={isDarkTheme ? '#a3a3a3' : '#333333'}
                                      strokeWidth="1.2"
                                    />
                                  );
                                }
                                if (f === -1) {
                                  return (
                                    <g key={sIdx} stroke={isDarkTheme ? '#ef4444' : '#333333'} strokeWidth="1.2">
                                      <line x1={x - 2} y1="2" x2={x + 2} y2="6" />
                                      <line x1={x + 2} y1="2" x2={x - 2} y2="6" />
                                    </g>
                                  );
                                }
                                return null;
                              })}

                              {/* Base Fret Label (e.g. 3fr, 4fr, 5fr) */}
                              {chord.baseFret > 1 && (
                                <text
                                  x="1"
                                  y="20"
                                  fill={isDarkTheme ? '#d4d4d8' : '#262626'}
                                  fontSize="7"
                                  fontFamily="sans-serif"
                                  fontWeight="bold"
                                >
                                  {chord.baseFret}fr
                                </text>
                              )}

                              {/* Fretboard Outline Box */}
                              <rect
                                x="7"
                                y="10"
                                width="50"
                                height="56"
                                fill={isDarkTheme ? '#222533' : '#ffffff'}
                                stroke={isDarkTheme ? '#52525b' : '#262626'}
                                strokeWidth="1.2"
                              />

                              {/* Top Nut Bar (Thick bar if baseFret is 1) */}
                              {chord.baseFret === 1 && (
                                <rect
                                  x="7"
                                  y="9"
                                  width="50"
                                  height="2.5"
                                  fill={isDarkTheme ? '#e4e4e7' : '#262626'}
                                />
                              )}

                              {/* Vertical Strings (6 Strings) */}
                              {[17, 27, 37, 47].map(x => (
                                <line
                                  key={x}
                                  x1={x}
                                  y1="10"
                                  x2={x}
                                  y2="66"
                                  stroke={isDarkTheme ? '#4b5563' : '#737373'}
                                  strokeWidth="0.8"
                                />
                              ))}

                              {/* Horizontal Frets (4 Internal Frets) */}
                              {[24, 38, 52].map(y => (
                                <line
                                  key={y}
                                  x1="7"
                                  y1={y}
                                  x2="57"
                                  y2={y}
                                  stroke={isDarkTheme ? '#4b5563' : '#737373'}
                                  strokeWidth="0.8"
                                />
                              ))}

                              {/* Finger Position Dots */}
                              {chord.frets.map((f, sIdx) => {
                                if (f <= 0) return null;
                                const relFret = f - (chord.baseFret - 1);
                                if (relFret < 1 || relFret > 4) return null;

                                const dotX = 7 + sIdx * 10;
                                const dotY = 10 + relFret * 14 - 7;

                                return (
                                  <circle
                                    key={sIdx}
                                    cx={dotX}
                                    cy={dotY}
                                    r="4"
                                    fill="#7c3aed"
                                    stroke="#4c1d95"
                                    strokeWidth="0.8"
                                  />
                                );
                              })}
                            </svg>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Poster Legend */}
            <footer className={`mt-8 pt-4 border-t-2 ${isDarkTheme ? 'border-neutral-800 text-neutral-400' : 'border-neutral-300 text-neutral-600'} text-center text-xs font-medium`}>
              <p className="font-mono">
                <strong>O</strong> = corde jouée à vide · <strong>X</strong> = corde étouffée ou non jouée · <strong>3fr</strong> = le diagramme débute à la 3ème case
              </p>
            </footer>
          </div>
        ) : activeChartTab === 'byScale' ? (
          /* ============================================================== */
          /* MODE 2: ACCORDS PAR GAMME & TONALITÉ (HARMONISATION)           */
          /* ============================================================== */
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Scale Header Card */}
            <div className={`p-4 rounded-2xl border ${
              isDarkTheme 
                ? 'bg-[#181a24] border-purple-900/50' 
                : 'bg-gradient-to-r from-purple-50 to-indigo-50 border-purple-200'
            } flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    Gamme & Harmonisation
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-600 text-white font-bold">
                    {currentHarmonizedKeyData.mode === 'major' ? 'Majeure' : 'Mineure'}
                  </span>
                </div>
                <h2 className="text-2xl font-black mt-0.5 font-sans">
                  {currentHarmonizedKeyData.name}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Les 7 accords diatoniques qui composent cette tonalité. Tous ces accords s'associent harmonieusement pour composer.
                </p>
              </div>

              {/* Quick Key Selection buttons */}
              <div className="flex flex-wrap gap-1.5">
                {HARMONIZED_KEY_CHORDS.map(k => (
                  <button
                    key={k.key}
                    onClick={() => setSelectedHarmonizedKey(k.key)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                      selectedHarmonizedKey === k.key
                        ? 'bg-purple-600 text-white shadow-sm'
                        : isDarkTheme
                        ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                        : 'bg-white text-neutral-700 border border-neutral-300 hover:bg-neutral-100'
                    }`}
                  >
                    {k.key}
                  </button>
                ))}
              </div>
            </div>

            {/* The 7 Diatonic Chord Cards */}
            <div>
              <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-500 mb-3 flex items-center gap-2">
                <Music className="w-4 h-4 text-purple-500" />
                <span>Les 7 Accords de la Tonalité (Degrés I à VII)</span>
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                {currentHarmonizedKeyData.chords.map((chordItem, idx) => {
                  const { degree, role, entry } = chordItem;
                  const isPlaying = activePlayedChord === entry.symbol;

                  return (
                    <div
                      key={idx}
                      onClick={() => handlePlayChord(entry)}
                      className={`p-3 rounded-2xl border transition-all cursor-pointer flex flex-col items-center select-none ${
                        isPlaying
                          ? 'bg-purple-100 border-purple-600 scale-105 shadow-md ring-2 ring-purple-400 dark:bg-purple-950 dark:border-purple-400'
                          : isDarkTheme
                          ? 'bg-[#181a24] border-neutral-800 hover:border-purple-500 hover:bg-[#1e202f]'
                          : 'bg-white border-neutral-200 hover:border-purple-300 hover:bg-purple-50/50 shadow-sm'
                      }`}
                    >
                      {/* Degree Badge (I, ii, iii, IV, V, vi, vii°) */}
                      <div className="w-full flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-mono font-black px-1.5 py-0.5 rounded-md bg-purple-600 text-white">
                          {degree}
                        </span>
                        <Volume2 className="w-3.5 h-3.5 text-neutral-400 hover:text-purple-600 transition-colors" />
                      </div>

                      {/* Chord Symbol */}
                      <div className="text-xl font-black font-sans my-0.5">
                        {entry.symbol}
                      </div>

                      {/* Role subtitle (Tonique, Dominante...) */}
                      <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-medium truncate max-w-full mb-2">
                        {role}
                      </span>

                      {/* Mini Fretboard SVG */}
                      <div className="w-full max-w-[80px] aspect-[1/1.1]">
                        <svg className="w-full h-full overflow-visible" viewBox="0 0 64 74">
                          {entry.frets.map((f, sIdx) => {
                            const x = 7 + sIdx * 10;
                            if (f === 0) {
                              return (
                                <circle
                                  key={sIdx}
                                  cx={x}
                                  cy="4"
                                  r="2.5"
                                  fill="none"
                                  stroke={isDarkTheme ? '#a3a3a3' : '#333333'}
                                  strokeWidth="1.2"
                                />
                              );
                            }
                            if (f === -1) {
                              return (
                                <g key={sIdx} stroke={isDarkTheme ? '#ef4444' : '#333333'} strokeWidth="1.2">
                                  <line x1={x - 2} y1="2" x2={x + 2} y2="6" />
                                  <line x1={x + 2} y1="2" x2={x - 2} y2="6" />
                                </g>
                              );
                            }
                            return null;
                          })}

                          {entry.baseFret > 1 && (
                            <text
                              x="1"
                              y="20"
                              fill={isDarkTheme ? '#d4d4d8' : '#262626'}
                              fontSize="7"
                              fontFamily="sans-serif"
                              fontWeight="bold"
                            >
                              {entry.baseFret}fr
                            </text>
                          )}

                          <rect
                            x="7"
                            y="10"
                            width="50"
                            height="56"
                            fill={isDarkTheme ? '#222533' : '#ffffff'}
                            stroke={isDarkTheme ? '#52525b' : '#262626'}
                            strokeWidth="1.2"
                          />

                          {entry.baseFret === 1 && (
                            <rect
                              x="7"
                              y="9"
                              width="50"
                              height="2.5"
                              fill={isDarkTheme ? '#e4e4e7' : '#262626'}
                            />
                          )}

                          {[17, 27, 37, 47].map(x => (
                            <line
                              key={x}
                              x1={x}
                              y1="10"
                              x2={x}
                              y2="66"
                              stroke={isDarkTheme ? '#4b5563' : '#737373'}
                              strokeWidth="0.8"
                            />
                          ))}

                          {[24, 38, 52].map(y => (
                            <line
                              key={y}
                              x1="7"
                              y1={y}
                              x2="57"
                              y2={y}
                              stroke={isDarkTheme ? '#4b5563' : '#737373'}
                              strokeWidth="0.8"
                            />
                          ))}

                          {entry.frets.map((f, sIdx) => {
                            if (f <= 0) return null;
                            const relFret = f - (entry.baseFret - 1);
                            if (relFret < 1 || relFret > 4) return null;

                            const dotX = 7 + sIdx * 10;
                            const dotY = 10 + relFret * 14 - 7;

                            return (
                              <circle
                                key={sIdx}
                                cx={dotX}
                                cy={dotY}
                                r="4"
                                fill="#7c3aed"
                                stroke="#4c1d95"
                                strokeWidth="0.8"
                              />
                            );
                          })}
                        </svg>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Common Progressions in this Key */}
            <div className={`p-4 rounded-2xl border ${
              isDarkTheme ? 'bg-[#181a24] border-neutral-800' : 'bg-white border-neutral-200'
            }`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold uppercase tracking-wider text-neutral-500 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>Suites d'Accords Célèbres dans cette Gamme</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {currentHarmonizedKeyData.popularProgressions.map((prog, pIdx) => (
                  <div
                    key={pIdx}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                      isDarkTheme ? 'bg-neutral-900/60 border-neutral-800' : 'bg-slate-50 border-neutral-200'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-xs text-neutral-900 dark:text-neutral-100">
                        {prog.name}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        {prog.chordSymbols.map((sym, sIdx) => (
                          <span
                            key={sIdx}
                            className="px-2 py-0.5 rounded-md text-xs font-mono font-black bg-purple-600/15 text-purple-700 dark:text-purple-300 border border-purple-500/20"
                          >
                            {sym}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => setActiveChartTab('d3Map')}
                        className="px-2.5 py-1.5 rounded-xl bg-purple-900/40 hover:bg-purple-800/60 text-purple-200 border border-purple-700/50 font-semibold text-xs flex items-center gap-1 transition-all active:scale-95"
                        title="Explorer cette suite sur la carte interactive D3"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>Carte D3</span>
                      </button>

                      <button
                        disabled={isPlayingProgression}
                        onClick={() => handlePlayProgression(prog.chordSymbols)}
                        className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-all active:scale-95 disabled:opacity-50"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Écouter</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* ============================================================== */
          /* MODE 3: CARTE D3 INTERACTIVE DES PROGRESSIONS D'ACCORDS       */
          /* ============================================================== */
          <div className="max-w-6xl mx-auto h-full flex flex-col min-h-[460px]">
            <D3ChordProgressionMap
              initialKey={selectedHarmonizedKey}
              onPlayChord={handlePlayChord}
              a4Frequency={a4Frequency}
              isDarkTheme={isDarkTheme}
              onOpen132Chart={() => setActiveChartTab('poster132')}
            />
          </div>
        )}
      </div>
    </div>
  );
};
