const { app, BrowserWindow, ipcMain, net, protocol, session, shell } = require('electron'), path = require('node:path'), { pathToFileURL } = require('node:url'), { start } = require('./server.cjs');
const DIST = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
// Old or missing graphics card: draw in software rather than not at all. We only ever load our own pages.
app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('enable-unsafe-swiftshader');
if (!app.requestSingleInstanceLock()) app.quit();
let win, link;
const say = (c, v) => win && !win.isDestroyed() && win.webContents.send(c, v);
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
app.whenReady().then(async () => {
  protocol.handle('app', req => {
    const p = decodeURIComponent(new URL(req.url).pathname), m = /^\/incoming\/([\w-]+)$/.exec(p);
    if (m) { const b = link.take(m[1]); return b ? new Response(b, { headers: { 'content-type': 'video/mp4' } }) : new Response('', { status: 404 }); }
    const f = path.normalize(path.join(DIST, p === '/' ? 'index.html' : p));
    return f.startsWith(DIST + path.sep) ? net.fetch(pathToFileURL(f).toString()) : new Response('', { status: 403 });
  });
  // Only the camera, only for our own page.
  session.defaultSession.setPermissionRequestHandler((wc, perm, ok) => ok(perm === 'media' && wc.getURL().startsWith('app://mime/')));
  link = start({ onVideo: v => say('incoming', v), onHello: () => say('phone') });
  const ready = link.listening.then(() => true, () => false);
  ipcMain.handle('link', async () => ({ urls: await ready ? link.urls() : [] }));
  win = new BrowserWindow({ width: 1320, height: 860, minWidth: 380, minHeight: 560, backgroundColor: '#e6e8f4', title: 'Mime', icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#e6e8f4', symbolColor: '#1b1f45', height: 48 }, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://mime/')) e.preventDefault(); });
  win.loadURL('app://mime/');
});
app.on('window-all-closed', () => app.quit());
