import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Grid world: 1 m cells carry floor / ceiling heights. The mesher,     */
/* the collision solver, line-of-sight and navigation all read the      */
/* same data, so what you see is always what you can walk on.           */
/* ------------------------------------------------------------------ */

export const W = 140;
export const H = 86;
const NW = W * 2;
const NH = H * 2;

export interface Box {
  x0: number; y0: number; z0: number;
  x1: number; y1: number; z1: number;
  /** light passes through (glass, fences) */
  see: boolean;
  on: boolean;
  /** surface the creature may walk on */
  plat: boolean;
  door: number;
  /** mirrored from outside: the player looks out, the creature cannot look in */
  oneway?: boolean;
}
interface Ramp { x0: number; z0: number; x1: number; z1: number; axis: 'x' | 'z'; a: number; b: number }
export interface Node { x: number; z: number; h: number; door: number }

export type MatName =
  | 'concrete' | 'stone' | 'paint' | 'ceramic' | 'panel'
  | 'terrazzo' | 'concfloor' | 'tilefloor'
  | 'metal' | 'matte' | 'dark' | 'cloth';

interface Style { wall: MatName; ws: number; floor: MatName; fs: number; ceil: MatName; cs: number; tint: [number, number, number]; name: string; surf: 'tile' | 'concrete' | 'metal' }
const T = (a: number, b: number, c: number): [number, number, number] => [a, b, c];
export const ZONES = {
  platform: { wall: 'stone', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(1, 1, 1), name: 'سکوی تجریش', surf: 'tile' },
  track: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'panel', cs: 4.8, tint: T(0.8, 0.82, 0.84), name: 'ریل‌ها', surf: 'concrete' },
  hall: { wall: 'stone', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(1, 1, 0.98), name: 'سالن اصلی', surf: 'tile' },
  stairs: { wall: 'stone', ws: 3, floor: 'concrete', fs: 4, ceil: 'concrete', cs: 4, tint: T(1, 1, 1), name: 'راه‌پله سالن', surf: 'tile' },
  corrA: { wall: 'paint', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(1, 1, 1), name: 'راهروی A', surf: 'tile' },
  corrB: { wall: 'paint', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(1, 0.98, 0.95), name: 'راهروی B', surf: 'tile' },
  toilet: { wall: 'ceramic', ws: 1.5, floor: 'tilefloor', fs: 1.5, ceil: 'panel', cs: 4.8, tint: T(1, 1, 1), name: 'سرویس بهداشتی', surf: 'tile' },
  closet: { wall: 'paint', ws: 3, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.9, 0.9, 0.9), name: 'اتاق نظافت', surf: 'concrete' },
  control: { wall: 'paint', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(0.95, 1, 1), name: 'اتاق کنترل', surf: 'tile' },
  staff: { wall: 'paint', ws: 3, floor: 'terrazzo', fs: 4, ceil: 'panel', cs: 4.8, tint: T(1, 0.97, 0.92), name: 'اتاق کارکنان', surf: 'tile' },
  aid: { wall: 'ceramic', ws: 1.5, floor: 'tilefloor', fs: 1.5, ceil: 'panel', cs: 4.8, tint: T(1, 1, 1), name: 'کمک‌های اولیه', surf: 'tile' },
  storage: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(1, 0.98, 0.94), name: 'انبار مترو', surf: 'concrete' },
  service: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.9, 0.93, 0.93), name: 'راهروی تأسیسات', surf: 'concrete' },
  power: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.95, 0.95, 0.95), name: 'اتاق برق', surf: 'concrete' },
  pump: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.8, 0.88, 0.86), name: 'اتاق پمپ', surf: 'concrete' },
  tunnelW: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.7, 0.74, 0.76), name: 'تونل غربی', surf: 'concrete' },
  tunnelE: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.7, 0.7, 0.7), name: 'تونل خروج', surf: 'concrete' },
  vent: { wall: 'metal', ws: 2, floor: 'metal', fs: 2, ceil: 'metal', cs: 2, tint: T(0.4, 0.42, 0.42), name: 'کانال تهویه', surf: 'metal' },
  lift: { wall: 'metal', ws: 2, floor: 'metal', fs: 2, ceil: 'metal', cs: 2, tint: T(0.5, 0.52, 0.53), name: 'آسانسور', surf: 'metal' },
  emerg: { wall: 'concrete', ws: 4, floor: 'concrete', fs: 4, ceil: 'concrete', cs: 4, tint: T(0.95, 0.9, 0.88), name: 'راه‌پله اضطراری', surf: 'concrete' },
  exit: { wall: 'concrete', ws: 4, floor: 'concfloor', fs: 4, ceil: 'concrete', cs: 4, tint: T(1, 1, 1), name: 'خروج', surf: 'concrete' },
} satisfies Record<string, Style>;
export type ZoneName = keyof typeof ZONES;
const ZN = Object.keys(ZONES) as ZoneName[];

