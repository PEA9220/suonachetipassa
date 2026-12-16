import { describe, it, expect } from 'vitest';
import { PRELUDE, makeSweep, measurePreludeLatency, preludeTimesMs } from '../src/core/sweep';
import type { RawRecording } from '../src/core/rawcapture';
import { noise } from './helpers/signals';

const SR = 48000;
const tpl = makeSweep(SR);
const START_MS = 1000;
const EMIT = preludeTimesMs().map(t => 1150 + t);

/** Registrazione simulata dei fischi iniziali: `delays[k]` null = fischio non sentito. */
function prelude(delays: (number | null)[], extra?: (s: Float32Array) => void): RawRecording {
  const samples = noise(SR, Math.round(3 * SR), 11).map(x => x * 0.01);
  EMIT.forEach((e, k) => {
    const d = delays[k];
    if (d === null) return;
    const at = Math.round(((e + d - START_MS) / 1000) * SR);
    for (let i = 0; i < tpl.length; i++) samples[at + i] += (tpl[i] / 0.5) * 0.3;
  });
  extra?.(samples);
  return { samples, startMs: START_MS, sampleRate: SR };
}

describe('fischi iniziali', () => {
  it('3 fischi, uno ogni 450 ms', () => {
    expect(PRELUDE.count).toBe(3);
    expect(preludeTimesMs()).toEqual([0, 450, 900]);
  });
});

describe('measurePreludeLatency', () => {
  it('ritardo di 218 ms', () => {
    expect(measurePreludeLatency(prelude([218, 218, 218]), EMIT)).toBeCloseTo(218, 0);
  });
  it('ritardo di 39 ms', () => {
    expect(measurePreludeLatency(prelude([39, 39, 39]), EMIT)).toBeCloseTo(39, 0);
  });
  it('il primo fischio perso all\'avvio del microfono non impedisce la misura', () => {
    expect(measurePreludeLatency(prelude([null, 87, 87]), EMIT)).toBeCloseTo(87, 0);
  });
  it('un solo fischio riconosciuto → null', () => {
    expect(measurePreludeLatency(prelude([null, null, 87]), EMIT)).toBeNull();
  });
  it('fischi che non concordano entro 3 ms → null', () => {
    expect(measurePreludeLatency(prelude([87, 150, null]), EMIT)).toBeNull();
  });
  it('solo rumore → null', () => {
    expect(measurePreludeLatency(prelude([null, null, null]), EMIT)).toBeNull();
  });
  it('il primo click del conteggio subito dopo non disturba la misura', () => {
    const rec = prelude([218, 218, 218], s => {
      // click a onda quadra di 40 ms, 1300 ms dopo il primo fischio
      const from = Math.round(((EMIT[0] + 1300 - START_MS) / 1000) * SR);
      for (let i = 0; i < 0.04 * SR; i++) s[from + i] += 0.4 * Math.sign(Math.sin((2 * Math.PI * 2093 * i) / SR));
    });
    expect(measurePreludeLatency(rec, EMIT)).toBeCloseTo(218, 0);
  });
});
