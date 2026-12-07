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

// teamAdvance (copafem2027, owner decision 2026-12-06): score by SLOT, +5 only for the right TEAM.
test("teamAdvance: right side but wrong team keeps the slot score and loses the +5", () => {
  const rules = { ...RULES, advanceRule: "teamAdvance" };
  const pick = { goalsA: 1, goalsB: 0, advanceSide: "A" }, real = { goalsA: 1, goalsB: 0, advanceSide: "A" };
  const wrong = { pickTeams: { teamA: "X", teamB: "Y" }, realTeams: { teamA: "Z", teamB: "W" } };
  const right = { pickTeams: { teamA: "X", teamB: "Y" }, realTeams: { teamA: "X", teamB: "W" } };
  const r1 = B.scoreMatch(pick, real, rules, wrong);
  eq([r1.pts, r1.exact, r1.advanceCorrect], [10, true, false], "wrong team: exact by slot, no advance");
  const r2 = B.scoreMatch(pick, real, rules, right);
  eq([r2.pts, r2.exact, r2.advanceCorrect], [15, true, true], "right team, other opponent: exact by slot + advance");
  eq(B.scoreMatch(pick, real, rules).pts, 10, "no ctx: never awards the advance point (fail closed)");
  eq(B.scoreMatch(pick, real, { ...RULES, advanceRule: "team" }, right).pts, 5, "contrast: 'team' zeroes the goals");
});

test("teamAdvance: wrong finalists — slot score still counts, no +5, no champion/runner-up bonus", () => {
  const picks = fill(DEF, SEEDS, allA());                       // predicted final Team1A x Team1B, Team1A champion
  const results = allA();
  results["61"] = { goalsA: 0, goalsB: 2, advanceSide: "B" };    // real finalists Team1E and Team1F
  results["62"] = { goalsA: 0, goalsB: 2, advanceSide: "B" };
  const ta = B.scoreEntry(DEF, { picks }, results, { ...RULES, advanceRule: "teamAdvance" }, { officialSeeds: SEEDS });
  const sl = B.scoreEntry(DEF, { picks }, results, RULES, { officialSeeds: SEEDS });
  eq([ta.perMatch["64"].pts, ta.perMatch["64"].exact, ta.perMatch["64"].advanceCorrect], [10, true, false], "final: 2-0 by slot, no +5");
  eq(sl.perMatch["64"].pts, 15, "slot rule paid the +5 for the side");
  eq(ta.bonus.champion + ta.bonus.runnerUp, 0, "no champion/runner-up bonus");
});

test("teamAdvance: the final pays +5 to whoever picked the champion, on top of Campeão", () => {
  const picks = fill(DEF, SEEDS, allA());                       // Team1A champion over Team1B
  const results = allA();
  results["62"] = { goalsA: 0, goalsB: 2, advanceSide: "B" };    // real final Team1A x Team1F, Team1A wins
  const ta = B.scoreEntry(DEF, { picks }, results, { ...RULES, advanceRule: "teamAdvance" }, { officialSeeds: SEEDS });
  eq([ta.perMatch["64"].pts, ta.perMatch["64"].advanceCorrect], [15, true], "final: exact by slot + 5 for the champion");
  eq([ta.bonus.champion, ta.bonus.runnerUp], [25, 0], "Campeão bonus; runner-up (Team1B) wrong");
});

