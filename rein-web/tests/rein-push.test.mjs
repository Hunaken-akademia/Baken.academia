import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPrefs, cleanSubscription, deliver, dueForLead, isQuietTime, planBroadcastNotices, planChatNotices, planRaceNotices, pickTexts, validRaceId } from '../lib/rein-push.mjs';

const now = new Date('2026-12-12T05:00:00Z'); // 14:00 JST
const row = (raceId, minutes, extra = {}) => ({ raceId, league: raceId.length === 12 ? 'nar' : 'jra', venue: raceId.length === 12 ? '大井' : '中山', number: Number(raceId.slice(-2)), start: '14:10', startsAt: now.getTime() + minutes * 60_000, kind: null, value: 0, ...extra });
const user = (userId, plan, prefs = {}) => ({ userId, plan, email: `${userId}@example.com`, prefs: cleanPrefs(prefs) });

test('prefs keep only known kinds and lead choices', () => {
  assert.deepEqual(cleanPrefs().pickKinds, ['graded', 'teppan', 'fav']);
  const p = cleanPrefs({ pickKinds: ['rough', 'bogus', 'solid'], lead: 7, chat: false, watch: 'yes' });
  assert.deepEqual(p.pickKinds, ['solid', 'rough']);
  assert.equal(p.lead, 10); assert.equal(p.chat, false); assert.equal(p.watch, true);
  assert.equal(cleanPrefs({ lead: 5 }).lead, 5);
  assert.deepEqual(cleanPrefs({ pickKinds: [] }).pickKinds, []);
});

test('subscription and race id are validated', () => {
  assert.equal(cleanSubscription({ endpoint: 'http://x', keys: {} }), null);
  assert.ok(cleanSubscription({ endpoint: 'https://push.example.com/abcdefghij', keys: { p256dh: 'A'.repeat(87), auth: 'B'.repeat(22) } }));
  assert.ok(validRaceId('2612120611') && validRaceId('202612124411'));
  assert.ok(!validRaceId('20261212441') && !validRaceId(202612124411));
});

test('a race is due from lead minutes before until 2 minutes before the start', () => {
  assert.equal(dueForLead(now.getTime() + 11 * 60_000, 10, now), false);
  assert.equal(dueForLead(now.getTime() + 10 * 60_000, 10, now), true);
  assert.equal(dueForLead(now.getTime() + 2 * 60_000, 10, now), true);
  assert.equal(dueForLead(now.getTime() + 60_000, 10, now), false);
  assert.equal(dueForLead(null, 10, now), false);
});

test('quiet hours are 22:00 to 7:00 JST', () => {
  assert.equal(isQuietTime(new Date('2026-12-12T13:00:00Z')), true);
  assert.equal(isQuietTime(new Date('2026-12-11T21:59:00Z')), true);
  assert.equal(isQuietTime(new Date('2026-12-11T22:00:00Z')), false);
  assert.equal(isQuietTime(now), false);
});

test('picks are sent only for chosen kinds, in the plan, at the chosen lead, using the tag at send time', () => {
  const rows = [row('202612124411', 9, { kind: 'rough', value: 2 }), row('2612120611', 9, { kind: 'solid', graded: true }), row('202612124412', 20, { kind: 'rough' })];
  const users = [user('a', 'nar', { pickKinds: ['rough'] }), user('b', 'all', { pickKinds: ['graded', 'value'] }), user('c', 'jra', { pickKinds: ['rough'] }), user('d', 'nar', { pickKinds: ['rough'], lead: 5 }), user('e', 'nar', { picks: false, pickKinds: ['rough'] })];
  const out = planRaceNotices({ users, rows, now });
  assert.deepEqual(out.map(n => `${n.userId}:${n.key}`), ['a:202612124411', 'b:202612124411', 'b:2612120611']);
  assert.equal(out[0].payload.title, '🎯 大井 11R まもなく発走');
  assert.equal(out[0].payload.body, '発走 14:10（あと9分）｜荒れそう');
  assert.equal(out[0].payload.url, '/nar?race=202612124411');
  assert.equal(out[1].payload.body, '発走 14:10（あと9分）｜妙味馬2頭');
  assert.equal(out[2].payload.body, '発走 14:10（あと9分）｜🏆重賞');
  assert.equal(out[2].payload.url, '/jra?race=2612120611');
});

test('favorites and watched races are merged into one notice per race', () => {
  const rows = [row('202612124411', 8, { kind: 'middle' }), row('202612124410', 8)];
  const users = [user('a', 'nar', { pickKinds: ['fav'] })];
  const favorites = new Map([['a', new Map([['202612124411', [{ number: 3, horse: 'ホースA', jockey: '騎手B', reasons: ['jockey'] }]]])]]);
  const watches = new Map([['a', new Set(['202612124411', '202612124410'])]]);
  const out = planRaceNotices({ users, rows, favorites, watches, now });
  assert.equal(out.length, 2);
  assert.equal(out[0].payload.body, '発走 14:10（あと8分）｜🔔選んだレース｜⭐お気に入り：3番ホースA（騎手B）');
  assert.equal(out[1].payload.title, '🔔 大井 10R まもなく発走');
  assert.equal(planRaceNotices({ users: [user('a', 'nar', { watch: false, pickKinds: [] })], rows, favorites, watches, now }).length, 0);
  assert.deepEqual(pickTexts(rows[0], ['solid', 'rough']), []);
});

