"use client";
// 📰 競馬新聞ページ：レース画面の1ページ目。中身は lib/race-newspaper.ts、見た目は race-newspaper.module.css。
import type { ReactNode } from "react";
import { FreeLocked } from "@/components/free-mode";
import { buildNewspaper, paperPercent, type NewspaperInput } from "@/lib/race-newspaper";
import type { Horse } from "@/lib/horse-types";
import s from "./race-newspaper.module.css";

/** 「1%未満」は幅を取るので、「未満」だけ小さく出す。 */
function Percent({ value }: { value: number }) {
  const [number, below] = paperPercent(value).split(/(?=未満)/);
  return <>{number}{below && <small>{below}</small>}</>;
}
function Num({ horse, round, strong }: { horse: Horse; round?: boolean; strong?: boolean }) {
  return <i data-gate={horse.gate ?? 0} className={`${s.num} ${round ? s.round : ""} ${strong ? s.strong : ""}`}>{horse.number}</i>;
}
const Bar = ({ title, note }: { title: string; note?: string }) => <h2 className={s.bar}>{title}{note && <small>{note}</small>}</h2>;

export function RaceNewspaper({ input, start, startsAt, updated, scratched, onHorse, notice }: {
  input: NewspaperInput; start: string; startsAt?: number | null; updated: string; scratched?: Array<{ number: number; name: string }>;
  onHorse: (horse: Horse) => void; notice?: ReactNode;
}) {
  const paper = buildNewspaper(input);
  const { race, horses, free } = input;
  const [place, ...rest] = race.title.split(" ");
  const nar = race.league === "nar";
  // 中央「阪神11R 朝日杯… GI」、地方「金沢 11R 片町…」
  const raceNo = /^\d+R$/.test(rest[0] ?? "") ? `${place}${rest.shift()}` : place;
  const main = paper.rows.find(r => r.mark === "◎")?.horse;
  const time = /(\d{1,2}:\d{2})/.exec(updated)?.[1];
  const hasOdds = horses.some(h => h.odds !== null);
  return <article className={s.paper} aria-label="競馬新聞" data-testid="race-newspaper">
    <header className={s.mast}><p className={s.title}>REIN競馬新聞</p>
      <p className={s.date}>{startsAt ? new Date(startsAt).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", month: "long", day: "numeric", weekday: "short" }) : ""}<br />{hasOdds ? time ? `${time}のオッズ` : "オッズ取得済み" : "オッズは当日に出ます"}</p></header>
    <div className={s.race}><div><h1>{raceNo} {rest.join(" ")}</h1><p>{[race.course, race.condition && `馬場 ${race.condition}`, `${horses.length}頭`].filter(Boolean).join("　")}</p></div>
      <p className={s.start}>発走<b>{start}</b></p></div>
    {notice}
    <div className={s.head}>{paper.headline ? <p className={s.headline}>◎{paper.headline.name}{paper.headline.line && <><br />{paper.headline.line}</>}</p> : <p className={s.headline}>評価の取得を待っています</p>}
      <p className={s.sub}>{paper.sub}</p></div>
    <dl className={s.facts}>{paper.facts.map(f => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>

    <Bar title="参考買い目" note={paper.bets.length ? "本線だけ。対抗・穴は「まとめ」" : undefined} />
    {free ? <FreeLocked className="m-2.5" title="参考買い目（本線・対抗・穴）" text="REINの評価から作った単勝〜3連単の参考買い目は会員版で見られます。" />
      : paper.bets.length ? <div className={s.bets}>{paper.bets.map(b => <div key={b.type}><b className={s.betType}>{b.type}</b>
        <p>{b.axis !== null && <strong>{b.axis}</strong>}{b.axis !== null && b.partners.length > 0 && " − "}{b.partners.map((p, i) => <span key={p}>{p}{b.axis !== null && !p.includes("-") && i < b.partners.length - 1 ? "・" : ""}</span>)}</p><small>{b.points}点</small></div>)}
        {paper.axisNote && <p className={s.note}>{paper.axisNote}</p>}</div>
      : <p className={s.note}>買い目は、人気と着順の評価がそろってから出ます。</p>}

    <Bar title="出走表" note={paper.recentNote} />
    <div className={s.th} aria-hidden="true"><span>印</span><span>番</span><span>馬名・騎手・短評</span><span>単勝</span><span>予想 1着/3着内</span></div>
    {paper.rows.map(({ horse, mark, comment, win, top3, recent, signs }) => <button type="button" key={horse.number} onClick={() => onHorse(horse)} data-horse={horse.number} className={`${s.row} ${mark ? s.on : ""}`}>
      <span className={`${s.mark} ${mark === "◎" ? s.red : ""}`}>{mark}</span><Num horse={horse} />
      <span className={s.name}><b>{horse.name}</b><span>{[horse.jockey?.replace(/\s+/g, ""), horse.style].filter(Boolean).join("　")}</span></span>
      <span className={s.odds}><b className={horse.odds !== null && horse.odds < 10 ? s.red : ""}>{horse.odds === null ? "—" : horse.odds.toFixed(1)}</b><span>{horse.popularity > 0 ? `${horse.popularity}番人気` : "当日"}</span></span>
      <span className={s.pct}>{win === null || top3 === null ? "—" : <><b><Percent value={win} /></b>/<Percent value={top3} /></>}</span>
      <em className={s.comment}>{comment}</em>
      <span className={s.recent} aria-label={paper.recentLabel}>{recent.map((r, i) => <i key={i} data-rank={r.rank !== null && r.rank <= 3 ? r.rank : 0}>{r.rank ?? "－"}</i>)}</span>
      {signs.length > 0 && <span className={s.signs} aria-label="注意サイン">{signs.map(x => <i key={x.key}>{x.label}</i>)}</span>}
    </button>)}
    {!!scratched?.length && <p className={s.note}>取消・除外：{scratched.map(x => `${x.number} ${x.name}`).join("、")}</p>}
    <p className={s.note}>馬を押すと詳しいデータが開きます。▲は1着適性で◎○☆の次の馬{free ? "" : "、△は馬連の本線に入っている馬"}です。</p>

    {paper.caution && <><Bar title="注意サイン" note="オッズの見込みより3着内に来にくい条件" />
      <div className={s.caution} data-testid="caution-signs">
        {paper.caution.danger.length > 0 && <p className={s.danger}><b>危険人気馬</b>{paper.caution.danger.map(h => `${h.number} ${h.name}（${h.popularity}番人気）`).join("・")}</p>}
        {paper.caution.horses.map(({ horse, signs }) => <div key={horse.number}><Num horse={horse} /><ul>{signs.map(x => <li key={x.key}><b>{x.label}</b>{x.detail}</li>)}</ul></div>)}
        <p className={s.note}>{paper.caution.note}</p>
      </div></>}

    {paper.lanes.length > 0 && <><Bar title="展開の想定" note={nar ? "左が前。地方は参考" : "左が前"} />
      <div className={s.lanes} style={{ gridTemplateColumns: `repeat(${paper.lanes.length}, minmax(0, 1fr))` }}>{paper.lanes.map(l => <div key={l.style}><b>{l.style}</b><div>{l.horses.map(h => <Num key={h.number} horse={h} round strong={h.number === main?.number} />)}</div></div>)}</div></>}
    {paper.view.length > 0 && <><Bar title="REINの見解" /><div className={s.view}>{paper.view.map(v => <p key={v}>{v}</p>)}</div></>}
    {paper.course && <><Bar title="このコースの傾向" note={paper.course.period} />
      <p className={s.course}><b>{paper.course.name}</b>　{paper.course.headline}<br />1番人気の成績　1着 <b>{paper.course.fav.win}%</b>　3着内 <b>{paper.course.fav.top3}%</b></p></>}
    <p className={s.foot}>予想の1着・3着内％は、いまの単勝オッズを過去の成績に合わせて直した目安です。的中や利益を保証するものではありません。オッズは公式でご確認ください。馬券は20歳から。</p>
  </article>;
}
