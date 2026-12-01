// 「このコースの傾向」（lib/course-guide.json）を、REIN辞典のコース別成績（data/dictionary）から作り直す。
//   node scripts/build-course-guide.mjs
// 載せるのは 枠ごとの3着内率 と 1番人気の成績 だけ（期間を分けた確認で、次の期間にも残った項目。docs/validation/course-guide-20261201.md）。
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
const dir = new URL("../data/dictionary/", import.meta.url);
const cache = new Map();
const load = name => { if (!cache.has(name)) cache.set(name, JSON.parse(gunzipSync(Buffer.from(readFileSync(new URL(`${name}.json.gz.b64`, dir), "utf8").trim(), "base64")).toString("utf8"))); return cache.get(name); };
const MIN_STARTS = 1000;
const out = { version: "course-guide-20261201", leagues: {} };
for (const league of ["jra", "nar"]) {
  const index = load(`${league}-index`), courses = {}, base = [0, 0, 0];
  for (const entry of index.entries.course) {
    const key = `course:${entry.id}`, profile = load(`${league}-${createHash("sha256").update(key).digest("hex").slice(0, 1)}`)[key];
    const fav = profile?.groups?.popularity?.["1番人気"], gate = profile?.groups?.gate;
    if (!fav || !gate) continue;
    base[0] += fav[0]; base[1] += fav[1]; base[2] += fav[3];
    if (entry.counts[0] < MIN_STARTS || entry.id.startsWith("帯広")) continue;
    // [出走数, 3着内] を1〜8枠の順に。1番人気は [出走数, 1着, 3着内]。
    courses[entry.id] = { gate: [1, 2, 3, 4, 5, 6, 7, 8].map(n => [gate[n]?.[0] ?? 0, gate[n]?.[3] ?? 0]), fav: [fav[0], fav[1], fav[3]] };
  }
  out.leagues[league] = { from: index.meta.dateFrom, to: index.meta.dateTo, base, courses };
  console.log(league, Object.keys(courses).length, "courses", (100 * base[1] / base[0]).toFixed(1), (100 * base[2] / base[0]).toFixed(1));
}
writeFileSync(new URL("../lib/course-guide.json", import.meta.url), JSON.stringify(out) + "\n");
