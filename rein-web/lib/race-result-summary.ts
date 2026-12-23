// レース画面の「分かりやすさ」用の小さな決まり（2026-12-23 オーナー依頼「見やすさ・分かりやすさ改善」）。
// 予想そのもの（印・買い目の作り方）は変えず、すでにある予想を画面でどう見せるかだけを決める。
// このファイルは他の lib を読み込まない（tests/*.test.mjs が単体で読み込むため）。

type PickLike = { number: number } | null | undefined;
export type PicksLike = { status?: string; main?: PickLike; rival?: PickLike; longshot?: PickLike; valueHorses?: Array<{ number: number }> } | null | undefined;
type TicketLike = { type: string; tiers: Array<{ group: string; selections: string[] }> };
type PayoutLike = { type: string; selection: string; payout: number };
type HorseLike = { number: number; name: string; mark?: string; popularity?: number };
type FinisherLike = { number: number; finish: number; name?: string; popularity?: number };

// 印。中央は保存データに印（◎○☆・）が入っているのでそのまま使う。地方は印が空なので、本命・対抗・穴候補から付ける。
// 印の無い馬は空文字（以前は全馬に「・」が付いて、地方では全頭が同じ見た目になっていた）。
export function markFor(horse: { number: number; mark?: string }, picks: PicksLike): string {
  const own = (horse.mark ?? "").trim();
  if (own && own !== "・" && own !== "消") return own;
  if (picks?.status && picks.status !== "ready") return "";
  if (picks?.main?.number === horse.number) return "◎";
  if (picks?.rival?.number === horse.number) return "○";
  if (picks?.longshot?.number === horse.number) return "☆";
  return "";
}

export function roleFor(number: number, picks: PicksLike): string | null {
  if (!picks || (picks.status && picks.status !== "ready")) return null;
  if (picks.main?.number === number) return "本命";
  if (picks.rival?.number === number) return "対抗";
  if (picks.longshot?.number === number) return "穴候補";
  if (picks.valueHorses?.some(v => v.number === number)) return "妙味馬";
  return null;
}

// 参考買い目の「軸」＝単勝の本線の馬。買い目は人気を重く見て組むので、本命（REINの1着評価1位）と違うことがある
// （2026年12月の保存予想で、中央216Rのうち113R・地方957Rのうち476R）。
export function ticketAxis(tickets: TicketLike[] | null | undefined): number | null {
  const win = tickets?.find(t => t.type === "単勝")?.tiers.find(t => t.group === "本線")?.selections[0];
  const n = Number(win);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// 払戻の券種名をそろえる。地方は「三連複」「枠連複」「馬連複」と書かれることがある。
export function betTypeKey(type: string): string {
  return type.trim().replace(/^三連/, "3連").replace(/^(枠連|馬連)複$/, "$1").replace(/^馬連単$/, "馬単");
}
function selectionKey(value: string, ordered: boolean) {
  const numbers = (value.match(/\d+/g) ?? []).map(Number);
  return (ordered ? numbers : numbers.sort((a, b) => a - b)).join("-");
}

export type ResultLine = { type: string; status: "hit" | "miss" | "unavailable"; returnYen: number; points: number; hits: string[] };
export type ResultSummary = {
  top3: Array<{ finish: number; number: number; name: string; popularity: number | null; mark: string; role: string | null }>;
  main: { number: number; name: string; finish: number | null } | null;
  lines: ResultLine[] | null; // null＝照合しない（発走前に保存した予想ではない・買い目が無い）
  hitCount: number;
};

// 確定したレースの答え合わせ（画面の上に出す要約）。照合するのは「本線」だけ。対抗・穴はこれまでどおり下の成績で見る。
export function raceResultSummary(input: {
  finished: boolean; finishers: FinisherLike[]; horses: HorseLike[]; picks: PicksLike;
  tickets: TicketLike[] | null | undefined; payouts: PayoutLike[] | null | undefined; prestart: boolean;
}): ResultSummary | null {
  if (!input.finished || !input.finishers.length) return null;
  const pop = (f: FinisherLike) => {
    const own = typeof f.popularity === "number" && f.popularity > 0 ? f.popularity : null;
    const saved = input.horses.find(h => h.number === f.number)?.popularity;
    return own ?? (typeof saved === "number" && saved > 0 ? saved : null);
  };
  const top3 = [...input.finishers].filter(f => f.finish >= 1 && f.finish <= 3).sort((a, b) => a.finish - b.finish || a.number - b.number).map(f => {
    const horse = input.horses.find(h => h.number === f.number);
    return { finish: f.finish, number: f.number, name: f.name || horse?.name || "", popularity: pop(f), mark: horse ? markFor(horse, input.picks) : "", role: roleFor(f.number, input.picks) };
  });
  const mainNumber = input.picks?.main?.number;
  const mainHorse = mainNumber ? input.horses.find(h => h.number === mainNumber) : undefined;
  const main = mainHorse ? { number: mainHorse.number, name: mainHorse.name, finish: input.finishers.find(f => f.number === mainHorse.number)?.finish ?? null } : null;
  const payouts = input.payouts ?? [];
  const tickets = input.tickets ?? [];
  const lines = input.prestart && tickets.length ? tickets.flatMap(ticket => {
    const tier = ticket.tiers.find(t => t.group === "本線" && t.selections.length);
    if (!tier) return [];
    const type = betTypeKey(ticket.type), ordered = type === "馬単" || type === "3連単";
    const results = payouts.filter(p => betTypeKey(p.type) === type);
    const hits = results.filter(p => tier.selections.some(s => selectionKey(s, ordered) === selectionKey(p.selection, ordered)));
    return [{ type: ticket.type === "三連複" ? "3連複" : ticket.type, status: !results.length ? "unavailable" as const : hits.length ? "hit" as const : "miss" as const,
      returnYen: hits.reduce((sum, p) => sum + p.payout, 0), points: tier.selections.length, hits: hits.map(p => p.selection) }];
  }) : null;
  return { top3, main, lines, hitCount: lines?.filter(l => l.status === "hit").length ?? 0 };
}
