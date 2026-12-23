import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bytes } from './human';

/* The Peugeot 405: "1994 Peugeot 405 GLX" by Mehrdad995, CC BY 4.0.       */
/* The front doors are cut out of the shell along their real seams here,   */
/* so they can swing, and a plain cabin is built behind them.              */

const LEN = 4.41;
type Tri = { p: number[]; n: number[]; u: number[] };
/** door outline in the car's side view: [z, y], front of the car at +z; two convex pieces */
const LOWER: [number, number][] = [[0.918, 0.322], [0.918, 0.945], [-0.116, 0.945], [-0.116, 0.322]];
const UPPER: [number, number][] = [[0.9, 0.945], [0.35, 1.388], [-0.195, 1.394], [-0.116, 0.945]];
export const HINGE = { x: 0.845, z: 0.918 };

export interface CarKit { shell: THREE.Group; doors: THREE.Group[]; plain: THREE.Group }

/** what the paint reflects: a dark sky, a paler horizon, two sodium lamps */
function sky() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#0d1723'); g.addColorStop(0.36, '#22384d'); g.addColorStop(0.475, '#7e9bb0'); g.addColorStop(0.5, '#1a222a'); g.addColorStop(0.56, '#0b0d10'); g.addColorStop(1, '#08090b');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  x.fillStyle = '#0a0e13';
  for (let i = 0; i < 40; i++) { const h = 14 + ((i * 37) % 26); x.fillRect(i * 13, 122 - h, 12, h + 6); }
  for (const [px, col] of [[90, '#ffb765'], [330, '#ffcf90'], [440, '#cfe4f5']] as [number, string][]) { const r = x.createRadialGradient(px, 92, 0, px, 92, 16); r.addColorStop(0, col); r.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = r; x.fillRect(px - 16, 76, 32, 32); }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** half-float, because eight bits end this falloff in a visible rim on a dark street */
function flare() {
  const n = 96, d = new Uint16Array(n * n * 4), h = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const r = Math.min(1, Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2)), v = h(Math.exp(-r * 7) * (1 - r) ** 2), i = (y * n + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = h(1); }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

