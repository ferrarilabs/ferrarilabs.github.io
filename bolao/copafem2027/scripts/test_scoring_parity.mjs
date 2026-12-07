#!/usr/bin/env node
/**
 * copafem2027 — the JS scoring path (bolao/shared/bracket/fixture_core.js for the 48 group
 * matches, the predicted group tables and the ranking cascade + bracket_core.js for the knockout
 * bracket, fed by the app's REAL js/config.js + js/data.js, composed exactly as js/app.js
 * predict()/scoreFull()/rankAll()/renderPodium() do) must reproduce scoring_fixtures.json exactly.
 * audit_scoring.py checks the same fixture with an independent Python engine; together they make a
 * drift in either engine a failing gate (the July 2026 lesson: the e-mail engine silently disagreed
 * with the site).
 *
 * v0.4 (Eduardo, 2026-12-03: "Palpites totais, sem abrir dessa vez ... desempate similar ao
 * BR2026"): each entry's bracket is seeded by its OWN predicted group tables, and the ranking
 * cascade is total -> exact -> R16 qualifiers -> champion -> runner-up -> shared.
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
const GROUPS = Object.keys(DATA.groups);
const SLOTS = Object.fromEntries(GROUPS.map(g => [g, DATA.groups[g].map((_, i) => g + (i + 1))]));
// Same mapping as js/app.js TIEBREAK_FIELDS.
const TIEBREAK_FIELDS = { exactScores: "exact", r16Qualifiers: "r16Hits", champion: "championHit", runnerUp: "runnerUpHit" };
const TIEBREAK = CONFIG.rules.tiebreak.map(k => TIEBREAK_FIELDS[k]);

function expandPicks(spec, override) {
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
  if (spec === "=groupResults") return JSON.parse(JSON.stringify(FX.groupResults));
  const m = /^=all:(\d+):(\d+)$/.exec(spec);
  return Object.fromEntries(GROUP_IDS.map(id => [id, { goalsA: +m[1], goalsB: +m[2] }]));
}
function expandTiebreaks(spec) {
  if (spec === "=none") return {};
  return Object.fromEntries(GROUPS.map(g => [g, spec === "=draw" ? SLOTS[g].slice() : SLOTS[g].slice().reverse()]));
}

// Same composition as js/app.js predict()/teamSeeds()/scoreFull()/rankAll(); the fixture's
// synthetic `draw` plays the role of DATA.groups (positions -> team names).
const predict = (scores, tb) => Fx.groupSeeds(SLOTS, DATA.groupMatches, scores, {
  qualify: CONFIG.bracket.qualifyPerGroup, points: CONFIG.bracket.points, manualOrder: tb,
  criteria: CONFIG.bracket.standingsCriteria });
const teamSeeds = (seeds) => Object.fromEntries(Object.entries(seeds).map(([k, v]) => [k, FX.draw[v[0]][+v[1] - 1]]));
const ctx = { officialSeeds: FX.officialSeeds };
function scoreFull(e) {
  const fx = Fx.scoreFixtures(GROUP_IDS, e.groupScores, FX.groupResults, GROUP_RULES);
  const mine = teamSeeds(e.seeds);
  const bk = Core.scoreEntry(DEF, { picks: e.picks, seeds: mine }, FX.results, RULES, ctx);
  const sc = Fx.combine(fx, bk);
  const real = new Set(Object.values(FX.officialSeeds));
  sc.r16Hits = new Set(Object.values(mine).filter(t => real.has(t))).size;
  sc.championHit = bk.bonus.champion > 0 ? 1 : 0;
  sc.runnerUpHit = bk.bonus.runnerUp > 0 ? 1 : 0;
  return sc;
}
const rankAll = (es) => Fx.rankTotals(es.map(e => ({ entry: e, score: scoreFull(e) })), { tiebreak: TIEBREAK });

const ENTRIES = FX.entries.map(e => {
  const groupScores = expandGroups(e.groupPicks), groupTiebreaks = expandTiebreaks(e.groupTiebreaks);
  const pr = predict(groupScores, groupTiebreaks);
  return { id: e.id, entryName: e.entryName, groupScores, groupTiebreaks, seeds: pr.seeds, prediction: pr,
    picks: expandPicks(e.picks, e.override), paid: e.paid, expected: e.expected, expectedSeeds: e.expectedSeeds };
});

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

test("config: decided rule flags (2026-12-03) — groupPicks seeding, single window, BR2026-like cascade", () => {
  eq(CONFIG.groupScoring, { exactScore: CONFIG.scoring.exactScore, result: CONFIG.scoring.advance, oneTeamGoals: CONFIG.scoring.oneTeamGoals }, "groupScoring");
  eq([CONFIG.rules.advanceRule, CONFIG.rules.payoutTieRule, CONFIG.rules.groupCombine, CONFIG.bracket.seedMode],
     ["teamAdvance", "sumPositions", "copa2026", "groupPicks"], "flags");
  eq(CONFIG.rules.tiebreak, ["exactScores", "r16Qualifiers", "champion", "runnerUp"], "tiebreak order");
  eq([CONFIG.bracket.qualifyPerGroup, CONFIG.bracket.points], [2, { win: 3, draw: 1 }], "qualifiers / points");
  eq(CONFIG.stages.lateKnockoutEntries, false, "no late entries");
  eq("knockoutCutoffIso" in CONFIG.stages, false, "no second (knockout) window");
});

// ── predicted group tables ──
const A_FIX = DATA.groupMatches.filter(m => m.group === "A");
for (const c of FX.standingsCases) {
  test(`standings: ${c.name}`, () => {
    const picks = Object.fromEntries(A_FIX.map((m, i) => [m.id, { goalsA: c.scores[i][0], goalsB: c.scores[i][1] }]));
    const st = Fx.groupStandings(SLOTS.A, A_FIX, picks, { manualOrder: c.manualOrder, decisive: CONFIG.bracket.qualifyPerGroup, points: CONFIG.bracket.points, criteria: CONFIG.bracket.standingsCriteria });
    eq(st.order, c.expectedOrder, "order");
    eq(st.table.map(r => r.pts), c.expectedPoints, "points");
    eq(st.ties.map(t => ({ teams: t.teams, from: t.from, resolvedBy: t.resolvedBy })), c.expectedTies, "ties");
    eq(st.unresolved, c.expectedUnresolved, "unresolved");
  });
}

test("an unresolved tie for 1st/2nd seeds NOTHING for that group until the participant chooses", () => {
  const scores = expandGroups("=all:1:1");
  const pr = predict(scores, {});
  eq(Object.keys(pr.seeds).length, 0, "no seeds without a choice");
  eq(Object.keys(pr.unresolved).sort(), GROUPS, "every group asks for a choice");
  const half = predict(scores, { A: ["A2", "A4", "A1", "A3"] });
  eq([half.seeds["1A"], half.seeds["2A"], Object.keys(half.seeds).length], ["A2", "A4", 2], "group A seeded by the choice only");
});

test("an incomplete group seeds nothing (the bracket keeps its placeholders)", () => {
  const scores = expandGroups("=groupResults");
  delete scores["C-4"];
  const pr = predict(scores, {});
  eq([pr.incomplete, "1C" in pr.seeds, Object.keys(pr.seeds).length], [["C"], false, 14], "C missing");
});

test("the real group results rebuild the official 16 qualifiers (same engine, same criteria)", () => {
  const pr = predict(FX.groupResults, {});
  eq(teamSeeds(pr.seeds), FX.officialSeeds, "official seeds");
});

// ── entries ──
const ranked = rankAll(ENTRIES);
for (const it of ranked) {
  test(`${it.entry.id}: seeds from its own group picks + total/groups/knockout/exact/tiebreak levels/bonus/rank`, () => {
    const s = it.entry.seeds;
    const seedStr = Object.keys(s).sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0])).map(k => k + "=" + s[k]).join(" ");
    eq(seedStr, it.entry.expectedSeeds, "seeds");
    const got = { total: it.score.total, groupTotal: it.score.fixtureTotal, knockoutTotal: it.score.bracketTotal,
                  exact: it.score.exact, r16Hits: it.score.r16Hits, championHit: it.score.championHit,
                  runnerUpHit: it.score.runnerUpHit, podiumHits: it.score.podiumHits, bonusTotal: it.score.bonus.total, rank: it.rank };
    eq(got, it.entry.expected, it.entry.id);
  });
}

test("teamAdvance with different teams (owner decision 2026-12-06): fx-pens/fx-alpha keep the score by SLOT, never the +5, no podium bonus", () => {
  const pens = ranked.find(r => r.entry.id === "fx-pens").score, alpha = ranked.find(r => r.entry.id === "fx-alpha").score;
  eq([pens.bracket.matchTotal, alpha.bracket.matchTotal], [160, 160], "16 exact scores by slot x 10, no +5 (no slot holds the right team)");
  for (const sc of [pens, alpha]) {
    const pm = Object.values(sc.bracket.perMatch).filter(Boolean);
    eq([pm.length, pm.filter(m => m.exact).length, pm.filter(m => m.advanceCorrect).length], [16, 16, 0], "per match: exact by slot, advance by team");
  }
  eq([pens.bonus.total, alpha.bonus.total], [0, 0], "teams differ from the real podium -> no bonus");
  const m49 = Core.resolve(DEF, teamSeeds(ENTRIES.find(e => e.id === "fx-pens").seeds), {}).matches["49"];
  eq([m49.teamA, m49.teamB], ["Argentina", "Italy"], "fx-pens M49 is not the real Brazil × Mexico");
});

test("display order (cascade + reverse-alpha) matches the fixture", () => {
  eq(ranked.map(r => r.entry.id), FX.expectedDisplayOrder, "order");
});

test("participant tiebreak cascade: total -> exact -> R16 qualifiers -> champion -> runner-up -> shared (rankCases)", () => {
  const rk = Fx.rankTotals(FX.rankCases.map(c => ({ entry: c, score: c })), { tiebreak: TIEBREAK });
  eq(rk.map(r => ({ id: r.entry.id, rank: r.rank })), FX.rankCasesExpected, "ranks");
});

test("bracket part alone still equals Core.rankEntries under the copa2026 default cascade (no drift)", () => {
  const es = ENTRIES.map(e => ({ ...e, seeds: teamSeeds(e.seeds) }));
  const viaCore = Core.rankEntries(DEF, es, FX.results, RULES, ctx).map(r => [r.entry.id, r.score.total, r.rank]);
  const viaFx = Fx.rankTotals(es.map(e => ({ entry: e, score: Core.scoreEntry(DEF, e, FX.results, RULES, ctx) })))
    .map(r => [r.entry.id, r.score.total, r.rank]);
  eq(viaFx, viaCore, "bracket-only ranking");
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