export class GeoBuf {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; i: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uv: number[], col: number[]) {
    const s = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    this.n.push(...n, ...n, ...n, ...n);
    this.u.push(...uv);
    this.c.push(...col);
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = d[0] - a[0], e2y = d[1] - a[1], e2z = d[2] - a[2];
    const dot = (e1y * e2z - e1z * e2y) * n[0] + (e1z * e2x - e1x * e2z) * n[1] + (e1x * e2y - e1y * e2x) * n[2];
    if (dot >= 0) this.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
    else this.i.push(s, s + 2, s + 1, s, s + 3, s + 2);
  }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, col: [number, number, number], uvScale = 1) {
    const s = this.p.length / 3;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m);
      this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize();
      this.n.push(v.x, v.y, v.z);
      this.u.push(uv ? uv.getX(k) * uvScale : 0, uv ? uv.getY(k) * uvScale : 0);
      this.c.push(col[0], col[1], col[2]);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(s + g.index.getX(k));
    else for (let k = 0; k < pos.count; k++) this.i.push(s + k);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

/** Static geometry bucketed by material and 28 m tile so it can be frustum culled. */
export class GeoStore {
  m = new Map<string, { mat: MatName; buf: GeoBuf }>();
  get(mat: MatName, x: number, z: number) {
    const k = `${mat}|${Math.floor(x / 28)}|${Math.floor(z / 28)}`;
    let e = this.m.get(k);
    if (!e) this.m.set(k, (e = { mat, buf: new GeoBuf() }));
    return e.buf;
  }
}

