/* ------------------------------------------------------------------ */
/* Everything you hear is synthesised here with the Web Audio API.      */
/* ------------------------------------------------------------------ */

const R = Math.random;
const rr = (a: number, b: number) => a + R() * (b - a);

export interface Mix { master: number; music: number; sfx: number }
export interface Listener { x: number; y: number; z: number; dx: number; dz: number; dy: number }
type P3 = { x: number; y: number; z: number };

export class Sound {
  ctx: AudioContext | null = null;
  private out!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private mus!: GainNode;
  private verb!: ConvolverNode;
  private duck!: GainNode;
  /** the creature has its own path: rooms and quiet settings never hide him */
  private beast!: GainNode;
  private wall!: BiquadFilterNode;
  private wallG!: GainNode;
  private musG!: GainNode;
  private room = 0;
  private near = 0;
  private white!: AudioBuffer;
  private pink!: AudioBuffer;
  private brown!: AudioBuffer;
  private mix: Mix = { master: 0.9, music: 0.8, sfx: 0.9 };

  // continuous beds
  private wind!: { g: GainNode; f: BiquadFilterNode };
  private drone!: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode[] };
  private strings!: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode[] };
  private presence!: { g: GainNode; f: BiquadFilterNode; p: PannerNode };
  private steam!: { g: GainNode; p: PannerNode };
  private alarm!: { g: GainNode; p: PannerNode };
  private buzz: { g: GainNode; p: PannerNode; hum: number }[] = [];

  // schedulers
  private nextEvent = 3;
  private nextWhisper = 22;
  private nextDrip = 1;
  private beatAt = 0;
  private breathAt = 0;
  private seqAt = 0;
  private seqStep = 0;
  private seqSeed = 1;
  private chase = 0;
  private dread = 0;
  private chordAt = 0;
  private alarmOn = false;

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  /** must be called from a user gesture */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC({ latencyHint: 'interactive' }));
    void c.resume();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.22;
    this.out = c.createGain();
    this.out.connect(comp).connect(c.destination);
    this.duck = c.createGain();
    this.wall = c.createBiquadFilter(); this.wall.type = 'lowpass'; this.wall.frequency.value = 18000;
    this.wallG = c.createGain(); this.musG = c.createGain();
    this.duck.connect(this.wall).connect(this.wallG).connect(this.out);
    this.beast = c.createGain(); this.beast.connect(this.out);
    this.sfx = c.createGain(); this.sfx.connect(this.duck);
    this.amb = c.createGain(); this.amb.connect(this.duck);
    this.mus = c.createGain(); this.mus.connect(this.musG).connect(this.out);
    this.white = this.noise(2.5, 0); this.pink = this.noise(5, 1); this.brown = this.noise(6, 2);
    this.verb = c.createConvolver();
    this.verb.buffer = this.impulse(3.6);
    const vg = c.createGain(); vg.gain.value = 0.55;
    this.verb.connect(vg).connect(this.duck);
    const vm = c.createGain(); vm.gain.value = 0.3; this.mus.connect(vm).connect(this.verb);
    this.beds();
    this.setMix(this.mix);
  }
  setMix(m: Mix) {
    this.mix = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(m.master * 0.95, t, 0.05);
    this.mus.gain.setTargetAtTime(m.music * 0.85, t, 0.05);
    this.sfx.gain.setTargetAtTime(m.sfx, t, 0.05);
    this.beast.gain.setTargetAtTime(m.sfx > 0 ? 0.35 + m.sfx * 1.15 : 0, t, 0.05);
    this.amb.gain.setTargetAtTime(m.sfx * 0.9, t, 0.05);
  }
  setPaused(p: boolean) {
    if (!this.ctx) return;
    this.duck.gain.setTargetAtTime(p ? 0.12 : 1, this.ctx.currentTime, 0.12);
    this.beast.gain.setTargetAtTime(p || this.mix.sfx <= 0 ? 0 : 0.35 + this.mix.sfx * 1.15, this.ctx.currentTime, 0.12);
  }
  silence(v: number, tc = 0.3) { if (this.ctx) this.out.gain.setTargetAtTime(v * this.mix.master, this.ctx.currentTime, tc); }
  suspend(s: boolean) { if (this.ctx) void (s ? this.ctx.suspend() : this.ctx.resume()); }

  /* ---------- building blocks ---------- */
  private noise(sec: number, kind: number) {
    const c = this.ctx!;
    const n = Math.floor(sec * c.sampleRate);
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, l = 0;
    for (let i = 0; i < n; i++) {
      const w = R() * 2 - 1;
      if (kind === 0) d[i] = w;
      else if (kind === 1) { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; } else { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.4; }
    }
    const f = Math.min(4000, n >> 3);
    for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
    return b;
  }
  private impulse(sec: number) {
    const c = this.ctx!;
    const n = Math.floor(sec * c.sampleRate);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        lp += (R() * 2 - 1 - lp) * (0.55 - 0.47 * Math.min(1, t * 2.2));
        d[i] = lp * Math.pow(1 - t, 3.1) * (i < 900 ? 0.3 : 1);
      }
      for (const [ms, a] of [[23, 0.5], [41, 0.42], [67, 0.33], [98, 0.25], [151, 0.2]]) d[Math.floor(((ms + ch * 7) / 1000) * c.sampleRate)] += a;
    }
    return b;
  }
  private src(b: AudioBuffer, loop = false, rate = 1) {
    const s = this.ctx!.createBufferSource();
    s.buffer = b; s.loop = loop; s.playbackRate.value = rate;
    return s;
  }
  private filt(type: BiquadFilterType, f: number, q = 0.7) {
    const n = this.ctx!.createBiquadFilter();
    n.type = type; n.frequency.value = f; n.Q.value = q;
    return n;
  }
  private gain(v = 0) { const g = this.ctx!.createGain(); g.gain.value = v; return g; }
  private osc(type: OscillatorType, f: number) { const o = this.ctx!.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  private panner(p: P3, ref = 1.6, roll = 1.1) {
    const n = this.ctx!.createPanner();
    n.panningModel = 'HRTF'; n.distanceModel = 'inverse';
    n.refDistance = ref; n.rolloffFactor = roll; n.maxDistance = 90;
    this.move(n, p);
    return n;
  }
  private move(n: PannerNode, p: P3) {
    if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; } else (n as unknown as { setPosition(a: number, b: number, c: number): void }).setPosition(p.x, p.y, p.z);
  }
  /** one-shot output: optional 3D position, occlusion low-pass and reverb send */
  private dest(o: { at?: P3 | null; wet?: number; muffle?: boolean; ref?: number; life?: number; bus?: GainNode } = {}): AudioNode {
    const g = this.gain(1);
    let n: AudioNode = g;
    if (o.muffle) { const f = this.filt('lowpass', o.bus === this.beast ? 1700 : 520); n.connect(f); n = f; }
    const nodes: AudioNode[] = [g, n];
    if (o.at) { const p = this.panner(o.at, o.ref ?? 1.6); n.connect(p); n = p; nodes.push(p); }
    n.connect(o.bus ?? this.sfx);
    const w = this.gain(o.wet ?? 0.35);
    n.connect(w); w.connect(this.verb);
    nodes.push(w);
    setTimeout(() => nodes.forEach((x) => { try { x.disconnect(); } catch { /* already gone */ } }), (o.life ?? 6) * 1000);
    return g;
  }
  private burst(d: AudioNode, t: number, o: { buf?: AudioBuffer; type?: BiquadFilterType; f: number; f2?: number; q?: number; a?: number; dur: number; v: number; rate?: number }) {
    const s = this.src(o.buf ?? this.white, true, o.rate ?? 1);
    const f = this.filt(o.type ?? 'bandpass', o.f, o.q ?? 1);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = this.gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.v, t + (o.a ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(f).connect(g).connect(d);
    s.start(t, R() * 2); s.stop(t + o.dur + 0.05);
  }
  private tone(d: AudioNode, t: number, o: { type?: OscillatorType; f: number; f2?: number; a?: number; dur: number; v: number; vib?: number; vibF?: number }) {
    const s = this.osc(o.type ?? 'sine', o.f);
    s.frequency.setValueAtTime(o.f, t);
    if (o.f2) s.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + o.dur);
    if (o.vib) { const l = this.osc('sine', o.vibF ?? 6); const lg = this.gain(o.vib); l.connect(lg).connect(s.frequency); l.start(t); l.stop(t + o.dur + 0.05); }
    const g = this.gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.v, t + (o.a ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(g).connect(d);
    s.start(t); s.stop(t + o.dur + 0.05);
  }
  private curve(k: number) {
    const w = this.ctx!.createWaveShaper();
    const a = new Float32Array(257);
    for (let i = 0; i < 257; i++) { const x = i / 128 - 1; a[i] = Math.tanh(x * k); }
    w.curve = a;
    return w;
  }

  /* ---------- continuous beds ---------- */
  private beds() {
    const c = this.ctx!;
    const t = c.currentTime;
    // room tone and tunnel wind
    const wg = this.gain(0.1), wf = this.filt('bandpass', 260, 1.1);
    const ws = this.src(this.pink, true); ws.connect(wf).connect(wg).connect(this.amb); wg.connect(this.verb); ws.start(t);
    const lfo = this.osc('sine', 0.07), lg = this.gain(110); lfo.connect(lg).connect(wf.frequency); lfo.start(t);
    const lfo2 = this.osc('sine', 0.031), lg2 = this.gain(70); lfo2.connect(lg2).connect(wf.frequency); lfo2.start(t);
    this.wind = { g: wg, f: wf };
    const rs = this.src(this.brown, true), rg = this.gain(0.2); rs.connect(rg).connect(this.amb); rs.start(t);
    // drone: a low cluster that never settles on a chord
    const dg = this.gain(0.0), df = this.filt('lowpass', 170, 2);
    const os = [36.7, 36.95, 55.3, 73.1, 77.6].map((f, i) => { const o = this.osc(i < 2 ? 'sine' : 'sawtooth', f); const g = this.gain(i < 2 ? 0.55 : 0.12); o.connect(g).connect(df); o.start(t); return o; });
    df.connect(dg).connect(this.mus);
    this.drone = { g: dg, f: df, o: os };
    // strings: detuned semitone cluster, opened by fear
    const sg = this.gain(0), sf = this.filt('lowpass', 500, 1.2);
    const tr = this.gain(0.7), tl = this.osc('sine', 7.3), tlg = this.gain(0.3); tl.connect(tlg).connect(tr.gain); tl.start(t);
    const so = [220, 233.6, 246.1, 330.4, 349.9, 466.7].map((f) => { const o = this.osc('sawtooth', f); o.detune.value = rr(-14, 14); const g = this.gain(0.085); o.connect(g).connect(sf); o.start(t); return o; });
    sf.connect(tr).connect(sg).connect(this.mus);
    this.strings = { g: sg, f: sf, o: so };
    // the creature's own body noise
    const pp = this.panner({ x: 0, y: 0, z: 0 }, 2.4, 1.4), pg = this.gain(0), pf = this.filt('lowpass', 900, 3);
    const ps = this.src(this.brown, true, 1.6), am = this.gain(0.6), al = this.osc('sawtooth', 19), alg = this.gain(0.5);
    al.connect(alg).connect(am.gain); al.start(t); ps.connect(pf).connect(am).connect(pg).connect(pp).connect(this.beast); ps.start(t);
    const po = this.osc('sawtooth', 41), pog = this.gain(0.16); po.connect(pog).connect(pf); po.start(t);
    this.presence = { g: pg, f: pf, p: pp };
    // steam jet
    const sp = this.panner({ x: 0, y: 0, z: 0 }, 2, 1.6), stg = this.gain(0), stf = this.filt('highpass', 2300);
    const ss = this.src(this.white, true); ss.connect(stf).connect(stg).connect(sp).connect(this.sfx); ss.start(t);
    this.steam = { g: stg, p: sp };
    // emergency klaxon
    const ap = this.panner({ x: 0, y: 0, z: 0 }, 5, 1), ag = this.gain(0), af = this.filt('bandpass', 700, 1.4), agate = this.gain(0);
    const ao = this.osc('square', 392), aw = this.osc('square', 0.62), awg = this.gain(70); aw.connect(awg).connect(ao.frequency);
    const gl = this.osc('square', 0.62), glg = this.gain(0.5); gl.connect(glg).connect(agate.gain); agate.gain.value = 0.5;
    ao.connect(af).connect(agate).connect(ag).connect(ap).connect(this.sfx); ap.connect(this.verb); ao.start(t); aw.start(t); gl.start(t);
    this.alarm = { g: ag, p: ap };
    // three roaming ballasts for the nearest fluorescent tubes
    for (let i = 0; i < 3; i++) {
      const bp = this.panner({ x: 0, y: 0, z: 0 }, 1.1, 1.7), bg = this.gain(0), bf = this.filt('bandpass', 1700 + i * 500, 0.8);
      const o1 = this.osc('sawtooth', 100), o2 = this.osc('square', 200.6 + i), g2 = this.gain(0.35);
      o1.connect(bf); o2.connect(g2).connect(bf); bf.connect(bg).connect(bp).connect(this.sfx); o1.start(t); o2.start(t);
      this.buzz.push({ g: bg, p: bp, hum: 0 });
    }
  }

  /* ---------- per frame ---------- */
  update(dt: number, s: {
    l: Listener; tunnel: number; threat: number; chase: boolean; menu: boolean; enemy: P3 | null; enemyClear: boolean;
    exert: number; hidden: boolean; lamps: { x: number; y: number; z: number; level: number }[];
    room: boolean; nearness: number; steam: { p: P3; v: number }; alarm: P3 | null; quiet: boolean; /** how much of the score plays under the ending */ film: number;
  }) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const L = c.listener;
    if (L.positionX) {
      L.positionX.value = s.l.x; L.positionY.value = s.l.y; L.positionZ.value = s.l.z;
      L.forwardX.value = s.l.dx; L.forwardY.value = s.l.dy; L.forwardZ.value = s.l.dz;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      const o = L as unknown as { setPosition(...a: number[]): void; setOrientation(...a: number[]): void };
      o.setPosition(s.l.x, s.l.y, s.l.z); o.setOrientation(s.l.dx, s.l.dy, s.l.dz, 0, 1, 0);
    }
    this.chase += ((s.chase ? 1 : 0) - this.chase) * Math.min(1, dt * (s.chase ? 2.4 : 0.32));
    this.dread += (s.threat - this.dread) * Math.min(1, dt * 0.8);
    const fear = Math.max(this.dread, this.chase);
    const set = (p: AudioParam, v: number, tc = 0.2) => p.setTargetAtTime(v, t, tc);
    const calm = s.film || (s.quiet ? 0 : 1);
    // behind a door the station drops away; it also gives way when he is close, so his steps read clearly
    this.room += ((s.room ? 1 : 0) - this.room) * Math.min(1, dt * 2.2);
    this.near += ((s.chase ? 0 : s.nearness) - this.near) * Math.min(1, dt * 1.6);
    set(this.wallG.gain, (1 - 0.62 * this.room) * (1 - 0.4 * this.near), 0.15);
    set(this.wall.frequency, 18000 * Math.pow(0.075, this.room), 0.15);
    set(this.musG.gain, (1 - (s.chase ? 0.2 : 0.68) * this.room) * (1 - 0.5 * this.near), 0.15);
    set(this.wind.g.gain, (0.12 + s.tunnel * 0.34) * (s.menu ? 0.7 : 1));
    this.wind.f.Q.value = 1 + s.tunnel * 2.4;
    set(this.drone.g.gain, calm * (0.2 + 0.16 * fear + 0.05 * Math.sin(t * 0.09)));
    set(this.drone.f.frequency, 130 + 90 * Math.sin(t * 0.053) + fear * 340);
    set(this.strings.g.gain, calm * (Math.pow(fear, 1.6) * 0.34 + Math.max(0, Math.sin(t * 0.047 + 1) - 0.55) * 0.1), 0.4);
    set(this.strings.f.frequency, 320 + fear * 2100 + this.chase * 900, 0.3);
    this.strings.o.forEach((o, i) => set(o.detune, Math.sin(t * (0.11 + i * 0.037) + i * 2) * (26 + fear * 40) + this.chase * 120, 0.4));
    if (s.enemy) {
      this.move(this.presence.p, { x: s.enemy.x, y: s.enemy.y + 1.8, z: s.enemy.z });
      set(this.presence.g.gain, s.chase ? 1.1 : 0.75, 0.15);
      set(this.presence.f.frequency, s.enemyClear ? (s.chase ? 1500 : 800) : 260, 0.15);
    } else set(this.presence.g.gain, 0);
    this.move(this.steam.p, s.steam.p);
    set(this.steam.g.gain, s.steam.v * 0.6, 0.06);
    if (s.alarm) this.move(this.alarm.p, s.alarm);
    if (!!s.alarm !== this.alarmOn) { this.alarmOn = !!s.alarm; set(this.alarm.g.gain, s.alarm ? 0.2 : 0, 0.3); }
    this.buzz.forEach((b, i) => {
      const l = s.lamps[i];
      if (l) this.move(b.p, l);
      set(b.g.gain, l ? l.level * 0.05 : 0, 0.02);
    });
    if (s.quiet) return;

    // heart: rate and weight follow how close he is
    const h = Math.max(s.threat, this.chase * 0.9);
    if (h > 0.12 && t > this.beatAt) {
      const v = 0.25 + h * 0.75;
      const d = this.dest({ wet: 0.03, life: 2 });
      this.tone(d, t + 0.01, { f: 62, f2: 34, dur: 0.17, v: v * 0.95, a: 0.008 });
      this.tone(d, t + 0.01, { type: 'triangle', f: 172, f2: 88, dur: 0.11, v: v * 0.3, a: 0.006 });
      this.tone(d, t + 0.2 - h * 0.05, { f: 52, f2: 30, dur: 0.15, v: v * 0.65, a: 0.008 });
      this.beatAt = t + 1.05 - h * 0.62;
    }
    // breath
    if (!s.menu && t > this.breathAt) {
      const e = Math.max(s.exert, h * 0.75);
      const k = s.hidden ? 0.45 : 1;
      const v = (0.018 + e * 0.12) * k;
      const len = 1.5 - e * 0.95;
      const d = this.dest({ wet: 0.06, life: 5 });
      this.burst(d, t, { f: 1500, f2: 2300, q: 1.2, a: len * 0.45, dur: len * 0.75, v });
      this.burst(d, t + len * 0.95, { f: 1250, f2: 620, q: 1.1, a: len * 0.2, dur: len * 1.05, v: v * 1.25 });
      if (e > 0.55 && R() < 0.4) this.tone(d, t + len, { type: 'triangle', f: rr(230, 280), f2: 180, dur: 0.24, v: 0.02 * k, a: 0.05 });
      this.breathAt = t + len * 2.1 + (1 - e) * 1.3;
    }
    // water
    this.nextDrip -= dt;
    if (this.nextDrip < 0) {
      this.nextDrip = rr(0.5, 4.2);
      const p = { x: s.l.x + rr(-14, 14), y: s.l.y - 1.4, z: s.l.z + rr(-14, 14) };
      const d = this.dest({ at: p, wet: 0.9, ref: 2.4 });
      const f = rr(900, 2300);
      this.tone(d, t, { f, f2: f * 1.7, dur: 0.07, v: 0.16, a: 0.002 });
      if (R() < 0.5) this.tone(d, t + 0.09, { f: f * 0.8, f2: f * 1.4, dur: 0.06, v: 0.08, a: 0.002 });
    }
    // distant life of the station
    this.nextEvent -= dt;
    if (this.nextEvent < 0) {
      this.nextEvent = rr(6, 17) * (1 - fear * 0.3);
      const a = rr(0, 6.28), q = rr(14, 30);
      const p = { x: s.l.x + Math.cos(a) * q, y: s.l.y + rr(-2, 3), z: s.l.z + Math.sin(a) * q };
      const k = R();
      if (k < 0.24) this.farTrain();
      else if (k < 0.5) this.pipeHit(p);
      else if (k < 0.66) this.metalGroan(p);
      else if (k < 0.8) this.farSteps(p);
      else if (k < 0.9) this.swell();
      else this.farDoor(p);
    }
    if (!s.menu) {
      this.nextWhisper -= dt * (0.7 + fear);
      if (this.nextWhisper < 0) { this.nextWhisper = rr(28, 70); this.whisper(R() < 0.4); }
    }
    this.score(t);
  }

  /* ---------- adaptive score ---------- */
  private score(t: number) {
    if (this.chordAt < t) {
      this.chordAt = t + rr(9, 21);
      if (this.chase < 0.2) {
        const d = this.dest({ wet: 0.9, bus: this.mus, life: 14 });
        const b = [110, 116.5, 123.5, 138.6, 155.6][Math.floor(R() * 5)] * (R() < 0.4 ? 2 : 1);
        for (const m of [1, rr(1.055, 1.066), rr(1.41, 1.43)]) this.tone(d, t, { type: 'triangle', f: b * m, f2: b * m * rr(0.96, 1.02), a: rr(2, 4), dur: rr(6, 9), v: 0.035 + this.dread * 0.03, vib: 1.4, vibF: rr(3, 6) });
      }
    }
    if (this.chase < 0.12) { this.seqAt = 0; return; }
    if (!this.seqAt) { this.seqAt = t + 0.05; this.seqStep = 0; }
    while (this.seqAt < t + 0.14) {
      const s = this.seqStep++;
      const v = this.chase;
      const at = this.seqAt;
      if (s % 32 === 0) this.seqSeed = R();
      const d = this.dest({ wet: 0.12, bus: this.mus, life: 3 });
      const b = s % 16;
      const kick = b === 0 || b === 6 || b === 10 || (this.seqSeed > 0.5 && b === 13) || (this.seqSeed < 0.3 && b === 3);
      if (kick) { this.tone(d, at, { f: 98, f2: 31, dur: 0.24, v: 0.85 * v }); this.burst(d, at, { buf: this.brown, type: 'lowpass', f: 420, dur: 0.12, v: 0.7 * v }); }
      if (b === 4 || b === 12 || R() < 0.07) this.burst(d, at, { f: rr(700, 2600), q: 3.5, dur: rr(0.08, 0.3), v: 0.36 * v });
      if (s % 2 === 0) this.burst(d, at, { type: 'highpass', f: 6000, dur: 0.035, v: 0.09 * v });
      const root = [55, 55, 58.27, 51.9][Math.floor(s / 16) % 4];
      if (b % 2 === 0) { const f = this.filt('lowpass', 260 + v * 700, 5); f.connect(d); this.tone(f, at, { type: 'sawtooth', f: root * (b === 14 ? 1.06 : 1), dur: 0.13, v: 0.34 * v }); }
      if (s % 32 === 28) this.tone(d, at, { type: 'sawtooth', f: 700, f2: 1500, dur: 0.5, a: 0.3, v: 0.05 * v, vib: 60, vibF: 13 });
      this.seqAt += 60 / 156 / 4 * (s % 2 ? 1.04 : 0.96) * 1.0;
    }
  }

  /* ---------- one shots ---------- */
  private go<T>(fn: (t: number) => T): T | void { if (this.ctx && this.ctx.state === 'running') return fn(this.ctx.currentTime + 0.003); }

  step(surface: 'tile' | 'concrete' | 'metal', loud: number, wetFloor: boolean) {
    this.go((t) => {
      const d = this.dest({ wet: 0.22 + loud * 0.3, life: 2.5 });
      const v = 0.12 + loud * 0.36;
      if (surface === 'metal') { this.tone(d, t, { type: 'triangle', f: rr(105, 135), f2: 70, dur: 0.2, v: v * 0.6 }); this.burst(d, t, { f: rr(500, 800), q: 5, dur: 0.16, v: v * 0.8 }); } else {
        this.burst(d, t, { buf: this.brown, type: 'lowpass', f: rr(210, 300), dur: 0.1, v: v * 1.5 });
        this.burst(d, t + 0.012, { f: surface === 'tile' ? rr(1800, 2600) : rr(900, 1500), q: 1.2, dur: 0.05, v: v * 0.3 });
      }
      if (surface === 'concrete') this.burst(d, t + 0.03, { type: 'highpass', f: 3200, dur: 0.07, v: v * 0.1, a: 0.02 });
      if (wetFloor) this.burst(d, t + 0.015, { f: rr(800, 1300), f2: 2600, q: 1.6, a: 0.02, dur: 0.14, v: v * 0.34 });
    });
  }
  land(v: number) { this.go((t) => { const d = this.dest({ wet: 0.4 }); this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 240, dur: 0.2, v: 0.5 + v * 0.5 }); this.burst(d, t, { f: 700, dur: 0.1, v: 0.12 }); }); }
  jump() { this.go((t) => { const d = this.dest({ wet: 0.1 }); this.burst(d, t, { f: 900, f2: 500, a: 0.02, dur: 0.16, v: 0.1 }); }); }

  /**
   * His footfall. Laptop and phone speakers lose everything under ~150 Hz, so the
   * weight is carried by a knock and a metal scrape in the range they can play.
   */
  enemyStep(p: P3, clear: boolean, run: boolean) {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.45, muffle: !clear, ref: run ? 6.5 : 5.5, bus: this.beast, life: 4 });
      const v = run ? 1.15 : 0.95;
      this.tone(d, t, { f: rr(120, 138), f2: 48, dur: 0.2, v: v * 0.8 });
      this.tone(d, t, { type: 'triangle', f: rr(235, 275), f2: 150, dur: 0.13, v: v * 0.75, a: 0.002 });
      this.burst(d, t, { buf: this.brown, type: 'bandpass', f: 380, q: 0.8, dur: 0.16, v: v * 1.7 });
      this.burst(d, t + 0.006, { f: rr(900, 1250), q: 1.6, dur: 0.075, v: v * 0.85, a: 0.002 });
      // needles touching the floor, then the dragged foot
      for (let i = 0; i < 4; i++) this.tone(d, t + 0.06 + i * rr(0.022, 0.05), { type: 'triangle', f: rr(2300, 4600), dur: 0.05, v: 0.13 * v, a: 0.001 });
      if (!run) this.burst(d, t + 0.24, { f: 1500, f2: 750, q: 2.4, a: 0.14, dur: 0.44, v: 0.42 });
    });
  }
  /** him working a door: rattling handle, a long hinge groan, the slam. Slow enough to react to. */
  beastDoor(p: P3, part: 'try' | 'open', clear: boolean) {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.55, muffle: !clear, ref: 7.5, bus: this.beast, life: 7 });
      if (part === 'try') {
        for (const k of [0, 0.12, 0.21, 0.52, 0.62, 0.95, 1.03, 1.12]) { this.burst(d, t + k, { f: rr(1300, 2100), q: 4, dur: 0.06, v: 1.1 }); this.tone(d, t + k, { type: 'triangle', f: rr(300, 380), dur: 0.07, v: 0.4, a: 0.001 }); }
        const f = this.filt('bandpass', 820, 5); f.connect(d);
        this.tone(f, t + 0.4, { type: 'sawtooth', f: 145, f2: 310, a: 0.4, dur: 2.2, v: 1.1, vib: 30, vibF: 11 });
      } else {
        this.burst(d, t, { buf: this.brown, type: 'bandpass', f: 420, q: 0.7, dur: 0.35, v: 2.4 });
        this.tone(d, t, { type: 'triangle', f: 210, f2: 90, dur: 0.35, v: 1 });
        this.burst(d, t + 0.02, { f: 1200, q: 2, dur: 0.25, v: 0.9 });
      }
    });
  }
  growl(p: P3, kind: 'alert' | 'sniff' | 'click', clear = true) {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.7, bus: this.beast, ref: kind === 'alert' ? 7 : 4.5, muffle: !clear && kind !== 'alert' });
      if (kind === 'click') {
        const n = 7 + Math.floor(R() * 12);
        let at = t;
        for (let i = 0; i < n; i++) { this.burst(d, at, { f: rr(900, 1500), q: 9, dur: 0.028, v: 0.9, a: 0.001 }); at += 0.035 + (i / n) * rr(0.03, 0.1); }
      } else if (kind === 'sniff') {
        for (let i = 0; i < 4; i++) this.burst(d, t + i * 0.42 + rr(0, 0.1), { f: 2100, f2: 900, q: 2.2, a: 0.1, dur: 0.24, v: 0.5 });
        this.voice(d, t + 1.8, 1.1, 58, 0.5);
      } else {
        this.voice(d, t, 1.7, 118, 1.1);
        this.tone(d, t, { type: 'sawtooth', f: 520, f2: 1250, dur: 1.3, a: 0.12, v: 0.16, vib: 130, vibF: 27 });
        this.burst(d, t, { f: 1500, f2: 3400, q: 1.4, a: 0.1, dur: 1.4, v: 0.6 });
      }
    });
  }
  /** throat: distorted saws through moving formants */
  private voice(d: AudioNode, t: number, dur: number, f0: number, v: number) {
    const sh = this.curve(5);
    const g = this.gain(0);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.09); g.gain.setValueAtTime(v, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const [f, f2, q] of [[620, 420, 5], [1150, 1700, 7], [2600, 2100, 6]]) { const b = this.filt('bandpass', f, q); b.frequency.linearRampToValueAtTime(f2, t + dur); sh.connect(b).connect(g); }
    g.connect(d);
    for (const k of [1, 1.013, 0.503]) {
      const o = this.osc('sawtooth', f0 * k), og = this.gain(0.4), l = this.osc('square', rr(21, 37)), lg = this.gain(f0 * 0.28);
      o.frequency.linearRampToValueAtTime(f0 * k * 0.62, t + dur);
      l.connect(lg).connect(o.frequency); o.connect(og).connect(sh);
      o.start(t); l.start(t); o.stop(t + dur + 0.1); l.stop(t + dur + 0.1);
    }
  }
  /** unintelligible voices; close = right behind the ear */
  whisper(close: boolean, at?: P3) {
    this.go((t0) => {
      const c = this.ctx!;
      const side = R() < 0.5 ? -1 : 1;
      let out: AudioNode;
      if (at) out = this.dest({ at, wet: 0.8, ref: 3 });
      else {
        const p = c.createStereoPanner ? c.createStereoPanner() : null;
        const d = this.dest({ wet: close ? 0.12 : 0.9, life: 7 });
        if (p) { p.pan.value = side * (close ? 0.96 : 0.5); p.connect(d); out = p; } else out = d;
      }
      const n = 5 + Math.floor(R() * 8);
      let t = t0;
      const v = close ? 0.34 : 0.16;
      for (let i = 0; i < n; i++) {
        const len = rr(0.07, 0.24);
        const vowel = [[720, 1150], [420, 1950], [340, 2300], [520, 900], [640, 1700]][Math.floor(R() * 5)];
        for (const f of vowel) this.burst(out, t, { f: f * rr(0.95, 1.1), q: 7, a: len * 0.3, dur: len, v });
        if (R() < 0.55) this.burst(out, t + len * 0.7, { type: 'highpass', f: rr(4200, 6800), a: 0.02, dur: rr(0.05, 0.13), v: v * 0.42 });
        t += len * rr(0.75, 1.15) + (R() < 0.2 ? 0.18 : 0);
      }
    });
  }
  private farTrain() {
    this.go((t) => {
      const d = this.dest({ wet: 0.9, bus: this.amb, life: 16 });
      const s = this.src(this.brown, true, 0.8), f = this.filt('lowpass', 90), g = this.gain(0);
      f.frequency.linearRampToValueAtTime(260, t + 5); f.frequency.linearRampToValueAtTime(70, t + 12);
      g.gain.linearRampToValueAtTime(0.85, t + 5.5); g.gain.linearRampToValueAtTime(0, t + 12.5);
      s.connect(f).connect(g).connect(d); s.start(t); s.stop(t + 13);
      for (let i = 0; i < 12; i++) for (const k of [0, 0.16]) this.burst(d, t + 2 + i * 0.68 + k, { buf: this.brown, type: 'bandpass', f: 180, q: 2, dur: 0.12, v: 0.22 * Math.sin((i / 11) * Math.PI) });
      if (R() < 0.6) this.tone(d, t + 5, { type: 'triangle', f: 1480, f2: 1180, dur: 3.4, a: 1.2, v: 0.016, vib: 14, vibF: 9 });
    });
  }
  pipeHit(p: P3, v = 1) {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.9, ref: 5, life: 7 });
      const n = 1 + Math.floor(R() * 4);
      let at = t;
      for (let k = 0; k < n; k++) {
        const b = rr(170, 420);
        [1, 2.76, 5.4, 8.93].forEach((m, i) => this.tone(d, at, { f: b * m, dur: 1.7 / (i + 1), v: (0.32 * v) / (i + 1), a: 0.001 }));
        this.burst(d, at, { f: 2100, dur: 0.03, v: 0.3 * v });
        at += rr(0.12, 0.65);
      }
    });
  }
  metalGroan(p: P3) {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.95, ref: 6, life: 9 });
      const f = this.filt('bandpass', rr(300, 520), 6);
      f.frequency.linearRampToValueAtTime(rr(180, 800), t + 3); f.connect(d);
      this.tone(f, t, { type: 'sawtooth', f: rr(62, 96), f2: rr(48, 120), dur: rr(2.4, 4), a: 0.7, v: 0.9, vib: 9, vibF: rr(3, 11) });
    });
  }
  farSteps(p: P3, n = 5) { this.go((t) => { const d = this.dest({ at: p, wet: 0.95, ref: 4.5 }); for (let i = 0; i < n; i++) this.burst(d, t + i * rr(0.42, 0.5), { buf: this.brown, type: 'lowpass', f: 330, dur: 0.13, v: 0.8 }); }); }
  private farDoor(p: P3) { this.go((t) => { const d = this.dest({ at: p, wet: 1, ref: 6 }); this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 260, dur: 0.5, v: 1.3 }); this.tone(d, t, { f: 72, f2: 40, dur: 0.6, v: 0.6 }); }); }
  private swell() { this.go((t) => { const d = this.dest({ wet: 0.8, bus: this.mus, life: 9 }); this.burst(d, t, { buf: this.pink, f: 300, f2: 1500, q: 5, a: 3.4, dur: 4.4, v: 0.3 }); this.tone(d, t, { type: 'sawtooth', f: 58, f2: 61, a: 3, dur: 4.3, v: 0.12 }); }); }

  door(p: P3, kind: 'open' | 'close' | 'locked' | 'bang' | 'lift' | 'slide') {
    this.go((t) => {
      const d = this.dest({ at: p, wet: 0.6, ref: kind === 'bang' ? 5 : 2.6, life: 8 });
      if (kind === 'locked') { for (const k of [0, 0.13, 0.24]) this.burst(d, t + k, { f: rr(1300, 1900), q: 4, dur: 0.05, v: 0.7 }); return; }
      if (kind === 'bang') { for (const k of [0, 0.34, 0.6]) { this.burst(d, t + k, { buf: this.brown, type: 'lowpass', f: 420, dur: 0.24, v: 1.5 }); this.tone(d, t + k, { f: 118, f2: 50, dur: 0.3, v: 0.8 }); this.burst(d, t + k, { f: 900, q: 4, dur: 0.2, v: 0.4 }); } return; }
      if (kind === 'lift' || kind === 'slide') {
        const L = kind === 'lift' ? 3.6 : 1.3;
        this.burst(d, t, { buf: this.brown, type: 'bandpass', f: 210, q: 1.5, a: 0.3, dur: L, v: 1.5 });
        this.tone(d, t, { type: 'sawtooth', f: 64, f2: 78, a: 0.2, dur: L, v: 0.25 });
        for (let i = 0; i < L * 9; i++) this.burst(d, t + i * 0.11, { f: rr(900, 1500), q: 5, dur: 0.05, v: 0.24 });
        return;
      }
      this.burst(d, t, { f: 1500, q: 3, dur: 0.05, v: 0.6 });
      const f = this.filt('bandpass', 760, 7); f.connect(d);
      const L = rr(0.5, 0.95);
      this.tone(f, t + 0.06, { type: 'sawtooth', f: rr(150, 230), f2: rr(240, 380), a: 0.1, dur: L, v: 0.5, vib: 24, vibF: rr(9, 19) });
      if (kind === 'close') this.burst(d, t + 0.35, { buf: this.brown, type: 'lowpass', f: 340, dur: 0.24, v: 1.2 });
    });
  }
  click(v = 0.4) { this.go((t) => { const d = this.dest({ wet: 0.05, life: 1 }); this.burst(d, t, { f: 3000, q: 2, dur: 0.018, v }); this.burst(d, t + 0.03, { f: 1700, q: 2, dur: 0.02, v: v * 0.6 }); }); }
  pickup() { this.go((t) => { const d = this.dest({ wet: 0.3 }); this.burst(d, t, { f: 2600, q: 2, dur: 0.05, v: 0.3 }); this.tone(d, t + 0.03, { type: 'triangle', f: 392, dur: 0.4, v: 0.07 }); this.tone(d, t + 0.12, { type: 'triangle', f: 523, dur: 0.55, v: 0.07 }); }); }
  paper() { this.go((t) => { const d = this.dest({ wet: 0.15 }); for (let i = 0; i < 6; i++) this.burst(d, t + i * rr(0.03, 0.06), { type: 'highpass', f: rr(2600, 5200), a: 0.01, dur: 0.07, v: 0.13 }); }); }
  objective() { this.go((t) => { const d = this.dest({ wet: 0.9, bus: this.mus }); this.tone(d, t, { type: 'triangle', f: 146.8, a: 0.05, dur: 1.8, v: 0.12 }); this.tone(d, t + 0.18, { type: 'triangle', f: 220, a: 0.05, dur: 1.8, v: 0.09 }); }); }
  zap(p: P3, v = 1) { this.go((t) => { const d = this.dest({ at: p, wet: 0.5, ref: 3 }); for (let i = 0; i < 6; i++) this.burst(d, t + i * rr(0.02, 0.06), { type: 'highpass', f: rr(1500, 5000), dur: 0.05, v: 0.6 * v }); this.tone(d, t, { type: 'square', f: 100, dur: 0.25, v: 0.25 * v }); }); }
  hurt() { this.go((t) => { const d = this.dest({ wet: 0.15 }); this.voiceHuman(d, t, 0.4, 210, 0.4); this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 500, dur: 0.2, v: 1 }); }); }
  private voiceHuman(d: AudioNode, t: number, dur: number, f0: number, v: number) {
    const a = this.filt('bandpass', 820, 5), b = this.filt('bandpass', 1300, 6); a.connect(d); b.connect(d);
    for (const f of [a, b]) this.tone(f, t, { type: 'sawtooth', f: f0, f2: f0 * 0.7, a: 0.03, dur, v, vib: 9, vibF: 8 });
    this.burst(d, t, { f: 1500, dur, a: 0.04, v: v * 0.25 });
  }
  heal() { this.go((t) => { const d = this.dest({ wet: 0.2 }); for (let i = 0; i < 4; i++) this.burst(d, t + i * 0.13, { type: 'highpass', f: 2200, a: 0.03, dur: 0.12, v: 0.12 }); this.burst(d, t + 0.6, { f: 1100, f2: 600, a: 0.2, dur: 0.7, v: 0.08 }); }); }
  power() {
    this.go((t) => {
      const d = this.dest({ wet: 0.7, life: 9 });
      this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 700, dur: 0.6, v: 1.6 });
      this.tone(d, t, { f: 80, f2: 36, dur: 0.7, v: 0.9 });
      this.tone(d, t + 0.4, { type: 'sawtooth', f: 24, f2: 100, a: 1.8, dur: 4.6, v: 0.16 });
      for (let i = 0; i < 6; i++) this.burst(d, t + 0.9 + i * 0.42, { buf: this.brown, type: 'lowpass', f: 520, dur: 0.3, v: 0.9 - i * 0.09 });
    });
  }
  crash(p: P3) { this.go((t) => { const d = this.dest({ at: p, wet: 0.7, ref: 5 }); for (let i = 0; i < 9; i++) { const a = t + i * rr(0.02, 0.09); this.burst(d, a, { buf: this.brown, type: 'lowpass', f: rr(300, 900), dur: 0.18, v: 1.2 - i * 0.1 }); this.tone(d, a, { type: 'triangle', f: rr(320, 1700), dur: 0.3, v: 0.16 }); } }); }
  roll(p: P3) { this.go((t) => { const d = this.dest({ at: p, wet: 0.6, ref: 3 }); for (let i = 0; i < 26; i++) this.burst(d, t + i * 0.09, { f: 1100 + (i % 3) * 300, q: 4, dur: 0.05, v: 0.24 * (1 - i / 28) }); this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 260, a: 0.2, dur: 2.5, v: 0.8 }); }); }
  /** jump-scare hit. size 0..1 */
  stinger(size = 1) {
    this.go((t) => {
      const d = this.dest({ wet: 0.5, bus: this.mus, life: 7 });
      const v = 0.2 + size * 0.32;
      const f = this.filt('lowpass', 7000); f.connect(d);
      for (const m of [311, 329.6, 349.2, 466.2, 493.9, 622, 698.5, 987]) this.tone(f, t, { type: 'sawtooth', f: m * 1.03, f2: m * rr(0.86, 0.99), a: 0.004, dur: 1 + size * 1.5, v: v * 0.3, vib: 16, vibF: rr(5, 9) });
      this.burst(d, t, { type: 'highpass', f: 900, dur: 0.5, v: v * 1.1 });
      this.tone(d, t, { f: 90, f2: 27, dur: 1.3, v: v * 2 });
      this.burst(d, t, { buf: this.brown, type: 'lowpass', f: 300, dur: 0.9, v: v * 2.4 });
    });
  }
  /** soft dread, for glimpses rather than shocks */
  glimpse() { this.go((t) => { const d = this.dest({ wet: 0.9, bus: this.mus, life: 9 }); for (const m of [523, 554, 740, 784]) this.tone(d, t, { type: 'sine', f: m * 1.5, f2: m * 1.44, a: 0.5, dur: 3.4, v: 0.055, vib: 6, vibF: 5 }); this.tone(d, t, { f: 49, a: 0.4, dur: 3.2, v: 0.5 }); }); }
  attack() {
    this.go((t) => {
      const d = this.dest({ wet: 0.25, life: 8 });
      this.voice(d, t, 1.9, 150, 0.95);
      this.voice(d, t + 0.05, 1.6, 245, 0.55);
      this.tone(d, t, { type: 'sawtooth', f: 900, f2: 2100, a: 0.05, dur: 1.4, v: 0.15, vib: 260, vibF: 31 });
      this.burst(d, t, { f: 2400, f2: 4600, q: 1, a: 0.04, dur: 1.5, v: 0.55 });
      for (let i = 0; i < 9; i++) this.burst(d, t + 1.15 + i * rr(0.03, 0.08), { f: rr(500, 1500), q: 5, dur: 0.06, v: 0.8 });
      this.burst(d, t + 1.2, { buf: this.brown, type: 'lowpass', f: 300, dur: 0.7, v: 2 });
    });
  }
  outside() {
    this.go((t) => {
      const d = this.dest({ wet: 0.35, life: 26 });
      this.burst(d, t, { buf: this.pink, type: 'lowpass', f: 700, a: 3, dur: 22, v: 0.3 });
      for (const [f, at] of [[293.7, 1], [370, 2.2], [440, 3.6], [587, 6], [554, 9], [440, 12]] as [number, number][]) this.tone(d, t + at, { type: 'triangle', f, a: 1.6, dur: 6, v: 0.05 });
    });
  }
  chime() { this.go((t) => { const d = this.dest({ wet: 1, life: 7 }); [659, 523, 587, 392].forEach((f, i) => this.tone(d, t + i * 0.5, { f: f * (1 - i * 0.012), dur: 1.3, v: 0.16 })); }); }
}

