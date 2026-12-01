"use client";
import { useEffect, useMemo, useState } from "react";
import { naviBase, naviStat } from "@/lib/bet-tabs";
import { FINDER_REFERENCE, RACE_KINDS, finderHit, readingGuide, type FinderRow, type League, type RaceFinder as Finder, type RaceKind } from "@/lib/race-finder";
import { buildHubRows, hubClosed, hubCounts, hubGroups, inGroup, type HubGroup, type HubRow, type HubTag } from "@/lib/picks-hub";
import type { FavoriteMatch } from "@/lib/favorites";

const pct = (n: number, d: number) => d ? `${Math.round(n / d * 1000) / 10}%` : "—";
const yen = (n: number) => `${n.toLocaleString()}円`;
const timeJst = (iso: string | null) => iso && Number.isFinite(Date.parse(iso)) ? new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(11, 16) : null;
const tagTone: Record<HubTag["group"], string> = {
  graded: "bg-yellow-200 text-[#07111f]", teppan: "bg-amber-300 text-[#07111f]", solid: "bg-sky-300 text-[#07111f]", middle: "bg-slate-300 text-[#07111f]", rough: "bg-rose-400 text-[#07111f]",
  value: "border border-amber-300/60 text-amber-100", fav: "border border-yellow-200/60 text-yellow-100",
};
const isKind = (group: HubGroup): group is RaceKind => group === "solid" || group === "middle" || group === "rough";
// The cron refreshes each race's odds from this many minutes before post (analysis-cache NEAR_START_MINUTES).
const JUDGE_FROM_MINUTES = 75;
const clock = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(11, 16);
function waiting(row: HubRow, now: number) {
  if (row.startsAt === null) return "オッズ待ち";
  const from = row.startsAt - JUDGE_FROM_MINUTES * 60_000;
  return from > now ? `${clock(from)}ごろから判定` : "オッズ集計中";
}
const judged = (row: FinderRow | null, done: boolean) => row && done && row.verified && row.kind && row.result ? finderHit(row.kind, row.result.payout) : null;
type Favorites = { date?: string; matches?: FavoriteMatch[]; horses?: unknown[]; jockeys?: unknown[] };