const hash = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export class World {
  open = new Uint8Array(W * H);
  fl = new Float32Array(W * H);
  ch = new Float32Array(W * H);
  rampOf = new Int16Array(W * H).fill(-1);
  zone = new Uint8Array(W * H);
  ramps: Ramp[] = [];
  boxes: Box[] = [];
  private bk: Box[][] = Array.from({ length: (W / 2) * (H / 2) }, () => []);

  walk = new Uint8Array(NW * NH);
  nh = new Float32Array(NW * NH);
  ncost = new Float32Array(NW * NH);
  ndoor = new Int16Array(NW * NH).fill(-1);
  private g = new Float32Array(NW * NH);
  private from = new Int32Array(NW * NH);
  private stamp = new Uint32Array(NW * NH);
  private closed = new Uint32Array(NW * NH);
  private tick = 0;

  carve(x0: number, z0: number, x1: number, z1: number, floor: number, ceil: number, zone: ZoneName) {
    for (let z = z0; z < z1; z++)
      for (let x = x0; x < x1; x++) {
        const i = z * W + x;
        this.open[i] = 1;
        this.fl[i] = floor;
        this.ch[i] = ceil;
        this.rampOf[i] = -1;
        this.zone[i] = ZN.indexOf(zone);
      }
  }
  /** a = height at the low coordinate, b = height at the high coordinate */
  slope(x0: number, z0: number, x1: number, z1: number, axis: 'x' | 'z', a: number, b: number, ceil: number, zone: ZoneName) {
    this.carve(x0, z0, x1, z1, Math.min(a, b), ceil, zone);
    this.ramps.push({ x0, z0, x1, z1, axis, a, b });
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) this.rampOf[z * W + x] = this.ramps.length - 1;
  }
  isOpen(cx: number, cz: number) {
    return cx >= 0 && cz >= 0 && cx < W && cz < H && this.open[cz * W + cx] === 1;
  }
  /** floor of cell (cx,cz) evaluated at world x,z */
  cellFloor(cx: number, cz: number, x: number, z: number) {
    const i = cz * W + cx;
    const r = this.rampOf[i];
    if (r < 0) return this.fl[i];
    const R = this.ramps[r];
    const t = R.axis === 'x' ? (x - R.x0) / (R.x1 - R.x0) : (z - R.z0) / (R.z1 - R.z0);
    return R.a + (R.b - R.a) * Math.max(0, Math.min(1, t));
  }
  floorAt(x: number, z: number) {
    const cx = Math.floor(x), cz = Math.floor(z);
    return this.isOpen(cx, cz) ? this.cellFloor(cx, cz, x, z) : 999;
  }
  ceilAt(x: number, z: number) {
    const cx = Math.floor(x), cz = Math.floor(z);
    return this.isOpen(cx, cz) ? this.cellFloor(cx, cz, x, z) + this.ch[cz * W + cx] : -999;
  }
  zoneAt(x: number, z: number): ZoneName {
    const cx = Math.floor(x), cz = Math.floor(z);
    return this.isOpen(cx, cz) ? ZN[this.zone[cz * W + cx]] : 'platform';
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: Partial<Box> = {}): Box {
    const b: Box = { x0, y0, z0, x1, y1, z1, see: false, on: true, plat: false, door: -1, ...o };
    this.boxes.push(b);
    for (let z = Math.floor(z0 / 2); z <= Math.floor(z1 / 2); z++)
      for (let x = Math.floor(x0 / 2); x <= Math.floor(x1 / 2); x++)
        if (x >= 0 && z >= 0 && x < W / 2 && z < H / 2) this.bk[z * (W / 2) + x].push(b);
    return b;
  }
  private near(x: number, z: number, r: number, fn: (b: Box) => void) {
    const x0 = Math.max(0, Math.floor((x - r) / 2)), x1 = Math.min(W / 2 - 1, Math.floor((x + r) / 2));
    const z0 = Math.max(0, Math.floor((z - r) / 2)), z1 = Math.min(H / 2 - 1, Math.floor((z + r) / 2));
    for (let bz = z0; bz <= z1; bz++) for (let bx = x0; bx <= x1; bx++) for (const b of this.bk[bz * (W / 2) + bx]) if (b.on) fn(b);
  }

  /* ---------------- player collision ---------------- */

  private pushRect(p: THREE.Vector3, r: number, x0: number, z0: number, x1: number, z1: number) {
    const nx = Math.max(x0, Math.min(x1, p.x));
    const nz = Math.max(z0, Math.min(z1, p.z));
    const dx = p.x - nx, dz = p.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return false;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * r;
      p.z = nz + (dz / d) * r;
    } else {
      const l = p.x - x0, rr = x1 - p.x, t = p.z - z0, b = z1 - p.z;
      const m = Math.min(l, rr, t, b);
      if (m === l) p.x = x0 - r;
      else if (m === rr) p.x = x1 + r;
      else if (m === t) p.z = z0 - r;
      else p.z = z1 + r;
    }
    return true;
  }
  /** Push a vertical capsule out of walls, ledges, low ceilings and props. */
  resolve(p: THREE.Vector3, r: number, height: number, step: number) {
    for (let it = 0; it < 4; it++) {
      let hit = false;
      const cx0 = Math.floor(p.x - r), cx1 = Math.floor(p.x + r);
      const cz0 = Math.floor(p.z - r), cz1 = Math.floor(p.z + r);
      for (let cz = cz0; cz <= cz1; cz++)
        for (let cx = cx0; cx <= cx1; cx++) {
          let solid = !this.isOpen(cx, cz);
          if (!solid) {
            const nx = Math.max(cx, Math.min(cx + 1, p.x));
            const nz = Math.max(cz, Math.min(cz + 1, p.z));
            const f = this.cellFloor(cx, cz, nx, nz);
            solid = f > p.y + step || f + this.ch[cz * W + cx] < p.y + height;
          }
          if (solid && this.pushRect(p, r, cx, cz, cx + 1, cz + 1)) hit = true;
        }
      this.near(p.x, p.z, r + 0.1, (b) => {
        if (b.y1 > p.y + step && b.y0 < p.y + height && this.pushRect(p, r, b.x0, b.z0, b.x1, b.z1)) hit = true;
      });
      if (!hit) return true;
    }
    return false;
  }
  /** true when a capsule of the given height fits here */
  fits(p: THREE.Vector3, r: number, height: number, step: number) {
    const q = p.clone();
    this.resolve(q, r, height, step);
    return Math.hypot(q.x - p.x, q.z - p.z) < 0.03;
  }
  groundAt(x: number, z: number, maxY: number) {
    let g = -999;
    for (let k = 0; k < 5; k++) {
      const sx = x + (k === 1 ? 0.2 : k === 2 ? -0.2 : 0);
      const sz = z + (k === 3 ? 0.2 : k === 4 ? -0.2 : 0);
      const f = this.floorAt(sx, sz);
      if (f <= maxY && f > g) g = f;
    }
    this.near(x, z, 0.3, (b) => {
      if (b.y1 <= maxY && b.y1 > g && x > b.x0 - 0.2 && x < b.x1 + 0.2 && z > b.z0 - 0.2 && z < b.z1 + 0.2) g = b.y1;
    });
    return g;
  }
  headroomAt(x: number, z: number, minY: number) {
    let c = this.ceilAt(x, z);
    this.near(x, z, 0.3, (b) => {
      if (b.y0 >= minY && b.y0 < c && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) c = b.y0;
    });
    return c;
  }

  /* ---------------- line of sight ---------------- */

  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number, glass = true, beast = false) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    const n = Math.ceil(L / 0.3);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = ax + dx * t, y = ay + dy * t, z = az + dz * t;
      const cx = Math.floor(x), cz = Math.floor(z);
      if (!this.isOpen(cx, cz)) return false;
      const f = this.cellFloor(cx, cz, x, z);
      if (y < f || y > f + this.ch[cz * W + cx]) return false;
    }
    for (const b of this.boxes) {
      if (!b.on || (glass && b.see && !(beast && b.oneway))) continue;
      let t0 = 0, t1 = 1;
      const s = (o: number, d: number, lo: number, hi: number) => {
        if (Math.abs(d) < 1e-7) return o >= lo && o <= hi;
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) { const q = a; a = c; c = q; }
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        return t0 <= t1;
      };
      if (s(ax, dx, b.x0, b.x1) && s(ay, dy, b.y0, b.y1) && s(az, dz, b.z0, b.z1)) return false;
    }
    return true;
  }

  /** cheap grid-only visibility, used when baking lamps */
  lit(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const n = Math.ceil(Math.hypot(dx, dy, dz) / 0.45);
    for (let i = 1; i < n; i++) {
      const t = i / n, x = ax + dx * t, y = ay + dy * t, z = az + dz * t;
      const cx = Math.floor(x), cz = Math.floor(z);
      if (!this.isOpen(cx, cz)) return false;
      const f = this.cellFloor(cx, cz, x, z);
      if (y < f - 0.05 || y > f + this.ch[cz * W + cx] + 0.05) return false;
    }
    return true;
  }

  /* ---------------- navigation ---------------- */

  buildNav() {
    const off = [[0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22], [0.16, 0.16], [-0.16, 0.16], [0.16, -0.16], [-0.16, -0.16]];
    for (let j = 0; j < NH; j++)
      for (let i = 0; i < NW; i++) {
        const k = j * NW + i;
        const x = (i + 0.5) * 0.5, z = (j + 0.5) * 0.5;
        this.walk[k] = 0;
        this.ndoor[k] = -1;
        const cx = Math.floor(x), cz = Math.floor(z);
        if (!this.isOpen(cx, cz) || this.ch[cz * W + cx] < 1.9) continue;
        let ok = true;
        for (const o of off) {
          const qx = Math.floor(x + o[0]), qz = Math.floor(z + o[1]);
          if (!this.isOpen(qx, qz) || this.ch[qz * W + qx] < 1.9) { ok = false; break; }
        }
        if (!ok) continue;
        let h = this.cellFloor(cx, cz, x, z);
        this.near(x, z, 0.4, (b) => { if (b.plat && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 > h) h = b.y1; });
        this.near(x, z, 0.4, (b) => {
          if (b.plat && b.y1 <= h + 0.05) return;
          if (x < b.x0 - 0.24 || x > b.x1 + 0.24 || z < b.z0 - 0.24 || z > b.z1 + 0.24) return;
          if (b.y1 < h + 0.35 || b.y0 > h + 1.8) return;
          if (b.door >= 0) this.ndoor[k] = b.door;
          else ok = false;
        });
        if (!ok) continue;
        this.walk[k] = 1;
        this.nh[k] = h;
      }
    for (let j = 1; j < NH - 1; j++)
      for (let i = 1; i < NW - 1; i++) {
        const k = j * NW + i;
        let c = 0;
        for (let b = -2; b <= 2; b++)
          for (let a = -2; a <= 2; a++) {
            const q = Math.max(0, Math.min(NH - 1, j + b)) * NW + Math.max(0, Math.min(NW - 1, i + a));
            if (!this.walk[q]) c = Math.max(c, Math.max(Math.abs(a), Math.abs(b)) === 1 ? 0.7 : 0.25);
          }
        this.ncost[k] = c;
      }
  }
  private navIdx(x: number, z: number) {
    const i = Math.max(0, Math.min(NW - 1, Math.floor(x * 2)));
    const j = Math.max(0, Math.min(NH - 1, Math.floor(z * 2)));
    return j * NW + i;
  }
  /** nearest walkable nav cell, preferring the same storey */
  snap(x: number, z: number, y?: number): number {
    const k = this.navIdx(x, z);
    if (this.walk[k]) return k;
    const ci = k % NW, cj = (k / NW) | 0;
    let best = -1, bd = 1e9;
    for (let j = Math.max(0, cj - 8); j <= Math.min(NH - 1, cj + 8); j++)
      for (let i = Math.max(0, ci - 8); i <= Math.min(NW - 1, ci + 8); i++) {
        const q = j * NW + i;
        if (!this.walk[q]) continue;
        const d = (i - ci) ** 2 + (j - cj) ** 2 + (y === undefined ? 0 : Math.abs(this.nh[q] - y) * 12);
        if (d < bd) { bd = d; best = q; }
      }
    return best;
  }
  node(k: number): Node {
    return { x: ((k % NW) + 0.5) * 0.5, z: (((k / NW) | 0) + 0.5) * 0.5, h: this.nh[k], door: this.ndoor[k] };
  }
  heightNav(x: number, z: number, y: number) {
    const k = this.navIdx(x, z);
    return this.walk[k] ? this.floorOrPlat(x, z, y) : y;
  }
  private floorOrPlat(x: number, z: number, y: number) {
    let h = this.floorAt(x, z);
    if (h > 900) h = y;
    this.near(x, z, 0.4, (b) => { if (b.plat && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 > h) h = b.y1; });
    return h;
  }

  private heapK: number[] = [];
  private heapF: number[] = [];
  private hpush(k: number, f: number) {
    const K = this.heapK, F = this.heapF;
    let i = K.length;
    K.push(k); F.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p] <= f) break;
      K[i] = K[p]; F[i] = F[p]; i = p;
    }
    K[i] = k; F[i] = f;
  }
  private hpop() {
    const K = this.heapK, F = this.heapF;
    const top = K[0];
    const k = K.pop()!, f = F.pop()!;
    const n = K.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && F[c + 1] < F[c]) c++;
        if (F[c] >= f) break;
        K[i] = K[c]; F[i] = F[c]; i = c;
      }
      K[i] = k; F[i] = f;
    }
    return top;
  }

  /** A* over the nav grid. Falls back to the closest reachable node. */
  path(ax: number, az: number, ay: number, bx: number, bz: number, by: number, pass: (door: number) => boolean, avoid?: (x: number, z: number) => boolean): { nodes: Node[]; reached: boolean } {
    const s = this.snap(ax, az, ay), e = this.snap(bx, bz, by);
    if (s < 0 || e < 0) return { nodes: [], reached: false };
    const t = ++this.tick;
    this.heapK.length = this.heapF.length = 0;
    const ei = e % NW, ej = (e / NW) | 0;
    const heur = (k: number) => {
      const a = Math.abs((k % NW) - ei), b = Math.abs(((k / NW) | 0) - ej);
      return Math.max(a, b) + 0.414 * Math.min(a, b);
    };
    this.g[s] = 0; this.from[s] = -1; this.stamp[s] = t;
    this.hpush(s, heur(s));
    let best = s, bh = heur(s), reached = false;
    while (this.heapK.length) {
      const k = this.hpop();
      if (this.closed[k] === t) continue;
      this.closed[k] = t;
      if (k === e) { best = k; reached = true; break; }
      const h = heur(k);
      if (h < bh) { bh = h; best = k; }
      const i = k % NW, j = (k / NW) | 0;
      for (let d = 0; d < 8; d++) {
        const di = d < 3 ? -1 : d < 5 ? 0 : 1;
        const dj = d < 3 ? d - 1 : d < 5 ? (d === 3 ? -1 : 1) : d - 6;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= NW || nj >= NH) continue;
        const q = nj * NW + ni;
        if (!this.walk[q] || this.closed[q] === t) continue;
        const door = this.ndoor[q];
        if (door >= 0 && !pass(door)) continue;
        if (avoid?.((ni + 0.5) * 0.5, (nj + 0.5) * 0.5)) continue;
        if (di && dj && (!this.walk[j * NW + ni] || !this.walk[nj * NW + i])) continue;
        const dh = Math.abs(this.nh[q] - this.nh[k]);
        if (dh > 1.15) continue;
        const c = this.g[k] + (di && dj ? 1.414 : 1) + this.ncost[q] + (dh > 0.5 ? 5 : 0) + (door >= 0 ? 0.5 : 0);
        if (this.stamp[q] === t && this.g[q] <= c) continue;
        this.stamp[q] = t; this.g[q] = c; this.from[q] = k;
        this.hpush(q, c + heur(q));
      }
    }
    const raw: Node[] = [];
    for (let k = best; k >= 0; k = this.from[k]) raw.push(this.node(k));
    raw.reverse();
    const out: Node[] = [];
    let i = 0;
    while (i < raw.length) {
      out.push(raw[i]);
      let j = i + 1;
      const lim = Math.min(raw.length - 1, i + 24);
      for (let m = lim; m > i + 1; m--) if (this.navLine(raw[i], raw[m], avoid)) { j = m; break; }
      i = j;
    }
    return { nodes: out, reached };
  }
  private navLine(a: Node, b: Node, avoid?: (x: number, z: number) => boolean) {
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.ceil(L / 0.2);
    let ph = a.h;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const k = this.navIdx(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (avoid?.(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
      if (!this.walk[k] || this.ndoor[k] >= 0 || this.ncost[k] > 0.6) return false;
      if (Math.abs(this.nh[k] - ph) > 0.42) return false;
      ph = this.nh[k];
    }
    return true;
  }

  /* ---------------- mesher ---------------- */

  mesh(store: GeoStore) {
    const N = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const aoFloor = (x: number, z: number, h: number) => {
      let c = 0;
      for (const [a, b] of [[0, 0], [-1, 0], [0, -1], [-1, -1]])
        if (!this.isOpen(x + a, z + b) || this.cellFloor(x + a, z + b, x, z) > h + 0.6) c++;
      return (1 - c * 0.17) * (0.86 + hash(x, h, z) * 0.14);
    };
    for (let z = 0; z < H; z++)
      for (let x = 0; x < W; x++) {
        if (!this.isOpen(x, z)) continue;
        const i = z * W + x;
        const S = ZONES[ZN[this.zone[i]]] as Style;
        const [tr, tg, tb] = S.tint;
        const cc = (a: number, k = 1) => [a * tr * k, a * tg * k, a * tb * k];
        const ramp = this.rampOf[i];
        const F = (px: number, pz: number) => this.cellFloor(x, z, px, pz);
        const ch = this.ch[i];
        const fb = store.get(S.floor, x, z);
        if (ramp < 0) {
          const h = this.fl[i];
          fb.quad([x, h, z], [x + 1, h, z], [x + 1, h, z + 1], [x, h, z + 1], [0, 1, 0],
            [x / S.fs, z / S.fs, (x + 1) / S.fs, z / S.fs, (x + 1) / S.fs, (z + 1) / S.fs, x / S.fs, (z + 1) / S.fs],
            [...cc(aoFloor(x, z, h)), ...cc(aoFloor(x + 1, z, h)), ...cc(aoFloor(x + 1, z + 1, h)), ...cc(aoFloor(x, z + 1, h))]);
        } else {
          const R = this.ramps[ramp];
          const ax = R.axis === 'x';
          for (let s = 0; s < 3; s++) {
            const a0 = (ax ? x : z) + s / 3, a1 = a0 + 1 / 3;
            const hm = ax ? F((a0 + a1) / 2, z) : F(x, (a0 + a1) / 2);
            const hp = ax ? F(a0 - 1 / 6, z) : F(x, a0 - 1 / 6);
            const nose = 1.15, col = [...cc(nose), ...cc(nose), ...cc(nose * 0.7), ...cc(nose * 0.7)];
            const u0 = a0 / S.fs, u1 = a1 / S.fs;
            if (ax) {
              fb.quad([a0, hm, z], [a0, hm, z + 1], [a1, hm, z + 1], [a1, hm, z], [0, 1, 0], [u0, z / S.fs, u0, (z + 1) / S.fs, u1, (z + 1) / S.fs, u1, z / S.fs], col);
              fb.quad([a0, hp, z], [a0, hp, z + 1], [a0, hm, z + 1], [a0, hm, z], [hm > hp ? -1 : 1, 0, 0], [z / S.fs, 0, (z + 1) / S.fs, 0, (z + 1) / S.fs, 0.04, z / S.fs, 0.04], cc(0.6).concat(cc(0.6), cc(0.8), cc(0.8)));
            } else {
              fb.quad([x, hm, a0], [x + 1, hm, a0], [x + 1, hm, a1], [x, hm, a1], [0, 1, 0], [x / S.fs, u0, (x + 1) / S.fs, u0, (x + 1) / S.fs, u1, x / S.fs, u1], col);
              fb.quad([x, hp, a0], [x + 1, hp, a0], [x + 1, hm, a0], [x, hm, a0], [0, 0, hm > hp ? -1 : 1], [x / S.fs, 0, (x + 1) / S.fs, 0, (x + 1) / S.fs, 0.04, x / S.fs, 0.04], cc(0.6).concat(cc(0.6), cc(0.8), cc(0.8)));
            }
          }
        }
        const aoC = (px: number, pz: number) => aoFloor(px, pz, F(px, pz)) * 0.8;
        const slopeN = ramp < 0 ? [0, -1, 0] : (() => {
          const R = this.ramps[ramp];
          const g = (R.b - R.a) / (R.axis === 'x' ? R.x1 - R.x0 : R.z1 - R.z0);
          const l = Math.hypot(1, g);
          return R.axis === 'x' ? [g / l, -1 / l, 0] : [0, -1 / l, g / l];
        })();
        store.get(S.ceil, x, z).quad(
          [x, F(x, z) + ch, z], [x + 1, F(x + 1, z) + ch, z], [x + 1, F(x + 1, z + 1) + ch, z + 1], [x, F(x, z + 1) + ch, z + 1], slopeN,
          [x / S.cs, z / S.cs, (x + 1) / S.cs, z / S.cs, (x + 1) / S.cs, (z + 1) / S.cs, x / S.cs, (z + 1) / S.cs],
          [...cc(aoC(x, z)), ...cc(aoC(x + 1, z)), ...cc(aoC(x + 1, z + 1)), ...cc(aoC(x, z + 1))]);

        for (const [nx, nz] of N) {
          const px = nx === 1 ? x + 1 : x, pz = nz === 1 ? z + 1 : z;
          const qx = nx ? px : x + 1, qz = nz ? pz : z + 1;
          const ox = x + nx, oz = z + nz;
          const n = [-nx, 0, -nz];
          const tx = nx ? 0 : 1, tz = nx ? 1 : 0;
          const cp = this.isOpen(x - tx, z - tz) ? 1 : 0.68;
          const cq = this.isOpen(x + tx, z + tz) ? 1 : 0.68;
          const fp = F(px, pz), fq = F(qx, qz);
          const wall = (b0: number, b1: number, t0: number, t1: number, mat: MatName, size: number, full: boolean) => {
            if (t0 - b0 < 0.01 && t1 - b1 < 0.01) return;
            const buf = store.get(mat, x, z);
            const rows = full ? [0, 0.12, 0.8, 1] : [0, 1];
            const sh = full ? [0.55, 0.95, 1, 0.68] : [0.75, 1];
            const up = (nx ? pz : px) / size, uq = (nx ? qz : qx) / size;
            for (let r = 0; r + 1 < rows.length; r++) {
              const y0p = b0 + (t0 - b0) * rows[r], y0q = b1 + (t1 - b1) * rows[r];
              const y1p = b0 + (t0 - b0) * rows[r + 1], y1q = b1 + (t1 - b1) * rows[r + 1];
              buf.quad([px, y0p, pz], [qx, y0q, qz], [qx, y1q, qz], [px, y1p, pz], n,
                [up, (y0p - fp) / size, uq, (y0q - fp) / size, uq, (y1q - fp) / size, up, (y1p - fp) / size],
                [...cc(sh[r] * cp), ...cc(sh[r] * cq), ...cc(sh[r + 1] * cq), ...cc(sh[r + 1] * cp)]);
            }
          };
          if (!this.isOpen(ox, oz)) {
            wall(fp, fq, fp + ch, fq + ch, S.wall, S.ws, true);
          } else {
            const op = this.cellFloor(ox, oz, px, pz), oq = this.cellFloor(ox, oz, qx, qz);
            const oc = this.ch[oz * W + ox];
            if (op > fp + 0.01 || oq > fq + 0.01) wall(fp, fq, Math.max(op, fp), Math.max(oq, fq), 'concrete', 4, false);
            const cpY = fp + ch, cqY = fq + ch;
            if (op + oc < cpY - 0.01 || oq + oc < cqY - 0.01) wall(Math.min(op + oc, cpY), Math.min(oq + oc, cqY), cpY, cqY, S.wall, S.ws, false);
          }
        }
      }
  }
}