/** split a triangle list by a convex outline on one flank */
function cut(tris: Tri[], poly: [number, number][], side: number): [Tri[], Tri[]] {
  const inside: Tri[] = [], out: Tri[] = [];
  const area = poly.reduce((s, a, i) => { const b = poly[(i + 1) % poly.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0), w = Math.sign(area);
  for (const t of tris) {
    if (Math.min(t.p[0] * side, t.p[3] * side, t.p[6] * side) < 0.5) { out.push(t); continue; }
    let work: number[][][] = [[0, 1, 2].map((k) => [...t.p.slice(k * 3, k * 3 + 3), ...t.n.slice(k * 3, k * 3 + 3), ...t.u.slice(k * 2, k * 2 + 2)])];
    const fan = (v: number[][], to: Tri[]) => { for (let k = 1; k + 1 < v.length; k++) { const q = [v[0], v[k], v[k + 1]]; to.push({ p: q.flatMap((a) => a.slice(0, 3)), n: q.flatMap((a) => a.slice(3, 6)), u: q.flatMap((a) => a.slice(6, 8)) }); } };
    for (let e = 0; e < poly.length && work.length; e++) {
      const a = poly[e], b = poly[(e + 1) % poly.length];
      const d = (v: number[]) => w * ((b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[2] - a[0]));
      const next: number[][][] = [];
      for (const v of work) {
        const i: number[][] = [], o: number[][] = [];
        for (let k = 0; k < v.length; k++) {
          const c = v[k], m = v[(k + 1) % v.length], dc = d(c), dm = d(m);
          (dc >= 0 ? i : o).push(c);
          if (dc >= 0 !== dm >= 0) { const s = dc / (dc - dm), x = c.map((q, j) => q + (m[j] - q) * s); i.push(x); o.push(x); }
        }
        if (o.length > 2) fan(o, out);
        if (i.length > 2) next.push(i);
      }
      work = next;
    }
    for (const v of work) fan(v, inside);
  }
  return [inside, out];
}
const build = (tris: Tri[], dx = 0, dz = 0) => {
  const g = new THREE.BufferGeometry(), p = tris.flatMap((t) => t.p);
  for (let i = 0; i < p.length; i += 3) { p[i] -= dx; p[i + 2] -= dz; }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(tris.flatMap((t) => t.n), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap((t) => t.u), 2));
  return g;
};

export async function carKit(): Promise<CarKit> {
  const glb = (await new GLTFLoader().parseAsync(await bytes('p405.glb'), '')).scene;
  glb.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(glb), K = LEN / (box.max.z - box.min.z);
  const env = sky(), shell = new THREE.Group(), plain = new THREE.Group(), doors = [new THREE.Group(), new THREE.Group()];
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (src: THREE.MeshStandardMaterial) => {
    let m = mats.get(src.name);
    if (m) return m;
    m = src.clone(); m.envMap = env; m.side = THREE.DoubleSide;
    if (/Body/.test(src.name)) { m.color.setHex(0xa9adae); m.metalness = 0.42; m.roughness = 0.3; m.envMapIntensity = 1.5; } else if (/Plastic/.test(src.name)) { m.metalness = 0.1; m.metalnessMap = null; m.roughness = 0.22; m.roughnessMap = null; m.envMapIntensity = 0.8; } else if (/Light/.test(src.name)) { m.emissiveIntensity = 0.12; m.envMapIntensity = 1.2; m.metalness = 0.2; m.roughness = 0.15; } else { m.metalness = Math.min(0.6, m.metalness); m.envMapIntensity = 0.9; if (/Wheel/.test(src.name)) { m.roughness = 0.7; m.metalnessMap = null; m.metalness = 0.15; m.color.setHex(0x9a9a98); } }
    mats.set(src.name, m);
    return m;
  };
  const wheels: { m: THREE.Mesh; c: THREE.Vector3 }[] = [];
  glb.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    const g = (me.geometry.index ? me.geometry.toNonIndexed() : me.geometry.clone()).applyMatrix4(me.matrixWorld);
    g.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2); g.scale(K, K, K);
    const m = mat(me.material as THREE.MeshStandardMaterial);
    if (/wheel_/.test(me.name)) { g.computeBoundingBox(); const c = g.boundingBox!.getCenter(new THREE.Vector3()); g.translate(-c.x, -c.y, -c.z); wheels.push({ m: new THREE.Mesh(g, m), c }); return; }
    const P = g.getAttribute('position').array, N = g.getAttribute('normal').array, U = g.getAttribute('uv')?.array;
    const pm = new THREE.Mesh(g, m); pm.name = m.name; plain.add(pm);
    let rest: Tri[] = [];
    for (let i = 0; i < P.length / 9; i++) rest.push({ p: [...P.slice(i * 9, i * 9 + 9)], n: [...N.slice(i * 9, i * 9 + 9)], u: U ? [...U.slice(i * 6, i * 6 + 6)] : [0, 0, 0, 0, 0, 0] });
    [-1, 1].forEach((s, k) => {
      for (const poly of [LOWER, UPPER]) {
        const [a, b] = cut(rest, poly, s);
        rest = b;
        if (a.length) { const q = new THREE.Mesh(build(a, s * HINGE.x, HINGE.z), m); q.name = m.name; doors[k].add(q); }
      }
    });
    const q = new THREE.Mesh(build(rest), m); q.name = m.name; shell.add(q);
  });
  // cabin
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 1 }), hard = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.75 }), trim = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.95, side: THREE.DoubleSide });
  const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const q = new THREE.Mesh(g, m); q.position.set(x, y, z); q.rotation.x = rx; p.add(q); return q; };
  const pad = (w: number, h: number, d: number) => { const s = new THREE.Shape(), r = 0.05; s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); const g = new THREE.ExtrudeGeometry(s, { depth: d - 0.05, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 3, curveSegments: 5 }); g.translate(0, 0, -(d - 0.05) / 2); return g; };
  add(shell, new THREE.BoxGeometry(1.5, 0.05, 2.5), hard, 0, 0.27, -0.25);
  add(shell, new THREE.BoxGeometry(1.45, 0.42, 0.34), hard, 0, 0.74, 0.86);
  add(shell, new THREE.BoxGeometry(1.45, 0.6, 0.06), hard, 0, 0.5, 1.02);
  add(shell, new THREE.BoxGeometry(0.96, 0.02, 1.0), trim, 0, 1.37, -0.32);
  for (const x of [-0.36, 0.36]) { add(shell, pad(0.5, 0.2, 0.52), cloth, x, 0.42, 0.06); add(shell, pad(0.48, 0.62, 0.16), cloth, x, 0.79, -0.27, -0.2); add(shell, pad(0.26, 0.17, 0.09), cloth, x, 1.18, -0.36, -0.2); }
  add(shell, pad(1.3, 0.2, 0.5), cloth, 0, 0.42, -0.85); add(shell, pad(1.3, 0.6, 0.16), cloth, 0, 0.78, -1.16, -0.25);
  add(shell, new THREE.BoxGeometry(0.2, 0.2, 0.7), hard, 0, 0.4, 0.4);
  const sw = add(shell, new THREE.TorusGeometry(0.18, 0.016, 8, 26), hard, 0.36, 0.84, 0.58, -0.45); void sw;
  add(shell, new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), hard, 0.36, 0.84, 0.59, 1.1);
  // inner skin of each door
  [-1, 1].forEach((s, k) => {
    const sh = new THREE.Shape(); sh.moveTo(-0.02, 0.36); sh.lineTo(-0.02, 0.93); sh.lineTo(-1.0, 0.93); sh.lineTo(-1.0, 0.36); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false }); g.rotateY(-Math.PI / 2);
    const q = add(doors[k], g, trim, s * -0.055 + 0.035, 0, 0); q.name = 'trim';
    add(doors[k], pad(0.07, 0.06, 0.5), hard, s * -0.12, 0.66, -0.55);
    add(doors[k], new THREE.BoxGeometry(0.03, 0.12, 0.42), hard, s * -0.1, 0.43, -0.4);
  });
  for (const g of [shell, plain]) for (const w of wheels) { const h = new THREE.Group(); h.name = 'wheel'; h.position.copy(w.c); h.add(w.m.clone()); g.add(h); }
  for (const g of [shell, plain, ...doors]) g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  return { shell, doors, plain };
}

