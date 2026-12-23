/// <reference types="vite/client" />
import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Real people for the ending. Meshes, clothes, skins and weights come   */
/* from MakeHuman's CC0 assets, fitted and packed offline into one blob  */
/* per person; everything they do is posed here in code.                 */
/* ------------------------------------------------------------------ */

const F = import.meta.glob('../assets/cine/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const asset = (n: string) => F[`../assets/cine/${n}`];

export async function bytes(n: string): Promise<ArrayBuffer> {
  const u = asset(n);
  if (!u.startsWith('data:')) return (await fetch(u)).arrayBuffer();
  const s = atob(u.slice(u.indexOf(',') + 1));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b.buffer;
}
const loader = new THREE.TextureLoader();
export async function image(n: string, srgb = true): Promise<THREE.Texture> {
  const t = await loader.loadAsync(asset(n));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface Bone { n: string; p: number; h: number[]; t: number[] }
interface Part { name: string; n: number; i: number; lo: number[]; hi: number[]; ul: number[]; uh: number[]; c: boolean; o: number; m?: number[] }
/** sculpted face shapes, in the order they are packed */
export const FACE = ['open', 'wide', 'round', 'press', 'fear', 'blink'] as const;
export interface HumanData { bones: Bone[]; geo: Record<string, THREE.BufferGeometry>; mats: Record<string, THREE.Material>; sex: Cast }
/** m: the boy, f: the girl, z: what is left of an officer */
export type Cast = 'm' | 'f' | 'z';

export async function loadHuman(sex: Cast): Promise<HumanData> {
  const buf = await bytes({ m: 'male.bin', f: 'female.bin', z: 'cop.bin' }[sex]);
  const hl = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as { bones: Bone[]; parts: Part[] };
  const base = 4 + hl;
  const pad = (n: number) => (n + 3) & ~3;
  const geo: Record<string, THREE.BufferGeometry> = {};
  for (const e of head.parts) {
    let o = base + e.o;
    const g = new THREE.BufferGeometry();
    const P = new Uint16Array(buf, o, e.n * 3); o += pad(e.n * 6);
    const N = new Int8Array(buf, o, e.n * 3); o += pad(e.n * 3);
    const U = new Uint16Array(buf, o, e.n * 2); o += pad(e.n * 4);
    const SI = new Uint8Array(buf, o, e.n * 4); o += e.n * 4;
    const SW = new Uint8Array(buf, o, e.n * 4); o += e.n * 4;
    const p = new Float32Array(e.n * 3), n = new Float32Array(e.n * 3), u = new Float32Array(e.n * 2);
    for (let i = 0; i < e.n; i++) {
      for (let k = 0; k < 3; k++) { p[i * 3 + k] = e.lo[k] + (P[i * 3 + k] / 65535) * (e.hi[k] - e.lo[k]); n[i * 3 + k] = N[i * 3 + k] / 127; }
      for (let k = 0; k < 2; k++) u[i * 2 + k] = e.ul[k] + (U[i * 2 + k] / 65535) * (e.uh[k] - e.ul[k]);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(SI.slice(), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(SW.slice(), 4, true));
    if (e.c) { g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(buf, o, e.n * 3).slice(), 3, true)); o += pad(e.n * 3); }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, o, e.i).slice(), 1)); o += pad(e.i * 2);
    if (e.m) {
      g.morphTargetsRelative = true;
      g.morphAttributes.position = e.m.map((k) => {
        const q = new Int8Array(buf, o, e.n * 3), f = new Float32Array(e.n * 3);
        for (let i = 0; i < f.length; i++) f[i] = (q[i] / 127) * k;
        o += pad(e.n * 3);
        return new THREE.BufferAttribute(f, 3);
      });
    }
    geo[e.name] = g;
  }
  const s = sex, opt = (n: string, srgb = true) => (asset(n) ? image(n, srgb) : Promise.resolve(null));
  const [skin, cloth, clothN, legs, legsN, shoes, hair, eye, brow, lash, teeth] = await Promise.all([
    image(`${s}_skin.webp`), image(`${s}_cloth.webp`), opt(`${s}_cloth_n.webp`, false), opt(`${s}_legs.webp`), opt(`${s}_legs_n.webp`, false), image(`${s}_shoes.webp`), opt(`${s}_hair.webp`), image('eye.webp'), opt(`${s}_brow.webp`), image('lash.webp'), image('teeth.webp'),
  ]);
  const M = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const mats: Record<string, THREE.Material> = {
    skin: M({ map: skin, vertexColors: true, roughness: s === 'z' ? 0.42 : 0.56 }),
    cloth: M({ map: cloth, normalMap: clothN, color: s === 'm' ? new THREE.Color(1.5, 1.35, 1.35) : 0xffffff, roughness: 0.94, side: THREE.DoubleSide }),
    shirt: M({ color: 0x17181b, roughness: 0.95, side: THREE.DoubleSide }),
    legs: M({ map: legs, normalMap: legsN, roughness: 0.92, side: THREE.DoubleSide }),
    shoes: M({ map: shoes, roughness: 0.6 }),
    cap: M({ color: 0x0b0b0d, roughness: 0.9, side: THREE.DoubleSide }),
    hair: M({ map: hair, alphaTest: 0.32, side: THREE.DoubleSide, roughness: 0.82, color: s === 'm' ? 0x4d4643 : 0x5a4a42 }),
    eyes: s === 'z' ? M({ map: eye, color: 0xb9c4b4, emissive: 0x9fb0a0, emissiveIntensity: 0.35, roughness: 0.2 }) : M({ map: eye, roughness: 0.08 }),
    brow: M({ map: brow, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    lash: M({ map: lash, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    teeth: M({ map: teeth, roughness: 0.35, color: s === 'z' ? 0x8a7a55 : 0xc9c4b8 }),
  };
  return { bones: head.bones, geo, mats, sex };
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v1 = V(0, 0, 0);

/** limb directions in body space: +z forward, +y up, +x the person's left */
export interface HumanPose {
  hip: THREE.Vector3; hipRot: THREE.Euler; spine: THREE.Euler; chest: THREE.Euler; neck: THREE.Euler; head: THREE.Euler;
  armL: [THREE.Vector3, THREE.Vector3]; armR: [THREE.Vector3, THREE.Vector3];
  legL: [THREE.Vector3, THREE.Vector3]; legR: [THREE.Vector3, THREE.Vector3];
  footL: number; footR: number; fist: number; jaw: number; lids: number;
  /** face: 0..1 */
  fear: number; wide: number; round: number; press: number;
}
export const rest = (): HumanPose => ({
  hip: V(0, 0, 0), hipRot: new THREE.Euler(), spine: new THREE.Euler(), chest: new THREE.Euler(), neck: new THREE.Euler(), head: new THREE.Euler(),
  armL: [V(0.16, -1, 0.02), V(0.06, -1, 0.16)], armR: [V(-0.16, -1, 0.02), V(-0.06, -1, 0.16)],
  legL: [V(0.06, -1, 0.03), V(0.02, -1, -0.03)], legR: [V(-0.06, -1, 0.03), V(-0.02, -1, -0.03)],
  footL: 0, footR: 0, fist: 0.35, jaw: 0, lids: 0, fear: 0, wide: 0, round: 0, press: 0,
});

/** [open, wide, round, press] */
type Viseme = [number, number, number, number];
function visemes(text: string): Viseme[] {
  const out: Viseme[] = [];
  const word = text.replace(/[\u200c.،؟!…]/g, (c) => (c === '\u200c' ? '' : ' _ '));
  let last = 'c';
  for (const ch of word) {
    if (ch === '_') { out.push([0, 0, 0, 0.15], [0, 0, 0, 0.1], [0, 0, 0, 0]); last = 'v'; continue; }
    if (ch === ' ') { if (last !== 'v') out.push([0.08, 0.1, 0, 0]); last = 'v'; continue; }
    if ('آا'.includes(ch)) { out.push([0.55, 0, 0.1, 0], [0.5, 0, 0.1, 0]); last = 'v'; } else if (ch === 'و') { out.push([0.18, 0, 0.75, 0], [0.16, 0, 0.6, 0]); last = 'v'; } else if (ch === 'ی') { out.push([0.14, 0.6, 0, 0], [0.12, 0.5, 0, 0]); last = 'v'; } else {
      // Persian does not write its short vowels: open a little between consonants
      if (last === 'c') out.push([0.3, 0.25, 0, 0]);
      if ('بمپ'.includes(ch)) out.push([0, 0, 0, 0.9]); else if ('فو'.includes(ch)) out.push([0.05, 0.2, 0, 0.45]); else if ('شچجژ'.includes(ch)) out.push([0.1, 0, 0.45, 0]); else if ('سزتدنلر'.includes(ch)) out.push([0.1, 0.3, 0, 0]); else out.push([0.2, 0.1, 0, 0]);
      last = 'c';
    }
  }
  out.push([0, 0, 0, 0]);
  return out;
}

export class Human {
  root = new THREE.Group();
  private b: Record<string, THREE.Bone> = {};
  private dir: Record<string, THREE.Vector3> = {};
  private blink = 1 + Math.random() * 3;
  private t = Math.random() * 9;
  pose = rest();
  private faces: THREE.SkinnedMesh[] = [];
  private talk: { at: number; len: number; keys: Viseme[] } | null = null;
  private mouth = { open: 0, wide: 0, round: 0, press: 0 };
  /** speak a Persian line over `len` seconds; the lips follow its letters */
  say(text: string, len: number) { this.talk = { at: 0, len, keys: visemes(text) }; }
  hush() { this.talk = null; }
  height: number;
  constructor(d: HumanData, only?: string[], tint?: number) {
    const bones = d.bones.map((x) => { const b = new THREE.Bone(); b.name = x.n; return b; });
    d.bones.forEach((x, i) => {
      const p = x.p >= 0 ? d.bones[x.p].h : [0, 0, 0];
      bones[i].position.set(x.h[0] - p[0], x.h[1] - p[1], x.h[2] - p[2]);
      if (x.p >= 0) bones[x.p].add(bones[i]);
      this.b[x.n] = bones[i];
    });
    const H = (n: string) => V(...(d.bones.find((x) => x.n === n)!.h as [number, number, number]));
    for (const s of ['.L', '.R']) {
      this.dir['upperarm01' + s] = H('lowerarm01' + s).sub(H('upperarm01' + s)).normalize();
      this.dir['lowerarm01' + s] = H('wrist' + s).sub(H('lowerarm01' + s)).normalize();
      this.dir['upperleg01' + s] = H('lowerleg01' + s).sub(H('upperleg01' + s)).normalize();
      this.dir['lowerleg01' + s] = H('foot' + s).sub(H('lowerleg01' + s)).normalize();
    }
    this.root.add(bones[0]);
    this.height = H('head').y;
    this.root.updateMatrixWorld(true);
    const sk = new THREE.Skeleton(bones);
    for (const [n, g] of Object.entries(d.geo)) {
      if (only && !only.includes(n)) continue;
      let m = d.mats[n];
      if (tint !== undefined && n === 'cloth') { m = m.clone(); (m as THREE.MeshStandardMaterial).map = null; (m as THREE.MeshStandardMaterial).color.setHex(tint); }
      // in the crowd a cap reads as short hair
      if (tint !== undefined && n === 'cap') { m = m.clone(); (m as THREE.MeshStandardMaterial).color.setHex(0x15100d); }
      const me = new THREE.SkinnedMesh(g, m);
      me.bind(sk, new THREE.Matrix4());
      me.castShadow = n !== 'brow' && n !== 'lash';
      me.receiveShadow = true;
      me.frustumCulled = false;
      if (g.morphAttributes.position) { me.updateMorphTargets(); this.faces.push(me); }
      if (n === 'brow') me.renderOrder = 1;
      if (n === 'lash') me.renderOrder = 2;
      this.root.add(me);
    }
    // feet on the ground
    this.floor = Math.min(...d.bones.filter((x) => x.n.startsWith('foot')).map((x) => x.h[1])) - 0.085;
    this.hip0 = bones[0].position.clone();
  }
  private floor: number;
  /** standing height of the hip joint */
  get hipH() { return this.hip0.y - this.floor; }
  private hip0: THREE.Vector3;
  bone(n: string) { return this.b[n]; }
  /** turn a bone so that its limb points along dir (body space), whatever its parents do */
  private aim(n: string, dir: THREE.Vector3, body: THREE.Quaternion) {
    const b = this.b[n];
    b.parent!.getWorldQuaternion(q1);
    q2.copy(body).invert().multiply(q1).invert(); // body -> parent space
    v1.copy(dir).normalize().applyQuaternion(q2);
    b.quaternion.setFromUnitVectors(this.dir[n], v1);
    b.updateMatrixWorld(true);
  }
  update(dt: number) {
    this.t += dt;
    const p = this.pose, b = this.b;
    b.root.position.copy(this.hip0).add(p.hip);
    b.root.position.y -= this.floor;
    b.root.quaternion.setFromEuler(p.hipRot);
    b.spine04.quaternion.setFromEuler(p.spine);
    b.spine02.quaternion.setFromEuler(p.chest);
    b.neck01.quaternion.setFromEuler(p.neck);
    b.head.quaternion.setFromEuler(p.head);
    this.blink -= dt;
    if (this.blink < -0.14) this.blink = 1.2 + Math.random() * 3.6 - p.fear * 0.6;
    const lid = Math.max(p.lids, this.blink < 0 ? Math.sin((-this.blink / 0.14) * Math.PI) : 0);
    // mouth: speech on top of breath, eased the way muscles move
    let o = p.jaw * 0.75, w = p.wide, r = p.round, c = p.press;
    if (this.talk) {
      const k = this.talk; k.at += dt;
      const u = (k.at / k.len) * k.keys.length, i = Math.floor(u);
      if (i >= k.keys.length) this.talk = null;
      else { const v = k.keys[i]; o = Math.max(p.jaw * 0.2, v[0]); w += v[1]; r += v[2]; c += v[3]; }
    }
    const m = this.mouth, e = 1 - Math.exp(-dt * 17);
    m.open += (o - m.open) * e; m.wide += (w - m.wide) * e; m.round += (r - m.round) * e; m.press += (c - m.press) * e;
    for (const f of this.faces) { const q = f.morphTargetInfluences!; q[0] = m.open; q[1] = m.wide; q[2] = m.round; q[3] = m.press; q[4] = p.fear; q[5] = Math.min(1, lid); }
    // nobody holds a head perfectly still while talking
    const n = this.t, live = 0.012 + (this.talk ? 0.03 : 0) + p.fear * 0.008;
    b.head.quaternion.multiply(q1.setFromEuler(new THREE.Euler(Math.sin(n * 2.3) * live + m.open * 0.05, Math.sin(n * 1.37 + 1) * live * 1.3, Math.sin(n * 1.71 + 2) * live)));
    for (const s of ['.L', '.R']) { b['finger3-1' + s].rotation.z = (s === '.L' ? -1 : 1) * p.fist * 1.0; b['finger3-2' + s].rotation.z = (s === '.L' ? -1 : 1) * p.fist * 1.3; }
    this.root.updateMatrixWorld(true);
    const body = this.root.getWorldQuaternion(new THREE.Quaternion());
    for (const [s, a, l, f] of [['.L', p.armL, p.legL, p.footL], ['.R', p.armR, p.legR, p.footR]] as [string, THREE.Vector3[], THREE.Vector3[], number][]) {
      this.aim('upperarm01' + s, a[0], body);
      this.aim('lowerarm01' + s, a[1], body);
      this.aim('upperleg01' + s, l[0], body);
      this.aim('lowerleg01' + s, l[1], body);
      // keep soles level, plus the requested pitch
      const foot = b['foot' + s];
      foot.parent!.getWorldQuaternion(q1);
      foot.quaternion.copy(q1).invert().multiply(body).multiply(q2.setFromAxisAngle(V(1, 0, 0), f));
    }
  }
  /** walk or run cycle; ph advances with distance */
  gait(ph: number, k: number, run = false) {
    const p = this.pose, S = Math.sin(ph), C = Math.cos(ph);
    const A = (run ? 0.95 : 0.44) * k;
    const leg = (s: number, c: number, x: number): [THREE.Vector3, THREE.Vector3] => {
      const th = s * A + (run ? 0.22 : 0.06) * k;
      const kn = th - ((run ? 1.45 : 0.72) * Math.max(0, c) + (run ? 0.35 : 0.1)) * k;
      return [V(x * 0.05, -Math.cos(th), Math.sin(th)), V(x * 0.02, -Math.cos(kn), Math.sin(kn))];
    };
    p.legL = leg(S, C, 1); p.legR = leg(-S, -C, -1);
    p.footL = Math.max(0, -S) * 0.6 * k; p.footR = Math.max(0, S) * 0.6 * k;
    const arm = (s: number, x: number): [THREE.Vector3, THREE.Vector3] => {
      const a = s * (run ? 0.85 : 0.36) * k, e = a + (run ? 1.5 : 0.3);
      return [V(x * 0.17, -Math.cos(a), Math.sin(a)), V(x * (run ? -0.12 : 0.03), -Math.cos(e), Math.sin(e))];
    };
    p.armL = arm(-S, 1); p.armR = arm(S, -1);
    p.hip.y = -(run ? 0.055 : 0.018) * k + Math.abs(C) * (run ? 0.06 : 0.022) * k;
    p.hipRot.set(0, -S * 0.12 * k, 0);
    p.spine.set((run ? 0.2 : 0.045) * k, S * 0.1 * k, 0);
    p.chest.set(0, S * 0.12 * k, 0);
    p.neck.set(run ? -0.1 * k : 0, 0, 0);
  }
  dispose() { this.root.traverse((o) => { (o as THREE.SkinnedMesh).skeleton?.dispose?.(); }); }
}
void UP;
