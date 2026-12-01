import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = await build({ entryPoints: [path.join(here, '../lib/course-guide.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { courseGuideFor } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));

test('well-known course biases come out of the dictionary data with the stated thresholds', () => {
  const niigata = courseGuideFor('jra', '新潟 11R アイビスサマーダッシュ', '芝1000m 直線');
  assert.equal(niigata.bias, 'outer');
  assert.match(niigata.headline, /外枠（6〜8枠）が有利/);
  assert.equal(niigata.gates.length, 8);
  const chukyo = courseGuideFor('jra', '中京 11R 高松宮記念', '芝1200m 左');
  assert.equal(chukyo.bias, 'inner');
  // 差が小さいコースは「有利」と書かない。
  const flat = courseGuideFor('jra', '東京 5R 3歳未勝利', '芝1600m 左');
  assert.equal(flat.bias, 'flat');
  assert.match(flat.headline, /枠による差は小さい/);
  // 1番人気は全体の数字と並べて出すだけ。
  assert.ok(flat.fav.win > 20 && flat.fav.win < 50 && flat.fav.baseTop3 > 55);
});

test('地方 uses a stricter inner threshold and unknown courses return nothing', () => {
  const monbetsu = courseGuideFor('nar', '門別 9R C2', 'ダート1200m 右');
  assert.equal(monbetsu.bias, 'outer');
  // 川崎1500m は内枠が +4.6pt。少頭数の分を見込んだ地方の基準（5pt）には届かないので「有利」とは書かない。
  assert.equal(courseGuideFor('nar', '川崎 9R C2', 'ダート1500m 左').bias, 'flat');
  assert.equal(courseGuideFor('nar', '川崎 9R C2', 'ダート1400m 左').bias, 'inner');
  assert.equal(courseGuideFor('nar', '帯広 9R', 'ばんえい200m'), null);
  assert.equal(courseGuideFor('jra', '東京 5R', '芝9999m'), null);
});
