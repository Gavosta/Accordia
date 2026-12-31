import React from 'react';
import { InstrumentPreset, InstrumentString, NotationSystem, NoteName } from '../types/tuner';
import { SOLFEGE_MAP } from '../utils/temperaments';
import { Volume2 } from 'lucide-react';

interface StringSelectorProps {
  instrument: InstrumentPreset;
  selectedStringId: string | null; // null means 'AUTO'
  autoStringId?: string | null; // string currently recognised in AUTO mode
  onSelectString: (stringId: string | null) => void;
  tunedStringIds: Set<string>;
  notation: NotationSystem;
  onPlayStringReference: (str: InstrumentString) => void;
}

export const StringSelector: React.FC<StringSelectorProps> = ({
  instrument,
  selectedStringId,
  autoStringId = null,
  onSelectString,
  tunedStringIds,
  notation,
  onPlayStringReference
}) => {
  if (instrument.strings.length === 0) {
    return (
      <div className="w-full max-w-sm mx-auto px-4 py-2 flex items-center justify-center">
        <div className="text-xs text-neutral-400 bg-neutral-900/60 border border-neutral-800/80 rounded-xl px-4 py-2 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Mode Chromatique : Détection universelle de toutes les notes</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm md:max-w-md lg:max-w-lg mx-auto px-2">
      {/* Top selector bar with Auto button */}
      <div className="flex items-center justify-between px-2 mb-2">
        <span className="text-xs font-semibold text-neutral-300">
          Cordes de l'instrument
        </span>
        <button
          onClick={() => onSelectString(null)}
          className={`text-xs px-2.5 py-1 rounded-md transition-all font-medium min-h-[32px] flex items-center gap-1 ${
            selectedStringId === null
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : 'text-neutral-400 bg-neutral-900 border border-neutral-800 hover:text-neutral-200'
          }`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${selectedStringId === null ? 'bg-emerald-400' : 'bg-neutral-500'}`} />
          Détection Auto
        </button>
      </div>

      {/* Horizontal Scrollable / Flexible String Buttons */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar justify-start sm:justify-center px-1">
        {instrument.strings.map((str, idx) => {
          const isSelected = selectedStringId === str.id;
          const isAutoActive = selectedStringId === null && autoStringId === str.id;
          const isTuned = tunedStringIds.has(str.id);
          const noteLabel = notation === 'solfege' ? SOLFEGE_MAP[str.note as NoteName] || str.note : str.note;

          return (
            <div
              key={str.id}
              className="flex-1 min-w-[50px] max-w-[62px] flex flex-col items-center"
            >
              <button
                onClick={() => onSelectString(isSelected ? null : str.id)}
                className={`w-full min-h-[52px] rounded-xl flex flex-col items-center justify-center p-1.5 transition-all relative border ${
                  isSelected || isAutoActive
                    ? 'bg-emerald-950/60 border-emerald-500 text-white shadow-[0_0_12px_rgba(16,185,129,0.3)] ring-1 ring-emerald-500/50'
                    : isTuned
                    ? 'bg-neutral-900/90 border-emerald-600/50 text-emerald-300'
                    : 'bg-neutral-900/60 border-neutral-800 text-neutral-300 hover:border-neutral-700 hover:bg-neutral-800/50'
                }`}
                aria-label={`Corde ${instrument.strings.length - idx}: ${noteLabel}${str.octave}`}
              >
                {/* String number label */}
                <span className="text-[10px] text-neutral-500 font-mono leading-none mb-0.5">
                  #{instrument.strings.length - idx}
                </span>

                {/* Note Name */}
                <div className="flex items-baseline gap-0.5">
                  <span className="text-sm font-bold leading-tight">
                    {noteLabel}
                  </span>
                  <span className="text-[10px] opacity-70 font-mono">
                    {str.octave}
                  </span>
                </div>

                {/* Tuned indicator dot */}
                {isTuned && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-neutral-950" />
                )}
              </button>

              {/* Sound play trigger for reference */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayStringReference(str);
                }}
                title="Écouter la note"
                className="mt-1 p-1 text-neutral-500 hover:text-emerald-400 active:text-emerald-300 transition-colors min-h-[30px] min-w-[30px] flex items-center justify-center rounded-md"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
