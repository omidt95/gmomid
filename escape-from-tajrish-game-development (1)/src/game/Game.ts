import * as THREE from 'three';
import { CineSound, Sound } from './audio';
import { Ending } from './cutscene';
import { Creature, Enemy, type Prey } from './enemy';
import { Input, Player } from './player';
import { Atmosphere, buildExtras, LightRig, makeMaterials, Post, QUALITY, Reflection, type Quality } from './render';
import { Sculpt, Station, type Door, type Hide, type Lamp, type V3 } from './station';
import { ITEMS, NOTES, OBJECTIVES, type Note } from './story';
import { EN, FA, makeTextures, newspaperImage, smokeTexture, type Pbr, type TexName } from './textures';

export type Phase = 'boot' | 'error' | 'gate' | 'menu' | 'playing' | 'paused' | 'note' | 'map' | 'dying' | 'gameover' | 'cutscene' | 'ended' | 'off';
export interface Settings { master: number; music: number; sfx: number; sens: number; invert: boolean; bright: number; quality: Quality; fpsCap: 0 | 30 | 60; showFps: boolean; cues: boolean; /** unset until the player says what is in their hand */ pointer?: 'mouse' | 'pad' }
export const DEFAULTS: Settings = { master: 0.9, music: 0.8, sfx: 0.9, sens: 1, invert: false, bright: 1, quality: 'medium', fpsCap: 0, showFps: false, cues: true };
export interface UI {
  phase: Phase; load: number; loadText: string; error: string;
  objective: { n: number; total: number; text: string } | null; objKey: number;
  zone: string; zoneKey: number;
  prompt: { label: string; hold: number } | null;
  stamina: number; health: number; torch: boolean; hasTorch: boolean; crouch: boolean; sprint: boolean; hidden: boolean;
  items: string[]; danger: 0 | 1 | 2 | 3; sub: string; subKey: number; note: Note | null;
  hasSave: boolean; saved: number; fps: number; touch: boolean; reason: string; stats: { time: number; notes: number; deaths: number }; hint: string;
  /** key guide on screen */
  help: boolean;
  /** last footstep of the creature: screen bearing and strength */
  cue: { a: number; v: number; key: number; close: boolean } | null;
  /** hiding under a seat rather than in a locker */
  under: boolean;
}
interface Save { v: 2; flags: string[]; open: string[]; pos: V3; yaw: number; health: number; time: number; deaths: number; torch: boolean }
interface Spot { id: string; pos: THREE.Vector3; label: () => string | null; act: () => void; hold?: number; r?: number }

const SAVE = 'eft.save.v2';
const CONF = 'eft.settings.v1';
/** inside the driver's cab: where every failed run for the stairs starts again */
const CAB: { pos: V3; yaw: number } = { pos: [96.3, 0.01, 58.1], yaw: Math.PI };
const load = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; } catch { return null; } };
const store = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
/** closed rooms where the station's noise falls away */
const ROOMS = new Set<string>(['toilet', 'closet', 'control', 'staff', 'aid', 'storage', 'power', 'pump', 'lift']);
const R = Math.random;
const coarse = () => matchMedia('(pointer: coarse)').matches;

export class Game {
  ui: UI = {
    phase: 'boot', load: 0, loadText: '', error: '', objective: null, objKey: 0, zone: '', zoneKey: 0, prompt: null, stamina: 100, health: 100, torch: false, hasTorch: false,
    crouch: false, sprint: false, hidden: false, items: [], danger: 0, sub: '', subKey: 0, note: null, hasSave: false, saved: 0, fps: 0, touch: false, reason: '', stats: { time: 0, notes: 0, deaths: 0 }, hint: '', help: false, cue: null, under: false,
  };
  settings: Settings = { master: 0.9, music: 0.8, sfx: 0.9, sens: 1, invert: false, bright: 1, quality: coarse() ? 'low' : 'medium', fpsCap: 0, showFps: false, cues: true, ...(load<Partial<Settings>>(CONF) ?? {}) };
  input!: Input;
  sound = new Sound();
  private subs = new Set<() => void>();
  private snap = '';
  private emitT = 0;

  private r!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private cam = new THREE.PerspectiveCamera(72, 1, 0.05, 75);
  private tex!: Record<TexName, Pbr>;
  private skin!: Pbr;
  private st!: Station;
  private rig!: LightRig;
  private air!: Atmosphere;
  private post!: Post;
  private refl!: Reflection;
  private torch = new THREE.SpotLight(0xf3ecd2, 0, 34, 0.56, 0.85, 1.5);
  private spill = new THREE.PointLight(0xcfd9d0, 0, 7, 1.6);
  private aura = new THREE.PointLight(0x7fa3ad, 0.32, 5.5, 1.2);
  private faceLight = new THREE.PointLight(0xbfd8d8, 0, 3.4, 1.5);
  private hemi = new THREE.HemisphereLight(0x64858f, 0x1a1512, 0.34);
  private hand = new THREE.Group();
  private handQ = new THREE.Quaternion();
  private shaderTime = { value: 0 };
  private mats!: Record<string, THREE.Material>;
  private q: (typeof QUALITY)[Quality] = QUALITY.medium;
  private sceneQuality: Quality = 'medium';

