#!/usr/bin/env node
/**
 * lib2027 — engine invariants + FULL-FLOW test (lesson R1 of docs/bolao/2027_PLAN.md).
 *
 * R1: the CDB2026 final was created with two legs and a null kickoff and nothing scored it. Here
 * the whole competition is replayed in calendar order through the SAME operator functions the
 * admin uses (registerDraw / registerGroupDraw / registerKnockoutDraw / setKickoff /
 * saveLegResult / saveGroupResult), with entries saving picks through mergePicksForSave() at the
 * moment each window is open, until the single-match final decides the podium and the prize
 * table. Then the hand-computable totals are asserted.
 *
 * Pool start (Eduardo, 2026-12-03: "Inscrições na fase de grupos, a gente começa na fase de grupos
 * e não pré libertadores"): no preliminary phase exists or is pickable/scorable; registration opens
 * with group round 1 and closes at its cutoff (kickoff − 1h, earlier manual cutoff wins); no late
 * entry; the knockout bracket opens only after the official R16 draw, for existing entries.
 *
 * Also: R2 (no kickoff, no open window), R3 (a kickoff only brings a cutoff forward), the
 * per-window cutoff on save, registration roster freeze (mirrors CDB2026 entryRosterFrozen),
 * ESPN matching by provider id against a REAL ESPN event, and i18n key parity.
 *
 * Run: node bolao/lib2027/scripts/test_engine.mjs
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

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const throws = (f, re, m) => { try { f(); } catch (e) { if (re.test(e.message)) return; throw new Error(`${m}: wrong error ${e.message}`); } throw new Error(`${m}: did not throw`); };

function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(APP, "js", file), "utf8"), ctx, { filename: file });
  return ctx.window;
}
const C = load("config.js").BOLAO_CONFIG;
const D = load("data.js").BOLAO_DATA;
const I18N = load("i18n.js").BOLAO_I18N;
const L = E.LIFECYCLE;
const HOUR = 36e5, DAY = 864e5;
const T0 = Date.parse("2027-01-10T12:00:00Z");

/* ── a reference competition (shape only; replayed below in calendar order) ── */
const REF = E.buildExampleState(D, C, T0 + 200 * DAY, "done");
const ms = iso => new Date(iso).getTime();
function tieSpec(pid, id) {
  const t = REF.phases[pid].ties[id], spec = { id, legs: {} };
  for (const leg of E.legsFor(E.phaseDef(D, pid).format)) spec.legs[leg] = { kickoff: t.legs[leg].kickoff, home: t.legs[leg].home };
  if (t.teamA) spec.teamA = t.teamA; else spec.sideA = t.sideA;
  if (t.teamB) spec.teamB = t.teamB; else spec.sideB = t.sideB;
  return spec;
}
const SRC = { source: "TESTE — fluxo completo", at: "2027-03-17T12:00:00Z" };
function groupDrawSpec(withKickoff = true) {
  const matches = [];
  for (let r = 1; r <= 6; r++) for (const m of Object.values(REF.phases["grupos-" + r].matches)) {
    matches.push({ id: m.id, group: m.group, round: m.round, home: m.home, away: m.away, kickoff: withKickoff ? m.kickoff : null });
  }
  return { ...SRC, groups: REF.groups, matches };
}
function knockoutDrawSpec(withKickoff = true) {
  const strip = sp => withKickoff ? sp : { ...sp, legs: undefined };
  return { ...SRC, ties: E.phaseDef(D, "oitavas").tieIds.map(id => strip(tieSpec("oitavas", id))),
    kickoffs: withKickoff ? Object.fromEntries(["Q1", "Q2", "Q3", "Q4", "S1", "S2", "F"].map(id => [id, tieSpec(E.phaseOfTie(D, id).id, id).legs])) : {} };
}
const PRELIM_IDS = ["fase-1", "fase-2", "fase-3"];
function playPhase(s, pid) {
  const p = E.phaseDef(D, pid);
  for (const id of p.tieIds) for (const leg of E.legsFor(p.format)) {
    const r = REF.phases[pid].ties[id].legs[leg];
    const res = { goalsA: r.goalsA, goalsB: r.goalsB, status: "FINAL" };
    if (leg === E.legsFor(p.format).at(-1)) res.advanceSide = REF.phases[pid].ties[id].advanceSide;
    s = E.saveLegResult(s, D, id, leg, res);
  }
  return s;
}
// a participant who always copies the real result (the "oracle")
function oraclePicks(s, ids) {
  const picks = { ties: {}, groupMatches: {} };
  for (const id of ids) {
    const pid = E.phaseOfTie(D, id)?.id;
    if (pid) {
      const r = REF.phases[pid].ties[id], off = E.officialTieTeams(REF, D, id);
      const legs = {};
      for (const leg of E.legsFor(E.phaseDef(D, pid).format)) legs[leg] = { goalsA: r.legs[leg].goalsA, goalsB: r.legs[leg].goalsB };
      picks.ties[id] = { legs, advanceSide: r.advanceSide, teamA: off.teamA, teamB: off.teamB };
    } else {
      const g = Object.values(REF.phases).find(ph => ph.matches && ph.matches[id]).matches[id];
      picks.groupMatches[id] = { goalsHome: g.goalsHome, goalsAway: g.goalsAway };
    }
  }
  return picks;
}

