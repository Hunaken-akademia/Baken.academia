import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = await build({ entryPoints: [path.join(here, '../lib/race-finder.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { dangerHorses } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const horses = [{ number: 1, name: 'A', popularity: 1 }, { number: 5, name: 'B', popularity: 2 }, { number: 7, name: 'C', popularity: 3 }, { number: 9, name: 'D', popularity: 6 }];

test('central races are not used (the screen rule almost never fires and no other rule is validated yet)', () => {
  assert.deepEqual(dangerHorses('jra', { horses, evaluation: { overall: 'ready' }, narReference: { danger: { status: 'adopted', numbers: [1] } } }), []);
});

test('local: only the adopted narReference danger numbers', () => {
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'adopted', numbers: [1, 7] } } }).map(h => h.number), [1, 7]);
  assert.deepEqual(dangerHorses('nar', { horses, narReference: { danger: { status: 'held', numbers: [1] } } }), []);
  assert.deepEqual(dangerHorses('nar', { horses }), []);
});
