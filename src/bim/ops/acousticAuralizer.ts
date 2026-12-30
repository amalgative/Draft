import type { ElementModel } from "../element/model";
import {
  traceTheaterAcoustics,
  type AcousticSeatResult,
  type TheaterVenuePreset,
} from "./acousticRayTracer";

/**
 * In-App Theater Acoustic Auralization & 44.1 kHz Stereo PCM WAV Room Impulse
 * Response Synthesizer (`AURALIZE` / `LISTENHALL` / `RIRWAV`).
 */

export type AuralizeZone = "FrontRow" | "MidHall" | "Balcony" | "SlapbackZone";
export type AuralizeStimulus = "speech" | "chords" | "clap";

export interface AuralizationResult {
  readonly zone: AuralizeZone;
  readonly seatId: string;
  readonly sampleRate: number;
  readonly irDurationSec: number;
  readonly earlyTapCount: number;
  readonly clarityC80Db: number;
  readonly definitionD50Pct: number;
  readonly edtSec: number;
  readonly slapbackHits: number;
  readonly peakDbfs: number;
  readonly irLeft: Float32Array;
  readonly irRight: Float32Array;
  readonly wavBytes: Uint8Array;
}

/** Deterministic PRNG (Mulberry32) so synthesized RIRs are 100% reproducible. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Select the representative audience seat matching the requested listening zone. */
export function pickSeatForZone(
  seats: readonly AcousticSeatResult[],
  zone: AuralizeZone,
): AcousticSeatResult {
  if (seats.length === 0) {
    return {
      seatId: "S-01",
      position: { x: 8000, y: 0, z: 1400 },
      edtSec: 1.35,
      clarityC80Db: 2.2,
      clarityC50Db: 0.8,
      definitionD50Pct: 54.5,
      strengthGDb: 4.1,
      lateralLf80Pct: 24.0,
      slapbackHits: zone === "SlapbackZone" ? 3 : 0,
      arrivalCount: 18,
    };
  }
  const byX = [...seats].sort((a, b) => a.position.x - b.position.x);
  if (zone === "FrontRow") return byX[0]!;
  if (zone === "Balcony") return byX[byX.length - 1]!;
  if (zone === "SlapbackZone") {
    return [...seats].sort(
      (a, b) => b.slapbackHits - a.slapbackHits || a.clarityC80Db - b.clarityC80Db,
    )[0]!;
  }
  return byX[Math.floor(byX.length * 0.5)]!;
}

/**
 * Synthesize a stereo Room Impulse Response (RIR) directly from a traced seat's
 * ISO 3382-1 acoustic metrics (`EDT`, `C80`, `D50`, `LF80`, `slapbackHits`).
 */
