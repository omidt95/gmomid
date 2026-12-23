import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { DEFAULTS, game, type Settings, type UI } from './game/Game';
import { NOTES } from './game/story';
import { IconEye, IconHeart, IconLungs, ITEM_ICON } from './components/icons';
import { Touch } from './components/Touch';
import { MapSheet } from './components/MapSheet';

const fa = (n: number) => n.toLocaleString('fa-IR', { useGrouping: false });
const clock = (s: number) => `${fa(Math.floor(s / 60))}:${fa(s % 60).padStart(2, '۰')}`;

/** Full screen + landscape where the platform allows it; harmless elsewhere. */
async function immersive() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch { /* not supported here */ }
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      // lets Ctrl+W reach the game instead of closing the tab
      await (navigator as unknown as { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ControlLeft']);
    }
  } catch { /* denied */ }
}

/* ---------------- title lockup ---------------- */
function Logo({ small }: { small?: boolean }) {
  return (
    <h1 dir="ltr" className="select-none text-left font-sign font-bold uppercase leading-[0.8] text-bone" aria-label="Escape from Tajrish">
      <span className={`block tracking-[0.02em] text-ash ${small ? 'text-2xl' : 'text-[clamp(1.5rem,min(4.4vw,8vh),3.4rem)]'}`}>Escape from</span>
      <span className={`mt-[0.06em] block ${small ? 'text-6xl' : 'text-[clamp(4rem,min(13vw,25vh),11rem)]'}`}>
        Taj<span className="tube">r</span>ish
      </span>
    </h1>
  );
}

/* ---------------- a stop on Line 1 ---------------- */
function Stop({ children, sub, onClick, disabled, last }: { children: ReactNode; sub?: string; onClick: () => void; disabled?: boolean; last?: boolean }) {
  return (
    <li className="relative">
      <span className={`absolute right-[0.75rem] top-0 w-1 bg-line ${last ? 'h-1/2' : 'h-full'}`} aria-hidden />
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="group relative flex w-full items-center gap-4 py-[clamp(.35rem,1.35vh,.72rem)] text-right disabled:cursor-default disabled:opacity-35"
      >
        <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-4 border-line bg-ink transition-colors group-enabled:group-hover:bg-bone group-focus-visible:bg-bone" aria-hidden />
        <span>
          <span className="block text-[clamp(1.05rem,3.4vh,1.45rem)] font-bold leading-tight text-bone/85 transition-colors group-enabled:group-hover:text-white">{children}</span>
          {sub && <span className="block text-sm text-ash">{sub}</span>}
        </span>
      </button>
    </li>
  );
}
function Line({ children }: { children: ReactNode }) {
  return (
    <ul className="relative w-full">
      <span className="absolute bottom-full right-[0.75rem] h-screen w-1 bg-line" aria-hidden />
      {children}
    </ul>
  );
}

function Sheet({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="rise safe absolute inset-0 z-40 flex justify-center bg-ink/90">
      <div className="flex min-h-0 w-full max-w-3xl flex-col">
        <div className="flex items-center justify-between border-b-4 border-line pb-3">
          <h2 className="text-2xl font-extrabold">{title}</h2>
          <button type="button" onClick={onBack} className="min-h-11 rounded-full border border-bone/40 px-5 font-semibold hover:bg-bone hover:text-ink">بازگشت</button>
        </div>
        <div className="scroll min-h-0 flex-1 py-5">{children}</div>
      </div>
    </div>
  );
}

