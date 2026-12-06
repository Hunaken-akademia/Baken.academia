import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = ts.transpileModule(readFileSync(new URL('../lib/overseas-runs.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { parseOverseasRuns, isForeignTrainedId } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const head = ['日付','開催','天<br />気','R','レース名','映<br />像','頭<br />数','枠<br />番','馬<br />番','オ<br />ッ<br />ズ','人<br />気','着<br />順','騎手','斤<br />量','距離','水分量','馬<br />場','馬場<br />指数','タイム','着差','通過','上り'];
const row = (d, venue, raceId, name, field, finish, jockey, carried, dist, going, time, passing = '') =>
  `<tr><td><a href="/race/list/x/">${d}</a></td><td><a href="/race/sum/x/">${venue}</a></td><td></td><td></td><td><a href="https://db.netkeiba.com/race/${raceId}/" title="${name}">${name}</a></td><td></td><td>${field}</td><td></td><td>1</td><td></td><td>1</td><td>${finish}</td><td><a href="/jockey/">${jockey}</a></td><td>${carried}</td><td>${dist}</td><td><div></div></td><td>${going}</td><td>&nbsp;</td><td>${time}</td><td></td><td>${passing}</td><td></td></tr>`;
const page = rows => `<table class="db_h_race_results nk_tb_common"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

test('海外の走りを読み、当日以降の走りは入れない', () => {
  const html = page([
    row('2026/11/29', '5東京8', '202605050812', 'ジャパンC(GI)', 18, 1, 'ビュイッ', 58, '芝2400', '良', '2:22.7', '7-7-7-7'),
    row('2026/10/17', 'アスコット', '2026A0012345', '英チャンピオンS(GI)', 6, 1, 'ビュイッ', 60.5, '芝2000', '稍', '2:04.22'),
    row('2026/08/19', 'ヨーク', '2026A0054321', '英インターナショナル(GI)', 8, 4, 'ビュイッ', 61, '芝2050', '良', '2:09.2'),
    row('2026/05/01', 'ロンシャン', '2026C0011111', 'ガネー賞(GI)', 7, '中止', 'ビュイッ', 58, '芝2100', '重', ''),
  ]);
  const runs = parseOverseasRuns(html, '2026-11-29');
  assert.equal(runs.length, 3);
  assert.deepEqual(runs[0], { date: '2026-10-17', venue: 'アスコット', raceName: '英チャンピオンS', grade: 'G1', fieldSize: 6, finish: 1, result: '1', jockey: 'ビュイッ', weightCarried: 60.5, surface: '芝', distanceM: 2000, going: '稍重', time: '2:04.22', abroad: true });
  assert.equal(runs[2].finish, null);
  assert.equal(runs[2].result, '中止');
  // 日本のレースは開催欄の回・日を落として競馬場名にする
  assert.equal(parseOverseasRuns(html, '2026-12-31')[0].venue, '東京');
  assert.equal(parseOverseasRuns(html, '2026-12-31')[0].abroad, false);
});

test('表が無い・形が違うページは空', () => {
  assert.deepEqual(parseOverseasRuns('<html></html>', '2026-11-29'), []);
  assert.deepEqual(parseOverseasRuns('<table class="db_h_race_results"><tr><th>日付</th></tr></table>', '2026-11-29'), []);
});

test('外国調教馬のIDだけを対象にする', () => {
  assert.equal(isForeignTrainedId('2021190002'), true);
  assert.equal(isForeignTrainedId('2021105521'), false);
  assert.equal(isForeignTrainedId('190002'), false);
});
