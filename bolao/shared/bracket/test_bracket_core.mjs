#!/usr/bin/env node
/**
 * Unit tests for bolao/shared/bracket/bracket_core.js — the reusable prediction-bracket core.
 *
 * Covers: structure validation, topological/layout order, propagation (a pick sends its team to
 * the next round), invalidation (changing an earlier pick clears/flags downstream picks, cascading),
 * group-stage seeding, copa2026-identical match scoring, podium bonus, tiebreak cascade and payouts.
 *
 * No network, no DOM, no storage. Run: node bolao/shared/bracket/test_bracket_core.mjs
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const B = require(join(AQUI, "bracket_core.js"));

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const throws = (f, re, m) => { try { f(); } catch (e) { if (re.test(e.message)) return; throw new Error(`${m}: wrong error ${e.message}`); } throw new Error(`${m}: did not throw`); };

// WWC 2027 shape (FIFA match numbers 49–64): R16 -> QF -> SF -> 3rd + Final.
const SPEC = {
  rounds: [{ id: "R16" }, { id: "QF" }, { id: "SF" }, { id: "3P" }, { id: "F" }],
  final: "64", thirdPlace: "63",
  matches: [
    { id: "49", round: "R16", a: "1A", b: "2B" }, { id: "50", round: "R16", a: "1C", b: "2D" },
    { id: "51", round: "R16", a: "1B", b: "2A" }, { id: "52", round: "R16", a: "1D", b: "2C" },
    { id: "53", round: "R16", a: "1E", b: "2F" }, { id: "54", round: "R16", a: "1G", b: "2H" },
    { id: "55", round: "R16", a: "1F", b: "2E" }, { id: "56", round: "R16", a: "1H", b: "2G" },
    { id: "57", round: "QF", a: "Winner Match 49", b: "Winner Match 50" },
    { id: "58", round: "QF", a: "Winner Match 53", b: "Winner Match 54" },
    { id: "59", round: "QF", a: "Winner Match 51", b: "Winner Match 52" },
    { id: "60", round: "QF", a: "Winner Match 55", b: "Winner Match 56" },
    { id: "61", round: "SF", a: "Winner Match 57", b: "Winner Match 58" },
    { id: "62", round: "SF", a: "Winner Match 59", b: "Winner Match 60" },
    { id: "63", round: "3P", a: "Loser Match 61", b: "Loser Match 62" },
    { id: "64", round: "F", a: "Winner Match 61", b: "Winner Match 62" },
  ],
};
const DEF = B.defineBracket(SPEC);
const SEEDS = {};
"ABCDEFGH".split("").forEach(g => { SEEDS["1" + g] = `Team1${g}`; SEEDS["2" + g] = `Team2${g}`; });
const RULES = { scoring: { exactScore: 10, advance: 5, oneTeamGoals: 1 },
                bonus: { champion: 25, runnerUp: 15, third: 10, fourth: 5 } };

// every match: side A wins 2-0
function allA(def = DEF) {
  const p = {};
  def.order.forEach(id => { p[id] = { goalsA: 2, goalsB: 0, advanceSide: "A" }; });
  return p;
}
function fill(def, seeds, picksSpec) {
  let picks = {};
  for (const id of def.order) {
    const r = B.applyPick(def, seeds, picks, id, picksSpec[id]);
    picks = r.picks;
  }
  return picks;
}

console.log("\nbracket_core — structure\n");

test("parseSlot understands copa2026 and short forms", () => {
  eq(B.parseSlot("Winner Match 49"), { kind: "winner", match: "49" }, "winner long");
  eq(B.parseSlot("L61"), { kind: "loser", match: "61" }, "loser short");
  eq(B.parseSlot("W:57"), { kind: "winner", match: "57" }, "winner colon");
  eq(B.parseSlot("1A"), { kind: "seed", key: "1A" }, "seed");
});

test("topological order puts feeders before consumers", () => {
  const pos = Object.fromEntries(DEF.order.map((id, i) => [id, i]));
  for (const id of DEF.order) {
    const m = DEF.matches[id];
    for (const sl of [m.slotA, m.slotB]) if (sl.kind !== "seed") assert(pos[sl.match] < pos[id], `${sl.match} must precede ${id}`);
  }
  eq(DEF.order.length, 16, "16 matches");
});

test("layout pairs siblings: R16 column follows QF feeding (49,50,53,54,51,52,55,56)", () => {
  eq(DEF.rounds[0].matches, ["49", "50", "53", "54", "51", "52", "55", "56"], "R16 layout");
  eq(DEF.rounds[1].matches, ["57", "58", "59", "60"], "QF layout");
  eq(DEF.rounds[3].matches, ["63"], "third place listed");
});

test("structural defects are rejected", () => {
  const bad = (patch) => ({ ...SPEC, matches: SPEC.matches.map(m => (patch[m.id] ? { ...m, ...patch[m.id] } : m)) });
  throws(() => B.defineBracket(bad({ "57": { b: "Winner Match 49" } })), /consumed twice/, "double consume");
  throws(() => B.defineBracket(bad({ "57": { a: "Winner Match 99" } })), /unknown match/, "dangling ref");
  throws(() => B.defineBracket(bad({ "50": { a: "1A" } })), /used twice/, "dup seed");
  throws(() => B.defineBracket({ ...SPEC, final: "99" }), /final match/, "missing final");
  throws(() => B.defineBracket({ rounds: [{ id: "X" }], final: "1", matches: [
    { id: "1", round: "X", a: "Winner Match 2", b: "s1" }, { id: "2", round: "X", a: "Winner Match 1", b: "s2" }] }), /cycle/, "cycle");
});

console.log("\nbracket_core — picks and propagation\n");

test("validatePick mirrors copa2026 form validation", () => {
  eq(B.validatePick({ goalsA: 1 }, "score"), "missingScore", "missing");
  eq(B.validatePick({ goalsA: 1, goalsB: 21 }, "score"), "invalidScore", "range");
  eq(B.validatePick({ goalsA: 1, goalsB: 1 }, "score"), "tieNeedsAdvance", "tie");
  eq(B.validatePick({ goalsA: 2, goalsB: 1, advanceSide: "B" }, "score"), "inconsistentAdvance", "inconsistent");
  eq(B.validatePick({ goalsA: 1, goalsB: 1, advanceSide: "B" }, "score"), null, "tie decided");
  eq(B.validatePick({ advanceSide: "A" }, "winner"), null, "winner mode");
});

test("a decisive score propagates the winner to the next round", () => {
  const r1 = B.applyPick(DEF, SEEDS, {}, "49", { goalsA: 0, goalsB: 3 });
  eq(r1.picks["49"].advanceSide, "B", "advanceSide derived from score");
  const res = B.resolve(DEF, SEEDS, r1.picks);
  eq(res.matches["57"].teamA, "Team2B", "QF side A = winner of 49");
  eq(res.matches["57"].teamB, null, "QF side B still unknown");
});

test("a draw only propagates once advanceSide is chosen", () => {
  let r = B.applyPick(DEF, SEEDS, {}, "50", { goalsA: 1, goalsB: 1 });
  eq(B.resolve(DEF, SEEDS, r.picks).matches["57"].teamB, null, "no winner on bare draw");
  r = B.applyPick(DEF, SEEDS, r.picks, "50", { advanceSide: "B" });
  eq(B.resolve(DEF, SEEDS, r.picks).matches["57"].teamB, "Team2D", "pens winner propagates");
});

test("winner-first: clicking a winner propagates before scores; progress counts only complete picks", () => {
  const r = B.applyPick(DEF, SEEDS, {}, "49", { advanceSide: "B" });
  const res = B.resolve(DEF, SEEDS, r.picks);
  eq(res.matches["57"].teamA, "Team2B", "propagated without score");
  eq(res.matches["49"].complete, false, "not complete without score");
  eq(res.progress.done, 0, "progress 0");
  const r2 = B.applyPick(DEF, SEEDS, r.picks, "49", { goalsA: 0, goalsB: 1 });
  eq(B.resolve(DEF, SEEDS, r2.picks).progress.done, 1, "complete once scored");
});

test("an invalid score never propagates", () => {
  const res = B.resolve(DEF, SEEDS, { "49": { goalsA: 25, goalsB: 0, advanceSide: "A" } });
  eq(res.matches["57"].teamA, null, "no propagation on invalid score");
});

test("full bracket resolves champion, runner-up, 3rd and 4th (loser slots)", () => {
  const picks = fill(DEF, SEEDS, allA());
  const res = B.resolve(DEF, SEEDS, picks);
  eq(res.progress, { done: 16, total: 16 }, "progress");
  eq(res.podium, { champion: "Team1A", runnerUp: "Team1B", third: "Team1E", fourth: "Team1F" }, "podium");
});

test("inputs are never mutated", () => {
  const picks = fill(DEF, SEEDS, allA());
  const snap = JSON.stringify(picks);
  B.applyPick(DEF, SEEDS, picks, "49", { goalsA: 0, goalsB: 1 });
  B.reconcile(DEF, {}, picks);
  eq(JSON.stringify(picks), snap, "picks unchanged");
});

console.log("\nbracket_core — invalidation\n");

test("changing an R16 winner clears every downstream pick that sent the old team through (cascade)", () => {
  const picks = fill(DEF, SEEDS, allA());
  // Team1A won 49, 57, 61, 64. Flip 49 -> Team2B advances instead.
  const r = B.applyPick(DEF, SEEDS, picks, "49", { goalsA: 0, goalsB: 1 });
  const cleared = r.changes.filter(c => c.type === "cleared").map(c => c.match).sort();
  eq(cleared, ["57", "61", "64"], "57/61/64 cleared");
  assert(!r.picks["57"] && !r.picks["61"] && !r.picks["64"], "picks removed");
  assert(r.picks["63"], "third-place pick kept dormant (Team1E can still lose SF 61)");
  eq(B.resolve(DEF, SEEDS, r.picks).podium.champion, null, "no champion until refilled");
});

test("opponent change keeps the pick but flags it for review", () => {
  const picks = fill(DEF, SEEDS, allA());
  // Flip 50 (Team1C -> Team2D). In 57 Team1A still advances; only the opponent changed.
  const r = B.applyPick(DEF, SEEDS, picks, "50", { goalsA: 0, goalsB: 2 });
  const ch = r.changes.find(c => c.match === "57");
  eq(ch && ch.type, "opponentChanged", "57 flagged");
  eq([ch.from, ch.to], ["Team1C", "Team2D"], "from/to");
  assert(r.picks["57"].review === true, "review flag set");
  eq(r.picks["57"].teamB, "Team2D", "snapshot updated");
  assert(r.picks["61"] && !r.picks["61"].review, "61 untouched (its teams did not change)");
  const ack = B.acknowledge(r.picks, "57");
  assert(!ack["57"].review, "acknowledge clears review");
});

test("clearing a pick keeps downstream picks DORMANT while their team can still get there", () => {
  const picks = fill(DEF, SEEDS, allA());
  const r = B.applyPick(DEF, SEEDS, picks, "57", null);
  eq(r.changes, [], "nothing cleared: Team1A can still win 57");
  const res = B.resolve(DEF, SEEDS, r.picks);
  assert(r.picks["61"] && !res.matches["61"].complete, "61 kept but not propagating (side A unknown)");
  eq(res.podium.champion, null, "champion pending");
  // re-pick 57 the same way: the whole tree comes back
  const back = B.applyPick(DEF, SEEDS, r.picks, "57", { goalsA: 2, goalsB: 0 });
  eq(B.resolve(DEF, SEEDS, back.picks).podium.champion, "Team1A", "restored");
  // re-pick 57 the other way: now 61/64 are impossible and get cleared
  const other = B.applyPick(DEF, SEEDS, r.picks, "57", { goalsA: 0, goalsB: 1 });
  eq(other.changes.filter(c => c.type === "cleared").map(c => c.match).sort(), ["61", "64"], "61 and 64 cleared");
});

test("changing the seeds (group picks / official qualifiers) reconciles the whole tree", () => {
  const picks = fill(DEF, SEEDS, allA());
  const seeds2 = { ...SEEDS, "1A": "Brazil" };
  const r = B.reconcile(DEF, seeds2, picks);
  eq(r.changes.filter(c => c.type === "cleared").map(c => c.match).sort(), ["49", "57", "61", "64"], "Team1A path cleared");
  const r2 = B.reconcile(DEF, { ...SEEDS, "2B": "Japan" }, picks);
  eq(r2.changes.map(c => [c.match, c.type]), [["49", "opponentChanged"]], "only opponent of 49 changed");
});

test("legacy picks without a team snapshot are adopted, not cleared", () => {
  const r = B.reconcile(DEF, SEEDS, allA());
  eq(r.changes, [], "no changes");
  eq(r.picks["49"].teamA, "Team1A", "snapshot adopted");
});

test("seedsFromGroupPicks maps group 1st/2nd and ignores contradictions", () => {
  eq(B.seedsFromGroupPicks({ A: { first: "Brazil", second: "Japan" }, B: { first: "X", second: "X" }, C: { first: "Y" } }),
     { "1A": "Brazil", "2A": "Japan", "1C": "Y" }, "seeds");
});

console.log("\nbracket_core — scoring (copa2026-identical)\n");

test("scoreMatch: exact 10 + advance 5; one-team goals 1 each; same values as copa2026 matchPoints", () => {
  const S = (p, r) => B.scoreMatch(p, r, RULES).pts;
  eq(S({ goalsA: 2, goalsB: 1, advanceSide: "A" }, { goalsA: 2, goalsB: 1, advanceSide: "A" }), 15, "exact+advance");
  eq(S({ goalsA: 2, goalsB: 0, advanceSide: "A" }, { goalsA: 2, goalsB: 1, advanceSide: "A" }), 6, "goalsA + advance");
  eq(S({ goalsA: 1, goalsB: 1, advanceSide: "B" }, { goalsA: 1, goalsB: 1, advanceSide: "A" }), 10, "exact draw, wrong pens");
  eq(S({ goalsA: 0, goalsB: 1, advanceSide: "B" }, { goalsA: 3, goalsB: 1, advanceSide: "A" }), 1, "goalsB only");
  eq(B.scoreMatch({ goalsA: 1, goalsB: 0 }, { goalsA: 1, goalsB: 0 }, RULES), null, "unscored without result advanceSide");
});

test("slot rule (default): the real match in your slot is scored by side, like copa2026", () => {
  const r = B.scoreMatch({ goalsA: 1, goalsB: 0, advanceSide: "A" }, { goalsA: 1, goalsB: 0, advanceSide: "A" }, RULES,
    { pickTeams: { teamA: "X", teamB: "Y" }, realTeams: { teamA: "Z", teamB: "W" } });
  eq(r.pts, 15, "slot rule ignores team names");
});

test("team rule (optional): points only for the right team / right pairing", () => {
  const rules = { ...RULES, advanceRule: "team" };
  const ctx = { pickTeams: { teamA: "X", teamB: "Y" }, realTeams: { teamA: "X", teamB: "W" } };
  eq(B.scoreMatch({ goalsA: 1, goalsB: 0, advanceSide: "A" }, { goalsA: 1, goalsB: 0, advanceSide: "A" }, rules, ctx).pts, 5, "advance only");
  const ctx2 = { pickTeams: { teamA: "X", teamB: "Y" }, realTeams: { teamA: "X", teamB: "Y" } };
  eq(B.scoreMatch({ goalsA: 1, goalsB: 0, advanceSide: "A" }, { goalsA: 1, goalsB: 0, advanceSide: "A" }, rules, ctx2).pts, 15, "exact pairing");
});

test("perfect bracket = 16 x 15 + 55 bonus = 295; podiumHits 3 (4th excluded)", () => {
  const picks = fill(DEF, SEEDS, allA());
  const sc = B.scoreEntry(DEF, { picks }, allA(), RULES, { officialSeeds: SEEDS });
  eq(sc.total, 16 * 15 + 55, "total");
  eq(sc.exact, 16, "exact count");
  eq(sc.bonus, { champion: 25, runnerUp: 15, third: 10, fourth: 5, total: 55, podiumHits: 3 }, "bonus");
});

test("podium bonus compares TEAMS from the entry's own cascade", () => {
  const picks = fill(DEF, SEEDS, allA());
  const results = allA(); results["64"] = { goalsA: 0, goalsB: 1, advanceSide: "B" };
  const sc = B.scoreEntry(DEF, { picks }, results, RULES, { officialSeeds: SEEDS });
  eq(sc.bonus.champion + sc.bonus.runnerUp, 0, "swapped final: no champion/runner-up bonus");
  eq(sc.bonus.third + sc.bonus.fourth, 15, "3rd/4th still hit");
  eq(sc.bonus.podiumHits, 1, "only 3rd counts as a hit");
});

test("no bonus before the final or 3rd-place match is decided", () => {
  const picks = fill(DEF, SEEDS, allA());
  const results = allA(); delete results["63"]; delete results["64"];
  eq(B.scoreEntry(DEF, { picks }, results, RULES, { officialSeeds: SEEDS }).bonus.total, 0, "no bonus yet");
});

test("ranking cascade: total -> exact -> podiumHits -> shared rank; reverse-alpha display order", () => {
  const results = allA();
  const perfect = fill(DEF, SEEDS, allA());
  const e = (id, name, picks) => ({ id, entryName: name, picks });
  const near = { ...perfect, "49": { ...perfect["49"], goalsA: 3 } }; // 3-0: advance only (5) + goalsB (1)
  const ranked = B.rankEntries(DEF, [e("1", "ana", near), e("2", "bia", perfect), e("3", "caio", perfect)], results, RULES, { officialSeeds: SEEDS });
  eq(ranked.map(r => [r.entry.entryName, r.rank]), [["caio", 1], ["bia", 1], ["ana", 3]], "shared first, reverse alpha");
});

test("payouts split a shared rank's share; a skipped rank pays nothing (copa2026 behaviour)", () => {
  const fake = (id, rank) => ({ entry: { id, entryName: id }, rank });
  const out = B.payouts([fake("a", 1), fake("b", 1), fake("c", 3)], 100, { first: 0.7, second: 0.2, third: 0.1 });
  eq(out.map(p => [p.id, p.rank, Math.round(p.amount * 100) / 100, p.tied]), [["a", 1, 35, true], ["b", 1, 35, true], ["c", 3, 10, false]], "payouts");
});

test("payouts tieRule sumPositions (cdb2026, Eduardo 2026-12-02): tied group splits the sum of occupied shares", () => {
  const fake = (id, rank) => ({ entry: { id, entryName: id }, rank });
  const P = { first: 0.7, second: 0.2, third: 0.1 };
  const out = B.payouts([fake("a", 1), fake("b", 1), fake("c", 3), fake("d", 4)], 100, P, { tieRule: "sumPositions" });
  eq(out.map(p => [p.id, p.rank, p.amount, p.tied]), [["a", 1, 45, true], ["b", 1, 45, true], ["c", 3, 10, false]], "1+2 split, 3rd paid");
  const total = out.reduce((s, p) => s + p.amount, 0);
  eq(total, 100, "whole pot distributed");
  const three = B.payouts([fake("a", 1), fake("b", 2), fake("c", 2), fake("d", 2)], 30, P, { tieRule: "sumPositions" });
  eq(three.map(p => p.amount), [21, 3, 3, 3], "three-way tie for 2nd shares 2nd+3rd");
});

/* ── fixture_core.js (per-match score picks on a fixed fixture: group stage, legs…) ─────────── */
const F = require(join(AQUI, "fixture_core.js"));
const FRULES = { scoring: { exactScore: 10, result: 5, oneTeamGoals: 1 } };            // combine default "copa2026"
const FEXCL = { scoring: { exactScore: 10, result: 5, oneTeamGoals: 1 }, combine: "exclusive" };
const g = (a, b) => ({ goalsA: a, goalsB: b });

