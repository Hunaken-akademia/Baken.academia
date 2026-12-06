// 海外馬の戦績（netkeiba の競走成績ページ）。Yahoo の出馬表は日本の走りしか載せないため、
// 外国調教馬だけこのページから近走を補う。海外の走りは通過順・上がりが無いので、脚質には使わない。

export type OverseasRun = {
  date: string; // YYYY-MM-DD
  venue: string;
  raceName: string;
  grade: string; // "G1" | "G2" | "G3" | ""
  fieldSize: number | null;
  finish: number | null;
  result: string; // 着順欄の文字（「中止」「除外」なども残す）
  jockey: string;
  weightCarried: number | null;
  surface: string; // 芝 / ダート / 障害
  distanceM: number | null;
  going: string;
  time: string;
  abroad: boolean;
};
export type OverseasRecord = { source: "netkeiba"; fetchedAt: string | null; runs: OverseasRun[] };

// JRA の馬IDは「生年4桁 + 1 + 種別」。外国調教馬は 19 になる（例 2021190002）。
export const isForeignTrainedId = (horseId: string) => /^\d{4}19\d{4}$/.test(horseId);

export const overseasUrl = (horseId: string) => `https://db.netkeiba.com/horse/result/${horseId}/`;

const text = (html: string) => html.replace(/<br\s*\/?>/gi, "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const num = (value: string) => { const n = Number(value); return value !== "" && Number.isFinite(n) ? n : null; };
const GRADES: Record<string, string> = { GI: "G1", GII: "G2", GIII: "G3", G1: "G1", G2: "G2", G3: "G3" };

export function parseOverseasRuns(html: string, raceDate: string, limit = 5): OverseasRun[] {
  const table = html.match(/<table[^>]*class="[^"]*db_h_race_results[^"]*"[^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!table) return [];
  const rows = [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  const header = [...(rows.find(r => /<th/i.test(r)) ?? "").matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map(m => text(m[1]).replace(/\s/g, ""));
  const col = (name: string) => header.indexOf(name);
  const at = { date: col("日付"), venue: col("開催"), race: col("レース名"), field: col("頭数"), finish: col("着順"), jockey: col("騎手"), carried: col("斤量"), distance: col("距離"), going: col("馬場"), time: col("タイム") };
  if (Object.values(at).some(i => i < 0)) return [];
  const runs: OverseasRun[] = [];
  for (const row of rows) {
    const raw = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (raw.length < header.length - 2) continue;
    const cells = raw.map(text);
    const date = cells[at.date].match(/^(20\d{2})\/(\d{2})\/(\d{2})$/);
    if (!date) continue;
    const iso = `${date[1]}-${date[2]}-${date[3]}`;
    if (!(iso < raceDate)) continue;
    const name = cells[at.race];
    const grade = name.match(/\((G(?:I{1,3}|[123]))\)\s*$/)?.[1] ?? "";
    const raceId = raw[at.race].match(/\/race\/([0-9A-Za-z]+)\//)?.[1] ?? "";
    const course = cells[at.distance].match(/^(芝|ダ|障)\D*(\d{3,4})/);
    const finish = num(cells[at.finish]);
    runs.push({
      date: iso,
      venue: cells[at.venue].replace(/^\d+|\d+$/g, ""),
      raceName: name.replace(/\((?:G(?:I{1,3}|[123])|L|OP|Jpn[I123]+)\)\s*$/, "").trim(),
      grade: GRADES[grade] ?? "",
      fieldSize: num(cells[at.field]),
      finish: finish !== null && finish >= 1 ? finish : null,
      result: cells[at.finish],
      jockey: cells[at.jockey],
      weightCarried: num(cells[at.carried]),
      surface: course ? ({ 芝: "芝", ダ: "ダート", 障: "障害" } as Record<string, string>)[course[1]] : "",
      distanceM: course ? Number(course[2]) : null,
      going: ({ 稍: "稍重", 不: "不良" } as Record<string, string>)[cells[at.going]] ?? cells[at.going],
      time: cells[at.time],
      abroad: /[A-Za-z]/.test(raceId),
    });
    if (runs.length >= limit) break;
  }
  return runs;
}
