import type { Click } from './schedule';

export const CALIBRATION_BPM = 60;
export const COUNT_IN_BEATS = 4;
export const MEASURED_BEATS = 8;

/** Click della calibrazione con il violino: una battuta a vuoto, poi i click misurati, senza pause. */
export function calibrationClicks(): { clicks: Click[]; measuredFrom: number } {
  const beat = 60000 / CALIBRATION_BPM;
  const clicks = Array.from({ length: COUNT_IN_BEATS + MEASURED_BEATS }, (_, i) => ({ timeMs: i * beat, accent: i === 0 }));
  return { clicks, measuredFrom: COUNT_IN_BEATS };
}

const MAX_MATCH_MS = 400;
const MIN_MATCHES = 6;

/** Latenza tra click e attacchi registrati: mediana degli scarti, null se gli abbinamenti sono pochi. */
export function computeLatency(clickMs: number[], onsetMs: number[]): number | null {
  const offsets: number[] = [];
  for (const click of clickMs) {
    let best: number | null = null;
    for (const onset of onsetMs) {
      const d = onset - click;
      if (Math.abs(d) <= MAX_MATCH_MS && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    if (best !== null) offsets.push(best);
  }
  if (offsets.length < MIN_MATCHES) return null;
  const s = offsets.sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
