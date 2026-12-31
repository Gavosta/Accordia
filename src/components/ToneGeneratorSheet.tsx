import React, { useState } from 'react';
import { NoteName, NotationSystem } from '../types/tuner';
import { NOTE_NAMES, SOLFEGE_MAP, getTemperamentFrequency } from '../utils/temperaments';
import { toneGenerator, InstrumentTimbre } from '../utils/audioToneGenerator';
import { Radio, Volume2, Square, Play, Sparkles, Sliders } from 'lucide-react';

interface ToneGeneratorSheetProps {
  notation: NotationSystem;
  a4Frequency: number;
  temperamentId: string;
  temperamentRoot: NoteName;
  isOpen: boolean;
  onClose: () => void;
}

export const ToneGeneratorSheet: React.FC<ToneGeneratorSheetProps> = ({
  notation,
  a4Frequency,
  temperamentId,
  temperamentRoot,
  isOpen,
  onClose
}) => {
  const [selectedNote, setSelectedNote] = useState<NoteName>('A');
  const [selectedOctave, setSelectedOctave] = useState<number>(4);
  const [timbre, setTimbre] = useState<InstrumentTimbre>('guitar');
  const [isDroneOn, setIsDroneOn] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.55);

  if (!isOpen) return null;

  const currentFreq = getTemperamentFrequency(
    selectedNote,
    selectedOctave,
    a4Frequency,
    temperamentId,
    temperamentRoot
  );

  const handlePlayOneShot = (note: NoteName, octave: number) => {
    setSelectedNote(note);
    setSelectedOctave(octave);
    const freq = getTemperamentFrequency(note, octave, a4Frequency, temperamentId, temperamentRoot);
    
    if (isDroneOn) {
      toneGenerator.startDrone(freq, timbre, volume);
    } else {
      toneGenerator.playTone(freq, 2200, timbre, volume);
    }
  };

  const toggleDrone = () => {
    if (isDroneOn) {
      toneGenerator.stopTone();
      setIsDroneOn(false);
    } else {
      toneGenerator.startDrone(currentFreq, timbre, volume);
      setIsDroneOn(true);
    }
  };

  const handleOctaveChange = (oct: number) => {
    setSelectedOctave(oct);
    if (isDroneOn) {
      const freq = getTemperamentFrequency(selectedNote, oct, a4Frequency, temperamentId, temperamentRoot);
      toneGenerator.startDrone(freq, timbre, volume);
    }
  };

  const handleTimbreChange = (t: InstrumentTimbre) => {
    setTimbre(t);
    if (isDroneOn) {
      toneGenerator.startDrone(currentFreq, t, volume);
    }
  };

  const handleClose = () => {
    if (isDroneOn) {
      toneGenerator.stopTone();
      setIsDroneOn(false);
    }
    onClose();
  };

  const timbreOptions: { id: InstrumentTimbre; label: string; sub: string }[] = [
    { id: 'guitar', label: 'Guitare Acoustique', sub: 'Table épicéa & Impulsion bois' },
    { id: 'piano', label: 'Piano à Queue', sub: 'Trichorde & Marteau feutre' },
    { id: 'violin', label: 'Violon Concert', sub: 'Frotté archet & 4 formants bois' },
    { id: 'bass', label: 'Basse Acoustique', sub: 'Attaque profonde & Rondeur' },
    { id: 'diapason', label: 'Diapason d\'Acier', sub: 'Frappe métallique & Onde pure' },
    { id: 'harpsichord', label: 'Clavecin Baroque', sub: 'Plectre plume historique' },
    { id: 'ukulele', label: 'Ukulélé / Folk', sub: 'Corde nylon claire' }
  ];

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:justify-center items-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="studio-panel border-t sm:border border-neutral-800/90 rounded-t-3xl sm:rounded-3xl w-full max-w-xl lg:max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden pb-safe">
        {/* Drag handle */}
        <div className="sm:hidden pt-3 pb-1">
          <div className="w-10 h-1 bg-neutral-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Radio className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Diapason & Générateur de son
              </h2>
              <p className="text-xs text-neutral-400">
                Génération de fréquences de référence et bourdon d'intonation
              </p>
            </div>
          </div>

          {/* Quick Diapason A440 Button */}
          <button
            onClick={() => handlePlayOneShot('A', 4)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 text-xs font-semibold min-h-[36px]"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>La 440 Hz</span>
          </button>
        </div>

        {/* Main interactive generator card */}
        <div className="p-5 flex flex-col items-center justify-center border-b border-neutral-800/80 bg-neutral-950/60">
          <div className="text-center">
            <span className="text-5xl font-black text-white tracking-tight">
              {notation === 'solfege' ? SOLFEGE_MAP[selectedNote] : selectedNote}
              <span className="text-2xl font-mono text-neutral-400 ml-1">
                {selectedOctave}
              </span>
            </span>

            <div className="mt-1 font-mono text-sm text-sky-400">
              {currentFreq.toFixed(2)} Hz
            </div>

            <div className="mt-0.5 text-xs text-neutral-500">
              {notation === 'solfege' ? selectedNote : SOLFEGE_MAP[selectedNote]} · Octave {selectedOctave}
            </div>
          </div>

          {/* Master Play / Drone Button */}
          <div className="mt-4 flex items-center gap-3">
            <button
              onClick={() => handlePlayOneShot(selectedNote, selectedOctave)}
              className="px-5 py-2.5 rounded-2xl bg-neutral-800 hover:bg-neutral-700 active:scale-95 text-white text-xs font-bold flex items-center gap-2 transition-all min-h-[44px]"
            >
              <Play className="w-4 h-4 fill-current text-sky-400" />
              <span>Jouer la note (2s)</span>
            </button>

            <button
              onClick={toggleDrone}
              className={`px-5 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all active:scale-95 min-h-[44px] ${
                isDroneOn
                  ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30 animate-pulse'
                  : 'bg-sky-500 text-neutral-950 hover:bg-sky-400 shadow-lg shadow-sky-500/20'
              }`}
            >
              {isDroneOn ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  <span>Arrêter le bourdon</span>
                </>
              ) : (
                <>
                  <Radio className="w-4 h-4" />
                  <span>Bourdon continu</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Note Grid & Octaves */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Chromatic Note Buttons */}
          <div>
            <label className="block text-xs font-semibold text-neutral-400 mb-2">
              Note à générer
            </label>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
              {NOTE_NAMES.map(n => {
                const isSelected = selectedNote === n;
                const label = notation === 'solfege' ? SOLFEGE_MAP[n] : n;
                const subLabel = notation === 'solfege' ? n : SOLFEGE_MAP[n];

                return (
                  <button
                    key={n}
                    onClick={() => handlePlayOneShot(n, selectedOctave)}
                    className={`py-3 rounded-xl border text-center transition-all min-h-[48px] ${
                      isSelected
                        ? 'bg-sky-500 text-neutral-950 font-bold border-sky-400 shadow-md shadow-sky-500/20'
                        : 'bg-neutral-950 border-neutral-800 text-neutral-200 hover:border-neutral-700'
                    }`}
                  >
                    <span className="text-sm block">{label}</span>
                    <span className={`text-[10px] block opacity-70 ${isSelected ? 'text-neutral-900' : 'text-neutral-500'}`}>
                      {subLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Octave Selector */}
          <div>
            <label className="block text-xs font-semibold text-neutral-400 mb-2">
              Octave (Hauteur)
            </label>
            <div className="flex items-center gap-1.5 p-1 bg-neutral-950 rounded-xl border border-neutral-800">
              {[1, 2, 3, 4, 5, 6].map(oct => (
                <button
                  key={oct}
                  onClick={() => handleOctaveChange(oct)}
                  className={`flex-1 py-2 text-xs font-mono font-bold rounded-lg transition-all min-h-[38px] ${
                    selectedOctave === oct
                      ? 'bg-neutral-800 text-sky-400 shadow-sm'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  Oct {oct}
                </button>
              ))}
            </div>
          </div>

          {/* Timbre & Acoustic Models */}
          <div>
            <label className="block text-xs font-semibold text-neutral-400 mb-2">
              Modèle acoustique de l'instrument
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {timbreOptions.map(t => (
                <button
                  key={t.id}
                  onClick={() => handleTimbreChange(t.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all min-h-[50px] ${
                    timbre === t.id
                      ? 'bg-sky-950/40 border-sky-500/60 text-sky-300 ring-1 ring-sky-500/30'
                      : 'bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <span className="text-xs font-bold block truncate">{t.label}</span>
                  <span className="text-[10px] text-neutral-500 block truncate">{t.sub}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-800 flex items-center justify-end">
          <button
            onClick={handleClose}
            className="px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white bg-neutral-800 rounded-xl min-h-[40px]"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};
