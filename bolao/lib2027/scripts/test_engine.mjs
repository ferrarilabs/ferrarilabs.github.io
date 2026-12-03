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
 * Also: R2 (no kickoff, no open window), R3 (a kickoff only brings a cutoff forward), the
 * per-window cutoff on save, registration/late entry (mirrors CDB2026 entryRosterFrozen),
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
const base = () => Object.assign(E.emptyState(), { extraClubs: REF.extraClubs });
const SRC = { source: "TESTE — fluxo completo", at: "2026-12-18T12:00:00Z" };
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
// a participant who always copies the real result (the "oracle") and one who never plays prelims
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

test("before any draw: every window waits for the official draw; registration open", () => {
  const s = E.emptyState();
  for (const w of E.windowIds(D, C)) eq(E.windowLifecycle(s, D, C, w, T0).state, L.WAITING_FOR_OFFICIAL_DRAW, w);
  eq(E.registrationState(s, D, C, T0).open, true, "registration");
  eq(E.windowIds(D, C).length, 10, "3 prelim + 6 group rounds + 1 knockout window (bracket mode)");
});

test("R2: a drawn phase WITHOUT kickoff does not open (cutoff pending); a kickoff opens it", () => {
  const spec = D.phases[0].tieIds.map(id => ({ ...tieSpec("fase-1", id), legs: undefined }));
  let s = E.registerDraw(base(), D, "fase-1", { ...SRC, ties: spec });
  eq(E.windowLifecycle(s, D, C, "fase-1", T0).state, L.DRAW_LOCKED_CUTOFF_PENDING, "no kickoff");
  s = E.setKickoff(s, D, "E2", "first", "2027-02-03T23:00:00Z");
  const lc = E.windowLifecycle(s, D, C, "fase-1", T0);
  eq([lc.state, lc.cutoffMs], [L.PICKS_OPEN, ms("2027-02-03T22:00:00Z")], "kickoff - 1h");
});

test("R3: a manual cutoff earlier than kickoff-1h wins; recording a LATER kickoff never reopens", () => {
  let s = E.registerDraw(base(), D, "fase-1", { ...SRC, cutoffAt: "2027-02-01T12:00:00Z",
    ties: D.phases[0].tieIds.map(id => ({ ...tieSpec("fase-1", id), legs: { first: { kickoff: "2027-02-03T23:00:00Z" }, second: { kickoff: "2027-02-10T23:00:00Z" } } })) });
  const before = E.effectiveCutoffMs(s, D, C, "fase-1");
  eq(before, ms("2027-02-01T12:00:00Z"), "manual earlier wins");
  for (const id of ["E1", "E2", "E3"]) for (const leg of ["first", "second"]) s = E.setKickoff(s, D, id, leg, "2027-03-30T23:00:00Z");
  eq(E.effectiveCutoffMs(s, D, C, "fase-1"), before, "later kickoff must not postpone");
  eq(E.windowLifecycle(s, D, C, "fase-1", ms("2027-02-02T00:00:00Z")).state, L.PICKS_CLOSED, "stays closed");
  s = E.setKickoff(s, D, "E1", "first", "2027-01-20T23:00:00Z");
  eq(E.effectiveCutoffMs(s, D, C, "fase-1"), ms("2027-01-20T22:00:00Z"), "an EARLIER kickoff brings it forward");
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
  let s = E.buildExampleState(D, C, T0, "prelim");
  s = E.saveLegResult(s, D, "E1", "first", { goalsA: 2, goalsB: 1 });
  eq(s.phases["fase-1"].ties.E1.advanceSide, null, "not decided after leg 1");
  throws(() => E.saveLegResult(s, D, "E1", "second", { goalsA: 0, goalsB: 1 }), /pênaltis/, "level aggregate without penalties");
  s = E.saveLegResult(s, D, "E1", "second", { goalsA: 0, goalsB: 1, advanceSide: "B" });
  eq([s.phases["fase-1"].ties.E1.advanceSide, E.aggregate(s.phases["fase-1"].ties.E1.legs, "TWO_LEG")], ["B", { a: 2, b: 2 }], "B on penalties, aggregate 2-2");
  s = E.saveLegResult(s, D, "E2", "first", { goalsA: 0, goalsB: 0 });
  s = E.saveLegResult(s, D, "E2", "second", { goalsA: 3, goalsB: 0, advanceSide: "B" });
  eq(s.phases["fase-1"].ties.E2.advanceSide, "A", "a decisive aggregate ignores a stray advanceSide");
});

