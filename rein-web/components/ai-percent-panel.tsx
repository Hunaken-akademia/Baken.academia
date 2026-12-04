"use client";
import { useMemo } from "react";
import { ROLE_RANK_STATS, leadPercents, marketPercents, percentText, racePercents, type PercentHorse, type PercentLeague } from "@/lib/ai-percent";

// 「AIの％」：過去データと照らして当たっていた％だけをまとめて出す（lib/ai-percent.ts）。
export function AiPercentPanel({ horses, league, rolesReady }: { horses: PercentHorse[]; league: PercentLeague; rolesReady: boolean }) {
  const rows = useMemo(() => marketPercents(horses, league)?.sort((a, b) => b.win - a.win || a.number - b.number) ?? null, [horses, league]);
  const race = useMemo(() => racePercents(horses, league), [horses, league]);
  const leads = useMemo(() => new Map(leadPercents(horses, league).slice(0, 3).map((row) => [row.number, row])), [horses, league]);
  const roleTop = useMemo(() => {
    if (!rolesReady) return null;
    const ranked = horses.filter((h) => typeof h.firstSuitability === "number").sort((a, b) => b.firstSuitability! - a.firstSuitability! || (b.firstProbability ?? 0) - (a.firstProbability ?? 0));
    return ranked[0] ?? null;
  }, [horses, rolesReady]);
  const stats = ROLE_RANK_STATS[league];
  return (
    <section data-testid="ai-percent" className="mb-6 rounded-2xl border border-cyan-300/25 bg-[#0c192a] p-4 sm:p-5">
      <p className="text-xs font-semibold tracking-widest text-cyan-300">AIの％</p>
      <h2 className="mt-1 text-lg font-bold">どれくらい来るかを％で見る</h2>
      <p className="mt-1 text-xs leading-5 text-slate-400">過去のレースと照らして、実際の結果とほぼ合っていた％だけを出しています。1着％・3着内％はいまのオッズから計算するので、オッズが動くと変わります。</p>
      {rows && race ? (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-black/20 p-3">
              <p className="text-xs text-slate-400">1番人気が3着内に残る</p>
              <p className="mt-1 text-2xl font-black text-cyan-300">{percentText(race.favorite.top3)}</p>
              <p className="mt-1 text-xs text-slate-300">{race.favorite.number} {race.favorite.name}（1着 {percentText(race.favorite.win)}）</p>
            </div>
            {race.bigTrio !== null && (
              <div className="rounded-xl bg-black/20 p-3">
                <p className="text-xs text-slate-400">3連複が万馬券になる</p>
                <p className="mt-1 text-2xl font-black text-amber-300">約{race.bigTrio}%</p>
                <p className="mt-1 text-xs text-slate-300">同じくらい人気が割れた過去のレースでの割合（目安）</p>
              </div>
            )}
          </div>
          <div data-no-swipe className="mt-3 overflow-x-auto rounded-xl border border-slate-700">
            <table className="w-full min-w-[320px] text-left text-sm">
              <thead className="bg-slate-900 text-xs text-slate-400">
                <tr><th scope="col" className="p-2.5">馬</th><th scope="col" className="p-2.5 text-right">1着</th><th scope="col" className="p-2.5 text-right">3着内</th><th scope="col" className="p-2.5 text-right">ハナ</th></tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.number} className="border-t border-slate-800">
                    <th scope="row" className="p-2.5 font-semibold"><span className="flex items-center gap-2"><span className="grid size-6 shrink-0 place-items-center rounded bg-white text-xs font-black text-slate-900">{row.number}</span><span>{row.name}</span></span></th>
                    <td className="whitespace-nowrap p-2.5 text-right font-bold text-cyan-200">{percentText(row.win)}</td>
                    <td className="whitespace-nowrap p-2.5 text-right font-bold text-emerald-200">{percentText(row.top3)}</td>
                    <td className="whitespace-nowrap p-2.5 text-right text-violet-200">{leads.has(row.number) ? `${leads.get(row.number)!.lead}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs leading-5 text-slate-400">ハナ＝最初のコーナーを先頭で回る割合。近走の序盤の位置が前から1〜3番目の馬だけ出しています（ほかの馬は数%なので「—」）。</p>
        </>
      ) : (
        <p className="mt-3 rounded-xl bg-black/20 p-3 text-sm text-amber-200">全頭の単勝オッズがそろうと表示します。</p>
      )}
      {roleTop && (
        <p className="mt-3 rounded-xl border border-slate-700 p-3 text-xs leading-5 text-slate-300">
          1着適性1位（今回は {roleTop.number} {roleTop.name}）の実績：発走前に保存した予想 {stats.races.toLocaleString()}レースで、勝率{stats.ranks[0].win}%・3着内{stats.ranks[0].top3}%。同じレースの1番人気は勝率{stats.favorite.win}%・3着内{stats.favorite.top3}%でした。
        </p>
      )}
    </section>
  );
}
