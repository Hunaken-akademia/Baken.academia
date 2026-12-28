// 「競馬新聞」ページ（レース画面の1ページ目）の中身。新しい予想はしない。
// 今ある印・買い目・展開・AIの％・コース傾向を1枚に並べ、見出しと短評をデータから組み立てるだけ。
// 印：◎○☆は今までの本命・対抗・穴候補。▲＝1着適性で次に高い馬、△＝馬連の本線に入っていて印のない馬。
import { marketPercents } from "./ai-percent";
import { courseGuideFor, type CourseGuide } from "./course-guide";
import { classifyRace, RACE_KINDS } from "./race-finder";
import { roleOrder, type Picks } from "./marks";
import type { Horse } from "./horse-types";
import { cautionSigns, rotationDanger, type CautionSign } from "./caution-signs";
import type { Ticket } from "./tickets";

export type NewspaperInput = {
  race: { league?: "jra" | "nar"; title: string; course: string; condition: string };
  picks?: Picks; horses: Horse[]; tickets: Ticket[]; ticketsHeld?: boolean; rolesReady: boolean;
  pace: { label: string }; confidence?: string | null; kindLabel?: string | null; free?: boolean;
};
// 1％に満たない馬を「0%」と書かない
export const paperPercent = (value: number) => value < 0.01 ? "1%未満" : `${Math.round(value * 100)}%`;
export type PaperMark = "◎" | "○" | "▲" | "△" | "☆";
export type PaperRow = {
  horse: Horse; mark: PaperMark | null; comment: string; win: number | null; top3: number | null;
  recent: Array<{ rank: number | null }>;
  // 注意サイン（lib/caution-signs.ts）。会員版の平地だけ。
  signs: CautionSign[];
};
export type PaperBet = { type: string; points: number; axis: number | null; partners: string[]; combos: string[] };
export type Newspaper = {
  headline: { name: string; line: string | null } | null; sub: string;
  facts: Array<{ label: string; value: string }>;
  bets: PaperBet[]; axisNote: string | null; rows: PaperRow[]; recentLabel: "近3走" | "近走4角"; recentNote: string;
  lanes: Array<{ style: string; horses: Horse[] }>; view: string[]; course: CourseGuide | null;
  // 注意サインの付いた馬と、その説明。danger は中央の危険人気馬（1〜3番人気でサイン2つ以上）。
  caution: { horses: Array<{ horse: Horse; signs: CautionSign[] }>; danger: Horse[]; note: string } | null;
};

const STYLES = ["逃げ", "先行", "好位", "差し", "追込"];
const BET_TYPES: Array<[string, string]> = [["単勝", "単勝"], ["複勝", "複勝"], ["馬連", "馬連"], ["ワイド", "ワイド"], ["三連複", "3連複"]];

// 短評の幅に収まる長さにする
export function shortRaceName(name: string) {
  if (/メイクデビュー|新馬/.test(name)) return "新馬";
  const text = name.normalize("NFKC").replace(/^[23]歳(?=未勝利|\d勝)/, "").replace("サウジアラビアロイヤルC", "サウジRC").replace("東京スポーツ杯2歳S", "東スポ杯")
    .replace("ラジオNIKKEI杯京都2歳S", "京都2歳S").replace(/(.+杯)[23]歳S$/, "$1").replace(/ステークス$/, "S");
  return [...text].length > 9 ? [...text].slice(0, 8).join("") + "…" : text;
}

const lastRun = (horse: Horse) => { const run = horse.recent?.runs?.[0]; return run && run[3] !== null ? { name: run[1], finish: run[3], speed: run[4] } : null; };
const lastCorner = (positions: string) => { const n = Number(positions.split("-").at(-1)); return Number.isFinite(n) && n > 0 ? n : null; };
// 過去走を5走まで持っているので、4走以下なら全成績とみなせる
const unbeaten = (horse: Horse) => { const runs = horse.recent?.runs ?? []; return runs.length >= 2 && runs.length <= 4 && runs.every(r => r[3] === 1) ? runs.length : 0; };