test("fixtures: outcome / validateScorePick / pendingFixtures", () => {
  eq([F.outcome(g(2, 1)), F.outcome(g(0, 0)), F.outcome(g(0, 3)), F.outcome(g(1, null)), F.outcome(g(21, 0))], ["A", "D", "B", null, null], "outcome");
  eq([F.validateScorePick(null), F.validateScorePick(g(1, "")), F.validateScorePick(g(1.5, 0)), F.validateScorePick(g(0, 0))],
     ["missing", "missingScore", "invalidScore", null], "validate");
  eq(F.pendingFixtures(["x", "y", "z"], { x: g(1, 0), z: g(1, null) }), ["y", "z"], "pending keeps order");
});

test("fixtures copa2026 combine = copa2026 matchPoints with 'advance' read as win/draw/loss", () => {
  const cases = [
    [g(2, 1), g(2, 1), 15],   // exact 10 + result 5
    [g(1, 1), g(1, 1), 15],   // exact draw
    [g(2, 0), g(2, 1), 6],    // result 5 + goals A 1
    [g(3, 0), g(1, 0), 6],    // result 5 + goals B 1
    [g(1, 1), g(2, 2), 5],    // draw predicted, other draw: result only
    [g(0, 1), g(3, 1), 1],    // wrong result, goals B
    [g(0, 3), g(1, 2), 5],    // result only
    [g(2, 2), g(0, 1), 0],
  ];
  for (const [p, r, want] of cases) eq(F.scoreFixture(p, r, FRULES).pts, want, `${JSON.stringify(p)} vs ${JSON.stringify(r)}`);
  eq(F.scoreFixture(g(1, null), g(1, 0), FRULES), null, "incomplete pick");
  eq(F.scoreFixture(g(1, 0), {}, FRULES), null, "unplayed match");
  // same numbers as bracket_core.scoreMatch on a decisive knockout result (outcome == advance there)
  const ko = B.scoreMatch({ goalsA: 2, goalsB: 0, advanceSide: "A" }, { goalsA: 2, goalsB: 1, advanceSide: "A" }, RULES);
  eq(F.scoreFixture(g(2, 0), g(2, 1), FRULES).pts, ko.pts, "parity with bracket_core on a decisive result");
});

