// 本命・対抗・穴候補 selection. It only reads the role-model output; it never reorders
// the overall ranking and never feeds the ticket builder.

export type RoleKey = "first" | "second" | "third";

export type MarkHorse = {
  number: number;
  popularity: number;
  firstProbability?: number;
  secondProbability?: number;
  thirdProbability?: number;
  marketFirstProbability?: number | null;
  reinMarketFirstProbability?: number | null;
};

const PROBABILITY: Record<RoleKey, "firstProbability" | "secondProbability" | "thirdProbability"> = {
  first: "firstProbability",
  second: "secondProbability",
  third: "thirdProbability",
};

// Canonical role ranking shared by the API (card selection) and the screen (ranking
// tab). Ordered by the model probability; ties keep the incoming order (the overall
// ranking), which is Array.prototype.sort's stable behaviour.
export function roleOrder<T extends MarkHorse>(horses: T[], role: RoleKey): T[] {
  const key = PROBABILITY[role];
  return [...horses]
    .filter((horse) => Number.isFinite(horse[key]))
    .sort((a, b) => (b[key] as number) - (a[key] as number));
}

// 展開ビューのゴール順（と展開条件の候補順の起点）。
export type FinishBasis = "market" | "first";

// Goal order. With odds for every runner it is the AI＋オッズ order: 中央 uses the same
// AI＋オッズ probability as the 本命 (reinMarketFirstProbability), 地方 ln(1/odds)+0.2·ln(1着適性).
// On prestart snapshots (2026-09〜12) this picked the winner in 33% (中央) / 43% (地方) of
// races against 25% / 34% for the 1着適性 order alone (docs/validation/replay-accuracy-20261228.md).
// Without odds (the day-before preview) it stays the 1着適性 ranking.
// Log-probability-like score per horse for the goal order. null when 1着適性 is missing.
export function replayFinishScores<T extends MarkHorse & { odds?: number | null }>(horses: T[], league?: "jra" | "nar"): { score: Map<number, number>; basis: FinishBasis } | null {
  if (!horses.length || horses.some((h) => typeof h.firstProbability !== "number" || !Number.isFinite(h.firstProbability))) return null;
  const odds = horses.every((h) => typeof h.odds === "number" && Number.isFinite(h.odds) && h.odds > 0);
  const jraMarket = odds && league !== "nar" && horses.every((h) => typeof h.reinMarketFirstProbability === "number" && Number.isFinite(h.reinMarketFirstProbability) && h.reinMarketFirstProbability > 0);
  const score = new Map(horses.map((h) => [h.number, jraMarket
    ? Math.log(h.reinMarketFirstProbability!)
    : odds
      ? -Math.log(h.odds!) + 0.2 * Math.log(Math.max(h.firstProbability!, 1e-4))
      : Math.log(Math.max(h.firstProbability!, 1e-6))]));
  return { score, basis: odds ? "market" : "first" };
}

export function replayFinishOrder<T extends MarkHorse & { odds?: number | null }>(horses: T[], league?: "jra" | "nar"): { order: T[]; basis: FinishBasis } {
  const first = roleOrder(horses, "first");
  const scored = replayFinishScores(horses, league);
  if (!scored || first.length !== horses.length || scored.basis === "first") return { order: first, basis: "first" };
  const rank = new Map(first.map((h, i) => [h.number, i]));
  const order = [...horses].sort((a, b) => scored.score.get(b.number)! - scored.score.get(a.number)! || rank.get(a.number)! - rank.get(b.number)!);
  return { order, basis: "market" };
}

// Existing REIN definition of 人気薄: the 注目候補 panel and the trifecta longshot score
// both treat 4th favourite or lower as outside the popular group (1〜3番人気).
export const LONGSHOT_MIN_POPULARITY = 4;
export const LONGSHOT_ROLE_RANKS = [3, 6] as const;
// 妙味馬 (JRA): the same rule widened to 1着適性3〜8位. Walk-forward 2021〜2025 (13,823
// races) kept a +0.7pt top-3 rate over the same odds band at ~2.4 horses a race; win ROI
// stayed at the band average, so this is a shortlist, never a bet signal.
export const VALUE_ROLE_RANKS = [3, 8] as const;
export const JRA_VALUE_BASIS = "中央の2021〜2025年では、同じくらいのオッズの馬より3着内率がわずかに高い（約0.7pt）一方、単勝回収率は変わりませんでした。";
export const NAR_VALUE_BASIS = "地方は1着適性の保存がある2026年9〜11月（2,644レース）だけの確認で、同じくらいのオッズの馬より3着内率が約0.8pt高い結果でした。期間が短いため、引き続き確認します。";

export type MarkPick = {
  number: number;
  role: "本命" | "対抗" | "穴候補";
  firstRank: number;
  // Only for 穴候補: REIN first-place probability / market-model first-place probability.
  marketRatio?: number;
  marketGap?: number;
};

