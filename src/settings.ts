// What the person chose for the app itself, kept on this device.
import { Capacitor } from '@capacitor/core';
export interface Settings { theme: 'auto' | 'light' | 'dark'; keep: boolean; updates: boolean; quality: 'fast' | 'precise'; montage: boolean }
const KEY = 'mime-settings';
const load = (): Partial<Settings> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
export const settings: Settings = { theme: 'auto', keep: false, updates: true, quality: Capacitor.isNativePlatform() ? 'fast' : 'precise', montage: false, ...load() };
export function set<K extends keyof Settings>(k: K, v: Settings[K]) { settings[k] = v; localStorage.setItem(KEY, JSON.stringify(settings)); }

const system = matchMedia('(prefers-color-scheme: dark)');
/** Applies the theme now and whenever the device changes its own. */
export function theme(shown: (dark: boolean) => void) {
  const f = () => { const dark = settings.theme === 'dark' || (settings.theme === 'auto' && system.matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; shown(dark); };
  system.onchange = f; f(); return f;
}
