// Turns the project (clips on three lanes + retouches) into one pose at time t.
import { BI, BS, NB, NF, type Clip, type Lane, type Project, type RetouchValues, type Take, type Track } from './types';
import { alignQuats, fillGaps, smooth } from './process';

export interface Pose {
  body: Float32Array; vis: Float32Array; root: [number, number, number]; hasBody: boolean;
  hands: { p: Float32Array; w: number; sameTake: boolean }[];
  bs: Float32Array; head: Float32Array; faceW: number; faceSame: boolean; facePts: Float32Array;
  headYaw: number; headPitch: number;
}

/** Person standing still, arms down: used for whatever hasn't been captured. */
export const NEUTRAL = (() => {
  const b = new Float32Array(99);
  const set = (i: number, x: number, y: number, z: number) => b.set([x, y, z], i * 3);
  const both = (l: number, x: number, y: number, z: number) => { set(l, x, y, z); set(l + 1, -x, y, z); };
  set(0, 0, 0.66, 0.12);
  for (const [l, r, x] of [[1, 4, 0.02], [2, 5, 0.035], [3, 6, 0.05]] as const) { set(l, x, 0.7, 0.1); set(r, -x, 0.7, 0.1); }
  both(7, 0.075, 0.68, 0); both(9, 0.025, 0.61, 0.1);
  both(11, 0.17, 0.48, 0); both(13, 0.23, 0.22, -0.01); both(15, 0.25, -0.02, 0.04);
  both(17, 0.25, -0.1, 0.04); both(19, 0.25, -0.1, 0.07); both(21, 0.24, -0.05, 0.08);
  both(23, 0.1, 0, 0); both(25, 0.11, -0.42, 0.01); both(27, 0.11, -0.84, -0.02);
  both(29, 0.11, -0.88, -0.06); both(31, 0.13, -0.9, 0.11);
  return b;
})();

export const len = (c: Clip) => c.out - c.in;
export const end = (c: Clip) => c.start + len(c);
export const duration = (p: Project) => Math.max(0, ...Object.values(p.lanes).flat().map(end));

const EDGE = 0.25;
interface Hit { clip: Clip; w: number; f: number; take: Take }

export class Composer {
  private cache = new Map<string, Take>(); // smoothed versions
  private bases = new Map<string, [number, number]>();
  constructor(public project: Project, private takes: Map<string, Take>) { this.refresh(); }

  /** Call after any edit of clips or takes. */
  refresh() {
    for (const [id, t] of this.cache) if (this.takes.get(id)?.smooth !== t.smooth) this.cache.delete(id);
    this.bases.clear();
    let prev: Clip | undefined;
    for (const c of [...this.project.lanes.body].sort((a, b) => a.start - b.start)) {
      const own = this.rootAt(c, c.start, [0, 0]), at = prev ? this.rootAt(prev, c.start, this.bases.get(prev.id)!) : [0, 0];
      this.bases.set(c.id, prev ? [at[0] - own[0], at[1] - own[1]] : [-own[0], -own[1]]);
      prev = c;
    }
  }

  take(id: string): Take | undefined {
    let t = this.cache.get(id);
    const raw = this.takes.get(id);
    if (!t && raw) {
      const s = raw.smooth, f = (x: Track, k: number, gap = 0.4) => smooth(fillGaps(x, raw.fps * gap), s * k * raw.fps);
      t = { ...raw, body: f(raw.body, 0.045), hands: [f(raw.hands[0], 0.05), f(raw.hands[1], 0.05)], bs: f(raw.bs, 0.025), head: f(alignQuats({ ...raw.head, d: raw.head.d.slice() }), 0.05), facePts: f(raw.facePts, 0.03), vis: f(raw.vis, 0.15) };
      this.cache.set(id, t);
    }
    return t;
  }

  private rootAt(c: Clip, t: number, base: [number, number]): [number, number, number] {
    const k = this.take(c.take); if (!k) return [base[0], base[1], 0];
    const o = [0, 0, 0]; read(k.root, frame(k, c, t), o);
    return [o[0] + base[0], o[2] + base[1], o[1]];
  }

  /** Clips that matter at t, bottom to top. Outside a clip the weight fades out, or holds when nothing else is there (body). */
  hits(lane: Lane, t: number): Hit[] {
    const cs = this.project.lanes[lane].filter(c => this.takes.has(c.take)), hit = (c: Clip, w: number): Hit => { const take = this.take(c.take)!; return { clip: c, w, f: frame(take, c, t), take }; };
    const inside = cs.filter(c => t >= c.start && t <= end(c));
    if (inside.length) return inside.map((c, i) => {
      const hidden = i === 0 ? 1 : Math.min(1, Math.min(t - c.start, inside.some(o => o !== c && end(o) > end(c)) ? end(c) - t : 1) / EDGE);
      return hit(c, hidden);
    });
    let best: Clip | undefined, gap = Infinity;
    for (const c of cs) { const g = t < c.start ? c.start - t : t - end(c); if (g < gap) { gap = g; best = c; } }
    if (!best) return [];
    const w = lane === 'body' ? 1 : Math.max(0, 1 - gap / EDGE);
    return w > 0 ? [hit(best, w)] : [];
  }

