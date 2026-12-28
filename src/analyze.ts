// Video -> Take, with MediaPipe. Everything runs on the device; the video is only read, never stored.
import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { Matrix4, Quaternion } from 'three';
import { BI, NB, NF, newId, wants, wantsFace, type Mode, type Quality, type Take } from './types';
import { legsSeen, majority, rootMotion, track } from './process';
import { tongue } from './mouth';

type Img = HTMLCanvasElement | OffscreenCanvas;
type Pt = { x: number; y: number; z: number; visibility?: number };
interface Models { pose?: PoseLandmarker; hand?: HandLandmarker; face?: FaceLandmarker }

let files: ReturnType<typeof FilesetResolver.forVisionTasks> | undefined;
const cache = new Map<string, Promise<unknown>>();
/** Software WebGL (no graphics card) is slower than MediaPipe's own CPU path. */
const softGL = () => { const g = document.createElement('canvas').getContext('webgl2'), x = g?.getExtension('WEBGL_debug_renderer_info'), name = g ? String(g.getParameter(x?.UNMASKED_RENDERER_WEBGL ?? g.RENDERER)) : ''; g?.getExtension('WEBGL_lose_context')?.loseContext(); return !g || /swiftshader|llvmpipe|basic render|softpipe/i.test(name); };
let soft: boolean | undefined;
function model<T>(key: string, make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) { soft ??= softGL(); p = soft ? make('CPU') : make('GPU').catch(() => make('CPU')); p.catch(() => cache.delete(key)); cache.set(key, p); }
  return p;
}
export async function load(mode: Mode, q: Quality): Promise<Models> {
  files ??= FilesetResolver.forVisionTasks('./wasm');
  const fs = await files, base = (f: string, delegate: 'GPU' | 'CPU') => ({ modelAssetPath: `./models/${f}.task`, delegate });
  const variant = q === 'precise' ? 'heavy' : 'full', m: Models = {};
  if (wants(mode, 'b') || wants(mode, 'h')) {
    m.pose = await model('pose' + variant, d => PoseLandmarker.createFromOptions(fs, { baseOptions: base('pose_landmarker_' + variant, d), runningMode: 'VIDEO' }));
    if (wants(mode, 'h')) m.hand = await model('hand', d => HandLandmarker.createFromOptions(fs, { baseOptions: base('hand_landmarker', d), runningMode: 'IMAGE', numHands: 2, minHandDetectionConfidence: 0.35 }));
  }
  if (wantsFace(mode)) m.face = await model('face', d => FaceLandmarker.createFromOptions(fs, { baseOptions: base('face_landmarker', d), runningMode: 'IMAGE', outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }));
  return m;
}

const crops = new Map<string, HTMLCanvasElement>();
/** Square crop around a point, enlarged: small hands and faces are read much better this way. */
function crop(src: Img, id: string, cx: number, cy: number, side: number, out: number) {
  let c = crops.get(id); if (!c) { c = document.createElement('canvas'); crops.set(id, c); }
  c.width = c.height = out;
  const g = c.getContext('2d', { willReadFrequently: false })!;
  g.fillStyle = '#808080'; g.fillRect(0, 0, out, out);
  g.drawImage(src, cx - side / 2, cy - side / 2, side, side, 0, 0, out, out);
  return { c, map: (p: Pt) => ({ x: (cx - side / 2 + p.x * side) / src.width, y: (cy - side / 2 + p.y * side) / src.height, z: p.z * side }) };
}

