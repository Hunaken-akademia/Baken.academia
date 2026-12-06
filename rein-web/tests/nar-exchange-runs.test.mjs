import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = ts.transpileModule(readFileSync(new URL('../lib/nar-exchange-runs.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { narRaceName, narRaceGrade, mergeRecentRuns, mergePositions, groupNarRuns, gradeLevel } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const nar = (date, title, finish, corners, jockey = '戸崎圭太') => ({ horse_name: 'ミッキーファイト', race_id: date.replaceAll('-', '') + '1911', race_date: date, title, course: 'ダート2000m 右', field_size: 12, finish, popularity: 1, corners, jockey });
// チャンピオンズC2026のミッキーファイト（REIN の保存データそのまま）。
const jraRuns = [
  ['2025-04-19', 'アンタレスS', 'G3', 1, 4, 2, '5339'], ['2025-02-23', 'フェブラリーS', 'G1', 3, 5, 7, '5386'],
  ['2024-08-04', 'レパードS', 'G3', 1, 1, 3, '5386'], ['2024-04-27', 'ユニコーンS', 'G3', 3, 4, 6, '5386'], ['2023-12-10', '2歳1勝クラス', '', 1, 1, 3, '5386'],
];
const yahoo = ['02-03-02-02', '07-07', '03-03-03-03', '06-05-05-06', '03-03-03-03'];
const local = [
  nar('2026-09-30', '船橋 11R 第７３回 日本テレビ盃（指定交流）JpnII３上オープン', 1, null),
  nar('2026-07-01', '大井 11R 第４９回 帝王賞JpnＩ４上選定馬重賞', 1, '3-3-3-3'),
  nar('2026-05-05', '船橋 11R 第３８回 かしわ記念（指定交流）JpnＩ４上オープン', 2, '4-3-3-3'),
  nar('2025-12-29', '大井 9R 第７１回 東京大賞典ＧＩ３上選定馬重賞', 1, '6-6-3-3'),
  nar('2025-11-03', '船橋 11R 第２５回 ＪＢＣクラシック（指定交流）JpnＩ３上オープン', 2, '5-5-3-2'),
];

test('地方のレース名と格を読む', () => {
  assert.equal(narRaceName(local[0].title), '日本テレビ盃');
  assert.equal(narRaceGrade(local[0].title), 'JpnII');
  assert.equal(narRaceName(local[1].title), '帝王賞');
  assert.equal(narRaceGrade(local[1].title), 'JpnI');
  assert.equal(narRaceName(local[3].title), '東京大賞典');
  assert.equal(narRaceGrade(local[3].title), 'G1');
  assert.equal(narRaceName(local[4].title), 'JBCクラシック');
  assert.equal(narRaceGrade('高知 5R Ｃ３－５'), '');
  assert.equal(gradeLevel('JpnI'), 1); assert.equal(gradeLevel(''), null);
});

test('近走成績は中央と地方を日付で混ぜて新しい5走（ミッキーファイトの前走は日本テレビ盃）', () => {
  const merged = mergeRecentRuns({ g1: 0, runs: jraRuns }, local, '2026-12-06');
  assert.deepEqual(merged.runs.map((r) => r[0]), ['2026-09-30', '2026-07-01', '2026-05-05', '2025-12-29', '2025-11-03']);
  assert.deepEqual(merged.runs[0], ['2026-09-30', '日本テレビ盃', 'JpnII', 1, null, null, 'name:戸崎圭太']);
  assert.equal(merged.runs[1][5], 3);
  assert.equal(merged.g1, 0);
  assert.equal(mergeRecentRuns(undefined, [], '2026-12-06'), undefined);
  // レース当日以降の地方の走りは混ぜない。
  assert.equal(mergeRecentRuns({ g1: 0, runs: jraRuns }, local, '2025-11-03').runs[0][0], '2025-04-19');
});

test('通過順は4角で照合できたら地方と混ぜる。通過順の無い地方の走りは飛ばす', () => {
  assert.deepEqual(mergePositions(yahoo, jraRuns, local, '2026-12-06'), ['03-03-03-03', '04-03-03-03', '06-06-03-03', '05-05-03-02', '02-03-02-02']);
});

test('4角が合わない・地方の通過順が無いときは null（Yahoo の通過順をそのまま使う）', () => {
  const shifted = [['2026-11-30', '新しい中央戦', 'G3', 1, 1, 9, '1'], ...jraRuns];
  assert.equal(mergePositions(yahoo, shifted, local, '2026-12-06'), null);
  assert.equal(mergePositions(yahoo, jraRuns, [local[0]], '2026-12-06'), null);
  assert.equal(mergePositions(['01-01'], [], local, '2026-12-06'), null);
});

test('Yahoo が5走そろっていれば、それより古い地方の走りは混ぜない', () => {
  const old = nar('2023-10-01', '大井 11R テスト', 1, '1-1-1-1');
  const merged = mergePositions(yahoo, jraRuns, [old], '2026-12-06');
  assert.deepEqual(merged, yahoo);
});

test('馬名ごとにまとめて新しい順', () => {
  const grouped = groupNarRuns([local[2], local[0], { ...local[1], horse_name: '別の馬' }]);
  assert.deepEqual(grouped.get('ミッキーファイト').map((r) => r.race_date), ['2026-09-30', '2026-05-05']);
  assert.equal(grouped.get('別の馬').length, 1);
});
