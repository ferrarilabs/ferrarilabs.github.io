/**
 * cdb2027 — cenário de FLUXO INTEIRO, montado só pelos caminhos de produção do motor
 * (registerDraw -> saveLeg -> lockTie -> savePicks), com o relógio injetado.
 *
 * É a forma de produção que a lição R1 pede testada antes da 1ª fase: um confronto de JOGO ÚNICO
 * numa fase inicial (f1-1, 1ª fase, empate decidido nos pênaltis) que alimenta a 2ª fase pela
 * chave do bloco "inicial", e a FINAL ÚNICA (fin-1) criada como `single` com kickoff nulo, aberta
 * por prazo manual e com o kickoff oficial gravado depois (R2/R3).
 *
 * Usado por test_full_flow.mjs e para (re)gerar scoring_fixtures.json (`--write-fixture`).
 * Clubes e pessoas são sintéticos.
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
export const E = require(join(APP, "js", "engine.js"));

function load(file) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(APP, "js", file), "utf8"), ctx, { filename: file });
  return ctx.window;
}
export const CONFIG = load("config.js").CDB2027_CONFIG;
export const DATA = load("data.js").CDB2027_DATA;

const T = (iso) => new Date(iso).getTime();
const single = (h, a) => ({ legs: { single: { goalsHome: h, goalsAway: a } } });
const two = (h1, a1, h2, a2) => ({ legs: { first: { goalsHome: h1, goalsAway: a1 }, second: { goalsHome: h2, goalsAway: a2 } } });
const entry = (n) => ({ id: `fx-e${n}`, entryName: ["Alpha", "Bravo", "Charlie", "Delta"][n - 1],
  payerName: `Pagador ${n}`, participantEmail: `p${n}@example.invalid`, paymentMethod: "Zelle" });

/** Monta o estado. `log` recebe cada passo (para o teste narrar). */
export function buildScenario(log = () => {}) {
  let s = E.emptyState();
  const pick = (st, n, picks, now) => E.savePicks(st, DATA, CONFIG, entry(n), picks, now);
  const result = (st, tieId, leg, h, a, at) => E.saveLeg(st, tieId, leg, { goalsHome: h, goalsAway: a, status: "FINAL" }, { at });

  // ── bloco "inicial": sorteio único fixa 1ª -> 2ª (REC 2026 Art. 14, INFERÊNCIA 2027) ──
  let now = T("2026-12-20T12:00:00Z");
  s = E.registerDraw(s, DATA, "fase-1", [{ id: "f1-1", sideA: "Clube 1", sideB: "Clube 2", kickoffs: { single: "2027-01-06T22:00:00Z" } }],
    { at: "2026-12-20T12:00:00Z", source: "fixture" });
  s = E.registerDraw(s, DATA, "fase-2", [{ id: "f2-1", sideA: { winnerOf: "f1-1" }, sideB: "Clube 3", kickoffs: { single: "2027-01-27T22:00:00Z" } }],
    { at: "2026-12-20T12:00:00Z", source: "fixture" });
  log("draw inicial (fase-1 + fase-2) registered");
  s = pick(s, 1, {
    "f1-1": { ...single(1, 1), advanceSide: "B", teamA: "Clube 1", teamB: "Clube 2" },
    "f2-1": { ...single(1, 0), teamA: "Clube 2", teamB: "Clube 3" },
  }, now);
  s = pick(s, 2, {
    "f1-1": { ...single(2, 0), teamA: "Clube 1", teamB: "Clube 2" },
    "f2-1": { ...single(0, 2), teamA: "Clube 1", teamB: "Clube 3" },
  }, now);
  s = result(s, "f1-1", "single", 1, 1, "2027-01-07T01:00:00Z");
  s = E.lockTie(s, DATA, "f1-1", "B", { penalties: { A: 3, B: 4 } });
  s = result(s, "f2-1", "single", 0, 2, "2027-01-28T01:00:00Z");
  s = E.lockTie(s, DATA, "f2-1", "B");
  log("fase-1/fase-2 decided");

  // ── 5ª fase: sorteio próprio, ida e volta ──
  now = T("2027-02-15T12:00:00Z");
  s = E.registerDraw(s, DATA, "fase-5", [{ id: "f5-1", sideA: "Clube 3", sideB: "Clube 4",
    kickoffs: { first: "2027-02-24T22:00:00Z", second: "2027-03-03T22:00:00Z" } }], { at: "2027-02-15T12:00:00Z", source: "fixture" });
  s = pick(s, 1, { "f5-1": { ...two(1, 0, 1, 1), teamA: "Clube 3", teamB: "Clube 4" } }, now);
  s = pick(s, 2, { "f5-1": { ...two(2, 0, 0, 0), teamA: "Clube 3", teamB: "Clube 4" } }, now);
  s = result(s, "f5-1", "first", 2, 0);
  s = result(s, "f5-1", "second", 1, 0);
  s = E.lockTie(s, DATA, "f5-1", "A");
  log("fase-5 decided");

  // ── semifinal + final (o caminho até a final abre de uma vez) ──
  now = T("2027-10-20T12:00:00Z");
  s = E.registerDraw(s, DATA, "semifinal", [
    { id: "sf-1", sideA: "Clube 3", sideB: "Clube 6", kickoffs: { first: "2027-10-31T19:00:00Z", second: "2027-11-07T19:00:00Z" } },
    { id: "sf-2", sideA: "Clube 7", sideB: "Clube 8", kickoffs: { first: "2027-10-31T22:00:00Z", second: "2027-11-07T22:00:00Z" } },
  ], { at: "2027-10-20T12:00:00Z", source: "fixture" });
  // Final criada SEM kickoff (CBF ainda não publicou) e com prazo manual = prazo da semifinal.
  s = E.registerDraw(s, DATA, "final", [{ id: "fin-1", sideA: { winnerOf: "sf-1" }, sideB: { winnerOf: "sf-2" } }],
    { at: "2027-10-20T12:00:00Z", source: "fixture", cutoffAt: "2027-10-31T18:00:00Z" });
  log("semifinal + final registered (final single, kickoff null)");
  s = pick(s, 1, {
    "sf-1": { ...two(1, 1, 0, 1), teamA: "Clube 3", teamB: "Clube 6" },
    "sf-2": { ...two(0, 1, 1, 0), teamA: "Clube 7", teamB: "Clube 8" },
    "fin-1": { ...single(1, 2), teamA: "Clube 3", teamB: "Clube 8" },
  }, now);
  s = pick(s, 2, {
    "sf-1": { ...two(0, 0, 1, 1), advanceSide: "B", teamA: "Clube 3", teamB: "Clube 6" },
    "sf-2": { ...two(1, 0, 0, 0), teamA: "Clube 7", teamB: "Clube 8" },
    "fin-1": { ...single(2, 2), advanceSide: "A", teamA: "Clube 6", teamB: "Clube 7" },
  }, now);
  const late = {
    "sf-1": { ...two(1, 1, 0, 0), advanceSide: "B", teamA: "Clube 3", teamB: "Clube 6" },
    "sf-2": { ...two(0, 2, 1, 1), teamA: "Clube 7", teamB: "Clube 8" },
    "fin-1": { ...single(2, 2), advanceSide: "A", teamA: "Clube 6", teamB: "Clube 8" },
  };
  s = pick(s, 3, late, now);   // inscrição TARDIA (fases anteriores valem 0)
  s = pick(s, 4, late, now);   // idêntica: empate total com a 3
  // Kickoff oficial da final gravado DEPOIS: não pode reabrir o prazo manual (R3).
  s = E.saveLeg(s, "fin-1", "single", { kickoff: "2027-12-05T19:00:00Z" });
  s = result(s, "sf-1", "first", 1, 1);
  s = result(s, "sf-1", "second", 0, 0);
  s = E.lockTie(s, DATA, "sf-1", "B", { penalties: { A: 2, B: 4 } });
  s = result(s, "sf-2", "first", 0, 2);
  s = result(s, "sf-2", "second", 1, 1);
  s = E.lockTie(s, DATA, "sf-2", "B");
  s = result(s, "fin-1", "single", 2, 2);
  s = E.lockTie(s, DATA, "fin-1", "B", { penalties: { A: 3, B: 5 } });
  log("semifinal + final decided");

  s.paid = { "fx-e1": true, "fx-e3": true, "fx-e4": true };   // fx-e2 NÃO pago
  return s;
}

