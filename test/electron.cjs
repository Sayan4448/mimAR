// Starts the real PC app, reads its QR code, then plays the phone: xvfb-run node test/electron.cjs <video> <out>
const { _electron } = require('playwright'), jsQR = require('jsqr').default ?? require('jsqr'), fs = require('fs'), assert = require('assert');
(async () => {
  const [video, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
  // stands in for Blender's own program: same script, run by its Python module
  const bin = fs.mkdtempSync(require('os').tmpdir() + '/bl-'); fs.writeFileSync(bin + '/blender', `#!/bin/sh\nshift 5\nscript="$1"; shift\nexec python3 "$script" "$@"\n`, { mode: 0o755 });
  const app = await _electron.launch({ env: { ...process.env, PATH: bin + ':' + process.env.PATH }, executablePath: require('electron'), args: ['--no-sandbox', '--user-data-dir=' + fs.mkdtempSync(require('os').tmpdir() + '/mime-'), '.'] }), p = await app.firstWindow(), errs = []; p.setDefaultTimeout(15000);
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/XNNPACK/.test(m.text())) errs.push(m.text()); });
  await p.waitForSelector('#who button'); await p.waitForTimeout(2500); await p.screenshot({ path: out + '/pc.png' });
  await p.click('#linkBtn'); await p.waitForSelector('#qr[open]'); await p.waitForTimeout(300); await p.screenshot({ path: out + '/qr.png' });
  const im = await p.evaluate(() => { const c = document.getElementById('qrC'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return { w: d.width, h: d.height, d: [...d.data] }; });
  const url = new URL(jsQR(Uint8ClampedArray.from(im.d), im.w, im.h).data), t = url.searchParams.get('t'); console.log('QR', url.host);
  assert.equal((await fetch(url.origin + '/hello?t=' + 'a'.repeat(32))).status, 403); assert.equal((await fetch(url.origin + '/video?t=x', { method: 'POST', body: 'x' })).status, 403);
  const raw = path => new Promise((ok, ko) => require('http').get({ host: url.hostname, port: url.port, path }, r => { r.resume(); ok(r.statusCode); }).on('error', ko));
  assert.equal(await raw('/?t=' + 'a'.repeat(31) + '%C3%A9'), 403); assert.equal(await raw('//'), 400); // malformed requests must not stop the app
  assert.equal((await (await fetch(`${url.origin}/hello?t=${t}`)).json()).app, 'mime'); assert.equal((await fetch(url)).status, 200);
  await p.waitForFunction(() => !document.querySelector('#qr[open]') && document.getElementById('linkText').textContent === 'Téléphone relié');
  await p.evaluate(() => { document.getElementById('quality').value = 'fast'; });
  const send = () => fetch(`${url.origin}/video?t=${t}&mode=face&name=T%C3%A9l%C3%A9phone`, { method: 'POST', body: fs.readFileSync(video) }); assert.deepEqual((await Promise.all([send(), send(), send()])).map(r => r.status), [200, 200, 200]);
  await p.waitForFunction(() => document.querySelectorAll('article.take').length === 3 && !document.querySelector('#work[open]'), null, { timeout: 60000 }).catch(async e => { await p.screenshot({ path: out + '/stuck.png' }); console.log(await p.evaluate(() => [document.querySelectorAll('article.take').length, document.getElementById('workS').textContent, [...document.querySelectorAll('dialog[open]')].map(d => d.id)]), errs); throw e; }); // three videos in a row, none lost
 await p.waitForTimeout(500); await p.screenshot({ path: out + '/done.png' });
  await p.click('#t-export'); const dst = out + '/essai.blend'; fs.rmSync(dst, { force: true }); await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, require('path').resolve(dst));
  await p.getByRole('button', { name: /^Fichier Blender/ }).click(); await p.waitForFunction(() => /^Enregistré/.test(document.getElementById('toast').textContent), null, { timeout: 120000 }).catch(async e => { console.log(await p.textContent('#toast')); throw e; }); console.log('blend', fs.statSync(dst).size);
  await p.click('#setBtn'); await p.getByRole('radio', { name: 'Sombre' }).click(); await p.click('#upd'); await p.waitForFunction(() => /dernière version/.test(document.getElementById('toast').textContent)); await p.click('#setX'); await p.waitForTimeout(500); await p.screenshot({ path: out + '/dark.png' });
  console.log(errs.length ? errs.join('\n') : 'PC + QR ok'); await app.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
