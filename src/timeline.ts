import { end } from './compose';
import type { Clip, Lane, Project, Retouch, Take } from './types';
import { $, el, secs } from './ui';

const LANES: [Lane | 'retouch', string, string][] = [['body', 'Corps', 'var(--body)'], ['hands', 'Doigts', 'var(--hands)'], ['face', 'Visage', 'var(--face)'], ['retouch', 'Retouches', 'var(--retouch)']];
export type Pick = { lane: Lane | 'retouch'; id: string } | null;
interface Host { project(): Project; takes: Map<string, Take>; dur(): number; picked(): Pick; pick(p: Pick): void; edit(label: 'start' | 'live' | 'end'): void; seek(t: number): void }

/** Stretches of a clip where nothing was seen, so holes in a take are visible. */
function holes(lane: Lane, c: Clip, k: Take): [number, number][] {
  const a = Math.floor(c.in * k.fps), b = Math.min(k.n, Math.ceil(c.out * k.fps)), out: [number, number][] = [], ok = (i: number) => lane === 'body' ? k.body.ok[i] : lane === 'face' ? k.bs.ok[i] : k.hands[0].ok[i] | k.hands[1].ok[i];
  for (let i = a, s = -1; i <= b; i++) { const bad = i < b && !ok(i); if (bad && s < 0) s = i; if (!bad && s >= 0) { if (i - s > k.fps * 0.4) out.push([(s - a) / (b - a), (i - a) / (b - a)]); s = -1; } }
  return out;
}

export function drawTimeline(h: Host) {
  const p = h.project(), D = Math.max(h.dur(), 0.1), focus = (document.activeElement as HTMLElement)?.dataset?.clip;
  $('lanes').replaceChildren(...LANES.flatMap(([lane, name, color]) => {
    const box = el('div', { className: 'lane', style: `--k:${color}` });
    box.onpointerdown = e => { if (e.target === box) { h.pick(null); const r = box.getBoundingClientRect(); h.seek((e.clientX - r.left) / r.width * h.dur()); } };
    const items: (Clip | Retouch)[] = lane === 'retouch' ? p.retouches : p.lanes[lane];
    for (const c of items) {
      const isClip = 'take' in c, e0 = isClip ? end(c) : c.end, k = isClip ? h.takes.get(c.take) : undefined, sel = h.picked()?.id === c.id;
      const b = el('button', { className: 'clip', type: 'button', 'aria-pressed': sel, style: `left:${c.start / D * 100}%;width:${(e0 - c.start) / D * 100}%`, 'aria-label': `${name}, ${k?.name ?? 'retouche'}, de ${secs(c.start)} à ${secs(e0)}. Flèches pour déplacer, Maj et flèches pour raccourcir.` });
      b.dataset.clip = c.id;
      if (isClip && k) for (const [x, y] of holes(lane as Lane, c, k)) b.append(el('s', { style: `left:${x * 100}%;width:${(y - x) * 100}%` }));
      b.append(el('span', {}, k?.name ?? 'Retouche'));
      const max = k ? k.n / k.fps : Infinity;
      const move = (kind: 'move' | 'l' | 'r', dt: number, o: { start: number; in: number; out: number; end: number }) => {
        const min = 0.2;
        if (isClip) {
          if (kind === 'move') c.start = Math.max(0, o.start + dt);
          if (kind === 'l') { const d = Math.max(-Math.min(o.in, o.start), Math.min(dt, o.out - o.in - min)); c.start = o.start + d; c.in = o.in + d; }
          if (kind === 'r') c.out = Math.max(o.in + min, Math.min(max, o.out + dt));
        } else {
          if (kind === 'move') { const d = Math.max(-o.start, dt); c.start = o.start + d; c.end = o.end + d; }
          if (kind === 'l') c.start = Math.max(0, Math.min(o.start + dt, o.end - min));
          if (kind === 'r') c.end = Math.max(o.start + min, o.end + dt);
        }
      };
      const orig = () => isClip ? { start: c.start, in: c.in, out: c.out, end: end(c) } : { start: c.start, in: 0, out: 0, end: c.end };
      b.onpointerdown = e => {
        e.preventDefault(); b.focus(); const r = b.getBoundingClientRect(), W = box.getBoundingClientRect().width, edge = Math.min(18, r.width / 4), kind = e.clientX - r.left < edge ? 'l' : r.right - e.clientX < edge ? 'r' : 'move', o = orig(), x0 = e.clientX; let moved = false;
        b.setPointerCapture(e.pointerId);
        b.onpointermove = m => { const dx = m.clientX - x0; if (!moved && Math.abs(dx) < 4) return; if (!moved) { moved = true; h.edit('start'); } move(kind, dx / W * D, o); const f = isClip ? end(c) : c.end; b.style.left = c.start / D * 100 + '%'; b.style.width = (f - c.start) / D * 100 + '%'; h.edit('live'); };
        b.onpointerup = b.onpointercancel = () => { b.onpointermove = b.onpointerup = b.onpointercancel = null; h.pick({ lane, id: c.id }); if (moved) h.edit('end'); };
      };
      b.onclick = e => { if (e.detail === 0) h.pick({ lane, id: c.id }); };
      b.onkeydown = e => {
        const d = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0; if (!d) return;
        e.preventDefault(); h.edit('start'); move(e.shiftKey ? 'r' : 'move', d, orig()); h.edit('end');
      };
      box.append(b);
    }
    const hd = el('div', { className: 'head' }); box.append(hd);
    return [el('b', {}, name), box];
  }));
  if (focus) document.querySelector<HTMLElement>(`[data-clip="${focus}"]`)?.focus();
}
