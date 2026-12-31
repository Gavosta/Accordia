import React, { useState } from 'react';
import { InstrumentPreset, NotationSystem } from '../types/tuner';
import { getAllInstruments, deleteCustomTuning } from '../utils/instrumentsData';
import { SOLFEGE_MAP } from '../utils/temperaments';
import { Guitar, Plus, Trash2, Check, Music2, Sliders, ChevronRight } from 'lucide-react';

interface InstrumentSheetProps {
  currentInstrument: InstrumentPreset;
  onSelectInstrument: (instrument: InstrumentPreset) => void;
  notation: NotationSystem;
  onOpenCustomModal: () => void;
  isOpen: boolean;
  onClose: () => void;
}

export const InstrumentSheet: React.FC<InstrumentSheetProps> = ({
  currentInstrument,
  onSelectInstrument,
  notation,
  onOpenCustomModal,
  isOpen,
  onClose
}) => {
  const [filter, setFilter] = useState<string>('all');
  const [refreshKey, setRefreshKey] = useState(0);

  if (!isOpen) return null;

  const instruments = getAllInstruments();

  const filteredInstruments = instruments.filter(inst => {
    if (filter === 'all') return true;
    if (filter === 'custom') return inst.isCustom;
    return inst.category === filter;
  });

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    deleteCustomTuning(id);
    setRefreshKey(prev => prev + 1);
  };

  const categories = [
    { id: 'all', label: 'Tous' },
    { id: 'guitar', label: 'Guitare' },
    { id: 'bass', label: 'Basse' },
    { id: 'strings', label: 'Cordes Quatuor' },
    { id: 'folk', label: 'Folk & Banjo' },
    { id: 'custom', label: 'Mes Accordages' }
  ];

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle affordance */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Guitar className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Instruments & Accordages
              </h2>
              <p className="text-xs text-neutral-400">
                Sélectionnez un preset ou créez votre accordage sur-mesure
              </p>
            </div>
          </div>
          
          <button
            onClick={onOpenCustomModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-semibold transition-colors min-h-[36px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nouveau</span>
          </button>
        </div>

        {/* Categories Segmented Control */}
        <div className="px-5 pt-3 pb-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 p-1 bg-neutral-950 rounded-xl border border-neutral-800/80 min-w-max">
            {categories.map(cat => (
              <button
                key={cat.id}
                onClick={() => setFilter(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap min-h-[32px] ${
                  filter === cat.id
                    ? 'bg-neutral-800 text-emerald-400 shadow-sm'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Instruments List */}
        <div className="flex-1 overflow-y-auto px-5 py-2 space-y-2.5">
          {filteredInstruments.map(item => {
            const isSelected = item.id === currentInstrument.id;

            return (
              <div
                key={item.id}
                onClick={() => {
                  onSelectInstrument(item);
                  onClose();
                }}
                className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  isSelected
                    ? 'bg-emerald-950/40 border-emerald-500/60 shadow-lg shadow-emerald-500/5 ring-1 ring-emerald-500/30'
                    : 'bg-neutral-950/80 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-800/30'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-neutral-100 truncate">
                      {item.name}
                    </span>
                    {item.isCustom && (
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Personnalisé
                      </span>
                    )}
                  </div>

                  {item.description && (
                    <p className="text-xs text-neutral-400 mt-0.5 line-clamp-1">
                      {item.description}
                    </p>
                  )}

                  {/* Strings Preview */}
                  {item.strings.length > 0 ? (
                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                      {item.strings.map((str, idx) => (
                        <span
                          key={str.id}
                          className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-300"
                        >
                          {notation === 'solfege' ? SOLFEGE_MAP[str.note] || str.note : str.note}
                          <span className="text-[9px] text-neutral-500 ml-0.5">{str.octave}</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="inline-block text-[11px] text-emerald-400/80 mt-1 font-mono">
                      Toutes les 12 notes chromatiques
                    </span>
                  )}
                </div>

                {/* Right Action: Checkmark or Delete (if custom) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.isCustom && (
                    <button
                      onClick={(e) => handleDelete(e, item.id)}
                      className="p-2 text-neutral-500 hover:text-rose-400 rounded-lg hover:bg-neutral-800 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                      title="Supprimer cet accordage"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  {isSelected ? (
                    <div className="w-7 h-7 rounded-full bg-emerald-500 text-neutral-950 flex items-center justify-center">
                      <Check className="w-4 h-4 stroke-[3]" />
                    </div>
                  ) : (
                    <ChevronRight className="w-4 h-4 text-neutral-600" />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-800 flex items-center justify-between">
          <span className="text-xs text-neutral-400">
            {filteredInstruments.length} accordage{filteredInstruments.length > 1 ? 's' : ''} disponible{filteredInstruments.length > 1 ? 's' : ''}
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
