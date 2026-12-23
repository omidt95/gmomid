import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pbr } from './textures';
import type { Door, Hide, Station } from './station';
import type { Node } from './world';

/* ------------------------------------------------------------------ */
/* سوزن‌بان — The Switchman. 2.9 m tall, needle fingers, a railway vest  */
/* whose reflective tape is the first thing your torch will find.       */
/* ------------------------------------------------------------------ */

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));

function limb(len: number, r0: number, r1: number, knob: number, seed: number) {
  const g = new THREE.CylinderGeometry(r0, r1, len, 9, 9);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = 0.5 - y / len; // 0 top, 1 bottom
    const j = 1 + knob * (Math.exp(-((t / 0.09) ** 2)) + Math.exp(-(((t - 1) / 0.08) ** 2))) - 0.2 * Math.sin(t * Math.PI) + 0.13 * Math.sin(t * 19 + seed + Math.atan2(p.getZ(i), p.getX(i)) * 3);
    p.setX(i, p.getX(i) * j);
    p.setZ(i, p.getZ(i) * j);
  }
  g.translate(0, -len / 2, 0);
  g.computeVertexNormals();
  return g;
}

export interface Pose { lean: number; arms: number; reach: number; jaw: number; tilt: number; look: number; stoop: number }

export class Creature {
  root = new THREE.Group();
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private neck = new THREE.Group();
  head = new THREE.Group();
  private jaw = new THREE.Group();
  private arms: { s: THREE.Group; e: THREE.Group; w: THREE.Group; f: THREE.Group[] }[] = [];
  private legs: { h: THREE.Group; k: THREE.Group; a: THREE.Group }[] = [];
  private cables: THREE.Group[] = [];
  private tape: THREE.MeshStandardMaterial;
  private eye: THREE.MeshBasicMaterial;
  private phase = 0;
  private t = Math.random() * 50;
  private twitch = 0;
  private tw = new THREE.Vector3();
  pose: Pose = { lean: 0.25, arms: 0, reach: 0, jaw: 0, tilt: 0, look: 0, stoop: 0 };
  private cur: Pose = { ...this.pose };
  /** set on every footfall so the audio can place a step */
  stepped = false;

