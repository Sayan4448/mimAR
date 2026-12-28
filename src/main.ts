import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import QRCode from 'qrcode';
import { analyzeFrame, analyzeVideo, Cancelled, emptyTake, load, newTrail } from './analyze';
import { mouthLook, tongue } from './mouth';
import { AVATARS } from './avatars';
import { film, openCamera } from './camera';
import { Composer, duration, type Pose } from './compose';
import { characterGLB, csv, pointsGLB, saveFile } from './export';
import { connect, desktop, forget, reconnect, scan, sendVideo, type Pc } from './link';
import { BODY_LINKS, BODY_POINTS, COLORS, HAND_LINKS, Stage } from './stage';
import { dropVideo, dropVideos, keepVideo, keptVideo, listLocal, loadLast, openLocal, pack, removeLocal, saveLocal, setLast, unpack } from './store';
import { faceToText, textToFace } from './facetext';
import { set, settings, theme } from './settings';
import { lookForUpdate, VERSION, type Found } from './updates';
import { drawTimeline, type Pick } from './timeline';
import { BI, emptyProject, lanesOf, newId, NO_RETOUCH, parseMode, wants, type Lane, type Mode, type Project, type Quality, type Retouch, type RetouchValues, type Take } from './types';
import { $, choose, el, fail, modeName, partPicker, radios, secs, toast } from './ui';

const native = Capacitor.isNativePlatform();
const LANES: [Lane, string, string][] = [['body', 'Corps', COLORS.body], ['hands', 'Doigts', COLORS.hands], ['face', 'Visage', COLORS.face]];

let project: Project = emptyProject();
const takes = new Map<string, Take>();
/** Only the videos the person asked to keep. Without that setting a video is gone as soon as its capture ends. */
const videos = new Map<string, Blob>();
let composer = new Composer(project, takes);
let t = 0, playing = false, flat = false, picked: Pick = null, append = false, pc: Pc | null = null, facing: 'user' | 'environment' = 'user', lastMode: Mode = 'auto', dirty = true, busy = false;
const undo: string[] = [];
const stage = (() => { try { return new Stage($<HTMLCanvasElement>('c3d')); } catch (e) { document.querySelector('main')!.replaceChildren(el('p', { style: 'padding:24px;font-size:20px' }, 'Cet appareil ne peut pas afficher la 3D. Mets à jour le pilote de la carte graphique ou, sur Android, l’application « Android System WebView ».')); throw e; } })();
const dur = () => duration(project);

// ---------- project edits ----------
const remember = () => { undo.push(JSON.stringify({ project, takes: [...takes.values()].map(k => [k.id, k.smooth, k.hide]) })); if (undo.length > 60) undo.shift(); };
let saveTimer = 0, stored = false; // stored: this project is already in the list, so even an emptied one is saved
const saveNow = async () => { clearTimeout(saveTimer); saveTimer = 0; if (!takes.size && !stored) return; stored = true; await saveLocal({ project, takes: [...takes.values()] }, dur()); };
function save() { clearTimeout(saveTimer); saveTimer = window.setTimeout(() => saveNow().catch(() => toast('Plus de place sur l’appareil : le projet n’est plus enregistré. Touche Enregistrer pour en faire un fichier, ou supprime d’anciens projets.', true)), 150); }
document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) void saveNow().catch(() => {}); }); // leaving right after a change
let lastDur = 0;
/** A retouch that covered the whole animation keeps covering it when the animation gets longer or shorter. */
function stretch() { const D = dur(); if (!D) return; for (const r of project.retouches) if (r.start <= 0 && Math.abs(r.end - lastDur) < 0.05) r.end = D; lastDur = D; }
function changed() { stretch(); composer.project = project; composer.refresh(); t = Math.min(t, dur()); dirty = true; render(); save(); }
function edit(f: () => void) { remember(); f(); changed(); }
$('undo').onclick = () => { const s = undo.pop(); if (!s) return; const o = JSON.parse(s) as { project: Project; takes: [string, number, string?][] }; project = { ...o.project, avatar: project.avatar, name: project.name }; for (const [id, v, hide] of o.takes) { const k = takes.get(id); if (k) { k.smooth = v; k.hide = hide; } } lastDur = dur(); picked = null; changed(); };

function useTake(k: Take, lanes: Lane[]) {
  const D = k.n / k.fps;
  for (const l of lanes) {
    const cs = project.lanes[l], at = append && dur() > 0 ? Math.max(0, base - 0.25) : 0; // a short overlap blends the two takes
    const c = { id: newId(), take: k.id, start: at, in: 0, out: D };
    project.lanes[l] = append ? [...cs, c] : [c];
  }
}
let base = 0;
/** Puts a new take in the montage. With `old`, it takes the place of that take's clips instead. */
function addTake(k: Take, video: Blob | null, old?: string) {
  takes.set(k.id, k); if (video && settings.keep) { videos.set(k.id, video); void keepVideo(k.id, video).catch(() => toast('Plus de place pour garder cette vidéo sur l’appareil. La capture, elle, est bien là.', true)); }
  const want = lanesOf(k.mode);
  if (want.includes('hands') && !want.includes('body') && project.lanes.body.every(c => !lanesOf(takes.get(c.take)?.mode ?? 'b').includes('body'))) want.push('body'); // arms carry the hands when no real body take is there
  const some = (l: Lane) => l === 'body' ? k.body.ok.includes(1) : l === 'face' ? k.bs.ok.includes(1) : k.hands.some(h => h.ok.includes(1));
  const lanes = want.filter(some);
  base = dur(); const spot = old && LANES.flatMap(([l]) => project.lanes[l]).find(c => c.take === old);
  edit(() => { if (!spot) return useTake(k, lanes); for (const l of lanes) { const cs = project.lanes[l]; if (!cs.length) cs.push({ ...spot, id: newId(), take: k.id }); else for (const c of cs) if (c.take === old) c.take = k.id; } });
  picked = null; t = spot ? spot.start : append ? Math.max(0, base - 0.25) : 0;
  playing = true; clock = performance.now(); syncPlay(); tab('takes');
  if (lanes.includes('face') && ['mannequin', 'robot'].includes(project.avatar)) void pickAvatar('human'); // a faceless character would show nothing
  const face = lanes.includes('face') && !lanes.includes('body'); stage.show(composer.at(t), 0); stage.view(face ? 'face' : 'body');
  if (innerWidth <= 860) $('takeList').scrollIntoView({ block: 'nearest' });
  toast(`${k.name} : ${LANES.filter(l => lanes.includes(l[0])).map(l => l[1].toLowerCase()).join(', ')} en place.`);
}