/** A mesma final na forma LEGADA de produção do CDB2026: placar em `first`, `second` fantasma. */
export function toLegacyFinalShape(state) {
  const s = JSON.parse(JSON.stringify(state));
  const fin = s.ties["fin-1"];
  fin.legs = { first: { ...fin.legs.single }, second: { homeSide: "B", kickoff: null, venue: null, goalsHome: null, goalsAway: null, status: "SCHEDULED" } };
  return s;
}

// Esperado calculado À MÃO (CHANGELOG v0.1.0 tem a conta perna a perna).
export const EXPECTED = {
  totals: { "fx-e1": 84, "fx-e2": 61, "fx-e3": 60, "fx-e4": 60 },
  exact: { "fx-e1": 2, "fx-e2": 3, "fx-e3": 5, "fx-e4": 5 },
  ranks: { "fx-e1": 1, "fx-e2": 2, "fx-e3": 3, "fx-e4": 3 },
  pot: 15,
  payouts: [
    { id: "fx-e1", place: 1, amount: 10.5, tied: false },
    { id: "fx-e3", place: 2, amount: 2.25, tied: true },
    { id: "fx-e4", place: 2, amount: 2.25, tied: true },
  ],
  podium: { champion: "Clube 8", runnerUp: "Clube 6" },
};