  constructor(skin: Pbr) {
    const flesh = new THREE.MeshStandardMaterial({ map: skin.map, normalMap: skin.normalMap, roughnessMap: skin.roughnessMap, color: 0x8b8680, metalness: 0.05 });
    const black = new THREE.MeshStandardMaterial({ color: 0x020202, roughness: 0.25 });
    const hole = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const needle = new THREE.MeshStandardMaterial({ color: 0x8d8f8d, roughness: 0.25, metalness: 0.85 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x5a1f08, roughness: 0.95, side: THREE.DoubleSide });
    this.tape = new THREE.MeshStandardMaterial({ color: 0xa9b0a8, roughness: 0.35, emissive: 0xcfe0d8, emissiveIntensity: 0, side: THREE.DoubleSide });
    this.eye = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.15) });
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => {
      const me = new THREE.Mesh(g, m);
      me.position.set(x, y, z);
      me.scale.set(sx, sy, sz);
      me.castShadow = true;
      p.add(me);
      return me;
    };
    const { hips, chest, neck, head, jaw } = this;
    this.root.add(hips);
    hips.position.y = 1.5;
    add(hips, new THREE.SphereGeometry(1, 12, 10), flesh, 0, 0, 0, 0.16, 0.12, 0.11);
    add(hips, limb(0.5, 0.085, 0.1, 0.1, 2), flesh, 0, 0.5, 0);
    chest.position.y = 0.42;
    hips.add(chest);
    add(chest, new THREE.SphereGeometry(1, 14, 12), black, 0, 0.26, 0, 0.15, 0.28, 0.1);
    for (let i = 0; i < 7; i++) {
      const r = 0.2 - Math.abs(i - 3) * 0.013;
      const rib = add(chest, new THREE.TorusGeometry(r, 0.013, 5, 18, Math.PI * 1.7), flesh, 0, 0.06 + i * 0.068, 0.012, 1, 0.68, 1);
      rib.rotation.set(Math.PI / 2 + 0.22, 0, Math.PI / 2 - Math.PI * 0.85);
    }
    for (let i = 0; i < 9; i++) add(chest, new THREE.ConeGeometry(0.022, 0.09, 5), flesh, 0, -0.28 + i * 0.1, -0.13 - Math.sin(i / 3) * 0.02).rotation.x = -1.4;
    const col = add(chest, limb(0.56, 0.035, 0.035, 0.4, 3), flesh, 0.28, 0.54, 0.02);
    col.rotation.z = -Math.PI / 2;
    // torn vest with reflective tape
    const vg = new THREE.CylinderGeometry(0.235, 0.25, 0.56, 22, 5, true, 0.45, Math.PI * 2 - 0.9);
    const vp = vg.getAttribute('position');
    for (let i = 0; i < vp.count; i++) {
      const y = vp.getY(i);
      if (y < -0.27) vp.setY(i, y - Math.abs(Math.sin(i * 7.3)) * 0.2);
      vp.setX(i, vp.getX(i) * (1 + 0.05 * Math.sin(i * 2.1)));
      vp.setZ(i, vp.getZ(i) * 0.72);
    }
    vg.computeVertexNormals();
    add(chest, vg, cloth, 0, 0.27, 0.005);
    for (const y of [0.1, 0.3]) add(chest, new THREE.CylinderGeometry(0.247, 0.252, 0.048, 22, 1, true, 0.5, Math.PI * 2 - 1.1), this.tape, 0, y, 0.005, 1.02, 1, 0.75);
    for (const s of [-1, 1]) add(chest, new THREE.BoxGeometry(0.045, 0.32, 0.012), this.tape, s * 0.13, 0.42, 0.168).rotation.x = -0.12;
    // neck, head, jaw
    neck.position.set(0, 0.55, 0.02);
    chest.add(neck);
    const nk = add(neck, limb(0.36, 0.045, 0.06, 0.25, 5), flesh);
    nk.rotation.x = Math.PI + 0.35;
    head.position.set(0, 0.33, 0.12);
    neck.add(head);
    const hg = new THREE.SphereGeometry(1, 26, 22);
    const hp = hg.getAttribute('position');
    for (let i = 0; i < hp.count; i++) {
      let x = hp.getX(i), y = hp.getY(i), z = hp.getZ(i);
      if (z > 0) {
        const socket = Math.exp(-(((Math.abs(x) - 0.36) / 0.2) ** 2) - ((y - 0.1) / 0.2) ** 2);
        const hollow = Math.exp(-((x / 0.34) ** 2) - ((y + 0.52) / 0.32) ** 2);
        z -= socket * 0.36 + hollow * 0.42;
      }
      x *= y < 0 ? 1 + y * 0.32 : 1;
      y *= y > 0 ? 1.08 : 1;
      hp.setXYZ(i, x * 0.118 * (1 + 0.03 * Math.sin(i)), y * 0.19, z * 0.15);
    }
    hg.computeVertexNormals();
    add(head, hg, flesh, 0, 0.05, 0);
    add(head, new THREE.SphereGeometry(1, 12, 10), hole, 0, -0.045, 0.054, 0.06, 0.075, 0.05);
    for (const s of [-1, 1]) {
      add(head, new THREE.SphereGeometry(1, 10, 8), hole, s * 0.043, 0.07, 0.093, 0.027, 0.03, 0.02);
      add(head, new THREE.SphereGeometry(s > 0 ? 0.0065 : 0.0048, 6, 6), this.eye, s * 0.043, 0.07, 0.113);
    }
    const tooth = new THREE.ConeGeometry(0.0042, 0.07, 4);
    for (let i = 0; i < 13; i++) {
      const a = (i / 12 - 0.5) * 2.3;
      const m = add(head, tooth, needle, Math.sin(a) * 0.052, -0.035 - (i % 3) * 0.004, 0.05 + Math.cos(a) * 0.058);
      m.rotation.set(Math.PI - 0.1, 0, Math.sin(i * 5) * 0.12);
    }
    jaw.position.set(0, -0.04, 0.01);
    head.add(jaw);
    const jg = new THREE.TorusGeometry(0.066, 0.013, 6, 16, Math.PI * 1.1);
    const jm = add(jaw, jg, flesh, 0, -0.05, 0.028, 0.9, 1.35, 1);
    jm.rotation.set(Math.PI / 2 + 0.2, 0, -Math.PI * 0.05);
    for (let i = 0; i < 11; i++) {
      const a = (i / 10 - 0.5) * 2.1;
      add(jaw, tooth, needle, Math.sin(a) * 0.05, -0.03, 0.045 + Math.cos(a) * 0.055).rotation.set(0.08, 0, Math.sin(i * 3) * 0.12);
    }
    // arms
    for (const s of [-1, 1]) {
      const S = new THREE.Group(), E = new THREE.Group(), Wr = new THREE.Group();
      S.position.set(s * 0.27, 0.52, 0);
      add(S, limb(0.64, 0.05, 0.036, 0.3, s), flesh);
      E.position.y = -0.64;
      S.add(E);
      add(E, limb(0.72, 0.042, 0.027, 0.35, s * 4), flesh);
      Wr.position.y = -0.72;
      E.add(Wr);
      add(Wr, new THREE.SphereGeometry(1, 8, 8), flesh, 0, -0.07, 0, 0.026, 0.09, 0.05);
      const f: THREE.Group[] = [];
      for (let i = 0; i < 5; i++) {
        const F = new THREE.Group();
        F.position.set(0, i === 4 ? -0.05 : -0.14, i === 4 ? 0.05 : (i - 1.5) * 0.027);
        const l = i === 4 ? 0.13 : 0.17;
        add(F, limb(l, 0.012, 0.008, 0.5, i), flesh);
        const n = add(F, new THREE.ConeGeometry(0.0072, 0.3 - Math.abs(i - 1.5) * 0.03, 5), needle, 0, -l - 0.13, 0);
        n.rotation.x = Math.PI;
        F.userData.b = i === 4 ? -0.7 : (i - 1.5) * -0.13;
        Wr.add(F);
        f.push(F);
      }
      chest.add(S);
      this.arms.push({ s: S, e: E, w: Wr, f });
    }
    // legs
    for (const s of [-1, 1]) {
      const h = new THREE.Group(), k = new THREE.Group(), a = new THREE.Group();
      h.position.set(s * 0.1, -0.03, 0);
      add(h, limb(0.74, 0.078, 0.045, 0.2, s * 2), flesh);
      k.position.y = -0.74;
      h.add(k);
      add(k, limb(0.7, 0.05, 0.027, 0.35, s * 3), flesh);
      a.position.y = -0.7;
      k.add(a);
      add(a, new THREE.SphereGeometry(1, 8, 6), flesh, 0, -0.015, 0.07, 0.036, 0.03, 0.14);
      hips.add(h);
      this.legs.push({ h, k, a });
    }
    // cables torn out of the tunnel wall, still attached
    for (let i = 0; i < 5; i++) {
      let p: THREE.Object3D = chest;
      for (let j = 0; j < 4; j++) {
        const g = new THREE.Group();
        g.position.set(j ? 0 : (i - 2) * 0.07, j ? -0.3 : 0.42 - (i % 2) * 0.14, j ? 0 : -0.13);
        const l = new THREE.CylinderGeometry(0.011, 0.01, 0.31, 5);
        l.translate(0, -0.15, 0);
        add(g, l, black);
        p.add(g);
        p = g;
        this.cables.push(g);
      }
    }
    this.weld();
    this.root.traverse((o) => { o.frustumCulled = false; });
  }

  /** one draw call per bone and material instead of one per tooth */
  private weld() {
    const bones: THREE.Object3D[] = [];
    this.root.traverse((o) => { if (!(o as THREE.Mesh).isMesh) bones.push(o); });
    for (const b of bones) {
      const by = new Map<THREE.Material, THREE.Mesh[]>();
      for (const c of b.children) {
        const m = c as THREE.Mesh;
        if (!m.isMesh) continue;
        const k = m.material as THREE.Material;
        by.set(k, [...(by.get(k) ?? []), m]);
      }
      for (const [mat, list] of by) {
        if (list.length < 2) continue;
        const geos = list.map((m) => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); });
        const g = mergeGeometries(geos);
        if (!g) continue;
        geos.forEach((x) => x.dispose());
        list.forEach((m) => { b.remove(m); m.geometry.dispose(); });
        const w = new THREE.Mesh(g, mat);
        w.castShadow = true;
        b.add(w);
      }
    }
  }

  update(dt: number, speed: number, tape: number, eyes: number) {
    this.t += dt;
    this.stepped = false;
    const P = this.cur;
    for (const k of Object.keys(P) as (keyof Pose)[]) P[k] = damp(P[k], this.pose[k], k === 'jaw' || k === 'reach' ? 11 : 6, dt);
    const before = Math.floor(this.phase / Math.PI);
    this.phase += speed * dt * (speed > 3.5 ? 1.75 : 2.15);
    if (Math.floor(this.phase / Math.PI) !== before) this.stepped = true;
    // stop-motion cadence: poses hold for a beat, then snap
    const q = speed > 3.5 ? 15 : 11;
    const ph = lerp(this.phase, Math.round(this.phase * (q / 9)) / (q / 9), 0.55);
    this.twitch -= dt;
    if (this.twitch < 0) {
      this.twitch = Math.random() < 0.3 ? 0.06 : 0.4 + Math.random() * 2.4;
      this.tw.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.8);
    } else this.tw.multiplyScalar(Math.exp(-dt * 5));
    const run = Math.min(1, speed / 4.6);
    const amp = Math.min(1, speed / 1.3) * (0.42 + run * 0.42);
    const st = P.stoop;
    const breathe = Math.sin(this.t * 1.7) * 0.02;
    this.hips.position.y = 1.5 - st * 0.42 - run * 0.1 + Math.abs(Math.cos(ph)) * 0.055 * amp;
    this.hips.rotation.set(P.lean * 0.45 + st * 0.35, Math.sin(ph) * 0.13 * amp, Math.sin(ph) * 0.06 * amp);
    this.chest.rotation.set(P.lean * 0.6 + st * 0.65 + breathe, -Math.sin(ph) * 0.2 * amp, Math.sin(this.t * 0.6) * 0.03);
    this.neck.rotation.set(-P.lean * 0.45 - st * 0.5 + 0.05, P.look * 0.4, P.tilt * 0.4);
    this.head.rotation.set(-P.lean * 0.4 - st * 0.35 + this.tw.x, P.look * 0.7 + this.tw.y, P.tilt * 0.8 + this.tw.z);
    this.jaw.rotation.x = P.jaw * 0.75;
    this.jaw.position.y = -0.04 - P.jaw * 0.045;
    this.legs.forEach((l, i) => {
      const s = Math.sin(ph + (i ? Math.PI : 0));
      const c = Math.cos(ph + (i ? Math.PI : 0));
      const bend = Math.max(0, c) * amp * 1.35;
      const sq = st * 0.85 + run * 0.28;
      l.h.rotation.set(-s * amp - P.lean * 0.45 - st * 0.35 - sq * 0.75, 0, (i ? 1 : -1) * 0.03);
      l.k.rotation.x = bend + sq * 1.35 + 0.06;
      l.a.rotation.x = -bend * 0.3 - sq * 0.4;
    });
    this.arms.forEach((a, i) => {
      const s = i ? 1 : -1;
      const sw = Math.sin(ph + (i ? 0 : Math.PI)) * amp;
      const r = P.reach, u = P.arms;
      a.s.rotation.set(-sw * 0.7 * (1 - r) - r * 1.5 - u * 0.75 - P.lean * 0.6 - st * 0.5, 0, s * (0.1 + u * 0.3 + r * 0.06) + this.tw.z * 0.15);
      a.e.rotation.x = -0.18 - run * 0.55 * (1 - r) - u * 0.9 - r * 0.25 - Math.max(0, sw) * 0.4;
      a.w.rotation.set(r * 0.5 + u * 0.5, 0, Math.sin(this.t * 2 + i) * 0.06);
      a.f.forEach((f, k) => {
        f.rotation.x = f.userData.b * (1 + r * 1.3 + u);
        f.rotation.z = s * (0.06 + 0.12 * Math.sin(this.t * (2.3 + k * 0.4) + k * 1.7 + i) - r * 0.35);
      });
    });
    this.cables.forEach((c, i) => c.rotation.set(-0.1 + run * -0.35 + Math.sin(this.t * 1.9 + i) * 0.07 + (i % 4 ? 0 : 0.2 - P.lean * 0.8 - st), 0, Math.sin(this.t * 1.3 + i * 2) * 0.08));
    this.tape.emissiveIntensity = tape;
    this.eye.color.setRGB(1.6 * eyes, 1.5 * eyes, 1.15 * eyes);
  }
}

