import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const compile = name => ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const uri = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const json = readFileSync(new URL('../lib/bet-tab-stats.json', import.meta.url), 'utf8');
const finder = uri(compile('race-finder').replace('"./caution-signs"', JSON.stringify(uri(compile('caution-signs')))));
const tabsUri = uri(compile('bet-tabs').replace('import stats from "./bet-tab-stats.json";', `const stats = ${json};`).replace('"./race-finder"', JSON.stringify(finder)));
const tabs = await import(tabsUri);
const g = await import(uri(compile('race-guide').replace('"./bet-tabs"', JSON.stringify(tabsUri))));

const make = odds => odds.map((o, i) => ({ number: i + 1, odds: o, popularity: i + 1, gate: Math.min(8, i + 1), name: `H${i + 1}`, secondProbability: 20 - i * (i === 4 ? 0 : 1) + (i === 4 ? 30 : 0), thirdProbability: 10 - i }));
const solid = make([1.3, 6, 9, 15, 25, 40, 60, 80, 120, 150]);
const rough = make([6, 6.5, 7, 7.5, 8, 9, 10, 11, 12, 13, 14, 15]);
const middle = make([2.6, 4.5, 6, 9, 13, 18, 30, 45, 60, 90]);
const tickets = [
  { type: '複勝', tiers: [{ group: '本線', points: 1, selections: ['1'] }, { group: '穴', points: 1, selections: ['5'] }] },
  { type: 'ワイド', tiers: [{ group: '本線', points: 2, selections: ['1-2', '1-3'] }, { group: '穴', points: 1, selections: ['2-5'] }] },
  { type: '馬連', tiers: [{ group: '本線', points: 1, selections: ['1-2'] }] },
  { type: '三連複', tiers: [{ group: '本線', points: 1, selections: ['1-2-3'] }] },
];
const picks = (main, rival, extra = {}) => ({ status: 'ready', main: { number: main, firstRank: 1 }, rival: { number: rival, firstRank: 2 }, longshot: null, ...extra });
const base = { tickets, ticketsHeld: false, course: null, graded: false, finished: false };

test('race types follow the same judgement as 狙い目ナビ / 買い方タブ', () => {
  assert.ok(['middle', 'rough', 'solid'].includes(tabs.raceType('nar', middle, 1).kind));
  for (const [league, horses, main, kind] of [['nar', solid, 1, 'teppan'], ['nar', solid, 2, 'solid'], ['jra', solid, 1, 'solid'], ['nar', rough, 1, 'rough'], ['jra', rough, 1, 'rough']]) {
    const guide = g.buildRaceGuide({ ...base, league, horses, picks: picks(main, main === 1 ? 2 : 1) });
    assert.equal(guide.kind, kind, `${league} ${kind}`);
    assert.equal(guide.label, g.GUIDE_KINDS[kind].label);
    assert.ok(guide.steps.length >= 2);
    assert.ok(guide.basis.includes('発走前に保存した予想'));
  }
});

test('the 買い方 in the guide is always the ◎ of 買い方タブ', () => {
  for (const [league, horses, main] of [['nar', solid, 1], ['nar', solid, 2], ['jra', solid, 1], ['nar', rough, 1], ['jra', middle, 1], ['nar', middle, 1]]) {
    const type = tabs.raceType(league, horses, main);
    const built = tabs.buildBetTabs(league, tickets, type);
    const rec = built.tabs.find(t => t.key === built.recommended);
    const guide = g.buildRaceGuide({ ...base, league, horses, picks: picks(main, main === 1 ? 2 : 1) });
    const plan = guide.plan.find(p => p.role === '買い方');
    assert.equal(plan.text, `◎ ${rec.label}（${rec.type}）`);
    const step = guide.steps.find(s => s.target === 'bets');
    assert.ok(step.why.includes(`回収率${rec.stat.roi}%`));
    for (const t of built.tabs.filter(t => t.mark === '✕')) assert.ok(guide.skip.includes(t.label));
  }
});

test('teppan: main is the axis, partners exclude the main horse', () => {
  const guide = g.buildRaceGuide({ ...base, league: 'nar', horses: solid, picks: picks(1, 3) });
  assert.deepEqual(guide.plan[0], { role: '軸', horses: [1], text: '本命' });
  const partners = guide.plan[1].horses;
  assert.equal(partners[0], 3); assert.ok(!partners.includes(1)); assert.equal(new Set(partners).size, partners.length);
  assert.match(guide.lead, /95%/); assert.match(guide.lead, /65%/);
});

