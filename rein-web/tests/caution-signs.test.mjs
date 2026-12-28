import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const code = ts.transpileModule(readFileSync(new URL('../lib/caution-signs.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { rotationSigns, weightSigns, cautionSigns, rotationDanger } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const rot = (over = {}) => ({ last_date: '2026-11-29', days: 28, days_before_last: 21, last_finish: 5, class_up: false, first_dirt: false, ...over });
const keys = signs => signs.map(s => s.key);

test('中央：5つのサインをそれぞれ付ける', () => {
  assert.deepEqual(rotationSigns({ rotation: rot() }), []);
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ days: 180 }) })), ['layoff']);
  assert.equal(rotationSigns({ rotation: rot({ days: 211 }) })[0].label, '休み明け7か月');
  assert.deepEqual(rotationSigns({ rotation: rot({ days: 179 }) }), []);
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ first_dirt: true }) })), ['firstDirt']);
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ days_before_last: 90, days: 42 }) })), ['secondUp']);
  assert.deepEqual(rotationSigns({ rotation: rot({ days_before_last: 90, days: 43 }) }), []);
  assert.deepEqual(rotationSigns({ rotation: rot({ days_before_last: 89 }) }), []);
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ last_finish: 1, class_up: true }) })), ['classUp']);
  assert.deepEqual(rotationSigns({ rotation: rot({ last_finish: 1 }) }), []); // 同じクラスを勝っただけ
  assert.deepEqual(rotationSigns({ rotation: rot({ last_finish: 3, class_up: true }) }), []); // 勝たずに格上挑戦
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ last_finish: 2 }) })), ['lastSecond']);
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ days: 200, first_dirt: true, last_finish: 2 }) })), ['layoff', 'firstDirt', 'lastSecond']);
});

test('中央：材料が無い・前走が中央ではないときは出さない', () => {
  assert.deepEqual(rotationSigns({}), []);
  assert.deepEqual(rotationSigns({ rotation: null }), []);
  // 近走に中央の前走より新しい走り（地方の交流重賞）がある
  const recent = { g1: 0, runs: [['2026-11-03', 'JBCクラシック', 'JpnI', 2, null, 3, '']] };
  assert.deepEqual(rotationSigns({ rotation: rot({ last_date: '2026-04-19', days: 252, last_finish: 2 }), recent }), []);
  // 近走の先頭が中央の前走そのものなら出す
  assert.deepEqual(keys(rotationSigns({ rotation: rot({ last_date: '2026-04-19', days: 252 }), recent: { g1: 0, runs: [['2026-04-19', 'アンタレスS', 'G3', 5, 4, 2, '']] } })), ['layoff']);
});

test('地方：馬体重が10kg以上動いた馬', () => {
  assert.deepEqual(weightSigns({ weightChange: 9 }), []);
  assert.deepEqual(weightSigns({ weightChange: -9 }), []);
  assert.deepEqual(weightSigns({}), []);
  assert.equal(weightSigns({ weightChange: 14 })[0].label, '馬体重 +14kg');
  assert.equal(weightSigns({ weightChange: -10 })[0].label, '馬体重 −10kg');
  // 中央は馬体重で、地方はローテで札を付けない
  assert.deepEqual(cautionSigns('jra', { weightChange: 20 }), []);
  assert.deepEqual(cautionSigns('nar', { rotation: rot({ days: 300 }) }), []);
  assert.deepEqual(keys(cautionSigns('nar', { weightChange: 20 })), ['weightUp']);
});

test('中央の危険人気馬：1〜3番人気でサイン2つ以上、人気順', () => {
  const horses = [
    { number: 4, popularity: 3, rotation: rot({ first_dirt: true, last_finish: 2 }) },
    { number: 1, popularity: 1, rotation: rot({ days: 300, last_finish: 1, class_up: true }) },
    { number: 2, popularity: 2, rotation: rot({ last_finish: 2 }) },
    { number: 9, popularity: 4, rotation: rot({ days: 300, first_dirt: true }) },
    { number: 3, popularity: 0, rotation: rot({ days: 300, first_dirt: true }) },
  ];
  assert.deepEqual(rotationDanger(horses).map(h => h.number), [1, 4]);
});