/* ------------------------------------------------------------------ */

export type AIState = 'dormant' | 'patrol' | 'listen' | 'investigate' | 'chase' | 'lost' | 'search' | 'attack' | 'recover';
export interface Prey {
  x: number; y: number; z: number; eye: number;
  vx: number; vz: number;
  crouch: boolean; torch: boolean; lit: number;
  hidden: Hide | null;
  /** 0..1 how much the player is fidgeting inside a locker */
  stir: number;
  dirX: number; dirZ: number;
}
export interface Hooks {
  openDoor(d: Door): void;
  spotted(): void;
  lostSight(): void;
  caught(fromHide: boolean): void;
  scratched(): void;
  lunge(): void;
  growl(kind: 'alert' | 'sniff' | 'click'): void;
  rattle(d: Door): void;
}

export class Enemy {
  body: Creature;
  state: AIState = 'dormant';
  x = 8; y = -1; z = 56;
  yaw = 0;
  speed = 0;
  awareness = 0;
  /** 0..1, grows with story progress */
  aggression = 0;
  /** 0..1, hidden leniency after repeated deaths in the same chapter */
  mercy = 0;
  private path: Node[] = [];
  private pi = 0;
  private reached = true;
  private repath = 0;
  private wait = 0;
  private tx = 0; private tz = 0;
  private lastX = 0; private lastZ = 0; private lastY = 0;
  private unseen = 0;
  private sees = false;
  private seenHide = 0;
  private atkT = 0;
  private atkHide = false;
  private struck = false;
  private doorT = 0;
  private stall = 0;
  private stallX = 0; private stallZ = 0;
  private queue: { x: number; z: number; y: number; hide?: Hide }[] = [];
  private sniff: Hide | null = null;
  private pressure = 0.4;
  private surge = 1; private surgeT = 0;
  private clickT = 4;
  private sweep = 0;
  chaseTime = 0;
  /** seconds during which he is allowed to board the train */
  trainT = 0;
  /** seconds of scripted peace: he neither listens nor drifts closer */
  truce = 0;
  /** while the player needs the train he keeps his platform visits short */
  roam = false;
  private floorT = 0;
  private upstairs = false;
  private floorLimit = 45;
  private recent: number[] = [];
  /** he watched the player crawl into the current hiding place */
  private sawHide = false;
  private sweepTrain = false;
  /** he caught sight of someone inside the carriages and has not checked them yet */
  private spotted = 0;
  private rush = false;

