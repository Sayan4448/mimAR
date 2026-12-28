// New versions come from the public GitHub releases. The PC app installs them itself; a phone can only be told where the new APK is.
import { desktop } from './link';
declare const __VERSION__: string;
export const VERSION = __VERSION__;
const REPO = 'Sayan4448/mimAR';
export interface Found { version: string; go(): void }

export const newer = (a: string, b: string) => { const p = (v: string) => v.replace(/^v/, '').split('.').map(Number), [x, y] = [p(a), p(b)]; for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
/** Resolves with the new version, or null when this one is the latest. Throws when GitHub can't be reached. */
export async function lookForUpdate(): Promise<Found | null> {
  if (desktop) { const v = await desktop.update(); return v ? { version: v, go: () => void desktop!.install() } : null; }
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('GitHub ne répond pas.');
  const o = await r.json() as { tag_name: string; assets: { name: string; browser_download_url: string }[] }, apk = o.assets.find(a => a.name.endsWith('.apk'));
  return apk && newer(o.tag_name, VERSION) ? { version: o.tag_name.replace(/^v/, ''), go: () => { window.open(apk.browser_download_url, '_blank'); } } : null;
}