export class Car {
  root = new THREE.Group();
  /** [passenger side, driver side]; 0 shut, 1 open */
  private leaf: THREE.Group[] = [];
  private wheels: THREE.Object3D[] = [];
  private glows: THREE.Sprite[] = [];
  private tails: THREE.Sprite[] = [];
  constructor(kit: CarKit, hero: boolean, tint?: number) {
    // the film drives toward -z, the model faces +z
    const b = new THREE.Group();
    b.rotation.y = Math.PI;
    b.add((hero ? kit.shell : kit.plain).clone(true));
    if (hero) kit.doors.forEach((d, k) => { const l = d.clone(true); l.position.set((k ? 1 : -1) * HINGE.x, 0, HINGE.z); b.add(l); this.leaf.push(l); });
    if (tint !== undefined) b.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && /Body/.test(m.name)) { m.material = (m.material as THREE.MeshStandardMaterial).clone(); (m.material as THREE.MeshStandardMaterial).color.setHex(tint); } });
    b.traverse((o) => { if (o.name === 'wheel') this.wheels.push(o); });
    this.root.add(b);
    if (hero) {
      const t = flare();
      const sp = (x: number, y: number, z: number, c: THREE.Color, s: number, l: THREE.Sprite[]) => {
        const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
        p.position.set(x, y, z); p.scale.setScalar(s); this.root.add(p); l.push(p);
      };
      for (const s of [-1, 1]) { sp(s * 0.62, 0.67, -2.2, new THREE.Color(1.3, 1.2, 0.95), 1.9, this.glows); sp(s * 0.62, 0.67, -2.17, new THREE.Color(2.2, 2.1, 1.9), 0.24, this.glows); sp(s * 0.65, 0.78, 2.24, new THREE.Color(0.9, 0.03, 0.02), 0.5, this.tails); }
      this.lamps(0, 0);
    }
  }
  /** seen from the driver's seat the left door is his */
  doors(driver: number, passenger: number) {
    const e = (k: number) => { const q = Math.max(0, Math.min(1, k)); return q * q * (3 - 2 * q) * 1.12; };
    // after the half turn the model's +x flank is the left one
    if (this.leaf.length) { this.leaf[1].rotation.y = -e(driver); this.leaf[0].rotation.y = e(passenger); }
  }
  lamps(front: number, rear: number) {
    for (const g of this.glows) { g.visible = front > 0; (g.material as THREE.SpriteMaterial).opacity = front; }
    for (const g of this.tails) { g.visible = rear > 0; (g.material as THREE.SpriteMaterial).opacity = Math.min(1, rear); g.scale.setScalar(0.3 + rear * 0.2); }
  }
  roll(d: number) { for (const w of this.wheels) w.rotation.x += d / 0.303; }
}