// ---------- capture ----------
const name = () => { const used = new Set([...takes.values()].map(k => k.name)); let i = 1; while (used.has('Prise ' + i)) i++; return 'Prise ' + i; };
const quality = () => $<HTMLSelectElement>('quality').value as Quality;

async function work<T>(title: string, f: (signal: AbortSignal, show: (v: number, text: string) => void) => Promise<T>): Promise<T | undefined> {
  if (busy) { toast('Un calcul est déjà en cours.'); return; }
  busy = true; playing = false; syncPlay();
  const dlg = $<HTMLDialogElement>('work'), stop = new AbortController(); let lock: WakeLockSentinel | undefined;
  $('workT').textContent = title; $('workC').hidden = true; $<HTMLProgressElement>('workP').value = 0; $('workS').textContent = 'Préparation';
  $('workX').onclick = () => stop.abort(); dlg.oncancel = e => { e.preventDefault(); stop.abort(); }; dlg.showModal();
  navigator.wakeLock?.request('screen').then(l => { lock = l; }).catch(() => {});
  try { return await f(stop.signal, (v, s) => { $<HTMLProgressElement>('workP').value = v; $('workS').textContent = s; }); }
  catch (e) { if (!(e instanceof Cancelled)) fail(e); return; }
  finally { busy = false; dlg.close(); void lock?.release(); void nextIncoming(); }
}

async function capture(video: Blob, mode: Mode, label = name(), old?: string) {
  const began = performance.now(), c = $<HTMLCanvasElement>('workC'), g = c.getContext('2d')!;
  let stopped: AbortSignal | undefined;
  const k = await work('Capture en cours', (signal, show) => (stopped = signal, analyzeVideo(video, mode, quality(), label, p => {
    c.hidden = false; if (c.width !== p.canvas.width || c.height !== p.canvas.height) { c.width = p.canvas.width; c.height = p.canvas.height; }
    g.drawImage(p.canvas, 0, 0); g.fillStyle = '#fff'; const r = Math.max(1.5, c.width / 360); for (const q of p.points) { g.beginPath(); g.arc(q.x * c.width, q.y * c.height, r, 0, 7); g.fill(); }
    const left = (performance.now() - began) / p.done * (p.total - p.done) / 1000;
    show(p.done / p.total, `${Math.round(p.done / p.total * 100)} %` + (p.done > 20 ? `, encore ${left > 90 ? Math.round(left / 60) + ' min' : Math.ceil(left) + ' s'} environ` : ''));
  }, signal)));
  if (k) return addTake(k, video, old);
  if (video instanceof File) return; // an imported video is still where it was
  // a filmed video would be lost here: offer another go before letting it disappear
  if (await choose(stopped?.aborted ? 'Capture annulée' : 'La capture n’a pas abouti', 'Tu peux réessayer avec d’autres réglages. Sinon, cette vidéo ne sera pas gardée.', 'Réessayer')) { const m = await askMode(mode); if (m) await capture(video, m, label, old); }
}

async function shoot() {
  playing = false; syncPlay();
  const r = await film({ mode: lastMode, facing }); if (!r) return;
  setMode(r.mode); facing = r.facing;
  if (pc) {
    const to = pc; let sent = false;
    await work('Envoi au PC', async (signal, show) => { await sendVideo(to, r.video, r.mode, 'Téléphone', f => show(f, `${Math.round(f * 100)} %`), signal); sent = true; });
    if (sent) { toast('Envoyée. La capture s’affiche sur ton PC, la vidéo est effacée du téléphone.'); return; }
    const here = await choose('La vidéo n’est pas partie', 'Faire la capture sur ce téléphone ?', 'Capturer ici'); if (!here) return;
  }
  await capture(r.video, r.mode);
}
$('film').onclick = () => void shoot().catch(fail);
$('import').onclick = () => $('file').click();
$<HTMLInputElement>('file').onchange = async e => { const i = e.target as HTMLInputElement, f = i.files?.[0]; i.value = ''; if (f) await openFile(f).catch(fail); };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && !busy) void openFile(f).catch(fail); });

