// Pure signal processing on tracks: gap filling, smoothing, root motion, close/far segmentation.
import type { Track } from './types';

export const track = (n: number, k: number): Track => ({ k, d: new Float32Array(n * k), ok: new Uint8Array(n) });

/** Linear fill of holes up to maxGap frames (they become ok); longer holes hold the nearest seen value but stay not-ok. */
export function fillGaps(t: Track, maxGap: number): Track {
  const n = t.ok.length, k = t.k, d = t.d.slice(), ok = t.ok.slice();
  let prev = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && !t.ok[i]) continue;
    const a = prev, b = i < n ? i : -1;
    for (let j = a + 1; j < i; j++) {
      const f = a < 0 ? 1 : b < 0 ? 0 : (j - a) / (b - a);
      if (a < 0 && b < 0) continue;
      const small = a >= 0 && b >= 0 && b - a - 1 <= maxGap;
      const g = small ? f : f < 0.5 ? 0 : 1;
      for (let c = 0; c < k; c++) {
        const va = a < 0 ? d[b * k + c] : t.d[a * k + c], vb = b < 0 ? va : t.d[b * k + c];
        d[j * k + c] = va + (vb - va) * g;
      }
      if (small) ok[j] = 1;
    }
    prev = i;
  }
  return { k, d, ok };
}

/** Zero-lag gaussian (sigma in frames) after a 3-tap median that removes single-frame spikes. Never mixes across unseen frames. */
export function smooth(t: Track, sigma: number): Track {
  if (sigma <= 0.05) return t;
  const n = t.ok.length, k = t.k, med = t.d.slice(), out = t.d.slice(), r = Math.ceil(sigma * 3);
  for (let i = 1; i < n - 1; i++) if (t.ok[i - 1] && t.ok[i] && t.ok[i + 1])
    for (let c = 0; c < k; c++) {
      const a = t.d[(i - 1) * k + c], b = t.d[i * k + c], e = t.d[(i + 1) * k + c];
      med[i * k + c] = Math.max(Math.min(a, b), Math.min(Math.max(a, b), e));
    }
  const g = Array.from({ length: r + 1 }, (_, i) => Math.exp(-(i * i) / (2 * sigma * sigma)));
  for (let i = 0; i < n; i++) {
    if (!t.ok[i]) continue;
    let lo = i, hi = i;
    while (lo > 0 && i - lo < r && t.ok[lo - 1]) lo--;
    while (hi < n - 1 && hi - i < r && t.ok[hi + 1]) hi++;
    const s = Math.min(i - lo, hi - i); // symmetric window keeps the ends unbiased
    for (let c = 0; c < k; c++) {
      let v = 0, w = 0;
      for (let j = -s; j <= s; j++) { const q = g[Math.abs(j)]; v += q * med[(i + j) * k + c]; w += q; }
      out[i * k + c] = v / w;
    }
  }
  return { k, d: out, ok: t.ok };
}

/** Keeps quaternions in one hemisphere so component-wise smoothing works. */
export function alignQuats(t: Track): Track {
  const d = t.d;
  let p = -1;
  for (let i = 0; i < t.ok.length; i++) {
    if (!t.ok[i]) continue;
    if (p >= 0 && d[i * 4] * d[p * 4] + d[i * 4 + 1] * d[p * 4 + 1] + d[i * 4 + 2] * d[p * 4 + 2] + d[i * 4 + 3] * d[p * 4 + 3] < 0)
      for (let c = 0; c < 4; c++) d[i * 4 + c] *= -1;
    p = i;
  }
  return t;
}

/** Majority vote over a window. */
export function majority(flags: Uint8Array, half: number): Uint8Array {
  const out = new Uint8Array(flags.length);
  for (let i = 0; i < flags.length; i++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(flags.length - 1, i + half); j++) { s += flags[j]; c++; }
    out[i] = s * 2 > c ? 1 : 0;
  }
  return out;
}

const smoothstep = (x: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Strong smoothing while a point is nearly still, light while it moves fast (lo..hi, in units per second). Points are groups of three values. */
export function steady(t: Track, sigma: number, fps: number, lo: number, hi: number): Track {
  if (sigma <= 0.05) return t;
  const calm = smooth(t, sigma * 2), fast = smooth(t, sigma * 0.9), n = t.ok.length, k = t.k, d = calm.d.slice();
  const w = track(n, k / 3); w.ok = t.ok;
  for (let i = 0; i < n; i++) for (let p = 0; p < k / 3; p++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let v = 0;
    if (t.ok[a] && t.ok[b]) for (let c = 0; c < 3; c++) v += (calm.d[b * k + p * 3 + c] - calm.d[a * k + p * 3 + c]) ** 2; // speed read on the calm version, or noise would pass for movement
    w.d[i * w.k + p] = smoothstep(Math.sqrt(v) / Math.max(1, b - a) * fps, lo, hi);
  }
  const ease = smooth(w, 2); // the switch itself must not show
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const g = ease.d[i * w.k + (j / 3 | 0)]; d[i * k + j] += (fast.d[i * k + j] - d[i * k + j]) * g; }
  return { k, d, ok: t.ok };
}

