/** Segnale del microfono continuo; `startMs` è l'istante del campione 0 sull'orologio audio. */
export type RawRecording = { samples: Float32Array; startMs: number; sampleRate: number };

const MAX_SKEW_SAMPLES = 2;

/**
 * Ricostruisce il segnale grezzo dai blocchi sovrapposti del worklet `frame-capture`: ogni blocco è lungo N
 * campioni, arriva ogni `hopSamples` e `endTimeS` è l'istante subito dopo il suo ultimo campione.
 *
 * I campioni del worklet sono continui, ma il suo orologio a volte segna un blocco spostato di un quanto audio
 * e torna giusto al blocco dopo: l'istante d'inizio si ancora quindi alla mediana di tutti i blocchi.
 * Uno spostamento che dura almeno due blocchi di fila è un salto vero (campioni persi): il risultato è null.
 */
export class RawRecorder {
  private parts: Float32Array[] = [];
  private starts: number[] = []; // istante d'inizio della registrazione implicato da ciascun blocco (s)
  private received = 0;          // campioni già nella registrazione
  private readonly sampleRate: number;
  private readonly hopSamples: number;

  constructor(sampleRate: number, hopSamples: number) {
    this.sampleRate = sampleRate;
    this.hopSamples = hopSamples;
  }

  push(block: Float32Array, endTimeS: number): void {
    const part = this.parts.length === 0 ? block.slice() : block.slice(block.length - this.hopSamples);
    this.parts.push(part);
    this.received += part.length;
    this.starts.push(endTimeS - this.received / this.sampleRate);
  }

  result(): RawRecording | null {
    if (this.parts.length === 0) return null;
    const anchor = median(this.starts);
    const off = this.starts.map(s => Math.abs(s - anchor) * this.sampleRate > MAX_SKEW_SAMPLES);
    if (off.some((o, i) => o && off[i + 1])) return null;
    const samples = new Float32Array(this.received);
    let at = 0;
    for (const p of this.parts) { samples.set(p, at); at += p.length; }
    return { samples, startMs: anchor * 1000, sampleRate: this.sampleRate };
  }
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b), mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
