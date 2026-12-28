// Phone -> PC over the local network. The PC shows a QR code; the phone sends its video there and forgets it.
import jsQR from 'jsqr';
import { oldMode, type Mode } from './types';

export interface Desktop {
  link(): Promise<{ urls: string[] }>;
  onIncoming(f: (v: { id: string; mode: Mode; name: string }) => void): void;
  onPhone(f: () => void): void;
  /** Colours of the window's own buttons. */
  theme(dark: boolean): void;
  /** Turns a .glb into a .blend with the Blender installed on this PC. */
  blend(glb: ArrayBuffer, name: string): Promise<{ state: 'saved' | 'cancelled' | 'missing' | 'failed'; path?: string }>;
  pickBlender(): Promise<boolean>;
  /** Downloads a newer version if there is one, and gives its number once it is ready to install. */
  update(): Promise<string | null>;
  install(): Promise<void>;
}
export const desktop = (window as unknown as { desktop?: Desktop }).desktop;

export interface Pc { base: string; token: string }
const KEY = 'mime-pc';
/** QR content: http://192.168.1.20:47800/?t=TOKEN&alt=10.0.0.4 */
export function parseLink(text: string): { bases: string[]; token: string } | null {
  try {
    const u = new URL(text), t = u.searchParams.get('t');
    if (u.protocol !== 'http:' || !t || !/^[a-f0-9]{32}$/.test(t)) return null;
    const alt = (u.searchParams.get('alt') ?? '').split(',').filter(x => /^\d{1,3}(\.\d{1,3}){3}$/.test(x));
    return { bases: [u.host, ...alt.map(a => `${a}:${u.port}`)].map(h => 'http://' + h), token: t };
  } catch { return null; }
}
const hello = (base: string, token: string) => fetch(`${base}/hello?t=${token}`, { signal: AbortSignal.timeout(4000) }).then(async r => { if (!r.ok || (await r.json()).app !== 'mime') throw 0; return { base, token }; });
export async function connect(text: string): Promise<Pc> {
  const l = parseLink(text); if (!l) throw new Error('Ce QR code ne vient pas de Mime. Ouvre Mime sur ton PC et touche le bouton QR en haut à droite.');
  const pc = await Promise.any(l.bases.map(b => hello(b, l.token))).catch(() => { throw new Error('PC introuvable. Vérifie que le téléphone et le PC sont sur le même Wi-Fi, et que Windows autorise Mime sur le réseau privé.'); });
  localStorage.setItem(KEY, JSON.stringify(pc)); return pc;
}
export async function reconnect(): Promise<Pc | null> { try { const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pc | null; return p && await hello(p.base, p.token); } catch { return null; } }
export const forget = () => localStorage.removeItem(KEY);

export function sendVideo(pc: Pc, video: Blob, mode: Mode, name: string, progress: (f: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); x.open('POST', `${pc.base}/video?t=${pc.token}&mode=${oldMode(mode)}&parts=${mode}&name=${encodeURIComponent(name)}`);
    x.upload.onprogress = e => progress(e.loaded / (e.total || video.size));
    x.onload = () => x.status === 200 ? ok() : ko(new Error('Le PC a refusé la vidéo. Rescanne le QR code.'));
    x.onerror = () => ko(new Error('Connexion au PC perdue. Vérifie que Mime est ouvert sur le PC et réessaie.')); x.onabort = () => ko(new DOMException('', 'AbortError'));
    signal.addEventListener('abort', () => x.abort()); x.send(video);
  });
}

/** Reads QR codes from a playing <video> until one is found or the signal aborts. */
export async function scan(video: HTMLVideoElement, signal: AbortSignal): Promise<string> {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  while (!signal.aborted) {
    if (video.videoWidth) {
      const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight)); c.width = video.videoWidth * k; c.height = video.videoHeight * k;
      g.drawImage(video, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height), q = jsQR(d.data, d.width, d.height); if (q?.data) return q.data;
    }
    await new Promise(r => setTimeout(r, 120));
  }
  throw new DOMException('', 'AbortError');
}
