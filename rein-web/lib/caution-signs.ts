// 「注意サイン」：オッズが見込むより3着内に来にくい条件の札（2026-12-28 オーナー決定「中央・地方とも入れる」）。
// 新しい予想はしない。事実（前走からの間隔・クラス・馬体重）に札を付け、検証の数字を添えるだけ。
// 検証：docs/validation/caution-signs-20261228.md（同じ年・同じ単勝オッズ帯・同じ頭数帯の馬との差）。
// 中央：2022〜23年と2024〜26年の両方で同じ向き。地方：2026年3〜12月の3期間とも同じ向き。
// どの札も回収率は100%未満。「消し」ではなく「過信しない」印として出す。
import type { Horse } from "./horse-types";

export type Rotation = {
  last_date: string; days: number; days_before_last: number | null;
  last_finish: number | null; class_up: boolean; first_dirt: boolean;
};
export type CautionSign = { key: "layoff" | "firstDirt" | "secondUp" | "classUp" | "lastSecond" | "weightUp" | "weightDown"; label: string; detail: string };

export const LAYOFF_DAYS = 180;
export const WEIGHT_SWING_KG = 10;
// 危険人気馬にする注意サインの数（中央の1〜3番人気）
export const DANGER_SIGNS = 2;

const months = (days: number) => Math.floor(days / 30);

// 中央のローテ注意サイン。rotation は中央の平地の走りだけで数えている（api/rein_core.py rotation_facts）。
// 近走にそれより新しい走り（地方の交流重賞など）があるときは、前走が中央ではないので何も出さない。
export function rotationSigns(horse: Pick<Horse, "rotation" | "recent">): CautionSign[] {
  const r = horse.rotation;
  if (!r || !Number.isFinite(r.days) || r.days < 0) return [];
  const newest = horse.recent?.runs?.[0]?.[0];
  if (newest && newest > r.last_date) return [];
  const out: CautionSign[] = [];
  if (r.days >= LAYOFF_DAYS) out.push({ key: "layoff", label: `休み明け${months(r.days)}か月`, detail: "前走から半年以上あいた馬は、同じオッズの馬より3着内率が2.5〜3.4pt低い" });
  if (r.first_dirt) out.push({ key: "firstDirt", label: "初ダート", detail: "初めてダートを走る馬は、同じオッズの馬より3着内率が2.3〜3.4pt低い" });
  if (r.days_before_last !== null && r.days_before_last >= 90 && r.days <= 42) out.push({ key: "secondUp", label: "叩き2走目", detail: "休み明けを1回使った次の走りは、同じオッズの馬より3着内率が1.2〜1.7pt低い（2024〜26年）" });
  if (r.last_finish === 1 && r.class_up) out.push({ key: "classUp", label: "昇級初戦", detail: "前走を勝って上のクラスに上がった初戦は、同じオッズの馬より3着内率が1.7〜2.0pt低い" });
  if (r.last_finish === 2) out.push({ key: "lastSecond", label: "前走2着", detail: "前走2着の馬は、同じオッズの馬より1着率が0.5〜1.2pt低く、単勝回収率も低い" });
  return out;
}

// 地方：当日の馬体重が前走から10kg以上動いた馬。
export function weightSigns(horse: Pick<Horse, "weightChange">): CautionSign[] {
  const change = horse.weightChange;
  if (typeof change !== "number" || !Number.isFinite(change) || Math.abs(change) < WEIGHT_SWING_KG) return [];
  return change > 0
    ? [{ key: "weightUp", label: `馬体重 +${change}kg`, detail: "馬体重が10kg以上増えた馬は、同じオッズの馬より3着内率が1.0〜3.2pt低い" }]
    : [{ key: "weightDown", label: `馬体重 −${Math.abs(change)}kg`, detail: "馬体重が10kg以上減った馬は、同じオッズの馬より3着内率が1.2〜1.8pt低い" }];
}

export function cautionSigns(league: "jra" | "nar" | undefined, horse: Pick<Horse, "rotation" | "recent" | "weightChange">): CautionSign[] {
  return league === "nar" ? weightSigns(horse) : rotationSigns(horse);
}

// 中央の危険人気馬：1〜3番人気で注意サインが2つ以上。
// 2024〜26年：同じオッズ・頭数の馬より3着内率 −3.6pt、単勝回収率75%（サインなし82%）、複勝回収率80%（同85%）。
export function rotationDanger<T extends Pick<Horse, "rotation" | "recent" | "popularity" | "number">>(horses: T[]): T[] {
  return horses.filter(h => h.popularity > 0 && h.popularity <= 3 && rotationSigns(h).length >= DANGER_SIGNS).sort((a, b) => a.popularity - b.popularity);
}
