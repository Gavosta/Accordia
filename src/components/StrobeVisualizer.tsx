import React, { useEffect, useRef } from 'react';

interface StrobeVisualizerProps {
  cents: number;
  inTune: boolean;
  isActive: boolean;
}

export const StrobeVisualizer: React.FC<StrobeVisualizerProps> = ({
  cents,
  inTune,
  isActive
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offsetRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let lastTime = performance.now();

    const render = (time: number) => {
      const dt = (time - lastTime) / 1000;
      lastTime = time;

      // Speed is proportional to cents offset. If within 0.5 cents, speed is practically zero.
      const clampedCents = Math.max(-60, Math.min(60, cents));
      const speed = isActive ? clampedCents * 45 : 0;
      offsetRef.current += speed * dt;

      const width = canvas.width;
      const height = canvas.height;

      // Clear
      ctx.clearRect(0, 0, width, height);

      // Background subtle grid
      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(0, 0, width, height);

      // Strobe bands - 3 concentric or stacked horizontal strobe tracks
      const tracks = [
        { y: 8, h: 10, period: 24, mult: 1 },
        { y: 22, h: 14, period: 32, mult: 2 },
        { y: 40, h: 10, period: 20, mult: 0.5 }
      ];

      tracks.forEach(track => {
        const period = track.period;
        const currentOffset = (offsetRef.current * track.mult) % period;

        for (let x = -period; x < width + period; x += period) {
          const drawX = x - currentOffset;
          const bandWidth = period * 0.45;

          if (inTune && isActive) {
            ctx.fillStyle = '#10b981'; // Emerald
          } else if (isActive) {
            ctx.fillStyle = cents < 0 ? '#f59e0b' : '#38bdf8';
          } else {
            ctx.fillStyle = '#262626';
          }

          ctx.fillRect(drawX, track.y, bandWidth, track.h);
        }
      });

      // Center reference crosshair / hairline
      ctx.strokeStyle = inTune && isActive ? '#34d399' : '#525252';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [cents, inTune, isActive]);

  return (
    <div className="w-full max-w-sm md:max-w-md lg:max-w-lg mx-auto px-2 sm:px-4 py-1.5">
      <div className="flex items-center justify-between text-[11px] text-neutral-400 mb-1 font-mono">
        <span>◀ Bémol (Flat)</span>
        <span className={inTune && isActive ? 'text-emerald-400 font-bold' : 'text-neutral-500'}>
          Stroboscope {inTune && isActive ? '• Figé (In Tune)' : ''}
        </span>
        <span>Dièse (Sharp) ▶</span>
      </div>
      <div className="relative rounded-lg overflow-hidden border border-neutral-800 shadow-inner">
        <canvas
          ref={canvasRef}
          width={340}
          height={58}
          className="w-full h-12 block"
        />
      </div>
    </div>
  );
};
