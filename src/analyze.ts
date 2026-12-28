// Video -> Take, with MediaPipe. Everything runs on the device; the video is only read, never stored.
import { FaceLandmarker, FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { Matrix4, Quaternion } from 'three';
import { BI, NB, NF, newId, type Mode, type Quality, type Take } from './types';
import { majority, rootMotion, track } from './process';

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
  if (mode !== 'face') {
    m.pose = await model('pose' + variant, d => PoseLandmarker.createFromOptions(fs, { baseOptions: base('pose_landmarker_' + variant, d), runningMode: 'IMAGE' }));
    m.hand = await model('hand', d => HandLandmarker.createFromOptions(fs, { baseOptions: base('hand_landmarker', d), runningMode: 'IMAGE', numHands: 2, minHandDetectionConfidence: 0.35 }));
  }
  if (mode !== 'body') m.face = await model('face', d => FaceLandmarker.createFromOptions(fs, { baseOptions: base('face_landmarker', d), runningMode: 'IMAGE', outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }));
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
export interface Progress { done: number; total: number; canvas: Img; points: { x: number; y: number }[]; close: boolean }

export function emptyTake(n: number, fps: number, aspect: number, mode: Mode, name: string): Take {
  return { id: newId(), name, mode, fps, n, aspect, smooth: 1, body: track(n, 99), vis: track(n, 33), body2: track(n, 66), root: track(n, 3), hands: [track(n, 63), track(n, 63)], hands2: [track(n, 42), track(n, 42)], bs: track(n, NB), head: track(n, 4), facePts: track(n, NF * 3), close: new Uint8Array(n) };
}

/** Analyses one image into frame i of the take. Exported for the live preview. */
export function analyzeFrame(img: Img, m: Models, take: Take, i: number, prevFace: { x: number; y: number; s: number } | null) {
  const W = img.width, H = img.height, dots: { x: number; y: number }[] = [];
  let head: { x: number; y: number; s: number } | null = m.pose ? null : prevFace, close = !m.pose;
  if (m.pose) {
    const r = m.pose.detect(img), l = r.landmarks[0] as Pt[] | undefined, w = r.worldLandmarks[0] as Pt[] | undefined;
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
      close = faceH > 0.24 * Math.min(H, W * 1.2);
      head = { x: ((l[7].x + l[8].x) / 2 * 0.5 + l[0].x * 0.5) * W, y: l[0].y * H, s: faceH * 2.1 };
      if (m.hand) for (const s of [0, 1]) {
        const wr = l[15 + s], el = l[13 + s], ix = l[19 + s], pk = l[17 + s];
        if ((wr.visibility ?? 1) < 0.3 || wr.x < 0 || wr.x > 1 || wr.y < 0 || wr.y > 1) continue;
        const scale = Math.max(d(wr, el), d(l[11], l[12]) * 0.7, faceH * 0.9), side = scale * 1.5;
        const c = crop(img, 'hand', (wr.x * 0.4 + (ix.x + pk.x) * 0.3) * W, (wr.y * 0.4 + (ix.y + pk.y) * 0.3) * H, side, 320);
        const hr = m.hand.detect(c.c);
        let best = -1, bd = 0.6;
        hr.landmarks.forEach((hl, k) => {
          const q = c.map(hl[0]), dist = Math.hypot((q.x - wr.x) * W, (q.y - wr.y) * H) / scale + (hr.handedness[k][0].categoryName === (s ? 'Right' : 'Left') ? 0 : 0.35);
          if (dist < bd) { bd = dist; best = k; }
        });
        if (best < 0) continue;
        take.hands[s].ok[i] = take.hands2[s].ok[i] = 1;
        hr.worldLandmarks[best].forEach((p, k) => take.hands[s].d.set([p.x, -p.y, -p.z], (i * 21 + k) * 3));
        hr.landmarks[best].forEach((p, k) => { const q = c.map(p); take.hands2[s].d.set([q.x, q.y], (i * 21 + k) * 2); dots.push(q); });
      }
    } else if (take.mode === 'auto') { close = true; head = prevFace; } // a face filling the frame hides the body from the pose model
  }
  let found: typeof prevFace = null;
  if (m.face && (take.mode !== 'auto' || close)) {
    const full = !head, c = full ? crop(img, 'face', W / 2, H / 2, Math.max(W, H), 640) : crop(img, 'face', head!.x, head!.y, head!.s, 384);
    const r = m.face.detect(c.c), f = r.faceLandmarks[0];
    if (f) {
      take.bs.ok[i] = take.head.ok[i] = take.facePts.ok[i] = 1;
      for (const k of r.faceBlendshapes[0].categories) { const j = BI[k.categoryName as keyof typeof BI]; if (j !== undefined) take.bs.d[i * NB + j] = k.score; }
      new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(new Matrix4().fromArray(r.facialTransformationMatrixes[0].data))).toArray(take.head.d as unknown as number[], i * 4);
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      f.forEach((p, k) => { const q = c.map(p); take.facePts.d.set([q.x, q.y, q.z / H], (i * NF + k) * 3); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); if (k % 6 === 0) dots.push(q); });
      found = { x: (x0 + x1) / 2 * W, y: (y0 + y1) / 2 * H, s: Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.8 };
    }
  }
  if (take.mode === 'auto' && !found && !take.body.ok[i]) close = false;
  take.close[i] = close ? 1 : 0;
  return { dots, close, face: found };
}

