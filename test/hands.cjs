// Pictures of what the characters' hands do for a set of videos: node test/hands.cjs <dist> <out folder> <mode> <video>...
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dist, out, mode, ...videos] = process.argv.slice(2), types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
fs.mkdirSync(out, { recursive: true });
(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/v/') ? videos[+u.slice(3)] : path.join(dist, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 760, height: 620 } });
  p.on('pageerror', e => console.log('PAGE', e)); await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar);
  for (const [i, v] of videos.entries()) {
    const r = await p.evaluate(async ([i, mode]) => { const had = new Set(mime.takes.keys()), blob = await (await fetch('/v/' + i)).blob(); await mime.capture(blob, mode); const k = [...mime.takes.values()].find(x => !had.has(x.id)); mime.seek(0.2); if (!k) return document.getElementById('toast').textContent; const c = t => t.ok.reduce((a, b) => a + b, 0); return { n: k.n, body: c(k.body), L: c(k.hands[0]), R: c(k.hands[1]), face: c(k.bs) }; }, [i, mode]);
    console.log(path.basename(v), JSON.stringify(r));
    for (const a of ['human', 'mannequin', 'robot']) for (const s of ['L', 'R']) {
      const url = await p.evaluate(async ([a, s]) => { await mime.pickAvatar(a); mime.seek(0.2); await new Promise(r => setTimeout(r, 250)); const g = mime.stage, V = g.camera.position.constructor, h = g.avatar.rig.b.get(s + 'hand').o.getWorldPosition(new V()), f = g.avatar.rig.b.get(s + 'Middle1').o.getWorldPosition(new V()).lerp(h, -.3); g.camera.position.copy(f).add(new V(0.1, 0.1, 0.55)); g.camera.lookAt(f); g.camera.near = 0.01; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld(); g.renderer.render(g.scene, g.camera); return g.renderer.domElement.toDataURL('image/png'); }, [a, s]);
      fs.writeFileSync(path.join(out, `${path.basename(v, '.mp4')}-${a}-${s}.png`), Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