console.log("\nlib2027 — motor: ciclo de vida, prazos, inscrição, provedor\n");

test("pool starts at the group stage: NO preliminary phase exists, has a window, a draw or a score", () => {
  eq(D.phases.map(p => p.id), ["grupos-1", "grupos-2", "grupos-3", "grupos-4", "grupos-5", "grupos-6", "oitavas", "quartas", "semifinal", "final"], "phases");
  eq([...new Set(D.phases.map(p => p.stage))], ["groups", "knockout"], "stages");
  eq(D.phases[0].id, C.registration.closesWithPhase, "registration closes with the FIRST pool phase");
  eq(C.registration.opensWithPhase, "grupos-1", "registration opens with group round 1");
  for (const id of PRELIM_IDS) {
    eq(E.phaseDef(D, id), null, `${id} is not a pool phase`);
    assert(!E.windowIds(D, C).includes(id), `${id} has no window`);
    throws(() => E.registerDraw(E.emptyState(), D, id, { ...SRC, ties: [] }), /fase de confrontos desconhecida/, `${id} draw refused`);
  }
  for (const tie of ["E1", "C1", "T1"]) eq(E.phaseOfTie(D, tie), null, `${tie} belongs to no phase`);
  assert(!("prelimThirdStage" in D) && !("prelim" in D.draws), "no preliminary structure in data.js");
  // a stray preliminary pick is never stored on save and never scores
  const s = E.buildExampleState(D, C, T0, "groups");
  const r = E.mergePicksForSave({ ties: {}, groupMatches: {} }, { ties: { E1: { legs: { first: { goalsA: 1, goalsB: 0 }, second: { goalsA: 1, goalsB: 0 } }, advanceSide: "A" } } }, s, D, C, T0);
  eq([r.picks.ties, r.ignored], [{}, ["E1"]], "prelim pick ignored on save");
  const done = E.buildExampleState(D, C, T0, "done");
  const sc = E.scoreEntry({ id: "x", picks: { ties: { E1: { legs: { first: { goalsA: 1, goalsB: 0 }, second: { goalsA: 1, goalsB: 0 } }, advanceSide: "A" } }, groupMatches: {} } }, done, D, C);
  eq([sc.total, Object.keys(sc.detail.matches), Object.keys(sc.detail.ties)], [0, [], []], "prelim pick scores nothing");
  // (berth labels "entryAt.fase-*" stay: they describe where a CLUB enters the tournament, marked "fora do bolão")
  for (const l of Object.keys(I18N)) for (const k of Object.keys(I18N[l])) assert(!/^(phase|drawTarget)\.fase-|stagePrelim|example\.prelim/.test(k), `${l}: leftover prelim key ${k}`);
  for (const l of Object.keys(I18N)) for (const k of ["entryAt.fase-1", "entryAt.fase-2"]) assert(/bolão|polla|pool/.test(I18N[l][k]), `${l}: ${k} must say it is outside the pool`);
});

test("before any draw: every window waits for the official draw; registration NOT open yet", () => {
  const s = E.emptyState();
  for (const w of E.windowIds(D, C)) eq(E.windowLifecycle(s, D, C, w, T0).state, L.WAITING_FOR_OFFICIAL_DRAW, w);
  eq(E.windowIds(D, C).length, 7, "6 group rounds + 1 knockout window (bracket mode)");
  const r = E.registrationState(s, D, C, T0);
  eq([r.open, r.notYetOpen, r.closesAtMs], [false, true, null], "registration waits for the group stage");
});