test("draw validation: unknown club, club twice, wrong count, forward reference are refused", () => {
  const ok = D.phases[0].tieIds.map(id => tieSpec("fase-1", id));
  throws(() => E.registerDraw(E.emptyState(), D, "fase-1", { ...SRC, ties: ok.slice(0, 2) }), /espera 3/, "count");
  throws(() => E.registerDraw(E.emptyState(), D, "fase-1", { ...SRC, ties: [{ ...ok[0], teamA: "Flamengo" }, ok[1], ok[2]] }), /clube desconhecido/, "name instead of id");
  throws(() => E.registerDraw(E.emptyState(), D, "fase-1", { ...SRC, ties: [{ ...ok[0], teamA: "819", teamB: "2029" }, { ...ok[1], teamA: "819", teamB: "2022" }, ok[2]] }), /dois confrontos/, "twice");
  throws(() => E.registerDraw(E.emptyState(), D, "fase-1", { source: "", at: "x", ties: ok }), /proveniência/, "no provenance");
  throws(() => E.registerDraw(E.emptyState(), D, "fase-1", { ...SRC, ties: [{ ...ok[0], teamA: undefined, sideA: "W:C1" }, ok[1], ok[2]] }), /fase anterior/, "forward ref");
});

test("registration closes at the first phase's cutoff and NEVER reopens with later windows (CDB2026 roster freeze)", () => {
  const s = E.buildExampleState(D, C, T0, "knockout");
  const r = E.registrationState(s, D, C, T0);
  eq(r.open, false, "closed while the knockout window is open");
  assert(E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, T0).open, "knockout picks are open at the same time");
  const pre = E.buildExampleState(D, C, T0, "prelim");
  const rp = E.registrationState(pre, D, C, T0);
  eq([rp.open, rp.closesAtMs], [true, E.effectiveCutoffMs(pre, D, C, "fase-1")], "open until fase-1 cutoff");
  eq(E.registrationState(pre, D, C, rp.closesAtMs).open, false, "closed exactly at the cutoff");
  const late = JSON.parse(JSON.stringify(C)); late.registration.lateEntry.allowed = true;
  const g = E.buildExampleState(D, C, T0, "groups");
  eq(E.registrationState(g, D, late, T0).open, true, "proposal (off by default): late entry until grupos-1");
  eq(E.registrationState(g, D, C, T0).open, false, "default: no late entry");
});

test("save merges ONLY open windows; closed-window picks are kept exactly", () => {
  const s = E.buildExampleState(D, C, T0, "groups");
  const old = { ties: { E1: { legs: { first: { goalsA: 1, goalsB: 0 }, second: { goalsA: 1, goalsB: 0 } }, advanceSide: "A" } }, groupMatches: {} };
  const next = { ties: { E1: { legs: { first: { goalsA: 9, goalsB: 9 }, second: { goalsA: 9, goalsB: 9 } }, advanceSide: "B" } },
                 groupMatches: { "A1-1": { goalsHome: 2, goalsAway: 0 } } };
  const r = E.mergePicksForSave(old, next, s, D, C, T0);
  eq(r.picks.ties.E1, old.ties.E1, "closed fase-1 untouched");
  eq(r.picks.groupMatches["A1-1"], { goalsHome: 2, goalsAway: 0 }, "open group round accepted");
  eq(r.ignored, ["E1"], "the attempt is reported");
});

