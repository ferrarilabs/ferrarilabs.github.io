#!/usr/bin/env node
/**
 * copafem2027 — the JS scoring path (bolao/shared/bracket/bracket_core.js fed by the app's REAL
 * js/config.js + js/data.js) must reproduce scoring_fixtures.json exactly. audit_scoring.py
 * checks the same fixture with an independent Python engine; together they make a drift in
 * either engine a failing gate (the July 2026 lesson: the e-mail engine silently disagreed
 * with the site).
 *
 * Run: node bolao/copafem2027/scripts/test_scoring_parity.mjs
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
const Core = require(join(APP, "..", "shared", "bracket", "bracket_core.js"));

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(APP, "js", file), "utf8"), ctx, { filename: file });
  return ctx.window;
}
const CONFIG = load("config.js").BOLAO_CONFIG;
const DATA = load("data.js").BOLAO_DATA;
const FX = JSON.parse(readFileSync(join(AQUI, "scoring_fixtures.json"), "utf8"));

const DEF = Core.defineBracket({ rounds: DATA.knockoutRounds, matches: DATA.knockoutMatches,
  final: DATA.finalMatch, thirdPlace: DATA.thirdPlaceMatch });
const RULES = { scoring: CONFIG.scoring, bonus: CONFIG.bonus,
  advanceRule: CONFIG.rules.advanceRule, pickMode: CONFIG.rules.pickMode };

function expand(spec, override) {
  let p;
  if (spec === "=results") p = JSON.parse(JSON.stringify(FX.results));
  else {
    const m = /^=all([AB]):(\d+):(\d+)$/.exec(spec);
    p = {};
    DEF.order.forEach(id => { p[id] = { goalsA: +m[2], goalsB: +m[3], advanceSide: m[1] }; });
  }
  return Object.assign(p, override || {});
}
const ENTRIES = FX.entries.map(e => ({ id: e.id, entryName: e.entryName, seeds: FX.officialSeeds,
  picks: expand(e.picks, e.override), expected: e.expected }));

console.log("\ncopafem2027 — JS scoring parity with scoring_fixtures.json\n");

test("real data.js builds a valid 16-match bracket (M49–M64, final 64, 3rd 63)", () => {
  eq(DEF.order.length, 16, "matches");
  eq([DEF.final, DEF.thirdPlace], ["64", "63"], "final/3rd");
  eq(DEF.seedKeys.slice().sort(), "ABCDEFGH".split("").flatMap(g => ["1" + g, "2" + g]).sort(), "16 seeds 1A..2H");
});

const ranked = Core.rankEntries(DEF, ENTRIES, FX.results, RULES, { officialSeeds: FX.officialSeeds });

for (const it of ranked) {
  test(`${it.entry.id}: total/exact/podiumHits/bonus/rank match the fixture`, () => {
    const got = { total: it.score.total, exact: it.score.exact, podiumHits: it.score.bonus.podiumHits,
                  bonusTotal: it.score.bonus.total, rank: it.rank };
    eq(got, it.entry.expected, it.entry.id);
  });
}

test("display order (cascade + reverse-alpha) matches the fixture", () => {
  eq(ranked.map(r => r.entry.id), FX.expectedDisplayOrder, "order");
});

test("payouts (70/20/10 of the pot) match the fixture", () => {
  const got = Core.payouts(ranked, FX.pot, CONFIG.prizes)
    .map(p => ({ id: p.id, rank: p.rank, amount: Math.round(p.amount * 100) / 100, tied: p.tied }));
  eq(got, FX.expectedPayouts, "payouts");
});

test("official podium of the fixture: Spain, Brazil, England, Sweden", () => {
  eq(Core.officialPodium(DEF, FX.officialSeeds, FX.results),
     { champion: "Spain", runnerUp: "Brazil", third: "England", fourth: "Sweden" }, "podium");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