test("R2: a group draw WITHOUT kickoffs opens nothing (and no registration); with kickoffs, round 1 + registration open", () => {
  let s = E.registerGroupDraw(E.emptyState(), D, groupDrawSpec(false));
  eq(E.windowLifecycle(s, D, C, "grupos-1", T0).state, L.DRAW_LOCKED_CUTOFF_PENDING, "no kickoff");
  eq(E.registrationState(s, D, C, T0).open, false, "registration not open without the official time");
  s = E.registerGroupDraw(E.emptyState(), D, groupDrawSpec(true));
  const lc = E.windowLifecycle(s, D, C, "grupos-1", T0);
  eq([lc.state, lc.cutoffMs], [L.PICKS_OPEN, E.firstKickoffMs(s, D, "grupos-1") - HOUR], "kickoff - 1h");
  const r = E.registrationState(s, D, C, T0);
  eq([r.open, r.notYetOpen, r.closesAtMs], [true, false, lc.cutoffMs], "registration open until the round-1 cutoff");
});

test("R2 (knockout): a drawn bracket WITHOUT kickoff does not open; one R16 kickoff opens it", () => {
  let s = E.buildExampleState(D, C, T0, "knockout");
  s = E.registerKnockoutDraw(s, D, knockoutDrawSpec(false));
  eq(E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0).state, L.DRAW_LOCKED_CUTOFF_PENDING, "no kickoff");
  s = E.setKickoff(s, D, "O2", "first", new Date(T0 + 30 * DAY).toISOString());
  const lc = E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0);
  eq([lc.state, lc.cutoffMs], [L.PICKS_OPEN, T0 + 30 * DAY - HOUR], "kickoff - 1h");
});

test("R3: a manual cutoff earlier than kickoff-1h wins (registration closes with it); a LATER kickoff never reopens", () => {
  let s = E.buildExampleState(D, C, T0, "groups");
  const derived = E.effectiveCutoffMs(s, D, C, "grupos-1");
  const manual = derived - 2 * DAY;
  s.phases["grupos-1"].cutoffAt = new Date(manual).toISOString();
  eq(E.effectiveCutoffMs(s, D, C, "grupos-1"), manual, "manual earlier wins");
  eq(E.registrationState(s, D, C, T0).closesAtMs, manual, "registration closes at the earlier manual cutoff");
  eq(E.registrationState(s, D, C, manual).open, false, "closed at the manual cutoff");
  for (const m of Object.values(s.phases["grupos-1"].matches)) m.kickoff = new Date(derived + 20 * DAY).toISOString();
  eq(E.effectiveCutoffMs(s, D, C, "grupos-1"), manual, "later kickoff must not postpone");
  eq(E.windowLifecycle(s, D, C, "grupos-1", manual + HOUR).state, L.PICKS_CLOSED, "stays closed");
  const cfgManual = JSON.parse(JSON.stringify(C)); cfgManual.registration.closesAt = new Date(manual - DAY).toISOString();
  eq(E.registrationState(s, D, cfgManual, T0).closesAtMs, manual - DAY, "config closesAt earlier wins too");
  // knockout: the bracket locks at the R16 cutoff, a later kickoff never postpones it
  let k = E.buildExampleState(D, C, T0, "knockout");
  const before = E.effectiveCutoffMs(k, D, C, "oitavas");
  k.phases.oitavas.cutoffAt = new Date(before - DAY).toISOString();
  for (const id of E.phaseDef(D, "oitavas").tieIds) k = E.setKickoff(k, D, id, "first", new Date(before + 40 * DAY).toISOString());
  eq(E.windowLifecycle(k, D, C, E.KNOCKOUT_WINDOW, 0).cutoffMs, before - DAY, "later R16 kickoff must not postpone");
  k = E.setKickoff(k, D, "O1", "first", new Date(before - 3 * DAY).toISOString());
  eq(E.effectiveCutoffMs(k, D, C, "oitavas"), before - 3 * DAY - HOUR, "an EARLIER kickoff brings it forward");
});

test("R1: SINGLE_MATCH tie is created with ONLY legs.single; first/second are refused everywhere", () => {
  const t = E.createTie("SINGLE_MATCH", { sideA: "W:S1", sideB: "W:S2" });
  eq(Object.keys(t.legs), ["single"], "legs");
  throws(() => E.createTie("SINGLE_MATCH", { legs: { first: { kickoff: "2027-11-27T20:00:00Z" } } }), /perna 'first' não existe/, "create with first");
  throws(() => E.createTie("TWO_LEG", { legs: { single: {} } }), /perna 'single' não existe/, "two-leg with single");
  let s = E.buildExampleState(D, C, T0, "knockout");
  eq(Object.keys(s.phases.final.ties.F.legs), ["single"], "knockout draw creates the final as single");
  throws(() => E.saveLegResult(s, D, "F", "first", { goalsA: 1, goalsB: 0 }), /perna 'first' não existe/, "save first on final");
  throws(() => E.setKickoff(s, D, "F", "second", "2027-11-27T20:00:00Z"), /perna 'second' não existe/, "kickoff second on final");
  throws(() => E.saveLegResult(s, D, "O1", "single", { goalsA: 1, goalsB: 0 }), /perna 'single' não existe/, "single on two-leg");
});