export function synthesizeSeatImpulseResponse(
  seat: AcousticSeatResult,
  sampleRate = 44100,
): { left: Float32Array; right: Float32Array; earlyTapCount: number; durationSec: number } {
  const rt60 = Math.max(0.45, Math.min(3.2, seat.edtSec));
  const durationSec = Math.round(Math.min(3.0, Math.max(0.75, rt60 * 1.25)) * 100) / 100;
  const frames = Math.max(1024, Math.floor(durationSec * sampleRate));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  const rng = makeRng(Math.abs(Math.round(seat.position.x * 13 + seat.position.y * 7 + seat.edtSec * 997)) || 42);

  // 1. Direct arrival impulse (around 6..18 ms propagation latency)
  const directIdx = Math.min(frames - 1, Math.floor(0.01 * sampleRate));
  left[directIdx] = 0.92;
  right[directIdx] = 0.92;

  // 2. Discrete early specular reflections (10..80 ms) panned by LF80 envelopment
  const earlyTapCount = Math.max(12, Math.min(32, Math.round(14 + seat.arrivalCount * 0.35)));
  const lateralWidth = Math.max(0.15, Math.min(0.85, seat.lateralLf80Pct / 100));
  const earlyScale = Math.max(0.25, Math.min(0.85, 0.45 + seat.clarityC80Db * 0.04));

  for (let i = 0; i < earlyTapCount; i++) {
    const delaySec = 0.014 + (i / earlyTapCount) * 0.068 + rng() * 0.004;
    const idx = Math.floor(delaySec * sampleRate);
    if (idx >= frames) continue;
    const sign = rng() < 0.5 ? -1 : 1;
    const amp = sign * earlyScale * (0.45 / (1 + i * 0.14));
    const pan = (i % 2 === 0 ? 1 : -1) * lateralWidth;
    left[idx] = (left[idx] ?? 0) + amp * (1 - pan * 0.5);
    right[idx] = (right[idx] ?? 0) + amp * (1 + pan * 0.5);
  }

  // 3. Distinct slapback echo cluster (95..145 ms) if seat has rear-wall slapback hits
  if (seat.slapbackHits > 0) {
    const slapGain = Math.min(0.55, 0.22 + seat.slapbackHits * 0.07);
    for (let k = 0; k < Math.min(4, seat.slapbackHits); k++) {
      const idx = Math.floor((0.098 + k * 0.014) * sampleRate);
      if (idx < frames) {
        left[idx] = (left[idx] ?? 0) + slapGain * (k % 2 === 0 ? 1 : -0.8);
        right[idx] = (right[idx] ?? 0) + slapGain * (k % 2 === 0 ? 0.9 : -0.85);
      }
    }
  }

  // 4. Exponentially decaying diffuse reverberant tail with 1-pole air-absorption LPF
  const tailStart = Math.floor(0.035 * sampleRate);
  const decayRate = 6.9078 / rt60;
  const tailGain = Math.max(0.08, Math.min(0.42, 0.24 * Math.pow(10, -seat.clarityC80Db / 24)));
  let lpL = 0;
  let lpR = 0;
  const alpha = 0.28;
  for (let i = tailStart; i < frames; i++) {
    const tSec = (i - tailStart) / sampleRate;
    const env = Math.exp(-decayRate * tSec) * tailGain;
    const nL = (rng() * 2 - 1) * env;
    const nR = (rng() * 2 - 1) * env;
    lpL += alpha * (nL - lpL);
    lpR += alpha * (nR - lpR);
    left[i] = (left[i] ?? 0) + lpL;
    right[i] = (right[i] ?? 0) + lpR;
  }

  // Peak-normalize to -1 dBFS
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    const aL = Math.abs(left[i]!);
    const aR = Math.abs(right[i]!);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
  }
  if (peak > 1e-6) {
    const norm = 0.89 / peak;
    for (let i = 0; i < frames; i++) {
      left[i] = left[i]! * norm;
      right[i] = right[i]! * norm;
    }
  }

  return { left, right, earlyTapCount, durationSec };
}

/** Encode stereo Float32 PCM buffers into a standard 16-bit RIFF/WAVE `.wav` byte array. */
export function encodeWavPcm16Stereo(
  left: Float32Array,
  right: Float32Array,
  sampleRate = 44100,
): Uint8Array {
  const frames = Math.min(left.length, right.length);
  const dataBytes = frames * 4; // 2 channels * 2 bytes/sample
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true); // byte rate
  view.setUint16(32, 4, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let p = 44;
  for (let i = 0; i < frames; i++) {
    const sL = Math.max(-1, Math.min(1, left[i]!));
    const sR = Math.max(-1, Math.min(1, right[i]!));
    view.setInt16(p, Math.round(sL * 32767), true);
    view.setInt16(p + 2, Math.round(sR * 32767), true);
    p += 4;
  }
  return out;
}

