// .blend files: only Blender can write them well, so we ask the one installed on this PC, without opening its window.
const { spawn } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const SCRIPT = `
import bpy, sys
src, dst = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30  # one key per captured image
bpy.ops.import_scene.gltf(filepath=src)
last = max([a.frame_range[1] for a in bpy.data.actions] or [1])
bpy.context.scene.frame_start, bpy.context.scene.frame_end = 0, int(last)
bpy.ops.wm.save_as_mainfile(filepath=dst, compress=True)
`;
const dirs = d => { try { return fs.readdirSync(d).map(n => path.join(d, n)); } catch { return []; } };
/** The one the person showed us, else the newest one in the usual places. */
function find(chosen) {
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
  const inPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean).map(d => path.join(d, process.platform === 'win32' ? 'blender.exe' : 'blender'));
  const usual = pf.flatMap(p => dirs(path.join(p, 'Blender Foundation'))).sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map(d => path.join(d, 'blender.exe'));
  return [chosen, ...usual, ...pf.map(p => path.join(p, 'Steam', 'steamapps', 'common', 'Blender', 'blender.exe')), '/Applications/Blender.app/Contents/MacOS/Blender', ...inPath].find(f => f && fs.existsSync(f));
}
/** Resolves true when `out` was really written. */
async function convert(exe, glb, out) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mime-')), src = path.join(dir, 'mime.glb'), py = path.join(dir, 'mime.py'), made = path.join(dir, 'mime.blend');
  try {
    await fs.promises.writeFile(src, Buffer.from(glb)); await fs.promises.writeFile(py, SCRIPT);
    const code = await new Promise(ok => { const p = spawn(exe, ['--background', '--factory-startup', '--python-exit-code', '3', '--python', py, '--', src, made], { stdio: 'ignore', windowsHide: true, timeout: 300000 }); p.on('error', () => ok(-1)); p.on('close', ok); });
    if (code !== 0 || !fs.existsSync(made)) return false;
    await fs.promises.copyFile(made, out); return true; // copied only once complete, so a failure never damages an existing file
  } finally { await fs.promises.rm(dir, { recursive: true, force: true }); }
}
module.exports = { find, convert };