export type Picks = {
  status: "ready" | "unavailable";
  reason?: string;
  main: MarkPick | null;
  rival: MarkPick | null;
  longshot: MarkPick | null;
  longshotCandidates: MarkPick[];
  longshotStatus: "selected" | "none" | "unavailable";
  longshotReason?: string;
  // Absent on older saved picks and on NAR (no market-difference model).
  valueHorses?: MarkPick[];
  valueBasis?: string;
  // "rein-market" (JRA, from 2026-12): 本命 = highest REIN×market first-place probability.
  // Absent on older saved picks and on NAR, where 本命 stays 1着適性1位.
  mainBasis?: "rein-market";
};

// 中央の本命：AIとオッズを合わせた1着確率（reinMarketFirstProbability）の1位。2026-10〜12の発走前保存796Rで、
// 1着適性1位の本命は1着24.9%・3着内56.5%（1番人気 32.9%・66.4%）、合わせた確率の1位は32.8%・65.7%。
// 本命が1番人気と違うレースでは1着適性1位の3着内が44%と低く、単勝回収率も66%だった（docs/validation/ticket-odds-base-20261223.md）。
function reinMarketMain(horses: MarkHorse[], order: MarkHorse[]): { main: MarkPick; rival: MarkPick } | null {
  if (!horses.every((horse) => typeof horse.reinMarketFirstProbability === "number" && Number.isFinite(horse.reinMarketFirstProbability) && horse.reinMarketFirstProbability > 0)) return null;
  const top = [...order].sort((a, b) => (b.reinMarketFirstProbability as number) - (a.reinMarketFirstProbability as number))[0];
  const rankOf = (horse: MarkHorse) => order.indexOf(horse) + 1;
  const second = order.find((horse) => horse.number !== top.number)!;
  return {
    main: { number: top.number, role: "本命", firstRank: rankOf(top) },
    rival: { number: second.number, role: "対抗", firstRank: rankOf(second) },
  };
}

export function selectPicks(
  horses: MarkHorse[],
  options: { roleModelReady: boolean; marketReady: boolean },
): Picks {
  const empty: Pick<Picks, "main" | "rival" | "longshot" | "longshotCandidates"> = {
    main: null,
    rival: null,
    longshot: null,
    longshotCandidates: [],
  };
  if (!options.roleModelReady) {
    return {
      status: "unavailable",
      reason: "1着適性モデルの結果を取得できないため、印の選定を保留しています",
      ...empty,
      longshotStatus: "unavailable",
    };
  }
  const order = roleOrder(horses, "first");
  if (order.length !== horses.length || order.length < 2) {
    return {
      status: "unavailable",
      reason: "1着適性が全頭そろっていないため、印の選定を保留しています",
      ...empty,
      longshotStatus: "unavailable",
    };
  }
  let main: MarkPick = { number: order[0].number, role: "本命", firstRank: 1 };
  let rival: MarkPick = { number: order[1].number, role: "対抗", firstRank: 2 };
  if (!options.marketReady) {
    return {
      status: "ready", main, rival, longshot: null, longshotCandidates: [],
      longshotStatus: "unavailable",
      longshotReason: "人気・市場評価がそろっていないため、穴候補は選定しません",
    };
  }
  const combined = reinMarketMain(horses, order);
  const mainBasis = combined ? "rein-market" as const : undefined;
  if (combined) ({ main, rival } = combined);
  const [from, to] = LONGSHOT_ROLE_RANKS;
  const valueHorses: MarkPick[] = [];
  for (let rank = VALUE_ROLE_RANKS[0]; rank <= Math.min(VALUE_ROLE_RANKS[1], order.length); rank++) {
    const horse = order[rank - 1];
    const market = horse.marketFirstProbability;
    const rein = horse.reinMarketFirstProbability;
    if (!(horse.popularity >= LONGSHOT_MIN_POPULARITY)) continue;
    if (!(typeof market === "number" && typeof rein === "number" && market > 0 && rein > 0)) continue;
    if (!(rein > market)) continue;
    valueHorses.push({
      number: horse.number,
      role: "穴候補",
      firstRank: rank,
      marketRatio: rein / market,
      marketGap: rein - market,
    });
  }
  const longshotCandidates = valueHorses.filter((pick) => pick.firstRank >= from && pick.firstRank <= to);
  const longshot = longshotCandidates[0] ?? null;
  if (longshot) {
    return {
      status: "ready", main, rival, longshot, longshotCandidates,
      longshotStatus: "selected", valueHorses, valueBasis: JRA_VALUE_BASIS, mainBasis,
    };
  }
  return {
    status: "ready", main, rival, longshot: null, longshotCandidates: [],
    longshotStatus: "none",
    longshotReason: "1着適性3〜6位に、4番人気以下かつ1着評価が市場を上回る馬がいません",
    valueHorses, valueBasis: JRA_VALUE_BASIS, mainBasis,
  };
}

// The saved prestart pick remains immutable; only the visible extra hole card is
// deduplicated. A value candidate already shown as 本命/対抗 is still visible there.
export function distinctLongshot(picks: Picks): MarkPick | null {
  const shown = new Set([picks.main?.number, picks.rival?.number]);
  return [picks.longshot, ...picks.longshotCandidates]
    .find((candidate): candidate is MarkPick => !!candidate && !shown.has(candidate.number)) ?? null;
}