async function openFile(f: File) {
  if (f.name.endsWith('.mime')) {
    const s = await unpack(f); s.takes.forEach(k => { k.mode = parseMode(k.mode); }); const own = s.project; if (own.name === 'Projet') own.name = takeName(f.name);
    if (takes.size && await choose(`Ouvrir ${own.name} ?`, 'Ajoute ses prises au projet ouvert pour les combiner, ou ouvre-le à part. Ton projet actuel reste dans « Mes projets ».', 'Ajouter ses prises ici', 'Ouvrir à part')) {
      for (const k of s.takes) takes.set(takes.has(k.id) ? (k.id = newId()) : k.id, k); changed(); toast('Prises ajoutées. Touche Corps, Doigts ou Visage pour t’en servir.'); return;
    }
    await saveNow(); if ((await listLocal()).some(c => c.id === own.id)) own.id = newId(); // the copy already here stays as it is
    await show(s); stored = true; await saveNow(); toast(`${own.name} est ouvert.`); return;
  }
  const mode = await askMode(); if (mode) await capture(f, mode, takeName(f.name));
}
const takeName = (s: string) => s.replace(/\.[^.]+$/, '').slice(0, 40) || name();
function askMode(start: Mode = lastMode): Promise<Mode | null> {
  const dlg = $<HTMLDialogElement>('ask'); let m = start;
  partPicker($('askModes'), $('askHelp'), m, v => { m = v; });
  return new Promise(ok => { $('askGo').onclick = () => { setMode(m); dlg.close('go'); }; $('askNo').onclick = () => dlg.close(''); dlg.returnValue = ''; dlg.onclose = () => ok(dlg.returnValue === 'go' ? m : null); dlg.showModal(); });
}
// ---------- phone <-> PC ----------
const queue: { id: string; mode: Mode; name: string }[] = [];
const free = () => !busy && !document.querySelector('dialog[open]:not(#qr)');
let receiving = false;
async function nextIncoming() {
  if (receiving || !free()) return; const v = queue.shift(); if (!v) return;
  receiving = true; $<HTMLDialogElement>('qr').close();
  try {
    const r = await fetch('app://mime/incoming/' + v.id); if (!r.ok) throw new Error('La vidéo du téléphone n’est pas arrivée entière. Renvoie-la.');
    const video = await r.blob(); while (!free()) await new Promise(ok => setTimeout(ok, 300));
    await capture(video, parseMode(v.mode));
  } catch (e) { fail(e); } finally { receiving = false; }
  void nextIncoming();
}
setInterval(() => void nextIncoming(), 1000); // picks up a video that arrived while a dialog was open
const linkBtn = $('linkBtn'), linkText = $('linkText');
if (desktop) {
  document.body.classList.add('desk'); linkBtn.hidden = false;
  desktop.onIncoming(v => { queue.push(v); void nextIncoming(); });
  desktop.onPhone(() => { linkText.textContent = 'Téléphone relié'; linkBtn.classList.add('linked'); if ($<HTMLDialogElement>('qr').open) { $<HTMLDialogElement>('qr').close(); toast('Téléphone relié. Filme avec Mime sur ton téléphone.'); } });
} else { linkBtn.hidden = false; linkText.textContent = 'Relier au PC'; void reconnect().then(setPc); }
function setPc(p: Pc | null) { pc = p; linkText.textContent = p ? 'PC relié' : 'Relier au PC'; linkBtn.classList.toggle('linked', !!p); }
linkBtn.onclick = async () => {
  const dlg = $<HTMLDialogElement>('qr'); $('qrPc').hidden = !desktop; $('qrPhone').hidden = !!desktop; $('qrX').onclick = () => dlg.close();
  if (desktop) {
    const { urls } = await desktop.link(); if (!urls.length) { toast('Ce PC n’est relié à aucun réseau. Connecte-le au même Wi-Fi que le téléphone.', true); return; }
    await QRCode.toCanvas($<HTMLCanvasElement>('qrC'), urls[0], { width: 560, margin: 2, color: { dark: '#1b1f45', light: '#ffffff' } }); dlg.showModal(); return;
  }
  if (pc && await choose('PC relié', 'Les vidéos que tu filmes partent sur ton PC.', 'Couper la liaison')) { forget(); setPc(null); return; }
  if (pc) return;
  const v = $<HTMLVideoElement>('qrV'), stop = new AbortController(); let s: MediaStream | undefined;
  dlg.onclose = () => stop.abort(); dlg.showModal();
  try { s = await openCamera(v, 'environment'); const text = await scan(v, stop.signal); setPc(await connect(text)); dlg.close(); toast('PC relié. Ce que tu filmes part directement sur ton PC.'); }
  catch (e) { dlg.close(); fail(e); } finally { s?.getTracks().forEach(x => x.stop()); v.srcObject = null; dlg.onclose = null; }
};

// ---------- panels ----------
type Tab = 'takes' | 'retouch' | 'export';
function tab(x: Tab) { for (const b of document.querySelectorAll<HTMLElement>('[role=tab]')) { const on = b.dataset.tab === x; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $(b.dataset.tab!).hidden = !on; } document.querySelector('main')!.dataset.tab = x; }
document.querySelectorAll<HTMLElement>('[role=tab]').forEach((b, i, all) => { b.onclick = () => { tab(b.dataset.tab as Tab); if (b.dataset.tab === 'retouch' && !['mannequin', 'robot'].includes(stage.avatarId)) stage.view('face'); }; b.onkeydown = e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = all[(i + d + all.length) % all.length]; n.click(); n.focus(); } }; });

function slider(label: string, min: number, max: number, value: number, on: (v: number) => void, end: () => void, show = (v: number) => String(Math.round(v * 100))) {
  const out = el('span', {}, show(value)); let live = false;
  return el('label', { className: 'slide' }, label, out, el('input', { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(value), oninput: (e: Event) => { if (!live) { live = true; remember(); } const v = Number((e.target as HTMLInputElement).value); out.textContent = show(v); on(v); }, onchange: () => { live = false; end(); } }));
}

