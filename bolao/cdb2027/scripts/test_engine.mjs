#!/usr/bin/env node
/**
 * cdb2027 — unidades do motor: cadastro de sorteio, ciclo de vida/prazo por fase, inscrição
 * tardia e congelamento do roster, palpites (validação/normalização/preservação de fases
 * fechadas), chave editável por bloco (abre de uma vez; vencedor real/próprio vira semente) e a
 * regra "advantage" (opção de dado caso o REC 2027 a traga).
 *
 * Run: node bolao/cdb2027/scripts/test_engine.mjs
 */
import { E, CONFIG, DATA } from "./scenario.mjs";

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const throwsCode = (f, code) => { try { f(); } catch (e) { if (e.code === code) return; throw new Error(`expected ${code}, got ${e.code || e.message}`); } throw new Error(`expected ${code}, nothing thrown`); };
const T = (iso) => new Date(iso).getTime();
const single = (h, a, extra = {}) => ({ legs: { single: { goalsHome: h, goalsAway: a } }, ...extra });
const who = (n) => ({ id: "u" + n, entryName: "U" + n });

function inicial() {
  let s = E.registerDraw(E.emptyState(), DATA, "fase-1", [
    { id: "f1-1", sideA: "A1", sideB: "A2", kickoffs: { single: "2027-01-06T22:00:00Z" } },
    { id: "f1-2", sideA: "B1", sideB: "B2", kickoffs: { single: "2027-01-06T23:00:00Z" } },
  ], { at: "2026-12-15T00:00:00Z" });
  s = E.registerDraw(s, DATA, "fase-2", [
    { id: "f2-1", sideA: { winnerOf: "f1-1" }, sideB: { winnerOf: "f1-2" }, kickoffs: { single: "2027-01-27T22:00:00Z" } },
  ], { at: "2026-12-15T00:00:00Z" });
  return s;
}

console.log("\ncdb2027 — motor (unidades)\n");

test("estrutura: 9 fases, formas e blocos vêm de data.js", () => {
  eq(DATA.phases.map(p => E.shapeForPhase(DATA, p.id)), ["single", "single", "single", "single", "two_leg", "two_leg", "two_leg", "two_leg", "single"], "shapes");
  eq(E.phasesOfBlock(DATA, "caminho-final"), ["quartas", "semifinal", "final"], "fixed path block");
});

test("registerDraw recusa: ref desconhecida, ref de outro bloco, vencedor consumido duas vezes, clube repetido, id ruim", () => {
  const s = inicial();
  throwsCode(() => E.registerDraw(s, DATA, "fase-3", [{ id: "x", sideA: { winnerOf: "nope" }, sideB: "C" }]), "REF_UNKNOWN");
  throwsCode(() => E.registerDraw(s, DATA, "fase-5", [{ id: "x", sideA: { winnerOf: "f2-1" }, sideB: "C" }]), "REF_NOT_EARLIER_SAME_BLOCK");
  throwsCode(() => E.registerDraw(s, DATA, "fase-3", [{ id: "x", sideA: { winnerOf: "f1-1" }, sideB: "C" }]), "REF_CONSUMED_TWICE");
  throwsCode(() => E.registerDraw(s, DATA, "fase-3", [{ id: "x", sideA: "C", sideB: "C" }]), "CLUB_TWICE");
  throwsCode(() => E.registerDraw(s, DATA, "fase-3", [{ id: "x y", sideA: "C", sideB: "D" }]), "BAD_TIE_ID");
  throwsCode(() => E.registerDraw(s, DATA, "fase-1", [{ id: "z", sideA: "C", sideB: "D" }]), "PHASE_ALREADY_DRAWN");
});

test("ciclo de vida: sem sorteio = aguardando; sorteio sem prazo = fechado; aberto até kickoff−1h; manual mais cedo prevalece", () => {
  let s = E.emptyState();
  eq(E.phaseLifecycle(s, DATA, CONFIG, "fase-5", T("2027-02-01T00:00:00Z")).state, "WAITING_FOR_OFFICIAL_DRAW", "no draw");
  s = E.registerDraw(s, DATA, "fase-5", [{ id: "f5-1", sideA: "X", sideB: "Y" }]);
  eq(E.phaseLifecycle(s, DATA, CONFIG, "fase-5", T("2027-02-01T00:00:00Z")).state, "DRAW_LOCKED_CUTOFF_PENDING", "no kickoff");
  s = E.saveLeg(s, "f5-1", "first", { kickoff: "2027-02-24T22:00:00Z" });
  eq(E.phaseLifecycle(s, DATA, CONFIG, "fase-5", T("2027-02-24T20:59:00Z")).state, "PICKS_OPEN", "open 1h01 before");
  eq(E.phaseLifecycle(s, DATA, CONFIG, "fase-5", T("2027-02-24T21:00:00Z")).state, "PICKS_CLOSED", "closed at kickoff−1h");
  s = E.setPhaseCutoff(s, "fase-5", "2027-02-20T00:00:00Z");
  eq(new Date(E.effectiveCutoffMs(s, CONFIG, "fase-5")).toISOString(), "2027-02-20T00:00:00.000Z", "earlier manual wins");
});

