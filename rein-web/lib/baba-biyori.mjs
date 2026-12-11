// 馬場日和：JRA全10場の天気（Open-Meteo）と開催場の馬場情報（JRA公式）を集める。
// 取得に失敗した部分は前回の保存分を残す（失敗した結果で上書きしない）。推測値では埋めない。

export const STALE_MS = 25 * 60 * 1000;

export const VENUES = [
  { code: "01", name: "札幌", lat: 43.0767, lon: 141.3264 },
  { code: "02", name: "函館", lat: 41.7836, lon: 140.7783 },
  { code: "03", name: "福島", lat: 37.765, lon: 140.4797 },
  { code: "04", name: "新潟", lat: 37.9475, lon: 139.1869 },
  { code: "05", name: "東京", lat: 35.6628, lon: 139.485 },
  { code: "06", name: "中山", lat: 35.7253, lon: 139.9619 },
  { code: "07", name: "中京", lat: 35.0669, lon: 136.9897 },
  { code: "08", name: "京都", lat: 34.9069, lon: 135.7256 },
  { code: "09", name: "阪神", lat: 34.7792, lon: 135.3625 },
  { code: "10", name: "小倉", lat: 33.8444, lon: 130.8725 },
];
const codeByName = new Map(VENUES.map(v => [v.name, v.code]));

const JRA_ORIGIN = "https://www.jra.go.jp";
export const SOURCES = {
  weather: "https://api.open-meteo.com/v1/forecast",
  kaisai: "/JRADB/accessJ.html",
  cushion: "/keiba/baba/_data_cushion.html",
  moist: "/keiba/baba/_data_moist.html",
  raceIndex: "/JRADB/accessD.html",
};

// 全10場を1回の呼び出しにまとめる（緯度・経度をカンマ区切り）。
export function weatherUrl(base = SOURCES.weather) {
  const query = new URLSearchParams({
    latitude: VENUES.map(v => v.lat).join(","),
    longitude: VENUES.map(v => v.lon).join(","),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl,is_day",
    hourly: "temperature_2m,precipitation_probability,weather_code,is_day",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "Asia/Tokyo",
    forecast_days: "3",
    wind_speed_unit: "ms",
  });
  return `${base}?${query}`;
}

const num = value => (typeof value === "number" && Number.isFinite(value) ? value : null);
const numList = list => (Array.isArray(list) ? list.map(num) : []);

export function parseWeather(json) {
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== VENUES.length) throw new Error(`天気の地点数が合いません（${list.length}/${VENUES.length}）`);
  const venues = {};
  list.forEach((item, index) => {
    const c = item?.current, h = item?.hourly, d = item?.daily;
    if (!c || !Array.isArray(h?.time) || !Array.isArray(d?.time) || num(c.temperature_2m) === null) throw new Error("天気の中身が欠けています");
    venues[VENUES[index].code] = {
      current: {
        time: String(c.time), temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
        precipitation: num(c.precipitation), code: num(c.weather_code), wind: num(c.wind_speed_10m), windDir: num(c.wind_direction_10m),
        pressure: num(c.pressure_msl), isDay: c.is_day !== 0,
      },
      hourly: { time: h.time.map(String), temp: numList(h.temperature_2m), pop: numList(h.precipitation_probability), code: numList(h.weather_code), isDay: (h.is_day || []).map(v => v !== 0) },
      daily: { date: d.time.map(String), code: numList(d.weather_code), max: numList(d.temperature_2m_max), min: numList(d.temperature_2m_min), popMax: numList(d.precipitation_probability_max) },
    };
  });
  return venues;
}

const strip = html => String(html).replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const clean = value => String(value ?? "").trim();

