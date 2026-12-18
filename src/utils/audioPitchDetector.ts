/**
 * Precision Continuous Pitch Tracking Engine (Mobile & Desktop Optimized)
 *
 * Features:
 * 1. Adaptive Ambient Noise-Floor Calibration + Controlled Pre-Amp (1.8x, max 3.6x):
 *    stays completely calm in quiet rooms so the needle never wanders before a string is played.
 * 2. Strict NSDF Periodicity Gate (>= 0.72 onset) + 3-Frame Onset Confirmation:
 *    rejects pick noise, room air, HVAC hum, and random transients.
 * 3. High-Resolution 8192-sample McLeod Pitch Method (NSDF) + Full-Rate Stride-1 Refinement:
 *    eliminates octave jumps (0.93 peak threshold) and delivers sub-cent accuracy.
 * 4. 5-Sample Median Outlier Rejection + Time-Constant Exponential Smoothing:
 *    prevents twitchy jitter while tracking peg adjustments smoothly.
 */

export interface DetectedPitch {
  frequency: number;
  clarity: number; // 0 to 1
  volumeRms: number;
  isStable: boolean;
  isHolding: boolean;
  trendCentsPerSec: number;
}

export class AudioPitchEngine {
  private audioContext: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private preampGain: GainNode | null = null;
  private lowpassFilter: BiquadFilterNode | null = null;
  private highpassFilter: BiquadFilterNode | null = null;

  private buffer: Float32Array = new Float32Array(8192);
  private dec: Float32Array = new Float32Array(0);
  private nsdf: Float32Array = new Float32Array(0);
  private isRunning = false;
  private startPromise: Promise<void> | null = null;
  private silentFrames = 0;
  private lastRestartAt = 0;
  private currentGain = 1.8;

  // Ambient noise floor calibration
  private noiseFloorRms = 0.0035;

  // Tracking state & hysteresis
  private isNoteActive = false;
  private lastDetectedFreq = 0;
  private framesSinceLastDetection = 0;
  private maxHoldFrames = 45; // ~0.75s hold during decay

  // Consecutive-frame onset & note-switch confirmation (prevents transient wandering)
  private onsetFreq = 0;
  private onsetCount = 0;
  private switchFreq = 0;
  private switchCount = 0;

  // 5-sample median filter ring buffer
  private readonly medianWindow = new Float64Array(5);
  private medianCount = 0;
  private medianIndex = 0;

  // Time-constant smoothing & pitch velocity tracking
  private smoothedFrequency = 0;
  private smoothedTrendCentsPerSec = 0;
  private lastFreqTimestamp = 0;

