// Whole user journey in a phone-sized window with a fake camera: node test/flow.cjs <dist> <out> <body.mime> <face.mime> <cam.mjpeg>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const [dist, out, bodyP, faceP, cam] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(dist, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + cam] });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }), p = await c.newPage(), errs = []; p.setDefaultTimeout(8000);
  p.on('pageerror', e => errs.push('PAGE ' + e.stack)); p.on('console', m => { if (m.type() === 'error' && !/XNNPACK/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  const shot = n => p.screenshot({ path: `${out}/${n}.png` }), J = f => p.evaluate(f), step = async (n, f) => { await f(); console.log('ok', n); };
  await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar, null, { timeout: 20000 }); await shot('1-empty');
  await step('open body project, add face project', async () => {
    await p.setInputFiles('#file', bodyP); await p.waitForFunction(() => mime.takes.size === 1); await p.setInputFiles('#file', faceP); await p.waitForFunction(() => mime.takes.size === 2);
    const show = () => J(() => { const n = l => mime.project.lanes[l].map(c => mime.takes.get(c.take).name).join(); return n('body') + '/' + n('face'); });
    await p.waitForFunction(() => mime.project.lanes.face.length === 1); assert.equal(await show(), 'f3/f3'); await p.click('#undo'); assert.equal(await show(), 'serve/'); // opening shows the opened montage, undo brings the previous one back
    await p.locator('article.take', { hasText: 'f3' }).getByRole('button', { name: 'Visage' }).click();
    assert.deepEqual(await J(() => [mime.project.lanes.body.length, mime.project.lanes.face.length]), [1, 1]);
    assert.notEqual(await J(() => mime.project.lanes.body[0].take), await J(() => mime.project.lanes.face[0].take));
  }); await shot('2-combined');
  await step('retouch with the gaze pad', async () => {
    await J(() => mime.pickAvatar('mannequin')); await p.click('#t-retouch'); await p.getByRole('button', { name: 'Passer à l’humaine' }).click(); await p.waitForFunction(() => mime.stage.avatarId === 'human', null, { timeout: 15000 }); await p.waitForTimeout(500); await p.locator('.pad').first().scrollIntoViewIfNeeded(); await shot('2b-panel');
    await J(() => mime.seek(1)); const before = await J(() => mime.composer.at(1).bs[14]);
    const box = await p.locator('.pad').first().boundingBox(); await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.mouse.move(box.x + box.width * .8, box.y + box.height * .2, { steps: 4 }); await p.mouse.up();
    const v = await J(() => mime.project.retouches[0].v); assert(v.eyeX > 0.6 && v.eyeY > 0.6, JSON.stringify(v)); assert(await J(() => mime.composer.at(1).bs[14]) > before + 0.4);
  }); await p.waitForTimeout(700); await shot('3-retouch');
  await step('undo removes it', async () => { await p.click('#undo'); assert.equal(await J(() => mime.project.retouches.length), 0); });
  await step('drag a clip, trim it, delete it', async () => { await p.click('#t-takes');
    const clip = p.locator('.clip').first(), bb = await clip.boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + 10); await p.mouse.down(); await p.mouse.move(bb.x + bb.width / 2 + 60, bb.y + 10, { steps: 4 }); await p.mouse.up();
    assert(await J(() => mime.project.lanes.body[0].start) > 0.3); const b2 = await p.locator('.clip').first().boundingBox();
    await p.mouse.move(b2.x + b2.width - 4, b2.y + 10); await p.mouse.down(); await p.mouse.move(b2.x + b2.width - 80, b2.y + 10, { steps: 4 }); await p.mouse.up(); assert(await J(() => mime.project.lanes.body[0].out) < 2.8);
    await p.click('#del'); assert.equal(await J(() => mime.project.lanes.body.length), 0); await p.click('#undo'); assert.equal(await J(() => mime.project.lanes.body.length), 1);
  });
  await step('film with the camera, append after', async () => {
    await p.click('#t-takes'); await p.getByRole('radio', { name: 'Mettre à la suite' }).click(); const d0 = await J(() => mime.dur()); await p.click('#film'); await J(() => { const g = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.cams = []; navigator.mediaDevices.getUserMedia = async x => { const s = await g(x); cams.push(s); return s; }; }); await J(() => { const f = document.getElementById('flip'); f.click(); f.click(); f.click(); }); await p.click('#camModes [data-v=face]'); await p.selectOption('#delay', '0'); await p.waitForFunction(() => document.getElementById('live').videoWidth && /./.test(document.getElementById('see').textContent), null, { timeout: 25000 }); await shot('4-camera');
    await p.click('#rec'); await p.waitForTimeout(1500); await shot('5-rec'); await p.click('#rec'); await p.waitForFunction(() => mime.takes.size === 3, null, { timeout: 60000 });
    const k = await J(() => ({ d: mime.dur(), n: [...mime.takes.values()][2].n, f: [...mime.takes.values()][2].bs.ok.reduce((a, b) => a + b, 0), lanes: mime.project.lanes.face.length })); console.log(d0, k); assert(k.d > d0 + 0.3 && k.f > k.n * 0.8 && k.lanes === 2);
    assert.equal(await J(() => cams.filter(s => s.getTracks().some(t => t.readyState === 'live')).length), 0); // no camera left on after quick flips
    const a = p.locator('article.take', { hasText: 'Prise 1' }); await a.locator('summary').click(); await a.getByRole('button', { name: 'Recapturer autrement' }).click(); await p.click('#askGo'); await p.waitForFunction(() => mime.takes.size === 4, null, { timeout: 60000 });
    assert.deepEqual(await J(() => [mime.project.lanes.face.length, mime.takes.get(mime.project.lanes.face[1].take).name]), [2, 'Prise 2']); // a recapture takes the old take's place
  }); await p.waitForTimeout(500); await shot('6-after');
  await step('videos can be wiped, project survives a reload', async () => { await p.getByRole('button', { name: /effacer les vidéos/ }).click(); assert.equal(await p.getByRole('button', { name: /effacer les vidéos/ }).count(), 0); await p.waitForTimeout(900); await p.reload(); await p.waitForFunction(() => window.mime?.takes.size === 4, null, { timeout: 15000 }); });
  await p.click('#t-export'); await p.waitForTimeout(400); await shot('7-export');
  await step('csv and points export', async () => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.getByRole('button', { name: /Données brutes/ }).click()]); const s = fs.readFileSync(await d.path(), 'utf8').split('\n'); assert(s.length > 60 && s[0].split(',').length === s[5].split(',').length); });
  await step('accessible names', async () => { const bad = await J(() => [...document.querySelectorAll('button,input,select')].filter(e => e.offsetParent && !(e.textContent.trim() || e.getAttribute('aria-label') || e.labels?.length)).map(e => e.outerHTML)); assert.deepEqual(bad, []); });
  console.log(errs.length ? errs.join('\n') : 'no errors'); await b.close(); srv.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
