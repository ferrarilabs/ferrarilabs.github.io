#!/usr/bin/env node
/**
 * lib2027 — the JS engine (js/engine.js, fed by the app's REAL js/config.js + js/data.js) must
 * reproduce scoring_fixtures.json exactly, in both knockout modes and for the R1 legacy final.
 * audit_scoring.py checks the SAME fixture with an independent Python engine; together they make
 * a drift in either engine a failing gate (the July 2026 lesson: the e-mail engine silently
 * disagreed with the site).
 *
 * Also proves the shared bracket core (bolao/shared/bracket/bracket_core.js) and this app's own
 * resolver agree on every predicted team: the UI propagates with the core, the scoring resolves
 * with the engine — they must never see different brackets.
 *
 * Run: node bolao/lib2027/scripts/test_scoring_parity.mjs
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
const E = require(join(APP, "js", "engine.js"));
const Core = require(join(APP, "..", "shared", "bracket", "bracket_core.js"));

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a).slice(0, 400)}, want ${JSON.stringify(b).slice(0, 400)}`); };

function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(APP, "js", file), "utf8"), ctx, { filename: file });
  return ctx.window;
}
const CONFIG = load("config.js").BOLAO_CONFIG;
const DATA = load("data.js").BOLAO_DATA;
const FX = JSON.parse(readFileSync(join(AQUI, "scoring_fixtures.json"), "utf8"));

function evaluate(state, cfg) {
  const ranked = E.rankEntries(E.liveEntries(state), state, DATA, cfg);
  const entries = {};
  for (const it of ranked) entries[it.entry.id] = { total: it.total, rank: it.rank, exact: E.countExact(it.detail),
    champion: it.detail.champion ? it.detail.champion.pts : null, runnerUp: it.detail.runnerUp ? it.detail.runnerUp.pts : null,
    tieBonus: Object.values(it.detail.ties).reduce((a, x) => a + x.pts, 0) };
  return { entries, order: ranked.map(r => r.entry.id), standings: E.finalStandings(state, DATA, cfg) };
}
const cfgTies = JSON.parse(JSON.stringify(CONFIG)); cfgTies.knockout.drawFixesPath = false;

console.log("\nlib2027 — JS scoring parity with scoring_fixtures.json\n");

test("fixture rule version = engine rule version", () => eq(FX.ruleVersion, E.SCORING_RULE_VERSION, "ruleVersion"));
test("bracket mode (drawFixesPath: true, the config default) reproduces the fixture", () => {
  eq(CONFIG.knockout.drawFixesPath, true, "config default");
  eq(evaluate(FX.state, CONFIG), FX.expected.bracket, "bracket");
});
test("per-phase ties mode (drawFixesPath: false) reproduces the fixture", () => eq(evaluate(FX.state, cfgTies), FX.expected.ties, "ties"));
test("R1: final stored as {first} + phantom {second} scores identically", () => {
  const st = JSON.parse(JSON.stringify(FX.state));
  st.phases.final.ties.F.legs = FX.variants.legacyFinalFirstLeg.finalLegs;
  eq(evaluate(st, CONFIG), FX.expected.bracket, "legacy final");
});
test("R1: without the final's single leg there is no podium and no prize table", () => {
  const st = JSON.parse(JSON.stringify(FX.state));
  st.phases.final.ties.F.legs.single.status = "SCHEDULED";
  eq(E.finalDecided(st, DATA), null, "finalDecided");
  eq(E.finalStandings(st, DATA, CONFIG), null, "standings");
});
test("fixture champion/runner-up come from the real single-match final", () => {
  const f = E.finalDecided(FX.state, DATA);
  eq([f.champion, f.runnerUp], [FX.expected.bracket.standings.champion, FX.expected.bracket.standings.runnerUp], "podium");
});

test("shared bracket core accepts the engine's bracket spec (15 ties, final F)", () => {
  const def = Core.defineBracket(E.bracketSpec(FX.state, DATA));
  eq(def.order.length, 15, "matches");
  eq(def.final, "F", "final");
  eq(def.seedKeys.length, 16, "16 seeds (O1-A..O8-B)");
});
test("core resolve(mode winner) and engine predictedBracket agree for every fixture entry", () => {
  const def = Core.defineBracket(E.bracketSpec(FX.state, DATA));
  const seeds = E.bracketSeeds(FX.state, DATA);
  for (const e of FX.state.entries) {
    const core = Core.resolve(def, seeds, e.picks.ties, { mode: "winner" }).matches;
    const mine = E.predictedBracket(FX.state, DATA, e.picks.ties);
    for (const id of Object.keys(mine)) {
      eq([core[id].teamA, core[id].teamB, core[id].winner], [mine[id].teamA, mine[id].teamB, mine[id].winner], `${e.id} ${id}`);
    }
  }
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
