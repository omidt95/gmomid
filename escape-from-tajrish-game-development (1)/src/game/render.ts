import * as THREE from 'three';
import { bloodTexture, litterTexture, smokeTexture, type Pbr, type TexName } from './textures';
import type { Lamp, Station } from './station';
import type { MatName, World } from './world';

export type Quality = 'low' | 'medium' | 'high';
export const QUALITY = {
  low: { tex: 256, lights: 3, shadow: 0, keyShadow: 0, reflect: 0, scale: 0.8, msaa: 0, bloom: false, fog: 14, dust: 90, far: 46 },
  medium: { tex: 512, lights: 5, shadow: 512, keyShadow: 0, reflect: 0.35, scale: 1, msaa: 2, bloom: true, fog: 26, dust: 200, far: 60 },
  high: { tex: 512, lights: 7, shadow: 1024, keyShadow: 512, reflect: 0.5, scale: 1.5, msaa: 4, bloom: true, fog: 40, dust: 320, far: 75 },
} as const;

/* ------------------------------------------------------------------ */
/* Wet floor reflections: one mirrored render for the player's storey   */
/* ------------------------------------------------------------------ */
export class Reflection {
  rt: THREE.WebGLRenderTarget;
  cam = new THREE.PerspectiveCamera();
  u = { tRefl: { value: null as THREE.Texture | null }, uReflMat: { value: new THREE.Matrix4() }, uReflY: { value: 0 }, uReflOn: { value: 0 } };
  private plane = new THREE.Plane();
  private q = new THREE.Vector4();
  private blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.blank.needsUpdate = true;
    this.u.tRefl.value = this.rt.texture;
  }
  patch(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uReflMat; varying vec4 vRefl; varying float vWy;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\n vec4 rwp = modelMatrix * vec4(transformed,1.0); vRefl = uReflMat * rwp; vWy = rwp.y;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tRefl; uniform float uReflY; uniform float uReflOn; varying vec4 vRefl; varying float vWy;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n float wetR = roughnessFactor; roughnessFactor = max(roughnessFactor, 0.46);')
        .replace('#include <opaque_fragment>', `
        if (uReflOn > 0.5 && abs(vWy - uReflY) < 0.06 && vRefl.w > 0.0) {
          float wet = 1.0 - smoothstep(0.08, 0.5, wetR);
          vec2 ruv = vRefl.xy / vRefl.w + normal.xy * vec2(0.018, 0.03) * (0.4 + wetR);
          float sp = 0.004 + wetR * 0.03;
          vec3 rc = texture2D(tRefl, ruv).rgb * 0.4 + texture2D(tRefl, ruv + vec2(0.0, sp)).rgb * 0.2 + texture2D(tRefl, ruv - vec2(0.0, sp)).rgb * 0.2
            + texture2D(tRefl, ruv + vec2(sp * 0.4, sp * 2.0)).rgb * 0.1 + texture2D(tRefl, ruv - vec2(sp * 0.4, sp * 2.0)).rgb * 0.1;
          float fr = 0.12 + 0.88 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          outgoingLight += min(rc, vec3(6.0)) * fr * mix(0.12, 0.95, wet);
        }
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'wet';
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, y: number, w: number, h: number) {
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const v = this.cam;
    const pos = cam.getWorldPosition(new THREE.Vector3());
    if (pos.y < y + 0.05) { this.u.uReflOn.value = 0; return; }
    const dir = cam.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    v.position.set(pos.x, 2 * y - pos.y, pos.z);
    v.up.set(up.x, -up.y, up.z).negate();
    v.lookAt(pos.x + dir.x, 2 * y - (pos.y + dir.y), pos.z + dir.z);
    v.near = cam.near;
    v.far = cam.far * 0.6;
    v.updateMatrixWorld();
    v.projectionMatrix.copy(cam.projectionMatrix);
    this.u.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // oblique near plane, so nothing under the floor leaks into the mirror
    this.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, y + 0.005, 0)).applyMatrix4(v.matrixWorldInverse);
    const c = new THREE.Vector4(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = v.projectionMatrix.elements;
    this.q.set((Math.sign(c.x) + p[8]) / p[0], (Math.sign(c.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    c.multiplyScalar(2 / c.dot(this.q));
    p[2] = c.x; p[6] = c.y; p[10] = c.z + 1; p[14] = c.w;
    this.u.uReflOn.value = 0;
    this.u.uReflY.value = y;
    const old = r.getRenderTarget();
    const au = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    // the floors sample this target, so unbind it while drawing into it
    this.u.tRefl.value = this.blank;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, v);
    this.u.tRefl.value = this.rt.texture;
    r.setRenderTarget(old);
    r.shadowMap.autoUpdate = au;
    this.u.uReflOn.value = 1;
  }
}

export function makeMaterials(t: Record<TexName, Pbr>, refl: Reflection): Record<MatName, THREE.MeshStandardMaterial> {
  const std = (p: Pbr | null, o: THREE.MeshStandardMaterialParameters, ns = 1) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
    if (p) {
      m.map = p.map; m.normalMap = p.normalMap; m.roughnessMap = p.roughnessMap;
      m.normalScale.set(ns, ns);
      m.roughness = 1;
    }
    return m;
  };
  const m = {
    concrete: std(t.concrete, {}),
    stone: std(t.stone, {}),
    paint: std(t.paint, {}),
    ceramic: std(t.ceramic, {}),
    panel: std(t.panel, {}),
    terrazzo: std(t.terrazzo, {}, 0.8),
    concfloor: std(t.concfloor, {}, 0.9),
    tilefloor: std(t.ceramic, { color: 0x8f9a98 }, 0.7),
    metal: std(t.metal, { metalness: 0.35 }, 0.5),
    matte: std(t.grain, {}, 0.6),
    dark: std(null, { roughness: 0.28, metalness: 0.2 }),
    cloth: std(t.grain, {}, 0.8),
  };
  for (const k of ['terrazzo', 'concfloor', 'tilefloor'] as const) refl.patch(m[k]);
  // fabric swallows light: without this, black wool turns beige under the torch
  m.cloth.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 0.1;'); };
  for (const [k, v] of Object.entries(m)) litPatch(v, k === 'cloth' ? 'cloth-lit' : ['terrazzo', 'concfloor', 'tilefloor'].includes(k) ? 'wet-lit' : 'lit');
  return m;
}

/* ------------------------------------------------------------------ */
/* Every fixture lights the station: each vertex remembers its three     */
/* strongest lamps, and a tiny texture carries their live brightness, so */
/* a flicker 60 m away still moves across the floor at no extra cost.    */
/* ------------------------------------------------------------------ */
export const lampTex = { value: null as THREE.DataTexture | null };
const POWER = { tube: 21, cage: 13, red: 6 };
export function bakeLamps(g: THREE.BufferGeometry, lamps: Lamp[], w: World) {
  const P = g.getAttribute('position'), N = g.getAttribute('normal');
  const W3 = new Float32Array(P.count * 3), I3 = new Float32Array(P.count * 3);
  g.computeBoundingBox();
  const B = g.boundingBox!, R = 15;
  const near = lamps.map((l, i) => ({ l, i })).filter(({ l }) => l.mode !== 'dead' && l.x > B.min.x - R && l.x < B.max.x + R && l.z > B.min.z - R && l.z < B.max.z + R);
  for (let v = 0; v < P.count; v++) {
    const nx = N.getX(v), ny = N.getY(v), nz = N.getZ(v);
    // step off the surface so walls do not shadow themselves
    const x = P.getX(v) + nx * 0.12, y = P.getY(v) + ny * 0.12, z = P.getZ(v) + nz * 0.12;
    const best: [number, number][] = [];
    for (const { l, i } of near) {
      const dx = l.x - x, dy = l.y - 0.15 - y, dz = l.z - z;
      const d = Math.hypot(dx, dy, dz);
      if (d > R) continue;
      const c = (dx * nx + dy * ny + dz * nz) / Math.max(d, 0.01);
      const win = 1 - (d / R) ** 2;
      const e = (Math.max(0, c * 0.82 + 0.18) / (0.9 + d ** 1.55) + 0.035 / (1 + d * 0.5)) * win * win * POWER[l.kind];
      if (e < 0.004 || (best.length === 3 && e <= best[2][0])) continue;
      if (!w.lit(l.x, l.y - 0.2, l.z, x, y, z)) continue;
      best.push([e, i]);
      best.sort((a, b) => b[0] - a[0]);
      if (best.length > 3) best.pop();
    }
    best.forEach(([e, i], k) => { W3[v * 3 + k] = e; I3[v * 3 + k] = i; });
  }
  g.setAttribute('aLw', new THREE.BufferAttribute(W3, 3));
  g.setAttribute('aLi', new THREE.BufferAttribute(I3, 3));
}
/** adds the baked term to a standard material, keeping any earlier patch */
function litPatch(m: THREE.MeshStandardMaterial, key: string) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r);
    s.uniforms.tLamp = lampTex;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLw; attribute vec3 aLi; uniform sampler2D tLamp; varying vec3 vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vLamp = texelFetch(tLamp, ivec2(int(aLi.x + .5), 0), 0).rgb * aLw.x + texelFetch(tLamp, ivec2(int(aLi.y + .5), 0), 0).rgb * aLw.y + texelFetch(tLamp, ivec2(int(aLi.z + .5), 0), 0).rgb * aLw.z;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLamp;')
      .replace('#include <opaque_fragment>', ' outgoingLight += vLamp * diffuseColor.rgb * 0.25;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => key;
}

/* ------------------------------------------------------------------ */
/* Lamps: ~100 fixtures share a handful of real point lights            */
/* ------------------------------------------------------------------ */
const COL = { tube: new THREE.Color(0.62, 0.93, 1), red: new THREE.Color(1, 0.06, 0.035), cage: new THREE.Color(1, 0.66, 0.34) };
interface Slot { light: THREE.PointLight; lamp: Lamp | null; f: number }

export class LightRig {
  slots: Slot[] = [];
  key: THREE.SpotLight | null = null;
  private keyLamp: Lamp | null = null;
  private keyF = 0;
  private tubes: THREE.InstancedMesh;
  private bulbs: THREE.InstancedMesh;
  private cones: THREE.InstancedMesh;
  private ti: Lamp[]; private bi: Lamp[]; private ci: Lamp[];
  private c = new THREE.Color();
  private lv: Float32Array;
  power = 1; // global mains voltage, 0..1
  emergency = false;
  constructor(scene: THREE.Object3D, public lamps: Lamp[], n: number, keyShadow: number) {
    this.lv = new Float32Array(lamps.length * 4);
    lampTex.value?.dispose();
    lampTex.value = new THREE.DataTexture(this.lv, lamps.length, 1, THREE.RGBAFormat, THREE.FloatType);
    lampTex.value.needsUpdate = true;
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 13, 1.5);
      scene.add(l);
      this.slots.push({ light: l, lamp: null, f: 0 });
    }
    if (keyShadow) {
      const k = new THREE.SpotLight(0xffffff, 0, 16, 1.25, 1, 1.5);
      k.castShadow = true;
      k.shadow.mapSize.set(keyShadow, keyShadow);
      k.shadow.bias = -0.002;
      k.shadow.normalBias = 0.03;
      k.shadow.camera.near = 0.3;
      scene.add(k, k.target);
      this.key = k;
    }
    this.ti = lamps.filter((l) => l.kind === 'tube');
    this.bi = lamps.filter((l) => l.kind !== 'tube');
    this.ci = lamps.filter((l) => l.mode !== 'dead' && l.kind !== 'red');
    const basic = () => new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    this.tubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 0.05, 0.11), basic(), this.ti.length);
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), basic(), this.bi.length);
    // a faint bloom of light around the fixture itself; never a visible shaft with an edge
    const cg = new THREE.PlaneGeometry(1, 1);
    const cm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vQ; varying vec3 vC;
        void main(){ vC = instanceColor; vQ = position.xy * 2.0; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); c.xyz *= 1.0 - 0.35 / max(1.0, length(c.xyz)); c.xy += position.xy * 2.6; vC *= smoothstep(0.8, 4.0, -c.z) * exp(c.z * 0.045); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vC;
        void main(){ float r = length(vQ); float a = exp(-r * r * 7.0) * smoothstep(1.0, 0.55, r); gl_FragColor = vec4(vC * a * 0.085, 1.0); }`,
    });
    this.cones = new THREE.InstancedMesh(cg, cm, this.ci.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    this.ti.forEach((l, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.axis === 'z' ? Math.PI / 2 : 0);
      this.tubes.setMatrixAt(i, m.compose(new THREE.Vector3(l.x, l.y - 0.0, l.z), q, new THREE.Vector3(1, 1, 1)));
      this.tubes.setColorAt(i, this.c.setRGB(0, 0, 0));
    });
    this.bi.forEach((l, i) => { this.bulbs.setMatrixAt(i, m.makeTranslation(l.x, l.y - 0.06, l.z)); this.bulbs.setColorAt(i, this.c); });
    this.ci.forEach((l, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.axis === 'z' ? Math.PI / 2 : 0);
      this.cones.setMatrixAt(i, m.compose(new THREE.Vector3(l.x, l.y - 0.05, l.z), q, new THREE.Vector3(1, 1, 1)));
      this.cones.setColorAt(i, this.c);
    });
    for (const im of [this.tubes, this.bulbs, this.cones]) { im.frustumCulled = false; scene.add(im); }
    this.cones.renderOrder = 5;
  }
  /** how bright a lamp wants to be right now */
  private want(l: Lamp, t: number, threat: THREE.Vector3 | null, chase: boolean) {
    if (l.mode === 'dead' || (l.needs && !this.emergency)) return 0;
    if (l.cut > 0) return 0;
    const n = (f: number, o = 0) => { const s = Math.sin(Math.floor(t * f) * 12.9898 + l.seed * 7.1 + o) * 43758.5; return s - Math.floor(s); };
    if (l.strobe > 0) return n(17) > 0.5 ? 1.35 : 0.02;
    let v = 1;
    if (l.kind === 'red') v = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6 + l.seed), 2);
    else {
      v *= this.power;
      if (l.mode === 'flick') v *= n(0.55) > 0.36 ? (n(23) > 0.12 ? 1 : 0.25) : n(14, 3) > 0.62 ? 0.9 : 0.03;
      else if (l.mode === 'dying') v *= n(0.4) > 0.5 ? 0.42 + 0.16 * n(20) : n(9, 5) > 0.75 ? 0.6 : 0.05;
      else v *= n(0.23) > 0.94 ? n(18) : 0.95 + 0.05 * Math.sin(t * 60 + l.seed);
      if (threat) {
        const d = Math.hypot(l.x - threat.x, (l.y - threat.y - 2) * 1.5, l.z - threat.z);
        const R = chase ? 13 : 9;
        if (d < R) v *= n(15, 9) > 0.3 + 0.5 * (1 - d / R) ? 0.8 : 0.06;
      }
    }
    return v;
  }
  update(dt: number, t: number, eye: THREE.Vector3, threat: THREE.Vector3 | null, chase: boolean) {
    for (const l of this.lamps) {
      if (l.strobe > 0) l.strobe -= dt;
      if (l.cut > 0) l.cut -= dt;
      const w = this.want(l, t, threat, chase);
      l.level += (w - l.level) * Math.min(1, dt * (w > l.level ? 40 : 24));
    }
    this.lamps.forEach((l, i) => { const k = COL[l.kind]; this.lv[i * 4] = k.r * l.level; this.lv[i * 4 + 1] = k.g * l.level; this.lv[i * 4 + 2] = k.b * l.level; });
    lampTex.value!.needsUpdate = true;
    const paint = (im: THREE.InstancedMesh, list: Lamp[], k: number, add: number) => {
      list.forEach((l, i) => im.setColorAt(i, this.c.copy(COL[l.kind]).multiplyScalar(l.level * k + add)));
      im.instanceColor!.needsUpdate = true;
    };
    paint(this.tubes, this.ti, 4.2, 0.03);
    paint(this.bulbs, this.bi, 5, 0.03);
    paint(this.cones, this.ci, 1, 0);

    // hand the real lights to the most relevant fixtures, fading on every swap
    const rank = this.lamps
      .filter((l) => l.mode !== 'dead' && (!l.needs || this.emergency))
      .map((l) => ({ l, d: Math.hypot(l.x - eye.x, (l.y - eye.y) * 1.8, l.z - eye.z) - (l.kind === 'red' ? 1 : 2) }))
      .filter((e) => e.d < 24)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.slots.length)
      .map((e) => e.l);
    const taken = new Set(this.slots.map((s) => s.lamp));
    const free = rank.filter((l) => !taken.has(l));
    for (const s of this.slots) {
      const keep = s.lamp && rank.includes(s.lamp);
      s.f += ((keep ? 1 : 0) - s.f) * Math.min(1, dt * 7);
      if (!keep && s.f < 0.04) { s.lamp = free.shift() ?? null; s.f = 0; if (s.lamp) { s.light.position.set(s.lamp.x, s.lamp.y - 0.7, s.lamp.z); s.light.color.copy(COL[s.lamp.kind]); } }
      s.light.intensity = s.lamp ? s.lamp.level * s.f * (s.lamp.kind === 'red' ? 2.6 : s.lamp.kind === 'cage' ? 3.6 : 5) : 0;
      if (this.key && s.lamp === this.keyLamp) s.light.intensity *= 0.45;
    }
    if (this.key) {
      let best: Lamp | null = null, bd = 13;
      for (const l of rank) {
        if (l.kind === 'red') continue;
        const d = Math.hypot(l.x - eye.x, (l.y - eye.y) * 1.8, l.z - eye.z) - (l === this.keyLamp ? 2.5 : 0);
        if (d < bd) { bd = d; best = l; }
      }
      this.keyF += ((best === this.keyLamp && best ? 1 : 0) - this.keyF) * Math.min(1, dt * 6);
      if (best !== this.keyLamp && this.keyF < 0.05) {
        this.keyLamp = best;
        if (best) {
          this.key.position.set(best.x, best.y - 0.12, best.z);
          this.key.target.position.set(best.x + 0.01, best.y - 5, best.z);
          this.key.target.updateMatrixWorld();
          this.key.color.copy(COL[best.kind]);
        }
      }
      this.key.intensity = this.keyLamp ? this.keyLamp.level * this.keyF * 13 : 0;
      this.key.castShadow = true;
    }
  }
  near(x: number, z: number, y: number, r: number) {
    return this.lamps.filter((l) => Math.hypot(l.x - x, l.z - z) < r && Math.abs(l.y - y) < 6.5);
  }
}

