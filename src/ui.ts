// Small DOM helpers shared by the screens.
import { PARTS, type Mode } from './types';
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v as EventListener) : k === 'style' || k.includes('-') || k === 'role' ? e.setAttribute(k, String(v)) : ((e as unknown as Record<string, unknown>)[k] = v);
  e.append(...kids); return e;
}
let timer = 0;
let box: HTMLElement | undefined; // kept: a dialog that redraws itself may have thrown it out of the page
export function toast(text: string, bad = false) {
  const t = box ??= $('toast'); t.textContent = text; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(timer);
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
export const modeName = (m: Mode) => m === 'auto' ? 'Auto' : PARTS.filter(p => m.includes(p.id)).map(p => p.name).join(', ');
export const secs = (t: number) => t.toFixed(1).replace('.', ',') + ' s';
/** Tick what to capture. Auto takes everything it sees; eyes and tongue need the face. */
export function partPicker(box: HTMLElement, help: HTMLElement, start: Mode, set: (m: Mode) => void) {
  let m = start;
  const draw = () => {
    box.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === 'auto' ? m === 'auto' : m.includes(b.dataset.v!) && m !== 'auto')));
    help.textContent = m === 'auto' ? 'Mime prend tout ce qu’il voit.' : `Seulement : ${modeName(m).toLowerCase()}.`; set(m);
  };
  const tap = (id: string) => {
    if (id === 'auto') m = 'auto';
    else {
      const on = new Set(m === 'auto' ? '' : m); if (on.has(id)) { on.delete(id); if (id === 'f') { on.delete('e'); on.delete('t'); } } else { on.add(id); if (id === 'e' || id === 't') on.add('f'); }
      m = PARTS.map(p => p.id).filter(p => on.has(p)).join('') || 'auto';
    }
    draw();
  };
  box.replaceChildren(...[{ id: 'auto', name: 'Auto' }, ...PARTS].map(p => { const b = el('button', { type: 'button', onclick: () => tap(p.id) }, p.name); b.dataset.v = p.id; return b; })); draw();
}
/** Asks yes or no. With `other`, the second choice has its own button and closing the dialog picks neither: it throws like any cancel. */
export function choose(title: string, text: string, yes: string, other?: string): Promise<boolean> {
  const d = el('dialog', {}, el('h2', {}, title), el('p', {}, text), el('div', { className: 'row' }, el('button', { onclick: () => d.close('') }, 'Annuler'), ...(other ? [el('button', { onclick: () => d.close('other') }, other)] : []), el('button', { className: 'main', onclick: () => d.close('ok') }, yes)));
  document.body.append(d); d.showModal(); return new Promise((ok, ko) => { d.onclose = () => { d.remove(); if (other && !d.returnValue) ko(new DOMException('', 'AbortError')); else ok(d.returnValue === 'ok'); }; });
}
