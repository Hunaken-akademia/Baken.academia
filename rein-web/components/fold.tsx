"use client";
import { useEffect, useState } from "react";

// はじめは畳んでおく枠。開け閉めはこの端末に覚える（保存できない端末では毎回はじめの状態）。
// 閉じている間は中身を作らないので、中のデータ取得も開いたときだけ走る。
export function Fold({ id, title, hint, defaultOpen = false, className = "", children }: { id: string; title: React.ReactNode; hint?: string; defaultOpen?: boolean; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    try { const saved = window.localStorage.getItem(`rein-fold:${id}`); if (saved === "1" || saved === "0") setOpen(saved === "1"); } catch { /* 保存を読めない端末 */ }
  }, [id]);
  return <details data-fold={id} open={open} className={`rounded-2xl border border-slate-700 bg-[#0c192a] ${className}`}
    onToggle={event => { const next = event.currentTarget.open; if (next === open) return; setOpen(next); try { window.localStorage.setItem(`rein-fold:${id}`, next ? "1" : "0"); } catch { /* 保存できない端末 */ } }}>
    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-slate-100">
      <span className="min-w-0">{title}{hint && <span className="mt-0.5 block text-[11px] font-normal leading-4 text-slate-400">{hint}</span>}</span>
      <span aria-hidden="true" className="shrink-0 text-xs font-normal text-cyan-200">{open ? "閉じる" : "開く"}</span>
    </summary>
    {open && <div className="px-1 pb-1">{children}</div>}
  </details>;
}
