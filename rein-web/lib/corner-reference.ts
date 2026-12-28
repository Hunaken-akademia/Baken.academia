import model from "./corner-reference-model.json";

// One Yahoo past-run cell (中央): its passing order plus that race's field size and distance.
export type PastRunFact = { passing: string; field?: number; distance?: number };
export type MapHorse = {
  number: number; name: string; gate?: number; style: string;
  earlyPosition?: number | null; mapPositions?: string[]; recentPositions?: string[];
  pastRuns?: PastRunFact[];
  firstSuitability?: number;
};
export type CornerEstimate = { position: number; samples: number; low: number; high: number };

// Read only the provider's passing-position cells, never dates or unrelated HTML.
export function extractMapPositions(html: string): string[] {
  return [...html.matchAll(/<p\b[^>]*class=["'][^"']*\bhr-denma__passing\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => m[1].replace(/<[^>]*>/g, "").trim())
    .filter((s) => parseSequence(s).length > 0).slice(0, 5);
}

export function parseSequence(value: string): number[] {
  if (!/^\d{1,2}(?:-\d{1,2}){1,3}$/.test(value)) return [];
  const values = value.split("-").map(Number);
  return values.every((n) => n >= 1 && n <= 18) ? values : [];
}

export function stagePosition(values: number[], stage: number): number | null {
  if (stage === 0) return values[0] ?? null;
  const index = stage - (5 - values.length);
  return values.length >= 2 && values.length <= 4 && index >= 0 && index < values.length ? values[index] : null;
}

export function horseSequences(horse: MapHorse): number[][] {
  return (horse.mapPositions ?? horse.recentPositions ?? []).map(parseSequence).filter((v) => v.length).slice(0, 5);
}

// Features of one horse for one stage (0 = first passing point, 1-4 = the last four
// corners). Same definitions as scripts/train_corner_reference.py; positions are divided
// by today's field size. 中央 adds two features from the past-run cells (extended): each
// run's position divided by that run's own field size, and the distance change since the
// last run in km (unknown field -> today's field, unknown distance -> 0, as in training).
// Returns null without a usable passing history.
export function cornerFeatures(
  history: number[][], stage: number, field: number, gate: number,
  extended?: { fields: Array<number | undefined>; lastDistance?: number; distance: number },
): number[] | null {
  const runs = history.slice(0, 5);
  const values = runs.flatMap((seq, i) => {
    const v = stagePosition(seq, stage);
    return v === null ? [] : [{ v, w: 5 - i, f: extended?.fields[i] || field }];
  });
  if (!values.length) return null;
  const weights = values.reduce((s, v) => s + v.w, 0);
  const weighted = values.reduce((s, v) => s + v.v * v.w, 0) / weights;
  const mean = values.reduce((s, v) => s + v.v, 0) / values.length;
  const spread = Math.sqrt(values.reduce((s, v) => s + (v.v - mean) ** 2, 0) / values.length);
  const early = runs.reduce((s, v) => s + v[0], 0) / runs.length;
  const late = runs.reduce((s, v) => s + v[v.length - 1], 0) / runs.length;
  const base = [values[0].v / field, weighted / field, spread / field, runs.length / 5, early / field, late / field, gate / 8, field / 18];
  if (!extended) return base;
  const relative = values.reduce((s, v) => s + (v.v / v.f) * v.w, 0) / weights;
  const change = extended.lastDistance && extended.distance ? (extended.distance - extended.lastDistance) / 1000 : 0;
  return [...base, relative, change];
}

// Field sizes and the last distance for the runs horseSequences() returns, when the
// past-run cells line up with them (they do not for merged 地方 runs).
export function pastRunContext(horse: MapHorse) {
  const sequences = (horse.mapPositions ?? horse.recentPositions ?? []).filter((s) => parseSequence(s).length).slice(0, 5);
  const facts = (horse.pastRuns ?? []).filter((r) => parseSequence(r.passing).length).slice(0, 5);
  if (!facts.length || facts.length !== sequences.length || facts.some((r, i) => r.passing !== sequences[i])) return { fields: [], lastDistance: undefined };
  return { fields: facts.map((r) => r.field), lastDistance: facts[0]?.distance };
}

type Fitted = { intercept: number; coef: number[]; checkError: number };
type StageModel = { base: Fitted; market?: Fitted };
const LEAGUES = model.leagues as Record<"jra" | "nar", Record<string, StageModel>>;

// Whether every runner has a usable popularity, so the market variant can be used for the
// whole race (mixing variants inside one race would distort the order).
export function marketReady(horses: Array<{ popularity?: number | null }>) {
  return horses.length > 1 && horses.every((h) => typeof h.popularity === "number" && Number.isFinite(h.popularity) && h.popularity >= 1);
}

export function predictCorner(
  horse: MapHorse & { popularity?: number | null },
  stage: number,
  field: number,
  course: string,
  options: { league?: "jra" | "nar"; market?: boolean } = {},
): CornerEstimate | null {
  const stageModel = LEAGUES[options.league ?? "jra"]?.[String(stage)];
  if (!stageModel || field < 2 || field > 18 || /障害|直線|ばんえい/.test(course) || !horse.gate || horse.gate < 1 || horse.gate > 8) return null;
  const league = options.league ?? "jra";
  const distance = Number(course.match(/(\d{3,4})m/)?.[1] ?? 0);
  const f = cornerFeatures(horseSequences(horse), stage, field, horse.gate,
    league === "jra" ? { ...pastRunContext(horse), distance } : undefined);
  if (!f) return null;
  const useMarket = !!options.market && !!stageModel.market && typeof horse.popularity === "number" && horse.popularity >= 1;
  const fitted = useMarket ? stageModel.market! : stageModel.base;
  const x = useMarket ? [...f, Math.log(horse.popularity!)] : f;
  const position = Math.max(1, Math.min(field, field * (fitted.intercept + x.reduce((s, v, i) => s + v * fitted.coef[i], 0))));
  const error = fitted.checkError;
  return { position, samples: horseSequences(horse).length, low: Math.max(1, Math.floor(position - error)), high: Math.min(field, Math.ceil(position + error)) };
}

export function courseStages(title: string, course: string): number[] | null {
  const venue = title.match(/札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉/)?.[0];
  const surface = course.match(/^(芝|ダート)/)?.[1];
  const distance = course.match(/(\d{3,4})m/)?.[1];
  const layout = course.includes("直線") ? "直線" : course.includes("外") ? "外" : course.includes("内") ? "内" : "標準";
  if (!venue || !surface || !distance) return null;
  const key = `${venue}|${surface}|${distance}|${layout}`;
  return (model.courses as Record<string, number[]>)[key] ?? null;
}

// Slots show front-to-back order. Lateral slots only separate dots for readability.
export function mapSlot(index: number, count: number, curved: boolean) {
  const columns = Math.max(1, Math.ceil(count/3));
  const column = Math.floor(index/3), row = index%3;
  if (!curved) return { x: 34 + (columns > 1 ? column/(columns-1)*332 : 0), y: 104 + row*68 };
  const angle = (82 - (columns > 1 ? column/(columns-1)*74 : 0))*Math.PI/180;
  const radius = 170 + row*56;
  return { x: 18 + radius*Math.cos(angle), y: 18 + radius*Math.sin(angle) };
}

export const CORNER_MODEL_VERSION = model.version;
export const CORNER_AUDIT_MAE = model.audit.jra["4"].mae;
