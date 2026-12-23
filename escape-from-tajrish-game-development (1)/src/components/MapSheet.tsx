import { useEffect, useRef, useState } from 'react';
import { game } from '../game/Game';
import { H, W, ZONES, type ZoneName } from '../game/world';

/* window onto the grid, in metres */
const X0 = 2, X1 = 139, Z0 = 5, Z1 = 84;
const NAMES = Object.keys(ZONES) as ZoneName[];
const LABELS: [string, number, number, number?][] = [
  ['سالن اصلی', 70, 21, 1.5], ['سکوی ۱', 75, 48.9, 1.15], ['سکوی ۲', 75, 63.1, 1.15], ['قطار متروکه', 74, 58.2], ['راهروی A', 39, 22.6], ['راهروی B', 101, 18.6],
  ['سرویس بهداشتی', 36, 15], ['نظافت', 27.5, 28.6], ['اتاق کنترل', 99.5, 31], ['اتاق کارکنان', 101, 11.6], ['انبار', 116, 29, 1.25], ['آسانسور', 98.6, 23.2],
  ['کمک‌های اولیه', 70, 41], ['تونل غربی', 22, 54.8, 1.15], ['تونل خروج', 121, 57, 1.15], ['اتاق برق', 28.5, 72.6, 1.15], ['راهروی تأسیسات', 48.6, 70.6], ['پمپ', 47.5, 77.6],
  ['پله اضطراری', 133, 45], ['خروج', 131.5, 33, 1.15], ['پله', 54.5, 41], ['پله', 85.5, 41], ['پله', 19.5, 44], ['خروج بسته', 60.5, 11], ['خروج بسته', 79.5, 11],
];

