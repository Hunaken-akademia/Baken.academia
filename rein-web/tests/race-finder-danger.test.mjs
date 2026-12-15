import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = await build({ entryPoints: [path.join(here, '../lib/race-finder.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { dangerHorses } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const horses = [{ number: 1, name: 'A', popularity: 1, score: 98 }, { number: 5, name: 'B', popularity: 2, score: 70 }, { number: 7, name: 'C', popularity: 3, score: 60 }, { number: 9, name: 'D', popularity: 6, score: 50 }];

test('central: the first 1-3 favorite under 78, the same as the race screen, and none while the ranking is held', () => {
  assert.deepEqual(dangerHorses('jra', { horses, evaluation: { overall: 'ready' } }), [{ number: 5, name: 'B', popularity: 2 }]);
  assert.deepEqual(dangerHorses('jra', { horses, evaluation: { overall: 'held' } }), []);
});

test('local: only the adopted narReference danger numbers', () => {
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'adopted', numbers: [1, 7] } } }).map(h => h.number), [1, 7]);
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'held', numbers: [1] } } }), []);
  assert.deepEqual(dangerHorses('nar', { horses }), []);
});
