"use client";
// 📖 このレースの取扱説明書（WAKE と同じく画面に浮くアイコン。どのタブからでも開ける）。
// 閉じていてもアイコンにレースの型（鉄板・固め・中穴・荒れそう）が出る。中身は lib/race-guide.ts。
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TARGET_LABEL, type GuideTarget, type RaceGuide } from "@/lib/race-guide";

const POSITION_KEY = "rein:guide-button-position";
type Point = { x: number; y: number };
const clamp = (x: number, y: number): Point => ({ x: Math.max(8, Math.min(window.innerWidth - 72, x)), y: Math.max(8, Math.min(window.innerHeight - 64, y)) });
const defaultPosition = () => clamp(window.innerWidth - 80, window.innerHeight - 150);

function Num({ n }: { n: number }) {
  return <span aria-label={`${n}番`} className="inline-grid size-6 shrink-0 place-items-center rounded-md bg-white text-xs font-black text-slate-900">{n}</span>;
}

export function RaceGuideButton({ guide, raceKey, onJump }: { guide: RaceGuide | null; raceKey: string; onJump: (target: GuideTarget) => void }) {
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const [position, setPosition] = useState<Point | null>(null);
  const drag = useRef<{ x: number; y: number; start: Point; moved: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null);

  useEffect(() => {
    let saved: Point | null = null;
    try { const p = JSON.parse(window.localStorage.getItem(POSITION_KEY) ?? "null"); if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) saved = clamp(p.x, p.y); } catch { /* 最初の位置 */ }
    setPosition(saved ?? defaultPosition());
    const resize = () => setPosition(p => p ? clamp(p.x, p.y) : p);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  // レースを切り替えたら閉じて、型を吹き出しで数秒だけ知らせる
  useEffect(() => {
    setOpen(false);
    if (!guide) return;
    setTip(true);
    const t = setTimeout(() => setTip(false), 4500);
    return () => clearTimeout(t);
  }, [raceKey, guide?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [open]);

  if (!guide || !position || typeof document === "undefined") return null;
  const jump = (target: GuideTarget) => { setOpen(false); onJump(target); };

  return createPortal(<>
    {tip && !open && <div role="status" data-testid="race-guide-tip" className="pointer-events-none fixed z-[60] w-40 rounded-lg border bg-[#10233a] px-2 py-1.5 text-[11px] leading-4 text-slate-100 shadow-lg"
      style={{ left: Math.max(8, position.x - 172), top: position.y + 8, borderColor: guide.color }}>このレースは<b>{guide.label}</b>。押すと見る順番が出ます</div>}
    <button ref={button} type="button" data-testid="race-guide-button" data-guide-kind={guide.kind} aria-expanded={open} aria-controls="rein-race-guide-panel"
      aria-label={`このレースの取扱説明書を開く（${guide.label}）。ドラッグで移動`}
      onPointerDown={e => { if (e.button !== 0) return; drag.current = { x: e.clientX, y: e.clientY, start: position, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { const d = drag.current; if (!d) return; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true; if (d.moved) setPosition(clamp(d.start.x + e.clientX - d.x, d.start.y + e.clientY - d.y)); }}
      onPointerUp={() => { if (drag.current?.moved) { try { window.localStorage.setItem(POSITION_KEY, JSON.stringify(position)); } catch { /* 保存できない端末 */ } } }}
      onPointerCancel={() => { drag.current = null; }}
      onClick={() => { if (drag.current?.moved) { drag.current = null; return; } drag.current = null; setTip(false); setOpen(v => !v); }}
      className="fixed z-[60] h-14 w-16 touch-none rounded-2xl border-2 bg-[#10233a] p-0 leading-tight text-white shadow-[0_4px_16px_#0008]"
      style={{ left: position.x, top: position.y, borderColor: guide.color }}>
      <span aria-hidden="true" className="block text-base">📖</span>
      <span className="block text-[10px] font-black" style={{ color: guide.color }}>{guide.label}</span>
    </button>
    <section ref={panel} id="rein-race-guide-panel" data-testid="race-guide-panel" hidden={!open} tabIndex={-1} role="region" aria-label="このレースの取扱説明書" data-no-swipe
      className="fixed bottom-[calc(8px+env(safe-area-inset-bottom,0px))] right-2 z-[70] max-h-[78dvh] w-[min(440px,calc(100vw-16px))] overflow-y-auto rounded-2xl border-2 bg-[#132338] px-4 pb-4 text-slate-100 shadow-[0_6px_24px_#000a]"
      style={{ borderColor: guide.color }}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-[#132338] py-2">
        <span className="text-xs font-black" style={{ color: guide.color }}>📖 このレースの取扱説明書</span>
        <button type="button" onClick={() => { setOpen(false); button.current?.focus(); }} className="min-h-10 rounded-lg border border-slate-600 bg-[#243a55] px-3 text-sm font-bold">閉じる</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-black text-slate-900" style={{ background: guide.color }}>{guide.label}</span>
        <strong className="text-base">{guide.title}</strong>
      </div>
      <p className="mt-1.5 text-[13px] leading-6">{guide.lead}</p>
      <div data-testid="race-guide-plan" className="mt-2 rounded-xl border bg-[#0c192a] px-3 py-2" style={{ borderColor: guide.color }}>
        <p className="mb-1 text-xs font-black" style={{ color: guide.color }}>結論（迷ったらこの形）</p>
        {guide.plan.map(row => <div key={row.role} data-plan-role={row.role} className="flex min-h-8 items-center gap-2 border-t border-dashed border-slate-700 py-1 first-of-type:border-t-0">
          <span className="w-16 shrink-0 text-xs font-bold text-slate-400">{row.role}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold">{(row.horses ?? []).map(n => <Num key={n} n={n} />)}{row.text && <span>{row.text}</span>}</span>
        </div>)}
      </div>
      <p className="mt-3 text-xs font-black text-slate-400">見る順番</p>
      <ol className="m-0 list-none p-0">
        {guide.steps.map((step, i) => <li key={i} data-guide-step={i + 1} className="flex gap-2.5 border-t border-slate-700 py-2.5">
          <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-[#173a60] text-xs font-black text-sky-300">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <h4 className="m-0 text-sm font-bold leading-6">{step.title}</h4>
            {!!step.horses?.length && <div className="mt-1 flex flex-wrap gap-1.5">{step.horses.map(h => <span key={h.number} className="inline-flex items-center gap-1 rounded-md bg-[#0c192a] px-1.5 py-0.5 text-xs"><Num n={h.number} />{h.note}</span>)}</div>}
            <div className="mt-1.5 flex flex-wrap items-start gap-1.5">
              {step.target && <button type="button" data-guide-jump={step.target} onClick={() => jump(step.target as GuideTarget)} className="min-h-9 rounded-md border border-sky-700 px-2.5 text-xs font-bold text-sky-300">{TARGET_LABEL[step.target]}へ ↓</button>}
              {step.why && <details className="basis-full">
                <summary className="min-h-7 cursor-pointer text-xs leading-7 text-slate-400">なぜ？</summary>
                <p className="mt-0.5 border-l-[3px] border-sky-800 bg-[#0c192a] px-2 py-1 text-xs leading-5 text-slate-300">{step.why}</p>
              </details>}
            </div>
          </div>
        </li>)}
      </ol>
      {guide.skip && <p className="mt-1 rounded-lg bg-[#0c192a] px-3 py-2 text-xs leading-5 text-slate-400"><b className="text-slate-100">このレースでは見なくてOK：</b>{guide.skip}</p>}
      <details className="mt-3 border-t border-slate-700 pt-1.5" data-testid="race-guide-more">
        <summary className="min-h-9 cursor-pointer text-[13px] font-bold leading-9 text-slate-400">くわしい数字と注意書き</summary>
        {guide.facts.length > 0 && <><p className="mt-1 text-xs font-bold">{guide.label}の型の過去の実績</p>
          <ul className="mt-0.5 list-disc pl-5 text-xs leading-5 text-slate-300">{guide.facts.map(f => <li key={f}>{f}</li>)}</ul></>}
        <p className="mt-2 text-[10px] leading-4 text-slate-500">{guide.basis} 型は今のオッズで判定するので、発走までに変わることがあります。予想や買い目の中身はこの説明書では変えていません。</p>
      </details>
    </section>
  </>, document.body);
}