test("bloco fixo abre de uma vez: 1ª e 2ª fase abertas juntas, cada uma com o seu prazo", () => {
  const s = inicial();
  eq(E.openPhases(s, DATA, CONFIG, T("2026-12-20T00:00:00Z")), ["fase-1", "fase-2"], "both open");
  eq(E.openPhases(s, DATA, CONFIG, T("2027-01-10T00:00:00Z")), ["fase-2"], "fase-1 closed, fase-2 still open");
});

test("chave editável: refs vivas entre fases abertas; depois do resultado, vencedor REAL vira semente", () => {
  let s = inicial();
  const b0 = E.editableBracket(s, DATA, CONFIG, "inicial", {}, T("2026-12-20T00:00:00Z"));
  eq(b0.def.rounds.map(r => [r.id, r.matches]), [["fase-1", ["f1-1", "f1-2"]], ["fase-2", ["f2-1"]]], "rounds");
  eq([b0.def.matches["f2-1"].slotA.kind, b0.def.matches["f2-1"].slotA.match], ["winner", "f1-1"], "live ref");
  s = E.saveLeg(s, "f1-1", "single", { goalsHome: 0, goalsAway: 1, status: "FINAL" });
  s = E.lockTie(s, DATA, "f1-1", "B");
  const b1 = E.editableBracket(s, DATA, CONFIG, "inicial", { "f1-2": { advanceSide: "A", teamA: "B1", teamB: "B2", legs: { single: { goalsHome: 1, goalsAway: 0 } } } }, T("2027-01-10T00:00:00Z"));
  eq(b1.def.rounds.map(r => r.id), ["fase-2"], "only the open phase");
  eq([b1.seeds["f2-1:A"], b1.seeds["f2-1:B"]], ["A2", "B1"], "real winner + entry's own pick of a closed undecided tie");
  eq(E.editableBracket(s, DATA, CONFIG, "fase-5", {}, T("2027-01-10T00:00:00Z")), null, "nothing open in fase-5");
});

test("palpite: placar decisivo decide quem avança; empate exige pênaltis; placar fora de 0–20 recusado", () => {
  const s = inicial(), tie = s.ties["f1-1"];
  eq(E.normalizePick(tie, DATA, single(2, 1, { advanceSide: "B" })).advanceSide, "A", "score wins");
  eq(E.validateTiePick(tie, DATA, single(1, 1)), "tieNeedsAdvance", "draw needs penalties pick");
  eq(E.validateTiePick(tie, DATA, single(1, 1, { advanceSide: "B" })), null, "draw + side ok");
  eq(E.validateTiePick(tie, DATA, single(21, 0)), "invalidScore", "21 goals");
  eq(E.validateTiePick(tie, DATA, { legs: {} }), "missingScore", "missing");
  const two = { shape: "two_leg", phaseId: "fase-5" };
  eq(E.pickAggregate("two_leg", { legs: { first: { goalsHome: 2, goalsAway: 0 }, second: { goalsHome: 3, goalsAway: 1 } } }), { A: 3, B: 3 }, "aggregate flips home in the 2nd leg");
  eq(E.validateTiePick(two, DATA, { legs: { first: { goalsHome: 2, goalsAway: 0 }, second: { goalsHome: 3, goalsAway: 1 } } }), "tieNeedsAdvance", "aggregate draw, no away goals");
});

