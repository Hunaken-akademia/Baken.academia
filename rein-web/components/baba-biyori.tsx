"use client";

import { useEffect, useMemo, useState } from "react";
import { VENUES, currentPop, dailyAt, forecastAt, hourIndex, jstHourKey, weatherLabel, windDirection } from "@/lib/baba-biyori.mjs";

type Snapshot = Record<string, any>;
type Meeting = Record<string, any>;

const card = "rounded-2xl border border-slate-700/70 bg-slate-900/60 p-4";
const fmt = (value: number | null | undefined, digits = 0) => (value === null || value === undefined ? "—" : value.toFixed(digits));
const stamp = (iso?: string) => (iso ? new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const dayLabel = (date: string) => { const [y, m, d] = date.split("-").map(Number); return `${m}/${d}（${"日月火水木金土"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`; };
// JRA の天候の言葉 → アイコン
const jraIcon = (text: string) => (text.includes("雪") ? "🌨️" : text.includes("雨") ? "🌧️" : text.includes("曇") ? "☁️" : text.includes("晴") ? "☀️" : "・");
const popBar = (pop: number | null) => (pop === null ? "bg-slate-700" : pop >= 70 ? "bg-sky-300" : pop >= 40 ? "bg-sky-400" : pop >= 20 ? "bg-sky-500" : "bg-sky-700");

function Notice({ tone, children }: { tone: "warn" | "info"; children: React.ReactNode }) {
  return <p role="status" className={`rounded-xl border px-3 py-2 text-xs leading-5 ${tone === "warn" ? "border-amber-400/40 bg-amber-400/10 text-amber-100" : "border-sky-400/40 bg-sky-400/10 text-sky-100"}`}>{children}</p>;
}

// 取得はページ内で1本にまとめる（一覧とレース画面の両方から使っても、同じ読み出しを共有する）。
type Loaded = { snapshot: Snapshot | null; refreshing: boolean; failed: boolean; loaded: boolean; now: number };
let shared: Loaded = { snapshot: null, refreshing: false, failed: false, loaded: false, now: Date.now() };
const listeners = new Set<(state: Loaded) => void>();
let timer: ReturnType<typeof setTimeout> | undefined, tries = 0, running = false;
const publish = (patch: Partial<Loaded>) => { shared = { ...shared, ...patch, now: Date.now() }; listeners.forEach(listener => listener(shared)); };
async function poll() {
  if (running) return;
  running = true;
  let again = false;
  try {
    const response = await fetch("/api/baba-biyori", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error("load failed");
    again = !!data.refreshing;
    publish({ snapshot: data.snapshot || shared.snapshot, failed: false, refreshing: again, loaded: true });
  } catch { publish({ failed: true, refreshing: false, loaded: true }); }
  running = false;
  if (!listeners.size) return;
  // 取り直し中は数秒おきに見に行き、終わったら差し替える。落ち着いたら5分おき。
  if (again && tries < 20) { tries += 1; timer = setTimeout(poll, 4000); }
  else { tries = 0; if (shared.refreshing) publish({ refreshing: false }); timer = setTimeout(poll, 5 * 60_000); }
}
export function useBabaBiyori() {
  const [state, setState] = useState(shared);
  useEffect(() => {
    listeners.add(setState); setState(shared);
    if (listeners.size === 1) { if (timer) clearTimeout(timer); poll(); }
    return () => { listeners.delete(setState); if (!listeners.size && timer) { clearTimeout(timer); timer = undefined; } };
  }, []);
  return state;
}

// レース画面の上に出す1行：発走時刻の天気と、その面の馬場。予報の範囲外（過去のレースなど）は何も出さない。
export function BabaBiyoriRaceStrip({ raceId, startsAt, course }: { raceId: string; startsAt?: number | null; course: string }) {
  const { snapshot } = useBabaBiyori();
  const code = raceId.slice(2, 4), venue = VENUES.find(v => v.code === code), w = snapshot?.weather?.venues?.[code];
  if (!venue || !w || !startsAt) return null;
  const jst = new Date(startsAt + 9 * 3600_000).toISOString(), date = jst.slice(0, 10), at = forecastAt(w, date, jst.slice(11, 16));
  if (!at) return null;
  const sky = weatherLabel(at.code, at.isDay), meeting = (snapshot?.baba?.meetings as Meeting[] | undefined)?.find(m => m.code === code && m.date === date);
  const going = meeting ? (course.includes("芝") ? meeting.turf : course.includes("ダ") ? meeting.dirt : null) : null;
  return <a href={`/baba-biyori?venue=${code}`} data-testid="baba-biyori-strip" className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
    <span className="rounded-full bg-sky-400/15 px-2.5 py-1 font-bold text-sky-200">発走時刻の天気 {sky.icon} {sky.text}・{fmt(at.temp)}℃{at.pop !== null ? `・降水${at.pop}%` : ""}</span>
    {going && <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 font-bold text-emerald-200">馬場 {going}</span>}
    {meeting?.cushion && <span className="rounded-full bg-emerald-400/15 px-2.5 py-1 font-bold text-emerald-200">クッション値 {meeting.cushion.value.toFixed(1)}</span>}
    <span className="text-cyan-200 underline">馬場日和で詳しく →</span>
  </a>;
}

export function BabaBiyori({ embedded = false, initialVenue }: { embedded?: boolean; initialVenue?: string }) {
  const { snapshot, refreshing, failed, loaded, now } = useBabaBiyori();
  const [selected, setSelected] = useState<string | null>(initialVenue && VENUES.some(v => v.code === initialVenue) ? initialVenue : null);

  const weather = snapshot?.weather?.venues as Record<string, any> | undefined;
  const meetings = useMemo(() => (snapshot?.baba?.meetings || []) as Meeting[], [snapshot]);
  const openCodes = useMemo(() => new Set(meetings.map(m => m.code)), [meetings]);
  const current = selected || meetings[0]?.code || "05";
  const venue = VENUES.find(v => v.code === current)!;
  const w = weather?.[current];
  const meeting = meetings.find(m => m.code === current);
  const hourKey = jstHourKey(now);

  return (
    <Shell embedded={embedded}>
        {!embedded && <header>
          <a href="/" className="text-xs text-cyan-200 underline">← REINに戻る</a>
          <h1 className="mt-2 text-4xl font-black tracking-wide text-slate-50">馬場日和</h1>
          <p className="mt-1 text-sm text-slate-300">JRA全10場の天気と馬場を、レースの朝の1画面に。</p>
        </header>}

        {refreshing && snapshot && <Notice tone="info">最新データを取得中です。いまは保存済みのデータを表示しています。</Notice>}
        {!loaded && <p className="text-sm text-slate-400">読み込み中…</p>}
        {loaded && !snapshot && refreshing && <Notice tone="info">最新データを取得中です。最初の1回だけ少し時間がかかります。</Notice>}
        {failed && <Notice tone="warn">データの読み込みに失敗しました。{snapshot ? "直前に表示していた内容をそのまま表示しています。" : "時間をおいて開き直してください。"}</Notice>}
        {snapshot?.babaError && (snapshot.baba
          ? <Notice tone="warn">JRA馬場情報の取得に失敗したため、前回取得した馬場情報を表示しています（前回取得：{stamp(snapshot.baba.fetchedAt)}）。</Notice>
          : <Notice tone="warn">JRA馬場情報の取得に失敗しました。馬場情報はまだ取得できていません。</Notice>)}
        {snapshot?.weatherError && (snapshot.weather
          ? <Notice tone="warn">天気の取得に失敗したため、前回取得した天気を表示しています（前回取得：{stamp(snapshot.weather.fetchedAt)}）。</Notice>
          : <Notice tone="warn">天気の取得に失敗しました。天気はまだ取得できていません。</Notice>)}

        <nav aria-label="競馬場" className="flex flex-wrap gap-2">
          {VENUES.map(v => {
            const on = v.code === current, open = openCodes.has(v.code);
            return <button key={v.code} type="button" onClick={() => setSelected(v.code)} aria-pressed={on}
              className={`flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${on ? "border-cyan-300 bg-cyan-300/15 text-cyan-100" : "border-slate-700 bg-slate-900/60 text-slate-200"}`}>
              {v.name}{open && <span className="rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">開催中</span>}
            </button>;
          })}
        </nav>

        {/* 1. 競馬場のお天気 */}
        <section className={card} aria-label="競馬場のお天気">
          <h2 className="text-lg font-bold">{venue.name}競馬場のお天気</h2>
          {!w ? <p className="mt-3 text-sm text-slate-400">天気は未取得です。</p> : (() => {
            const label = weatherLabel(w.current.code, w.current.isDay);
            const start = Math.max(0, hourIndex(w.hourly, hourKey));
            const hours = Array.from({ length: 13 }, (_, i) => start + i).filter(i => i < w.hourly.time.length);
            return <>
              <div className="mt-3 flex items-center gap-4">
                <span className="text-5xl" aria-hidden>{label.icon}</span>
                <div>
                  <p className="text-3xl font-black">{fmt(w.current.temp, 1)}<span className="text-base font-bold">℃</span></p>
                  <p className="text-sm text-slate-300">{label.text}・体感 {fmt(w.current.feels, 1)}℃</p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                {[["湿度", `${fmt(w.current.humidity)}%`], ["風", `${windDirection(w.current.windDir)} ${fmt(w.current.wind, 1)}m/s`], ["気圧", `${fmt(w.current.pressure)}hPa`], ["降水量", `${fmt(w.current.precipitation, 1)}mm`]].map(([k, v]) =>
                  <div key={k} className="rounded-xl bg-black/25 px-1 py-2"><dt className="text-[10px] text-slate-400">{k}</dt><dd className="mt-0.5 text-xs font-bold text-slate-100">{v}</dd></div>)}
              </dl>

              <h3 className="mt-4 text-sm font-bold text-slate-200">3日予報</h3>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {w.daily.date.map((date: string, i: number) => {
                  const day = weatherLabel(w.daily.code[i]);
                  return <div key={date} className="rounded-xl bg-black/25 p-2 text-center">
                    <p className="text-xs text-slate-300">{dayLabel(date)}</p>
                    <p className="text-2xl" aria-hidden>{day.icon}</p>
                    <p className="text-[11px] text-slate-300">{day.text}</p>
                    <p className="mt-1 text-xs"><span className="font-bold text-rose-300">{fmt(w.daily.max[i])}℃</span> / <span className="font-bold text-sky-300">{fmt(w.daily.min[i])}℃</span></p>
                    <p className="mt-0.5 text-[11px] text-sky-200">降水確率 最大{fmt(w.daily.popMax[i])}%</p>
                  </div>;
                })}
              </div>

              <h3 className="mt-4 text-sm font-bold text-slate-200">降水確率（今〜12時間）</h3>
              <div className="scrollbar-thin mt-2 flex gap-1.5 overflow-x-auto pb-1">
                {hours.map((i, n) => {
                  const hour = weatherLabel(w.hourly.code[i], w.hourly.isDay[i]), pop = w.hourly.pop[i] as number | null;
                  return <div key={w.hourly.time[i]} className="flex w-11 shrink-0 flex-col items-center rounded-xl bg-black/25 py-2">
                    <span className="text-[10px] text-slate-300">{n === 0 ? "今" : `${Number(w.hourly.time[i].slice(11, 13))}時`}</span>
                    <span className="text-lg" aria-hidden>{hour.icon}</span>
                    <span className="text-[10px] text-slate-200">{fmt(w.hourly.temp[i])}℃</span>
                    <span className="mt-1 flex h-12 w-4 items-end rounded bg-slate-800"><span className={`w-full rounded ${popBar(pop)}`} style={{ height: `${Math.max(4, pop ?? 0)}%` }} /></span>
                    <span className="mt-1 text-[10px] font-bold text-sky-200">{pop === null ? "—" : `${pop}%`}</span>
                  </div>;
                })}
              </div>
            </>;
          })()}
        </section>

        {/* 2. 馬場情報 */}
        <section className={card} aria-label="馬場情報">
          <h2 className="text-lg font-bold">馬場情報</h2>
          {!meeting ? <p className="mt-3 text-sm text-slate-400">{meetings.length ? `${venue.name}は開催場ではないため、馬場情報は未掲載です。開催中の印が付いた競馬場を選んでください。` : "馬場情報は未取得です。"}</p> : <>
            <p className="mt-1 text-sm text-slate-300">第{meeting.kai}回{meeting.name}競馬 第{meeting.day}日・{dayLabel(meeting.date)}</p>
            {meeting.cancel && <p className="mt-2 text-xs text-amber-200">{meeting.cancel}</p>}
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-black/25 p-2"><dt className="text-[10px] text-slate-400">天候（JRA発表）</dt><dd className="mt-0.5 text-base font-bold">{meeting.weather ? `${jraIcon(meeting.weather)} ${meeting.weather}` : "未掲載"}</dd></div>
              <div className="rounded-xl bg-black/25 p-2"><dt className="text-[10px] text-slate-400">芝</dt><dd className="mt-0.5 text-base font-bold text-emerald-200">{meeting.turf || "未掲載"}</dd></div>
              <div className="rounded-xl bg-black/25 p-2"><dt className="text-[10px] text-slate-400">ダート</dt><dd className="mt-0.5 text-base font-bold text-emerald-200">{meeting.dirt || "未掲載"}</dd></div>
            </dl>
            <div className="mt-2 rounded-xl bg-black/25 p-3">
              <p className="text-xs text-slate-400">芝のクッション値</p>
              {meeting.cushion ? <p className="mt-0.5"><span className="text-2xl font-black text-emerald-200">{meeting.cushion.value.toFixed(1)}</span><span className="ml-2 text-xs text-slate-300">{meeting.cushion.time} 測定</span></p> : <p className="mt-0.5 text-sm text-slate-300">未掲載</p>}
            </div>
            <div className="mt-2 rounded-xl bg-black/25 p-3">
              <p className="text-xs text-slate-400">含水率{meeting.moist && <span className="ml-2 text-slate-300">{meeting.moist.time} 測定</span>}</p>
              {meeting.moist ? <table className="mt-1 w-full text-center text-sm">
                <thead><tr className="text-[11px] text-slate-400"><th className="font-normal" /><th className="font-normal">ゴール前</th><th className="font-normal">4コーナー</th></tr></thead>
                <tbody>{[["芝", meeting.moist.turf], ["ダート", meeting.moist.dirt]].map(([k, v]: any) => <tr key={k}><th className="py-1 text-left text-xs font-semibold text-slate-200">{k}</th><td className="font-bold text-emerald-200">{v.goal === null ? "未掲載" : `${v.goal.toFixed(1)}%`}</td><td className="font-bold text-emerald-200">{v.c4 === null ? "未掲載" : `${v.c4.toFixed(1)}%`}</td></tr>)}</tbody>
              </table> : <p className="mt-0.5 text-sm text-slate-300">未掲載</p>}
            </div>
            {(snapshot?.baba?.carried?.length ?? 0) > 0 && <p className="mt-2 text-xs text-amber-200">{snapshot?.baba.carried.join("・")}は今回取得できなかったため、前回取得した内容を表示しています。</p>}

            <h3 className="mt-4 text-sm font-bold text-slate-200">レース別</h3>
            {!meeting.races ? <p className="mt-2 text-sm text-slate-300">レース一覧は未掲載です。</p> : <ul className="mt-2 space-y-1.5">
              {meeting.races.map((race: any) => {
                const isTurf = !!race.surface?.includes("芝"), going = isTurf ? meeting.turf : race.surface?.includes("ダート") ? meeting.dirt : null;
                const at = w ? forecastAt(w, meeting.date, race.time) : null, day = !at && w ? dailyAt(w, meeting.date) : null;
                const sky = at ? weatherLabel(at.code, at.isDay) : day ? weatherLabel(day.code) : null;
                return <li key={race.no} className="rounded-xl bg-black/25 px-3 py-2">
                  <div className="flex items-baseline gap-2">
                    <span className="w-8 shrink-0 text-sm font-black text-cyan-200">{race.no}R</span>
                    <span className="shrink-0 text-xs text-slate-300">{race.time}</span>
                    <span className="min-w-0 flex-1 text-sm font-semibold">{race.name || "未掲載"}</span>
                    <span className="shrink-0 text-xs text-slate-300">{race.surface || ""}{race.distance ? `${race.distance}m` : ""}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5 pl-10">
                    <span className="rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-xs font-bold text-emerald-200">馬場 {going || "未掲載"}</span>
                    <span className="rounded-full bg-sky-400/15 px-2.5 py-0.5 text-xs font-bold text-sky-200">天気 {sky ? `${sky.icon} ${sky.text}` : "未掲載"}{at && at.pop !== null ? `・${at.pop}%` : ""}{day ? "（当日）" : ""}</span>
                  </div>
                </li>;
              })}
            </ul>}
            <p className="mt-2 text-[11px] leading-5 text-slate-400">馬場はその面（芝・ダート）のJRA発表値、天気は発走時刻の予報と降水確率です。「当日」は発走時刻の予報が無いときの、開催日全体の天気です。</p>
          </>}
        </section>

        {/* 3. 全場の現在天気 */}
        <section className={card} aria-label="全場の現在天気">
          <h2 className="text-lg font-bold">全場の現在天気</h2>
          {!weather ? <p className="mt-3 text-sm text-slate-400">天気は未取得です。</p> : <ul className="mt-2 divide-y divide-slate-700/60">
            {VENUES.map(v => {
              const item = weather[v.code]; if (!item) return <li key={v.code} className="flex items-center gap-3 py-2 text-sm"><span className="w-12 font-bold">{v.name}</span><span className="text-slate-400">未取得</span></li>;
              const label = weatherLabel(item.current.code, item.current.isDay), pop = currentPop(item, now);
              return <li key={v.code}>
                <button type="button" onClick={() => { setSelected(v.code); if (!embedded) window.scrollTo({ top: 0, behavior: "smooth" }); }} className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm">
                  <span className="w-[5.5rem] shrink-0 font-bold">{v.name}{openCodes.has(v.code) && <span className="ml-1.5 rounded-full bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">開催中</span>}</span>
                  <span className="w-7 shrink-0 text-xl" aria-hidden>{label.icon}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-300">{label.text}</span>
                  <span className="w-14 shrink-0 text-right font-bold">{fmt(item.current.temp, 1)}℃</span>
                  <span className="w-12 shrink-0 text-right font-bold text-sky-200">{pop === null ? "—" : `${pop}%`}</span>
                </button>
              </li>;
            })}
          </ul>}
          <p className="mt-2 text-[11px] text-slate-400">右端はいまの時刻（{Number(hourKey.slice(11, 13))}時台）の降水確率です。1日の最大値ではありません。</p>
        </section>

        <footer className="space-y-1 text-[11px] leading-5 text-slate-400">
          {snapshot?.weather && <p>天気の取得：{stamp(snapshot.weather.fetchedAt)}／馬場情報の取得：{snapshot?.baba ? stamp(snapshot.baba.fetchedAt) : "未取得"}</p>}
          <p>天気：<a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>（<a className="underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）</p>
          <p>馬場情報・レース一覧：<a className="underline" href="https://www.jra.go.jp/keiba/baba/" target="_blank" rel="noreferrer">JRA公式 馬場情報</a>・出馬表</p>
        </footer>
    </Shell>
  );
}

function Shell({ embedded, children }: { embedded: boolean; children: React.ReactNode }) {
  if (embedded) return <div data-testid="baba-biyori-embedded" className="space-y-4 px-2 pb-3 pt-1 text-slate-100">{children}</div>;
  return <main className="min-h-screen bg-[#07111f] px-3 pb-16 pt-6 text-slate-100"><div className="mx-auto max-w-2xl space-y-4">{children}</div></main>;
}