  constructor(private st: Station, skin: Pbr, private hooks: Hooks) {
    this.body = new Creature(skin);
    this.body.root.visible = false;
  }
  private pass = (i: number) => {
    const d = this.st.doors[i];
    return d.open || !d.lock;
  };
  static inTrain(x: number, z: number) { return x > 49.9 && x < 98.1 && z > 56.5 && z < 59.88; }
  /** the player just hid: did he see it happen? */
  onHide(h: Hide) {
    if (h.seat) this.sawHide = this.seenHide > 0.6 && Enemy.inTrain(this.x, this.z) && Math.hypot(h.x - this.x, h.z - this.z) < 6;
    else this.sawHide = this.seenHide > 0;
  }
  /** scripted: send him elsewhere and leave the player alone for a while */
  calm(x: number, z: number, y: number, t: number) {
    this.place(x, z, y);
    this.state = 'patrol';
    this.wait = t; // he stands and listens to the tunnel until the peace is over
    this.truce = t;
    this.queue = [];
    this.sniff = null;
  }
  place(x: number, z: number, y: number) {
    this.x = x; this.z = z; this.y = this.st.world.heightNav(x, z, y);
    this.path = []; this.pi = 0; this.speed = 0;
    this.pressure = 0.1; this.awareness = 0;
  }
  wake() {
    if (this.state !== 'dormant') return;
    this.state = 'patrol';
    this.wait = 0.2;
    this.path = [];
    this.body.root.visible = true;
  }
  sleep() {
    this.state = 'dormant';
    this.body.root.visible = false;
    this.awareness = 0;
  }
  dist(p: Prey) { return Math.hypot(p.x - this.x, (p.y - this.y) * 1.4, p.z - this.z); }

