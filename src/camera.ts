import { MODES, type Mode } from './types';
import { analyzeFrame, emptyTake, load } from './analyze';
import { $, fail, radios } from './ui';

let ctx: AudioContext | undefined;
function beep(f: number, d = 0.12) { ctx ??= new AudioContext(); const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = 0.2; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + d); }

export async function openCamera(video: HTMLVideoElement, facing: 'user' | 'environment'): Promise<MediaStream> {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    video.srcObject = s; await video.play().catch(() => {}); return s;
  } catch (e) {
    const n = (e as Error).name;
    throw new Error(n === 'NotAllowedError' ? 'Mime n’a pas accès à la caméra. Autorise-la dans les réglages, puis réessaie.' : n === 'NotFoundError' ? 'Aucune caméra trouvée. Branche une webcam ou importe une vidéo.' : n === 'NotReadableError' ? 'La caméra est déjà utilisée par une autre application.' : 'La caméra ne répond pas.');
  }
}

/** Full-screen capture. Resolves with the video (kept in memory only), or null when closed. */
export function film(start: { mode: Mode; facing: 'user' | 'environment' }): Promise<{ video: Blob; mode: Mode; facing: 'user' | 'environment' } | null> {
  const dlg = $<HTMLDialogElement>('cam'), live = $<HTMLVideoElement>('live'), dots = $<HTMLCanvasElement>('dots'), rec = $<HTMLButtonElement>('rec'), see = $('see'), count = $('count');
  let { mode, facing } = start, stream: MediaStream | undefined, recorder: MediaRecorder | undefined, state: 'idle' | 'count' | 'rec' = 'idle', open = true, wait = 0, opening = false;
  return new Promise(resolve => {
    const done = (r: { video: Blob; mode: Mode; facing: typeof facing } | null) => {
      if (!open) return; open = false; clearInterval(wait); stream?.getTracks().forEach(t => t.stop()); live.srcObject = null; dlg.close(); count.textContent = ''; rec.classList.remove('on'); resolve(r);
    };
    const begin = async () => {
      stream?.getTracks().forEach(t => t.stop()); stream = undefined; opening = true;
      try { stream = await openCamera(live, facing); } catch (e) { if (open) { done(null); fail(e); } return; } finally { opening = false; }
      if (!open) { stream.getTracks().forEach(t => t.stop()); return; }
      const back = stream.getVideoTracks()[0].getSettings().facingMode === 'environment';
      live.classList.toggle('mirror', !back); dots.classList.toggle('mirror', !back);
    };
    const ui = () => { rec.classList.toggle('on', state !== 'idle'); rec.setAttribute('aria-label', state === 'idle' ? 'Commencer à filmer' : 'Arrêter'); for (const b of dlg.querySelectorAll<HTMLButtonElement>('#camModes button,#flip,#delay')) b.disabled = state !== 'idle'; };
    const record = () => {
      const type = ['video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      const parts: Blob[] = [], t0 = performance.now(); let clock = 0;
      recorder = new MediaRecorder(stream!, { mimeType: type, videoBitsPerSecond: 8e6 });
      recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      recorder.onstop = () => { clearInterval(clock); done(parts.length ? { video: new Blob(parts, { type }), mode, facing } : null); };
      recorder.onerror = () => { clearInterval(clock); done(null); fail(new Error('L’enregistrement a été interrompu. Réessaie.')); };
      recorder.start(1000); state = 'rec'; ui(); beep(1200, 0.35); const g = dots.getContext('2d')!; g.clearRect(0, 0, dots.width, dots.height);
      clock = window.setInterval(() => { if (!open) return clearInterval(clock); const s = Math.floor((performance.now() - t0) / 1000); see.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 300) recorder!.stop(); }, 250);
    };
    rec.onclick = () => {
      if (state === 'rec') { recorder!.stop(); return; }
      if (state === 'count') { clearInterval(wait); count.textContent = ''; state = 'idle'; ui(); return; }
      if (!stream) return;
      let n = Number($<HTMLSelectElement>('delay').value); if (!n) return record();
      state = 'count'; ui(); count.textContent = String(n); beep(700);
      wait = window.setInterval(() => { n--; if (n > 0) { count.textContent = String(n); beep(700); } else { clearInterval(wait); count.textContent = ''; record(); } }, 1000);
    };
    $('camClose').onclick = () => { if (recorder && recorder.state !== 'inactive') { recorder.onstop = null; recorder.stop(); } done(null); };
    dlg.oncancel = e => { e.preventDefault(); $('camClose').click(); };
    $('flip').onclick = () => { if (opening) return; facing = facing === 'user' ? 'environment' : 'user'; void begin(); };
    const help = () => { $('camHelp').textContent = MODES.find(m => m.id === mode)!.help; };
    radios($('camModes'), MODES.map(({ id, name }) => ({ id, name })), () => mode, v => { mode = v; help(); }); help(); see.textContent = ''; ui();
    dlg.showModal(); void begin();

    // Live framing hint. Paused while recording so the camera keeps every frame.
    void (async () => {
      const small = document.createElement('canvas'), one = emptyTake(1, 30, 1, 'full', '');
      const m = await load('body', 'fast').catch(() => null); if (!m) return;
      while (open) {
        if (state !== 'rec' && live.videoWidth) {
          const k = 480 / Math.max(live.videoWidth, live.videoHeight); small.width = live.videoWidth * k; small.height = live.videoHeight * k;
          small.getContext('2d')!.drawImage(live, 0, 0, small.width, small.height);
          one.body.ok[0] = 0; const r = analyzeFrame(small, m, one, 0, null), seen = one.body.ok[0];
          if (open && state as string !== 'rec') {
            const feet = Math.max(one.vis.d[27], one.vis.d[28]) > 0.5; dots.width = small.width; dots.height = small.height; const g = dots.getContext('2d')!; g.fillStyle = '#fff'; for (const p of r.dots) { g.beginPath(); g.arc(p.x * dots.width, p.y * dots.height, 2.5, 0, 7); g.fill(); }
            see.textContent = !seen ? 'Je ne te vois pas encore' : mode === 'auto' ? r.close ? 'Je vois ton visage' : feet ? 'Je vois ton corps' : 'Je vois ton buste. Recule pour les jambes' : (mode === 'body' || mode === 'full') && !feet ? 'Recule : je ne vois pas tes pieds' : (mode === 'face' || mode === 'faceHands') && !r.close ? 'Rapproche-toi pour plus de détail' : 'Bien cadré';
          }
        }
        await new Promise(r => setTimeout(r, 180));
      }
    })();
  });
}
