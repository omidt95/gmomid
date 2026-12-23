import * as THREE from 'three';
import { Human, rest, type HumanData } from './human';
import { bloodTexture, FA } from './textures';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A policeman who died on duty and kept walking. Green uniform, peaked cap, one bad leg. */
export class Officer {
  h: Human;
  root: THREE.Group;
  constructor(d: HumanData) {
    this.h = new Human(d);
    this.root = this.h.root;
    const at = (n: string) => V(...(d.bones.find((b) => b.n === n)!.h as [number, number, number]));
    const std = (color: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });
    const put = (bone: string, g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Vector3, r?: THREE.Euler) => { const me = new THREE.Mesh(g, m); me.position.copy(p).sub(at(bone)); if (r) me.rotation.copy(r); me.castShadow = me.receiveShadow = true; this.h.bone(bone).add(me); return me; };
    const cloth = std(0x232b1a), dark = std(0x0a0c09, { roughness: 0.5 }), gloss = std(0x050505, { roughness: 0.16 }), gold = std(0xa8893a, { metalness: 0.8, roughness: 0.35 });
    // measure the skull so the cap sits on it
    const P = d.geo.skin.getAttribute('position'), sh = d.geo.cloth.getAttribute('position');
    let top = -9; for (let i = 0; i < P.count; i++) top = Math.max(top, P.getY(i));
    const c = V(0, 0, 0), lo = V(9, 9, 9), hi = V(-9, -9, -9), v = V(0, 0, 0);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (v.y > top - 0.085) { lo.min(v); hi.max(v); } }
    c.addVectors(lo, hi).multiplyScalar(0.5);
    const rx = (hi.x - lo.x) / 2 + 0.008, rz = (hi.z - lo.z) / 2 + 0.008, tilt = new THREE.Euler(-0.1, 0, 0.07);
    const cap = new THREE.Group(); cap.position.set(c.x, top - 0.062, c.z).sub(at('head')); cap.rotation.copy(tilt); this.h.bone('head').add(cap);
    const part = (g: THREE.BufferGeometry, m: THREE.Material, y: number, z = 0, r = 0) => { const me = new THREE.Mesh(g, m); me.position.set(0, y, z); me.rotation.x = r; me.castShadow = true; cap.add(me); return me; };
    part(new THREE.CylinderGeometry(1, 1, 0.05, 30, 1, true).scale(rx, 1, rz), dark, 0.012);
    part(new THREE.CylinderGeometry(1.3, 1.01, 0.05, 30, 1, true).scale(rx, 1, rz), cloth, 0.06);
    part(new THREE.SphereGeometry(1.3, 30, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(rx, 0.022, rz), cloth, 0.084);
    const vis = new THREE.RingGeometry(1, 1.62, 26, 1, Math.PI * 1.17, Math.PI * 0.66).scale(rx, rz, 1);
    const vm = part(vis, gloss, -0.012, 0.004, Math.PI / 2 - 0.0); vm.rotation.x = -Math.PI / 2 + 0.34; (vm.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 16), gold, 0.047, rz * 1.14, Math.PI / 2 - 0.3);
    // epaulettes, chest tag, back panel, duty belt
    const near = (x: number, y: number, s: number) => { let best = 0, bd = 9; for (let i = 0; i < sh.count; i++) { const dd = Math.hypot(sh.getX(i) - x, sh.getY(i) - y); if (sh.getZ(i) * s > -0.02 && dd < bd) { bd = dd; best = sh.getZ(i); } } return best; };
    for (const s of ['.L', '.R'] as const) { const a = at('upperarm01' + s), x = a.x * 0.74; let y = -9; for (let i = 0; i < sh.count; i++) if (Math.abs(sh.getX(i) - x) < 0.02) y = Math.max(y, sh.getY(i)); put('clavicle' + s, new THREE.BoxGeometry(0.105, 0.012, 0.045), dark, V(x, y + 0.004, a.z), new THREE.Euler(0, 0, s === '.L' ? -0.3 : 0.3)); put('clavicle' + s, new THREE.CylinderGeometry(0.008, 0.008, 0.008, 8), gold, V(x, y + 0.012, a.z)); }
    const tag = (w: number, h: number, big: boolean) => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = Math.round((512 * h) / w); const x = cv.getContext('2d')!;
      x.fillStyle = big ? '#1a2113' : '#0d110a'; x.fillRect(0, 0, 512, cv.height); x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
      x.fillStyle = '#d6d8cc'; x.font = `900 ${big ? 190 : 150}px ${FA}`; x.fillText('پلیس', 256, big ? 100 : cv.height / 2);
      if (big) { x.direction = 'ltr'; x.font = '700 88px "Barlow Condensed", sans-serif'; x.fillText('POLICE', 256, 224); }
      x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${50 + Math.random() * 30},4,4,${Math.random() * 0.5})`; x.beginPath(); x.arc(Math.random() * 512, Math.random() * cv.height, Math.random() * 34, 0, 7); x.fill(); }
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3 });
    };
    const cy = at('spine02').y + (at('neck01').y - at('spine02').y) * 0.52;
    // sewn on: every patch follows the cloth underneath
    const sew = (w: number, h: number, x: number, y: number, s: number, m: THREE.Material, off = 0.007) => { const g = new THREE.PlaneGeometry(w, h, 10, 6), q = g.getAttribute('position'); for (let i = 0; i < q.count; i++) { const px = x + q.getX(i) * s, py = y + q.getY(i); q.setXYZ(i, px, py, near(px, py, s) + s * off); } g.computeVertexNormals(); put('spine02', g, m, V(0, 0, 0)); };
    sew(0.115, 0.044, 0.085, cy, 1, tag(0.115, 0.044, false), 0.009);
    sew(0.29, 0.155, 0, cy, -1, tag(0.29, 0.155, true), 0.009);
    const hip = at('root'); put('root', new THREE.CylinderGeometry(1, 1, 0.055, 26, 1, true).scale(0.178, 1, 0.128), dark, V(0, hip.y + 0.085, hip.z + 0.005));
    put('root', new THREE.BoxGeometry(0.045, 0.045, 0.012), gold, V(0, hip.y + 0.085, hip.z + 0.137));
    put('root', new THREE.BoxGeometry(0.05, 0.16, 0.08), dark, V(-0.185, hip.y + 0.03, hip.z));
    // what killed him
    const bm = new THREE.MeshStandardMaterial({ map: bloodTexture(), transparent: true, depthWrite: false, roughness: 0.25, polygonOffset: true, polygonOffsetFactor: -4 });
    for (const [x, dy, s, q] of [[-0.05, -0.02, 0.3, 0], [0.04, -0.2, 0.34, 1]] as [number, number, number, number][]) { const g = new THREE.PlaneGeometry(s, s, 6, 6), u = g.getAttribute('uv'), pp = g.getAttribute('position'); for (let i = 0; i < u.count; i++) { u.setXY(i, q / 2 + u.getX(i) / 2, u.getY(i) / 2); pp.setZ(i, near(x + pp.getX(i), cy + dy + pp.getY(i), 1) + 0.007); } put('spine02', g, bm, V(x, cy + dy, 0)); }
  }
  /** ph advances with distance; k 0 standing .. 1 moving; hunt 0..1 arms up, running */
  shamble(ph: number, k: number, hunt: number, t: number) {
    const p = (this.h.pose = rest()), S = Math.sin(ph);
    this.h.gait(ph, k, hunt > 0.5);
    const tw = Math.sin(t * 17) * Math.sin(t * 5.3);
    // the left leg drags
    if (hunt < 0.5) { p.legL = [V(0.08, -1, -0.1 + S * 0.16 * k), V(0.05, -1, -0.22)]; p.footL = 0.5 * k; }
    p.spine.set(0.16 + hunt * 0.16, S * 0.1 * k, 0.13 + S * 0.09 * k); p.chest.set(0.12, tw * 0.06, 0.05);
    p.neck.set(-0.1, 0, 0.18); p.head.set(-0.14 + tw * 0.08, tw * 0.1, 0.34 - hunt * 0.2);
    const up = hunt * 1.05;
    p.armL = [V(0.2, -1 + up, 0.12 + up * 0.8), V(0.02, -0.92 + up * 1.05, 0.34 + up * 0.6)]; p.armR = [V(-0.26, -1 + up * 0.9, 0.05 + up * 0.85), V(-0.05, -1 + up * 1.15, 0.2 + up * 0.7)];
    p.fist = 0.55 + tw * 0.2 - hunt * 0.2; p.jaw = 0.55 + hunt * 0.75 + tw * 0.1; p.lids = 0;
  }
}
