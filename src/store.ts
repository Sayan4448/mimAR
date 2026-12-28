// Projects: IndexedDB on the device, and a .mime file (gzipped JSON) to move one around. A .mime file never holds a video.
import { newId, type Project, type Take } from './types';

export interface Saved { project: Project; takes: Take[] }
export interface Card { id: string; name: string; date: number; takes: number; dur: number }
const db = () => new Promise<IDBDatabase>((ok, ko) => { const r = indexedDB.open('mime', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await db(); return new Promise<T>((ok, ko) => { const tx = d.transaction('kv', mode), r = f(tx.objectStore('kv')); tx.oncomplete = () => { d.close(); ok(r.result); }; tx.onabort = tx.onerror = () => { d.close(); ko(tx.error); }; }); };
const put = (k: string, v: unknown) => run('readwrite', o => o.put(v, k)), drop = (k: string) => run('readwrite', o => o.delete(k));
const LAST = 'mime-project', range = (p: string) => IDBKeyRange.bound(p, p + '\uffff');

export async function saveLocal(s: Saved, dur: number) {
  const { id, name } = s.project;
  // project and its card go together, so the list never shows one that can't be opened
  await run('readwrite', o => { o.put({ id, name, date: Date.now(), takes: s.takes.length, dur } satisfies Card, 'm:' + id); return o.put(s, 'p:' + id); });
  localStorage.setItem(LAST, id);
}
export const setLast = (id: string) => localStorage.setItem(LAST, id);
export const openLocal = (id: string) => run<Saved | undefined>('readonly', o => o.get('p:' + id));
export const listLocal = async () => (await run<Card[]>('readonly', o => o.getAll(range('m:')))).sort((a, b) => b.date - a.date);
export async function removeLocal(id: string) { const s = await openLocal(id); for (const k of s?.takes ?? []) await dropVideo(k.id); await run('readwrite', o => { o.delete('m:' + id); return o.delete('p:' + id); }); }
/** The project open last time. Version 0.1 had a single nameless one: it becomes the first of the list. */
export async function loadLast(): Promise<Saved | undefined> {
  const old = await run<Saved | undefined>('readonly', o => o.get('current'));
  if (old) { if (!old.takes.length) { await drop('current'); return; } old.project = { ...old.project, id: newId(), name: 'Mon premier projet' }; await saveLocal(old, 0); await drop('current'); return old; }
  const id = localStorage.getItem(LAST); return id ? openLocal(id) : undefined;
}
/** Only when the person asked to keep their videos. */
export const keepVideo = (take: string, v: Blob) => put('v:' + take, v);
export const keptVideo = (take: string) => run<Blob | undefined>('readonly', o => o.get('v:' + take));
export const dropVideo = (take: string) => drop('v:' + take);
export const dropVideos = () => run('readwrite', o => o.delete(range('v:')));

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function pack(s: Saved): Promise<Blob> {
  const json = JSON.stringify({ format: 'mime', version: 1, project: s.project, takes: s.takes }, (_, v) => v instanceof Float32Array ? { $f32: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v instanceof Uint8Array ? { $u8: b64(v) } : v);
  return new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
export async function unpack(file: Blob): Promise<Saved> {
  try {
    const text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const o = JSON.parse(text, (_, v) => v?.$f32 ? new Float32Array(bytes(v.$f32).buffer) : v?.$u8 ? bytes(v.$u8) : v);
    if (o.format !== 'mime' || !Array.isArray(o.takes) || !o.project?.lanes) throw 0;
    return { project: { ...o.project, id: o.project.id ?? newId(), name: o.project.name ?? 'Projet' }, takes: o.takes };
  } catch { throw new Error('Ce fichier n’est pas un projet Mime.'); }
}