// 場選択の「これからの狙い目レース」。鉄板・固め/中穴/荒れそう・妙味馬・お気に入りの出走を、発走順の1つの一覧で見る。
export function RaceFinder({ league, onOpen }: { league: League; onOpen: (raceId: string) => void }) {
  const [finder, setFinder] = useState<Finder | null>(null), [error, setError] = useState("");
  const [favorites, setFavorites] = useState<Favorites | null>(null);
  const [group, setGroup] = useState<HubGroup>("all"), [ended, setEnded] = useState(false), [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const controller = new AbortController(); setFinder(null); setError(""); setFavorites(null); setGroup("all");
    const base = league === "nar" ? "/api/nar" : "/api/analyze";
    async function load() {
      try {
        const response = await fetch(`${base}/race-finder`, { cache: "no-store", signal: controller.signal });
        const body = await response.json().catch(() => ({})) as Finder & { error?: string };
        if (!response.ok || !Array.isArray(body.rows)) throw new Error(body.error || "レースの区分を取得できませんでした");
        setFinder(body); setError(""); setNow(Date.now());
      } catch (value) { if (!controller.signal.aborted) setError(value instanceof Error ? value.message : "レースの区分を取得できませんでした"); }
    }
    // お気に入りが読めなくても、一覧は出す。
    fetch(`${base}/favorites?day=today`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null).then(body => { if (body && Array.isArray(body.matches)) setFavorites(body); }).catch(() => {});
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") { setNow(Date.now()); void load(); } }, 60_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [league]);
  const all = useMemo(() => buildHubRows(finder?.rows ?? [], favorites?.matches ?? [], finder?.date ?? favorites?.date ?? ""), [finder, favorites]);
  const counts = hubCounts(all, now);
  const rows = all.filter(row => inGroup(row, group) && (ended || !hubClosed(row, now)));
  const results = ended && isKind(group) ? rows.map(row => judged(row.finder, hubClosed(row, now))).filter((v): v is boolean => v !== null) : [];
  const reference = FINDER_REFERENCE[league];
  const teppan = league === "nar" ? naviStat("nar", "teppan") : null, base = naviBase(league);
  return <section aria-label="これからの狙い目レース" data-testid="race-finder" className="mt-5 rounded-2xl border border-rose-400/30 bg-[#0c192a] p-4 sm:p-5">
    <h2 className="font-bold text-rose-100">🎯 これからの狙い目レース</h2>
    <p className="mt-1 text-xs leading-5 text-slate-400">本日のレースを発走順に並べ、レースの型（固め・中穴・荒れそう）{league === "nar" ? "・鉄板" : "・重賞"}・妙味馬・お気に入りの出走を札で示します。ボタンで絞り込めます。</p>
    <div role="group" aria-label="レースの区分" className="mt-3 flex gap-1 overflow-x-auto pb-1 text-sm" data-no-swipe>
      {hubGroups(league).map(g => <button key={g.key} type="button" aria-pressed={group === g.key} onClick={() => setGroup(g.key)}
        className={`min-h-11 shrink-0 rounded-lg border px-3 font-bold ${group === g.key ? "border-rose-300 bg-rose-300/15 text-rose-50" : "border-slate-700 text-slate-300"}`}>
        {g.label}<span className="ml-1 text-[11px] font-normal">{finder ? counts[g.key] : ""}</span>
      </button>)}
    </div>
    {isKind(group) && <>
      <p className="mt-3 text-xs leading-5 text-slate-300">{RACE_KINDS[group].description}</p>
      <div data-testid="finder-reference" className="mt-2 rounded-lg bg-black/20 p-3 text-xs leading-6 text-slate-300">
        検証 {reference.period}（発走約5分前のオッズ）<br />
        {RACE_KINDS[group].label}に分類 {reference.kinds[group].races}R：{RACE_KINDS[group].hitLabel} <strong className="text-white">{pct(reference.kinds[group].hits, reference.kinds[group].races)}</strong>（{reference.kinds[group].hits}/{reference.kinds[group].races}R）<br />
        万馬券 {pct(reference.kinds[group].jackpots, reference.kinds[group].races)}・30倍未満 {pct(reference.kinds[group].cheap, reference.kinds[group].races)}・配当中央値 {yen(reference.kinds[group].median)}<br />
        <span className="text-slate-400">参考：全{reference.total}Rの万馬券 {pct(reference.jackpots, reference.total)}{league === "jra" ? "。中央は検証レース数が少なく、検証中です" : ""}</span>
      </div>
    </>}
    {group === "teppan" && teppan && <p data-testid="teppan-note" className="mt-3 rounded-lg bg-black/20 p-3 text-xs leading-6 text-slate-300">人気が集中していて、REINの本命も1番人気と同じレース。過去{teppan.races}Rで1番人気の勝率{teppan.favWin}%・3着内{teppan.favTop3}%（全体は{base.favWin}%・{base.favTop3}%）。</p>}
    {group === "graded" && <p className="mt-3 rounded-lg bg-black/20 p-3 text-xs leading-6 text-slate-300">本日の重賞です。レース画面で、過去の傾向・過去の1〜3着・過去の展開と今年の出走馬を見比べられます。</p>}
    {group === "value" && <p className="mt-3 rounded-lg bg-black/20 p-3 text-xs leading-6 text-slate-300">妙味馬（4番人気以下で、REINの評価が世間より高い馬）がいるレースです。馬はレース画面の本命・対抗・穴候補の下に出ます。買い推奨や期待値ではありません。</p>}
    {group === "fav" && favorites && !(favorites.horses?.length || favorites.jockeys?.length) && <p className="mt-3 rounded-lg bg-black/20 p-3 text-xs leading-6 text-slate-300">馬の詳細で「次走も注目する」を付けた馬と、騎手タブで☆を付けた騎手の出走がここに並びます。</p>}
    <div className="mt-3 flex items-center justify-between gap-2 text-xs">
      <label className="flex min-h-11 items-center gap-1.5 text-slate-300"><input type="checkbox" checked={ended} onChange={e => setEnded(e.target.checked)} />終了したレースも見る</label>
      {finder && <span className="text-slate-500">{timeJst(finder.generatedAt)}更新</span>}
    </div>
    {error ? <p role="status" className="mt-3 text-sm text-amber-200">{error}</p>
      : !finder ? <p role="status" className="mt-3 text-sm text-slate-400">確認中…</p>
      : <>
        {results.length > 0 && <p data-testid="finder-review" className="mt-3 rounded-lg bg-black/20 px-3 py-2 text-sm font-bold">終了したレースの結果　<span className="text-emerald-300">○{results.filter(Boolean).length}</span>　<span className="text-rose-300">✕{results.filter(v => !v).length}</span>（{pct(results.filter(Boolean).length, results.length)}）</p>}
        {rows.length ? <ul data-testid="finder-list" className="mt-2 divide-y divide-slate-800">{rows.map(row => {
          const done = hubClosed(row, now), f = row.finder, hit = isKind(group) ? judged(f, done) : null, guide = f ? readingGuide(f, now) : null;
          return <li key={row.raceId}><button type="button" onClick={() => onOpen(row.raceId)} className="flex w-full items-center gap-3 py-3 text-left hover:bg-white/[.03]">
            <span className="w-12 shrink-0 text-center"><span className="block text-sm font-semibold text-cyan-200">{row.start || "--:--"}</span><span className="text-[10px] text-slate-500">{done ? "締切済" : row.startsAt === null ? "" : `あと${Math.max(1, Math.ceil((row.startsAt - now) / 60_000))}分`}</span></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{row.venue ? `${row.venue}${row.number}R ` : ""}<span className={row.venue ? "font-normal text-slate-300" : ""}>{row.venue ? row.title.replace(/^\S+\s*\d+R\s*/, "") : row.title}</span></span>
              <span className="mt-1 flex flex-wrap gap-1">{row.tags.map(tag => <span key={tag.id} data-hub-tag={tag.group} className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${tagTone[tag.group]}`}>{tag.text}</span>)}
                {!row.tags.some(tag => tag.group === "solid" || tag.group === "middle" || tag.group === "rough") && !done && <span className="rounded border border-slate-600 px-1.5 py-0.5 text-[11px] text-slate-400">{waiting(row, now)}</span>}</span>
              {f?.kind && <span className="mt-1 block text-[11px] text-slate-400">{f.field}頭・人気の割れ {f.effective?.toFixed(1)}頭分{f.favorite ? `・1番人気 ${f.favorite.odds.toFixed(1)}倍` : ""}{!done && timeJst(f.oddsAt) ? `（${timeJst(f.oddsAt)}のオッズ）` : ""}</span>}
              {!done && guide?.state === "refresh" && <span className="mt-1 block text-[11px] text-amber-200/80">{guide.reason}</span>}
              {row.favorites.map(item => <span key={item.number} className="mt-1 block text-[11px] text-yellow-100/90">⭐ {item.number} {item.horse}<span className="text-slate-500">（{item.jockey || "騎手未定"}）</span>{item.memo && <span className="ml-1 text-slate-400">📝 {item.memo}</span>}</span>)}
            </span>
            {done && f?.result && <span className="shrink-0 text-right">
              {isKind(group) && (hit !== null ? <b data-finder-hit={hit ? "hit" : "miss"} className={`mr-1 text-xl ${hit ? "text-emerald-300" : "text-rose-300"}`}>{hit ? "○" : "✕"}</b> : <span className="mr-1 text-[10px] text-slate-500">参考外</span>)}
              {f.teppan && f.favoriteFinish ? <b className={`mr-1 text-sm ${f.favoriteFinish === 1 ? "text-emerald-300" : f.favoriteFinish <= 3 ? "text-sky-200" : "text-rose-300"}`}>1番人気{f.favoriteFinish}着</b> : null}
              <span className="text-sm font-bold">{yen(f.result.payout)}</span>{f.result.payout >= 10_000 && <span className="ml-1 rounded bg-amber-300 px-1 text-[10px] font-bold text-[#07111f]">万馬券</span>}
              <span className="block text-[11px] text-slate-400">3連単 {f.result.selection}{f.result.popularity ? `（${f.result.popularity}番人気）` : ""}</span>
            </span>}
          </button></li>;
        })}</ul> : <p className="mt-3 text-sm text-slate-400">{ended ? "本日、この区分のレースはまだありません。" : "これから発走のレースに、この区分のレースはありません。「終了したレースも見る」で今日の結果を振り返れます。"}</p>}
      </>}
    <details className="mt-3 text-xs leading-6 text-slate-400"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-slate-300">判定の仕組み</summary>
      <p>レースの型は、単勝オッズを人気の割れ具合に換算し、何頭分に人気が分かれているかで分類します（1頭に集中＝1、全頭同じ＝出走頭数）。区切りは発走約5分前に保存したオッズの前半2週間で決め、後半2週間で成績を確かめました。各レースは発走{JUDGE_FROM_MINUTES}分前ごろからオッズを取り込み、全頭のオッズがそろった時点で分類します。</p>
      <p>表示中の札は、その時点の最新オッズによるものです。朝や前日のオッズでは変わることがあります。終了したレースの○✕は、発走前に保存したオッズで分類したレースだけを対象にしています。発走順の一覧で、利益や的中のおすすめ順ではありません。的中や利益を保証するものではありません。</p>
    </details>
  </section>;
}