function drawTakes() {
  const box = $('takeList'), open = new Set([...box.querySelectorAll('details[open]')].map(d => (d as HTMLElement).dataset.k));
  if (!takes.size) { box.replaceChildren(el('p', { className: 'note' }, 'Tes prises arriveront ici. Tu peux en mélanger plusieurs : par exemple un coup de pied filmé de loin pour le corps, puis ton visage filmé de près.')); return; }
  const seg = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'La prochaine prise' }); radios(seg, [{ id: 'r', name: 'Remplace' }, { id: 'a', name: 'Va à la suite' }], () => append ? 'a' : 'r', v => { append = v === 'a'; });
  const list = [...takes.values()].reverse().map(k => {
    const has = (l: Lane) => l === 'body' ? k.body.ok.includes(1) : l === 'face' ? k.bs.ok.includes(1) : k.hands.some(h => h.ok.includes(1)), used = (l: Lane) => project.lanes[l].some(x => x.take === k.id);
    const chips = LANES.filter(l => has(l[0])).map(([l, n, c]) => { const on = used(l); return el('button', { className: 'chip', style: `--k:${c}`, 'aria-pressed': on, onclick: () => edit(() => { if (on) project.lanes[l] = project.lanes[l].filter(x => x.take !== k.id); else { base = dur(); useTake(k, [l]); } }) }, n); });
    if (used('face')) for (const [id, n] of [['e', 'Yeux'], ['t', 'Langue']]) if (id === 'e' || (wants(k.mode, 't') && k.bs.k > BI.tongueOut)) { const off = !!k.hide?.includes(id); chips.push(el('button', { className: 'chip', style: `--k:${COLORS.face}`, 'aria-pressed': !off, onclick: () => edit(() => { k.hide = off ? k.hide!.replace(id, '') : (k.hide ?? '') + id; }) }, n)); }
    const det = el('details', { className: 'more' }, el('summary', {}, 'Plus'),
      slider('Lissage', 0, 3, k.smooth, v => { k.smooth = v; composer.refresh(); dirty = true; }, () => changed(), v => v < 0.05 ? 'aucun' : v.toFixed(1).replace('.', ',')),
      el('div', { className: 'row start' },
        ...(videos.has(k.id) ? [el('button', { onclick: async () => { const m = await askMode(k.mode); if (m) await capture(videos.get(k.id)!, m, name(), k.id); } }, 'Recapturer autrement'),
          el('button', { onclick: () => { const v = videos.get(k.id)!; void saveFile(`${k.name}.${v.type.includes('webm') ? 'webm' : 'mp4'}`, v).catch(fail); } }, 'Enregistrer la vidéo'),
          el('button', { onclick: () => { videos.delete(k.id); void dropVideo(k.id); syncBack(); drawTakes(); toast('Vidéo effacée. La capture reste.'); } }, 'Effacer la vidéo')] : []),
        el('button', { onclick: async () => { if (await choose(`Supprimer ${k.name} ?`, 'La prise et ses morceaux dans le montage disparaissent.', 'Supprimer')) { takes.delete(k.id); videos.delete(k.id); void dropVideo(k.id); undo.length = 0; for (const [l] of LANES) project.lanes[l] = project.lanes[l].filter(c => c.take !== k.id); changed(); } } }, 'Supprimer la prise')));
    det.dataset.k = k.id; det.open = open.has(k.id);
    return el('article', { className: 'take' }, el('header', {}, el('h3', {}, k.name), el('span', {}, secs(k.n / k.fps))), el('div', { className: 'chips' }, ...chips), det);
  });
  box.replaceChildren(el('h2', {}, 'La prochaine prise'), seg, el('h2', {}, takes.size > 1 ? 'Mes prises' : 'Ma prise'), el('p', { className: 'note' }, 'Allume ou éteins ce que le personnage reprend de chaque prise.'), ...list);
}

