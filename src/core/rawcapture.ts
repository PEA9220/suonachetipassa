/** Segnale del microfono continuo; `startMs` è l'istante del campione 0 sull'orologio audio. */
export type RawRecording = { samples: Float32Array; startMs: number; sampleRate: number };

const MAX_SKEW_SAMPLES = 2;

/**
 * Ricostruisce il segnale grezzo dai blocchi sovrapposti del worklet `frame-capture`: ogni blocco è lungo N
 * campioni, arriva ogni `hopSamples` e `endTimeS` è l'istante subito dopo il suo ultimo campione.
 * Se l'orologio salta (blocchi persi) il risultato è null.
 */
export class RawRecorder {
  private parts: Float32Array[] = [];
  private startS: number | null = null;
  private lastEndS = 0;
  private broken = false;
  private readonly sampleRate: number;
  private readonly hopSamples: number;

  constructor(sampleRate: number, hopSamples: number) {
    this.sampleRate = sampleRate;
    this.hopSamples = hopSamples;
  }

  push(block: Float32Array, endTimeS: number): void {
    if (this.startS === null) {
      this.startS = endTimeS - block.length / this.sampleRate;
      this.parts.push(block.slice());
    } else {
      const expected = this.lastEndS + this.hopSamples / this.sampleRate;
      if (Math.abs(endTimeS - expected) * this.sampleRate > MAX_SKEW_SAMPLES) this.broken = true;
      this.parts.push(block.slice(block.length - this.hopSamples));
    }
    this.lastEndS = endTimeS;
  }

  result(): RawRecording | null {
    if (this.startS === null || this.broken) return null;
    const samples = new Float32Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) { samples.set(p, at); at += p.length; }
    return { samples, startMs: this.startS * 1000, sampleRate: this.sampleRate };
  }
}
