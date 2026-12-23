import { useRef, useState, type PointerEvent as PE, type ReactNode } from 'react';
import { game } from '../game/Game';
import { IconCrouch, IconHand, IconHelp, IconJump, IconMap, IconPause, IconTorch } from './icons';

const RADIUS = 52;

function Pad({ label, cap, on, dim, big, children, down, up }: { label: string; cap?: string | false; on?: boolean; dim?: boolean; big?: boolean; children: ReactNode; down: () => void; up?: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`pointer-events-auto relative grid touch-none place-items-center rounded-full border transition-[background-color,border-color,opacity] duration-150 ${big ? 'size-[4.6rem]' : 'size-14'} ${
        on ? 'border-bone bg-bone/85 text-ink' : 'border-bone/35 bg-ink/35 text-bone active:bg-bone/40'
      } ${dim ? 'opacity-45' : ''}`}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        down();
      }}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
      {cap && <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ink/85 px-1.5 text-xs font-bold leading-5 text-bone">{cap}</span>}
    </button>
  );
}

/** Left thumb: floating joystick. Right side: drag to look. Buttons never reach the look surface. */
export function Touch({ prompt, torch, hasTorch, crouch, help }: { help: boolean; prompt: boolean; torch: boolean; hasTorch: boolean; crouch: boolean }) {
  const joy = useRef<{ id: number; x: number; y: number } | null>(null);
  const look = useRef<{ id: number; x: number; y: number } | null>(null);
  const [run, setRun] = useState(false);
  const [base, setBase] = useState<{ x: number; y: number } | null>(null);
  const knob = useRef<HTMLDivElement>(null);
  const i = game.input;

  const joyMove = (e: PE) => {
    const j = joy.current;
    if (!j || j.id !== e.pointerId) return;
    let dx = e.clientX - j.x;
    let dy = e.clientY - j.y;
    const l = Math.hypot(dx, dy);
    // straight up and well past the rim: run. A looser limit keeps it running through small wobbles
    const go = -dy > RADIUS * (i.joyRun ? 1.05 : 1.4) && Math.abs(dx) < -dy * (i.joyRun ? 0.95 : 0.6);
    if (go !== i.joyRun) {
      i.joyRun = go;
      setRun(go);
    }
    const lim = go ? RADIUS * 1.5 : RADIUS;
    if (l > lim) {
      dx *= lim / l;
      dy *= lim / l;
    }
    // small dead zone, then a soft curve so slow sneaking is easy
    const m = Math.min(1, l / RADIUS);
    const k = m < 0.12 ? 0 : Math.pow((m - 0.12) / 0.88, 1.25);
    i.joyX = l ? (dx / Math.min(l, lim)) * k : 0;
    i.joyY = l ? (-dy / Math.min(l, lim)) * k : 0;
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const joyEnd = (e: PE) => {
    if (joy.current?.id !== e.pointerId) return;
    joy.current = null;
    i.joyX = i.joyY = 0;
    i.joyRun = false;
    setRun(false);
    setBase(null);
  };
  const lookEnd = (e: PE) => {
    if (look.current?.id === e.pointerId) look.current = null;
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20" dir="ltr">
      <div
        className="pointer-events-auto absolute inset-y-0 left-0 w-[42%] touch-none"
        onPointerDown={(e) => {
          if (joy.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          joy.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          setBase({ x: e.clientX, y: e.clientY });
        }}
        onPointerMove={joyMove}
        onPointerUp={joyEnd}
        onPointerCancel={joyEnd}
      />
      <div
        className="pointer-events-auto absolute inset-y-0 right-0 w-[58%] touch-none"
        onPointerDown={(e) => {
          if (look.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const l = look.current;
          if (!l || l.id !== e.pointerId) return;
          i.lookX += e.clientX - l.x;
          i.lookY += e.clientY - l.y;
          l.x = e.clientX;
          l.y = e.clientY;
        }}
        onPointerUp={lookEnd}
        onPointerCancel={lookEnd}
      />

      <div
        className={`absolute size-[6.5rem] rounded-full border bg-ink/20 transition-colors ${run ? 'border-line' : 'border-bone/30'}`}
        style={
          base
            ? { left: base.x - 52, top: base.y - 52 }
            : { left: 'max(env(safe-area-inset-left), 1.6rem)', bottom: 'max(env(safe-area-inset-bottom), 1.6rem)', opacity: 0.55 }
        }
      >
        <svg viewBox="0 0 40 26" className={`absolute -top-9 left-1/2 w-9 -translate-x-1/2 transition-opacity ${run ? 'text-line opacity-100' : base ? 'text-bone opacity-60' : 'text-bone opacity-40'}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 13L20 3l12 10M8 23L20 13l12 10" /></svg>
        {help && !base && <span className="absolute -top-16 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-ink/85 px-1.5 text-xs font-bold leading-5 text-bone">تا ته بالا: دویدن</span>}
        <div ref={base ? knob : undefined} key={base ? 'on' : 'off'} className="absolute left-1/2 top-1/2 -ml-6 -mt-6 size-12 rounded-full border border-bone/50 bg-bone/25" />
      </div>

      <div className="absolute" style={{ left: 'max(env(safe-area-inset-left), 1rem)', top: 'max(env(safe-area-inset-top), .9rem)' }}>
        <div className="flex flex-col gap-2.5">
          <Pad label="توقف" cap={help && 'توقف'} down={() => game.pause()}><IconPause /></Pad>
          <Pad label="نقشه" cap={help && 'نقشه'} down={() => game.openMap()}><IconMap /></Pad>
          <Pad label="راهنما" cap={help && 'راهنما'} on={help} down={() => game.toggleHelp()}><IconHelp /></Pad>
        </div>
      </div>

      <div className="absolute grid grid-cols-[auto_auto] items-end justify-items-center gap-3" style={{ right: 'max(env(safe-area-inset-right), 1rem)', bottom: 'max(env(safe-area-inset-bottom), 1rem)' }}>
        <Pad label="چراغ‌قوه" cap={help && 'چراغ'} on={torch} dim={!hasTorch} down={() => { i.torch = true; }}>
          <IconTorch />
        </Pad>
        <Pad label="تعامل" cap={help && 'باز کردن'} big on={prompt} dim={!prompt} down={() => { i.use = true; i.useHeld = true; }} up={() => { i.useHeld = false; }}>
          <IconHand />
        </Pad>
        <Pad label="خم شدن" cap={help && 'نشستن'} on={crouch} down={() => { i.crouch = !i.crouch; }}>
          <IconCrouch />
        </Pad>
        <div className="justify-self-center">
          <Pad label="پرش" cap={help && 'پریدن'} down={() => { i.jump = true; }}>
            <IconJump />
          </Pad>
        </div>
      </div>
    </div>
  );
}
