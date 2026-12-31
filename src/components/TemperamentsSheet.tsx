import React, { useState } from 'react';
import { NoteName, NotationSystem } from '../types/tuner';
import { TEMPERAMENTS, getTemperamentById, NOTE_NAMES, SOLFEGE_MAP, getTemperamentFrequency, getCentOffsetForNote } from '../utils/temperaments';
import { toneGenerator } from '../utils/audioToneGenerator';
import { Sparkles, Play, Check, Volume2, Info, Compass, HelpCircle } from 'lucide-react';

interface TemperamentsSheetProps {
  currentTemperamentId: string;
  onSelectTemperament: (id: string) => void;
  rootNote: NoteName;
  onSelectRootNote: (note: NoteName) => void;
  notation: NotationSystem;
  a4Frequency: number;
  isOpen: boolean;
  onClose: () => void;
}

export const TemperamentsSheet: React.FC<TemperamentsSheetProps> = ({
  currentTemperamentId,
  onSelectTemperament,
  rootNote,
  onSelectRootNote,
  notation,
  a4Frequency,
  isOpen,
  onClose
}) => {
  const [isPlayingChord, setIsPlayingChord] = useState(false);
  const activeTemp = getTemperamentById(currentTemperamentId);

  if (!isOpen) return null;

  // Play an acoustic major triad in this temperament
  const playTriadDemo = () => {
    if (isPlayingChord) {
      toneGenerator.stopTone();
      setIsPlayingChord(false);
      return;
    }

    setIsPlayingChord(true);

    const rootIdx = NOTE_NAMES.indexOf(rootNote);
    const thirdNote = NOTE_NAMES[(rootIdx + 4) % 12];
    const fifthNote = NOTE_NAMES[(rootIdx + 7) % 12];

    const freqRoot = getTemperamentFrequency(rootNote, 4, a4Frequency, currentTemperamentId, rootNote);
    const freqThird = getTemperamentFrequency(thirdNote, 4, a4Frequency, currentTemperamentId, rootNote);
    const freqFifth = getTemperamentFrequency(fifthNote, 4, a4Frequency, currentTemperamentId, rootNote);

    const isHistoric = currentTemperamentId !== 'equal';
    const timbre = isHistoric ? 'harpsichord' : 'guitar';

    // Play root, then arpeggio into chord with authentic physical modeling
    toneGenerator.playTone(freqRoot, 2600, timbre, 0.55);
    setTimeout(() => {
      toneGenerator.playTone(freqThird, 2400, timbre, 0.5);
    }, 220);
    setTimeout(() => {
      toneGenerator.playTone(freqFifth, 2200, timbre, 0.5);
    }, 440);

    setTimeout(() => {
      setIsPlayingChord(false);
    }, 2800);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Compass className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Tempéraments Historiques & Gammes
              </h2>
              <p className="text-xs text-neutral-400">
                Ajustez les intervalles acoustiques et la pureté des tierces
              </p>
            </div>
          </div>

          <button
            onClick={playTriadDemo}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all min-h-[36px] ${
              isPlayingChord
                ? 'bg-amber-500 text-neutral-950 border-amber-400 font-bold'
                : 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{isPlayingChord ? 'Écoute...' : 'Tester l\'accord'}</span>
          </button>
        </div>

        {/* Root Note Selector (Tonique de référence) */}
        <div className="px-5 pt-3 pb-2 border-b border-neutral-800/60 bg-neutral-950/40">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <span>Tonalité de référence (Tonique / Root)</span>
              <span className="text-[11px] text-neutral-500 font-normal">
                (pour les tempéraments inégaux)
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1">
            {NOTE_NAMES.map(note => {
              const isSelected = rootNote === note;
              const noteLabel = notation === 'solfege' ? SOLFEGE_MAP[note] : note;

              return (
                <button
                  key={note}
                  onClick={() => onSelectRootNote(note)}
                  className={`flex-1 min-w-[38px] py-1.5 rounded-lg text-xs font-mono font-medium transition-all ${
                    isSelected
                      ? 'bg-amber-500 text-neutral-950 font-bold shadow-sm'
                      : 'bg-neutral-900 border border-neutral-800 text-neutral-400 hover:text-white'
                  }`}
                >
                  {noteLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
          {/* Active Temperament Details Card */}
          <div className="p-4 rounded-2xl bg-neutral-950 border border-amber-500/30 shadow-md">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono uppercase text-amber-400">
                  {activeTemp.era}
                </span>
                <h3 className="text-base font-bold text-white mt-0.5">
                  {activeTemp.name}
                </h3>
              </div>
              <div className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-mono">
                Tonique : {notation === 'solfege' ? SOLFEGE_MAP[rootNote] : rootNote}
              </div>
            </div>

            <p className="text-xs text-neutral-300 mt-2 leading-relaxed">
              {activeTemp.description}
            </p>

            <div className="mt-2 text-xs text-neutral-400">
              <span className="font-semibold text-neutral-300">Usage recommandé : </span>
              {activeTemp.musicalUse}
            </div>

            {/* Visual Deviation Bar Grid */}
            <div className="mt-4 pt-3 border-t border-neutral-800/80">
              <div className="text-[11px] font-mono text-neutral-400 mb-2 flex items-center justify-between">
                <span>Écarts en cents par rapport au 12-TET :</span>
                <span className="text-neutral-500">(- bas / + haut)</span>
              </div>

              <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                {NOTE_NAMES.map(n => {
                  const offset = getCentOffsetForNote(n, activeTemp, rootNote);
                  const isRoot = n === rootNote;
                  const label = notation === 'solfege' ? SOLFEGE_MAP[n] : n;

                  return (
                    <div
                      key={n}
                      className={`flex flex-col items-center p-1.5 rounded-lg border text-center ${
                        isRoot
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-neutral-900 border-neutral-800 text-neutral-300'
                      }`}
                    >
                      <span className="text-[11px] font-bold truncate w-full">
                        {label}
                      </span>
                      <span
                        className={`text-[10px] font-mono mt-0.5 ${
                          offset === 0
                            ? 'text-neutral-500'
                            : offset > 0
                            ? 'text-sky-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {offset > 0 ? `+${offset}` : offset}¢
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* List of all selectable temperaments */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-neutral-400 uppercase tracking-wider block px-1">
              Choisir un tempérament
            </span>

            {TEMPERAMENTS.map(temp => {
              const isSelected = temp.id === currentTemperamentId;

              return (
                <div
                  key={temp.id}
                  onClick={() => onSelectTemperament(temp.id)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-amber-950/30 border-amber-500/60 shadow-lg shadow-amber-500/5 ring-1 ring-amber-500/30'
                      : 'bg-neutral-950/70 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-800/30'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-neutral-100">
                        {temp.name}
                      </span>
                    </div>
                    <span className="text-[11px] text-amber-400/90 font-mono block mt-0.5">
                      {temp.era}
                    </span>
                    <p className="text-xs text-neutral-400 mt-1 line-clamp-2">
                      {temp.description}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {isSelected ? (
                      <div className="w-7 h-7 rounded-full bg-amber-500 text-neutral-950 flex items-center justify-center">
                        <Check className="w-4 h-4 stroke-[3]" />
                      </div>
                    ) : (
                      <div className="w-7 h-7 rounded-full border border-neutral-700 hover:border-neutral-500" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-800 flex items-center justify-between">
          <span className="text-xs text-neutral-400">
            {TEMPERAMENTS.length} tempéraments disponibles
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white bg-neutral-800 rounded-xl min-h-[40px]"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
