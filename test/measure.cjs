// Precision and stability figures, to compare two builds: node test/measure.cjs <dist> <mode> <quality> <video>...
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dist, mode, quality, ...videos] = process.argv.slice(2), types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/v/') ? videos[+u.slice(3)] : path.join(dist, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 900, height: 700 } }); p.setDefaultTimeout(600000);
  p.on('pageerror', e => console.log('PAGE', e)); await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar);
  for (const [i, v] of videos.entries()) {
    const r = await p.evaluate(async ([i, mode, quality]) => {
      document.getElementById('quality').value = quality; const blob = await (await fetch('/v/' + i)).blob(), had = new Set(mime.takes.keys()), t0 = performance.now();
      await mime.capture(blob, mode); const s = (performance.now() - t0) / 1000, k = [...mime.takes.values()].find(x => !had.has(x.id)); if (!k) return document.getElementById('toast').textContent;
      await mime.pickAvatar('human'); const V = mime.stage.camera.position.constructor, rig = mime.stage.avatar.rig, w = n => rig.b.get(n).o.getWorldPosition(new V()), n = k.n, rows = [];
      for (let f = 0; f < n; f++) { rig.apply(mime.composer.at(f / k.fps)); const h = w('hips'), hd = w('head'); rows.push([h.x, h.y, h.z, hd.y - h.y, hd.x - h.x, hd.z - h.z, ...['Lhand', 'Rhand', 'LlowerLeg', 'RlowerLeg'].flatMap(x => { const q = w(x); return [q.x - h.x, q.y - h.y, q.z - h.z]; })]); }
      const col = c => rows.map(r => r[c]), range = c => Math.max(...col(c)) - Math.min(...col(c)), cm = x => +(x * 100).toFixed(1);
      const shake = cs => { let a = 0, m = 0; for (const c of cs) { const v = col(c); for (let j = 1; j < v.length - 1; j++) { a += Math.abs(v[j + 1] - 2 * v[j] + v[j - 1]); m++; } } return +(a / m * 1000).toFixed(2); };
      const cnt = t => t.ok.reduce((a, b) => a + b, 0);
      // raw landmark noise in the image, thousandths of the picture height
      const raw = (t, dims, W) => { let a = 0, m = 0; for (let f = 1; f < n - 1; f++) if (t.ok[f - 1] && t.ok[f] && t.ok[f + 1]) for (let j = 0; j < t.k; j++) { if (j % dims === 2) continue; if (W && !(k.vis.d[f * 33 + (j / dims | 0)] > 0.5)) continue; a += Math.abs(t.d[(f + 1) * t.k + j] - 2 * t.d[f * t.k + j] + t.d[(f - 1) * t.k + j]); m++; } return +(a / m * 1000).toFixed(2); };
      return { s: +s.toFixed(1), msPerImg: Math.round(s * 1000 / n), n, body: cnt(k.body), L: cnt(k.hands[0]), R: cnt(k.hands[1]), face: cnt(k.bs), hipsUpDownCm: cm(range(1)), hipsSideCm: cm(range(0)), hipsDepthCm: cm(range(2)), kneesCm: cm(Math.max(range(12), range(13), range(14), range(15), range(16), range(17))), shakeBodyMm: shake([0, 1, 2, 3, 4, 5]), shakeHandsMm: shake([6, 7, 8, 9, 10, 11]), rawBody: raw(k.body2, 2, 1), rawHands: raw(k.hands2[0], 2), rawFace: raw(k.facePts, 3) };
    }, [i, mode, quality]);
    console.log(path.basename(v), JSON.stringify(r));
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
