import { crossCorrelate } from './fft';
import type { RawRecording } from './rawcapture';

const SEARCH_BEFORE_MS = 20;
const SEARCH_AFTER_MS = 400;
const DURATION_MS = 100;

/** Segnale e regole della calibrazione automatica (vedi la spec della calibrazione). */
export const SWEEP = {
  f0: 1000, f1: 6000, durationMs: DURATION_MS, rampMs: 5, amplitude: 0.5,
  count: 8, spacingMs: 500,
  // il microfono appena acceso può perdere l'inizio: il primo sweep parte dopo un margine
  leadMs: 400,
  // si ascolta finché la finestra dell'ultimo sweep è tutta registrata, con margine per l'ultimo blocco
  tailMs: SEARCH_AFTER_MS + DURATION_MS + 200,
} as const;
const MIN_PEAK_RATIO = 15; // solo rumore arriva a ~7; uno sweep 14 dB sotto il rumore a ~24
const MIN_VALID = 6;

/** Sweep logaritmico da f0 a f1 con rampe a coseno rialzato. */
export function makeSweep(sampleRate: number): Float32Array {
  const n = Math.round((SWEEP.durationMs / 1000) * sampleRate);
  const T = SWEEP.durationMs / 1000, k = Math.log(SWEEP.f1 / SWEEP.f0);
  const ramp = Math.round((SWEEP.rampMs / 1000) * sampleRate);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const phase = ((2 * Math.PI * SWEEP.f0 * T) / k) * (Math.exp((t * k) / T) - 1);
    const edge = Math.min(i, n - 1 - i);
    const w = edge < ramp ? 0.5 * (1 - Math.cos((Math.PI * edge) / ramp)) : 1;
    out[i] = SWEEP.amplitude * w * Math.sin(phase);
  }
  return out;
}

/** Istanti di emissione degli sweep, in ms dall'avvio. */
export function sweepTimesMs(): number[] {
  return Array.from({ length: SWEEP.count }, (_, i) => SWEEP.leadMs + i * SWEEP.spacingMs);
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Latenza (ms) tra l'emissione degli sweep (`emitMs`, orologio audio) e il loro arrivo nella registrazione,
 * trovato per correlazione; null se gli sweep riconosciuti con un picco netto sono meno di 6.
 */
export function measureSweepLatency(rec: RawRecording, emitMs: number[], template: Float32Array): number | null {
  const toIndex = (ms: number) => Math.round(((ms - rec.startMs) / 1000) * rec.sampleRate);
  const delays: number[] = [];
  for (const e of emitMs) {
    const from = toIndex(e - SEARCH_BEFORE_MS);
    const to = toIndex(e + SEARCH_AFTER_MS) + template.length;
    if (from < 0 || to > rec.samples.length) continue; // finestra fuori dalla registrazione
    const c = crossCorrelate(rec.samples.subarray(from, to), template);
    let best = 0;
    const abs = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) {
      abs[i] = Math.abs(c[i]);
      if (abs[i] > abs[best]) best = i;
    }
    const floor = median(Array.from(abs));
    if (floor === 0 || abs[best] / floor < MIN_PEAK_RATIO) continue;
    const arrival = rec.startMs + ((from + best) / rec.sampleRate) * 1000;
    delays.push(arrival - e);
  }
  return delays.length >= MIN_VALID ? median(delays) : null;
}
