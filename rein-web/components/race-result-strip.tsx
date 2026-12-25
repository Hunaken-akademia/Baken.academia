"use client";
import { raceResultSummary, type PicksLike } from "@/lib/race-result-summary";

type Props = {
  finished: boolean;
  finishers: Array<{ number: number; finish: number; name?: string; popularity?: number }>;
  horses: Array<{ number: number; name: string; mark?: string; popularity?: number }>;
  picks: PicksLike;
  tickets: Array<{ type: string; tiers: Array<{ group: string; selections: string[] }> }>;
  payouts: Array<{ type: string; selection: string; payout: number }> | undefined;
  prestart: boolean;
  free?: boolean;
  onOpenResult: () => void;
};

const finishTone = (finish: number | null) => finish === 1 ? "text-amber-300" : finish && finish <= 3 ? "text-emerald-300" : "text-slate-300";

// 確定したレースを開いたとき、画面のいちばん上で「結果」と「REINの予想がどうだったか」を先に見せる。
export function RaceResultStrip(props: Props) {
  const summary = raceResultSummary(props);
  if (!summary) return null;
  const { top3, main, lines } = summary;
  return <section aria-label="このレースの結果" data-testid="race-result-strip" className="mb-4 rounded-2xl border border-emerald-400/40 bg-emerald-400/[.07] p-4 text-white">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-base font-bold">確定・このレースの結果</h2>
      <button type="button" onClick={props.onOpenResult} className="min-h-11 shrink-0 rounded-lg border border-emerald-300/40 px-3 text-xs font-semibold text-emerald-100 hover:bg-emerald-300/10">払戻・くわしく</button>
    </div>
    <ol className="mt-2 space-y-1">
      {top3.map(f => <li key={`${f.finish}-${f.number}`} className="flex min-w-0 items-center gap-2 text-sm">
        <span className={`w-8 shrink-0 font-bold ${finishTone(f.finish)}`}>{f.finish}着</span>
        <span className="grid size-6 shrink-0 place-items-center rounded bg-white text-xs font-bold text-slate-900">{f.number}</span>
        <span className="min-w-0 truncate font-semibold">{f.name}</span>
        <span className="shrink-0 text-xs text-slate-400">{f.popularity ? `${f.popularity}番人気` : ""}</span>
        {f.role && <span className="shrink-0 rounded bg-cyan-300/15 px-1.5 text-[11px] text-cyan-100">{f.mark ? `${f.mark}` : ""}{f.role}</span>}
      </li>)}
    </ol>
    {main && <p className="mt-2 text-sm text-slate-200">REINの本命 {main.number} {main.name}：<b className={finishTone(main.finish)}>{main.finish ? `${main.finish}着` : "着順なし"}</b></p>}
    {props.free ? null : lines === null ? <p className="mt-2 text-[11px] leading-5 text-slate-400">発走前に保存した買い目ではないため、買い目の答え合わせはしていません。</p>
      : lines.length > 0 && <div className="mt-2">
        <p className="text-xs text-slate-300">参考買い目（本線）の答え合わせ：<b className="text-white">{summary.hitCount}券種で的中</b><span className="text-slate-500">／{lines.length}券種</span></p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {lines.map(l => <li key={l.type} className={`rounded-md border px-2 py-1 text-[11px] ${l.status === "hit" ? "border-amber-300/50 bg-amber-300/10 text-amber-100" : l.status === "miss" ? "border-slate-700 text-slate-500" : "border-slate-700 text-slate-500"}`}>
            {l.type} {l.status === "hit" ? `◯ ${l.returnYen.toLocaleString("ja-JP")}円` : l.status === "miss" ? "×" : "払戻なし"}<span className="ml-1 text-slate-500">{l.points}点</span>
          </li>)}
        </ul>
        <p className="mt-1 text-[10px] leading-4 text-slate-500">払戻は100円あたり（1点100円で買った場合の戻り）。発走前に保存した買い目で照合しています。</p>
      </div>}
  </section>;
}
