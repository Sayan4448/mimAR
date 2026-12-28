// Small DOM helpers shared by the screens.
import { MODES, type Mode } from './types';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v as EventListener) : k === 'style' || k.includes('-') || k === 'role' ? e.setAttribute(k, String(v)) : ((e as unknown as Record<string, unknown>)[k] = v);
  e.append(...kids); return e;
}
let timer = 0;
export function toast(text: string, bad = false) {
  const t = $('toast'); t.textContent = text; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(timer);
  const top = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1) ?? document.body; if (t.parentElement !== top) top.append(t); // stay above modal dialogs
  timer = window.setTimeout(() => { t.className = 'toast'; }, Math.max(3500, text.length * 70));
}
export const fail = (e: unknown) => { if ((e as Error)?.name === 'AbortError') return; console.warn(e); toast(e instanceof Error && e.message ? e.message : 'Quelque chose a échoué. Réessaie.', true); };

/** Radio group of buttons with arrow keys. */
export function radios<T extends string>(box: HTMLElement, items: { id: T; name: string; help?: string }[], get: () => T, set: (v: T) => void) {
  const sync = () => box.querySelectorAll('button').forEach(b => { const on = b.dataset.v === get(); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  box.replaceChildren(...items.map(i => { const b = el('button', { type: 'button', role: 'radio', onclick: () => { set(i.id); sync(); } }, i.name, ...(i.help ? [el('small', {}, i.help)] : [])); b.dataset.v = i.id; return b; }));
  box.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = items[(items.findIndex(i => i.id === get()) + d + items.length) % items.length]; set(n.id); sync(); box.querySelector<HTMLElement>('[aria-checked=true]')?.focus(); };
  sync(); return sync;
}
export const modeName = (m: Mode) => MODES.find(x => x.id === m)!.name;
export const secs = (t: number) => t.toFixed(1).replace('.', ',') + ' s';