  private go(x: number, z: number, y: number) {
    this.tx = x; this.tz = z;
    // the train is off limits unless something drew him in; if he is inside he may always walk out
    const shut = this.trainT <= 0 && !Enemy.inTrain(this.x, this.z);
    const r = this.st.world.path(this.x, this.z, this.y, x, z, y, this.pass, shut ? Enemy.inTrain : undefined);
    this.path = r.nodes;
    this.pi = Math.min(1, r.nodes.length);
    this.reached = r.reached;
    this.repath = 0;
    return r.reached;
  }
  forceChase(p: Prey) {
    this.wake();
    this.lastX = p.x; this.lastZ = p.z; this.lastY = p.y;
    this.unseen = 0;
    this.awareness = 1;
    this.setChase();
  }
  private setChase() {
    if (this.state === 'chase') return;
    this.state = 'chase';
    this.chaseTime = 0;
    this.repath = 9;
    this.unseen = 0;
    this.hooks.spotted();
  }
  /** a sound happened; radius is how far it carries */
  hear(x: number, y: number, z: number, radius: number) {
    if (this.state === 'dormant' || this.state === 'chase' || this.state === 'attack' || this.state === 'recover') return;
    if (this.truce > 0) return;
    // the carriage walls swallow soft steps; running rings through the whole platform
    if (Enemy.inTrain(x, z) && y > -0.4) { if (radius < 15) return; this.trainT = 28; }
    const d = Math.hypot(x - this.x, (y - this.y) * 1.7, z - this.z);
    const R = radius * (0.85 + this.aggression * 0.3 - this.mercy * 0.3);
    if (d > R) return;
    // already heading for something nearer in time and space: only refine it
    const err = d * 0.13;
    const nx = x + (Math.random() - 0.5) * 2 * err, nz = z + (Math.random() - 0.5) * 2 * err;
    this.awareness = Math.min(0.85, this.awareness + 0.12 + 0.3 * (1 - d / R));
    if (this.state === 'investigate') {
      if (Math.hypot(nx - this.tx, nz - this.tz) > 2.5) this.go(nx, nz, y);
      return;
    }
    this.lastX = nx; this.lastZ = nz; this.lastY = y;
    if (this.state !== 'listen') {
      this.state = 'listen';
      this.wait = 0.45 + Math.random() * 0.7;
      this.hooks.growl('click');
    }
  }