  public start(): Promise<void> {
    if (this.isRunning) return Promise.resolve();
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.doStart().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async doStart(): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new DOMException('Microphone API unavailable in this environment', 'NotAllowedError');
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioContext = new AudioCtx();

      this.audioContext.onstatechange = () => {
        const ctx = this.audioContext;
        if (this.isRunning && ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
          ctx.resume().catch(() => undefined);
        }
      };

      if (this.audioContext.state === 'suspended') {
        await this.audioContext.resume();
      }

      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });

      this.mediaStream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          this.silentFrames = 1000000;
        };
      });

      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

      // Balanced preamp gain stage (avoids amplifying silent room noise floor)
      this.currentGain = 1.8;
      this.preampGain = this.audioContext.createGain();
      this.preampGain.gain.setValueAtTime(this.currentGain, this.audioContext.currentTime);

      // 1. Highpass at 26Hz to remove DC offset, AC hum, & handling rumble while keeping low B0 (30.87Hz)
      this.highpassFilter = this.audioContext.createBiquadFilter();
      this.highpassFilter.type = 'highpass';
      this.highpassFilter.frequency.setValueAtTime(26, this.audioContext.currentTime);
      this.highpassFilter.Q.setValueAtTime(0.707, this.audioContext.currentTime);

      // 2. Lowpass at 1800Hz to suppress pick transient noise & upper aliasing harmonics
      this.lowpassFilter = this.audioContext.createBiquadFilter();
      this.lowpassFilter.type = 'lowpass';
      this.lowpassFilter.frequency.setValueAtTime(1800, this.audioContext.currentTime);
      this.lowpassFilter.Q.setValueAtTime(0.707, this.audioContext.currentTime);

      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.smoothingTimeConstant = 0.0;

      this.sourceNode.connect(this.preampGain);
      this.preampGain.connect(this.highpassFilter);
      this.highpassFilter.connect(this.lowpassFilter);
      this.lowpassFilter.connect(this.analyser);

      this.buffer = new Float32Array(this.analyser.fftSize);
      this.isRunning = true;
      this.resetTracking();
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  public stop(): void {
    this.isRunning = false;
    this.silentFrames = 0;
    if (this.audioContext) {
      this.audioContext.onstatechange = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.preampGain) {
      this.preampGain.disconnect();
      this.preampGain = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.highpassFilter) {
      this.highpassFilter.disconnect();
      this.highpassFilter = null;
    }
    if (this.lowpassFilter) {
      this.lowpassFilter.disconnect();
      this.lowpassFilter = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => undefined);
      this.audioContext = null;
    }
    this.analyser = null;
    this.resetTracking();
  }

  public isActive(): boolean {
    return this.isRunning;
  }

  /**
   * Ensures the microphone stream & AudioContext stay continuously alive on mobile.
   */
  public async keepAlive(): Promise<boolean> {
    if (!this.isRunning || !this.audioContext) return false;

    if (this.audioContext.state !== 'running' && this.audioContext.state !== 'closed') {
      try {
        await this.audioContext.resume();
      } catch {
        // Handled by restart check below
      }
    }

    const tracks = this.mediaStream ? this.mediaStream.getAudioTracks() : [];
    const trackDead = tracks.length === 0 || tracks.every((t) => t.readyState === 'ended');
    const contextDead = this.audioContext.state === 'closed';
    const stuckSilent = this.silentFrames > 180;

    if ((trackDead || contextDead || stuckSilent) && Date.now() - this.lastRestartAt > 3500) {
      this.lastRestartAt = Date.now();
      this.stop();
      await this.start();
      return true;
    }
    return false;
  }

  public getMediaStream(): MediaStream | null {
    return this.mediaStream;
  }

  public getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  public getSourceNode(): MediaStreamAudioSourceNode | null {
    return this.sourceNode;
  }

  private resetTracking(): void {
    this.isNoteActive = false;
    this.lastDetectedFreq = 0;
    this.smoothedFrequency = 0;
    this.smoothedTrendCentsPerSec = 0;
    this.lastFreqTimestamp = 0;
    this.framesSinceLastDetection = 0;
    this.onsetFreq = 0;
    this.onsetCount = 0;
    this.switchFreq = 0;
    this.switchCount = 0;
    this.medianCount = 0;
    this.medianIndex = 0;
    this.noiseFloorRms = 0.0035;
  }

  private resetMedianFilter(seedFreq?: number): void {
    if (seedFreq && seedFreq > 0) {
      this.medianWindow[0] = seedFreq;
      this.medianCount = 1;
      this.medianIndex = 1;
    } else {
      this.medianCount = 0;
      this.medianIndex = 0;
    }
  }

  private pushMedian(freq: number): number {
    this.medianWindow[this.medianIndex] = freq;
    this.medianIndex = (this.medianIndex + 1) % 5;
    if (this.medianCount < 5) {
      this.medianCount++;
    }

    if (this.medianCount === 1) return freq;
    if (this.medianCount === 2) {
      return (this.medianWindow[0] + this.medianWindow[1]) * 0.5;
    }

    const len = this.medianCount;
    const sorted = Array.from(this.medianWindow.subarray(0, len)).sort((a, b) => a - b);
    return sorted[Math.floor(len / 2)];
  }

  /**
   * High-precision McLeod Pitch Method (NSDF):
   * - Decimates to ~11kHz with boxcar averaging
   * - Computes NSDF over ~82ms correlation window
   * - Strict clarity gate (>= 0.72 onset / >= 0.58 sustain) & 0.93 peak threshold
   * - Full-rate stride-1 parabolic refinement around the chosen lag
   */
  private estimatePitch(sampleRate: number, minClarity: number): { freq: number; clarity: number } | null {
    const buf = this.buffer;
    const n = buf.length;
    const D = Math.max(2, Math.round(sampleRate / 11025));
    const L = Math.floor(n / D);
    if (this.dec.length !== L) this.dec = new Float32Array(L);
    const dec = this.dec;

    for (let i = 0; i < L; i++) {
      let sum = 0;
      const base = i * D;
      for (let k = 0; k < D; k++) sum += buf[base + k];
      dec[i] = sum / D;
    }

    const sr = sampleRate / D;
    const minTau = Math.max(2, Math.floor(sr / 1800));
    const maxTau = Math.min(L - 32, Math.floor(sr / 28));
    if (maxTau <= minTau + 2) return null;

    if (this.nsdf.length < maxTau + 2) this.nsdf = new Float32Array(maxTau + 2);
    const nsdf = this.nsdf;
    const windowEnd = Math.min(L - maxTau, 900);

    for (let tau = 0; tau <= maxTau; tau++) {
      let r = 0;
      let m = 0;
      for (let j = 0; j < windowEnd; j++) {
        const x = dec[j];
        const y = dec[j + tau];
        r += x * y;
        m += x * x + y * y;
      }
      nsdf[tau] = m > 1e-12 ? (2 * r) / m : 0;
    }

    // Collect peak of each positive lobe after first zero-crossing
    let tau = 1;
    while (tau < maxTau && nsdf[tau] > 0) tau++;

    const peaks: number[] = [];
    let globalMax = 0;
    while (tau < maxTau) {
      while (tau < maxTau && nsdf[tau] <= 0) tau++;
      let best = -1;
      let bestVal = -1;
      while (tau < maxTau && nsdf[tau] > 0) {
        if (nsdf[tau] > bestVal) {
          bestVal = nsdf[tau];
          best = tau;
        }
        tau++;
      }
      if (best >= minTau && best + 1 <= maxTau) {
        peaks.push(best);
        if (bestVal > globalMax) globalMax = bestVal;
      }
    }

    if (peaks.length === 0 || globalMax < minClarity) return null;

    // 0.93 key threshold avoids locking onto 2nd/3rd harmonics
    let chosen = peaks[0];
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      if (nsdf[p] >= 0.93 * globalMax) {
        chosen = p;
        break;
      }
    }

    // Continuity lock prevents sudden octave flips while a string decays
    if (this.isNoteActive && this.lastDetectedFreq > 0) {
      for (let i = 0; i < peaks.length; i++) {
        const p = peaks[i];
        if (Math.abs(sr / p / this.lastDetectedFreq - 1) < 0.06 && nsdf[p] >= 0.78 * globalMax) {
          chosen = p;
          break;
        }
      }
    }

    const a = nsdf[chosen - 1];
    const b = nsdf[chosen];
    const c = nsdf[chosen + 1];
    const denom = a - 2 * b + c;
    const offset = Math.abs(denom) > 1e-12 ? (0.5 * (a - c)) / denom : 0;
    let tauRef = (chosen + Math.max(-0.5, Math.min(0.5, offset))) * D;

    // Full-rate stride-1 parabolic refinement around the single chosen peak
    const center = Math.round(tauRef);
    const lo = Math.max(2, center - D);
    const hi = Math.min(n - 64, center + D);
    const len = hi - lo + 1;
    if (len >= 3) {
      const fullWindow = Math.min(n - hi, 2400);
      let bestIdx = 0;
      let bestV = -2;
      const vals = new Float32Array(len);

      for (let k = 0; k < len; k++) {
        const t = lo + k;
        let r = 0;
        let m = 0;
        for (let j = 0; j < fullWindow; j++) {
          const x = buf[j];
          const y = buf[j + t];
          r += x * y;
          m += x * x + y * y;
        }
        const v = m > 1e-12 ? (2 * r) / m : 0;
        vals[k] = v;
        if (v > bestV) {
          bestV = v;
          bestIdx = k;
        }
      }

      if (bestIdx > 0 && bestIdx < len - 1) {
        const prevV = vals[bestIdx - 1];
        const currV = vals[bestIdx];
        const nextV = vals[bestIdx + 1];
        const fd = prevV - 2 * currV + nextV;
        const fo = Math.abs(fd) > 1e-12 ? (0.5 * (prevV - nextV)) / fd : 0;
        tauRef = lo + bestIdx + Math.max(-0.5, Math.min(0.5, fo));
      } else {
        tauRef = lo + bestIdx;
      }
    }

    return { freq: sampleRate / tauRef, clarity: Math.min(1, Math.max(b, globalMax)) };
  }

  private holdOrClear(rms: number, sustainThreshold: number): DetectedPitch | null {
    this.framesSinceLastDetection++;
    this.smoothedTrendCentsPerSec *= 0.78;
    const canHold =
      this.isNoteActive &&
      this.framesSinceLastDetection <= this.maxHoldFrames &&
      this.smoothedFrequency > 0 &&
      (rms >= sustainThreshold * 0.35 || this.framesSinceLastDetection <= 18);

    if (canHold) {
      return {
        frequency: this.smoothedFrequency,
        clarity: Math.max(0.58, 1 - (this.framesSinceLastDetection / this.maxHoldFrames) * 0.42),
        volumeRms: rms,
        isStable: true,
        isHolding: true,
        trendCentsPerSec: this.smoothedTrendCentsPerSec
      };
    }

    this.isNoteActive = false;
    this.lastDetectedFreq = 0;
    this.smoothedFrequency = 0;
    this.smoothedTrendCentsPerSec = 0;
    this.onsetCount = 0;
    this.switchCount = 0;
    this.resetMedianFilter();
    return null;
  }

  /**
   * Sample the current audio frame with ambient noise gating, onset confirmation,
   * and smooth time-constant pitch tracking.
   */
  public detectPitch(sensitivity = 0.7): DetectedPitch | null {
    if (!this.isRunning || !this.analyser || !this.audioContext) return null;

    (this.analyser as unknown as { getFloatTimeDomainData: (b: Float32Array) => void }).getFloatTimeDomainData(
      this.buffer
    );

    // 1. RMS calculation
    let sumSquares = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const val = this.buffer[i];
      sumSquares += val * val;
    }
    const rms = Math.sqrt(sumSquares / this.buffer.length);
    this.silentFrames = rms === 0 ? this.silentFrames + 1 : 0;

    // 2. Controlled preamp gain (never amplifies silent room air into false detections)
    if (this.preampGain && rms > 0.0002) {
      let targetGain = this.currentGain;
      if (this.isNoteActive && rms < 0.015) {
        targetGain = Math.min(3.6, this.currentGain + 0.04);
      } else if (rms > 0.18) {
        targetGain = Math.max(1.2, this.currentGain - 0.15);
      } else if (!this.isNoteActive && this.currentGain > 2.2) {
        targetGain = Math.max(1.8, this.currentGain - 0.03);
      }
      if (Math.abs(targetGain - this.currentGain) > 0.02) {
        this.currentGain = targetGain;
        this.preampGain.gain.setTargetAtTime(this.currentGain, this.audioContext.currentTime, 0.1);
      }
    }

    // 3. Ambient noise-floor-aware dual threshold gate
    const clampedSens = Math.max(0.1, Math.min(1.0, sensitivity));
    const baseAttackRms = 0.003 + (1 - clampedSens) * 0.016;
    const noiseMultiplier = 2.4 + (1 - clampedSens) * 1.4;
    const attackThreshold = Math.max(baseAttackRms, this.noiseFloorRms * noiseMultiplier);
    const sustainThreshold = attackThreshold * 0.45;
    const threshold = this.isNoteActive ? sustainThreshold : attackThreshold;

    if (rms < threshold) {
      if (!this.isNoteActive && rms > 0.0001) {
        this.noiseFloorRms = Math.max(
          0.001,
          Math.min(0.025, this.noiseFloorRms * 0.96 + rms * 0.04)
        );
      }
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold);
    }

    // 4. Strict NSDF pitch estimation
    const minClarity = this.isNoteActive ? 0.58 : 0.72;
    const detection = this.estimatePitch(this.audioContext.sampleRate, minClarity);

    if (!detection) {
      if (!this.isNoteActive) {
        this.noiseFloorRms = Math.max(
          0.001,
          Math.min(0.025, this.noiseFloorRms * 0.97 + rms * 0.03)
        );
      }
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold);
    }

    const rawFreq = detection.freq;
    const maxNsdf = detection.clarity;

    if (rawFreq < 28 || rawFreq > 3800) {
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold);
    }

    // 5. Require 3 consecutive consistent frames (~50ms) before engaging a new note
    if (!this.isNoteActive) {
      if (this.onsetFreq > 0 && Math.abs(1200 * Math.log2(rawFreq / this.onsetFreq)) < 40) {
        this.onsetCount++;
        this.onsetFreq = this.onsetFreq * 0.5 + rawFreq * 0.5;
      } else {
        this.onsetFreq = rawFreq;
        this.onsetCount = 1;
      }

      if (this.onsetCount < 3) {
        return null;
      }

      this.isNoteActive = true;
      this.resetMedianFilter(rawFreq);
      this.smoothedFrequency = rawFreq;
      this.smoothedTrendCentsPerSec = 0;
      this.lastFreqTimestamp = performance.now();
      this.lastDetectedFreq = rawFreq;
      this.framesSinceLastDetection = 0;

      return {
        frequency: this.smoothedFrequency,
        clarity: Math.min(1, maxNsdf),
        volumeRms: rms,
        isStable: true,
        isHolding: false,
        trendCentsPerSec: 0
      };
    }

    // 6. Confirm large note/string changes over 3 frames before jumping
    const prevFreq = this.smoothedFrequency > 0 ? this.smoothedFrequency : rawFreq;
    const rawCentsDiff = Math.abs(1200 * Math.log2(rawFreq / prevFreq));

    if (rawCentsDiff > 85) {
      if (this.switchFreq > 0 && Math.abs(1200 * Math.log2(rawFreq / this.switchFreq)) < 40) {
        this.switchCount++;
        this.switchFreq = this.switchFreq * 0.5 + rawFreq * 0.5;
      } else {
        this.switchFreq = rawFreq;
        this.switchCount = 1;
      }

      if (this.switchCount < 3) {
        // Ignore single-frame harmonic blip; hold smooth state briefly
        return {
          frequency: prevFreq,
          clarity: Math.min(1, maxNsdf),
          volumeRms: rms,
          isStable: true,
          isHolding: false,
          trendCentsPerSec: this.smoothedTrendCentsPerSec
        };
      }

      this.switchCount = 0;
      this.resetMedianFilter(rawFreq);
      this.smoothedFrequency = rawFreq;
      this.smoothedTrendCentsPerSec = 0;
      this.lastFreqTimestamp = performance.now();
      this.lastDetectedFreq = rawFreq;
      this.framesSinceLastDetection = 0;

      return {
        frequency: this.smoothedFrequency,
        clarity: Math.min(1, maxNsdf),
        volumeRms: rms,
        isStable: true,
        isHolding: false,
        trendCentsPerSec: 0
      };
    }

    this.switchCount = 0;

    // 7. 5-sample median outlier rejection
    const medianFreq = this.pushMedian(rawFreq);

    // 8. Time-constant exponential smoothing (calm, accurate, zero twitch)
    const now = performance.now();
    const dtSec = this.lastFreqTimestamp > 0 ? Math.min(0.1, Math.max(0.008, (now - this.lastFreqTimestamp) / 1000)) : 0.016;
    this.lastFreqTimestamp = now;

    const medianCentsDelta = Math.abs(1200 * Math.log2(medianFreq / prevFreq));
    const tau = medianCentsDelta > 12 ? 0.075 : 0.16;
    const alpha = 1 - Math.exp(-dtSec / tau);

    this.smoothedFrequency = prevFreq + (medianFreq - prevFreq) * alpha;

    // Smooth cents/sec movement direction
    const instCentsDelta = 1200 * Math.log2(this.smoothedFrequency / prevFreq);
    const instVelocity = Math.max(-180, Math.min(180, instCentsDelta / dtSec));
    this.smoothedTrendCentsPerSec = this.smoothedTrendCentsPerSec * 0.82 + instVelocity * 0.18;

    this.lastDetectedFreq = this.smoothedFrequency;
    this.framesSinceLastDetection = 0;

    return {
      frequency: this.smoothedFrequency,
      clarity: Math.min(1, maxNsdf),
      volumeRms: rms,
      isStable: Math.abs(this.smoothedTrendCentsPerSec) < 4,
      isHolding: false,
      trendCentsPerSec: this.smoothedTrendCentsPerSec
    };
  }
}