/** Synthesize a clean dry acoustic test stimulus (`speech`, `chords`, or `clap`). */
export function synthesizeDrySource(
  stimulus: AuralizeStimulus,
  sampleRate = 44100,
): Float32Array {
  if (stimulus === "clap") {
    const n = Math.floor(0.12 * sampleRate);
    const buf = new Float32Array(n);
    const rng = makeRng(1337);
    const burst = Math.floor(0.018 * sampleRate);
    for (let i = 0; i < burst; i++) {
      const env = Math.exp(-i / (0.004 * sampleRate));
      buf[i] = (rng() * 2 - 1) * env * 0.9;
    }
    return buf;
  }

  if (stimulus === "chords") {
    const n = Math.floor(1.1 * sampleRate);
    const buf = new Float32Array(n);
    const freqs = [220, 277.18, 329.63, 440];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.025) * Math.exp(-t * 2.1);
      let s = 0;
      for (const f of freqs) {
        s += Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(4 * Math.PI * f * t);
      }
      buf[i] = (s / (freqs.length * 1.4)) * env * 0.8;
    }
    return buf;
  }

  // "speech": 4 syllabic voiced formant pulses so D50 clarity differences are immediately audible
  const n = Math.floor(1.25 * sampleRate);
  const buf = new Float32Array(n);
  const syllables = [
    { start: 0.04, dur: 0.18, f0: 132, f1: 520, f2: 1450 },
    { start: 0.3, dur: 0.2, f0: 148, f1: 680, f2: 1180 },
    { start: 0.58, dur: 0.19, f0: 138, f1: 440, f2: 1920 },
    { start: 0.86, dur: 0.22, f0: 124, f1: 600, f2: 1340 },
  ];
  for (const syl of syllables) {
    const i0 = Math.floor(syl.start * sampleRate);
    const i1 = Math.min(n, Math.floor((syl.start + syl.dur) * sampleRate));
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / Math.max(1, i1 - i0);
      const env = Math.sin(Math.PI * u);
      const t = i / sampleRate;
      const carrier =
        0.5 * Math.sin(2 * Math.PI * syl.f0 * t) +
        0.35 * Math.sin(2 * Math.PI * syl.f1 * t) +
        0.15 * Math.sin(2 * Math.PI * syl.f2 * t);
      buf[i] = (buf[i] ?? 0) + carrier * env * 0.78;
    }
  }
  return buf;
}

/**
 * Play a dry stimulus convolved with the synthesized stereo RIR via Web Audio
 * `ConvolverNode` in browser/desktop sessions (returns `false` in headless Node).
 */
export function playAuralizedPreviewInBrowser(
  dry: Float32Array,
  irLeft: Float32Array,
  irRight: Float32Array,
  sampleRate = 44100,
): boolean {
  if (typeof window === "undefined") return false;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    const actx = new AudioCtx({ sampleRate });
    const dryBuf = actx.createBuffer(1, dry.length, sampleRate);
    dryBuf.copyToChannel(new Float32Array(dry), 0);

    const irBuf = actx.createBuffer(2, irLeft.length, sampleRate);
    irBuf.copyToChannel(new Float32Array(irLeft), 0);
    irBuf.copyToChannel(new Float32Array(irRight), 1);

    const src = actx.createBufferSource();
    src.buffer = dryBuf;
    const conv = actx.createConvolver();
    conv.buffer = irBuf;
    const gain = actx.createGain();
    gain.gain.value = 0.75;

    src.connect(conv);
    conv.connect(gain);
    gain.connect(actx.destination);
    src.onended = () => {
      void actx.close().catch(() => {});
    };
    src.start();
    return true;
  } catch {
    return false;
  }
}

/**
 * Full BIM theater auralization pipeline: traces 3D acoustics on `model`,
 * selects the listening `zone`, synthesizes its stereo RIR + `.wav` file.
 */
export function auralizeTheaterModel(
  model: ElementModel,
  nextId: () => string,
  zone: AuralizeZone = "MidHall",
  venuePreset: TheaterVenuePreset = "concert_hall",
  sampleRate = 44100,
): AuralizationResult {
  const report = traceTheaterAcoustics(model, nextId, {
    venuePreset,
    rayCount: 240,
    maxBounces: 4,
  });
  const seat = pickSeatForZone(report.seats, zone);
  const ir = synthesizeSeatImpulseResponse(seat, sampleRate);
  const wavBytes = encodeWavPcm16Stereo(ir.left, ir.right, sampleRate);

  let peak = 1e-6;
  for (let i = 0; i < ir.left.length; i++) {
    const v = Math.max(Math.abs(ir.left[i]!), Math.abs(ir.right[i]!));
    if (v > peak) peak = v;
  }
  const peakDbfs = Math.round(20 * Math.log10(peak) * 10) / 10;

  return {
    zone,
    seatId: seat.seatId,
    sampleRate,
    irDurationSec: ir.durationSec,
    earlyTapCount: ir.earlyTapCount,
    clarityC80Db: seat.clarityC80Db,
    definitionD50Pct: seat.definitionD50Pct,
    edtSec: seat.edtSec,
    slapbackHits: seat.slapbackHits,
    peakDbfs,
    irLeft: ir.left,
    irRight: ir.right,
    wavBytes,
  };
}