// 開催場・日付・天候・馬場状態（芝・ダート）。同じ場が2日分あるときは先の日（発表のある方）を使う。
export function parseKaisai(text) {
  const info = JSON.parse(text)?.kaisai_info;
  if (!Array.isArray(info)) throw new Error("馬場情報の形式が変わっています");
  const meetings = [];
  for (const row of info) {
    const name = clean(row?.jyoname), code = codeByName.get(name), ymd = clean(row?.kaisai_ymd);
    if (!code || !/^\d{8}$/.test(ymd)) continue;
    if (meetings.some(m => m.code === code)) continue;
    meetings.push({
      code, name, kai: clean(row.kai), day: clean(row.day),
      date: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`,
      weekday: clean(row.youbi).replace(/日$/, ""),
      weather: clean(row.weather) || null, turf: clean(row.ba_s) || null, dirt: clean(row.ba_d) || null,
      cancel: clean(row.cancel_info) || null,
    });
  }
  return meetings;
}

function venueBlocks(html) {
  const blocks = new Map();
  for (const match of String(html).matchAll(/<div id="rc[A-Z]"\s+title="([^"]+)">([\s\S]*?)(?=<div id="rc[A-Z]"|$)/g)) blocks.set(match[1].trim(), match[2]);
  return blocks;
}
const units = block => block.split(/<div class="unit">/).slice(1);
const field = (unit, cls) => { const m = unit.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)<\\/(?:div|span)>`)); return m ? strip(m[1]) : ""; };
const decimal = value => (/^\d+(?:\.\d+)?$/.test(value) ? Number(value) : null);

// クッション値（いちばん新しい測定）。場名→{ value, time }
export function parseCushion(html) {
  const out = {};
  for (const [name, block] of venueBlocks(html)) {
    const unit = units(block)[0]; if (!unit) continue;
    const value = decimal(field(unit, "cushion")), time = field(unit, "time");
    if (value !== null && time) out[name] = { value, time };
  }
  return out;
}

// 含水率（いちばん新しい測定）。場名→{ time, turf:{goal,c4}, dirt:{goal,c4} }
export function parseMoist(html) {
  const out = {};
  for (const [name, block] of venueBlocks(html)) {
    const unit = units(block)[0]; if (!unit) continue;
    const time = field(unit, "time");
    const pair = cls => {
      const part = unit.match(new RegExp(`<div class="${cls}">([\\s\\S]*?)<\\/div>`))?.[1] || "";
      return { goal: decimal(field(part, "mg")), c4: decimal(field(part, "m4c")) };
    };
    const turf = pair("turf"), dirt = pair("dirt");
    if (time && [turf.goal, turf.c4, dirt.goal, dirt.c4].some(v => v !== null)) out[name] = { time, turf, dirt };
  }
  return out;
}

// 今週の出馬表の一覧から、場・日付ごとのレース一覧ページの鍵を取り出す。
export function parseRaceIndex(html) {
  const out = [];
  for (const match of String(html).matchAll(/pw01drl00(\d{2})(\d{4})(\d{2})(\d{2})(\d{4})(\d{2})(\d{2})\/[0-9A-F]{2}/g)) {
    const [cname, code, , kai, day, y, m, d] = match;
    if (!out.some(item => item.cname === cname)) out.push({ cname, code, kai: String(Number(kai)), day: String(Number(day)), date: `${y}-${m}-${d}` });
  }
  return out;
}

// レース一覧ページ：発走時刻・レース名・芝ダート・距離。
export function parseRaceList(html) {
  const races = [];
  for (const row of String(html).split(/<tr[\s>]/).slice(1)) {
    const no = Number(row.match(/alt="(\d{1,2})レース"/)?.[1]);
    const time = row.match(/class="time">\s*(\d{1,2})時(\d{1,2})分/);
    if (!no || !time) continue;
    const nameCell = row.match(/class="race_name">([\s\S]*?)<\/td>/)?.[1] || "";
    const name = strip(nameCell.replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, " $1 "));
    const surface = strip(row.match(/<span class="course">([\s\S]*?)<\/span>/)?.[1] || "");
    const distance = Number((row.match(/<span class="dist">\s*([\d,]+)/)?.[1] || "").replace(/,/g, ""));
    races.push({ no, time: `${time[1].padStart(2, "0")}:${time[2].padStart(2, "0")}`, name: name || null, surface: surface || null, distance: distance || null });
  }
  return races.sort((a, b) => a.no - b.no);
}

