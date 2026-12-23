import * as THREE from 'three';
import type { World } from './world';
import type { Hide } from './station';

/* ------------------------------------------------------------------ */
/* Input: keyboard (physical codes, so a Persian layout works too),      */
/* pointer-lock mouse, and the values written by the touch controls.     */
/* ------------------------------------------------------------------ */
export class Input {
  keys = new Set<string>();
  joyX = 0;
  joyY = 0;
  lookX = 0;
  lookY = 0;
  jump = false;
  crouch = false;
  touchSprint = false;
  /** joystick pushed right up past its rim */
  joyRun = false;
  /**
   * Laptop touchpads are switched off by the system while a key is held down, so with a
   * touchpad you cannot hold W and look around. In this mode W and Shift are taps: one tap
   * starts walking, the hand is free for the pad, another tap stops.
   */
  pad = false;
  walk = false;
  run = false;
  private wDown = 0; private wWas = false; private rDown = 0; private rWas = false;
  // spotting a muted touchpad when the player said "mouse"
  private holdAt = 0; private sawMouse = false; private endAt = -1e9; private mute = 0;
  use = false;
  useHeld = false;
  torch = false;
  touch = false;
  active = false;
  locked = false;
  private lockAt = -1e9;
  private relockAt = 0;
  constructor(private el: HTMLElement, private cb: { pause(): void; esc(): void; touch(): void; map(): void; help(): void; pad(): void }) {
    addEventListener('keydown', this.kd);
    addEventListener('keyup', this.ku);
    addEventListener('blur', this.blur);
    document.addEventListener('mousemove', this.mm);
    document.addEventListener('pointerlockchange', this.plc);
    el.addEventListener('mousedown', this.md);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('touchstart', () => { if (!this.touch) { this.touch = true; cb.touch(); } }, { passive: true });
    this.touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  }
  private kd = (e: KeyboardEvent) => {
    if (e.code === 'Escape') { if (!e.repeat) this.cb.esc(); return; }
    if (e.code === 'KeyM' && !e.repeat) { this.cb.map(); return; }
    if (!this.active) return;
    if (e.code === 'KeyH' && !e.repeat) { this.cb.help(); return; }
    // stop Ctrl+S / Ctrl+D / Space scrolling from leaking to the browser
    if (/^(Key[WASDEFCQ]|Space|Control|Shift|Arrow)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    const shift = e.code === 'ShiftLeft' || e.code === 'ShiftRight', now = performance.now();
    if (/^Key[WASD]$/.test(e.code) && !this.moving()) { this.holdAt = now; this.sawMouse = false; }
    if (this.pad) {
      if (e.code === 'KeyW') { this.wDown = now; this.wWas = this.walk; this.walk = true; }
      if (e.code === 'KeyS' && this.walk) { this.walk = this.run = false; return; }
      if (shift) { this.rDown = now; this.rWas = this.run; this.run = true; }
    }
    this.keys.add(e.code);
    // the browser may refuse to re-lock right after a menu; any key press tries again
    if (!this.locked && performance.now() > this.relockAt) { this.relockAt = performance.now() + 700; this.lock(); }
    if (e.code === 'Space') this.jump = true;
    if (e.code === 'KeyE') { this.use = true; this.useHeld = true; }
    if (e.code === 'KeyF') this.torch = true;
    if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyC') this.crouch = !this.crouch;
  };
  private ku = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    const now = performance.now();
    if (this.pad) {
      // a tap latches; a real hold behaves like a normal key
      if (e.code === 'KeyW' && (this.wWas || now - this.wDown > 380)) this.walk = this.run = false;
      if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && (this.rWas || now - this.rDown > 380)) this.run = false;
    } else if (/^Key[WASD]$/.test(e.code) && !this.moving() && now - this.holdAt > 900 && !this.sawMouse) this.endAt = now;
    if (e.code === 'KeyE') this.useHeld = false;
  };
  private blur = () => { this.clear(); if (this.active) this.cb.pause(); };
  private mm = (e: MouseEvent) => {
    if (!this.active || this.touch) return;
    if (this.moving()) { this.sawMouse = true; this.mute = 0; } else if (!this.pad && performance.now() - this.endAt < 380) {
      // silent for the whole walk, alive the instant the key came up: that is a muted touchpad
      this.endAt = -1e9;
      if (++this.mute >= 3) { this.mute = 0; this.cb.pad(); }
    }
    // Only the very first event after locking can carry a bogus jump. Everything else counts,
    // however fast: at low frame rates an ordinary flick arrives as one large delta.
    if (performance.now() - this.lockAt < 80) return;
    const c = (v: number) => Math.max(-1600, Math.min(1600, v));
    this.lookX += c(e.movementX);
    this.lookY += c(e.movementY);
  };
  private md = () => {
    if (!this.active || this.touch) return;
    
    if (!this.locked) this.lock();
  };
  private plc = () => {
    const was = this.locked;
    this.locked = document.pointerLockElement === this.el;
    if (this.locked) this.lockAt = performance.now();
    if (was && !this.locked && this.active) this.cb.pause();
  };
  lock() {
    if (this.touch) return;
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => { /* drag-look keeps working; next click retries */ });
    } catch { /* pointer lock unavailable */ }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  private moving() { const k = this.keys; return k.has('KeyW') || k.has('KeyA') || k.has('KeyS') || k.has('KeyD'); }
  clear() {
    this.keys.clear(); this.walk = this.run = this.joyRun = false;
    this.joyX = this.joyY = this.lookX = this.lookY = 0;
    this.jump = this.use = this.useHeld = this.torch = false;
  }
  move(out: { x: number; y: number }) {
    const k = this.keys;
    let x = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + this.joyX;
    let y = (k.has('KeyW') || this.walk ? 1 : 0) - (k.has('KeyS') ? 1 : 0) + this.joyY;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    out.x = x; out.y = y;
  }
  /** arrow keys turn the view: many laptops mute the touchpad while a key is held */
  get turnX() { return (this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('ArrowLeft') ? 1 : 0); }
  get turnY() { return (this.keys.has('ArrowDown') ? 1 : 0) - (this.keys.has('ArrowUp') ? 1 : 0); }
  get sprint() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint || this.joyRun || (this.run && this.walk); }
}

