// Drives any humanoid rig from a Pose. Works from the rig's own rest pose (T, A, or anything else).
import { Matrix4, Object3D, Quaternion, Vector3, type Mesh } from 'three';
import { BI, BS } from './types';
import { NEUTRAL, type Pose } from './compose';

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
export type BoneName = string; // hips spine chest upperChest neck head  L|R + shoulder upperArm lowerArm hand upperLeg lowerLeg foot toes eye Index1..3

interface B { o: Object3D; rq: Quaternion; rp: Vector3; lq: Quaternion; lp: Vector3 }
const V = (a: ArrayLike<number>, i: number) => new Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
const mid = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5);
const dir = (a: Vector3, b: Vector3) => b.clone().sub(a).normalize();
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const step = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Rotation whose Y axis is `up` and whose X axis is as close as possible to `x`. */
function basis(x: Vector3, up: Vector3) {
  const y = up.clone().normalize(), z = x.clone().cross(y).normalize(), xx = y.clone().cross(z);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(xx, y, z));
}
const delta = (target: Quaternion, rest: Quaternion) => target.clone().multiply(rest.clone().invert());
/** Smallest rotation added on top of `from` that brings rest direction r onto d. */
function swing(from: Quaternion, r: Vector3, d: Vector3) {
  return new Quaternion().setFromUnitVectors(r.clone().applyQuaternion(from), d).multiply(from);
}
function limit(from: Quaternion, to: Quaternion, max: number) {
  const a = from.angleTo(to);
  return a > max ? from.clone().slerp(to, max / a) : to;
}

export interface FaceDriver { apply(bs: Float32Array): void; }

export class Rig {
  b = new Map<BoneName, B>();
  hipH: number; private footRest: number;
  private armRestBend = new Map<string, Vector3>();
  /** `root` must be unrotated, with matrices up to date and the rig in its rest pose, facing +Z. */
  constructor(public root: Object3D, names: Map<BoneName, Object3D>, public face?: FaceDriver, private eyeGain = 1) {
    for (const s of ['L', 'R']) { // some rigs keep the feet outside the leg chain (IK): put them back
      const foot = names.get(s + 'foot'), leg = names.get(s + 'lowerLeg');
      if (foot && leg) { let p = foot.parent; while (p && p !== leg) p = p.parent; if (!p) leg.attach(foot); }
    }
    root.updateWorldMatrix(true, true);
    for (const [n, o] of names) this.b.set(n, { o, rq: o.getWorldQuaternion(new Quaternion()), rp: o.getWorldPosition(new Vector3()), lq: o.quaternion.clone(), lp: o.position.clone() });
    this.hipH = this.p('LupperLeg').y;
    this.footRest = Math.min(...this.feet().map(f => f.rp.y));
    for (const s of ['L', 'R']) for (const [a, m, e, z] of [['upperArm', 'lowerArm', 'hand', 1], ['upperLeg', 'lowerLeg', 'foot', -1]] as const) {
      const A = this.p(s + a), M = this.p(s + m), E = this.p(s + e), d = dir(A, M), bend = dir(M, E);
      const perp = bend.clone().addScaledVector(d, -bend.dot(d));
      const v = perp.length() > 0.25 ? perp : new Vector3(0, 0, z).addScaledVector(d, -d.z * z);
      this.armRestBend.set(s + a, v.normalize());
    }
  }
  private feet() { return ['Lfoot', 'Rfoot', 'Ltoes', 'Rtoes'].map(n => this.b.get(n)).filter(Boolean) as B[]; }
  private p(n: string) { const b = this.b.get(n); if (!b) throw new Error('Os manquant : ' + n); return b.rp.clone(); }

  /** Which way the head looks, flat on the floor. */
  facing() { const h = this.b.get('head')!; return new Vector3(0, 0, 1).applyQuaternion(h.o.getWorldQuaternion(new Quaternion()).multiply(h.rq.clone().invert())).setY(0).normalize(); }
  reset() { for (const b of this.b.values()) { b.o.quaternion.copy(b.lq); b.o.position.copy(b.lp); } this.face?.apply(new Float32Array(BS.length)); }

  private set(name: string, D: Quaternion) {
    const b = this.b.get(name); if (!b) return;
    const parent = b.o.parent!.getWorldQuaternion(new Quaternion()); // also refreshes the parents' matrices
    b.o.quaternion.copy(parent.invert().multiply(D.clone().multiply(b.rq)));
    b.o.updateMatrix();
  }

