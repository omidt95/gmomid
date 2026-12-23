import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CineSound } from './audio';
import { Car, carKit } from './car';
import { Creature } from './enemy';
import { bytes, Human, image, loadHuman, rest, type HumanPose } from './human';
import { Officer } from './officer';
import { bloodTexture, drawMemorial, drawSign, rng, smokeTexture, type Pbr, type TexName } from './textures';

/* ------------------------------------------------------------------ */
/* The ending. He walks out of the station into an emptied Tehran, finds */
/* a car, sees what the city is running from, and hits the girl who got  */
/* away from it. The hospital he takes her to is worse than the metro.   */
/* ------------------------------------------------------------------ */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, k: number) => { const q = Math.max(0, Math.min(1, k)); return a + (b - a) * q * q * (3 - 2 * q); };
const lin = (a: number, b: number, k: number) => a + (b - a) * Math.max(0, Math.min(1, k));
const HX = 600; // the hospital corridor lives far from the street

interface Shot { a: number; b: number; /** fades in over this long */ soft?: number; dark?: boolean; set?: () => void; run: (k: number, s: number, dt: number) => void }

export class Ending {
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(40, 1, 0.05, 900);
  t = 0;
  fade = 0;
  fear = 0.04;
  sub = '';
  ready = false;
  static LENGTH = 121;

  private city = new THREE.Group();
  private ward = new THREE.Group();
  private him!: Human;
  private her!: Human;
  private crowd: { h: Human; x: number; z: number; v: number; ph: number }[] = [];
  private things: { c: Creature; x: number; z: number; v: number }[] = [];
  private watcher!: Creature;
  private officer!: Officer;
  private car!: Car;
  private carZ = -10;
  private carX = 2.3;
  private speed = 0;
  private aspect = 1.7;
  private shots: Shot[] = [];
  private cur = -1;
  private cues: [number, () => void][] = [];
  private cueI = 0;
  private overlays: Record<string, THREE.Mesh> = {};
  private key = new THREE.SpotLight(0xbfd8ea, 0, 26, 0.6, 0.9, 1.5);
  private beam = new THREE.SpotLight(0xfff0d0, 0, 75, 0.5, 0.75, 1.15);
  private beam2 = new THREE.SpotLight(0xfff0d0, 0, 75, 0.5, 0.75, 1.15);
  private p = [new THREE.PointLight(0xffffff, 0, 30, 1.6), new THREE.PointLight(0xffffff, 0, 30, 1.6), new THREE.PointLight(0xffffff, 0, 30, 1.6)];
  private hemi = new THREE.HemisphereLight(0x7f9fb8, 0x15171b, 0.8);
  private moon = new THREE.DirectionalLight(0x8fb2d0, 0.7);
  private snow!: THREE.Points;
  private smoke: THREE.Sprite[] = [];
  private sign!: THREE.MeshStandardMaterial;
  private flames: THREE.Mesh[] = [];
  private tubes: { m: THREE.MeshBasicMaterial; z: number }[] = [];
  private chair!: THREE.Object3D;
  private doorLeaf!: THREE.Object3D;
  private dir = V(0, 0, 1);
  private hand = 0;

  constructor(private tex: Record<TexName, Pbr>, private low: boolean, private snd: CineSound) {}

  /* ================= building ================= */