  private look(p: Prey, dt: number) {
    this.sees = false;
    const dx = p.x - this.x, dz = p.z - this.z;
    const d = Math.hypot(dx, p.y - this.y, dz);
    const chasing = this.state === 'chase';
    if (!p.hidden) {
      let range = (p.torch ? 18 : 8 + p.lit * 8) * (1 - this.mercy * 0.4);
      if (p.crouch) range *= 0.62;
      if (chasing) range = 32;
      const f = (dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw)) / Math.max(0.01, Math.hypot(dx, dz));
      const inCone = f > (chasing ? -0.3 : 0.25);
      const close = d < (p.crouch ? 1.3 : 2.3);
      const world = this.st.world;
      if ((d < range && inCone) || close) {
        const hy = Math.min(this.y + 2.35, world.headroomAt(this.x, this.z, this.y + 1.2) - 0.15);
        this.sees = world.clear(this.x, hy, this.z, p.x, p.y + p.eye, p.z, true, true) || (d < 12 && world.clear(this.x, hy, this.z, p.x, p.y + 0.5, p.z, true, true));
        // ducking under the window line hides you from anyone on the platform
        const aboard = p.y > -0.4 && Enemy.inTrain(p.x, p.z);
        if (p.crouch && aboard && !Enemy.inTrain(this.x, this.z)) this.sees = false;
        if (this.sees && aboard) { this.spotted = Math.min(1, this.spotted + dt * 2.2); this.lastX = p.x; this.lastZ = p.z; this.lastY = p.y; }
      }
      if (this.sees) {
        const rate = close || d < 4 ? 5 : 0.3 + 1.5 * (1 - d / range) + (p.torch ? 0.2 : 0);
        this.awareness = Math.min(1, this.awareness + rate * (0.8 + this.aggression * 0.5) * dt);
        if (this.awareness > 0.35 || chasing) { this.lastX = p.x; this.lastZ = p.z; this.lastY = p.y; }
      } else if (p.torch && !chasing && this.state === 'patrol' && d < 26) {
        // he follows light, not only shape: a beam crossing his path is enough
        const b = (-dx * p.dirX - dz * p.dirZ) / Math.max(0.01, Math.hypot(dx, dz));
        if (b > 0.93 && world.clear(this.x, this.y + 1.6, this.z, p.x, p.y + p.eye, p.z, true, true)) this.hear(p.x, p.y, p.z, 30);
      }
      this.seenHide = this.sees ? 0.9 : Math.max(0, this.seenHide - dt);
    }
    if (!this.sees) this.awareness = Math.max(0, this.awareness - dt * (chasing ? 0 : 0.13));
  }

  /** you ducked or hid after he saw you through the glass: he runs in and goes through the carriages */
  private boardTrain(p: Prey) {
    this.spotted = 0;
    this.planSearch(p);
    this.rush = true;
    this.wait = 0.05;
    this.hooks.growl('alert');
  }
  private planSearch(p: Prey) {
    this.queue = [];
    const w = this.st.world;
    this.sweepTrain = Enemy.inTrain(this.lastX, this.lastZ) && this.lastY > -0.4;
    if (this.sweepTrain) {
      // he walks the carriages end to end, stoops to listen, then leaves by the open door
      this.trainT = 60;
      if (!Enemy.inTrain(this.x, this.z)) this.rush = true;
      const from = this.lastX, dir = from > 74 ? -1 : 1;
      const xs = [from, from + dir * 8, from + dir * 18, from - dir * 5].filter((x) => x > 51 && x < 94.5);
      for (const x of xs) this.queue.push({ x, z: 58.1, y: 0 });
      this.queue.push({ x: 58, z: 62, y: 0 });
      this.state = 'search';
      this.wait = 0.3;
      this.path = [];
      return;
    }
    const hs = this.st.hides.filter((h) => !h.seat && Math.hypot(h.x - this.lastX, h.z - this.lastZ) < 10 && Math.abs(h.y - this.lastY) < 2);
    for (const h of hs) if (Math.random() < 0.55) this.queue.push({ x: h.x + h.dx, z: h.z + h.dz, y: h.y, hide: h });
    for (let i = 0; i < 9 && this.queue.length < 5; i++) {
      const a = Math.random() * 6.283, r = 3 + Math.random() * 9;
      const k = w.snap(this.lastX + Math.cos(a) * r, this.lastZ + Math.sin(a) * r, this.lastY);
      if (k < 0) continue;
      const n = w.node(k);
      if (Math.abs(n.h - this.lastY) < 2.6) this.queue.push({ x: n.x, z: n.z, y: n.h });
    }
    this.queue.sort(() => Math.random() - 0.5);
    // go through the way the player was last heading first
    const k = w.snap(this.lastX + p.vx * 1.6, this.lastZ + p.vz * 1.6, this.lastY);
    if (k >= 0) { const n = w.node(k); this.queue.unshift({ x: n.x, z: n.z, y: n.h }); }
    this.state = 'search';
    this.wait = 0.3;
    this.path = [];
  }

  private pickPatrol(p: Prey) {
    const want = lerp(38, 16 + this.mercy * 14, this.pressure);
    const c = this.st.patrol
      .map((q) => {
        const d = Math.hypot(q.x - p.x, (q.y - p.y) * 2, q.z - p.z);
        const own = Math.hypot(q.x - this.x, q.z - this.z);
        const seen = this.recent.indexOf(this.st.patrol.indexOf(q));
        // after a while on one storey he must go and look at the other one
        const wrong = this.floorT > (this.roam && !this.upstairs ? Math.min(12, this.floorLimit) : this.floorLimit) && q.y > 3 === this.upstairs ? 200 : 0;
        const near = this.truce > 0 && d < 34 ? 120 : 0;
        return { q, s: -Math.abs(d - want) * (wrong ? 1 : 0.75) - own * 0.12 - (own < 5 ? 30 : 0) - (seen >= 0 ? 26 - seen * 2 : 0) - wrong - near + Math.random() * 30 };
      })
      .sort((a, b) => b.s - a.s);
    for (let i = 0; i < 6 && i < c.length; i++) if (this.go(c[i].q.x, c[i].q.z, c[i].q.y)) { this.recent.unshift(this.st.patrol.indexOf(c[i].q)); this.recent.length = Math.min(this.recent.length, 9); return; }
  }

  /** move along the current path; true when finished */
  private follow(dt: number, target: number): boolean {
    const w = this.st.world;
    if (this.pi >= this.path.length) { this.speed = damp(this.speed, 0, 8, dt); return true; }
    const n = this.path[this.pi];
    // closed door ahead
    const di = this.path.slice(this.pi, this.pi + 3).find((q) => q.door >= 0 && !this.st.doors[q.door].open);
    if (di) {
      const d = this.st.doors[di.door];
      if (Math.hypot(d.x - this.x, d.z - this.z) < 1.5) {
        if (d.lock) { this.path = []; return true; }
        if (this.doorT === 0) this.hooks.rattle(d);
        this.doorT += dt;
        this.speed = damp(this.speed, 0, 12, dt);
        this.turn(d.x - this.x, d.z - this.z, 8, dt);
        if (this.doorT > (this.state === 'chase' ? 1.7 : 3.4)) { this.doorT = 0; this.hooks.openDoor(d); }
        return false;
      }
    } else this.doorT = 0;
    this.speed = damp(this.speed, target, target > this.speed ? 3.2 : 7, dt);
    let left = this.speed * dt;
    while (left > 0 && this.pi < this.path.length) {
      const m = this.path[this.pi];
      const dx = m.x - this.x, dz = m.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < 1e-3 || d <= left) { this.x = m.x; this.z = m.z; left -= d; this.pi++; } else {
        this.x += (dx / d) * left; this.z += (dz / d) * left; left = 0;
      }
    }
    const a = this.path[Math.min(this.pi, this.path.length - 1)] ?? n;
    if (Math.hypot(a.x - this.x, a.z - this.z) > 0.05) this.turn(a.x - this.x, a.z - this.z, 7, dt);
    this.y = damp(this.y, w.heightNav(this.x, this.z, this.y), 14, dt);
    return this.pi >= this.path.length;
  }
  private turn(dx: number, dz: number, k: number, dt: number) {
    const a = Math.atan2(dx, dz);
    let d = a - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-k * dt));
  }

  update(dt: number, p: Prey, tape: number) {
    if (this.state === 'dormant') return;
    const w = this.st.world;
    this.look(p, dt);
    const flat = Math.hypot(p.x - this.x, p.z - this.z);
    const dy = Math.abs(p.y - this.y);
    const ag = this.aggression;
    if (this.awareness >= 1 && !['chase', 'attack', 'recover'].includes(this.state) && !p.hidden) this.setChase();
    this.pressure = this.truce > 0 ? 0 : Math.min(1, this.pressure + dt / 170);
    this.truce = Math.max(0, this.truce - dt);
    this.trainT = Math.max(0, this.trainT - dt);
    if (this.y > 3 !== this.upstairs) { this.upstairs = this.y > 3; this.floorT = 0; this.floorLimit = this.upstairs ? 40 + Math.random() * 30 : 22 + Math.random() * 24; }
    this.floorT += dt;
    if (!p.hidden) this.sawHide = false;
    this.clickT -= dt;
    if (this.clickT < 0) {
      this.clickT = 5 + Math.random() * 11;
      if (this.state === 'patrol' || this.state === 'search') this.hooks.growl('click');
    }
    const ps = this.body.pose;
    ps.jaw = 0.05; ps.reach = 0; ps.arms = 0.1; ps.lean = 0.25; ps.tilt = Math.sin(this.sweep * 0.7) * 0.25; ps.look = 0;
    this.sweep += dt;

    if (this.spotted > 0.3 && !this.sees && this.truce <= 0 && ['patrol', 'listen', 'investigate', 'search'].includes(this.state) && !(this.state === 'search' && this.sweepTrain)) this.boardTrain(p);
    if (this.state === 'chase' && Enemy.inTrain(this.x, this.z)) this.spotted = 0;
    if (!this.sees) this.spotted = Math.max(0, this.spotted - dt * 0.05);

    switch (this.state) {
      case 'patrol': {
        if (this.wait > 0) {
          this.wait -= dt;
          this.speed = damp(this.speed, 0, 6, dt);
          ps.look = Math.sin(this.sweep * 1.1) * 1.1;
          if (this.wait <= 0) this.pickPatrol(p);
          break;
        }
        // now and then he simply stops, or doubles back
        if (Math.random() < dt * 0.035) { this.wait = 1.5 + Math.random() * 3; break; }
        if (this.follow(dt, 1.35 + ag * 0.45)) this.wait = 0.8 + Math.random() * 3.2;
        break;
      }
      case 'listen': {
        this.speed = damp(this.speed, 0, 10, dt);
        this.turn(this.lastX - this.x, this.lastZ - this.z, 3.5, dt);
        ps.tilt = 0.9;
        this.wait -= dt;
        if (this.wait <= 0) { this.state = 'investigate'; this.go(this.lastX, this.lastZ, this.lastY); }
        break;
      }
      case 'investigate': {
        ps.lean = 0.4;
        if (this.follow(dt, 2.5 + ag * 0.6)) this.planSearch(p);
        break;
      }
      case 'chase': {
        this.chaseTime += dt;
        ps.lean = 0.62; ps.arms = 0.6; ps.jaw = 0.55 + 0.3 * Math.sin(this.sweep * 9);
        this.surgeT -= dt;
        if (this.surgeT < 0) { this.surge = this.surge < 0.9 ? 1.03 + Math.random() * 0.05 : Math.random() < 0.45 ? 0.68 : 1; this.surgeT = this.surge < 0.9 ? 0.45 : 1.4 + Math.random() * 2.6; }
        if (this.sees) this.trainT = Math.max(this.trainT, 14);
        if (p.hidden && this.sawHide) {
          // he watched you climb in
          const h = p.hidden;
          this.repath += dt;
          if (this.repath > 0.4) this.go(h.x + h.dx * 0.95, h.z + h.dz * 0.95, h.y);
          this.follow(dt, 4.2);
          if (Math.hypot(h.x + h.dx * 0.95 - this.x, h.z + h.dz * 0.95 - this.z) < 1) this.strike(true);
          break;
        }
        if (this.sees) this.unseen = 0;
        else this.unseen += dt;
        if (this.unseen > 0 && this.unseen < 0.9 && !p.hidden) { this.lastX = p.x; this.lastZ = p.z; this.lastY = p.y; }
        this.repath += dt;
        if (this.repath > (flat < 6 ? 0.18 : 0.38)) this.go(this.lastX, this.lastZ, this.lastY);
        const done = this.follow(dt, (4.35 + ag * 0.45 - this.mercy * 0.6) * this.surge);
        if (this.sees && flat < 1.65 && dy < 1.5) { this.strike(false); break; }
        if ((done && this.unseen > 0.4) || this.unseen > 5.5 || (done && !this.reached && this.unseen > 0.4)) {
          this.state = 'lost';
          this.wait = 1.1 + Math.random() * 0.9;
          this.pressure = 0.55;
          this.hooks.lostSight();
        }
        break;
      }
      case 'lost': {
        this.speed = damp(this.speed, 0, 8, dt);
        this.awareness = Math.min(this.awareness, 0.75);
        ps.look = Math.sin(this.sweep * 3.1) * 1.4; ps.lean = 0.1; ps.jaw = 0.4;
        this.wait -= dt;
        if (this.wait <= 0) this.planSearch(p);
        break;
      }
      case 'search': {
        ps.lean = 0.45;
        // under a seat you are safe while you stay still and dark
        if (p.hidden?.seat && Enemy.inTrain(this.x, this.z) && flat < 2.3 && (p.stir > 0.55 || p.torch)) { this.strike(true); break; }
        if (this.wait > 0) {
          this.wait -= dt;
          this.speed = damp(this.speed, 0, 8, dt);
          if (this.sweepTrain) { ps.lean = 0.8; ps.tilt = Math.sin(this.sweep * 1.7) * 0.7; }
          if (this.sniff) {
            this.turn(this.sniff.x - this.x, this.sniff.z - this.z, 5, dt);
            ps.lean = 0.75; ps.tilt = Math.sin(this.sweep * 2) * 0.6;
            if (p.hidden === this.sniff && (p.stir > 0.55 || p.torch)) { this.strike(true); break; }
          } else ps.look = Math.sin(this.sweep * 1.9) * 1.3;
          if (this.wait <= 0) {
            this.sniff = null;
            const q = this.queue.shift();
            if (!q) { this.rush = false; this.state = 'patrol'; this.wait = 0.5; this.pressure = 0.12; if (this.sweepTrain) { this.sweepTrain = false; this.trainT = 0; this.floorT = 999; } break; }
            this.go(q.x, q.z, q.y);
            this.sniff = q.hide ?? null;
          }
          break;
        }
        if (this.rush && Enemy.inTrain(this.x, this.z) && Math.hypot(this.x - this.lastX, this.z - this.lastZ) < 3.5) this.rush = false;
        if (this.follow(dt, this.rush ? 4.5 : 2 + ag * 0.5)) {
          if (this.sniff && Math.hypot(this.sniff.x - this.x, this.sniff.z - this.z) < 1.9) { this.wait = 2.4 + Math.random() * 1.8; this.hooks.growl('sniff'); } else { this.sniff = null; this.wait = 0.7 + Math.random() * 1.6; if (this.sweepTrain && Enemy.inTrain(this.x, this.z)) this.hooks.growl('sniff'); }
        }
        break;
      }
      case 'attack': {
        this.atkT += dt;
        this.speed = damp(this.speed, this.atkT < 0.4 && !this.atkHide ? 3.4 : 0, 9, dt);
        ps.lean = 0.7; ps.reach = this.atkT < 0.2 ? 0 : 1; ps.arms = this.atkT < 0.2 ? 1.3 : 0.2; ps.jaw = 1;
        this.turn(p.x - this.x, p.z - this.z, 12, dt);
        if (!this.atkHide && flat > 1.1) {
          const nx = this.x + Math.sin(this.yaw) * this.speed * dt, nz = this.z + Math.cos(this.yaw) * this.speed * dt;
          const k = w.snap(nx, nz, this.y);
          if (k >= 0 && Math.hypot(w.node(k).x - nx, w.node(k).z - nz) < 0.5) { this.x = nx; this.z = nz; }
        }
        if (this.atkT > 0.44 && !this.struck) {
          this.struck = true;
          if (this.atkHide || (flat < 1.85 && dy < 1.6)) this.hooks.caught(this.atkHide);
          else if (flat < 2.9 && dy < 1.6) this.hooks.scratched();
        }
        if (this.atkT > 0.75) { this.state = 'recover'; this.wait = 1.15; }
        break;
      }
      case 'recover': {
        this.speed = damp(this.speed, 0, 9, dt);
        ps.lean = 0.9; ps.tilt = 0.7;
        this.wait -= dt;
        if (this.wait <= 0) { this.state = 'chase'; this.repath = 9; this.unseen = 0; }
        break;
      }
    }

    // never stay wedged: if a moving creature makes no progress, plan again
    this.stall += dt;
    if (this.stall > 2.5) {
      if (this.speed > 0.8 && Math.hypot(this.x - this.stallX, this.z - this.stallZ) < 0.25) { this.path = []; this.pi = 0; }
      this.stall = 0; this.stallX = this.x; this.stallZ = this.z;
    }
    const room = w.headroomAt(this.x, this.z, this.y + 1.2) - this.y;
    ps.stoop = Math.max(0, Math.min(1.1, (3.05 - room) / 0.9));
    this.body.root.position.set(this.x, this.y, this.z);
    this.body.root.rotation.y = this.yaw;
    const chase = this.state === 'chase' || this.state === 'attack';
    this.body.update(dt, this.speed, tape, chase ? 1.5 : 0.55);
  }
  private strike(fromHide: boolean) {
    this.state = 'attack';
    this.atkT = 0;
    this.struck = false;
    this.atkHide = fromHide;
    this.hooks.lunge();
  }
}
