import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const built = await build({ entryPoints: [fileURLToPath(new URL("../lib/race-newspaper.ts", import.meta.url))], bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent" });
const { buildNewspaper, paperBet, paperMarks, paperPercent, shortRaceName } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);

const run = (name, finish, speed = 3) => ["2026-11-01", name, "", finish, speed, 3, "1"];
const horse = (number, extra = {}) => ({ number, gate: number, name: `馬${number}`, score: 80, odds: number * 2, popularity: number, mark: "", style: "先行", verdict: "", positives: [], cautions: [],
  firstProbability: 1 / number, earlyPosition: number, recent: { g1: 0, runs: [run("テスト賞", number)] }, ...extra });
const pick = (number, role) => ({ number, role, firstRank: 1 });
const ticket = (type, main) => ({ type, tiers: [{ group: "本線", points: main.length, selections: main }, { group: "対抗", points: 1, selections: ["9-9"] }] });
const base = (extra = {}) => ({
  race: { league: "jra", title: "阪神11R 朝日杯 GI", course: "芝・右・外 1600m", condition: "良" }, rolesReady: true, pace: { label: "平均" },
  picks: { status: "ready", main: pick(1, "本命"), rival: pick(2, "対抗"), longshot: pick(5, "穴候補"), longshotCandidates: [], longshotStatus: "selected" },
  horses: [1, 2, 3, 4, 5, 6].map(n => horse(n)), tickets: [ticket("単勝", ["4"]), ticket("馬連", ["1-4", "1-2", "1-6"])], ...extra,
});

test("印は◎○☆が今の予想のまま、▲は1着適性の次、△は馬連本線の残り", () => {
  assert.deepEqual(Object.fromEntries(paperMarks(base())), { 1: "◎", 2: "○", 5: "☆", 3: "▲", 4: "△", 6: "△" });
});
test("評価が保留なら印を付けず、買い目が保留なら△も買い目も出さない", () => {
  assert.equal(paperMarks(base({ rolesReady: false })).size, 0);
  const paper = buildNewspaper(base({ ticketsHeld: true }));
  assert.equal(paper.bets.length, 0);
  assert.ok(!paper.rows.some(r => r.mark === "△"));
});
test("全部の目に入る馬がいれば軸でまとめ、いなければ目をそのまま並べる", () => {
  assert.deepEqual(paperBet("馬連", ["4-11", "11-13"]), { type: "馬連", points: 2, axis: 11, partners: ["4", "13"], combos: ["4-11", "11-13"] });
  assert.deepEqual(paperBet("3連複", ["1-3-11", "1-3-12", "4-5-6"]), { type: "3連複", points: 3, axis: null, partners: ["1-3-11", "1-3-12", "4-5-6"], combos: ["1-3-11", "1-3-12", "4-5-6"] });
  assert.deepEqual(paperBet("単勝", ["11"]), { type: "単勝", points: 1, axis: 11, partners: [], combos: ["11"] });
});
test("◎と買い目の軸が違うときだけ説明を出す", () => {
  assert.match(buildNewspaper(base()).axisNote, /4番/);
  assert.equal(buildNewspaper(base({ tickets: [ticket("単勝", ["1"])] })).axisNote, null);
});
test("オッズが1頭でも欠けると3着内％と型を出さない", () => {
  const horses = base().horses; horses[2].odds = null;
  const paper = buildNewspaper(base({ horses }));
  assert.ok(paper.rows.every(r => r.top3 === null && r.win === null));
  assert.ok(!paper.facts.some(f => f.label === "レースの型"));
});
test("無料版は買い目・△・レースの型・コース傾向を出さない（買い目が届いていても）", () => {
  const paper = buildNewspaper(base({ free: true, tickets: [] }));
  assert.equal(paper.bets.length, 0);
  assert.equal(paper.course, null);
  assert.ok(!paper.facts.some(f => f.label === "レースの型"));
  assert.ok(!paper.rows.some(r => r.mark === "△"));
  assert.ok(!buildNewspaper(base({ free: true })).rows.some(r => r.mark === "△"));
});
test("地方は着順がないので近走の最後のコーナーを出し、短評は馬体重にする", () => {
  const horses = base().horses.map(h => ({ ...h, recent: undefined, recentPositions: ["4-4-2-2", "1-1", ""], weight: 480, weightChange: -2 }));
  const paper = buildNewspaper(base({ horses, race: { league: "nar", title: "金沢 11R 片町賞", course: "ダート1400m 右", condition: "良" } }));
  assert.equal(paper.recentLabel, "近走4角");
  assert.deepEqual(paper.rows[1].recent, [{ rank: 2 }, { rank: 1 }, { rank: null }]);
  assert.equal(paper.rows[1].comment, "480kg(-2)");
});
test("短評：全勝・上がり1位・レース名の短縮", () => {
  const horses = base().horses;
  horses[2].recent.runs = [run("サウジアラビアロイヤルC", 1), run("メイクデビュー東京", 1)];
  horses[3].recent.runs = [run("2歳未勝利", 2, 1)];
  const rows = buildNewspaper(base({ horses })).rows;
  assert.equal(rows[2].comment, "サウジRC1着・2戦2勝");
  assert.equal(rows[3].comment, "未勝利2着・上がり1位");
  assert.equal(shortRaceName("メイクデビュー阪神"), "新馬");
});
test("予想は1着％と3着内％の両方を出し、1着％は全頭で100％、1％未満は0％と書かない", () => {
  const rows = buildNewspaper(base()).rows;
  assert.ok(Math.abs(rows.reduce((sum, r) => sum + r.win, 0) - 1) < 1e-9);
  assert.ok(rows.every(r => r.top3 >= r.win));
  assert.deepEqual([0.004, 0.152, 0.3].map(paperPercent), ["1%未満", "15%", "30%"]);
});
test("ばんえい・障害では隊列と％を出さない", () => {
  const paper = buildNewspaper(base({ race: { league: "nar", title: "帯広 1R", course: "ばんえい200m", condition: "" } }));
  assert.equal(paper.lanes.length, 0);
  assert.ok(paper.rows.every(r => r.top3 === null && r.win === null));
});

test("注意サイン：中央はローテ、地方は馬体重。無料版と障害には出さない", () => {
  const rot = (over = {}) => ({ last_date: "2026-11-01", days: 28, days_before_last: 21, last_finish: 5, class_up: false, first_dirt: false, ...over });
  const horses = [horse(1, { rotation: rot({ days: 211, last_finish: 1, class_up: true }) }), horse(2, { rotation: rot({ last_finish: 2 }) }), horse(3, { rotation: rot() }), horse(4), horse(5), horse(6, { rotation: rot({ days: 300, first_dirt: true }) })];
  const paper = buildNewspaper(base({ horses }));
  assert.deepEqual(paper.rows.map(r => r.signs.map(s => s.key)), [["layoff", "classUp"], ["lastSecond"], [], [], [], ["layoff", "firstDirt"]]);
  assert.deepEqual(paper.caution.horses.map(r => r.horse.number), [1, 2, 6]);
  assert.deepEqual(paper.caution.danger.map(h => h.number), [1]); // 6番は6番人気なので危険人気馬にしない
  assert.equal(buildNewspaper(base()).caution, null);
  assert.equal(buildNewspaper(base({ horses, free: true, tickets: [] })).caution, null);
  assert.equal(buildNewspaper(base({ horses, race: { league: "jra", title: "中山8R 障害OP", course: "障害 3200m", condition: "良" } })).caution, null);
  const nar = buildNewspaper(base({ race: { league: "nar", title: "大井 8R C1", course: "ダート1200m 右", condition: "良" }, horses: [horse(1, { weightChange: 14, rotation: rot({ days: 300 }) }), horse(2, { weightChange: -12 }), horse(3, { weightChange: 4 }), horse(4), horse(5), horse(6)] }));
  assert.deepEqual(nar.caution.horses.map(r => r.signs[0].label), ["馬体重 +14kg", "馬体重 −12kg"]);
  assert.deepEqual(nar.caution.danger, []);
});