test("two-leg aggregate decides; a level aggregate needs the penalty winner (never added to the score)", () => {
  let s = E.buildExampleState(D, C, T0, "knockout");
  s = E.saveLegResult(s, D, "O1", "first", { goalsA: 2, goalsB: 1 });
  eq(s.phases.oitavas.ties.O1.advanceSide, null, "not decided after leg 1");
  throws(() => E.saveLegResult(s, D, "O1", "second", { goalsA: 0, goalsB: 1 }), /pênaltis/, "level aggregate without penalties");
  s = E.saveLegResult(s, D, "O1", "second", { goalsA: 0, goalsB: 1, advanceSide: "B" });
  eq([s.phases.oitavas.ties.O1.advanceSide, E.aggregate(s.phases.oitavas.ties.O1.legs, "TWO_LEG")], ["B", { a: 2, b: 2 }], "B on penalties, aggregate 2-2");
  s = E.saveLegResult(s, D, "O2", "first", { goalsA: 0, goalsB: 0 });
  s = E.saveLegResult(s, D, "O2", "second", { goalsA: 3, goalsB: 0, advanceSide: "B" });
  eq(s.phases.oitavas.ties.O2.advanceSide, "A", "a decisive aggregate ignores a stray advanceSide");
});

test("draw validation: unknown club, club twice, wrong count, forward reference, bad group are refused", () => {
  const ok = E.phaseDef(D, "oitavas").tieIds.map(id => tieSpec("oitavas", id));
  throws(() => E.registerDraw(E.emptyState(), D, "oitavas", { ...SRC, ties: ok.slice(0, 7) }), /espera 8/, "count");
  throws(() => E.registerDraw(E.emptyState(), D, "oitavas", { ...SRC, ties: [{ ...ok[0], teamA: "Flamengo" }, ...ok.slice(1)] }), /clube desconhecido/, "name instead of id");
  throws(() => E.registerDraw(E.emptyState(), D, "oitavas", { ...SRC, ties: [{ ...ok[0], teamA: ok[1].teamA }, ...ok.slice(1)] }), /dois confrontos/, "twice");
  throws(() => E.registerDraw(E.emptyState(), D, "oitavas", { source: "", at: "x", ties: ok }), /proveniência/, "no provenance");
  throws(() => E.registerDraw(E.emptyState(), D, "oitavas", { ...SRC, ties: [{ ...ok[0], teamA: undefined, sideA: "W:Q1" }, ...ok.slice(1)] }), /fase anterior/, "forward ref");
  const g = groupDrawSpec(true);
  throws(() => E.registerGroupDraw(E.emptyState(), D, { ...g, groups: { ...g.groups, A: g.groups.A.slice(0, 3) } }), /4 clubes/, "group of 3");
  throws(() => E.registerGroupDraw(E.emptyState(), D, { ...g, matches: g.matches.slice(1) }), /16 jogos/, "missing match");
});

test("registration: opens with group round 1, closes at its cutoff, NO late entry, NEVER reopens (CDB2026 roster freeze)", () => {
  const g = E.buildExampleState(D, C, T0, "groups");
  const rg = E.registrationState(g, D, C, T0);
  const cut = E.effectiveCutoffMs(g, D, C, "grupos-1");
  eq([rg.open, rg.closesAtMs, rg.late], [true, cut, false], "open until the grupos-1 cutoff");
  eq(cut, E.firstKickoffMs(g, D, "grupos-1") - C.picks.cutoffOffsetMs, "cutoff = 1st group-round kickoff - 1h");
  eq(E.registrationState(g, D, C, cut - 1).open, true, "open 1 ms before");
  eq(E.registrationState(g, D, C, cut).open, false, "closed exactly at the cutoff");
  // rounds 2..6 are still open after the cutoff, but registration is not
  assert(E.windowLifecycle(g, D, C, "grupos-2", cut).open, "round 2 still open");
  eq(E.registrationState(g, D, C, cut + HOUR).open, false, "later group rounds never reopen registration");
  eq(E.registrationState(g, D, C, cut + HOUR).notYetOpen, false, "closed, not 'not yet open'");
  // knockout window open, registration stays closed
  const k = E.buildExampleState(D, C, T0, "knockout");
  assert(E.windowLifecycle(k, D, C, E.KNOCKOUT_WINDOW, T0).open, "knockout picks open");
  eq(E.registrationState(k, D, C, T0).open, false, "registration closed while the knockout window is open");
  // no late entry: config off, and even the old proposal shape points at the same group cutoff
  eq(C.registration.lateEntry.allowed, false, "lateEntry off");
  const late = JSON.parse(JSON.stringify(C)); late.registration.lateEntry = { allowed: true };
  eq(E.registrationState(g, D, late, cut + HOUR).open, false, "a late-entry flag without a later phase still closes at grupos-1");
  // operator closing registration early (s.registrationClosedAt) wins
  const early = { ...g, registrationClosedAt: new Date(T0 + HOUR).toISOString() };
  eq(E.registrationState(early, D, C, T0 + 2 * HOUR).open, false, "manual early close");
});

