// 「AIの％」（2026-12-04 オーナー依頼）。画面の中で、過去データと照らして実際に当たっていた％だけを出す。
// 新しい予想ロジックではない。1着％は単勝オッズを全頭で100％になるよう直したもの、3着内％は
// 「1着％の帯 × 頭数」ごとの過去の3着内率（TOP3_TABLE）を当てはめたもの。
// 検証：保存済みレース 2025-10〜2026-12（中央 約4,000R・地方 約18,000R、地方のオッズは 2026-02〜）。
// 2026-07 までで表を作り 2026-08 以降に当てると、表示％と実際の差はほぼ3pt以内（中央の3着内は最大6pt）。
// 展開6種類の発生％と「ちょうど2着・3着になる％」は検証で使えなかったので出さない。docs/validation/ai-percent-20261204.md。
export type PercentLeague = "jra" | "nar";
export type PercentHorse = { number: number; name: string; odds: number | null; style?: string; earlyPosition?: number | null; firstSuitability?: number; firstProbability?: number };

type Curve = Array<[number, number]>;
// [その帯の平均1着％, 3着内率]。s＝8頭以下、m＝9〜12頭、l＝13頭以上。
const TOP3_TABLE: Record<PercentLeague, Record<"s" | "m" | "l", Curve>> = {
  jra: {
    s: [[0.0108, 0.08], [0.0336, 0.24], [0.0724, 0.35], [0.1241, 0.478], [0.1745, 0.558], [0.2458, 0.672], [0.348, 0.721]],
    m: [[0.0097, 0.053], [0.0333, 0.166], [0.0726, 0.302], [0.1227, 0.43], [0.1718, 0.507], [0.2439, 0.577], [0.3478, 0.749], [0.4516, 0.839], [0.5566, 0.839]],
    l: [[0.0085, 0.04], [0.0332, 0.148], [0.0717, 0.266], [0.1227, 0.36], [0.1729, 0.481], [0.2424, 0.579], [0.3426, 0.68], [0.4446, 0.774], [0.5581, 0.874]],
  },
  nar: {
    s: [[0.0106, 0.095], [0.0333, 0.249], [0.0725, 0.387], [0.1233, 0.504], [0.1735, 0.584], [0.2434, 0.694], [0.347, 0.754], [0.4518, 0.826], [0.5678, 0.887], [0.7151, 0.966]],
    m: [[0.0093, 0.061], [0.0329, 0.199], [0.0717, 0.326], [0.123, 0.453], [0.1737, 0.507], [0.2436, 0.619], [0.3468, 0.72], [0.4518, 0.778], [0.571, 0.863], [0.7121, 0.946]],
    l: [[0.0085, 0.05], [0.0329, 0.173], [0.0714, 0.283], [0.1234, 0.402], [0.1741, 0.473], [0.243, 0.544], [0.3444, 0.745], [0.4505, 0.831], [0.5675, 0.857]],
  },
};
// 近走の序盤位置がレース内で何番目に前か → 最初のコーナーを先頭／3番手以内で回った割合（%）。4番目以降はまとめて。
const LEAD_TABLE: Record<PercentLeague, Array<{ lead: number; front: number }>> = {
  nar: [{ lead: 46, front: 76 }, { lead: 27, front: 62 }, { lead: 19, front: 51 }, { lead: 6, front: 20 }],
  jra: [{ lead: 33, front: 68 }, { lead: 18, front: 56 }, { lead: 12, front: 46 }, { lead: 4, front: 18 }],
};
// 発走前に保存した予想（2026-09-28〜12-04、地方 3,054R・中央 580R）での、1着適性の順位ごとの実績（%）。
export const ROLE_RANK_STATS: Record<PercentLeague, { races: number; ranks: Array<{ win: number; top3: number }>; favorite: { win: number; top3: number } }> = {
  nar: { races: 3054, ranks: [{ win: 34, top3: 65 }, { win: 18, top3: 50 }, { win: 14, top3: 42 }], favorite: { win: 43, top3: 74 } },
  jra: { races: 580, ranks: [{ win: 25, top3: 58 }, { win: 18, top3: 46 }, { win: 12, top3: 38 }], favorite: { win: 34, top3: 68 } },
};
// 中央：1番人気の1着％の帯ごとの「3連複が1万円以上」になった割合（%）。9〜12頭と13頭以上。8頭以下と地方は未検証。
const BIG_TRIO: Record<"m" | "l", Array<[number, number]>> = {
  l: [[0.2, 57], [0.3, 42], [0.4, 34], [0.5, 28], [1, 20]],
  m: [[0.3, 24], [0.4, 13], [1, 13]],
};

function interpolate(curve: Curve, p: number) {
  if (p <= curve[0][0]) return curve[0][1] * (p / curve[0][0]);
  for (let i = 1; i < curve.length; i += 1) {
    const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
    if (p <= x1) return y0 + (y1 - y0) * ((p - x0) / (x1 - x0));
  }
  const [x, y] = curve[curve.length - 1];
  return y + (0.99 - y) * ((p - x) / (1 - x));
}
const sizeKey = (n: number) => (n <= 8 ? "s" : n <= 12 ? "m" : "l");

export type HorsePercent = { number: number; name: string; win: number; top3: number };
// 全頭に単勝オッズがそろっているときだけ返す（1頭でも欠けると100％に直せない）。5頭未満も対象外。
export function marketPercents(horses: PercentHorse[], league: PercentLeague): HorsePercent[] | null {
  if (horses.length < 5 || horses.some((h) => typeof h.odds !== "number" || !Number.isFinite(h.odds) || h.odds < 1)) return null;
  const total = horses.reduce((sum, h) => sum + 1 / h.odds!, 0);
  const curve = TOP3_TABLE[league][sizeKey(horses.length)];
  return horses.map((h) => {
    const win = 1 / h.odds! / total;
    return { number: h.number, name: h.name, win, top3: Math.min(0.99, Math.max(win, interpolate(curve, win))) };
  });
}

export type LeadPercent = { number: number; lead: number; front: number };
// 近走の通過順がある馬を序盤位置の前から並べ、順番ごとの過去の割合を当てる。同じ位置なら馬番順。
export function leadPercents(horses: Array<{ number: number; earlyPosition?: number | null }>, league: PercentLeague): LeadPercent[] {
  const table = LEAD_TABLE[league];
  return horses
    .filter((h) => typeof h.earlyPosition === "number" && Number.isFinite(h.earlyPosition))
    .sort((a, b) => a.earlyPosition! - b.earlyPosition! || a.number - b.number)
    .map((h, i) => ({ number: h.number, ...table[Math.min(i, table.length - 1)] }));
}

export type RacePercent = { favorite: HorsePercent; bigTrio: number | null };
export function racePercents(horses: PercentHorse[], league: PercentLeague): RacePercent | null {
  const rows = marketPercents(horses, league);
  if (!rows) return null;
  const favorite = rows.reduce((best, row) => (row.win > best.win ? row : best));
  const key = sizeKey(horses.length);
  const bigTrio = league === "jra" && key !== "s" ? BIG_TRIO[key].find(([limit]) => favorite.win < limit)?.[1] ?? null : null;
  return { favorite, bigTrio };
}

export const percentText = (value: number) => (value < 0.01 ? "1%未満" : `${Math.round(value * 100)}%`);
