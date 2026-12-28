"""python3 test/blender.py file.glb out.png [frame] : opens an export in Blender (bpy) and checks it is editable there."""
import bpy, sys, mathutils
f, out, fr = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 20
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=f)
S = bpy.context.scene; arms = [o for o in S.objects if o.type == 'ARMATURE']; ms = [o for o in S.objects if o.type == 'MESH' and not o.name.startswith('Icosphere')]
print('objects', len(S.objects), 'armatures', [(a.name, len(a.data.bones)) for a in arms], 'actions', [(a.name, tuple(a.frame_range)) for a in bpy.data.actions][:4], len(bpy.data.actions))
print('shape keys', {m.name: len(m.data.shape_keys.key_blocks) for m in ms if m.data.shape_keys}, 'images', len(bpy.data.images))
S.frame_set(fr); dg = bpy.context.evaluated_depsgraph_get(); pts = []
for m in ms:
    e = m.evaluated_get(dg); pts += [e.matrix_world @ v.co for v in list(e.to_mesh().vertices)[::50]]
lo = [min(p[i] for p in pts) for i in range(3)]; hi = [max(p[i] for p in pts) for i in range(3)]; print('bounds', [round(x, 2) for x in lo], [round(x, 2) for x in hi])
c = mathutils.Vector([(lo[i] + hi[i]) / 2 for i in range(3)]); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam
near = len(sys.argv) > 4; c = mathutils.Vector((c.x, lo[1], hi[2] - 0.16)) if near else c
cam.location = c + mathutils.Vector((0.05, -0.9, 0) if near else (1.2, -4, 0.4)); cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = 3; l.rotation_euler = (0.9, 0.2, 0.4); S.collection.objects.link(l)
w = bpy.data.worlds.new('w'); S.world = w; w.color = (0.5, 0.5, 0.6)
S.render.engine = 'CYCLES'; S.cycles.samples = 8; S.cycles.device = 'CPU'; S.render.resolution_x = S.render.resolution_y = 420; S.render.filepath = out; bpy.ops.render.render(write_still=True)