export class Cancelled extends Error {}
export interface Progress { done: number; total: number; canvas: Img; points: { x: number; y: number }[]; face: boolean }
interface Spot { x: number; y: number; s: number }
/** What the previous image taught us: where the face and the hands were. */
export interface Trail { face: Spot | null; hands: (Spot & { age: number } | null)[] }
export const newTrail = (): Trail => ({ face: null, hands: [null, null] });
let clock = 0; // the pose model follows one person through time, so its clock only ever goes forward
/** Forget the person of the previous video: an empty image makes the model search again. */
export function newVideo(m: Models) { clock += 5000; const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d')!.fillRect(0, 0, 64, 64); m.pose?.detectForVideo(c, clock); }

export function emptyTake(n: number, fps: number, aspect: number, mode: Mode, name: string): Take {
  return { id: newId(), name, mode, fps, n, aspect, smooth: 1, body: track(n, 99), vis: track(n, 33), body2: track(n, 66), root: track(n, 3), hands: [track(n, 63), track(n, 63)], hands2: [track(n, 42), track(n, 42)], bs: track(n, NB), head: track(n, 4), facePts: track(n, NF * 3), close: new Uint8Array(n) };
}

/** Analyses one image into frame i of the take. Exported for the live preview. */
export function analyzeFrame(img: Img, m: Models, take: Take, i: number, trail: Trail) {
  const W = img.width, H = img.height, dots: { x: number; y: number }[] = [];
  let head: Spot | null = null, close = !m.pose, tiny = false;
  if (m.pose) {
    const r = m.pose.detectForVideo(img, clock += 1000 / take.fps), l = r.landmarks[0] as Pt[] | undefined, w = r.worldLandmarks[0] as Pt[] | undefined;
    if (l && w) {
      take.body.ok[i] = take.vis.ok[i] = take.body2.ok[i] = 1;
      l.forEach((p, k) => {
        const inside = p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1.02;
        take.body.d.set([w[k].x, -w[k].y, -w[k].z], (i * 33 + k) * 3);
        take.vis.d[i * 33 + k] = inside ? p.visibility ?? 1 : 0;
        take.body2.d.set([p.x, p.y], (i * 33 + k) * 2);
        if (inside && (p.visibility ?? 1) > 0.5) dots.push(p);
      });
      const d = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
      const faceH = Math.max(d(l[7], l[8]) * 1.35, d({ ...l[0] }, { x: (l[11].x + l[12].x) / 2, y: (l[11].y + l[12].y) / 2, z: 0 }) * 0.95);
      close = faceH > 0.24 * Math.min(H, W * 1.2); tiny = faceH < 44; // a face of a few dots gives made-up expressions
      head = { x: ((l[7].x + l[8].x) / 2 * 0.5 + l[0].x * 0.5) * W, y: l[0].y * H, s: faceH * 2.1 };
      if (m.hand) {
        const got: { s: number; miss: number; pts: Pt[]; size: number }[] = [];
        for (const s of [0, 1]) {
          const wr = l[15 + s], el = l[13 + s], ix = l[19 + s], pk = l[17 + s], was = trail.hands[s], scale = Math.max(d(wr, el), d(l[11], l[12]) * 0.7, faceH * 0.9), spots: Spot[] = [];
          if ((wr.visibility ?? 1) >= 0.3 && wr.x >= 0 && wr.x <= 1 && wr.y >= 0 && wr.y <= 1) spots.push({ x: (wr.x * 0.4 + (ix.x + pk.x) * 0.3) * W, y: (wr.y * 0.4 + (ix.y + pk.y) * 0.3) * H, s: scale * 1.5 });
          if (was) spots.push(was); // the wrist is hidden or badly placed: look again where the hand was
          let hit = false;
          for (const [t, at] of spots.entries()) {
            const c = crop(img, 'hand', at.x, at.y, at.s, 384), hr = m.hand.detect(c.c), ref = t < spots.length - 1 || !was ? { x: wr.x * W, y: wr.y * H } : was;
            let best = -1, bd = 0.6;
            hr.landmarks.forEach((hl, k) => {
              const q = c.map(hl[ref === was ? 9 : 0]), dist = Math.hypot(q.x * W - ref.x, q.y * H - ref.y) / scale + (hr.handedness[k][0].categoryName === (s ? 'Right' : 'Left') ? 0 : 0.35);
              if (dist < bd) { bd = dist; best = k; }
            });
            if (best < 0) continue;
            const pts = hr.landmarks[best].map(p => c.map(p)), xs = pts.map(p => p.x * W), ys = pts.map(p => p.y * H), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), size = Math.max(x1 - x0, y1 - y0);
            put(take, i, s, hr.worldLandmarks[best], pts); got.push({ s, miss: bd, pts, size });
            trail.hands[s] = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, s: size * 2.2, age: 0 }; hit = true; break;
          }
          if (!hit && was && ++was.age > 4) trail.hands[s] = null;
        }
        if (got.length < 2 && Math.max(faceH, (trail.face?.s ?? 0) / 1.8) > 0.1 * H && i % 3 === 0) { // close to the camera the body model often misplaces the wrists: search the whole picture
          const c = crop(img, 'hand', W / 2, H / 2, Math.max(W, H), 640), hr = m.hand.detect(c.c);
          hr.landmarks.forEach((hl, k) => {
            const pts = hl.map(p => c.map(p)), xs = pts.map(p => p.x * W), ys = pts.map(p => p.y * H), x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2, size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
            if (got.some(g => d(g.pts[9], pts[9]) < size * 0.5)) return;
            const side = hr.handedness[k][0].categoryName === 'Right' ? 1 : 0, s = got.some(g => g.s === side) ? 1 - side : side; if (got.some(g => g.s === s)) return;
            put(take, i, s, hr.worldLandmarks[k], pts); got.push({ s, miss: 1, pts, size }); trail.hands[s] = { x, y, s: size * 2.2, age: 0 };
          });
        }
        if (got.length === 2) { // one real hand must not drive both sides
          const [a, b] = got, far = a.pts.reduce((t, p, k) => t + d(p, b.pts[k]), 0) / 21;
          if (far < 0.2 * Math.max(a.size, b.size)) { const s = a.miss > b.miss ? a.s : b.s; take.hands[s].ok[i] = take.hands2[s].ok[i] = 0; trail.hands[s] = null; }
        }
        for (const g of got) if (take.hands[g.s].ok[i]) dots.push(...g.pts);
      }
    } else if (m.hand) { // no body in view, only hands
      const c = crop(img, 'hand', W / 2, H / 2, Math.max(W, H), 640), hr = m.hand.detect(c.c);
      hr.landmarks.forEach((hl, k) => { const s = hr.handedness[k][0].categoryName === 'Right' ? 1 : 0; if (take.hands[s].ok[i]) return; const pts = hl.map(p => c.map(p)); put(take, i, s, hr.worldLandmarks[k], pts); dots.push(...pts); });
    }
  }
  let found: Spot | null = null;
  if (m.face && !(take.mode === 'auto' && tiny && !trail.face)) {
    const full: Spot = { x: W / 2, y: H / 2, s: Math.max(W, H) };
    for (const at of [trail.face, head, ...(m.pose && head && !(close && i % 3 === 0) ? [] : [full])]) {
      if (!at) continue;
      const c = crop(img, 'face', at.x, at.y, at.s, at === full ? 640 : 448), r = m.face.detect(c.c), f = r.faceLandmarks[0]; if (!f) continue;
      take.bs.ok[i] = take.head.ok[i] = take.facePts.ok[i] = 1; const bs = take.bs.d.subarray(i * NB, i * NB + NB);
      for (const k of r.faceBlendshapes[0].categories) { const j = BI[k.categoryName as keyof typeof BI]; if (j !== undefined) bs[j] = k.score; }
      if (wants(take.mode, 't')) bs[BI.tongueOut] = tongue(c.c, f);
      new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(r.facialTransformationMatrixes[0].data))).toArray(take.head.d as unknown as number[], i * 4);
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      f.forEach((p, k) => { const q = c.map(p); take.facePts.d.set([q.x, q.y, q.z / H], (i * NF + k) * 3); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); if (k % 6 === 0) dots.push(q); });
      found = { x: (x0 + x1) / 2 * W, y: (y0 + y1) / 2 * H, s: Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.8 }; break;
    }
  }
  trail.face = found; take.close[i] = close || (!take.body.ok[i] && found) ? 1 : 0;
  return { dots, close: !!take.close[i], face: !!found };
}
function put(take: Take, i: number, s: number, world: Pt[], pts: Pt[]) {
  take.hands[s].ok[i] = take.hands2[s].ok[i] = 1;
  world.forEach((p, k) => take.hands[s].d.set([p.x, -p.y, -p.z], (i * 21 + k) * 3)); pts.forEach((p, k) => take.hands2[s].d.set([p.x, p.y], (i * 21 + k) * 2));
}