/** The retouch being edited: the picked one, else the one that covers the whole animation. */
const whole = (r: Retouch) => r.start <= 0 && r.end >= dur() - 0.05;
const current = (): Retouch | undefined => project.retouches.find(r => picked?.lane === 'retouch' && r.id === picked.id) ?? project.retouches.find(whole);
function setRetouch(v: Partial<RetouchValues>) { let r = current(); if (!r) { r = { id: newId(), start: 0, end: Math.max(dur(), 0.2), v: { ...NO_RETOUCH } }; project.retouches.push(r); } Object.assign(r.v, v); dirty = true; }
const MOUTH = { mouthX: 0, mouthOpen: 0, smile: 0, pucker: 0, tongue: 0 };
const MOUTHS: [string, Partial<RetouchValues>][] = [['Captée', { mouthHold: 0 }], ['Fermée', { mouthHold: 1 }], ['Sourire', { mouthHold: 1, smile: 0.8 }], ['Ouverte', { mouthHold: 1, mouthOpen: 0.7 }], ['En « O »', { mouthHold: 1, mouthOpen: 0.35, pucker: 0.9 }], ['Triste', { mouthHold: 1, smile: -0.8 }], ['Langue tirée', { mouthHold: 1, mouthOpen: 0.4, tongue: 1 }]];
function pad(label: string, kx: keyof RetouchValues, ky: keyof RetouchValues, downOnly: boolean) {
  const r = { ...NO_RETOUCH, ...current()?.v }, dot = el('i'), hint = 'Glisse le point, ou utilise les flèches du clavier.';
  const p = el('div', { className: 'pad', tabIndex: 0, role: 'group', 'aria-label': `${label}. ${hint}`, title: hint }, dot);
  const place = (x: number, y: number) => { dot.style.left = 50 + x * 40 + '%'; dot.style.top = (downOnly ? 10 + y * 80 : 50 - y * 40) + '%'; };
  const set = (x: number, y: number) => { x = Math.max(-1, Math.min(1, x)); y = Math.max(downOnly ? 0 : -1, Math.min(1, y)); setRetouch({ [kx]: x, [ky]: y }); place(x, y); };
  place(r[kx], r[ky]);
  p.onpointerdown = e => { e.preventDefault(); p.focus(); p.setPointerCapture(e.pointerId); remember(); const b = p.getBoundingClientRect(), at = (m: PointerEvent) => { const x = (m.clientX - b.left) / b.width, y = (m.clientY - b.top) / b.height; set((x - 0.5) / 0.4, downOnly ? (y - 0.1) / 0.8 : (0.5 - y) / 0.4); }; at(e); p.onpointermove = at; p.onpointerup = p.onpointercancel = () => { p.onpointermove = p.onpointerup = p.onpointercancel = null; changed(); }; };
  p.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); const v = { ...NO_RETOUCH, ...current()?.v }; remember(); set(v[kx] + d[0] * 0.1, v[ky] + d[1] * (downOnly ? -0.1 : 0.1)); save(); $<HTMLButtonElement>('undo').disabled = false; };
  return el('figure', {}, p);
}
function drawRetouch() {
  const box = $('retouch'), r = current(), v = { ...NO_RETOUCH, ...r?.v };
  if (!dur()) { box.replaceChildren(el('p', { className: 'note' }, 'Filme ou importe d’abord une prise. Tu pourras ensuite changer la bouche, le regard ou l’expression, sans refaire la capture.')); return; }
  const s = (label: string, k: keyof RetouchValues, min = -1) => slider(label, min, 1, v[k], x => setRetouch({ [k]: x }), changed, x => (x > 0 && min < 0 ? '+' : '') + Math.round(x * 100));
  const go = (id: string | null) => { picked = id ? { lane: 'retouch', id } : null; const x = project.retouches.find(q => q.id === id); if (x && (t < x.start || t > x.end)) { t = (x.start + x.end) / 2; dirty = true; } render(); };
  const parts = project.retouches.filter(x => !whole(x)).sort((a, b) => a.start - b.start), same = (p: Partial<RetouchValues>) => Object.entries({ ...MOUTH, ...p }).every(([k, x]) => Math.abs(v[k as keyof RetouchValues] - x) < 0.01);
  const all = !r || whole(r);
  box.replaceChildren(
    ...(['mannequin', 'robot', 'points'].includes(stage.avatarId) ? [el('p', { className: 'note' }, 'Ce personnage n’a pas de visage animé. ', el('button', { onclick: () => pickAvatar('human') }, 'Passer à l’humaine'))] : []),
    el('h2', {}, 'Quel moment ?'),
    el('div', { className: 'pick', role: 'group', 'aria-label': 'Quel moment ?' },
      el('button', { 'aria-pressed': all, onclick: () => go(null) }, 'Toute l’animation'),
      ...parts.map(x => el('button', { 'aria-pressed': x === r, onclick: () => go(x.id) }, `${secs(x.start).slice(0, -2)} à ${secs(x.end)}`)),
      el('button', { onclick: () => edit(() => { const n: Retouch = { id: newId(), start: Math.max(0, t - 0.25), end: Math.min(dur(), t + 1), v: { ...NO_RETOUCH } }; // a bit before: it fades in, and what is on screen must already show the change
        project.retouches.push(n); picked = { lane: 'retouch', id: n.id }; playing = false; syncPlay(); }) }, '+ Un moment ici')),
    ...(all ? [] : [el('div', { className: 'pick' },
      el('button', { onclick: () => edit(() => { r!.start = Math.min(t, r!.end - 0.2); }) }, 'Commencer ici'), el('button', { onclick: () => edit(() => { r!.end = Math.max(t, r!.start + 0.2); }) }, 'Finir ici'))]),
    el('div', { className: 'block' }, el('h2', {}, 'Bouche'),
      el('div', { className: 'pick', role: 'group', 'aria-label': 'Bouche' }, ...MOUTHS.map(([n, p]) => el('button', { 'aria-pressed': same(p), onclick: () => edit(() => setRetouch({ ...MOUTH, ...p })) }, n))),
      s('Ouverture', 'mouthOpen', 0), s('Sourire', 'smile'), s('Lèvres en avant', 'pucker', 0), s('Langue', 'tongue', 0), s('Oublier la bouche captée', 'mouthHold', 0)),
    el('div', { className: 'block' }, el('h2', {}, 'Yeux'), el('div', { className: 'pads' }, pad('Regard', 'eyeX', 'eyeY', false), el('p', { className: 'note' }, 'Glisse le point là où le personnage doit regarder.')), s('Paupières', 'lids'), s('Sourcils', 'brows')),
    el('div', { className: 'block' }, el('h2', {}, 'Tête'), s('Tourner', 'headYaw'), s('Lever', 'headPitch')),
    el('div', { className: 'block' }, el('h2', {}, 'Avec une IA'), el('p', { className: 'note' }, 'Donne le visage à une IA sous forme de texte, et colle sa réponse. Aucune image de toi ne part.'), el('button', { onclick: openAi }, 'Modifier avec une IA')),
    ...(r ? [el('div', { className: 'row' }, el('button', { onclick: () => edit(() => { project.retouches = project.retouches.filter(x => x !== r); picked = null; }) }, all ? 'Remettre le visage capté' : 'Retirer ce moment'))] : []));
}
function openAi() {
  const d = $<HTMLDialogElement>('ai'), box = $<HTMLTextAreaElement>('aiText'); box.value = ''; $('aiErr').textContent = '';
  $('aiX').onclick = () => d.close();
  $('aiCopy').onclick = async () => { const text = faceToText(composer, dur()); try { await navigator.clipboard.writeText(text); toast('Copié. Colle-le dans ton IA et ajoute ta demande à la fin.'); } catch { box.value = text; box.select(); toast('Copie ce texte, puis remplace-le par la réponse de l’IA.'); } };
  $('aiGo').onclick = () => { try { const list = textToFace(box.value, dur()); edit(() => { project.retouches = list; picked = null; }); d.close(); toast(list.length ? `${list.length > 1 ? list.length + ' retouches appliquées' : 'Une retouche appliquée'}. Annuler revient en arrière.` : 'Retouches retirées.'); } catch (e) { $('aiErr').textContent = (e as Error).message; } };
  d.showModal();
}