test("knockout opens ONLY after the official R16 draw, and only for entries that already exist", () => {
  // groups played, no R16 draw yet: the bracket waits; registration is closed
  let s = E.buildExampleState(D, C, T0, "knockout");
  const ko = Object.fromEntries(Object.entries(s.phases).filter(([k]) => ["oitavas", "quartas", "semifinal", "final"].includes(k)));
  for (const k of Object.keys(ko)) delete s.phases[k];
  eq(E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0).state, L.WAITING_FOR_OFFICIAL_DRAW, "no R16 draw, no bracket");
  eq(E.openWindows(s, D, C, T0), [], "nothing open between the group stage and the R16 draw");
  // at registration time (groups open) the bracket is never pickable
  const g = E.buildExampleState(D, C, T0, "groups");
  eq(E.openWindows(g, D, C, T0), ["grupos-1", "grupos-2", "grupos-3", "grupos-4", "grupos-5", "grupos-6"], "only group rounds open at registration");
  const koPick = { ties: { O1: { legs: { first: { goalsA: 1, goalsB: 0 }, second: { goalsA: 1, goalsB: 0 } }, advanceSide: "A" } }, groupMatches: {} };
  eq(E.mergePicksForSave({ ties: {}, groupMatches: {} }, koPick, g, D, C, T0).ignored, ["O1"], "a bracket pick at registration is not stored");
  // after the official draw the whole bracket opens at once, for existing entries only
  s.phases = Object.assign(s.phases, ko);
  const lc = E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0);
  eq([lc.state, lc.phases], [L.PICKS_OPEN, ["oitavas", "quartas", "semifinal", "final"]], "R16 -> final open together");
  eq(lc.cutoffMs, E.effectiveCutoffMs(s, D, C, "oitavas"), "locks at the R16 cutoff");
  eq(E.registrationState(s, D, C, T0).open, false, "opening the bracket never reopens registration");
  const merged = E.mergePicksForSave({ ties: {}, groupMatches: { "A1-1": { goalsHome: 1, goalsAway: 0 } } }, koPick, s, D, C, T0);
  eq([merged.picks.ties.O1, merged.picks.groupMatches["A1-1"]], [koPick.ties.O1, { goalsHome: 1, goalsAway: 0 }], "existing entry saves the bracket; closed group pick kept");
});

test("save merges ONLY open windows; closed-window picks are kept exactly", () => {
  const s = E.buildExampleState(D, C, T0, "knockout");
  const old = { ties: {}, groupMatches: { "A1-1": { goalsHome: 1, goalsAway: 0 } } };
  const next = { ties: { O1: { legs: { first: { goalsA: 2, goalsB: 0 }, second: { goalsA: 0, goalsB: 0 } }, advanceSide: "A" } },
                 groupMatches: { "A1-1": { goalsHome: 9, goalsAway: 9 } } };
  const r = E.mergePicksForSave(old, next, s, D, C, T0);
  eq(r.picks.groupMatches["A1-1"], old.groupMatches["A1-1"], "closed group round untouched");
  eq(r.picks.ties.O1, next.ties.O1, "open bracket accepted");
  eq(r.ignored, ["A1-1"], "the attempt is reported");
});

test("validateOpenWindows blocks an incomplete save (every open window must be complete)", () => {
  const s = E.buildExampleState(D, C, T0, "groups");
  const all = Object.values(s.phases).flatMap(ph => Object.keys(ph.matches || {}));
  eq(all.length, 96, "96 group matches");
  const picks = { groupMatches: Object.fromEntries(all.slice(1).map(id => [id, { goalsHome: 1, goalsAway: 1 }])) };
  eq(E.validateOpenWindows(picks, s, D, C, T0).map(i => i.id + ":" + i.code), [all[0] + ":missing"], "one missing");
  picks.groupMatches[all[0]] = { goalsHome: 2, goalsAway: null };
  eq(E.validateOpenWindows(picks, s, D, C, T0).map(i => i.code), ["missingScore"], "half a score");
  eq(E.validateTiePick({ legs: { first: { goalsA: 2, goalsB: 0 }, second: { goalsA: 0, goalsB: 0 } }, advanceSide: "B" }, "TWO_LEG"), "inconsistentAdvance", "contradiction");
});