if (process.argv.includes("--write-fixture")) {
  const state = buildScenario();
  const fx = {
    _note: "Gerado por scenario.mjs --write-fixture a partir dos caminhos de operador do motor; EXPECTED calculado à mão. Lido por test_scoring_parity.mjs (JS) e audit_scoring.py (Python independente).",
    cases: [
      { name: "full-flow (final single)", state, expected: EXPECTED },
      { name: "full-flow (final na forma legada first+second fantasma)", state: toLegacyFinalShape(state), expected: EXPECTED },
    ],
    matchPoints: [
      // [pick h, pick a, real h, real a, pts, type] com 10/5/1
      [1, 1, 1, 1, 10, "exact"], [2, 1, 3, 0, 5, "result"], [0, 0, 2, 2, 5, "result"],
      [1, 0, 1, 2, 1, "side"], [0, 1, 2, 1, 1, "side"], [2, 0, 0, 1, 0, "miss"], [1, 2, 3, 2, 1, "side"],
    ],
    readLegs: [
      { tie: { shape: "single", legs: { single: { goalsHome: 1, goalsAway: 0, status: "FINAL" } } }, expect: [["single", 1, 0]] },
      { tie: { shape: "single", legs: { first: { goalsHome: 2, goalsAway: 2, status: "FINAL" }, second: { goalsHome: null, goalsAway: null } } }, expect: [["single", 2, 2]] },
      { tie: { shape: "single", legs: { single: { goalsHome: null, goalsAway: null }, first: { goalsHome: 0, goalsAway: 3 } } }, expect: [["single", 0, 3]] },
      { tie: { shape: "single", legs: {} }, expect: [["single", null, null]] },
      { tie: { shape: "two_leg", legs: { first: { goalsHome: 1, goalsAway: 0 }, second: { goalsHome: 2, goalsAway: 2 } } }, expect: [["first", 1, 0], ["second", 2, 2]] },
      { tie: { shape: "two_leg", legs: { first: { goalsHome: 1, goalsAway: 0 } } }, expect: [["first", 1, 0], ["second", null, null]] },
    ],
  };
  writeFileSync(join(AQUI, "scoring_fixtures.json"), JSON.stringify(fx, null, 1) + "\n");
  console.log("scoring_fixtures.json written");
}
