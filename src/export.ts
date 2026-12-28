import { choose, toast } from './ui';
import { AnimationClip, Group, Mesh, MeshStandardMaterial, NumberKeyframeTrack, Object3D, QuaternionKeyframeTrack, SphereGeometry, Vector3, VectorKeyframeTrack, type Bone, type KeyframeTrack, type MeshBasicMaterial } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { Capacitor } from '@capacitor/core';
import { loadAvatar } from './avatars';
import type { Composer } from './compose';
import { BODY_POINTS, COLORS, roomPoints } from './stage';
import { BS } from './types';

const HAND = ['poignet', ...['pouce', 'index', 'majeur', 'annulaire', 'auriculaire'].flatMap(f => [1, 2, 3, 4].map(i => f + i))];
const BODY: Record<number, string> = { 0: 'nez', 7: 'oreille_G', 8: 'oreille_D', 11: 'epaule_G', 12: 'epaule_D', 13: 'coude_G', 14: 'coude_D', 15: 'poignet_G', 16: 'poignet_D', 23: 'hanche_G', 24: 'hanche_D', 25: 'genou_G', 26: 'genou_D', 27: 'cheville_G', 28: 'cheville_D', 29: 'talon_G', 30: 'talon_D', 31: 'orteil_G', 32: 'orteil_D' };
/** One face point in four is plenty as Blender empties. */
const FACE = Array.from({ length: 120 }, (_, i) => i * 4).filter(i => i < 478);

type Tick = (f: number) => void;
const breathe = () => new Promise(r => setTimeout(r));
/** Does this channel ever leave its rest value? (Constant but away from rest still needs keys.) */
const moves = (v: Float32Array, rest: number[]) => v.some((x, i) => Math.abs(x - rest[i % rest.length]) > 1e-5);

/** Skinned character + skeleton keys + shape keys, as one .glb Blender opens directly. */
export async function characterGLB(id: string, c: Composer, dur: number, fps: number, tick: Tick): Promise<Blob> {
  const av = await loadAvatar(id), n = Math.max(2, Math.floor(dur * fps) + 1), times = Float32Array.from({ length: n }, (_, i) => i / fps);
  const bones: Object3D[] = [], morphs: Mesh[] = [], hips = av.rig.b.get('hips')!.o;
  const driven = new Set([...av.rig.b.values()].map(b => b.o));
  av.group.traverse(o => { if ((o as Bone).isBone || driven.has(o)) bones.push(o); if ((o as Mesh).morphTargetInfluences?.length) morphs.push(o as Mesh); });
  const rot = bones.map(() => new Float32Array(n * 4)), pos = new Float32Array(n * 3), mor = morphs.map(m => new Float32Array(n * m.morphTargetInfluences!.length));
  const rest = bones.map(b => b.quaternion.clone()), restPos = hips.position.clone();
  av.rig.apply(c.at(0)); av.settle();
  for (let i = 0; i < n; i++) {
    av.rig.apply(c.at(i / fps)); av.update(1 / fps);
    bones.forEach((b, k) => b.quaternion.toArray(rot[k] as unknown as number[], i * 4)); hips.position.toArray(pos as unknown as number[], i * 3);
    morphs.forEach((m, k) => mor[k].set(m.morphTargetInfluences!, i * m.morphTargetInfluences!.length));
    if (i % 20 === 0) { tick(i / n * 0.8); await breathe(); }
  }
  av.rig.reset(); bones.forEach((b, k) => b.quaternion.copy(rest[k])); hips.position.copy(restPos); morphs.forEach(m => m.morphTargetInfluences!.fill(0));
  const tracks: KeyframeTrack[] = [new VectorKeyframeTrack(hips.uuid + '.position', times, pos)];
  bones.forEach((b, k) => { if (driven.has(b) || moves(rot[k], rest[k].toArray())) tracks.push(new QuaternionKeyframeTrack(b.uuid + '.quaternion', times, rot[k])); });
  morphs.forEach((m, k) => { if (moves(mor[k], [0])) tracks.push(new NumberKeyframeTrack(m.uuid + '.morphTargetInfluences', times, mor[k])); });
  // Plain materials: Blender doesn't know the manga shader. Extension data from the source file is dropped too.
  const helpers: Object3D[] = [];
  av.group.traverse(o => {
    o.userData = {}; const m = o as Mesh;
    if (!m.isMesh) return;
    if (m.name.endsWith('(Outline)')) { helpers.push(m); return; }
    const conv = (x: MeshStandardMaterial | MeshBasicMaterial) => x.type === 'MeshStandardMaterial' || x.type === 'MeshPhysicalMaterial' ? x : new MeshStandardMaterial({ name: x.name, map: x.map, color: x.color, transparent: x.transparent, alphaTest: x.alphaTest, side: x.side, roughness: 0.9, metalness: 0 });
    if (Array.isArray(m.material)) { // toon outline duplicates every group: keep the first material only
      m.geometry = m.geometry.clone(); m.geometry.clearGroups(); m.material = m.material[0];
    }
    m.material = conv(m.material as MeshStandardMaterial);
  });
  helpers.forEach(h => h.removeFromParent());
  return write(av.group, new AnimationClip('Mime', dur, tracks));
}