  player!: Player;
  enemy!: Enemy;
  private ghost!: Creature;
  private gh = { on: false, t: 0, dur: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), speed: 0, end: null as (() => void) | null };
  private flags = new Set<string>();
  private spots: Spot[] = [];
  private picks = new Map<string, THREE.Object3D>();
  private lever!: THREE.Object3D;
  private fuseObj!: THREE.Object3D;
  private box!: THREE.Object3D;
  private cart!: THREE.Object3D;
  private boxT = -1;
  private cartT = -1;
  private glints: THREE.Sprite[] = [];

  private t = 0;
  private played = 0;
  private deaths = 0;
  private torchOn = false;
  private useT = 0;
  private useId = '';
  private fear = 0;
  private hurtFx = 0;
  private shake = 0;
  private fade = 0;
  private power = 1;
  private powerT = 30;
  private outT = 0;
  private hazT = 0;
  private railT = 0;
  private hintT = 0;
  private spookT = 40;
  private subT = 0;
  private zoneT = 0;
  private safeT = 0;
  private safe: { pos: V3; yaw: number } = { pos: [62.4, 0, 48.2], yaw: Math.PI };
  private later: { t: number; f: () => void }[] = [];
  private dieT = 0;
  private dieBy = false;
  private fails = 0;
  private failStep = -1;
  private dieYaw = 0;
  private dieAt = new THREE.Vector3();
  private headstart = 0;
  private fovK = 0;
  private floorY = 0;
  private ending: Ending | null = null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private frames = 0;
  private fpsT = 0;
  private slow = 0;
  private res = 1;
  private noteFrom: Phase = 'playing';

  /* ================= boot ================= */

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  get = () => this.ui;
  private patch(p: Partial<UI>) { this.ui = { ...this.ui, ...p }; this.subs.forEach((f) => f()); }

  async mount(host: HTMLElement) {
    const say = async (load: number, loadText: string) => { this.patch({ load, loadText }); await new Promise((r) => setTimeout(r, 20)); };
    try {
      await say(0.05, 'باز کردن درها');
      this.r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    } catch {
      this.patch({ phase: 'error', error: 'مرورگر شما WebGL را فعال نکرده است. شتاب سخت‌افزاری را در تنظیمات Chrome یا Edge روشن کنید و صفحه را دوباره باز کنید.' });
      return;
    }
    try {
      const r = this.r;
      // no hardware acceleration: start on Low unless the player already chose
      const gl = r.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      if (!load(CONF) && /swiftshader|llvmpipe|software|basic render/i.test(gpu)) this.settings = { ...this.settings, quality: 'low' };
      r.toneMapping = THREE.NoToneMapping;
      r.shadowMap.type = THREE.PCFShadowMap;
      r.info.autoReset = true;
      r.domElement.className = 'absolute inset-0 h-full w-full touch-none select-none outline-none';
      host.appendChild(r.domElement);
      r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.patch({ phase: 'error', error: 'کارت گرافیک ارتباط را قطع کرد. پیشرفت شما ذخیره است؛ صفحه را دوباره باز کنید.' }); });
      this.input = new Input(r.domElement, {
        pause: () => { if (this.ui.phase === 'playing') this.pause(); },
        esc: () => { if (this.ui.phase === 'playing') this.pause(); else if (this.ui.phase === 'paused') this.resume(); else if (this.ui.phase === 'note') this.closeNote(); else if (this.ui.phase === 'map') this.closeMap(); },
        map: () => { if (this.ui.phase === 'playing') this.openMap(); else if (this.ui.phase === 'map') this.closeMap(); },
        help: () => this.toggleHelp(),
        pad: () => { this.setSettings({ pointer: 'pad' }); this.say('تاچ‌پد با کلید نگه‌داشته قفل می‌شود. از حالا W را یک بار بزن تا راه بروی، دوباره بزن تا بایستی.', 8); },
        touch: () => this.patch({ touch: true }),
      });
      this.input.pad = this.settings.pointer === 'pad';
      this.patch({ touch: this.input.touch });
      await say(0.15, 'خواندن تابلوها');
      await Promise.race([Promise.all([`800 40px ${FA}`, `500 20px ${FA}`, `900 40px ${FA}`].map((f) => document.fonts.load(f, 'تجریش')).concat([document.fonts.load(`700 40px ${EN}`, 'Tajrish'), document.fonts.load(`600 40px ${EN}`, 'Tajrish')])), new Promise((q) => setTimeout(q, 2500))]).catch(() => null);
      await say(0.3, 'فرسوده کردن دیوارها');
      this.tex = makeTextures(QUALITY[this.settings.quality].tex, Math.min(8, r.capabilities.getMaxAnisotropy()));
      this.skin = this.tex.skin;
      await say(0.6, 'حفر تونل‌ها');
      this.build();
      await say(0.85, 'خاموش کردن چراغ‌ها');
      this.resetWorld();
      this.menuShot(0);
      try { await r.compileAsync(this.scene, this.cam); } catch { /* compile lazily */ }
      await say(1, 'آماده');
      addEventListener('resize', this.resize);
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.ui.phase === 'playing') this.pause(); });
      addEventListener('beforeunload', (e) => { if (this.ui.phase === 'playing') { this.save(); e.preventDefault(); } });
      this.resize();
      this.patch({ phase: 'gate', hasSave: !!load<Save>(SAVE) });
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    } catch (e) {
      console.error(e);
      this.patch({ phase: 'error', error: 'ساخت صحنه ناموفق بود: ' + (e instanceof Error ? e.message : String(e)) });
    }
  }

  private build() {
    const Q = (this.q = QUALITY[this.settings.quality]);
    this.sceneQuality = this.settings.quality;
    const s = (this.scene = new THREE.Scene());
    s.background = new THREE.Color(0x020405);
    s.fog = new THREE.FogExp2(0x04090b, 0.034);
    this.cam.far = Q.far;
    this.refl = new Reflection();
    const m = makeMaterials(this.tex, this.refl);
    this.mats = m;
    this.st = new Station(m);
    s.add(this.st.group, buildExtras(this.st, m, this.shaderTime));
    this.r.shadowMap.enabled = Q.shadow > 0;
    this.rig = new LightRig(s, this.st.lamps, Q.lights, Q.keyShadow);
    this.air = new Atmosphere(s, Q.fog, Q.dust);
    this.post?.dispose();
    this.post = new Post(this.r, Q.msaa, Q.bloom);

    const T = this.torch;
    T.castShadow = Q.shadow > 0;
    if (Q.shadow) { T.shadow.map?.dispose(); T.shadow.map = null; T.shadow.mapSize.set(Q.shadow, Q.shadow); T.shadow.bias = -0.0015; T.shadow.normalBias = 0.02; T.shadow.camera.near = 0.35; T.shadow.camera.far = 30; }
    s.add(T, T.target, this.spill, this.aura, this.faceLight, this.hemi, this.hand);
    this.hand.clear();
    // torch in a gloved fist
    const h = new Sculpt();
    h.cyl('dark', 0x16181a, 0, 0, 0.02, 0.021, 0.2, Math.PI / 2).cyl('dark', 0x25282a, 0, 0, -0.1, 0.033, 0.06, Math.PI / 2).cyl('metal', 0x8d9492, 0, 0, -0.133, 0.034, 0.012, Math.PI / 2);
    h.box('matte', 0x101416, 0.004, -0.028, 0.045, 0.058, 0.05, 0.1, 0.1).cyl('matte', 0x1f2c32, 0.03, -0.075, 0.18, 0.047, 0.26, 1.15, -0.15);
    for (let i = 0; i < 4; i++) h.cyl('matte', 0x14181a, -0.013, 0.012 - (i % 2) * 0.002, 0.008 + i * 0.023, 0.0115, 0.062, 0, 1.35);
    h.cyl('matte', 0x14181a, 0.027, 0.016, 0.012, 0.012, 0.075, 1.4, 0.2);
    const hg = h.group(m);
    hg.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    hg.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh) { const k = (me.material as THREE.MeshStandardMaterial).clone(); k.color.setScalar(0.35); me.material = k; } });
    hg.position.set(0.25, -0.235, -0.46);
    hg.rotation.set(0.04, 0.06, 0);
    this.hand.add(hg);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.029, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.2) }));
    lens.position.set(0.247, -0.23, -0.602);
    lens.rotation.y = Math.PI;
    this.hand.add(lens);

    this.player = new Player(this.st.world);
    this.enemy = new Enemy(this.st, this.skin, {
      openDoor: (d) => { this.setDoor(d, true); if (this.sameFloor()) { this.sound.beastDoor(this.dp(d), 'open', this.eClear); this.cueAt(d.x, d.z, 26); } },
      rattle: (d) => {
        if (!this.sameFloor()) return;
        const l = Math.hypot(d.x - this.player.pos.x, d.z - this.player.pos.z);
        this.sound.beastDoor(this.dp(d), 'try', this.eClear);
        this.cueAt(d.x, d.z, 26);
        if (l < 20) this.say('دارد در را باز می‌کند!', 3);
      },
      spotted: () => { this.sound.growl(this.ep(), 'alert'); if (this.enemy.dist(this.prey()) < 13) { this.sound.stinger(0.55); this.fear = 1; this.shake = 0.7; } },
      lostSight: () => { if (this.sameFloor()) this.sound.growl(this.ep(), 'click'); },
      lunge: () => { this.sound.growl(this.ep(), 'alert'); this.shake = 0.6; },
      caught: (h) => this.die(true, h && this.player.hidden?.seat ? 'زیر صندلی تکان خوردی.' : h ? 'از کمد بیرونت کشید. دیده بود کجا رفتی.' : 'سوزن‌بان پیدایت کرد.'),
      scratched: () => { this.damage(34, 'زخم سوزن‌ها عمیق بود.'); this.sound.hurt(); this.shake = 1; },
      growl: (k) => { if (this.sameFloor()) this.sound.growl(this.ep(), k, this.eClear); },
    });
    this.ghost = new Creature(this.skin);
    this.ghost.root.visible = false;
    s.add(this.enemy.body.root, this.ghost.root);
    this.props();
    this.makeSpots();
  }

  private props() {
    const P = this.st.spots;
    this.picks.clear();
    this.glints = [];
    const glow = smokeTexture('glow');
    const put = (id: string, at: V3, s: Sculpt, ry = 0) => {
      const g = s.group(this.mats);
      g.position.set(...at);
      g.rotation.y = ry;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(0.5, 0.75, 0.75), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      sp.position.y = 0.06;
      sp.scale.setScalar(0.26);
      g.add(sp);
      this.glints.push(sp);
      this.scene.add(g);
      this.picks.set(id, g);
    };
    put('flash', P.flash, new Sculpt().cyl('dark', 0x2a2e30, 0, 0.03, 0, 0.022, 0.2, 0, Math.PI / 2).cyl('metal', 0xb6bdb9, 0.12, 0.03, 0, 0.034, 0.05, 0, Math.PI / 2), 0.5);
    put('card', P.card, new Sculpt().box('matte', 0xc7d2cf, 0, 0.012, 0, 0.1, 0.008, 0.065).box('matte', 0x9b1218, 0, 0.018, -0.018, 0.1, 0.004, 0.016).box('matte', 0x15191b, -0.025, 0.018, 0.012, 0.03, 0.004, 0.026), 0.3);
    put('storageKey', P.keyStorage, new Sculpt().cyl('metal', 0xd6b85c, 0, 0, 0, 0.022, 0.006, Math.PI / 2).box('metal', 0xd6b85c, 0, -0.05, 0, 0.01, 0.07, 0.006).box('metal', 0xd6b85c, 0.012, -0.075, 0, 0.02, 0.012, 0.006).box('matte', 0x9b1218, 0, 0.055, 0, 0.05, 0.07, 0.008));
    put('fuse', P.fuse, new Sculpt().cyl('matte', 0xd8d2bd, 0, 0.045, 0, 0.034, 0.18, 0, Math.PI / 2).cyl('metal', 0xc08a3e, 0.095, 0.045, 0, 0.037, 0.03, 0, Math.PI / 2).cyl('metal', 0xc08a3e, -0.095, 0.045, 0, 0.037, 0.03, 0, Math.PI / 2), 0.4);
    put('emergKey', P.keyEmerg, new Sculpt().cyl('metal', 0xb9c0bd, 0, 0.01, 0, 0.026, 0.008).box('metal', 0xb9c0bd, 0.06, 0.01, 0, 0.09, 0.008, 0.012).box('matte', 0xb3161d, -0.06, 0.012, 0, 0.07, 0.01, 0.035));
    const med = () => new Sculpt().box('matte', 0xc4c9c2, 0, 0.075, 0, 0.26, 0.15, 0.17).box('matte', 0xa01418, 0, 0.152, 0, 0.09, 0.004, 0.026).box('matte', 0xa01418, 0, 0.152, 0, 0.026, 0.004, 0.09).box('dark', 0x202425, 0, 0.165, 0.0, 0.1, 0.02, 0.02);
    for (const k of ['med1', 'med2', 'med3', 'med4', 'med5']) put(k, P[k], med(), R() * 2);
    const paper = () => new Sculpt().box('matte', 0xbdb9a6, 0, 0.008, 0, 0.21, 0.006, 0.29).box('matte', 0x4b4a43, 0, 0.012, 0.02, 0.15, 0.002, 0.18);
    for (const [k, s] of [['aid', 'noteAid'], ['closet', 'noteCloset'], ['staff', 'noteStaff'], ['storage', 'noteStorage'], ['pump', 'notePump'], ['nest', 'noteNest'], ['cab', 'cabNote']]) put('n_' + k, P[s], paper(), R());
    this.lever = new Sculpt().box('metal', 0xb9c0bd, 0, 0.17, 0, 0.05, 0.36, 0.05).cyl('matte', 0xb3161d, 0, 0.37, 0, 0.045, 0.16, 0, Math.PI / 2).group(this.mats);
    this.lever.position.set(P.lever[0], P.lever[1], P.lever[2]);
    this.fuseObj = new Sculpt().cyl('matte', 0xd8d2bd, 0, 0, 0, 0.045, 0.24).cyl('metal', 0xc08a3e, 0, 0.12, 0, 0.05, 0.04).cyl('metal', 0xc08a3e, 0, -0.12, 0, 0.05, 0.04).group(this.mats);
    this.fuseObj.position.set(P.fusebox[0], P.fusebox[1], P.fusebox[2] + 0.02);
    this.box = new Sculpt().box('matte', 0x6b5a3e, 0, 0, 0, 0.55, 0.45, 0.45).box('matte', 0x3f3424, 0, 0.1, 0, 0.56, 0.05, 0.46).group(this.mats);
    const c = new Sculpt().box('metal', 0x6d7a78, 0, 0.32, 0, 0.6, 0.05, 1).box('metal', 0x9aa3a1, 0, 1, -0.5, 0.6, 0.04, 0.04).box('matte', 0x31565a, 0, 0.55, 0.1, 0.45, 0.42, 0.55);
    for (const x of [-0.27, 0.27]) { c.box('metal', 0x9aa3a1, x, 0.66, -0.5, 0.03, 0.7, 0.03); for (const z of [-0.42, 0.42]) c.cyl('dark', 0x111111, x, 0.13, z, 0.12, 0.05, 0, Math.PI / 2); }
    this.cart = c.group(this.mats);
    this.scene.add(this.lever, this.fuseObj, this.box, this.cart);
  }

  /* ================= world state ================= */

  private dp(d: Door) { return { x: d.x, y: d.y + 1.1, z: d.z }; }
  private ep() { return { x: this.enemy.x, y: this.enemy.y + 2.2, z: this.enemy.z }; }
  /** storeys are sound-proof: only a chase carries up and down the stairs */
  private sameFloor() { const s = this.enemy.state; return Math.abs(this.enemy.y - this.player.pos.y) < 2.8 || s === 'chase' || s === 'attack' || s === 'recover'; }
  private cueAt(x: number, z: number, reach: number) {
    const p = this.player.pos, d = Math.hypot(x - p.x, z - p.z);
    if (!this.settings.cues || d > reach || this.ui.phase !== 'playing') return;
    this.patch({ cue: { a: Math.atan2(x - p.x, p.z - z) + this.player.yaw, v: Math.min(1, 1.25 - d / reach), key: (this.ui.cue?.key ?? 0) + 1, close: d < 8 } });
  }
  private has(f: string) { return this.flags.has(f); }
  private door(id: string) { return this.st.doors.find((d) => d.id === id)!; }
  private setDoor(d: Door, open: boolean, instant = false) {
    d.open = open;
    d.box.on = !open;
    if (instant) { d.t = open ? 1 : 0; this.poseDoor(d); }
  }
  private poseDoor(d: Door) {
    const k = d.t * d.t * (3 - 2 * d.t);
    d.leaves.forEach((l, i) => {
      const b = l.userData.base as THREE.Vector3;
      if (d.kind === 'lift') l.position.y = b.y + k * d.h * 0.96;
      else if (d.kind === 'slide') { const o = (i ? 1 : -1) * k * 0.86; if (d.axis === 'x') l.position.x = b.x + o; else l.position.z = b.z - o; } else l.rotation.y = l.userData.ry + (i ? -1 : 1) * d.sign * k * 1.75;
    });
  }
  private resetWorld() {
    for (const d of this.st.doors) {
      const h = d as Door & { l0?: Door['lock'] };
      if (h.l0 === undefined) h.l0 = d.lock;
      d.lock = h.l0;
      this.setDoor(d, false, true);
    }
    // the storage wing must stay shut until the plot allows it, the rest is free to roam
    for (const l of this.st.lamps) { l.cut = l.strobe = 0; }
    this.rig.emergency = false;
    this.flags.clear();
    this.later = [];
    this.leaving = false;
    this.gh.on = false; this.ghost.root.visible = false;
    this.enemy.sleep();
    this.enemy.aggression = 0;
    this.boxT = this.cartT = -1;
    this.box.position.set(this.st.spots.fallBox[0], 7.93, this.st.spots.fallBox[2]);
    this.box.rotation.set(0, 0.3, 0);
    this.cart.position.set(...this.st.spots.trolley);
    this.cart.rotation.y = 0.4;
    this.lever.rotation.x = -0.75;
    this.fuseObj.visible = false;
    this.picks.forEach((o) => { o.visible = true; });
    this.torchOn = false;
    this.powerT = 45; this.outT = 0; this.power = 1;
    this.fear = this.hurtFx = this.shake = 0;
    this.faceLight.intensity = 0;
    this.headstart = 0;
    this.useT = 0;
    this.st.steam.y = -1;
  }
  /** re-apply the consequences of story flags after loading */
  private applyFlags(open: string[]) {
    const f = this.flags;
    this.picks.forEach((o, id) => { o.visible = !f.has(id); });
    const un = (id: string) => { this.door(id).lock = null; };
    if (f.has('u_control')) un('control');
    if (f.has('u_storage')) un('storage');
    if (f.has('u_bolt')) un('bolt');
    if (f.has('u_cabOut')) un('cabOut');
    if (f.has('fuseIn')) this.fuseObj.visible = true;
    if (f.has('power')) { this.rig.emergency = true; un('cab'); this.lever.rotation.x = -2.4; }
    if (f.has('gate')) { un('gate'); this.setDoor(this.door('gate'), true, true); }
    if (f.has('stair')) { un('emerg'); this.setDoor(this.door('emerg'), true, true); un('exit'); }
    if (f.has('s_elev')) this.setDoor(this.door('elev'), true, true);
    if (f.has('s_box')) this.boxT = 9;
    if (f.has('s_cart')) this.cart.position.x = 58;
    for (const id of open) { const d = this.door(id); if (d && !d.lock) this.setDoor(d, true, true); }
  }
  private step() { return OBJECTIVES.findIndex((o) => !o.done(this.flags)); }
  private flag(f: string, silent = false) {
    if (this.has(f)) return;
    const a = this.step();
    this.flags.add(f);
    const b = this.step();
    if (b !== a) {
      this.hintT = 0;
      this.enemy.mercy *= 0.5;
      if (!silent) { this.after(0.7, () => { this.showObjective(); this.sound.objective(); }); }
      this.enemy.aggression = Math.max(0, Math.min(1, (b - 2) / 8));
    }
    if (!silent) this.after(0.1, () => this.save());
  }
  private showObjective() {
    const i = this.step();
    this.patch({ objective: i < 0 ? null : { n: i + 1, total: OBJECTIVES.length, text: OBJECTIVES[i].text }, objKey: this.ui.objKey + 1, hint: '' });
  }
  private after(t: number, f: () => void) { this.later.push({ t, f }); }
  private say(sub: string, d = 4) { this.subT = d; this.patch({ sub, subKey: this.ui.subKey + 1 }); }

  /* ================= flow ================= */

  enter() { this.sound.setMix(this.settings); this.sound.start(); this.sound.setMix(this.settings); this.patch({ phase: 'menu' }); }
  newGame() {
    store(SAVE, null);
    this.rebuildIfNeeded();
    this.resetWorld();
    this.played = this.deaths = this.fails = 0;
    this.enemy.mercy = 0;
    this.helpT = 45;
    const w = this.st.spots.wake;
    this.player.place(w[0], w[1], w[2], 0.45);
    this.player.stamina = this.player.health = 100;
    this.player.pitch = 0.15;
    this.safe = { pos: [w[0], w[1], w[2]], yaw: 0.45 };
    this.begin();
    this.fade = -0.6;
    this.patch({ help: true });
    this.after(1.2, () => this.say('ساعت چند است؟ آخرین قطار رفته.', 4.5));
    this.after(6.5, () => this.say('درها را بسته‌اند. کسی این‌جاست؟', 4));
    this.after(9, () => this.sound.pipeHit({ x: 100, y: 2, z: 56 }, 1.4));
  }
  continueGame() {
    const s = load<Save>(SAVE);
    if (!s) { this.newGame(); return; }
    this.rebuildIfNeeded();
    this.resetWorld();
    // saves made by older versions could sit at the stair door
    if (s.flags.includes('stair')) { s.flags = s.flags.filter((f) => f !== 'stair' && f !== 's_up'); s.open = s.open.filter((d) => d !== 'emerg'); s.pos = [...CAB.pos]; s.yaw = CAB.yaw; }
    s.flags.forEach((f) => this.flags.add(f));
    this.applyFlags(s.open);
    this.played = s.time; this.deaths = s.deaths;
    this.player.place(s.pos[0], s.pos[1], s.pos[2], s.yaw);
    this.player.health = Math.max(55, s.health);
    this.player.stamina = 100;
    this.safe = { pos: s.pos, yaw: s.yaw };
    this.torchOn = s.torch && this.has('flash');
    this.enemy.aggression = Math.max(0, Math.min(1, (this.step() - 2) / 8));
    this.enemy.mercy = this.failStep >= this.step() ? Math.min(1, this.fails * 0.25) : 0;
    this.begin();
    this.fade = -0.2;
    if (this.has('card')) {
      this.placeFar();
      this.enemy.truce = 14;
      if (this.step() === 7 && this.st.world.zoneAt(s.pos[0], s.pos[2]) === 'power') this.truce();
    }
  }
  private placeFar() {
    const p = this.player.pos;
    const c = this.st.patrol.filter((q) => Math.hypot(q.x - p.x, (q.y - p.y) * 2, q.z - p.z) > 38);
    for (let i = 0; i < 12; i++) {
      const q = c[Math.floor(R() * c.length)];
      if (!q) break;
      const r = this.st.world.path(q.x, q.z, q.y, 70, 34, 5, (k) => this.st.doors[k].open || !this.st.doors[k].lock);
      if (r.reached) { this.enemy.place(q.x, q.z, q.y); break; }
    }
    this.enemy.wake();
  }
  private begin() {
    this.input.clear();
    this.input.crouch = false;
    this.input.active = true;
    this.input.lock();
    this.hintT = 0; this.spookT = 35;
    this.sound.silence(1, 0.5); this.sound.setPaused(false);
    this.ending?.dispose(); this.ending = null;
    this.zoneT = 0;
    this.patch({ phase: 'playing', prompt: null, note: null, sub: '', zone: '' });
    this.showObjective();
  }
  pause() { this.input.active = false; this.input.clear(); this.input.unlock(); this.sound.setPaused(true); this.patch({ phase: 'paused', hasSave: true }); this.save(); }
  resume() { if (this.ui.phase !== 'paused') return; this.input.clear(); this.input.active = true; this.input.lock(); this.sound.setPaused(false); this.last = performance.now(); this.patch({ phase: 'playing' }); }
  toMenu() {
    this.input.active = false; this.input.unlock();
    this.ending?.dispose(); this.ending = null;
    this.rebuildIfNeeded();
    this.resetWorld();
    this.sound.setPaused(false); this.sound.silence(1, 0.6);
    this.fade = 0;
    this.patch({ phase: 'menu', hasSave: !!load<Save>(SAVE), sub: '', prompt: null, note: null, danger: 0, zone: '' });
  }
  quit() {
    if (this.ui.phase === 'paused') this.save();
    this.sound.suspend(true);
    window.close();
    // browsers only let scripts close tabs they opened: really power down instead
    this.toMenu();
    this.sound.suspend(true);
    cancelAnimationFrame(this.raf); this.raf = 0;
    this.patch({ phase: 'off' });
  }
  powerOn() { this.sound.suspend(false); this.last = performance.now(); if (!this.raf) this.raf = requestAnimationFrame(this.loop); this.patch({ phase: 'menu' }); }
  private openNote(id: string) {
    this.noteFrom = 'playing';
    this.input.active = false; this.input.clear(); this.input.unlock();
    this.sound.paper();
    this.flag('n_' + id);
    this.patch({ phase: 'note', note: NOTES[id], prompt: null });
  }
  private openPaper() {
    this.noteFrom = 'playing';
    this.input.active = false; this.input.clear(); this.input.unlock();
    this.sound.paper();
    this.patch({ phase: 'note', note: { title: 'روزنامه', meta: '', body: [], img: newspaperImage() }, prompt: null });
  }
  closeNote() { if (this.ui.phase !== 'note') return; this.sound.paper(); this.input.clear(); this.input.active = true; this.input.lock(); this.last = performance.now(); this.patch({ phase: this.noteFrom, note: null }); }
  toggleHelp() { this.helpT = 0; this.patch({ help: !this.ui.help }); }
  openMap() {
    if (this.ui.phase !== 'playing') return;
    this.input.active = false; this.input.clear(); this.input.unlock();
    this.sound.paper(); this.sound.setPaused(true);
    this.patch({ phase: 'map', prompt: null });
  }
  closeMap() {
    if (this.ui.phase !== 'map') return;
    this.sound.paper(); this.sound.setPaused(false);
    this.input.clear(); this.input.active = true; this.input.lock();
    this.last = performance.now();
    this.patch({ phase: 'playing' });
  }
  /** everything the map screen draws */
  mapInfo() {
    const P = this.st.spots, p = this.player.pos, o = OBJECTIVES[this.step()];
    const at: Record<string, V3> = {
      flash: P.flash, up: [54.5, 5, 34], card: P.card, console: P.console, fuse: this.has('storageKey') ? P.fuse : P.keyStorage, fuseIn: P.fusebox,
      power: P.lever, gate: P.console, key: P.keyEmerg, stair: [121, -1, 52.6], escape: P.exit,
    };
    const goal = o ? at[o.id] : null;
    const opens = (d: Door) => d.open || !d.lock || (d.lock === 'card' && this.has('card')) || (d.lock === 'storageKey' && this.has('storageKey')) || (d.lock === 'emergKey' && this.has('emergKey')) || d.lock === 'inside' || (d.lock === 'bolt' && p.y < 4.9 && p.z > 37);
    const west = o?.id === 'gate' && p.y < 3 && p.z > 60 && p.x < 38;
    const r = this.st.rail;
    const live = (x: number, z: number) => this.has('power') && Math.abs(z - r.z) < 0.6 && x > r.x0 - 0.4 && x < r.x1 + 0.4 && (x < r.gap0 + 0.4 || x > r.gap1 - 0.4);
    const avoid = (x: number, z: number) => live(x, z) || (west && x > 37 && z > 64);
    const route = goal ? this.st.world.path(p.x, p.z, p.y, goal[0], goal[2], goal[1], (i) => opens(this.st.doors[i]), avoid).nodes.map((n) => [n.x, n.z] as [number, number]) : [];
    return { world: this.st.world, doors: this.st.doors, hides: this.st.hides, player: { x: p.x, z: p.z, yaw: this.player.yaw }, zone: this.st.zoneLabel(p.x, p.z, p.y), goal: goal ? { x: goal[0], z: goal[2], text: o.text } : null, route };
  }
  setSettings(p: Partial<Settings>) {
    this.settings = { ...this.settings, ...p };
    store(CONF, this.settings);
    this.input.pad = this.settings.pointer === 'pad';
    this.sound.setMix(this.settings);
    if (p.quality) { this.res = 1; this.applyQuality(); }
    this.patch({});
  }
  /** cheap switches apply instantly; light counts and textures rebuild between sessions */
  private applyQuality() {
    this.q = QUALITY[this.settings.quality];
    if (this.ui.phase === 'menu') this.rebuildIfNeeded();
    else {
      this.post.dispose();
      this.post = new Post(this.r, this.q.msaa, this.q.bloom);
      this.torch.castShadow = this.q.shadow > 0 && this.r.shadowMap.enabled;
      if (this.q.shadow && this.torch.shadow.mapSize.x !== this.q.shadow) { this.torch.shadow.map?.dispose(); this.torch.shadow.map = null; this.torch.shadow.mapSize.set(this.q.shadow, this.q.shadow); }
      this.air.fog.count = Math.min(this.q.fog, this.air.fog.instanceMatrix.count);
      this.cam.far = this.q.far;
    }
    this.resize();
  }
  private rebuildIfNeeded() {
    if (this.sceneQuality === this.settings.quality) return;
    const old = this.scene;
    const texChange = QUALITY[this.sceneQuality].tex !== QUALITY[this.settings.quality].tex;
    old.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const q of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) q.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
      const l = o as THREE.SpotLight;
      if (l.isLight && l.shadow?.map) { l.shadow.map.dispose(); l.shadow.map = null as never; }
    });
    old.clear();
    this.refl.rt.dispose();
    if (texChange) {
      for (const p of Object.values(this.tex)) { p.map.dispose(); p.normalMap.dispose(); p.roughnessMap.dispose(); }
      this.tex = makeTextures(QUALITY[this.settings.quality].tex, 8);
      this.skin = this.tex.skin;
    }
    this.build();
    this.resetWorld();
    this.resize();
  }
  save() {
    if (this.has('escaped') || this.ui.phase === 'gameover') return;
    // the last sprint is never saved half-way: failing it always returns to the cab
    const run = this.has('stair'), at = run ? CAB : this.safe;
    const s: Save = {
      v: 2, flags: [...this.flags].filter((f) => f !== 'stair' && f !== 's_up'), open: this.st.doors.filter((d) => d.open && !(run && d.id === 'emerg')).map((d) => d.id),
      pos: at.pos, yaw: at.yaw, health: this.player.health, time: this.played, deaths: this.deaths, torch: this.torchOn,
    };
    if (store(SAVE, s)) this.patch({ saved: this.ui.saved + 1, hasSave: true });
  }
  private damage(n: number, why: string) {
    this.player.health = Math.max(0, this.player.health - n);
    this.hurtFx = 1;
    if (this.player.health <= 0) this.die(false, why);
  }
  private die(byHim: boolean, reason: string) {
    if (this.ui.phase !== 'playing' || this.leaving) return;
    this.dieT = 0; this.dieBy = byHim;
    this.deaths++;
    const st = this.step();
    this.fails = st === this.failStep ? this.fails + 1 : 1;
    this.failStep = st;
    const s = load<Save>(SAVE);
    if (s) store(SAVE, { ...s, deaths: this.deaths, time: this.played });
    this.input.active = false; this.input.clear();
    this.gh.on = false; this.ghost.root.visible = false;
    if (byHim) { this.sound.stinger(1); this.sound.attack(); this.enemy.body.root.visible = true; } else this.sound.hurt();
    this.patch({ phase: 'dying', reason, prompt: null, sub: '', danger: 3 });
  }

  /* ================= interactions ================= */

  private makeSpots() {
    const P = this.st.spots;
    const s: Spot[] = (this.spots = []);
    const v = (a: V3) => new THREE.Vector3(...a);
    const item = (id: string, at: V3, label: string, act: () => void) => s.push({ id, pos: v(at), label: () => (this.has(id) ? null : label), act: () => { this.flag(id); const o = this.picks.get(id); if (o) o.visible = false; act(); } });
    item('flash', P.flash, 'برداشتن چراغ‌قوه', () => { this.sound.pickup(); this.torchOn = true; this.sound.click(); this.say(this.input.touch ? 'با دکمه چراغ، خاموش و روشنش کن.' : 'با F خاموش و روشنش کن.', 4); });
    item('card', P.card, 'برداشتن کارت دسترسی', () => { this.sound.pickup(); this.scareToilet(); });
    item('storageKey', P.keyStorage, 'برداشتن کلید انبار', () => { this.sound.pickup(); this.say('برچسبش نوشته: انبار، راهروی B.', 3.5); this.scareGlass(); });
    item('fuse', P.fuse, 'برداشتن فیوز F-12', () => { this.sound.pickup(); this.scareFuse(); });
    item('emergKey', P.keyEmerg, 'برداشتن کلید راه‌پله اضطراری', () => { this.sound.pickup(); this.safe = { pos: [...CAB.pos], yaw: CAB.yaw }; this.say('درِ کناری از داخل باز می‌شود.', 4); this.after(1.6, () => this.sound.metalGroan({ x: 60, y: 1, z: 58 })); });
    for (const k of ['med1', 'med2', 'med3', 'med4', 'med5']) {
      s.push({
        id: k, pos: v(P[k]).add(new THREE.Vector3(0, 0.08, 0)), hold: 0.7,
        label: () => (this.has(k) ? null : this.player.health > 97 ? 'جعبه کمک‌های اولیه — لازم نداری' : 'استفاده از جعبه کمک‌های اولیه'),
        act: () => { if (this.player.health > 97) return; this.sound.heal(); this.player.health = Math.min(100, this.player.health + 45); this.picks.get(k)!.visible = false; this.flag(k); },
      });
    }
    for (const [k, sp] of [['aid', 'noteAid'], ['closet', 'noteCloset'], ['staff', 'noteStaff'], ['storage', 'noteStorage'], ['pump', 'notePump'], ['nest', 'noteNest'], ['cab', 'cabNote']]) s.push({ id: 'n_' + k, pos: v(P[sp]), label: () => (this.has('n_' + k) ? 'خواندن دوباره' : 'خواندن یادداشت'), act: () => this.openNote(k) });
    s.push({
      id: 'console', pos: v(P.console), hold: 0.8, r: 2.5,
      label: () => (this.has('gate') ? null : this.has('power') ? 'باز کردن درِ مسیر خروج' : this.has('console') ? null : 'بررسی کنسول'),
      act: () => {
        this.sound.click(0.7);
        if (this.has('power')) {
          this.flag('gate');
          const g = this.door('gate');
          g.lock = null; this.setDoor(g, true);
          this.sound.door(this.dp(g), 'lift');
          this.say('«درِ مسیر ۵ باز شد.» کلید راه‌پله هنوز دست راننده قطار است.', 5.5);
          this.after(2.4, () => this.enemy.hear(109, -1, 56, 70));
        } else {
          this.flag('console');
          this.say('«برق اضطراری قطع. فیوز F-12 سوخته. یدکی: انبار.» کلید انبار روی تخته است.', 6.5);
        }
      },
    });
    s.push({
      id: 'fusebox', pos: v(P.fusebox), hold: 1.3, label: () => (this.has('fuseIn') ? null : this.has('fuse') ? 'جا زدن فیوز' : 'جای فیوز F-12 خالی است'),
      act: () => { if (!this.has('fuse')) { this.sound.click(); return; } this.flag('fuseIn'); this.fuseObj.visible = true; this.sound.zap(v(P.fusebox), 0.7); this.air.emit(P.fusebox[0], P.fusebox[1], P.fusebox[2] - 0.1, 14, 0, 0, 0.5, -1); },
    });
    s.push({
      id: 'lever', pos: v(P.lever).add(new THREE.Vector3(0, 0.2, 0)), hold: 1.2, label: () => (this.has('power') ? null : this.has('fuseIn') ? 'کشیدن اهرم برق اضطراری' : 'اهرم بی‌فایده است؛ مدار فیوز ندارد'),
      act: () => { if (this.has('fuseIn')) this.pullLever(); else this.sound.door(v(P.lever), 'locked'); },
    });
    // street exits: worth inspecting, never usable
    for (const x of [60.5, 79.5]) s.push({ id: 'sh' + x, pos: new THREE.Vector3(x, 6.2, 13.7), label: () => 'بررسی کرکره خروج', act: () => { this.sound.door({ x, y: 6, z: 13.6 }, 'locked'); this.noise(x, 5, 14, 9); this.say('قفل و زنجیر، از بیرون. راه دیگری باید باشد.', 4); } });
    s.push({ id: 'ticket', pos: new THREE.Vector3(70, 6.2, 24.4), label: () => 'نگاه کردن به باجه', act: () => this.say('چای هنوز گرم است.', 3.5) });
    s.push({ id: 'mirror', pos: new THREE.Vector3(32.2, 6.6, 19.8), label: () => 'نگاه کردن در آینه', act: () => { this.say(this.has('card') ? 'پشت سرت؟ نه. چیزی نیست.' : 'خودت را به‌سختی می‌شناسی.', 3.5); if (this.has('card')) { this.sound.whisper(true); this.strobe(32, 16, 5, 7, 0.5); } } });
    this.st.doors.forEach((d) => {
      const lift = d.kind === 'lift';
      if (lift) return;
      s.push({ id: 'd_' + d.id, pos: new THREE.Vector3(d.x, d.y + 1.15, d.z), r: 2.3, hold: d.id === 'emerg' ? 2 : 0, label: () => this.doorLabel(d), act: () => this.useDoor(d) });
    });
this.st.hides.forEach((h, i) => s.push(h.seat
      ? { id: 'h' + i, pos: new THREE.Vector3(h.x, h.y + 0.4, h.z + h.dz * 0.25), r: 2.2, label: () => 'پنهان شدن زیر صندلی', act: () => this.hide(h) }
      : { id: 'h' + i, pos: new THREE.Vector3(h.x + h.dx * 0.38, h.y + 1.2, h.z + h.dz * 0.38), r: 1.9, label: () => 'پنهان شدن در کمد', act: () => this.hide(h) }));
    this.st.papers.forEach((q, i) => s.push({ id: 'p' + i, pos: new THREE.Vector3(q[0], q[1] + 0.05, q[2]), label: () => 'خواندن روزنامه', act: () => this.openPaper() }));
  }
  private doorLabel(d: Door): string | null {
    if (d.id === 'elev') return d.open ? null : 'آسانسور — از کار افتاده';
    if (d.id === 'exit') return null; // it opens by itself
    const L: Record<string, string> = {
      card: this.has('card') ? 'کشیدن کارت' : `${d.label} — کارت لازم است`, storageKey: this.has('storageKey') ? 'باز کردن قفل انبار' : 'انبار — قفل است',
      emergKey: this.has('emergKey') ? 'باز کردن درِ راه‌پله اضطراری' : 'راه‌پله اضطراری — کلید لازم است', power: 'کابین راننده — قفل برقی، برق ندارد',
      bolt: this.player.pos.z > d.z ? 'کشیدن کلون در' : 'از آن طرف کلون شده', inside: this.player.pos.z < d.z ? 'باز کردن از داخل' : 'از بیرون دستگیره ندارد',
    };
    if (d.lock) return L[d.lock] ?? null;
    return (d.open ? 'بستن ' : 'باز کردن ') + (d.id === 'cab' || d.id === 'cabOut' || d.id === 'bolt' ? 'در' : `درِ ${d.label}`);
  }
  private useDoor(d: Door) {
    const at = this.dp(d);
    const unlock = (k: string) => { d.lock = null; this.flag(k, true); this.sound.click(0.8); };
    if (d.id === 'exit') { this.win(); return; }
    if (d.lock) {
      if (d.lock === 'card' && this.has('card')) unlock('u_control');
      else if (d.lock === 'storageKey' && this.has('storageKey')) unlock('u_storage');
      else if (d.lock === 'bolt' && this.player.pos.z > d.z) { unlock('u_bolt'); this.say('میان‌بر به راهروی A باز شد.', 3); } else if (d.lock === 'inside' && this.player.pos.z < d.z) unlock('u_cabOut');
      else if (d.lock === 'emergKey' && this.has('emergKey')) { d.lock = null; this.flag('stair'); this.setDoor(d, true); this.sound.door(at, 'open'); this.door('exit').lock = null; this.say('فقط بدو! صبر نکن!', 5); this.finalChase(1.1); return; } else { this.sound.door(at, 'locked'); this.noise(d.x, d.y, d.z, 7); return; }
    }
    // do not shut a door on someone standing in it
    if (d.open && Math.hypot(this.player.pos.x - d.x, this.player.pos.z - d.z) < 0.75) return;
    if (d.open && this.enemy.state !== 'dormant' && Math.hypot(this.enemy.x - d.x, this.enemy.z - d.z) < 1.1) return;
    this.setDoor(d, !d.open);
    this.sound.door(at, d.open ? 'open' : 'close');
    this.noise(d.x, d.y, d.z, this.player.crouch ? 5 : 10);
  }
  private hide(h: Hide) {
    this.enemy.onHide(h);
    this.player.enterHide(h);
    if (this.torchOn) { this.torchOn = false; this.sound.click(); }
    if (h.seat) this.sound.step('metal', 0.5, false); else this.sound.door({ x: h.x, y: h.y + 1, z: h.z }, 'open');
    this.noise(h.x, h.y, h.z, 5);
    if (!this.has('t_hide')) { this.flag('t_hide', true); this.say('تکان نخور. چراغ را روشن نکن.', 4); }
  }
  private noise(x: number, y: number, z: number, r: number) { this.enemy.hear(x, y, z, r); }
  private pick(): Spot | null {
    const eye = this.cam.position;
    const f = this.cam.getWorldDirection(new THREE.Vector3());
    let best: Spot | null = null, bs = 0.35;
    const d = new THREE.Vector3();
    for (const s of this.spots) {
      d.copy(s.pos).sub(eye);
      const l = d.length();
      if (l > (s.r ?? 2.1)) continue;
      const dot = l < 0.4 ? 1 : d.dot(f) / l;
      if (dot < 0.72) continue;
      const score = dot - l * 0.13 - (s.id[0] === 'h' ? 0.05 : 0);
      if (score <= bs) continue;
      const k = Math.max(0, 1 - 0.42 / l);
      if (!this.st.world.clear(eye.x, eye.y, eye.z, eye.x + d.x * k, eye.y + d.y * k, eye.z + d.z * k, false)) continue;
      if (s.label() === null) continue;
      best = s; bs = score;
    }
    return best;
  }

  /* ================= horror direction ================= */

  private strobe(x: number, z: number, y: number, r: number, t: number) { for (const l of this.rig.near(x, z, y + 3, r)) l.strobe = Math.max(l.strobe, t); }
  private cut(x: number, z: number, y: number, r: number, t: number) { for (const l of this.rig.near(x, z, y + 3, r)) l.cut = Math.max(l.cut, t); }
  private busy() { return this.enemy.state !== 'dormant' && (this.enemy.state === 'chase' || this.enemy.dist(this.prey()) < 14); }
  /** a scripted apparition: walks a line, or stands when speed is 0 */
  private apparition(a: V3, b: V3, speed: number, dur: number, end?: () => void) {
    const g = this.gh;
    g.on = true; g.t = 0; g.speed = speed; g.dur = dur; g.end = end ?? null;
    g.from.set(...a); g.to.set(...b);
    this.ghost.root.visible = true;
    this.ghost.root.position.copy(g.from);
    this.ghost.root.rotation.y = Math.atan2(b[0] - a[0], b[2] - a[2]);
    this.ghost.pose = { lean: speed ? 0.6 : 0.12, arms: speed ? 0.5 : 0, reach: 0, jaw: speed ? 0.5 : 0.1, tilt: 0, look: 0, stoop: 0 };
    this.ghost.update(0.5, 0, 0, 1);
  }
  private scareToilet() {
    this.after(0.9, () => { this.strobe(36, 16, 5, 9, 1.6); this.sound.door({ x: 32, y: 6, z: 11 }, 'bang'); this.fear = 0.7; });
    this.after(2.2, () => {
      this.cut(36, 18, 5, 16, 1.8);
      const d = this.door('toilet');
      if (!d.open) { this.setDoor(d, true); this.sound.door(this.dp(d), 'open'); }
    });
    this.after(3.6, () => { this.strobe(36, 22, 5, 8, 2); this.apparition([42, 5, 22.6], [29, 5, 22.6], 4.4, 3); this.sound.glimpse(); });
    this.after(6.2, () => this.say('چیزی از جلوی در رد شد.', 3.5));
    this.after(14, () => { const s = this.st.spots.start; if (this.enemy.state === 'dormant') { this.enemy.place(s[0], s[2], s[1]); this.enemy.wake(); this.sound.growl({ x: 40, y: 0, z: 56 }, 'alert', false); } });
  }
  private scareGlass() {
    if (this.has('s_glass')) return;
    this.flag('s_glass', true);
    this.after(2.4, () => {
      if (this.busy()) return;
      this.cut(96, 30, 5, 13, 0.7);
      this.sound.click(0.9);
      const g = this.st.spots.glass;
      this.apparition(g, [g[0] + 1, g[1], g[2]], 0, 7);
      this.watchGlass = true;
    });
  }
  private watchGlass = false;
  private scareFuse() {
    if (this.has('s_box')) return;
    this.flag('s_box', true);
    this.after(1.3, () => { this.boxT = 0; });
    this.after(1.85, () => {
      const p = this.st.spots.fallBox;
      this.sound.crash({ x: p[0] + 1, y: 5, z: p[2] }); this.fear = 0.6; this.shake = 0.25;
      this.enemy.wake();
      this.after(3, () => this.enemy.hear(p[0], 5, p[2], 90));
      this.say('همه ایستگاه این را شنید. پنهان شو، یا از کانال تهویه به اتاق کنترل برو.', 6);
    });
  }
  private pullLever() {
    const p = this.player.pos;
    this.flag('power');
    // a real checkpoint, right here
    this.safe = { pos: [p.x, p.y, p.z], yaw: this.player.yaw };
    this.save();
    this.sound.power();
    this.lever.userData.go = true;
    this.cut(28, 72, -1, 30, 1.6);
    this.power = 0; this.outT = 1.8;
    this.after(1.7, () => { this.rig.emergency = true; this.door('cab').lock = null; });
    this.truce();
  }
  /**
   * After the lever he is at the far end of the exit tunnel. Later he comes to the power
   * room through the service corridor, while the way we suggest (west tunnel, stairs,
   * corridor A, hall) stays clear.
   */
  private truce() {
    if (this.enemy.state !== 'dormant') this.enemy.calm(126, 56, -1, 24);
    this.after(4, () => this.say('برق برگشت. از درِ غربی برو: تونل غربی، بعد پله‌ها.', 6));
    this.after(24, () => {
      const p = this.player.pos, below = p.y < 3 && p.z > 60;
      if (this.enemy.state === 'dormant' || this.enemy.state === 'chase' || (below && p.x > 38)) return;
      this.enemy.truce = 0;
      this.enemy.hear(57, -1, 70.5, 200);
      if (below) this.say('صدا را شنید. از راهروی تأسیسات می‌آید؛ برو سمت درِ غربی!', 5);
    });
  }
  private finalChase(delay: number) {
    this.enemy.aggression = 1;
    const s = this.st.spots.finalSpawn;
    this.after(delay * 0.4, () => { for (const l of this.st.lamps) if (l.x > 100 && l.kind !== 'red') l.cut = 6; this.sound.stinger(0.8); this.fear = 1; });
    this.after(delay, () => { this.enemy.place(s[0], s[2], s[1]); this.enemy.forceChase(this.prey()); this.headstart = 90; this.say('بدو! بدو! صبر نکن!', 4); });
  }

  private prey(): Prey {
    const p = this.player;
    let lit = 0;
    for (const s of this.rig.slots) if (s.lamp && s.lamp.level > 0.3) lit = Math.max(lit, 1 - Math.hypot(s.lamp.x - p.pos.x, s.lamp.z - p.pos.z) / 7);
    return { x: p.pos.x, y: p.pos.y, z: p.pos.z, eye: p.eye - 0.1, vx: p.vel.x, vz: p.vel.z, crouch: p.crouch, torch: this.torchOn, lit: Math.max(0, lit), hidden: p.hidden, stir: p.stir, dirX: -Math.sin(p.yaw), dirZ: -Math.cos(p.yaw) };
  }
  private eClear = false;

  private triggers(dt: number) {
    const p = this.player.pos, w = this.st.world;
    const z = w.zoneAt(p.x, p.z);
    const once = (f: string, c: boolean, fn: () => void) => { if (c && !this.has(f)) { this.flag(f, true); fn(); } };
    if (p.y > 4.5 && this.has('flash') && !this.has('up')) this.flag('up');
    once('s_hall', p.y > 4.2 && z === 'hall' && this.has('flash'), () => {
      this.strobe(68, 20, 5, 14, 2.4);
      const x = p.x < 70 ? 1 : -1;
      this.apparition([70 - x * 11, 5, 16], [70 + x * 13, 5, 16], 5.2, 4.6);
      this.sound.glimpse(); this.fear = 0.55;
      this.after(4.5, () => this.say('کسی آن‌جاست؟', 3));
    });
    once('s_corrA', z === 'corrA' && p.x < 39, () => {
      [45, 39.5, 34].forEach((x, i) => this.after(i * 0.75, () => { this.cut(x, 22.5, 5, 2, 8 - i); this.sound.click(0.9); }));
      this.after(2.6, () => this.sound.farSteps({ x: 47, y: 5, z: 22.5 }, 6));
      this.after(5.6, () => this.sound.whisper(true));
    });
    once('s_staff', z === 'corrB' && p.x > 97 && p.x < 106 && !this.busy(), () => { const d = this.door('staff'); if (!d.open) this.after(0.8, () => { this.setDoor(d, true); this.sound.door(this.dp(d), 'open'); this.fear = Math.max(this.fear, 0.4); }); });
    once('s_elev', this.has('console') && z === 'hall' && Math.hypot(p.x - 91, p.z - 23) < 9 && !this.busy(), () => {
      const d = this.door('elev');
      this.sound.chime();
      const l = this.st.lamps.find((q) => q.x === 95 && q.z === 18.5) as Lamp;
      l.strobe = 3;
      this.after(1.6, () => {
        this.setDoor(d, true); this.sound.door(this.dp(d), 'slide');
        this.apparition([94, 5, 23], [90, 5, 23], 0, 3); this.ghost.pose.stoop = 0.55;
        this.fear = 0.8; this.sound.glimpse();
      });
      this.after(4.4, () => { this.cut(92, 23, 5, 16, 1.3); this.sound.click(1); });
      this.after(5, () => { this.gh.on = false; this.ghost.root.visible = false; });
    });
    once('s_service', z === 'service' && p.z > 68 && p.x > 44, () => { this.cut(p.x, p.z, -1, 9, 2.6); this.sound.click(1); this.after(0.9, () => this.sound.farSteps({ x: p.x + 9, y: 0, z: 66 }, 4)); this.after(2.7, () => this.sound.whisper(false, { x: p.x - 7, y: 0, z: 70.5 })); });
    const aboard = Enemy.inTrain(p.x, p.z) && p.y > -0.4;
    if (aboard && !this.aboard && this.t > this.boardT) { this.boardT = this.t + 60; this.say(this.input.touch ? 'نشسته راه برو؛ از پنجره‌ها دیده می‌شوی. ندو.' : 'بهتر است در قطار نشسته راه بروی (Ctrl یا C). ندو؛ از پنجره‌ها هم دیده می‌شوی.', 6); }
    this.aboard = aboard;
    once('s_train', p.y > -0.3 && p.x > 68 && p.x < 80 && p.z > 56.7 && p.z < 59.5 && !this.busy(), () => {
      this.apparition([60, -1, 55], [94, -1, 55], 8.4, 4.2);
      this.fear = 0.8; this.sound.stinger(0.35);
      [0.2, 0.5, 0.8, 1.1, 1.4].forEach((t, i) => this.after(t, () => this.sound.pipeHit({ x: 64 + i * 4, y: 0.6, z: 56.5 }, 1.5)));
    });
    once('s_cart', this.has('power') && z === 'hall' && p.y > 4.5 && !this.busy(), () => { this.after(1.2, () => { this.cartT = 0; this.sound.roll({ x: 64, y: 5, z: 33.6 }); this.fear = Math.max(this.fear, 0.4); }); });
    once('s_nest', z === 'tunnelE' && p.z > 63, () => { this.sound.whisper(true); this.after(1.8, () => this.sound.whisper(true)); this.strobe(116, 66, -1, 5, 1.6); });
    // the way out never asks for a key: reach it and it gives
    if (this.has('stair') && !this.leaving && p.y > 8.5 && Math.hypot(p.x - 127, p.z - 29.5) < 2.5) {
      this.leaving = true;
      this.enemy.sleep();
      const d = this.door('exit');
      d.lock = null; this.setDoor(d, true); this.sound.door(this.dp(d), 'bang');
      this.after(0.7, () => this.win());
    }
    if (z === 'emerg' && p.y > 1 && !this.has('s_up')) { this.flag('s_up', true); this.say('صدایش پشت سرت است.', 2.5); }

    // unscripted unease, spaced far apart
    this.spookT -= dt;
    if (this.spookT < 0 && this.enemy.state !== 'chase') {
      this.spookT = 32 + R() * 50;
      const k = R();
      const f = { x: p.x + Math.sin(this.player.yaw) * 5, y: p.y, z: p.z + Math.cos(this.player.yaw) * 5 };
      if (k < 0.3) this.sound.farSteps(f, 4);
      else if (k < 0.55) { this.cut(p.x, p.z, p.y, 8, 1.4 + R() * 2); this.sound.click(0.9); } else if (k < 0.75) this.sound.whisper(true);
      else if (k < 0.9) this.strobe(p.x, p.z, p.y, 12, 1.6);
      else {
        const d = this.st.doors.find((q) => !q.lock && q.kind === 'swing' && !q.open && q.id !== 'exit' && Math.hypot(q.x - p.x, q.z - p.z) < 14 && Math.abs(q.y - p.y) < 2);
        if (d) { this.setDoor(d, true); this.sound.door(this.dp(d), 'open'); }
      }
    }
    // mains voltage: brownouts roll through the station
    if (this.outT > 0) {
      this.outT -= dt;
      this.power = Math.max(0, this.outT > 0.7 ? 0 : R() > 0.5 ? 0.7 : 0.05);
      if (this.outT <= 0) this.power = 1;
    } else {
      this.powerT -= dt;
      this.power = this.powerT < 0.9 ? (R() > 0.45 ? 1 : 0.15) : 1;
      if (this.powerT < 0) { this.powerT = 38 + R() * 60; this.outT = 2.2 + R() * 3.4; this.sound.click(1); }
    }
    this.rig.power = this.power;
  }

  private hazards(dt: number) {
    const p = this.player.pos;
    this.hazT -= dt; this.railT -= dt;
    // the live third rail
    const r = this.st.rail;
    if (this.has('power')) {
      if (this.railT < 0) { this.railT = 0.5 + R() * 2.5; const x = r.x0 + R() * (r.x1 - r.x0); if ((x < r.gap0 || x > r.gap1) && Math.hypot(x - p.x, r.z - p.z) < 22) { this.air.emit(x, -0.7, r.z, 7, 0, 0, 1.6, 0); if (R() < 0.5) this.sound.zap({ x, y: -0.7, z: r.z }, 0.35); } }
      if (p.x > r.x0 && p.x < r.x1 && (p.x < r.gap0 || p.x > r.gap1) && Math.abs(p.z - r.z) < 0.24 && p.y < -0.72 && this.hazT < 0) {
        this.hazT = 0.8;
        this.sound.zap({ x: p.x, y: -0.7, z: r.z }, 1.3); this.sound.hurt();
        this.air.emit(p.x, -0.7, r.z, 24, 0, 0, 2, 0, 4);
        this.player.vel.set(this.player.vel.x * -0.3, 3, (p.z >= r.z ? 1 : -1) * 5);
        this.player.grounded = false;
        this.shake = 1;
        this.noise(p.x, p.y, p.z, 20);
        this.damage(30, 'ریل سوم برق داشت.');
      }
    }
    // steam: two seconds on, three off
    const s = this.st.steam;
    const c = this.t % 5;
    this.steamV = c < 2 ? Math.min(1, c * 4) : Math.max(0, 1 - (c - 2) * 5);
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    if (this.steamV > 0.3 && d < 24 && Math.abs(p.y - s.y) < 4 && R() < dt * 26) this.air.emit(s.x + (R() - 0.5) * 0.4, 0.5, 69.4, 1, 1, 0, -0.6, 3.2, 0.9);
    if (this.steamV > 0.6 && Math.abs(p.x - s.x) < 0.75 && p.z > 69 && p.z < 72 && p.y < 0 && this.hazT < 0) {
      if (!this.player.crouch) { this.hazT = 0.7; this.damage(12, 'بخار، پوستت را سوزاند.'); this.sound.hurt(); this.shake = 0.4; if (!this.has('t_steam')) { this.flag('t_steam', true); this.say('بخار داغ. خم شو یا صبر کن قطع شود.', 4); } }
    }
  }
  private steamV = 0;
  private leaving = false;
  private helpT = 0;
  private aboard = false;
  private boardT = 0;
  private warnT = 0;
  private reach = 5;

  /* ================= simulation ================= */

  /** one fixed-ish step of gameplay; no rendering */
  private sim(dt: number) {
    this.t += dt;
    this.shaderTime.value = this.t;
    const ph = this.ui.phase;
    const pl = this.player, i = this.input;
    if (ph === 'playing') {
      this.played += dt;
      for (let k = this.later.length - 1; k >= 0; k--) { const l = this.later[k]; if ((l.t -= dt) <= 0) { this.later.splice(k, 1); l.f(); } }
      if (this.ui.phase !== 'playing') return;
      if (i.torch) { i.torch = false; if (this.has('flash')) { this.torchOn = !this.torchOn; this.sound.click(); } }
      if (pl.hidden && (i.use || i.jump)) { i.use = i.jump = false; const h = pl.hidden; pl.leaveHide(); if (!h.seat) this.sound.door({ x: h.x, y: h.y + 1, z: h.z }, 'close'); this.noise(h.x, h.y, h.z, 6); }
      pl.update(dt, i, this.settings.sens, this.settings.invert);
      if (pl.health <= 0) { this.die(false, 'سقوط، آخرین اشتباهت بود.'); return; }
      const p = pl.pos;
      if (pl.ev.step) {
        const sf = this.st.surface(p.x, p.z, p.y);
        this.sound.step(sf, pl.ev.step, sf === 'concrete' && R() < 0.5);
        this.noise(p.x, p.y, p.z, pl.ev.step > 0.9 ? 22 : pl.ev.step > 0.3 ? 5.5 : 1.4);
      }
      if (pl.ev.jump) { this.sound.jump(); this.noise(p.x, p.y, p.z, 7); }
      if (pl.ev.land > 2) { this.sound.land(Math.min(1, pl.ev.land / 9)); this.noise(p.x, p.y, p.z, 9 + pl.ev.land); }
      // slow natural recovery up to a threshold; med kits do the rest
      if (pl.health < 40) pl.health = Math.min(40, pl.health + dt * 0.7);

      // interaction
      pl.view(this.cam, this.t, this.shake);
      const s = pl.hidden ? null : this.pick();
      if (s) {
        if (s.id !== this.useId) { this.useId = s.id; this.useT = 0; }
        if (s.hold) {
          if (i.useHeld || (i.use && !i.touch)) this.useT += dt; else this.useT = 0;
          if (this.useT >= s.hold) { this.useT = 0; i.useHeld = false; s.act(); }
        } else if (i.use) s.act();
      } else { this.useT = 0; this.useId = ''; }
      i.use = false;
      const cur = s && this.ui.phase === 'playing' ? { label: s.label() ?? '', hold: s.hold ? this.useT / s.hold : 0 } : null;
      this.promptNow = pl.hidden ? { label: 'بیرون آمدن', hold: 0 } : cur && cur.label ? cur : null;
      if (this.ui.phase !== 'playing') return;

      // creature
      const pr = this.prey();
      const e = this.enemy;
      if (e.state !== 'dormant') {
        const d = e.dist(pr);
        const b = -((e.x - p.x) * pr.dirX + (e.z - p.z) * pr.dirZ) / Math.max(0.1, Math.hypot(e.x - p.x, e.z - p.z));
        const tape = this.torchOn ? Math.max(0, -b - 0.82) * 5.5 * Math.min(1, 14 / Math.max(3, d)) * 1.6 : 0;
        this.clearT -= dt;
        if (this.clearT < 0) { this.clearT = 0.2; this.eClear = d < 34 && this.st.world.clear(e.x, e.y + 1.9, e.z, p.x, p.y + pl.eye, p.z); }
        e.roam = this.has('gate') && !this.has('emergKey');
        e.update(dt, pr, tape);
        this.warnT -= dt;
        const near = this.sameFloor();
        if (e.body.stepped && d < 32 && near) {
          this.sound.enemyStep(this.ep(), this.eClear, e.speed > 3.4);
          this.cueAt(e.x, e.z, 20);
          if (d < 17 && this.warnT < 0 && e.state !== 'chase' && !pl.hidden) { this.warnT = 50; this.say('صدای پا نزدیک می‌شود. پنهان شو.', 3.5); } if (d < 9) this.shake = Math.max(this.shake, 0.1 * (1 - d / 9) * (e.speed > 3 ? 2.2 : 1)); }
        if (this.headstart > 0) { this.headstart -= dt; if (e.state === 'patrol' || e.state === 'search' || e.state === 'lost') e.forceChase(pr); }
        if (e.state === 'chase' || (d < 11 && near)) this.fear = Math.max(this.fear, e.state === 'chase' ? 0.5 + 0.35 * Math.max(0, 1 - d / 12) : (1 - d / 11) * (this.eClear ? 0.65 : 0.35));
      }
      if (this.ui.phase !== 'playing') return;
      this.triggers(dt);
      this.hazards(dt);
      this.apparate(dt);
      // the face behind the glass only strikes once you have looked at it
      if (this.watchGlass && this.gh.on) {
        const gx = this.gh.from.x - p.x, gz = this.gh.from.z - p.z, gl = Math.hypot(gx, gz);
        if (this.gh.t > 0.75 && (gx * pr.dirX + gz * pr.dirZ) / gl > 0.86 && gl < 14 && this.st.world.clear(p.x, p.y + 1.6, p.z, this.gh.from.x, 6.9, this.gh.from.z)) {
          this.watchGlass = false;
          this.sound.stinger(1); this.fear = 1; this.shake = 0.9;
          this.strobe(94, 30, 5, 9, 0.7);
          this.ghost.pose.jaw = 1; this.ghost.pose.arms = 1.2; this.ghost.pose.tilt = 0.8;
          this.after(0.75, () => { this.cut(92, 30, 5, 16, 1.6); this.gh.on = false; this.ghost.root.visible = false; });
          this.after(4, () => this.say('می‌داند این‌جایی.', 3));
        } else if (this.gh.t > 6.6) this.watchGlass = false;
      }

      // checkpoint position: only somewhere calm
      this.safeT -= dt;
      if (this.safeT < 0) {
        this.safeT = 1;
        if (pl.grounded && !pl.hidden && !pl.crouch && this.headstart <= 0 && (e.state === 'dormant' || (e.state !== 'chase' && e.dist(pr) > 13))) this.safe = { pos: [p.x, p.y, p.z], yaw: pl.yaw };
      }
      this.zoneT -= dt;
      if (this.zoneT < 0) { this.zoneT = 0.4; const z = this.st.zoneLabel(p.x, p.z, p.y); if (z !== this.ui.zone && z !== 'ریل‌ها') this.patch({ zone: z, zoneKey: this.ui.zoneKey + 1 }); }
      if (this.helpT > 0 && (this.helpT -= dt) <= 0) this.patch({ help: false });
      this.hintT += dt;
      if (this.hintT > 100) { this.hintT = 25; const o = OBJECTIVES[this.step()]; if (o) this.say(o.hint, 5.5); }
      if (this.subT > 0 && (this.subT -= dt) <= 0) this.patch({ sub: '' });
      this.fovK += ((pl.sprinting && Math.hypot(pl.vel.x, pl.vel.z) > 3.4 ? 1 : 0) - this.fovK) * Math.min(1, dt * 5);
    } else if (ph === 'dying') this.dying(dt);
    else if (ph === 'cutscene') {
      const film = this.ending;
      if (film) {
        const on = film.update(dt, this.cam.aspect);
        if (film.sting === 'glimpse') this.sound.glimpse(); else if (film.sting === 'big') this.sound.stinger(1); else if (film.sting === 'attack') this.sound.attack();
        if (film.sub !== this.ui.sub) this.patch({ sub: film.sub, subKey: this.ui.subKey + 1 });
        if (!on) this.patch({ phase: 'ended', sub: '', stats: this.stats() });
      }
    }

    // doors, lever, falling and rolling props
    for (const d of this.st.doors) {
      const to = d.open ? 1 : 0;
      if (d.t !== to) { const sp = d.kind === 'lift' ? 0.3 : d.kind === 'slide' ? 0.75 : 2.4; d.t = to > d.t ? Math.min(1, d.t + dt * sp) : Math.max(0, d.t - dt * sp); this.poseDoor(d); }
    }
    if (this.has('power') && this.lever.rotation.x > -2.4) this.lever.rotation.x = Math.max(-2.4, this.lever.rotation.x - dt * 5);
    if (this.boxT >= 0) {
      this.boxT += dt;
      const k = Math.min(1, this.boxT / 0.55);
      const f = this.st.spots.fallBox;
      this.box.position.set(f[0] + k * 1.25, 7.93 - 2.7 * k * k, f[2]);
      this.box.rotation.set(k * 1.2, 0.3, -k * 1.62);
    }
    if (this.cartT >= 0 && this.cartT < 3) { this.cartT += dt; this.cart.position.x = 66 - 8 * (1 - Math.pow(1 - Math.min(1, this.cartT / 3), 2)); }

    this.fear *= Math.exp(-dt * 0.9);
    this.hurtFx *= Math.exp(-dt * 1.5);
    this.shake *= Math.exp(-dt * 3.4);
    if (ph !== 'dying') this.fade = Math.min(1, this.fade + dt * 0.75);
  }
  private promptNow: UI['prompt'] = null;
  private clearT = 0;

  private apparate(dt: number) {
    const g = this.gh;
    if (!g.on) return;
    g.t += dt;
    const o = this.ghost.root;
    if (g.speed) {
      const l = g.to.clone().sub(g.from), L = l.length();
      const k = Math.min(1, (g.t * g.speed) / L);
      o.position.copy(g.from).addScaledVector(l, k);
      if (k >= 1) g.t = g.dur;
    } else {
      const p = this.player.pos;
      o.rotation.y = Math.atan2(p.x - o.position.x, p.z - o.position.z);
      this.ghost.pose.tilt = Math.min(0.9, g.t * 0.3);
    }
    this.ghost.update(dt, g.speed, this.torchOn ? 0.5 : 0.08, 1.6);
    if (this.ghost.stepped && g.speed) this.sound.enemyStep({ x: o.position.x, y: o.position.y + 1, z: o.position.z }, true, g.speed > 4);
    if (g.t >= g.dur) { g.on = false; o.visible = false; g.end?.(); }
  }

  private dying(dt: number) {
    this.dieT += dt;
    const t = this.dieT, p = this.player;
    if (this.dieBy) {
      const b = this.enemy.body, e = this.enemy;
      if (p.hidden && t < dt * 1.5) p.leaveHide();
      // he lifts you to his own eye level: the head is pinned in front of the lens
      if (t < dt * 1.5) { this.dieYaw = Math.atan2(p.pos.x - e.x, p.pos.z - e.z); this.dieAt.set(e.x, e.y, e.z); }
      const a = this.dieYaw;
      e.yaw = a;
      b.pose = { lean: 0.62, arms: t < 0.25 ? 1.4 : 0.25, reach: t < 0.25 ? 0 : 1, jaw: Math.min(1.25, t * 1.3), tilt: Math.sin(t * 23) * 0.22, look: 0, stoop: 0.62 };
      b.root.position.copy(this.dieAt);
      b.root.rotation.y = a;
      b.update(dt, 0, 0.25, 2.6);
      b.root.updateMatrixWorld(true);
      const eye = this.cam.position;
      const h = b.head.getWorldPosition(new THREE.Vector3());
      const gap = 0.74 - Math.min(1, Math.max(0, t - 0.5) / 1.1) * 0.3;
      const goal = new THREE.Vector3(eye.x - Math.sin(a) * gap, p.pos.y + 1.6, eye.z - Math.cos(a) * gap);
      const pull = 1 - Math.exp(-t * 9);
      const off = goal.sub(h).multiplyScalar(pull);
      b.root.position.add(off);
      b.root.updateMatrixWorld(true);
      h.add(off);
      const yaw = Math.atan2(-(h.x - eye.x), -(h.z - eye.z));
      let dy = yaw - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += dy * Math.min(1, dt * 13);
      const pit = Math.atan2(h.y - eye.y, Math.hypot(h.x - eye.x, h.z - eye.z));
      p.pitch += (Math.max(-0.6, Math.min(0.6, pit)) - p.pitch) * Math.min(1, dt * 12);
      this.faceLight.position.set(eye.x + (h.x - eye.x) * 0.35 + 0.12, h.y - 0.28, eye.z + (h.z - eye.z) * 0.35);
      this.faceLight.intensity = (Math.sin(t * 47) > -0.35 ? 1.5 : 0.15) * Math.min(1, t * 5);
      this.shake = 0.5 + t * 0.35;
      this.fear = 1; this.hurtFx = Math.max(this.hurtFx, t > 1.15 ? 1 : 0.3);
      this.fade = t > 1.75 ? 0 : 1;
      p.camY += (p.pos.y + 1.55 - p.camY) * Math.min(1, dt * 8);
    } else {
      p.camY += (p.pos.y + 0.25 - p.camY) * Math.min(1, dt * 3);
      p.pitch += (0.5 - p.pitch) * dt * 2;
      this.fade = Math.max(0, 1 - t / 2.2);
      this.hurtFx = 0.8;
    }
    if (t > 2.9) { this.faceLight.intensity = 0; this.input.unlock(); this.sound.silence(0.35, 1); this.patch({ phase: 'gameover', stats: this.stats(), hasSave: !!load<Save>(SAVE) }); }
  }
  private stats() { return { time: Math.round(this.played), notes: Object.keys(NOTES).filter((n) => this.has('n_' + n)).length, deaths: this.deaths }; }
  private win() {
    this.flags.add('escaped');
    this.input.active = false; this.input.clear(); this.input.unlock();
    this.enemy.sleep();
    const film = (this.ending = new Ending(this.tex, this.settings.quality === 'low', new CineSound(this.sound)));
    film.load()
      .then(async () => { film.cam.aspect = this.cam.aspect; try { await this.r.compileAsync(film.scene, film.cam); } catch { /* compile lazily */ } film.ready = true; })
      .catch((e) => { console.error(e); if (this.ending === film) this.patch({ phase: 'ended', stats: this.stats() }); });
    store(SAVE, null);
    this.patch({ phase: 'cutscene', objective: null, prompt: null, sub: '', danger: 0, hasSave: false });
  }
  skipEnding() { if (this.ui.phase !== 'cutscene') return; this.ending?.dispose(); this.ending = null; this.patch({ phase: 'ended', sub: '', stats: this.stats() }); }

  /* ================= frame ================= */

  private resize = () => {
    const el = this.r.domElement.parentElement;
    if (!el) return;
    const w = Math.max(2, el.clientWidth), h = Math.max(2, el.clientHeight);
    const pr = Math.min(devicePixelRatio || 1, this.q.scale) * (this.q.scale < 1 ? this.q.scale : 1) * this.res;
    this.r.setPixelRatio(1);
    this.r.setSize(Math.round(w * pr), Math.round(h * pr), false);
    this.cam.aspect = w / h;
    this.post.size(Math.round(w * pr), Math.round(h * pr));
    this.cam.updateProjectionMatrix();
  };

  private menuShot(dt: number) {
    const t = this.t;
    const c = this.cam;
    c.fov = this.cam.aspect < 1 ? 74 : 52;
    c.position.set(73.6 + Math.sin(t * 0.05) * 1.1, 1.45 + Math.sin(t * 0.31) * 0.05, 48.7 + Math.sin(t * 0.073) * 0.5);
    c.rotation.set(0.03 + Math.sin(t * 0.17) * 0.008, -Math.PI / 2 - 0.1 + Math.sin(t * 0.06) * 0.05, Math.sin(t * 0.11) * 0.006, 'YXZ');
    // every so often, someone is standing down the platform
    const k = t % 23;
    const show = k > 9 && k < 17;
    this.ghost.root.visible = show;
    if (show) {
      this.ghost.root.position.set(85.4, 0, 50.7);
      this.ghost.root.rotation.y = -1.8;
      this.ghost.pose = { lean: 0.14, arms: 0, reach: 0, jaw: 0, tilt: k > 14 ? 0.95 : 0, look: 0, stoop: 0 };
      this.ghost.update(Math.max(dt, 1e-3), 0, 0.14, 1.6);
    }
    if ((k > 8.8 && k < 9.1) || (k > 16.8 && k < 17.2)) for (const l of this.rig.near(83, 49, 3, 18)) l.cut = 0.15;
    this.aura.position.copy(c.position);
    this.rig.power = 1;
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const cap = this.settings.fpsCap;
    const raw = (now - this.last) / 1000;
    if (cap && raw < 1 / cap - 0.002) return;
    this.last = now;
    const dt = Math.min(this.ui.phase === 'cutscene' ? 0.2 : 0.05, Math.max(0.0005, raw));
    this.frames++; this.fpsT += raw;
    if (this.fpsT > 1) {
      const fps = this.frames / this.fpsT;
      this.frames = 0; this.fpsT = 0;
      if (this.settings.showFps) this.patch({ fps: Math.round(fps) });
      // adaptive resolution keeps slower GPUs playable
      const goal = this.input.touch ? 27 : cap === 30 ? 26 : 46;
      this.slow = fps < goal ? this.slow + 1 : fps > 57 ? this.slow - 0.34 : Math.max(0, this.slow - 0.5);
      if (this.slow >= (fps < 18 ? 1 : 3) && this.res > 0.42) { this.res -= 0.12; this.slow = 0; this.resize(); } else if (this.slow <= -10 && this.res < 1) { this.res = Math.min(1, this.res + 0.12); this.slow = 0; this.resize(); }
    }
    // fades follow the clock, not the frame count, so slow machines are not left in the dark
    if (raw > dt && this.ui.phase !== 'dying' && this.ui.phase !== 'paused' && this.ui.phase !== 'map') this.fade = Math.min(1, this.fade + Math.min(0.5, raw - dt) * 0.75);
    this.frame(dt);
  };

  private frame(dt: number) {
    const ph = this.ui.phase;
    const live = ph !== 'paused' && ph !== 'note' && ph !== 'map';
    if (live) this.sim(dt);
    this.draw(live ? dt : 0);
    this.acc += dt; this.emitT -= dt;
    if (this.emitT <= 0) { this.emitT = 0.07; this.emit(); }
  }
  private emit() {
    if (this.ui.phase !== 'playing') return;
    const p = this.player, e = this.enemy;
    const d = e.state === 'dormant' || !this.sameFloor() ? 99 : e.dist(this.prey());
    const danger: UI['danger'] = e.state === 'chase' || e.state === 'attack' || e.state === 'recover' ? 3 : e.state !== 'dormant' && (e.awareness > 0.35 || e.state === 'investigate' || e.state === 'search') && d < 26 ? 2 : d < 15 ? 1 : 0;
    const n: Partial<UI> = {
      prompt: this.promptNow, stamina: Math.round(p.stamina), health: Math.round(p.health), torch: this.torchOn, hasTorch: this.has('flash'), crouch: this.input.crouch, sprint: p.sprinting, hidden: !!p.hidden, under: !!p.hidden?.seat, danger,
      items: Object.values(ITEMS).filter((x) => this.has(x.flag) && !(x.flag === 'fuse' && this.has('fuseIn'))).map((x) => x.name),
    };
    const s = JSON.stringify(n);
    if (s !== this.snap) { this.snap = s; this.patch(n); }
  }

  private draw(dt: number) {
    const ph = this.ui.phase, c = this.cam, t = this.t, pl = this.player;
    const f = this.post.final.uniforms;
    f.uT.value = t;
    f.uGain.value = (this.q.reflect ? 1.45 : 1.5) * this.settings.bright;
    if (ph === 'cutscene' || ph === 'ended' ) {
      if (!this.ending) { this.r.setRenderTarget(null); this.r.setClearColor(0); this.r.clear(); return; }
      this.audio(dt, true);
      f.uFear.value = this.ending.fear; f.uHurt.value = 0; f.uRed.value = 0;
      f.uFade.value = ph === 'ended' ? 0 : this.ending.fade;
      if (ph === 'ended') { this.r.setRenderTarget(null); this.r.setClearColor(0); this.r.clear(); return; }
      this.post.render(this.ending.scene, this.ending.cam);
      return;
    }
    const inMenu = ph === 'menu' || ph === 'gate' || ph === 'boot' || ph === 'off';
    if (inMenu) this.menuShot(dt);
    else {
      pl.view(c, t, this.shake);
      const base = c.aspect < 1 ? 82 : 72;
      c.fov = base + this.fovK * 10 + this.fear * Math.sin(t * 9) * 0.6 - (ph === 'dying' && this.dieBy ? Math.min(16, this.dieT * 14) : 0);
    }
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    const dir = c.getWorldDirection(new THREE.Vector3());

    // torch lags a little behind the eyes
    const show = !inMenu && this.torchOn && !(ph === 'dying' && this.dieBy);
    this.handQ.slerp(c.quaternion, dt ? 1 - Math.exp(-dt * 17) : 0);
    this.hand.visible = show && !pl.hidden;
    this.hand.position.copy(c.position);
    this.hand.quaternion.copy(this.handQ);
    const ed = this.enemy.state === 'dormant' ? 99 : Math.hypot(this.enemy.x - pl.pos.x, this.enemy.z - pl.pos.z, (this.enemy.y - pl.pos.y) * 2);
    const n = Math.sin(Math.floor(t * 19) * 91.7) * 0.5 + 0.5;
    const weak = ed < 8 ? (n > 0.24 + 0.4 * (1 - ed / 8) ? 1 : 0.25) : n > 0.985 ? 0.55 : 1;
    const beam = new THREE.Vector3(0, 0, -1).applyQuaternion(this.handQ);
    const muzzle = new THREE.Vector3(0.2, -0.19, -0.66).applyQuaternion(this.handQ).add(c.position);
    this.torch.position.copy(muzzle);
    this.torch.target.position.copy(c.position).addScaledVector(beam, 9);
    this.torch.target.updateMatrixWorld();
    // the eye stops down when the beam lands on something close
    let reach = 1;
    if (show) { const w = this.st.world, o = c.position; while (reach < 7 && w.clear(o.x, o.y, o.z, o.x + beam.x * reach, o.y + beam.y * reach, o.z + beam.z * reach, false)) reach += 0.75; }
    this.reach += (reach - this.reach) * Math.min(1, dt * 8);
    this.torch.intensity = show ? weak * (14 + 76 * Math.min(1, Math.pow(this.reach / 6.5, 1.5))) : 0;
    this.torch.castShadow = this.q.shadow > 0 && this.r.shadowMap.enabled;
    this.spill.position.copy(c.position).addScaledVector(beam, 1.3);
    this.spill.intensity = show ? 0.8 * weak : 0;
    if (!inMenu) this.aura.position.set(c.position.x, c.position.y + 0.3, c.position.z);
    this.aura.intensity = inMenu ? 0.1 : 0.42;
    const g = 0.5 + 0.5 * Math.sin(t * 2.4);
    for (const s of this.glints) { const o = s.parent!; if (o.visible) (s.material as THREE.SpriteMaterial).opacity = g * 0.5 * Math.max(0, 1 - o.position.distanceTo(c.position) / 9); }

    const threat = this.enemy.state !== 'dormant' && !inMenu ? this.enemy.body.root.position : null;
    this.rig.update(Math.max(dt, 1e-4), t, c.position, threat, this.enemy.state === 'chase');
    const red = this.has('power') ? 0.5 + 0.5 * Math.sin(t * 2.6) : 0;
    this.air.update(dt, t, c.position, show ? beam : dir, show ? weak : 0, red * 0.5);
    this.audio(dt, inMenu);

    const fear = Math.min(1, this.fear);
    f.uFear.value = inMenu ? 0.05 : fear * 0.85;
    f.uHurt.value = Math.min(1, this.hurtFx + (inMenu ? 0 : Math.max(0, 0.45 - pl.health / 100) * (0.7 + 0.3 * Math.sin(t * 5))));
    f.uRed.value = this.enemy.state === 'chase' && !inMenu ? 0.28 + 0.14 * Math.sin(t * 6) : 0;
    f.uFade.value = Math.max(0, this.fade);

    if (this.q.reflect > 0) {
      const p = c.position;
      const fl = this.st.world.floorAt(p.x, p.z);
      if (fl < 900) { const cell = Math.floor(p.z) * 140 + Math.floor(p.x); if (this.st.world.rampOf[cell] < 0) this.floorY = p.y - fl > 2.3 ? this.floorY : fl; }
      const vis = this.hand.visible, fog = this.air.fog.visible, du = this.air.dust.visible;
      this.hand.visible = this.air.fog.visible = this.air.dust.visible = false;
      const wv = this.r.domElement;
      this.refl.render(this.r, this.scene, c, this.floorY, Math.max(8, Math.round(wv.width * this.q.reflect)), Math.max(8, Math.round(wv.height * this.q.reflect)));
      this.hand.visible = vis; this.air.fog.visible = fog; this.air.dust.visible = du;
    } else this.refl.u.uReflOn.value = 0;
    this.post.render(this.scene, c);
  }

  private audio(dt: number, menu: boolean) {
    const c = this.ending ? this.ending.cam : this.cam;
    const d = c.getWorldDirection(new THREE.Vector3());
    const p = c.position, e = this.enemy;
    const z = this.st.world.zoneAt(p.x, p.z);
    const on = !menu && e.state !== 'dormant' && this.sameFloor();
    const dist = on ? e.dist(this.prey()) : 99;
    const lamps = this.st.lamps.filter((l) => l.kind === 'tube' && l.level > 0.02).sort((a, b) => (a.x - p.x) ** 2 + (a.z - p.z) ** 2 - (b.x - p.x) ** 2 - (b.z - p.z) ** 2).slice(0, 3);
    this.sound.update(Math.max(dt, 0.001), {
      l: { x: p.x, y: p.y, z: p.z, dx: d.x, dy: d.y, dz: d.z },
      tunnel: ({ tunnelW: 1, tunnelE: 1, track: 0.7, platform: 0.5, service: 0.4, emerg: 0.6, exit: 0.7 } as Record<string, number>)[z] ?? 0.12,
      film: this.ending ? 0.8 : 0, threat: this.ending ? Math.min(1, this.ending.fear * 1.5) : on ? Math.max(0, Math.min(1, 1 - dist / 21)) : this.gh.on ? 0.35 : 0, chase: on && e.state === 'chase', menu,
      enemy: on && dist < 45 ? { x: e.x, y: e.y, z: e.z } : null, enemyClear: this.eClear, exert: this.player.exert, hidden: !!this.player.hidden,
      lamps: this.ending ? [] : lamps, steam: { p: { x: this.st.steam.x, y: 0.5, z: 69.4 }, v: menu ? 0 : this.steamV },
      alarm: !menu && this.has('power') && !this.has('gate') ? { x: 74, y: 8, z: 24 } : !menu && this.has('stair') ? { x: 124, y: 5, z: 45 } : null,
      quiet: !!this.ending || this.ui.phase === 'gameover',
      room: !menu && !this.ending && ROOMS.has(z), nearness: on ? Math.max(0, Math.min(1, 1.3 - dist / 16)) : 0,
    });
  }

  /* ================= debug hooks for automated tests (#debug only) ================= */
  debug() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    return {
      g, THREE,
      stop() { cancelAnimationFrame(g.raf); g.raf = 0; },
      sim(sec: number, dt = 1 / 60) { for (let i = 0; i < sec / dt && g.ui.phase !== 'gameover'; i++) g.sim(dt); g.emit(); },
      draw() { g.draw(1 / 60); },
      flags: () => [...g.flags], step: () => g.step(), spots: () => g.spots, st: () => g.st, info: () => ({ ...g.r.info.render, programs: g.r.info.programs?.length, mem: g.r.info.memory }),
      setTorch(v: boolean) { g.torchOn = v; }, fadeIn() { g.fade = 1; }, rig: () => g.rig,
    };
  }
}

export const game = new Game();