  private mat(p: Pbr | null, color: number, o: THREE.MeshStandardMaterialParameters = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.88, ...o });
    if (p) { m.map = p.map; m.normalMap = p.normalMap; m.roughnessMap = p.roughnessMap; m.roughness = 1; }
    return m;
  }
  private add(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = this.city, cast = true) {
    const me = new THREE.Mesh(g, m);
    me.position.set(x, y, z);
    me.castShadow = cast && !this.low;
    me.receiveShadow = !this.low;
    p.add(me);
    return me;
  }
  private uv(g: THREE.BufferGeometry, ku: number, kv = ku) { const u = g.getAttribute('uv'); for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * ku, u.getY(i) * kv); return g; }

  async load() {
    const gl = async (n: string) => { const g = await new GLTFLoader().parseAsync(await bytes(n + '.glb'), ''); g.scene.traverse((o) => { o.castShadow = o.receiveShadow = !this.low; }); return g.scene; };
    const [md, fd, zd, kit, fa, fb, hosp, sky, cock, win, covered, lamp, wheel, bed] = await Promise.all([
      loadHuman('m'), loadHuman('f'), loadHuman('z'), carKit(), image('facade_a.webp'), image('facade_b.webp'), image('hospital.webp'), image('skyline.webp'), image('cockpit.webp'), image('window.webp'),
      gl('covered_car'), gl('street_lamp_01'), gl('wheelchair_01'), gl('old_bed_frame'),
    ]);
    const s = this.scene;
    s.background = new THREE.Color(0x0a1018);
    s.fog = new THREE.FogExp2(0x0b131b, 0.0105);
    s.add(this.city, this.ward, this.cam, this.hemi, this.moon, this.key, this.key.target, this.beam, this.beam.target, this.beam2, this.beam2.target, ...this.p);
    this.moon.position.set(-30, 60, 20);
    for (const l of this.low ? [] : [this.key, this.beam]) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0012; l.shadow.normalBias = 0.018; l.shadow.camera.near = 0.3; }
    this.street(fa, fb, hosp, sky, covered, lamp, kit);
    this.hospital(wheel, bed);
    // cast
    this.him = new Human(md);
    this.her = new Human(fd);
    s.add(this.him.root, this.her.root);
    const n = this.low ? 4 : 7, tm = [0x8a8f98, 0x6d5c4a, 0x9a9a92, 0x4c5a6a], tf = [0x6a6f7a, 0x4a4a52, 0x8a5a4a, 0x3f5a50], r = rng(9);
    for (let i = 0; i < n; i++) {
      const w = i % 2 === 1, h = new Human(w ? fd : md, ['skin', 'shirt', 'cloth', 'legs', 'shoes', 'hair', 'cap', 'eyes'], (w ? tf : tm)[i % 4]);
      const k = w ? 0.94 + r() * 0.06 : 0.96 + r() * 0.08;
      h.root.scale.setScalar(k);
      this.crowd.push({ h, x: -10.5 - r() * 8, z: -123.4 + i * 1.05 + r() * 0.6, v: 3.9 + r() * 0.9, ph: r() * 6 });
      this.city.add(h.root);
    }
    for (let i = 0; i < 3; i++) { const c = new Creature(this.tex.skin); this.things.push({ c, x: i ? -5 + i * 2.2 : 7.5, z: -122.2 + i * 2.7, v: 5.1 - i * 0.25 }); this.city.add(c.root); }
    this.watcher = new Creature(this.tex.skin);
    s.add(this.watcher.root);
    this.officer = new Officer(zd);
    s.add(this.officer.root);
    this.car = new Car(kit, true);
    this.city.add(this.car.root);
    // car interiors, photographed and keyed: planes that ride with the lens
    for (const [k, t] of [['cock', cock], ['win', win]] as [string, THREE.Texture][]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false, depthTest: false, depthWrite: false }));
      const im = t.image as { width: number; height: number };
      m.userData.a = im.width / im.height;
      m.renderOrder = 60;
      m.frustumCulled = false;
      this.cam.add(m);
      this.overlays[k] = m;
    }
    this.direct();
    this.apply(0, 0);
  }

  private street(fa: THREE.Texture, fb: THREE.Texture, hosp: THREE.Texture, sky: THREE.Texture, covered: THREE.Object3D, lampGlb: THREE.Object3D, kit: Awaited<ReturnType<typeof carKit>>) {
    const r = rng(41), T = this.tex, c = this.city;
    // the Alborz, the smoke and the blacked-out skyline, wrapped around the horizon
    const cyl = new THREE.CylinderGeometry(420, 420, 300, 48, 1, true, Math.PI - 1.42, 2.84);
    const sm = new THREE.MeshBasicMaterial({ map: sky, side: THREE.BackSide, fog: false, color: new THREE.Color(0.9, 0.95, 1.05) });
    sky.wrapS = THREE.RepeatWrapping; sky.repeat.x = -1;
    const pan = this.add(cyl, sm, 0, 62, -60, c, false);
    pan.receiveShadow = false;
    this.add(new THREE.CylinderGeometry(424, 424, 300, 24, 1, true, -1.75, 3.5), new THREE.MeshBasicMaterial({ color: 0x0b121b, side: THREE.BackSide, fog: false }), 0, 62, -60, c, false);
    this.add(new THREE.CircleGeometry(424, 32), new THREE.MeshBasicMaterial({ color: 0x16243a, side: THREE.BackSide, fog: false }), 0, 211, -60, c, false).rotation.x = -Math.PI / 2;
    // asphalt, kerbs, pavements
    // one even sheet of wet asphalt; the metro's puddle map is far too patchy for a street
    const road = this.mat(null, 0x20242a, { roughness: 0.5 }); road.map = T.concrete.map; road.normalMap = T.concfloor.normalMap; road.normalScale.set(0.55, 0.55); road.color.setHex(0x3a4048);
    this.add(this.uv(new THREE.PlaneGeometry(14, 300, 1, 1), 3.5, 75), road, 0, 0, -120, c, false).rotation.x = -Math.PI / 2;
    this.add(this.uv(new THREE.PlaneGeometry(90, 12.4), 22, 3), road, -52, 0.004, -120, c, false).rotation.x = -Math.PI / 2;
    this.add(this.uv(new THREE.PlaneGeometry(70, 30), 17, 7.5), road, 0, 0.002, 14, c, false).rotation.x = -Math.PI / 2;
    const slab = this.mat(T.terrazzo, 0x6d7378), kerb = this.mat(T.concrete, 0x8c9296);
    const walk = (x: number, z0: number, z1: number) => {
      this.add(this.uv(new THREE.BoxGeometry(4.2, 0.16, z0 - z1), 1, (z0 - z1) / 4), slab, x, 0.08, (z0 + z1) / 2, c, false);
      this.add(new THREE.BoxGeometry(0.18, 0.2, z0 - z1), kerb, x - Math.sign(x) * 2.1, 0.09, (z0 + z1) / 2, c, false);
    };
    walk(9.1, 0, -248); walk(-9.1, 0, -113.6); walk(-9.1, -126.4, -248);
    const dash = new THREE.MeshStandardMaterial({ color: 0x9a9a92, roughness: 0.9 });
    const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.14, 2.4).rotateX(-Math.PI / 2), dash, 38);
    for (let i = 0; i < 38; i++) dashes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0.012, 2 - i * 6.4));
    c.add(dashes);
    // facades
    const mk = (t: THREE.Texture, col: number) => new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.32, color: col, roughness: 0.95 });
    const F = [mk(fa, 0xd9dde2), mk(fb, 0xe6e6e6), mk(fa, 0xb9b2a6), mk(fb, 0xb8c0c8)], side = this.mat(T.concrete, 0x3c4046);
    const building = (x: number, z: number, w: number, h: number, ry: number, i: number) => {
      const g = new THREE.Group();
      const m = F[i % 4], a = i % 2 ? 1.5 : 1.165;
      const f = this.add(new THREE.PlaneGeometry(w, h), m, 0, h / 2, 0.01, g);
      const u = f.geometry.getAttribute('uv'), k = Math.min(1, w / h / a);
      for (let q = 0; q < 4; q++) u.setX(q, 0.5 + (u.getX(q) - 0.5) * k);
      this.add(new THREE.BoxGeometry(w, h, 9), side, 0, h / 2, -4.55, g);
      // parapet and roof clutter break the straight line
      this.add(new THREE.BoxGeometry(w + 0.3, 0.5, 0.5), side, 0, h + 0.1, 0, g);
      if (i % 3 === 0) this.add(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 10), side, w * 0.2, h + 0.9, -3, g);
      g.position.set(x, 0, z); g.rotation.y = ry; c.add(g);
    };
    let i = 0;
    for (const s of [-1, 1]) for (let z = 0; z > -246;) {
      const w = 13 + r() * 6, h = 12.5 + r() * 5;
      if (s < 0 && z > -126.4 && z - w < -113.6) { if (z > -113.6) building(-11.2, (z - 113.6) / 2, z + 113.6, 13, Math.PI / 2, i++); z = -126.4; continue; }
      building(s * 11.2, z - w / 2, w - 0.05, h, (-s * Math.PI) / 2, i++);
      z -= w;
    }
    for (let x = -11.5; x > -84; x -= 15) { building(x - 7.5, -126.6, 14.9, 13 + r() * 4, 0, i++); building(x - 7.5, -113.4, 14.9, 13 + r() * 4, Math.PI, i++); }
    for (const x of [-26, 26]) { building(x, 2 + Math.abs(x) * 0.0, 28, 15, Math.PI, i++); }
    // the station mouth
    const cl = this.mat(T.stone, 0x8c9498), dark = new THREE.MeshBasicMaterial({ color: 0 });
    for (const x of [-2.7, 2.7]) this.add(this.uv(new THREE.BoxGeometry(0.55, 3.4, 7), 1.5), cl, x, 1.7, 4.6);
    this.add(this.uv(new THREE.BoxGeometry(6.6, 0.5, 7.8), 1.6), cl, 0, 3.6, 4.4);
    this.add(new THREE.PlaneGeometry(4.9, 3.4), dark, 0, 1.7, 7.6).rotation.y = Math.PI;
    this.add(this.uv(new THREE.PlaneGeometry(4.9, 7), 1.4), this.mat(T.terrazzo, 0x6a6f72), 0, 0.012, 4.4).rotation.x = -Math.PI / 2;
    this.add(this.uv(new THREE.BoxGeometry(12, 5.2, 0.4), 4, 2), cl, 9.1, 2.6, 8.2); this.add(this.uv(new THREE.BoxGeometry(12, 5.2, 0.4), 4, 2), cl, -9.1, 2.6, 8.2);
    const sc = document.createElement('canvas');
    sc.width = 1024; sc.height = 256;
    drawSign(sc.getContext('2d')!, 1024, 256, { fa: 'تجریش', en: 'Tajrish', kind: 'station' }, 4);
    const st = new THREE.CanvasTexture(sc);
    st.colorSpace = THREE.SRGBColorSpace;
    this.sign = new THREE.MeshStandardMaterial({ map: st, emissiveMap: st, emissive: 0xffffff, emissiveIntensity: 0.8 });
    this.add(new THREE.PlaneGeometry(4.4, 1.1), this.sign, 0, 4.42, 0.46).rotation.y = Math.PI;
    this.add(new THREE.BoxGeometry(4.6, 1.25, 0.2), side, 0, 4.42, 0.58);
    // abandoned traffic
    const park: [number, number, number, number][] = [[-5.6, -21, 0.05, 0x565c66], [5.7, -34, 0.02, 0x3d2020], [-5.4, -47, -0.3, 0x8f938f], [5.6, -66, Math.PI + 0.06, 0x24303c], [-1.6, -84, 0.9, 0xb0aca0], [-5.7, -101, 0.03, 0x2c3a30], [5.8, -112, 0, 0x6b6b6b], [5.4, -171, 0.2, 0x43261f], [-5.6, -186, -0.04, 0x7a7f86], [5.7, -214, 0.05, 0x20262d], [-30, -123.8, Math.PI / 2, 0x4a4038], [-44, -115.6, 1.75, 0x6a6e72]];
    park.slice(0, this.low ? 5 : 10).forEach(([x, z, a, col], k) => {
      if (k % 4 === 2) { const q = covered.clone(); const b = new THREE.Box3().setFromObject(q), sz = b.getSize(V(0, 0, 0)); q.scale.multiplyScalar(4.5 / Math.max(sz.x, sz.z)); q.position.set(x, 0.01, z); q.rotation.y = a + (sz.x > sz.z ? Math.PI / 2 : 0); c.add(q); return; }
      const q = new Car(kit, false, col); q.root.position.set(x, 0, z); q.root.rotation.y = a; c.add(q.root);
    });
    // street lamps: the grid is down, only a few still burn
    const lb = new THREE.Box3().setFromObject(lampGlb), lh = lb.max.y - lb.min.y;
    for (let k = 0; k < 9; k++) for (const s of [-1, 1]) {
      const z = -12 - k * 27 - (s > 0 ? 13 : 0);
      if (s < 0 && z < -110 && z > -130) continue;
      const q = lampGlb.clone(); q.scale.setScalar(5.6 / lh); q.position.set(s * 7.5, 0.16, z); q.rotation.y = s > 0 ? Math.PI : 0; c.add(q);
    }
    // bare plane trees of Valiasr
    const bark = this.mat(T.concrete, 0x2a2420);
    for (let k = 0; k < 12; k++) {
      const tr = new THREE.Group(), s = k % 2 ? 1 : -1, z = -5 - k * 19;
      if (s < 0 && z < -108 && z > -132) continue;
      this.add(new THREE.CylinderGeometry(0.15, 0.3, 5.4, 8), bark, 0, 2.7, 0, tr);
      for (let j = 0; j < 14; j++) { const l = 1.8 + r() * 2.8, g = new THREE.CylinderGeometry(0.012, 0.07, l, 5); g.translate(0, l / 2, 0); const b = this.add(g, bark, 0, 3 + r() * 2.4, 0, tr); b.rotation.set((r() - 0.5) * 1.9, r() * 6, (r() - 0.5) * 1.9); if (j % 2) { const g2 = new THREE.CylinderGeometry(0.006, 0.025, l * 0.6, 4); g2.translate(0, l * 0.3, 0); const b2 = this.add(g2, bark, 0, l * 0.6, 0, b, false); b2.rotation.set(0.7, r() * 6, 0.4); } }
      // one draw call per tree
      tr.updateMatrixWorld(true);
      const gs: THREE.BufferGeometry[] = [];
      tr.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) gs.push(m.geometry.clone().applyMatrix4(m.matrixWorld)); });
      const one = mergeGeometries(gs);
      gs.forEach((q) => q.dispose());
      if (one) this.add(one, bark, s * 8.3, 0.1, z, c);
    }
    // litter, snow in the gutters, blood where people were
    const pg = new THREE.PlaneGeometry(0.24, 0.32).rotateX(-Math.PI / 2), pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x8c8c84, side: THREE.DoubleSide }), 260);
    const e = new THREE.Euler(), q = new THREE.Quaternion();
    for (let k = 0; k < 260; k++) pm.setMatrixAt(k, new THREE.Matrix4().compose(V((r() - 0.5) * 19, 0.02 + r() * 0.02 + 0, 2 - r() * 240), q.setFromEuler(e.set((r() - 0.5) * 0.4, r() * 6, 0)), V(1, 1, 1)));
    c.add(pm);
    const snowM = this.mat(T.concrete, 0xb9c6d2, { roughness: 1 });
    for (let k = 0; k < 40; k++) { const g = new THREE.SphereGeometry(1, 8, 5); const m = this.add(g, snowM, (r() > 0.5 ? 1 : -1) * (6.6 + r() * 0.7), -0.03, -r() * 240, c, false); m.scale.set(0.4 + r() * 0.5, 0.1 + r() * 0.14, 0.9 + r() * 2.6); }
    const bt = bloodTexture(), bm = new THREE.MeshStandardMaterial({ map: bt, transparent: true, depthWrite: false, roughness: 0.2, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const [x, z, sz] of [[1.2, -30, 2], [-3, -58, 2.6], [0.6, -93, 2.2], [-15, -119, 3], [-23, -122, 2.4], [-9, -118, 2], [0.9, -152, 1.5]]) { const g = new THREE.PlaneGeometry(sz, sz), u = g.getAttribute('uv'), a = Math.floor(r() * 2) / 2, b = Math.floor(r() * 2) / 2; for (let k = 0; k < 4; k++) u.setXY(k, a + u.getX(k) / 2, b + u.getY(k) / 2); this.add(g, bm, x, 0.02, z, c, false).rotation.x = -Math.PI / 2; }
    // fire at the end of the side street, smoke over it
    const st2 = smokeTexture('smoke'), glow = smokeTexture('glow');
    const spr = (t: THREE.Texture, x: number, y: number, z: number, sc2: number, col: THREE.Color, add: boolean, op: number) => { const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color: col, transparent: true, opacity: op, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false })); p.position.set(x, y, z); p.scale.setScalar(sc2); c.add(p); return p; };
    for (let k = 0; k < 9; k++) { const p = spr(st2, -46 + r() * 5, 2 + k * 2.2, -124 + (r() - 0.5) * 3, 6 + k * 2.4, new THREE.Color(0.075, 0.045, 0.03).multiplyScalar(1.6 - k * 0.14), false, 0.75); this.smoke.push(p); }
    for (let k = 0; k < 6; k++) this.smoke.push(spr(glow, -46 + r() * 4, 0.7 + r() * 1.6, -124.4 + r() * 2, 2.4 + r() * 2, new THREE.Color(2.2, 0.75, 0.16), true, 0.7));
    // the hospital closes the avenue
    const hm = new THREE.MeshStandardMaterial({ map: hosp, emissiveMap: hosp, emissive: 0xffffff, emissiveIntensity: 0.75, color: 0xcfd4d8, roughness: 0.95 });
    this.add(new THREE.PlaneGeometry(46, 30.6), hm, 0, 12.0, -268, c, false);
    for (let k = 0; k < 4; k++) this.add(new THREE.BoxGeometry(17 - k, 0.14, 2.2 - k * 0.42), this.mat(null, 0x34383c, { roughness: 0.95 }), 0, 0.07 + k * 0.13, -266.9 - k * 0.21, c);
    for (const x of [-30, 30]) building(x, -267, 14, 14, 0, i++);
    this.add(this.uv(new THREE.PlaneGeometry(74, 22), 18, 5.5), road, 0, 0.003, -257, c, false).rotation.x = -Math.PI / 2;

    const n = this.low ? 700 : 2000, sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).map(() => Math.random()), 3));
    this.snow = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uC: { value: V(0, 0, 0) } }, transparent: true, depthWrite: false,
      vertexShader: 'uniform float uT; uniform vec3 uC; varying float a; void main(){ vec3 s = vec3(34., 13., 44.); vec3 p = position * s; p.y -= uT * (.75 + position.x * .5); p.x += sin(uT * .6 + position.z * 30.) * .6 - uT * .35; p = mod(p - uC + s * .5, s) - s * .5 + uC; vec4 v = viewMatrix * vec4(p, 1.); a = smoothstep(24., 5., -v.z) * smoothstep(.5, 1.4, -v.z); gl_PointSize = clamp(26. / -v.z, 1., 9.); gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(.42,.5,.57), smoothstep(.5, .08, d) * a * .7); }',
    }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  private hospital(wheel: THREE.Object3D, bed: THREE.Object3D) {
    const g = this.ward, T = this.tex, r = rng(77), W = 3.4, H = 2.95, Z0 = 4, Z1 = -46;
    g.position.x = HX;
    const L = Z0 - Z1, mz = (Z0 + Z1) / 2;
    const plane = (w: number, h: number, m: THREE.Material, x: number, y: number, z: number, rx: number, ry: number, ku: number, kv: number) => { const p = this.add(this.uv(new THREE.PlaneGeometry(w, h, Math.ceil(w / 2), 1), ku, kv), m, x, y, z, g, false); p.rotation.set(rx, ry, 0); return p; };
    plane(W, L, this.mat(T.ceramic, 0x77807c), 0, 0, mz, -Math.PI / 2, 0, 1.7, L / 2);
    plane(W, L, this.mat(T.panel, 0x8d948f), 0, H, mz, Math.PI / 2, 0, 0.8, L / 4.8);
    const paint = this.mat(T.paint, 0xa9b8ac);
    for (const s of [-1, 1]) plane(L, H, paint, (s * W) / 2, H / 2, mz, 0, (-s * Math.PI) / 2, L / 3, 0.98);
    plane(W, H, new THREE.MeshBasicMaterial({ color: 0 }), 0, H / 2, Z0, 0, Math.PI, 1, 1);
    // doors: most are shut, a few stand open onto nothing
    const wood = this.mat(T.metal, 0x5a6a62), frame = this.mat(T.metal, 0x2a3231), black = new THREE.MeshBasicMaterial({ color: 0x010202 });
    let k = 0;
    for (let z = -2; z > Z1 + 3; z -= 5.2) for (const s of [-1, 1]) {
      const x = (s * W) / 2, open = [1, 4, 7, 10].includes(k), zz = z - (s > 0 ? 2.3 : 0);
      this.add(new THREE.BoxGeometry(0.1, 2.25, 1.35), frame, x, 1.12, zz, g);
      this.add(new THREE.BoxGeometry(0.12, 2.1, 1.12), black, x - s * 0.002, 1.05, zz, g, false);
      const lf = new THREE.Group(); lf.position.set(x - s * 0.05, 0, zz + 0.56);
      this.add(new THREE.BoxGeometry(0.05, 2.08, 1.1), wood, 0, 1.05, -0.55, lf);
      this.add(new THREE.BoxGeometry(0.056, 0.55, 0.3), black, 0, 1.55, -0.55, lf, false);
      this.add(new THREE.BoxGeometry(0.1, 0.03, 0.12), this.mat(null, 0x9a9f9c, { metalness: 0.7, roughness: 0.35 }), -s * 0.05, 1.02, -0.98, lf);
      if (open) lf.rotation.y = s * (0.7 + r() * 0.7);
      if (k === 6) this.doorLeaf = lf;
      g.add(lf); k++;
    }
    // far end: swing doors under the only steady light
    this.add(new THREE.BoxGeometry(W, H, 0.1), this.mat(T.paint, 0x7d8a80), 0, H / 2, Z1, g);
    this.add(new THREE.BoxGeometry(2, 2.3, 0.12), black, 0, 1.15, Z1 + 0.02, g, false);
    // tubes
    for (let z = 0; z > Z1; z -= 4.4) {
      const m = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
      this.add(new THREE.BoxGeometry(0.12, 0.05, 1.25), m, 0, H - 0.08, z, g, false);
      this.add(new THREE.BoxGeometry(0.26, 0.05, 1.4), frame, 0, H - 0.025, z, g, false);
      this.tubes.push({ m, z });
    }
    // a notice somebody pinned up, with candles nobody has put out
    const mc = document.createElement('canvas'); mc.width = 768; mc.height = 1086; drawMemorial(mc.getContext('2d')!, 768, 1086);
    const mt = new THREE.CanvasTexture(mc); mt.colorSpace = THREE.SRGBColorSpace; mt.anisotropy = 8;
    this.add(new THREE.PlaneGeometry(0.72, 1.018), new THREE.MeshStandardMaterial({ map: mt, roughness: 0.9 }), -W / 2 + 0.012, 1.5, -4.6, g, false).rotation.set(0, Math.PI / 2, 0.012);
    const wax = this.mat(null, 0xb9ad92, { roughness: 0.6 }), fl = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.7, 0.6), fog: false });
    for (const [z, h] of [[-4.95, 0.1], [-4.8, 0.16], [-4.62, 0.08], [-4.45, 0.13], [-4.28, 0.09]]) { this.add(new THREE.CylinderGeometry(0.022, 0.026, h, 10), wax, -1.52, h / 2, z, g); const f = this.add(new THREE.SphereGeometry(0.011, 6, 6), fl, -1.52, h + 0.022, z, g, false); f.scale.y = 2.1; this.flames.push(f); }
    // furniture
    const fit = (o: THREE.Object3D, size: number, x: number, z: number, a: number, rz = 0) => { const b = new THREE.Box3().setFromObject(o), sz = b.getSize(V(0, 0, 0)); const w = new THREE.Group(); const k2 = size / Math.max(sz.x, sz.y, sz.z); o.scale.multiplyScalar(k2); o.position.set(-((b.min.x + b.max.x) / 2) * k2, -b.min.y * k2, -((b.min.z + b.max.z) / 2) * k2); w.add(o); w.position.set(x, 0, z); w.rotation.set(0, a, rz); g.add(w); return w; };
    const bw = new THREE.Box3().setFromObject(bed).getSize(V(0, 0, 0)), along = bw.x > bw.z ? Math.PI / 2 : 0;
    const sheet = this.mat(T.grain, 0x8f918a), stained = new THREE.MeshStandardMaterial({ map: bloodTexture(), transparent: true, depthWrite: false, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -3 });
    for (const [x, z, a] of [[1.05, -7.4, 0.04], [-1.08, -17.6, -0.12], [0.9, -29, 0.5]]) {
      const w = fit(bed.clone(), 2, x, z, along + a);
      const top = new THREE.Box3().setFromObject(w), y = Math.min(0.62, (top.max.y - top.min.y) * 0.45);
      const mt = this.add(new THREE.BoxGeometry(0.82, 0.14, 1.8, 6, 1, 10), sheet, x, y, z, g); mt.rotation.y = a;
      const st = this.add(new THREE.PlaneGeometry(0.8, 0.8), stained, x, y + 0.075, z + 0.2, g, false); st.rotation.set(-Math.PI / 2, 0, a); const u = st.geometry.getAttribute('uv'); for (let q = 0; q < 4; q++) u.setXY(q, u.getX(q) / 2, u.getY(q) / 2);
    }
    this.chair = fit(wheel, 1.02, -0.5, -21, 2.4);
    const steel = this.mat(null, 0xa9afad, { metalness: 0.8, roughness: 0.3 });
    for (const [x, z, a] of [[0.45, -8.5, 0], [-0.4, -16.3, 0.12]]) { const iv = new THREE.Group(); this.add(new THREE.CylinderGeometry(0.012, 0.012, 1.8, 6), steel, 0, 0.9, 0, iv); this.add(new THREE.BoxGeometry(0.34, 0.012, 0.012), steel, 0, 1.8, 0, iv); this.add(new THREE.BoxGeometry(0.1, 0.2, 0.03), this.mat(null, 0x5a1a16, { transparent: true, opacity: 0.8, roughness: 0.2 }), 0.14, 1.66, 0, iv); for (let q = 0; q < 4; q++) { const l = this.add(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 5), steel, 0, 0.05, 0, iv); l.rotation.set(1.45, (q * Math.PI) / 2, 0, 'YXZ'); } iv.position.set(x, 0, z); iv.rotation.z = a; g.add(iv); }
    // waiting chairs
    for (let q = 0; q < 4; q++) { const x = -1.4, z = -0.2 - q * 0.62; this.add(new THREE.BoxGeometry(0.46, 0.05, 0.52), wood, x, 0.45, z, g); this.add(new THREE.BoxGeometry(0.05, 0.5, 0.52), wood, x - 0.2, 0.74, z, g); this.add(new THREE.BoxGeometry(0.05, 0.42, 0.05), steel, x, 0.21, z, g); }
    // blood: a drag mark down the whole corridor, prints on the wall
    const bt = bloodTexture(), bm = new THREE.MeshStandardMaterial({ map: bt, transparent: true, depthWrite: false, roughness: 0.14, polygonOffset: true, polygonOffsetFactor: -2 });
    const stain = (x: number, y: number, z: number, w: number, h: number, rx: number, ry: number) => { const p = new THREE.PlaneGeometry(w, h), u = p.getAttribute('uv'), a = Math.floor(r() * 2) / 2, b = Math.floor(r() * 2) / 2; for (let q = 0; q < 4; q++) u.setXY(q, a + u.getX(q) / 2, b + u.getY(q) / 2); this.add(p, bm, x, y, z, g, false).rotation.set(rx, ry, 0); };
    for (let q = 0; q < 26; q++) stain(Math.sin(q * 0.5) * 0.45, 0.01 + q * 0.0004, -9 - q * 1.35, 0.55 + r() * 0.3, 2.1, -Math.PI / 2, 0);
    for (let q = 0; q < 11; q++) { const s = r() > 0.5 ? 1 : -1; stain(s * (W / 2 - 0.012), 0.9 + r() * 0.8, -8 - r() * 34, 0.4 + r() * 0.5, 0.5 + r() * 0.9, 0, (-s * Math.PI) / 2); }
    // papers and signs
    const pp = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9a90, side: THREE.DoubleSide }), 90);
    for (let q = 0; q < 90; q++) pp.setMatrixAt(q, new THREE.Matrix4().makeRotationY(r() * 6).setPosition((r() - 0.5) * 3, 0.012 + q * 0.0001, 3 - r() * 46));
    g.add(pp);
    const sign = (fa: string, en: string, kind: 'exit' | 'dir' | 'warn', z: number, arrow: 'u' | 'l' | 'r') => { const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; drawSign(cv.getContext('2d')!, 512, 128, { fa, en, kind, arrow }, z); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; this.add(new THREE.PlaneGeometry(1.7, 0.425), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.1 }), 0, H - 0.42, z, g, false); this.add(new THREE.BoxGeometry(1.74, 0.46, 0.05), frame, 0, H - 0.42, z - 0.04, g, false); };
    sign('اورژانس', 'Emergency', 'warn', -4.6, 'u'); sign('اتاق عمل', 'Operating Rooms', 'dir', -20.5, 'u'); sign('سردخانه', 'Morgue', 'dir', -33.5, 'u');
  }

  /* ================= direction ================= */

  private place(h: Human, x: number, y: number, z: number, ry: number) { h.root.position.set(x, y, z); h.root.rotation.set(0, ry, 0); }
  private look(x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, shake = 0.006) {
    const t = this.t, c = this.cam;
    c.fov = this.aspect < 1 ? Math.min(96, fov * 1.55) : fov;
    c.position.set(x + Math.sin(t * 1.9) * shake + Math.sin(t * 13.7) * shake * this.hand, y + Math.sin(t * 2.3 + 1) * shake + Math.sin(t * 17.3) * shake * this.hand, z);
    c.lookAt(tx, ty, tz);
  }
  private light(l: THREE.PointLight, x: number, y: number, z: number, col: number, i: number, d = 30) { l.position.set(x, y, z); l.color.setHex(col); l.intensity = i; l.distance = d; }
  private spot(x: number, y: number, z: number, tx: number, ty: number, tz: number, i: number, col = 0xbfd8ea, a = 0.6) { const k = this.key; k.position.set(x, y, z); k.target.position.set(tx, ty, tz); k.target.updateMatrixWorld(); k.intensity = i; k.color.setHex(col); k.angle = a; }
  private overlay(n: string | null, k = 1, dx = 0, dy = 0, d = 0.3) {
    for (const [q, m] of Object.entries(this.overlays)) {
      m.visible = q === n;
      if (!m.visible) continue;
      const h = 2 * Math.tan((this.cam.fov * Math.PI) / 360) * d, w = h * this.aspect, a = m.userData.a as number;
      const s = Math.max(h, w / a) * 1.05;
      m.scale.set(s * a, s, 1);
      const j = Math.sin(this.t * 21) * 0.0016 * Math.min(1, this.speed / 8);
      m.position.set(dx * s * a, (dy + j) * s, -d);
      (m.material as THREE.MeshBasicMaterial).color.setScalar(k);
    }
  }
  private headlights(on: number, z = this.carZ, x = this.carX) {
    for (const [l, s] of [[this.beam, -1], [this.beam2, 1]] as [THREE.SpotLight, number][]) { l.position.set(x + s * 0.55, 0.7, z - 2.3); l.target.position.set(x + s * 0.3, 0.42, z - 26); l.target.updateMatrixWorld(); l.intensity = on * 120; }
    this.car.lamps(on, on * 0.7);
  }
  private drive(v: number, dt: number) { this.speed = v; this.carZ -= v * dt; this.car.roll(v * dt); this.car.root.position.set(this.carX, Math.sin(this.t * 11) * 0.004 * Math.min(1, v), this.carZ); }
  /** kneeling, one hand reaching */
  private kneel(h: Human) {
    const p = (h.pose = rest());
    p.hip.y = -h.hipH * 0.54; p.spine.set(0.32, 0, 0); p.chest.set(0.2, 0, 0); p.neck.set(0.15, 0, 0);
    p.legL = [V(0.16, 0.05, 1), V(0.05, -1, 0.05)]; p.legR = [V(-0.12, -0.95, 0.25), V(-0.04, -0.12, -1)]; p.footR = 1.1;
    p.armL = [V(0.1, -0.75, 0.75), V(-0.1, -0.45, 1)]; p.armR = [V(-0.12, -0.7, 0.75), V(0.12, -0.5, 1)]; p.fist = 0.2;
  }
  /** in a car seat, facing forward; leg: the broken one stays stretched out */
  private sit(h: Human, leg = false): HumanPose {
    const p = (h.pose = rest());
    p.hip.y = 0.56 - h.hipH; p.hipRot.set(-0.2, 0, 0); p.spine.set(0.05, 0, 0); p.neck.set(0.12, 0, 0);
    p.legL = [V(0.12, 0.12, 1), V(0.04, -0.72, 0.7)]; p.legR = [V(-0.1, leg ? -0.05 : 0.12, 1), leg ? V(-0.35, -0.3, 0.85) : V(-0.04, -0.72, 0.7)];
    p.armL = [V(0.14, -0.9, 0.35), V(-0.25, -0.35, 0.9)]; p.armR = [V(-0.14, -0.9, 0.35), V(0.25, -0.35, 0.9)];
    return p;
  }
  private blend(a: HumanPose, b: HumanPose, k: number): HumanPose {
    const o = rest(), q = mix(0, 1, k) as number;
    for (const n of Object.keys(o) as (keyof HumanPose)[]) {
      const x = a[n] as unknown, y = b[n] as unknown;
      if (typeof x === 'number') (o as unknown as Record<string, number>)[n] = x + ((y as number) - x) * q;
      else if (x instanceof THREE.Vector3) (o[n] as THREE.Vector3).lerpVectors(x, y as THREE.Vector3, q);
      else if (x instanceof THREE.Euler) { const e = y as THREE.Euler; (o[n] as THREE.Euler).set(x.x + (e.x - x.x) * q, x.y + (e.y - x.y) * q, x.z + (e.z - x.z) * q); } else (o[n] as THREE.Vector3[]).forEach((v, i) => v.lerpVectors((x as THREE.Vector3[])[i], (y as THREE.Vector3[])[i], q));
    }
    return o;
  }
  private bent = V(0, 0, 0);
  /** sitting on the road, right shin going the wrong way */
  private hurt(h: Human, lean: number) {
    const p = (h.pose = rest()), b = Math.sin(this.t * 3.1) * 0.02;
    p.hip.y = -(h.hipH - 0.09); p.hipRot.set(-lean, 0, 0.05); p.spine.set(0.1 + b, 0, 0); p.chest.set(0.12, 0, 0); p.neck.set(0.2, 0.1, 0);
    p.legL = [V(0.18, 0.42, 1), V(0.08, -0.62, 0.72)]; p.legR = [V(-0.2, 0.03, 1), this.bent.set(-0.88, -0.02, 0.62).clone()]; p.footL = 0; p.footR = 0.9;
    p.armL = [V(0.4, -1, -0.45), V(0.12, -1, -0.15)]; p.armR = [V(-0.25, -0.8, 0.62), V(0.05, -0.55, 0.9)]; p.fist = 0.3; p.fear = 0.85; p.jaw = 0.12 + 0.07 * Math.sin(this.t * 3.1);
  }
  /** she lies across his arms */
  private carry(x: number, z: number, ry: number, ph: number, k: number, y = 0) {
    const a = this.him, b = this.her;
    a.pose = rest(); a.gait(ph, k);
    const p = a.pose;
    p.armL = [V(0.34, -0.86, 0.3), V(-0.1, 0.16, 0.95)]; p.armR = [V(-0.34, -0.9, 0.26), V(0.02, -0.12, 0.98)]; p.fist = 0.5;
    p.spine.set(-0.07, 0, 0); p.chest.set(-0.05, Math.sin(ph) * 0.04, 0);
    this.place(a, x, y, z, ry); 
    const q = (b.pose = rest());
    q.spine.set(0.3, 0, 0); q.chest.set(0.22, 0, 0); q.neck.set(0.12, -0.5, 0.2); q.head.set(0.1, -0.35, 0.1); q.lids = 0.55; q.jaw = 0.15;
    q.legL = [V(0.05, -0.62, 0.78), V(0.02, -0.38, -0.92)]; q.legR = [V(-0.05, -0.66, 0.74), V(-0.25, -0.42, -0.86)]; q.footL = 0.9; q.footR = 1;
    q.armL = [V(0.12, -0.92, 0.3), V(-0.86, -0.28, 0.36)]; q.armR = [V(-0.86, 0.06, 0.42), V(-0.72, 0.52, -0.42)]; q.fist = 0.55;
    // her body axes inside his frame: head toward his left shoulder, belly up
    const Y = V(0.88, 0.44, -0.1).normalize(), Z = V(-0.42, 0.86, -0.12); Z.addScaledVector(Y, -Z.dot(Y)).normalize();
    const X = new THREE.Vector3().crossVectors(Y, Z), m = new THREE.Matrix4().makeBasis(X, Y, Z), rot = new THREE.Quaternion().setFromRotationMatrix(m);
    const his = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry);
    const hip = V(-0.14, a.hipH + 0.08 + Math.abs(Math.cos(ph)) * 0.018 * k, 0.345), off = V(0, b.hipH, 0).applyQuaternion(rot);
    b.root.quaternion.copy(his).multiply(rot);
    b.root.position.copy(hip.sub(off).applyQuaternion(his)).add(V(x, y, z));
  }
  /** everyone runs for the far end; all we see of them is their backs */
  private runners(dt: number, s: number) {
    for (const c of this.crowd) {
      c.x -= c.v * dt; c.ph += c.v * dt * 1.95;
      this.place(c.h, c.x, 0, c.z, -Math.PI / 2);
      c.h.gait(c.ph, 1, true);
      // now and then someone looks over a shoulder at what is behind
      c.h.pose.head.set(0, c.h.root.id % 3 === 0 ? Math.max(0, Math.sin(c.ph * 0.35)) * 1.1 : 0, 0); c.h.pose.fear = 1; c.h.pose.jaw = 0.8;
      c.h.update(dt);
    }
    this.things.forEach((c, i) => {
      // the last one stops, and turns round to the car
      const turn = i === 0 ? mix(0, 1, (s - 4.3) / 0.9) : 0, v = c.v * (1 - mix(0, 1, i === 0 ? (s - 3.5) / 0.7 : 0));
      c.x -= v * dt; c.c.root.position.set(c.x, 0, c.z); c.c.root.rotation.y = -Math.PI / 2 + turn * Math.PI;
      c.c.pose = turn ? { lean: 0.2, arms: 0.1, reach: 0, jaw: 0.6 * turn, tilt: turn * 0.8, look: 0, stoop: 0 } : { lean: 0.6, arms: 0.8, reach: 0.3, jaw: 0.8, tilt: 0, look: 0, stoop: 0 };
      c.c.update(dt, v, turn ? 0.7 : 0.25, 2.2);
    });
  }
  private show(city: boolean, him: boolean, her: boolean, car: boolean, watcher = false) {
    this.city.visible = this.snow.visible = city; this.ward.visible = !city;
    this.him.root.visible = him; this.her.root.visible = her; this.car.root.visible = car; this.watcher.root.visible = watcher; this.officer.root.visible = false; this.car.doors(0, 0);
    const f = this.scene.fog as THREE.FogExp2;
    f.density = city ? 0.0105 : 0.036; f.color.setHex(city ? 0x0b131b : 0x020404);
    (this.scene.background as THREE.Color).setHex(city ? 0x0a1018 : 0x000000);
    this.hemi.intensity = city ? 0.8 : 0.1; this.moon.intensity = city ? 0.7 : 0;
    for (const l of this.p) l.intensity = 0;
    this.key.intensity = this.beam.intensity = this.beam2.intensity = 0;
    this.overlay(null); this.car.lamps(0, 0); this.hand = 0; this.fear = 0.04;
    for (const c of [...this.crowd.map((q) => q.h.root), ...this.things.map((q) => q.c.root)]) c.visible = false;
  }
  private ph = 0;

  private direct() {
    const S = this.shots, him = this.him, her = this.her, H = 1.585;
    const say = (a: number, t: string, d: number, who?: Human) => { this.cues.push([a, () => { this.sub = t; who?.say(t, d * 0.82); }], [a + d, () => { if (this.sub === t) this.sub = ''; }]); };
    const at = (a: number, f: () => void) => this.cues.push([a, f]);
    const N = this.snd;

    /* 1 — out of the dark: a boy, frightened */
    S.push({ a: 0, b: 9.2, soft: 2.4, set: () => { this.show(true, true, false, false); this.ph = 0; }, run: (_k, s, dt) => {
      const v = s < 6.2 ? 0.95 : Math.max(0, 0.95 - (s - 6.2) * 2), z = 5.4 - Math.min(s, 6.2) * 0.95 - 0.24 * Math.min(1, Math.max(0, s - 6.2));
      this.ph += v * dt * 4.6;
      him.pose = rest(); him.gait(this.ph, Math.min(1, v));
      const p = him.pose, br = Math.sin(this.t * 4.1);
      // shoulders up, breath short, eyes everywhere
      p.chest.x += br * 0.03; p.spine.x += 0.07; p.fear = mix(0.6, 1, (s - 6.8) / 0.5); p.jaw = 0.16 + 0.09 * br;
      p.head.set(mix(-0.02, -0.16, (s - 5.8) / 1.4), Math.sin(s * 1.5) * 0.16 * (s < 7 ? 1 : 0) + mix(0, 0.5, (s - 7.2) / 0.3), 0);
      p.armL[1].set(-0.3, -0.5, 0.8); p.armR[1].set(0.3, -0.55, 0.8);
      this.place(him, 0, 0, z, Math.PI); him.update(dt);
      this.look(0.42 - s * 0.02, 1.47, z - lin(2.4, 1.0, s / 7.5), 0, H - 0.02, z, 31);
      this.spot(-2.2, 2.0, z - 2.7, 0, 1.45, z, 24 * mix(0.25, 1, s / 5), 0xc4dcee);
      this.light(this.p[0], 0.6, 2.9, 6.4, 0xff2a16, Math.sin(this.t * 9) > -0.2 ? 9 : 2, 10);
      this.light(this.p[1], 1.5, 1.5, z - 0.4, 0xffb27a, 1.3, 5);
    } });
    at(1.2, () => N.scream(false, 1, -0.6)); at(7.1, () => N.scream(true, 0.75, 0.7)); say(7.7, 'این... این دیگه چی بود؟', 1.5, him);

    /* 2 — the empty avenue */
    S.push({ a: 9.2, b: 15.6, soft: 0.4, set: () => { this.show(true, true, false, true); this.carZ = -10; this.carX = 2.3; this.drive(0, 0); this.ph = 0; }, run: (k, s, dt) => {
      const v = s < 2.2 ? 0 : Math.min(3, (s - 2.2) * 2.4), z = Math.max(-7.6, -1.2 - Math.max(0, s - 2.6) * 2.3), x = mix(0, 0.7, (s - 2.4) / 2.6);
      this.ph += v * dt * 3; him.pose = rest(); him.gait(this.ph, Math.min(1, v / 1.6) * (z > -7.6 ? 1 : 0), false);
      if (s < 2.4) him.pose.head.set(-0.05, Math.sin(s * 1.3) * 0.5, 0);
      this.place(him, x, 0, z, Math.PI - 0.2 * Math.min(1, v)); him.update(dt);
      this.look(lin(-0.75, -2.1, k), lin(1.9, 3.3, k), lin(0.55, 0.15, k), lin(0.4, 1.2, k), lin(1.75, 2.5, k), -16, 50);
      this.spot(-4, 6, 3, 1, 0.8, -5, 34, 0xa8c4dc, 0.7); this.light(this.p[0], 0, 4.3, -1, 0xd8e8ff, Math.sin(this.t * 23) > -0.75 ? 8 : 1, 13); this.light(this.p[1], 7.5, 5.4, -52, 0xffb060, 26, 30);
    } });
    at(11.4, () => N.scream(false, 0.9, 0.4)); at(13.1, () => N.scream(true, 1, -0.3)); say(10.4, 'هیشکی نیست... هیشکی.', 2.4);

    /* 3 — door open, in, door shut; something has followed him up */
    S.push({ a: 15.6, b: 22, set: () => { this.show(true, true, false, true, true); this.ph = 0; this.carZ = -10; this.carX = 2.3; this.drive(0, 0); }, run: (_k, s, dt) => {
      const walk = Math.min(1, s / 1.1), inn = (s - 2.3) / 1.2, dr = s < 3.7 ? (s - 1.3) / 0.9 : 1 - (s - 3.75) / 0.45;
      this.car.doors(dr, 0);
      this.ph += dt * 6 * (walk < 1 ? 1 : 0);
      const stand = rest(); him.pose = stand; him.gait(this.ph, walk < 1 ? 0.8 : 0);
      stand.fear = 0.7; stand.head.y = s > 1.2 && s < 2.2 ? -1.0 : 0; // one look back at the stairs
      if (s > 0.9 && s < 2.3) stand.armR = [V(-0.2, -0.55, 0.8), V(0.1, -0.1, 1)];
      const seat = this.sit(him); seat.armL = [V(0.2, -0.5, 0.85), V(-0.1, 0.1, 1)]; seat.armR = [V(-0.2, -0.5, 0.85), V(0.1, 0.1, 1)]; seat.spine.x = Math.sin(Math.PI * Math.max(0, Math.min(1, inn))) * 0.5;
      him.pose = this.blend(stand, seat, inn);
      this.place(him, lin(lin(0.3, 1.02, walk), 1.94, inn), 0, lin(lin(-7.9, -9.75, walk), -10.02, inn), Math.PI + lin(-0.75 * walk, 0, inn)); him.update(dt);
      him.root.visible = s < 4.3;
      const on = s > 5.5 ? 1 : s > 5.25 && s < 5.35 ? 0.6 : 0; this.headlights(on);
      this.look(lin(-1.75, -1.35, s / 6.4), 1.32, lin(-14.3, -13.9, s / 6.4), lin(1.2, 1.35, s / 6.4), 0.98, -8.6, 39);
      this.spot(-3.4, 4.2, -14, 1.3, 0.8, -9.6, 34); this.light(this.p[0], 0, 2.6, 5, 0xff2414, Math.sin(this.t * 27) > 0 ? 17 : 1.5, 13); this.light(this.p[1], 2.1, 1.25, -10.2, 0xffd9a0, dr > 0.05 ? 0.8 : 0, 2.2);
      this.watcher.root.position.set(0.1, 0, 4.4); this.watcher.root.rotation.y = Math.PI; this.watcher.pose = { lean: 0.3, arms: 0.2, reach: 0, jaw: s > 4 ? 0.7 : 0.1, tilt: mix(0, 0.95, (s - 3.4) / 1), look: 0, stoop: 0 }; this.watcher.update(dt, 0, 0.4, 2.2);
    } });
    at(17, () => N.door()); at(19.75, () => N.door()); at(20.3, () => N.starter());

    /* 4 — gone */
    S.push({ a: 22, b: 26.4, set: () => { this.show(true, false, false, true); this.carZ = -14; this.carX = 1.7; }, run: (_k, s, dt) => {
      this.drive(Math.min(13, 1 + s * 4.6), dt); this.headlights(1); this.car.root.rotation.x = -Math.min(0.02, s * 0.01);
      this.look(-3.9, 0.62, -40, this.carX, 0.75, this.carZ, 33, 0.01); this.hand = 0.6;
      this.light(this.p[0], -7, 5.2, -39, 0xffb468, 32, 22); this.light(this.p[1], this.carX, 0.8, this.carZ + 3.4, 0xff2010, 3, 7);
    } });

    /* 5 — alongside, an empty city sliding by */
    S.push({ a: 26.4, b: 31.4, set: () => { this.show(true, false, false, true); this.carZ = -48; this.carX = 1.7; this.car.root.rotation.x = 0; }, run: (_k, s, dt) => {
      this.drive(8.2, dt); this.headlights(1); const z = this.carZ;
      this.look(lin(-3.6, -3.1, s / 5), lin(0.85, 1.15, s / 5), z - lin(4.4, 1.4, s / 5), this.carX, 0.82, z - 0.2, 40, 0.008); this.hand = 0.7;
      const sweep = Math.max(0, Math.sin(this.t * 1.7)) ** 5;
      this.light(this.p[0], -3.2, 4.6, z - 1, 0xffb468, 5 + sweep * 24, 15); this.light(this.p[1], this.carX, 0.8, z + 3.4, 0xff2010, 3, 7); this.light(this.p[2], -5, 3, z - 6, 0x9cc4e6, 12, 14);
    } });
    say(27, 'همه رفتن... کل شهر خالیه.', 2.6);
    at(28.6, () => N.scream(false, 0.85, -0.7)); at(30, () => N.scream(true, 0.7, -0.6));

    /* 6 — through the windscreen */
    S.push({ a: 31.4, b: 35.8, set: () => { this.show(true, false, false, false); this.carZ = -84; this.carX = 1.7; }, run: (_k, s, dt) => {
      this.drive(mix(8, 4.6, s / 4.2), dt); this.headlights(1); this.car.lamps(0, 0);
      const x = this.carX - 0.36; this.look(x, 1.18, this.carZ + 0.25, x - mix(0, 5, (s - 3) / 1.4), 1.12, this.carZ - 14, 56, 0.004); this.hand = 1;
      this.overlay('cock', 1.5, 0, -0.13); this.light(this.p[0], -46, 4, -122, 0xff7a24, 90, 60);
    } });
    at(32.2, () => N.scream(false, 0.5, -0.8)); at(33.4, () => N.scream(true, 0.45, -0.7)); say(32.7, 'صدای جیغه... از اون خیابونه.', 2.6);

    /* 7 — the side street: they are running from us, and not alone */
    S.push({ a: 35.8, b: 42.6, set: () => {
      this.show(true, false, false, false); this.carZ = -117.4; for (const c of this.crowd) c.h.root.visible = true; for (const c of this.things) c.c.root.visible = true; this.runners(0.05, 0);
    }, run: (_k, s, dt) => {
      this.drive(lin(0.6, 0.35, s / 5), dt); const x = this.carX - 0.4;
      this.runners(dt, s);
      this.look(x, 1.2, this.carZ + 0.2, x - 10, 1.0, this.carZ - 0.5 - s * 0.04, lin(37, 32, s / 6), 0.005); this.hand = 1.2;
      this.overlay('win', 1.7, 0, 0);
      const fl = 0.8 + 0.2 * Math.sin(this.t * 17) * Math.sin(this.t * 7.3);
      this.light(this.p[0], -43, 4, -122.5, 0xff7422, 210 * fl, 60); this.light(this.p[1], -8, 4.8, -117, 0xa8cbe8, 95, 26); this.light(this.p[2], -24, 5, -116, 0xffa050, 60 * fl, 30);
      this.fear = mix(0.1, 0.5, s / 5);
    } });
    for (const [t, c, f, p] of [[35.9, 0, 0.2, -0.5], [36.7, 1, 0.2, -0.2], [37.6, 0, 0.3, -0.6], [38.3, 1, 0.35, 0.1], [39.2, 0, 0.4, -0.3], [40.1, 0, 0.5, 0.3], [40.8, 1, 0.55, -0.4], [41.6, 0, 0.6, 0]] as [number, number, number, number][]) at(t, () => N.scream(!!c, f, p));
    say(37.2, 'یا خدا... افتادن دنبالشون!', 2.6);

    /* 8 — eyes back on the road, too late */
    S.push({ a: 42.6, b: 44.75, set: () => { this.show(true, false, true, false); this.carZ = -127; this.carX = 1.7; this.ph = 0; }, run: (_k, s, dt) => {
      const v = s < 1.25 ? 9.4 : Math.max(3.4, 9.4 - (s - 1.25) * 9); this.drive(v, dt); this.car.lamps(0, 0);
      const x = this.carX - 0.36, turn = mix(6, 0, s / 0.5); this.look(x, 1.26, this.carZ + 0.25, x - turn, 0.95, this.carZ - 12, 50, 0.006); this.headlights(0.3); this.car.lamps(0, 0); this.light(this.p[0], x, 1.5, this.carZ - 1.4, 0xfff0d2, mix(13, 5, (s - 1.3) / 0.8), 17); this.hand = 1 + s * 2.4;
      this.overlay('cock', 1.5, 0, s > 1.25 ? -0.19 : -0.17);
      const gx = Math.min(1.2, -3.9 + s * 3.4), stop = mix(0, 1, (s - 1.35) / 0.35); this.ph += dt * 11 * (1 - stop);
      her.pose = rest(); her.gait(this.ph, 1 - stop * 0.8, true); const p = her.pose;
      p.head.set(0, mix(0, -1.05, (s - 1) / 0.3), 0); p.jaw = 0.4 + stop * 0.8; p.fear = 1;
      if (stop > 0) { p.armL = [V(0.2, lin(-0.6, 0.1, stop), 0.9), V(-0.15, 0.7, 0.75)]; p.armR = [V(-0.7, lin(-0.6, 0.15, stop), 0.6), V(-0.6, 0.65, 0.5)]; }
      this.place(her, gx, 0, -145.3, Math.PI / 2 - mix(0, 1.25, stop)); her.update(dt);
      this.fear = 0.3 + s * 0.3;
    } });
    at(43.3, () => N.scream(false, 0, 0)); at(43.75, () => N.skid()); at(44.72, () => N.thud());

    /* 9 — black */
    S.push({ a: 44.75, b: 48.2, dark: true, set: () => { this.show(true, false, false, false); }, run: () => { this.fear = 0; } });
    say(46, 'نه... نه نه نه... چیکار کردم؟', 2.1);
    at(47.4, () => N.door());

    /* 10 — in the headlights */
    S.push({ a: 48.2, b: 55.4, soft: 1.2, set: () => { this.show(true, true, true, true); this.carZ = -146.6; this.carX = 1.7; this.drive(0, 0); this.ph = 0; }, run: (_k, s, dt) => {
      this.headlights(1); this.car.doors(1, 0);
      this.hurt(her, 0.62); this.place(her, 1.45, 0, -152.2, 0.35); her.pose.head.set(-0.1, 0.25, 0); her.update(dt);
      const run = s < 3; this.ph += dt * 8.6;
      const x = mix(0.3, 0.62, s / 3), z = lin(-146.4, -151.55, s / 3);
      if (run) { him.pose = rest(); him.gait(this.ph, 1, true); this.place(him, x, 0, z, Math.PI - 0.1); } else { this.kneel(him); him.pose.hip.y = -mix(0.05, him.hipH * 0.54, (s - 3) / 0.6); this.place(him, 0.62, 0, -151.6, Math.PI - 0.95 * mix(0.1, 1.15, (s - 3) / 0.6)); }
      him.pose.fear = 1; him.pose.jaw = 0.12; him.update(dt);
      if (s < 3.5) this.look(lin(-2.7, -2.3, s / 3.5), lin(1.75, 1.45, s / 3.5), -154.4, 1.05, 0.7, -151.2, 37);
      else { this.headlights(0.05); this.car.lamps(0, 0); this.look(lin(2.75, 2.45, (s - 3.5) / 3.7), 1.12, lin(-149.3, -149.7, (s - 3.5) / 3.7), 1.05, 0.62, -152, 36); }
      this.light(this.p[0], -2.4, 2.4, -153.2, 0xb6d0e6, 15, 11); this.light(this.p[1], 3.4, 1.6, -155.4, 0x7a98b8, 6, 9);
    } });
    at(49, () => N.sob()); say(49.2, 'کمک... تو رو خدا کمکم کن...', 2.4, her); at(51.6, () => N.scream(true, 1, 0.8)); at(52.4, () => N.sob()); say(52.5, 'ندیدمت! به خدا ندیدمت!', 2.3, him);

    /* 11 — her face, then his */
    S.push({ a: 55.4, b: 59.6, set: () => { this.show(true, true, true, true); }, run: (_k, s, dt) => {
      this.headlights(0.028);
      this.hurt(her, 0.55); this.place(her, 1.45, 0, -152.2, 0.35); her.pose.head.set(-0.2, -0.34 + (s > 1.9 ? mix(0, 0.12, (s - 1.9) / 0.5) : 0), 0.06); her.pose.lids = s > 1.6 && s < 1.9 ? 0.8 : 0.12; her.update(dt);
      this.kneel(him); this.place(him, 0.62, 0, -151.6, Math.PI - 1.1); him.update(dt);
      const h = her.bone('head').getWorldPosition(V(0, 0, 0));
      this.car.lamps(0, 0); this.look(h.x + 0.3 - s * 0.012, h.y + 0.12, h.z + 1.02, h.x, h.y + 0.05, h.z, 29);
      this.light(this.p[0], h.x - 1.2, h.y + 0.8, h.z + 1, 0xffd9ae, 1.9, 4); this.light(this.p[1], h.x + 1.1, h.y + 0.7, h.z - 0.5, 0x86b2dc, 1.6, 4);
    } });
    say(55.8, 'پام... فکر کنم پام شکسته.', 2.7, her); at(58.5, () => N.sob());
    S.push({ a: 59.6, b: 64, set: () => { this.show(true, true, true, true); }, run: (_k, s, dt) => {
      this.headlights(0.12);
      this.hurt(her, 0.55); this.place(her, 1.45, 0, -152.2, 0.35); her.update(dt);
      this.kneel(him); const p = him.pose, a = mix(0, 1, (s - 2.2) / 0.3) - mix(0, 1, (s - 3.7) / 0.4); p.spine.x = 0.2; p.chest.x = 0.1; p.neck.x = 0; p.head.set(mix(-0.12, -0.34, (s - 2.2) / 0.4), 0.85 * a, 0); p.fear = 0.55 + 0.45 * a; p.jaw = 0.08;
      this.place(him, 0.62, 0, -151.6, Math.PI - 1.1); him.update(dt);
      const h = him.bone('head').getWorldPosition(V(0, 0, 0));
      this.look(h.x + 1.0, h.y - 0.12, h.z - 0.66, h.x, h.y + 0.05, h.z, 29);
      this.light(this.p[0], h.x + 0.95, h.y + 0.02, h.z + 0.4, 0xffdcb4, 1.7, 4); this.light(this.p[1], h.x - 0.8, h.y + 0.5, h.z - 0.8, 0x86b2dc, 1.9, 4);
    } });
    say(59.8, 'تکون نخور. می‌برمت بیمارستان، باشه؟', 2.2, him); at(61.7, () => N.scream(false, 0.6, -0.9)); say(62.5, 'دارن میان...', 1.3, him);

    /* 12 — he carries her to the passenger door */
    S.push({ a: 64, b: 69.4, set: () => { this.show(true, true, true, true); this.ph = 0; }, run: (_k, s, dt) => {
      this.headlights(0.5); this.car.lamps(0, 0); this.car.doors(0, 1);
      this.ph += dt * 5; const z = -153.2 + s * 0.95, x = lin(1.1, 3.0, s / 4.6), ry = 0.36;
      this.carry(x, z, ry, this.ph, 0.85); him.pose.head.set(0.16, 0.18 + Math.sin(this.t) * 0.08, 0); him.pose.fear = 0.6; him.update(dt); her.update(dt);
      this.look(lin(3.6, 4.7, s / 5), 1.32, z + 2.75, x + 0.02, 1.16, z, 38, 0.012); this.hand = 0.4;
      this.light(this.p[0], x + 1.5, 1.9, z + 1.5, 0xffdcb0, 5, 7); this.light(this.p[1], x - 2.2, 2.4, z - 1.4, 0x7fa8d0, 6, 8); this.light(this.p[2], -46, 5, -122, 0xff7422, 160, 75);
    } });
    at(65.2, () => N.scream(false, 0.7, 0.5)); say(65.4, 'چیزی نیست... گرفتمت.', 2.3, him);

    /* 13 — her first, then round the bonnet to his own side */
    S.push({ a: 69.4, b: 78.2, set: () => { this.show(true, true, true, true); this.ph = 0; }, run: (_k, s, dt) => {
      const cx = this.carX, cz = this.carZ, low = (s - 0.5) / 1.8, up = (s - 2.5) / 0.6;
      const pass = s < 3.3 ? 1 : 1 - (s - 3.3) / 0.45, drv = s < 7.35 ? (s - 6.05) / 0.5 : 1 - (s - 7.55) / 0.4;
      this.car.doors(drv, pass); this.headlights(0.4); this.car.lamps(0.6, 0.5);
      // she slides from his arms into the seat
      if (s < 2.6) {
        this.carry(cx + 1.42, cz + 0.02, -Math.PI / 2 - 0.12, 0, 0);
        const from = her.pose, fp = her.root.position.clone(), fq = her.root.quaternion.clone(), to = this.sit(her, true);
        to.head.set(0.1, -0.5, 0.1); to.fear = 0.8; to.lids = 0.2; from.fear = 0.7;
        her.pose = this.blend(from, to, low);
        const q = mix(0, 1, low); her.root.position.lerpVectors(fp, V(cx + 0.36, 0, cz + 0.02), q); her.root.quaternion.slerpQuaternions(fq, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI), q);
        const p = him.pose; p.spine.x = mix(-0.07, 0.62, low); p.hip.y = -0.14 * mix(0, 1, low); p.neck.x = 0.1;
        p.armL[0].lerp(V(0.2, -0.6, 0.85), Math.max(0, Math.min(1, low))); p.armR[0].lerp(V(-0.2, -0.6, 0.85), Math.max(0, Math.min(1, low)));
        this.place(him, cx + 1.42 - 0.14 * mix(0, 1, low), 0, cz + 0.02, -Math.PI / 2 - 0.12);
      } else {
        const to = this.sit(her, true); to.head.set(0.12, -0.35, 0.12); to.fear = 0.7; to.lids = 0.3; this.place(her, cx + 0.36, 0, cz + 0.02, Math.PI);
        // straighten, push the door, run round the front
        const path = [V(cx + 1.35, 0, cz + 0.05), V(cx + 1.55, 0, cz - 1.2), V(cx + 1.25, 0, cz - 2.75), V(cx, 0, cz - 3.0), V(cx - 1.3, 0, cz - 2.6), V(cx - 1.5, 0, cz - 1.0), V(cx - 1.32, 0, cz + 0.28)];
        const go = Math.max(0, Math.min(1, (s - 3.75) / 2.2)), f = go * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)), a = path[i], b = path[i + 1], w = f - i;
        const pos = a.clone().lerp(b, w), dir = Math.atan2(b.x - a.x, b.z - a.z);
        const st = rest(); him.pose = st;
        if (go > 0 && go < 1) { this.ph += dt * 10.5; him.gait(this.ph, 1, true); this.place(him, pos.x, 0, pos.z, dir); } else if (go === 0) { st.spine.x = lin(0.62, 0, up); if (s > 3.05) { st.armL = [V(0.2, -0.35, 0.9), V(0, -0.05, 1)]; st.armR = [V(-0.2, -0.35, 0.9), V(0, -0.05, 1)]; } this.place(him, pos.x, 0, pos.z + lin(0, 0.12, up), -Math.PI / 2 - 0.12 - 0.55 * mix(0, 1, up)); } else {
          const inn = (s - 6.5) / 0.9, seat = this.sit(him); seat.spine.x = Math.sin(Math.PI * Math.max(0, Math.min(1, inn))) * 0.5; st.armR = [V(-0.2, -0.5, 0.85), V(0.1, -0.1, 1)];
          him.pose = this.blend(st, seat, inn); this.place(him, lin(cx - 1.3, cx - 0.36, inn), 0, lin(cz + 0.25, cz - 0.02, inn), Math.PI + lin(-0.75, 0, inn));
        }
        him.pose.fear = 0.7;
      }
      him.root.visible = s < 7.95; her.root.visible = s < 3.8;
      him.update(dt); her.update(dt);
      const pan = mix(0, 1, (s - 3.7) / 2.2);
      this.look(lin(cx + 4.3, cx - 2.9, pan), lin(1.55, 1.5, pan) + Math.sin(pan * Math.PI) * 0.35, lin(cz + 1.0, cz - 5.0, pan) - Math.sin(pan * Math.PI) * 3.2, lin(cx + 0.75, cx - 0.7, pan), 0.95, lin(cz - 0.25, cz - 0.35, pan), 38, 0.012); this.hand = 0.5;
      this.light(this.p[0], cx + lin(3, -3, pan), 2.3, cz + lin(1.2, -2.2, pan), 0xffdcb0, 9, 8); this.light(this.p[1], cx + lin(2.2, -2, pan), 2.6, cz - 3, 0x7fa8d0, 9, 9); this.light(this.p[2], cx, 1.24, cz + 0.05, 0xffd9a0, pass > 0.05 || drv > 0.05 ? 0.9 : 0, 2.2);
    } });
    say(70, 'پات رو بیار تو... آروم.', 2, him); at(71.9, () => N.sob()); at(73, () => N.door()); at(74.2, () => N.scream(false, 0.45, -0.7)); at(75.5, () => N.door()); say(74.2, 'یه کم دیگه طاقت بیار!', 1.9); at(77.2, () => N.door());

    /* 14 — the red sign */
    S.push({ a: 78.2, b: 84.2, set: () => { this.show(true, false, false, false); this.carZ = -196; this.carX = 0.8; }, run: (_k, s, dt) => {
      this.drive(s < 4 ? 9.4 : Math.max(0, 9.4 - (s - 4) * 6), dt); this.headlights(1); this.car.lamps(0, 0);
      const x = this.carX - 0.36; this.look(x, 1.18, this.carZ + 0.25, x + 0.2, lin(1.5, 3.4, s / 6), this.carZ - 16, 56, 0.004); this.hand = 1;
      this.overlay('cock', 1.5, 0, -0.12); this.light(this.p[0], 0, 4.4, -264, 0xff1c10, 70, 34);
    } });
    say(79.6, 'رسیدیم. ببین... چراغش روشنه.', 2.8);

    /* 15 — toward it */
    S.push({ a: 84.2, b: 89.8, soft: 0.4, set: () => { this.show(true, true, true, true); this.carZ = -246.4; this.carX = 3.4; this.drive(0, 0); this.ph = 0; }, run: (_k, s, dt) => {
      this.headlights(0.7); this.car.doors(1, 1); this.ph += dt * 5; const z = -251 - s * 1.05;
      this.carry(0.3 - s * 0.05, z, Math.PI, this.ph, 0.9); him.update(dt); her.update(dt);
      this.look(lin(-1.5, -0.7, s / 5.6), lin(1.0, 1.35, s / 5.6), z + lin(6.2, 4.6, s / 5.6), 0.2, lin(3.6, 2.4, s / 5.6), z - 6, 50, 0.01);
      const f = Math.sin(this.t * 31) > -0.7 ? 1 : 0.25; this.light(this.p[0], 0, 4.3, -264, 0xff1c10, 120 * f, 30); this.light(this.p[1], -3, 3.4, z + 1.4, 0x86aacb, 6, 9);
      this.fear = 0.12;
    } });
    say(86.4, 'کسی اینجا نیست؟!', 1.8);

    /* 16 — inside */
    S.push({ a: 89.8, b: 96.6, soft: 0.7, set: () => { this.show(false, true, true, false); this.ph = 0; }, run: (_k, s, dt) => {
      this.ph += dt * 4.4; const z = 2.4 - Math.min(s, 5.4) * 0.72, go = s < 5.4 ? 1 : 0;
      this.carry(HX, z, Math.PI, this.ph, 0.7 * go); him.pose.head.set(-0.08, Math.sin(s * 1.1) * 0.4 + mix(0, 0.5, (s - 5.4) / 0.5), 0); him.pose.fear = 0.9; him.pose.jaw = 0.12; him.update(dt); her.update(dt);
      this.look(HX + 0.5, 1.4, z - lin(3.3, 1.7, s / 6), HX, 1.4, z, 38, 0.008);
      const f = this.flick(0, 0.2);
      this.light(this.p[0], HX, 2.5, z - 1.1, 0xc6f0dc, 7 * f, 10); this.light(this.p[1], HX - 0.6, 1.45, z - 1.7, 0xa8d8c6, 2.6 * (0.45 + f * 0.55), 6); this.light(this.p[2], HX, 1.6, z + 2.2, 0xff2010, 3.4, 6);
      this.fear = 0.14;
    } });
    at(89.9, () => N.door()); say(91.6, 'کمک! یکی بیاد کمک!', 1.9, him); at(91.2, () => N.beep()); at(93, () => N.beep()); at(94.8, () => N.beep()); say(94.6, 'چرا هیشکی نیست؟', 1.7, him);

    /* 17 — the notice on the wall */
    S.push({ a: 96.6, b: 102.6, set: () => { this.show(false, false, false, false); }, run: (_k, s, dt) => {
      void dt; const k = s / 6;
      this.look(HX - 1.66 + mix(1.75, 1.12, k), lin(1.32, 1.5, k), lin(-3.75, -4.45, k), HX - 1.69, lin(1.18, 1.49, k), -4.6, 41, 0.007); this.hand = 0.3;
      const c = 0.82 + 0.18 * Math.sin(this.t * 11) * Math.sin(this.t * 4.7), f = this.flick(3, 0.3);
      for (const q of this.flames) { q.scale.y = 1.9 + Math.sin(this.t * 13 + q.position.z * 40) * 0.4; }
      this.light(this.p[0], HX - 1.3, 0.55, -4.6, 0xff9a44, 1.5 * c, 5); this.light(this.p[1], HX - 0.4, 2.4, -3.8, 0xc6f0dc, 3.6 * f, 7); this.light(this.p[2], HX, 1.6, 0.5, 0xff2010, 2, 7);
    } });
    at(97.4, () => N.beep()); at(99.4, () => N.beep()); at(101.4, () => N.beep());

    /* 18 — the corridor answers */
    S.push({ a: 102.6, b: 117.4, set: () => { this.show(false, false, false, false); this.ph = 0; }, run: (_k, s, dt) => {
      const z = -5.4 - mix(0, 6.4, s / 11.5);
      this.look(HX + Math.sin(s * 0.9) * 0.14, 1.52 + Math.abs(Math.sin(s * 2.4)) * 0.018, z, HX + Math.sin(s * 0.55) * 0.3 * (s < 8 ? 1 : 0.2), 1.34, z - 9, lin(60, 46, (s - 7) / 5), 0.008);
      // the lights die from the far end toward the lens
      const dead = s < 8.2 ? -99 : -46 + (s - 8.2) * 13;
      const near = [...this.tubes].map((q, i) => { const on = q.z > dead ? this.flick(i, i % 3 === 1 ? 0.62 : 0.16) * (i % 4 === 3 ? 0 : 1) : 0; q.m.color.setRGB(1.5 * on, 2.2 * on, 1.9 * on); return { q, on, d: Math.abs(q.z - z + 3) }; }).sort((a, b) => a.d - b.d);
      this.p.forEach((l, i) => { const e = near[i]; this.light(l, HX, 2.62, e.q.z, 0xbfeed8, 7.5 * e.on, 11); });
      if (s > 2.6) { const k = Math.min(1, (s - 2.6) / 3.2); this.chair.position.set(mix(-0.5, 0.75, k), 0, lin(-21, -15.4, 1 - (1 - k) ** 2)); this.chair.rotation.y = 2.4 + k * 1.3; }
      this.doorLeaf.rotation.y = -mix(0, 1.25, (s - 5.4) / 0.5);
      // a uniform at the end of the hall: help, for a moment. Every blackout he is closer
      const o = this.officer, rush = Math.max(0, s - 12.1), seen = s > 6.6;
      o.root.visible = seen;
      const stops: [number, number][] = [[6.6, -30], [8.9, -24], [10.1, -19.4], [11.1, -16]];
      let oz = -30; for (const [q, pz] of stops) if (s >= q) oz = pz + Math.min(1.1, (s - q) * 0.75);
      this.ph += dt * (rush ? 11 : 2.6);
      o.root.position.set(HX + 0.05, 0, Math.min(z - 0.9, oz + rush * 6.2)); o.root.rotation.y = 0;
      o.shamble(this.ph, s < 7.6 ? 0 : 0.8, rush ? 1 : 0, this.t);
      if (s < 8.4) { o.h.pose.head.set(0.25, 0, 0.1); o.h.pose.jaw = 0.1; }
      if (rush > 0.6) { o.h.pose.head.x = -0.42; o.h.pose.head.z = 0.1; o.h.pose.jaw = 1.35; }
      o.h.update(dt);
      const blink = stops.some(([q]) => q > 7 && s > q - 0.16 && s < q + 0.05), red = Math.sin(this.t * 33) > -0.5 ? 1 : 0.25;
      if (s > 8.2) {
        this.light(this.p[1], HX - 0.5, 2.5, o.root.position.z + 1.9, 0xd2f2e2, blink ? 0 : rush ? 4 : 11 * (this.flick(7, 0.2) > 0.5 ? 1 : 0.55), 7);
        this.light(this.p[2], HX + 0.6, 2.4, o.root.position.z - 1.6, 0xff1a0c, blink ? 0 : 15 * red, 10);
        if (rush > 0.6) this.light(this.p[0], HX, 1.3, z - 0.3, 0xcfe8dc, 0.62 * red, 4);
      }
      if (rush > 0.6) {
        // for the last instant the face is all there is
        o.root.updateMatrixWorld(true);
        const h = o.h.bone('head').getWorldPosition(V(0, 0, 0)), c2 = this.cam.position, gap = mix(1.4, 0.66, (rush - 0.6) / 1.5);
        o.root.position.add(V(HX + 0.02, 1.4, c2.z - gap).sub(h).multiplyScalar(mix(0, 1, (rush - 0.6) / 0.3)));
      }
      this.fear = mix(0.12, 0.95, (s - 8) / 5);
    } });
    for (const t of [103.4, 105.2, 107, 108.6, 110, 111]) at(t, () => N.beep()); at(111.8, () => N.beep(true)); at(108, () => N.door()); say(109.6, 'آقا؟ آقای پلیس؟ کمک کنین!', 2.2); say(112.9, 'این... آدم نیست.', 1.7);

    /* 19 — black, and the promise */
    S.push({ a: 117.4, b: Ending.LENGTH, dark: true, set: () => { this.show(false, false, false, false); }, run: () => { this.fear = 0; } });
    this.cues.sort((a, b) => a[0] - b[0]);
  }
  private flick(i: number, rate: number) { const f = Math.floor(this.t * 13) * 12.9898 + i * 78.2, n = Math.sin(f) * 43758.5; return n - Math.floor(n) > rate ? 1 : 0.06; }

  /* ================= running ================= */

  private apply(t: number, dt: number) {
    let i = this.shots.findIndex((s) => t >= s.a && t < s.b);
    if (i < 0) i = this.shots.length - 1;
    const s = this.shots[i];
    if (i !== this.cur) { this.cur = i; s.set?.(); }
    s.run((t - s.a) / (s.b - s.a), t - s.a, dt);
    const inn = t - s.a, out = s.b - t;
    this.fade = s.dark ? 0 : Math.min(1, inn / (s.soft ?? 0.05), out / (this.shots[i + 1]?.soft ? 0.4 : 0.04));
  }
  /** things the game's own sound engine should add at this moment */
  sting: 'none' | 'glimpse' | 'big' | 'attack' = 'none';

  /** returns false once finished */
  update(dt: number, aspect: number): boolean {
    if (!this.ready) { this.fade = 0; return true; }
    this.aspect = aspect;
    this.cam.aspect = aspect;
    const was = this.t;
    this.t += dt;
    const t = this.t;
    this.sting = 'none';
    for (const [a, k] of [[19, 'glimpse'], [36.6, 'glimpse'], [40.4, 'glimpse'], [109.6, 'glimpse'], [114.7, 'big'], [116.1, 'attack']] as [number, 'glimpse' | 'big' | 'attack'][]) if (was < a && t >= a) this.sting = k;
    while (this.cueI < this.cues.length && this.cues[this.cueI][0] <= t) this.cues[this.cueI++][1]();
    this.apply(t, dt);
    // engine follows the car, muffled from inside
    const driving = (t > 20.6 && t < 44.7) || (t > 78.2 && t < 84.9), idle = t > 48.4 && t < 78.2;
    if (driving) this.snd.engine(Math.min(1, 0.08 + this.speed / 16), 0.5 + Math.min(0.5, this.speed / 14)); else this.snd.engine(0.04, idle ? 0.22 : 0);
    this.sign.emissiveIntensity = t > 12 && (t > 12.6 || Math.sin(t * 60) > 0) ? 0.02 : 0.8;
    this.smoke.forEach((p, i) => { p.position.y += dt * (i < 9 ? 0.5 : 0); if (i < 9 && p.position.y > 24) p.position.y = 2; if (i >= 9) p.scale.setScalar(3.6 + Math.sin(t * (9 + i) + i) * 1.1); });
    const u = (this.snow.material as THREE.ShaderMaterial).uniforms;
    u.uT.value = t; u.uC.value.copy(this.cam.position);
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld();
    return t < Ending.LENGTH;
  }
  /** jump somewhere (tests) */
  seek(t: number) { this.t = Math.max(0, t - 0.6); this.cur = -1; this.cueI = this.cues.findIndex((c) => c[0] > this.t); if (this.cueI < 0) this.cueI = this.cues.length; for (let k = 0; k < 12; k++) this.update(0.05, this.aspect); }
  dispose() {
    this.snd.stop();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const a = m.material;
      for (const q of Array.isArray(a) ? a : a ? [a] : []) { const mp = (q as THREE.MeshStandardMaterial).map; if (mp && !Object.values(this.tex).some((p) => p.map === mp)) mp.dispose(); q.dispose(); }
      const l = o as THREE.SpotLight;
      if (l.isLight && l.shadow?.map) l.shadow.map.dispose();
    });
    void this.dir;
  }
}