async function fetchText(fetcher, url, { post, sjis } = {}) {
  const response = await fetcher(url, {
    method: post ? "POST" : "GET",
    headers: { "user-agent": "Mozilla/5.0 (compatible; REIN/0.4; baba-biyori)", ...(post ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: post, cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!sjis) return response.text();
  return new TextDecoder("shift_jis").decode(await response.arrayBuffer());
}
const message = error => (error instanceof Error ? error.message : "不明なエラー");

export async function fetchWeather({ fetcher = fetch, base = SOURCES.weather } = {}) {
  return parseWeather(JSON.parse(await fetchText(fetcher, weatherUrl(base))));
}

// 馬場情報一式。開催場の一覧が取れなければ全体を失敗にする。
// クッション値・含水率・レース一覧は個別に失敗を記録し、取れなかった部分は null のまま返す。
export async function fetchBaba({ fetcher = fetch, origin = JRA_ORIGIN } = {}) {
  const meetings = parseKaisai(await fetchText(fetcher, origin + SOURCES.kaisai, { post: "CNAME=pw01iwtS3/CD", sjis: true }));
  if (!meetings.length) throw new Error("開催場の情報が掲載されていません");
  const missing = [];
  const part = async (label, job) => { try { return await job(); } catch (error) { missing.push(label); console.warn(JSON.stringify({ event: "baba_biyori_part_failed", label, error: message(error) })); return null; } };
  const [cushion, moist, index] = await Promise.all([
    part("クッション値", async () => parseCushion(await fetchText(fetcher, origin + SOURCES.cushion, { sjis: true }))),
    part("含水率", async () => parseMoist(await fetchText(fetcher, origin + SOURCES.moist, { sjis: true }))),
    part("レース一覧", async () => parseRaceIndex(await fetchText(fetcher, origin + SOURCES.raceIndex, { post: "cname=pw01dli00/F3", sjis: true }))),
  ]);
  let raceListFailed = false;
  const result = await Promise.all(meetings.map(async meeting => {
    const entry = index?.find(item => item.code === meeting.code && item.date === meeting.date);
    // null = 今回は取れていない（前回分があれば引き継ぐ）／false = 取れたが掲載なし
    let races = index && !entry ? false : null;
    if (entry) {
      try { const list = parseRaceList(await fetchText(fetcher, origin + SOURCES.raceIndex, { post: `cname=${entry.cname}`, sjis: true })); races = list.length ? list : false; }
      catch (error) { raceListFailed = true; console.warn(JSON.stringify({ event: "baba_biyori_part_failed", label: `race-list ${meeting.name}`, error: message(error) })); }
    }
    return {
      ...meeting,
      cushion: cushion ? cushion[meeting.name] || false : null,
      moist: moist ? moist[meeting.name] || false : null,
      races,
    };
  }));
  if (raceListFailed && !missing.includes("レース一覧")) missing.push("レース一覧");
  return { meetings: result, missing };
}

const meetingKey = m => `${m.code}:${m.date}`;

// 保存内容の更新ルール。取れた部分だけ差し替え、失敗した部分は前回分をそのまま残す。
// 日付による切り捨てはしない（過去の開催分でも、次に正常に取れるまで残す）。
export function mergeSnapshot(previous, outcome, now = new Date().toISOString()) {
  const prev = previous || {};
  const next = { version: 1, attemptedAt: now, weather: prev.weather || null, baba: prev.baba || null, weatherError: null, babaError: null };
  if (outcome.weather?.ok) next.weather = { fetchedAt: now, venues: outcome.weather.value };
  else next.weatherError = { at: now, message: outcome.weather?.error || "取得できませんでした" };
  if (outcome.baba?.ok) {
    const before = new Map((prev.baba?.meetings || []).map(m => [meetingKey(m), m]));
    const carried = new Set();
    const meetings = outcome.baba.value.meetings.map(meeting => {
      const old = before.get(meetingKey(meeting)), merged = { ...meeting };
      for (const [key, label] of [["cushion", "クッション値"], ["moist", "含水率"], ["races", "レース一覧"]]) {
        if (merged[key] === null && old?.[key]) { merged[key] = old[key]; carried.add(label); }
        else if (!merged[key]) merged[key] = null;
      }
      return merged;
    });
    next.baba = { fetchedAt: now, meetings, carried: [...carried], missing: outcome.baba.value.missing.filter(label => !carried.has(label)) };
  } else next.babaError = { at: now, message: outcome.baba?.error || "取得できませんでした" };
  return next;
}

export async function collect(options = {}) {
  const settle = async job => { try { return { ok: true, value: await job() }; } catch (error) { return { ok: false, error: message(error) }; } };
  const [weather, baba] = await Promise.all([settle(() => fetchWeather({ fetcher: options.fetcher, base: options.weatherBase })), settle(() => fetchBaba({ fetcher: options.fetcher, origin: options.jraOrigin }))]);
  return { weather, baba };
}

export const isStale = (snapshot, now = Date.now()) => !snapshot?.attemptedAt || now - Date.parse(snapshot.attemptedAt) >= STALE_MS;

// ---- 画面用の小さな計算（ブラウザ側でも使う） ----

// 日本時間の「YYYY-MM-DDTHH:00」。
export function jstHourKey(now = Date.now()) { return new Date(now + 9 * 3600_000).toISOString().slice(0, 13) + ":00"; }

// いまの時刻（その1時間）の降水確率。1日の最大値ではない。
export function hourIndex(hourly, key) { return hourly?.time ? hourly.time.indexOf(key) : -1; }
export function currentPop(venue, now = Date.now()) {
  const index = hourIndex(venue?.hourly, jstHourKey(now));
  return index < 0 ? null : venue.hourly.pop[index] ?? null;
}

// 発走時刻の予報（その時刻を含む1時間）。予報の範囲外なら null。
export function forecastAt(venue, date, time) {
  const index = hourIndex(venue?.hourly, `${date}T${time.slice(0, 2)}:00`);
  if (index < 0 || venue.hourly.code[index] === null) return null;
  return { code: venue.hourly.code[index], temp: venue.hourly.temp[index], pop: venue.hourly.pop[index], isDay: venue.hourly.isDay[index] !== false };
}
export function dailyAt(venue, date) {
  const index = venue?.daily?.date ? venue.daily.date.indexOf(date) : -1;
  if (index < 0 || venue.daily.code[index] === null) return null;
  return { code: venue.daily.code[index], max: venue.daily.max[index], min: venue.daily.min[index], popMax: venue.daily.popMax[index] };
}

// WMO 天気コード → 表示
export function weatherLabel(code, isDay = true) {
  if (code === null || code === undefined) return { text: "不明", icon: "・" };
  if (code === 0) return { text: "快晴", icon: isDay ? "☀️" : "🌙" };
  if (code === 1) return { text: "晴れ", icon: isDay ? "🌤️" : "🌙" };
  if (code === 2) return { text: "晴れ時々曇り", icon: isDay ? "⛅" : "☁️" };
  if (code === 3) return { text: "曇り", icon: "☁️" };
  if (code === 45 || code === 48) return { text: "霧", icon: "🌫️" };
  if (code >= 51 && code <= 57) return { text: "霧雨", icon: "🌦️" };
  if (code === 61 || code === 80) return { text: "弱い雨", icon: "🌦️" };
  if (code === 63 || code === 81) return { text: "雨", icon: "🌧️" };
  if (code === 65 || code === 82) return { text: "強い雨", icon: "🌧️" };
  if (code === 66 || code === 67) return { text: "凍る雨", icon: "🌧️" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { text: "雪", icon: "🌨️" };
  if (code >= 95) return { text: "雷雨", icon: "⛈️" };
  return { text: "不明", icon: "・" };
}
export function windDirection(degrees) {
  if (degrees === null || degrees === undefined) return "";
  return ["北", "北東", "東", "南東", "南", "南西", "西", "北西"][Math.round(degrees / 45) % 8];
}
