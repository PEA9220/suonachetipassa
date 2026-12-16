import { describe, it, expect } from 'vitest';
import { makeSweep, measureCountInLatency } from '../src/core/sweep';
import type { RawRecording } from '../src/core/rawcapture';
import { noise } from './helpers/signals';

const SR = 48000;
const up = makeSweep(SR), down = makeSweep(SR, 'down');
const START_MS = 1000;

type Beat = { emitMs: number; delayMs: number | null; amp?: number };

/** Registrazione simulata del conteggio: il primo battito è lo sweep discendente, gli altri ascendenti. */
function countIn(beats: Beat[], extra?: (s: Float32Array) => void): RawRecording {
  const samples = noise(SR, Math.round(6 * SR), 11).map(x => x * 0.01);
  beats.forEach((b, k) => {
    if (b.delayMs === null) return;
    const tpl = k === 0 ? down : up;
    const at = Math.round(((b.emitMs + b.delayMs - START_MS) / 1000) * SR);
    for (let i = 0; i < tpl.length; i++) samples[at + i] += (tpl[i] / 0.5) * (b.amp ?? 0.3);
  });
  extra?.(samples);
  return { samples, startMs: START_MS, sampleRate: SR };
}

const beats = (n: number, spacingMs: number) => Array.from({ length: n }, (_, i) => 1150 + i * spacingMs);

describe('makeSweep discendente', () => {
  it('è lo sweep ascendente rovesciato nel tempo', () => {
    expect(Array.from(down)).toEqual(Array.from(up).reverse());
  });
});

describe('measureCountInLatency', () => {
  it('4 battiti a 100 al minuto con ritardo di 218 ms', () => {
    const t = beats(4, 600);
    expect(measureCountInLatency(countIn(t.map(e => ({ emitMs: e, delayMs: 218 }))), t)).toBeCloseTo(218, 0);
  });
  it('4 battiti a 60 al minuto con ritardo di 39 ms', () => {
    const t = beats(4, 1000);
    expect(measureCountInLatency(countIn(t.map(e => ({ emitMs: e, delayMs: 39 }))), t)).toBeCloseTo(39, 0);
  });
  it('il primo battito perso all\'avvio del microfono non impedisce la misura', () => {
    const t = beats(4, 600);
    expect(measureCountInLatency(countIn(t.map((e, i) => ({ emitMs: e, delayMs: i === 0 ? null : 87 }))), t)).toBeCloseTo(87, 0);
  });
  it('3/4 con un solo battito riconosciuto → null', () => {
    const t = beats(3, 600);
    expect(measureCountInLatency(countIn(t.map((e, i) => ({ emitMs: e, delayMs: i === 2 ? 87 : null }))), t)).toBeNull();
  });
  it('battiti che non concordano entro 3 ms → null', () => {
    const t = beats(4, 1000);
    expect(measureCountInLatency(countIn(t.map((e, i) => ({ emitMs: e, delayMs: i < 2 ? 87 : 150 }))), t)).toBeNull();
  });
  it('solo rumore → null', () => {
    const t = beats(4, 600);
    expect(measureCountInLatency(countIn(t.map(e => ({ emitMs: e, delayMs: null }))), t)).toBeNull();
  });
  it('un La suonato subito dopo il conteggio non disturba la misura', () => {
    const t = beats(4, 600);
    const rec = countIn(t.map(e => ({ emitMs: e, delayMs: 218 })), s => {
      const from = Math.round(((t[3] + 600 - START_MS) / 1000) * SR);
      for (let i = from; i < s.length; i++) s[i] += 0.3 * Math.sin((2 * Math.PI * 440 * i) / SR);
    });
    expect(measureCountInLatency(rec, t)).toBeCloseTo(218, 0);
  });
});
