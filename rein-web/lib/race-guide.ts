// 「このレースの取扱説明書」（2026-12-01 オーナー依頼。WAKE の📖レースの取扱説明書を競馬向けに作り直したもの）。
// 新しい予想ロジックは足さない。レースの型（lib/race-finder.ts の単勝オッズの割れ具合、鉄板は lib/bet-tabs.ts）ごとに、
// REIN が発走前に保存した予想が実際どうだったか（GUIDE_STATS）を使って、このレースの馬番入りで「見る順番」を案内する。
// 買い方は買い方タブの◎（buildBetTabs の recommended）と同じものを案内する（食い違わないように）。
// 数字の出し方：scripts/race-guide-stats.sql。確認結果（前半・後半でぶれないか）は docs/validation/race-guide-20261201.md。
import { buildBetTabs, naviBase, naviKey, naviStat, raceType, type RaceType } from "./bet-tabs";
import type { League } from "./race-finder";
import type { Ticket } from "./tickets";

// 型ごとの成績（%）。地方の solid は「固めで、REIN の本命が1番人気ではない」レース（鉄板を除いた固め）。
// 中央は鉄板の判定をしていない（狙い目ナビと同じ）ので、固めは1つ。
type Line = { n: number; mainWin: number; mainTop3: number; rivalTop3: number; pairWin: number; pairBoth: number; favWin: number; favTop3: number; rivalIsFav: number; longTop3: number };
export type GuideKind = "teppan" | "solid" | "middle" | "rough";
export const GUIDE_STATS: { from: string; to: string; races: Record<League, number>; leagues: Record<League, Partial<Record<GuideKind, Line>>> } = {
  from: "2026-09-27", to: "2026-12-01", races: { jra: 589, nar: 2871 },
  leagues: {
    nar: {
      teppan: { n: 704, mainWin: 64.9, mainTop3: 94.5, rivalTop3: 64.4, pairWin: 82.4, pairBoth: 59.7, favWin: 64.9, favTop3: 94.5, rivalIsFav: 0, longTop3: 18.1 },
      solid: { n: 379, mainWin: 24.8, mainTop3: 70.9, rivalTop3: 77.1, pairWin: 63.9, pairBoth: 47.3, favWin: 52.8, favTop3: 87.2, rivalIsFav: 56.2, longTop3: 14.9 },
      middle: { n: 848, mainWin: 33.8, mainTop3: 73.1, rivalTop3: 62.9, pairWin: 59.8, pairBoth: 39.5, favWin: 44.7, favTop3: 82.2, rivalIsFav: 21.9, longTop3: 22.2 },
      rough: { n: 940, mainWin: 28.5, mainTop3: 66.9, rivalTop3: 57.4, pairWin: 51.5, pairBoth: 29.3, favWin: 36.4, favTop3: 74.5, rivalIsFav: 21.2, longTop3: 34.3 },
    },
    jra: {
      solid: { n: 197, mainWin: 36.6, mainTop3: 78.5, rivalTop3: 64.4, pairWin: 59.7, pairBoth: 44.6, favWin: 45.1, favTop3: 85.1, rivalIsFav: 18.3, longTop3: 30.5 },
      middle: { n: 204, mainWin: 27.9, mainTop3: 64.8, rivalTop3: 52.2, pairWin: 48.1, pairBoth: 25.9, favWin: 36.8, favTop3: 70.5, rivalIsFav: 24.0, longTop3: 29.3 },
      rough: { n: 188, mainWin: 18.2, mainTop3: 50.0, rivalTop3: 43.1, pairWin: 43.4, pairBoth: 18.2, favWin: 26.7, favTop3: 62.4, rivalIsFav: 22.3, longTop3: 24.0 },
    },
  },
};

export const GUIDE_KINDS: Record<GuideKind | "pending", { label: string; color: string; title: string }> = {
  teppan: { label: "鉄板", color: "#fcd34d", title: "本命を軸に、相手を探すレース" },
  solid: { label: "固め", color: "#7dd3fc", title: "人気上位から相手を探すレース" },
  middle: { label: "中穴", color: "#cbd5e1", title: "本命と対抗を比べるレース" },
  rough: { label: "荒れそう", color: "#fda4af", title: "相手を広げるレース" },
  pending: { label: "判定待ち", color: "#67e8f9", title: "オッズがそろうと型が決まります" },
};

