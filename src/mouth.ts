// The tongue, which MediaPipe's expression scores don't cover: read from the colours inside the open mouth.
import type { NormalizedLandmark } from '@mediapipe/tasks-vision';

const step = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
/** Mean colour of a small square, as [brightness, redness]. */
function look(d: ImageData, x: number, y: number, r: number): [number, number] {
  let R = 0, G = 0, B = 0, n = 0;
  for (let j = Math.max(0, Math.round(y - r)); j <= Math.min(d.height - 1, Math.round(y + r)); j++) for (let i = Math.max(0, Math.round(x - r)); i <= Math.min(d.width - 1, Math.round(x + r)); i++) { const o = (j * d.width + i) * 4; R += d.data[o]; G += d.data[o + 1]; B += d.data[o + 2]; n++; }
  if (!n) return [0, 0]; const s = R + G + B; return [s / n / 3, s ? R / s : 0];
}
export interface MouthLook { open: number; grid: [number, number][][] }
/** Colours across the opening (3 columns, 5 rows from upper to lower lip), relative to the skin of the cheeks. */
export function mouthLook(img: HTMLCanvasElement, f: NormalizedLandmark[]): MouthLook {
  const W = img.width, H = img.height, d = img.getContext('2d')!.getImageData(0, 0, W, H), p = (i: number) => [f[i].x * W, f[i].y * H];
  const wide = Math.hypot(p(61)[0] - p(291)[0], p(61)[1] - p(291)[1]), r = Math.max(1, wide / 30), cheeks = [50, 280, 205, 425].map(i => look(d, p(i)[0], p(i)[1], r * 2)), L = cheeks.reduce((a, c) => a + c[0], 0) / 4 || 1, K = cheeks.reduce((a, c) => a + c[1], 0) / 4;
  const cols = [[81, 178], [13, 14], [311, 402]].map(([a, b]) => { const [x0, y0] = p(a), [x1, y1] = p(b); return [0.15, 0.35, 0.55, 0.75, 0.9, 1.15, 1.4].map(v => { const c = look(d, x0 + (x1 - x0) * v, y0 + (y1 - y0) * v, r); return [c[0] / L, c[1] - K] as [number, number]; }); });
  return { open: Math.hypot(p(13)[0] - p(14)[0], p(13)[1] - p(14)[1]) / wide, grid: cols };
}
/** 0..1. Tongue out: from mid-mouth to past the lower lip the colour stays bright and pink, with no dark gap and no teeth in between. */
export function tongue(img: HTMLCanvasElement, f: NormalizedLandmark[]): number {
  const m = mouthLook(img, f); if (m.open < 0.1) return 0;
  const col = m.grid.map(c => Math.min(...c.slice(2, 6).map(([l, k]) => step(l, 0.4, 0.6) * step(k, 0.002, 0.022)))).sort((a, b) => b - a);
  return step(m.open, 0.1, 0.18) * (col[0] + col[1]) / 2; // two columns out of three: one can fall on a shine or a shadow
}
