import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(new URL("../lib/tickets.ts", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { ticketRoleProbabilities, roleProbabilities, buildTickets, ODDS_WEIGHT, REIN_WEIGHT } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const horse = (number, odds, p1, p2 = p1, p3 = p1) => ({
  number, gate: number, popularity: number, odds, reinScore: 0, marketScore: 0,
  firstProbability: p1, secondProbability: p2, thirdProbability: p3,
});

test("with complete odds, roles are odds^0.85 x REIN^0.2 normalised in the race", () => {
  const horses = [horse(1, 1.5, .2), horse(2, 3, .3), horse(3, 9, .5)];
  const roles = ticketRoleProbabilities(horses);
  const inv = horses.map(h => 1 / h.odds), invSum = inv.reduce((a, b) => a + b, 0);
  const raw = horses.map((h, i) => Math.pow(inv[i] / invSum, ODDS_WEIGHT) * Math.pow(h.firstProbability, REIN_WEIGHT));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  roles.forEach((r, i) => assert.ok(Math.abs(r.first - raw[i] / rawSum) < 1e-12));
  for (const key of ["first", "second", "third"]) assert.ok(Math.abs(roles.reduce((a, r) => a + r[key], 0) - 1) < 1e-12);
});

test("a big odds gap counts even when the popularity order is the same", () => {
  // Same popularity order, but horse 1 is a much stronger favourite in the odds.
  const close = buildTickets([horse(1, 3.0, .25), horse(2, 3.2, .25), horse(3, 4, .25), horse(4, 30, .25)]);
  const wide = buildTickets([horse(1, 1.2, .25), horse(2, 9, .25), horse(3, 10, .25), horse(4, 30, .25)]);
  const top = (tickets, type) => tickets.find(t => t.type === type).tiers[0].selections[0];
  assert.equal(top(close, "馬連"), "1-2");
  assert.equal(top(wide, "馬単").split("-")[0], "1");
  const closeRoles = ticketRoleProbabilities([horse(1, 3.0, .25), horse(2, 3.2, .25), horse(3, 4, .25), horse(4, 30, .25)]);
  const wideRoles = ticketRoleProbabilities([horse(1, 1.2, .25), horse(2, 9, .25), horse(3, 10, .25), horse(4, 30, .25)]);
  assert.ok(wideRoles[0].first > closeRoles[0].first + .3);
});

test("missing odds (preview, scratches) fall back to popularity 70% + REIN 30%", () => {
  const horses = [horse(1, 2, .5), horse(2, null, .3), horse(3, 6, .2)];
  assert.deepEqual(ticketRoleProbabilities(horses), roleProbabilities(horses));
  const zero = [horse(1, 0, .5), horse(2, 4, .5)];
  assert.deepEqual(ticketRoleProbabilities(zero), roleProbabilities(zero));
});
