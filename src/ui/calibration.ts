import type { App } from './app';
import { h, screen } from './dom';
import { errorBox, messageBox } from './messages';
import type { PitchFrame } from '../core/pitch';
import { framesToNotes } from '../core/segment';
import { CALIBRATION_BPM, calibrationClicks, computeLatency } from '../core/calibration';
import { Listener } from '../audio/listener';
import { audioContext, toneContext, unlockAudio } from '../audio/player';
import { keepAwake, releaseAwake } from './wakelock';

const LEAD_MS = 150; // margine del riproduttore prima del primo click

/** Calibrazione con il violino: battuta a vuoto, poi un La per ogni click. Restituisce la latenza o null. */
export async function runViolinCalibration(app: App, box: HTMLElement): Promise<number | null> {
  const { clicks, measuredFrom } = calibrationClicks();
  const beatMs = 60000 / CALIBRATION_BPM;
  const beatEls = clicks.slice(0, measuredFrom).map((_, i) => h('span', { class: 'beat' }, String(i + 1)));
  box.replaceChildren(h('p', {}, 'Ascolta la battuta, poi suona'), h('div', { class: 'count', 'aria-label': 'Conteggio' }, ...beatEls));
  const frames: PitchFrame[] = [];
  const listener = new Listener(toneContext());
  await listener.start(f => frames.push(f));
  const ctx = audioContext();
  const start = ctx.currentTime * 1000;
  let playing = false;
  // i battiti a vuoto si accendono uno alla volta, poi compare "Suona"
  const ticker = setInterval(() => {
    const i = Math.floor((ctx.currentTime * 1000 - start - LEAD_MS) / beatMs);
    if (i >= measuredFrom) {
      if (!playing) { playing = true; box.replaceChildren(h('p', { class: 'big-status' }, 'Suona: un La per ogni click')); }
    } else {
      beatEls.forEach((el, k) => el.classList.toggle('on', k <= i));
    }
  }, 30);
  let clickTimes: number[];
  try {
    clickTimes = await app.player.playClicks(clicks.map(c => c.timeMs), 800);
  } finally {
    clearInterval(ticker);
    listener.stop();
  }
  // contano solo i La: il click e gli altri suoni si ignorano
  const onsets = framesToNotes(frames).filter(n => n.midi % 12 === 9).map(n => n.startMs);
  return computeLatency(clickTimes.slice(measuredFrom), onsets);
}

export function renderCalibration(app: App, firstRun = false): void {
  const box = h('div', { 'aria-live': 'polite' });
  const startBtn = h('button', { class: 'btn primary huge' }, 'Inizia');
  const backBtn = h('button', { class: 'btn quiet', onclick: () => app.home() }, firstRun ? 'Più tardi' : 'Indietro');

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true; backBtn.disabled = true;
    try {
      await unlockAudio();
      await keepAwake();
      const latency = await runViolinCalibration(app, box);
      if (latency === null) {
        box.replaceChildren(messageBox('calibrationFailed'));
      } else {
        await app.setState({ ...app.state, latencyMs: latency });
        box.replaceChildren(h('p', { class: 'big-status' }, `Ritardo: ${Math.round(latency)} ms`),
          h('p', {}, 'Salvato. Da ora il ritmo viene valutato dal livello 3 in su.'));
        startBtn.textContent = 'Ripeti';
      }
    } catch (e) {
      box.replaceChildren(errorBox(e));
    }
    releaseAwake();
    startBtn.disabled = false; backBtn.disabled = false;
  });

  screen(app.root,
    h('header', { class: 'bar' }, backBtn, h('h1', { class: 'compact', tabindex: -1 }, 'Calibrazione')),
    h('p', { class: 'lead' }, 'Il telefono sente il suono con un piccolo ritardo. Per misurarlo suonerò una battuta di 4 click a 60 al minuto per darti il tempo, poi altri 8: su ognuno di questi suona un La breve e deciso.'),
    h('p', {}, 'Mettiti dove ti eserciti di solito, con il telefono sul leggio.'),
    firstRun ? h('p', { class: 'hint' }, 'Puoi farla anche più tardi dalla schermata iniziale: finché manca, il ritmo non viene valutato.') : null,
    box,
    startBtn,
  );
}