const LIMBS: [number, number, number][] = [[11, 13, 15], [12, 14, 16], [23, 25, 27], [24, 26, 28]];
/** An arm has one length: a limb pointing at the camera comes out too short, so stretch it back along its own direction. */
export function fixBones(raw: Track, vis: Track): Track {
  const body = { ...raw, d: raw.d.slice() };
  const n = body.ok.length, at = (i: number, p: number) => (i * 33 + p) * 3, len = (i: number, a: number, b: number) => Math.hypot(...[0, 1, 2].map(c => body.d[at(i, a) + c] - body.d[at(i, b) + c]));
  const typical = (pairs: [number, number][]) => { const l: number[] = []; for (let i = 0; i < n; i++) if (body.ok[i]) for (const [a, b] of pairs) if (vis.d[i * 33 + a] > 0.6 && vis.d[i * 33 + b] > 0.6) l.push(len(i, a, b)); l.sort((x, y) => x - y); return l.length < 5 ? 0 : l[Math.floor(l.length * 0.75)]; };
  const wide = typical([[11, 12]]) || 0.34, size = [Math.max(typical([[11, 13], [12, 14]]), wide * 0.74), Math.max(typical([[13, 15], [14, 16]]), wide * 0.7), typical([[23, 25], [24, 26]]), typical([[25, 27], [26, 28]])];
  for (let i = 0; i < n; i++) if (body.ok[i]) for (const [l, [a, m, e]] of LIMBS.entries()) {
    const arm = l < 2, tail = arm ? [e, e + 2, e + 4, e + 6] : [e, e + 2, e + 4];
    for (const [from, to, want, move] of [[a, m, size[arm ? 0 : 2], [m, ...tail]], [m, e, size[arm ? 1 : 3], tail]] as const) {
      const now = len(i, from, to); if (!want || now < 1e-3) continue;
      const g = Math.max(0.8, Math.min(8, want / now)) - 1, s = [0, 1, 2].map(c => (body.d[at(i, to) + c] - body.d[at(i, from) + c]) * g);
      for (const p of move) for (let c = 0; c < 3; c++) body.d[at(i, p) + c] += s[c];
    }
  }
  return body;
}

/** Are the legs really in the picture? MediaPipe invents them when they aren't, and the character would crouch and stand up at random. */
export function legsSeen(vis: Track): boolean {
  let seen = 0, all = 0;
  for (let i = 0; i < vis.ok.length; i++) if (vis.ok[i]) { all++; const v = (p: number) => vis.d[i * 33 + p]; if (Math.max(v(25), v(26)) > 0.5 && Math.max(v(27), v(28)) > 0.4) seen++; }
  return all > 0 && seen / all > 0.4;
}

const FEET = [27, 28, 29, 30, 31, 32], STURDY = [0, 7, 8, 11, 12, 23, 24, 25, 26, 27, 28]; // arms left out: raising one must not move the person
/**
 * Where the person moves in the room, from one camera: fit image = s * world + t on the visible points.
 * t is the hip position in the image, 1/s gives the distance (pinhole, usual phone field of view).
 */
export function rootMotion(body: Track, vis: Track, body2: Track, aspect: number, fps: number): Track {
  const n = body.ok.length, cam = track(n, 3), foot = track(n, 1);
  if (!legsSeen(vis)) { const o = track(n, 3); o.ok.fill(1); return o; } // from the waist up, nothing says where the feet are
  const focal = 0.85 * Math.max(aspect, 1); // in image heights
  for (let i = 0; i < n; i++) {
    if (!body.ok[i]) continue;
    let c = 0, mx = 0, my = 0, wx = 0, wy = 0;
    const use: number[] = [];
    for (const p of STURDY) if (vis.d[i * 33 + p] > 0.6) use.push(p);
    if (use.length < 6) continue;
    const X = (p: number) => body2.d[(i * 33 + p) * 2] * aspect, Y = (p: number) => -body2.d[(i * 33 + p) * 2 + 1];
    const A = (p: number) => body.d[(i * 33 + p) * 3], B = (p: number) => body.d[(i * 33 + p) * 3 + 1];
    for (const p of use) { c++; mx += X(p); my += Y(p); wx += A(p); wy += B(p); }
    mx /= c; my /= c; wx /= c; wy /= c;
    let num = 0, den = 0;
    for (const p of use) { const a = A(p) - wx, b = B(p) - wy; num += a * (X(p) - mx) + b * (Y(p) - my); den += a * a + b * b; }
    const s = num / den;
    if (!(s > 0.02)) continue;
    const z = Math.min(focal / s, 15);
    cam.d.set([(mx - s * wx - aspect / 2) / s, 1 / s, z], i * 3); cam.ok[i] = 1;
    if (vis.d[i * 33 + 27] > 0.5 || vis.d[i * 33 + 28] > 0.5) { foot.d[i] = Math.min(...FEET.map(Y)); foot.ok[i] = 1; }
  }
  const slow = smooth(fillGaps(cam, n), fps * 0.25);
  const out = track(n, 3);
  const first = Math.max(0, cam.ok.indexOf(1)), x0 = slow.d[first * 3], z0 = slow.d[first * 3 + 2], win = Math.round(fps * 0.8);
  for (let i = 0; i < n; i++) {
    out.ok[i] = 1;
    let jump = 0;
    if (foot.ok[i]) { // a jump = both feet leaving the floor line they had just before AND just after
      let before = Infinity, after = Infinity;
      for (let j = Math.max(0, i - win); j <= i; j++) if (foot.ok[j]) before = Math.min(before, foot.d[j]);
      for (let j = i; j <= Math.min(n - 1, i + win); j++) if (foot.ok[j]) after = Math.min(after, foot.d[j]);
      jump = Math.max(0, (foot.d[i] - Math.max(before, after)) * slow.d[i * 3 + 1] - 0.06);
      if (jump > 1) jump = 0;
    }
    out.d.set([slow.d[i * 3] - x0, jump, z0 - slow.d[i * 3 + 2]], i * 3);
  }
  return smooth(out, 1.5);
}
