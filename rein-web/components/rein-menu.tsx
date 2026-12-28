"use client";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { PAST_NOTICES, UPDATE_NOTICE } from "@/lib/update-notice";
import { FONT_SCALES, applyFontScale, readFontScale, type FontScale } from "@/lib/font-scale";
import { MEMBER_PLANS_URL } from "@/components/free-mode";
import { PUSH_SETTINGS_OPEN_EVENT } from "@/lib/push-client";

// どの画面でも、保存してある文字の大きさを最初に当てる（layout から読み込む）。
export function FontScaleBoot() {
  useEffect(() => { applyFontScale(readFontScale()); }, []);
  return null;
}

// 右上の☰メニュー。機能は消さず、置き場所だけをまとめる（お知らせ一覧・文字の大きさ・辞典・運営チャット・ログアウト）。
export function ReinMenu({ area, free = false }: { area: "jra" | "nar"; free?: boolean }) {
  const [open, setOpen] = useState(false), [notices, setNotices] = useState(false), [scale, setScale] = useState<FontScale>("normal");
  useEffect(() => { setScale(readFontScale()); }, []);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  const item = "flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-700 px-4 text-left text-sm font-semibold text-slate-100 hover:bg-white/5";
  return <>
    <button type="button" aria-label="メニュー" aria-expanded={open} data-testid="rein-menu-button" onClick={() => setOpen(true)} className="grid size-11 place-items-center rounded-xl border border-slate-600 text-slate-200 hover:bg-white/10"><Menu aria-hidden="true" className="size-5" /></button>
    {open && <div className="fixed inset-0 z-50" data-no-swipe>
      <button type="button" aria-label="メニューを閉じる" onClick={() => setOpen(false)} className="absolute inset-0 h-full w-full cursor-default bg-ink/50" />
      <aside role="dialog" aria-modal="true" aria-label="メニュー" data-testid="rein-menu" className="absolute right-0 top-0 flex h-full w-[min(92vw,24rem)] flex-col overflow-y-auto border-l border-slate-700 bg-panel p-4 text-white shadow-2xl">
        <div className="flex items-center justify-between">
          <p className="text-base font-bold">メニュー<span className="ml-2 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">{free ? "無料版" : "会員版"}・{area === "nar" ? "地方" : "中央"}</span></p>
          <button type="button" aria-label="閉じる" onClick={() => setOpen(false)} className="grid size-11 place-items-center rounded-xl text-slate-300 hover:bg-white/10"><X aria-hidden="true" className="size-5" /></button>
        </div>
        <section aria-label="文字の大きさ" className="mt-4 rounded-xl border border-slate-700 p-3">
          <p className="text-sm font-semibold">文字の大きさ</p>
          <div role="group" aria-label="文字の大きさ" className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-black/20 p-1">
            {FONT_SCALES.map(option => <button key={option.key} type="button" aria-pressed={scale === option.key} onClick={() => { setScale(option.key); applyFontScale(option.key, true); }}
              className={`min-h-11 rounded-md text-sm font-bold ${scale === option.key ? "bg-cyan-300 text-paper" : "text-slate-300"}`}>{option.label}</button>)}
          </div>
          <p className="mt-2 text-[11px] leading-4 text-slate-400">この端末だけに保存します。</p>
        </section>
        <div className="mt-3 space-y-2">
          {!free && <button type="button" aria-expanded={notices} onClick={() => setNotices(value => !value)} className={item}>お知らせ一覧<span aria-hidden="true" className="text-xs font-normal text-cyan-200">{notices ? "閉じる" : "開く"}</span></button>}
          {!free && notices && <ol data-testid="notice-list" className="space-y-2 rounded-xl bg-black/20 p-3">
            {[{ date: UPDATE_NOTICE.date, title: UPDATE_NOTICE.title, summary: UPDATE_NOTICE.summary }, ...PAST_NOTICES].map(notice => <li key={notice.title} className="border-b border-slate-800 pb-2 last:border-0 last:pb-0">
              <p className="text-[11px] text-cyan-300">{notice.date}</p>
              <p className="mt-0.5 text-sm font-bold">{notice.title}</p>
              <p className="mt-1 text-xs leading-5 text-slate-300">{notice.summary}</p>
            </li>)}
          </ol>}
          {!free && <button type="button" data-testid="rein-menu-push" onClick={() => { setOpen(false); window.dispatchEvent(new Event(PUSH_SETTINGS_OPEN_EVENT)); }} className={item}>📳 通知の設定（狙い目レース・運営の返信）<span aria-hidden="true">→</span></button>}
          <a href="/baba-biyori" data-testid="rein-menu-baba-biyori" className={item}>馬場日和（JRA全10場の天気と馬場）<span aria-hidden="true">→</span></a>
          {free
            ? <a href={MEMBER_PLANS_URL} className={item}>会員版のご案内<span aria-hidden="true">→</span></a>
            : <>
              <a href={`/dictionary?area=${area}`} className={item}>REIN辞典<span aria-hidden="true">→</span></a>
              {area === "jra" && <a href="/jockey-returns" data-testid="rein-menu-jockey-returns" className={item}>騎手の人気別 単勝・複勝回収率（中央）<span aria-hidden="true">→</span></a>}
              <button type="button" onClick={() => { setOpen(false); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={item}>運営チャット（画面の一番上）<span aria-hidden="true">↑</span></button>
              <a href="/" className={item}>トップ（中央・地方の選択）<span aria-hidden="true">→</span></a>
              <form action="/auth/signout" method="post"><button className={`${item} text-slate-300`}>ログアウト</button></form>
            </>}
        </div>
      </aside>
    </div>}
  </>;
}