test("fixtures exclusive combine = cdb2026 matchPoints (exact XOR result XOR sides)", () => {
  eq([[g(2, 1), g(2, 1)], [g(2, 0), g(2, 1)], [g(0, 1), g(3, 1)], [g(1, 1), g(2, 2)], [g(2, 2), g(0, 1)]]
    .map(([p, r]) => F.scoreFixture(p, r, FEXCL).pts), [10, 5, 1, 5, 0], "exclusive");
  throws(() => F.scoreFixture(g(1, 0), g(1, 0), { scoring: FRULES.scoring, combine: "bogus" }), /unknown combine/, "bad rule");
});

test("fixtures: scoreFixtures sums only listed ids; combine adds a bracket score", () => {
  const s = F.scoreFixtures(["m1", "m2", "m3"], { m1: g(1, 0), m2: g(0, 0), m3: g(2, 2), stray: g(1, 0) },
                           { m1: g(1, 0), m2: g(1, 0), stray: g(1, 0) }, FRULES);
  // m1 exact (15); m2 0-0 vs 1-0: wrong result, goals of side B (1); m3 unplayed; stray ignored
  eq([s.total, s.exact, s.resultHits, s.scored, s.perMatch.m3], [16, 1, 1, 2, null], "fixtures sum");
  const bk = { total: 40, exact: 2, bonus: { champion: 25, runnerUp: 0, third: 0, fourth: 0, total: 25, podiumHits: 1 } };
  const c = F.combine(s, bk);
  eq([c.total, c.exact, c.podiumHits, c.fixtureTotal, c.bracketTotal], [56, 3, 1, 16, 40], "combined");
  eq([F.combine(null, null).total, F.combine(s, null).podiumHits, F.combine(null, bk).exact], [0, 0, 2], "null parts");
});

