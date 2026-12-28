import { Bone, Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Composer, NEUTRAL, applyRetouch } from '../src/compose';
import { emptyProject, BI, NO_RETOUCH, type Take } from '../src/types';
import { fillGaps, majority, rootMotion, smooth, track } from '../src/process';
import { Rig } from '../src/retarget';
import { pack, unpack } from '../src/store';

const take = (id: string, n: number, fill: (t: Take) => void): Take => {
  const t: Take = { id, name: id, mode: 'full', fps: 30, n, aspect: 1, smooth: 0, body: track(n, 99), vis: track(n, 33), body2: track(n, 66), root: track(n, 3), hands: [track(n, 63), track(n, 63)], hands2: [track(n, 42), track(n, 42)], bs: track(n, 51), head: track(n, 4), facePts: track(n, 478 * 3), close: new Uint8Array(n) };
  for (let i = 0; i < n; i++) { t.body.d.set(NEUTRAL, i * 99); t.vis.d.fill(1); t.head.d[i * 4 + 3] = 1; }
  fill(t); return t;
};

/** T-pose stick rig. */
function rig() {
  const root = new Group(), names = new Map();
  const add = (n: string, p: string | null, x: number, y: number, z = 0) => { const b = new Bone(), par = p ? names.get(p) : root; par.add(b); par.updateWorldMatrix(true, false); b.position.copy(par.worldToLocal(new Vector3(x, y, z))); b.rotation.set(0.3, 0.2, 0.1); names.set(n, b); };
  add('hips', null, 0, 1); add('chest', 'hips', 0, 1.3); add('head', 'chest', 0, 1.6);
  for (const [s, k] of [['L', 1], ['R', -1]] as const) {
    add(s + 'upperArm', 'chest', 0.2 * k, 1.5); add(s + 'lowerArm', s + 'upperArm', 0.5 * k, 1.5); add(s + 'hand', s + 'lowerArm', 0.75 * k, 1.5);
    add(s + 'upperLeg', 'hips', 0.1 * k, 0.95); add(s + 'lowerLeg', s + 'upperLeg', 0.1 * k, 0.5); add(s + 'foot', s + 'lowerLeg', 0.1 * k, 0.08); add(s + 'toes', s + 'foot', 0.1 * k, 0.02, 0.12);
  }
  root.updateMatrixWorld(true);
  return { r: new Rig(root, names), names };
}
const pos = (o: Bone) => o.getWorldPosition(new Vector3());

describe('signal', () => {
  it('fills short holes, holds long ones without claiming them', () => {
    const t = track(10, 1); t.d[0] = 0; t.ok[0] = 1; t.d[3] = 3; t.ok[3] = 1; t.d[9] = 9; t.ok[9] = 1;
    const f = fillGaps(t, 2);
    expect([...f.d.slice(0, 4)]).toEqual([0, 1, 2, 3]); expect(f.ok[1]).toBe(1); expect(f.ok[5]).toBe(0); expect(f.d[4]).toBe(3);
  });
  it('smooths spikes and keeps straight lines', () => {
    const t = track(30, 1); for (let i = 0; i < 30; i++) { t.d[i] = i; t.ok[i] = 1; }
    expect(smooth(t, 1.5).d[29]).toBeCloseTo(29, 3); t.d[15] = 500; expect(smooth(t, 1.5).d[15]).toBeLessThan(17);
  });
  it('auto mode ignores flickers', () => { const f = new Uint8Array(40); f.fill(1, 20); f[5] = 1; f[30] = 0; const m = majority(f, 5); expect(m[5]).toBe(0); expect(m[30]).toBe(1); });
  it('reads a sidestep, an approach and a jump from the image', () => {
    const n = 90, b = track(n, 99), v = track(n, 33), p = track(n, 66), foc = 0.85;
    for (let i = 0; i < n; i++) {
      b.d.set(NEUTRAL, i * 99); b.ok[i] = v.ok[i] = p.ok[i] = 1; for (let k = 0; k < 33; k++) v.d[i * 33 + k] = 1;
      const x = i / n, z = 3 - i / n, y = i >= 40 && i < 50 ? 0.3 : 0;
      for (let k = 0; k < 33; k++) { p.d[(i * 33 + k) * 2] = 0.5 + (NEUTRAL[k * 3] + x) * foc / z; p.d[(i * 33 + k) * 2 + 1] = 0.5 - (NEUTRAL[k * 3 + 1] + y) * foc / z; }
    }
    const r = rootMotion(b, v, p, 1, 30);
    expect(r.d[89 * 3]).toBeCloseTo(0.98, 1); expect(r.d[89 * 3 + 2]).toBeCloseTo(0.98, 1); expect(r.d[45 * 3 + 1]).toBeGreaterThan(0.15); expect(r.d[20 * 3 + 1]).toBeLessThan(0.03);
  });
});

