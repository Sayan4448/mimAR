// Mouth colours on real pictures and on the rendered character: node test/tongue.cjs <dist> <image>...
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dist, ...imgs] = process.argv.slice(2), types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm' };
(async () => {
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = u.startsWith('/v/') ? imgs[+u.slice(3)] : path.join(dist, u === '/' ? 'index.html' : u); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1000, height: 800 } });
  p.on('pageerror', e => console.log('PAGE', e)); await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar);
  const look = (src) => p.evaluate(async src => {
    const im = await createImageBitmap(await (await fetch(src)).blob()), c = document.createElement('canvas'), k = 640 / Math.max(im.width, im.height); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    const m = await mime.load('f', 'fast'), r = m.face.detect(c), f = r.faceLandmarks[0]; if (!f) return 'no face';
    const g = mime.mouthLook(c, f), jaw = r.faceBlendshapes[0].categories.find(x => x.categoryName === 'jawOpen').score;
    return `jaw ${jaw.toFixed(2)} open ${g.open.toFixed(2)} tongue ${mime.tongue(c, f).toFixed(2)}  ` + g.grid[1].map(x => x[0].toFixed(2) + '/' + (x[1] * 100).toFixed(1)).join('  ');
  }, src);
  for (const [i, v] of imgs.entries()) console.log(path.basename(v).padEnd(22), await look('/v/' + i));
  await p.evaluate(() => mime.pickAvatar('human'));
  for (const [jaw, t] of [[0, 0], [.3, 0], [.6, 0], [1, 0], [.3, .6], [.3, 1], [.6, 1], [1, 1]]) {
    const url = await p.evaluate(async ([jaw, t]) => { await new Promise(r => setTimeout(r, 200)); const g = mime.stage, rig = g.avatar.rig, V = g.camera.position.constructor, h = rig.b.get('head').o.getWorldPosition(new V()); const bs = new Float32Array(52); bs[mime.BI.jawOpen] = jaw; bs[mime.BI.tongueOut] = t; rig.face.apply(bs); g.camera.position.copy(h).add(new V(0, .08, .75)); g.camera.lookAt(h.clone().add(new V(0, .06, 0))); g.camera.updateMatrixWorld(); g.renderer.render(g.scene, g.camera); return g.renderer.domElement.toDataURL('image/png'); }, [jaw, t]);
    fs.writeFileSync(`/tmp/tg_${jaw}_${t}.png`, Buffer.from(url.split(',')[1], 'base64')); console.log(`render jaw ${jaw} tongue ${t}`.padEnd(22), await look(url));
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
