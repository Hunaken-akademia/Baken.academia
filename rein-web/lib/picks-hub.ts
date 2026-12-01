// 「これからの狙い目レース」：場選択に別々に出ていた 鉄板・固め/中穴/荒れそう・お気に入りの出走・妙味馬 を、
// 発走順の1つの一覧にまとめる。判定そのものは変えない（lib/race-finder.ts と lib/favorites.ts の結果を札にするだけ）。
import { RACE_KINDS, type FinderRow, type League, type RaceKind } from "./race-finder";
import type { FavoriteMatch } from "./favorites";

export type HubGroup = "all" | "graded" | "teppan" | RaceKind | "fav" | "value";
export type HubTag = { id: string; group: Exclude<HubGroup, "all">; text: string };
export type HubRow = {
  raceId: string; venue: string; number: number; start: string; startsAt: number | null; title: string;
  tags: HubTag[]; finder: FinderRow | null; favorites: FavoriteMatch["items"];
};

export const HUB_GROUPS: Array<{ key: HubGroup; label: string; narOnly?: boolean; jraOnly?: boolean }> = [
  { key: "all", label: "すべて" },
  { key: "graded", label: "🏆 重賞", jraOnly: true },
  { key: "teppan", label: "◎ 鉄板", narOnly: true },
  { key: "solid", label: "固め" },
  { key: "middle", label: "中穴" },
  { key: "rough", label: "荒れそう" },
  { key: "value", label: "妙味馬" },
  { key: "fav", label: "⭐ お気に入り" },
];

export const hubGroups = (league: League) => HUB_GROUPS.filter(group => (!group.narOnly || league === "nar") && (!group.jraOnly || league === "jra"));

// "HH:MM"（日本時間）とその日の日付から発走時刻を作る。一覧に無いレース（オッズ未保存）のお気に入り用。
function startOf(date: string, start: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,2}:\d{2}$/.test(start)) return null;
  const at = Date.parse(`${date}T${start.padStart(5, "0")}:00+09:00`);
  return Number.isFinite(at) ? at : null;
}

export function buildHubRows(rows: FinderRow[], matches: FavoriteMatch[], date = ""): HubRow[] {
  const map = new Map<string, HubRow>();
  for (const row of rows) {
    const tags: HubTag[] = [];
    if (row.graded) tags.push({ id: "graded", group: "graded", text: "🏆 重賞" });
    if (row.teppan) tags.push({ id: "teppan", group: "teppan", text: "◎ 鉄板" });
    if (row.kind) tags.push({ id: row.kind, group: row.kind, text: RACE_KINDS[row.kind].label });
    if ((row.value ?? 0) > 0) tags.push({ id: "value", group: "value", text: `妙味馬 ${row.value}頭` });
    map.set(row.raceId, { raceId: row.raceId, venue: row.venue, number: row.number, start: row.start, startsAt: row.startsAt, title: row.title, tags, finder: row, favorites: [] });
  }
  for (const match of matches) {
    let row = map.get(match.raceId);
    if (!row) {
      row = { raceId: match.raceId, venue: "", number: Number(match.raceId.slice(-2)), start: match.start, startsAt: startOf(date, match.start), title: match.title, tags: [], finder: null, favorites: [] };
      map.set(match.raceId, row);
    }
    row.favorites = match.items;
    row.tags.push({ id: "fav", group: "fav", text: `⭐ お気に入り ${match.items.length}頭` });
  }
  return [...map.values()].sort((a, b) => (a.startsAt ?? Infinity) - (b.startsAt ?? Infinity) || a.raceId.localeCompare(b.raceId));
}

export const hubClosed = (row: HubRow, now: number) => row.startsAt !== null && row.startsAt <= now;
export const inGroup = (row: HubRow, group: HubGroup) => group === "all" || row.tags.some(tag => tag.group === group);

// 区分ボタンの数字（これから発走のレースだけ）。
export function hubCounts(rows: HubRow[], now: number): Record<HubGroup, number> {
  const counts: Record<HubGroup, number> = { all: 0, graded: 0, teppan: 0, solid: 0, middle: 0, rough: 0, fav: 0, value: 0 };
  for (const row of rows) {
    if (hubClosed(row, now)) continue;
    counts.all++;
    for (const group of new Set(row.tags.map(tag => tag.group))) counts[group]++;
  }
  return counts;
}
