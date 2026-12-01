"use client";
import { courseGuideFor } from "@/lib/course-guide";

const gateColor = ["bg-white text-slate-900", "bg-slate-900 text-white border border-slate-500", "bg-red-500 text-white", "bg-blue-500 text-white", "bg-yellow-300 text-slate-900", "bg-green-500 text-white", "bg-orange-400 text-slate-900", "bg-pink-300 text-slate-900"];

// このコースの傾向：枠ごとの3着内率と1番人気の成績（過去の事実。予想・買い目には使っていない）。
export function CourseTrend({ league, title, course, gates = [] }: { league: "jra" | "nar"; title: string; course: string; gates?: Array<{ number: number; gate?: number; name: string }> }) {
  const guide = courseGuideFor(league, title, course);
  if (!guide) return null;
  const rates = guide.gates.map(g => g.top3).filter((v): v is number => v !== null), max = Math.max(...rates, 1), min = Math.min(...rates, 0);
  const tone = guide.bias === "inner" || guide.bias === "outer" ? "border-emerald-300/40 bg-emerald-300/[.05]" : "border-slate-700 bg-[#0c192a]";
  const side = guide.bias === "inner" ? gates.filter(h => (h.gate ?? 0) >= 1 && (h.gate ?? 0) <= 3) : guide.bias === "outer" ? gates.filter(h => (h.gate ?? 0) >= 6) : [];
  return <section aria-label="このコースの傾向" data-testid="course-trend" data-bias={guide.bias ?? "none"} className={`mb-4 rounded-2xl border p-4 ${tone}`}>
    <p className="text-xs font-semibold text-emerald-200">このコースの傾向・{guide.name}</p>
    <h2 className="mt-1 text-base font-bold text-white">{guide.headline}</h2>
    {side.length > 0 && <p className="mt-1 text-xs leading-5 text-slate-300">今回の{guide.bias === "inner" ? "内枠" : "外枠"}：{side.map(h => `${h.number}番 ${h.name}`).join("・")}</p>}
    <div className="mt-3 grid grid-cols-8 gap-1" role="img" aria-label={`枠ごとの3着内率：${guide.gates.map(g => `${g.gate}枠${g.top3 ?? "—"}%`).join("、")}`}>
      {guide.gates.map(g => <div key={g.gate} className="flex flex-col items-center">
        <span className="text-[10px] text-slate-300">{g.top3 === null ? "—" : `${g.top3.toFixed(0)}%`}</span>
        <span className="mt-1 flex h-14 w-full items-end rounded bg-black/25"><span className={`block w-full rounded ${(guide.bias === "inner" && g.gate <= 3) || (guide.bias === "outer" && g.gate >= 6) ? "bg-emerald-300" : "bg-slate-500"}`} style={{ height: g.top3 === null ? "0%" : `${Math.max(12, Math.round(100 * (g.top3 - min * 0.7) / (max - min * 0.7)))}%` }} /></span>
        <span className={`mt-1 grid size-5 place-items-center rounded text-[10px] font-bold ${gateColor[g.gate - 1]}`}>{g.gate}</span>
      </div>)}
    </div>
    <p className="mt-1 text-[10px] text-slate-500">枠ごとの3着内率（1〜8枠）</p>
    <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
      <div className="rounded-lg bg-black/20 p-2"><dt className="text-[10px] text-slate-400">1番人気の勝率</dt><dd className="text-base font-bold">{guide.fav.win?.toFixed(1) ?? "—"}%</dd><dd className="text-[10px] text-slate-500">{league === "nar" ? "地方" : "中央"}全体 {guide.fav.baseWin}%</dd></div>
      <div className="rounded-lg bg-black/20 p-2"><dt className="text-[10px] text-slate-400">1番人気の3着内</dt><dd className="text-base font-bold">{guide.fav.top3?.toFixed(1) ?? "—"}%</dd><dd className="text-[10px] text-slate-500">{league === "nar" ? "地方" : "中央"}全体 {guide.fav.baseTop3}%</dd></div>
    </dl>
    <p className="mt-2 text-[10px] leading-4 text-slate-500">{guide.period}の同じコース（のべ{guide.starts.toLocaleString()}頭）の結果です。「有利」は内枠（1〜3枠）と外枠（6〜8枠）の3着内率の差が大きいコースだけに表示します（少頭数では内枠が少し高く出るため、内枠の基準は厳しめです）。過去の事実で、REINの予想や買い目には使っていません。頭数や馬場で変わることがあります。</p>
    <a href={`/dictionary?area=${league}&kind=course&q=${encodeURIComponent(guide.name)}`} className="mt-1 inline-flex min-h-11 items-center text-xs text-cyan-200 underline">REIN辞典でこのコースをくわしく見る →</a>
  </section>;
}