describe('combining takes', () => {
  const A = take('A', 60, t => { t.body.ok.fill(1); t.bs.ok.fill(1); t.vis.ok.fill(1); for (let i = 0; i < 60; i++) { t.root.ok[i] = 1; t.root.d[i * 3] = i / 60; t.bs.d[i * 51 + BI.jawOpen] = 0.2; } });
  const B = take('B', 60, t => { t.body.ok.fill(1); t.bs.ok.fill(1); t.vis.ok.fill(1); for (let i = 0; i < 60; i++) { t.root.ok[i] = 1; t.root.d[i * 3] = 5 + i / 60; t.bs.d[i * 51 + BI.jawOpen] = 0.9; } });
  const takes = new Map([['A', A], ['B', B]]);
  it('body of one take with the face of another', () => {
    const p = emptyProject(); p.lanes.body = [{ id: '1', take: 'A', start: 0, in: 0, out: 2 }]; p.lanes.face = [{ id: '2', take: 'B', start: 0, in: 0, out: 2 }];
    const s = new Composer(p, takes).at(1); expect(s.bs[BI.jawOpen]).toBeCloseTo(0.9); expect(s.root[0]).toBeCloseTo(0.5, 1); expect(s.faceSame).toBe(false);
  });
  it('a second body clip carries on from where the first one ended', () => {
    const p = emptyProject(); p.lanes.body = [{ id: '1', take: 'A', start: 0, in: 0, out: 2 }, { id: '2', take: 'B', start: 1.75, in: 0, out: 2 }];
    const c = new Composer(p, takes); let prev = c.at(0).root[0]; for (let t = 0.05; t < 3.7; t += 0.05) { const x = c.at(t).root[0]; expect(Math.abs(x - prev)).toBeLessThan(0.06); prev = x; }
  });
  it('retouch moves the eyes to the upper right of the screen and opens the mouth, within limits', () => {
    const s = new Composer(emptyProject(), takes).at(0); applyRetouch(s, { ...NO_RETOUCH, eyeX: 0.5, eyeY: 0.4, mouthOpen: 3 }, 1);
    expect(s.bs[BI.eyeLookOutLeft]).toBeCloseTo(0.5); expect(s.bs[BI.eyeLookInRight]).toBeCloseTo(0.5); expect(s.bs[BI.eyeLookUpLeft]).toBeCloseTo(0.4); expect(s.bs[BI.jawOpen]).toBe(1);
  });
  it('project file round-trips', async () => {
    const p = emptyProject(); p.lanes.body = [{ id: '1', take: 'A', start: 0, in: 0, out: 2 }];
    const back = await unpack(await pack({ project: p, takes: [A] })); expect(back.project).toEqual(p); expect(back.takes[0].root.d[30 * 3]).toBeCloseTo(0.5); expect(back.takes[0].body.ok).toEqual(A.body.ok);
    await expect(unpack(new Blob(['nope']))).rejects.toThrow();
  });
});

describe('retarget', () => {
  it('limbs of any rig end up pointing like the captured ones, feet on the floor', () => {
    const { r, names } = rig(), p = new Composer(emptyProject(), new Map()).at(0);
    p.body.set([0.6, 0.6, 0.1], 13 * 3); p.body.set([0.6, 0.9, 0.3], 15 * 3); // left elbow bent, hand up
    p.body.set([0.12, -0.1, 0.4], 25 * 3); p.body.set([0.12, 0.05, 0.8], 27 * 3); // left kick
    r.apply(p);
    const d = (a: string, b: string) => pos(names.get(b)).sub(pos(names.get(a))).normalize(), w = (a: number, b: number) => new Vector3(...p.body.slice(b * 3, b * 3 + 3)).sub(new Vector3(...p.body.slice(a * 3, a * 3 + 3))).normalize();
    for (const [a, b, i, j] of [['LupperArm', 'LlowerArm', 11, 13], ['LlowerArm', 'Lhand', 13, 15], ['LupperLeg', 'LlowerLeg', 23, 25], ['LlowerLeg', 'Lfoot', 25, 27], ['RupperLeg', 'RlowerLeg', 24, 26]] as const) expect(d(a, b).dot(w(i, j))).toBeGreaterThan(0.999);
    expect(Math.min(pos(names.get('Rfoot')).y, pos(names.get('Rtoes')).y)).toBeCloseTo(0.02, 1);
    r.reset(); names.get('hips').updateWorldMatrix(true, true); expect(pos(names.get('Lhand')).x).toBeCloseTo(0.75);
  });
});
