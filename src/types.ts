export type Mode = 'auto' | 'face' | 'faceHands' | 'body' | 'full';
export type Lane = 'body' | 'hands' | 'face';
export type Quality = 'fast' | 'precise';

export const MODES: { id: Mode; name: string; help: string; lanes: Lane[] }[] = [
  { id: 'auto', name: 'Auto', help: 'De près : ton visage. De loin : ton corps et tes doigts. Ça bascule tout seul pendant la prise.', lanes: ['body', 'hands', 'face'] },
  { id: 'face', name: 'Visage', help: 'Seulement le visage, avec le plus de détail.', lanes: ['face'] },
  { id: 'faceHands', name: 'Visage + doigts', help: 'Cadre ton buste : visage précis et doigts suivis.', lanes: ['face', 'hands'] },
  { id: 'body', name: 'Corps + doigts', help: 'Cadre-toi en pied. Le visage est ignoré.', lanes: ['body', 'hands'] },
  { id: 'full', name: 'Tout', help: 'Corps, doigts et visage en même temps. Plus long à calculer.', lanes: ['body', 'hands', 'face'] },
];

// The ARKit blendshapes MediaPipe outputs, in a fixed storage order.
export const BS = ['browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight'] as const;
export const BI = Object.fromEntries(BS.map((n, i) => [n, i])) as Record<(typeof BS)[number], number>;
export const NB = BS.length, NP = 33, NH = 21, NF = 478;

/** One channel sampled at every frame: `d` holds n*k floats, `ok` says whether the frame was really seen. */
export interface Track { k: number; d: Float32Array; ok: Uint8Array }

/**
 * Axes: metres, x = the person's left when facing the camera, y up, z towards the camera.
 * `*2` tracks are image positions (0..1).
 */
export interface Take {
  id: string; name: string; mode: Mode; fps: number; n: number; aspect: number; smooth: number;
  body: Track; vis: Track; body2: Track; root: Track; // root = x, jump height, z
  hands: [Track, Track]; hands2: [Track, Track]; // [left, right]
  bs: Track; head: Track; facePts: Track;
  close: Uint8Array; // auto mode: 1 where the face was in the foreground
}
export interface Clip { id: string; take: string; start: number; in: number; out: number }
export interface Retouch { id: string; start: number; end: number; v: RetouchValues }
export interface RetouchValues { eyeX: number; eyeY: number; mouthX: number; mouthOpen: number; smile: number; brows: number; lids: number; pucker: number; headYaw: number; headPitch: number }
export const NO_RETOUCH: RetouchValues = { eyeX: 0, eyeY: 0, mouthX: 0, mouthOpen: 0, smile: 0, brows: 0, lids: 0, pucker: 0, headYaw: 0, headPitch: 0 };

export interface Project { lanes: Record<Lane, Clip[]>; retouches: Retouch[]; avatar: string }
export const emptyProject = (): Project => ({ lanes: { body: [], hands: [], face: [] }, retouches: [], avatar: '' });
export const newId = () => crypto.randomUUID().slice(0, 8);
