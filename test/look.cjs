// Screenshots of the main screens in both themes: node test/look.cjs <dist> <out> <project.mime>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const [dist, out, proj] = process.argv.slice(2), types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' }; fs.mkdirSync(out, { recursive: true });
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(dist, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  await Promise.all([['pc', 1320, 860], ['tel', 390, 844], ['cote', 844, 390]].map(async ([n, w, h]) => {
    const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: n === 'tel' ? 'dark' : 'light' })).newPage(); p.setDefaultTimeout(30000); p.on('pageerror', e => console.log(n, 'PAGE', e.stack)); p.on('console', m => { if (m.type() === 'error' && !/XNN/.test(m.text())) console.log(n, m.text().slice(0, 200)); });
    const shot = x => p.screenshot({ path: `${out}/${n}-${x}.png` });
    await p.goto(`http://localhost:${srv.address().port}/`); await p.waitForFunction(() => window.mime?.stage.avatar); await p.waitForTimeout(1200); await shot('1-vide');
    await p.setInputFiles('#file', proj); await p.waitForFunction(() => mime.takes.size === 1); await p.waitForTimeout(6000); await p.evaluate(() => mime.seek(1)); await shot('2-prise');
    await p.click('#t-retouch'); await p.getByRole('button', { name: 'Un moment ici' }).click(); await p.getByRole('button', { name: 'Sourire', exact: true }).click(); await p.waitForTimeout(300); await shot('3-corriger');
    await p.click('#t-export'); if (n === 'pc') await p.click('#mount'); await p.waitForTimeout(300); await shot('4-exporter');
    await p.click('#setBtn'); if (n === 'pc') await p.getByRole('radio', { name: 'Sombre' }).click(); await p.waitForTimeout(300); await shot('5-reglages'); await p.click('#setX'); await p.waitForTimeout(200); await shot('6-theme');
    await p.click('#projBtn'); await p.waitForTimeout(400); await shot('7-projets');
  }));
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