test("inscrição tardia: entra enquanto houver fase aberta; só palpita fases abertas; fechadas valem 0", () => {
  let s = inicial();
  s = E.registerDraw(s, DATA, "fase-5", [{ id: "f5-1", sideA: "X", sideB: "Y", kickoffs: { first: "2027-02-24T22:00:00Z", second: "2027-03-03T22:00:00Z" } }]);
  const now = T("2027-02-01T00:00:00Z");
  eq(E.entryCreationStatus(s, DATA, CONFIG, now), { allowed: true, reason: null }, "late entry allowed");
  throwsCode(() => E.savePicks(s, DATA, CONFIG, who(1), { "f1-1": single(1, 0, { teamA: "A1", teamB: "A2" }) }, now), "PHASE_NOT_OPEN");
  const s2 = E.savePicks(s, DATA, CONFIG, who(1), { "f5-1": { legs: { first: { goalsHome: 1, goalsAway: 0 }, second: { goalsHome: 0, goalsAway: 0 } }, teamA: "X", teamB: "Y" } }, now);
  eq(s2.entries[0].joinedOpenPhases, ["fase-5"], "joined during fase-5");
  eq(E.entryCreationStatus(s, DATA, CONFIG, T("2027-03-10T00:00:00Z")), { allowed: false, reason: "NO_OPEN_PHASE" }, "nothing open");
});

test("roster congela quando o sorteio das QUARTAS é cadastrado (espelho do CDB2026); entrada existente continua palpitando", () => {
  let s = E.registerDraw(E.emptyState(), DATA, "oitavas", [{ id: "o1", sideA: "X", sideB: "Y", kickoffs: { first: "2027-05-12T22:00:00Z", second: "2027-06-02T22:00:00Z" } }]);
  const now = T("2027-05-01T00:00:00Z");
  s = E.savePicks(s, DATA, CONFIG, who(1), {}, now);
  s = E.registerDraw(s, DATA, "quartas", [{ id: "q1", sideA: "P", sideB: "Q", kickoffs: { first: "2027-08-22T22:00:00Z", second: "2027-08-29T22:00:00Z" } }]);
  eq(E.entryCreationStatus(s, DATA, CONFIG, now).reason, "ROSTER_FROZEN_AT_QUARTAS", "frozen");
  throwsCode(() => E.savePicks(s, DATA, CONFIG, who(2), {}, now), "ENTRY_CREATION_CLOSED");
  const s2 = E.savePicks(s, DATA, CONFIG, who(1), { o1: { legs: { first: { goalsHome: 1, goalsAway: 0 }, second: { goalsHome: 0, goalsAway: 1 } }, teamA: "X", teamB: "Y" } }, now);
  eq(s2.entries[0].picks.o1.advanceSide, "A", "existing entry still saves open-phase picks (aggregate 2-0 for X)");
});

test("palpites de fase FECHADA são preservados byte a byte ao salvar de novo", () => {
  let s = inicial();
  const p1 = { "f1-1": single(1, 0, { teamA: "A1", teamB: "A2" }), "f1-2": single(0, 0, { advanceSide: "B", teamA: "B1", teamB: "B2" }) };
  s = E.savePicks(s, DATA, CONFIG, who(1), p1, T("2026-12-20T00:00:00Z"));
  const before = JSON.stringify(s.entries[0].picks["f1-1"]);
  s = E.savePicks(s, DATA, CONFIG, who(1), { "f2-1": single(2, 2, { advanceSide: "A", teamA: "A1", teamB: "B2" }) }, T("2027-01-10T00:00:00Z"));
  eq(JSON.stringify(s.entries[0].picks["f1-1"]), before, "f1-1 untouched");
  assert(s.entries[0].picks["f2-1"], "f2-1 saved");
});

test("regra 'advantage' (opção REC): empate classifica o lado com vantagem, no palpite e no resultado", () => {
  const D2 = JSON.parse(JSON.stringify(DATA));
  D2.phases[0].drawRule = "advantage";
  let s = E.registerDraw(E.emptyState(), D2, "fase-1", [{ id: "a", sideA: "X", sideB: "Y", advantageSide: "B", kickoffs: { single: "2027-01-06T22:00:00Z" } }]);
  eq(E.normalizePick(s.ties.a, D2, single(1, 1)).advanceSide, "B", "pick");
  eq(E.validateTiePick(s.ties.a, D2, single(1, 1, { advanceSide: "A" })), "advantageMismatch", "contradiction");
  s = E.saveLeg(s, "a", "single", { goalsHome: 1, goalsAway: 1, status: "FINAL" });
  throwsCode(() => E.lockTie(s, D2, "a", "A"), "SIDE_CONTRADICTS_ADVANTAGE");
  eq(E.lockTie(s, D2, "a", "B").ties.a.qualifiedSide, "B", "locked");
  throwsCode(() => E.registerDraw(E.emptyState(), DATA, "fase-1", [{ id: "a", sideA: "X", sideB: "Y", advantageSide: "B" }]), "ADVANTAGE_NOT_IN_RULE");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
