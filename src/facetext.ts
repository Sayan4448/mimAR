// The face as plain text, so that a person or an AI can change it on an existing animation without capturing again.
import { BI, newId, NO_RETOUCH, type Retouch, type RetouchValues } from './types';
import type { Composer } from './compose';

/** Name in the text -> value, lowest, meaning. */
const WORDS: Record<string, [keyof RetouchValues, number, string]> = {
  regard_x: ['eyeX', -1, 'yeux : -1 gauche de l’écran, 1 droite'], regard_y: ['eyeY', -1, 'yeux : -1 bas, 1 haut'],
  remplacer_bouche: ['mouthHold', 0, '1 = oublier la bouche captée et n’utiliser que les valeurs de la retouche ; 0 = les ajouter à la bouche captée'],
  bouche_ouverte: ['mouthOpen', 0, '0 fermée, 1 grande ouverte'], bouche_x: ['mouthX', -1, 'décalage de la bouche'], sourire: ['smile', -1, '-1 triste, 1 grand sourire'], bouche_en_avant: ['pucker', 0, '1 = bisou, « ou »'], langue: ['tongue', 0, '1 = langue tirée'],
  sourcils: ['brows', -1, '-1 froncés, 1 levés'], paupieres: ['lids', -1, '-1 yeux écarquillés, 1 fermés'], tete_tournee: ['headYaw', -1, '-1 gauche de l’écran, 1 droite'], tete_levee: ['headPitch', -1, '-1 vers le bas, 1 vers le haut'],
};
const r2 = (x: number) => Math.round(x * 100) / 100;

export function faceToText(c: Composer, dur: number): string {
  const kept = c.project.retouches, seen: Record<string, number>[] = [], step = Math.max(0.2, dur / 150);
  c.project.retouches = [];
  try { for (let t = 0; t <= dur; t += step) { const b = c.at(t).bs, g = (a: keyof typeof BI, z: keyof typeof BI) => (b[BI[a]] + b[BI[z]]) / 2; seen.push({ t: r2(t), bouche_ouverte: r2(b[BI.jawOpen]), sourire: r2(g('mouthSmileLeft', 'mouthSmileRight') - g('mouthFrownLeft', 'mouthFrownRight')), bouche_en_avant: r2(b[BI.mouthPucker]), langue: r2(b[BI.tongueOut]), regard_x: r2(g('eyeLookOutLeft', 'eyeLookInRight') - g('eyeLookInLeft', 'eyeLookOutRight')), regard_y: r2(g('eyeLookUpLeft', 'eyeLookUpRight') - g('eyeLookDownLeft', 'eyeLookDownRight')), paupieres: r2(g('eyeBlinkLeft', 'eyeBlinkRight')) }); } }
  finally { c.project.retouches = kept; }
  const list = kept.map(r => ({ debut: r2(r.start), fin: r2(r.end), ...Object.fromEntries(Object.entries(WORDS).filter(([, [k]]) => r.v[k]).map(([w, [k]]) => [w, r2(r.v[k])])) }));
  const lines = (xs: object[]) => '[\n' + xs.map(x => '    ' + JSON.stringify(x)).join(',\n') + '\n  ]';
  return `Voici le visage d’une animation, exporté de l’application Mime.
Change seulement la liste "retouches" selon ma demande, puis renvoie-moi le bloc JSON avec "mime_visage" et "retouches".
Une retouche agit de "debut" à "fin", en secondes. Tu peux en mettre plusieurs. Les valeurs vont de -1 à 1, ou de 0 à 1 ; celles que tu n’écris pas valent 0.
${Object.entries(WORDS).map(([w, [, lo, d]]) => `- ${w} (${lo} à 1) : ${d}`).join('\n')}
"capture" montre ce que la caméra a vu : c’est pour t’aider, ne le renvoie pas.

{
  "mime_visage": 1,
  "duree": ${r2(dur)},
  "retouches": ${list.length ? lines(list) : '[]'},
  "capture": ${lines(seen)}
}

Ma demande : `;
}

/** Reads the answer, even with sentences around the JSON. Unknown names are refused, so a typo doesn't pass silently. */
export function textToFace(text: string, dur: number): Retouch[] {
  // answers come wrapped in sentences, which may hold braces too: take the object that holds the list
  const near = text.lastIndexOf('{', Math.max(0, text.indexOf('"retouches"'))), a = near < 0 ? text.indexOf('{') : near; let o: { retouches?: unknown } | undefined;
  for (let z = text.lastIndexOf('}'), n = 0; !o && a >= 0 && z > a && n < 200; z = text.lastIndexOf('}', z - 1), n++) try { o = JSON.parse(text.slice(a, z + 1)); } catch { /* shorter */ }
  if (!o) { throw new Error('Je ne trouve pas de bloc JSON complet dans ce texte. Colle toute la réponse de l’IA.'); }
  if (!Array.isArray(o.retouches)) throw new Error('Il manque la liste « retouches » dans ce texte.');
  return o.retouches.slice(0, 500).map((r: Record<string, unknown>, i) => {
    const n = `Retouche ${i + 1} : `; if (!r || typeof r !== 'object') throw new Error(n + 'elle est vide ou mal écrite.');
    const num = (k: string) => { const x = r[k]; if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${n}« ${k} » doit être un nombre.`); return x; };
    const start = Math.max(0, num('debut')), end = Math.min(dur, num('fin')), v = { ...NO_RETOUCH };
    if (end - start < 0.05) throw new Error(`${n}elle finit avant de commencer, ou tombe après la fin (${r2(dur)} s).`);
    for (const k of Object.keys(r)) { if (k === 'debut' || k === 'fin') continue; const w = Object.hasOwn(WORDS, k) ? WORDS[k] : undefined; if (!w) throw new Error(`${n}je ne connais pas « ${k} ».`); v[w[0]] = Math.max(w[1], Math.min(1, num(k))); }
    return { id: newId(), start, end, v };
  });
}
