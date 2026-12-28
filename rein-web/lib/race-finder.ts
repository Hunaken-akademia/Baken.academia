// "条件でレースを探す": sort the day's races into 固め / 中穴 / 荒れそう from how
// spread out the win market is. Effective contenders = exp(entropy) of the
// normalized implied win probabilities (1 = one certain horse, N = all equal).
// Cut-offs were fixed on authentic prestart odds (2026-09-27/28 to 10-12/13)
// and audited on the following two weeks; see docs/validation/race-finder-20261028.md.

import { rotationDanger } from "./caution-signs";

export type RaceKind = "solid" | "middle" | "rough";
export type League = "jra" | "nar";

export const RACE_KINDS: Record<RaceKind, { label: string; hitLabel: string; description: string }> = {
  solid: { label: "固め", hitLabel: "万馬券にならず", description: "人気が上位数頭に集中。3連単が万馬券になりにくいレース" },
  middle: { label: "中穴", hitLabel: "3連単30倍以上", description: "人気がほどよく割れたレース" },
  rough: { label: "荒れそう", hitLabel: "3連単万馬券", description: "人気が多くの馬に割れ、高配当になりやすいレース" },
};
export const KIND_ORDER: RaceKind[] = ["solid", "middle", "rough"];

// [固め以下, 荒れそう以上] in effective contenders.
export const FINDER_CUTS: Record<League, [number, number]> = { nar: [5.16, 6.57], jra: [6.51, 8.84] };

type Reference = { races: number; hits: number; jackpots: number; cheap: number; median: number };
// Held-out audit with the cut-offs above. Trifecta payouts per 100 yen.
export const FINDER_REFERENCE: Record<League, { period: string; total: number; jackpots: number; kinds: Record<RaceKind, Reference> }> = {
  nar: {
    period: "2026/10/14〜10/28", total: 686, jackpots: 319,
    kinds: {
      solid: { races: 272, hits: 197, jackpots: 75, cheap: 118, median: 3900 },
      middle: { races: 186, hits: 147, jackpots: 76, cheap: 39, median: 7130 },
      rough: { races: 228, hits: 168, jackpots: 168, cheap: 8, median: 21260 },
    },
  },
  jra: {
    period: "2026/10/17〜10/25", total: 140, jackpots: 103,
    kinds: {
      solid: { races: 46, hits: 25, jackpots: 21, cheap: 11, median: 9340 },
      middle: { races: 54, hits: 54, jackpots: 46, cheap: 0, median: 26295 },
      rough: { races: 40, hits: 36, jackpots: 36, cheap: 0, median: 38035 },
    },
  },
};

export function effectiveContenders(odds: Array<number | null | undefined>): number | null {
  if (odds.length < 5 || odds.some(o => typeof o !== "number" || !Number.isFinite(o) || o < 1)) return null;
  const inverse = (odds as number[]).map(o => 1 / o), total = inverse.reduce((s, v) => s + v, 0);
  const entropy = inverse.reduce((s, v) => { const p = v / total; return s - p * Math.log(p); }, 0);
  return Math.exp(entropy);
}

export function classifyRace(league: League, odds: Array<number | null | undefined>): { kind: RaceKind; effective: number } | null {
  const effective = effectiveContenders(odds);
  if (effective === null) return null;
  const [solid, rough] = FINDER_CUTS[league];
  return { kind: effective <= solid ? "solid" : effective < rough ? "middle" : "rough", effective };
}

export function finderHit(kind: RaceKind, trifecta: number) {
  return kind === "solid" ? trifecta < 10_000 : kind === "middle" ? trifecta >= 3_000 : trifecta >= 10_000;
}

type Payout = { type?: string; payout?: number; selection?: string; popularity?: number | null };
export function trifectaResult(payouts: unknown): { payout: number; selection: string; popularity: number | null } | null {
  if (!Array.isArray(payouts)) return null;
  const hit = (payouts as Payout[]).find(p => p?.type === "三連単" || p?.type === "3連単");
  return hit && typeof hit.payout === "number" && Number.isFinite(hit.payout) && hit.payout > 0
    ? { payout: hit.payout, selection: String(hit.selection ?? ""), popularity: typeof hit.popularity === "number" ? hit.popularity : null }
    : null;
}