/** The raw captured points as animated named objects, FreeMoCap style. */
export async function pointsGLB(c: Composer, dur: number, fps: number, tick: Tick): Promise<Blob> {
  const n = Math.max(2, Math.floor(dur * fps) + 1), times = Float32Array.from({ length: n }, (_, i) => i / fps), root = new Group(); root.name = 'Points';
  const mk = (names: string[], color: string, r: number) => { const g = new SphereGeometry(r, 8, 6), m = new MeshStandardMaterial({ color, name: names[0] }); return names.map(x => { const o = new Mesh(g, m); o.name = x; root.add(o); return { o, d: new Float32Array(n * 3), seen: false }; }); };
  const b = mk(BODY_POINTS.map(i => BODY[i]), COLORS.body, 0.02), h = ['G', 'D'].map(s => mk(HAND.map(x => `main_${x}_${s}`), COLORS.hands, 0.006)), f = mk(FACE.map(i => 'visage_' + i), COLORS.face, 0.002);
  const put = (t: typeof b, v: (Vector3 | undefined)[] | null, i: number) => t.forEach((x, k) => { const q = v?.[k]; if (q) { q.toArray(x.d as unknown as number[], i * 3); if (!x.seen) for (let j = 0; j < i; j++) x.d.copyWithin(j * 3, i * 3, i * 3 + 3); x.seen = true; } else if (i) x.d.copyWithin(i * 3, i * 3 - 3, i * 3); });
  for (let i = 0; i < n; i++) {
    const r = roomPoints(c.at(i / fps));
    put(b, BODY_POINTS.map(k => r.body[k]), i); h.forEach((t, s) => put(t, r.hands[s], i)); put(f, r.face && FACE.map(k => r.face![k]), i);
    if (i % 60 === 0) { tick(i / n * 0.9); await breathe(); }
  }
  const all = [...b, ...h.flat(), ...f]; all.filter(x => !x.seen).forEach(x => x.o.removeFromParent());
  return write(root, new AnimationClip('Mime', dur, all.filter(x => x.seen).map(x => { x.o.position.fromArray(x.d as unknown as number[]); return new VectorKeyframeTrack(x.o.uuid + '.position', times, x.d); })));
}
const write = async (o: Object3D, clip: AnimationClip) => new Blob([await new GLTFExporter().parseAsync(o, { binary: true, animations: [clip], onlyVisible: false }) as ArrayBuffer], { type: 'model/gltf-binary' });

export async function csv(c: Composer, dur: number, fps: number): Promise<Blob> {
  const head = ['temps', ...BODY_POINTS.flatMap(i => ['x', 'y', 'z'].map(a => `${BODY[i]}_${a}`)), ...['G', 'D'].flatMap(s => HAND.flatMap(h => ['x', 'y', 'z'].map(a => `main_${h}_${s}_${a}`))), ...BS], rows = [head.join(',')];
  const xyz = (v?: Vector3) => v ? [v.x, v.y, v.z].map(x => x.toFixed(4)) : ['', '', ''];
  for (let i = 0; i <= dur * fps; i++) { const p = c.at(i / fps), r = roomPoints(p); rows.push([(i / fps).toFixed(4), ...BODY_POINTS.flatMap(k => xyz(r.body[k])), ...[0, 1].flatMap(s => HAND.flatMap((_, k) => xyz(r.hands[s]?.[k]))), ...[...p.bs].map(x => p.faceW ? x.toFixed(4) : '')].join(',')); if (i % 60 === 0) await breathe(); }
  return new Blob([rows.join('\n')], { type: 'text/csv' });
}

/** On a phone: keep the file there, or send it elsewhere (Drive, a message, the PC). */
const keepHere = (name: string) => choose('Où mettre ce fichier ?', name, 'Sur ce téléphone', 'Envoyer ailleurs');
export async function saveFile(name: string, blob: Blob) {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem'), { Share } = await import('@capacitor/share');
    const write = async (directory: typeof Directory.Cache | typeof Directory.Documents, path: string) => {
      let uri = ''; const CH = 3 * 512 * 1024; // written in pieces: a whole base64 string of a big model could run out of memory
      for (let o = 0; o < blob.size || o === 0; o += CH) {
        const data = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(',')[1] ?? ''); r.onerror = () => ko(r.error); r.readAsDataURL(blob.slice(o, o + CH)); });
        if (o === 0) uri = (await Filesystem.writeFile({ path, data, directory, recursive: true })).uri; else await Filesystem.appendFile({ path, data, directory });
      }
      return uri;
    };
    if (await keepHere(name)) {
      // Android 10 has no shared Documents folder for apps: fall through to the share sheet, which always works
      const dot = name.lastIndexOf('.'), stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
      const done = await write(Directory.Documents, `Mime/${name.slice(0, dot)} ${stamp}${name.slice(dot)}`).then(() => true, () => false);
      if (done) { toast('Enregistré sur le téléphone, dans Documents, dossier Mime.'); return; }
    }
    const uri = await write(Directory.Cache, name);
    await Share.share({ title: name, files: [uri], dialogTitle: 'Enregistrer ou envoyer' }).catch(e => { if (!/cancel/i.test(String(e?.message))) throw e; });
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
