import assert from "node:assert/strict";
import test from "node:test";
import { analyzedRace, createAccessWatch, findSuspicious, runAccessWatch, jstDay, FLUSH_HITS } from "../lib/access-watch.mjs";

test("数える対象はレース分析だけ", () => {
  const q = (id) => new URLSearchParams(id ? { raceId: id } : {});
  assert.equal(analyzedRace("/api/analyze", q("2026122506")), "jra:2026122506");
  assert.equal(analyzedRace("/api/nar/analyze", q("202612252003")), "nar:202612252003");
  assert.equal(analyzedRace("/api/analyze/performance", q("2026122506")), null);
  assert.equal(analyzedRace("/api/analyze", q("")), null);
  assert.equal(analyzedRace("/api/analyze", q("abc")), null);
});

test("初めてのレースはすぐ書き、同じレースの回数はためてから書く", async () => {
  let t = Date.UTC(2026, 11, 25, 3);
  const writes = [];
  const watch = createAccessWatch({ now: () => t, write: async (body) => { writes.push(body); } });
  await watch.note({ email: "A@x.jp", raceKey: "jra:1" });
  assert.deepEqual(writes, [{ p_date: "2026-12-25", p_email: "a@x.jp", p_hits: 1, p_races: ["jra:1"] }]);
  for (let i = 0; i < FLUSH_HITS - 1; i++) assert.equal(watch.note({ email: "a@x.jp", raceKey: "jra:1" }), null);
  await watch.note({ email: "a@x.jp", raceKey: "jra:1" });
  assert.deepEqual(writes.at(-1), { p_date: "2026-12-25", p_email: "a@x.jp", p_hits: FLUSH_HITS, p_races: [] });
  assert.equal(watch.note({ email: "", raceKey: "jra:1" }), null);
});

test("書けなくても例外を出さない・書き先が無ければ何もしない", async () => {
  const watch = createAccessWatch({ write: async () => { throw new Error("down"); } });
  await watch.note({ email: "a@x.jp", raceKey: "jra:1" });
  assert.equal(createAccessWatch({}).note({ email: "a@x.jp", raceKey: "jra:1" }), null);
});

test("日付は日本時間", () => {
  assert.equal(jstDay(Date.UTC(2026, 11, 25, 15, 30)), "2026-12-26");
});

test("飛び抜けて多い会員と自動ログインを拾い、運営は外す", () => {
  const rows = [
    { email: "a@x.jp", hits: 40, races: 20 }, { email: "b@x.jp", hits: 60, races: 25 },
    { email: "c@x.jp", hits: 50, races: 22 }, { email: "bot@x.jp", hits: 3000, races: 400 },
    { email: "admin@x.jp", hits: 5000, races: 500 },
  ];
  const sessions = [{ email: "bot@x.jp", kind: "script", logins: 3, places: 1 }, { email: "admin@x.jp", kind: "script", logins: 9, places: 1 }];
  const found = findSuspicious({ rows, sessions, skip: ["Admin@x.jp"] });
  assert.deepEqual(found.heavy.map((r) => r.email), ["bot@x.jp"]);
  assert.deepEqual(found.automated.map((r) => r.email), ["bot@x.jp"]);
});

test("何も無い日はメールを送らない・ある日は運営に1通", async () => {
  const sent = [];
  const fetchImpl = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true }; };
  const env = { RESEND_API_KEY: "k", REIN_ADMIN_EMAILS: "admin@x.jp" };
  const quiet = await runAccessWatch({ now: Date.UTC(2026, 11, 25, 14, 10), env, fetchImpl,
    call: async (name) => (name === "rein_access_watch_day" ? [{ email: "a@x.jp", hits: 10, races: 5 }] : []) });
  assert.equal(quiet.mailed, false);
  assert.equal(sent.length, 0);
  const calls = [];
  const loud = await runAccessWatch({ now: Date.UTC(2026, 11, 25, 14, 10), env, fetchImpl,
    call: async (name, body) => { calls.push([name, body]); return name === "rein_access_watch_sessions" ? [{ email: "bot@x.jp", kind: "auto_browser", logins: 2, places: 1 }] : []; } });
  assert.equal(loud.mailed, true);
  assert.deepEqual(sent[0].to, ["admin@x.jp"]);
  assert.match(sent[0].subject, /REIN 見張り/);
  assert.ok(calls.some(([name, body]) => name === "rein_access_prune" && body.p_before === "2026-11-20"));
});