test('chat notices go to members with an unread admin reply', () => {
  const users = [user('a', 'nar'), user('b', 'nar'), user('c', 'nar', { chat: false })];
  const messages = [{ id: 9, email: 'a@example.com' }, { id: 8, email: 'a@example.com' }, { id: 7, email: 'b@example.com' }, { id: 6, email: 'c@example.com' }];
  const out = planChatNotices({ users, messages, read: new Map([['b@example.com', 7]]) });
  assert.deepEqual(out.map(n => [n.userId, n.key]), [['a', '9']]);
});

test('broadcast goes to those who keep important on, with a same-site link only', () => {
  const users = [user('a', 'nar'), user('b', 'jra', { important: false })];
  const out = planBroadcastNotices({ users, row: { id: 3, title: '【大事なお知らせ】', body: '本文', url: 'https://evil.example/' } });
  assert.deepEqual(out.map(n => n.userId), ['a']);
  assert.equal(out[0].payload.url, '/');
  assert.equal(planBroadcastNotices({ users, row: { id: 4, title: 't', url: '//evil.example' } })[0].payload.url, '/');
  assert.equal(planBroadcastNotices({ users, row: { id: 5, title: 't', url: '/nar' } })[0].payload.url, '/nar');
});

test('deliver sends to every device and removes dead ones', async () => {
  const removed = [];
  const send = async (sub) => { if (sub.endpoint === 'gone') throw Object.assign(new Error('gone'), { statusCode: 410 }); if (sub.endpoint === 'bad') throw new Error('x'); };
  const subs = new Map([['a', [{ endpoint: 'ok', p256dh: 'p', auth: 'a' }, { endpoint: 'gone', p256dh: 'p', auth: 'a' }, { endpoint: 'bad', p256dh: 'p', auth: 'a' }]]]);
  const result = await deliver([{ userId: 'a', kind: 'race', key: '1', payload: {} }, { userId: 'z', kind: 'chat', key: '2', payload: {} }], subs, { vapid: {}, send, remove: async (e) => { removed.push(e); } });
  assert.deepEqual(result, { sent: 1, gone: 1, error: 1 });
  assert.deepEqual(removed, ['gone']);
});

test('danger horses (the same judgement as the race screen) are sent only to those who chose it', () => {
  const rows = [row('202612124411', 9, { kind: 'solid', danger: [{ number: 2, name: 'ニンキバ', popularity: 1 }] })];
  const out = planRaceNotices({ users: [user('a', 'nar', { pickKinds: ['danger'] }), user('b', 'nar', { pickKinds: ['rough'] })], rows, now });
  assert.deepEqual(out.map(n => n.userId), ['a']);
  assert.equal(out[0].payload.body, '発走 14:10（あと9分）｜⚠危険人気馬：2番ニンキバ（1番人気）');
  assert.deepEqual(cleanPrefs({ pickKinds: ['danger', 'x'] }).pickKinds, ['danger']);
});

test('central danger horses are sent as the weaker mark', () => {
  const rows = [row('2612050811', 9, { kind: 'solid', danger: [{ number: 4, name: 'カブリ', popularity: 2, level: 'weak' }] })];
  const out = planRaceNotices({ users: [user('a', 'jra', { pickKinds: ['danger'] })], rows, now });
  assert.equal(out[0].payload.body, '発走 14:10（あと9分）｜△人気ほどは来ない傾向（弱め）：4番カブリ（2番人気）');
});

test('outsider main / rival (the red 人気薄の本命・対抗 tag) are sent only for the chosen roles', () => {
  const outsiders = [{ role: '本命', number: 14, name: 'ソラニワラエバ', popularity: 4 }, { role: '対抗', number: 4, name: 'モリノ', popularity: 6 }];
  const rows = [row('202612124411', 9, { outsiders })];
  const out = planRaceNotices({ users: [user('a', 'nar', { pickKinds: ['outsiderMain'] }), user('b', 'nar', { pickKinds: ['outsiderMain', 'outsiderRival'] }), user('c', 'nar', { pickKinds: ['value'] })], rows, now });
  assert.deepEqual(out.map(n => n.userId), ['a', 'b']);
  assert.equal(out[0].payload.body, '発走 14:10（あと9分）｜🔴人気薄の本命：14番ソラニワラエバ（4番人気）');
  assert.equal(out[1].payload.body, '発走 14:10（あと9分）｜🔴人気薄の本命：14番ソラニワラエバ（4番人気）、人気薄の対抗：4番モリノ（6番人気）');
});
