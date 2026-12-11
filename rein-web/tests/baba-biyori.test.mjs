import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VENUES, collect, currentPop, forecastAt, isStale, mergeSnapshot, parseCushion, parseKaisai, parseMoist, parseRaceIndex, parseRaceList, parseWeather, weatherUrl } from "../lib/baba-biyori.mjs";

const fixture = name => readFileSync(new URL(`./fixtures/baba-biyori/${name}`, import.meta.url), "utf8");
const hours = Array.from({ length: 72 }, (_, i) => `2026-12-${String(11 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00`);
const weatherJson = () => VENUES.map((_, v) => ({
  current: { time: "2026-12-11T10:00", temperature_2m: 5 + v, apparent_temperature: 3 + v, relative_humidity_2m: 60, precipitation: 0, weather_code: 3, wind_speed_10m: 2.5, wind_direction_10m: 90, pressure_msl: 1012, is_day: 1 },
  hourly: { time: hours, temperature_2m: hours.map(() => 6), precipitation_probability: hours.map((_, i) => (i + v * 7) % 100), weather_code: hours.map(() => 61), is_day: hours.map(() => 1) },
  daily: { time: ["2026-12-11", "2026-12-12", "2026-12-13"], weather_code: [3, 61, 0], temperature_2m_max: [10, 11, 12], temperature_2m_min: [1, 2, 3], precipitation_probability_max: [90, 80, 10] },
}));
test("weather is one call for all ten venues", () => {
  const url = new URL(weatherUrl());
  assert.equal(url.searchParams.get("latitude").split(",").length, 10);
  assert.equal(url.searchParams.get("longitude").split(",").length, 10);
  assert.equal(url.searchParams.get("timezone"), "Asia/Tokyo");
});

test("parses weather for all ten venues and reads the current-hour rain chance, not the daily max", () => {
  const venues = parseWeather(weatherJson());
  assert.equal(Object.keys(venues).length, 10);
  const now = Date.parse("2026-12-11T10:20:00+09:00");
  assert.equal(currentPop(venues["01"], now), 10);
  assert.equal(currentPop(venues["02"], now), 17);
  assert.notEqual(currentPop(venues["01"], now), venues["01"].daily.popMax[0]);
  assert.deepEqual(forecastAt(venues["01"], "2026-12-12", "09:55"), { code: 61, temp: 6, pop: 33, isDay: true });
  assert.equal(forecastAt(venues["01"], "2026-12-20", "09:55"), null);
  assert.throws(() => parseWeather(weatherJson().slice(0, 9)));
});