// 見る場所。race-dashboard.tsx がタブの切り替えとスクロールに使う。
export type GuideTarget = "picks" | "bets" | "roles" | "course" | "graded" | "comparison" | "formation" | "review";
export const TARGET_LABEL: Record<GuideTarget, string> = {
  picks: "本命・対抗・穴候補", bets: "買い方タブ", roles: "1〜3着適性", course: "このコースの傾向", graded: "重賞の過去傾向",
  comparison: "比較タブ", formation: "展開タブ", review: "結果タブ",
};

export type GuideHorse = { number: number; note: string };
export type GuideStep = { title: string; horses?: GuideHorse[]; why?: string; target?: GuideTarget };
export type GuidePlan = { role: string; horses?: number[]; text?: string };
export type RaceGuide = {
  kind: GuideKind | "pending"; label: string; color: string; title: string; lead: string;
  plan: GuidePlan[]; steps: GuideStep[]; skip: string; facts: string[]; basis: string;
};

type Horse = { number: number; name?: string; odds: number | null; popularity?: number; gate?: number; secondProbability?: number; thirdProbability?: number };
type Pick = { number: number; firstRank?: number } | null | undefined;
export type GuideInput = {
  league: League;
  horses: Horse[];
  picks: { status?: string; main?: Pick; rival?: Pick; longshot?: Pick; valueHorses?: Array<{ number: number }> } | null | undefined;
  tickets: Ticket[];
  ticketsHeld: boolean;
  course?: { name: string; bias: "inner" | "outer" | "flat" | null; diff: number | null } | null;
  graded?: boolean;
  finished?: boolean;
};

