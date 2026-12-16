# Calibrazione con battuta a vuoto e modalità automatica — piano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calibrazione della latenza in due modalità: con il violino, preceduta da una battuta a vuoto di metronomo, e automatica, con sweep emessi dall'altoparlante e riconosciuti per correlazione.

**Architecture:** I calcoli (sequenza di click, sweep, correlazione via FFT, ricostruzione del segnale grezzo) stanno in `src/core/` senza dipendenze dal browser e sono testati con segnali simulati. `Listener` espone i blocchi grezzi a chi li chiede; `Player` riproduce gli sweep sull'orologio del contesto audio. La schermata Calibrazione offre le due modalità; lo stato salvato ricorda il metodo.

**Tech Stack:** TypeScript, Vite, Vitest, Web Audio API, Tone.js (solo per il contesto e i click esistenti).

**Spec:** `docs/superpowers/specs/2026-12-16-calibrazione-design.md`

## Global Constraints

- Tutti i testi dell'interfaccia e i commenti in italiano, nello stile di quelli esistenti.
- Nessuna nuova dipendenza npm.
- L'ascolto degli esercizi (`runAttempt`, `framesToNotes`, `evaluate`) non cambia comportamento.
- Violino: 12 click a 60 BPM (1000 ms), i primi 4 di battuta a vuoto (il primo accentato), solo gli ultimi 8 misurati; regole di `computeLatency` invariate (±400 ms, almeno 6, mediana).
- Sweep: logaritmico 1000 → 6000 Hz, 100 ms, rampe di 5 ms, ampiezza di picco 0,5; 8 sweep ogni 500 ms; coda di ascolto 500 ms.
- Ricerca dell'arrivo in `[e_k − 20 ms, e_k + 400 ms]`; sweep valido se picco/mediana(|correlazione|) ≥ 8; almeno 6 validi su 8; latenza = mediana.
- `ProgressState.latencyMethod: 'violin' | 'auto' | null`; dati vecchi senza il campo o con valore non valido → `null`, senza rendere illeggibile lo stato.

## Review Focus

