import { AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DynamicDrawUsage, GridHelper, Group, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Scene, ShadowMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadAvatar, type Avatar } from './avatars';
import { NEUTRAL, type Pose } from './compose';
import { VRMUtils } from '@pixiv/three-vrm';
import { NF } from './types';

export const COLORS = { body: '#5b7cff', hands: '#ffb224', face: '#ff6f91' };
export const BODY_LINKS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32], [0, 7], [0, 8]];
export const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
export const BODY_POINTS = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

/** Where every captured point sits in the room for this pose (feet on the floor, travel applied). */
export function roomPoints(p: Pose) {
  const legs = Math.max(p.vis[25], p.vis[26]) > 0.45, src = p.body.slice();
  if (!legs) { // standing legs, turned the way the hips are
    const a = Math.atan2(src[71] - src[74], src[69] - src[72]), k = Math.cos(a), s = Math.sin(a);
    for (let i = 25; i < 33; i++) { const [x, y, z] = [0, 1, 2].map(c => NEUTRAL[i * 3 + c]); src[i * 3] = x * k - z * s; src[i * 3 + 1] = y; src[i * 3 + 2] = x * s + z * k; }
  }
  let low = Infinity; for (let i = 27; i < 33; i++) low = Math.min(low, src[i * 3 + 1]);
  const o = new Vector3(p.root[0], p.root[1] - low + 0.02, p.root[2]), at = (i: number) => new Vector3(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]).add(o);
  const body = Array.from({ length: 33 }, (_, i) => at(i));
  const hands = p.hands.map((h, s) => h.w > 0.3 ? Array.from({ length: 21 }, (_, i) => new Vector3(h.p[i * 3] - h.p[0], h.p[i * 3 + 1] - h.p[1], h.p[i * 3 + 2] - h.p[2]).add(body[15 + s])) : null);
  let face: Vector3[] | null = null;
  if (p.faceW > 0.3) {
    const f = (i: number) => new Vector3(p.facePts[i * 3], -p.facePts[i * 3 + 1], -p.facePts[i * 3 + 2]);
    const c = f(168), a = f(33), b = f(263), k = 0.09 / (a.distanceTo(b) || 1), eyes = body[2].clone().add(body[5]).multiplyScalar(0.5);
    face = Array.from({ length: NF }, (_, i) => f(i).sub(c).multiplyScalar(k).add(eyes));
  }
  return { body, hands, face };
}