const STAND = 1.75;
const CROUCH = 1.0;
const RADIUS = 0.3;
const STEP = 0.4;

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  grounded = true;
  crouch = false;
  sprinting = false;
  height = STAND;
  eye = 1.62;
  camY = 1.62;
  stamina = 100;
  health = 100;
  exert = 0;
  hidden: Hide | null = null;
  stir = 0;
  private turn = 0;
  private hideT = 0;
  private hideYaw = 0;
  private staWait = 0;
  private winded = false;
  private bob = 0;
  private bobAmp = 0;
  private stepD = 0;
  private lean = 0;
  private dip = 0;
  private safe = new THREE.Vector3();
  ev = { step: 0, land: 0, jump: false };
  constructor(private w: World) {}

  place(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y, z);
    this.safe.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.camY = y + 1.62;
    this.grounded = true;
    this.hidden = null;
    this.crouch = false; this.height = STAND; this.eye = 1.62;
  }
  enterHide(h: Hide) {
    this.hidden = h;
    this.hideT = 0;
    this.hideYaw = Math.atan2(-h.dx, -h.dz);
    this.vel.set(0, 0, 0);
    this.stir = 0;
  }
  leaveHide() {
    const h = this.hidden;
    if (!h) return;
    this.pos.set(h.x + h.dx * 0.82, h.y, h.z + h.dz * 0.82);
    this.w.resolve(this.pos, RADIUS, STAND, STEP);
    this.hidden = null;
  }

  update(dt: number, i: Input, sens: number, invert: boolean) {
    this.ev.step = 0; this.ev.land = 0; this.ev.jump = false;
    const look = i.touch ? 0.0052 : 0.0021;
    this.turn += (i.turnX * 2.5 - this.turn) * Math.min(1, dt * 12);
    const lx = i.lookX * look * sens + this.turn * dt, ly = i.lookY * look * sens * (invert ? -1 : 1) + i.turnY * 1.5 * dt;
    i.lookX = i.lookY = 0;
    this.yaw -= lx;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - ly));

    if (this.hidden) {
      const h = this.hidden;
      this.hideT += dt;
      let d = Math.atan2(Math.sin(this.yaw - this.hideYaw), Math.cos(this.yaw - this.hideYaw));
      if (this.hideT < 0.5) d *= Math.exp(-dt * 12);
      this.yaw = this.hideYaw + Math.max(h.seat ? -1.15 : -0.55, Math.min(h.seat ? 1.15 : 0.55, d));
      this.pitch = Math.max(-0.3, Math.min(0.3, this.pitch));
      this.pos.x += (h.x - this.pos.x) * Math.min(1, dt * 9);
      this.pos.z += (h.z - this.pos.z) * Math.min(1, dt * 9);
      this.pos.y = h.y;
      this.camY += (h.y + (h.seat ? 0.2 : 1.56) - this.camY) * Math.min(1, dt * 9);
      this.stir = Math.max(0, Math.min(1, this.stir + (Math.abs(lx) + Math.abs(ly)) * 1.3 - dt * 0.55));
      this.stamina = Math.min(100, this.stamina + 16 * dt);
      this.exert += (0.15 - this.exert) * dt * 0.8;
      this.vel.set(0, 0, 0);
      this.bobAmp *= 0.9;
      this.sprinting = false;
      return;
    }

    const m = { x: 0, y: 0 };
    i.move(m);
    const moving = Math.hypot(m.x, m.y);
    // crouch, only stand up where there is room
    if (i.crouch) this.crouch = true;
    else if (this.crouch && this.w.fits(this.pos, RADIUS, STAND, STEP)) this.crouch = false;
    if (i.sprint && this.crouch && moving > 0.3) { i.crouch = false; }
    const th = this.crouch ? CROUCH : STAND;
    this.height = this.crouch ? CROUCH : th;
    this.eye += ((this.crouch ? 0.84 : 1.62) - this.eye) * Math.min(1, dt * 10);

    const want = i.sprint && m.y > 0.2 && !this.crouch && !this.winded && moving > 0.4;
    this.sprinting = want && this.stamina > 0;
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - 14.5 * dt);
      this.staWait = 0.9;
      if (this.stamina <= 0) { this.winded = true; i.touchSprint = false; }
    } else {
      this.staWait -= dt;
      if (this.staWait < 0) this.stamina = Math.min(100, this.stamina + (moving > 0.2 ? 12 : 19) * dt);
      if (this.stamina > 28) this.winded = false;
      if (moving < 0.1) i.touchSprint = false;
    }
    this.exert += ((this.sprinting ? 1 : 1 - this.stamina / 100) - this.exert) * dt * 0.9;

    const hurt = this.health < 35 ? 0.9 : 1;
    const sp = (this.crouch ? 1.35 : this.sprinting ? 5.25 : 2.75) * hurt * (m.y < -0.1 ? 0.78 : 1);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const wx = (m.x * c - m.y * s) * sp, wz = (-m.x * s - m.y * c) * sp;
    const acc = this.grounded ? (moving > 0.05 ? 10 : 13) : 2.2;
    this.vel.x += (wx - this.vel.x) * Math.min(1, dt * acc);
    this.vel.z += (wz - this.vel.z) * Math.min(1, dt * acc);

    if (i.jump && this.grounded && !this.crouch && this.stamina > 8) {
      this.vel.y = 5.35;
      this.grounded = false;
      this.stamina -= 7; this.staWait = Math.max(this.staWait, 0.6);
      this.ev.jump = true;
    }
    i.jump = false;

    const p = this.pos;
    const ox = p.x, oz = p.z;
    const L = Math.hypot(this.vel.x, this.vel.z) * dt;
    const n = Math.max(1, Math.ceil(L / 0.12));
    const st = this.grounded ? STEP : 0.3;
    for (let k = 0; k < n; k++) {
      const bx = p.x, bz = p.z;
      p.x += (this.vel.x * dt) / n;
      p.z += (this.vel.z * dt) / n;
      if (!this.w.resolve(p, RADIUS, this.height, st) && !this.w.fits(p, RADIUS * 0.8, this.height, st)) { p.x = bx; p.z = bz; }
    }
    // bleed off speed that a wall swallowed
    if (dt > 0) {
      const rx = (p.x - ox) / dt, rz = (p.z - oz) / dt;
      if (Math.abs(rx) < Math.abs(this.vel.x)) this.vel.x += (rx - this.vel.x) * 0.6;
      if (Math.abs(rz) < Math.abs(this.vel.z)) this.vel.z += (rz - this.vel.z) * 0.6;
    }

    if (this.grounded) {
      const g = this.w.groundAt(p.x, p.z, p.y + STEP + 0.02);
      if (g < p.y - 0.42) { this.grounded = false; this.vel.y = 0; } else p.y = g;
    } else {
      this.vel.y -= 15 * dt;
      const py = p.y;
      p.y += this.vel.y * dt;
      const roof = this.w.headroomAt(p.x, p.z, py + this.height - 0.05);
      if (this.vel.y > 0 && p.y + this.height > roof) { p.y = Math.max(py - 0.01, roof - this.height); this.vel.y = 0; }
      const g = this.w.groundAt(p.x, p.z, Math.max(py, p.y) + 0.3);
      if (this.vel.y <= 0 && p.y <= g) {
        this.ev.land = -this.vel.y;
        this.dip = Math.min(0.22, -this.vel.y * 0.028);
        if (-this.vel.y > 9.5) this.health -= (-this.vel.y - 9.5) * 9;
        p.y = g; this.vel.y = 0; this.grounded = true;
      }
    }
    // last-resort guard: never leave the station
    if (p.y < -12 || !Number.isFinite(p.x + p.y + p.z)) { p.copy(this.safe); this.vel.set(0, 0, 0); this.grounded = true; } else if (this.grounded && this.w.isOpen(Math.floor(p.x), Math.floor(p.z))) this.safe.copy(p);

    const v = Math.hypot(p.x - ox, p.z - oz) / Math.max(dt, 1e-4);
    if (this.grounded && v > 0.3) {
      this.stepD += v * dt;
      const stride = this.crouch ? 0.95 : this.sprinting ? 1.55 : 1.15;
      this.bob += (v * dt * Math.PI) / stride;
      if (this.stepD > stride) { this.stepD = 0; this.ev.step = this.crouch ? 0.12 : this.sprinting ? 1 : 0.45; }
    }
    this.bobAmp += ((this.grounded ? Math.min(1, v / 3) * (this.sprinting ? 1.7 : 1) : 0) - this.bobAmp) * Math.min(1, dt * 7);
    this.lean += (-m.x * 0.013 * Math.min(1, v / 2) - this.lean) * Math.min(1, dt * 6);
    this.dip *= Math.exp(-dt * 7);
    this.camY += (p.y + this.eye - this.camY) * Math.min(1, dt * (this.grounded ? 16 : 40));
  }

  /** writes head-bobbed view into the camera */
  view(cam: THREE.PerspectiveCamera, t: number, shake: number) {
    const b = this.bobAmp;
    const breath = Math.sin(t * (1.3 + this.exert * 3)) * (0.004 + this.exert * 0.011);
    const bx = Math.cos(this.bob) * 0.026 * b, by = -Math.abs(Math.sin(this.bob)) * 0.042 * b;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    cam.position.set(this.pos.x + bx * c, this.camY + by + breath - this.dip, this.pos.z - bx * s);
    const n = (k: number) => Math.sin(t * 37 * k) * Math.sin(t * 23.3 * k + k) * shake;
    cam.rotation.set(this.pitch + n(1) * 0.03 + by * 0.12, this.yaw + n(1.3) * 0.03, this.lean + Math.cos(this.bob) * 0.0035 * b + n(0.8) * 0.02, 'YXZ');
  }
}