/* ------------------------------------------------------------------ */
/* Sounds of the ending: an engine, a crash, and a city running away     */
/* ------------------------------------------------------------------ */
export class CineSound {
  private eng: { g: GainNode; o: OscillatorNode[]; f: BiquadFilterNode } | null = null;
  constructor(private s: Sound) {}
  private c() { return this.s.ctx && this.s.ctx.state === 'running' ? this.s.ctx : null; }
  private out(v: number, wet: number, life: number, cut = 20000) {
    const c = this.s.ctx!, s = this.s as unknown as { sfx: GainNode; verb: ConvolverNode };
    const g = c.createGain(), f = c.createBiquadFilter(), w = c.createGain();
    g.gain.value = v; f.type = 'lowpass'; f.frequency.value = cut; w.gain.value = wet;
    g.connect(f); f.connect(s.sfx); f.connect(w); w.connect(s.verb);
    setTimeout(() => { for (const n of [g, f, w]) n.disconnect(); }, life * 1000);
    return g;
  }
  private noise() { const s = this.s.ctx!.createBufferSource(); s.buffer = (this.s as unknown as { white: AudioBuffer }).white; s.loop = true; return s; }
  /** rpm 0..1, vol 0..1; call every frame */
  engine(rpm: number, vol: number) {
    const c = this.c();
    if (!c) return;
    if (!this.eng) {
      if (vol <= 0) return;
      const g = c.createGain(), f = c.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 300; f.Q.value = 1.2;
      const o = [1, 0.5, 1.51, 2.02].map((m, i) => { const q = c.createOscillator(); q.type = i === 1 ? 'square' : 'sawtooth'; q.frequency.value = 40 * m; const a = c.createGain(); a.gain.value = [0.4, 0.35, 0.16, 0.12][i]; q.connect(a).connect(f); q.start(); return q; });
      f.connect(g).connect((this.s as unknown as { sfx: GainNode }).sfx);
      this.eng = { g, o, f };
    }
    const t = c.currentTime, hz = 27 + rpm * 62;
    this.eng.o.forEach((q, i) => q.frequency.setTargetAtTime(hz * [1, 0.5, 1.51, 2.02][i] * (1 + Math.random() * 0.014), t, 0.07));
    this.eng.f.frequency.setTargetAtTime(210 + rpm * 640, t, 0.1);
    this.eng.g.gain.setTargetAtTime(vol * 0.34, t, 0.12);
  }
  starter() {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(0.5, 0.1, 3, 2400);
    for (let i = 0; i < 9; i++) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(92, t + i * 0.105); o.frequency.linearRampToValueAtTime(66, t + i * 0.105 + 0.09); g.gain.setValueAtTime(0, t + i * 0.105); g.gain.linearRampToValueAtTime(0.5, t + i * 0.105 + 0.02); g.gain.linearRampToValueAtTime(0, t + i * 0.105 + 0.1); o.connect(g).connect(d); o.start(t + i * 0.105); o.stop(t + i * 0.105 + 0.12); }
  }
  door() {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(0.9, 0.18, 2, 1500), n = this.noise(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 210; f.Q.value = 0.8; g.gain.setValueAtTime(1.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    n.connect(f).connect(g).connect(d); n.start(t); n.stop(t + 0.3);
  }
  skid() {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(0.42, 0.25, 4);
    for (const h of [930, 1190, 1420]) { const o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(h, t); o.frequency.linearRampToValueAtTime(h * 0.78, t + 0.9); l.frequency.value = 43; lg.gain.value = 55; l.connect(lg).connect(o.frequency); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.2, t + 0.05); g.gain.setValueAtTime(0.2, t + 0.75); g.gain.linearRampToValueAtTime(0, t + 1); o.connect(g).connect(d); o.start(t); l.start(t); o.stop(t + 1); l.stop(t + 1); }
  }
  thud() {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(1.2, 0.35, 5);
    const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(36, t + 0.35); g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5); o.connect(g).connect(d); o.start(t); o.stop(t + 0.55);
    for (const [f0, v, at] of [[480, 1.5, 0], [2600, 0.5, 0.03], [5200, 0.32, 0.06]]) { const n = this.noise(), f = c.createBiquadFilter(), a = c.createGain(); f.type = 'bandpass'; f.frequency.value = f0; f.Q.value = 0.8; a.gain.setValueAtTime(v, t + at); a.gain.exponentialRampToValueAtTime(0.001, t + at + 0.4); n.connect(f).connect(a).connect(d); n.start(t + at, Math.random()); n.stop(t + at + 0.45); }
    // ears ringing
    const r = c.createOscillator(), rg = c.createGain(); r.frequency.value = 3950; rg.gain.setValueAtTime(0, t + 0.2); rg.gain.linearRampToValueAtTime(0.045, t + 0.5); rg.gain.exponentialRampToValueAtTime(0.0005, t + 4.6); r.connect(rg).connect(d); r.start(t); r.stop(t + 4.7);
  }
  /** far = 0 next to you, 1 streets away */
  scream(child: boolean, far: number, pan = 0) {
    const c = this.c(); if (!c) return;
    const t = c.currentTime + Math.random() * 0.1, L = 0.9 + Math.random() * 1.1, f0 = (child ? 920 : 640) * (0.9 + Math.random() * 0.25);
    const d = this.out(0.62 - far * 0.4, 0.5 + far * 0.9, L + 5, 6500 - far * 4300);
    const p = c.createStereoPanner?.(); let n: AudioNode = d; if (p) { p.pan.value = pan; p.connect(d); n = p; }
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.75, t + 0.07); g.gain.setValueAtTime(0.7, t + L * 0.65); g.gain.exponentialRampToValueAtTime(0.001, t + L); g.connect(n);
    const src = [1, 1.008].map((m) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f0 * 0.72 * m, t); o.frequency.linearRampToValueAtTime(f0 * 1.18 * m, t + 0.13); o.frequency.linearRampToValueAtTime(f0 * m, t + L * 0.5); o.frequency.linearRampToValueAtTime(f0 * 0.66 * m, t + L); return o; });
    const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 7 + Math.random() * 3; lg.gain.value = f0 * 0.028; l.connect(lg); src.forEach((o) => lg.connect(o.frequency));
    const nz = this.noise(), ng = c.createGain(); ng.gain.value = 0.16; nz.connect(ng);
    for (const [f, q, v] of [[child ? 1250 : 1050, 5, 1], [child ? 1900 : 1550, 6, 0.8], [3100, 7, 0.55]]) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; const a = c.createGain(); a.gain.value = v; src.forEach((o) => o.connect(b)); ng.connect(b); b.connect(a).connect(g); }
    src.forEach((o) => { o.start(t); o.stop(t + L + 0.05); }); l.start(t); l.stop(t + L); nz.start(t); nz.stop(t + L);
  }
  sob() {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(0.3, 0.25, 4, 5000);
    for (let i = 0; i < 3; i++) { const at = t + i * 0.42, o = c.createOscillator(), g = c.createGain(), b = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.setValueAtTime(330 - i * 18, at); o.frequency.linearRampToValueAtTime(250, at + 0.3); b.type = 'bandpass'; b.frequency.value = 950; b.Q.value = 3; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.7, at + 0.06); g.gain.exponentialRampToValueAtTime(0.001, at + 0.33); o.connect(b).connect(g).connect(d); o.start(at); o.stop(at + 0.36); }
  }
  /** a monitor nobody switched off */
  beep(long = false) {
    const c = this.c(); if (!c) return;
    const t = c.currentTime, d = this.out(0.1, 0.9, long ? 6 : 3), o = c.createOscillator(), g = c.createGain(), L = long ? 3.4 : 0.13;
    o.frequency.value = 880; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.7, t + 0.01); g.gain.setValueAtTime(0.7, t + L); g.gain.linearRampToValueAtTime(0, t + L + 0.03); o.connect(g).connect(d); o.start(t); o.stop(t + L + 0.05);
  }
  stop() { if (this.eng) { const e = this.eng; this.eng = null; try { e.g.gain.value = 0; e.o.forEach((o) => o.stop()); e.g.disconnect(); } catch { /* gone */ } } }
}
