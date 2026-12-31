import React, { useEffect, useRef } from 'react';
import {
  InstrumentPreset,
  InstrumentString,
  PitchDetectionResult,
  TunerSettings
} from '../types/tuner';
import { SOLFEGE_MAP } from '../utils/temperaments';
import {
  Sparkles,
  ArrowUp,
  ArrowDown
} from 'lucide-react';

interface InteractiveInstrumentTunerProps {
  currentInstrument: InstrumentPreset;
  pitchResult: PitchDetectionResult | null;
  isListening: boolean;
  settings: TunerSettings;
  selectedStringId: string | null;
  autoStringId?: string | null;
  onSelectString: (stringId: string | null) => void;
  tunedStringIds: Set<string>;
  onPlayStringReference: (str: InstrumentString) => void;
  selectedCapoFret: number;
  livePitchRef?: React.MutableRefObject<PitchDetectionResult | null>;
  desktopMicCta?: React.ReactNode;
}

export const InteractiveInstrumentTuner: React.FC<InteractiveInstrumentTunerProps> = ({
  currentInstrument,
  pitchResult,
  isListening,
  settings,
  selectedStringId,
  autoStringId = null,
  onSelectString,
  tunedStringIds,
  onPlayStringReference,
  selectedCapoFret,
  livePitchRef,
  desktopMicCta
}) => {
  // Direct SVG refs for 60fps zero-lag needle and string vibration without React re-renders
  const needleRef = useRef<SVGGElement | null>(null);
  const needleAngleRef = useRef<number>(0);
  const activeStringPathRef = useRef<SVGPathElement | null>(null);
  const stringGeoRef = useRef<{
    postX: number;
    pegY: number;
    nutSlotX: number;
    isVibrating: boolean;
    volume: number;
  }>({
    postX: 135,
    pegY: 55,
    nutSlotX: 134,
    isVibrating: false,
    volume: 0
  });

  const strings = currentInstrument.strings;
  const isChromatic = strings.length === 0;

  // Auto-detect closest string if in Auto mode
  const activeString = React.useMemo(() => {
    if (selectedStringId) {
      return strings.find((s) => s.id === selectedStringId) || null;
    }
    if (autoStringId) {
      return strings.find((s) => s.id === autoStringId) || null;
    }
    if (!pitchResult || pitchResult.clarity < 0.55) return null;

    let closest: InstrumentString | null = null;
    for (const str of strings) {
      if (str.note === pitchResult.note) {
        const octaveDiff = Math.abs(str.octave - pitchResult.octave);
        if (octaveDiff === 0) {
          return str;
        } else if (octaveDiff === 1 && !closest) {
          closest = str;
        }
      }
    }
    return closest || strings[0] || null;
  }, [selectedStringId, autoStringId, pitchResult, strings]);

  const realCents = pitchResult ? pitchResult.cents : 0;
  const effectiveCents = realCents;
  const inTune = pitchResult ? Math.abs(realCents) <= settings.toleranceCents : false;
  const clarity = pitchResult?.clarity ?? 0;
  const isSignalActive = isListening && pitchResult !== null && clarity >= 0.45;
  const trend = pitchResult?.trendCentsPerSec ?? 0;

  // 60fps direct SVG animation loop for needle + string vibration (ZERO React re-render lag)
  const targetCentsRef = useRef<number>(0);
  const isSignalActiveRef = useRef<boolean>(false);
  const isListeningRef = useRef<boolean>(false);
  targetCentsRef.current = effectiveCents;
  isSignalActiveRef.current = isSignalActive;
  isListeningRef.current = isListening;

  useEffect(() => {
    let rafId = 0;

    const tick = (t: number) => {
      rafId = requestAnimationFrame(tick);

      // 1. Read livePitchRef directly at 60fps so needle never stalls on throttled React state
      const live = isListeningRef.current ? livePitchRef?.current : null;
      const hasLive = Boolean(live && live.frequency > 0 && live.clarity >= 0.4);
      const activeSignal = hasLive || isSignalActiveRef.current;
      const liveCents = hasLive && live ? live.cents : targetCentsRef.current;

      let targetAngle = 0;
      if (activeSignal) {
        const absCents = Math.abs(liveCents);
        if (absCents <= 50) {
          targetAngle = (liveCents / 50) * 45;
        } else {
          // Soft compression beyond +-50 cents so detuning from >50c still animates smoothly
          targetAngle = Math.sign(liveCents) * (45 + 6 * Math.tanh((absCents - 50) / 120));
        }
      }

      const diff = targetAngle - needleAngleRef.current;
      needleAngleRef.current += Math.abs(diff) < 0.05 ? diff : diff * 0.22;

      if (needleRef.current) {
        needleRef.current.setAttribute(
          'transform',
          `rotate(${needleAngleRef.current.toFixed(2)} 0 10)`
        );
      }

      // 2. Update active string vibration path directly via DOM ref
      const geo = stringGeoRef.current;
      if (activeStringPathRef.current) {
        if (geo.isVibrating) {
          const animTime = t * 0.025;
          const amp = Math.min(4.8, geo.volume * 60 + 1.4);
          const p1X = (geo.nutSlotX + Math.sin(animTime) * amp).toFixed(2);
          const p2X = (geo.nutSlotX - Math.sin(animTime * 1.2) * amp).toFixed(2);
          const p3X = (geo.nutSlotX + Math.sin(animTime * 1.4) * (amp * 0.7)).toFixed(2);
          activeStringPathRef.current.setAttribute(
            'd',
            `M ${geo.postX} ${geo.pegY} L ${geo.nutSlotX} 202 Q ${p1X} 260, ${geo.nutSlotX} 300 Q ${p2X} 360, ${p3X} 400 L ${geo.nutSlotX} 440`
          );
        } else {
          activeStringPathRef.current.setAttribute(
            'd',
            `M ${geo.postX} ${geo.pegY} L ${geo.nutSlotX} 202 L ${geo.nutSlotX} 440`
          );
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [livePitchRef]);

  const displayNote = pitchResult
    ? settings.notation === 'solfege'
      ? pitchResult.solfege
      : pitchResult.note
    : '--';
  const displayOctave = pitchResult?.octave ?? '';

  const getTuningGuidance = () => {
    if (!isSignalActive) {
      return {
        text: isListening ? 'Écoute continue... faites sonner une corde' : 'Microphone arrêté',
        status: 'idle',
        color: 'text-neutral-400'
      };
    }
    if (inTune) {
      return {
        text: 'PARFAITEMENT ACCORDÉ !',
        status: 'intune',
        color: 'text-emerald-400 font-bold'
      };
    }
    if (effectiveCents < -settings.toleranceCents) {
      return {
        text: `TROP BAS (${effectiveCents.toFixed(1)} ¢) ➔ Tendre / Monter`,
        status: 'flat',
        color: 'text-amber-400 font-bold'
      };
    }
    return {
      text: `TROP HAUT (+${effectiveCents.toFixed(1)} ¢) ➔ Détendre / Baisser`,
      status: 'sharp',
      color: 'text-rose-400 font-bold'
    };
  };

  const guidance = getTuningGuidance();
  const tunedCount = strings.filter((s) => tunedStringIds.has(s.id)).length;

  const trendText = !isSignalActive
    ? null
    : trend > 4
    ? '↑ Tonalité monte'
    : trend < -4
    ? '↓ Tonalité descend'
    : '● Stable';

  return (
    <div className="w-full studio-panel border border-neutral-800/90 rounded-3xl p-3 sm:p-4 lg:p-5 relative overflow-hidden">
      {/* Glow halo when in tune */}
      {inTune && isSignalActive && (
        <div className="absolute inset-0 bg-emerald-500/8 pointer-events-none animate-pulse rounded-3xl" />
      )}

      {/* Top bar: Instrument name & Tuned count badge */}
      <div className="flex items-center justify-between mb-1.5 lg:mb-3 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs sm:text-sm font-bold text-neutral-200 truncate">
            {currentInstrument.name}
          </span>
          {selectedCapoFret > 0 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-semibold shrink-0">
              Capo {selectedCapoFret}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {strings.length > 0 && (
            <span className="text-[10px] sm:text-[11px] font-mono px-2 py-0.5 rounded-full bg-neutral-900 border border-neutral-800 text-neutral-400">
              {tunedCount}/{strings.length} accordées
            </span>
          )}

          <button
            onClick={() => onSelectString(null)}
            className={`text-[10px] px-2 py-0.5 rounded-full font-mono transition-all border ${
              selectedStringId === null
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-neutral-800 text-neutral-400 border-neutral-700 hover:text-neutral-200'
            }`}
          >
            Auto
          </button>
        </div>
      </div>

      {/* Responsive Cockpit Grid: stacked compact on mobile, 2-column studio view on Windows/desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)] gap-2 lg:gap-6 lg:items-center">
      <div className="flex flex-col items-center justify-center">
      {/* 1. PRECISION 60FPS METER DISPLAY */}
      <div className="relative w-full max-w-md lg:max-w-lg aspect-[2.35/1] max-h-32 sm:max-h-36 lg:max-h-56 flex flex-col items-center justify-center">
        <svg className="w-full h-full overflow-visible" viewBox="-120 -80 240 105">
          <defs>
            <linearGradient id="meterGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#ef4444" />
              <stop offset="35%" stopColor="#f59e0b" />
              <stop offset="47%" stopColor="#10b981" />
              <stop offset="53%" stopColor="#10b981" />
              <stop offset="65%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#ef4444" />
            </linearGradient>

            <filter id="needleGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Background Arc Track */}
          <path
            d="M -90 10 A 95 95 0 0 1 90 10"
            fill="none"
            stroke="#262626"
            strokeWidth="10"
            strokeLinecap="round"
          />

          {/* Colored Active Meter Arc */}
          <path
            d="M -90 10 A 95 95 0 0 1 90 10"
            fill="none"
            stroke="url(#meterGradient)"
            strokeWidth="5"
            strokeLinecap="round"
            opacity={isSignalActive ? 0.95 : 0.4}
          />

          {/* Center Perfect In-Tune Notch */}
          <line
            x1="0"
            y1="-87"
            x2="0"
            y2="-73"
            stroke="#10b981"
            strokeWidth="3.5"
            strokeLinecap="round"
            filter={inTune && isSignalActive ? 'url(#needleGlow)' : undefined}
          />

          {/* Scale Cents Ticks */}
          {[-50, -40, -30, -20, -10, 0, 10, 20, 30, 40, 50].map((c) => {
            const tickAngle = (c / 50) * 45;
            const rad = (tickAngle - 90) * (Math.PI / 180);
            const r1 = 92;
            const r2 = c % 10 === 0 ? 84 : 87;
            const x1 = Math.cos(rad) * r1;
            const y1 = Math.sin(rad) * r1 + 10;
            const x2 = Math.cos(rad) * r2;
            const y2 = Math.sin(rad) * r2 + 10;

            return (
              <g key={c}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={c === 0 ? '#10b981' : '#525252'}
                  strokeWidth={c === 0 ? 2.5 : 1.2}
                />
                {c % 20 === 0 && (
                  <text
                    x={Math.cos(rad) * 74}
                    y={Math.sin(rad) * 74 + 11}
                    fill="#737373"
                    fontSize="7.5"
                    fontFamily="monospace"
                    textAnchor="middle"
                    dominantBaseline="middle"
                  >
                    {c > 0 ? `+${c}` : c}
                  </text>
                )}
              </g>
            );
          })}

          {/* 60fps Zero-Lag Dynamic Tracking Needle */}
          <g ref={needleRef} transform="rotate(0 0 10)">
            <line
              x1="0"
              y1="10"
              x2="0"
              y2="-78"
              stroke={
                inTune
                  ? '#10b981'
                  : isSignalActive
                  ? effectiveCents < 0
                    ? '#f59e0b'
                    : '#f43f5e'
                  : '#737373'
              }
              strokeWidth={inTune ? '3.5' : '2.5'}
              strokeLinecap="round"
              filter={inTune && isSignalActive ? 'url(#needleGlow)' : undefined}
            />
            <circle
              cx="0"
              cy="10"
              r="6"
              fill="#171717"
              stroke={inTune ? '#10b981' : '#525252'}
              strokeWidth="2.5"
            />
            <circle cx="0" cy="10" r="2.5" fill={inTune ? '#10b981' : '#a3a3a3'} />
          </g>
        </svg>

        {/* Central Pitch & Frequency Display */}
        <div className="absolute bottom-0 flex flex-col items-center">
          <div className="flex items-baseline gap-1">
            <span
              className={`text-4xl sm:text-5xl font-black font-mono tracking-tight transition-colors ${
                inTune ? 'text-emerald-400' : isSignalActive ? 'text-white' : 'text-neutral-500'
              }`}
            >
              {displayNote}
            </span>
            <span className="text-xl font-mono text-neutral-400 font-bold">
              {displayOctave}
            </span>
          </div>

          <div className="flex items-center gap-2 mt-0.5">
            <span
              className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full border tabular-nums ${
                inTune
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : isSignalActive
                  ? effectiveCents < 0
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-neutral-850 text-neutral-400 border-neutral-700'
              }`}
            >
              {isSignalActive ? `${effectiveCents > 0 ? '+' : ''}${effectiveCents.toFixed(1)} cts` : '0.0 cts'}
            </span>

            <span className="text-xs font-mono text-neutral-400 tabular-nums">
              {pitchResult?.frequency ? `${pitchResult.frequency.toFixed(1)} Hz` : '-- Hz'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Tuning Direction & Pitch Movement Trend Guidance Banner */}
      <div className="w-full max-w-md my-1.5 lg:my-3 py-1.5 border-y border-neutral-800/80 text-center space-y-0.5">
        <div className={`text-xs lg:text-sm flex items-center justify-center gap-1.5 transition-all ${guidance.color}`}>
          {guidance.status === 'intune' && <Sparkles className="w-3.5 h-3.5 text-emerald-400 fill-current" />}
          {guidance.status === 'flat' && <ArrowUp className="w-3.5 h-3.5 text-amber-400 animate-bounce" />}
          {guidance.status === 'sharp' && <ArrowDown className="w-3.5 h-3.5 text-rose-400 animate-bounce" />}
          <span>{guidance.text}</span>
        </div>
        {trendText && (
          <div className="text-[10px] lg:text-[11px] font-mono text-neutral-400">
            Mouvement détecté :{' '}
            <span
              className={
                trend > 4
                  ? 'text-amber-300 font-bold'
                  : trend < -4
                  ? 'text-sky-300 font-bold'
                  : 'text-emerald-300 font-semibold'
              }
            >
              {trendText}
            </span>
          </div>
        )}
      </div>

      {/* Desktop integrated Mic CTA */}
      {desktopMicCta && (
        <div className="hidden lg:flex w-full justify-center mt-2">
          {desktopMicCta}
        </div>
      )}
      </div>

      {/* 2. THE VISUAL INSTRUMENT HEADSTOCK & VIBRATING STRINGS */}
      <div className="w-full lg:border-l lg:border-neutral-800/70 lg:pl-6 flex flex-col justify-center">
      {!isChromatic ? (
        <div className="w-full relative overflow-hidden">
          <div className="relative z-10 flex items-center justify-between mb-1 px-1">
            <div className="flex items-center gap-2">
              <div className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span className="text-[10px] lg:text-[11px] uppercase font-mono font-bold tracking-wider text-neutral-400">
                Tête &amp; Mécaniques
              </span>
            </div>

            <span className="text-[10px] text-neutral-500 font-mono">
              Touchez une cheville
            </span>
          </div>

          <div className="relative z-10 w-full flex justify-center py-0.5">
            <svg
              className="w-full max-w-[300px] sm:max-w-[340px] lg:max-w-md max-h-[38vh] sm:max-h-[44vh] lg:max-h-[54vh] h-auto"
              viewBox="0 0 380 440"
              style={{ filter: 'drop-shadow(0 12px 24px rgba(0,0,0,0.55))' }}
            >
              <defs>
                <linearGradient id="headstockWood" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#2e1a11" />
                  <stop offset="35%" stopColor="#45271a" />
                  <stop offset="70%" stopColor="#2e1a11" />
                  <stop offset="100%" stopColor="#1a0e09" />
                </linearGradient>

                <linearGradient id="chromePeg" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#f3f4f6" />
                  <stop offset="50%" stopColor="#9ca3af" />
                  <stop offset="100%" stopColor="#4b5563" />
                </linearGradient>

                <linearGradient id="brassPost" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#d97706" />
                  <stop offset="50%" stopColor="#fef3c7" />
                  <stop offset="100%" stopColor="#92400e" />
                </linearGradient>

                <linearGradient id="boneNut" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#fafaf9" />
                  <stop offset="100%" stopColor="#d6d3d1" />
                </linearGradient>

                <filter id="stringGlowEmerald" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="stringGlowAmber" x="-50%" y="-50%" width="200%" height="200%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <path
                d="M 130 180 
                   C 120 120, 105 80, 110 30 
                   C 115 10, 150 15, 190 25 
                   C 230 15, 265 10, 270 30 
                   C 275 80, 260 120, 250 180 
                   L 255 200 
                   L 125 200 Z"
                fill="url(#headstockWood)"
                stroke="#573322"
                strokeWidth="2.5"
              />

              <polygon
                points="180,60 200,60 195,110 185,110"
                fill="#171717"
                stroke="#d4af37"
                strokeWidth="1"
              />
              <circle cx="190" cy="80" r="3" fill="#d4af37" />

              <text
                x="190"
                y="145"
                textAnchor="middle"
                fill="#f5f5f4"
                fontSize="11"
                fontFamily="serif"
                fontStyle="italic"
                letterSpacing="1"
                opacity="0.8"
              >
                Accordia
              </text>

              <rect
                x="120"
                y="196"
                width="140"
                height="12"
                rx="2"
                fill="url(#boneNut)"
                stroke="#a8a29e"
                strokeWidth="1"
              />

              <rect
                x="122"
                y="208"
                width="136"
                height="230"
                fill="#1c1917"
                stroke="#292524"
                strokeWidth="1.5"
              />

              {[260, 320, 385].map((fretY, i) => (
                <g key={fretY}>
                  <line x1="122" y1={fretY} x2="258" y2={fretY} stroke="#a8a29e" strokeWidth="2" />
                  <line x1="122" y1={fretY - 1} x2="258" y2={fretY - 1} stroke="#57534e" strokeWidth="1" />
                  {(i === 0 || i === 2) && (
                    <circle cx="190" cy={fretY - 30} r="4" fill="#e7e5e4" opacity="0.75" />
                  )}
                </g>
              ))}

              {strings.map((str, idx) => {
                const totalStrings = strings.length;
                const leftCount = Math.ceil(totalStrings / 2);
                const isLeftPeg = idx < leftCount;
                const sideTotal = isLeftPeg
                  ? leftCount
                  : Math.floor(totalStrings / 2);
                const pegIndexOnSide = isLeftPeg
                  ? sideTotal - 1 - idx
                  : idx - leftCount;

                const pegY = 55 + pegIndexOnSide * (120 / Math.max(1, sideTotal - 1 || 1));
                const pegX = isLeftPeg ? 95 : 285;
                const postX = isLeftPeg ? 135 : 245;
                const nutSlotX = 134 + idx * (112 / Math.max(1, totalStrings - 1));

                const isSelected = selectedStringId === str.id;
                const isCurrentActive = activeString?.id === str.id || isSelected;
                const isTuned = tunedStringIds.has(str.id);
                const stringNumber = totalStrings - idx;

                const noteLabel =
                  settings.notation === 'solfege'
                    ? SOLFEGE_MAP[str.note] || str.note
                    : str.note;

                const strokeWidth = 1.0 + (totalStrings - 1 - idx) * 0.45;
                const baseColor = idx < 3 ? '#d97706' : '#e2e8f0';
                const stringPath = `M ${postX} ${pegY} L ${nutSlotX} 202 L ${nutSlotX} 440`;

                if (isCurrentActive) {
                  stringGeoRef.current = {
                    postX,
                    pegY,
                    nutSlotX,
                    isVibrating: isSignalActive && (pitchResult?.volume ?? 0) > 0.0002,
                    volume: pitchResult?.volume ?? 0.02
                  };
                }

                return (
                  <g key={str.id} className="transition-all cursor-pointer">
                    <g
                      onClick={() => {
                        onSelectString(isSelected ? null : str.id);
                        onPlayStringReference(str);
                      }}
                      className="group"
                    >
                      <rect
                        x={Math.min(pegX, postX)}
                        y={pegY - 3}
                        width={Math.abs(postX - pegX)}
                        height="6"
                        fill="url(#brassPost)"
                        stroke="#78350f"
                        strokeWidth="0.5"
                      />

                      <circle
                        cx={postX}
                        cy={pegY}
                        r="5"
                        fill="url(#chromePeg)"
                        stroke="#374151"
                        strokeWidth="1"
                      />

                      <rect
                        x={isLeftPeg ? pegX - 28 : pegX}
                        y={pegY - 14}
                        width="28"
                        height="28"
                        rx="7"
                        fill={
                          isCurrentActive
                            ? inTune
                              ? '#10b981'
                              : effectiveCents < 0
                              ? '#f59e0b'
                              : '#f43f5e'
                            : isTuned
                            ? '#065f46'
                            : 'url(#chromePeg)'
                        }
                        stroke={isCurrentActive ? '#ffffff' : '#374151'}
                        strokeWidth={isCurrentActive ? '2.5' : '1.5'}
                        filter={isCurrentActive ? 'url(#stringGlowEmerald)' : undefined}
                      />

                      <text
                        x={isLeftPeg ? pegX - 14 : pegX + 14}
                        y={pegY - 2}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={isCurrentActive || isTuned ? '#ffffff' : '#111827'}
                        fontSize="9.5"
                        fontFamily="monospace"
                        fontWeight="bold"
                      >
                        {noteLabel}
                      </text>

                      <text
                        x={isLeftPeg ? pegX - 14 : pegX + 14}
                        y={pegY + 7}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={isCurrentActive || isTuned ? '#d1fae5' : '#374151'}
                        fontSize="7.5"
                        fontFamily="monospace"
                      >
                        #{stringNumber}
                      </text>

                      {isCurrentActive && isSignalActive && (
                        <g transform={`translate(${isLeftPeg ? pegX - 38 : pegX + 32}, ${pegY - 6})`}>
                          {inTune ? (
                            <circle cx="6" cy="6" r="6" fill="#10b981" />
                          ) : effectiveCents < 0 ? (
                            <path
                              d="M 2 6 A 4 4 0 1 1 8 10 L 8 12 L 11 9 L 8 6 L 8 8"
                              fill="#f59e0b"
                              className="animate-spin"
                            />
                          ) : (
                            <path
                              d="M 10 6 A 4 4 0 1 0 4 10 L 4 12 L 1 9 L 4 6 L 4 8"
                              fill="#f43f5e"
                              className="animate-spin"
                            />
                          )}
                        </g>
                      )}
                    </g>

                    <path
                      ref={isCurrentActive ? activeStringPathRef : undefined}
                      d={stringPath}
                      fill="none"
                      stroke={
                        isCurrentActive
                          ? inTune
                            ? '#10b981'
                            : effectiveCents < 0
                            ? '#f59e0b'
                            : '#f43f5e'
                          : baseColor
                      }
                      strokeWidth={isCurrentActive ? strokeWidth + 1.5 : strokeWidth}
                      strokeLinecap="round"
                      filter={
                        isCurrentActive && isSignalActive
                          ? inTune
                            ? 'url(#stringGlowEmerald)'
                            : 'url(#stringGlowAmber)'
                          : undefined
                      }
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Quick string selector pills beneath the headstock */}
          <div className="relative z-10 flex items-center justify-between gap-1.5 pt-2 border-t border-neutral-900 mt-1">
            {strings.map((str, idx) => {
              const isSelected = selectedStringId === str.id;
              const isAutoActive = selectedStringId === null && autoStringId === str.id;
              const isTuned = tunedStringIds.has(str.id);
              const noteLabel =
                settings.notation === 'solfege'
                  ? SOLFEGE_MAP[str.note] || str.note
                  : str.note;

              return (
                <button
                  key={str.id}
                  onClick={() => {
                    onSelectString(isSelected ? null : str.id);
                    onPlayStringReference(str);
                  }}
                  className={`flex-1 py-1 px-1 rounded-xl border text-center transition-all min-h-[40px] flex flex-col items-center justify-center ${
                    isSelected || isAutoActive
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 font-bold shadow-md shadow-emerald-500/20'
                      : isTuned
                      ? 'bg-neutral-900/90 border-emerald-600/40 text-emerald-300'
                      : 'bg-neutral-900/60 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  <span className="text-[9px] font-mono text-neutral-500 leading-none">
                    #{strings.length - idx}
                  </span>
                  <span className="text-xs font-mono font-bold leading-tight mt-0.5">
                    {noteLabel}
                    {str.octave}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="w-full bg-neutral-950/90 border border-neutral-800 rounded-2xl p-6 text-center shadow-inner">
          <div className="text-xs text-neutral-400 font-mono mb-2">
            Mode Chromatique : Résonance universelle 12 demi-tons
          </div>
          <div className="text-sm font-semibold text-emerald-400">
            Faites sonner n&apos;importe quelle note sur votre instrument
          </div>
        </div>
      )}
      </div>
      </div>
    </div>
  );
};