test("fixtures: rankTotals reproduces rankEntries' cascade and output shape (payouts-ready)", () => {
  const results = allA();
  const perfect = allA();
  const near = { ...perfect, "49": { ...perfect["49"], goalsA: 3 } };
  const es = [{ id: "1", entryName: "ana", picks: near }, { id: "2", entryName: "bia", picks: perfect }, { id: "3", entryName: "caio", picks: perfect }];
  const viaCore = B.rankEntries(DEF, es, results, RULES, { officialSeeds: SEEDS });
  const viaFx = F.rankTotals(es.map(e => ({ entry: e, score: B.scoreEntry(DEF, e, results, RULES, { officialSeeds: SEEDS }) })));
  eq(viaFx.map(r => [r.entry.id, r.rank, r.tieKey]), viaCore.map(r => [r.entry.id, r.rank, r.tieKey]), "same order/ranks/keys");
  const pod = F.rankTotals([{ entry: { id: "x", entryName: "x" }, score: { total: 5, exact: 0, podiumHits: 1 } },
                            { entry: { id: "y", entryName: "y" }, score: { total: 5, exact: 0, podiumHits: 2 } }]);
  eq(pod.map(r => [r.entry.id, r.rank]), [["y", 1], ["x", 2]], "podiumHits breaks the tie");
  eq(B.payouts(pod, 10, { first: 0.7, second: 0.2, third: 0.1 }, { tieRule: "sumPositions" }).map(p => p.amount), [7, 2], "feeds payouts");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