test("six group rounds open together after the group draw, each with its own cutoff", () => {
  const s = E.buildExampleState(D, C, T0, "groups");
  const cuts = [1, 2, 3, 4, 5, 6].map(i => E.windowLifecycle(s, D, C, "grupos-" + i, T0));
  assert(cuts.every(c => c.open), "all open");
  assert(cuts.every((c, i) => i === 0 || c.cutoffMs > cuts[i - 1].cutoffMs), "increasing cutoffs");
  eq(E.windowLifecycle(s, D, C, "grupos-1", cuts[0].cutoffMs).state, L.PICKS_CLOSED, "round 1 closes alone");
  eq(E.windowLifecycle(s, D, C, "grupos-2", cuts[0].cutoffMs).state, L.PICKS_OPEN, "round 2 still open");
});

test("bracket mode: the 4 knockout phases are ONE window, locked at the R16 cutoff", () => {
  const s = E.buildExampleState(D, C, T0, "knockout");
  for (const pid of ["oitavas", "quartas", "semifinal", "final"]) eq(E.windowOf(D, C, pid), E.KNOCKOUT_WINDOW, pid);
  const lc = E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0);
  eq(lc.cutoffMs, E.effectiveCutoffMs(s, D, C, "oitavas"), "R16 cutoff");
  const ties = JSON.parse(JSON.stringify(C)); ties.knockout.drawFixesPath = false;
  eq(E.windowOf(D, ties, "quartas"), "quartas", "ties mode: own window");
  eq(E.windowLifecycle(s, D, ties, "quartas", T0).state, L.WAITING_FOR_TEAMS, "ties mode: QF waits for R16 results");
});

test("ESPN: REAL event matched by provider id, never by position (neutral final: ESPN says Palmeiras 'home')", () => {
  const ev = JSON.parse(readFileSync(join(AQUI, "fixtures", "espn_libertadores_final_2026.json"), "utf8"));
  eq(E.espnEventToLeg(ev, "8", "2029"), { goalsA: 0, goalsB: 1, status: "FINAL", home: "B", penaltiesA: null, penaltiesB: null }, "Estudiantes as A");
  eq(E.espnEventToLeg(ev, "2029", "8").goalsA, 1, "Palmeiras as A");
  eq(E.espnEventToLeg(ev, "2029", "2684"), null, "a different club id never matches");
  const renamed = JSON.parse(JSON.stringify(ev));
  renamed.competitions[0].competitors[1].team.displayName = "Palmeiras";
  eq(E.espnEventToLeg(renamed, "8", "2029").goalsA, 0, "display names are irrelevant");
  eq(E.espnEventToGroupMatch(ev, { home: "8", away: "2029" }), { goalsHome: 0, goalsAway: 1, status: "FINAL" }, "group shape");
  assert(D.provider.espnLeague === "conmebol.libertadores", "slug");
});

