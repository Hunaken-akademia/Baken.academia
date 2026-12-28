import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = await build({ entryPoints: [path.join(here, '../lib/race-finder.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { dangerHorses } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const horses = [{ number: 1, name: 'A', popularity: 1 }, { number: 5, name: 'B', popularity: 2 }, { number: 7, name: 'C', popularity: 3 }, { number: 9, name: 'D', popularity: 6 }];

test('central: weak mark when 1着適性 is 5 or more places below a 1-3番人気', () => {
  // 適性順：9,7,8,6,4,3,1(1番人気＝7位→差6),5(2番人気＝8位→差6)
  const jra = [
    { number: 1, name: 'A', popularity: 1, firstSuitability: 0.30 },
    { number: 5, name: 'B', popularity: 2, firstSuitability: 0.20 },
    { number: 7, name: 'C', popularity: 3, firstSuitability: 0.90 },
    { number: 9, name: 'D', popularity: 6, firstSuitability: 0.95 },
    { number: 8, name: 'E', popularity: 4, firstSuitability: 0.80 },
    { number: 6, name: 'F', popularity: 5, firstSuitability: 0.70 },
    { number: 4, name: 'G', popularity: 7, firstSuitability: 0.60 },
    { number: 3, name: 'H', popularity: 8, firstSuitability: 0.50 },
  ];
  assert.deepEqual(dangerHorses('jra', { horses: jra }), [
    { number: 1, name: 'A', popularity: 1, level: 'weak' },
    { number: 5, name: 'B', popularity: 2, level: 'weak' },
  ]);
  // 4つ下は出さない
  const four = jra.map(h => h.number === 1 ? { ...h, firstSuitability: 0.65 } : h);
  assert.deepEqual(dangerHorses('jra', { horses: four }).map(h => h.number), [5]);
  // 取消（人気なし）は順位から外す。1着適性の欠けた馬がいれば出さない。
  assert.deepEqual(dangerHorses('jra', { horses: [...jra, { number: 2, name: 'X', popularity: 0 }] }).map(h => h.number), [1, 5]);
  assert.deepEqual(dangerHorses('jra', { horses: jra.map(h => h.number === 9 ? { ...h, firstSuitability: null } : h) }), []);
  // narReference は中央では使わない
  assert.deepEqual(dangerHorses('jra', { horses, narReference: { danger: { status: 'adopted', numbers: [1] } } }), []);
});

test('local: only the adopted narReference danger numbers', () => {
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'adopted', numbers: [1, 7] } } }).map(h => h.number + h.level), ['1strong', '7strong']);
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'held', numbers: [1] } } }), []);
  assert.deepEqual(dangerHorses('nar', { horses }), []);
});

test('outsider picks: REIN main / rival at popularity 4 or lower', async () => {
  const { outsiderPicks } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const horses = [{ number: 14, name: 'A', popularity: 4 }, { number: 4, name: 'B', popularity: 2 }, { number: 9, name: 'C', popularity: 7 }];
  assert.deepEqual(outsiderPicks({ horses, picks: { status: 'ready', main: { number: 14 }, rival: { number: 4 } } }), [{ role: '本命', number: 14, name: 'A', popularity: 4 }]);
  assert.deepEqual(outsiderPicks({ horses, picks: { status: 'ready', main: { number: 4 }, rival: { number: 9 } } }).map(o => o.role), ['対抗']);
  assert.deepEqual(outsiderPicks({ horses, picks: { status: 'pending', main: { number: 14 } } }), []);
});

test('central: with rotation facts, 1-3番人気 carrying two or more caution signs', () => {
  const rot = (over = {}) => ({ last_date: '2026-11-29', days: 28, days_before_last: 21, last_finish: 5, class_up: false, first_dirt: false, ...over });
  const jra = [
    { number: 1, name: 'A', popularity: 1, firstSuitability: 0.1, rotation: rot({ days: 211, last_finish: 1, class_up: true }) }, // 休み明け＋昇級初戦
    { number: 5, name: 'B', popularity: 2, firstSuitability: 0.1, rotation: rot({ last_finish: 2 }) }, // 前走2着だけ
    { number: 7, name: 'C', popularity: 3, firstSuitability: 0.9, rotation: rot({ first_dirt: true, days_before_last: 120 }) }, // 初ダート＋叩き2走目
    { number: 9, name: 'D', popularity: 6, firstSuitability: 0.9, rotation: rot({ days: 400, first_dirt: true }) }, // 人気薄は出さない
    { number: 8, name: 'E', popularity: 4, firstSuitability: 0.8, rotation: null },
  ];
  assert.deepEqual(dangerHorses('jra', { horses: jra }), [
    { number: 1, name: 'A', popularity: 1, level: 'weak' },
    { number: 7, name: 'C', popularity: 3, level: 'weak' },
  ]);
});