function drawExport() {
  const box = $('export'); if (!dur()) { box.replaceChildren(el('p', { className: 'note' }, 'Filme ou importe une prise, puis reviens ici pour l’enregistrer ou l’ouvrir dans Blender.'), openProject()); return; }
  const a = AVATARS.find(x => x.id === stage.avatarId), go = (label: string, small: string, f: () => Promise<void>) => el('button', { className: 'out', onclick: () => void f().catch(fail) }, label, el('small', {}, small));
  const file = (ext: string) => `${fileName()}.${ext}`;
  const glb = (title: string, f: (tick: (v: number) => void) => Promise<Blob>, n: string) => async () => { const b = await work(title, (_, show) => f(v => show(v, `${Math.round(v * 100)} %`))); if (b) { await saveFile(n, b); if (!native) toast('Dans Blender : Fichier, Importer, glTF 2.0.'); } };
  const model = (x: (v: number) => void) => stage.avatarId === 'points' ? pointsGLB(composer, dur(), 30, x) : characterGLB(stage.avatarId, composer, dur(), 30, x), who = stage.avatarId === 'points' ? 'les points' : a?.name;
  const first = desktop ? go('Fichier Blender (.blend)', `Avec ${who}. Squelette, doigts et expressions restent modifiables`, () => saveBlend(model, file('blend'))) : go('Pour Blender (.glb)', `Avec ${who}. Blender l’ouvre avec Fichier, Importer, glTF 2.0`, glb('Export pour Blender', model, file('glb')));
  first.classList.add('main');
  box.replaceChildren(first,
    ...(desktop ? [go('Modèle 3D (.glb)', 'Pour Blender, Unity, Unreal ou Godot', glb('Export du modèle', model, file('glb')))] : []),
    ...(stage.avatarId !== 'points' ? [go('Points seuls (.glb)', 'Un objet nommé par point capté', glb('Export des points', x => pointsGLB(composer, dur(), 30, x), file('points.glb')))] : []),
    go('Vidéo du personnage', 'La vue 3D telle que tu la vois', recordView),
    go('Données (.csv)', 'La position de chaque point, image par image', async () => { const b = await work('Export des données', () => csv(composer, dur(), 30)); if (b) await saveFile(file('csv'), b); }),
    go('Projet Mime (.mime)', 'Pour continuer sur un autre appareil', saveProject),
    el('p', { className: 'note', style: 'margin-top:16px' }, desktop ? 'Le fichier .blend est fabriqué par le Blender installé sur ce PC.' : 'Pour un fichier .blend, utilise Mime sur un PC où Blender est installé.'),
    el('p', { className: 'note' }, 'Personnages : ' + AVATARS.filter(x => x.credit).map(x => `${x.name} (${x.credit})`).join(' ; ') + '. Capture : MediaPipe, Google. Inspiré de FreeMoCap.'));
}
const fileName = () => project.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Mime';
const saveProject = async () => saveFile(`${fileName()}.mime`, await pack({ project, takes: [...takes.values()] }));
async function saveBlend(model: (x: (v: number) => void) => Promise<Blob>, name: string) {
  const r = await work('Fichier Blender', async (_, show) => { const g = await (await model(v => show(v * 0.6, `${Math.round(v * 60)} %`))).arrayBuffer(); show(0.7, 'Blender prépare le fichier'); return desktop!.blend(g, name); });
  if (r?.state === 'saved') toast(`Enregistré : ${r.path}`);
  if (r?.state === 'failed') throw new Error('Blender n’a pas réussi à écrire le fichier. Utilise « Modèle 3D (.glb) » et importe-le dans Blender.');
  if (r?.state === 'missing' && await choose('Où est Blender ?', 'Mime ne l’a pas trouvé sur ce PC. Montre-lui le fichier blender.exe. Si Blender n’est pas installé, prends plutôt « Modèle 3D (.glb) ».', 'Choisir blender.exe') && await desktop!.pickBlender()) await saveBlend(model, name);
}
const openProject = () => el('button', { className: 'out', onclick: () => $('file').click() }, 'Ouvrir un fichier Mime', el('small', {}, 'Un projet .mime enregistré plus tôt'));
async function recordView() {
  const c = $<HTMLCanvasElement>('c3d'), type = ['video/mp4;codecs=avc1.640028', 'video/webm;codecs=vp9', 'video/webm'].find(x => MediaRecorder.isTypeSupported(x))!, parts: Blob[] = [];
  if (flat) toggleFlat();
  const b = await work('Vidéo en cours', async (signal, show) => {
    const s = c.captureStream(30), r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 12e6 }), D = dur(); r.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    const over = new Promise(ok => { r.onstop = ok; }); t = 0; dirty = true; await new Promise(requestAnimationFrame); r.start(500); playing = true; loop = false; clock = performance.now();
    while (playing && !signal.aborted) { show(t / D, secs(t)); await new Promise(ok => setTimeout(ok, 100)); }
    playing = false; loop = true; r.stop(); await over; s.getTracks().forEach(x => x.stop()); if (signal.aborted) throw new Cancelled(); return new Blob(parts, { type });
  });
  if (b) await saveFile(`${fileName()}.${type.includes('mp4') ? 'mp4' : 'webm'}`, b);
}

// ---------- view ----------
async function pickAvatar(id: string) {
  project.avatar = id; whoSync();
  try { await stage.setAvatar(id); } catch (e) { console.warn(e); toast('Ce personnage n’a pas pu être chargé.', true); }
  dirty = true; drawRetouch(); drawExport(); save();
}
const whoSync = radios($('who'), AVATARS, () => project.avatar || 'human', v => void pickAvatar(v));
$('vBody').onclick = () => { if (flat) toggleFlat(); stage.view('body'); };
$('vFace').onclick = () => { if (flat) toggleFlat(); stage.view('face'); };
function toggleFlat() { flat = !flat; $('dim').setAttribute('aria-pressed', String(flat)); $('c3d').hidden = flat; $('c2d').hidden = !flat; $('who').hidden = flat; syncBack(); dirty = true; }
$('dim').onclick = toggleFlat;

const back = $<HTMLVideoElement>('back'); let backTake = '';
function syncBack() {
  const h = composer.hits('body', t)[0] ?? composer.hits('face', t)[0], v = flat && h ? videos.get(h.clip.take) : undefined;
  if (!v) { if (backTake) { URL.revokeObjectURL(back.src); back.removeAttribute('src'); backTake = ''; } back.hidden = true; return; }
  if (backTake !== h.clip.take) { if (backTake) URL.revokeObjectURL(back.src); back.src = URL.createObjectURL(v); backTake = h.clip.take; }
  back.hidden = false; const want = h.f / h.take.fps;
  if (Math.abs(back.currentTime - want) > (playing ? 0.15 : 0.02)) back.currentTime = want;
  if (playing && back.paused) void back.play().catch(() => {}); else if (!playing && !back.paused) back.pause();
}
/** 2D view: the points as they were in the image, each lane from its own take. */
function draw2D() {
  const c = $<HTMLCanvasElement>('c2d'), W = c.width = c.clientWidth * devicePixelRatio, H = c.height = c.clientHeight * devicePixelRatio, g = c.getContext('2d')!;
  const draw = (lane: Lane, f: (k: Take, i: number, X: (v: number) => number, Y: (v: number) => number) => void) => { const h = composer.hits(lane, t).at(-1); if (!h || h.w < 0.5) return; const s = Math.min(W / h.take.aspect, H), w = s * h.take.aspect; f(h.take, Math.round(h.f), x => (W - w) / 2 + x * w, y => (H - s) / 2 + y * s); };
  const r = Math.max(2, Math.min(W, H) / 170), dot = (x: number, y: number, q: number) => { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); };
  const skel = (d: Float32Array, o: number, links: number[][], pts: number[], color: string, q: number, X: (v: number) => number, Y: (v: number) => number, ok = (_: number) => true) => {
    g.strokeStyle = '#dfe3ff'; g.lineWidth = q * 0.8; for (const [a, b] of links) if (ok(a) && ok(b)) { g.beginPath(); g.moveTo(X(d[o + a * 2]), Y(d[o + a * 2 + 1])); g.lineTo(X(d[o + b * 2]), Y(d[o + b * 2 + 1])); g.stroke(); }
    g.fillStyle = color; for (const p of pts) if (ok(p)) dot(X(d[o + p * 2]), Y(d[o + p * 2 + 1]), q);
  };
  draw('body', (k, i, X, Y) => { if (k.body2.ok[i]) skel(k.body2.d, i * 66, BODY_LINKS, BODY_POINTS, COLORS.body, r * 1.4, X, Y, p => k.vis.d[i * 33 + p] > 0.4); });
  draw('hands', (k, i, X, Y) => { for (const s of [0, 1]) if (k.hands2[s].ok[i]) skel(k.hands2[s].d, i * 42, HAND_LINKS, HAND_LINKS.map(l => l[1]), COLORS.hands, r * 0.7, X, Y); });
  draw('face', (k, i, X, Y) => { if (!k.facePts.ok[i]) return; g.fillStyle = COLORS.face; for (let p = 0; p < 478; p++) dot(X(k.facePts.d[(i * 478 + p) * 3]), Y(k.facePts.d[(i * 478 + p) * 3 + 1]), r * 0.35); });
}

