/** FFT complessa radix-2 sul posto; `inverse` applica anche la divisione per n. */
function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** out[lag] = Σ template[i]·signal[lag + i], per lag da 0 a signal.length − template.length. */
export function crossCorrelate(signal: Float32Array, template: Float32Array): Float32Array {
  const lags = signal.length - template.length + 1;
  if (lags <= 0) return new Float32Array(0);
  let n = 1;
  while (n < signal.length + template.length) n <<= 1;
  const sr = new Float64Array(n), si = new Float64Array(n);
  const tr = new Float64Array(n), ti = new Float64Array(n);
  sr.set(signal); tr.set(template);
  fft(sr, si, false);
  fft(tr, ti, false);
  // prodotto con il coniugato del modello
  for (let k = 0; k < n; k++) {
    const r = sr[k] * tr[k] + si[k] * ti[k];
    const i = si[k] * tr[k] - sr[k] * ti[k];
    sr[k] = r; si[k] = i;
  }
  fft(sr, si, true);
  return Float32Array.from(sr.subarray(0, lags));
}
