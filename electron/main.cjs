const { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, session, shell } = require('electron'), path = require('node:path'), { pathToFileURL } = require('node:url'), fs = require('node:fs'), { start } = require('./server.cjs'), blender = require('./blender.cjs');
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
  // Only the camera and « Copier », only for our own page.
  session.defaultSession.setPermissionRequestHandler((wc, perm, ok) => ok((perm === 'media' || perm === 'clipboard-sanitized-write') && wc.getURL().startsWith('app://mime/')));
  link = start({ onVideo: v => say('incoming', v), onHello: () => say('phone') });
  const ready = link.listening.then(() => true, () => false);
  ipcMain.handle('link', async () => ({ urls: await ready ? link.urls() : [] }));
  const look = dark => dark ? { color: '#171a33', symbolColor: '#eceeff', height: 56 } : { color: '#eceef6', symbolColor: '#1b1f45', height: 56 };
  ipcMain.on('theme', (_, dark) => { if (win && !win.isDestroyed()) { win.setBackgroundColor(look(!!dark).color); try { win.setTitleBarOverlay(look(!!dark)); } catch { /* no overlay on this system */ } } });

  const note = path.join(app.getPath('userData'), 'blender.txt'), chosen = () => { try { return fs.readFileSync(note, 'utf8'); } catch { return ''; } };
  ipcMain.handle('blend', async (_, glb, name) => {
    const exe = blender.find(chosen()); if (!exe) return { state: 'missing' };
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), path.basename(String(name))), filters: [{ name: 'Blender', extensions: ['blend'] }] }); if (r.canceled || !r.filePath) return { state: 'cancelled' };
    return await blender.convert(exe, glb, r.filePath).catch(() => false) ? { state: 'saved', path: r.filePath } : { state: 'failed' };
  });
  ipcMain.handle('pickBlender', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Où est blender.exe ?', properties: ['openFile'], ...(process.platform === 'win32' ? { filters: [{ name: 'Blender', extensions: ['exe'] }] } : {}) }), f = r.filePaths[0];
    if (!f || !/^blender(\.exe)?$/i.test(path.basename(f))) return false; fs.writeFileSync(note, f); return true;
  });

  // Updates: only the installed Windows version can replace itself.
  let fetched;
  ipcMain.handle('update', async () => {
    if (!app.isPackaged) return null;
    const { autoUpdater } = require('electron-updater'); autoUpdater.autoDownload = false; autoUpdater.removeAllListeners('error'); autoUpdater.on('error', () => {});
    const r = await autoUpdater.checkForUpdates(); if (!r?.isUpdateAvailable) return null;
    if (fetched !== r.updateInfo.version) { await autoUpdater.downloadUpdate(); fetched = r.updateInfo.version; }
    return fetched;
  });
  ipcMain.handle('install', () => { if (fetched) require('electron-updater').autoUpdater.quitAndInstall(true, true); });
  win = new BrowserWindow({ width: 1320, height: 860, minWidth: 380, minHeight: 560, backgroundColor: look(nativeTheme.shouldUseDarkColors).color, title: 'Mime', icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: look(nativeTheme.shouldUseDarkColors), webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://mime/')) e.preventDefault(); });
  win.loadURL('app://mime/');
});
app.on('window-all-closed', () => app.quit());