/* ---------------- settings ---------------- */
function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,15rem)_1fr] items-center gap-x-8 gap-y-2 py-3.5 max-sm:grid-cols-1">
      <div>
        <p className="font-bold leading-6">{label}</p>
        {note && <p className="text-sm leading-6 text-ash">{note}</p>}
      </div>
      {children}
    </div>
  );
}
function Range({ label, note, value, min, max, step, show, set, done }: { label: string; note?: string; value: number; min: number; max: number; step: number; show: string; set: (v: number) => void; done?: () => void }) {
  return (
    <Row label={label} note={note}>
      <div className="flex items-center gap-4">
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ ['--v' as string]: `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => set(Number(e.target.value))} onPointerUp={done} onKeyUp={done} />
        <output className="w-14 shrink-0 text-left text-lg font-bold tabular-nums">{show}</output>
      </div>
    </Row>
  );
}
function Choice<T extends string | number | boolean>({ label, note, value, options, set }: { label: string; note?: string; value: T; options: [T, string][]; set: (v: T) => void }) {
  return (
    <Row label={label} note={note}>
      <div className="flex w-fit max-w-full flex-wrap border border-bone/25" role="radiogroup" aria-label={label}>
        {options.map(([v, t]) => (
          <button key={String(v)} type="button" role="radio" aria-checked={v === value} onClick={() => set(v)} className={`min-h-11 min-w-20 px-4 text-sm font-bold transition-colors ${v === value ? 'bg-bone text-ink' : 'text-bone/75 hover:bg-bone/10 hover:text-white'}`}>{t}</button>
        ))}
      </div>
    </Row>
  );
}
const TABS = [['snd', 'صدا'], ['ctl', 'کنترل'], ['vid', 'تصویر'], ['abt', 'سازندگان']] as const;
function SettingsSheet({ onBack, inGame, touch }: { onBack: () => void; inGame: boolean; touch: boolean }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('snd');
  const s = game.settings;
  const set = (p: Partial<Settings>) => game.setSettings(p);
  const pc = (v: number) => `٪${fa(Math.round(v * 100))}`;
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const at = TABS.findIndex(([k]) => k === tab);
  return (
    <div className="rise safe absolute inset-0 z-40 flex justify-center bg-ink/95">
      <div className="flex min-h-0 w-full max-w-4xl flex-col">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-3xl font-black max-sm:text-2xl">تنظیمات</h2>
          <button type="button" onClick={onBack} className="min-h-11 rounded-full border border-bone/40 px-6 font-bold hover:bg-bone hover:text-ink">بازگشت</button>
        </div>
        {/* four stops on one line; the train is wherever you are */}
        <div className="relative mt-5 grid shrink-0 grid-cols-4 max-sm:mt-3" role="tablist" aria-label="بخش‌های تنظیمات">
          <span className="absolute top-[0.72rem] h-1 bg-line" style={{ right: '12.5%', left: '12.5%' }} aria-hidden />
          <span className="absolute top-[0.3rem] z-20 h-[1.15rem] w-10 translate-x-1/2 rounded-sm bg-bone transition-[right] duration-300 ease-out" style={{ right: `${12.5 + at * 25}%` }} aria-hidden />
          {TABS.map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={k === tab} onClick={() => setTab(k)} className={`flex flex-col items-center gap-2 pb-2 text-lg font-bold max-sm:text-base ${k === tab ? 'text-white' : 'text-ash hover:text-bone'}`}>
              <span className="relative z-10 size-7 rounded-full border-4 border-line bg-ink" aria-hidden />
              {t}
            </button>
          ))}
        </div>
        <div key={tab} className="rise scroll mt-3 min-h-0 flex-1 divide-y divide-bone/10 pl-1" role="tabpanel">
          {tab === 'snd' && (<>
            <Range label="صدای کلی" value={s.master} min={0} max={1} step={0.02} show={pc(s.master)} set={(master) => set({ master })} done={() => game.sound.click(0.7)} />
            <Range label="موسیقی" note="در تعقیب اوج می‌گیرد" value={s.music} min={0} max={1} step={0.02} show={pc(s.music)} set={(music) => set({ music })} done={() => game.sound.objective()} />
            <Range label="محیط و قدم‌ها" note="صدای پای او هم همین‌جاست" value={s.sfx} min={0} max={1} step={0.02} show={pc(s.sfx)} set={(sfx) => set({ sfx })} done={() => game.sound.step('tile', 1, false)} />
            <Choice label="نشانه صدای پا" note="موج روی صفحه، از سمتی که می‌آید" value={s.cues} options={[[true, 'روشن'], [false, 'خاموش']]} set={(cues) => set({ cues })} />
          </>)}
          {tab === 'ctl' && (<>
            {!touch && <Choice label="با چه بازی می‌کنی؟" note={s.pointer === 'pad' ? 'W را یک بار بزن تا راه بروی، دوباره تا بایستی. Shift هم همین‌طور.' : 'W را نگه دار تا راه بروی.'} value={s.pointer ?? 'mouse'} options={[['mouse', 'ماوس'], ['pad', 'تاچ‌پد لپ‌تاپ']]} set={(pointer) => set({ pointer })} />}
            <Range label="حساسیت نگاه" note="هرچه بیشتر، چرخش سریع‌تر" value={s.sens} min={0.2} max={3} step={0.05} show={fa(Math.round(s.sens * 100) / 100)} set={(sens) => set({ sens })} />
            <Choice label="محور عمودی" value={s.invert} options={[[false, 'عادی'], [true, 'وارونه']]} set={(invert) => set({ invert })} />
          </>)}
          {tab === 'vid' && (<>
            <Range label="روشنایی" note="خانه وسط باید به‌سختی دیده شود" value={s.bright} min={0.6} max={2} step={0.05} show={pc(s.bright)} set={(bright) => set({ bright })} />
            <div className="grid grid-cols-3 text-center text-sm font-bold" aria-hidden="true">
              {[0.0008, 0.006, 0.05].map((v, i) => { const c = Math.round(255 * Math.min(1, v * 1.6 * s.bright ** 1.6) ** (1 / 2.2)); return <span key={v} className="bg-black py-4" style={{ color: `rgb(${c},${c},${c})` }}>{['پنهان', 'به‌سختی', 'پیدا'][i]}</span>; })}
            </div>
            <Choice label="کیفیت گرافیک" note={inGame ? 'کامل، در بارگذاری بعدی اعمال می‌شود' : 'اگر کند است، کم را انتخاب کن'} value={s.quality} options={[['low', 'کم'], ['medium', 'متوسط'], ['high', 'زیاد']]} set={(quality) => set({ quality })} />
            <Choice label="سقف فریم" note="۳۰ برای خنک ماندن لپ‌تاپ" value={s.fpsCap} options={[[0, 'آزاد'], [60, fa(60)], [30, fa(30)]]} set={(fpsCap) => set({ fpsCap })} />
            <Choice label="شمارنده فریم" value={s.showFps} options={[[false, 'پنهان'], [true, 'نمایش']]} set={(showFps) => set({ showFps })} />
            {document.fullscreenEnabled && <Choice label="نمایش" value={full} options={[[false, 'پنجره'], [true, 'تمام‌صفحه']]} set={(v) => { if (v !== full) void toggleFullscreen(); }} />}
          </>)}
          {tab !== 'abt' && <button type="button" onClick={() => { const { quality, ...d } = DEFAULTS; void quality; set(d); }} className="block min-h-14 text-sm font-semibold text-ash underline decoration-bone/30 underline-offset-8 hover:text-bone">برگرداندن به حالت اول</button>}
          {tab === 'abt' && (
            <dl className="grid grid-cols-[minmax(0,15rem)_1fr] gap-x-8 gap-y-3 py-4 leading-7 max-sm:grid-cols-1 max-sm:gap-y-0" >
              <dt className="font-bold">پژو ۴۰۵</dt><dd dir="ltr" className="text-left text-ash max-sm:pb-3">“1994 Peugeot 405 GLX” by Mehrdad995, sketchfab.com, CC BY 4.0. Doors and interior added.</dd>
              <dt className="font-bold">هودی و پیراهن</dt><dd dir="ltr" className="text-left text-ash max-sm:pb-3">Elvaerwyn, MakeHuman Community, CC BY. Recoloured.</dd>
              <dt className="font-bold">شلوار جین</dt><dd dir="ltr" className="text-left text-ash max-sm:pb-3">punkduck, MakeHuman Community, CC BY. Recoloured.</dd>
              <dt className="font-bold">آدم‌ها، کلاه، پوست</dt><dd dir="ltr" className="text-left text-ash max-sm:pb-3">MakeHuman Community, CC0</dd>
              <dt className="font-bold">تخت، ویلچر، چراغ خیابان</dt><dd dir="ltr" className="text-left text-ash">Poly Haven, CC0</dd>
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}

/** asked once, before the first game on a computer */
function PointerAsk({ onPick }: { onPick: () => void }) {
  const pick = (pointer: 'mouse' | 'pad') => { game.setSettings({ pointer }); onPick(); };
  const box = 'group flex flex-1 flex-col items-center gap-4 border border-bone/25 px-6 py-8 text-center transition-colors hover:border-bone hover:bg-bone/10 max-sm:py-5';
  return (
    <div className="rise safe scroll absolute inset-0 z-40 flex bg-ink/95">
      <div className="m-auto w-full max-w-3xl">
        <h2 className="text-3xl font-black">با چی بازی می‌کنی؟</h2>
        <p className="mt-2 leading-8 text-ash">تاچ‌پد لپ‌تاپ وقتی کلیدی را نگه داری قفل می‌شود. برای همین راه رفتنش فرق دارد.</p>
        <div className="mt-7 flex gap-4 max-sm:flex-col">
          <button type="button" className={box} onClick={() => pick('mouse')}>
            <svg width="72" height="88" viewBox="0 0 72 88" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><rect x="12" y="4" width="48" height="80" rx="24" /><path d="M36 4v30M12 36h48" /><path d="M36 14v10" stroke="#c4161c" strokeWidth="6" strokeLinecap="round" /></svg>
            <span className="text-2xl font-extrabold">ماوس</span>
            <span className="leading-7 text-ash">W را نگه دار و با ماوس نگاه کن</span>
          </button>
          <button type="button" className={box} onClick={() => pick('pad')}>
            <svg width="112" height="88" viewBox="0 0 112 88" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" aria-hidden="true"><path d="M20 8h72v44H20zM8 80h96L92 52H20z" /><path d="M42 62h28l3 11H39z" stroke="#c4161c" strokeWidth="4" /></svg>
            <span className="text-2xl font-extrabold">تاچ‌پد لپ‌تاپ</span>
            <span className="leading-7 text-ash">W را یک بار بزن، راه می‌افتد. دستت برای نگاه کردن آزاد است</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ControlsSheet({ onBack, touch }: { onBack: () => void; touch: boolean }) {
  const pad = game.settings.pointer === 'pad';
  const keys: [string, string][] = [...(pad ? [['W', 'یک بار بزن: راه برو؛ دوباره بزن: بایست'], ['A S D', 'چپ، ایست و عقب، راست']] as [string, string][] : [['W A S D', 'حرکت']] as [string, string][]), ['Mouse', 'نگاه کردن'], ['← ↑ ↓ →', 'نگاه کردن بدون موس؛ مناسب تاچ‌پد لپ‌تاپ'], ['Shift', pad ? 'یک بار بزن: بدو؛ دوباره بزن: آرام' : 'دویدن؛ صدایش دور می‌رود'], ['Space', 'پرش، بالا رفتن از سکو، بیرون آمدن از کمد'], ['Ctrl یا C', 'خم شدن و ایستادن (یک بار فشردن)'], ['E', 'تعامل؛ برای کارهای سنگین نگه دار'], ['F', 'چراغ‌قوه'], ['M', 'نقشه: جای خودت، اتاق‌ها و مسیر هدف'], ['H', 'نمایش و بستن راهنمای دکمه‌ها'], ['Esc', 'توقف بازی']];
  const taps: [string, string][] = [['نیمه چپ', 'انگشت را بگذار و بکش؛ جوی‌استیک همان‌جا باز می‌شود'], ['نیمه راست', 'بکش تا به اطراف نگاه کنی'], ['دست', 'تعامل؛ وقتی چیزی در دسترس است روشن می‌شود'], ['نیمه چپ، تا ته بالا', 'دویدن؛ انگشت را مستقیم بالا بکش و نگه دار'], ['پیکر خمیده', 'خم شدن، روشن و خاموش'], ['فلش بالا', 'پرش'], ['چراغ', 'چراغ‌قوه'], ['نقشه', 'جای خودت، اتاق‌ها و مسیر هدف'], ['؟', 'نمایش نام دکمه‌ها'], ['دو خط', 'توقف بازی']];
  return (
    <Sheet title="راهنمای کنترل‌ها" onBack={onBack}>
      <dl className="grid grid-cols-[8.5rem_1fr] items-baseline gap-x-5 gap-y-2.5 max-sm:grid-cols-[6.5rem_1fr]">
        {(touch ? taps : keys).map(([k, v]) => (
          <div key={k} className="contents">
            <dt dir={touch ? 'rtl' : 'ltr'} className={`font-bold text-white ${touch ? '' : 'text-right font-sign text-xl'}`}>{k}</dt>
            <dd className="text-bone/80">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-7 max-w-prose space-y-2 leading-8 text-bone/80">
        <p><b className="text-white">او می‌شنود.</b> دویدن، پریدن و درها او را می‌کشانند. خمیده راه رفتن تقریباً بی‌صداست.</p>
        <p><b className="text-white">او نور را می‌بیند.</b> چراغ‌قوه خاموش، یعنی باید خیلی نزدیک شود تا ببیندت.</p>
        <p><b className="text-white">کمدها</b> فقط وقتی کار می‌کنند که ندیده باشد وارد شدی. داخل کمد تکان نخور.</p>
      </div>
    </Sheet>
  );
}

/* ---------------- menus ---------------- */
function Menu({ ui }: { ui: UI }) {
  const [sheet, setSheet] = useState<'none' | 'set' | 'ctl' | 'new' | 'ptr'>('none');
  const next = useRef<() => void>(() => {});
  const start = (f: () => void) => {
    if (ui.touch) void immersive();
    else if (!game.settings.pointer) { next.current = f; setSheet('ptr'); return; }
    f();
  };
  if (sheet === 'ptr') return <PointerAsk onPick={() => next.current()} />;
  if (sheet === 'set') return <SettingsSheet touch={ui.touch} inGame={false} onBack={() => setSheet('none')} />;
  if (sheet === 'ctl') return <ControlsSheet touch={ui.touch} onBack={() => setSheet('none')} />;
  return (
    <div className="rise safe absolute inset-0 z-30 flex items-end justify-between gap-6 overflow-hidden bg-gradient-to-l from-ink/85 via-ink/20 to-transparent portrait:flex-col-reverse portrait:items-stretch portrait:justify-between portrait:bg-gradient-to-t">
      <nav className="w-72 shrink-0 portrait:w-full" aria-label="منوی اصلی">
        {sheet === 'new' ? (
          <div className="rise max-w-xs pb-2">
            <p className="mb-4 text-lg font-semibold leading-8">شروع دوباره، پیشرفت ذخیره‌شده را پاک می‌کند.</p>
            <Line>
              <Stop onClick={() => start(() => game.newGame())}>از اول شروع کن</Stop>
              <Stop last onClick={() => setSheet('none')}>نه، برگرد</Stop>
            </Line>
          </div>
        ) : (
          <Line>
            {ui.hasSave && <Stop onClick={() => start(() => game.continueGame())}>ادامه بازی</Stop>}
            <Stop onClick={() => (ui.hasSave ? setSheet('new') : start(() => game.newGame()))}>شروع بازی</Stop>
            {!ui.hasSave && <Stop disabled onClick={() => {}} sub="هنوز ذخیره‌ای نداری">ادامه بازی</Stop>}
            <Stop onClick={() => setSheet('set')}>تنظیمات</Stop>
            <Stop onClick={() => setSheet('ctl')}>راهنمای کنترل‌ها</Stop>
            <Stop last onClick={() => game.quit()}>خروج</Stop>
          </Line>
        )}
      </nav>
      <div className="pb-1 portrait:pt-4">
        <Logo />
        {ui.touch && <p className="mt-4 hidden text-sm text-ash portrait:block">گوشی را افقی بگیر؛ تونل‌ها عریض‌اند.</p>}
      </div>
    </div>
  );
}

function Pause({ ui }: { ui: UI }) {
  const [sheet, setSheet] = useState<'none' | 'set' | 'ctl'>('none');
  if (sheet === 'set') return <SettingsSheet touch={ui.touch} inGame onBack={() => setSheet('none')} />;
  if (sheet === 'ctl') return <ControlsSheet touch={ui.touch} onBack={() => setSheet('none')} />;
  return (
    <div className="safe absolute inset-0 z-30 flex items-center overflow-hidden bg-ink/75">
      <div className="rise w-full max-w-sm">
        <h2 className="mb-1 pr-11 text-3xl font-extrabold">توقف</h2>
        {ui.objective && <p className="mb-4 pr-11 leading-7 text-ash">{ui.objective.text}</p>}
        <Line>
          <Stop onClick={() => game.resume()}>ادامه</Stop>
          <Stop onClick={() => setSheet('set')}>تنظیمات</Stop>
          <Stop onClick={() => setSheet('ctl')}>راهنمای کنترل‌ها</Stop>
          <Stop onClick={() => game.toMenu()}>ذخیره و بازگشت به منو</Stop>
          <Stop last onClick={() => game.quit()}>ذخیره و خروج</Stop>
        </Line>
      </div>
    </div>
  );
}

/* ---------------- HUD ---------------- */
function Bar({ icon, v, low, label }: { icon: ReactNode; v: number; low: boolean; label: string }) {
  return (
    <div className={`flex items-center gap-2 ${low ? 'text-line' : 'text-bone/70'}`} role="meter" aria-label={label} aria-valuenow={v}>
      {icon}
      <div className="h-[3px] w-32 bg-bone/15 max-sm:w-24">
        <div className={`h-full transition-[width] duration-100 ${low ? 'bg-line' : 'bg-bone/85'}`} style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}
const keysFor = (pad: boolean): [string, string][] => [pad ? ['W', 'یک بار بزن: راه برو / بایست'] : ['W A S D', 'راه رفتن'], ['← ↑ ↓ →', 'چرخاندن دید بدون موس'], ['E', 'باز کردن در، برداشتن، پنهان شدن'], ['Shift', pad ? 'یک بار بزن: بدو / آرام' : 'دویدن'], ['Ctrl / C', 'نشستن و بلند شدن'], ['Space', 'پریدن'], ['F', 'چراغ‌قوه'], ['M', 'نقشه'], ['Esc', 'توقف']];
const Key = ({ children }: { children: ReactNode }) => <kbd dir="ltr" className="inline-grid min-h-7 min-w-7 place-items-center rounded border border-bone/60 bg-ink/60 px-1.5 font-sign text-base font-bold leading-none text-bone">{children}</kbd>;
function KeyGuide() {
  return (
    <dl className="rise absolute right-0 top-20 grid grid-cols-[auto_auto] items-center gap-x-3 gap-y-2 bg-ink/70 px-4 py-3 text-[0.95rem]" aria-label="راهنمای دکمه‌ها">
      {keysFor(game.settings.pointer === 'pad').map(([k, v]) => (
        <div key={k} className="contents"><dt><Key>{k}</Key></dt><dd className="font-medium text-bone/90">{v}</dd></div>
      ))}
    </dl>
  );
}
/** ripples on the side his footsteps come from */
function StepCue({ a, v, close }: { a: number; v: number; close: boolean }) {
  return (
    <svg viewBox="-200 -200 400 400" className="step absolute left-1/2 top-1/2 size-[min(74vmin,34rem)]" style={{ transform: `translate(-50%, -50%) rotate(${a}rad)`, ['--s' as string]: 0.25 + v * 0.7 }} fill="none" stroke={close ? '#ff2a2f' : '#dde5e2'} strokeLinecap="round" aria-hidden="true">
      {[150, 166, 182].map((r, i) => { const w = 0.2 + i * 0.05; return <path key={r} strokeWidth={(close ? 8 : 5) - i * 1.4} opacity={1 - i * 0.28} d={`M${-Math.sin(w) * r} ${-Math.cos(w) * r}A${r} ${r} 0 0 1 ${Math.sin(w) * r} ${-Math.cos(w) * r}`} />; })}
    </svg>
  );
}
function Hud({ ui }: { ui: UI }) {
  const quietStamina = ui.stamina > 98;
  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {ui.hidden && ui.under && <div className="absolute inset-0 bg-[linear-gradient(180deg,#030506_0_20%,transparent_34%_88%,#030506e6)]" />}
      {ui.hidden && !ui.under && (<><div className="slits absolute inset-0" /><div className="slits-frame absolute inset-0" /></>)}
      {!ui.hidden && <div className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all ${ui.prompt ? 'size-2 border border-bone' : 'size-1 bg-bone/45'}`} />}
      {ui.cue && <StepCue key={`c${ui.cue.key}`} a={ui.cue.a} v={ui.cue.v} close={ui.cue.close} />}
      <div className="safe absolute inset-0">
        <div className="relative h-full w-full">
          {ui.help && !ui.touch && <KeyGuide />}
          {!ui.touch && (
            <p className="absolute bottom-0 right-0 flex items-center gap-2 text-sm font-medium text-bone/75"><Key>M</Key> نقشه <span className="w-2" /><Key>H</Key> {ui.help ? 'بستن راهنما' : 'راهنما'}</p>
          )}
          {ui.objective && (
            <div key={`o${ui.objKey}`} className="settle absolute right-0 top-0 flex max-w-[min(24rem,52vw)] items-start gap-3">
              <span className="relative mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border-[3px] border-line bg-ink text-sm font-bold" aria-label={`مأموریت ${ui.objective.n} از ${ui.objective.total}`}>
                {fa(ui.objective.n)}
              </span>
              <p className="pt-0.5 font-semibold leading-7 text-bone [text-shadow:0_1px_6px_#000]">{ui.objective.text}</p>
            </div>
          )}
          {ui.zone && <p key={`z${ui.zoneKey}`} className="toast absolute inset-x-0 top-0 text-center text-lg font-bold text-bone/90 [text-shadow:0_1px_8px_#000] max-md:top-14 portrait:top-32">{ui.zone}</p>}
          {ui.danger > 0 && (
            <div className={`absolute left-1/2 top-9 -translate-x-1/2 max-md:top-24 portrait:top-44 ${ui.danger === 3 ? 'throb text-line' : ui.danger === 2 ? 'text-bone' : 'text-bone/40'}`} role="status" aria-label={['', 'نزدیک است', 'مشکوک شده', 'تعقیبت می‌کند'][ui.danger]}>
              <IconEye size={ui.danger === 3 ? 34 : 27} />
            </div>
          )}

          <div className={`absolute left-0 flex flex-col gap-2 ${ui.touch ? 'top-0 pl-[4.6rem] pt-2 portrait:top-16' : 'bottom-0'}`}>
            {ui.items.length > 0 && (
              <ul className={`flex gap-2.5 text-bone/75 ${ui.touch ? 'order-last' : 'mb-1'}`} aria-label="آیتم‌ها">
                {ui.items.map((n) => <li key={n} title={n} aria-label={n} className="rise">{ITEM_ICON[n]}</li>)}
              </ul>
            )}
            <Bar label="سلامت" icon={<IconHeart />} v={ui.health} low={ui.health < 40} />
            <div className={`transition-opacity duration-500 ${quietStamina ? 'opacity-30' : 'opacity-100'}`}>
              <Bar label="نفس" icon={<IconLungs />} v={ui.stamina} low={ui.stamina < 25} />
            </div>
          </div>

          {ui.prompt && (
            <div className="absolute left-1/2 top-[61%] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap max-md:top-[56%]">
              {!ui.touch && (
                <kbd className="relative grid size-9 place-items-center overflow-hidden rounded border border-bone/70 font-sign text-xl font-bold text-bone">
                  <span className="absolute inset-x-0 bottom-0 bg-line" style={{ height: `${ui.prompt.hold * 100}%` }} />
                  <span className="relative">E</span>
                </kbd>
              )}
              <span className="relative font-semibold text-bone [text-shadow:0_1px_6px_#000]">
                {ui.prompt.label}
                {ui.touch && ui.prompt.hold > 0 && <span className="absolute -bottom-2 right-0 h-0.5 bg-line" style={{ width: `${ui.prompt.hold * 100}%` }} />}
              </span>
            </div>
          )}
          {ui.sub && <p key={`s${ui.subKey}`} className="rise absolute inset-x-0 bottom-[9%] mx-auto max-w-xl px-4 text-center text-lg font-medium leading-8 text-bone [text-shadow:0_1px_4px_#000,0_0_14px_#000] max-md:bottom-[24%] max-md:max-w-[56vw] max-md:text-base">{ui.sub}</p>}
          {ui.saved > 0 && <p key={`v${ui.saved}`} className="saved absolute bottom-10 right-0 text-sm text-ash max-md:bottom-auto max-md:top-20">ذخیره شد</p>}
        </div>
      </div>
    </div>
  );
}

