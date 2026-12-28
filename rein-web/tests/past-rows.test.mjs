import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = ts.transpileModule(readFileSync(new URL('../lib/past-rows.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { pastPerformanceRows, pastRunFacts } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const runner = passing => `<tr><td class="hr-tableScroll__data hr-tableScroll__data--name"><p class="hr-denma__horseAge">牡5/鹿毛</p></td><td class="hr-tableScroll__data hr-tableScroll__data--race">${passing ? `<p class="hr-denma__passing">${passing}</p>` : ''}</td></tr>`;

test('海外馬や初出走の馬（通過順なし）がいても、後ろの馬の過去走がずれない', () => {
  const html = `<table id="denma_past"><tr><th>性齢/毛色</th><th>前走</th></tr>${runner('14-14-15-17')}${runner('')}${runner('03-03-03')}</table>`;
  const rows = pastPerformanceRows(html);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /14-14-15-17/);
  assert.doesNotMatch(rows[1], /hr-denma__passing/);
  assert.match(rows[2], /03-03-03/);
});

test('過去走テーブルが無いページは空', () => {
  assert.deepEqual(pastPerformanceRows('<table id="denma_latest"></table>'), []);
});

test('過去走のセルから通過順・頭数・距離を読む（中央の位置取り予測に使う）', () => {
  const cell = (passing, field, course) => `<td class="hr-tableScroll__data hr-tableScroll__data--race"><p class="hr-denma__date"><span>2026.11.30</span> <span>阪神</span></p><p class="hr-denma__date">${course}</p><p><span class="hr-denma__horseWeight">556(+14)</span>${field}頭 8番</p>${passing ? `<p class="hr-denma__passing">${passing}</p>` : ''}</td>`;
  const row = `<tr>${cell('03-03-02-01', 16, 'ダート・右1800m 良')}${cell('', 12, '芝・左1600m 良')}${cell('10-09', 9, '芝・右1200m 稍')}</tr>`;
  assert.deepEqual(pastRunFacts(row), [{ passing: '03-03-02-01', field: 16, distance: 1800 }, { passing: '10-09', field: 9, distance: 1200 }]);
  assert.deepEqual(pastRunFacts(''), []);
});
