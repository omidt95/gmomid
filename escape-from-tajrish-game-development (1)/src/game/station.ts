import * as THREE from 'three';
import { bakeLamps } from './render';
import { Atlas, drawPoster, drawScrawl, drawSign, rng, type PosterKind, type SignSpec } from './textures';
import { GeoBuf, GeoStore, World, ZONES, type Box, type MatName, type ZoneName } from './world';

export interface Lamp {
  x: number; y: number; z: number;
  kind: 'tube' | 'red' | 'cage';
  axis: 'x' | 'z';
  /** dead lamps are only fixtures */
  mode: 'on' | 'flick' | 'dying' | 'dead';
  /** needs = only alive once emergency power is back */
  needs: boolean;
  seed: number;
  level: number;
  /** seconds of forced strobing left (scares) */
  strobe: number;
  /** seconds of forced darkness left (scares) */
  cut: number;
  drop: number;
}
export type Lock = 'card' | 'storageKey' | 'emergKey' | 'bolt' | 'power' | 'inside' | 'gate' | 'script' | null;
export interface Door {
  id: string; label: string;
  x: number; y: number; z: number;
  axis: 'x' | 'z'; w: number; h: number;
  kind: 'swing' | 'slide' | 'lift';
  lock: Lock; open: boolean; t: number; sign: number;
  leaves: THREE.Object3D[]; box: Box;
}
export interface Hide { x: number; y: number; z: number; dx: number; dz: number; /** under a train seat */ seat?: boolean }
export interface Prop { obj: THREE.Object3D; pos: THREE.Vector3 }
export type V3 = [number, number, number];

const c3 = new THREE.Color();
const lin = (hex: number, k = 1): [number, number, number] => {
  c3.setHex(hex);
  return [c3.r * k, c3.g * k, c3.b * k];
};
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10, 1);

/** Accumulates primitives into one buffer (used for doors and pickups). */
export class Sculpt {
  bufs = new Map<string, GeoBuf>();
  private b(m: string) {
    let e = this.bufs.get(m);
    if (!e) this.bufs.set(m, (e = new GeoBuf()));
    return e;
  }
  box(m: string, col: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) {
    const mt = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    this.b(m).add(BOX, mt, lin(col), 0.5);
    return this;
  }
  cyl(m: string, col: number, x: number, y: number, z: number, r: number, h: number, rx = 0, rz = 0) {
    const mt = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(r, h, r));
    this.b(m).add(CYL, mt, lin(col), 0.5);
    return this;
  }
  group(mats: Record<string, THREE.Material>) {
    const g = new THREE.Group();
    for (const [k, b] of this.bufs) {
      const me = new THREE.Mesh(b.geometry(), mats[k]);
      me.castShadow = me.receiveShadow = true;
      g.add(me);
    }
    return g;
  }
}

export class Station {
  world = new World();
  store = new GeoStore();
  lamps: Lamp[] = [];
  doors: Door[] = [];
  hides: Hide[] = [];
  group = new THREE.Group();
  sleepers: THREE.Matrix4[] = [];
  screens = new GeoBuf();
  glass = new GeoBuf();
  signBuf = new GeoBuf();
  posterBuf = new GeoBuf();
  scrawlBuf = new GeoBuf();
  /** street-side face of one-way windows */
  mirror = new GeoBuf();
  litter = new GeoBuf();
  blood = new GeoBuf();
  /** newspapers that can be picked up and read */
  papers: V3[] = [];
  private paneIn = new THREE.MeshStandardMaterial({ color: 0x24393a, transparent: true, opacity: 0.16, roughness: 0.1, depthWrite: false });
  private paneOut = new THREE.MeshStandardMaterial({ color: 0x0b1214, roughness: 0.16, metalness: 0.55 });
  signs = new Atlas(512, 128, 4, 14);
  posters = new Atlas(320, 448, 3, 2);
  scrawls = new Atlas(512, 256, 2, 4);
  spots: Record<string, V3> = {};
  /** named patrol destinations */
  patrol: { x: number; z: number; y: number }[] = [];
  steam = { x: 50.5, z: 70.5, y: -1 };
  rail = { x0: 14, x1: 47, gap0: 40, gap1: 44, z: 56 };
  private r = rng(1404);

  constructor(private mats: Record<MatName, THREE.Material>) {
    this.layout();
    this.stationHall();
    this.train();
    this.mainHall();
    this.rooms();
    this.tunnels();
    this.emergency();
    this.windows();
    this.remains();
    this.trash();
    this.lighting();
    this.signage();
    this.world.mesh(this.store);
    this.world.buildNav();
    this.flush();
  }