test('nar 固め with REIN main ≠ 1番人気 tells the user not to drop the favourite', () => {
  const guide = g.buildRaceGuide({ ...base, league: 'nar', horses: solid, picks: picks(2, 3) });
  assert.equal(guide.title, '1番人気とREINの本命を比べるレース');
  assert.deepEqual(guide.plan[0].horses, [1]);
  assert.match(guide.steps[0].title, /1番人気（1番）は外さない/);
  assert.match(guide.skip, /穴候補（この型では3着内 15%）/);
});

test('荒れそう widens partners to 穴候補 and 妙味馬 without repeating main / rival', () => {
  const guide = g.buildRaceGuide({ ...base, league: 'nar', horses: rough, picks: picks(1, 2, { longshot: { number: 7 }, valueHorses: [{ number: 2 }, { number: 8 }, { number: 9 }] }) });
  assert.deepEqual(guide.plan[1].horses, [7, 8, 9]);
  assert.equal(guide.steps[0].target, 'picks');
  assert.match(guide.steps[0].why, /34%（3回に1回ほど）/);
  const jra = g.buildRaceGuide({ ...base, league: 'jra', horses: rough, picks: picks(1, 2) });
  assert.ok(!jra.steps[0].why.includes('3回に1回'));
  assert.match(jra.basis, /参考程度/);
});

test('course bias, graded race and finished race add their own steps before / after the bet step', () => {
  const guide = g.buildRaceGuide({ ...base, league: 'jra', horses: middle, picks: picks(1, 2), course: { name: '東京 芝1600m', bias: 'inner', diff: 5.2 }, graded: true, finished: true });
  const targets = guide.steps.map(s => s.target);
  assert.ok(targets.indexOf('course') < targets.indexOf('bets'));
  assert.ok(targets.indexOf('graded') < targets.indexOf('bets'));
  assert.equal(targets.at(-1), 'review');
  assert.deepEqual(guide.steps.find(s => s.target === 'course').horses.map(h => h.number), [1, 2, 3]);
  const flat = g.buildRaceGuide({ ...base, league: 'jra', horses: middle, picks: picks(1, 2), course: { name: 'x', bias: 'flat', diff: 1 } });
  assert.ok(!flat.steps.some(s => s.target === 'course'));
});

test('missing odds or held picks give the 判定待ち guide, held tickets do not invent a bet', () => {
  const noOdds = g.buildRaceGuide({ ...base, league: 'nar', horses: solid.map((h, i) => i === 2 ? { ...h, odds: null } : h), picks: picks(1, 2) });
  assert.equal(noOdds.kind, 'pending'); assert.equal(noOdds.facts.length, 0);
  const held = g.buildRaceGuide({ ...base, league: 'nar', horses: solid, picks: { status: 'unavailable', main: null, rival: null } });
  assert.equal(held.kind, 'pending'); assert.match(held.lead, /評価がそろうと/);
  const heldTickets = g.buildRaceGuide({ ...base, ticketsHeld: true, league: 'nar', horses: solid, picks: picks(1, 2) });
  assert.equal(heldTickets.plan.find(p => p.role === '買い方').text, '買い目の準備待ち');
  assert.equal(g.buildRaceGuide({ ...base, league: 'nar', horses: solid.slice(0, 4), picks: picks(1, 2) }), null);
});

test('stats are internally consistent (teppan main = favourite, rates within 0〜100)', () => {
  const t = g.GUIDE_STATS.leagues.nar.teppan;
  assert.equal(t.mainWin, t.favWin); assert.equal(t.mainTop3, t.favTop3);
  for (const lg of Object.values(g.GUIDE_STATS.leagues)) for (const line of Object.values(lg)) {
    for (const [k, v] of Object.entries(line)) if (k !== 'n') assert.ok(v >= 0 && v <= 100, k);
    assert.ok(line.mainWin <= line.mainTop3 && line.favWin <= line.favTop3 && line.pairBoth <= line.mainTop3);
  }
  const sum = lg => Object.values(g.GUIDE_STATS.leagues[lg]).reduce((s, l) => s + l.n, 0);
  assert.equal(sum('nar'), g.GUIDE_STATS.races.nar); assert.equal(sum('jra'), g.GUIDE_STATS.races.jra);
});
