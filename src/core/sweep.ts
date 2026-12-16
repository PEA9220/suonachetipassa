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
 * Ritardi (ms) tra l'emissione di ciascuno sweep (`emitMs`, orologio audio) e il suo arrivo nella registrazione,
 * trovato per correlazione: uno per ogni sweep riconosciuto con un picco netto, nell'ordine di emissione.
 */
export function analyzeSweeps(rec: RawRecording, emitMs: number[], template: Float32Array): number[] {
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
  return delays;
}

/** Latenza: mediana dei ritardi degli sweep riconosciuti; null se sono meno di 6. */
export function latencyFromDelays(delays: number[]): number | null {
  return delays.length >= MIN_VALID ? median(delays) : null;
}

/** Latenza misurata dagli sweep; null se quelli riconosciuti sono meno di 6. */
export function measureSweepLatency(rec: RawRecording, emitMs: number[], template: Float32Array): number | null {
  return latencyFromDelays(analyzeSweeps(rec, emitMs, template));
}

/** Riga diagnostica per l'utente: quanti sweep sono stati riconosciuti e tra quali ritardi. */
export function sweepDetail(delays: number[], total: number): string {
  if (delays.length === 0) return `0 fischi su ${total}`;
  const min = Math.round(Math.min(...delays)), max = Math.round(Math.max(...delays));
  return `${delays.length} fischi su ${total} · tra ${min} e ${max} ms`;
}

/** Fischi emessi appena si apre il microfono, prima del conteggio, per misurare il ritardo di quel tentativo. */
export const PRELUDE = { count: 3, spacingMs: 450, gapMs: 300 } as const;

const PRELUDE_AGREE_MS = 3;
const PRELUDE_MIN_AGREE = 2;

/** Istanti dei fischi iniziali, in ms dall'avvio. */
export function preludeTimesMs(): number[] {
  return Array.from({ length: PRELUDE.count }, (_, i) => i * PRELUDE.spacingMs);
}

/**
 * Latenza misurata sui fischi iniziali (`emitMs`, orologio audio). Il microfono appena aperto può perdere il
 * primo fischio e i fischi sono pochi: vale solo se almeno 2 ritardi, e più della metà di quelli riconosciuti,
 * stanno entro 3 ms dalla mediana. Null altrimenti.
 */
export function measurePreludeLatency(rec: RawRecording, emitMs: number[]): number | null {
  const delays = analyzeSweeps(rec, emitMs, makeSweep(rec.sampleRate));
  if (delays.length === 0) return null;
  const m = median(delays);
  const agree = delays.filter(d => Math.abs(d - m) <= PRELUDE_AGREE_MS);
  return agree.length >= PRELUDE_MIN_AGREE && agree.length * 2 > delays.length ? median(agree) : null;
}