test("parses the JRA pages", () => {
  const meetings = parseKaisai(fixture("kaisai.json"));
  assert.deepEqual(meetings.map(m => [m.code, m.name, m.date, m.turf, m.dirt, m.weather]), [["06", "中山", "2026-12-12", "稍重", "重", "曇"], ["09", "阪神", "2026-12-12", "良", "稍重", "曇"], ["07", "中京", "2026-12-12", "稍重", "重", "曇"]]);
  assert.deepEqual(parseCushion(fixture("cushion.html"))["中山"], { value: 8.9, time: "12月11日（金曜）10時30分" });
  assert.deepEqual(parseMoist(fixture("moist.html"))["阪神"], { time: "12月11日（金曜）10時00分", turf: { goal: 15.6, c4: 16.7 }, dirt: { goal: 9.5, c4: 8.6 } });
  const index = parseRaceIndex(fixture("race-index.html"));
  assert.equal(index.length, 6);
  assert.deepEqual(index[0], { cname: "pw01drl00062026050320261212/5C", code: "06", kai: "5", day: "3", date: "2026-12-12" });
  const races = parseRaceList(fixture("race-list.html"));
  assert.deepEqual(races.map(r => r.no), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(races[0], { no: 1, time: "09:55", name: "2歳未勝利牝［指定］", surface: "ダート", distance: 1200 });
  assert.equal(races[10].name.startsWith("常総ステークス"), true);
});

const meeting = extra => ({ code: "06", name: "中山", kai: "5", day: "3", date: "2026-12-12", weekday: "土曜", weather: "曇", turf: "稍重", dirt: "重", cancel: null, cushion: { value: 8.9, time: "t" }, moist: { time: "t", turf: { goal: 1, c4: 2 }, dirt: { goal: 3, c4: 4 } }, races: [{ no: 1, time: "09:55", name: "A", surface: "芝", distance: 1600 }], ...extra });
const good = { weather: { ok: true, value: { "06": { tag: "w1" } } }, baba: { ok: true, value: { meetings: [meeting()], missing: [] } } };

test("a failed fetch never overwrites the last good data", () => {
  const first = mergeSnapshot(null, good, "2026-12-12T00:00:00.000Z");
  assert.equal(first.babaError, null);
  // JRA が 403、天気だけ取れた：馬場は前回分を残し、天気だけ更新する。
  const second = mergeSnapshot(first, { weather: { ok: true, value: { "06": { tag: "w2" } } }, baba: { ok: false, error: "HTTP 403" } }, "2026-12-12T00:25:00.000Z");
  assert.deepEqual(second.baba, first.baba);
  assert.equal(second.baba.fetchedAt, "2026-12-12T00:00:00.000Z");
  assert.equal(second.babaError.message, "HTTP 403");
  assert.equal(second.weather.venues["06"].tag, "w2");
  assert.equal(second.weatherError, null);
  // 両方失敗：どちらも前回分のまま。
  const third = mergeSnapshot(second, { weather: { ok: false, error: "HTTP 429" }, baba: { ok: false, error: "HTTP 403" } }, "2026-12-12T00:50:00.000Z");
  assert.deepEqual(third.baba, first.baba);
  assert.deepEqual(third.weather, second.weather);
  assert.ok(third.weatherError && third.babaError);
});

test("past meetings are kept until the next good fetch (no date limit)", () => {
  const first = mergeSnapshot(null, good, "2026-12-12T00:00:00.000Z");
  const weekLater = mergeSnapshot(first, { weather: { ok: false, error: "x" }, baba: { ok: false, error: "HTTP 403" } }, "2026-12-19T00:00:00.000Z");
  assert.equal(weekLater.baba.meetings[0].date, "2026-12-12");
  const recovered = mergeSnapshot(weekLater, { weather: good.weather, baba: { ok: true, value: { meetings: [meeting({ date: "2026-12-19", turf: "良" })], missing: [] } } }, "2026-12-19T00:25:00.000Z");
  assert.equal(recovered.baba.meetings[0].date, "2026-12-19");
  assert.equal(recovered.babaError, null);
});

test("a part that failed is carried over for the same meeting; nothing is guessed", () => {
  const first = mergeSnapshot(null, good, "2026-12-12T00:00:00.000Z");
  const partial = mergeSnapshot(first, { weather: good.weather, baba: { ok: true, value: { meetings: [meeting({ turf: "良", cushion: null, races: null })], missing: ["クッション値", "レース一覧"] } } }, "2026-12-12T00:25:00.000Z");
  assert.equal(partial.baba.meetings[0].turf, "良");
  assert.equal(partial.baba.meetings[0].cushion.value, 8.9);
  assert.equal(partial.baba.meetings[0].races.length, 1);
  assert.deepEqual(partial.baba.carried, ["クッション値", "レース一覧"]);
  // 別の日の開催には引き継がない。掲載なし（false）も埋めない。
  const other = mergeSnapshot(first, { weather: good.weather, baba: { ok: true, value: { meetings: [meeting({ date: "2026-12-13", cushion: null, moist: false, races: null })], missing: ["クッション値", "レース一覧"] } } }, "2026-12-12T09:00:00.000Z");
  assert.equal(other.baba.meetings[0].cushion, null);
  assert.equal(other.baba.meetings[0].moist, null);
  assert.equal(other.baba.meetings[0].races, null);
  assert.deepEqual(other.baba.missing, ["クッション値", "レース一覧"]);
});

test("collect reports a blocked JRA as a failure and still returns weather", async () => {
  const fetcher = async url => (String(url).includes("open-meteo") ? { ok: true, status: 200, text: async () => JSON.stringify(weatherJson()) } : { ok: false, status: 403 });
  const outcome = await collect({ fetcher });
  assert.equal(outcome.weather.ok, true);
  assert.deepEqual(outcome.baba, { ok: false, error: "HTTP 403" });
});

test("stale after 25 minutes", () => {
  const at = "2026-12-12T00:00:00.000Z";
  assert.equal(isStale({ attemptedAt: at }, Date.parse(at) + 24 * 60_000), false);
  assert.equal(isStale({ attemptedAt: at }, Date.parse(at) + 25 * 60_000), true);
  assert.equal(isStale(null), true);
});