  at(t: number): Pose {
    const p: Pose = { body: NEUTRAL.slice(), vis: new Float32Array(33).fill(1), root: [0, 0, 0], hasBody: false, hands: [0, 1].map(() => ({ p: new Float32Array(63), w: 0, sameTake: false })), bs: new Float32Array(NB), head: new Float32Array([0, 0, 0, 1]), faceW: 0, faceSame: false, facePts: new Float32Array(NF * 3), headYaw: 0, headPitch: 0 };
    const tmp = new Float32Array(NF * 3);
    let bodyTake = '';
    for (const h of this.hits('body', t)) {
      if (!read(h.take.body, h.f, tmp)) continue;
      const w = p.hasBody ? h.w : 1;
      mix(p.body, tmp, w, 99);
      read(h.take.vis, h.f, tmp); mix(p.vis, tmp, w, 33);
      const [x, z, y] = this.rootAt(h.clip, t, this.bases.get(h.clip.id) ?? [0, 0]);
      p.root = [p.root[0] + (x - p.root[0]) * w, p.root[1] + (y - p.root[1]) * w, p.root[2] + (z - p.root[2]) * w];
      p.hasBody = true; bodyTake = h.clip.take;
    }
    for (const h of this.hits('hands', t)) for (const s of [0, 1]) {
      const conf = read(h.take.hands[s], h.f, tmp); if (!conf) continue;
      const o = p.hands[s];
      mix(o.p, tmp, o.w ? h.w : 1, 63); o.w = Math.max(o.w, h.w * conf); o.sameTake = h.clip.take === bodyTake;
    }
    for (const h of this.hits('face', t)) {
      const conf = read(h.take.bs, h.f, tmp); if (!conf) continue;
      const w = h.w * conf, first = !p.faceW;
      mix(p.bs, tmp, w, NB);
      read(h.take.head, h.f, tmp); mix(p.head, tmp, first ? 1 : w, 4);
      read(h.take.facePts, h.f, tmp); mix(p.facePts, tmp, first ? 1 : w, NF * 3);
      p.faceW = Math.max(p.faceW, w); p.faceSame = h.clip.take === bodyTake;
    }
    const l = Math.hypot(...p.head) || 1; for (let i = 0; i < 4; i++) p.head[i] /= l;
    for (const r of this.project.retouches) {
      const w = Math.min(1, (t - r.start) / EDGE + (r.start <= 0 ? 1 : 0), (r.end - t) / EDGE + (r.end >= duration(this.project) - 1e-3 ? 1 : 0));
      if (w > 0) applyRetouch(p, r.v, w);
    }
    return p;
  }
}

const frame = (k: Take, c: Clip, t: number) => Math.max(0, Math.min(k.n - 1, (Math.max(c.start, Math.min(end(c), t)) - c.start + c.in) * k.fps));

/** Interpolated read; returns 0..1 = how much of the value was really seen. */
export function read(t: Track, f: number, out: ArrayLike<number> & { [i: number]: number }): number {
  const a = Math.floor(f), b = Math.min(a + 1, t.ok.length - 1), g = f - a, oa = t.ok[a], ob = t.ok[b], w = oa && ob ? g : ob ? 1 : 0;
  for (let c = 0; c < t.k; c++) { const x = t.d[a * t.k + c]; out[c] = x + (t.d[b * t.k + c] - x) * w; }
  return oa * (1 - g) + ob * g;
}
const mix = (a: Float32Array, b: ArrayLike<number>, w: number, n: number) => { for (let i = 0; i < n; i++) a[i] += (b[i] - a[i]) * w; };

/** Pads follow what you see on screen: x > 0 moves towards the right of the screen, i.e. the character's left. */
export function applyRetouch(p: Pose, v: RetouchValues, w: number) {
  const add = (x: number, ...names: (typeof BS)[number][]) => { for (const n of names) p.bs[BI[n]] = Math.max(0, Math.min(1, p.bs[BI[n]] + x * w)); };
  const pair = (x: number, plus: (typeof BS)[number][], minus: (typeof BS)[number][]) => { add(x, ...plus); add(-x, ...minus); };
  pair(v.eyeX, ['eyeLookOutLeft', 'eyeLookInRight'], ['eyeLookInLeft', 'eyeLookOutRight']);
  pair(v.eyeY, ['eyeLookUpLeft', 'eyeLookUpRight'], ['eyeLookDownLeft', 'eyeLookDownRight']);
  pair(v.mouthX, ['mouthLeft', 'jawLeft'], ['mouthRight', 'jawRight']);
  add(v.mouthOpen, 'jawOpen');
  pair(v.smile, ['mouthSmileLeft', 'mouthSmileRight'], ['mouthFrownLeft', 'mouthFrownRight']);
  pair(v.brows, ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight'], ['browDownLeft', 'browDownRight']);
  pair(v.lids, ['eyeBlinkLeft', 'eyeBlinkRight'], ['eyeWideLeft', 'eyeWideRight']);
  add(v.pucker, 'mouthPucker');
  p.headYaw += v.headYaw * w; p.headPitch += v.headPitch * w;
}
