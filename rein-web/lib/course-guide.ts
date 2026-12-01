// 「このコースの傾向」：競馬場×芝ダート×距離ごとの、枠の有利不利と1番人気の成績（REIN辞典と同じ集計、2019年〜）。
// 予想や買い目には使わない、過去の事実の表示。数字は scripts/build-course-guide.mjs で作る。
// 載せる項目の選び方と確認結果は docs/validation/course-guide-20261201.md。
import data from "./course-guide.json";
import { jockeyContext } from "./jockey-reference";

type Course = { gate: Array<[number, number]>; fav: [number, number, number] };
type LeagueData = { from: string; to: string; base: [number, number, number]; courses: Record<string, Course> };
const LEAGUES = (data as unknown as { leagues: Record<"jra" | "nar", LeagueData> }).leagues;

// 内枠（1〜3枠）と外枠（6〜8枠）の3着内率の差が、この幅以上なら「有利」と書く。
// 少頭数のレースには外の枠がいないので、枠に有利不利が無くても内枠が少し高く出る（中央で最大約1pt、地方で約1〜2pt）。
// その分、内枠の基準だけ厳しくしてある。
export const OUTER_EDGE = 3;
export const INNER_EDGE: Record<"jra" | "nar", number> = { jra: 4, nar: 5 };
const MIN_SIDE = 300;
const rate = (hits: number, starts: number) => starts ? Math.round(1000 * hits / starts) / 10 : null;

export type CourseGuide = {
  id: string; name: string; period: string; starts: number;
  gates: Array<{ gate: number; starts: number; top3: number | null }>;
  inner: number | null; outer: number | null; diff: number | null;
  bias: "inner" | "outer" | "flat" | null; headline: string;
  fav: { starts: number; win: number | null; top3: number | null; baseWin: number | null; baseTop3: number | null };
};

export function courseGuideFor(league: "jra" | "nar", title: string, course: string): CourseGuide | null {
  const set = LEAGUES[league], context = jockeyContext(title, course), id = context.venueDistance, row = id ? set?.courses[id] : undefined;
  if (!set || !row) return null;
  const side = (from: number, to: number) => row.gate.slice(from, to).reduce<[number, number]>((s, g) => [s[0] + g[0], s[1] + g[1]], [0, 0]);
  const [inN, inT] = side(0, 3), [outN, outT] = side(5, 8);
  const inner = inN >= MIN_SIDE ? rate(inT, inN) : null, outer = outN >= MIN_SIDE ? rate(outT, outN) : null;
  const diff = inner !== null && outer !== null ? Math.round((inner - outer) * 10) / 10 : null;
  const bias = diff === null ? null : diff >= INNER_EDGE[league] ? "inner" : diff <= -OUTER_EDGE ? "outer" : "flat";
  const name = `${context.venue} ${context.surface}${context.distance}m`;
  const headline = bias === "inner" ? `内枠（1〜3枠）が有利：3着内率が外枠より${diff}pt高い`
    : bias === "outer" ? `外枠（6〜8枠）が有利：3着内率が内枠より${Math.abs(diff as number)}pt高い`
    : bias === "flat" ? "枠による差は小さいコース" : "枠ごとの成績は走数が少なく参考程度";
  return {
    id, name, period: `${set.from.slice(0, 4)}年〜${set.to.slice(0, 7).replace("-", "年")}月`, starts: row.gate.reduce((s, g) => s + g[0], 0),
    gates: row.gate.map(([starts, top3], i) => ({ gate: i + 1, starts, top3: starts >= 50 ? rate(top3, starts) : null })),
    inner, outer, diff, bias, headline,
    fav: { starts: row.fav[0], win: rate(row.fav[1], row.fav[0]), top3: rate(row.fav[2], row.fav[0]), baseWin: rate(set.base[1], set.base[0]), baseTop3: rate(set.base[2], set.base[0]) },
  };
}