/* ------------------------------------------------------------------ */
/* Atmosphere: drifting fog banks, dust in the torch beam, particles     */
/* ------------------------------------------------------------------ */
export class Atmosphere {
  fog: THREE.InstancedMesh;
  dust: THREE.Points;
  sparks: THREE.Points;
  private banks: { x: number; y: number; z: number; s: number; v: number; r: number; a: number }[] = [];
  private sp: { p: THREE.Vector3; v: THREE.Vector3; life: number; kind: number }[] = [];
  private fu = { tex: { value: smokeTexture('smoke') }, uT: { value: 0 }, uTorch: { value: 0 }, uEye: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uRed: { value: 0 } };
  private si = 0;
  constructor(scene: THREE.Object3D, nFog: number, nDust: number) {
    const areas: [number, number, number, number, number, number][] = [[4, 34, 53, 59, -0.6, 0.45], [104, 134, 53, 59, -0.6, 0.45], [36, 102, 52.5, 56, -0.7, 0.3], [50, 90, 16, 34, 5.3, 0.13], [18, 48, 21.5, 23.5, 5.3, 0.13], [38, 60, 69.5, 71.5, -0.7, 0.18], [36, 102, 47, 65, 0.4, 0.12]];
    for (let i = 0; i < nFog; i++) {
      const a = areas[i % areas.length];
      this.banks.push({ x: a[0] + Math.random() * (a[1] - a[0]), z: a[2] + Math.random() * (a[3] - a[2]), y: a[4] + Math.random() * 0.8, s: 4 + Math.random() * 5, v: 0.12 + Math.random() * 0.25, r: Math.random() * 6, a: a[5] });
    }
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(this.banks.map((b) => b.a)), 1));
    const m = new THREE.ShaderMaterial({
      uniforms: this.fu, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute float aA; varying vec2 vUv; varying float vA; varying vec3 vP; varying float vD;
        void main(){ vUv = uv; vec4 c = modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.); float s = length(instanceMatrix[0].xyz); vec4 v = viewMatrix * c; float an = instanceMatrix[1].w; v.xy += position.xy * vec2(s, s * 0.5); vD = -v.z; vA = aA; vP = (inverse(viewMatrix) * v).xyz; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `uniform sampler2D tex; uniform float uTorch; uniform vec3 uEye; uniform vec3 uDir; uniform float uRed; varying vec2 vUv; varying float vA; varying vec3 vP; varying float vD;
        void main(){ float a = texture2D(tex, vUv).a * vA * smoothstep(0.6, 4.0, vD) * smoothstep(42.0, 18.0, vD);
        vec3 d = vP - uEye; float l = length(d); float cone = smoothstep(0.86, 0.98, dot(d / l, uDir)) * uTorch / (1.0 + l * l * 0.035);
        vec3 col = vec3(0.010, 0.017, 0.020) + vec3(0.03, 0.002, 0.001) * uRed + vec3(0.20, 0.22, 0.2) * cone;
        gl_FragColor = vec4(col, a); }`,
    });
    this.fog = new THREE.InstancedMesh(g, m, Math.max(1, nFog));
    this.fog.frustumCulled = false;
    this.fog.renderOrder = 6;
    const dp = new Float32Array(nDust * 3).map(() => Math.random() * 10);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: this.fu, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `uniform float uT; uniform vec3 uEye; uniform vec3 uDir; uniform float uTorch; varying float vB;
        void main(){ vec3 p = position + vec3(sin(uT*.13+position.y*3.)*.6, -uT*.05, cos(uT*.11+position.x*3.)*.6); p = mod(p - uEye, 10.0) - 5.0; vec3 w = uEye + p; float l = length(p);
        vB = (0.02 + smoothstep(0.86,0.99,dot(p/l,uDir))*uTorch/(0.6+l*l*.15)) * smoothstep(5.,3.,l) * smoothstep(.25,.7,l); vec4 v = viewMatrix * vec4(w,1.); gl_PointSize = clamp(9.0 / -v.z, 1.0, 5.0); gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying float vB; void main(){ float d = length(gl_PointCoord-.5); gl_FragColor = vec4(vec3(.75,.85,.85)*vB*smoothstep(.5,.0,d),1.); }`,
    }));
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 7;
    const N = 140;
    for (let i = 0; i < N; i++) this.sp.push({ p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3(), life: 0, kind: 0 });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    sg.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(N * 2), 2));
    this.sparks = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.fu,
      vertexShader: `attribute vec2 aK; varying vec2 vK; void main(){ vK = aK; vec4 v = viewMatrix * vec4(position,1.); gl_PointSize = clamp((aK.y > .5 ? 420.0*(1.4-aK.x) : 22.0) / -v.z, 1.0, 260.0); gl_Position = aK.x <= 0. ? vec4(9.) : projectionMatrix * v; }`,
      fragmentShader: `uniform sampler2D tex; varying vec2 vK; void main(){ if (vK.y > .5) { float a = texture2D(tex, gl_PointCoord).a * vK.x; gl_FragColor = vec4(vec3(.10,.125,.13)*a,1.); } else { float d = length(gl_PointCoord-.5); gl_FragColor = vec4(vec3(3.2,2.0,.8)*vK.x*smoothstep(.5,.1,d),1.); } }`,
    }));
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 8;
    scene.add(this.fog, this.dust, this.sparks);
    if (!nFog) this.fog.visible = false;
  }
  emit(x: number, y: number, z: number, n: number, kind: 0 | 1, vx = 0, vy = 0, vz = 0, spread = 2) {
    for (let i = 0; i < n; i++) {
      const s = this.sp[this.si = (this.si + 1) % this.sp.length];
      s.p.set(x, y, z);
      s.v.set(vx + (Math.random() - 0.5) * spread, vy + (Math.random() - 0.3) * spread, vz + (Math.random() - 0.5) * spread);
      s.life = 0.5 + Math.random() * 0.5;
      s.kind = kind;
    }
  }
  update(dt: number, t: number, eye: THREE.Vector3, dir: THREE.Vector3, torch: number, red: number) {
    this.fu.uT.value = t;
    this.fu.uTorch.value = torch;
    this.fu.uEye.value.copy(eye);
    this.fu.uDir.value.copy(dir);
    this.fu.uRed.value = red;
    const m = new THREE.Matrix4();
    this.banks.forEach((b, i) => { m.makeScale(b.s, b.s, b.s); m.setPosition(b.x + Math.sin(t * b.v * 0.4 + b.r) * 3, b.y, b.z + Math.cos(t * b.v * 0.3 + b.r) * 0.8); this.fog.setMatrixAt(i, m); });
    this.fog.instanceMatrix.needsUpdate = true;
    const p = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute;
    const k = this.sparks.geometry.getAttribute('aK') as THREE.BufferAttribute;
    this.sp.forEach((s, i) => {
      if (s.life > 0) {
        s.life -= dt * (s.kind ? 0.7 : 1);
        if (!s.kind) s.v.y -= 9 * dt; else s.v.multiplyScalar(1 - dt * 1.5);
        s.p.addScaledVector(s.v, dt);
      }
      p.setXYZ(i, s.p.x, s.p.y, s.p.z);
      k.setXY(i, Math.max(0, s.life), s.kind);
    });
    p.needsUpdate = k.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/* Post: bloom, ACES, vignette, chromatic aberration, grain              */
/* ------------------------------------------------------------------ */
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export class Post {
  private main: THREE.WebGLRenderTarget;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private sc = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  final: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, msaa: number, private bloom: boolean) {
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: msaa });
    this.a = new THREE.WebGLRenderTarget(4, 4, o);
    this.b = new THREE.WebGLRenderTarget(4, 4, o);
    const mk = (u: Record<string, THREE.IUniform>, f: string) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: f, depthTest: false, depthWrite: false });
    this.bright = mk({ t: { value: this.main.texture } }, 'uniform sampler2D t; varying vec2 vUv; void main(){ vec3 c = min(texture2D(t, vUv).rgb, vec3(12.0)); float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.7, 2.0, l), 1.0); }');
    this.blur = mk({ t: { value: null }, d: { value: new THREE.Vector2() } }, `uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb * .2; for (int i = 1; i < 6; i++) { float f = float(i); float w = .2 * exp(-f * f * .1); c += (texture2D(t, vUv + d * f * 1.6).rgb + texture2D(t, vUv - d * f * 1.6).rgb) * w; } gl_FragColor = vec4(c * .6, 1.0); }`);
    this.final = mk({
      t: { value: this.main.texture }, bl: { value: this.b.texture }, uB: { value: bloom ? 1 : 0 }, uT: { value: 0 }, uFear: { value: 0 }, uHurt: { value: 0 }, uGain: { value: 1 }, uFade: { value: 1 }, uRed: { value: 0 }, uAsp: { value: 1 },
    }, `uniform sampler2D t; uniform sampler2D bl; uniform float uB, uT, uFear, uHurt, uGain, uFade, uRed, uAsp; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0.0, 1.0); }
      void main(){
        vec2 c = vUv - .5; float r2 = dot(c * vec2(min(uAsp, 1.4), 1.0), c * vec2(min(uAsp, 1.4), 1.0));
        float tear = step(.985, h(vec2(floor(vUv.y * 46.), floor(uT * 13.)))) * uFear * uFear;
        vec2 uv = vUv + vec2(tear * .025, 0.) + c * sin(uT * 7.0) * .008 * uFear;
        vec2 ca = c * (.0012 + (uFear * .016 + uHurt * .02) * (0.25 + r2 * 2.));
        vec3 col = vec3(texture2D(t, uv + ca).r, texture2D(t, uv).g, texture2D(t, uv - ca).b);
        if (uB > .5) col += texture2D(bl, uv).rgb * .55;
        col *= uGain;
        col = aces(col * 1.15);
        float l = dot(col, vec3(.2126,.7152,.0722));
        col = mix(vec3(l), col, .88 - uFear * .3);
        col = mix(col * vec3(.86, 1.0, 1.05), col, smoothstep(0., .5, l));
        col += vec3(.0, .0016, .0024);
        float vg = smoothstep(.72 - uFear * .18, .12, r2 * 1.35);
        col *= mix(.22, 1., vg);
        col = mix(col, vec3(l * .5 + .12, 0., 0.) , (1. - vg) * clamp(uHurt * 1.2 + uRed, 0., .85));
        col = pow(max(col, 0.), vec3(1. / 2.2));
        col += (h(vUv * 917. + fract(uT) * 31.) - .5) * (.035 + uFear * .06);
        gl_FragColor = vec4(col * uFade, 1.0);
      }`);
    this.quad.frustumCulled = false;
    this.sc.add(this.quad);
  }
  size(w: number, h: number) {
    if (this.main.width === w && this.main.height === h) return;
    this.main.setSize(w, h);
    const bw = Math.max(4, w >> 2), bh = Math.max(4, h >> 2);
    this.a.setSize(bw, bh);
    this.b.setSize(bw, bh);
    this.final.uniforms.uAsp.value = w / h;
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.sc, this.cam);
  }
  render(scene: THREE.Scene, cam: THREE.Camera) {
    this.r.setRenderTarget(this.main);
    this.r.clear();
    this.r.render(scene, cam);
    if (this.bloom) {
      this.pass(this.bright, this.a);
      for (const k of [1, 2]) {
        this.blur.uniforms.t.value = this.a.texture;
        this.blur.uniforms.d.value.set(k / this.a.width, 0);
        this.pass(this.blur, this.b);
        this.blur.uniforms.t.value = this.b.texture;
        this.blur.uniforms.d.value.set(0, k / this.a.height);
        this.pass(this.blur, this.a);
      }
      this.final.uniforms.bl.value = this.a.texture;
    }
    this.pass(this.final, null);
  }
  dispose() {
    this.main.dispose(); this.a.dispose(); this.b.dispose();
    this.bright.dispose(); this.blur.dispose(); this.final.dispose();
    this.quad.geometry.dispose();
  }
}