  apply(pose: Pose) {
    const L = pose.body;
    const hipL = V(L, 23), hipR = V(L, 24), shL = V(L, 11), shR = V(L, 12), up = mid(shL, shR).sub(mid(hipL, hipR));
    const rUp = mid(this.p('LupperArm'), this.p('RupperArm')).sub(mid(this.p('LupperLeg'), this.p('RupperLeg')));
    const restHips = basis(this.p('LupperLeg').sub(this.p('RupperLeg')), rUp), restChest = basis(this.p('LupperArm').sub(this.p('RupperArm')), rUp);
    const legsSeen = step(Math.max(pose.vis[25], pose.vis[26]), 0.3, 0.6), hipsSeen = pose.hasBody ? step(Math.max(pose.vis[23], pose.vis[24]), 0.2, 0.6) : 1;
    if (hipsSeen < 1) up.normalize().lerp(new Vector3(0, 1, 0), 0.75 * (1 - hipsSeen)); // hips out of the picture are a guess: lean only a little
    const Dchest = delta(basis(shL.clone().sub(shR), up), restChest);
    const upright = basis(new Vector3(1, 0, 0).applyQuaternion(Dchest).setY(0), new Vector3(0, 1, 0));
    const Dhips = upright.slerp(delta(basis(hipL.clone().sub(hipR), up), restHips), legsSeen);
    this.set('hips', Dhips);
    this.set('spine', Dhips.clone().slerp(Dchest, 0.35));
    this.set('chest', Dhips.clone().slerp(Dchest, 0.7));
    this.set('upperChest', Dchest);

    // Head: from the face when we have it, else from ears and nose.
    const ears = V(L, 7).sub(V(L, 8)), nose = V(L, 0).sub(mid(V(L, 7), V(L, 8)));
    const look = basis(ears, nose.clone().cross(ears).normalize()), nN = V(NEUTRAL, 0).sub(mid(V(NEUTRAL, 7), V(NEUTRAL, 8))), eN = V(NEUTRAL, 7).sub(V(NEUTRAL, 8));
    let Dhead = delta(look, basis(eN, nN.cross(eN).normalize()));
    if (pose.faceW > 0) {
      const f = new Quaternion().fromArray(pose.head as unknown as number[]);
      Dhead = Dhead.slerp(pose.faceSame ? f : Dchest.clone().multiply(f), pose.faceW);
    }
    Dhead.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), pose.headYaw * 0.8)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pose.headPitch * 0.6));
    Dhead = limit(Dchest, Dhead, 1.4);
    this.set('neck', Dchest.clone().slerp(Dhead, 0.4));
    this.set('head', Dhead);

    for (const [s, side] of ['L', 'R'].entries()) {
      const at = (i: number) => V(L, i + s), seen = (i: number) => step(pose.vis[i + s], 0.25, 0.55), sx = s ? -1 : 1;
      this.set(side + 'shoulder', Dchest);
      const rest = (n: string) => new Vector3(...n === 'arm' ? [0.15 * sx, -1, 0.03] as const : [0.02 * sx, -1, 0] as const).normalize();
      const limb = (D0: Quaternion, u: string, l: string, e: string, A: number, M: number, E: number, neutral: Vector3, wA: number, wB: number) => {
        const n0 = neutral.clone().applyQuaternion(D0);
        const d1 = n0.clone().lerp(dir(at(A), at(M)), wA).normalize(), d2 = n0.clone().lerp(dir(at(M), at(E)), wB).normalize();
        const r1 = dir(this.p(side + u), this.p(side + l)), r2 = dir(this.p(side + l), this.p(side + e));
        let D1 = swing(D0, r1, d1);
        const bend = d2.clone().addScaledVector(d1, -d2.dot(d1)), k = step(bend.length(), 0.15, 0.5); // turn the elbow or knee the right way
        if (k > 0) {
          bend.normalize();
          const cur = this.armRestBend.get(side + u)!.clone().applyQuaternion(D1);
          const ang = Math.atan2(cur.clone().cross(bend).dot(d1), cur.dot(bend));
          D1 = new Quaternion().setFromAxisAngle(d1, ang * k).multiply(D1);
        }
        return [D1, swing(D1, r2, d2), d2] as const;
      };
      const [Dua, Dla0, axis] = limb(Dchest, 'upperArm', 'lowerArm', 'hand', 11, 13, 15, rest('arm'), seen(13), seen(15));
      let Dla = Dla0, Dh = Dla;
      const h = pose.hands[s], fingers = this.b.has(side + 'Index1') && this.b.has(side + 'Middle1');
      const H = (i: number) => V(h.p, i);
      const palm = h.w > 0 && basis(H(5).sub(H(17)), H(9).sub(H(0)));
      const outer = this.b.has(side + 'Little1') ? 'Little1' : 'Ring1';
      const restPalm = fingers && basis(this.p(side + 'Index1').sub(this.p(side + outer)), this.p(side + 'Middle1').sub(this.p(side + 'hand')));
      if (palm && restPalm && h.sameTake) {
        Dh = limit(Dla, Dla.clone().slerp(delta(palm, restPalm), h.w), 1.9);
        const q = Dh.clone().multiply(Dla.clone().invert()); // spread half of the wrist roll over the forearm
        const roll = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w), r = Math.atan2(Math.sin(roll), Math.cos(roll));
        Dla = new Quaternion().setFromAxisAngle(axis, r * 0.5).multiply(Dla);
      }
      this.set(side + 'upperArm', Dua); this.set(side + 'lowerArm', Dla); this.set(side + 'hand', Dh);
      if (palm && restPalm) {
        const toRig = delta(palm, restPalm).invert(); // finger directions relative to the palm, whatever the wrist does
        for (const [f, fn] of FINGERS.entries()) {
          let D = Dh, r = new Vector3();
          for (let j = 1; j <= 3; j++) {
            const a = this.b.get(side + fn + j); if (!a) break;
            const next = this.b.get(side + fn + (j + 1)); if (next) r = dir(a.rp, next.rp); else if (j === 1) break;
            const i = f * 4 + j, d = dir(H(i), H(i + 1)).applyQuaternion(toRig).applyQuaternion(Dh);
            D = D.clone().slerp(limit(D, swing(D, r, d), 1.9), h.w);
            this.set(side + fn + j, D);
          }
        }
      } else for (const fn of FINGERS) for (let j = 1; j <= 3; j++) { const a = this.b.get(side + fn + j); if (a) a.o.quaternion.copy(a.lq); }

      const kn = seen(25), an = seen(27);
      const [Dul, Dll] = limb(Dhips, 'upperLeg', 'lowerLeg', 'foot', 23, 25, 27, rest('leg'), kn, Math.min(kn, an));
      this.set(side + 'upperLeg', Dul); this.set(side + 'lowerLeg', Dll);
      const toes = this.b.get(side + 'toes'), foot = this.b.get(side + 'foot')!;
      if (foot) {
        const flat = (v: Vector3) => v.setY(v.y - (V(NEUTRAL, 31 + s).y - V(NEUTRAL, 29 + s).y)); // heel to toe reads slightly downhill on a flat floor
        const rf = toes ? dir(foot.rp, toes.rp).setY(0).normalize() : new Vector3(0, 0, 1);
        const wf = Math.min(kn, seen(31)), d = flat(at(31).sub(at(29))).normalize();
        const Df = limit(Dll, swing(Dll, rf, d), 1.2);
        this.set(side + 'foot', upright2(Dhips).slerp(Df, wf));
      }
    }

    // Feet on the floor, plus the jump. Then travel, scaled to the character's leg length.
    const hips = this.b.get('hips')!.o, k = this.hipH / 0.9;
    hips.position.copy(this.b.get('hips')!.lp); hips.updateWorldMatrix(true, true);
    const low = Math.min(...this.feet().map(f => new Vector3().setFromMatrixPosition(f.o.matrixWorld).y));
    const w = hips.getWorldPosition(new Vector3());
    w.x += pose.root[0] * k; w.z += pose.root[2] * k; w.y += this.footRest - low + pose.root[1] * k;
    hips.position.copy(hips.parent!.worldToLocal(w)); hips.updateMatrix();

    this.face?.apply(pose.bs);
    for (const [e, inn, out, u, d] of [['Leye', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeLookDownLeft'], ['Reye', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeLookDownRight']] as const) {
      const yaw = (pose.bs[BI[out]] - pose.bs[BI[inn]]) * (e === 'Leye' ? 1 : -1) * 0.5 * this.eyeGain, pitch = (pose.bs[BI[d]] - pose.bs[BI[u]]) * 0.4 * this.eyeGain;
      this.set(e, Dhead.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch)));
    }
    this.root.updateMatrixWorld(true);
  }
}
const upright2 = (D: Quaternion) => basis(new Vector3(1, 0, 0).applyQuaternion(D).setY(0), new Vector3(0, 1, 0));

/** MediaPipe scores a plain smile near the maximum on several mouth shapes at once; stacked at full strength they distort the lips. */
const GAIN: Partial<Record<(typeof BS)[number], number>> = { mouthUpperUpLeft: 0.45, mouthUpperUpRight: 0.45, mouthSmileLeft: 0.8, mouthSmileRight: 0.8, mouthLowerDownLeft: 0.7, mouthLowerDownRight: 0.7 };
/** Morph targets named after ARKit, whatever mesh they sit on. */
export function arkitFace(root: Object3D): FaceDriver | undefined {
  const uses: [number[], number, number][] = [];
  root.traverse(o => { const m = o as Mesh; if (m.morphTargetDictionary && m.morphTargetInfluences) BS.forEach((n, i) => { const k = m.morphTargetDictionary![n]; if (k !== undefined) uses.push([m.morphTargetInfluences!, k, i]); }); });
  return uses.length ? { apply: bs => { for (const [inf, k, i] of uses) inf[k] = bs[i] * (GAIN[BS[i]] ?? 1); } } : undefined;
}