export type FinderRow = {
  raceId: string; venue: string; number: number; start: string; startsAt: number | null; title: string; course: string;
  kind: RaceKind | null; effective: number | null; field: number; favorite: { name: string; odds: number } | null; oddsAt: string | null;
  // Finished races are judged only when the odds come from the saved prestart forecast.
  result: { payout: number; selection: string; popularity: number | null } | null; verified: boolean;
  // 狙い目ナビの鉄板（固めで、REIN の本命が1番人気と同じ。地方だけ、lib/bet-tabs.ts）。
  teppan?: boolean; favoriteFinish?: number | null;
  // 妙味馬（picks.valueHorses）の頭数。一覧の札に使う。
  value?: number;
  // 重賞（中央の定例重賞。過去の傾向を見られるレース）。lib/race-finder-server.ts で付ける。
  graded?: boolean;
  // 危険人気馬（通知の「危険人気馬」に使う）。strong＝地方の「人気馬の慎重評価」、weak＝中央の弱めの印。
  danger?: DangerHorse[];
  outsiders?: OutsiderPick[];
};
// 人気薄の本命・対抗（REINの本命・対抗が4番人気以下）。レース画面「まとめ」の赤い札と同じ決め方。
export type OutsiderPick = { role: "本命" | "対抗"; number: number; name: string; popularity: number };
export type DangerHorse = { number: number; name: string; popularity: number; level: "strong" | "weak" };
export type RaceFinder = { date: string; league: League; generatedAt: string; rows: FinderRow[]; error?: string };

type Horse = { name?: string; odds?: number | null; number?: number; popularity?: number; firstSuitability?: number | null };

// 中央の弱めの印：1〜3番人気で、1着適性の順位が人気より5つ以上下。
export const JRA_DANGER_GAP = 5;

// 地方（strong）：検証で採用された「人気馬の慎重評価」の馬（narReference.danger、レース画面と同じ判定）。
// 2026-12-15 の確認（地方 2026-09〜12、発走前に保存した予想）：同じ単勝オッズ帯の人気馬より3着内率が6〜18pt低く、
// 単勝の回収率も8〜29pt低い。月ごとでも同じ向き。
// 中央（weak）：2021〜2026年（各年は前年までで学習）で、同じ人気より3着内率が7.7pt低く6年とも同じ向き。
// ただし同じ単勝オッズ帯と比べると4.9pt低いだけで単勝回収率は変わらない（オッズがかなり織り込んでいる）ので、弱めの印として出す。
// docs/validation/danger-popular-20261215.md
export function dangerHorses(league: League, payload: Record<string, any>): DangerHorse[] {
  const horses: Horse[] = Array.isArray(payload.horses) ? payload.horses : [];
  if (league === "jra") {
    // 2026-12-28〜：注意サイン（休み明け・初ダート・叩き2走目・昇級初戦・前走2着）が2つ以上の1〜3番人気。
    // 同じオッズ・頭数の馬より3着内率 −3.6pt、単勝回収率75%（docs/validation/caution-signs-20261228.md）。
    // rotation の無い古い保存データは、下の今までの決め方（1着適性の順位）のまま。
    if (horses.some(h => (h as any).rotation)) {
      return rotationDanger(horses.filter(h => Number.isFinite(Number(h.number))).map(h => ({ ...(h as any), number: Number(h.number), popularity: Number(h.popularity) })))
        .map(h => ({ number: h.number, name: String(h.name ?? ""), popularity: h.popularity, level: "weak" as const }));
    }
    // 人気の付いた馬（取消・除外を除く）の中で1着適性の順位を付ける。1着適性の欠けた馬がいると順位がずれるので出さない。
    const runners = horses.filter(h => Number(h.popularity) > 0 && Number.isFinite(Number(h.number)));
    if (runners.length < 5 || runners.some(h => h.firstSuitability == null || !Number.isFinite(Number(h.firstSuitability)))) return [];
    const ranked = [...runners].sort((a, b) => Number(b.firstSuitability) - Number(a.firstSuitability) || Number(a.number) - Number(b.number));
    return ranked.flatMap((h, i) => {
      const pop = Number(h.popularity);
      return pop <= 3 && i + 1 - pop >= JRA_DANGER_GAP
        ? [{ number: Number(h.number), name: String(h.name ?? ""), popularity: pop, level: "weak" as const }]
        : [];
    }).sort((a, b) => a.popularity - b.popularity);
  }
  const ref = payload.narReference?.danger;
  if (ref?.status !== "adopted" || !Array.isArray(ref.numbers)) return [];
  return ref.numbers.flatMap((n: unknown) => {
    const h = horses.find(item => Number(item.number) === Number(n));
    return h && Number.isFinite(Number(h.number)) ? [{ number: Number(h.number), name: String(h.name ?? ""), popularity: Number(h.popularity), level: "strong" as const }] : [];
  });
}
export function outsiderPicks(payload: Record<string, any>): OutsiderPick[] {
  if (payload.picks?.status !== "ready") return [];
  const horses: Horse[] = Array.isArray(payload.horses) ? payload.horses : [];
  return ([["本命", payload.picks?.main], ["対抗", payload.picks?.rival]] as const).flatMap(([role, pick]) => {
    const h = horses.find(item => Number(item.number) === Number(pick?.number));
    const pop = Number(h?.popularity);
    return h && pop >= 4 ? [{ role, number: Number(h.number), name: String(h.name ?? ""), popularity: pop }] : [];
  });
}
export function finderRow(raceId: string, league: League, venue: string, payload: Record<string, any>): FinderRow {
  const race = payload.race ?? {}, horses: Horse[] = Array.isArray(payload.horses) ? payload.horses : [];
  const classified = classifyRace(league, horses.map(h => h.odds));
  const favorite = classified ? horses.reduce<Horse | null>((best, h) => !best || (h.odds as number) < (best.odds as number) ? h : best, null) : null;
  const main = Number(payload.picks?.main?.number);
  const teppan = league === "nar" && classified?.kind === "solid" && !!favorite && Number(favorite.number) === main;
  const finish = Array.isArray(payload.review?.finishers) && favorite ? payload.review.finishers.find((f: { number?: number }) => Number(f?.number) === Number(favorite.number)) : null;
  const prediction = payload.prediction ?? {}, startsAt = typeof race.startsAt === "number" ? race.startsAt : null;
  const verified = prediction.source === "prestart" && startsAt !== null && Date.parse(prediction.generatedAt) < startsAt;
  return {
    raceId, venue, number: Number(raceId.slice(-2)), start: String(race.start ?? ""), startsAt,
    title: String(race.title ?? ""), course: String(race.course ?? ""),
    kind: classified?.kind ?? null, effective: classified ? Math.round(classified.effective * 100) / 100 : null, field: horses.length,
    favorite: favorite ? { name: String(favorite.name ?? ""), odds: favorite.odds as number } : null,
    oddsAt: race.dataTimes?.odds ?? prediction.generatedAt ?? null,
    result: payload.review?.isFinished ? trifectaResult(payload.review.payouts) : null, verified,
    value: payload.picks?.status === "ready" && Array.isArray(payload.picks?.valueHorses) ? payload.picks.valueHorses.length : 0,
    teppan, danger: dangerHorses(league, payload), outsiders: outsiderPicks(payload), favoriteFinish: payload.review?.isFinished && Number.isFinite(Number(finish?.finish)) ? Number(finish.finish) : null,
  };
}

