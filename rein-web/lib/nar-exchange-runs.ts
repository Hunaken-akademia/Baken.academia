// 中央のレースの近走に「地方の走り」（交流重賞など）を足す（2026-12-06 オーナー依頼）。
// 中央の過去走（Yahoo の出馬表と JRA の履歴）には地方のレースが入っていないため、チャンピオンズC2026では
// ミッキーファイトの近5走が2023〜2025年の中央戦だけになっていた。地方の走りは REIN が保存している地方の
// 確定結果（Supabase の rein_nar_runs）から馬名で引く。
// ・近走成績（recent.runs）：日付順に混ぜて新しい5走。
// ・通過順（脚質・展開）：Yahoo の通過順を JRA 履歴の4角で日付に結び付けられたときだけ、地方の通過順と混ぜる。
//   結び付けられないとき（履歴が追いついていない等）は今までどおり Yahoo の通過順だけを使う。
import type { RecentRun, RecentRuns } from "./history";

export type NarRun = {
  horse_name: string; race_id: string; race_date: string; title: string; course: string;
  field_size: number | null; finish: number | null; popularity: number | null; corners: string | null; jockey: string | null;
};

const SEQUENCE = /^\d{1,2}(?:-\d{1,2}){0,3}$/;
const parse = (value: string) => SEQUENCE.test(value) ? value.split("-").map(Number) : [];
const pad = (value: string) => value.split("-").map((n) => n.padStart(2, "0")).join("-");

// 「船橋 11R 第７３回 日本テレビ盃（指定交流）JpnII３上オープン」→ 名前「日本テレビ盃」・格「JpnII」。
export function narRaceName(title: string) {
  const text = title.normalize("NFKC").replace(/\s+/g, " ").trim()
    .replace(/^\S+ \d{1,2}R /, "").replace(/^第\d+回\s*/, "");
  const cut = text.search(/[(（【\[]|Jpn\s*I{1,3}|G\s*I{1,3}(?![a-zA-Z])|\d歳|\d上|オープン/);
  return (cut > 0 ? text.slice(0, cut) : text).trim() || text.slice(0, 20);
}
export function narRaceGrade(title: string) {
  const text = title.normalize("NFKC").replace(/\s+/g, "");
  const jpn = text.match(/Jpn(III|II|I)(?![a-zA-Z])/)?.[1];
  if (jpn) return `Jpn${jpn}`;
  const g = text.match(/(?<![a-zA-Z])G(III|II|I)(?![a-zA-Z])/)?.[1];
  return g ? ({ I: "G1", II: "G2", III: "G3" } as const)[g as "I" | "II" | "III"] : "";
}
// 近走成績の格を「G1相当」などの比較に使うときの読み替え。
export const gradeLevel = (grade: string) => ({ G1: 1, JpnI: 1, G2: 2, JpnII: 2, G3: 3, JpnIII: 3 } as Record<string, number>)[grade] ?? null;

export function narRecentRun(run: NarRun): RecentRun {
  const corners = run.corners && SEQUENCE.test(run.corners) ? parse(run.corners) : [];
  return [run.race_date, narRaceName(run.title), narRaceGrade(run.title), run.finish ?? null, null, corners.length ? corners[corners.length - 1] : null, run.jockey ? `name:${run.jockey}` : ""];
}

// 近走成績：中央（JRA 履歴）と地方を日付で混ぜて新しい順に5走。GI勝ち数は JRA の数のまま。
export function mergeRecentRuns(recent: RecentRuns | undefined, nar: NarRun[], before: string): RecentRuns | undefined {
  const local = nar.filter((r) => r.race_date < before).map(narRecentRun);
  if (!local.length) return recent;
  const runs = [...(recent?.runs ?? []), ...local].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 5);
  return { g1: recent?.g1 ?? 0, runs };
}

// 通過順：Yahoo の通過順（中央の走りだけ、新しい順）を JRA 履歴の近走と4角で照合して日付を付け、
// 地方の通過順と混ぜて新しい順に5走。照合できなければ null（呼び出し側は Yahoo の通過順をそのまま使う）。
export function mergePositions(yahoo: string[], jraRuns: RecentRun[], nar: NarRun[], before: string): string[] | null {
  const local = nar.filter((r) => r.race_date < before && r.corners && SEQUENCE.test(r.corners));
  if (!local.length) return null;
  const dated: Array<[string, string]> = [];
  for (const [index, value] of yahoo.entries()) {
    const run = jraRuns[index], seq = parse(value);
    if (!run || !seq.length) return null;
    if (run[5] !== null && run[5] !== seq[seq.length - 1]) return null;
    dated.push([run[0], value]);
  }
  // 照合に使える4角が1つも無いときは結び付けを信用しない。
  if (yahoo.length && !jraRuns.slice(0, yahoo.length).some((run, i) => run[5] !== null && run[5] === parse(yahoo[i]).at(-1))) return null;
  // Yahoo が5走ぶん出していれば、それより古い中央の走りは分からないので、混ぜた結果もその範囲で切る。
  const oldest = yahoo.length >= 5 ? dated[dated.length - 1]?.[0] : undefined;
  const merged = [...dated, ...local.map((r) => [r.race_date, pad(r.corners!)] as [string, string])]
    .filter(([date]) => !oldest || date >= oldest)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 5);
  return merged.map(([, value]) => value);
}

export function groupNarRuns(runs: NarRun[]) {
  const byName = new Map<string, NarRun[]>();
  for (const run of runs) {
    if (!run?.horse_name || typeof run.race_date !== "string") continue;
    byName.set(run.horse_name, [...(byName.get(run.horse_name) ?? []), run]);
  }
  for (const list of byName.values()) list.sort((a, b) => b.race_date.localeCompare(a.race_date));
  return byName;
}