export async function analyzeVideo(video: Blob, mode: Mode, quality: Quality, name: string, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<Take> {
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack().catch(() => null);
    if (!vt) throw new Error('Ce fichier ne contient pas de vidéo lisible. Essaie un MP4, MOV ou WebM.');
    if (!(await vt.canDecode())) throw new Error('Cet appareil ne sait pas lire ce format vidéo (souvent du HEVC). Convertis-la en MP4 H.264, ou filme avec l’appli.');
    const models = await load(mode, quality);
    const first = await vt.getFirstTimestamp(), dur = (await vt.computeDuration()) - first, W0 = await width(vt), H0 = await height(vt), k = Math.min(1, 1280 / Math.max(W0, H0));
    const fps = 30, n = Math.max(1, Math.floor(dur * fps));
    if (n > fps * 600) throw new Error('Cette vidéo dure plus de 10 minutes. Coupe-la avant de l’importer.');
    const take = emptyTake(n, fps, W0 / H0, mode, name);
    const sink = new CanvasSink(vt, { width: Math.round(W0 * k), height: Math.round(H0 * k), fit: 'fill', poolSize: 2 });
    let i = 0, face: { x: number; y: number; s: number } | null = null, pause = performance.now();
    for await (const f of sink.canvasesAtTimestamps(Array.from({ length: n }, (_, j) => first + j / fps))) {
      if (signal.aborted) throw new Cancelled();
      if (f) { const r = analyzeFrame(f.canvas as Img, models, take, i, face); face = r.face; if (i % 3 === 0) onProgress({ done: i + 1, total: n, canvas: f.canvas as Img, points: r.dots, close: r.close }); }
      i++;
      if (performance.now() - pause > 30) { await new Promise(r => setTimeout(r)); pause = performance.now(); }
    }
    return finish(take);
  } finally { input.dispose(); }
}
const width = async (t: { getDisplayWidth(): Promise<number> }) => t.getDisplayWidth();
const height = async (t: { getDisplayHeight(): Promise<number> }) => t.getDisplayHeight();

export function finish(take: Take): Take {
  const { n, fps } = take;
  if (take.mode === 'auto') {
    take.close = majority(take.close, Math.round(fps * 0.35));
    for (let i = 0; i < n; i++) if (!take.close[i]) take.bs.ok[i] = take.head.ok[i] = take.facePts.ok[i] = 0;
  }
  take.root = rootMotion(take.body, take.vis, take.body2, take.aspect, fps);
  const seen = (t: { ok: Uint8Array }) => t.ok.reduce((a, b) => a + b, 0);
  if (seen(take.body) + seen(take.bs) < Math.min(5, n)) throw new Error(take.mode === 'face' ? 'Aucun visage trouvé dans la vidéo. Rapproche-toi ou choisis un autre mode.' : 'Personne n’a été trouvé dans la vidéo. Vérifie la lumière et le cadrage.');
  return take;
}
