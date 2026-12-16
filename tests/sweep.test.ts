import { describe, it, expect } from 'vitest';
import { crossCorrelate } from '../src/core/fft';
import { SWEEP, analyzeSweeps, makeSweep, measureSweepLatency, sweepDetail, sweepTimesMs } from '../src/core/sweep';
import type { RawRecording } from '../src/core/rawcapture';
import { noise } from './helpers/signals';

const SR = 48000;
const template = makeSweep(SR);
const EMIT = sweepTimesMs().map(t => 1200 + t);

type Copy = { delayMs: number; amp: number };

/** Registrazione simulata: rumore, più ogni sweep (tranne `skip`) copiato con i ritardi e le ampiezze date. */
function recording(copies: Copy[], opts: { noiseAmp?: number; startMs?: number; endMs?: number; skip?: number[]; withSweeps?: boolean } = {}): RawRecording {
  const startMs = opts.startMs ?? 1000;
  const length = Math.round((((opts.endMs ?? startMs + 5500) - startMs) / 1000) * SR);
  const samples = noise(SR, length, 7).map(x => x * (opts.noiseAmp ?? 0.01));
  if (opts.withSweeps !== false) {
    EMIT.forEach((e, k) => {
      if (opts.skip?.includes(k)) return;
      for (const c of copies) {
        const at = Math.round(((e + c.delayMs - startMs) / 1000) * SR);
        for (let i = 0; i < template.length; i++) {
          if (at + i >= 0 && at + i < length) samples[at + i] += (template[i] / SWEEP.amplitude) * c.amp;
        }
      }
    });
  }
  return { samples, startMs, sampleRate: SR };
}

describe('crossCorrelate', () => {
  it('coincide con il calcolo diretto', () => {
    const sig = noise(SR, 300, 3), tpl = noise(SR, 40, 5);
    const out = crossCorrelate(sig, tpl);
    expect(out.length).toBe(261);
    for (let lag = 0; lag <= 260; lag++) {
      let d = 0;
      for (let i = 0; i < 40; i++) d += tpl[i] * sig[lag + i];
      expect(Math.abs(out[lag] - d)).toBeLessThan(1e-4);
    }
  });
});

describe('makeSweep', () => {
  it('4800 campioni, inizia e finisce a zero, picco ≤ 0,5', () => {
    expect(template.length).toBe(4800);
    expect(Math.abs(template[0])).toBeLessThan(1e-6);
    expect(Math.abs(template[template.length - 1])).toBeLessThan(1e-3);
    expect(Math.max(...Array.from(template, Math.abs))).toBeLessThanOrEqual(0.5 + 1e-9);
  });
});

describe('measureSweepLatency', () => {
  it('misura 87 ms entro 1 ms', () => {
    expect(measureSweepLatency(recording([{ delayMs: 87, amp: 0.3 }]), EMIT, template)).toBeCloseTo(87, 0);
  });
  it('un\'eco più debole 30 ms dopo non sposta la misura', () => {
    const rec = recording([{ delayMs: 87, amp: 0.3 }, { delayMs: 117, amp: 0.15 }]);
    expect(measureSweepLatency(rec, EMIT, template)).toBeCloseTo(87, 0);
  });
  it('volume basso: sweep a 0,02 su rumore 0,01 misura ancora 87 ± 1', () => {
    const lat = measureSweepLatency(recording([{ delayMs: 87, amp: 0.02 }]), EMIT, template);
    expect(lat).not.toBeNull();
    expect(Math.abs(lat! - 87)).toBeLessThanOrEqual(1);
  });
  it('3 sweep mancanti → null', () => {
    expect(measureSweepLatency(recording([{ delayMs: 87, amp: 0.3 }], { skip: [1, 4, 6] }), EMIT, template)).toBeNull();
  });
  it('solo rumore → null', () => {
    expect(measureSweepLatency(recording([], { noiseAmp: 0.3, withSweeps: false }), EMIT, template)).toBeNull();
  });
  it('una registrazione che si ferma poco prima della fine della coda misura anche l\'ultimo sweep', () => {
    // il riproduttore smette di ascoltare a ultimo sweep + tailMs; l'ultimo blocco arriva qualche ms prima
    const rec = recording([{ delayMs: 87, amp: 0.3 }], { skip: [0, 1], endMs: EMIT[7] + SWEEP.tailMs - 15 });
    expect(measureSweepLatency(rec, EMIT, template)).toBeCloseTo(87, 0);
  });
  it('il primo sweep lascia al microfono il tempo di avviarsi', () => {
    expect(sweepTimesMs()[0]).toBeGreaterThanOrEqual(300);
  });
  it('registrazione che inizia dopo il primo sweep: lo ignora senza eccezioni', () => {
    const rec = recording([{ delayMs: 87, amp: 0.3 }], { startMs: EMIT[0] + 50 });
    expect(measureSweepLatency(rec, EMIT, template)).toBeCloseTo(87, 0);
  });
});

describe('analyzeSweeps', () => {
  it('restituisce un ritardo per ogni sweep riconosciuto', () => {
    const delays = analyzeSweeps(recording([{ delayMs: 87, amp: 0.3 }], { skip: [1, 4, 6] }), EMIT, template);
    expect(delays).toHaveLength(5);
    for (const d of delays) expect(d).toBeCloseTo(87, 0);
  });
  it('nessun ritardo con solo rumore', () => {
    expect(analyzeSweeps(recording([], { noiseAmp: 0.3, withSweeps: false }), EMIT, template)).toEqual([]);
  });
});

describe('sweepDetail', () => {
  it('quanti fischi e tra quali ritardi, arrotondati', () => {
    expect(sweepDetail([81.4, 84.6, 82, 83], 8)).toBe('4 fischi su 8 · tra 81 e 85 ms');
  });
  it('nessun fischio riconosciuto', () => {
    expect(sweepDetail([], 8)).toBe('0 fischi su 8');
  });
});