  /* ---------- helpers ---------- */
  private box(mat: MatName, col: number, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, ry = 0, rx = 0, rz = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, cy, cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    this.store.get(mat, cx, cz).add(BOX, m, lin(col), Math.max(sx, sy, sz) / 2.5);
  }
  /** axis aligned prop with matching collider; y0 is its base */
  private solid(mat: MatName, col: number, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, o: Partial<Box> = {}) {
    this.box(mat, col, cx, y0 + sy / 2, cz, sx, sy, sz);
    return this.world.box(cx - sx / 2, y0, cz - sz / 2, cx + sx / 2, y0 + sy, cz + sz / 2, o);
  }
  private pipe(mat: MatName, col: number, a: V3, b: V3, r: number) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, d.length(), r));
    this.store.get(mat, (a[0] + b[0]) / 2, (a[2] + b[2]) / 2).add(CYL, m, lin(col), d.length() / 2);
  }
  private face(buf: GeoBuf, x: number, y: number, z: number, nx: number, nz: number, w: number, h: number, uv = { u0: 0, v0: 0, u1: 1, v1: 1 }, k = 1, tilt = 0) {
    const rx = nz * w / 2, rz = -nx * w / 2, t = tilt * h;
    buf.quad([x - rx, y - h / 2 - t, z - rz], [x + rx, y - h / 2 + t, z + rz], [x + rx, y + h / 2 + t, z + rz], [x - rx, y + h / 2 - t, z - rz], [nx, 0, nz],
      [uv.u0, uv.v0, uv.u1, uv.v0, uv.u1, uv.v1, uv.u0, uv.v1], [k, k, k, k, k, k, k, k, k, k, k, k]);
  }
  private sign(s: SignSpec, x: number, y: number, z: number, nx: number, nz: number, w: number) {
    const seed = this.signs.n * 7 + 3;
    const uv = this.signs.slot((c, cw, ch) => drawSign(c, cw, ch, s, seed));
    const h = w / 4;
    this.box('metal', 0x2a2f32, x - nx * 0.02, y, z - nz * 0.02, nx ? 0.1 : w + 0.06, h + 0.06, nz ? 0.1 : w + 0.06);
    this.face(this.signBuf, x + nx * 0.04, y, z + nz * 0.04, nx, nz, w, h, uv);
    return uv;
  }
  private hang(s: SignSpec, back: SignSpec | null, x: number, y: number, z: number, nx: number, nz: number, w: number, ceil: number) {
    this.sign(s, x + nx * 0.03, y, z + nz * 0.03, nx, nz, w);
    if (back) this.sign(back, x - nx * 0.03, y, z - nz * 0.03, -nx, -nz, w);
    for (const k of [-0.4, 0.4]) this.pipe('metal', 0x30363a, [x + (nz ? k * w : 0), y + w / 8, z + (nx ? k * w : 0)], [x + (nz ? k * w : 0), ceil, z + (nx ? k * w : 0)], 0.018);
  }
  private poster(kind: PosterKind, x: number, y: number, z: number, nx: number, nz: number, tilt = 0) {
    const i = ['map', 'missing', 'safety', 'ad', 'worker'].indexOf(kind);
    this.face(this.posterBuf, x + nx * 0.02, y, z + nz * 0.02, nx, nz, 1, 1.4, this.posterUv[i], 1, tilt);
  }
  private posterUv = (['map', 'missing', 'safety', 'ad', 'worker'] as PosterKind[]).map((k, i) => this.posters.slot((c, w, h) => drawPoster(c, w, h, k, i * 31 + 5)));
  private scrawl(t: string, x: number, y: number, z: number, nx: number, nz: number, w: number, col = '#5e0c0e') {
    const uv = this.scrawls.slot((c, cw, ch) => drawScrawl(c, cw, ch, t, col, this.scrawls.n * 17));
    this.face(this.scrawlBuf, x + nx * 0.015, y, z + nz * 0.015, nx, nz, w, w / 2, uv);
  }
  private lamp(kind: Lamp['kind'], x: number, y: number, z: number, mode: Lamp['mode'], needs = false, axis: 'x' | 'z' = 'x') {
    const drop = kind === 'tube' ? 0.12 : 0;
    this.lamps.push({ x, y: y - drop, z, kind, axis, mode, needs, seed: this.r() * 100, level: 0, strobe: 0, cut: 0, drop });
    if (kind === 'tube') this.box('metal', 0x59605f, x, y - 0.04, z, axis === 'x' ? 1.5 : 0.24, 0.09, axis === 'x' ? 0.24 : 1.5);
    else this.box('metal', 0x23282a, x, y + 0.03, z, 0.2, 0.1, 0.2);
  }
  private hide(x: number, y: number, z: number, dx: number, dz: number) {
    const w = 0.95, d = 0.75;
    const sx = dz ? w : d, sz = dz ? d : w;
    this.solid('metal', 0x4b6a69, x, y, z, sx, 2.1, sz);
    // door seams, vents and handle on the front face
    const fx = x + (dx * d) / 2, fz = z + (dz * d) / 2;
    const px = dz ? 1 : 0, pz = dx ? 1 : 0;
    const th = (a: number) => (dz ? a : 0.02), tz = (a: number) => (dx ? a : 0.02);
    this.box('dark', 0x050607, fx, y + 1.05, fz, th(0.015), 2, tz(0.015));
    for (const s of [-1, 1]) {
      for (let k = 0; k < 5; k++) this.box('dark', 0x040506, fx + px * s * 0.23, y + 1.42 + k * 0.08, fz + pz * s * 0.23, th(0.28), 0.03, tz(0.28));
      this.box('metal', 0xaab2b0, fx + px * s * 0.05 + dx * 0.02, y + 1.02, fz + pz * s * 0.05 + dz * 0.02, th(0.025), 0.18, tz(0.025));
    }
    this.hides.push({ x, y, z, dx, dz });
  }
  private door(id: string, label: string, x: number, y: number, z: number, axis: 'x' | 'z', w: number, o: { h?: number; kind?: Door['kind']; lock?: Lock; sign?: number; col?: number; frame?: boolean; thin?: boolean; /** local z sign of the room side; adds a one-way pane */ inside?: 1 | -1 } = {}) {
    const h = o.h ?? 2.3;
    const kind = o.kind ?? 'swing';
    const col = o.col ?? 0x4a5a58;
    const leaves: THREE.Object3D[] = [];
    const n = kind === 'lift' ? 1 : w > 1.3 ? 2 : 1;
    const lw = w / n;
    for (let i = 0; i < n; i++) {
      const s = new Sculpt();
      const panes: number[][] = [];
      const dir = i === 0 ? 1 : -1;
      if (kind === 'lift') {
        for (let k = 0; k <= 26; k++) s.box('metal', 0x5b5148, -w / 2 + (k * w) / 26, h / 2, 0, 0.06, h, 0.06);
        for (let k = 0; k <= 8; k++) s.box('metal', 0x4a433c, 0, 0.05 + (k * (h - 0.1)) / 8, 0, w, 0.07, 0.09);
        s.box('metal', 0x8a1a18, 0, 1.5, 0, 2.2, 0.55, 0.12);
      } else {
        const cx = (dir * lw) / 2;
        if (o.inside) {
          const pw = Math.min(0.46, lw * 0.5), ph = 0.78, py = 1.56, L = lw - 0.02, side = (L - pw) / 2;
          for (const q of [-1, 1]) s.box('metal', col, cx + q * (pw + side) / 2, h / 2, 0, side, h - 0.02, 0.07);
          s.box('metal', col, cx, (py - ph / 2) / 2, 0, pw, py - ph / 2, 0.07);
          s.box('metal', col, cx, (py + ph / 2 + h) / 2, 0, pw, h - 0.02 - py - ph / 2, 0.07);
          for (const q of [-1, 1]) { s.box('dark', 0x14191a, cx + q * pw / 2, py, 0, 0.025, ph + 0.05, 0.09); s.box('dark', 0x14191a, cx, py + q * ph / 2, 0, pw + 0.05, 0.025, 0.09); }
          panes.push([cx, py, pw, ph]);
        } else s.box('metal', col, cx, h / 2, 0, lw - 0.02, h - 0.02, 0.07);
        s.box('metal', 0x2b3231, cx, 0.16, 0, lw - 0.04, 0.3, 0.085);
        if (id === 'emerg' || id === 'exit') s.box('metal', 0xa01f1c, cx, h * 0.5, 0, lw - 0.1, 0.12, 0.1);
        for (const f of [-1, 1]) s.box('metal', 0xb9c0bd, cx + dir * lw * 0.36, 1.05, f * 0.065, 0.03, 0.26, 0.05);
      }
      const g = s.group(this.mats);
      const piv = new THREE.Group();
      const off = kind === 'lift' ? 0 : i === 0 ? -w / 2 : w / 2;
      if (axis === 'x') piv.position.set(x + off, y, z);
      else {
        piv.position.set(x, y, z - off);
        piv.rotation.y = Math.PI / 2;
      }
      piv.userData.base = piv.position.clone();
      piv.userData.ry = piv.rotation.y;
      piv.add(g);
      for (const [px, py, pw, ph] of panes) {
        const pg = new THREE.PlaneGeometry(pw, ph), k = o.inside!;
        const a = new THREE.Mesh(pg, this.paneIn), b = new THREE.Mesh(pg, this.paneOut);
        a.position.set(px, py, k * 0.02); a.rotation.y = k > 0 ? 0 : Math.PI; a.renderOrder = 3;
        b.position.set(px, py, -k * 0.02); b.rotation.y = k > 0 ? Math.PI : 0;
        piv.add(a, b);
      }
      this.group.add(piv);
      leaves.push(piv);
    }
    if (o.frame !== false && kind !== 'lift') {
      const f = 0x252c2c;
      if (axis === 'x') {
        for (const s of [-1, 1]) this.box('metal', f, x + (s * w) / 2 - s * 0.03, y + h / 2, z, 0.07, h, 1.06);
        this.box('metal', f, x, y + h - 0.03, z, w, 0.07, 1.06);
      } else {
        for (const s of [-1, 1]) this.box('metal', f, x, y + h / 2, z + (s * w) / 2 - s * 0.03, 1.06, h, 0.07);
        this.box('metal', f, x, y + h - 0.03, z, 1.06, 0.07, w);
      }
    }
    const t = 0.07;
    const b = axis === 'x' ? this.world.box(x - w / 2, y, z - t, x + w / 2, y + h, z + t, { door: this.doors.length }) : this.world.box(x - t, y, z - w / 2, x + t, y + h, z + w / 2, { door: this.doors.length });
    if (kind === 'lift') b.see = true;
    this.doors.push({ id, label, x, y, z, axis, w, h, kind, lock: o.lock ?? null, open: false, t: 0, sign: o.sign ?? 1, leaves, box: b });
  }
  private doorway(zone: ZoneName, id: string, label: string, x0: number, z0: number, axis: 'x' | 'z', y: number, o: Parameters<Station['door']>[7] = {}) {
    if (axis === 'x') this.world.carve(x0, z0, x0 + 2, z0 + 1, y, 2.3, zone);
    else this.world.carve(x0, z0, x0 + 1, z0 + 2, y, 2.3, zone);
    this.door(id, label, axis === 'x' ? x0 + 1 : x0 + 0.5, y, axis === 'x' ? z0 + 0.5 : z0 + 1, axis, 2, o);
  }
  private crate(x: number, y: number, z: number, s: number, col = 0x4a3b25) {
    this.solid('matte', col, x, y, z, s, s, s);
    this.box('matte', 0x3f3424, x, y + s * 0.5, z, s * 1.03, s * 0.08, s * 1.03);
    this.box('matte', 0x3f3424, x, y + s * 0.95, z, s * 1.03, s * 0.09, s * 1.03);
  }
  private rubble(x: number, y: number, z: number, rx: number, rz: number, h: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = this.r(), b = this.r();
      const s = 0.3 + this.r() * 0.9;
      const k = 1 - Math.max(Math.abs(a - 0.5), Math.abs(b - 0.5)) * 1.4;
      this.box('concrete', 0xb9b4aa, x + (a - 0.5) * rx, y + this.r() * h * Math.max(0.12, k), z + (b - 0.5) * rz, s * 1.4, s * 0.6, s, this.r() * 6, this.r() * 0.9, this.r() * 0.9);
    }
    this.world.box(x - rx / 2, y, z - rz / 2, x + rx / 2, y + h, z + rz / 2);
  }
  private stairRail(x: number, y0: number, z0: number, y1: number, z1: number) {
    this.pipe('metal', 0x9aa3a1, [x, y0 + 0.92, z0], [x, y1 + 0.92, z1], 0.03);
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      this.pipe('metal', 0x6e7775, [x, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t], [x, y0 + (y1 - y0) * t + 0.92, z0 + (z1 - z0) * t], 0.018);
    }
  }

  /* ---------- level layout ---------- */
  private layout() {
    const w = this.world;
    // station box: two side platforms, two tracks
    w.carve(36, 46, 102, 52, 0, 5, 'platform');
    w.carve(36, 60, 102, 66, 0, 5, 'platform');
    w.carve(36, 52, 102, 60, -1, 6, 'track');
    w.carve(102, 52, 104, 60, -1, 6, 'track');
    w.carve(34, 52, 36, 60, -1, 6, 'track');
    for (const z of [50, 60]) {
      w.slope(34, z, 36, z + 2, 'x', -1, 0, 4, 'platform');
      w.carve(32, z, 34, z + 2, -1, 4.6, 'tunnelW');
      w.slope(102, z, 104, z + 2, 'x', 0, -1, 4, 'platform');
      w.carve(104, z, 106, z + 2, -1, 4.6, 'tunnelE');
    }
    // stairs up to the hall
    w.slope(52, 36, 57, 46, 'z', 5, 0, 3.4, 'stairs');
    w.slope(83, 36, 88, 46, 'z', 5, 0, 3.4, 'stairs');
    w.carve(48, 14, 92, 36, 5, 5.2, 'hall');
    for (const x of [58, 77]) w.slope(x, 8, x + 5, 14, 'z', 8, 5, 3.2, 'exit');
    // corridor A and its wing
    w.carve(18, 21, 48, 24, 5, 3, 'corrA');
    w.carve(18, 24, 21, 37, 5, 3, 'corrA');
    w.carve(30, 10, 42, 20, 5, 2.9, 'toilet');
    w.carve(25, 25, 30, 32, 5, 2.8, 'closet');
    w.slope(18, 38, 21, 50, 'z', 5, -1, 3, 'service');
    w.carve(18, 50, 21, 52, -1, 3, 'service');
    // corridor B wing
    w.carve(92, 17, 124, 20, 5, 3, 'corrB');
    w.carve(96, 7, 106, 16, 5, 3, 'staff');
    w.carve(108, 21, 124, 37, 5, 4, 'storage');
    w.carve(93, 26, 106, 36, 5, 3.2, 'control');
    w.carve(92, 28, 93, 32, 5, 3.2, 'control');
    w.carve(106, 30, 108, 31, 5, 1.15, 'vent');
    w.carve(93, 22, 95, 24, 5, 2.4, 'lift');
    // first aid
    w.carve(66, 37, 74, 45, 0, 2.9, 'aid');
    // tunnels
    w.carve(4, 52, 34, 60, -1, 4.6, 'tunnelW');
    w.carve(9, 60, 13, 72, -1, 3.8, 'tunnelW');
    w.carve(13, 69, 19, 72, -1, 2.9, 'service');
    w.carve(20, 67, 37, 78, -1, 4, 'power');
    w.carve(38, 69, 60, 72, -1, 2.9, 'service');
    w.slope(57, 67, 59, 69, 'z', 0, -1, 2.6, 'service');
    w.carve(45, 73, 50, 82, -1, 3, 'pump');
    w.carve(37, 76, 45, 77, -1, 1.15, 'vent');
    w.carve(104, 52, 136, 60, -1, 4.6, 'tunnelE');
    w.carve(114, 60, 118, 73, -1, 3.6, 'tunnelE');
    // emergency stairs, three switchback flights
    w.carve(120, 48, 122, 51, -1, 2.8, 'emerg');
    w.slope(120, 41, 122, 48, 'z', 2.5, -1, 2.8, 'emerg');
    w.carve(120, 39, 125, 41, 2.5, 2.8, 'emerg');
    w.slope(123, 41, 125, 48, 'z', 2.5, 6, 2.8, 'emerg');
    w.carve(123, 48, 128, 50, 6, 2.8, 'emerg');
    w.slope(126, 41, 128, 48, 'z', 9.5, 6, 2.8, 'emerg');
    w.carve(126, 30, 128, 41, 9.5, 2.8, 'exit');
    w.carve(126, 26, 128, 29, 9.5, 2.8, 'exit');

    this.doorway('toilet', 'toilet', 'سرویس بهداشتی', 35, 20, 'x', 5, { inside: -1, col: 0x5b6a63 });
    this.doorway('closet', 'closet', 'اتاق نظافت', 26, 24, 'x', 5, { inside: 1, sign: -1, col: 0x6a6552 });
    this.doorway('service', 'bolt', 'درِ تأسیسات', 19, 37, 'x', 5, { lock: 'bolt' });
    this.doorway('control', 'control', 'اتاق کنترل', 92, 33, 'z', 5, { inside: 1, lock: 'card', col: 0x3a5a63 });
    this.doorway('staff', 'staff', 'اتاق کارکنان', 100, 16, 'x', 5, { inside: -1, sign: -1, col: 0x6a6552 });
    this.doorway('storage', 'storage', 'انبار', 112, 20, 'x', 5, { inside: 1, lock: 'storageKey', col: 0x6b4a34 });
    this.doorway('lift', 'elev', 'آسانسور', 92, 22, 'z', 5, { kind: 'slide', lock: 'script', col: 0x8b9391 });
    this.doorway('aid', 'aid', 'کمک‌های اولیه', 69, 45, 'x', 0, { inside: -1, sign: -1, col: 0x7c8a86 });
    this.doorway('service', 'service', 'راهروی تأسیسات', 57, 66, 'x', 0, { inside: 1, col: 0x5a5344 });
    this.doorway('service', 'powerE', 'اتاق برق', 37, 70, 'z', -1, { inside: -1, col: 0x7a5a1e });
    this.doorway('service', 'powerW', 'اتاق برق', 19, 70, 'z', -1, { inside: 1, col: 0x7a5a1e });
    this.doorway('pump', 'pump', 'اتاق پمپ', 46, 72, 'x', -1, { inside: 1, col: 0x445a58 });
    this.doorway('emerg', 'emerg', 'راه‌پله اضطراری', 120, 51, 'x', -1, { lock: 'emergKey', col: 0x7f1f1b, sign: -1 });
    this.doorway('exit', 'exit', 'خروج', 126, 29, 'x', 9.5, { lock: 'script', col: 0x7f1f1b });
    this.door('gate', 'درِ مسیر خروج', 109.5, -1, 56, 'z', 8, { h: 4.6, kind: 'lift', lock: 'gate' });
  }

  private stationHall() {
    const B = 0x9da39c;
    for (let x = 40; x <= 98; x += 8) {
      for (const z of [49.4, 62.6]) {
        this.solid('stone', 0xd5d5cb, x, 0, z, 0.95, 5, 0.95);
        this.box('metal', 0x8c1418, x, 2.25, z, 0.98, 0.14, 0.98);
        this.box('metal', 0x30383a, x, 0.12, z, 1.02, 0.24, 1.02);
      }
      this.box('concrete', 0xb8b8b8, x, 4.75, 56, 0.5, 0.5, 20);
    }
    // platform lips, tactile strips and track gear
    for (const [z, s] of [[52, 1], [60, -1]]) {
      this.box('concrete', 0xd8d8d0, 69, -0.09, z - s * 0.15 + s * 0.1, 66, 0.18, 0.5);
      for (let x = 36; x < 102; x += 3) this.box('matte', 0x8f7414, x + 1.48, 0.006, z - s * 0.75, 2.9, 0.014, 0.4);
    }
    // benches
    const bench = (x: number, z: number, s: number) => {
      for (let k = -1; k <= 1; k++) {
        this.box('metal', 0x66706e, x + k * 0.62, 0.45, z, 0.56, 0.05, 0.46);
        this.box('metal', 0x66706e, x + k * 0.62, 0.74, z - s * 0.23, 0.56, 0.42, 0.04, 0, -s * 0.12);
      }
      this.box('metal', 0x2d3435, x, 0.38, z, 1.8, 0.06, 0.08);
      for (const k of [-0.7, 0.7]) this.box('metal', 0x2d3435, x + k, 0.2, z, 0.07, 0.4, 0.4);
      this.world.box(x - 0.95, 0, z - 0.26, x + 0.95, 0.5, z + 0.26);
    };
    for (const x of [44, 60, 78, 94]) bench(x, 46.5, 1);
    for (const x of [46, 66, 90]) bench(x, 65.5, -1);
    this.spots.flash = [60.55, 0.5, 46.55];
    this.spots.wake = [62.4, 0, 48.2];
    // vending machines and bins
    for (const [x, z, s] of [[80.8, 46.5, 1], [82, 46.5, 1], [72, 65.5, -1]] as V3[]) {
      this.solid('metal', 0x37464c, x, 0, z, 1, 1.95, 0.85);
      this.box('dark', 0x070b0d, x - 0.12, 1.15, z + s * 0.43, 0.62, 1.2, 0.02);
      for (let k = 0; k < 4; k++) this.box('matte', [0x7d2420, 0x2d5a5a, 0x857233, 0x5b5b5b][k], x - 0.12, 0.72 + k * 0.28, z + s * 0.4, 0.5, 0.16, 0.06);
    }
    for (const [x, z] of [[47, 49.4], [71.2, 49.4], [87, 62.6]]) {
      this.pipe('metal', 0x3a4344, [x + 1.4, 0, z], [x + 1.4, 0.8, z], 0.24);
      this.world.box(x + 1.18, 0, z - 0.22, x + 1.62, 0.8, z + 0.22);
    }
    this.hide(64.2, 0, 46.4, 0, 1);
    this.hide(94, 0, 65.6, 0, -1);
    this.hide(40.5, 0, 65.6, 0, -1);
    // service ducts over the track
    for (const z of [53.2, 58.8]) this.pipe('metal', 0x4c5557, [34, 4.35, z], [104, 4.35, z], 0.17);
    for (const z of [55.4, 56, 56.6]) this.pipe('dark', 0x101214, [34, 4.55, z], [104, 4.55, z], 0.05);
    // rails
    for (const z of [53.28, 54.72, 57.28, 58.72]) {
      this.box('metal', 0x8b8984, 70, -0.86, z, 132, 0.12, 0.07);
      this.box('metal', 0x54483d, 70, -0.95, z, 132, 0.05, 0.16);
    }
    for (let x = 5; x < 136; x += 0.8) for (const z of [54, 58]) this.sleepers.push(new THREE.Matrix4().makeTranslation(x, -0.975, z));
    const R = this.rail;
    for (const [a, b] of [[R.x0, R.gap0], [R.gap1, R.x1]]) {
      this.box('metal', 0xa08d55, (a + b) / 2, -0.78, R.z, b - a, 0.14, 0.12);
      for (let x = a; x < b; x += 2) this.box('dark', 0x1b1b1b, x, -0.92, R.z, 0.18, 0.16, 0.18);
    }
    this.box('matte', 0x8f7414, 42, -0.985, 56, 3.6, 0.03, 8);
    // fallen ceiling panels
    for (const [x, z] of [[74, 50.4], [92, 48.2], [53, 63.5]]) for (let k = 0; k < 4; k++) this.box('panel', B, x + this.r() * 1.8, 0.04 + k * 0.03, z + this.r() * 1.4, 0.9, 0.03, 0.9, this.r() * 3, 0.05 * k, 0.04);
    // debris papers
    for (let i = 0; i < 70; i++) this.box('matte', 0x8a8a80, 37 + this.r() * 64, 0.006 + this.r() * 0.004, this.r() > 0.5 ? 46.6 + this.r() * 5 : 60.5 + this.r() * 5, 0.2, 0.003, 0.28, this.r() * 6);
  }

  private train() {
    const N = 56.6, S = 59.6, C = 58.1;
    const body = 0x9fa7a5, red = 0x8a1519, dk = 0x15191b;
    const wallSeg = (x0: number, x1: number, z: number) => {
      const cx = (x0 + x1) / 2, L = x1 - x0;
      this.box('metal', body, cx, 0.36, z, L, 1.2, 0.08);
      this.box('metal', red, cx, 0.72, z, L, 0.16, 0.1);
      this.box('metal', body, cx, 2.14, z, L, 0.56, 0.08);
      for (const x of [x0 + 0.12, x1 - 0.12]) this.box('metal', body, x, 1.4, z, 0.24, 0.95, 0.08);
      if (L > 2.6) this.box('metal', body, cx, 1.4, z, 0.16, 0.95, 0.08);
      this.face(this.glass, cx, 1.4, z, 0, 1, L, 0.95);
      this.face(this.glass, cx, 1.4, z, 0, -1, L, 0.95);
      this.world.box(x0, -0.9, z - 0.05, x1, 0.95, z + 0.05);
      this.world.box(x0, 0.95, z - 0.05, x1, 2.4, z + 0.05, { see: true });
    };
    const tdoor = (x: number, z: number, open: boolean) => {
      for (const s of [-1, 1]) {
        const cx = x + s * (open ? 1.02 : 0.35);
        const zz = open ? z + (z > C ? -0.09 : 0.09) : z;
        this.box('metal', 0x78817f, cx, 0.42, zz, 0.68, 1.1, 0.05);
        this.box('metal', 0x78817f, cx, 2.0, zz, 0.68, 0.5, 0.05);
        for (const q of [-0.29, 0.29]) this.box('metal', 0x78817f, cx + q, 1.35, zz, 0.1, 0.9, 0.05);
      }
      this.box('metal', body, x, 2.32, z, 1.4, 0.2, 0.08);
      if (!open) {
        this.world.box(x - 0.7, -0.9, z - 0.05, x + 0.7, 0.9, z + 0.05);
        this.world.box(x - 0.7, 0.9, z - 0.05, x + 0.7, 2.4, z + 0.05, { see: true });
      } else {
        this.box('metal', 0x474f50, x, -0.05, z + 0.13, 1.4, 0.1, 0.26);
        this.world.box(x - 0.7, -0.12, z, x + 0.7, 0.01, z + 0.27, { plat: true });
      }
    };
    const endWall = (x: number) => {
      for (const [a, b] of [[N, 57.5], [58.7, S]]) this.solid('metal', body, x, 0, (a + b) / 2, 0.08, 2.4, b - a);
      this.box('metal', body, x, 2.25, C, 0.08, 0.3, 1.2);
    };
    const cars: [number, number][] = [[50, 66], [66.6, 82], [82.6, 98]];
    cars.forEach(([a, b], ci) => {
      const L = b - a, cx = (a + b) / 2;
      this.box('dark', dk, cx, -0.4, C, L - 0.3, 0.5, 2.4);
      this.box('terrazzo', 0x6d7270, cx, -0.03, C, L, 0.08, 3);
      this.world.box(a, -0.95, N, b, 0.01, S, { plat: true });
      this.box('metal', 0x545c5d, cx, 2.52, C, L, 0.2, 3.1);
      this.box('matte', 0x8b908c, cx, 2.4, C, L, 0.04, 2.9);
      this.world.box(a, 2.4, N - 0.05, b, 2.7, S + 0.05);
      for (const t of [0.16, 0.84]) for (const z of [57.28, 58.72]) this.pipe('metal', 0x3a3634, [a + L * t - 0.6, -0.55, z - 0.06], [a + L * t - 0.6, -0.55, z + 0.06], 0.36);
      const ds = [a + 2.7, a + 8, a + 13.2];
      for (const z of [N, S]) {
        let p = a;
        for (let k = 0; k < 3; k++) {
          const cabSide = ci === 2 && k === 2;
          const d = cabSide ? 96.7 : ds[k];
          const hw = cabSide ? 0.55 : 0.7;
          wallSeg(p, d - hw, z);
          if (cabSide && z === S) this.box('metal', body, d, 2.35, z, 1.1, 0.12, 0.08);
          else if (cabSide) wallSeg(d - hw, d + hw, z);
          else tdoor(d, z, ci === 0 && k === 1 && z === S);
          p = d + hw;
        }
        wallSeg(p, b, z);
      }
      // interior: seats, poles, straps
      for (const [s0, s1] of [[a + 3.7, a + 6.9], [a + 9, a + 12.1]] as [number, number][])
        for (const z of [N + 0.3, S - 0.3]) {
          this.box('matte', 0x1f4c50, (s0 + s1) / 2, 0.38, z, s1 - s0, 0.16, 0.46);
          this.box('matte', 0x1f4c50, (s0 + s1) / 2, 0.7, z + (z < C ? -0.2 : 0.2), s1 - s0, 0.5, 0.06);
          this.world.box(s0, 0, z - 0.24, s1, 0.46, z + 0.24);
        }
      for (const x of [a + 3.7, a + 6.9, a + 9, a + 12.1]) for (const z of [N + 0.55, S - 0.55]) this.pipe('metal', 0xb9a24a, [x, 0, z], [x, 2.38, z], 0.02);
      for (const z of [C - 0.55, C + 0.55]) {
        this.pipe('metal', 0xaab0ae, [a + 1, 2.08, z], [b - 1, 2.08, z], 0.018);
        for (let x = a + 1.5; x < b - 1.5; x += 0.9) if (!(ci === 2 && x > 94)) {
          this.box('dark', 0x141414, x, 1.96, z, 0.02, 0.2, 0.03);
          this.box('metal', 0x8d8f86, x, 1.82, z, 0.13, 0.12, 0.02);
        }
      }
      const under: [number, number, number][] = [[[a + 10.5, N + 0.3, 1], [a + 5.3, S - 0.3, -1]], [[a + 5.3, N + 0.3, 1], [a + 10.5, S - 0.3, -1]], [[a + 10.5, N + 0.3, 1], [a + 5.3, S - 0.3, -1]]][ci] as [number, number, number][];
      for (const [x, z, d] of under) this.hides.push({ x, y: 0.01, z, dx: 0, dz: d, seat: true });
      this.lamp('tube', a + 4, 2.38, C, ci === 0 ? 'dying' : ci === 1 ? 'dead' : 'dying');
      this.lamp('tube', a + 11, 2.38, C, ci === 1 ? 'flick' : 'dead');
    });
    endWall(66); endWall(66.6); endWall(82); endWall(82.6);
    this.solid('metal', body, 50, 0, C, 0.1, 2.4, 3);
    for (const x of [66.3, 82.3]) {
      this.world.box(x - 0.3, -0.95, N, x + 0.3, 0.01, S, { plat: true });
      this.box('metal', 0x33393a, x, -0.04, C, 0.6, 0.08, 1.4);
      this.box('dark', 0x0b0c0d, x, 2.3, C, 0.7, 0.2, 1.5);
      for (const z of [57.45, 58.75]) this.solid('dark', 0x0d0e0f, x, 0, z, 0.6, 2.3, 0.1);
    }
    // cab
    for (const [a, b] of [[N, 57.55], [58.65, S]]) this.solid('metal', 0x59615f, 95.4, 0, (a + b) / 2, 0.1, 2.4, b - a);
    this.box('metal', 0x59615f, 95.4, 2.35, C, 0.1, 0.12, 1.1);
    this.door('cab', 'کابین راننده', 95.4, 0, C, 'z', 1.1, { inside: 1, lock: 'power', frame: false, col: 0x6a3a2a, sign: -1 });
    this.door('cabOut', 'درِ کناری کابین', 96.7, 0, S, 'x', 1.1, { lock: 'inside', frame: false, col: 0x8a9290 });
    this.solid('dark', 0x101415, 97.4, 0, C, 0.7, 0.95, 2.6);
    this.box('metal', 0x3a4446, 97.2, 0.99, C, 0.5, 0.06, 2.4, 0, 0, 0.25);
    for (let k = 0; k < 9; k++) this.box('matte', [0x9b1c18, 0x226a5a, 0xa08322][k % 3], 97.12, 1.04, 57.1 + k * 0.24, 0.05, 0.05, 0.05);
    this.solid('metal', body, 98, -0.6, C, 0.1, 1.7, 3);
    this.face(this.glass, 98, 1.6, C, 1, 0, 2.8, 1);
    this.world.box(97.95, 1.1, N, 98.05, 2.4, S, { see: true });
    this.box('metal', red, 98.04, 0.55, C, 0.06, 0.2, 3);
    for (const z of [N + 0.12, S - 0.12]) this.box('metal', body, 98, 1.65, z, 0.1, 1.2, 0.24);
    this.spots.keyEmerg = [97.05, 1.08, 57.3];
    this.spots.cabNote = [97.05, 1.05, 58.4];
  }

  private mainHall() {
    const y = 5;
    for (const x of [54, 62, 70, 78, 86]) for (const z of [19, 31]) {
      this.solid('stone', 0xd6d4c8, x, y, z, 1.05, 5.2, 1.05);
      this.box('metal', 0x8c1418, x, y + 2.4, z, 1.08, 0.12, 1.08);
      this.box('metal', 0x2f3738, x, y + 0.12, z, 1.12, 0.24, 1.12);
    }
    // turnstile line with glass wings
    const wing = (x0: number, x1: number) => {
      const cx = (x0 + x1) / 2;
      this.face(this.glass, cx, y + 0.65, 27, 0, 1, x1 - x0, 1);
      this.face(this.glass, cx, y + 0.65, 27, 0, -1, x1 - x0, 1);
      this.box('metal', 0x9aa3a1, cx, y + 1.18, 27, x1 - x0, 0.06, 0.08);
      for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / 4) this.box('metal', 0x7c8583, x, y + 0.6, 27, 0.06, 1.2, 0.06);
      this.world.box(x0, y, 26.94, x1, y + 1.2, 27.06, { see: true });
    };
    wing(48, 52); wing(54, 60.6); wing(79.8, 85); wing(87, 92);
    for (let k = 0; k < 13; k++) {
      const x = 60.8 + k * 1.57;
      this.solid('metal', 0x7f8987, x, y, 27, 0.3, 1.05, 1.5);
      this.box('dark', 0x0b0e10, x, y + 1.06, 27, 0.26, 0.03, 1.3);
      this.box('matte', 0x7d1a18, x, y + 0.86, 27.76, 0.1, 0.1, 0.02);
      if (k < 12 && k % 4 !== 1) for (const a of [0, 1.2]) this.pipe('metal', 0xb3bab7, [x + 0.15, y + 0.82, 27], [x + 0.5, y + 0.82 - Math.sin(a) * 0.3, 27 + Math.cos(a) * 0.2], 0.018);
    }
    // ticket booth
    this.solid('metal', 0x46585a, 70, y, 23.2, 4.2, 1.1, 2.2);
    this.world.box(67.9, y + 1.1, 22.1, 72.1, y + 2.7, 24.3, { see: true });
    for (const [nx, nz, x, z, L] of [[0, 1, 70, 24.28, 4.2], [0, -1, 70, 22.12, 4.2], [1, 0, 72.08, 23.2, 2.2], [-1, 0, 67.92, 23.2, 2.2]]) this.face(this.glass, x, y + 1.85, z, nx, nz, L, 1.5);
    for (const x of [67.95, 70, 72.05]) for (const z of [22.15, 24.25]) this.box('metal', 0x2c3638, x, y + 1.9, z, 0.09, 1.6, 0.09);
    this.box('metal', 0x2c3638, 70, y + 2.72, 23.2, 4.4, 0.14, 2.4);
    this.sign({ fa: 'فروش بلیت', en: 'Tickets — Closed', kind: 'room' }, 70, y + 2.45, 24.36, 0, 1, 1.7);
    // shutters over both street exits
    for (const x of [60.5, 79.5]) {
      for (let k = 0; k < 24; k++) this.box('metal', 0x5e6664, x, y + 0.1 + k * 0.135, 13.5, 5, 0.045, 0.06);
      for (let k = 0; k <= 8; k++) this.box('metal', 0x4a5250, x - 2.45 + k * 0.6125, y + 1.6, 13.5, 0.05, 3.2, 0.09);
      this.world.box(x - 2.5, y, 13.4, x + 2.5, y + 3.2, 13.6, { see: true });
      this.pipe('dark', 0x2b2b2b, [x - 0.5, y + 1, 13.62], [x + 0.6, y + 1.15, 13.62], 0.045);
      this.box('metal', 0x8d7b2f, x + 0.1, y + 0.92, 13.68, 0.16, 0.2, 0.08);
    }
    // elevator surround
    this.box('metal', 0x39474a, 91.96, y + 2.6, 23, 0.1, 0.5, 2.6);
    this.sign({ fa: 'آسانسور', en: 'Elevator — Out of order', kind: 'warn' }, 91.9, y + 2.62, 23, -1, 0, 1.7);
    // kiosks (closed shops)
    for (const [x, z] of [[49, 18], [49, 33.4]] as [number, number][]) {
      this.solid('metal', 0x4c4438, x, y, z, 1.6, 2.4, 2.4);
      for (let k = 0; k < 12; k++) this.box('metal', 0x5e5850, x + 0.82, y + 0.9 + k * 0.11, z, 0.04, 0.05, 2.1);
    }
    this.solid('matte', 0x36302a, 88.6, y, 29.4, 0.7, 0.9, 1.4);
    this.hide(48.5, y, 29.6, 1, 0);
    this.hide(74, y, 14.4, 0, 1);
    // benches back to back
    for (const x of [58, 74, 82]) {
      this.box('metal', 0x606a68, x, y + 0.45, 17.2, 2.2, 0.06, 0.9);
      this.box('metal', 0x606a68, x, y + 0.75, 17.2, 2.2, 0.5, 0.05);
      for (const k of [-0.9, 0.9]) this.box('metal', 0x2d3435, x + k, y + 0.22, 17.2, 0.08, 0.44, 0.7);
      this.world.box(x - 1.1, y, 16.75, x + 1.1, y + 0.5, 17.65);
    }
    for (const [x, a] of [[52, 0.5], [57, -0.5], [83, 0.5], [88, -0.5]]) this.stairRail(x + a * 0.5, 0, 46, 5, 36);
    // the dead escalator half of stair B
    this.box('metal', 0x59615f, 85.5, 2.85, 41, 0.12, 0.8, 11.1, 0, 0.4636);
    this.pipe('dark', 0x101112, [85.5, 0.85, 46], [85.5, 5.85, 36], 0.06);
    this.world.box(85.42, -1, 41, 85.58, 3.7, 46);
    this.world.box(85.42, 0, 36, 85.58, 6.2, 41);
    for (let i = 0; i < 60; i++) this.box('matte', 0x85857b, 49 + this.r() * 42, y + 0.006, 15 + this.r() * 20, 0.2, 0.003, 0.28, this.r() * 6);
    this.rubble(90.4, y, 15.3, 2.6, 2.2, 1.3, 22);
    this.spots.trolley = [66, y, 33.6];
  }

  private rooms() {
    const y = 5;
    // toilets: stalls on the north wall, basins and mirror opposite
    for (let k = 0; k < 6; k++) {
      const x = 31 + k * 1.75;
      this.solid('matte', 0x3e5552, x - 0.87, y + 0.15, 11.1, 0.06, 2, 2.1);
      this.solid('matte', 0xb9bdb5, x, y, 10.55, 0.5, 0.42, 0.7);
      this.box('matte', 0xa9ada5, x, y + 0.7, 10.2, 0.5, 0.5, 0.25);
      if (k !== 5 && k !== 2) {
        const a = k === 3 ? 0.9 : 0;
        this.box('matte', 0x4a6562, x - 0.75 + Math.cos(a) * 0.7, y + 1.15, 12.12 + Math.sin(a) * 0.7, 1.45, 2, 0.05, -a);
        if (!a) this.world.box(x - 0.82, y + 0.15, 12.08, x + 0.82, y + 2.15, 12.16);
      }
    }
    this.solid('matte', 0x3e5552, 40.63, y + 0.15, 11.1, 0.06, 2, 2.1);
    this.solid('matte', 0x9da19a, 32.2, y + 0.7, 19.6, 3.4, 0.18, 0.7);
    this.box('matte', 0x767a74, 32.2, y + 0.35, 19.8, 3.2, 0.7, 0.2);
    for (let k = 0; k < 3; k++) {
      this.box('dark', 0x1a1e1e, 31.1 + k * 1.1, y + 0.89, 19.55, 0.55, 0.02, 0.4);
      this.pipe('metal', 0xb9c1bf, [31.1 + k * 1.1, y + 0.88, 19.86], [31.1 + k * 1.1, y + 1.1, 19.7], 0.02);
    }
    this.box('dark', 0x1d2729, 32.2, y + 1.7, 19.97, 3.2, 1.1, 0.03);
    this.spots.card = [39.75, y + 0.44, 10.7];
    this.spots.toiletDoor = [36, y, 18.5];
    this.hide(41.6, y, 17, -1, 0);
    // janitor closet
    this.solid('metal', 0x4d5450, 29.6, y, 28.5, 0.7, 1.9, 3);
    for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) this.box('matte', [0x35575a, 0x73602e, 0x6a2a26][(k + j) % 3], 29.2, y + 0.5 + k * 0.5, 27.4 + j * 0.7, 0.24, 0.3, 0.24);
    this.pipe('matte', 0x6b5a3e, [25.3, y, 31.4], [25.7, y + 1.6, 31.8], 0.02);
    this.pipe('matte', 0x35575a, [26.4, y, 31.2], [26.4, y + 0.34, 31.2], 0.2);
    this.hide(25.4, y, 27.6, 1, 0);
    this.spots.med1 = [29.2, y + 1.02, 29.95];
    this.spots.noteCloset = [27.4, y + 0.01, 30.6];
    // corridor A lockers and clutter
    this.hide(23.5, y, 21.4, 0, 1);
    this.solid('metal', 0x5a6360, 43.5, y, 23.7, 1.4, 0.8, 0.5);
    this.crate(20.4, y, 30, 0.8);
    // staff room
    this.solid('matte', 0x5b4c38, 100, y, 10.5, 2, 0.75, 1.1);
    for (const x of [98.7, 101.3]) this.solid('matte', 0x23383a, x, y, 10.5, 0.45, 0.45, 0.45);
    this.solid('matte', 0x2c4245, 97, y, 14.4, 0.9, 0.5, 2.2);
    this.solid('metal', 0x56605d, 104.6, y, 15.6, 2.2, 0.9, 0.7);
    this.box('metal', 0xb8bcb4, 104.2, y + 1.08, 15.6, 0.6, 0.35, 0.4);
    this.hide(98, y, 7.4, 0, 1);
    this.hide(105.6, y, 9, -1, 0);
    this.spots.noteStaff = [100.2, y + 0.76, 10.4];
    this.spots.med2 = [104.9, y + 0.91, 15.55];
    // corridor B: collapsed end
    this.rubble(122.6, y, 18.5, 2.6, 2.9, 2.6, 34);
    this.crate(107, y, 17.45, 0.85);
    this.crate(107.9, y, 17.4, 0.7);
    this.solid('metal', 0x5a6360, 95.6, y, 19.7, 1.6, 0.8, 0.5);
    // control room: window wall, consoles, monitors
    this.solid('paint', 0xcfd6d4, 92.5, y, 30, 0.4, 1, 4);
    this.box('metal', 0x2a3436, 92.5, y + 2.9, 30, 0.4, 0.7, 4);
    this.world.box(92.4, y + 1, 28, 92.6, y + 2.6, 32, { see: true, oneway: true });
    this.face(this.glass, 92.52, y + 1.8, 30, 1, 0, 4, 1.65);
    this.face(this.mirror, 92.48, y + 1.8, 30, -1, 0, 4, 1.65);
    for (const z of [28, 29.33, 30.66, 32]) this.box('metal', 0x2a3436, 92.5, y + 1.8, z, 0.12, 1.6, 0.07);
    this.solid('metal', 0x39474a, 97, y, 26.7, 5, 0.85, 1);
    this.solid('metal', 0x39474a, 104.9, y, 29, 1.2, 0.85, 1.6);
    for (let k = 0; k < 4; k++) {
      const x = 95.2 + k * 1.2;
      this.box('dark', 0x0c0f10, x, y + 1.3, 26.55, 1.05, 0.72, 0.12, 0, -0.08);
      this.face(this.screens, x, y + 1.3, 26.64, 0, 1, 0.95, 0.62);
      this.box('matte', 0x202729, x, y + 0.88, 27, 0.6, 0.03, 0.2);
    }
    for (let k = 0; k < 6; k++) {
      this.box('dark', 0x0c0f10, 94.6 + (k % 3) * 1.6, y + 2.05 + Math.floor(k / 3) * 0.75, 26.1, 1.5, 0.7, 0.1);
      if (k !== 4) this.face(this.screens, 94.6 + (k % 3) * 1.6, y + 2.05 + Math.floor(k / 3) * 0.75, 26.17, 0, 1, 1.4, 0.6);
    }
    for (const [x, z, a] of [[96.4, 28, 0.4], [98.6, 28.2, -0.7]]) {
      this.box('matte', 0x17191a, x, y + 0.5, z, 0.5, 0.08, 0.5, a);
      this.box('matte', 0x17191a, x + Math.sin(a) * 0.25, y + 0.85, z + Math.cos(a) * 0.25, 0.48, 0.6, 0.07, a);
      this.pipe('metal', 0x555c5b, [x, y, z], [x, y + 0.5, z], 0.04);
      this.world.box(x - 0.25, y, z - 0.25, x + 0.25, y + 0.9, z + 0.25);
    }
    this.solid('metal', 0x46524f, 101.6, y, 35.6, 3, 2, 0.7);
    for (let k = 0; k < 14; k++) this.box('matte', [0x1f6d57, 0x8b1b18, 0x957a1c][k % 3], 100.4 + (k % 7) * 0.4, y + 1.3 + Math.floor(k / 7) * 0.3, 35.23, 0.05, 0.05, 0.03);
    this.box('matte', 0x4b3f2e, 95.6, y + 1.55, 35.96, 1, 0.7, 0.05);
    this.hide(105.6, y, 33.6, -1, 0);
    this.spots.console = [97, y + 0.95, 27.05];
    this.spots.keyStorage = [95.6, y + 1.5, 35.9];
    this.spots.glass = [90.9, y, 30];
    // storage: shelving maze
    for (const x of [111, 114.2, 117.4, 120.6]) {
      for (const [z0, z1] of x === 114.2 || x === 120.6 ? [[23.5, 34.5]] : [[23.5, 27.8], [29.8, 36.9]]) {
        const cz = (z0 + z1) / 2, L = z1 - z0;
        this.world.box(x - 0.4, y, z0, x + 0.4, y + 2.7, z1);
        for (const h of [0.1, 0.95, 1.8, 2.6]) this.box('metal', 0x4d5a5a, x, y + h, cz, 0.8, 0.05, L);
        for (let z = z0; z <= z1 + 0.01; z += L / 3) for (const s of [-0.37, 0.37]) this.box('metal', 0x39474a, x + s, y + 1.35, z, 0.05, 2.7, 0.05);
        for (const h of [0.13, 0.98, 1.83]) for (let z = z0 + 0.4; z < z1 - 0.3; z += 0.62) {
          if (this.r() < 0.25) continue;
          const s = 0.35 + this.r() * 0.25;
          this.box('matte', [0x4f4028, 0x3b3728, 0x28322f, 0x3a261a][Math.floor(this.r() * 4)], x + (this.r() - 0.5) * 0.15, y + h + s / 2, z, s * 1.15, s, s, (this.r() - 0.5) * 0.5);
        }
      }
    }
    this.crate(122.8, y, 22.2, 1.1); this.crate(121.6, y, 21.8, 0.8); this.crate(109, y, 26, 1); this.crate(109, y, 27.1, 0.8);
    this.solid('metal', 0x5b4a2a, 122.9, y, 36.4, 1.4, 0.9, 0.8);
    this.spots.fuse = [122.9, y + 0.96, 36.3];
    this.spots.noteStorage = [109, y + 1.02, 26];
    this.spots.fallBox = [118.6, y, 28.8];
    this.hide(123.6, y, 26, -1, 0);
    this.hide(108.4, y, 34, 1, 0);
    // vent mouth
    for (const [x, s] of [[105.95, -1], [108.05, 1]]) this.box('metal', 0x59615f, x, y + 1.2, 30.5, 0.06, 0.12, 1.3 * Math.abs(s));
    // first aid room
    this.solid('matte', 0xa9aea6, 72.8, 0, 39.4, 0.9, 0.6, 2);
    this.solid('metal', 0xa9b0ab, 67.4, 0, 37.4, 2.2, 1.9, 0.6);
    this.box('matte', 0x8e1518, 67.4, 1.5, 37.71, 0.4, 0.12, 0.02);
    this.box('matte', 0x8e1518, 67.4, 1.5, 37.71, 0.12, 0.4, 0.02);
    this.solid('metal', 0x6d7673, 66.5, 0, 41, 0.8, 0.85, 1.4);
    this.spots.med3 = [66.5, 0.86, 41];
    this.spots.noteAid = [72.7, 0.62, 39.8];
    this.hide(73.5, 0, 43, -1, 0);
    // power room
    const p = -1;
    for (const x of [24, 28.2, 32.4]) {
      this.solid('metal', 0x4e5b52, x, p, 73.2, 2, 2.3, 1.6);
      for (let k = 0; k < 7; k++) this.box('metal', 0x39443d, x - 0.84 + k * 0.28, p + 1.1, 72.35, 0.07, 1.7, 0.14);
      for (const k of [-0.5, 0, 0.5]) this.pipe('matte', 0x6b4a34, [x + k, p + 2.3, 73.2], [x + k, p + 2.8, 73.2], 0.08);
      for (const k of [-0.5, 0, 0.5]) this.pipe('dark', 0x0d0d0d, [x + k, p + 2.75, 73.2], [x + k, 3, 73.2], 0.03);
      this.box('matte', 0x957a1c, x, p + 1.9, 74.02, 0.4, 0.35, 0.02);
    }
    for (let k = 0; k < 8; k++) {
      const x = 22.6 + k * 1.3;
      this.solid('metal', k === 3 ? 0x6a3b2a : 0x5d6966, x, p, 67.45, 1.2, 2.2, 0.8);
      for (let j = 0; j < 3; j++) this.box('matte', [0x1f6d57, 0x8b1b18, 0x957a1c][(k + j) % 3], x - 0.3 + j * 0.2, p + 1.8, 67.87, 0.06, 0.06, 0.03);
      this.box('dark', 0x090b0c, x, p + 1.4, 67.86, 0.7, 0.3, 0.02);
    }
    this.solid('metal', 0x59615f, 30.6, p + 0.9, 77.8, 0.9, 1.1, 0.35);
    this.solid('metal', 0x7a2420, 27.4, p + 0.8, 77.8, 0.8, 1.3, 0.35);
    for (let k = 0; k < 5; k++) this.pipe('dark', 0x121314, [22 + k * 3.4, 2.8, 67], [22 + k * 3.4, 2.8, 78], 0.07);
    this.pipe('dark', 0x111111, [30.6, p + 2, 77.85], [30.6, 3, 77.85], 0.05);
    this.pipe('dark', 0x111111, [27.4, p + 2.1, 77.85], [27.4, 3, 77.85], 0.05);
    this.spots.fusebox = [30.6, p + 1.45, 77.55];
    this.spots.lever = [27.4, p + 1.35, 77.55];
    this.hide(20.4, p, 75, 1, 0);
    this.hide(36.6, p, 74.2, -1, 0);
    // service corridor
    for (const [z, h] of [[69.25, 1.5], [69.25, 1.75], [71.75, 1.65]]) this.pipe('metal', h > 1.7 ? 0x6b2a22 : 0x4a5a58, [38, h, z], [60, h, z], 0.09);
    this.hide(54.5, p, 71.6, 0, -1);
    this.crate(42, p, 71.4, 0.9);
    this.crate(59.3, p, 69.6, 0.8);
    // pump room
    for (const z of [75, 78]) {
      this.solid('metal', 0x3d6562, 48.7, p, z, 1.5, 1.1, 1.6);
      this.pipe('metal', 0x3d6562, [48.7, p + 1, z], [48.7, 2, z], 0.16);
    }
    this.hide(49.6, p, 80.8, -1, 0);
    this.solid('metal', 0x5a6360, 45.5, p, 81.5, 0.9, 0.9, 0.8);
    this.spots.med4 = [45.5, p + 0.92, 81.5];
    this.spots.notePump = [48.6, p + 1.12, 78];
  }

  private tunnels() {
    const p = -1;
    const rib = (x: number) => {
      for (const z of [52.12, 59.88]) this.solid('concrete', 0xc2c2c2, x, p, z, 0.4, 4.6, 0.24);
      this.box('concrete', 0xc2c2c2, x, p + 4.45, 56, 0.4, 0.3, 8);
      for (const s of [-1, 1]) this.box('concrete', 0xb4b4b4, x, p + 4.05, 56 + s * 3.4, 0.4, 0.3, 1.5, 0, s * 0.7);
    };
    for (let x = 6; x < 32; x += 4) if (x !== 10) rib(x);
    for (const x of [108, 112, 124, 128, 132]) rib(x);
    for (const [a, b] of [[4, 34], [104, 136]]) {
      for (const [h, col] of [[0.4, 0x1a1b1c], [0.6, 0x1a1b1c], [0.8, 0x401512], [1.9, 0x3e4a49]]) {
        const z = 59.7;
        if (a === 4) {
          this.pipe('dark', col, [4, h, z], [9, h, z], 0.05);
          this.pipe('dark', col, [13, h, z], [32, h, z], 0.05);
        } else {
          this.pipe('dark', col, [106, h, z], [114, h, z], 0.05);
          this.pipe('dark', col, [118, h, z], [b, h, z], 0.05);
        }
      }
      this.pipe('metal', 0x46504f, [a, 3.1, 52.8], [b, 3.1, 52.8], 0.14);
    }
    // sealed flood gate at the western end
    this.solid('metal', 0x5a4a3a, 4.3, p, 56, 0.5, 4.6, 8);
    for (let k = 0; k < 5; k++) this.box('metal', 0x4a3c30, 4.6, p + 0.5 + k * 0.9, 56, 0.16, 0.22, 8);
    this.rubble(134.6, p, 56, 2.8, 8, 3.4, 60);
    this.rubble(116, p, 71.6, 4, 2.8, 2.8, 40);
    // abandoned maintenance trolley and tools
    this.solid('metal', 0x7a6420, 25, p + 0.2, 54, 2.2, 0.5, 1.4);
    for (const x of [24.3, 25.7]) for (const z of [53.3, 54.7]) this.pipe('metal', 0x3a3634, [x, p + 0.28, z - 0.05], [x, p + 0.28, z + 0.05], 0.18);
    this.crate(25.3, p + 0.7, 54, 0.6);
    this.hide(30, p, 52.42, 0, 1);
    this.hide(106.8, p, 52.42, 0, 1);
    this.hide(9.42, p, 66, 1, 0);
    // the switchman's nest: lamps, helmets and vests in the dead end
    for (let k = 0; k < 7; k++) {
      const x = 114.5 + this.r() * 3, z = 66 + this.r() * 3.6;
      this.pipe('matte', [0x8f7414, 0x9a4a16, 0x8a8f8c][k % 3], [x, p, z], [x, p + 0.14, z], 0.14);
      if (k % 2) this.box('matte', 0x8a3c10, x + 0.3, p + 0.02, z + 0.2, 0.5, 0.03, 0.4, this.r() * 6);
    }
    this.spots.noteNest = [115.6, p + 0.02, 65.4];
    this.spots.med5 = [117.4, p + 0.02, 62];
    this.spots.start = [8, p, 56];
    this.spots.finalSpawn = [131, p, 56];
    this.spots.far = [98.5, p, 54];
  }

  /** Openings between rooms and corridors. dir = +1 / -1: which way (z) the room lies. */
  private windows() {
    const make = (x0: number, z0: number, y: number, dir: number, zone: ZoneName, ceil: number) => {
      const w = 2, cx = x0 + w / 2, cz = z0 + 0.5, h = Math.min(2.25, ceil);
      this.world.carve(x0, z0, x0 + w, z0 + 1, y, h, zone);
      this.solid('concrete', 0xb9c2bd, cx, y, cz, w, 1.05, 1);
      this.box('metal', 0x2a3436, cx, y + 1.07, cz, w, 0.05, 1.08);
      this.world.box(x0, y + 1.05, cz - 0.05, x0 + w, y + h, cz + 0.05, { see: true, oneway: true });
      const py = y + (1.08 + h) / 2, ph = h - 1.08;
      this.face(this.glass, cx, py, cz + dir * 0.02, 0, dir, w, ph);
      this.face(this.mirror, cx, py, cz - dir * 0.02, 0, -dir, w, ph);
      for (const k of [-0.97, 0, 0.97]) this.box('metal', 0x2a3436, cx + k, py, cz, 0.06, ph, 0.12);
      this.box('metal', 0x2a3436, cx, y + h - 0.04, cz, w, 0.08, 0.14);
    };
    make(97, 16, 5, -1, 'staff', 3);
    make(40, 20, 5, -1, 'toilet', 2.9);
    make(116, 20, 5, 1, 'storage', 3);
    make(28, 24, 5, 1, 'closet', 2.8);
    make(72, 45, 0, -1, 'aid', 2.9);
    make(48, 72, -1, 1, 'pump', 2.9);
  }

  /** What is left of the last passengers. Built from a few limbs, stained toward the neck. */
  private body(x: number, y: number, z: number, dz: number, woman: boolean, cloth: number, legs: number, tilt: number) {
    const root = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, dz > 0 ? 0 : Math.PI, tilt)), new THREE.Vector3(1, 1, 1));
    const buf = this.store.get('cloth', x, z);
    const sd = this.r() * 50;
    const wet = lin(0x2e0304), dry = lin(0x190303);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    const part = (g: THREE.BufferGeometry, m: THREE.Matrix4, hex: number, soak = 1) => {
      const base = lin(hex), M = root.clone().multiply(m), s = buf.p.length / 3;
      nm.getNormalMatrix(M);
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k).applyMatrix4(m);
        // blood runs from the collar down the chest in uneven streaks
        const run = 0.5 + 0.5 * Math.sin(v.x * 46 + sd) * Math.sin(v.x * 19 + sd * 2);
        const f = Math.max(0, Math.min(1, (1.25 - Math.hypot(v.x * 1.4, (0.62 - v.y) * (1.9 - run), (v.z + 0.02) * 0.8) * 1.75) * soak));
        const c = f > 0.6 ? wet : dry;
        v.applyMatrix4(root); buf.p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, k).applyMatrix3(nm).normalize(); buf.n.push(v.x, v.y, v.z);
        buf.u.push(u.getX(k) * 0.4 + sd, u.getY(k) * 0.4);
        buf.c.push(base[0] + (c[0] - base[0]) * f, base[1] + (c[1] - base[1]) * f, base[2] + (c[2] - base[2]) * f);
      }
      for (let k = 0; k < g.index!.count; k++) buf.i.push(s + g.index!.getX(k));
    };
    const at = (px: number, py: number, pz: number, sx = 1, sy = 1, sz = 1, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
    const ball = new THREE.SphereGeometry(1, 14, 10);
    const limb = (a: V3, b: V3, r0: number, r1: number, hex: number, soak = 1) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
      const m = new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, 1, 1));
      part(new THREE.CylinderGeometry(r1, r0, d.length(), 11, 5), m, hex, soak);
      part(ball, at(b[0], b[1], b[2], r1, r1, r1), hex, soak);
      part(ball, at(a[0], a[1], a[2], r0, r0, r0), hex, soak);
    };
    const skin = 0x6f665c, w = woman ? 0.88 : 1;
    // torso
    part(ball, at(0, 0.1, -0.02, 0.165 * w, 0.13, 0.13), cloth);
    part(new THREE.CylinderGeometry(0.175 * w, 0.145 * w, 0.42, 16, 8), at(0, 0.31, -0.05, 1, 1, 0.68, -0.1), cloth);
    part(ball, at(0, 0.51, -0.075, 0.185 * w, 0.075, 0.105), cloth);
    // neck stump
    part(new THREE.CylinderGeometry(0.05, 0.062, 0.1, 12, 2), at(0, 0.6, -0.07, 1, 1, 1, 0.12), 0x5a1512, 1.6);
    part(ball, at(0, 0.647, -0.064, 0.046, 0.014, 0.046), 0x6a0709, 2);
    part(ball, at(0.004, 0.658, -0.07, 0.015, 0.012, 0.015), 0x9a8f7c, 0);
    // legs and shoes
    for (const q of [-1, 1]) {
      const kx = q * (woman ? 0.075 : 0.12);
      limb([q * 0.08, 0.075, 0.02], [kx, 0.07, 0.42], 0.083 * w, 0.064 * w, legs, 0.7);
      limb([kx, 0.07, 0.42], [kx + q * 0.012, -0.36, 0.45 + q * 0.03], 0.06 * w, 0.042, legs, 0.35);
      part(ball, at(kx + q * 0.012, -0.415, 0.51 + q * 0.03, 0.045, 0.038, 0.115), 0x0c0c0d, 0);
      const s: V3 = [q * 0.19 * w, 0.5, -0.07], e: V3 = [q * 0.245 * w, 0.23, -0.01], h: V3 = [q * (0.1 + this.r() * 0.05), 0.135, 0.2 + this.r() * 0.05];
      limb(s, e, 0.058 * w, 0.047 * w, cloth);
      limb(e, h, 0.047 * w, 0.034, cloth, 0.6);
      part(ball, at(h[0] - q * 0.012, h[1] - 0.005, h[2] + 0.05, 0.034, 0.024, 0.058), skin, 0.8);
    }
    if (woman) {
      // manteau over the lap, and a scarf that slid down to the shoulders
      part(new THREE.CylinderGeometry(0.17, 0.215, 0.44, 16, 5), at(0, 0.075, 0.22, 1, 1, 0.5, 1.53), cloth, 0.7);
      part(new THREE.CylinderGeometry(0.2, 0.225, 0.3, 16, 4), at(0, -0.07, 0.42, 1, 1, 0.32, 0.05), cloth, 0.3);
      part(new THREE.TorusGeometry(0.105, 0.036, 8, 18), at(0, 0.555, -0.06, 1.15, 1, 1, Math.PI / 2 - 0.15), 0x2a1f2b, 1.1);
      part(ball, at(0.05, 0.41, 0.055, 0.05, 0.15, 0.022), 0x2a1f2b, 1.1);
    } else {
      part(new THREE.TorusGeometry(0.075, 0.024, 7, 16), at(0, 0.565, -0.062, 1.1, 1, 1, Math.PI / 2 - 0.2), 0x8a877c, 1.4);
      part(new THREE.CylinderGeometry(0.012, 0.028, 0.26, 6, 4), at(0, 0.41, 0.072, 1, 1, 0.5, -0.1), 0x201416, 1.2);
    }
  }
  private stain(x: number, y: number, z: number, s: number, nx = 0, nz = 0) {
    const q = Math.floor(this.r() * 4), uv = { u0: (q % 2) / 2, u1: (q % 2) / 2 + 0.5, v0: q > 1 ? 0.5 : 0, v1: q > 1 ? 1 : 0.5 };
    if (nx || nz) { this.face(this.blood, x, y, z, nx, nz, s, s, uv); return; }
    const a = this.r() * 6.28, c = Math.cos(a) * s / 2, d = Math.sin(a) * s / 2;
    this.blood.quad([x - c + d, y, z - d - c], [x + c + d, y, z + d - c], [x + c - d, y, z + d + c], [x - c - d, y, z - d + c], [0, 1, 0], [uv.u0, uv.v0, uv.u1, uv.v0, uv.u1, uv.v1, uv.u0, uv.v1], Array(12).fill(1));
  }
  private remains() {
    const man = [0x12171b, 0x1b1814, 0x141a14], lady = [0x101017, 0x1c1218, 0x121b1d];
    const seat = (x: number, y: number, z: number, dz: number, woman: boolean, wall: number | null, i: number, block = true) => {
      this.body(x, y, z - dz * 0.04, dz, woman, (woman ? lady : man)[i % 3], woman ? 0x111116 : [0x15171c, 0x23211d, 0x14181d][i % 3], (this.r() - 0.5) * 0.24);
      this.stain(x + 0.05, y > 4 ? 5.012 : 0.022, z + dz * 0.62, 1.25);
      this.stain(x - 0.3, y > 4 ? 5.014 : 0.024, z + dz * 0.95, 0.6);
      if (wall !== null) this.stain(x + 0.04, y + 0.95, wall + dz * 0.016, 0.9, 0, dz);
      if (block) this.world.box(x - 0.2, y - 0.47, z + dz * 0.42 - 0.2, x + 0.2, y + 0.1, z + dz * 0.42 + 0.2);
    };
    seat(43.4, 0.475, 46.5, 1, false, 46, 0); seat(44.6, 0.475, 46.5, 1, true, 46, 0);
    seat(78, 0.475, 46.5, 1, true, 46, 1); seat(94.6, 0.475, 46.5, 1, false, 46, 2);
    seat(46.5, 0.475, 65.5, -1, true, 66, 2); seat(89.4, 0.475, 65.5, -1, false, 66, 1);
    seat(58.6, 5.48, 17.42, 1, false, null, 1); seat(82.4, 5.48, 17.42, 1, true, null, 1); seat(73.4, 5.48, 16.98, -1, false, null, 2);
    const N = 56.9, S = 59.3;
    seat(54.4, 0.46, N, 1, false, null, 0, false); seat(61.2, 0.46, S, -1, true, null, 1, false);
    seat(71.6, 0.46, S, -1, false, null, 2, false); seat(76.2, 0.46, N, 1, true, null, 0, false); seat(77.6, 0.46, N, 1, false, null, 1, false);
    seat(87.4, 0.46, N, 1, true, null, 2, false); seat(92.9, 0.46, S, -1, false, null, 0, false);
  }

  /** soft-drink cans, puff bags and the last newspaper */
  private trash() {
    const L = this.litter, r = this.r;
    const areas: [number, number, number, number, number, number][] = [[38, 100, 46.9, 51, 0, 5], [38, 100, 61, 65, 0, 4], [50, 90, 15.5, 35, 5, 6], [23, 46, 21.5, 23.6, 5, 2], [94, 119, 17.4, 19.6, 5, 2], [52, 95, 57.5, 58.7, 0.012, 3], [97, 105, 8, 15, 5, 1]];
    const bag: number[] = [];
    areas.forEach((a, i) => { for (let k = 0; k < a[5]; k++) bag.push(i); });
    const spot = () => { const a = areas[bag[Math.floor(r() * bag.length)]]; return [a[0] + r() * (a[1] - a[0]), a[4], a[2] + r() * (a[3] - a[2])]; };
    // atlas: newspaper (0..0.5, 0.3..1), bag (0.5..0.8, 0.5..1), can label (0.5..1, 0.3..0.5), can lid (0.82..1, 0.6..0.8)
    const mapUv = (g: THREE.BufferGeometry, u0: number, v0: number, u1: number, v1: number) => { const u = g.getAttribute('uv'); for (let k = 0; k < u.count; k++) u.setXY(k, u0 + u.getX(k) * (u1 - u0), v0 + u.getY(k) * (v1 - v0)); return g; };
    const M = (x: number, y: number, z: number, rx: number, ry: number, rz: number, sy = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, sy, 1));
    for (let i = 0; i < 46; i++) {
      const [x, y, z] = spot();
      const crush = r() < 0.35, h = crush ? 0.075 : 0.122, up = r() < 0.25;
      const m = up ? M(x, y + h / 2, z, 0, r() * 6, 0) : M(x, y + 0.034, z, Math.PI / 2, r() * 6, r() * 6);
      const c = new THREE.CylinderGeometry(0.033, 0.033, h, 14, 4, true), p = c.getAttribute('position');
      if (crush) for (let k = 0; k < p.count; k++) { const q = 1 - 0.32 * Math.abs(Math.sin(p.getY(k) * 90 + i)); p.setX(k, p.getX(k) * q); }
      c.computeVertexNormals();
      L.add(mapUv(c, 0.5, 0.3, 1, 0.5), m, [1, 1, 1]);
      for (const s of [-1, 1]) { const d = new THREE.CircleGeometry(0.032, 12); d.rotateX(-s * Math.PI / 2); d.translate(0, (s * h) / 2, 0); L.add(mapUv(d, 0.82, 0.6, 1, 0.8), m, [1, 1, 1]); }
    }
    for (let i = 0; i < 24; i++) {
      const [x, y, z] = spot();
      const g = new THREE.PlaneGeometry(0.2, 0.29, 8, 10), p = g.getAttribute('position');
      for (let k = 0; k < p.count; k++) { const u = p.getX(k) / 0.1, v = p.getY(k) / 0.145; p.setZ(k, 0.008 + 0.042 * (1 - u * u) * (1 - v ** 4) * (0.75 + 0.35 * Math.sin(u * 7 + v * 5 + i))); p.setX(k, p.getX(k) * (1 + 0.06 * Math.sin(v * 9 + i))); }
      g.rotateX(-Math.PI / 2); g.computeVertexNormals();
      L.add(mapUv(g, 0.5, 0.5, 0.8, 1), M(x, y + 0.004, z, 0, r() * 6.28, 0), [1, 1, 1]);
    }
    const lay = (x: number, y: number, z: number, a: number) => {
      const g = new THREE.PlaneGeometry(0.44, 0.62, 6, 6), p = g.getAttribute('position');
      for (let k = 0; k < p.count; k++) p.setZ(k, 0.012 + 0.014 * Math.abs(Math.sin(p.getX(k) * 9 + a)) * Math.abs(Math.cos(p.getY(k) * 6 + a)));
      g.rotateX(-Math.PI / 2); g.computeVertexNormals();
      L.add(mapUv(g, 0, 0.3, 0.5, 1), M(x, y, z, 0, a, 0), [1, 1, 1]);
      this.papers.push([x, y, z]);
    };
    lay(63.2, 0, 47.6, 0.35); lay(77.2, 0, 48.1, -0.5); lay(91, 0, 47.7, 0.2); lay(46.8, 0, 64.2, 2.8); lay(70.5, 0, 62.6, 3.4);
    lay(56.4, 5, 32.4, 0.3); lay(66.6, 5, 24.6, -0.4); lay(81.2, 5, 19, 0.5); lay(41.6, 5, 22.9, 1.4); lay(104.5, 5, 18.3, 1.8); lay(60.4, 0.01, 58, 1.5); lay(89, 0.01, 58.2, 1.2);
  }

  private emergency() {
    const rails: [number, number, number, number, number][] = [[121.85, -1, 48, 2.5, 41], [123.15, 2.5, 41, 6, 48], [127.85, 6, 48, 9.5, 41]];
    for (const [x, a, z0, b, z1] of rails) this.pipe('metal', 0x8b1f1b, [x, a + 0.95, z0], [x, b + 0.95, z1], 0.035);
    for (const [x, y, z] of [[120.4, 2.5, 39.5], [127.5, 6, 49.5], [126.4, 9.5, 36]]) this.box('matte', 0x6a6a60, x, y + 0.06, z, 0.7, 0.12, 0.5, 0.5);
    this.spots.exit = [127, 10.6, 29.6];
    this.spots.stairBase = [121, -1, 50];
  }

  private lighting() {
    const L = this.lamp.bind(this);
    // platform 1 (z 49..) mostly half alive, platform 2 nearly dead
    [38, 46, 54, 62, 70, 78, 86, 94, 100].forEach((x, i) => {
      L('tube', x, 4.98, 47.9, (['flick', 'on', 'dead', 'on', 'dying', 'dead', 'on', 'flick', 'dead'] as const)[i]);
      L('tube', x, 4.98, 64.1, (['dead', 'dying', 'dead', 'dead', 'flick', 'dead', 'dead', 'on', 'dead'] as const)[i], i === 2 || i === 5);
    });
    for (const x of [44, 58, 74, 90]) { L('red', x, 4.3, 51.4, 'on', true); L('red', x + 4, 4.3, 60.6, 'on', true); }
    L('tube', 54.5, 6.3, 40, 'flick', false, 'z'); L('tube', 85.5, 6.3, 40, 'dead', false, 'z');
    // hall
    let i = 0;
    for (const z of [17, 23, 29, 34]) for (const x of [51, 58, 66, 74, 82, 89]) {
      const m = (['on', 'dead', 'flick', 'dead', 'dying', 'on', 'dead', 'on', 'dead', 'dead', 'flick', 'dead'] as const)[i % 12];
      L('tube', x, 10.18, z, m === 'dead' && i % 3 === 0 ? 'on' : m, m === 'dead' && i % 3 === 0);
      i++;
    }
    for (const [x, z] of [[60.5, 14.3], [79.5, 14.3]]) L('red', x, 8.7, z, 'on');
    L('red', 91.6, 8.6, 34, 'flick');
    // corridor A
    [45, 39.5, 34, 28.5, 23].forEach((x, k) => L('tube', x, 7.98, 22.5, (['on', 'flick', 'on', 'dying', 'on'] as const)[k]));
    L('tube', 19.5, 7.98, 27, 'dying', false, 'z'); L('tube', 19.5, 7.98, 34, 'dead', false, 'z');
    L('red', 19.5, 7.9, 36.6, 'on');
    L('red', 20.8, 1.2, 46, 'on', true);
    L('tube', 33, 7.88, 15.5, 'flick'); L('tube', 39, 7.88, 15.5, 'dying');
    L('cage', 27.5, 7.7, 28.5, 'dying');
    // corridor B wing
    [95, 101, 107, 113, 119].forEach((x, k) => L('tube', x, 7.98, 18.5, (['flick', 'dead', 'on', 'dying', 'flick'] as const)[k]));
    L('cage', 101, 7.95, 11.5, 'on');
    L('tube', 97, 8.18, 30.5, 'dying'); L('tube', 102.5, 8.18, 30.5, 'on', true);
    L('red', 99, 8.1, 35.6, 'on');
    L('cage', 112.6, 8.9, 25, 'flick'); L('cage', 119, 8.9, 32.5, 'dying'); L('cage', 115.8, 8.9, 35.6, 'on', true);
    L('red', 113, 8.8, 21.4, 'on');
    L('tube', 70, 2.88, 41, 'flick');
    // underground
    for (const x of [8, 16, 24, 30]) L('cage', x, 3.2, 53, x === 16 ? 'on' : 'dying', x === 24);
    for (const x of [12, 22]) L('red', x, 2.8, 59.6, 'on', x === 22);
    L('cage', 11, 2.7, 66, 'flick'); L('red', 16, 1.8, 70.5, 'on');
    L('cage', 24, 2.95, 70.4, 'dying'); L('cage', 33, 2.95, 70.4, 'on', true); L('red', 29, 2.9, 77.4, 'on'); L('cage', 24, 2.95, 76, 'on', true);
    for (const x of [40.5, 47, 55.5]) L('cage', x, 1.85, 70.5, x === 47 ? 'on' : 'flick');
    L('cage', 47.5, 1.95, 77.5, 'dying');
    L('red', 104.6, 3.4, 52.6, 'on'); L('red', 109, 3.4, 59.6, 'on', true); L('red', 113, 3.2, 52.6, 'on', true); L('red', 126, 3.2, 52.6, 'on', true); L('red', 120.9, 2.2, 52.5, 'on');
    L('cage', 116, 2.5, 66, 'flick');
    for (const [x, y, z] of [[121, 1.75, 49.5], [122.5, 5.25, 40], [125.5, 8.75, 49], [127, 12.25, 38], [127, 12.25, 32]]) L('red', x, y, z, 'on');
    L('cage', 127, 12.2, 27.5, 'on');
  }

  private signage() {
    const st: SignSpec = { fa: 'تجریش', en: 'Tajrish', kind: 'station' };
    for (const x of [40, 48.6, 77.5, 91]) this.sign(st, x, 2.7, 46.06, 0, 1, 3.4);
    for (const x of [49, 63.5, 80, 98]) this.sign(st, x, 2.7, 65.94, 0, -1, 3.4);
    // up from the platforms
    this.sign({ fa: 'سالن اصلی', en: 'Main Hall', arrow: 'u', code: '1' }, 54.5, 3.75, 46.06, 0, 1, 3);
    this.sign({ fa: 'سالن اصلی', en: 'Main Hall', arrow: 'u', code: '1' }, 85.5, 3.75, 46.06, 0, 1, 3);
    this.hang({ fa: 'سالن اصلی', en: 'Main Hall', arrow: 'l', code: '1' }, { fa: 'تونل خروج', en: 'Exit Tunnel', arrow: 'u', code: '5' }, 60, 3.3, 49, 1, 0, 2.6, 5);
    this.hang({ fa: 'سکوی ۲ — اتاق برق', en: 'Platform 2 — Power Room', arrow: 'l', code: '4' }, null, 48.5, 3.3, 49, 1, 0, 2.8, 5);
    this.sign({ fa: 'کمک‌های اولیه', en: 'First Aid', kind: 'room' }, 70, 2.65, 46.06, 0, 1, 1.8);
    this.sign({ fa: 'راهروی تأسیسات — اتاق برق', en: 'Service Corridor — Power Room', code: '4' }, 58, 2.75, 65.94, 0, -1, 3);
    this.hang({ fa: 'اتاق برق', en: 'Power Room', arrow: 'r', code: '4' }, { fa: 'تونل خروج', en: 'Exit Tunnel', arrow: 'u', code: '5' }, 64, 3.3, 62.5, -1, 0, 2.6, 5);
    // hall: the player arrives looking north (-z)
    this.hang({ fa: 'راهروی A — سرویس بهداشتی', en: 'Corridor A — Restrooms', arrow: 'l', code: '2' }, { fa: 'سکوی ۱', en: 'Platform 1', arrow: 'd', code: '1' }, 54.5, 8.3, 29, 0, 1, 3.4, 10.2);
    this.hang({ fa: 'راهروی B — انبار', en: 'Corridor B — Storage', arrow: 'r', code: '3' }, { fa: 'سکوی ۱', en: 'Platform 1', arrow: 'd', code: '1' }, 84.5, 8.3, 29, 0, 1, 3.4, 10.2);
    this.hang({ fa: 'اتاق کنترل', en: 'Control Room', arrow: 'r' }, null, 70, 8.3, 31.8, 0, 1, 2.6, 10.2);
    this.sign({ fa: 'اتاق کنترل', en: 'Control Room', kind: 'room' }, 91.94, 7.65, 34, -1, 0, 1.9);
    this.sign({ fa: 'راهروی A', en: 'Restrooms', arrow: 'u', code: '2' }, 48.06, 8.5, 22.5, 1, 0, 2.6);
    this.sign({ fa: 'راهروی B', en: 'Storage', arrow: 'u', code: '3' }, 91.94, 8.5, 18.5, -1, 0, 2.6);
    for (const x of [60.5, 79.5]) this.sign({ fa: 'خروج — بسته', en: 'Way out — Closed', kind: 'exit', arrow: 'u' }, x, 8.75, 14.06, 0, 1, 3);
    // corridor doors
    this.sign({ fa: 'سرویس بهداشتی', en: 'Restrooms', kind: 'room' }, 36, 7.62, 21.06, 0, 1, 1.9);
    this.sign({ fa: 'اتاق نظافت', en: 'Janitor', kind: 'room' }, 27, 7.62, 23.94, 0, -1, 1.7);
    this.sign({ fa: 'اتاق کارکنان', en: 'Staff Only', kind: 'room' }, 101, 7.62, 17.06, 0, 1, 1.8);
    this.sign({ fa: 'انبار', en: 'Storage', kind: 'room', code: '3' }, 113, 7.62, 19.94, 0, -1, 1.8);
    this.sign({ fa: 'تونل غربی', en: 'West Tunnel', arrow: 'd' }, 20, 7.62, 36.94, 0, -1, 1.7);
    // underground
    this.hang({ fa: 'اتاق برق', en: 'Power Room', arrow: 'u', code: '4' }, { fa: 'سکوی ۲', en: 'Platform 2', arrow: 'u', code: '1' }, 53, 1.55, 70.5, 1, 0, 1.6, 1.9);
    this.sign({ fa: 'اتاق برق', en: 'Danger — High Voltage', kind: 'warn', code: '4' }, 38.06, 1.62, 71, 1, 0, 1.8);
    this.sign({ fa: 'اتاق برق', en: 'Danger — High Voltage', kind: 'warn', code: '4' }, 18.94, 1.62, 71, -1, 0, 1.8);
    this.sign({ fa: 'اتاق پمپ', en: 'Pump Room', kind: 'room' }, 47, 1.62, 71.94, 0, -1, 1.7);
    this.sign({ fa: 'ورود ممنوع — برق‌دار', en: 'Live rail — do not touch', kind: 'warn' }, 42, -0.55, 51.94, 0, 1, 2.2);
    this.hang({ fa: 'تونل خروج', en: 'Exit Tunnel', arrow: 'u', code: '5' }, { fa: 'تجریش', en: 'Tajrish', kind: 'station' }, 104.4, 3.9, 56, -1, 0, 3.4, 4.9);
    this.sign({ fa: 'راه‌پله اضطراری', en: 'Emergency Stairs', kind: 'exit', arrow: 'u' }, 121, 1.75, 52.06, 0, 1, 2.6);
    this.hang({ fa: 'راه‌پله اضطراری', en: 'Emergency Stairs', kind: 'exit', arrow: 'l' }, null, 117.5, 2.7, 55, -1, 0, 2.4, 3.6);
    this.sign({ fa: 'خروج به خیابان', en: 'Street Level', kind: 'exit', arrow: 'u' }, 127, 12.05, 30.06, 0, 1, 1.6);
    // posters
    for (const [k, x, y, z, nx, nz, t] of [
      ['map', 66.8, 1.65, 46, 0, 1, 0], ['missing', 58.6, 1.6, 46, 0, 1, 0.03], ['safety', 74.8, 1.6, 46, 0, 1, 0], ['ad', 89.5, 1.65, 46, 0, 1, 0], ['missing', 97, 1.6, 46, 0, 1, -0.04],
      ['map', 70, 1.65, 66, 0, -1, 0], ['safety', 55, 1.6, 66, 0, -1, 0.02], ['ad', 84, 1.65, 66, 0, -1, 0], ['missing', 48, 6.7, 25.4, 1, 0, 0.02], ['map', 48, 6.75, 20, 1, 0, 0],
      ['ad', 66, 6.75, 14, 0, 1, 0], ['missing', 70.6, 6.6, 14, 0, 1, -0.03], ['worker', 106, 6.6, 12.5, -1, 0, 0], ['worker', 93, 6.65, 33, 1, 0, 0.02], ['safety', 32, 6.6, 21, 0, 1, 0],
      ['missing', 41, 6.6, 24, 0, -1, 0.05], ['missing', 104, 6.6, 17, 0, 1, 0], ['worker', 98, 6.6, 20, 0, -1, -0.03], ['safety', 38, 0.55, 69.6, 1, 0, 0], ['missing', 52, 0.5, 72, 0, -1, 0],
    ] as [PosterKind, number, number, number, number, number, number][]) this.poster(k, x, y, z, nx, nz, t);
    this.scrawl('او می‌شنود', 78.6, 1.6, 46, 0, 1, 2.8);
    this.scrawl('ندو', 25, 6.6, 24, 0, -1, 2);
    this.scrawl('پشت سرت', 38, 6.7, 20, 0, -1, 2.4);
    this.scrawl('چراغ را خاموش کن', 124, 6.9, 30, -1, 0, 3.4);
    this.scrawl('سوزن‌بان بیدار است', 20, 1, 60, 0, -1, 4.2);
    this.scrawl('در کمد تکان نخور', 60, 0.5, 70.6, -1, 0, 2.4);
    this.scrawl('او از ما بود', 118, 0.7, 65, -1, 0, 3);
    this.scrawl('نور را می‌بیند', 18, 6.6, 29, 1, 0, 2.6);
    this.sign({ fa: 'تونل غربی — پله‌ها', en: 'West Tunnel — Stairs', kind: 'exit', arrow: 'u' }, 20.06, 1.62, 71, 1, 0, 1.9);
    const P = (x: number, z: number, y: number) => this.patrol.push({ x, z, y });
    P(8, 56, -1); P(28, 56, -1); P(11, 66, -1); P(16, 70.5, -1); P(22, 69, -1); P(34, 75, -1); P(44, 70.5, -1); P(56, 70, -1); P(47, 76, -1);
    P(40, 48, 0); P(56, 48.5, 0); P(74, 48.5, 0); P(92, 48.5, 0); P(44, 64, 0); P(70, 64, 0); P(90, 64, 0); P(100, 56, -1); P(107, 56, -1);
    P(52, 32, 5); P(70, 34, 5); P(88, 25, 5); P(72, 18, 5); P(56, 16, 5); P(44, 22.5, 5); P(33, 22.5, 5); P(20, 23, 5); P(19.5, 33, 5); P(36, 16, 5); P(27, 27.5, 5);
    P(97, 18.5, 5); P(110, 18.5, 5); P(102, 13, 5); P(99, 31, 5); P(112.6, 24, 5); P(115.8, 33, 5); P(119, 30, 5); P(122, 34, 5); P(70, 42, 0); P(19.5, 47, 0);
    P(116, 64, -1); P(128, 56, -1);
  }

  private flush() {
    for (const { mat, buf } of this.store.m.values()) {
      const geo = buf.geometry();
      bakeLamps(geo, this.lamps, this.world);
      const m = new THREE.Mesh(geo, this.mats[mat]);
      m.castShadow = m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
    this.store.m.clear();
  }
  surface(x: number, z: number, y: number): 'tile' | 'concrete' | 'metal' {
    if (z > 56.5 && z < 59.7 && x > 50 && x < 98 && y > -0.3) return 'metal';
    return ZONES[this.world.zoneAt(x, z)].surf;
  }
  zoneLabel(x: number, z: number, y: number) {
    if (z > 56.5 && z < 59.7 && x > 50 && x < 98 && y > -0.3) return 'قطار متروکه';
    const n = this.world.zoneAt(x, z);
    if (n === 'platform') return z < 56 ? 'سکوی ۱' : 'سکوی ۲';
    return ZONES[n].name;
  }
}