// ---------- playback ----------
let clock = performance.now(), loop = true;
const PLAY = 'M7 4l13 8-13 8z', PAUSE = 'M6 4h4v16H6zM14 4h4v16h-4z';
function syncPlay() { $('play').setAttribute('aria-label', playing ? 'Pause' : 'Lire'); $('play').querySelector('path')!.setAttribute('d', playing ? PAUSE : PLAY); if (!playing) back.pause(); }
$('play').onclick = () => { if (!dur()) { toast('Rien à lire pour l’instant. Filme-toi ou importe une vidéo.'); return; } playing = !playing; if (playing && t >= dur() - 0.02) t = 0; clock = performance.now(); syncPlay(); };
$<HTMLInputElement>('seek').oninput = e => { t = Number((e.target as HTMLInputElement).value) * dur(); playing = false; dirty = true; syncPlay(); };
addEventListener('keydown', e => {
  const a = document.activeElement as HTMLElement; if (document.querySelector('dialog[open]')) return;
  if (e.key === ' ' && (a === document.body || a.tagName === 'CANVAS')) { e.preventDefault(); $('play').click(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && picked && a.tagName !== 'INPUT') { e.preventDefault(); $('del').click(); }
  if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('undo').click(); }
});
$('del').onclick = () => { if (!picked) return; const { lane, id } = picked; edit(() => { if (lane === 'retouch') project.retouches = project.retouches.filter(r => r.id !== id); else project.lanes[lane] = project.lanes[lane].filter(c => c.id !== id); picked = null; }); };

const host = { project: () => project, takes, dur, picked: () => picked, pick: (p: Pick) => { picked = p; drawTimeline(host); drawRetouch(); $('del').hidden = !picked || !settings.montage; if (p?.lane === 'retouch') tab('retouch'); }, seek: (x: number) => { t = x; dirty = true; }, edit: (k: 'start' | 'live' | 'end') => { if (k === 'start') remember(); else if (k === 'live') { composer.refresh(); dirty = true; } else changed(); } };
function render() {
  $('projName').textContent = project.name; $<HTMLButtonElement>('saveBtn').disabled = !takes.size; $('lanes').hidden = !settings.montage; $('mount').setAttribute('aria-expanded', String(settings.montage)); $<HTMLButtonElement>('undo').disabled = !undo.length; $('del').hidden = !picked || !settings.montage; $<HTMLInputElement>('seek').disabled = !dur();
  drawTimeline(host); drawTakes(); drawRetouch(); drawExport();
}
let prev = performance.now(), pose: Pose;
function tickFrame(now: number) {
  requestAnimationFrame(tickFrame);
  const D = dur(), dt = (now - prev) / 1000; prev = now;
  if (playing) { t += Math.min(0.25, (now - clock) / 1000); clock = now; if (t >= D) { if (loop && D) t = 0; else { t = D; playing = false; syncPlay(); } } dirty = true; }
  if (dirty || (stage.avatarId === 'anime' && !flat)) {
    pose = composer.at(t); if (flat) { draw2D(); syncBack(); } else stage.show(pose, dt);
    if (dirty) { $('clock').textContent = `${secs(t)} / ${secs(D)}`.replace(' s /', ' /'); $<HTMLInputElement>('seek').value = String(D ? t / D : 0); document.querySelectorAll<HTMLElement>('.head').forEach(h => { h.style.left = (D ? t / D * 100 : 0) + '%'; }); }
    dirty = false;
  }
  if (!flat && !document.querySelector('#cam[open]')) stage.draw();
}
addEventListener('resize', () => { dirty = true; });

if (native) void import('@capacitor/app').then(({ App }) => App.addListener('backButton', () => { // Android back: close what's open, else leave
  const d = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
  if (!d) void App.minimizeApp(); else if (d.id === 'cam') $('camClose').click(); else if (d.id === 'work') $('workX').click(); else d.close('');
}));