test("teamAdvance: whole bracket — the +5 is lost exactly where the team was wrong", () => {
  const picks = fill(DEF, SEEDS, allA());
  const results = allA();
  results["49"] = { goalsA: 0, goalsB: 2, advanceSide: "B" };    // Team2B, not Team1A, goes through 49 and on to the title
  const ta = B.scoreEntry(DEF, { picks }, results, { ...RULES, advanceRule: "teamAdvance" }, { officialSeeds: SEEDS });
  const sl = B.scoreEntry(DEF, { picks }, results, RULES, { officialSeeds: SEEDS });
  const lost = DEF.order.filter(id => sl.perMatch[id].pts !== ta.perMatch[id].pts);
  eq(lost, ["57", "61", "64"], "right side, wrong team in QF/SF/final");
  eq(sl.matchTotal - ta.matchTotal, 15, "3 x 5");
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

test("fixtures: rankTotals opts.tiebreak — custom cascade, rank advances on ANY level, default unchanged", () => {
  const mk = (id, total, exact, r16Hits, championHit, runnerUpHit) => ({ entry: { id, entryName: id }, score: { total, exact, r16Hits, championHit, runnerUpHit, podiumHits: 0 } });
  const items = [mk("a", 10, 1, 5, 1, 0), mk("b", 10, 1, 5, 0, 1), mk("c", 10, 1, 6, 0, 0), mk("d", 10, 2, 0, 0, 0), mk("e", 10, 1, 5, 0, 1)];
  const rk = F.rankTotals(items, { tiebreak: ["exact", "r16Hits", "championHit", "runnerUpHit"] });
  eq(rk.map(r => [r.entry.id, r.rank]), [["d", 1], ["c", 2], ["a", 3], ["e", 4], ["b", 4]], "cascade + reverse-alpha in a shared rank");
  eq(rk[0].tieKey, "10:2:0:0:0", "composite key");
  const fn = F.rankTotals(items, { tiebreak: [s => s.r16Hits] });
  eq(fn.map(r => r.entry.id)[0], "c", "function levels");
  eq(F.rankTotals(items).map(r => r.rank), [1, 2, 2, 2, 2], "no opts = copa2026 cascade (exact -> podiumHits) as before");
  throws(() => F.rankTotals(items, { tiebreak: [42] }), /tiebreak level/, "bad level");
});

const GA = ["A1", "A2", "A3", "A4"];
const GFX = [["1", "A1", "A2"], ["2", "A3", "A4"], ["3", "A1", "A3"], ["4", "A4", "A2"], ["5", "A4", "A1"], ["6", "A2", "A3"]].map(([id, a, b]) => ({ id, group: "A", a, b }));
const gp = (...sc) => Object.fromEntries(sc.map((x, i) => [String(i + 1), g(x[0], x[1])]));

test("groupStandings: points -> goal difference -> goals scored over all matches (before head-to-head)", () => {
  eq(F.groupStandings(GA, GFX, gp([2, 0], [1, 0], [1, 0], [0, 1], [0, 2], [0, 1])).order, ["A1", "A3", "A2", "A4"], "points");
  eq(F.groupStandings(GA, GFX, gp([3, 0], [1, 0], [0, 1], [0, 0], [0, 1], [1, 0])).order, ["A1", "A3", "A2", "A4"], "goal difference");
  // A3 beat A1, but A1 scored more overall: c) comes before d)
  eq(F.groupStandings(GA, GFX, gp([2, 1], [1, 0], [0, 1], [0, 0], [0, 1], [1, 0])).order, ["A1", "A3", "A2", "A4"], "goals scored");
  const st = F.groupStandings(GA, GFX, gp([2, 0], [1, 0], [1, 0], [0, 1], [0, 2], [0, 1]));
  eq(st.table[0], { team: "A1", played: 3, won: 3, drawn: 0, lost: 0, gf: 5, ga: 0, gd: 5, pts: 9, pos: 1 }, "row");
  eq([st.complete, st.ties, st.unresolved], [true, [], []], "clean");
});

test("groupStandings: head-to-head among the teams level on a-c; what stays level is left to the participant", () => {
  eq(F.groupStandings(GA, GFX, gp([1, 0], [1, 0], [0, 1], [0, 0], [0, 1], [1, 0])).order, ["A3", "A1", "A2", "A4"], "h2h");
  const cyc = gp([1, 0], [1, 0], [0, 1], [0, 1], [0, 1], [1, 0]);   // A1>A2>A3>A1, all beat A4
  const open = F.groupStandings(GA, GFX, cyc, { decisive: 2 });
  eq([open.order, open.unresolved, open.ties[0].resolvedBy], [["A1", "A2", "A3", "A4"], [["A1", "A2", "A3"]], null], "never randomised");
  const chosen = F.groupStandings(GA, GFX, cyc, { decisive: 2, manualOrder: ["A3", "A1", "A2"] });
  eq([chosen.order, chosen.unresolved, chosen.ties[0].resolvedBy], [["A3", "A1", "A2", "A4"], [], "choice"], "participant order");
  const partial = F.groupStandings(GA, GFX, cyc, { decisive: 2, manualOrder: ["A3", "A1"] });
  eq(partial.unresolved, [["A1", "A2", "A3"]], "an order that misses a tied team does not resolve it");
  const third = F.groupStandings(GA, GFX, gp([1, 0], [0, 0], [1, 0], [0, 1], [0, 1], [1, 0]), { decisive: 2 });
  eq([third.ties.length, third.unresolved], [1, []], "a 3rd/4th tie is reported but not required");
});

test("groupStandings fifaWwc2027: head-to-head BEFORE overall goal difference (2027 regulations, art. 13.1)", () => {
  const W = { criteria: "fifaWwc2027", decisive: 2 };
  // A1 and A3 on 6 pts; A1 has the better overall goal difference, but A3 won the match between them
  const h2hFirst = gp([3, 0], [1, 0], [0, 1], [0, 0], [0, 1], [1, 0]);
  eq(F.groupStandings(GA, GFX, h2hFirst, W).order, ["A3", "A1", "A2", "A4"], "2027: head-to-head decides");
  eq(F.groupStandings(GA, GFX, h2hFirst).order, ["A1", "A3", "A2", "A4"], "2023 default unchanged: overall GD decides");
  // head-to-head drawn -> d) overall goal difference (A1 +3, A3 +2); A2/A4 drew 0-0 -> d) A4 -2 above A2 -3
  eq(F.groupStandings(GA, GFX, gp([2, 0], [1, 0], [1, 1], [0, 0], [0, 1], [0, 1]), W).order, ["A1", "A3", "A4", "A2"], "step 2 -> d)");
});

test("groupStandings fifaWwc2027: step 2 re-applies a)-c) to the remaining teams only; then d)-e) without restarting", () => {
  const W = { criteria: "fifaWwc2027", decisive: 2 };
  // A1, A2, A3 on 6 pts. Among the three: A2 (3 pts, GD 0, 3 goals) > A1 = A3 (3 pts, GD 0, 2 goals);
  // re-applied to A1/A3 only: A3 beat A1. Overall A1 is +5 — irrelevant before step 2's d).
  const reapply = gp([2, 1], [1, 0], [0, 1], [0, 1], [0, 5], [2, 1]);
  eq(F.groupStandings(GA, GFX, reapply, W).order, ["A2", "A3", "A1", "A4"], "2027 step 1 + step 2 re-application");
  eq(F.groupStandings(GA, GFX, reapply).order, ["A1", "A2", "A3", "A4"], "2023 default unchanged");
  eq(F.groupStandings(GA, GFX, reapply, W).ties, [], "fully decided: nothing for the participant to choose");
  // A1, A2, A3 drew each other 1-1 (equal among themselves): d) overall GD puts A1 (+3) first, A2/A3 (+1)
  // go on to e) goals scored (4 vs 3) — not back to head-to-head.
  eq(F.groupStandings(GA, GFX, gp([1, 1], [1, 0], [1, 1], [1, 2], [0, 3], [1, 1]), W).order, ["A1", "A2", "A3", "A4"], "d) then e)");
});

test("groupStandings fifaWwc2027: still level after e) -> participant's choice, never randomised", () => {
  const W = { criteria: "fifaWwc2027", decisive: 2 };
  const flat = gp([0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]);
  const open = F.groupStandings(GA, GFX, flat, W);
  eq([open.order, open.unresolved, open.ties[0].resolvedBy], [GA, [GA], null], "unresolved, draw order placeholder");
  const chosen = F.groupStandings(GA, GFX, flat, Object.assign({ manualOrder: ["A4", "A2", "A1", "A3"] }, W));
  eq([chosen.order, chosen.unresolved, chosen.ties[0].resolvedBy], [["A4", "A2", "A1", "A3"], [], "choice"], "choice");
  const cyc = gp([1, 0], [1, 0], [0, 1], [0, 1], [0, 1], [1, 0]);   // A1>A2>A3>A1 1-0 each, all beat A4 1-0
  eq(F.groupStandings(GA, GFX, cyc, W).unresolved, [["A1", "A2", "A3"]], "perfect cycle stays the participant's choice");
  const seeds = F.groupSeeds({ A: GA }, GFX, gp([3, 0], [1, 0], [0, 1], [0, 0], [0, 1], [1, 0]), { criteria: "fifaWwc2027" });
  eq(seeds.seeds, { "1A": "A3", "2A": "A1" }, "groupSeeds forwards opts.criteria");
});

test("groupStandings: missing picks are not counted and mark the group incomplete; custom points", () => {
  const st = F.groupStandings(GA, GFX, { "1": g(1, 0) });
  eq([st.complete, st.table[0].team, st.table[0].played], [false, "A1", 1], "incomplete");
  eq(F.groupStandings(GA, GFX, gp([1, 1], [0, 0], [1, 1], [0, 0], [0, 0], [1, 1]), { points: { win: 2, draw: 2 } }).table.map(r => r.pts), [6, 6, 6, 6], "points option");
});

test("groupSeeds: top 2 per complete, resolved group -> seeds; feeds seedsFromGroupPicks-shaped bracket", () => {
  const groups = { A: GA, B: ["B1", "B2", "B3", "B4"] };
  const bfx = GFX.map(m => ({ id: "b" + m.id, group: "B", a: m.a.replace("A", "B"), b: m.b.replace("A", "B") }));
  const picks = Object.assign(gp([2, 0], [1, 0], [1, 0], [0, 1], [0, 2], [0, 1]), Object.fromEntries(bfx.map(m => [m.id, g(1, 1)])));
  const r = F.groupSeeds(groups, GFX.concat(bfx), picks);
  eq([r.seeds, r.incomplete, Object.keys(r.unresolved)], [{ "1A": "A1", "2A": "A3" }, [], ["B"]], "B needs a choice");
  const r2 = F.groupSeeds(groups, GFX.concat(bfx), picks, { manualOrder: { B: ["B4", "B2", "B1", "B3"] } });
  eq(r2.seeds, { "1A": "A1", "2A": "A3", "1B": "B4", "2B": "B2" }, "choice seeds B");
  const seeded = B.resolve(DEF, Object.assign({}, SEEDS, r2.seeds), {}).matches["49"];
  eq([seeded.teamA, seeded.teamB], ["A1", "B2"], "M49 = 1A × 2B from the predicted tables");
  // clear winner, open tie for 2nd: 1A is seeded now, 2A waits for the choice
  const half = F.groupSeeds({ A: GA }, GFX, gp([1, 0], [1, 0], [1, 0], [0, 1], [0, 2], [1, 1]));
  eq([half.seeds, half.unresolved], [{ "1A": "A1" }, { A: [["A2", "A3"]] }], "decided positions only");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
