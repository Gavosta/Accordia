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
  private hannWindow: Float32Array = new Float32Array(0);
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
  private lastValidDetectionAt = 0;
  private readonly maxHoldMs = 800; // ~0.8s hold during string decay regardless of 60Hz/120Hz display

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

      // 1. Highpass at 24Hz to remove DC offset, AC hum, & handling rumble while keeping low D2/B0 strong
      this.highpassFilter = this.audioContext.createBiquadFilter();
      this.highpassFilter.type = 'highpass';
      this.highpassFilter.frequency.setValueAtTime(24, this.audioContext.currentTime);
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
    const stuckSilent = this.silentFrames > 300;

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
    this.lastValidDetectionAt = 0;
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
   * Fast Hann-windowed Goertzel magnitude at targetFreq for octave disambiguation
   * (prevents D2=73.4Hz from locking onto 2nd harmonic D3=146.8Hz without hurting real D3).
   */
  private goertzelMagnitude(sampleRate: number, targetFreq: number, len: number): number {
    if (targetFreq <= 0 || len < 64) return 0;
    if (this.hannWindow.length !== len) {
      this.hannWindow = new Float32Array(len);
      const factor = (2 * Math.PI) / (len - 1);
      for (let i = 0; i < len; i++) {
        this.hannWindow[i] = 0.5 * (1 - Math.cos(factor * i));
      }
    }

    const buf = this.buffer;
    const win = this.hannWindow;
    const omega = (2 * Math.PI * targetFreq) / sampleRate;
    const coeff = 2 * Math.cos(omega);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;

    for (let i = 0; i < len; i++) {
      s0 = buf[i] * win[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }

    const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
    return power > 0 ? Math.sqrt(power) / len : 0;
  }

  /**
   * High-precision McLeod Pitch Method (NSDF):
   * - Decimates to ~11kHz with DC removal
   * - Computes NSDF over ~106ms correlation window for low-bass & Drop D accuracy
   * - Hann-windowed Goertzel sub-harmonic verification to prevent octave locks (e.g. D2 vs D3)
   * - Full-rate stride-1 parabolic refinement around the chosen lag
   */
  private estimatePitch(
    sampleRate: number,
    minClarity: number,
    targetHintFreq?: number
  ): { freq: number; clarity: number } | null {
    const buf = this.buffer;
    const n = buf.length;
    const D = Math.max(2, Math.round(sampleRate / 11025));
    const L = Math.floor(n / D);
    if (this.dec.length !== L) this.dec = new Float32Array(L);
    const dec = this.dec;

    let decMean = 0;
    for (let i = 0; i < L; i++) {
      let sum = 0;
      const base = i * D;
      for (let k = 0; k < D; k++) sum += buf[base + k];
      const v = sum / D;
      dec[i] = v;
      decMean += v;
    }
    decMean /= L;
    if (Math.abs(decMean) > 1e-6) {
      for (let i = 0; i < L; i++) dec[i] -= decMean;
    }

    const sr = sampleRate / D;
    const minTau = Math.max(2, Math.floor(sr / 1800));
    const maxTau = Math.min(L - 32, Math.floor(sr / 28));
    if (maxTau <= minTau + 2) return null;

    if (this.nsdf.length < maxTau + 2) this.nsdf = new Float32Array(maxTau + 2);
    const nsdf = this.nsdf;
    const windowEnd = Math.min(L - maxTau, 1280);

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

    // Continuity lock prevents sudden jitter while a string decays
    if (this.isNoteActive && this.lastDetectedFreq > 0) {
      for (let i = 0; i < peaks.length; i++) {
        const p = peaks[i];
        if (Math.abs(sr / p / this.lastDetectedFreq - 1) < 0.06 && nsdf[p] >= 0.78 * globalMax) {
          chosen = p;
          break;
        }
      }
    }

    // Sub-harmonic / fundamental verification (critical for Drop D 73.4Hz vs 146.8Hz and Bass strings)
    const goertzelLen = Math.min(n, 4096);
    const chosenFreq = sr / chosen;

    const findPeakNearLag = (targetLag: number, minRatio: number): number | null => {
      let bestPeak: number | null = null;
      let bestScore = 0;
      for (let i = 0; i < peaks.length; i++) {
        const p = peaks[i];
        if (Math.abs(p - targetLag) <= Math.max(3, targetLag * 0.08) && nsdf[p] >= minRatio * globalMax) {
          if (nsdf[p] > bestScore) {
            bestScore = nsdf[p];
            bestPeak = p;
          }
        }
      }
      return bestPeak;
    };

    // If user manually selected a target string (e.g. Drop D 6th string D2), prefer its octave peak
    if (targetHintFreq && targetHintFreq > 28) {
      const hintLag = sr / targetHintFreq;
      const nearHint = findPeakNearLag(hintLag, 0.68);
      if (nearHint !== null && Math.abs(chosen - nearHint) > Math.max(4, nearHint * 0.25)) {
        const magChosen = this.goertzelMagnitude(sampleRate, chosenFreq, goertzelLen);
        const magHint = this.goertzelMagnitude(sampleRate, sr / nearHint, goertzelLen);
        if (magHint > 0.03 * magChosen) {
          chosen = nearHint;
        }
      }
    }

    // Automatic sub-octave verification: check if chosen is actually the 2nd or 3rd harmonic
    const currentChosenFreq = sr / chosen;
    if (currentChosenFreq >= 105) {
      const magChosen = this.goertzelMagnitude(sampleRate, currentChosenFreq, goertzelLen);
      const sub2 = findPeakNearLag(chosen * 2, 0.78);
      if (sub2 !== null) {
        const fSub2 = sr / sub2;
        const magSub2 = this.goertzelMagnitude(sampleRate, fSub2, goertzelLen);
        const magOdd3 = this.goertzelMagnitude(sampleRate, fSub2 * 3, goertzelLen);
        // True D3 (146.8Hz) has ~0 energy at 73.4Hz and 220.2Hz; true D2 (73.4Hz) has both
        if (
          magSub2 > 0.11 * magChosen ||
          (magSub2 > 0.035 * magChosen && magOdd3 > 0.18 * magChosen)
        ) {
          chosen = sub2;
        }
      } else {
        const sub3 = findPeakNearLag(chosen * 3, 0.78);
        if (sub3 !== null) {
          const fSub3 = sr / sub3;
          const magSub3 = this.goertzelMagnitude(sampleRate, fSub3, goertzelLen);
          const magH2 = this.goertzelMagnitude(sampleRate, fSub3 * 2, goertzelLen);
          if (magSub3 > 0.09 * magChosen || (magSub3 > 0.03 * magChosen && magH2 > 0.18 * magChosen)) {
            chosen = sub3;
          }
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
      const fullWindow = Math.min(n - hi, 4800);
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

  private holdOrClear(rms: number, sustainThreshold: number, now: number): DetectedPitch | null {
    this.framesSinceLastDetection++;
    this.smoothedTrendCentsPerSec *= 0.78;
    const elapsedHoldMs = this.lastValidDetectionAt > 0 ? now - this.lastValidDetectionAt : this.maxHoldMs + 1;
    const canHold =
      this.isNoteActive &&
      elapsedHoldMs <= this.maxHoldMs &&
      this.smoothedFrequency > 0 &&
      (rms >= sustainThreshold * 0.3 || elapsedHoldMs <= 260);

    if (canHold) {
      return {
        frequency: this.smoothedFrequency,
        clarity: Math.max(0.58, 1 - (elapsedHoldMs / this.maxHoldMs) * 0.42),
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
  public detectPitch(sensitivity = 0.7, targetHintFreq?: number): DetectedPitch | null {
    if (!this.isRunning || !this.analyser || !this.audioContext) return null;

    (this.analyser as unknown as { getFloatTimeDomainData: (b: Float32Array) => void }).getFloatTimeDomainData(
      this.buffer
    );

    const now = performance.now();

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
      if (this.isNoteActive && rms < 0.02) {
        targetGain = Math.min(4.2, this.currentGain + 0.05);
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
    const sustainThreshold = attackThreshold * 0.35;
    const threshold = this.isNoteActive ? sustainThreshold : attackThreshold;

    if (rms < threshold) {
      if (!this.isNoteActive && rms > 0.0001) {
        this.noiseFloorRms = Math.max(
          0.001,
          Math.min(0.025, this.noiseFloorRms * 0.96 + rms * 0.04)
        );
      }
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold, now);
    }

    // 4. Strict NSDF pitch estimation with Goertzel fundamental verification
    const minClarity = this.isNoteActive ? 0.56 : 0.70;
    const detection = this.estimatePitch(this.audioContext.sampleRate, minClarity, targetHintFreq);

    if (!detection) {
      if (!this.isNoteActive) {
        this.noiseFloorRms = Math.max(
          0.001,
          Math.min(0.025, this.noiseFloorRms * 0.97 + rms * 0.03)
        );
      }
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold, now);
    }

    const rawFreq = detection.freq;
    const maxNsdf = detection.clarity;

    if (rawFreq < 28 || rawFreq > 3800) {
      this.onsetCount = 0;
      return this.holdOrClear(rms, sustainThreshold, now);
    }

    // 5. Require 3 consecutive consistent frames (~45ms) before engaging a new note
    if (!this.isNoteActive) {
      if (this.onsetFreq > 0 && Math.abs(1200 * Math.log2(rawFreq / this.onsetFreq)) < 45) {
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
      this.lastFreqTimestamp = now;
      this.lastDetectedFreq = rawFreq;
      this.framesSinceLastDetection = 0;
      this.lastValidDetectionAt = now;

      return {
        frequency: this.smoothedFrequency,
        clarity: Math.min(1, maxNsdf),
        volumeRms: rms,
        isStable: true,
        isHolding: false,
        trendCentsPerSec: 0
      };
    }

    // 6. Allow rapid peg turns (up to 160 cents/frame) without freezing; confirm large jumps over 2 frames
    const prevFreq = this.smoothedFrequency > 0 ? this.smoothedFrequency : rawFreq;
    const rawCentsDiff = Math.abs(1200 * Math.log2(rawFreq / prevFreq));

    if (rawCentsDiff > 160) {
      if (this.switchFreq > 0 && Math.abs(1200 * Math.log2(rawFreq / this.switchFreq)) < 50) {
        this.switchCount++;
        this.switchFreq = this.switchFreq * 0.5 + rawFreq * 0.5;
      } else {
        this.switchFreq = rawFreq;
        this.switchCount = 1;
      }

      if (this.switchCount < 2) {
        // Ignore single-frame harmonic glitch briefly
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
      this.lastFreqTimestamp = now;
      this.lastDetectedFreq = rawFreq;
      this.framesSinceLastDetection = 0;
      this.lastValidDetectionAt = now;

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

    // 8. Time-constant exponential smoothing (calm, accurate, responsive to peg turns)
    const dtSec = this.lastFreqTimestamp > 0 ? Math.min(0.1, Math.max(0.008, (now - this.lastFreqTimestamp) / 1000)) : 0.016;
    this.lastFreqTimestamp = now;

    const medianCentsDelta = Math.abs(1200 * Math.log2(medianFreq / prevFreq));
    const tau = medianCentsDelta > 10 ? 0.065 : 0.14;
    const alpha = 1 - Math.exp(-dtSec / tau);

    this.smoothedFrequency = prevFreq + (medianFreq - prevFreq) * alpha;

    // Smooth cents/sec movement direction
    const instCentsDelta = 1200 * Math.log2(this.smoothedFrequency / prevFreq);
    const instVelocity = Math.max(-180, Math.min(180, instCentsDelta / dtSec));
    this.smoothedTrendCentsPerSec = this.smoothedTrendCentsPerSec * 0.82 + instVelocity * 0.18;

    this.lastDetectedFreq = this.smoothedFrequency;
    this.framesSinceLastDetection = 0;
    this.lastValidDetectionAt = now;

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