const Center = ({ children, solid }: { children: ReactNode; solid?: boolean }) => (
  <div className={`safe scroll absolute inset-0 z-40 flex ${solid ? 'bg-ink' : 'bg-ink/80'}`}><div className="m-auto w-full max-w-md">{children}</div></div>
);

export default function App() {
  const ui = useSyncExternalStore(game.subscribe, game.get);
  const host = useRef<HTMLDivElement>(null);
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || !host.current) return;
    booted.current = true;
    if (location.hash === '#debug') (window as unknown as { __t: unknown }).__t = game.debug();
    void game.mount(host.current);
  }, []);
  const p = ui.phase;

  return (
    <main className="fixed inset-0 overflow-hidden bg-ink font-sans text-bone">
      <div ref={host} className="absolute inset-0" />
      {game.settings.showFps && p !== 'boot' && <span dir="ltr" className="pointer-events-none absolute bottom-1 left-1/2 z-50 -translate-x-1/2 font-sign text-sm text-ash">{ui.fps} FPS</span>}

      {p === 'boot' && (
        <Center solid>
          <Logo small />
          <div className="mt-8 h-1 w-full bg-bone/10"><div className="relative h-full bg-line transition-[width] duration-300" style={{ width: `${ui.load * 100}%` }}><span className="absolute -left-2.5 -top-2 size-5 rounded-full border-4 border-line bg-ink" /></div></div>
          <p className="mt-5 text-ash">{ui.loadText}</p>
        </Center>
      )}
      {p === 'error' && (
        <Center solid>
          <h2 className="text-2xl font-extrabold">بازی اجرا نشد</h2>
          <p className="mt-3 leading-8 text-bone/80">{ui.error}</p>
          <button type="button" onClick={() => location.reload()} className="mt-6 min-h-11 rounded-full bg-bone px-6 font-bold text-ink">تلاش دوباره</button>
        </Center>
      )}
      {p === 'gate' && (
        <button type="button" onClick={() => game.enter()} className="absolute inset-0 z-40 grid w-full place-items-center bg-ink/80 text-center">
          <span className="rise px-6">
            <span className="block text-3xl font-extrabold leading-relaxed">هدفون بگذار. چراغ را خاموش کن.</span>
            <span className="mt-3 block text-lg text-ash">{ui.touch ? 'برای ورود لمس کن' : 'برای ورود کلیک کن'}</span>
            <span className="mt-8 block text-sm leading-7 text-ash">این بازی نورهای چشمک‌زن، صداهای ناگهانی و صحنه‌های ترسناک دارد.</span>
          </span>
        </button>
      )}
      {p === 'menu' && <Menu ui={ui} />}
      {(p === 'playing' || p === 'dying') && <Hud ui={p === 'dying' ? { ...ui, prompt: null, hidden: false } : ui} />}
      {p === 'playing' && ui.touch && <Touch prompt={!!ui.prompt} torch={ui.torch} hasTorch={ui.hasTorch} crouch={ui.crouch} help={ui.help} />}
      {p === 'map' && <MapSheet />}
      {p === 'paused' && <Pause ui={ui} />}

      {p === 'note' && ui.note && (
        <Center>
          {ui.note.img && <img src={ui.note.img} alt="صفحه اول کیهان، ژانویه ۲۰۲۷: تهران در حال سقوط. بازماندگان، آخرین اخبار را از رادیو گوش کنند." className="rise mx-auto block max-h-[calc(100dvh-8rem)] w-auto max-w-full -rotate-1 shadow-[0_30px_80px_#000] max-md:max-h-none max-md:w-full" />}
          {!ui.note.img && <article className="rise bg-[#b9b5a1] px-7 py-7 text-[#17191a] shadow-[0_30px_80px_#000]">
            <h2 className="text-xl font-extrabold">{ui.note.title}</h2>
            <p className="mt-0.5 text-sm text-[#5b1214]">{ui.note.meta}</p>
            <div className="mt-4 space-y-3 leading-8">{ui.note.body.map((b) => <p key={b}>{b}</p>)}</div>
          </article>}
          <button type="button" onClick={() => game.closeNote()} className="mt-5 min-h-11 w-full rounded-full border border-bone/50 font-bold hover:bg-bone hover:text-ink">کنار گذاشتن</button>
        </Center>
      )}

      {p === 'gameover' && (
        <div className="safe absolute inset-0 z-40 flex items-center overflow-hidden bg-ink">
          <div className="rise w-full max-w-md">
            <h2 className="pr-11 text-4xl font-black text-line">گرفتار شدی</h2>
            <p className="mb-1 mt-2 pr-11 text-lg leading-8">{ui.reason}</p>
            <p className="mb-6 pr-11 text-ash">زنده ماندی: {clock(ui.stats.time)}</p>
            <Line>
              {ui.hasSave && <Stop onClick={() => game.continueGame()}>برگشت به آخرین ذخیره</Stop>}
              <Stop onClick={() => game.newGame()}>شروع از اول</Stop>
              <Stop last onClick={() => game.toMenu()}>منوی اصلی</Stop>
            </Line>
          </div>
        </div>
      )}
      {p === 'cutscene' && ui.sub && <p key={`f${ui.subKey}`} className="rise pointer-events-none absolute inset-x-0 bottom-[9%] z-30 mx-auto max-w-xl px-6 text-center text-xl font-medium leading-9 text-bone [text-shadow:0_1px_4px_#000,0_0_14px_#000] max-md:text-base">{ui.sub}</p>}
      {p === 'cutscene' && <button type="button" onClick={() => game.skipEnding()} className="absolute bottom-5 left-5 z-40 min-h-11 rounded-full px-4 text-sm text-ash hover:text-bone">رد کردن</button>}
      {p === 'ended' && (
        <Center solid>
          <div className="rise">
            <h2 className="text-5xl font-black leading-tight max-sm:text-4xl">داستان ادامه دارد…</h2>
            <p className="mt-3 text-lg leading-9 text-bone/80">از مترو زنده بیرون آمدی. حالا یک دختر با پای شکسته در بغل توست، و چراغ‌های بیمارستان یکی‌یکی خاموش می‌شوند.</p>
            <dl className="mt-7 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
              <dt className="text-ash">زمان</dt><dd className="font-bold">{clock(ui.stats.time)}</dd>
              <dt className="text-ash">یادداشت‌ها</dt><dd className="font-bold">{fa(ui.stats.notes)} از {fa(Object.keys(NOTES).length)}</dd>
              <dt className="text-ash">دفعات گرفتار شدن</dt><dd className="font-bold">{fa(ui.stats.deaths)}</dd>
            </dl>
            <button type="button" onClick={() => game.toMenu()} className="mt-8 min-h-12 rounded-full bg-bone px-7 font-bold text-ink hover:bg-white">بازگشت به منو</button>
          </div>
        </Center>
      )}
      {p === 'off' && (
        <Center solid>
          <h2 className="text-2xl font-extrabold">بازی خاموش شد</h2>
          <p className="mt-3 leading-8 text-bone/80">صدا و تصویر متوقف شده‌اند و می‌توانی این زبانه را ببندی.</p>
          <button type="button" onClick={() => game.powerOn()} className="mt-6 min-h-11 rounded-full border border-bone/50 px-6 font-bold hover:bg-bone hover:text-ink">روشن کردن دوباره</button>
        </Center>
      )}
    </main>
  );
}