export function paperMarks(input: Pick<NewspaperInput, "picks" | "horses" | "tickets" | "ticketsHeld" | "rolesReady" | "free">): Map<number, PaperMark> {
  const marks = new Map<number, PaperMark>();
  const { picks } = input;
  if (!input.rolesReady || picks?.status !== "ready") return marks;
  const put = (n: number | undefined, mark: PaperMark) => { if (n !== undefined && !marks.has(n) && input.horses.some(h => h.number === n)) marks.set(n, mark); };
  put(picks.main?.number, "◎"); put(picks.rival?.number, "○"); put(picks.longshot?.number, "☆");
  put(roleOrder(input.horses, "first").find(h => !marks.has(h.number))?.number, "▲");
  if (!input.ticketsHeld && !input.free) mainline(input.tickets, "馬連").forEach(s => s.split("-").forEach(n => put(Number(n), "△")));
  return marks;
}

const mainline = (tickets: Ticket[], type: string) => tickets.find(t => t.type === type)?.tiers.find(t => t.group === "本線")?.selections ?? [];

// 全部の目に入っている馬がいれば軸。画面は combos を1点ずつ箱で出し、軸の番号だけ赤くする
export function paperBet(type: string, selections: string[]): PaperBet {
  const sets = selections.map(s => s.split("-"));
  if (sets.length === 1 && sets[0].length === 1) return { type, points: 1, axis: Number(sets[0][0]), partners: [], combos: selections };
  const axis = sets.length > 1 && sets[0].length > 1 ? sets[0].find(n => sets.every(s => s.includes(n))) : undefined;
  return { type, points: selections.length, axis: axis ? Number(axis) : null, partners: axis ? sets.map(s => s.filter(n => n !== axis).join("-")) : selections, combos: selections };
}

