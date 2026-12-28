// Phone side with a real server: scans the PC's QR through a fake camera, films, sends. Also saves a .mime and a video of the character.
// node test/phone.cjs <dist> <out> <body.mime>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert'), QR = require('qrcode'), { execFileSync } = require('child_process');
const [dist, out, bodyP] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm' };
(async () => {
  const got = []; let hellos = 0; const pc = require('../electron/server.cjs').start({ port: 47911, onVideo: v => got.push(v), onHello: () => hellos++ }); await pc.listening;
  await QR.toFile(out + '/qr.png', pc.urls()[0], { width: 420, margin: 4 });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-i', out + '/qr.png', '-vf', 'pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray', '-t', '1', '-r', '10', '-q:v', '3', '-pix_fmt', 'yuvj420p', out + '/qr.mjpeg']);
  const srv = http.createServer((q, r) => { const f = path.join(dist, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + out + '/qr.mjpeg'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage(), errs = []; p.setDefaultTimeout(20000); p.on('console', m => m.type() === 'error' && console.log(m.text().slice(0, 300))); p.on('pageerror', e => errs.push(String(e)));
  await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar);
  await p.click('#linkBtn'); await p.waitForFunction(() => document.getElementById('linkText').textContent === 'PC relié').catch(async e => { await p.screenshot({ path: out + '/stuck.png' }); console.log(await p.evaluate(() => [document.getElementById('qrV').videoWidth, document.querySelector('#qr[open]') ? 'open' : 'closed', document.body.innerText.slice(-200)])); throw e; }); assert.equal(hellos, 1); console.log('ok scan and link');
  await p.click('#film'); for (const x of ['b', 'h']) await p.click(`#camModes [data-v=${x}]`); await p.selectOption('#delay', '0'); await p.waitForFunction(() => document.getElementById('live').videoWidth); await p.waitForTimeout(1500);
  await p.click('#rec'); await p.waitForTimeout(1500); await p.click('#rec'); for (let i = 0; i < 60 && !got.length; i++) await p.waitForTimeout(250);
  assert.equal(got[0]?.mode, 'bh'); const v = pc.take(got[0].id); assert(v.length > 5000); assert.equal(pc.take(got[0].id), undefined); assert.equal(await p.evaluate(() => mime.takes.size), 0); { const u = new URL(pc.urls()[0]), post = q => fetch(`${u.origin}/video?t=${pc.token}&${q}`, { method: 'POST', body: 'x' }); await post('mode=faceHands'); await post('mode=face&parts=zz'); await post('parts=fet'); assert.deepEqual(got.slice(1).map(v => v.mode), ['faceHands', 'face', 'fet']); } console.log('ok film and send', v.length, 'bytes, nothing kept');
  await p.setInputFiles('#file', bodyP); await p.waitForFunction(() => mime.dur() > 0); await p.click('#t-export');
  const save = async n => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.getByRole('button', { name: n }).click()]), f = `${out}/${d.suggestedFilename()}`; await d.saveAs(f); return f; };
  const m = await save(/^Projet Mime/); assert(fs.statSync(m).size > 10000); await p.setInputFiles('#file', m); await p.getByRole('button', { name: 'Ouvrir à part' }).click(); await p.waitForTimeout(1200); assert.equal(await p.evaluate(() => mime.project.lanes.body.length), 1); console.log('ok .mime saved and reopened');
  const f = await (p.click('#t-export'), save(/^Vidéo du personnage/)); console.log('ok video', f, execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'v', '-show_entries', 'stream=codec_name,width,height,nb_read_packets', '-of', 'csv=p=0', f]).toString().trim());
  console.log(errs.length ? errs.join('\n') : 'no errors'); await b.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