test("ESPN: only the 90-minute score counts (owner decision 2026-12-18) — extra time never leaks into the score", () => {
  const base = JSON.parse(readFileSync(join(AQUI, "fixtures", "espn_libertadores_final_2026.json"), "utf8"));
  const mk = (typeName, period, aScore, bScore, aLines, bLines, shoot) => {
    const ev = JSON.parse(JSON.stringify(base));
    ev.status = ev.competitions[0].status = { type: { name: typeName, state: period === 3 ? "in" : "post", completed: period !== 3 }, period };
    const [c0, c1] = ev.competitions[0].competitors; // c0 = id 2029, c1 = id 8
    c0.score = String(aScore); c1.score = String(bScore);
    if (aLines) c0.linescores = aLines.map(v => ({ value: v }));
    if (bLines) c1.linescores = bLines.map(v => ({ value: v }));
    if (shoot) { c0.shootoutScore = shoot[0]; c1.shootoutScore = shoot[1]; }
    return ev;
  };
  // 1×1 nos 90, 2×1 na prorrogação: o `score` da ESPN diz 2×1 — o bolão usa 1×1.
  const aet = mk("STATUS_FINAL_AET", 4, 2, 1, [1, 0, 1, 0], [0, 1, 0, 0]);
  eq(E.espnEventToLeg(aet, "2029", "8"), { goalsA: 1, goalsB: 1, status: "FINAL", home: "A", penaltiesA: null, penaltiesB: null, past90: true }, "AET -> 90-min score");
  // pênaltis depois de 0×0 na prorrogação: o placar continua o dos 90.
  const pen = mk("STATUS_FINAL_PEN", 5, 1, 1, [0, 1, 0, 0], [1, 0, 0, 0], [4, 3]);
  const lp = E.espnEventToLeg(pen, "2029", "8");
  eq([lp.goalsA, lp.goalsB, lp.penaltiesA, lp.penaltiesB, lp.past90], [1, 1, 4, 3, true], "PEN -> 90-min score + shootout");
  // foi à prorrogação e a ESPN não mandou o detalhe por tempo: placar null (fail closed), nunca o de 120.
  const blind = mk("STATUS_FINAL_AET", 4, 2, 1, null, null);
  eq([E.espnEventToLeg(blind, "2029", "8").goalsA, E.espnEventToLeg(blind, "2029", "8").goalsB], [null, null], "AET without linescores -> null");
  // ao vivo na prorrogação (período 3): só os dois primeiros tempos.
  const live = mk("STATUS_FIRST_HALF_EXTRA_TIME", 3, 2, 2, [1, 1, 0], [0, 2, 0]);
  eq([E.espnEventToLeg(live, "2029", "8").goalsA, E.espnEventToLeg(live, "2029", "8").goalsB], [2, 2], "live ET -> 90-min score");
  // jogo decidido nos 90: inalterado (sem a marca past90).
  eq(E.espnEventToLeg(base, "8", "2029"), { goalsA: 0, goalsB: 1, status: "FINAL", home: "B", penaltiesA: null, penaltiesB: null }, "regular time unchanged");
});

test("club catalogue: ESPN ids, pt-BR names, no duplicate names, every qualified slot points to a known club", () => {
  const names = Object.values(D.clubs).map(c => c.name);
  eq(new Set(names).size, names.length, "duplicate display names");
  for (const id of Object.keys(D.clubs)) assert(/^\d+$/.test(id), `id ${id} is not an ESPN numeric id`);
  for (const q of D.qualified) {
    if (q.club) assert(D.clubs[q.club], `${q.slot} -> unknown ${q.club}`);
    else assert(q.status === "DESCONHECIDO", `${q.slot} empty but not DESCONHECIDO`);
    for (const c of q.candidates || []) assert(D.clubs[c], `${q.slot} candidate ${c}`);
  }
  // `entry` is a TOURNAMENT fact (where the club enters the Libertadores), not a pool phase
  eq(D.qualified.length, 47, "47 berths");
  eq(D.qualified.filter(q => q.entry === "grupos").length, 28, "28 direct");
  eq(D.qualified.filter(q => q.entry === "fase-2").length, 13, "13 phase 2");
  eq(D.qualified.filter(q => q.entry === "fase-1").length, 6, "6 phase 1");
});

test("i18n: pt-BR, es, en-US have exactly the same keys", () => {
  const k = l => Object.keys(I18N[l]).sort().join("|");
  eq(Object.keys(I18N).sort(), ["en-US", "es", "pt-BR"], "languages");
  assert(k("pt-BR") === k("es") && k("pt-BR") === k("en-US"), "key sets differ: " +
    ["es", "en-US"].map(l => l + " missing " + Object.keys(I18N["pt-BR"]).filter(x => !(x in I18N[l])).join(",") + " extra " + Object.keys(I18N[l]).filter(x => !(x in I18N["pt-BR"])).join(",")).join(" / "));
});

test("i18n: the rules say the pool starts at the group stage and registration closes before group round 1", () => {
  const want = { "pt-BR": [/fase de grupos/i, /rodada 1/i, /pré-Libertadores/i], es: [/fase de grupos/i, /fecha 1/i, /Libertadores/i], "en-US": [/group stage/i, /matchday 1/i, /qualifying/i] };
  for (const [l, res] of Object.entries(want)) {
    const txt = [I18N[l].heroText, I18N[l].rulesFormat, I18N[l].rulesRegistration, I18N[l].rulesStart].join(" ");
    for (const re of res) assert(re.test(txt), `${l}: rules text lacks ${re}`);
  }
});

console.log("\nlib2027 — FLUXO COMPLETO (R1): sorteio dos grupos → inscrição → palpites → resultados → final única → prêmio\n");