export class Stage {
  renderer: WebGLRenderer; scene = new Scene(); camera = new PerspectiveCamera(35, 1, 0.05, 60); controls: OrbitControls;
  avatar?: Avatar; avatarId = ''; private loading = 0;
  private pts = new Group(); private spheres: InstancedMesh; private lines: LineSegments; private cloud: Points; private last?: Pose;
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color('#2a2f5b');
    this.lights.add(new HemisphereLight('#e6e9ff', '#4a4f86', 1.6), new AmbientLight('#ffffff', 0.5)); this.scene.add(this.lights);
    const key = new DirectionalLight('#fff4e2', 2.6); key.position.set(2.5, 4, 3.5); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 }); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
    this.scene.add(key, key.target); this.key = key;
    const grid = new GridHelper(12, 24, '#6f77b8', '#434a86'); this.scene.add(grid);
    const floor = new Mesh(new PlaneGeometry(30, 30), new ShadowMaterial({ opacity: 0.35 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.position.y = 0.001; this.scene.add(floor);
    this.controls = new OrbitControls(this.camera, canvas); this.controls.enableDamping = true; this.controls.maxPolarAngle = Math.PI * 0.55; this.controls.minDistance = 0.3; this.controls.maxDistance = 12;
    const MAX = 33 + 42;
    this.spheres = new InstancedMesh(new SphereGeometry(1, 12, 8), new MeshStandardMaterial({ roughness: 0.5 }), MAX); this.spheres.instanceMatrix.setUsage(DynamicDrawUsage); this.spheres.castShadow = true; this.spheres.frustumCulled = false;
    for (let i = 0; i < MAX; i++) this.spheres.setColorAt(i, new Color(i < 33 ? COLORS.body : COLORS.hands));
    const lg = new BufferGeometry(); lg.setAttribute('position', new BufferAttribute(new Float32Array((BODY_LINKS.length + 2 * HAND_LINKS.length) * 6), 3)); this.lines = new LineSegments(lg, new LineBasicMaterial({ color: '#dfe3ff' })); this.lines.frustumCulled = false;
    const cg = new BufferGeometry(); cg.setAttribute('position', new BufferAttribute(new Float32Array(NF * 3), 3)); this.cloud = new Points(cg, new PointsMaterial({ color: COLORS.face, size: 0.006 })); this.cloud.frustumCulled = false;
    this.pts.add(this.spheres, this.lines, this.cloud); this.scene.add(this.pts);
    this.view('body');
  }
  private key: DirectionalLight; private lights = new Group();

  private mode: 'body' | 'face' = 'body'; private anchor = new Vector3();
  backdrop(color: string) { (this.scene.background as Color).set(color); }
  /** What the camera keeps in frame: the head in face view, the person's spot on the floor otherwise. */
  private where() {
    const p = this.last?.root ?? [0, 0, 0], k = this.avatar ? this.avatar.rig.hipH / 0.9 : 1;
    if (this.mode === 'face') { const h = this.avatar?.rig.b.get('head'); if (h) { const v = h.o.getWorldPosition(new Vector3()); v.y += 0.08; return v; } if (this.last) { const b = roomPoints(this.last).body; return b[7].clone().add(b[8]).multiplyScalar(0.5); } }
    return new Vector3(p[0] * k, 0.9, p[2] * k);
  }
  view(v: 'body' | 'face') {
    this.mode = v; const c = this.where(), tall = this.camera.aspect < 0.8;
    this.anchor.copy(c); this.controls.target.copy(c);
    if (v === 'face') this.camera.position.copy(c).addScaledVector(this.avatar?.rig.facing() ?? new Vector3(0, 0, 1), tall ? 1.4 : 1);
    else this.camera.position.set(c.x + 0.9, c.y + 0.35, c.z + (tall ? 5.6 : 4));
    this.controls.update();
  }
  private follow() { const c = this.where(), d = c.clone().sub(this.anchor); this.anchor.copy(c); this.controls.target.add(d); this.camera.position.add(d); }
  async setAvatar(id: string) {
    const n = ++this.loading, a = id === 'points' ? undefined : await loadAvatar(id);
    if (n !== this.loading) return;
    if (this.avatar) { this.scene.remove(this.avatar.group); VRMUtils.deepDispose(this.avatar.group); }
    this.avatar = a; this.avatarId = id; if (a) this.scene.add(a.group);
    const toon = id === 'anime'; this.lights.visible = !toon; this.key.intensity = toon ? 2.9 : 2.6; // the manga shader brings its own ambient light
    if (this.last) { this.show(this.last, 0); a?.settle(); }
    if (this.mode === 'face') this.view('face'); // heads sit at different heights
  }
  show(p: Pose, dt: number) {
    this.last = p; this.pts.visible = !this.avatar;
    this.key.target.position.set(p.root[0], 0.8, p.root[2]); this.key.position.set(p.root[0] + 2.5, 4, p.root[2] + 3.5);
    if (this.avatar) { this.avatar.rig.apply(p); this.avatar.update(Math.min(dt, 0.05)); this.follow(); return; }
    const r = roomPoints(p), m = new Matrix4(), put = (i: number, v: Vector3 | null, s: number) => this.spheres.setMatrixAt(i, v ? m.makeScale(s, s, s).setPosition(v) : m.makeScale(0, 0, 0));
    for (let i = 0; i < 33; i++) put(i, BODY_POINTS.includes(i) && !(r.face && i < 9) ? r.body[i] : null, 0.022);
    for (const s of [0, 1]) for (let i = 0; i < 21; i++) put(33 + s * 21 + i, r.hands[s]?.[i] ?? null, 0.007);
    this.spheres.instanceMatrix.needsUpdate = true;
    const a = this.lines.geometry.attributes.position as BufferAttribute; let k = 0;
    const seg = (x?: Vector3, y?: Vector3) => { a.setXYZ(k++, x?.x ?? 0, x?.y ?? -9, x?.z ?? 0); a.setXYZ(k++, y?.x ?? 0, y?.y ?? -9, y?.z ?? 0); };
    for (const [i, j] of BODY_LINKS) seg(r.body[i], r.body[j]);
    for (const s of [0, 1]) for (const [i, j] of HAND_LINKS) seg(r.hands[s]?.[i], r.hands[s]?.[j]);
    a.needsUpdate = true;
    const c = this.cloud.geometry.attributes.position as BufferAttribute; this.cloud.visible = !!r.face; r.face?.forEach((v, i) => c.setXYZ(i, v.x, v.y, v.z)); c.needsUpdate = true; this.follow();
  }
  draw() {
    const c = this.renderer.domElement, w = c.clientWidth, h = c.clientHeight, s = this.renderer.getSize(new Vector2());
    if (w && h && (s.x !== w || s.y !== h)) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
    this.controls.update(); this.renderer.render(this.scene, this.camera);
  }
}
