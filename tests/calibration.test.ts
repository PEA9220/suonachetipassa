import { describe, it, expect } from 'vitest';
import { calibrationClicks, computeLatency } from '../src/core/calibration';

const clicks = [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000];

describe('computeLatency', () => {
  it('restituisce la mediana degli scarti', () => {
    expect(computeLatency(clicks, clicks.map((c, i) => c + 115 + (i % 2 ? 4 : -4)))).toBeCloseTo(115, -1);
  });
  it('null con meno di 6 abbinamenti su 8', () => {
    expect(computeLatency(clicks, [115, 1115, 2115, 3115, 4115])).toBeNull();
  });
  it('ignora gli attacchi spuri', () => {
    expect(computeLatency(clicks, [...clicks.map(c => c + 115), 2500])).toBeCloseTo(115, -1);
  });
  it('ignora attacchi oltre 400 ms dal click', () => {
    expect(computeLatency(clicks, clicks.map(c => c + 450))).toBeNull();
  });
});

describe('calibrationClicks', () => {
  it('12 click a 1000 ms, primo accentato, misura dal quinto', () => {
    const { clicks, measuredFrom } = calibrationClicks();
    expect(clicks.map(c => c.timeMs)).toEqual(Array.from({ length: 12 }, (_, i) => i * 1000));
    expect(clicks.map(c => c.accent)).toEqual([true, ...Array(11).fill(false)]);
    expect(measuredFrom).toBe(4);
  });
});

describe('computeLatency con battuta a vuoto', () => {
  const measured = [4000, 5000, 6000, 7000, 8000, 9000, 10000, 11000];
  it('un La sul 4° click a vuoto non sposta la misura', () => {
    expect(computeLatency(measured, [3000 + 90, ...measured.map(c => c + 120)])).toBeCloseTo(120, 0);
  });
  it('un La in anticipo di 380 ms sul primo misurato non vince sull\'attacco giusto', () => {
    expect(computeLatency(measured, [3620, ...measured.map(c => c + 120)])).toBeCloseTo(120, 0);
  });
});