test("full flow, calendar order, production shape", () => {
  let s = E.emptyState();
  const entries = {};
  // a participant saves picks for whatever is open at `now`; a NEW entry needs registration open
  function register(key, name, now) {
    assert(E.registrationState(s, D, C, now).open, `${key}: registration must be open`);
    entries[key] = { id: "e-" + key, entryName: name, picks: { ties: {}, groupMatches: {} } };
  }
  function save(key, picks, now) {
    const issues = E.validateOpenWindows(picks, s, D, C, now);
    assert(!issues.length, `${key} incomplete: ${JSON.stringify(issues.slice(0, 3))}`);
    entries[key].picks = E.mergePicksForSave(entries[key].picks, picks, s, D, C, now).picks;
  }
  const cut = w => E.windowLifecycle(s, D, C, w, 0).cutoffMs;

  // 0. before the group draw: nothing open, nobody can register
  let now = Date.parse("2027-03-01T12:00:00Z");
  eq([E.openWindows(s, D, C, now), E.registrationState(s, D, C, now).open], [[], false], "nothing before the group draw");

  // 1. group draw (32 clubs, 96 matches with official kickoffs): registration + all 6 rounds open
  const gd = groupDrawSpec(true);
  s = E.registerGroupDraw(s, D, gd);
  now = cut("grupos-1") - DAY;
  eq(E.openWindows(s, D, C, now), ["grupos-1", "grupos-2", "grupos-3", "grupos-4", "grupos-5", "grupos-6"], "all 6 rounds open");
  register("oracle", "Oráculo", now);
  register("lazy", "Preguiça", now);
  save("oracle", oraclePicks(s, gd.matches.map(m => m.id)), now);
  save("lazy", { groupMatches: Object.fromEntries(gd.matches.map(m => [m.id, { goalsHome: 0, goalsAway: 0 }])) }, now);
  now = cut("grupos-1");
  assert(!E.registrationState(s, D, C, now).open, "registration closed at the group-round-1 cutoff");
  for (const m of gd.matches) { const r = REF.phases["grupos-" + m.round].matches[m.id]; s = E.saveGroupResult(s, D, m.id, { goalsHome: r.goalsHome, goalsAway: r.goalsAway }); }

  // 2. R16 draw fixes the path: the whole bracket opens for EXISTING entries; final is single-match
  s = E.registerKnockoutDraw(s, D, knockoutDrawSpec(true));
  eq(Object.keys(s.phases.final.ties.F.legs), ["single"], "final created as single");
  assert(s.phases.final.ties.F.legs.single.kickoff, "final has a kickoff (R2)");
  now = cut(E.KNOCKOUT_WINDOW) - DAY;
  eq(E.openWindows(s, D, C, now), [E.KNOCKOUT_WINDOW], "bracket window open");
  assert(!E.registrationState(s, D, C, now).open, "the bracket opening does NOT reopen registration");
  const koIds = ["oitavas", "quartas", "semifinal", "final"].flatMap(p => E.phaseDef(D, p).tieIds);
  save("oracle", oraclePicks(REF, koIds), now);
  // lazy never comes back for the bracket: 0 there, still in the pool
  for (const pid of ["oitavas", "quartas", "semifinal"]) s = playPhase(s, pid);
  eq(E.finalDecided(s, D), null, "no podium before the final");
  s = playPhase(s, "final");

  // 3. podium + prize
  const fin = E.finalDecided(s, D);
  eq([fin.champion, fin.runnerUp], [E.officialQualified(REF, D, "F"), E.officialTieTeams(REF, D, "F")[REF.phases.final.ties.F.advanceSide === "A" ? "teamB" : "teamA"]], "podium");
  s.entries = [entries.oracle, entries.lazy];
  s.paid = { "e-oracle": true, "e-lazy": true };
  const oracle = E.scoreEntry(entries.oracle, s, D, C);
  eq(oracle.total, 125 * 10 + 15 * 5 + 30 + 20, "oracle = (96 group + 29 knockout legs) exact × 10 + 15 ties × 5 + champion 30 + runner-up 20");
  const lazy = E.scoreEntry(entries.lazy, s, D, C);
  eq([Object.keys(lazy.detail.ties).length, Object.keys(lazy.detail.matches).filter(k => /^[OQSF]\d?:/.test(k)).length], [0, 0], "lazy skipped the bracket: 0 there");
  eq(Object.keys(lazy.detail.matches).length, 96, "lazy's group picks were scored");
  const st = E.finalStandings(s, D, C);
  eq(st.pot, 10, "2 paid × US$5");
  eq(st.payouts.map(p => [p.id, p.place]), [["e-oracle", 1], ["e-lazy", 2]], "lazy still in the pool");
  eq(st.payouts.map(p => p.amount), [7, 2], "70/20 (no 3rd entry)");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