export function buildNewspaper(input: NewspaperInput): Newspaper {
  const { race, picks, horses, free } = input;
  const league = race.league === "nar" ? "nar" : "jra";
  const flat = !/ばんえい|障害/.test(race.course);
  const marks = paperMarks(input);
  const byNumber = (n?: number) => horses.find(h => h.number === n);
  const main = marks.size ? byNumber(picks?.main?.number) : undefined, rival = marks.size ? byNumber(picks?.rival?.number) : undefined;
  const longshot = marks.get(picks?.longshot?.number ?? -1) === "☆" ? byNumber(picks?.longshot?.number) : undefined;
  const percents = new Map((flat ? marketPercents(horses, league) : null)?.map(p => [p.number, p]));
  const early = horses.filter(h => typeof h.earlyPosition === "number").sort((a, b) => a.earlyPosition! - b.earlyPosition! || a.number - b.number);
  // 同じ位置の馬がいるときは「いちばん前」と書かない
  const leader = flat && early.length > 1 && early[0].earlyPosition! < early[1].earlyPosition! ? early[0].number : null;
  const hasRuns = horses.some(h => h.recent?.runs?.length);

  const comment = (horse: Horse) => {
    const run = lastRun(horse), out: string[] = [];
    if (run) out.push(`${shortRaceName(run.name)}${run.finish}着`);
    else if (horse.weight) out.push(`${horse.weight}kg${horse.weightChange ? `(${horse.weightChange > 0 ? "+" : ""}${horse.weightChange})` : ""}`);
    if (horse.number === longshot?.number) out.push("AI高評価");
    else if (horse.number === leader) out.push("序盤最も前");
    else if (unbeaten(horse)) out.push(`${unbeaten(horse)}戦${unbeaten(horse)}勝`);
    else if (run?.speed === 1) out.push("上がり1位");
    return out.join("・");
  };
  const rows = [...horses].sort((a, b) => a.number - b.number).map(horse => ({
    horse, mark: marks.get(horse.number) ?? null, comment: comment(horse), win: percents.get(horse.number)?.win ?? null, top3: percents.get(horse.number)?.top3 ?? null,
    signs: flat && !free ? cautionSigns(league, horse) : [],
    recent: hasRuns ? (horse.recent?.runs ?? []).slice(0, 3).map(r => ({ rank: r[3] })) : (horse.recentPositions ?? []).slice(0, 3).map(p => ({ rank: lastCorner(p) })),
  }));

  const lanes = flat ? STYLES.map(style => ({ style, horses: horses.filter(h => h.style === style).sort((a, b) => (a.earlyPosition ?? 99) - (b.earlyPosition ?? 99) || a.number - b.number) })).filter(l => l.horses.length) : [];
  const count = (style: string) => lanes.find(l => l.style === style)?.horses.length ?? 0;
  const front = count("逃げ") + count("先行");
  const paceText = flat ? `逃げ${count("逃げ")}頭・先行${count("先行")}頭。${league === "nar" ? "" : "展開は"}${input.pace.label}${league === "nar" ? "" : "の見立て"}` : input.pace.label;

  const bets = free || input.ticketsHeld ? [] : BET_TYPES.flatMap(([type, label]) => { const s = mainline(input.tickets, type); return s.length ? [paperBet(label, s)] : []; });
  const axis = bets.find(b => b.type === "単勝")?.axis ?? null;
  const axisHorse = byNumber(axis ?? undefined);
  const course = !free && flat ? courseGuideFor(league, race.title, race.course) : null;
  const kind = free ? null : input.kindLabel ?? (classifyRace(league, horses.map(h => h.odds)) ? RACE_KINDS[classifyRace(league, horses.map(h => h.odds))!.kind].label : null);

  const view: string[] = [];
  const pop = (h: Horse) => h.popularity > 0 ? `${h.popularity}番人気の` : "";
  if (main) {
    const run = lastRun(main);
    view.push(`本命は${pop(main)}${main.name}。${run ? `前走の${run.name}は${run.finish}着でした。` : ""}${main.number === leader ? "近走の序盤の位置は、メンバーでいちばん前です。" : main.style ? `脚質は${main.style}です。` : ""}`);
  }
  if (rival) { const run = lastRun(rival); view.push(`対抗は${pop(rival)}${rival.name}。${run ? `前走の${run.name}は${run.finish}着でした。` : rival.style ? `脚質は${rival.style}です。` : ""}`); }
  if (longshot) view.push(`穴は${pop(longshot)}${longshot.name}で、AIの1着評価が人気を上回っています。`);
  if (flat && front) view.push(`${paceText}です。`);

  const signed = rows.filter(r => r.signs.length).map(r => ({ horse: r.horse, signs: r.signs }));
  const caution = signed.length ? {
    horses: signed, danger: league === "jra" ? rotationDanger(signed.map(r => r.horse)) : [],
    note: league === "jra"
      ? "同じオッズ・同じ頭数の馬と比べた中央の実績です。2024〜2026年は、サインが2つ以上の1〜3番人気は3着内率が3.6pt低く、単勝回収率75%・複勝回収率80%でした（サインなしは82%・85%）。「消し」ではなく「過信しない」印です。"
      : "同じオッズ・同じ頭数の馬と比べた地方2026年3〜12月の実績です。体重が大きく動いた馬でも3着以内に来ることは多く、「消し」ではなく「過信しない」印です。",
  } : null;

  return {
    caution,
    headline: main ? { name: main.name, line: lastRun(main) ? `前走${shortRaceName(lastRun(main)!.name)}${lastRun(main)!.finish}着から挑む` : null } : null,
    sub: paceText,
    facts: [...(kind ? [{ label: "レースの型", value: kind }] : []), { label: league === "nar" ? "近走の先行構成" : "展開", value: input.pace.label }, ...(input.confidence ? [{ label: "上位3頭への集中", value: input.confidence }] : [])],
    bets, axisNote: main && axisHorse && axisHorse.number !== main.number ? `買い目の軸は${axisHorse.number}番 ${axisHorse.name}です。買い目は人気も合わせて組むため、◎と違うことがあります。` : null,
    rows, recentLabel: hasRuns ? "近3走" : "近走4角", recentNote: hasRuns ? "右下の四角は近3走の着順（左が前走）" : "右下の四角は近走の4角順位（左が前走）", lanes, view, course,
  };
}
