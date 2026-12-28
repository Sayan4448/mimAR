import { Box3, Group, Object3D, type Mesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { arkitFace, Rig, type FaceDriver } from './retarget';
import { BI } from './types';

export interface AvatarInfo { id: string; name: string; file?: string; note: string; credit?: string }
export const AVATARS: AvatarInfo[] = [
  { id: 'mannequin', name: 'Mannequin', file: 'mannequin.glb', note: 'Corps et doigts, sans visage', credit: 'Quaternius, CC0' },
  { id: 'human', name: 'Humaine', file: 'human.glb', note: 'Le visage le plus fidèle', credit: 'TalkingHead / MPFB, CC0' },
  { id: 'anime', name: 'Manga', file: 'anime.vrm', note: 'Bouche, clignements, regard', credit: 'pixiv Inc., VRM Public License 1.0' },
  { id: 'robot', name: 'Robot', file: 'robot.glb', note: 'Corps et doigts, sans visage', credit: 'Tomás Laulhé (Quaternius), CC0' },
  { id: 'points', name: 'Points', note: 'Les points capturés, sans personnage' },
];
export interface Avatar { info: AvatarInfo; group: Group; rig: Rig; update(dt: number): void; settle(): void }

const sides = (f: (s: 'L' | 'R') => [string, string][]) => [...f('L'), ...f('R')];
const NAMES: Record<string, [string, string][]> = {
  human: [['hips', 'Hips'], ['spine', 'Spine'], ['chest', 'Spine1'], ['upperChest', 'Spine2'], ['neck', 'Neck'], ['head', 'Head'],
    ...sides(s => { const S = s === 'L' ? 'Left' : 'Right'; return [
      ...[['shoulder', 'Shoulder'], ['upperArm', 'Arm'], ['lowerArm', 'ForeArm'], ['hand', 'Hand'], ['upperLeg', 'UpLeg'], ['lowerLeg', 'Leg'], ['foot', 'Foot'], ['toes', 'ToeBase'], ['eye', 'Eye']].map(([a, b]) => [s + a, S + b] as [string, string]),
      ...['Thumb', 'Index', 'Middle', 'Ring', 'Little'].flatMap(f => [1, 2, 3].map(i => [s + f + i, S + 'Hand' + (f === 'Little' ? 'Pinky' : f) + i] as [string, string]))]; })],
  mannequin: [['hips', 'DEF-hips'], ['spine', 'DEF-spine.001'], ['chest', 'DEF-spine.002'], ['upperChest', 'DEF-spine.003'], ['neck', 'DEF-neck'], ['head', 'DEF-head'],
    ...sides(s => [
      ...[['shoulder', 'shoulder'], ['upperArm', 'upper_arm'], ['lowerArm', 'forearm'], ['hand', 'hand'], ['upperLeg', 'thigh'], ['lowerLeg', 'shin'], ['foot', 'foot'], ['toes', 'toe']].map(([a, b]) => [s + a, `DEF-${b}.${s}`] as [string, string]),
      ...[['Thumb', 'thumb'], ['Index', 'f_index'], ['Middle', 'f_middle'], ['Ring', 'f_ring'], ['Little', 'f_pinky']].flatMap(([f, b]) => [1, 2, 3].map(i => [s + f + i, `DEF-${b}.0${i}.${s}`] as [string, string]))])],
  robot: [['hips', 'Hips'], ['spine', 'Abdomen'], ['upperChest', 'Torso'], ['neck', 'Neck'], ['head', 'Head'],
    ...sides(s => ([['shoulder', 'Shoulder'], ['upperArm', 'UpperArm'], ['lowerArm', 'LowerArm'], ['hand', 'Palm2'], ['upperLeg', 'UpperLeg'], ['lowerLeg', 'LowerLeg'], ['foot', 'Foot'],
      ['Thumb1', 'Thumb'], ['Thumb2', 'Thumb2'], ['Index1', 'Index'], ['Index2', 'Index2'], ['Middle1', 'Middle1'], ['Middle2', 'Middle2'], ['Ring1', 'Ring1'], ['Ring2', 'Ring2']] as const).map(([a, b]) => [s + a, `${b}.${s}`] as [string, string]))],
};

export async function loadAvatar(id: string): Promise<Avatar> {
  const info = AVATARS.find(a => a.id === id)!, loader = new GLTFLoader();
  loader.register(p => new VRMLoaderPlugin(p));
  const gltf = await loader.loadAsync(`./avatars/${info.file}`), vrm = gltf.userData.vrm as VRM | undefined;
  const scene = vrm ? vrm.scene : gltf.scene, group = new Group();
  if (vrm) { VRMUtils.rotateVRM0(vrm); vrm.humanoid.autoUpdateHumanBones = false; }
  group.add(scene);
  scene.updateMatrixWorld(true);
  const h = new Box3().setFromObject(scene).getSize(scene.position.clone()).y;
  scene.scale.multiplyScalar(1.7 / h);
  group.updateMatrixWorld(true);
  scene.position.y -= new Box3().setFromObject(scene).min.y;
  group.updateMatrixWorld(true);
  scene.traverse(o => { const m = o as Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });

  const names = new Map<string, Object3D>();
  if (vrm) for (const n of Object.keys(vrm.humanoid.humanBones)) {
    const o = vrm.humanoid.getRawBoneNode(n as 'hips'); if (!o) continue;
    const m = /^(left|right)(.+)$/.exec(n);
    if (!m) { names.set(n, o); continue; }
    const part = m[2].replace('ThumbMetacarpal', 'Thumb1').replace('ThumbProximal', 'Thumb2').replace('ThumbDistal', 'Thumb3').replace('Proximal', '1').replace('Intermediate', '2').replace('Distal', '3');
    names.set(m[1][0].toUpperCase() + (/\d$/.test(part) ? part : part[0].toLowerCase() + part.slice(1)), o);
  } else for (const [ours, theirs] of NAMES[id]) {
    const o = scene.getObjectByName(theirs.replace(/\./g, '')); if (o) names.set(ours, o); // three drops the dots
  }
  if (id === 'robot') for (const s of ['L', 'R']) { // its fingers hang off three separate palm bones: gather them under one hand
    const hand = names.get(s + 'hand')!; for (const n of ['Palm1', 'Palm3', 'Thumb']) { const o = scene.getObjectByName(n + s); if (o) hand.attach(o); }
  }
  return { info, group, rig: new Rig(group, names, vrm ? vrmFace(vrm) : arkitFace(scene), vrm ? 0.45 : 1), update: dt => vrm?.update(dt), settle: () => vrm?.springBoneManager?.reset() };
}

/** VRM characters have a handful of expressions instead of ARKit's 51: approximate. */
function vrmFace(vrm: VRM): FaceDriver {
  const e = vrm.expressionManager!;
  return { apply(b) {
    const g = (n: keyof typeof BI) => b[BI[n]], smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2, open = Math.min(1, g('jawOpen') * 1.6 + (g('mouthUpperUpLeft') + g('mouthUpperUpRight')) * 0.12), round = Math.max(g('mouthPucker'), g('mouthFunnel'));
    const blink = (x: number) => Math.min(1, Math.max(0, (x - 0.15) * 1.7));
    e.setValue('blinkLeft', blink(g('eyeBlinkLeft'))); e.setValue('blinkRight', blink(g('eyeBlinkRight')));
    e.setValue('aa', open * (1 - round * 0.7)); e.setValue('ou', round * 0.8);
    e.setValue('ih', Math.min(1, (g('mouthStretchLeft') + g('mouthStretchRight')) / 2) * (1 - open));
    e.setValue('relaxed', smile * 0.8);
    e.setValue('sad', Math.min(1, (g('mouthFrownLeft') + g('mouthFrownRight')) / 2 * 1.2) * (1 - smile));
    e.setValue('angry', Math.max(0, (g('browDownLeft') + g('browDownRight')) / 2 - 0.25) * 0.8);
    e.setValue('surprised', Math.max(0, g('browInnerUp') - 0.3) * 0.7);
  } };
}
export const materialsOf = (o: Object3D) => { const s = new Set<MeshStandardMaterial>(); o.traverse(x => { const m = (x as Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach(k => s.add(k as MeshStandardMaterial)); }); return s; };
