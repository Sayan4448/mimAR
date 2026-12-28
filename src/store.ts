// Project persistence: IndexedDB on the device, and a .mime file (gzipped JSON) to move a project around. No video in either.
import type { Project, Take } from './types';

export interface Saved { project: Project; takes: Take[] }
const db = () => new Promise<IDBDatabase>((ok, ko) => { const r = indexedDB.open('mime', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => { const d = await db(); return new Promise<T>((ok, ko) => { const tx = d.transaction('kv', mode), r = f(tx.objectStore('kv')); tx.oncomplete = () => { d.close(); ok(r.result); }; tx.onabort = tx.onerror = () => { d.close(); ko(tx.error); }; }); };
export const saveLocal = (s: Saved) => run('readwrite', o => o.put(s, 'current'));
export const loadLocal = () => run<Saved | undefined>('readonly', o => o.get('current'));

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const bytes = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function pack(s: Saved): Promise<Blob> {
  const json = JSON.stringify({ format: 'mime', version: 1, ...s }, (_, v) => v instanceof Float32Array ? { $f32: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v instanceof Uint8Array ? { $u8: b64(v) } : v);
  return new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}
export async function unpack(file: Blob): Promise<Saved> {
  try {
    const text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const o = JSON.parse(text, (_, v) => v?.$f32 ? new Float32Array(bytes(v.$f32).buffer) : v?.$u8 ? bytes(v.$u8) : v);
    if (o.format !== 'mime' || !Array.isArray(o.takes) || !o.project?.lanes) throw 0;
    return { project: o.project, takes: o.takes };
  } catch { throw new Error('Ce fichier n’est pas un projet Mime.'); }
}