test("validateOpenWindows blocks an incomplete save (every open window must be complete)", () => {
  const s = E.buildExampleState(D, C, T0, "prelim");
  const issues = E.validateOpenWindows({ ties: { E1: { legs: { first: { goalsA: 1, goalsB: 1 }, second: { goalsA: 0, goalsB: 0 } } } } }, s, D, C, T0);
  eq(issues.map(i => i.id + ":" + i.code), ["E1:tieNeedsAdvance", "E2:missing", "E3:missing"], "issues");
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

test("club catalogue: ESPN ids, pt-BR names, no duplicate names, every qualified slot points to a known club", () => {
  const names = Object.values(D.clubs).map(c => c.name);
  eq(new Set(names).size, names.length, "duplicate display names");
  for (const id of Object.keys(D.clubs)) assert(/^\d+$/.test(id), `id ${id} is not an ESPN numeric id`);
  for (const q of D.qualified) {
    if (q.club) assert(D.clubs[q.club], `${q.slot} -> unknown ${q.club}`);
    else assert(q.status === "DESCONHECIDO", `${q.slot} empty but not DESCONHECIDO`);
    for (const c of q.candidates || []) assert(D.clubs[c], `${q.slot} candidate ${c}`);
  }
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

console.log("\nlib2027 — FLUXO COMPLETO (R1): sorteios → palpites → resultados → final única → prêmio\n");

test("full flow, calendar order, production shape", () => {
  let s = E.emptyState();
  s.extraClubs = REF.extraClubs;
  const entries = { oracle: { id: "e-oracle", entryName: "Oráculo", picks: { ties: {}, groupMatches: {} } },
                    lazy: { id: "e-lazy", entryName: "Preguiça", picks: { ties: {}, groupMatches: {} } } };
  // a participant saves picks for whatever is open at `now`
  function save(key, picks, now) {
    const issues = E.validateOpenWindows(picks, s, D, C, now);
    assert(!issues.length, `${key} incomplete: ${JSON.stringify(issues.slice(0, 3))}`);
    entries[key].picks = E.mergePicksForSave(entries[key].picks, picks, s, D, C, now).picks;
  }
  const cut = w => E.windowLifecycle(s, D, C, w, 0).cutoffMs;

  // 1. prelim draw (phases 1+2 in one draw; phase 3 fixed C1×C8 …)
  s = E.registerDraw(s, D, "fase-1", { ...SRC, ties: D.phases[0].tieIds.map(id => tieSpec("fase-1", id)) });
  s = E.registerDraw(s, D, "fase-2", { ...SRC, ties: D.phases[1].tieIds.map(id => tieSpec("fase-2", id)) });
  s = E.registerDraw(s, D, "fase-3", { ...SRC, ties: D.phases[2].tieIds.map(id => tieSpec("fase-3", id)) });
  let now = cut("fase-1") - DAY;
  assert(E.registrationState(s, D, C, now).open, "registration open before phase 1");
  eq(E.openWindows(s, D, C, now), ["fase-1"], "only phase 1 open (phase 2 waits for teams)");
  save("oracle", oraclePicks(s, ["E1", "E2", "E3"]), now);
  save("lazy", oraclePicks(s, ["E1", "E2", "E3"]), now);          // lazy then never comes back for phase 2
  s = playPhase(s, "fase-1");
  now = cut("fase-2") - DAY;
  assert(!E.registrationState(s, D, C, now).open, "registration closed after phase 1 cutoff");
  eq(E.openWindows(s, D, C, now), ["fase-2"], "phase 2 opens once phase 1 decided its teams");
  save("oracle", oraclePicks(s, D.phases[1].tieIds), now);
  s = playPhase(s, "fase-2");
  now = cut("fase-3") - DAY;
  save("oracle", oraclePicks(s, D.phases[2].tieIds), now);
  save("lazy", oraclePicks(s, D.phases[2].tieIds), now);
  s = playPhase(s, "fase-3");

  // 2. group draw: 32 = 28 direct + the 4 phase-3 winners
  const g = REF.groups, matches = [];
  for (let r = 1; r <= 6; r++) for (const m of Object.values(REF.phases["grupos-" + r].matches)) matches.push({ id: m.id, group: m.group, round: m.round, home: m.home, away: m.away, kickoff: m.kickoff });
  const winners = ["T1", "T2", "T3", "T4"].map(id => E.officialQualified(s, D, id)).sort();
  eq(Object.values(g).flat().filter(c => winners.includes(c)).sort(), winners, "phase-3 winners are in the groups");
  s = E.registerGroupDraw(s, D, { ...SRC, groups: g, matches });
  now = cut("grupos-1") - DAY;
  eq(E.openWindows(s, D, C, now), ["grupos-1", "grupos-2", "grupos-3", "grupos-4", "grupos-5", "grupos-6"], "all 6 rounds open");
  save("oracle", oraclePicks(s, matches.map(m => m.id)), now);
  save("lazy", { groupMatches: Object.fromEntries(matches.map(m => [m.id, { goalsHome: 0, goalsAway: 0 }])) }, now);
  for (const m of matches) { const r = REF.phases["grupos-" + m.round].matches[m.id]; s = E.saveGroupResult(s, D, m.id, { goalsHome: r.goalsHome, goalsAway: r.goalsAway }); }

  // 3. R16 draw fixes the path: the whole bracket opens, final is single-match
  s = E.registerKnockoutDraw(s, D, { ...SRC, ties: D.phases[9].tieIds.map(id => tieSpec("oitavas", id)),
    kickoffs: Object.fromEntries(["Q1", "Q2", "Q3", "Q4", "S1", "S2", "F"].map(id => [id, tieSpec(E.phaseOfTie(D, id).id, id).legs])) });
  eq(Object.keys(s.phases.final.ties.F.legs), ["single"], "final created as single");
  assert(s.phases.final.ties.F.legs.single.kickoff, "final has a kickoff (R2)");
  now = cut(E.KNOCKOUT_WINDOW) - DAY;
  eq(E.openWindows(s, D, C, now), [E.KNOCKOUT_WINDOW], "bracket window open");
  const koIds = ["oitavas", "quartas", "semifinal", "final"].flatMap(p => E.phaseDef(D, p).tieIds);
  save("oracle", oraclePicks(REF, koIds), now);
  // lazy picks side A everywhere with 1×0 / 0×0 (complete, consistent)
  const lazyKo = { ties: {} };
  for (const id of koIds) {
    const fmt = E.phaseOfTie(D, id).format;
    lazyKo.ties[id] = { legs: fmt === "SINGLE_MATCH" ? { single: { goalsA: 1, goalsB: 0 } } : { first: { goalsA: 1, goalsB: 0 }, second: { goalsA: 0, goalsB: 0 } }, advanceSide: "A" };
  }
  save("lazy", lazyKo, now);
  for (const pid of ["oitavas", "quartas", "semifinal"]) s = playPhase(s, pid);
  eq(E.finalDecided(s, D), null, "no podium before the final");
  s = playPhase(s, "final");

  // 4. podium + prize
  const fin = E.finalDecided(s, D);
  eq([fin.champion, fin.runnerUp], [E.officialQualified(REF, D, "F"), E.officialTieTeams(REF, D, "F")[REF.phases.final.ties.F.advanceSide === "A" ? "teamB" : "teamA"]], "podium");
  s.entries = [entries.oracle, entries.lazy];
  s.paid = { "e-oracle": true, "e-lazy": true };
  const oracle = E.scoreEntry(entries.oracle, s, D, C);
  eq(oracle.total, 155 * 10 + 30 * 5 + 30 + 20, "oracle = 155 exact × 10 + 30 ties × 5 + champion 30 + runner-up 20");
  const lazy = E.scoreEntry(entries.lazy, s, D, C);
  eq(Object.keys(lazy.detail.matches).filter(k => /^C\d:/.test(k)), [], "lazy skipped phase 2: 0 there, still in the pool");
  eq(Object.keys(lazy.detail.ties).filter(k => /^C\d$/.test(k)), [], "no who-advances points for a phase without picks");
  assert(Object.keys(lazy.detail.matches).filter(k => /^E\d:/.test(k)).length === 6, "lazy's phase-1 picks were scored");
  const st = E.finalStandings(s, D, C);
  eq(st.pot, 10, "2 paid × US$5");
  eq(st.payouts.map(p => [p.id, p.place, p.amount]), [["e-oracle", 1, 7], ["e-lazy", 2, 2]], "70/20 (no 3rd entry)");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
