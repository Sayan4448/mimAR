// node test/browser.cjs <distDir> <outDir> <avatar> <mode> <quality> <video> t1,t2,... [body|face]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dist, out, avatar, mode, quality, video, ts, view = 'body'] = process.argv.slice(2);
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(dist, decodeURIComponent(q.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
  p.on('pageerror', e => errs.push('PAGE ' + e)); p.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) errs.push(m.type() + ' ' + m.text().slice(0, 300)); });
  await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar, null, { timeout: 30000 });
  await p.screenshot({ path: out + '/empty.png' });

  p.setDefaultTimeout(10000); await p.setInputFiles('#file', video); const t0 = Date.now(); if (!video.endsWith('.mime')) { await p.selectOption('#quality', quality); await p.click(`#askModes [data-v=${mode}]`); await p.click('#askGo'); }
  await p.waitForTimeout(4000); await p.screenshot({ path: out + '/work.png' });
  await p.waitForFunction(() => !document.querySelector('#work[open]'), null, { timeout: 400000 });
  console.log('analysis', (Date.now() - t0) / 1000, 's', await p.evaluate(() => [...mime.takes.values()].map(k => ({ n: k.n, body: k.body.ok.reduce((a, b) => a + b, 0), L: k.hands[0].ok.reduce((a, b) => a + b, 0), R: k.hands[1].ok.reduce((a, b) => a + b, 0), face: k.bs.ok.reduce((a, b) => a + b, 0), close: k.close.reduce((a, b) => a + b, 0) }))), await p.textContent('#toast'));
  if (process.env.SHOT) await p.addStyleTag({ content: '.who,.views{opacity:0}' });
  await p.evaluate(a => mime.pickAvatar(a), avatar); await p.evaluate(v => mime.stage.view(v), view);
  for (const t of ts.split(',')) { await p.evaluate(x => mime.seek(x), +t); await p.waitForTimeout(900); await p.evaluate(v => mime.stage.view(v), view); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/t${t}.png` }); }
  if (process.env.EVAL) console.log(JSON.stringify(await p.evaluate(process.env.EVAL)));
  await p.click('#dim'); await p.waitForTimeout(1200); await p.screenshot({ path: out + '/flat.png' });
  if (!video.endsWith('.mime')) fs.writeFileSync(out + '/p.mime', Buffer.from(await p.evaluate(async () => { const f = await mime.pack(); return new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f); }); }), 'base64'));
  if (process.env.GLB) for (const id of process.env.GLB.split(',')) { const d = await p.evaluate(async id => { const f = id === 'points' ? await mime.pointsGLB(mime.composer, mime.dur(), 30, () => {}) : await mime.characterGLB(id, mime.composer, mime.dur(), 30, () => {}); return new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(f); }); }, id); fs.writeFileSync(`${out}/${id}.glb`, Buffer.from(d, 'base64')); console.log(id, fs.statSync(`${out}/${id}.glb`).size); }
  console.log([...new Set(errs)].join('\n') || 'no console errors'); await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