// ---------- projects ----------
/** Puts a project on screen, whatever was open. */
async function show(s: { project: Project; takes: Take[] }) {
  playing = false; syncPlay(); takes.clear(); videos.clear(); undo.length = 0; picked = null; t = 0; append = false;
  for (const k of s.takes) { k.mode = parseMode(k.mode); takes.set(k.id, k); } project = s.project; project.avatar ||= 'human'; lastDur = dur();
  composer = new Composer(project, takes); syncBack(); render(); await pickAvatar(project.avatar); stage.show(composer.at(0), 0); stage.view('body');
  for (const k of s.takes) { const v = await keptVideo(k.id).catch(() => undefined); if (v && takes.has(k.id)) videos.set(k.id, v); }
  if (videos.size) drawTakes();
}
async function freshName() { const used = new Set((await listLocal().catch(() => [])).map(c => c.name)); let i = 1; while (used.has('Projet ' + i)) i++; return 'Projet ' + i; }
async function newProject() {
  if (!takes.size) { toast('Ce projet est déjà vide : filme-toi ou importe une vidéo.'); return; }
  const old = project.name, avatar = project.avatar; await saveNow(); stored = false; await show({ project: { ...emptyProject(await freshName()), avatar }, takes: [] }); tab('takes'); toast(`Nouveau projet. « ${old} » reste dans « Mes projets ».`);
}
$('newBtn').onclick = () => void newProject().catch(fail);
$('saveBtn').onclick = () => void saveNow().catch(() => {}).then(saveProject).catch(fail);
for (const [b, n] of [['newBtn', 'Nouveau projet'], ['saveBtn', 'Enregistrer le projet dans un fichier'], ['undo', 'Annuler'], ['setBtn', 'Réglages']]) { $(b).title = n; $(b).setAttribute('aria-label', n); }
async function drawProjects() {
  const cards = await listLocal(), day = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' });
  $('projList').replaceChildren(...cards.map(c => el('div', { className: 'proj' },
    el('button', { className: 'out', 'aria-current': c.id === project.id, onclick: async () => { try { if (c.id !== project.id) { const s = await openLocal(c.id); if (!s) throw new Error('Ce projet n’est plus sur l’appareil.'); await saveNow(); stored = true; setLast(c.id); await show(s); } $<HTMLDialogElement>('projects').close(); } catch (e) { fail(e); } } }, c.name + (c.id === project.id ? ' (ouvert)' : ''), el('small', {}, `${c.takes > 1 ? c.takes + ' prises' : c.takes ? '1 prise' : 'vide'}, ${day.format(c.date)}`)),
    ...(c.id === project.id ? [] : [el('button', { 'aria-label': `Supprimer ${c.name}`, onclick: async () => { if (await choose(`Supprimer ${c.name} ?`, 'Le projet et toutes ses prises disparaissent de cet appareil.', 'Supprimer')) { await removeLocal(c.id).catch(fail); await drawProjects(); } } }, 'Supprimer')]))));
}
$('projBtn').onclick = async () => { try { await saveNow(); await drawProjects(); $<HTMLInputElement>('projEdit').value = project.name; $<HTMLDialogElement>('projects').showModal(); } catch (e) { fail(e); } };
$<HTMLInputElement>('projEdit').onchange = e => { project.name = (e.target as HTMLInputElement).value.trim() || project.name; $('projName').textContent = project.name; stored = true; void saveNow().then(drawProjects).catch(fail); };
$('projX').onclick = () => $<HTMLDialogElement>('projects').close();
$('projFile').onclick = () => { $<HTMLDialogElement>('projects').close(); $('file').click(); };
$('mount').onclick = () => { set('montage', !settings.montage); dirty = true; render(); };

// ---------- settings ----------
const retheme = theme(dark => { stage.backdrop(dark ? '#0f1126' : '#2a2f5b'); desktop?.theme(dark); if (native) void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {}); dirty = true; });
radios($('theme'), [{ id: 'auto', name: 'Auto' }, { id: 'light', name: 'Clair' }, { id: 'dark', name: 'Sombre' }], () => settings.theme, v => { set('theme', v); retheme(); });
$<HTMLSelectElement>('quality').value = settings.quality; $('quality').onchange = () => set('quality', quality());
const keep = $<HTMLInputElement>('keep'), auto = $<HTMLInputElement>('auto'); keep.checked = settings.keep; auto.checked = settings.updates;
keep.onchange = async () => {
  if (!keep.checked) { keep.checked = !await choose('Effacer les vidéos gardées ?', 'Toutes les vidéos gardées par Mime sur cet appareil sont supprimées. Les captures restent.', 'Effacer'); if (keep.checked) return; videos.clear(); await dropVideos().catch(fail); syncBack(); drawTakes(); }
  set('keep', keep.checked);
};
auto.onchange = () => set('updates', auto.checked);
$('ver').textContent = `Version ${VERSION}. Mime demande seulement à GitHub le numéro de la dernière version.`;
$('setBtn').onclick = () => $<HTMLDialogElement>('settings').showModal(); $('setX').onclick = () => $<HTMLDialogElement>('settings').close();
async function offer(u: Found) {
  if (await choose(`Mime ${u.version} est prête`, desktop ? 'Mime redémarre pour l’installer. Ton projet est déjà enregistré.' : 'Le téléchargement s’ouvre dans ton navigateur. Android te demandera ensuite de confirmer l’installation. Tes projets restent.', desktop ? 'Redémarrer' : 'Télécharger')) { await saveNow().catch(() => {}); u.go(); }
}
$('upd').onclick = async () => { const b = $<HTMLButtonElement>('upd'); b.disabled = true; try { const u = await lookForUpdate(); if (u) await offer(u); else toast('Tu as déjà la dernière version.'); } catch { toast('Impossible de vérifier. Regarde ta connexion Internet et réessaie.', true); } finally { b.disabled = false; } };

partPicker($('parts'), $('partsHelp'), lastMode, m => { lastMode = m; }); // the same choice shows in the camera
function setMode(m: Mode) { lastMode = m; partPicker($('parts'), $('partsHelp'), m, x => { lastMode = x; }); }

void (async () => {
  const s = await loadLast().catch(e => { console.warn(e); return undefined; }); stored = !!s; requestAnimationFrame(tickFrame);
  await show(s ?? { project: { ...emptyProject(await freshName()), avatar: 'human' }, takes: [] }); whoSync();
  if (settings.updates && (native || desktop)) { // quietly: no network is not a problem worth a message
    const u = await lookForUpdate().catch(() => null); while (u && !free()) await new Promise(ok => setTimeout(ok, 2000)); if (u) await offer(u);
  }
})();
if (import.meta.env.DEV || import.meta.env.MODE === 'test') Object.assign(window, { mime: { capture, analyzeFrame, load, emptyTake, newTrail, mouthLook, tongue, BI, stage, takes, get project() { return project; }, get composer() { return composer; }, seek: (x: number) => { t = x; playing = false; dirty = true; }, characterGLB, pointsGLB, pickAvatar, dur, faceToText, textToFace, newProject, pack: () => pack({ project, takes: [...takes.values()] }) } });
