// Local server that receives the phone's video. Videos live in memory only and are dropped as soon as the app has read them.
const http = require('node:http'), os = require('node:os'), crypto = require('node:crypto');
const MODES = ['auto', 'face', 'faceHands', 'body', 'full'], PARTS = /^(auto|(?=.)b?h?f?e?t?)$/, MAX = 1.5e9; // MODES: names sent by phones still on 0.1

const PAGE = `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Mime</title>
<style>:root{color-scheme:light dark}body{font:18px system-ui;margin:0;padding:32px 24px;background:#e6e8f4;color:#1b1f45;max-width:32rem}h1{font-size:28px}label,select,button{display:block;width:100%;margin:12px 0;box-sizing:border-box;font:inherit}select,button{padding:14px;border-radius:12px;border:2px solid #1b1f45;background:#fff}button{background:#1b1f45;color:#fff}@media(prefers-color-scheme:dark){body{background:#171a33;color:#eceeff}select{background:#21254a;color:#eceeff;border-color:#3b4175}button{background:#93a1ff;color:#12152e;border-color:#93a1ff}}</style>
<h1>Envoyer une vidéo au PC</h1><p>Avec l’appli Mime, scanne ce QR code depuis l’appli : la prise partira toute seule. Sans l’appli, filme ici.</p>
<label>Que capturer ?<select id="m"><option value="auto">Auto<option value="fet">Visage<option value="hfet">Visage et doigts<option value="bh">Corps et doigts</select></label>
<label>Vidéo<input id="f" type="file" accept="video/*" capture="environment"></label><button id="b">Envoyer au PC</button><p id="s" role="status"></p>
<script>b.onclick=()=>{const v=f.files[0];if(!v){s.textContent='Choisis ou filme une vidéo d’abord.';return}const x=new XMLHttpRequest();x.open('POST','/video?t='+new URLSearchParams(location.search).get('t')+'&parts='+m.value+'&name=T%C3%A9l%C3%A9phone');x.upload.onprogress=e=>s.textContent='Envoi : '+Math.round(100*e.loaded/e.total)+' %';x.onload=()=>s.textContent=x.status==200?'Envoyée. La capture s’affiche sur ton PC.':'Refusée par le PC. Rescanne le QR code.';x.onerror=()=>s.textContent='Connexion perdue. Réessaie.';x.send(v)}</script></html>`;

function start({ onVideo, onHello, port = 47800 }) {
  const token = crypto.randomBytes(16).toString('hex'), store = new Map();
  const good = t => typeof t === 'string' && Buffer.byteLength(t) === token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token));
  const server = http.createServer((req, res) => {
    let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
    const send = (c, b = '', type = 'application/json') => { res.writeHead(c, { 'content-type': type + '; charset=utf-8', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'cache-control': 'no-store' }); res.end(b); };
    if (req.method === 'OPTIONS') return send(204);
    if (!good(u.searchParams.get('t'))) return send(403, '{"error":"token"}');
    if (req.method === 'GET' && u.pathname === '/') return send(200, PAGE, 'text/html');
    if (req.method === 'GET' && u.pathname === '/hello') { onHello(); return send(200, '{"app":"mime"}'); }
    if (req.method !== 'POST' || u.pathname !== '/video') return send(404, '{}');
    if (Number(req.headers['content-length'] || 0) > MAX) return send(413, '{}');
    const chunks = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > MAX) { chunks.length = 0; req.destroy(); } else chunks.push(d); });
    req.on('end', () => {
      if (!size) return send(400, '{}');
      const id = crypto.randomUUID(), mode = u.searchParams.get('mode'), parts = u.searchParams.get('parts');
      store.set(id, Buffer.concat(chunks)); send(200, '{"ok":true}');
      onVideo({ id, mode: parts && PARTS.test(parts) ? parts : MODES.includes(mode) ? mode : 'auto', name: (u.searchParams.get('name') || 'Téléphone').slice(0, 60) });
    });
  });
  server.requestTimeout = 0; // long videos on slow Wi-Fi
  const listening = new Promise((ok, ko) => { server.once('error', e => { if (e.code !== 'EADDRINUSE') return ko(e); server.once('error', ko); server.listen(0, '0.0.0.0', ok); }); server.listen(port, '0.0.0.0', ok); });
  return {
    server, token, listening,
    take(id) { const b = store.get(id); store.delete(id); return b; },
    urls() {
      const ips = Object.entries(os.networkInterfaces()).flatMap(([n, a]) => (a || []).filter(x => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.')).map(x => ({ ip: x.address, v: /virtual|vethernet|vmware|vbox|docker|wsl|tailscale|hamachi/i.test(n) ? 1 : 0 })))
        .sort((a, b) => a.v - b.v || Number(b.ip.startsWith('192.168.')) - Number(a.ip.startsWith('192.168.'))).map(x => x.ip);
      return ips.length ? [`http://${ips[0]}:${server.address().port}/?t=${token}${ips.length > 1 ? '&alt=' + ips.slice(1, 4).join(',') : ''}`] : [];
    },
  };
}
module.exports = { start };
