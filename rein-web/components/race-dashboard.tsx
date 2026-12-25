"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Clock3,
  Database,
  Layers3,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { compactSelections } from "@/lib/tickets";
import { raceProgress } from "@/lib/race-progress";
import { missingPredictionItems, updateScheduleText } from "@/lib/prediction-status";
import { ownsHorizontalGesture } from "@/lib/touch-scroll";
import { reasonViews } from "@/lib/feature-labels";
import { longshotRoleOrder } from "@/lib/longshot-roles";
import { distinctLongshot, roleOrder, type RoleKey, type Picks, type MarkPick } from "@/lib/marks";
import type { Horse } from "@/lib/horse-types";
import { TrackReferencePanel } from "@/components/track-reference-panel";
import { ConditionMatrix } from "@/components/condition-matrix";
import { patternPredictionSafe } from "@/lib/popularity-forecast";
import { PopularityForecast } from "@/components/popularity-forecast";
import { PopularityResult } from "@/components/popularity-groups";
import { HorseComparison } from "@/components/horse-comparison";
import { HorseConditionDetails } from "@/components/horse-condition-details";
import dynamic from "next/dynamic";
const GradedRaceHistory = dynamic(() => import("@/components/graded-race-history").then(m => m.SavedGradedRaceHistory), {loading: () => <p className="mb-5 p-4 text-sm text-slate-400">重賞の過去傾向を読み込み中…</p>});
import { hasGradedRaceHistory } from "@/lib/graded-race-catalog";
import type { PaceScenarioId } from "@/lib/pace-scenarios";
import { AiPercentPanel } from "@/components/ai-percent-panel";
import { PaceScenarioExplorer } from "@/components/pace-scenario-explorer";
import { PreviousRaceComparison, RaceDayTrends } from "@/components/race-context-panels";
import { JockeyProfiles } from "@/components/jockey-profiles";
import { FavoriteEntries, FavoriteJockeyPicker, useFavorites } from "@/components/favorites";
import { PerformanceDashboard } from "@/components/performance-dashboard";
import { PredictionJournal, HorseNotebook } from "@/components/prediction-journal";
import { MarketRankMap } from "@/components/market-rank-map";
import { PredictionDataStatus } from "@/components/prediction-data-status";
import { OddsTrendPanel } from "@/components/odds-trend-panel";
import { ReferenceResultsBoard } from "@/components/reference-results-board";
import { RaceFinder } from "@/components/race-finder";
import { Fold } from "@/components/fold";
import { CourseTrend } from "@/components/course-trend";
import { ReinMenu } from "@/components/rein-menu";
import { BabaBiyori, BabaBiyoriRaceStrip } from "@/components/baba-biyori";
import { BetTabs, MyPickCheck, RaceNavi } from "@/components/bet-tabs";
import { GradedTrends } from "@/components/graded-trends";
import { RaceGuideButton } from "@/components/race-guide-button";
import { ReinPushWatch } from "@/components/rein-push";
import { PUSH_OPEN_EVENT, raceFromUrl } from "@/lib/push-client";
import { buildRaceGuide, type GuideTarget } from "@/lib/race-guide";
import { markFor, roleFor, ticketAxis } from "@/lib/race-result-summary";
import { RaceResultStrip } from "@/components/race-result-strip";
import { courseGuideFor } from "@/lib/course-guide";
import { RaceNewspaper } from "@/components/race-newspaper";
import { UpdateNotice } from "@/components/update-notice";
import { RaceCalendar } from "@/components/race-calendar";
import { ReinCloudProvider } from "@/components/rein-cloud-provider";
import { FreeLocked, FreeModeContext, MEMBER_PLANS_URL, useFreeMode } from "@/components/free-mode";
import type { NarReference } from "@/lib/nar-validation";
import type { JraRaceReference } from "@/lib/jra-reference";

type TicketTier = {
  group: "本線" | "対抗" | "穴";
  points: number;
  selections: string[];
};
type Ticket = { type: string; tiers: TicketTier[] };
type RacePayout = {
  type: string;
  selection: string;
  payout: number;
  popularity: number | null;
};
type RaceConfidence = {
  label: "慎重" | "標準" | "高め" | "かなり高い";
  top3Share: number;
  sharePercent: number;
  detail: string;
  note: string;
};
type Analysis = {
  narReference?: NarReference | null;
  jraReference?: JraRaceReference | null;
  warnings?: string[];
  race: {
    league?: "jra" | "nar";
    title: string;
    course: string;
    condition: string;
    start: string;
    updated: string;
    raceId: string;
    startsAt?: number | null;
    dataTimes?: { odds?: string | null; card?: string | null };
    context?: { ageType?: string };
  };
  prediction?: {
    phase: "preview" | "prestart" | "poststart" | "final";
    source: "live" | "prestart" | "rebuilt";
    generatedAt: string;
    label: string;
  };
  evaluation?: {
    roleModel: "ready" | "unavailable";
    overall: "ready" | "held";
    tickets: "ready" | "held";
    held: string[];
  };
  confidence?: RaceConfidence | null;
  picks?: Picks;
  scratched?: Array<{ number: number; name: string }>;
  model?: {
    roleAdjustment?: { version: string; label: string; experimental: boolean };
    release?: { id:string; validatedRanking:boolean; selectionYear:number; auditThrough:string };
    provisional?: boolean;
    probabilityKind?: string;
    version: string;
    dateFrom: string;
    dateTo: string;
    races: number;
    runners: number;
    horses: number;
    strategy: string;
    overallPolicy?: string;
    markPolicy?: string;
    snapshotPolicy?: string;
    featureCount?: number;
  };
  pace: { label: string; detail: string; leaders: number[] };
  horses: Horse[];
  tickets: Ticket[];
  review?: {
    isFinished: boolean;
    finishers: Array<{
      finish: number;
      number: number;
      name: string;
      odds: number;
      popularity?: number;
    }>;
    payouts: RacePayout[];
  };
};
type Race = {
  number: number;
  start: string;
  raceId: string;
  title: string;
  course: string;
  status: "確定" | "次レース" | "発売前" | "発走時刻経過";
};
type Venue = {
  name: string;
  eventId: string;
  nextRace: number;
  nextStart: string;
  races: Race[];
};
type Schedule = { dateLabel: string; updatedAt: string; venues: Venue[] };
type ScheduleDay = "today" | "tomorrow";

const groupStyle = {
  本線: "bg-sky-100 text-sky-800",
  対抗: "bg-amber-100 text-amber-800",
  穴: "bg-rose-100 text-rose-800",
};

