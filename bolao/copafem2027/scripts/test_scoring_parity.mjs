#!/usr/bin/env node
/**
 * copafem2027 — the JS scoring path (bolao/shared/bracket/fixture_core.js for the 48 group
 * matches + bracket_core.js for the knockout bracket, fed by the app's REAL js/config.js +
 * js/data.js, combined exactly as js/app.js scoreFull()/rankAll()/renderPodium() do) must
 * reproduce scoring_fixtures.json exactly. audit_scoring.py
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
const Fx = require(join(APP, "..", "shared", "bracket", "fixture_core.js"));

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
const GROUP_RULES = { scoring: CONFIG.groupScoring, combine: CONFIG.rules.groupCombine };
const GROUP_IDS = DATA.groupMatches.map(m => m.id);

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
function expandGroups(spec) {
  if (spec === "=none") return {};
  if (spec === "=groupResults") return JSON.parse(JSON.stringify(FX.groupResults));
  const m = /^=all:(\d+):(\d+)$/.exec(spec);
  return Object.fromEntries(GROUP_IDS.map(id => [id, { goalsA: +m[1], goalsB: +m[2] }]));
}
const ENTRIES = FX.entries.map(e => ({ id: e.id, entryName: e.entryName, seeds: FX.officialSeeds,
  picks: expand(e.picks, e.override), groupScores: expandGroups(e.groupPicks), paid: e.paid, expected: e.expected }));

// Same composition as js/app.js scoreFull()/rankAll().
const ctx = { officialSeeds: FX.officialSeeds };
function scoreFull(e) {
  const fx = Fx.scoreFixtures(GROUP_IDS, e.groupScores, FX.groupResults, GROUP_RULES);
  const bk = Core.scoreEntry(DEF, { picks: e.picks, seeds: e.seeds }, FX.results, RULES, ctx);
  return Fx.combine(fx, bk);
}
const rankAll = (es) => Fx.rankTotals(es.map(e => ({ entry: e, score: scoreFull(e) })));

console.log("\ncopafem2027 — JS scoring parity with scoring_fixtures.json\n");

test("real data.js builds a valid 16-match bracket (M49–M64, final 64, 3rd 63)", () => {
  eq(DEF.order.length, 16, "matches");
  eq([DEF.final, DEF.thirdPlace], ["64", "63"], "final/3rd");
  eq(DEF.seedKeys.slice().sort(), "ABCDEFGH".split("").flatMap(g => ["1" + g, "2" + g]).sort(), "16 seeds 1A..2H");
});

test("real data.js has the 48 group matches A-1..H-6 and the fixture covers exactly them", () => {
  eq(GROUP_IDS, "ABCDEFGH".split("").flatMap(g => [1, 2, 3, 4, 5, 6].map(i => `${g}-${i}`)), "ids");
  eq(Object.keys(FX.groupResults).sort(), GROUP_IDS.slice().sort(), "fixture groupResults");
});

test("config: group values = copa2026 knockout analogue, decided rule flags", () => {
  eq(CONFIG.groupScoring, { exactScore: CONFIG.scoring.exactScore, result: CONFIG.scoring.advance, oneTeamGoals: CONFIG.scoring.oneTeamGoals }, "groupScoring");
  eq([CONFIG.rules.payoutTieRule, CONFIG.rules.groupCombine, CONFIG.bracket.seedMode], ["sumPositions", "copa2026", "official"], "flags");
});

const ranked = rankAll(ENTRIES);

for (const it of ranked) {
  test(`${it.entry.id}: total/groups/knockout/exact/podiumHits/bonus/rank match the fixture`, () => {
    const got = { total: it.score.total, groupTotal: it.score.fixtureTotal, knockoutTotal: it.score.bracketTotal,
                  exact: it.score.exact, podiumHits: it.score.podiumHits, bonusTotal: it.score.bonus.total, rank: it.rank };
    eq(got, it.entry.expected, it.entry.id);
  });
}

test("bracket part alone still equals Core.rankEntries (no drift between the two rankers)", () => {
  const viaCore = Core.rankEntries(DEF, ENTRIES, FX.results, RULES, ctx).map(r => [r.entry.id, r.score.total]);
  const viaFx = Fx.rankTotals(ENTRIES.map(e => ({ entry: e, score: Core.scoreEntry(DEF, e, FX.results, RULES, ctx) })))
    .map(r => [r.entry.id, r.score.total]);
  eq(viaFx, viaCore, "bracket-only ranking");
});

test("display order (cascade + reverse-alpha) matches the fixture", () => {
  eq(ranked.map(r => r.entry.id), FX.expectedDisplayOrder, "order");
});

test("payouts (70/20/10 of the pot, PAID entries only, sumPositions ties) match the fixture", () => {
  const got = Core.payouts(rankAll(ENTRIES.filter(e => e.paid)), FX.pot, CONFIG.prizes, { tieRule: CONFIG.rules.payoutTieRule })
    .map(p => ({ id: p.id, rank: p.rank, amount: Math.round(p.amount * 100) / 100, tied: p.tied }));
  eq(got, FX.expectedPayouts, "payouts");
});

test("official podium of the fixture: Spain, Brazil, England, Sweden", () => {
  eq(Core.officialPodium(DEF, FX.officialSeeds, FX.results),
     { champion: "Spain", runnerUp: "Brazil", third: "England", fourth: "Sweden" }, "podium");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
