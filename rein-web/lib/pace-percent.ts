// 展開の％（2026-12-04 オーナー依頼）。「展開を組み立てる」に、差しが届く％・前が残る％を出す。中央の平地だけ。
// 入力は発走前に分かるものだけ（各馬の近5走の通過順・頭数・芝ダート・距離・馬場）。オッズは使わない。
// 式は scripts/rein_pace_research.py の simple_row / evaluate_simple（ロジスティック回帰）と同じ。係数は
// 中央 2019-01〜2026-09 の 22,444 レースで求めたもの（GitHub Actions run 47353725304 の simple-model 出力）。
// 検証：2023〜2026年を各年「前年までのレースだけ」で作って当てた結果、
//   差しが届く：低いと出した2割 予想6〜7%→実際5〜6%、高いと出した2割 予想19〜20%→実際14〜19%
//   前が残る　：低いと出した2割 予想50〜52%→実際50〜56%、高いと出した2割 予想79%→実際77〜83%
// 予想と実際の差は最大で差し5.4pt・前残り7.7pt。幅は小さい（平均から±10pt前後）ので、目安として出す。
// 地方は未検証なので出さない。docs/validation/pace-percent-20261205.md。
import { horseSequences, type MapHorse } from "./corner-reference";

type Weights = { intercept: number; eMin: number; eSecond: number; eMean: number; eStd: number; frontShare: number; backShare: number; leadShare: number; advanceMean: number; field18: number; dirt: number; distance2000: number; wet: number; knownShare: number };
const CLOSERS: Weights = { intercept: -1.365531607626263, eMin: 0.4790657945571285, eSecond: 0.060130457734475236, eMean: -2.019993708411466, eStd: 0.6432381441500123, frontShare: -0.23564301248068364, backShare: 0.1677977464365595, leadShare: 0.4850972672815124, advanceMean: 0.5790580381215177, field18: -1.6947349592925893, dirt: -0.6859743793037762, distance2000: -0.21725716596844172, wet: -0.1563682569402648, knownShare: 1.7474646492339905 };
const FRONT: Weights = { intercept: 0.8424164982211888, eMin: -0.10988859263132492, eSecond: -0.3802782115103689, eMean: 0.2713129895661233, eStd: 0.39020556293562886, frontShare: -0.19155705759377228, backShare: 0.31130809210567084, leadShare: -1.227499130861615, advanceMean: -0.6771778605520101, field18: 1.6464562633556643, dirt: 0.6638020285746057, distance2000: -0.005956311381827148, wet: 0.12282376322396811, knownShare: -1.6526537841045414 };
// 検証した全レースでの発生率（%）。
export const PACE_PERCENT_BASE = { closers: 11, front: 67 } as const;
// 検証で確かめられた範囲の外には出さない（%）。
const RANGE = { closers: [4, 25], front: [45, 85] } as const;

export type PacePercents = { closers: number; front: number; known: number; field: number };
type Inputs = Omit<Weights, "intercept">;

export function paceInputs(horses: MapHorse[], course: string, condition?: string): Inputs | null {
  const field = horses.length;
  const surface = course.match(/^(芝|ダート)/)?.[1];
  const distance = Number(course.match(/(\d{3,4})m/)?.[1] ?? 0);
  if (!surface || !distance || /障害/.test(course) || field < 8 || field > 18) return null;
  const rows = horses.flatMap((horse) => {
    const runs = horseSequences(horse);
    if (!runs.length) return [];
    const early = runs.reduce((s, v, i) => s + v[0] * (5 - i), 0) / runs.reduce((s, _, i) => s + 5 - i, 0);
    return [{ e: Math.min(early / field, 1), lead: runs.filter((v) => v[0] === 1).length / runs.length, advance: runs.filter((v) => v.at(-1)! < v[0]).length / runs.length }];
  });
  if (rows.length < 2 || rows.length / field < 0.5) return null;
  const e = rows.map((r) => r.e).sort((a, b) => a - b);
  const mean = e.reduce((s, v) => s + v, 0) / e.length;
  return {
    eMin: e[0], eSecond: e[1], eMean: mean, eStd: Math.sqrt(e.reduce((s, v) => s + (v - mean) ** 2, 0) / e.length),
    frontShare: e.filter((v) => v <= 0.25).length / field, backShare: e.filter((v) => v >= 0.6).length / field,
    leadShare: rows.filter((r) => r.lead >= 0.4).length / field, advanceMean: rows.reduce((s, r) => s + r.advance, 0) / rows.length,
    field18: field / 18, dirt: surface === "ダート" ? 1 : 0, distance2000: distance / 2000,
    wet: condition && /稍重|重|不良/.test(condition) ? 1 : 0, knownShare: rows.length / field,
  };
}

function percent(w: Weights, x: Inputs, [low, high]: readonly [number, number]) {
  const z = w.intercept + (Object.keys(x) as Array<keyof Inputs>).reduce((s, k) => s + w[k] * x[k], 0);
  return Math.max(low, Math.min(high, Math.round(100 / (1 + Math.exp(-z)))));
}

export function pacePercents(horses: MapHorse[], course: string, condition: string | undefined, league: "jra" | "nar" | undefined): PacePercents | null {
  if (league === "nar") return null; // 中央は league が空で届くことがある（地方は必ず "nar"）
  const x = paceInputs(horses, course, condition);
  if (!x) return null;
  return { closers: percent(CLOSERS, x, RANGE.closers), front: percent(FRONT, x, RANGE.front), known: Math.round(x.knownShare * horses.length), field: horses.length };
}
