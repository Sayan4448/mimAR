/** 'auto', or the letters of the ticked parts: b(ody) h(ands) f(ace) e(yes) t(ongue), in that order. */
export type Mode = string;
export type Lane = 'body' | 'hands' | 'face';
export type Quality = 'fast' | 'precise';

export const PARTS: { id: string; name: string; lane: Lane }[] = [
  { id: 'b', name: 'Corps', lane: 'body' }, { id: 'h', name: 'Doigts', lane: 'hands' }, { id: 'f', name: 'Visage', lane: 'face' }, { id: 'e', name: 'Yeux', lane: 'face' }, { id: 't', name: 'Langue', lane: 'face' },
];
export const wants = (m: Mode, part: string) => m === 'auto' || m.includes(part);
export const wantsFace = (m: Mode) => m === 'auto' || /[fet]/.test(m);
export const lanesOf = (m: Mode): Lane[] => [...new Set(PARTS.filter(p => wants(m, p.id)).map(p => p.lane))];
/** Names used by version 0.1, still found in saved projects and sent by phones that weren't updated. */
const OLD: Record<string, Mode> = { face: 'fe', faceHands: 'hfe', body: 'bh', full: 'bhfe' };
export const parseMode = (s: unknown): Mode => { const m = OLD[String(s)] ?? String(s); return /^b?h?f?e?t?$/.test(m) && m ? m : 'auto'; };
/** The closest 0.1 mode, for a PC that wasn't updated. */
export const oldMode = (m: Mode) => m === 'auto' ? m : m.includes('b') ? wantsFace(m) ? 'full' : 'body' : m.includes('h') ? wantsFace(m) ? 'faceHands' : 'body' : 'face';

// The ARKit blendshapes MediaPipe outputs, in a fixed storage order. tongueOut is ours; takes made before it hold only the first 51.
export const BS = ['browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut'] as const;
export const BI = Object.fromEntries(BS.map((n, i) => [n, i])) as Record<(typeof BS)[number], number>;
export const NB = BS.length, NP = 33, NH = 21, NF = 478;
/** Which part of the face each channel belongs to: e(yes), t(ongue) or f(ace). */
export const PART_OF = BS.map(n => n === 'tongueOut' ? 't' : /^eye/.test(n) ? 'e' : 'f');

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
  close: Uint8Array; // 1 where the face was in the foreground
  hide?: string; // captured but switched off: letters among f, e, t
}
export interface Clip { id: string; take: string; start: number; in: number; out: number }
export interface Retouch { id: string; start: number; end: number; v: RetouchValues }
export interface RetouchValues { eyeX: number; eyeY: number; mouthX: number; mouthOpen: number; smile: number; brows: number; lids: number; pucker: number; headYaw: number; headPitch: number; tongue: number; mouthHold: number }
export const NO_RETOUCH: RetouchValues = { eyeX: 0, eyeY: 0, mouthX: 0, mouthOpen: 0, smile: 0, brows: 0, lids: 0, pucker: 0, headYaw: 0, headPitch: 0, tongue: 0, mouthHold: 0 };

export interface Project { id: string; name: string; lanes: Record<Lane, Clip[]>; retouches: Retouch[]; avatar: string }
export const emptyProject = (name = 'Projet'): Project => ({ id: newId(), name, lanes: { body: [], hands: [], face: [] }, retouches: [], avatar: '' });
export const newId = () => crypto.randomUUID().slice(0, 8);