export async function analyzeVideo(video: Blob, mode: Mode, quality: Quality, name: string, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<Take> {
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack().catch(() => null);
    if (!vt) throw new Error('Ce fichier ne contient pas de vidéo lisible. Essaie un MP4, MOV ou WebM.');
    if (!(await vt.canDecode())) throw new Error('Cet appareil ne sait pas lire ce format vidéo (souvent du HEVC). Convertis-la en MP4 H.264, ou filme avec l’appli.');
    const models = await load(mode, quality); newVideo(models);
    // Hands and faces are cut out of this image, so it keeps the detail of a Full HD video.
    const first = await vt.getFirstTimestamp(), dur = (await vt.computeDuration()) - first, W0 = await width(vt), H0 = await height(vt), k = Math.min(1, 1920 / Math.max(W0, H0));
    const fps = 30, n = Math.max(1, Math.floor(dur * fps));
    if (n > fps * 600) throw new Error('Cette vidéo dure plus de 10 minutes. Coupe-la avant de l’importer.');
    const take = emptyTake(n, fps, W0 / H0, mode, name), trail = newTrail();
    const sink = new CanvasSink(vt, { width: Math.round(W0 * k), height: Math.round(H0 * k), fit: 'fill', poolSize: 2 });
    let i = 0, pause = performance.now(), last = -1, seen = 0;
    for await (const f of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, j) => first + j / fps))) {
      if (signal.aborted) throw new Cancelled();
      if (f && f.timestamp !== last) { // a webcam at 15 images per second gives each one twice: read it once, the gap is filled in smoothly
        last = f.timestamp; const r = analyzeFrame(f.canvas as Img, models, take, i, trail); if (seen++ % 3 === 0) onProgress({ done: i + 1, total: n, canvas: f.canvas as Img, points: r.dots, face: r.face });
      }
      i++;
      if (performance.now() - pause > 30) { await new Promise(r => setTimeout(r)); pause = performance.now(); }
    }
    return finish(take);
  } finally { input.dispose(); }
}
const width = async (t: { getDisplayWidth(): Promise<number> }) => t.getDisplayWidth();
const height = async (t: { getDisplayHeight(): Promise<number> }) => t.getDisplayHeight();

export function finish(take: Take): Take {
  const { n, fps } = take, seen = (t: { ok: Uint8Array }) => t.ok.reduce((a, b) => a + b, 0);
  take.close = majority(take.close, Math.round(fps * 0.35));
  take.root = rootMotion(take.body, take.vis, take.body2, take.aspect, fps);
  if (!legsSeen(take.vis)) for (let i = 0; i < n; i++) take.vis.d.fill(0, i * 33 + 23, i * 33 + 33); // invented hips and legs: the character stands
  if (take.mode !== 'auto' && wantsFace(take.mode)) take.hide = 'fet'.split('').filter(p => !take.mode.includes(p)).join('');
  if (seen(take.body) + seen(take.bs) + seen(take.hands[0]) + seen(take.hands[1]) < Math.min(4, n)) throw new Error(take.mode !== 'auto' && !/[bh]/.test(take.mode) ? 'Aucun visage trouvé dans la vidéo. Rapproche-toi ou choisis un autre mode.' : 'Personne n’a été trouvé dans la vidéo. Vérifie la lumière et le cadrage.');
  return take;
}