/** Glass, signs, posters, scrawls, monitors and sleepers. */
export function buildExtras(st: Station, mats: Record<MatName, THREE.MeshStandardMaterial>, time: { value: number }) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, order = 0) => {
    const me = new THREE.Mesh(geo, m);
    me.renderOrder = order;
    me.receiveShadow = order === 0;
    g.add(me);
  };
  // printed things sit in the same baked light as the walls behind them
  const lit = (geo: THREE.BufferGeometry, m: THREE.MeshStandardMaterial, key: string, order = 0) => { bakeLamps(geo, st.lamps, st.world); litPatch(m, key); add(geo, m, order); };
  lit(st.litter.geometry(), new THREE.MeshStandardMaterial({ map: litterTexture(), color: 0x8c8c8c, roughness: 0.62, side: THREE.DoubleSide }), 'lit-litter');
  lit(st.blood.geometry(), new THREE.MeshStandardMaterial({ map: bloodTexture(), transparent: true, depthWrite: false, roughness: 0.16, polygonOffset: true, polygonOffsetFactor: -2 }), 'lit-blood', 1);
  add(st.mirror.geometry(), new THREE.MeshStandardMaterial({ color: 0x0b1214, roughness: 0.16, metalness: 0.55 }));
  const st1 = st.signs.texture();
  add(st.signBuf.geometry(), new THREE.MeshStandardMaterial({ map: st1, emissiveMap: st1, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.38 }));
  lit(st.posterBuf.geometry(), new THREE.MeshStandardMaterial({ map: st.posters.texture(), roughness: 0.75, vertexColors: true }), 'lit-poster');
  lit(st.scrawlBuf.geometry(), new THREE.MeshStandardMaterial({ map: st.scrawls.texture(), transparent: true, depthWrite: false, roughness: 0.4 }), 'lit-scrawl', 1);
  add(st.glass.geometry(), new THREE.MeshStandardMaterial({ color: 0x1c2b2d, transparent: true, opacity: 0.26, roughness: 0.12, metalness: 0.4, depthWrite: false }), 3);
  add(st.screens.geometry(), new THREE.ShaderMaterial({
    uniforms: { uT: time },
    vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float uT; varying vec2 vUv; varying vec3 vP; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main(){ float id = floor(vP.x * .8) + floor(vP.y * 1.6) * 5.; float roll = fract(uT * (.05 + h(vec2(id)) * .3)); vec2 q = floor(vUv * vec2(90., 60.));
      float n = h(q + floor(uT * 20.)); float d = abs(vUv.x - .5); float hall = smoothstep(.02, .3, d + (vUv.y - .5) * .4) * .35 + smoothstep(.25, .0, abs(vUv.y - .32)) * .2;
      float fig = smoothstep(.04, .0, abs(vUv.x - .5 - .22 * sin(uT * .07 + id))) * step(vUv.y, .7) * step(.3, vUv.y) * step(.6, h(vec2(id, floor(uT * .25))));
      float v = hall * (1. - fig) + n * .22; v += smoothstep(.06, .0, abs(vUv.y - roll)) * .3; v *= .7 + .3 * sin(vUv.y * 380.); v *= step(.06, h(vec2(floor(uT * 8.), id)));
      gl_FragColor = vec4(vec3(.24, .6, .62) * v * .5, 1.); }`,
  }));
  const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.12, 2.5), new THREE.MeshStandardMaterial({ color: 0x3a332c, roughness: 0.95 }), st.sleepers.length);
  st.sleepers.forEach((m, i) => sl.setMatrixAt(i, m));
  sl.receiveShadow = true;
  sl.frustumCulled = false;
  g.add(sl);
  void mats;
  return g;
}