- Volume basso dell'altoparlante (sweep registrato a ampiezza 0,02 sopra rumore 0,01): deve ancora misurare, non fallire per una soglia troppo severa → test in Task 3.
- Registrazione che inizia dopo il primo sweep o finisce prima dell'ultimo (finestra fuori dal segnale): quello sweep è non valido, nessuna eccezione → test in Task 3.
- Blocchi del microfono persi (salto nell'orologio): la misura fallisce invece di dare un numero sbagliato → test in Task 2.
- La suonato in anticipo sul primo click misurato ma vicino all'ultimo click a vuoto: non deve contare come abbinamento del click a vuoto né spostare la mediana → test in Task 1.
- Stato salvato con `latencyMethod: 'xyz'`: si carica con `null` mantenendo livelli e latenza → test in Task 5.

---

### Task 1: Battuta a vuoto nella modalità con il violino

**Files:**
- Modify: `src/core/calibration.ts`
- Modify: `src/ui/calibration.ts` (solo il flusso violino; la schermata a due pulsanti è nel Task 6)
- Test: `tests/calibration.test.ts`

**Interfaces:**
- Produces: `export const CALIBRATION_BPM = 60; export const COUNT_IN_BEATS = 4; export const MEASURED_BEATS = 8;`
  `export function calibrationClicks(): { clicks: Click[]; measuredFrom: number }` (`Click` da `src/core/schedule.ts`; 12 click a `i * 1000` ms, `accent` solo sull'indice 0, `measuredFrom = 4`).
  `export async function runViolinCalibration(app: App, box: HTMLElement): Promise<number | null>` in `src/ui/calibration.ts` (mostra battiti e "Suona", restituisce la latenza o `null`).

- [ ] **Step 1: Test che falliscono** in `tests/calibration.test.ts`:

```ts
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
```

- [ ] **Step 2:** `npx vitest run tests/calibration.test.ts` → FAIL (`calibrationClicks` non esportata).
- [ ] **Step 3:** Implementa `calibrationClicks()` e le costanti in `src/core/calibration.ts`.
- [ ] **Step 4:** `npx vitest run tests/calibration.test.ts` → PASS.
- [ ] **Step 5:** In `src/ui/calibration.ts` sostituisci `CLICKS` con `calibrationClicks()`: `app.player.playClicks(clicks.map(c => c.timeMs), 800)` (il primo click è già accentato dal `Player`); durante i primi 4 battiti mostra `div.count` con 4 `span.beat` che si accendono come in `runAttempt` (`src/ui/exercise.ts`, ticker su `audioContext().currentTime`); dal 5° click mostra "Suona". `computeLatency(clickTimes.slice(measuredFrom), onsets)`. Estrai il flusso in `runViolinCalibration`.
- [ ] **Step 6:** `npx vitest run` e `npx tsc --noEmit` → tutto verde.
- [ ] **Step 7: Commit** `feat: battuta a vuoto prima della calibrazione con il violino`.

### Task 2: Segnale grezzo dal microfono

**Files:**
- Create: `src/core/rawcapture.ts`
- Modify: `src/audio/listener.ts`
- Test: `tests/rawcapture.test.ts`

**Interfaces:**
- Produces: `export type RawRecording = { samples: Float32Array; startMs: number; sampleRate: number };`
  `export class RawRecorder { constructor(sampleRate: number, hopSamples: number); push(block: Float32Array, endTimeS: number): void; result(): RawRecording | null }`
  — `startMs` è l'istante del campione 0 sull'orologio audio; `result()` è `null` se nessun blocco o se c'è stato un salto.
  `Listener.start(onFrame, onBlock?: (block: Float32Array, endTimeS: number) => void)`.

Regole: `endTimeS` è l'istante subito dopo l'ultimo campione del blocco (vedi `public/worklets/frame-capture.js`), quindi il campione `j` di un blocco lungo `N` sta a `endTimeS − (N − j) / sampleRate`. Primo blocco: si prendono tutti gli `N` campioni. Blocchi successivi: gli ultimi `hopSamples`; atteso `endTimeS = precedente + hopSamples / sampleRate`; scarto oltre 2 campioni → salto, `result()` restituisce `null`.

- [ ] **Step 1: Test che falliscono** in `tests/rawcapture.test.ts`: generare un segnale noto (rampa `i / 1e5`), spezzarlo in blocchi da 1024 con hop 480 a 48000 Hz come fa il worklet e:
  - `ricostruisce il segnale continuo`: `result().samples` uguale al segnale fino all'ultimo campione inviato; `startMs` = `(primoEndTimeS − 1024/48000) * 1000` (±1e-6).
  - `salto nell'orologio → null`: un blocco con `endTimeS` spostato di 10 campioni.
  - `nessun blocco → null`.
- [ ] **Step 2:** `npx vitest run tests/rawcapture.test.ts` → FAIL.
- [ ] **Step 3:** Implementa `RawRecorder` (accumulo in array di `Float32Array`, concatenazione in `result()`).
- [ ] **Step 4:** `npx vitest run tests/rawcapture.test.ts` → PASS.
- [ ] **Step 5:** In `Listener.start` aggiungi il parametro opzionale `onBlock`, chiamato con `block` e `endTime` dopo `onFrame` nello stesso handler. Senza `onBlock` il comportamento è identico.
- [ ] **Step 6:** `npx vitest run` e `npx tsc --noEmit` → verde.
- [ ] **Step 7: Commit** `feat: registrazione grezza del microfono per la calibrazione`.

### Task 3: Sweep e misura per correlazione

**Files:**
- Create: `src/core/fft.ts`, `src/core/sweep.ts`
- Test: `tests/sweep.test.ts`

**Interfaces:**
- Consumes: `RawRecording` (Task 2).
- Produces:
  `export function crossCorrelate(signal: Float32Array, template: Float32Array): Float32Array` in `fft.ts` — `out[lag] = Σ_i template[i] · signal[lag + i]` per `lag` in `0 … signal.length − template.length`, calcolata via FFT radix-2 con zero-padding.
  In `sweep.ts`: `export const SWEEP = { f0: 1000, f1: 6000, durationMs: 100, rampMs: 5, amplitude: 0.5, count: 8, spacingMs: 500, tailMs: 500 } as const;`
  `export function makeSweep(sampleRate: number): Float32Array`
  `export function sweepTimesMs(): number[]` (`[0, 500, …, 3500]`)
  `export function measureSweepLatency(rec: RawRecording, emitMs: number[], template: Float32Array): number | null`

Sweep logaritmico: fase `φ(t) = 2π·f0·T / ln(f1/f0) · (e^{t·ln(f1/f0)/T} − 1)`, `T` = 0,1 s; rampe a coseno rialzato di 5 ms. Misura: per ogni `e_k`, finestra della registrazione da `e_k − 20` a `e_k + 400 + durata sweep` ms (tagliata ai bordi; se manca la parte necessaria lo sweep è non valido); `c = crossCorrelate(finestra, template)`; picco = indice di max `|c|`; valido se `max|c| / mediana(|c|) ≥ 8`; arrivo = `rec.startMs + (inizioFinestra + picco) / sampleRate · 1000`; latenza = mediana di `arrivo − e_k` sui validi, `null` se meno di 6.

- [ ] **Step 1: Test che falliscono** in `tests/sweep.test.ts` (sample rate 48000; registrazione simulata: rumore `noise()` da `tests/helpers/signals.ts` × 0,01, `startMs = 1000`, sweep copiati a `e_k + 87` ms con ampiezza 0,3, `e_k = 1200 + sweepTimesMs()[k]`):
  - `crossCorrelate coincide con il calcolo diretto` su segnale di 300 campioni e template di 40 (scarto < 1e-4).
  - `makeSweep: 4800 campioni, inizia e finisce a zero, picco ≤ 0,5`.
  - `misura 87 ms entro 1 ms`.
  - `un'eco più debole 30 ms dopo non sposta la misura` (copia a +117 ms con ampiezza 0,15) → 87 ± 1.
  - `volume basso: sweep a 0,02 su rumore 0,01 misura ancora 87 ± 1`.
  - `3 sweep mancanti → null`.
  - `solo rumore → null`.
  - `registrazione che inizia dopo il primo sweep: lo ignora senza eccezioni` (startMs dopo `e_0`) → 87 ± 1 sugli altri 7.
- [ ] **Step 2:** `npx vitest run tests/sweep.test.ts` → FAIL.
- [ ] **Step 3:** Implementa `fft.ts` e `sweep.ts`.
- [ ] **Step 4:** `npx vitest run tests/sweep.test.ts` → PASS. Se la soglia 8 fa fallire "volume basso" o passare "solo rumore", tara la soglia (non i test) e annota il valore scelto nella spec.
- [ ] **Step 5: Commit** `feat: misura della latenza con sweep e correlazione`.

### Task 4: Riproduzione degli sweep

**Files:**
- Modify: `src/audio/player.ts`

**Interfaces:**
- Consumes: `makeSweep`, `SWEEP` (Task 3).
- Produces: `Player.playSweeps(timesMs: number[], tailMs: number): Promise<number[]>` — risolve, a fine coda, con l'istante di emissione di ciascuno sweep in ms sull'orologio di `audioContext()`.

- [ ] **Step 1:** Implementa: `AudioBuffer` da `makeSweep(ctx.sampleRate)` (creato una volta e tenuto), un `AudioBufferSourceNode` per sweep collegato a `audioContext().destination`, avviato a `t0 + t/1000` con `t0 = currentTime + LEAD_S`; attesa con `waitUntil`. `stop()` ferma e scollega le sorgenti ancora programmate.
- [ ] **Step 2:** `npx tsc --noEmit` e `npx vitest run` → verde.
- [ ] **Step 3: Commit** `feat: il riproduttore emette gli sweep di calibrazione`.

### Task 5: Metodo salvato e schermata iniziale

**Files:**
- Modify: `src/core/progress.ts`, `src/ui/home.ts`
- Test: `tests/progress.test.ts`

**Interfaces:**
- Produces: `export type LatencyMethod = 'violin' | 'auto';` e `ProgressState.latencyMethod: LatencyMethod | null` (`initialState()` → `null`).

- [ ] **Step 1: Test che falliscono** in `tests/progress.test.ts`:
  - `stato senza latencyMethod si carica con null` (latenza e livelli conservati).
  - `latencyMethod 'auto' e 'violin' si conservano`.
  - `latencyMethod non valido diventa null senza scartare lo stato`.
- [ ] **Step 2:** `npx vitest run tests/progress.test.ts` → FAIL.
- [ ] **Step 3:** Aggiorna tipo, `initialState`, `validateState`.
- [ ] **Step 4:** `npx vitest run tests/progress.test.ts` → PASS.
- [ ] **Step 5:** `home.ts`: "Misurato: 142 ms (automatica)." / "(con il violino)."; senza metodo come oggi.
- [ ] **Step 6:** `npx tsc --noEmit` e `npx vitest run` → verde (correggi eventuali oggetti `ProgressState` letterali nei test).
- [ ] **Step 7: Commit** `feat: lo stato ricorda il metodo di calibrazione`.

### Task 6: Schermata con le due modalità

**Files:**
- Modify: `src/ui/calibration.ts`, `src/ui/messages.ts`
- Test: `tests/messages.test.ts`

**Interfaces:**
- Consumes: `runViolinCalibration` (Task 1), `RawRecorder` + `Listener.start(onFrame, onBlock)` (Task 2), `measureSweepLatency`, `makeSweep`, `sweepTimesMs`, `SWEEP` (Task 3), `Player.playSweeps` (Task 4), `latencyMethod` (Task 5).
- Produces: `MessageKey` `'autoCalibrationFailed'`.

- [ ] **Step 1: Test che fallisce** in `tests/messages.test.ts`: `calibrazione automatica non riuscita: volume, Bluetooth, silenzio, alternativa col violino` — `body` contiene `/volume/`, `/Bluetooth/`, `/silenzio/`, `/violino/`.
- [ ] **Step 2:** `npx vitest run tests/messages.test.ts` → FAIL.
- [ ] **Step 3:** Aggiungi il messaggio (testo dalla spec, sezione "Fallimento").
- [ ] **Step 4:** `npx vitest run tests/messages.test.ts` → PASS.
- [ ] **Step 5:** Schermata: testo introduttivo, pulsanti grandi **Con il violino** e **Automatica** con le righe di spiegazione della spec, `box` dei risultati, "Più tardi"/"Indietro" invariato. Durante una misura tutti i pulsanti disabilitati; `keepAwake`/`releaseAwake` come oggi. Automatica: `unlockAudio`, `Listener` con `RawRecorder(ctx.sampleRate, Math.round(ctx.sampleRate * HOP_MS / 1000))` in `onBlock`, `playSweeps(sweepTimesMs(), SWEEP.tailMs)`, stop del listener nel `finally`, `measureSweepLatency(rec, emitMs, makeSweep(sampleRate))`; registrazione `null` o latenza `null` → `autoCalibrationFailed`. Successo (entrambe): salva `latencyMs` e `latencyMethod`, mostra "Ritardo: N ms" e la riga di conferma attuale.
- [ ] **Step 6:** `npx vitest run`, `npx tsc --noEmit`, `npm run build` → verdi.
- [ ] **Step 7: Prova nel browser** con `npm run dev`: schermata con due pulsanti; "Con il violino" mostra 1-2-3-4 e poi "Suona"; "Automatica" emette 8 fischi e mostra un ritardo (sul PC con altoparlanti e microfono) o il messaggio di fallimento; la schermata iniziale riporta il metodo.
- [ ] **Step 8: Commit** `feat: calibrazione automatica con sweep dalla schermata Calibrazione`.

### Task 7: Documentazione

- [ ] Aggiorna la riga sulla calibrazione in `docs/superpowers/specs/2026-10-31-app-violino-design.md` (sezione "Calibrazione") con un rimando alla nuova spec; commit `docs: rimando alla nuova calibrazione`.