const pct = (v: number) => `${Math.round(v)}%`;
const md = (d: string, year = true) => `${year ? `${Number(d.slice(0, 4))}年` : ""}${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;

export function guideBasis(league: League) {
  return `数字は、REINが発走前に保存した予想（${md(GUIDE_STATS.from)}〜${md(GUIDE_STATS.to, GUIDE_STATS.to.slice(0, 4) !== GUIDE_STATS.from.slice(0, 4))}・${league === "nar" ? "地方" : "中央"}${GUIDE_STATS.races[league].toLocaleString()}レース）とその結果です。型は保存したときの単勝オッズで決めています。${league === "jra" ? "中央はレース数が少ないため参考程度にしてください。" : ""}的中や利益を約束するものではありません。`;
}

// 1番人気（単勝オッズが一番低い馬。同じなら馬番の小さい方。lib/bet-tabs.ts の raceType と同じ）。
function favoriteOf(horses: Horse[]) {
  return horses.filter(h => typeof h.odds === "number" && h.odds > 0)
    .reduce<Horse | null>((best, h) => !best || (h.odds as number) < (best.odds as number) || ((h.odds as number) === (best.odds as number) && h.number < best.number) ? h : best, null);
}

// 2着・3着の評価が高い馬（本命・対抗を除く）を相手の候補として足す。
function partnerCandidates(horses: Horse[], exclude: number[], count: number) {
  const out: GuideHorse[] = [];
  for (const [key, note] of [["secondProbability", "2着の評価1位"], ["thirdProbability", "3着の評価1位"]] as const) {
    const top = [...horses].filter(h => Number.isFinite(h[key]) && !exclude.includes(h.number) && !out.some(o => o.number === h.number))
      .sort((a, b) => (b[key] as number) - (a[key] as number) || a.number - b.number)[0];
    if (top) out.push({ number: top.number, note });
  }
  return out.slice(0, count);
}

function betPart(input: GuideInput, type: RaceType) {
  if (input.ticketsHeld) return { plan: "買い目の準備待ち", step: { title: "買い目がそろったら「買い方タブ」の◎を確認", why: "参考買い目は、着順の評価と全頭の人気がそろってから作ります。", target: "bets" as const }, avoid: [] as string[] };
  const built = buildBetTabs(input.league, input.tickets, type);
  const pick = built.tabs.find(t => t.key === built.recommended);
  const avoid = built.tabs.filter(t => t.mark === "✕").map(t => t.label);
  if (!pick || !pick.stat) return { plan: "買い方タブで確認", step: { title: "買い方は「買い方タブ」で確認", why: "この型で比べられる買い方がまだありません。", target: "bets" as const }, avoid };
  // ◎でも回収率70%未満（✕）なら、向く買い方が無い型として見送りも案内する（買い方タブの印と食い違わないように）。
  if (pick.mark === "✕") return {
    plan: "見送りも選択肢", avoid,
    step: { title: "この型では、どの買い方も回収率70%未満", why: `一番高い「${pick.label}」でも回収率${pick.stat.roi}%（的中率${pick.stat.hitRate}%、${pick.stat.races.toLocaleString()}レース）でした。買うなら少額にするか、見送りも選択肢です。`, target: "bets" as const },
  };
  const s = pick.stat, under = s.roi < 100;
  const caution = type.kind === "rough" ? "当たる回数は少なめです。かけすぎに注意してください。" : type.kind === "solid" ? "点数を広げすぎないのがこのタイプの基本です。" : "";
  return {
    plan: `◎ ${pick.label}（${pick.type}）`,
    step: {
      title: `買い目は買い方タブの ◎「${pick.label}」`,
      why: `◎は、同じ型のレースで過去の回収率が一番高かった買い方です（的中率${s.hitRate}%・回収率${s.roi}%、${s.races.toLocaleString()}レース）。${under ? "回収率は100%を超えていません。" : ""}${caution}`,
      target: "bets" as const,
    },
    avoid,
  };
}

function courseStep(input: GuideInput): GuideStep | null {
  const c = input.course;
  if (!c || (c.bias !== "inner" && c.bias !== "outer") || c.diff === null) return null;
  const inner = c.bias === "inner";
  const horses = input.horses.filter(h => typeof h.gate === "number" && (inner ? h.gate <= 3 : h.gate >= 6)).sort((a, b) => a.number - b.number)
    .map(h => ({ number: h.number, note: `${h.gate}枠` }));
  return {
    title: `このコースは${inner ? "内枠（1〜3枠）" : "外枠（6〜8枠）"}が有利`, horses,
    why: `${c.name}の2019年からの結果で、${inner ? "内枠" : "外枠"}の3着内率が${Math.abs(c.diff)}pt高いコースです。REINの予想には入れていない過去の事実なので、迷ったときの決め手に使ってください。`,
    target: "course",
  };
}

export function buildRaceGuide(input: GuideInput): RaceGuide | null {
  const { league, horses } = input;
  if (horses.length < 5) return null;
  const basis = guideBasis(league);
  const picks = input.picks, main = picks?.status === "ready" ? picks.main?.number : undefined, rival = picks?.status === "ready" ? picks.rival?.number : undefined;
  const type = main != null ? raceType(league, horses, main) : null;
  const extras = [courseStep(input), input.graded ? { title: "同じ重賞の過去の結果と展開を見る", why: "このレースの過去の1〜3着の人気・脚質と、似た展開になったときの評価をまとめています。", target: "graded" as const } : null].filter((s): s is GuideStep => !!s);
  const tail: GuideStep[] = input.finished ? [{ title: "レース後は「結果」で答え合わせ", why: "本命・対抗・参考買い目がどうだったかを、着順と払戻で確かめられます。", target: "review" }] : [];

  if (!type || main == null) {
    const p = GUIDE_KINDS.pending;
    return {
      kind: "pending", ...p,
      lead: picks?.status !== "ready" ? "REINの評価がそろうと、本命・対抗とレースの型が決まり、見る順番を案内します。" : "全頭の単勝オッズがそろうと、レースの型（鉄板・固め・中穴・荒れそう）を判定し、型ごとの見る順番を案内します。",
      plan: [{ role: "今は", text: "1〜3着適性と馬の比較" }, { role: "買い方", text: "型が決まってから" }],
      steps: [
        { title: "1〜3着適性で、勝ち切る馬と相手向きの馬を分けて見る", why: "1着・2着・3着それぞれの評価が高い馬を並べています。同じ馬が複数の着順に出ることもあります。", target: "roles" },
        ...extras,
        { title: "オッズがそろったら、もう一度このアイコンを開く", why: "型は単勝オッズの割れ具合で決めます。発走が近づくとオッズが出そろいます。" },
        ...tail,
      ],
      skip: "", facts: [], basis,
    };
  }

  const kind: GuideKind = naviKey(league, type) as GuideKind;
  const s = GUIDE_STATS.leagues[league][kind];
  if (!s) return null;
  const meta = GUIDE_KINDS[kind];
  const fav = favoriteOf(horses), favNo = fav?.number ?? null;
  const bet = betPart(input, type);
  const navi = naviStat(league, naviKey(league, type)), base = naviBase(league);
  const longshot = picks?.longshot?.number;
  const values = (picks?.valueHorses ?? []).map(v => v.number).filter(n => n !== main && n !== rival && n !== longshot);
  const pop = (n: number | null | undefined) => { const h = horses.find(x => x.number === n); return h?.popularity ? `${h.popularity}番人気` : "人気未確認"; };
  const skips: string[] = [];
  if (bet.avoid.length) skips.push(`${bet.avoid.join("・")}（この型で回収率70%未満）`);
  const facts = [
    `REINの本命：1着 ${pct(s.mainWin)}・3着内 ${pct(s.mainTop3)}`,
    `1番人気：1着 ${pct(s.favWin)}・3着内 ${pct(s.favTop3)}`,
    `本命か対抗が1着 ${pct(s.pairWin)}・2頭そろって3着内 ${pct(s.pairBoth)}`,
    `3連複が万馬券 ${pct(navi.trioMan)}（全体 ${pct(base.trioMan)}）`,
  ];
  const common = { kind, ...meta, facts, basis };

  if (kind === "teppan") {
    const partners = [...(rival != null ? [{ number: rival, note: "対抗" }] : []), ...partnerCandidates(horses, [main, ...(rival != null ? [rival] : [])], 2)];
    skips.push(`穴候補（この型では3着内 ${pct(s.longTop3)}）`);
    return {
      ...common,
      lead: `人気が集中し、REINの本命（${main}番）も1番人気。この型で本命が3着内に来たのは${pct(s.mainTop3)}、勝ったのは${pct(s.mainWin)}です。`,
      plan: [{ role: "軸", horses: [main], text: "本命" }, { role: "相手", horses: partners.map(p => p.number) }, { role: "買い方", text: bet.plan }],
      steps: [
        { title: "相手（2・3着）を「1〜3着適性」で比べる", horses: partners, why: `この型で本命と対抗がそろって3着内に来たのは${pct(s.pairBoth)}。本命が崩れることは少なく、相手選びで結果が分かれます。対抗の3着内は${pct(s.rivalTop3)}なので、2着・3着の評価が高い馬も比べてください。`, target: "roles" },
        ...extras, bet.step, ...tail,
      ],
      skip: skips.join("、"),
    };
  }

  if (kind === "solid") {
    const split = favNo !== null && favNo !== main;
    if (league === "nar") skips.push(`穴候補（この型では3着内 ${pct(s.longTop3)}）`);
    const partners = [...(rival != null ? [{ number: rival, note: "対抗" }] : []), ...partnerCandidates(horses, [main, ...(rival != null ? [rival] : []), ...(favNo !== null ? [favNo] : [])], 1)];
    return {
      ...common,
      title: split ? "1番人気とREINの本命を比べるレース" : meta.title,
      lead: split
        ? `人気は${favNo}番に集中していますが、REINの本命は${main}番です。この型で1番人気が3着内に来たのは${pct(s.favTop3)}、REINの本命は${pct(s.mainTop3)}でした。`
        : `人気が上位に集中しています。この型でREINの本命が3着内に来たのは${pct(s.mainTop3)}（1番人気は${pct(s.favTop3)}）。`,
      plan: split
        ? [{ role: "1番人気", horses: [favNo as number], text: "外さない" }, { role: "本命", horses: [main], text: "相手の候補" }, { role: "買い方", text: bet.plan }]
        : [{ role: "軸", horses: [main], text: "本命" }, { role: "相手", horses: partners.map(p => p.number) }, { role: "買い方", text: bet.plan }],
      steps: split ? [
        { title: `1番人気（${favNo}番）は外さない`, horses: [{ number: favNo as number, note: `単勝 ${fav?.odds}倍` }], why: `この型で1番人気の3着内は${pct(s.favTop3)}、1着は${pct(s.favWin)}。REINの評価が低くても、人気どおりに来ることが多い型です。「比較」タブで本命と並べて見られます。`, target: "comparison" },
        { title: `REINの本命（${main}番）は2・3着の候補として見る`, horses: [{ number: main, note: pop(main) }], why: `この型でREINの本命が勝ったのは${pct(s.mainWin)}、3着内は${pct(s.mainTop3)}。勝ち切りより、相手に入れる見方が数字に合います。`, target: "roles" },
        ...extras, bet.step, ...tail,
      ] : [
        { title: "相手（2・3着）を「1〜3着適性」で比べる", horses: partners, why: `この型で本命と対抗がそろって3着内に来たのは${pct(s.pairBoth)}、対抗の3着内は${pct(s.rivalTop3)}です。`, target: "roles" },
        ...extras, bet.step, ...tail,
      ],
      skip: skips.join("、"),
    };
  }

  if (kind === "middle") {
    const heads = [main, ...(rival != null ? [rival] : [])];
    return {
      ...common,
      lead: `人気がほどよく割れています。この型で本命か対抗が勝ったのは${pct(s.pairWin)}、本命の3着内は${pct(s.mainTop3)}（1番人気は${pct(s.favTop3)}）です。`,
      plan: [{ role: "頭の候補", horses: heads, text: heads.length > 1 ? "どちらか" : "" }, { role: "相手", text: "1〜3着適性の上位" }, { role: "買い方", text: bet.plan }],
      steps: [
        { title: rival != null ? `本命（${main}番）と対抗（${rival}番）を比べる` : `本命（${main}番）の根拠を確かめる`, horses: heads.map(n => ({ number: n, note: `${n === main ? "本命" : "対抗"}・${pop(n)}` })), why: `この型で本命か対抗が勝ったのは${pct(s.pairWin)}。「比較」タブで2頭の条件・近走を並べて見られます。迷ったら両方を頭にします。`, target: "comparison" },
        { title: "展開で評価が入れ替わらないか確認", why: "「展開」タブでは、ペースが変わったときに各馬の評価がどう動くかを見られます。頭の2頭で迷ったときの材料です。", target: "formation" },
        ...extras, bet.step, ...tail,
      ],
      skip: skips.join("、"),
    };
  }

  // rough
  const wide = [...(longshot != null && longshot !== main && longshot !== rival ? [{ number: longshot, note: "穴候補" }] : []), ...values.slice(0, 3).map(n => ({ number: n, note: "妙味馬" }))];
  return {
    ...common,
    lead: `人気が多くの馬に割れています。この型では本命でも3着内は${pct(s.mainTop3)}、本命と対抗がそろって3着内は${pct(s.pairBoth)}です。`,
    plan: [{ role: "本命", horses: [main] }, { role: "相手", horses: wide.map(w => w.number), text: wide.length ? "まで広げる" : "1〜3着適性の上位まで広げる" }, { role: "買い方", text: bet.plan }],
    steps: [
      { title: "相手は穴候補・妙味馬まで広げる", horses: wide, why: `この型で穴候補が3着内に来たのは${pct(s.longTop3)}${s.longTop3 >= 30 ? "（3回に1回ほど）" : ""}。本命と対抗の2頭だけで決まることは少ない型です（2頭そろって3着内 ${pct(s.pairBoth)}）。`, target: "picks" },
      { title: "展開で浮上する馬を確認", why: "「展開」タブでは、ペースが変わったときに評価が上がる馬を見られます。相手を広げるときの材料です。", target: "formation" },
      ...extras, bet.step, ...tail,
    ],
    skip: skips.join("、"),
  };
}
