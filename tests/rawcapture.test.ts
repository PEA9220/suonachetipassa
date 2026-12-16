import { describe, it, expect } from 'vitest';
import { RawRecorder } from '../src/core/rawcapture';

const SR = 48000, N = 1024, HOP = 480;
const signal = Float32Array.from({ length: N + HOP * 20 }, (_, i) => i / 1e5);
const T0 = 2; // istante (s) dell'ultimo campione+1 del primo blocco

/** Blocchi come li invia il worklet: N campioni, uno ogni HOP, con endTime. */
function blocks(): { block: Float32Array; endTimeS: number }[] {
  const out = [];
  for (let end = N; end <= signal.length; end += HOP) {
    out.push({ block: signal.slice(end - N, end), endTimeS: T0 + (end - N) / SR });
  }
  return out;
}

describe('RawRecorder', () => {
  it('ricostruisce il segnale continuo', () => {
    const r = new RawRecorder(SR, HOP);
    for (const b of blocks()) r.push(b.block, b.endTimeS);
    const rec = r.result()!;
    expect(rec.sampleRate).toBe(SR);
    expect(Array.from(rec.samples)).toEqual(Array.from(signal));
    expect(rec.startMs).toBeCloseTo((T0 - N / SR) * 1000, 6);
  });
  it('salto nell\'orologio → null', () => {
    const r = new RawRecorder(SR, HOP);
    blocks().forEach((b, i) => r.push(b.block, b.endTimeS + (i >= 5 ? 128 / SR : 0)));
    expect(r.result()).toBeNull();
  });
  it('un istante che oscilla di un quanto (128 campioni) e poi torna non è un salto', () => {
    const r = new RawRecorder(SR, HOP);
    blocks().forEach((b, i) => r.push(b.block, b.endTimeS + (i === 0 || i === 7 || i === 15 ? 128 / SR : 0)));
    const rec = r.result()!;
    expect(rec).not.toBeNull();
    expect(Array.from(rec.samples)).toEqual(Array.from(signal));
    expect(rec.startMs).toBeCloseTo((T0 - N / SR) * 1000, 6);
  });
  it('nessun blocco → null', () => {
    expect(new RawRecorder(SR, HOP).result()).toBeNull();
  });
});