export function MapSheet() {
  const [info] = useState(() => game.mapInfo());
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const pct = (x: number, z: number) => ({ left: `${((x - X0) / (X1 - X0)) * 100}%`, top: `${((z - Z0) / (Z1 - Z0)) * 100}%` });

  useEffect(() => {
    const cv = canvas.current!, host = box.current!;
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = cv.clientWidth, k = (w / (X1 - X0)) * dpr;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round((Z1 - Z0) * k);
      const c = cv.getContext('2d')!;
      const X = (x: number) => (x - X0) * k, Y = (z: number) => (z - Z0) * k;
      const { world: g } = info;
      const at = (x: number, z: number) => x >= 0 && z >= 0 && x < W && z < H && g.open[z * W + x] === 1;
      // floors: the upper storey is pale, the track level is teal, tunnels darker
      for (let z = 0; z < H; z++)
        for (let x = 0; x < W; x++) {
          if (!at(x, z)) continue;
          const i = z * W + x, n = NAMES[g.zone[i]];
          const f = g.fl[i], dark = n === 'track' || n === 'tunnelW' || n === 'tunnelE' || n === 'vent';
          c.fillStyle = g.rampOf[i] >= 0 ? ((g.ramps[g.rampOf[i]].axis === 'z' ? z : x) % 2 ? '#6d7d7d' : '#55676a') : dark ? '#142a30' : f > 3 ? '#435153' : '#1f464c';
          c.fillRect(X(x), Y(z), k + 0.6, k + 0.6);
        }
      // the train
      c.fillStyle = '#7b8a8a';
      for (const [a, b] of [[50, 66], [66.6, 82], [82.6, 98]]) c.fillRect(X(a), Y(56.6), (b - a) * k, 3 * k);
      // walls
      c.strokeStyle = '#a9b8b7';
      c.lineWidth = Math.max(1, k * 0.16);
      c.beginPath();
      for (let z = 0; z <= H; z++)
        for (let x = 0; x <= W; x++) {
          if (at(x, z) !== at(x - 1, z)) { c.moveTo(X(x), Y(z)); c.lineTo(X(x), Y(z + 1)); }
          if (at(x, z) !== at(x, z - 1)) { c.moveTo(X(x), Y(z)); c.lineTo(X(x + 1), Y(z)); }
        }
      c.stroke();
      // hiding places
      c.fillStyle = '#8fd0c8';
      for (const h of info.hides) c.fillRect(X(h.x) - k * 0.55, Y(h.z) - k * 0.55, k * 1.1, k * 1.1);
      // doors
      c.lineCap = 'butt';
      for (const d of info.doors) {
        if (d.id === 'exit') continue;
        c.strokeStyle = d.lock ? '#e0343a' : '#f0f3ee';
        c.lineWidth = k * 0.75;
        const h = d.w / 2;
        c.beginPath();
        if (d.axis === 'x') { c.moveTo(X(d.x - h), Y(d.z)); c.lineTo(X(d.x + h), Y(d.z)); } else { c.moveTo(X(d.x), Y(d.z - h)); c.lineTo(X(d.x), Y(d.z + h)); }
        c.stroke();
      }
      // suggested route
      if (info.route.length > 1) {
        c.lineCap = c.lineJoin = 'round';
        const line = (col: string, lw: number, dash: number[]) => {
          c.strokeStyle = col; c.lineWidth = lw; c.setLineDash(dash);
          c.beginPath();
          info.route.forEach(([x, z], i) => (i ? c.lineTo(X(x), Y(z)) : c.moveTo(X(x), Y(z))));
          c.stroke();
        };
        line('#05080a', k * 1.15, []);
        line('#ff4a4f', k * 0.6, [k * 1.1, k * 1.3]);
        c.setLineDash([]);
      }
      // names last, always readable
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl'; c.lineJoin = 'round';
      for (const [t, x, z, s = 1] of LABELS) {
        c.font = `700 ${Math.max(10.5 * dpr, k * 1.45) * s}px "Vazirmatn Variable", Tahoma, sans-serif`;
        c.strokeStyle = 'rgba(5,8,10,.9)'; c.lineWidth = 3.5 * dpr;
        c.strokeText(t, X(x), Y(z));
        c.fillStyle = '#eef3f0';
        c.fillText(t, X(x), Y(z));
      }
    };
    draw();
    // small screens scroll: open on the player
    host.scrollLeft = 0;
    const px = ((info.player.x - X0) / (X1 - X0)) * cv.clientWidth, py = ((info.player.z - Z0) / (Z1 - Z0)) * cv.clientHeight;
    host.scrollTo({ left: px - host.clientWidth / 2, top: py - host.clientHeight / 2 });
    addEventListener('resize', draw);
    return () => removeEventListener('resize', draw);
  }, [info]);

  const key = 'flex items-center gap-2 whitespace-nowrap';
  return (
    <div className="rise safe absolute inset-0 z-40 flex flex-col gap-3 bg-ink/95">
      <div className="flex items-center justify-between gap-4 border-b-4 border-line pb-3">
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold leading-tight">نقشه ایستگاه تجریش</h2>
          <p className="truncate text-sm text-ash">این‌جا هستی: <b className="text-bone">{info.zone}</b>{info.goal && <> — هدف: <b className="text-bone">{info.goal.text}</b></>}</p>
        </div>
        <button type="button" onClick={() => game.closeMap()} className="min-h-11 shrink-0 rounded-full border border-bone/40 px-5 font-semibold hover:bg-bone hover:text-ink">بستن{!game.ui.touch && ' (M)'}</button>
      </div>
      <div ref={box} dir="ltr" className="min-h-0 flex-1 overflow-auto [scrollbar-width:thin] [touch-action:pan-x_pan-y]">
        <div className="relative mx-auto w-[max(860px,min(100%,calc((100dvh-11.5rem)*1.734)))]">
          <canvas ref={canvas} className="block w-full" style={{ aspectRatio: `${X1 - X0} / ${Z1 - Z0}` }} role="img" aria-label={`نقشه ایستگاه. شما در ${info.zone} هستید.`} />
          {info.goal && (
            <span className="absolute -translate-x-1/2 -translate-y-1/2" style={pct(info.goal.x, info.goal.z)}>
              <span className="ping absolute inset-0 rounded-full border-2 border-[#ff4a4f]" />
              <span className="block size-4 rounded-full border-4 border-[#ff4a4f] bg-ink" />
            </span>
          )}
          <span className="absolute -translate-x-1/2 -translate-y-1/2" style={pct(info.player.x, info.player.z)}>
            <span className="ping absolute inset-0 rounded-full border-2 border-white" />
            <svg width="30" height="30" viewBox="0 0 30 30" className="block" style={{ transform: `rotate(${-info.player.yaw}rad)` }} aria-hidden="true">
              <path d="M15 2l9 23-9-5-9 5z" fill="#fff" stroke="#05080a" strokeWidth="2.5" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
      </div>
      <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-bone/85">
        <li className={key}><svg width="14" height="16" viewBox="4 1 22 26" aria-hidden="true"><path d="M15 2l9 23-9-5-9 5z" fill="#fff" /></svg>شما</li>
        <li className={key}><span className="size-3 rounded-full border-[3px] border-[#ff4a4f]" />هدف</li>
        <li className={key}><span className="w-7 border-t-[3px] border-dashed border-[#ff4a4f]" />مسیر</li>
        <li className={key}><span className="h-1.5 w-5 bg-[#f0f3ee]" />در</li>
        <li className={key}><span className="h-1.5 w-5 bg-[#e0343a]" />درِ قفل</li>
        <li className={key}><span className="size-2.5 bg-[#8fd0c8]" />کمد مخفی‌شدن</li>
        <li className={key}><span className="size-3 bg-[#435153] outline outline-1 outline-[#a9b8b7]" />طبقه بالا</li>
        <li className={key}><span className="size-3 bg-[#1f464c] outline outline-1 outline-[#a9b8b7]" />طبقه پایین</li>
      </ul>
    </div>
  );
}
