import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Procedural, tileable PBR textures. Nothing is downloaded.           */
/* ------------------------------------------------------------------ */

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable fractal value noise, 0..1. px / py are the lattice periods. */
function field(size: number, px: number, py: number, oct: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < oct; o++) {
    const nx = px << o;
    const ny = py << o;
    if (nx > size || ny > size) break;
    const r = rng(seed + o * 101);
    const lat = new Float32Array(nx * ny);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * ny;
      const y0 = fy | 0;
      let ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      const ya = y0 * nx;
      const yb = ((y0 + 1) % ny) * nx;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * nx;
        const x0 = fx | 0;
        let tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % nx;
        const a = lat[ya + x0] + (lat[ya + x1] - lat[ya + x0]) * tx;
        const b = lat[yb + x0] + (lat[yb + x1] - lat[yb + x0]) * tx;
        out[y * size + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface Pbr {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}
type Px = { r: number; g: number; b: number; h: number; rough: number };

function bake(size: number, strength: number, aniso: number, fn: (u: number, v: number, i: number, o: Px) => void): Pbr {
  const n = size * size;
  const col = new Uint8Array(n * 4);
  const nor = new Uint8Array(n * 4);
  const rou = new Uint8Array(n * 4);
  const hgt = new Float32Array(n);
  const o: Px = { r: 0, g: 0, b: 0, h: 0, rough: 1 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      fn(x / size, y / size, i, o);
      col[i * 4] = clamp(o.r) * 255;
      col[i * 4 + 1] = clamp(o.g) * 255;
      col[i * 4 + 2] = clamp(o.b) * 255;
      col[i * 4 + 3] = 255;
      hgt[i] = o.h;
      rou[i * 4] = 255;
      rou[i * 4 + 1] = clamp(o.rough) * 255;
      rou[i * 4 + 2] = 0;
      rou[i * 4 + 3] = 255;
    }
  }
  for (let y = 0; y < size; y++) {
    const ym = ((y + size - 1) % size) * size;
    const yp = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (hgt[y * size + ((x + 1) % size)] - hgt[y * size + ((x + size - 1) % size)]) * strength;
      const dy = (hgt[yp + x] - hgt[ym + x]) * strength;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nor[i * 4] = (-dx * l * 0.5 + 0.5) * 255;
      nor[i * 4 + 1] = (-dy * l * 0.5 + 0.5) * 255;
      nor[i * 4 + 2] = (l * 0.5 + 0.5) * 255;
      nor[i * 4 + 3] = 255;
    }
  }
  const mk = (d: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(d as unknown as BufferSource as never, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: mk(col, true), normalMap: mk(nor, false), roughnessMap: mk(rou, false) };
}

export type TexName = 'concrete' | 'stone' | 'paint' | 'ceramic' | 'terrazzo' | 'concfloor' | 'metal' | 'panel' | 'skin' | 'grain';

export function makeTextures(size: number, aniso: number): Record<TexName, Pbr> {
  const fine = field(size, 32, 32, 4, 11);
  const mid = field(size, 6, 6, 5, 22);
  const big = field(size, 2, 2, 5, 33);
  const streak = field(size, 24, 1, 4, 44);
  const wet = field(size, 3, 3, 4, 55);
  const r = rng(7);
  const speck = new Float32Array(size * size);
  for (let i = 0; i < speck.length; i++) speck[i] = r();
  const crack = (i: number) => {
    const c = Math.abs(mid[i] - 0.5);
    return c < 0.008 && big[i] > 0.52 ? 1 - c / 0.008 : 0;
  };
  const grid = (u: number, v: number, nu: number, nv: number, w: number) => {
    const a = (u * nu) % 1;
    const b = (v * nv) % 1;
    const d = Math.min(Math.min(a, 1 - a) / nu, Math.min(b, 1 - b) / nv);
    return smooth(w * 0.35, w, d); // 0 in the joint, 1 on the tile
  };
  const cellRnd = (u: number, v: number, nu: number, nv: number) => {
    const c = Math.floor(u * nu) * 57 + Math.floor(v * nv) * 131;
    return Math.abs(Math.sin(c * 12.9898) * 43758.5453) % 1;
  };

  return {
    concrete: bake(size, 5, aniso, (u, v, i, o) => {
      const joint = grid(u, v, 2, 2, 0.006);
      const hx = ((u * 4) % 1) - 0.5;
      const hy = ((v * 4) % 1) - 0.5;
      const hole = smooth(0.03, 0.055, Math.hypot(hx, hy));
      const leak = smooth(0.55, 0.8, streak[i]) * smooth(0.35, 0.7, big[i]);
      const c = crack(i);
      let l = 0.3 + big[i] * 0.2 + mid[i] * 0.13 + fine[i] * 0.09 - 0.08;
      l *= 0.6 + 0.4 * joint;
      l *= 0.5 + 0.5 * hole;
      l *= 1 - leak * 0.5 - c * 0.5;
      const rust = leak * smooth(0.5, 0.7, mid[i]) * 0.07;
      o.r = l * 0.95 + rust;
      o.g = l + rust * 0.3;
      o.b = l * 0.99;
      o.h = fine[i] * 0.35 + mid[i] * 0.3 + joint * 0.5 + hole * 0.6 - c * 0.7;
      o.rough = 0.92 - leak * 0.55;
    }),
    stone: bake(size, 4, aniso, (u, v, i, o) => {
      const j = grid(u, v, 3, 6, 0.004);
      const t = cellRnd(u, v, 3, 6);
      const dirt = smooth(0.35, 0.8, big[i]) * 0.5 + (1 - v) * (1 - v) * 0.35;
      const leak = smooth(0.6, 0.82, streak[i]) * 0.5;
      let l = 0.44 + t * 0.1 + (mid[i] - 0.5) * 0.18 + (speck[i] - 0.5) * 0.05;
      const chip = t > 0.86 && mid[i] > 0.55 ? 1 : 0;
      l *= (0.3 + 0.7 * j) * (1 - dirt * 0.55) * (1 - leak) * (1 - chip * 0.35);
      o.r = l * 0.97;
      o.g = l * 0.99;
      o.b = l * 0.94;
      o.h = j * 0.8 + fine[i] * 0.12 - chip * 0.5;
      o.rough = 0.56 + dirt * 0.35 + (1 - j) * 0.3 + chip * 0.4;
    }),
    paint: bake(size, 3.5, aniso, (_u, v, i, o) => {
      const low = v < 0.43 ? 1 : 0;
      const line = Math.abs(v - 0.43) < 0.008 ? 1 : 0;
      const peel = smooth(0.6, 0.64, mid[i] * 0.65 + big[i] * 0.35 + (v < 0.12 ? 0.06 : 0));
      const leak = smooth(0.55, 0.85, streak[i]) * 0.5;
      const d = 1 - leak - smooth(0.4, 0.8, big[i]) * 0.25;
      let rr = low ? 0.14 : 0.44;
      let gg = low ? 0.27 : 0.46;
      let bb = low ? 0.27 : 0.42;
      if (line) rr = gg = bb = 0.1;
      const p = 0.32 + fine[i] * 0.12;
      rr = rr * (1 - peel) + p * peel;
      gg = gg * (1 - peel) + p * peel;
      bb = bb * (1 - peel) + p * 0.95 * peel;
      o.r = rr * d;
      o.g = gg * d;
      o.b = bb * d;
      o.h = fine[i] * 0.2 - peel * 0.7;
      o.rough = 0.68 + peel * 0.27 + leak * 0.05;
    }),
    ceramic: bake(size, 5, aniso, (u, v, i, o) => {
      const j = grid(u, v, 10, 10, 0.006);
      const t = cellRnd(u, v, 10, 10);
      const miss = t > 0.965 ? 1 : 0;
      const dirt = smooth(0.4, 0.75, big[i]) * 0.55 + smooth(0.6, 0.85, streak[i]) * 0.4;
      let l = (0.6 + t * 0.07) * (1 - dirt * 0.75);
      l = l * j + 0.1 * (1 - j);
      if (miss) l = 0.18 + fine[i] * 0.1;
      o.r = l * 0.92;
      o.g = l;
      o.b = l * 0.96;
      o.h = j * (miss ? 0.1 : 1) + fine[i] * 0.05;
      o.rough = miss ? 0.95 : 0.4 + dirt * 0.4 + (1 - j) * 0.5;
    }),
    terrazzo: bake(size, 2.2, aniso, (u, v, i, o) => {
      const j = grid(u, v, 6, 6, 0.0035);
      const t = cellRnd(u, v, 6, 6);
      const w = smooth(0.46, 0.6, wet[i]);
      const s = speck[i];
      let l = 0.27 + t * 0.05 + (mid[i] - 0.5) * 0.12 + (s > 0.93 ? 0.13 : s < 0.08 ? -0.1 : 0);
      l *= (0.45 + 0.55 * j) * (1 - w * 0.5) * (0.8 + big[i] * 0.35);
      o.r = l * 0.96;
      o.g = l;
      o.b = l * 1.0;
      o.h = (j * 0.5 + fine[i] * 0.18) * (1 - w * 0.93);
      o.rough = 0.62 * (1 - w) + 0.07 + (1 - j) * 0.2 * (1 - w);
    }),
    concfloor: bake(size, 5, aniso, (_u, _v, i, o) => {
      const w = smooth(0.48, 0.6, wet[i]);
      const c = crack(i);
      let l = 0.2 + mid[i] * 0.18 + fine[i] * 0.12 + (speck[i] - 0.5) * 0.06;
      l *= (1 - w * 0.6) * (1 - c * 0.5);
      o.r = l * 1.0;
      o.g = l;
      o.b = l * 0.97;
      o.h = (fine[i] * 0.7 + mid[i] * 0.5 - c * 0.6) * (1 - w * 0.97);
      o.rough = 0.95 * (1 - w) + 0.06;
    }),
    metal: bake(size, 2.4, aniso, (_u, _v, i, o) => {
      const rust = smooth(0.6, 0.72, mid[i] * 0.6 + big[i] * 0.4);
      const scr = streak[i] > 0.72 ? 0.05 : 0;
      const l = 0.72 + (fine[i] - 0.5) * 0.14 + scr;
      o.r = l * (1 - rust) + 0.4 * rust;
      o.g = l * (1 - rust) + 0.24 * rust;
      o.b = l * (1 - rust) + 0.15 * rust;
      o.h = fine[i] * 0.2 + rust * fine[i] * 1.2;
      o.rough = 0.42 + rust * 0.5 + (fine[i] - 0.5) * 0.2;
    }),
    panel: bake(size, 3, aniso, (u, v, i, o) => {
      const j = grid(u, v, 4, 4, 0.006);
      const t = cellRnd(u, v, 4, 4);
      const stain = smooth(0.5, 0.75, big[i]);
      let l = 0.32 + t * 0.05 + (fine[i] - 0.5) * 0.1;
      if (t > 0.9) l *= 0.18;
      l *= (0.35 + 0.65 * j) * (1 - stain * 0.45);
      o.r = l * (0.96 + stain * 0.1);
      o.g = l;
      o.b = l * (1 - stain * 0.12);
      o.h = j * 0.7 + fine[i] * 0.2 - (t > 0.9 ? 0.8 : 0);
      o.rough = 0.9;
    }),
    grain: bake(Math.min(size, 256), 3, aniso, (u, v, _i, o) => {
      const k = Math.floor(v * size) * size + Math.floor(u * size);
      const dirt = smooth(0.42, 0.75, big[k]) * 0.45 + smooth(0.6, 0.8, mid[k]) * 0.3;
      const l = (0.74 + (streak[k] - 0.5) * 0.22 + (speck[k] - 0.5) * 0.08) * (1 - dirt);
      o.r = l;
      o.g = l * 0.985;
      o.b = l * 0.95;
      o.h = fine[k] * 0.5 + streak[k] * 0.5;
      o.rough = 0.78 + dirt * 0.2;
    }),
    skin: bake(Math.min(size, 256), 6, aniso, (u, v, _i, o) => {
      const k = ((Math.floor(v * size) % size) * size + (Math.floor(u * size) % size)) | 0;
      const vein = 1 - smooth(0, 0.05, Math.abs(streak[k] - 0.5));
      const l = 0.1 + mid[k] * 0.12 + fine[k] * 0.06 - vein * 0.05;
      o.r = l * 1.03;
      o.g = l * 0.97;
      o.b = l * 0.98;
      o.h = fine[k] * 0.5 + vein * 0.9 + mid[k] * 0.4;
      o.rough = 0.32 + fine[k] * 0.35;
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Text atlases: signs, posters and wall scrawls                        */
/* ------------------------------------------------------------------ */

export type Rect = { u0: number; v0: number; u1: number; v1: number };

export class Atlas {
  canvas = document.createElement('canvas');
  ctx: CanvasRenderingContext2D;
  cols: number;
  rows: number;
  n = 0;
  constructor(public cw: number, public ch: number, cols: number, rows: number) {
    this.cols = cols;
    this.rows = rows;
    this.canvas.width = cw * cols;
    this.canvas.height = ch * rows;
    this.ctx = this.canvas.getContext('2d')!;
  }
  slot(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): Rect {
    const i = Math.min(this.n++, this.cols * this.rows - 1);
    const x = (i % this.cols) * this.cw;
    const y = Math.floor(i / this.cols) * this.ch;
    const c = this.ctx;
    c.save();
    c.beginPath();
    c.rect(x, y, this.cw, this.ch);
    c.clip();
    c.translate(x, y);
    draw(c, this.cw, this.ch);
    c.restore();
    const W = this.canvas.width;
    const H = this.canvas.height;
    return { u0: (x + 1) / W, u1: (x + this.cw - 1) / W, v0: 1 - (y + this.ch - 1) / H, v1: 1 - (y + 1) / H };
  }
  texture() {
    const t = new THREE.CanvasTexture(this.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
}

export const FA = '"Vazirmatn Variable", Tahoma, sans-serif';
export const EN = '"Barlow Condensed", "Arial Narrow", sans-serif';

function grime(c: CanvasRenderingContext2D, w: number, h: number, seed: number, amount = 1) {
  const r = rng(seed);
  for (let i = 0; i < 26 * amount; i++) {
    const x = r() * w;
    const y = r() * h;
    const rad = 10 + r() * 60;
    const g = c.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(12,12,8,${0.08 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(12,12,8,0)');
    c.fillStyle = g;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  c.strokeStyle = 'rgba(0,0,0,.25)';
  for (let i = 0; i < 10 * amount; i++) {
    c.lineWidth = r() * 1.6;
    c.beginPath();
    const x = r() * w;
    c.moveTo(x, r() * h);
    c.lineTo(x + (r() - 0.5) * 40, r() * h);
    c.stroke();
  }
}

export interface SignSpec {
  fa: string;
  en: string;
  code?: string;
  arrow?: 'l' | 'r' | 'u' | 'd';
  kind?: 'dir' | 'station' | 'exit' | 'warn' | 'room';
}

export function drawSign(c: CanvasRenderingContext2D, w: number, h: number, s: SignSpec, seed: number) {
  const kind = s.kind ?? 'dir';
  const bg = { dir: '#101b2b', station: '#cfd3cc', exit: '#0b5a3c', warn: '#b0861a', room: '#20282c' }[kind];
  const fg = kind === 'station' || kind === 'warn' ? '#0c1014' : '#e8efec';
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.fillStyle = fg;
  c.textBaseline = 'middle';
  if (kind === 'station') {
    c.fillStyle = '#b3161d';
    c.fillRect(0, h * 0.78, w, h * 0.13);
    c.beginPath();
    c.arc(w * 0.5, h * 0.845, h * 0.13, 0, 7);
    c.fill();
    c.fillStyle = '#cfd3cc';
    c.beginPath();
    c.arc(w * 0.5, h * 0.845, h * 0.07, 0, 7);
    c.fill();
    c.fillStyle = fg;
    c.textAlign = 'right';
    c.direction = 'rtl';
    c.font = `800 ${h * 0.56}px ${FA}`;
    c.fillText(s.fa, w * 0.94, h * 0.36);
    c.textAlign = 'left';
    c.direction = 'ltr';
    c.font = `600 ${h * 0.44}px ${EN}`;
    c.fillText(s.en, w * 0.06, h * 0.42);
  } else {
    let right = w - 18;
    let left = 18;
    if (s.code) {
      c.fillStyle = kind === 'warn' ? '#0c1014' : '#b3161d';
      c.fillRect(right - h * 0.66, h * 0.17, h * 0.66, h * 0.66);
      c.fillStyle = '#f0f3f0';
      c.textAlign = 'center';
      c.font = `700 ${h * 0.5}px ${EN}`;
      c.fillText(s.code, right - h * 0.33, h * 0.53);
      right -= h * 0.66 + 16;
    }
    if (s.arrow) {
      const cx = left + h * 0.3;
      const cy = h / 2;
      c.save();
      c.translate(cx, cy);
      c.rotate({ r: 0, d: Math.PI / 2, l: Math.PI, u: -Math.PI / 2 }[s.arrow]);
      c.strokeStyle = fg;
      c.lineWidth = h * 0.085;
      c.beginPath();
      c.moveTo(-h * 0.26, 0);
      c.lineTo(h * 0.24, 0);
      c.moveTo(0, -h * 0.24);
      c.lineTo(h * 0.24, 0);
      c.lineTo(0, h * 0.24);
      c.stroke();
      c.restore();
      left += h * 0.66 + 14;
    }
    c.fillStyle = fg;
    c.textAlign = 'right';
    c.direction = 'rtl';
    c.font = `700 ${h * 0.37}px ${FA}`;
    c.fillText(s.fa, right, h * 0.34, right - left);
    c.direction = 'ltr';
    c.font = `600 ${h * 0.25}px ${EN}`;
    c.globalAlpha = 0.8;
    c.fillText(s.en, right, h * 0.75, right - left);
    c.globalAlpha = 1;
  }
  grime(c, w, h, seed);
}

/** Hand-written warning. Drawn in alpha so it reads as smeared onto the wall. */
export function drawScrawl(c: CanvasRenderingContext2D, w: number, h: number, text: string, color: string, seed: number) {
  const r = rng(seed);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.direction = 'rtl';
  c.font = `900 ${h * 0.5}px ${FA}`;
  for (let k = 0; k < 9; k++) {
    c.save();
    c.translate(w / 2 + (r() - 0.5) * 7, h * 0.4 + (r() - 0.5) * 7);
    c.rotate((r() - 0.5) * 0.03);
    c.globalAlpha = 0.24;
    c.fillStyle = color;
    c.fillText(text, 0, 0, w * 0.9);
    c.restore();
  }
  c.fillStyle = color;
  for (let k = 0; k < 16; k++) {
    const x = w * (0.12 + r() * 0.76);
    c.globalAlpha = 0.5;
    c.fillRect(x, h * 0.45, 1.5 + r() * 3, h * (0.08 + r() * 0.42));
  }
  c.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 260; k++) {
    c.globalAlpha = r() * 0.6;
    c.fillRect(r() * w, r() * h, 1 + r() * 10, 1 + r() * 2.5);
  }
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
}

export type PosterKind = 'map' | 'missing' | 'safety' | 'ad' | 'worker';
export function drawPoster(c: CanvasRenderingContext2D, w: number, h: number, kind: PosterKind, seed: number) {
  const text = (t: string, x: number, y: number, size: number, col: string, weight = 700, align: CanvasTextAlign = 'center') => {
    c.fillStyle = col;
    c.font = `${weight} ${size}px ${FA}`;
    c.textAlign = align;
    c.direction = 'rtl';
    c.textBaseline = 'middle';
    c.fillText(t, x, y, w * 0.88);
  };
  if (kind === 'map') {
    c.fillStyle = '#c3c8c2';
    c.fillRect(0, 0, w, h);
    text('خط ۱ متروی تهران', w / 2, 34, 24, '#14181b', 800);
    const names = ['تجریش', 'قیطریه', 'صدر', 'قلهک', 'دکتر شریعتی', 'میرداماد', 'حقانی', 'همت', 'مصلی', 'بهشتی', 'مفتح', 'هفت‌تیر'];
    c.strokeStyle = '#b3161d';
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(w * 0.75, 84);
    c.lineTo(w * 0.75, h - 30);
    c.stroke();
    names.forEach((n, i) => {
      const y = 84 + (i * (h - 124)) / (names.length - 1);
      c.fillStyle = i ? '#e4e8e2' : '#0a0a0a';
      c.beginPath();
      c.arc(w * 0.75, y, i ? 7 : 12, 0, 7);
      c.fill();
      c.lineWidth = 3;
      c.stroke();
      text(n, w * 0.67, y, i ? 17 : 24, '#14181b', i ? 500 : 900, 'right');
    });
  } else if (kind === 'missing') {
    c.fillStyle = '#b9b6a4';
    c.fillRect(0, 0, w, h);
    text('گمشده', w / 2, 52, 50, '#7d1014', 900);
    c.fillStyle = '#55544c';
    c.fillRect(w * 0.2, 92, w * 0.6, h * 0.42);
    c.fillStyle = '#191916';
    c.beginPath();
    c.ellipse(w / 2, 92 + h * 0.17, 34, 46, 0, 0, 7);
    c.fill();
    c.fillRect(w * 0.32, 92 + h * 0.27, w * 0.36, h * 0.15);
    text('آخرین بار: سکوی ۱ تجریش', w / 2, h * 0.7, 18, '#191916');
    text('ساعت ۲۳:۴۷', w / 2, h * 0.77, 18, '#191916');
    text('اگر صدایش را شنیدید', w / 2, h * 0.87, 17, '#7d1014', 800);
    text('جواب ندهید', w / 2, h * 0.93, 21, '#7d1014', 900);
  } else if (kind === 'safety') {
    c.fillStyle = '#a37d17';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#101010';
    c.beginPath();
    c.moveTo(w / 2, 50);
    c.lineTo(w * 0.86, h * 0.5);
    c.lineTo(w * 0.14, h * 0.5);
    c.fill();
    c.fillStyle = '#a37d17';
    c.beginPath();
    c.moveTo(w * 0.54, h * 0.2);
    c.lineTo(w * 0.42, h * 0.36);
    c.lineTo(w * 0.51, h * 0.36);
    c.lineTo(w * 0.46, h * 0.48);
    c.lineTo(w * 0.6, h * 0.31);
    c.lineTo(w * 0.51, h * 0.31);
    c.fill();
    text('ریل سوم برق‌دار است', w / 2, h * 0.64, 25, '#101010', 900);
    text('از خط زرد عبور نکنید', w / 2, h * 0.75, 19, '#101010');
    c.fillStyle = '#101010';
    for (let i = -2; i < 12; i++) {
      c.beginPath();
      c.moveTo(i * 44, h);
      c.lineTo(i * 44 + 22, h);
      c.lineTo(i * 44 + 62, h * 0.88);
      c.lineTo(i * 44 + 40, h * 0.88);
      c.fill();
    }
  } else if (kind === 'ad') {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#16323a');
    g.addColorStop(1, '#0a1114');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#31555c';
    c.beginPath();
    c.moveTo(0, h * 0.62);
    c.lineTo(w * 0.25, h * 0.36);
    c.lineTo(w * 0.42, h * 0.5);
    c.lineTo(w * 0.68, h * 0.27);
    c.lineTo(w, h * 0.55);
    c.lineTo(w, h * 0.66);
    c.lineTo(0, h * 0.7);
    c.fill();
    text('بازار تجریش', w / 2, h * 0.14, 34, '#cfd9d6', 900);
    text('هر شب تا نیمه‌شب باز است', w / 2, h * 0.8, 17, '#9fb2b1', 500);
  } else {
    c.fillStyle = '#c3c2b6';
    c.fillRect(0, 0, w, h);
    text('اطلاعیه داخلی', w / 2, 38, 25, '#14181b', 900);
    c.fillStyle = '#14181b';
    c.fillRect(24, 62, w - 48, 2);
    const lines = ['پس از ساعت ۲۴ هیچ‌یک از', 'کارکنان به‌تنهایی وارد', 'تونل شرقی نشود.', '', 'اگر جلیقه شبرنگی دیدید', 'که قدش از شما بلندتر است،', 'چراغ را خاموش کنید', 'و بی‌صدا دور شوید.'];
    lines.forEach((l, i) => text(l, w - 24, 100 + i * 34, 18, i > 4 ? '#7d1014' : '#14181b', i > 4 ? 800 : 500, 'right'));
  }
  grime(c, w, h, seed, 1.5);
}

/** Soft radial / smoke sprite used by fog banks, glints and glows. */
export function smokeTexture(kind: 'smoke' | 'glow'): THREE.CanvasTexture {
  const s = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const c = cv.getContext('2d')!;
  if (kind === 'glow') {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,.42)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  } else {
    const n = field(s, 4, 4, 5, 91);
    const im = c.createImageData(s, s);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const i = y * s + x;
        const d = Math.hypot(x - s / 2, y - s / 2) / (s / 2);
        const a = smooth(1, 0.15, d) * smooth(0.28, 0.75, n[i]);
        im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255;
        im.data[i * 4 + 3] = a * 255;
      }
    c.putImageData(im, 0, 0);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** front page, used both on the floor and in the reading view */
function drawPaper(c: CanvasRenderingContext2D, w: number, h: number) {
  const T = (t: string, x: number, y: number, size: number, weight = 700, col = '#141311', align: CanvasTextAlign = 'center', max = w * 0.92) => {
    c.fillStyle = col; c.font = `${weight} ${size}px ${FA}`; c.textAlign = align; c.direction = 'rtl'; c.textBaseline = 'middle'; c.fillText(t, x, y, max);
  };
  const u = w / 512;
  c.fillStyle = '#c9c2ab'; c.fillRect(0, 0, w, h);
  T('کیهان', w * 0.7, 52 * u, 76 * u, 900, '#14243f');
  T('شماره آخر', w * 0.22, 32 * u, 19 * u, 700);
  T('دی ۱۴۰۵ — ژانویه ۲۰۲۷', w * 0.22, 62 * u, 17 * u, 500);
  c.fillStyle = '#141311'; c.fillRect(18 * u, 96 * u, w - 36 * u, 3 * u); c.fillRect(18 * u, 102 * u, w - 36 * u, u);
  T('تهران در حال سقوط', w / 2, 144 * u, 57 * u, 900);
  T('بازماندگان، آخرین اخبار را از رادیو گوش کنند', w / 2, 192 * u, 23 * u, 800, '#7a1013');
  // photograph: the city under smoke
  const x = 26 * u, y = 218 * u, W = w - 52 * u, H = 262 * u;
  c.save(); c.beginPath(); c.rect(x, y, W, H); c.clip();
  const g = c.createLinearGradient(0, y, 0, y + H);
  g.addColorStop(0, '#2b2a27'); g.addColorStop(0.6, '#77705f'); g.addColorStop(1, '#a3977b');
  c.fillStyle = g; c.fillRect(x, y, W, H);
  const r = rng(27);
  c.fillStyle = '#57534a'; c.beginPath(); c.moveTo(x, y + H * 0.62);
  for (let i = 0; i <= 14; i++) c.lineTo(x + (W * i) / 14, y + H * (0.42 + 0.13 * Math.sin(i * 1.3) + r() * 0.05));
  c.lineTo(x + W, y + H); c.lineTo(x, y + H); c.fill();
  for (let i = 0; i < 9; i++) { const sx = x + W * r(), sy = y + H * 0.7; for (let k = 0; k < 16; k++) { const q = k / 16, rad = (10 + q * 46) * u; const s = c.createRadialGradient(sx + q * 70 * u, sy - q * H * 0.75, 0, sx + q * 70 * u, sy - q * H * 0.75, rad); s.addColorStop(0, 'rgba(20,19,17,.34)'); s.addColorStop(1, 'rgba(20,19,17,0)'); c.fillStyle = s; c.fillRect(x, y, W, H); } }
  c.fillStyle = '#23211d';
  for (let i = 0; i < 34; i++) { const bw = (12 + r() * 24) * u, bh = H * (0.12 + r() * 0.3); c.fillRect(x + (W * i) / 34, y + H - bh, bw, bh); }
  // Milad tower, leaning
  c.save(); c.translate(x + W * 0.66, y + H); c.rotate(0.09);
  c.beginPath(); c.moveTo(-11 * u, 0); c.lineTo(-4 * u, -H * 0.66); c.lineTo(4 * u, -H * 0.66); c.lineTo(11 * u, 0); c.fill();
  c.beginPath(); c.ellipse(0, -H * 0.68, 19 * u, 13 * u, 0, 0, 7); c.fill(); c.fillRect(-1.5 * u, -H * 0.9, 3 * u, H * 0.2); c.restore();
  // Azadi arch
  c.beginPath(); c.moveTo(x + W * 0.16, y + H); c.quadraticCurveTo(x + W * 0.24, y + H * 0.8, x + W * 0.235, y + H * 0.6); c.lineTo(x + W * 0.365, y + H * 0.6); c.quadraticCurveTo(x + W * 0.36, y + H * 0.8, x + W * 0.44, y + H); c.lineTo(x + W * 0.36, y + H); c.quadraticCurveTo(x + W * 0.3, y + H * 0.66, x + W * 0.24, y + H); c.fill();
  c.fillStyle = 'rgba(214,192,140,.7)'; for (let i = 0; i < 26; i++) c.fillRect(x + r() * W, y + H * (0.72 + r() * 0.26), 2.4 * u, 3 * u);
  for (let i = 0; i < 2600; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,250,230,.07)' : 'rgba(0,0,0,.11)'; c.fillRect(x + r() * W, y + r() * H, 2 * u, 2 * u); }
  c.restore(); c.strokeStyle = '#141311'; c.lineWidth = 1.5 * u; c.strokeRect(x, y, W, H);
  T('آخرین تصویر ارسالی از برج میلاد، پیش از قطع برق سراسری', w / 2, 496 * u, 15 * u, 500);
  T('مترو پناهگاه نیست', w * 0.75, 532 * u, 25 * u, 900, '#141311', 'center', w * 0.44);
  T('فرکانس اضطراری: ۹۴ مگاهرتز', w * 0.25, 532 * u, 19 * u, 800, '#7a1013', 'center', w * 0.44);
  const col = (cx: number, lines: string[]) => lines.forEach((l, i) => T(l, cx, (564 + i * 23) * u, 15.5 * u, 500, '#26241f', 'right', w * 0.43));
  col(w * 0.965, ['مقام‌ها از مردم خواستند وارد', 'ایستگاه‌های خط ۱ نشوند. دست‌کم', 'چهل مسافر آخرین قطار تجریش', 'هنوز پیدا نشده‌اند.', 'شاهدان از مردی بسیار بلندقد', 'با جلیقه راه‌آهن می‌گویند.']);
  col(w * 0.475, ['پنجره‌ها را بپوشانید. شب‌ها', 'چراغ روشن نکنید و به صدایی', 'که از زیر زمین می‌آید', 'پاسخ ندهید.', 'این روزنامه از فردا', 'منتشر نخواهد شد.']);
  c.fillStyle = '#141311'; c.fillRect(w / 2, 520 * u, u, 178 * u);
  grime(c, w, h, 61, 0.9);
}
let paperUrl = '';
export function newspaperImage(): string {
  if (!paperUrl) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1434;
    drawPaper(c.getContext('2d')!, 1024, 1434);
    paperUrl = c.toDataURL('image/jpeg', 0.88);
  }
  return paperUrl;
}
export function litterTexture(): THREE.CanvasTexture {
  const S = 1024, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  c.save(); c.beginPath(); c.rect(0, 0, 512, 717); c.clip(); drawPaper(c, 512, 717); c.restore();
  // puff bag
  c.save(); c.translate(512, 0); c.beginPath(); c.rect(0, 0, 307, 512); c.clip();
  const g = c.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#c98a12'); g.addColorStop(0.5, '#c2500f'); g.addColorStop(1, '#8c1f10');
  c.fillStyle = g; c.fillRect(0, 0, 307, 512);
  c.fillStyle = '#b9b7ad'; c.fillRect(0, 0, 307, 24); c.fillRect(0, 488, 307, 24);
  c.fillStyle = '#e8dcae'; c.beginPath(); c.ellipse(153, 150, 128, 62, -0.12, 0, 7); c.fill();
  c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle';
  c.fillStyle = '#8c1414'; c.font = `900 82px ${FA}`; c.fillText('مزمز', 153, 150, 230);
  c.fillStyle = '#f4ecd0'; c.font = `800 52px ${FA}`; c.fillText('پفک نمکی', 153, 262, 260);
  const r = rng(12);
  for (let i = 0; i < 26; i++) { c.save(); c.translate(40 + r() * 230, 330 + r() * 130); c.rotate(r() * 6); c.fillStyle = ['#d99a2a', '#c97f1c', '#e2ad45'][i % 3]; c.beginPath(); c.ellipse(0, 0, 25, 10, 0, 0, 7); c.fill(); c.restore(); }
  grime(c, 307, 512, 8, 0.8); c.restore();
  // can label
  c.save(); c.translate(512, 512); c.beginPath(); c.rect(0, 0, 512, 205); c.clip();
  c.fillStyle = '#8e1216'; c.fillRect(0, 0, 512, 205);
  c.fillStyle = '#c9c9c2'; c.fillRect(0, 0, 512, 10); c.fillRect(0, 195, 512, 10);
  c.strokeStyle = '#d8d4c6'; c.lineWidth = 15; c.beginPath(); c.moveTo(0, 158); c.bezierCurveTo(130, 96, 230, 214, 512, 128); c.stroke();
  c.fillStyle = '#e7e2d2'; c.font = `900 66px ${FA}`; c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle';
  c.fillText('نوشابه', 128, 82); c.fillText('نوشابه', 384, 82);
  grime(c, 512, 205, 19, 0.8); c.restore();
  c.fillStyle = '#8f9492'; c.fillRect(838, 200, 186, 212); c.fillStyle = '#4a4f4e'; c.beginPath(); c.ellipse(931, 330, 26, 14, 0, 0, 7); c.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** four different pools, alpha-cut */
export function bloodTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const c = cv.getContext('2d')!, r = rng(404);
  for (let q = 0; q < 4; q++) {
    const ox = (q % 2) * 256 + 128, oy = (q >> 1) * 256 + 128;
    const blob = (x: number, y: number, s: number, a: number) => { c.fillStyle = `rgba(${30 + r() * 14},2,3,${a})`; c.beginPath(); for (let i = 0; i <= 18; i++) { const t = (i / 18) * 6.283, k = s * (0.82 + 0.3 * r()); c.lineTo(x + Math.cos(t) * k, y + Math.sin(t) * k); } c.fill(); };
    for (let i = 0; i < 15; i++) { const a = r() * 6.28, d = r() * 40; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 16 + r() * 30, 0.6); }
    for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = 45 + r() * 66; blob(ox + Math.cos(a) * d, oy + Math.sin(a) * d, 1 + r() * 6, 0.8); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** the notice on the hospital wall */
export function drawMemorial(c: CanvasRenderingContext2D, w: number, h: number) {
  const u = w / 512;
  const T = (t: string, y: number, size: number, weight: number, col = '#141412', max = w * 0.8) => { c.fillStyle = col; c.font = `${weight} ${size * u}px ${FA}`; c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle'; c.fillText(t, w / 2, y * u, max); };
  c.fillStyle = '#cfcaba'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#0c0c0c'; c.fillRect(0, 0, w, 30 * u); c.fillRect(0, h - 30 * u, w, 30 * u); c.fillRect(0, 0, 22 * u, h); c.fillRect(w - 22 * u, 0, 22 * u, h);
  c.strokeStyle = '#0c0c0c'; c.lineWidth = 2 * u; c.strokeRect(34 * u, 42 * u, w - 68 * u, h - 84 * u);
  // three tulips
  for (const [x, s, l] of [[-62, 0.82, -0.2], [0, 1.08, 0], [62, 0.82, 0.2]] as [number, number, number][]) {
    c.save(); c.translate(w / 2 + x * u, 190 * u); c.rotate(l); c.scale(s * u, s * u);
    c.strokeStyle = '#2c4a2e'; c.lineWidth = 5; c.beginPath(); c.moveTo(0, 20); c.quadraticCurveTo(-l * 40, 70, -l * 60, 112); c.stroke();
    c.fillStyle = '#365a38'; c.beginPath(); c.moveTo(-l * 50, 100); c.quadraticCurveTo(34, 62, 40, 26); c.quadraticCurveTo(12, 60, -l * 50, 100); c.fill();
    c.fillStyle = '#9c1218'; c.beginPath(); c.moveTo(0, 28); c.bezierCurveTo(-46, 22, -42, -34, -30, -58); c.quadraticCurveTo(-16, -40, 0, -66); c.quadraticCurveTo(16, -40, 30, -58); c.bezierCurveTo(42, -34, 46, 22, 0, 28); c.fill();
    c.fillStyle = 'rgba(60,0,4,.45)'; c.beginPath(); c.moveTo(0, 28); c.bezierCurveTo(-18, 6, -14, -36, 0, -66); c.bezierCurveTo(14, -36, 18, 6, 0, 28); c.fill();
    c.restore();
  }
  T('به یادِ', 350, 44, 600);
  T('جاویدنامان', 424, 84, 900, '#0c0c0c');
  T('۱۸ و ۱۹ دی', 518, 70, 900, '#9c1218');
  c.fillStyle = '#141412'; c.fillRect(w * 0.3, 572 * u, w * 0.4, 2 * u);
  T('نامشان را بلند بخوانید', 612, 27, 600);
  T('پرستاران و کارکنان شیفت شب', 654, 21, 500, '#3a3833');
  // damp, thumb marks, one torn corner
  const r = rng(1819);
  for (let i = 0; i < 30; i++) { const x = r() * w, y = r() * h, q = (14 + r() * 80) * u, g = c.createRadialGradient(x, y, 0, x, y, q); g.addColorStop(0, `rgba(58,44,22,${0.05 + r() * 0.13})`); g.addColorStop(1, 'rgba(58,44,22,0)'); c.fillStyle = g; c.fillRect(x - q, y - q, q * 2, q * 2); }
}
