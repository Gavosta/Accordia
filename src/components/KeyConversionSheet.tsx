import React, { useState } from 'react';
import { NoteName, NotationSystem, TransposingInstrument } from '../types/tuner';
import { TRANSPOSING_INSTRUMENTS, GUITAR_CAPOS, transposeNote, transposeChordString, TONALITIES } from '../utils/transpositionData';
import { NOTE_NAMES, SOLFEGE_MAP, getStandardFrequency } from '../utils/temperaments';
import { toneGenerator } from '../utils/audioToneGenerator';
import { ArrowLeftRight, Check, Volume2, Music, Sparkles, Sliders, Layers } from 'lucide-react';

interface KeyConversionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  notation: NotationSystem;
  activeTranspositionInstrumentId: string;
  onSelectTranspositionInstrument: (inst: TransposingInstrument) => void;
  selectedCapoFret: number;
  onSelectCapoFret: (fret: number) => void;
}

export const KeyConversionSheet: React.FC<KeyConversionSheetProps> = ({
  isOpen,
  onClose,
  notation,
  activeTranspositionInstrumentId,
  onSelectTranspositionInstrument,
  selectedCapoFret,
  onSelectCapoFret
}) => {
  // Transposition mode: 'instruments' | 'chords' | 'capo'
  const [activeSubTab, setActiveSubTab] = useState<'instruments' | 'chords' | 'capo'>('instruments');

  // Chord transposition state
  const [sourceKey, setSourceKey] = useState<NoteName>('C');
  const [targetKey, setTargetKey] = useState<NoteName>('D');
  const [chordText, setChordText] = useState<string>('C - G - Am - F');

  if (!isOpen) return null;

  // Calculate semitone shift between source and target key
  const srcIdx = NOTE_NAMES.indexOf(sourceKey);
  const tgtIdx = NOTE_NAMES.indexOf(targetKey);
  const semitonesShift = (tgtIdx - srcIdx + 12) % 12;

  const transposedChordText = transposeChordString(chordText, semitonesShift);

  const activeInstrument = TRANSPOSING_INSTRUMENTS.find(i => i.id === activeTranspositionInstrumentId) || TRANSPOSING_INSTRUMENTS[0];

  const playPreviewNote = (note: NoteName, octave = 4) => {
    const freq = getStandardFrequency(note, octave, 440);
    toneGenerator.playTone(freq, 600, 'acoustic', 0.5);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Conversion des Tonalités & Transposition
              </h2>
              <p className="text-xs text-neutral-400">
                Instruments transpositeurs, capodastre et modulation de grilles
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-neutral-800 text-xs font-semibold text-neutral-300 hover:text-white"
          >
            Fermer
          </button>
        </div>

        {/* Sub-tabs selector */}
        <div className="px-5 pt-3 pb-2 border-b border-neutral-800/80 bg-neutral-950/40">
          <div className="flex items-center gap-1.5 p-1 bg-neutral-950 rounded-xl border border-neutral-800">
            {[
              { id: 'instruments', label: 'Instruments Transpositeurs' },
              { id: 'chords', label: 'Convertisseur d\'Accords' },
              { id: 'capo', label: 'Calculateur Capodastre' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveSubTab(tab.id as 'instruments' | 'chords' | 'capo')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all text-center min-h-[34px] ${
                  activeSubTab === tab.id
                    ? 'bg-neutral-800 text-sky-400 shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* TAB 1: Transposing Instruments */}
          {activeSubTab === 'instruments' && (
            <div className="space-y-3">
              {/* Active instrument card */}
              <div className="p-4 rounded-2xl bg-neutral-950 border border-sky-500/30">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono uppercase text-sky-400">
                    Accordeur configuré pour :
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-mono">
                    Décalage : {activeInstrument.semitonesFromConcert} demi-tons
                  </span>
                </div>

                <h3 className="text-base font-bold text-white mt-1">
                  {activeInstrument.name}
                </h3>
                <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                  {activeInstrument.description}
                </p>

                {/* Practical note demonstration */}
                <div className="mt-3 p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
                  <div className="text-center flex-1">
                    <span className="text-[10px] uppercase font-mono text-neutral-500 block">
                      Note écrite sur la partition
                    </span>
                    <span className="text-base font-bold text-neutral-100 font-mono">
                      Do / C
                    </span>
                  </div>

                  <ArrowLeftRight className="w-4 h-4 text-sky-400 shrink-0 mx-2" />

                  <div className="text-center flex-1">
                    <span className="text-[10px] uppercase font-mono text-neutral-500 block">
                      Son réel entendu (Concert)
                    </span>
                    <span className="text-base font-bold text-sky-300 font-mono">
                      {transposeNote('C', activeInstrument.semitonesFromConcert)}
                      <span className="text-xs text-neutral-400 ml-1">
                        ({SOLFEGE_MAP[transposeNote('C', activeInstrument.semitonesFromConcert)]})
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Instruments List */}
              <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider block px-1">
                Choisir la tonalité de votre instrument
              </span>

              <div className="space-y-2">
                {TRANSPOSING_INSTRUMENTS.map(inst => {
                  const isSelected = inst.id === activeTranspositionInstrumentId;

                  return (
                    <div
                      key={inst.id}
                      onClick={() => onSelectTranspositionInstrument(inst)}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'bg-sky-950/30 border-sky-500/60 shadow-lg shadow-sky-500/5 ring-1 ring-sky-500/30'
                          : 'bg-neutral-950/70 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-800/30'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-neutral-100">
                            {inst.name}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-400 mt-0.5 line-clamp-1">
                          {inst.description}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isSelected ? (
                          <div className="w-7 h-7 rounded-full bg-sky-500 text-neutral-950 flex items-center justify-center">
                            <Check className="w-4 h-4 stroke-[3]" />
                          </div>
                        ) : (
                          <div className="w-7 h-7 rounded-full border border-neutral-700" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: Chords & Keys Converter */}
          {activeSubTab === 'chords' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {/* Source Key */}
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                    Tonalité d'origine
                  </label>
                  <select
                    value={sourceKey}
                    onChange={(e) => setSourceKey(e.target.value as NoteName)}
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-sky-500 min-h-[44px]"
                  >
                    {NOTE_NAMES.map(n => (
                      <option key={n} value={n}>
                        {notation === 'solfege' ? `${SOLFEGE_MAP[n]} (${n})` : `${n} (${SOLFEGE_MAP[n]})`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Target Key */}
                <div>
                  <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                    Tonalité cible (Transpose)
                  </label>
                  <select
                    value={targetKey}
                    onChange={(e) => setTargetKey(e.target.value as NoteName)}
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none focus:border-sky-500 min-h-[44px]"
                  >
                    {NOTE_NAMES.map(n => (
                      <option key={n} value={n}>
                        {notation === 'solfege' ? `${SOLFEGE_MAP[n]} (${n})` : `${n} (${SOLFEGE_MAP[n]})`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Shift info badge */}
              <div className="text-xs text-neutral-400 bg-neutral-950 border border-neutral-800 px-3 py-2 rounded-xl flex items-center justify-between font-mono">
                <span>Décalage intervallique :</span>
                <span className="text-sky-400 font-bold">
                  {semitonesShift > 0 ? `+${semitonesShift} demi-tons` : 'Même tonalité'}
                </span>
              </div>

              {/* Chords input and result */}
              <div>
                <label className="block text-xs font-semibold text-neutral-400 mb-1.5">
                  Grille d'accords à transposer
                </label>
                <input
                  type="text"
                  value={chordText}
                  onChange={(e) => setChordText(e.target.value)}
                  placeholder="ex: C - G - Am - F ou Em - C - G - D"
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-sky-500 min-h-[44px]"
                />
              </div>

              {/* Transposed result banner */}
              <div className="p-4 rounded-2xl bg-sky-950/30 border border-sky-500/40">
                <span className="text-[11px] font-mono uppercase text-sky-400 block mb-1">
                  Résultat transposé en {notation === 'solfege' ? SOLFEGE_MAP[targetKey] : targetKey} :
                </span>
                <div className="text-xl font-bold font-mono text-white tracking-wide">
                  {transposedChordText || '(aucun accord)'}
                </div>
              </div>

              {/* Common presets quick buttons */}
              <div>
                <span className="text-xs text-neutral-400 block mb-2 font-medium">
                  Grilles d'accords courantes :
                </span>
                <div className="flex flex-wrap gap-2">
                  {[
                    'C - G - Am - F',
                    'Am - F - C - G',
                    'Em - C - G - D',
                    'D - A - Bm - G',
                    'Dm7 - G7 - Cmaj7'
                  ].map(preset => (
                    <button
                      key={preset}
                      onClick={() => setChordText(preset)}
                      className="px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-800 text-xs font-mono text-neutral-300 hover:text-white hover:border-neutral-700 min-h-[32px]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Capo Calculator */}
          {activeSubTab === 'capo' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-400 mb-2">
                  Position du Capodastre sur le manche
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {GUITAR_CAPOS.map(c => (
                    <button
                      key={c.fret}
                      onClick={() => onSelectCapoFret(c.fret)}
                      className={`p-2.5 rounded-xl border text-center transition-all min-h-[44px] ${
                        selectedCapoFret === c.fret
                          ? 'bg-sky-500 text-neutral-950 font-bold border-sky-400 shadow-md shadow-sky-500/20'
                          : 'bg-neutral-950 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                      }`}
                    >
                      <span className="text-xs block font-bold">
                        {c.fret === 0 ? 'Sans Capo' : `Case ${c.fret}`}
                      </span>
                      <span className={`text-[10px] block font-mono ${selectedCapoFret === c.fret ? 'text-neutral-900' : 'text-neutral-500'}`}>
                        +{c.semitones} 1/2t
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Capo Transposition equivalence table */}
              <div className="p-4 rounded-2xl bg-neutral-950 border border-neutral-800">
                <span className="text-xs font-bold text-neutral-200 block mb-2">
                  Équivalence des accords de base avec Capo {selectedCapoFret} :
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { open: 'C (Do)', sounded: transposeChordString('C', selectedCapoFret) },
                    { open: 'G (Sol)', sounded: transposeChordString('G', selectedCapoFret) },
                    { open: 'D (Ré)', sounded: transposeChordString('D', selectedCapoFret) },
                    { open: 'A (La)', sounded: transposeChordString('A', selectedCapoFret) },
                    { open: 'E (Mi)', sounded: transposeChordString('E', selectedCapoFret) },
                    { open: 'Am (La mineur)', sounded: transposeChordString('Am', selectedCapoFret) },
                    { open: 'Em (Mi mineur)', sounded: transposeChordString('Em', selectedCapoFret) },
                    { open: 'Dm (Ré mineur)', sounded: transposeChordString('Dm', selectedCapoFret) }
                  ].map(item => (
                    <div
                      key={item.open}
                      className="p-2 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between font-mono"
                    >
                      <span className="text-neutral-400">{item.open}</span>
                      <span className="text-sky-300 font-bold">➜ {item.sounded}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