export default function RaceDashboard({ area = "jra", children, free = false }: { area?: "jra" | "nar"; children?: React.ReactNode; free?: boolean }) {
  const api = area === "nar" ? "/api/nar" : "/api";
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [scheduleDay, setScheduleDay] = useState<ScheduleDay>("today");
  const [historicalDate, setHistoricalDate] = useState("");
  const [showCalendar, setShowCalendar] = useState(false);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [data, setData] = useState<Analysis | null>(null);
  const [activeHorse, setActiveHorse] = useState<Horse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // The race whose detail failed to load, so the error banner can offer a retry.
  const [failedRace, setFailedRace] = useState<string | null>(null);
  // Set while an older snapshot is shown and the server refreshes it in the background.
  const [refreshing, setRefreshing] = useState(false);
  const staleRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedRace = useRef("");
  const analysisRequest = useRef(0);
  const scheduleRequest = useRef(0);
  const visitCache = useRef(new Map<string, Analysis>());
  const danger = useMemo(
    () => area === "nar" ? undefined : data?.horses.find((h) => h.popularity > 0 && h.popularity <= 3 && h.score < 78),
    [data],
  );

  async function loadSchedule(day: ScheduleDay = scheduleDay, background = false) {
    const serial = ++scheduleRequest.current;
    if (!background) {
      setLoading(true);
      setError("");
    }
    try {
      const scheduleUrl = free ? `/api/free/races?league=${area}` : historicalDate ? `${api}/races?date=${historicalDate}` : `${api}/races?day=${day}`;
      const response = await fetch(scheduleUrl);
      const result = (await response.json()) as Schedule & { error?: string };
      if (!response.ok)
        throw new Error(result.error || "開催情報を取得できませんでした");
      if (serial !== scheduleRequest.current) return;
      const venues = scheduleDay === "today" && !historicalDate
        ? result.venues.map(item => ({ ...item, ...raceProgress(item.races) }) as Venue)
        : result.venues;
      setSchedule({ ...result, venues });
      setVenue((current) =>
        current
          ? venues.find((item) => item.eventId === current.eventId) ||
            null
          : null,
      );
    } catch (value) {
      if (serial !== scheduleRequest.current) return;
      setError(
        value instanceof Error
          ? value.message
          : "開催情報を取得できませんでした",
      );
    } finally {
      if (serial === scheduleRequest.current && !background) setLoading(false);
    }
  }

  async function analyze(race: Pick<Race, "raceId">, background = false, attempt = 0) {
    const key = `${historicalDate || scheduleDay}:${race.raceId}`;
    if (background && selectedRace.current !== key) return;
    const serial = ++analysisRequest.current;
    if (staleRetry.current) clearTimeout(staleRetry.current);
    staleRetry.current = null;
    if (!background) {
      selectedRace.current = key;
      const existing = visitCache.current.get(key);
      setData(existing ?? null);
      setActiveHorse(null);
      setLoading(!existing);
      setError(""); setFailedRace(null);
    }
    try {
      const response = await fetch(free ? `/api/free/analyze?raceId=${race.raceId}` : `${api}/analyze?raceId=${race.raceId}${scheduleDay === "tomorrow" ? "&preview=1" : ""}${historicalDate ? `&date=${historicalDate}` : ""}`);
      const result = (await response.json().catch(() => ({}))) as Analysis & { error?: string };
      if (serial !== analysisRequest.current || selectedRace.current !== key) return;
      if (response.status === 202) {
        setRefreshing(true); setFailedRace(race.raceId);
        setError(attempt < 4 ? "サーバーが保存データを準備中です。15秒後に自動で確認します。" : "保存データを準備中です。少し時間をおいて再読み込みしてください。");
        if (attempt < 4) staleRetry.current = setTimeout(() => void analyze(race, true, attempt + 1), 15_000);
        return;
      }
      if (!response.ok || !result.race) throw new Error(result.error || "レース情報を取得できませんでした");
      const stale = response.headers.get("x-rein-stale") === "1";
      setRefreshing(stale); setError(""); setFailedRace(null);
      if (stale && attempt < 4) staleRetry.current = setTimeout(() => void analyze(race, true, attempt + 1), 25_000);
      visitCache.current.delete(key);
      visitCache.current.set(key, result);
      if (visitCache.current.size > 48) visitCache.current.delete(visitCache.current.keys().next().value!);
      setData(result);
      setActiveHorse(current => background && current ? result.horses.find(horse => horse.number === current.number) ?? null : null);
    } catch (value) {
      if (serial === analysisRequest.current && (!background || attempt > 0)) {
        setError(value instanceof Error ? value.message : "レース情報を取得できませんでした");
        setFailedRace(race.raceId);
      }
    } finally {
      if (serial === analysisRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    if (showCalendar) return;
    void loadSchedule(scheduleDay);
    const updateProgress = () => {
      if (scheduleDay !== "today" || historicalDate) return;
      const now = new Date();
      const update = (item: Venue) =>
        ({ ...item, ...raceProgress(item.races, now) }) as Venue;
      setSchedule((current) =>
        current ? { ...current, venues: current.venues.map(update) } : null,
      );
      setVenue((current) => (current ? update(current) : null));
    };
    const refresh = () => {
      if (document.visibilityState === "visible") {
        updateProgress();
        void loadSchedule(scheduleDay, true);
      }
    };
    const timer = setInterval(refresh, 300_000);
    const clock = setInterval(updateProgress, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      scheduleRequest.current++;
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [scheduleDay, historicalDate, showCalendar]);

  useEffect(() => {
    const raceId = data?.race.raceId;
    if (!raceId || data?.review?.isFinished) return;
    const refresh = () => {
      if (document.visibilityState === "visible")
        void analyze({ raceId }, true);
    };
    // 発走20分前からは1分ごとに保存済みの予想を読み直す（取得元には行かない。サーバーの取り直しは4〜5分ごと）。
    const startsAt = data?.race.startsAt;
    const soon = typeof startsAt === "number" && startsAt - Date.now() <= 20 * 60_000 && startsAt > Date.now();
    const timer = setInterval(refresh, soon ? 60_000 : 300_000);
    // 20分前になったら間隔を切り替えるため、その時刻に一度だけ読み直す。
    const switchAt = typeof startsAt === "number" ? startsAt - 20 * 60_000 - Date.now() : -1;
    const wake = !soon && switchAt > 0 && switchAt < 6 * 3600_000 ? setTimeout(refresh, switchAt + 1_000) : null;
    return () => { clearInterval(timer); if (wake) clearTimeout(wake); };
  }, [data?.race.raceId, data?.review?.isFinished, data?.race.startsAt]);

  // プッシュ通知から開いたレース（/jra?race=… /nar?race=…）。当日の開催一覧が読めたら、そのレースを開く。
  const pushRace = useRef<string | null>(null);
  const openPushRace = () => {
    const raceId = pushRace.current;
    if (!raceId || free || historicalDate || scheduleDay !== "today" || !schedule) return;
    pushRace.current = null;
    const owner = schedule.venues.find((item) => item.races.some((race) => race.raceId === raceId));
    if (!owner) return;
    setError(""); setFailedRace(null); setVenue(owner);
    void analyze({ raceId });
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  useEffect(() => {
    if (free) return;
    const first = raceFromUrl(window.location.href, area);
    if (first) {
      pushRace.current = first;
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    const onPush = (event: Event) => {
      const raceId = (event as CustomEvent<string>).detail;
      if (typeof raceId === "string") window.location.assign(`/${area}?race=${raceId}`);
    };
    window.addEventListener(PUSH_OPEN_EVENT, onPush);
    return () => window.removeEventListener(PUSH_OPEN_EVENT, onPush);
  }, [area, free]);
  useEffect(openPushRace, [schedule]);

  const cancelAnalysis = () => {
    selectedRace.current = ""; analysisRequest.current++;
    if (staleRetry.current) clearTimeout(staleRetry.current);
    staleRetry.current = null; setLoading(false);
  };
  useEffect(() => () => { analysisRequest.current++; if (staleRetry.current) clearTimeout(staleRetry.current); }, []);
  const back = () => {
    cancelAnalysis();
    setRefreshing(false);
    setError("");
    setFailedRace(null);
    if (data) {
      setData(null);
      setActiveHorse(null);
    } else setVenue(null);
  };
  const detailVenue = venue ?? schedule?.venues.find(item =>
    item.races.some(race => race.raceId === data?.race.raceId));
  const orderedRaces = [...(detailVenue?.races ?? [])].sort((a, b) => a.number - b.number);
  const currentRaceIndex = orderedRaces.findIndex(race => race.raceId === data?.race.raceId);
  const previousRace = currentRaceIndex > 0 ? orderedRaces[currentRaceIndex - 1] : undefined;
  const nextRace = currentRaceIndex >= 0 ? orderedRaces[currentRaceIndex + 1] : undefined;
  const navigateRace = (race: Race | undefined) => {
    if (!race || loading) return;
    void analyze(race);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const showBack = Boolean(venue || data);
  const pageSwipeStart = useRef<{ x: number; y: number; time: number } | null>(
    null,
  );
  const suppressPageClickUntil = useRef(0);

  return (
    <FreeModeContext.Provider value={free}>
    <main
      className="min-h-screen bg-paper text-slate-100"
      style={{ touchAction: "auto" }}
      onTouchStart={(event) => {
        pageSwipeStart.current = null;
        suppressPageClickUntil.current = 0;
        const touch = event.touches[0];
        const target = event.target as Element;
        if (
          !showBack ||
          event.touches.length !== 1 ||
          touch.clientX < 24 ||
          touch.clientX > window.innerWidth - 24 ||
          target.closest('[data-slot="tabs"]') ||
          ownsHorizontalGesture(event.target, event.currentTarget)
        )
          return;
        pageSwipeStart.current = {
          x: touch.clientX,
          y: touch.clientY,
          time: Date.now(),
        };
      }}
      onTouchMove={(event) => {
        if (!pageSwipeStart.current) return;
        if (
          event.touches.length !== 1 ||
          Math.abs(event.touches[0].clientY - pageSwipeStart.current.y) > 35
        )
          pageSwipeStart.current = null;
      }}
      onTouchCancel={() => {
        pageSwipeStart.current = null;
      }}
      onTouchEnd={(event) => {
        const origin = pageSwipeStart.current;
        pageSwipeStart.current = null;
        if (!origin || !event.changedTouches.length) return;
        const dx = event.changedTouches[0].clientX - origin.x;
        const dy = event.changedTouches[0].clientY - origin.y;
        if (Date.now() - origin.time > 800 || dx < 70 || dx < Math.abs(dy) * 2)
          return;
        event.preventDefault();
        suppressPageClickUntil.current = Date.now() + 400;
        back();
      }}
      onClickCapture={(event) => {
        if (event.detail > 0 && Date.now() < suppressPageClickUntil.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressPageClickUntil.current = 0;
        }
      }}
    >
      <div className="mx-auto w-full min-w-0 max-w-[1600px] px-[clamp(4px,1vw,12px)] pb-20 pt-5">
        <header className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {showBack && (
              <Button
                aria-label="戻る"
                variant="ghost"
                size="icon"
                onClick={back}
                className="text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <ArrowLeft />
              </Button>
            )}
            <div className="grid size-10 place-items-center rounded-xl bg-cyan-400 text-xl font-black text-paper">
              R
            </div>
            <div>
              <p className="text-lg font-bold tracking-[.12em]">REIN</p>
              <p className="text-xs text-slate-400">{area === "nar" ? "地方競馬" : "中央競馬"}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {free
              ? <a href={MEMBER_PLANS_URL} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-cyan-300 px-3 text-sm font-bold text-paper hover:bg-cyan-200">会員版へ</a>
              : <a href={`/dictionary?area=${area}`} className="inline-flex min-h-11 items-center rounded-xl border border-cyan-300/30 px-3 text-sm font-bold text-cyan-200 hover:bg-cyan-300/10">辞典</a>}
            <Button
              aria-label={
                data ? "最新の馬体重・馬場・オッズで再分析" : "開催情報を更新"
              }
              variant="ghost"
              size="icon"
              onClick={() => {
                if (data) void analyze({ raceId: data.race.raceId });
                else void loadSchedule(scheduleDay);
              }}
              disabled={loading}
              className="text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <RefreshCw className={loading ? "animate-spin" : ""} />
            </Button>
            {free && <Badge className="hidden border-cyan-400/25 bg-cyan-400/10 text-cyan-300 sm:inline-flex">無料版</Badge>}
            <ReinMenu area={area} free={free} />
          </div>
        </header>
        {!free && <UpdateNotice />}
        {error && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">
              {failedRace ? `${Number(failedRace.slice(-2))}Rを開けませんでした：${error}` : error}
            </span>
            {failedRace && (
              <Button
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={() => void analyze({ raceId: failedRace })}
                className="border-rose-300/40 bg-transparent text-rose-100 hover:bg-rose-400/20"
              >
                再取得
              </Button>
            )}
          </div>
        )}
        {data && refreshing && (
          <p className="mb-3 flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/5 p-3 text-sm text-cyan-100">
            <RefreshCw className="size-4 shrink-0 animate-spin" />
            <span className="min-w-0 break-words">
              {data.race.updated}の情報を表示中です。最新の情報を計算しており、まもなく自動で切り替わります。
            </span>
          </p>
        )}
        {data?.warnings?.map((warning) => (
          <p
            key={warning}
            className="mb-3 rounded-xl border border-amber-400/30 p-3 text-sm text-amber-200"
          >
            {warning}
          </p>
        ))}

        {!venue && !data && (
          <VenueScreen
            area={area}
            free={free}
            schedule={schedule}
            day={scheduleDay}
            loading={loading}
            onSelect={(item) => {
              setError("");
              setFailedRace(null);
              setVenue(item);
            }}
            historicalDate={historicalDate}
            onOpenRace={(raceId) => {
              const owner = schedule?.venues.find((item) => item.races.some((race) => race.raceId === raceId));
              if (!owner) return;
              setError("");
              setFailedRace(null);
              setVenue(owner);
              void analyze({ raceId });
              window.scrollTo({ top: 0, behavior: "auto" });
            }}
            showCalendar={showCalendar}
            onCalendar={() => {
              setShowCalendar(true);
              setHistoricalDate("");
              setSchedule(null);
              setVenue(null);
              cancelAnalysis();
              setData(null);
            }}
            onSelectHistorical={(date, item) => {
              setHistoricalDate(date);
              setShowCalendar(false);
              setScheduleDay("today");
              setSchedule({ dateLabel: date + "の開催", updatedAt: new Date().toISOString(), venues: [item] });
              setVenue(item);
              cancelAnalysis();
              setData(null);
            }}
            onDate={(date) => {
              setHistoricalDate(date);
              setShowCalendar(false);
              setSchedule(null);
              setVenue(null);
              cancelAnalysis();
              setData(null);
              setScheduleDay("today");
            }}
            onDay={(day) => {
              if (day === scheduleDay && !historicalDate && !showCalendar) return;
              setShowCalendar(false);
              setHistoricalDate("");
              setSchedule(null);
              setVenue(null);
              cancelAnalysis();
              setData(null);
              setScheduleDay(day);
            }}
          />
        )}
        {!venue && !data && children}
        {venue && !data && (
          <RaceScreen venue={venue} day={historicalDate ? "past" : scheduleDay} loading={loading} onAnalyze={analyze} />
        )}
        {data && (
          <>
          {!free && !historicalDate && scheduleDay === "today" && !data.review?.isFinished && typeof data.race.startsAt === "number" && data.race.startsAt > Date.now()
            && <ReinPushWatch raceId={data.race.raceId} date={new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)} />}
          <nav aria-label="前後のレースへ移動" className="mb-4 flex items-center gap-2 rounded-2xl border border-slate-700 bg-panel p-2 sm:p-3">
            <Button
              variant="outline"
              disabled={loading || !previousRace}
              onClick={() => navigateRace(previousRace)}
              aria-label={previousRace ? `前のレース・${previousRace.number}R` : "前のレースはありません"}
              className="min-h-11 min-w-24 shrink-0 border-slate-600 bg-transparent text-slate-100 hover:bg-slate-800"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              {previousRace ? `${previousRace.number}R` : "前のレース"}
            </Button>
            <span className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-cyan-200">
              {detailVenue?.name} {currentRaceIndex >= 0 ? `${orderedRaces[currentRaceIndex].number}R` : ""}
            </span>
            <Button
              variant="outline"
              disabled={loading || !nextRace}
              onClick={() => navigateRace(nextRace)}
              aria-label={nextRace ? `次のレース・${nextRace.number}R` : "次のレースはありません"}
              className="min-h-11 min-w-24 shrink-0 border-slate-600 bg-transparent text-slate-100 hover:bg-slate-800"
            >
              {nextRace ? `${nextRace.number}R` : "次のレース"}
              <ChevronRight aria-hidden="true" className="size-4" />
            </Button>
          </nav>
          <AnalysisScreen
            data={data}
            activeHorse={activeHorse}
            danger={danger}
            loading={loading}
            onRetry={() => void analyze({ raceId: data.race.raceId })}
            onBack={back}
            onHorse={(horse) =>
              setActiveHorse((current) =>
                current?.number === horse.number ? null : horse,
              )
            }
          />
          </>
        )}
      </div>
    </main>
    </FreeModeContext.Provider>
  );
}

function VenueScreen({
  area,
  free = false,
  schedule,
  day,
  loading,
  onSelect,
  onDay,
  historicalDate,
  onDate,
  showCalendar,
  onCalendar,
  onSelectHistorical,
  onOpenRace,
}: {
  area: "jra" | "nar";
  free?: boolean;
  schedule: Schedule | null;
  day: ScheduleDay;
  loading: boolean;
  historicalDate: string;
  onSelect: (venue: Venue) => void;
  onDay: (day: ScheduleDay) => void;
  onDate: (date: string) => void;
  showCalendar: boolean;
  onCalendar: () => void;
  onSelectHistorical: (date: string, venue: Venue) => void;
  onOpenRace: (raceId: string) => void;
}) {
  if (free) return <FreeVenueScreen area={area} schedule={schedule} loading={loading} onSelect={onSelect} />;
  return (
    <>
      <section className="mb-5 rounded-2xl border border-slate-700 bg-gradient-to-br from-panel-2 to-panel p-5">
        <div className="mb-4 grid grid-cols-3 gap-2 rounded-xl bg-black/20 p-1" data-no-swipe>
          {(["today", "tomorrow"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onDay(value)}
              aria-pressed={!historicalDate && day === value}
              className={`rounded-lg px-4 py-2 text-sm font-bold transition ${!historicalDate && day === value ? "bg-cyan-300 text-paper" : "text-slate-400 hover:text-white"}`}
            >
              {value === "today" ? "今日" : "明日"}
            </button>
          ))}
          <button type="button" onClick={onCalendar} aria-pressed={showCalendar}
            className={"rounded-lg px-3 py-2 text-sm font-bold transition " + (showCalendar ? "bg-emerald-300 text-paper" : "text-slate-400 hover:text-white")}>
            開催一覧
          </button>
        </div>
        {!showCalendar && (
          <details className="mb-4 text-sm text-slate-300" data-no-swipe>
            <summary className="cursor-pointer">日付を直接指定</summary>
            <input type="date" value={historicalDate} min={new Date(Date.now()+9*3600_000-365*86400_000).toISOString().slice(0,10)} max={new Date(Date.now()+9*3600_000).toISOString().slice(0,10)} onChange={(event) => onDate(event.target.value)} className="mt-3 rounded-lg border border-slate-600 bg-paper px-3 py-2 text-white" />
          </details>
        )}
        <p className="text-sm font-semibold text-cyan-300">{showCalendar ? "過去1年" : historicalDate ? "過去開催" : day === "today" ? "本日" : "明日"}の{area === "nar" ? "地方" : "中央"}競馬</p>
        <h1 className="mt-1 text-2xl font-black">{showCalendar ? "開催一覧から選択" : "開催場を選択"}</h1>
        <p className="mt-2 text-sm text-slate-400">
          {schedule?.dateLabel || `${historicalDate ? "過去" : day === "today" ? "本日" : "明日"}の開催情報を取得中`}
        </p>
      </section>
      {showCalendar ? (
        <RaceCalendar area={area} selectedDate={historicalDate} onSelect={onSelectHistorical} />
      ) : loading && !schedule ? (
        <div className="grid min-h-56 place-items-center rounded-2xl border border-slate-800 bg-panel">
          <RefreshCw className="size-8 animate-spin text-cyan-300" />
        </div>
      ) : schedule?.venues.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schedule.venues.map((item) => (
            <button
              key={item.eventId}
              onClick={() => onSelect(item)}
              className="group rounded-2xl border border-slate-700 bg-panel p-5 text-left transition hover:-translate-y-0.5 hover:border-cyan-400/60 hover:bg-panel-2"
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-semibold tracking-widest text-cyan-300">
                    {area.toUpperCase()}
                  </p>
                  <h2 className="mt-1 text-3xl font-black">{item.name}</h2>
                </div>
                <ChevronRight className="text-slate-500 transition group-hover:translate-x-1 group-hover:text-cyan-300" />
              </div>
              <div className="mt-6 flex items-end justify-between">
                <div>
                  <p className="text-xs text-slate-500">次レース</p>
                  <p className="text-xl font-bold">
                    {item.nextRace > 12
                      ? "本日の発走予定なし"
                      : `${item.nextRace}R`}{" "}
                    <span className="text-sm font-normal text-slate-400">
                      {item.nextStart}
                    </span>
                  </p>
                </div>
                <Badge className="bg-cyan-400/10 text-cyan-300">
                  全{item.races.length}R
                </Badge>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-700 bg-panel p-8 text-center text-slate-400">
          {day === "today" ? "本日" : "明日"}の{area.toUpperCase()}開催はありません
        </div>
      )}
      {/* 今日はお気に入りの出走も「これからの狙い目レース」の一覧に入る。明日はオッズが無いので、お気に入りだけ出す。 */}
      {!showCalendar && !historicalDate && day === "tomorrow" && <FavoriteEntries league={area} day={day} onOpen={onOpenRace} />}
      {!showCalendar && !historicalDate && area === "jra" && <Fold id="baba-biyori" title="🌤️ 馬場日和（JRA全10場の天気と馬場）" hint="開催場の馬場状態・クッション値・含水率と、レースごとの発走時刻の天気" className="mt-5">
        <BabaBiyori embedded />
      </Fold>}
      {!showCalendar && !historicalDate && day === "today" && <RaceFinder league={area} onOpen={onOpenRace} />}
      {!showCalendar && !historicalDate && day === "today" && <Fold id={`reference-results-${area}`} title="📊 本日のREIN参考買い目 的中結果" hint="発走前に保存した参考買い目を、確定結果と照合します" className="mt-5 [&>div>section]:mt-0 [&>div>section]:border-0">
        <ReferenceResultsBoard league={area} onOpen={onOpenRace} />
      </Fold>}
      {!showCalendar && <PerformanceDashboard league={area} />}
    </>
  );
}

function FreeVenueScreen({
  area,
  schedule,
  loading,
  onSelect,
}: {
  area: "jra" | "nar";
  schedule: Schedule | null;
  loading: boolean;
  onSelect: (venue: Venue) => void;
}) {
  const label = area === "nar" ? "地方" : "中央";
  const other = area === "nar" ? { href: "/free/jra", label: "中央" } : { href: "/free/nar", label: "地方" };
  const venue = schedule?.venues[0];
  return (
    <>
      <section className="mb-5 rounded-2xl border border-cyan-300/30 bg-gradient-to-br from-panel-2 to-panel p-5" data-testid="free-intro">
        <p className="text-sm font-semibold text-cyan-300">REIN 無料版・ログイン不要</p>
        <h1 className="mt-1 text-2xl font-black">本日の無料公開（{label}競馬）</h1>
        <p className="mt-2 text-sm leading-6 text-slate-300">
          毎日、{label}競馬の1場を選んで、全レースを会員版と同じ画面で公開しています（重賞のある場は会員版のみ）。
        </p>
        <p className="mt-1 text-xs text-slate-400">{schedule?.dateLabel || "本日の開催情報を取得中"}</p>
      </section>
      {loading && !schedule ? (
        <div className="grid min-h-56 place-items-center rounded-2xl border border-slate-800 bg-panel">
          <RefreshCw className="size-8 animate-spin text-cyan-300" />
        </div>
      ) : venue ? (
        <button
          onClick={() => onSelect(venue)}
          className="group w-full rounded-2xl border border-cyan-400/60 bg-panel p-5 text-left transition hover:-translate-y-0.5 hover:bg-panel-2"
        >
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-widest text-cyan-300">本日の無料公開場</p>
              <h2 className="mt-1 text-3xl font-black">{venue.name}</h2>
            </div>
            <ChevronRight className="text-cyan-300 transition group-hover:translate-x-1" />
          </div>
          <div className="mt-6 flex items-end justify-between">
            <div>
              <p className="text-xs text-slate-500">次レース</p>
              <p className="text-xl font-bold">
                {venue.nextRace > 12 ? "本日の発走予定なし" : `${venue.nextRace}R`}{" "}
                <span className="text-sm font-normal text-slate-400">{venue.nextStart}</span>
              </p>
            </div>
            <Badge className="bg-cyan-400/10 text-cyan-300">全{venue.races.length}R 無料</Badge>
          </div>
        </button>
      ) : schedule ? (
        <div className="rounded-2xl border border-slate-700 bg-panel p-8 text-center text-slate-300">
          <p>本日の{label}競馬の開催はありません。</p>
          <a href={other.href} className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline">{other.label}競馬の無料公開を見る →</a>
        </div>
      ) : null}
      <a href={other.href} className="mt-4 block rounded-2xl border border-slate-700 bg-panel p-4 text-sm font-bold text-slate-200 hover:border-cyan-400/60">
        {other.label}競馬の本日の無料公開も見る →
      </a>
      <FreeLocked className="mt-5" title="ほかの場・明日の予想・過去の開催" text="会員版では、重賞を含むその日の全場・全レースに加えて、明日の予想、過去1年の開催、レース検索、オッズの動き一覧、成績、お気に入りが使えます。" />
    </>
  );
}

function RaceScreen({
  venue,
  day,
  loading,
  onAnalyze,
}: {
  venue: Venue;
  day: ScheduleDay | "past";
  loading: boolean;
  onAnalyze: (race: Pick<Race, "raceId">) => void;
}) {
  return (
    <>
      <section className="mb-5 flex items-end justify-between rounded-2xl border border-slate-700 bg-gradient-to-br from-panel-2 to-panel p-5">
        <div>
          <p className="text-sm font-semibold text-cyan-300">開催場</p>
          <h1 className="mt-1 text-3xl font-black">{venue.name}</h1>
          <p className="mt-2 text-sm text-slate-400">
            {day === "tomorrow"
              ? "前日出走表による暫定予想です。人気・オッズ・馬体重・馬場は当日に更新します"
              : day === "past"
                ? "過去レースの全着順と出走馬を表示します。予想評価は参考再計算です"
                : "発走前は予想、確定後は着順・予想印・買い目を照合できます"}
          </p>
        </div>
        <Badge className="bg-white/10 text-white">
          {venue.races.length}レース
        </Badge>
      </section>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {venue.races.map((race) => (
          <button
            key={race.raceId}
            onClick={() => onAnalyze(race)}
            disabled={loading}
            className={`rounded-2xl border p-4 text-left transition hover:border-cyan-400/60 ${race.status === "次レース" ? "border-cyan-400/60 bg-cyan-400/10" : "border-slate-700 bg-panel"}`}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-xl bg-white text-lg font-black text-paper">
                  {race.number}R
                </span>
                <div>
                  <p className="font-bold">{race.title}</p>
                  <p className="mt-1 line-clamp-1 text-xs text-slate-500">
                    {race.course}
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 text-slate-500" />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <span className="flex items-center gap-1 text-sm text-slate-300">
                <Clock3 className="size-4" />
                {race.start}
              </span>
              <Badge
                className={
                  race.status === "次レース"
                    ? "bg-cyan-300 text-paper"
                    : race.status === "確定"
                      ? "bg-emerald-400/10 text-emerald-300"
                      : "bg-amber-400/10 text-amber-300"
                }
              >
                {race.status === "確定" ? "確定・復習" : race.status}
              </Badge>
            </div>
          </button>
        ))}
      </div>
    </>
  );
}

const venueTraits: Record<string, string> = {
  札幌: "小回りで直線は短め。平坦で、器用さと好位で運ぶ力が重要。",
  函館: "小回り・直線短め。コーナーで動ける機動力と持続力を重視。",
  福島: "小回りで高低差があり、早めに動ける持続力とコーナー適性が鍵。",
  新潟: "広いコース。外回りは長い直線、内回りは位置取りと持続力が重要。",
  東京: "直線が長く坂もある。末脚の持続力と直線での加速力を重視。",
  中山: "小回りで起伏が大きい。器用さ、位置取り、急坂をこなす力が重要。",
  中京: "左回りで直線に坂がある。持続力と坂を越えて伸びる力を重視。",
  京都: "3〜4コーナーの坂が特徴。下りから加速し、脚を長く使える馬が有利。",
  阪神: "直線に坂がある。外回りは末脚、内回りは位置取りと持続力を重視。",
  小倉: "小回りで平坦。先行力、コーナー加速、ロスなく運ぶ器用さが重要。",
};

function courseGuide(race: Analysis["race"]) {
  if (race.league === "nar") return {
    venue: race.title.split(" ")[0],
    venueTrait: race.course.startsWith("ばんえい") ? "ばんえいは平地競走とは別の競技条件です。平地のペース・コーナー補正は使用しません。" : "地方の競馬場別履歴を使用。場コードで区別し、中央のコース補正は適用しません。",
    distanceTrait: `今回の距離：${race.course}。取得済みの同距離帯の履歴を比較します。`,
    layout: `馬場：${race.condition || "未発表"}。`,
  };
  const venue = Object.keys(venueTraits).find((name) => race.title.includes(name));
  const distance = +(race.course.match(/(\d{3,4})m/)?.[1] || 0);
  const distanceTrait = distance <= 1200
    ? "短距離：序盤の加速、先行力、スピードの持続が中心。"
    : distance <= 1400
      ? "1400m前後：短距離の速さに加え、折り合いと終盤の持続力も必要。"
      : distance <= 1600
        ? "マイル：位置取り、折り合い、直線の加速力のバランスが重要。"
        : distance <= 1800
          ? "1800m前後：コーナー運びと折り合い、長く脚を使う力を重視。"
          : distance <= 2000
            ? "2000m前後：先行力・持続力・スタミナの総合力が問われる。"
            : distance <= 2400
              ? "中長距離：折り合い、スタミナ、仕掛けどころへの対応が重要。"
              : "長距離：スタミナと折り合いを最優先。瞬発力だけでなく持続力が必要。";
  const layout = [
    race.course.includes("左") ? "左回り" : race.course.includes("右") ? "右回り" : "",
    race.course.includes("外") ? "外回り" : race.course.includes("内") ? "内回り" : "",
    race.course.startsWith("芝") ? "芝" : race.course.startsWith("ダート") ? "ダート" : "",
  ].filter(Boolean).join("・");
  return {
    venue: venue || "コース",
    venueTrait: venue ? venueTraits[venue] : "当日のコース形状と脚質の相性を比較。",
    distanceTrait,
    layout: `${layout || race.course}。馬場は${race.condition || "未発表"}。`,
  };
}

function visibleVerdict(verdict: string | undefined) {
  return verdict || "候補";
}

function overallReady(data: Analysis) {
  return data.evaluation?.overall !== "held";
}

function roleReady(data: Analysis) {
  return data.evaluation?.roleModel !== "unavailable";
}

function predictionIsComplete(data: Analysis) {
  return data.horses.length > 0 &&
    data.horses.every((horse) => typeof horse.weight === "number" && horse.weight > 0) &&
    data.horses.every((horse) => horse.odds !== null && horse.odds > 0 && horse.popularity > 0) &&
    data.evaluation?.roleModel === "ready" &&
    data.evaluation?.overall === "ready";
}

function RaceConfidenceCard({ confidence, nar = false, reference }: { confidence?: RaceConfidence | null; nar?: boolean; reference?:NarReference|null }) {
  const tone = confidence?.label === "かなり高い"
    ? "border-violet-400/35 bg-violet-400/[.07] text-violet-200"
    : confidence?.label === "高め"
      ? "border-emerald-400/35 bg-emerald-400/[.07] text-emerald-200"
      : confidence?.label === "標準"
        ? "border-cyan-400/30 bg-cyan-400/[.06] text-cyan-200"
        : "border-amber-400/30 bg-amber-400/[.06] text-amber-200";
  return (
    <Card className={`text-white ${tone}`}>
      <CardContent className="flex gap-3 p-4">
        <Target className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-400">上位3頭への評価集中度</p>
            {confidence ? (
              <Badge className="bg-white/10 text-current">{confidence.label}</Badge>
            ) : null}
          </div>
          {confidence ? (
            <>
              <p className="mt-1 font-bold">
                指数占有率 {confidence.sharePercent.toFixed(1)}%
              </p>
              <p className="mt-1 text-sm text-slate-300">{"REINの参考評価です。"}</p>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">{"的中や利益を保証するものではありません。"}</p>
            </>
          ) : (
            <>
              <p className="mt-1 font-bold text-slate-300">{nar ? reference ? reference.confidenceStatus==="adopted"?"算出対象外・評価不足":"評価保留" : "この保存予想は検証反映前" : "算出待ち"}</p>
              <p className="mt-1 text-sm text-slate-500">
                {nar ? reference ? "参考情報が不足している場合は判定を保留します。" : "過去の発走前予想は書き換えません。新しい検証は反映後の保存予想から適用します。" : "人気・オッズと市場差評価がそろうと表示します。"}
              </p>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// data.horses is already in overall-ranking order (market Top4 + legacy tail).
function overallRankOf(data: Analysis, horse: Horse) {
  return overallReady(data)
    ? data.horses.findIndex((item) => item.number === horse.number) + 1
    : null;
}

function AnalysisScreen({
  data,
  activeHorse,
  danger,
  loading,
  onRetry,
  onBack,
  onHorse,
}: {
  data: Analysis;
  activeHorse: Horse | null;
  danger: Horse | undefined;
  loading: boolean;
  onRetry: () => void;
  onBack: () => void;
  onHorse: (horse: Horse) => void;
}) {
  const free = useFreeMode();
  return <ReinCloudProvider enabled={!free && !!activeHorse}><AnalysisScreenContent key={data.race.raceId} data={data} activeHorse={activeHorse} danger={danger} loading={loading} onRetry={onRetry} onBack={onBack} onHorse={onHorse} /></ReinCloudProvider>;
}

function AnalysisScreenContent({ data, activeHorse, danger, loading, onRetry, onBack, onHorse }: {
  data: Analysis;
  activeHorse: Horse | null;
  danger: Horse | undefined;
  loading: boolean;
  onRetry: () => void;
  onBack: () => void;
  onHorse: (horse: Horse) => void;
}) {
  const free = useFreeMode();
  const [analysisTab, setAnalysisTab] = useState("newspaper");
  const [showAllHorses, setShowAllHorses] = useState(false);
  const favorites = useFavorites(data.race.league ?? "jra");
  const [historicalScenario, setHistoricalScenario] = useState<{id:PaceScenarioId;label:string;version:number}|null>(null);
  const analysisNav = useRef<HTMLDivElement>(null);
  const ticketDetails = useRef<HTMLDetailsElement>(null);
  const openTickets = () => {
    if (!ticketDetails.current) return;
    ticketDetails.current.open = true;
    requestAnimationFrame(() => ticketDetails.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const changeAnalysisTab = (tab: string) => {
    setAnalysisTab(tab);
    requestAnimationFrame(() => analysisNav.current?.scrollIntoView({ block: "start" }));
  };
  // 📖 このレースの取扱説明書：見る場所へ移動する（タブを切り替えるか、まとめの中の枠までスクロール）。
  const guideJump = (target: GuideTarget) => {
    const tabs: Partial<Record<GuideTarget, string>> = { comparison: "comparison", formation: "formation", review: "review" };
    if (tabs[target]) { changeAnalysisTab(tabs[target] as string); return; }
    setAnalysisTab("prediction");
    if (target === "graded") { const fold = document.querySelector<HTMLDetailsElement>('[data-fold="graded-history"]'); if (fold) fold.open = true; }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = target === "graded" ? document.querySelector('[data-fold="graded-history"]') : document.querySelector(`[data-guide-anchor="${target}"]`);
      el?.scrollIntoView({ block: "start", behavior: "smooth" });
    }));
  };
  const league = data.race.league === "nar" ? "nar" : "jra";
  const raceGuide = useMemo(() => free ? null : buildRaceGuide({
    league, horses: data.horses, picks: data.picks, tickets: data.tickets, ticketsHeld: data.evaluation?.tickets === "held",
    course: courseGuideFor(league, data.race.title, data.race.course), graded: league === "jra" && hasGradedRaceHistory(data.race), finished: data.review?.isFinished ?? false,
  }), [free, data, league]);
  const finishers = data.review?.finishers ?? [];
  const guide = courseGuide(data.race);
  const insights = raceInsights(data);
  const held = data.evaluation?.held ?? [];
  const rolesReady = roleReady(data);
  const rankingReady = overallReady(data);
  const completePrediction = predictionIsComplete(data);
  const listHorses = rankingReady
    ? data.horses
    : [...data.horses].sort((a, b) => a.number - b.number);
  const activeIndex = activeHorse ? listHorses.findIndex((horse) => horse.number === activeHorse.number) : -1;
  const shownHorses = showAllHorses || activeIndex >= PREVIEW_COUNT ? listHorses : listHorses.slice(0, PREVIEW_COUNT);
  const firstOrder = rolesReady ? roleOrder(data.horses, "first") : [];
  const firstRank = (horse: Horse) =>
    firstOrder.findIndex((item) => item.number === horse.number) + 1;
  const marketFavorites = data.horses.filter((horse) => horse.popularity === 1 && horse.odds !== null);
  const firstLeader = firstOrder[0];
  const marketAgrees = firstLeader && marketFavorites.some((horse) => horse.number === firstLeader.number);
  return (
    <div className={`race-wide -mx-1 border-y-2 px-1 pb-3 transition-colors sm:mx-0 sm:rounded-3xl sm:border-2 sm:p-4 ${completePrediction ? "border-emerald-400/70 bg-emerald-400/[.025]" : "border-amber-400/70 bg-amber-400/[.025]"}`}>
      <div ref={analysisNav} />
      <Tabs value={analysisTab} onValueChange={changeAnalysisTab} onSwipeBack={onBack}>
        <TabsList aria-label="レースの情報" className="sticky top-0 z-20 mb-0 grid h-auto min-h-12 w-full grid-cols-7 rounded-none border-b border-slate-700 bg-panel p-0 shadow-sm">
          {[["newspaper", "新聞"], ["prediction", "まとめ"], ["comparison", "比較"], ["formation", "展開"], ["detail", "各馬"], ["jockeys", "騎手"], ["review", "結果"]].map(([value, label]) => (
            <TabsTrigger key={value} value={value} className="min-h-12 rounded-none border-0 border-b-[3px] border-transparent px-0 text-[13px] font-bold data-[state=active]:border-cyan-300 sm:text-sm">{label}</TabsTrigger>
          ))}
        </TabsList>
      {held.length > 0 && (
        <section className="mb-4 rounded-xl border border-amber-400/30 bg-amber-400/[.07] p-3 text-sm text-amber-100">
          <div className="flex flex-wrap items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" />
            <div className="min-w-0 flex-1 space-y-1 break-words">
              {held.map((item) => (
                <p key={item}>{item}</p>
              ))}
              <p className="text-xs text-amber-200/70">
                出走表・馬情報・履歴は表示しています。保留中の評価は、推定値で補わずに取得後に表示します。
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={onRetry}
              className="border-amber-300/40 bg-transparent text-amber-100 hover:bg-amber-400/20"
            >
              <RefreshCw className={loading ? "animate-spin" : ""} />
              再取得
            </Button>
          </div>
        </section>
      )}
      {analysisTab !== "newspaper" && <section aria-label="レース情報" className="mb-4 rounded-2xl border border-slate-700 bg-gradient-to-br from-panel-2 to-panel p-4 text-white sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-cyan-300 sm:text-sm">
              {data.race.start}発走 ・ {data.race.updated}
            </p>
            {data.prediction && data.prediction.phase !== "prestart" && (
              <p className="mt-1 text-xs leading-5 text-amber-200">{data.prediction.label}</p>
            )}
            <h1 className="mt-1 break-words text-xl font-bold sm:text-3xl">
              {data.race.title}
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              {data.race.course}　{data.race.condition}
            </p>
            {data.race.league !== "nar" && <BabaBiyoriRaceStrip raceId={data.race.raceId} startsAt={data.race.startsAt} course={data.race.course} />}
          </div>
          <Badge className={`shrink-0 ${completePrediction ? "bg-emerald-300 text-emerald-950" : "bg-amber-300 text-amber-950"}`}>
            {completePrediction ? "完全" : "暫定"}
          </Badge>
        </div>
        <PredictionStatus data={data} complete={completePrediction} />
        {data.model && (
          <details className="mt-2 text-xs text-slate-400">
            <summary className="cursor-pointer py-1 font-semibold text-cyan-200">データの集計期間・予想の情報</summary>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 pb-1">
            <span className="font-semibold text-cyan-300">{data.race.league === "nar" ? data.model.release?.validatedRanking ? "地方専用・全量履歴 接続済み" : "地方の取得済み履歴・暫定版" : "8年履歴 接続済み"}</span>
            <span>
              {data.model.races.toLocaleString()}レース・
              {data.model.runners.toLocaleString()}走
            </span>
            {data.model.overallPolicy && <span>{data.model.overallPolicy}</span>}
            <span>{data.model.strategy}</span>
            <span>履歴：{data.model.dateFrom}〜{data.model.dateTo}</span>
            {data.model.markPolicy && <span>印：{data.model.markPolicy}</span>}
            {data.prediction ? <span>{data.prediction.label}</span> : <span>{data.model.snapshotPolicy}</span>}
          </div></details>
        )}
      </section>}
      <RaceResultStrip finished={data.review?.isFinished ?? false} finishers={finishers} horses={data.horses} picks={data.picks} tickets={data.tickets} payouts={data.review?.payouts}
        prestart={data.prediction?.source === "prestart"} free={free} onOpenResult={() => changeAnalysisTab("review")} />
        <TabsContent value="newspaper" className="-mx-1 -mt-2 sm:mx-0">
          <RaceNewspaper key={data.race.raceId} start={data.race.start} startsAt={data.race.startsAt} updated={data.race.updated} scratched={data.scratched}
            onHorse={(horse) => { if (activeHorse?.number !== horse.number) onHorse(horse); changeAnalysisTab("detail"); }}
            notice={completePrediction ? null : <div className="px-2.5 pb-2"><PredictionStatus data={data} complete={false} /></div>}
            input={{ race: data.race, picks: data.picks, horses: data.horses, tickets: data.tickets, ticketsHeld: data.evaluation?.tickets === "held", rolesReady, pace: data.pace, confidence: data.confidence?.label, kindLabel: raceGuide && raceGuide.kind !== "pending" ? raceGuide.label : null, free }} />
        </TabsContent>
        <TabsContent value="prediction">
      <section aria-label="レースの判断ガイド" className="mb-4 rounded-2xl border border-cyan-300/30 bg-panel p-4 text-white">
        <h2 className="text-lg font-bold">このレース、まずここを見る</h2>
        <p className="mt-2 text-sm text-cyan-100">{data.race.league === "nar" ? "近走の先行構成" : "展開の見立て"}：{data.pace.label}</p>
        <p className="mt-1 text-xs leading-5 text-slate-400">{data.pace.detail}</p>
        <div className="mt-3 rounded-lg border border-slate-700 bg-black/20 p-3" data-testid="market-model-comparison">
          <p className="text-xs font-semibold text-cyan-200">人気とREINの1着評価を照合</p>
          {rolesReady && firstLeader && marketFavorites.length ? (
            <>
              <p className="mt-1 text-sm font-medium text-white">
                {marketAgrees ? "人気とREINが一致" : "人気とREINの評価が異なる"}
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-300">
                1番人気：{marketFavorites.map((horse) => `${horse.number}番 ${horse.name}`).join("・")} ／ REINの1着最上位：{firstLeader.number}番 {firstLeader.name}（{firstLeader.popularity > 0 ? `${firstLeader.popularity}番人気` : "人気未確認"}）
              </p>
              <p className="mt-1 text-[11px] leading-5 text-slate-400">評価が異なること自体は期待値や的中率の優位性を意味しません。人気・着順適性・過去の根拠を見比べてください。</p>
            </>
          ) : (
            <p className="mt-1 text-xs text-amber-200">1番人気または1着適性が確認できないため、比較を保留しています。</p>
          )}
        </div>
        {rolesReady ? <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {([["first", "1着で評価", "勝ち切る候補を確認"], ["second", "2着で評価", "2着の相手選びに"], ["third", "3着で評価", "3着の相手選びに"]] as const).map(([role, label, hint]) => {
            const ordered = roleOrder(data.horses, role);
            const horse = ordered[0];
            const nextHorse = ordered[1];
            const roleReason = horse ? reasonViews(horse.roleReasons?.[role], 1)[0] : null;
            return horse ? <button key={role} type="button" onClick={() => { if (activeHorse?.number !== horse.number) onHorse(horse); changeAnalysisTab("detail"); }} className="min-h-20 rounded-xl border border-slate-700 p-3 text-left hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
              <span className="block text-xs text-cyan-200">{label}・適性最上位</span>
              <span className="mt-1 block font-bold">{horse.number}番 {horse.name}</span>
              <span className="mt-1 block text-xs text-slate-400">{horse.popularity > 0 ? `${horse.popularity}番人気` : "人気未確認"} ・ {hint}</span>
              {nextHorse && <span className="mt-1 block text-[11px] leading-4 text-slate-300">次点：{nextHorse.number}番 {nextHorse.name}</span>}
              {roleReason && <span className="mt-1 block text-[11px] leading-4 text-cyan-100">評価要因：{roleReason.label}</span>}
              {!roleReason && horse.positives?.[0] && <span className="mt-1 block text-[11px] leading-4 text-cyan-100">参考履歴：{horse.positives[0]}</span>}
              <span className="mt-1 block text-[11px] text-slate-400">詳しい根拠を見る →</span>
            </button> : null;
          })}
        </div> : <p className="mt-3 text-sm text-amber-200">着順適性は取得待ちです。保留中の評価を補って推奨することはありません。</p>}
        <p className="mt-3 text-xs leading-5 text-slate-400">各着順の最上位を個別に表示しています。同じ馬が複数の着順に出る場合があります。この並びは買い目ではありません。</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {([["prediction", free ? "まとめ" : "まとめ・買い目"], ["comparison", "馬を比較"], ["formation", "展開の根拠"], ["review", "答え合わせ"]] as const).map(([tab, label]) => <button key={tab} type="button" onClick={() => changeAnalysisTab(tab)} className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm hover:bg-white/5">{label}</button>)}
        </div>
      </section>
      <details className="mb-4 rounded-xl border border-slate-700 p-3 text-slate-200">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">馬場データ・オッズの変化を確認</summary>
        {free ? <FreeLocked className="mt-2" title="馬場データ・オッズの変化" text="クッション値・含水率の比較と、発売開始からのオッズの動きは会員版で見られます。" /> : <>
        <TrackReferencePanel key={data.race.raceId} race={data.race} />
        <OddsTrendPanel race={data.race} horses={data.horses} />
        </>}
      </details>
          {/* 結論（本命・対抗・穴と買い目）を先に、根拠の表はその下に置く。 */}
          <div data-guide-anchor="picks" className="scroll-mt-28" />
          <PickCards data={data} onHorse={onHorse}>
            {free && <FreeLocked className="mt-3" title="参考買い目（7券種・本線/対抗/穴）" text="REINの評価から作った単勝〜3連単の参考買い目は会員版で見られます。" />}
            {free ? <FreeLocked className="mt-3" title="狙い目ナビ・買い方タブ・自分の予想チェック" text="レースの型の判定、目的別の買い方と過去の成績、選んだ馬の見落としチェックは会員版で使えます。" /> : <>
              <RaceNavi league={data.race.league === "nar" ? "nar" : "jra"} horses={data.horses} main={data.picks?.main?.number} />
              <div data-guide-anchor="bets" className="scroll-mt-28" />
              <BetTabs league={data.race.league === "nar" ? "nar" : "jra"} horses={data.horses} main={data.picks?.main?.number} tickets={data.tickets} held={data.evaluation?.tickets === "held"} summary={<TicketSummary data={data} onOpen={openTickets} bare />} />
              <MyPickCheck horses={data.horses} marks={{ main: data.picks?.main?.number, rival: data.picks?.rival?.number, longshot: data.picks?.longshot?.number }} scratched={(data.scratched ?? []).map(s => s.number)} />
            </>}
          </PickCards>
        <div className="mb-5 mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <RaceConfidenceCard confidence={data.confidence} nar={data.race.league === "nar"} reference={data.narReference} />
          <Card className="border-slate-700 bg-panel text-white">
            <CardContent className="flex gap-3 p-4">
              <AlertTriangle className="text-rose-300" />
              <div>
                <p className="text-xs text-slate-400">{data.race.league==="nar"?"人気馬の慎重評価（参考）":"危険人気馬"}</p>
                <p className="font-bold">
                  {data.race.league === "nar" ? !data.narReference ? "この保存予想は検証反映前" : data.narReference.danger.status==="market-missing" ? "全頭の人気待ち" : data.narReference.danger.status==="held" ? "評価保留" : data.narReference.danger.status!=="adopted" ? "該当なし" : data.narReference.danger.numbers.length ? data.narReference.danger.numbers.map(n=>`${n} ${data.horses.find(h=>h.number===n)?.name??""}`).join("・") : "該当なし" : !rankingReady ? "評価保留" : danger ? `${danger.number} ${danger.name}` : "該当なし"}
                </p>
                <p className="mt-1 text-sm text-slate-400">
                  {!rankingReady ? "評価の取得後に表示します" : "REINの参考評価です。"}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
          {free ? <FreeLocked className="mb-4" title="このコースの傾向（枠の有利不利・1番人気の成績）" text="2019年からの同じコースの結果をもとに、内枠・外枠の有利不利と1番人気の成績を会員版で見られます。" />
            : <div data-guide-anchor="course" className="scroll-mt-28"><CourseTrend league={data.race.league === "nar" ? "nar" : "jra"} title={data.race.title} course={data.race.course} gates={data.horses} /></div>}
        <div id="race-condition-matrix" className="min-w-0 scroll-mt-28">
          <ConditionMatrix key={data.race.raceId} horses={data.horses} onHorse={(horse) => { if (activeHorse?.number !== horse.number) onHorse(horse); changeAnalysisTab("detail"); }} />
        </div>

          {!free && data.race.league !== "nar" && hasGradedRaceHistory(data.race) && <GradedTrends race={data.race} horses={data.horses} />}
          {hasGradedRaceHistory(data.race) && <Fold id="graded-history" defaultOpen title="重賞の過去傾向と展開" className="mb-5 scroll-mt-28 [&>div>section]:mb-0 [&>div>section]:border-0"><GradedRaceHistory race={data.race} onSimulate={(id,label)=>{setHistoricalScenario(old=>({id,label,version:(old?.version??0)+1}));changeAnalysisTab("formation");}} /></Fold>}
          <Fold id="popularity-forecast" title="今回の注目・人気パターン予測" hint="当日の傾向と過去の人気パターンの参考" className="mb-5 [&>div>section]:mb-0 [&>div>section]:border-0">
            <PopularityForecast key={data.race.raceId} horses={data.horses} race={data.race} rolesReady={rolesReady} finished={data.review?.isFinished ?? false} predictionSafe={patternPredictionSafe(data.prediction, data.race.startsAt, data.review?.isFinished ?? false)} onHorse={(horse) => { if (activeHorse?.number !== horse.number) onHorse(horse); changeAnalysisTab("detail"); }} />
          </Fold>
          <details className="my-4 rounded-xl border border-slate-700 bg-panel p-4">
            <summary className="cursor-pointer text-sm font-semibold">レース全体の分析・データ状況を見る</summary>
            <RaceIntelligence data={data} insights={insights} />
          </details>
          {!/ばんえい|障害/.test(data.race.course) && <AiPercentPanel horses={data.horses} league={data.race.league === "nar" ? "nar" : "jra"} rolesReady={rolesReady} />}
          <h2 data-guide-anchor="roles" className="mb-3 scroll-mt-28 text-lg font-bold">1〜3着適性</h2>
          {rolesReady ? (
            <RoleRankings horses={data.horses} onHorse={onHorse} />
          ) : (
            <HeldPanel text="着順別モデルの結果を取得できないため、着順適性ランキングを保留しています。" />
          )}
          <h2 className="mb-3 mt-6 text-lg font-bold">全頭の総合評価・馬の詳細</h2>
          <p className="mb-3 text-xs leading-5 text-slate-500">
            {rankingReady ? "総合評価＝1〜3着に来る力をまとめた、レース内の比較用の点（勝率ではありません）。本命は「1着に一番近い馬」（1着適性1位）なので、総合の1位と違うことがあります。" : "総合順位は保留中のため、馬番順で表示しています。"}
          </p>
          <div className="overflow-hidden rounded-2xl border border-slate-700 bg-panel">
            {shownHorses.map((horse, index) => {
              const expanded = activeHorse?.number === horse.number;
              return (
                <Fragment key={horse.number}>
                  <button
                    onClick={() => onHorse(horse)}
                    aria-expanded={expanded}
                    className={`grid w-full grid-cols-[28px_36px_minmax(0,1fr)_58px_20px] items-center gap-2 border-b border-slate-800 px-3 py-3 text-left transition sm:grid-cols-[32px_40px_minmax(0,1fr)_105px_60px_20px] ${expanded ? "bg-cyan-400/8" : "hover:bg-white/[.03]"}`}
                  >
                    <span className="text-center text-sm text-slate-500">
                      {rankingReady ? index + 1 : "－"}
                    </span>
                    <span className="grid size-8 place-items-center rounded-md bg-white font-bold text-slate-900">
                      {horse.number}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {markFor(horse, data.picks) && <span className="mr-1 text-amber-300">{markFor(horse, data.picks)}</span>}{horse.name}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {favorites.isHorse(horse.horseId) && <span className="mr-1 rounded bg-amber-300/15 px-1 text-[10px] text-amber-200">★注目馬</span>}
                        {favorites.isJockey(horse.jockeyId) && <span className="mr-1 rounded bg-cyan-300/15 px-1 text-[10px] text-cyan-200">★騎手</span>}
                        {[horse.style, visibleVerdict(horse.verdict)].filter(Boolean).join("・")}
                        <span className="hidden sm:inline">
                          　履歴 {horse.historySamples ?? 0}走 / 補正{" "}
                          {horse.historyAdjustment &&
                          horse.historyAdjustment > 0
                            ? "+"
                            : ""}
                          {horse.historyAdjustment ?? 0}
                        </span>
                      </p>
                    </div>
                    <p className="text-right text-lg font-black text-cyan-300">
                      {rankingReady ? (
                        <>
                          {horse.score}
                          <span className="text-xs text-slate-500">pt</span>
                        </>
                      ) : (
                        <span className="text-xs font-normal text-slate-500">保留</span>
                      )}
                    </p>
                    <span className="hidden text-right text-sm text-slate-400 sm:block">
                      {horse.popularity > 0 ? `${horse.popularity}人気` : "人気未発表"}
                    </span>
                    <ChevronRight
                      className={`size-4 text-slate-500 transition ${expanded ? "rotate-90 text-cyan-300" : ""}`}
                    />
                  </button>
                  {expanded && (
                    <div className="border-b border-slate-700 bg-panel p-3 sm:p-5">
                      <HorseDetails horse={horse} data={data} />
                    </div>
                  )}
                </Fragment>
              );
            })}
            <ShowAllToggle total={listHorses.length} expanded={shownHorses.length === listHorses.length} onToggle={() => {
              const expand = shownHorses.length !== listHorses.length;
              if (!expand && activeHorse && activeIndex >= PREVIEW_COUNT) onHorse(activeHorse);
              setShowAllHorses(expand);
            }} />
          </div>
          {rolesReady && data.model?.roleAdjustment && <p className="mt-3 rounded-lg border border-cyan-400/20 bg-cyan-400/5 p-3 text-xs leading-5 text-cyan-100">条件付き3着補助を試験採用中：阪神・良馬場では、2着への適性も参考に3着評価を補助しています。過去検証では改善傾向がありましたが、今後も成績を確認します。</p>}
          {rolesReady && <details className="mt-4 rounded-xl border border-slate-700 bg-panel p-4"><summary className="cursor-pointer text-sm font-semibold">人気とREINの評価差を見る</summary><MarketReinComparison data={data} horses={listHorses} /></details>}
          {rankingReady && <details className="mt-4 rounded-xl border border-slate-700 bg-panel p-4"><summary className="cursor-pointer text-sm font-semibold">総合評価の詳しい見方</summary><OverallAssessment data={data} insights={insights} onHorse={onHorse} /></details>}
          {!free && <details ref={ticketDetails} className="mt-5 scroll-mt-28 rounded-xl border border-slate-700 bg-panel p-4" data-testid="ticket-details">
            <summary className="cursor-pointer font-bold">参考買い目（7券種・本線/対抗/穴）を開く</summary>
            <div className="mt-4">
          {data.evaluation?.tickets === "held" && (
            <HeldPanel text={data.race.league === "nar" ? "着順適性と全頭の人気・単勝オッズが揃ってから、参考買い目を生成します。" : "買い目は保留中です。人気・着順別モデルの結果がそろってから生成します。"} />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {data.tickets.map((ticket) => (
              <Card
                key={ticket.type}
                className="border-slate-700 bg-panel text-white"
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">{ticket.type}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {ticket.tiers.map((item) => (
                    <div
                      key={item.group}
                      className="rounded-lg border border-slate-800 bg-black/10 p-3"
                    >
                      <div className="mb-2 flex justify-between">
                        <Badge className={groupStyle[item.group]}>
                          {item.group}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="border-slate-600 text-slate-300"
                        >
                          {item.points}点
                        </Badge>
                      </div>
                      <p className="font-mono text-xs leading-6 text-slate-200">
                        {compactSelections(item.selections).join(" / ") ||
                          "該当なし"}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
            </div>
          </details>}
        </TabsContent>
        <TabsContent value="comparison" forceMount className="data-[state=inactive]:hidden">
          <HorseComparison horses={data.horses} rolesReady={rolesReady} overallReady={rankingReady} dateFrom={data.model?.dateFrom} dateTo={data.model?.dateTo} league={data.race.league} onHorse={(horse) => { if (activeHorse?.number !== horse.number) onHorse(horse); changeAnalysisTab("detail"); }} />
          <details className="mt-4 rounded-xl border border-slate-700 bg-panel p-4"><summary className="cursor-pointer text-sm font-semibold">全頭の全項目を一覧で見る</summary><DetailedComparison data={data} horses={listHorses} /></details>
        </TabsContent>
        <TabsContent value="formation">
          <PaceScenarioExplorer picks={data.picks} initialScenario={historicalScenario?.id} historicalContext={historicalScenario?.label} key={`${data.race.raceId}:${historicalScenario?.version??0}`} roleReady={rolesReady} horses={data.horses} title={data.race.title} course={data.race.course} condition={data.race.condition} raceId={data.race.raceId} pace={data.pace.label} league={data.race.league} />
          <RaceDayTrends race={data.race} />
          <RaceShapeReference data={data} />
        </TabsContent>
        <TabsContent value="detail">
          <label className="mb-4 flex flex-wrap items-center gap-3 text-sm" data-no-swipe>
            馬を選ぶ
            <select aria-label="詳細を見る馬" value={activeHorse?.number ?? ""} onChange={(event) => { const horse = data.horses.find((item) => item.number === Number(event.target.value)); if (horse) onHorse(horse); }} className="min-h-11 max-w-full rounded-lg border border-slate-600 bg-panel-2 px-3">
              <option value="">選択してください</option>
              {[...data.horses].sort((a, b) => a.number - b.number).map((horse) => <option key={horse.number} value={horse.number}>{horse.number} {horse.name}</option>)}
            </select>
          </label>
          {activeHorse ? (
            <Card className="border-slate-700 bg-panel text-white">
              <CardContent className="p-5">
                <HorseDetails horse={activeHorse} data={data} />
              </CardContent>
            </Card>
          ) : (
            <div className="rounded-2xl border border-slate-700 bg-panel p-4">
              <p className="mb-3 text-sm text-slate-400">馬を選ぶと、当日情報・条件別成績・評価の根拠を確認できます。</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[...data.horses].sort((a, b) => a.number - b.number).map(horse => <button key={horse.number} type="button" onClick={() => onHorse(horse)} className="min-h-11 rounded-lg border border-slate-700 px-3 py-2 text-left text-xs text-slate-200"><span className="mr-2 font-bold text-cyan-200">{horse.number}</span>{horse.name}</button>)}</div>
            </div>
          )}
          {data.race.league !== "nar" && <details className="my-4 rounded-xl border border-slate-700 bg-panel p-4"><summary className="cursor-pointer text-sm font-semibold">条件別の参考ランキングを見る</summary><ConditionReferenceRankings data={data} /></details>}
      <section className="mb-5 rounded-2xl border border-cyan-400/20 bg-panel p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-widest text-cyan-300">コースガイド</p>
            <h2 className="mt-1 text-lg font-bold">{guide.venue}・この条件の特徴</h2>
          </div>
          <Badge className="bg-cyan-400/10 text-cyan-300">予想の前提</Badge>
        </div>
        <div className="mt-4 grid gap-2 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-black/10 p-3">
            <p className="text-xs font-semibold text-amber-300">競馬場</p>
            <p className="mt-1 text-sm leading-6 text-slate-300">{data.narReference?.conditions.find(c=>c.kind==="course")?.detail??data.jraReference?.conditions.find(c=>c.kind==="course")?.detail??guide.venueTrait}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-black/10 p-3">
            <p className="text-xs font-semibold text-emerald-300">距離</p>
            <p className="mt-1 text-sm leading-6 text-slate-300">{data.narReference?.conditions.find(c=>c.kind==="courseDistance")?.detail??data.jraReference?.conditions.find(c=>c.kind==="courseDistance")?.detail??guide.distanceTrait}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-black/10 p-3">
            <p className="text-xs font-semibold text-violet-300">今回の条件</p>
            <p className="mt-1 text-sm leading-6 text-slate-300">{`馬場：${data.race.condition || "未発表"}` }</p>
          </div>
        </div>


      </section>

        </TabsContent>
        <TabsContent value="jockeys">
          {free ? <FreeLocked title="騎手の成績・お気に入り騎手" text="出走する騎手の条件別成績と、お気に入り騎手の登録は会員版で使えます。" /> : <>
          <FavoriteJockeyPicker league={data.race.league ?? "jra"} horses={data.horses} />
          <JockeyProfiles key={data.race.raceId} title={data.race.title} course={data.race.course} league={data.race.league} horses={data.horses} dateFrom={data.model?.dateFrom} dateTo={data.model?.dateTo} />
          </>}
        </TabsContent>
        <TabsContent value="review">
          <PopularityResult horses={data.horses} finishers={data.review?.finishers ?? []} finished={data.review?.isFinished ?? false} />
          <RaceDayTrends race={data.race} />
      {data.review?.isFinished && (
        <section className="mb-4 rounded-2xl border border-emerald-400/30 bg-emerald-400/[.07] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold tracking-widest text-emerald-300">
                結果照合
              </p>
              <h2 className="mt-1 text-lg font-bold">全着順と予想を照合</h2>
            </div>
            <Badge className="bg-emerald-300 text-emerald-950">確定</Badge>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {finishers.map((finisher) => {
              const predicted = data.horses.find(
                (horse) => horse.number === finisher.number,
              );
              return (
                <button
                  key={finisher.finish}
                  onClick={() => predicted && onHorse(predicted)}
                  className="rounded-xl border border-emerald-400/20 bg-black/15 p-3 text-left"
                >
                  <p className="text-xs text-emerald-300">
                    {finisher.finish}着
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white font-bold text-slate-900">
                      {finisher.number}
                    </span>
                    <span className="truncate text-sm font-semibold">
                      {finisher.name}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    {predicted && roleFor(predicted.number, data.picks) && <span className="mr-1 font-bold text-white">{markFor(predicted, data.picks)}{roleFor(predicted.number, data.picks)}</span>}
                    {[predicted && overallRankOf(data, predicted) ? `総合${overallRankOf(data, predicted)}位` : "",
                      predicted && rolesReady ? `1着適性${firstRank(predicted)}位` : ""].filter(Boolean).join("・")}
                  </p>
                </button>
              );
            })}
          </div>
          {data.review.payouts?.length ? (
            <div className="mt-5 border-t border-emerald-400/20 pt-4">
              <div className="mb-3 flex items-end justify-between">
                <h3 className="font-bold">払戻金</h3>
                <span className="text-[11px] text-slate-500">100円あたり</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.review.payouts.map((item, index) => (
                  <div
                    key={`${item.type}-${item.selection}-${index}`}
                    className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-slate-700/70 bg-black/15 px-3 py-2 text-sm"
                  >
                    <span className="text-xs font-semibold text-emerald-300">
                      {item.type}
                    </span>
                    <span className="font-mono font-semibold text-slate-200">
                      {item.selection}
                    </span>
                    <span className="text-right font-bold text-white">
                      {item.payout.toLocaleString("ja-JP")}円
                      {item.popularity ? (
                        <small className="ml-1 font-normal text-slate-500">
                          {item.popularity > 0 ? `${item.popularity}人気` : "人気未発表"}
                        </small>
                      ) : null}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      )}
          {!data.review?.isFinished && <HeldPanel text="確定結果の取得後に、全着順と保存した予想を比較できます。" />}
          {free ? <FreeLocked className="mt-4" title="保存した予想の答え合わせ" text="発走前に保存したREINの予想と確定結果の照合は会員版で見られます。" /> : <PredictionJournal data={data} />}
        </TabsContent>
      </Tabs>
      <RaceGuideButton guide={raceGuide} raceKey={data.race.raceId} onJump={guideJump} />
    </div>
  );
}

type RaceInsights = {
  leaders: Horse[];
  styles: Array<{ label: string; count: number }>;
  roleLeaders: Array<{ label: string; horse: Horse; value: number }>;
  courseLeaders: Horse[];
  scoreGap: number;
  confidence: string;
  difficulty: string;
  oddsCoverage: number;
  weightCoverage: number;
  core: Horse[];
  rivals: Horse[];
  sleepers: Horse[];
};

function raceInsights(data: Analysis): RaceInsights {
  const horses = data.horses;
  // Overall-ranking order as delivered by the API (not the saturated legacy pt).
  const sorted = horses;
  const top = sorted[0];
  const second = sorted[1];
  const scoreGap = top && second ? Math.max(0, top.score - second.score) : 0;
  const styleGroups = [
    { label: "逃げ", match: (style: string) => style.includes("逃") },
    { label: "先行", match: (style: string) => style.includes("先") || style.includes("好位") },
    { label: "差し", match: (style: string) => style.includes("差") || style.includes("中団") },
    { label: "追込", match: (style: string) => style.includes("追") || style.includes("後方") },
  ];
  const styles = styleGroups.map(({ label, match }) => ({
    label,
    count: horses.filter((horse) => match(horse.style)).length,
  }));
  const roleKeys = [
    { label: "1着適性", key: "firstSuitability" as const },
    { label: "2着適性", key: "secondSuitability" as const },
    { label: "3着適性", key: "thirdSuitability" as const },
  ];
  const roleLeaders = roleReady(data)
    ? roleKeys.flatMap(({ label, key }) => {
        const role = key === "firstSuitability" ? "first" : key === "secondSuitability" ? "second" : "third";
        const horse = roleOrder(horses, role)[0];
        return horse ? [{ label, horse, value: horse[key] ?? 0 }] : [];
      })
    : [];
  const courseLeaders = [...horses]
    .sort((a, b) => horseParameters(b)[3].value - horseParameters(a)[3].value)
    .slice(0, 3);
  const oddsCoverage = horses.length
    ? Math.round((horses.filter((horse) => horse.odds !== null).length / horses.length) * 100)
    : 0;
  const weightCoverage = horses.length
    ? Math.round((horses.filter((horse) => Boolean(horse.weight)).length / horses.length) * 100)
    : 0;
  const confidence = scoreGap >= 8 ? "上位明確" : scoreGap >= 4 ? "上位やや優勢" : "接戦";
  const difficulty = scoreGap >= 8 && roleLeaders.filter((item) => item.horse.number === top?.number).length >= 2
    ? "比較的読みやすい"
    : scoreGap <= 2
      ? "混戦"
      : "標準";
  const core = sorted.slice(0, 2);
  const rivals = sorted.slice(2, 5);
  const sleepers = sorted
    .filter((horse) => horse.popularity >= 4 || horse.popularity <= 0)
    .sort((a, b) => {
      const aRole = Math.max(a.firstSuitability ?? 0, a.secondSuitability ?? 0, a.thirdSuitability ?? 0);
      const bRole = Math.max(b.firstSuitability ?? 0, b.secondSuitability ?? 0, b.thirdSuitability ?? 0);
      return bRole + horseParameters(b)[3].value - (aRole + horseParameters(a)[3].value);
    })
    .slice(0, 3);
  return {
    leaders: data.pace.leaders
      .map((number) => horses.find((horse) => horse.number === number))
      .filter((horse): horse is Horse => Boolean(horse)),
    styles,
    roleLeaders,
    courseLeaders,
    scoreGap,
    confidence: data.race.league === "nar" ? data.confidence?.label??"判定対象外" : confidence,
    difficulty: data.race.league === "nar" ? "判定保留" : difficulty,
    oddsCoverage,
    weightCoverage,
    core,
    rivals,
    sleepers,
  };
}

function RaceIntelligence({ data, insights }: { data: Analysis; insights: RaceInsights }) {
  return (
    <section className="mb-5">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest text-cyan-300">レース分析</p>
          <h2 className="mt-1 text-xl font-bold">レース情報ボード</h2>
        </div>
        <Badge className="bg-white/10 text-slate-300">判断材料</Badge>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <InfoPanel icon={<Layers3 className="size-5 text-amber-300" />} title="展開構成">
          <p className="font-bold text-white">{data.pace.label}</p>
          <p className="mt-1 text-sm leading-5 text-slate-400">{data.pace.detail}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {insights.styles.map((style) => (
              <Badge key={style.label} variant="outline" className="border-slate-700 text-slate-300">
                {style.label} {style.count}頭
              </Badge>
            ))}
          </div>
        </InfoPanel>
        <InfoPanel icon={<TrendingUp className="size-5 text-cyan-300" />} title="前で運ぶ候補">
          {insights.leaders.length ? insights.leaders.map((horse) => (
            <HorseLine key={horse.number} horse={horse} suffix={horse.style} />
          )) : <p className="text-sm text-slate-400">明確な先導役は未確定</p>}
        </InfoPanel>
        <InfoPanel icon={<Target className="size-5 text-emerald-300" />} title="着順適性トップ">
          {insights.roleLeaders.length ? insights.roleLeaders.map((item) => (
            <HorseLine key={item.label} horse={item.horse} prefix={item.label} suffix={`${item.value}pt`} />
          )) : <p className="text-sm text-slate-400">着順別モデルの結果を取得後に表示します</p>}
        </InfoPanel>
        <InfoPanel icon={<Database className="size-5 text-violet-300" />} title="当日データ">
          <DataCoverage label="オッズ" value={insights.oddsCoverage} />
          <DataCoverage label="馬体重" value={insights.weightCoverage} />
          <p className="mt-3 text-xs leading-5 text-slate-500">
            未発表項目は評価に混ぜず、取得後の再分析で更新します。
          </p>
          <PredictionDataStatus data={data} />
        </InfoPanel>
      </div>
    </section>
  );
}

function RaceShapeReference({ data }: { data: Analysis }) {
  const marketReady = roleReady(data) && data.horses.length > 0 && data.horses.every(
    (horse) => horse.popularity > 0 && horse.odds !== null && horse.odds > 0 &&
      typeof horse.firstProbability === "number" && Number.isFinite(horse.firstProbability) && horse.firstProbability >= 0,
  );
  const modelTotal = marketReady ? data.horses.reduce((sum, horse) => sum + (horse.firstProbability ?? 0), 0) : 0;
  const marketTotal = marketReady ? data.horses.reduce((sum, horse) => sum + 1 / (horse.odds ?? 1), 0) : 0;
  const bands = [
    { label: "1〜3番人気", min: 1, max: 3 },
    { label: "4〜6番人気", min: 4, max: 6 },
    { label: "7〜9番人気", min: 7, max: 9 },
    { label: "10番人気以下", min: 10, max: Infinity },
  ].map((band) => {
    const horses = data.horses.filter((horse) => horse.popularity >= band.min && horse.popularity <= band.max);
    return {
      ...band,
      horses,
      model: modelTotal > 0 ? 100 * horses.reduce((sum, horse) => sum + (horse.firstProbability ?? 0), 0) / modelTotal : 0,
      market: marketTotal > 0 ? 100 * horses.reduce((sum, horse) => sum + 1 / (horse.odds ?? 1), 0) / marketTotal : 0,
    };
  });

  return (
    <section className="mb-5">
      <div className="rounded-2xl border border-amber-400/20 bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-white">人気帯とREINの評価差</h2>
          <Badge className="bg-amber-300/10 text-amber-200">1着評価・参考</Badge>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-400">人気帯ごとの市場評価とREIN評価を比較します。</p>
        {marketReady && modelTotal > 0 && marketTotal > 0 ? (
          <div className="mt-4 space-y-3">
            {bands.filter((band) => band.horses.length).map((band) => {
              const difference = band.model - band.market;
              return (
                <div key={band.label} className={`rounded-xl border p-3 ${band.min === 10 && difference >= 3 ? "border-rose-400/40 bg-rose-400/[.06]" : "border-slate-700 bg-black/10"}`}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-bold text-white">{band.label} <span className="ml-1 text-xs font-normal text-slate-400">{band.horses.map((horse) => horse.number).join("・")}</span></span>
                    <span className={`shrink-0 text-xs font-bold ${difference >= 3 ? "text-rose-300" : difference <= -3 ? "text-sky-300" : "text-slate-400"}`}>
                      {difference >= 3 ? "市場より高評価" : difference <= -3 ? "市場より慎重" : "市場と近い"}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-300">
                    <div>REIN評価シェア <strong className="text-base text-white">{band.model.toFixed(1)}%</strong></div>
                    <div>市場シェア <strong className="text-base text-white">{band.market.toFixed(1)}%</strong></div>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-slate-700" aria-hidden="true"><div className="h-2 rounded-full bg-amber-400" style={{ width: `${Math.min(100, band.model)}%` }} /></div>
                </div>
              );
            })}
          </div>
        ) : <p className="mt-4 rounded-xl border border-slate-700 p-4 text-sm text-slate-400">モデル評価と全頭の単勝オッズが揃ってから表示します。</p>}
        <p className="mt-3 text-[11px] leading-5 text-slate-500">各帯の値は勝率・的中率ではなく、全出走馬の中での相対的な評価割合です。複勝圏確率や朝からのオッズ変化は算出していません。総合順位・買い目への加点はありません。</p>
      </div>
    </section>
  );
}

type ReferenceEntry = {
  horse: Horse;
  value: number;
  samples?: number;
  winRate?: number;
  top3Rate?: number;
};

function ConditionReferenceRankings({ data }: { data: Analysis }) {
  const horses = data.horses;
  const categories: Array<{
    title: string;
    condition: string;
    factor?: string;
    note: string;
  }> = [
    { title: "競馬場適性", condition: data.race.title.split(" ")[0], factor: "競馬場適性", note: "馬ごとの同競馬場履歴" },
    { title: "芝・ダート適性", condition: data.race.course.match(/^(芝|ダート|障害)/)?.[1] || "今回条件", factor: "芝ダ適性", note: "馬ごとの芝・ダート別履歴" },
    { title: "距離適性", condition: data.race.course.match(/\d{3,4}m/)?.[0] || "今回距離", factor: "距離適性", note: "近い距離帯の馬自身の履歴" },
    { title: "騎手傾向", condition: "騎手の過去履歴", factor: "騎手傾向", note: "今回の条件に限定しない騎手集計" },
  ];
  const historicalRows = categories.map((category) => ({
    ...category,
    entries: horses.flatMap((horse) => {
      const item = horse.parameterFactors?.find((factor) => factor.label === category.factor);
      return item ? [{ horse, value: item.impact, samples: item.samples, winRate: item.winRate, top3Rate: item.top3Rate }] : [];
    }).sort((a, b) => b.value - a.value || a.horse.number - b.horse.number).slice(0, 5),
  }));
  const paceEntries: ReferenceEntry[] = [...horses]
    .sort((a, b) => (b.paceAdjustment ?? 0) - (a.paceAdjustment ?? 0) || (a.earlyPosition ?? 99) - (b.earlyPosition ?? 99) || a.number - b.number)
    .slice(0, 5)
    .map((horse) => ({ horse, value: horse.paceAdjustment ?? 0 }));
  return (
    <section className="mb-5 rounded-2xl border border-violet-400/20 bg-panel p-4 text-white sm:p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-xs font-semibold tracking-widest text-violet-300">予想順位とは別表示</p>
          <h2 className="mt-1 text-xl font-bold">条件別参考ランキング</h2>
        </div>
        <Badge className="bg-violet-300/10 text-violet-200">参考情報</Badge>
      </div>
      <p className="mb-4 text-xs leading-5 text-slate-400">
        {data.race.title} ・ {data.race.course} ・ 馬場 {data.race.condition}。{data.race.league === "nar" ? "過去成績の参考評価です。" : "項目別の履歴評価と今回の展開補正を個別に表示します。総合順位・着順適性・買い目には反映しません。"}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {historicalRows.map((category) => (
          <ReferenceRankingCard
            key={category.title}
            title={category.title}
            condition={category.condition}
            note={category.note}
            entries={category.entries}
            historical
          />
        ))}
        {data.race.league !== "nar" && <ReferenceRankingCard
          title="脚質・展開"
          condition="今回の想定ペース"
          note="REINの展開補正順。履歴成績のランキングではありません"
          entries={paceEntries}
        />}
      </div>
      <p className="mt-3 text-[11px] leading-5 text-slate-500">
        履歴順位は各項目の補正値順です。母数が少ない馬は参考度が下がります。道悪別成績、枠順・頭数別成績、クラス別成績は個別順位に必要な根拠値を画面へ出せないため、ここでは表示していません。
      </p>
    </section>
  );
}

function ReferenceRankingCard({
  title,
  condition,
  note,
  entries,
  historical = false,
}: {
  title: string;
  condition: string;
  note: string;
  entries: ReferenceEntry[];
  historical?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-700/80 bg-black/10 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-slate-100">{title}</h3>
          <p className="mt-0.5 truncate text-[11px] text-slate-500">{condition}</p>
        </div>
        <span className="shrink-0 rounded-full bg-white/[.06] px-2 py-1 text-[10px] text-slate-400">{historical ? "履歴評価" : "今回の補正"}</span>
      </div>
      <p className="mt-2 min-h-8 text-[11px] leading-4 text-slate-500">{note}</p>
      {entries.length ? (
        <ol className="mt-2 divide-y divide-slate-800">
          {entries.map(({ horse, value, samples, winRate, top3Rate }, index) => (
            <li key={horse.number} className="flex items-center gap-2 py-2">
              <span className={`w-6 shrink-0 text-center text-sm font-black ${index === 0 ? "text-amber-300" : "text-slate-500"}`}>{index + 1}</span>
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white text-xs font-bold text-slate-900">{horse.number}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{horse.name}</p>
                <p className="truncate text-[10px] text-slate-500">{horse.jockey || "騎手未取得"} ・ {horse.popularity > 0 ? `${horse.popularity}人気` : "人気未発表"}</p>
              </div>
              <div className="shrink-0 text-right">
                {historical ? (
                  <>
                    <p className={`text-xs font-bold ${(value ?? 0) >= 0 ? "text-cyan-300" : "text-rose-300"}`}>{value > 0 ? "+" : ""}{value.toFixed(1)}</p>
                    <p className="text-[10px] text-slate-500">{samples === undefined ? "母数不明" : `${samples}走`} ・ 3着内{top3Rate === undefined ? "未集計" : `${top3Rate}%`}</p>
                    {samples !== undefined && samples < 5 && <p className="text-[10px] text-amber-200">{samples === 0 ? "履歴なし" : "履歴1〜4走"}</p>}
                  </>
                ) : (
                  <>
                    <p className={`text-xs font-bold ${value > 0 ? "text-cyan-300" : value < 0 ? "text-rose-300" : "text-slate-400"}`}>{value > 0 ? "+" : ""}{value}pt</p>
                    <p className="text-[10px] text-slate-500">{horse.style}</p>
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 rounded-lg bg-white/[.03] px-3 py-4 text-center text-xs text-slate-500">今回の出走馬に表示できる履歴データがありません</p>
      )}
    </div>
  );
}

function InfoPanel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-700 bg-panel p-4">
      <div className="mb-3 flex items-center gap-2">
        {icon}
        <h3 className="font-semibold text-slate-200">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function HorseLine({ horse, prefix, suffix }: { horse: Horse; prefix?: string; suffix?: string }) {
  return (
    <div className="flex items-center gap-2 border-t border-slate-800 py-2 first:border-t-0 first:pt-0">
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white text-sm font-bold text-slate-900">{horse.number}</span>
      <div className="min-w-0 flex-1">
        {prefix ? <p className="text-[11px] text-slate-500">{prefix}</p> : null}
        <p className="truncate text-sm font-semibold text-slate-200">{horse.name}</p>
      </div>
      {suffix ? <span className="shrink-0 text-xs text-cyan-300">{suffix}</span> : null}
    </div>
  );
}

function DataCoverage({ label, value }: { label: string; value: number }) {
  return (
    <div className="mb-3 last:mb-0">
      <div className="mb-1 flex justify-between text-xs"><span className="text-slate-400">{label}</span><span className="text-slate-200">{value}%</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${value}%` }} /></div>
    </div>
  );
}

function OverallAssessment({ data, insights, onHorse }: { data: Analysis; insights: RaceInsights; onHorse: (horse: Horse) => void }) {
  const list = (horses: Horse[], color: string) => (
    <div className="mt-3 flex flex-wrap gap-2">
      {horses.map((horse) => (
        <button key={horse.number} onClick={() => onHorse(horse)} className={`rounded-lg border px-3 py-2 text-left transition hover:-translate-y-0.5 ${color}`}>
          <span className="mr-2 font-black">{horse.number}</span>
          <span className="text-sm font-semibold">{horse.name}</span>
          <span className="ml-2 text-xs opacity-70">総合{overallRankOf(data, horse)}位</span>
        </button>
      ))}
    </div>
  );
  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-cyan-400/30 bg-gradient-to-br from-panel-2 via-panel to-panel">
      <div className="border-b border-cyan-400/15 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black">総合評価</h2>
          </div>
        </div>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-slate-300">
          {data.pace.label}想定。
          着順適性・コース相性・展開を別々に確認し、順位を固定せず候補を広く表示しています。
        </p>
      </div>
      <div className="grid gap-px bg-cyan-400/10 md:grid-cols-3">
        <div className="bg-panel p-5">
          <p className="text-sm font-bold text-cyan-300">軸候補</p>
          <p className="mt-1 text-xs text-slate-500">総合順位1・2位</p>
          {list(insights.core, "border-cyan-400/30 bg-cyan-400/10 text-cyan-100")}
        </div>
        <div className="bg-panel p-5">
          <p className="text-sm font-bold text-amber-300">相手候補</p>
          <p className="mt-1 text-xs text-slate-500">総合順位3〜5位</p>
          {list(insights.rivals, "border-amber-400/25 bg-amber-400/[.07] text-amber-100")}
        </div>
        <div className="bg-panel p-5">
          <p className="text-sm font-bold text-rose-300">注目候補</p>
          <p className="mt-1 text-xs text-slate-500">着順適性・コース評価から拾う馬</p>
          {list(insights.sleepers, "border-rose-400/25 bg-rose-400/[.07] text-rose-100")}
        </div>
      </div>
      <div className="grid gap-3 border-t border-cyan-400/15 p-5 sm:grid-cols-3 sm:p-6">
        {insights.courseLeaders.map((horse, index) => (
          <button key={horse.number} onClick={() => onHorse(horse)} className="flex items-center gap-3 rounded-xl border border-slate-700 bg-black/15 p-3 text-left hover:border-cyan-400/40">
            <span className="text-xs font-bold text-emerald-300">コース適性 {index + 1}位</span>
            <span className="grid size-7 place-items-center rounded-md bg-white text-sm font-bold text-slate-900">{horse.number}</span>
            <span className="min-w-0 truncate text-sm font-semibold">{horse.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function MarketReinComparison({ data, horses }: { data: Analysis; horses: Horse[] }) {
  const ranked = horses;
  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-violet-400/25 bg-panel">
      <div className="border-b border-slate-700 p-4 sm:p-5">
        <p className="text-xs font-semibold tracking-widest text-violet-300">市場 × REIN</p>
        <h2 className="mt-1 text-xl font-bold">人気と着順適性の比較</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">人気のコピーではなく、着順ごとにREINがどこを上げ下げしたかを一覧化。</p>
      </div>
      <MarketRankMap horses={data.horses} />
      <div className="grid gap-2 p-3 md:hidden">
        {ranked.map((horse) => (
          <div key={horse.number} className="rounded-xl border border-slate-700 bg-black/10 p-3">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-md bg-white font-bold text-slate-900">{horse.number}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{horse.name}</span>
              <span className="text-xs text-slate-400">{horse.popularity > 0 ? horse.popularity + "人気" : "人気未発表"}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(["firstSuitability","secondSuitability","thirdSuitability"] as const).map((key, i) => {
                const item=marketRoleComparison(horse,data.horses,key);
                return <div key={key} className="rounded-lg bg-white/[.04] p-2 text-center"><p className="text-[11px] text-slate-500">{i+1}着</p><p className="text-sm font-bold">REIN {item.reinRank}位</p><p className={"mt-1 text-[11px] font-semibold "+item.tone}>{item.label}</p></div>
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-black/20 text-xs text-slate-400"><tr><TableHead>馬</TableHead><TableHead>人気</TableHead><TableHead>1着</TableHead><TableHead>2着</TableHead><TableHead>3着</TableHead></tr></thead>
          <tbody>{ranked.map((horse)=><tr key={horse.number} className="border-t border-slate-800"><td className="p-3 font-semibold">{horse.number} {horse.name}</td><td className="p-3">{horse.popularity>0?horse.popularity+"位":"未発表"}</td>{(["firstSuitability","secondSuitability","thirdSuitability"] as const).map(key=>{const item=marketRoleComparison(horse,data.horses,key);return <td key={key} className="p-3"><span className="font-bold">REIN {item.reinRank}位</span><span className={"ml-2 text-xs font-semibold "+item.tone}>{item.label}</span></td>})}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function DetailedComparison({ data, horses }: { data: Analysis; horses: Horse[] }) {
  const ranked = horses;
  const rankingReady = overallReady(data);
  const rolesReady = roleReady(data);
  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-700 bg-panel">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-700 p-4 sm:p-5">
        <div>
          <p className="text-xs font-semibold tracking-widest text-cyan-300">全頭比較</p>
          <h2 className="mt-1 text-xl font-bold">全頭詳細比較</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            {data.model?.probabilityKind === "ranking-share" ? "地方の適性ptはレース内相対順位、％は未校正の評価シェアです。的中確率ではありません。" : "適性ptはレース内相対評価、確率は着順専用モデルの推定値です。"}
          </p>
        </div>
        <Badge className="bg-white/10 text-slate-300">全{horses.length}頭</Badge>
      </div>
      <div className="grid gap-2 p-3 md:hidden">
        {ranked.map((horse, index) => {
          const parameters = horseParameters(horse);
          return (
            <article key={horse.number} className="rounded-xl border border-slate-700 bg-black/10 p-3">
              <div className="flex items-center gap-3">
                <span className="w-8 text-center text-sm font-black text-cyan-300">{rankingReady ? `${index + 1}位` : "－"}</span>
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white font-black text-slate-900">{horse.number}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-slate-100">{horse.name}</p>
                  <p className="text-xs text-slate-500">
                    {horse.sex || "－"}{horse.age || "－"}・{horse.weightCarried ? `${horse.weightCarried}kg` : "斤量未取得"}・{horse.popularity > 0 ? `${horse.popularity}人気` : "人気未発表"}
                  </p>
                </div>
                {rankingReady ? <p className="text-xl font-black text-cyan-300">{horse.score}<span className="text-[10px] text-slate-500">pt</span></p> : null}
              </div>
              {rolesReady ? <div className="mt-3 grid grid-cols-3 gap-1.5">
                <CompactStat label={`1着・${roleRankOf(data.horses, horse, "firstSuitability")}位`} value={`${horse.firstSuitability ?? 0}pt`} sub={formatProbability(horse.firstProbability)} color="text-cyan-300" />
                <CompactStat label={`2着・${roleRankOf(data.horses, horse, "secondSuitability")}位`} value={`${horse.secondSuitability ?? 0}pt`} sub={formatProbability(horse.secondProbability)} color="text-amber-300" />
                <CompactStat label={`3着・${roleRankOf(data.horses, horse, "thirdSuitability")}位`} value={`${horse.thirdSuitability ?? 0}pt`} sub={formatProbability(horse.thirdProbability)} color="text-rose-300" />
              </div> : <p className="mt-3 text-xs text-slate-500">着順適性：保留中</p>}
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                <CompactStat label="コース" value={`${parameters[3].value}`} />
                <CompactStat label="近走" value={`${parameters[4].value}`} />
                <CompactStat label="展開" value={signedNumber(horse.paceAdjustment)} />
                <CompactStat label="履歴" value={signedNumber(horse.historyAdjustment)} sub={`${horse.historySamples ?? 0}走`} />
              </div>
              <p className="mt-3 rounded-lg bg-cyan-400/[.06] px-3 py-2 text-sm leading-5 text-slate-300">
                <span className="mr-1 font-semibold text-cyan-300">一言：</span>{horseMemo(horse, data)}
              </p>
            </article>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto md:block" data-no-swipe>
        <table className="min-w-[1180px] w-full border-collapse text-sm">
          <thead className="bg-black/20 text-xs text-slate-400">
            <tr>
              <TableHead sticky>総合</TableHead>
              <TableHead>馬</TableHead>
              <TableHead>性齢</TableHead>
              <TableHead>斤量</TableHead>
              <TableHead>人気</TableHead>
              <TableHead>単勝</TableHead>
              <TableHead>1着適性</TableHead>
              <TableHead>{data.model?.probabilityKind === "ranking-share" ? "1着評価シェア" : "1着確率"}</TableHead>
              <TableHead>2着適性</TableHead>
              <TableHead>{data.model?.probabilityKind === "ranking-share" ? "2着評価シェア" : "2着確率"}</TableHead>
              <TableHead>3着適性</TableHead>
              <TableHead>{data.model?.probabilityKind === "ranking-share" ? "3着評価シェア" : "3着確率"}</TableHead>
              <TableHead>コース</TableHead>
              <TableHead>近走</TableHead>
              <TableHead>展開補正</TableHead>
              <TableHead>履歴補正</TableHead>
              <TableHead>履歴母数</TableHead>
            </tr>
          </thead>
          <tbody>
            {ranked.map((horse, index) => {
              const parameters = horseParameters(horse);
              return (
                <tr key={horse.number} className="border-t border-slate-800 hover:bg-white/[.025]">
                  <TableCell sticky>
                    <span className="font-black text-cyan-300">{rankingReady ? `${index + 1}位` : "－"}</span>
                    {rankingReady ? <span className="ml-1 text-xs text-slate-500">{horse.score}pt</span> : null}
                  </TableCell>
                  <TableCell>
                    <span className="mr-2 inline-grid size-7 place-items-center rounded-md bg-white font-bold text-slate-900">{horse.number}</span>
                    <span className="font-semibold text-slate-100">{horse.name}</span>
                  </TableCell>
                  <TableCell>{horse.sex || "－"}{horse.age || "－"}</TableCell>
                  <TableCell>{horse.weightCarried ? `${horse.weightCarried}kg` : "未取得"}</TableCell>
                  <TableCell>{horse.popularity > 0 ? `${horse.popularity}人気` : "未発表"}</TableCell>
                  <TableCell>{horse.odds === null ? "未発表" : `${horse.odds}倍`}</TableCell>
                  {rolesReady ? (
                    <>
                      <RoleCell value={horse.firstSuitability ?? 0} rank={roleRankOf(data.horses, horse, "firstSuitability")} />
                      <ProbabilityCell value={horse.firstProbability} />
                      <RoleCell value={horse.secondSuitability ?? 0} rank={roleRankOf(data.horses, horse, "secondSuitability")} />
                      <ProbabilityCell value={horse.secondProbability} />
                      <RoleCell value={horse.thirdSuitability ?? 0} rank={roleRankOf(data.horses, horse, "thirdSuitability")} />
                      <ProbabilityCell value={horse.thirdProbability} />
                    </>
                  ) : (
                    [0, 1, 2, 3, 4, 5].map((cell) => <TableCell key={cell}>保留</TableCell>)
                  )}
                  <TableCell>{parameters[3].value}pt</TableCell>
                  <TableCell>{parameters[4].value}pt</TableCell>
                  <SignedCell value={horse.paceAdjustment} />
                  <SignedCell value={horse.historyAdjustment} />
                  <TableCell>{horse.historySamples ? `${horse.historySamples}走` : "0走"}</TableCell>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Same ordering as the API's card selection (probability, ties keep overall order).
function roleRankOf(
  horses: Horse[],
  horse: Horse,
  key: "firstSuitability" | "secondSuitability" | "thirdSuitability",
) {
  const role = key === "firstSuitability" ? "first" : key === "secondSuitability" ? "second" : "third";
  return roleOrder(horses, role).findIndex((item) => item.number === horse.number) + 1;
}

function formatProbability(value: number | undefined) {
  return value === undefined ? "未取得" : `${(value * 100).toFixed(1)}%`;
}

function signedNumber(value: number | undefined) {
  if (value === undefined) return "—";
  return `${value > 0 ? "+" : ""}${value}`;
}

function horseMemo(horse: Horse, data: Analysis) {
  const horses = data.horses;
  const rank = overallRankOf(data, horse);
  if (!roleReady(data)) return "着順別モデルの結果を取得後に表示します。";
  const roles = [
    { label: "1着", value: horse.firstSuitability ?? 0, probability: horse.firstProbability, rank: roleRankOf(horses, horse, "firstSuitability") },
    { label: "2着", value: horse.secondSuitability ?? 0, probability: horse.secondProbability, rank: roleRankOf(horses, horse, "secondSuitability") },
    { label: "3着", value: horse.thirdSuitability ?? 0, probability: horse.thirdProbability, rank: roleRankOf(horses, horse, "thirdSuitability") },
  ].sort((a, b) => a.rank - b.rank || b.value - a.value);
  const best = roles[0];
  const weakest = [...roles].sort((a, b) => b.rank - a.rank || a.value - b.value)[0];
  const parameters = horseParameters(horse);
  const course = parameters[3].value;
  const recent = parameters[4].value;
  const pace = horse.paceAdjustment ?? 0;
  const samples = horse.historySamples ?? 0;
  const popularity = horse.popularity > 0 ? horse.popularity : null;
  const probability = best.probability === undefined
    ? ""
    : `・${horse.probabilityKind ? "評価シェア" : "推定"}${(best.probability * 100).toFixed(1)}%`;

  const sentences: string[] = [];
  const overall = rank ? `総合${rank}位。` : "";
  const marketGap = popularity ? popularity - best.rank : 0;
  const marketView = !popularity
    ? ""
    : marketGap >= 3
      ? `${popularity}番人気を${marketGap}段階上回る評価`
      : marketGap <= -3
        ? `${popularity}番人気に対して${Math.abs(marketGap)}段階低い評価`
        : `${popularity}番人気と大きな差はない評価`;
  sentences.push(
    `${overall}${best.label}適性${best.rank}位（${best.value}pt${probability}）が3つの着順適性で最上位${marketView ? `、${marketView}` : ""}。`,
  );

  const strengths: string[] = [];
  if (course >= 75) strengths.push(`コース${course}pt`);
  if (recent >= 70) strengths.push(`近走${recent}pt`);
  if (pace > 0) strengths.push(`展開補正+${pace}`);
  if (strengths.length) {
    sentences.push(`${strengths.join("・")}が強み。`);
  } else {
    sentences.push(`コース${course}pt・近走${recent}pt。`);
  }

  const cautions: string[] = [];
  if (weakest.rank - best.rank >= 5) {
    cautions.push(`${weakest.label}適性は${weakest.rank}位`);
  }
  if (pace <= -2) cautions.push("先行争いの負荷に注意");
  if (samples > 0 && samples < 10) cautions.push(`履歴${samples}走の少数評価`);
  if (cautions.length) {
    sentences.push(`${cautions.join("、")}。`);
  } else if (samples > 0) {
    sentences.push(`履歴${samples}走を含め、着順ごとの適性差まで確認したい。`);
  }
  return sentences.join("");
}

function CompactStat({ label, value, sub, color = "text-slate-100" }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-panel px-2 py-2 text-center">
      <p className="truncate text-[10px] text-slate-500">{label}</p>
      <p className={`mt-0.5 text-sm font-black ${color}`}>{value}</p>
      {sub ? <p className="text-[10px] text-slate-500">{sub}</p> : null}
    </div>
  );
}

function TableHead({ children, sticky = false }: { children: React.ReactNode; sticky?: boolean }) {
  return <th className={`whitespace-nowrap px-3 py-3 text-left font-semibold ${sticky ? "sticky left-0 z-20 bg-panel" : ""}`}>{children}</th>;
}

function TableCell({ children, sticky = false }: { children: React.ReactNode; sticky?: boolean }) {
  return <td className={`whitespace-nowrap px-3 py-3 text-slate-300 ${sticky ? "sticky left-0 z-10 bg-panel" : ""}`}>{children}</td>;
}

function RoleCell({ value, rank }: { value: number; rank: number }) {
  return <TableCell><span className="font-bold text-slate-100">{value}pt</span><span className="ml-1 text-[11px] text-slate-500">({rank}位)</span></TableCell>;
}

function ProbabilityCell({ value }: { value: number | undefined }) {
  return <TableCell>{value === undefined ? "未取得" : `${(value * 100).toFixed(1)}%`}</TableCell>;
}

function SignedCell({ value }: { value: number | undefined }) {
  if (value === undefined) return <TableCell>—</TableCell>;
  const safe = value ?? 0;
  return <TableCell><span className={safe > 0 ? "text-cyan-300" : safe < 0 ? "text-rose-300" : "text-slate-400"}>{safe > 0 ? "+" : ""}{safe}</span></TableCell>;
}

type HorseParameter = {
  label: string;
  value: number;
  samples: number;
  detail: string;
};

function parameterValue(horse: Horse, labels: string[], multiplier: number) {
  const factors = (horse.parameterFactors ?? horse.historyFactors ?? []).filter(
    (item) => labels.includes(item.label),
  );
  const impact = factors.reduce((sum, item) => sum + item.impact, 0);
  return {
    value: Math.round(Math.max(5, Math.min(100, 50 + impact * multiplier))),
    samples: factors.reduce((sum, item) => sum + item.samples, 0),
  };
}

function horseParameters(horse: Horse): HorseParameter[] {
  const course = parameterValue(
    horse,
    ["芝ダ適性", "距離適性", "競馬場適性"],
    2.2,
  );
  const recent = parameterValue(horse, ["近5走"], 3);
  const recentValue = Math.round(
    Math.max(5, Math.min(100, recent.value + (horse.paceAdjustment ?? 0) * 4)),
  );
  return [
    {
      label: "1着適性",
      value: horse.firstSuitability ?? 0,
      samples: horse.historySamples ?? 0,
      detail: "勝ち切る力",
    },
    {
      label: "2着適性",
      value: horse.secondSuitability ?? 0,
      samples: horse.historySamples ?? 0,
      detail: "2着になる適性",
    },
    {
      label: "3着適性",
      value: horse.thirdSuitability ?? 0,
      samples: horse.historySamples ?? 0,
      detail: "3着に残る力",
    },
    {
      label: "コース",
      value: course.value,
      samples: course.samples,
      detail: "芝ダ・距離・競馬場",
    },
    {
      label: "近走状態",
      value: recentValue,
      samples: recent.samples,
      detail: horse.probabilityKind === "ranking-share" ? "取得済み近5走（参考）" : "近5走と今回の展開",
    },
  ];
}

function ParameterRadar({ horse, horses }: { horse: Horse; horses: Horse[] }) {
  const parameters = horseParameters(horse);
  const center = 110;
  const radius = 76;
  const point = (index: number, value: number) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / parameters.length;
    const distance = (radius * value) / 100;
    return [
      center + Math.cos(angle) * distance,
      center + Math.sin(angle) * distance,
    ];
  };
  const polygon = (value: number) =>
    parameters.map((_, index) => point(index, value).join(",")).join(" ");
  const dataPoints = parameters
    .map((item, index) => point(index, item.value).join(","))
    .join(" ");
  const labels = parameters.map((item, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / parameters.length;
    return {
      item,
      x: center + Math.cos(angle) * (radius + 26),
      y: center + Math.sin(angle) * (radius + 22),
    };
  });
  return (
    <section className="mt-4 rounded-xl border border-cyan-400/20 bg-gradient-to-br from-cyan-400/[.07] to-transparent p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-semibold text-cyan-200">能力パラメーター</p>
          <p className="mt-1 text-xs text-slate-500">
            このレースの出走馬内で0〜100点に換算
          </p>
        </div>
        <Badge className="bg-cyan-400/10 text-cyan-300">5項目</Badge>
      </div>
      <div className="mt-3 grid items-center gap-4 md:grid-cols-[260px_1fr]">
        <svg
          viewBox="0 0 220 220"
          role="img"
          aria-label={`${horse.name}の能力パラメーター`}
          className="mx-auto w-full max-w-[260px] overflow-visible"
        >
          {[20, 40, 60, 80, 100].map((value) => (
            <polygon
              key={value}
              points={polygon(value)}
              fill="none"
              stroke={value === 100 ? "#8a8168" : "#cfc6ae"}
              strokeWidth={value === 100 ? 1.5 : 1}
            />
          ))}
          {parameters.map((_, index) => (
            <line
              key={index}
              x1={center}
              y1={center}
              x2={point(index, 100)[0]}
              y2={point(index, 100)[1]}
              stroke="#cfc6ae"
              strokeWidth="1"
            />
          ))}
          <polygon
            points={dataPoints}
            fill="rgba(15,90,63,.2)"
            stroke="#0f5a3f"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {parameters.map((item, index) => {
            const [x, y] = point(index, item.value);
            return (
              <circle
                key={item.label}
                cx={x}
                cy={y}
                r="3.5"
                fill="#0f5a3f"
                stroke="#fffdf6"
                strokeWidth="1.5"
              />
            );
          })}
          {labels.map(({ item, x, y }) => (
            <text
              key={item.label}
              x={x}
              y={y}
              textAnchor={
                x < center - 5 ? "end" : x > center + 5 ? "start" : "middle"
              }
              dominantBaseline="middle"
              fill="#3f3b2e"
              fontSize="10"
              fontWeight="600"
            >
              {item.label}
            </text>
          ))}
        </svg>
        <div className="grid gap-2 sm:grid-cols-2">
          {parameters.map((item, index) => {
            const rank =
              1 +
              horses.filter(
                (other) => horseParameters(other)[index].value > item.value,
              ).length;
            return (
              <div
                key={item.label}
                className="rounded-lg border border-slate-800 bg-black/10 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-200">
                    {item.label}
                  </p>
                  <p className="font-black text-cyan-300">
                    {item.value}
                    <span className="ml-0.5 text-[10px] font-normal text-slate-500">
                      pt
                    </span>
                  </p>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs">
                  <span className="text-slate-500">{item.detail}</span>
                  <span className="text-slate-300">
                    {rank}位 / {horses.length}頭
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  母数 {item.samples}走
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function marketRoleComparison(horse: Horse, horses: Horse[], key: "firstSuitability" | "secondSuitability" | "thirdSuitability") {
  const reinRank = roleRankOf(horses, horse, key);
  const marketRank = horse.popularity > 0 ? horse.popularity : null;
  const gap = marketRank ? marketRank - reinRank : 0;
  const label = !marketRank ? "人気未発表" : gap >= 3 ? "★ 注目" : gap >= 1 ? "↑ 人気以上" : gap <= -2 ? "↓ 慎重評価" : "≒ 評価一致";
  const tone = gap >= 3 ? "text-amber-300" : gap >= 1 ? "text-emerald-300" : gap <= -2 ? "text-rose-300" : "text-slate-300";
  return { reinRank, marketRank, gap, label, tone };
}

function reinEvidence(horse: Horse) {
  const factors = [...(horse.parameterFactors ?? []), ...(horse.historyFactors ?? [])]
    .filter((item) => item.samples > 0)
    .sort((a, b) => (b.impact ?? 0) - (a.impact ?? 0))
    .slice(0, 3);
  if (factors.length) return factors.map((item) => ({ label: item.label, samples: item.samples }));
  const fallback = [
    { label: "近走", value: horseParameters(horse)[4].value },
    { label: "コース", value: horseParameters(horse)[3].value },
    { label: "展開", value: horse.paceAdjustment ?? 0 },
  ].sort((a, b) => b.value - a.value);
  return fallback.slice(0, 3).map((item) => ({ label: item.label, samples: 0 }));
}

function MarketReinPanel({ horse, horses }: { horse: Horse; horses: Horse[] }) {
  const roles = [
    { label: "1着", key: "firstSuitability" as const },
    { label: "2着", key: "secondSuitability" as const },
    { label: "3着", key: "thirdSuitability" as const },
  ];
  const evidence = reinEvidence(horse);
  const samples = horse.historySamples ?? Math.max(0, ...evidence.map((item) => item.samples));
  const reliability = samples >= 50 ? "高" : samples >= 20 ? "中" : samples > 0 ? "参考" : "算出中";
  return (
    <section className="mt-4 rounded-xl border border-violet-400/25 bg-violet-400/[.06] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest text-violet-300">REIN × 人気</p>
          <p className="mt-1 text-sm text-slate-400">人気順位と着順別モデルの順位を比較</p>
        </div>
        <Badge className="bg-white/10 text-slate-300">{horse.probabilityKind ? `地方履歴 ${samples}走` : `信頼度 ${reliability}`}</Badge>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {roles.map(({ label, key }) => {
          const item = marketRoleComparison(horse, horses, key);
          return (
            <div key={label} className="rounded-lg border border-slate-700 bg-black/15 p-3">
              <p className="font-bold text-slate-100">{label}適性 {item.reinRank}位</p>
              <p className="mt-1 text-xs text-slate-400">{item.marketRank ? `${item.marketRank}番人気` : "人気未発表"} → REIN {item.reinRank}位</p>
              <p className={"mt-2 text-sm font-bold " + item.tone}>{item.label}</p>
            </div>
          );
        })}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {(["first","second","third"] as const).map((role, index) => {
          const items = reasonViews(horse.roleReasons?.[role]);
          return <div key={role} className="min-w-0 rounded-lg bg-black/15 px-3 py-2">
            <p className="text-xs font-semibold text-slate-300">{index + 1}着適性モデルの主な要因</p>
            {items.length ? items.map((item, i) => <p key={i} className={"mt-1 break-words text-xs leading-5 " + (item.direction === "up" ? "text-emerald-300" : "text-rose-300")}>{item.direction === "up" ? "↑" : "↓"} {item.label}</p>) : <p className="mt-1 text-xs text-slate-500">要因を取得できていません</p>}
          </div>
        })}
      </div>
      <p className="mt-2 text-[11px] leading-5 text-slate-500">矢印は今回のモデル評価への影響を示します（↑押し上げ・↓押し下げ）。値の大小ではありません。</p>
      <div className="mt-3 rounded-lg bg-black/15 px-3 py-2">
        <p className="text-xs font-semibold text-slate-300">履歴の参考材料</p>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
          {evidence.map((item) => <span key={item.label}>{item.label}{item.samples ? `（${item.samples}走）` : ""}</span>)}
        </div>
        <p className="mt-2 text-[11px] leading-5 text-slate-500">評価差は判断材料です。「★ 注目」「慎重評価」だけで買い・消しを確定しません。</p>
      </div>
    </section>
  );
}

// 外国調教馬の海外を含む近走。日本の出馬表に載らない分を補う表示で、指数・脚質には使っていない。
function OverseasRuns({ record }: { record: NonNullable<Horse["overseas"]> }) {
  const grade = (value: string) => ({ G1: "GI", G2: "GII", G3: "GIII" } as Record<string, string>)[value] ?? value;
  return (
    <div className="mt-3 rounded-lg border border-amber-300/25 bg-amber-300/[.05] px-3 py-2">
      <p className="text-xs font-bold text-amber-200">海外を含む近走（外国調教馬）</p>
      <ul className="mt-1 space-y-1 text-sm text-slate-200">
        {record.runs.map((run) => (
          <li key={`${run.date}:${run.raceName}`} className="leading-6">
            <span className="text-slate-400">{run.date.replaceAll("-", "/")}</span>{" "}
            {run.venue} {run.raceName}{run.grade ? `（${grade(run.grade)}）` : ""}{" "}
            <strong className={run.finish !== null && run.finish <= 3 ? "text-amber-200" : ""}>{run.finish !== null ? `${run.finish}着` : run.result || "着順未取得"}</strong>
            {run.fieldSize ? <span className="text-slate-400"> / {run.fieldSize}頭</span> : null}
            <span className="block text-xs text-slate-400">{run.surface}{run.distanceM ? `${run.distanceM}m` : ""}{run.going ? `・${run.going}` : ""}{run.jockey ? `・${run.jockey}` : ""}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] leading-5 text-slate-500">海外の走りは通過順が無いため、脚質・展開予想・指数には入れていません。出典：netkeiba</p>
    </div>
  );
}

function HorseDetails({ horse, data }: { horse: Horse; data: Analysis }) {
  const free = useFreeMode();
  const horses = data.horses;
  const rolesReady = roleReady(data);
  const signed = signedNumber;
  const parameters = horseParameters(horse);
  const overallRank = overallRankOf(data, horse);
  const probability = (value: number | undefined) =>
    value === undefined ? "未取得" : `${(value * 100).toFixed(1)}%`;
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold sm:text-xl">
            {markFor(horse, data.picks) ? `${markFor(horse, data.picks)} ` : ""}{horse.number} {horse.name}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {horse.gate}枠・{horse.popularity > 0 ? `${horse.popularity}人気` : "人気未発表"}・単勝{" "}
            {horse.odds === null ? "未取得" : `${horse.odds}倍`}　
            {horse.jockey || "騎手取得中"}
          </p>
        </div>
        {overallRank ? (
          <p className="shrink-0 text-right text-3xl font-black text-cyan-300">
            {overallRank}
            <span className="text-xs font-normal text-slate-500">位</span>
            <span className="block text-[10px] font-normal text-slate-500">総合順位</span>
          </p>
        ) : null}
      </div>
      <div className="mt-3 rounded-xl border border-cyan-400/20 bg-cyan-400/[.06] p-3 text-sm leading-6 text-slate-200">
        <span className="mr-2 font-bold text-cyan-300">REIN一言メモ</span>
        {horseMemo(horse, data)}
      </div>
      {rolesReady ? (
        <div className="mt-4 grid grid-cols-3 gap-2">
          <Metric label="1着適性" value={`${horse.firstSuitability ?? 0}pt`} />
          <Metric label="2着適性" value={`${horse.secondSuitability ?? 0}pt`} />
          <Metric label="3着適性" value={`${horse.thirdSuitability ?? 0}pt`} />
        </div>
      ) : null}
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="性齢" value={`${horse.sex || "－"}${horse.age || "－"}`} />
        <Metric label="負担重量" value={horse.weightCarried ? `${horse.weightCarried}kg` : "未取得"} />
        <Metric label="枠番" value={horse.gate ? `${horse.gate}枠` : "未取得"} />
        <Metric
          label="脚質"
          value={
            horse.earlyPosition
              ? `${horse.style}（前半${horse.earlyPosition}番手）`
              : horse.style
          }
        />
        <Metric label="展開補正" value={signed(horse.paceAdjustment)} />
        <Metric label="履歴補正" value={signed(horse.historyAdjustment)} />
        <Metric
          label="馬体重"
          value={
            horse.weight
              ? `${horse.weight}kg${horse.weightChange === undefined ? "" : `（${signed(horse.weightChange)}）`}`
              : "未発表"
          }
        />
      </div>
      {horse.overseas?.runs.length ? <OverseasRuns record={horse.overseas} /> : null}
      {horse.recentPositions?.length ? (
        <div className="mt-3 rounded-lg border border-slate-800 bg-black/10 px-3 py-2">
          <p className="text-xs text-slate-500">直近の通過順位</p>
          <p className="mt-1 font-mono text-sm text-slate-200">
            {horse.recentPositions.join(" / ")}
          </p>
        </div>
      ) : null}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-cyan-400/8 p-4">
          <p className="mb-2 flex items-center gap-2 font-semibold text-cyan-300">
            <Sparkles className="size-4" />
            プラス補正
          </p>
          {horse.positives.length ? (
            horse.positives.map((value) => (
              <p key={value} className="py-1 text-sm">
                ＋ {value}
              </p>
            ))
          ) : (
            <p className="text-sm text-slate-400">大きな加点なし</p>
          )}
        </div>
        <div className="rounded-xl bg-rose-400/8 p-4">
          <p className="mb-2 flex items-center gap-2 font-semibold text-rose-300">
            <Activity className="size-4" />
            リスク
          </p>
          {horse.cautions.length ? (
            horse.cautions.map((value) => (
              <p key={value} className="py-1 text-sm">
                − {value}
              </p>
            ))
          ) : (
            <p className="text-sm text-slate-400">大きな減点なし</p>
          )}
        </div>
      </div>
      <PreviousRaceComparison horse={horse} race={data.race} />
      {data.race.league === "nar" ? <a href="#race-condition-matrix" className="mt-4 inline-flex min-h-11 items-center text-sm text-cyan-200 underline">条件別実績は全頭の適性早見表で確認</a> : <HorseConditionDetails horse={horse} dateFrom={data.model?.dateFrom} dateTo={data.model?.dateTo} />}
      <details className="mt-4 rounded-xl border border-slate-700 p-4">
        <summary className="cursor-pointer text-sm font-semibold">評価の根拠・能力パラメーターを詳しく見る</summary>
      {rolesReady ? (
        <>
          <MarketReinPanel horse={horse} horses={horses} />
          <ParameterRadar horse={horse} horses={horses} />
        </>
      ) : null}
      <section className="mt-4 rounded-xl border border-slate-800 bg-black/10 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-slate-200">詳細データ</p>
            <p className="mt-1 text-xs text-slate-500">モデル出力と当日情報を分けて表示</p>
          </div>
          <Badge className="bg-white/10 text-slate-300">{overallRank ? `総合 ${overallRank}位 / ${horses.length}頭` : "総合順位 保留"}</Badge>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label={horse.probabilityKind ? "1着評価シェア" : "1着推定確率"} value={rolesReady ? probability(horse.firstProbability) : "保留"} />
          <Metric label={horse.probabilityKind ? "2着評価シェア" : "2着推定確率"} value={rolesReady ? probability(horse.secondProbability) : "保留"} />
          <Metric label={horse.probabilityKind ? "3着評価シェア" : "3着推定確率"} value={rolesReady ? probability(horse.thirdProbability) : "保留"} />
          <Metric label="従来方式の総合評価点" value={overallRank ? `${horse.reinScore ?? horse.score}pt` : "保留"} />
          <Metric label="コース評価" value={`${parameters[3].value}pt`} />
          <Metric label="近走状態" value={`${parameters[4].value}pt`} />
          <Metric label="市場評価" value={horse.popularity > 0 ? `${horse.marketScore ?? "－"}pt` : "未発表"} />
          <Metric label="履歴母数" value={`${horse.historySamples ?? 0}走`} />
        </div>
      </section>
      </details>
      {!free && <details className="mt-4 rounded-xl border border-slate-700 p-4">
        <summary className="cursor-pointer text-sm font-semibold">この馬のメモ</summary>
        <HorseNotebook horseId={horse.horseId} name={horse.name} />
      </details>}
      {horse.trainer || horse.pedigree ? (
        <p className="mt-3 text-xs leading-5 text-slate-500">
          調教師：{horse.trainer || "取得中"}
          <br />
          血統：{horse.pedigree || (horse.sire ? `${horse.sire}${horse.damSire ? `（母父 ${horse.damSire}）` : ""}` : "取得中")}
        </p>
      ) : null}
    </div>
  );
}

function RoleRankings({
  horses,
  onHorse,
}: {
  horses: Horse[];
  onHorse: (horse: Horse) => void;
}) {
  const roles = [
    {
      title: "1着適性",
      role: "first" as const,
      key: "firstSuitability" as const,
      probability: "firstProbability" as const,
      color: "text-cyan-300",
    },
    {
      title: "2着適性",
      role: "second" as const,
      key: "secondSuitability" as const,
      probability: "secondProbability" as const,
      color: "text-amber-300",
    },
    {
      title: "3着適性",
      role: "third" as const,
      key: "thirdSuitability" as const,
      probability: "thirdProbability" as const,
      color: "text-rose-300",
    },
  ];
  const [roleKey, setRoleKey] = useState<RoleKey>("first");
  const [showAll, setShowAll] = useState(false);
  const role = roles.find((item) => item.role === roleKey) ?? roles[0];
  const ordered = roleOrder(horses, role.role);
  const visible = showAll ? ordered : ordered.slice(0, PREVIEW_COUNT);
  return (
    <div data-testid="role-rankings">
      <p className="mb-3 text-sm text-slate-400">
        各着順専用モデルが、同じレース内での適性を比較したランキングです。
      </p>
      <div className="mb-3 flex gap-2" role="group" aria-label="着順適性の切り替え" data-no-swipe>
        {roles.map((item) => (
          <button
            key={item.role}
            type="button"
            aria-pressed={roleKey === item.role}
            onClick={() => setRoleKey(item.role)}
            className={`min-h-11 flex-1 rounded-lg border px-2 text-sm font-semibold ${roleKey === item.role ? `border-current bg-white/5 ${item.color}` : "border-slate-700 text-slate-400"}`}
          >
            {item.title}
          </button>
        ))}
      </div>
      <Card className="gap-0 overflow-hidden border-slate-700 py-0 bg-panel text-white">
        <CardContent className="p-0">
          {visible.map((horse, index) => (
            <button
              key={horse.number}
              data-horse-row
              onClick={() => onHorse(horse)}
              className="grid w-full grid-cols-[24px_32px_minmax(0,1fr)_auto] items-center gap-2 border-b border-slate-800 px-4 py-3 text-left last:border-b-0 hover:bg-white/[.03]"
            >
              <span className="text-center text-xs text-slate-500">
                {index + 1}
              </span>
              <span className="grid size-8 place-items-center rounded-md bg-white font-bold text-slate-900">
                {horse.number}
              </span>
              <span className="truncate text-sm font-semibold">
                {horse.name}
              </span>
              <span className={`text-right font-black ${role.color}`}>
                {horse[role.key] ?? 0}
                <span className="text-xs font-normal text-slate-500">
                  pt
                </span>
                <span className="block text-[10px] font-normal text-slate-500">
                  {((horse[role.probability] ?? 0) * 100).toFixed(1)}%
                </span>
              </span>
            </button>
          ))}
          <ShowAllToggle total={ordered.length} expanded={showAll} onToggle={() => setShowAll((value) => !value)} />
        </CardContent>
      </Card>
    </div>
  );
}

const PREVIEW_COUNT = 5;

function ShowAllToggle({ total, expanded, onToggle }: { total: number; expanded: boolean; onToggle: () => void }) {
  if (total <= PREVIEW_COUNT) return null;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="min-h-11 w-full border-t border-slate-800 px-4 py-2 text-sm font-semibold text-cyan-200 hover:bg-white/[.03]"
    >
      {expanded ? `上位${PREVIEW_COUNT}頭だけ表示` : `全${total}頭を見る（残り${total - PREVIEW_COUNT}頭）`}
    </button>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 break-words rounded-lg border border-slate-800 bg-black/10 p-3">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-semibold text-slate-200">{value}</p>
    </div>
  );
}

function PredictionStatus({ data, complete }: { data: Analysis; complete: boolean }) {
  if (complete) {
    return <p className="mt-3 rounded-lg bg-emerald-400/[.08] px-3 py-2 text-xs text-emerald-200">完全予想：馬体重を含む当日データを取得済み</p>;
  }
  const missing = missingPredictionItems(data);
  const upcoming = !data.review?.isFinished && (!data.prediction || data.prediction.phase === "preview" || data.prediction.phase === "prestart");
  return (
    <div className="mt-3 rounded-lg bg-amber-400/[.08] px-3 py-2 text-xs leading-5 text-amber-100" data-testid="prediction-status">
      <p className="font-semibold">更新待ち：{missing.length ? missing.join("・") : "当日データ"}</p>
      {upcoming && (
        <p className="text-amber-100/75">
          {updateScheduleText(data.race.startsAt, Date.now(), data.race.league)}
          開いている画面も5分ごとに自動で切り替わります。
        </p>
      )}
    </div>
  );
}

function HeldPanel({ text }: { text: string }) {
  return (
    <div className="mb-3 rounded-2xl border border-dashed border-amber-400/40 bg-amber-400/[.05] p-5 text-sm leading-6 text-amber-100">
      {text}
    </div>
  );
}

function PickCards({ data, onHorse, children }: { data: Analysis; onHorse: (horse: Horse) => void; children?: React.ReactNode }) {
  const picks = data.picks;
  const byNumber = (pick: MarkPick | null | undefined) =>
    pick ? data.horses.find((horse) => horse.number === pick.number) : undefined;
  if (!picks || picks.status !== "ready") {
    return <>
      <p className="mt-5 rounded-xl border border-dashed border-slate-600 p-3 text-sm text-slate-400">評価を保留しています</p>
      {children}
      <LongshotRoles data={data} onHorse={onHorse} />
    </>;
  }
  const extraLongshot = distinctLongshot(picks);
  const longshotAlreadyTop = picks.longshot && !extraLongshot
    && (picks.longshot.number === picks.main?.number || picks.longshot.number === picks.rival?.number);
  const slots: Array<{ title: string; pick: MarkPick | null; empty?: string }> = [
    { title: "本命", pick: picks.main },
    { title: "対抗", pick: picks.rival },
    {
      title: "穴候補",
      pick: extraLongshot,
      empty: longshotAlreadyTop ? "本命・対抗に含む" : picks.longshotStatus === "unavailable" ? "データ不足" : "該当なし",
    },
  ];
  return (
    <>
      <div className="mt-5 grid grid-cols-3 gap-2">
        {slots.map(({ title, pick, empty }, index) => {
          const horse = byNumber(pick);
          const body = (
            <>
              <span className="text-xs text-slate-400">{title}</span>
              {horse && title !== "穴候補" && horse.popularity >= 4 && <span className="ml-1 rounded bg-rose-300/10 px-1 text-[10px] text-rose-200">人気薄の{title}</span>}
              {horse && pick ? (
                <>
                  <div className="mt-1 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white font-bold text-slate-900">
                      {horse.number}
                    </span>
                    <span className="line-clamp-2 break-all text-xs font-semibold leading-4 sm:text-sm">{horse.name}</span>
                  </div>
                  <p className="mt-2 font-black leading-tight text-cyan-300">
                    <span className="block text-[11px] font-semibold text-cyan-200/80">1着適性</span>
                    <span className="text-xl sm:text-2xl">{pick.firstRank}位</span>
                  </p>
                  <p className="mt-1 break-words text-[11px] leading-4 text-slate-400">
                    {horse.probabilityKind ? "1着評価シェア" : "推定1着率"} {formatProbability(horse.firstProbability)}
                    {pick.role === "穴候補" && pick.marketRatio
                      ? `・${horse.popularity}番人気・市場モデル比${pick.marketRatio.toFixed(1)}倍`
                      : ""}
                  </p>
                </>
              ) : (
                <p className="mt-3 text-sm font-bold text-slate-400">{empty ?? "該当なし"}</p>
              )}
            </>
          );
          const style = `min-w-0 rounded-xl border p-3 text-left ${index === 0 ? "border-cyan-400/60 bg-cyan-400/10" : "border-slate-700 bg-black/10"}`;
          return horse ? (
            <button key={title} onClick={() => onHorse(horse)} className={style}>
              {body}
            </button>
          ) : (
            <div key={title} className={style}>
              {body}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        本命・対抗・穴候補はREINの参考評価です。本命＝REINが1着に一番近いと見た馬（1着適性1位）。
      </p>
      <AxisNote data={data} />
      <ValueHorses data={data} onHorse={onHorse} />
      {children}
      {/* 妙味馬と中身が近いので、はじめは畳んでおく（開け閉めは端末に保存）。 */}
      <Fold id="longshot-roles" title="着順別の穴馬適性" hint="人気薄の中で、1着・2着・3着の適性が高い馬" className="mt-4 [&>div>section]:mt-0 [&>div>section]:border-0">
        <LongshotRoles data={data} onHorse={onHorse} />
      </Fold>
    </>
  );
}


// 本命（REINの1着適性1位）と、参考買い目の軸（単勝の本線）が違うときに、その理由を1行で出す。
// 買い目は人気を重く見て組むので、半分くらいのレースで本命とは別の馬（多くは1番人気）が軸になる。
function AxisNote({ data }: { data: Analysis }) {
  const axis = ticketAxis(data.tickets);
  const main = data.picks?.main?.number;
  if (!axis || !main || axis === main || data.evaluation?.tickets === "held") return null;
  const horse = data.horses.find(h => h.number === axis);
  if (!horse) return null;
  return <p data-testid="axis-note" className="mt-2 rounded-lg border border-sky-300/30 bg-sky-300/[.06] p-2.5 text-xs leading-5 text-sky-100">
    参考買い目の軸は <b className="text-white">{horse.number} {horse.name}</b>{horse.popularity > 0 ? `（${horse.popularity}番人気）` : ""}です。買い目は人気も重く見て組むため、本命の{main}番とは別の馬が軸になっています。
  </p>;
}

// 妙味馬: 穴候補 widened to 1着適性3〜8位 (JRA: REIN above the market model; NAR: above 人気順位).
function ValueHorses({ data, onHorse }: { data: Analysis; onHorse: (horse: Horse) => void }) {
  const picks = data.picks;
  const rows = (picks?.valueHorses ?? []).flatMap((pick) => {
    const horse = data.horses.find((item) => item.number === pick.number);
    return horse ? [{ pick, horse }] : [];
  });
  if (!rows.length) return null;
  return (
    <section aria-label="妙味馬" data-testid="value-horses" className="mt-3 rounded-xl border border-amber-300/30 bg-amber-300/[.05] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-amber-100">妙味馬</h2>
        <span className="text-[11px] text-slate-400">{rows.length}頭</span>
      </div>
      <p className="mt-1 text-[11px] leading-5 text-slate-400">1着適性3〜8位・4番人気以下で、REINの評価が世間（オッズ）より高い馬です。1着適性の高い順に並べています。</p>
      <ul className="mt-2 divide-y divide-slate-800">
        {rows.map(({ pick, horse }) => (
          <li key={horse.number}>
            <button type="button" onClick={() => onHorse(horse)} className="grid min-h-11 w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2 py-1.5 text-left text-xs hover:bg-amber-300/[.06]">
              <span className="grid size-7 place-items-center rounded-md bg-white font-bold text-slate-900">{horse.number}</span>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-slate-100">{horse.name}{picks?.longshot?.number === horse.number && <span className="ml-1 text-amber-200">☆</span>}</span>
                <span className="block text-[11px] text-slate-400">{horse.popularity}番人気・単勝{horse.odds === null ? "未取得" : `${horse.odds}倍`}</span>
              </span>
              <span className="text-right font-bold text-cyan-200">1着適性{pick.firstRank}位</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] leading-5 text-slate-500">{picks?.valueBasis ?? ""}買い推奨や期待値ではありません。オッズは公式でご確認ください。</p>
    </section>
  );
}

function TicketSummary({ data, onOpen, bare = false }: { data: Analysis; onOpen: () => void; bare?: boolean }) {
  const held = data.evaluation?.tickets === "held";
  const lines = data.tickets
    .map((ticket) => ({ type: ticket.type, tier: ticket.tiers.find((tier) => tier.group === "本線" && tier.selections.length) }))
    .filter((line): line is { type: string; tier: Ticket["tiers"][number] } => !!line.tier);
  return (
    <section aria-label="参考買い目の要約" data-testid="ticket-summary" className={bare ? "" : "mt-3 rounded-xl border border-sky-300/30 bg-sky-300/[.05] p-3"}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-sky-100">参考買い目（本線）</h2>
        {!held && lines.length > 0 && <span className="text-[11px] text-slate-400">{lines.length}券種</span>}
      </div>
      {held || !lines.length ? (
        <p className="mt-2 text-xs leading-5 text-slate-400">{held ? "買い目は保留中です。人気・着順別モデルの結果がそろってから表示します。" : "表示できる買い目はまだありません。"}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-800">
          {lines.map(({ type, tier }) => {
            const selections = compactSelections(tier.selections);
            return (
              <li key={type} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-2 py-1.5 text-xs">
                <span className="font-semibold text-slate-200">{type}</span>
                <span className="truncate font-mono text-slate-100">{selections.slice(0, 3).join(" / ")}{selections.length > 3 ? " ほか" : ""}</span>
                <span className="text-slate-400">{tier.points}点</span>
              </li>
            );
          })}
        </ul>
      )}
      {!held && lines.length > 0 && <button type="button" onClick={onOpen} className="mt-2 min-h-11 w-full rounded-lg border border-sky-300/40 text-sm font-semibold text-sky-100 hover:bg-sky-300/10">
        対抗・穴を含む全買い目を見る
      </button>}
    </section>
  );
}

function LongshotRoles({ data, onHorse }: { data: Analysis; onHorse: (horse: Horse) => void }) {
  const [role, setRole] = useState<RoleKey>("first");
  const [minPopularity, setMinPopularity] = useState<4 | 6 | 10>(4);
  const label = { first: "1着", second: "2着", third: "3着" }[role];
  const result = longshotRoleOrder(data.horses, role, minPopularity);
  return (
    <section className="mt-4 rounded-2xl border border-rose-400/25 bg-rose-400/[.04] p-4 sm:p-5" aria-label="着順別の穴馬適性">
      <h2 className="font-bold text-rose-200">着順別の穴馬適性</h2>
      <p className="mt-1 text-xs leading-5 text-slate-400">人気薄の中で、各着順の適性が高い順に最大3頭を表示します。買い目とは別の参考比較です。</p>
      <div className="mt-3 flex gap-2" role="group" aria-label="穴馬の着順">
        {(["first", "second", "third"] as const).map(key => <button key={key} aria-pressed={role === key} onClick={() => setRole(key)} className={`flex-1 rounded-lg border px-3 py-2 text-sm ${role === key ? "border-rose-300 bg-rose-400/15 text-rose-200" : "border-slate-700 text-slate-400"}`}>{({ first: "1着の穴", second: "2着の穴", third: "3着の穴" })[key]}</button>)}
      </div>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">人気の条件
        <select aria-label="穴馬の人気条件" value={minPopularity} onChange={event => setMinPopularity(Number(event.target.value) as 4 | 6 | 10)} className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-200">
          <option value={4}>4番人気以下</option><option value={6}>6番人気以下</option><option value={10}>10番人気以下</option>
        </select>
      </label>
      <div className="mt-3 grid gap-2 md:grid-cols-3">
        {result.candidates.map(({ horse, overallRank, outsiderRank }) => <button key={horse.number} onClick={() => onHorse(horse)} className="min-w-0 rounded-xl border border-rose-400/20 bg-black/15 p-3 text-left hover:border-rose-300/50">
          <p className="text-xs text-rose-200">人気薄内 {outsiderRank}位</p>
          <p className="mt-2 break-words font-semibold">{horse.number} {horse.name}</p>
          <p className="mt-1 text-xs text-slate-400">{horse.popularity}番人気・単勝{horse.odds === null ? "未取得" : `${horse.odds}倍`}</p>
          <p className="mt-3 font-bold text-cyan-200">{label}適性 全頭中{overallRank}位</p>
          <p className="mt-1 text-[11px] text-slate-400">{horse.popularity > overallRank ? `人気順位より${horse.popularity - overallRank}位上位` : "人気順位を上回る評価ではありません"}</p>
          {!!horse.roleReasons?.[role]?.length && <div className="mt-3 border-t border-rose-400/15 pt-2">
            <p className="text-xs text-slate-300">{label}モデルの評価要因</p>
            {reasonViews(horse.roleReasons?.[role], 2).map((reason, i) => <p key={i} className={`mt-1 break-words text-xs leading-5 ${reason.direction === "up" ? "text-cyan-200" : "text-rose-300"}`}>{reason.direction === "up" ? "↑" : "↓"} {reason.label}</p>)}
          </div>}
        </button>)}
      </div>
      {!result.candidates.length && <p className="mt-3 text-sm text-slate-400">{result.reason ?? "この人気条件に該当する馬はいません。"}</p>}
      <p className="mt-3 text-[11px] leading-5 text-slate-500">人気薄内の上位でも、全頭中の適性は低い場合があります。順位は的中率・回収率を示すものではありません。上の穴候補カードとは選定条件が異なります。</p>
    </section>
  );
}