// An operational reading order, not a profitability or prediction-confidence score.
export type ReadingState = "ready" | "waiting" | "refresh" | "ended";
export function readingGuide(row: FinderRow, now: number): { state: ReadingState; reason: string; next: string } {
  if (row.startsAt !== null && row.startsAt <= now) return { state: "ended", reason: "発走時刻を過ぎています", next: "結果を振り返る" };
  if (row.startsAt === null || !Number.isFinite(row.startsAt)) return { state: "waiting", reason: "発走時刻を確認できません", next: "レース情報を確認" };
  if (!row.kind) return { state: "waiting", reason: "分類に必要な全頭のオッズがそろっていません", next: "オッズがそろってから判断" };
  const at = row.oddsAt ? Date.parse(row.oddsAt) : NaN;
  if (!Number.isFinite(at) || at > now || now - at >= 15 * 60_000) return { state: "refresh", reason: "オッズの取得時刻が不明、または15分以上経過しています", next: "最新オッズを確認してから判断" };
  const reason = row.kind === "solid" ? "人気が上位に集中。まず軸候補と相手の着順適性を確認" : row.kind === "rough" ? "人気が分散。軸を決める前に展開と候補の絞り込みを確認" : "人気がほどよく分散。上位人気と穴候補の評価差を確認";
  return { state: "ready", reason, next: "まとめで根拠を確認" };
}

export function nextRacesToRead(rows: FinderRow[], now: number): FinderRow[] {
  return rows.filter(row => readingGuide(row, now).state === "ready")
    .sort((a, b) => (a.startsAt as number) - (b.startsAt as number) || a.raceId.localeCompare(b.raceId)).slice(0, 3);
}
