import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = await build({ entryPoints: [path.join(here, '../lib/picks-hub.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const hub = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const now = Date.parse('2026-12-01T05:00:00Z');
const row = (id, kind, minutes, extra = {}) => ({ raceId: `2026120136${id}`, venue: '門別', number: Number(id), start: '', startsAt: now + minutes * 60_000, title: '', course: '', kind, effective: 5, field: 10, favorite: null, oddsAt: null, result: null, verified: true, ...extra });

test('rows are merged per race in start order and tagged without changing any judgement', () => {
  const rows = hub.buildHubRows(
    [row('03', 'rough', 30, { value: 3 }), row('01', 'solid', -10, { teppan: true }), row('02', null, 20)],
    [{ raceId: '202612013602', title: '門別 2R', start: '14:20', items: [{ number: 1, horse: 'A', jockey: 'J', reasons: ['horse'] }] },
     { raceId: '202612013609', title: '門別 9R', start: '16:00', items: [{ number: 2, horse: 'B', jockey: 'K', reasons: ['jockey'] }, { number: 5, horse: 'C', jockey: 'K', reasons: ['jockey'] }] }],
    '2026-12-01');
  assert.deepEqual(rows.map(r => r.raceId.slice(-2)), ['01', '02', '03', '09']);
  assert.deepEqual(rows[0].tags.map(t => t.group), ['teppan', 'solid']);
  assert.deepEqual(rows[1].tags.map(t => t.text), ['⭐ お気に入り 1頭']);
  assert.deepEqual(rows[2].tags.map(t => t.text), ['荒れそう', '妙味馬 3頭']);
  // 一覧に無いレースのお気に入りは、出走表の時刻から発走時刻を作る。
  assert.equal(rows[3].finder, null);
  assert.equal(rows[3].startsAt, Date.parse('2026-12-01T16:00:00+09:00'));
  assert.equal(rows[3].tags[0].text, '⭐ お気に入り 2頭');
  // 数字はこれから発走のレースだけ。
  assert.deepEqual(hub.hubCounts(rows, now), { all: 3, graded: 0, teppan: 0, solid: 0, middle: 0, rough: 1, fav: 2, value: 1 });
  assert.equal(hub.inGroup(rows[0], 'teppan'), true);
  assert.equal(hub.inGroup(rows[0], 'rough'), false);
  assert.equal(hub.inGroup(rows[1], 'all'), true);
});

test('the 鉄板 button is offered for 地方 only', () => {
  assert.ok(hub.hubGroups('nar').some(g => g.key === 'teppan'));
  assert.ok(!hub.hubGroups('jra').some(g => g.key === 'teppan'));
  assert.ok(hub.hubGroups('jra').some(g => g.key === 'graded'));
  assert.ok(!hub.hubGroups('nar').some(g => g.key === 'graded'));
});
