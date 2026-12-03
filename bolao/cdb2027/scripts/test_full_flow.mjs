#!/usr/bin/env node
/**
 * cdb2027 — FLUXO INTEIRO com a forma de produção (lição R1, obrigatória).
 *
 * O CDB2026 criou a final com DUAS pernas e kickoff nulo, e nada a pontuava (v3.155/v3.156).
 * Aqui o jogo único é provado ponta a ponta, pelos caminhos reais do motor:
 *   criar (registerDraw) -> gravar (saveLeg) -> ler (readLegs) -> travar (lockTie)
 *   -> pontuar (scoreEntry/rankEntries/payouts) -> plano de e-mails (planResultEmails)
 *   -> auditoria Python INDEPENDENTE sobre o MESMO estado (audit_scoring.py --state).
 * Dois jogos únicos: f1-1 (1ª fase, empate nos pênaltis, alimenta a 2ª fase pela chave) e a
 * FINAL fin-1 (criada sem kickoff, aberta por prazo manual, kickoff gravado depois).
 *
 * Run: node bolao/cdb2027/scripts/test_full_flow.mjs
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { E, CONFIG, DATA, EXPECTED, buildScenario, toLegacyFinalShape } from "./scenario.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const throwsCode = (f, code) => { try { f(); } catch (e) { if (e.code === code) return; throw new Error(`expected ${code}, got ${e.code || e.message}`); } throw new Error(`expected ${code}, nothing thrown`); };
const T = (iso) => new Date(iso).getTime();

console.log("\ncdb2027 — fluxo inteiro, forma de produção (R1)\n");

const final = buildScenario();

test("create: 1ª fase e final nascem `single` com UMA perna `single`; 5ª fase `two_leg` com first/second", () => {
  eq([final.ties["f1-1"].shape, Object.keys(final.ties["f1-1"].legs)], ["single", ["single"]], "f1-1");
  eq([final.ties["fin-1"].shape, Object.keys(final.ties["fin-1"].legs)], ["single", ["single"]], "fin-1");
  eq([final.ties["f5-1"].shape, Object.keys(final.ties["f5-1"].legs)], ["two_leg", ["first", "second"]], "f5-1");
});

test("create: a forma sai da FASE — o operador não consegue cadastrar a final com duas pernas", () => {
  const s = E.registerDraw(E.emptyState(), DATA, "final", [{ id: "x", sideA: "Clube A", sideB: "Clube B", shape: "two_leg", kickoffs: { first: "2027-12-05T19:00:00Z", second: "2027-12-12T19:00:00Z" } }]);
  eq([s.ties.x.shape, Object.keys(s.ties.x.legs), s.ties.x.legs.single.kickoff], ["single", ["single"], null], "final");
});

test("save: save-leg aceita `single` no jogo único e RECUSA first/second (e `single` na ida e volta)", () => {
  throwsCode(() => E.saveLeg(final, "fin-1", "first", { goalsHome: 1, goalsAway: 0 }), "LEG_NOT_IN_SHAPE");
  throwsCode(() => E.saveLeg(final, "f1-1", "second", { goalsHome: 1, goalsAway: 0 }), "LEG_NOT_IN_SHAPE");
  throwsCode(() => E.saveLeg(final, "f5-1", "single", { goalsHome: 1, goalsAway: 0 }), "LEG_NOT_IN_SHAPE");
});

test("read: readLegs da final = uma perna, placar 2×2 FINAL, kickoff oficial gravado", () => {
  const rl = E.readLegs(final.ties["fin-1"]);
  eq(rl.map(r => [r.leg, r.match.goalsHome, r.match.goalsAway, r.match.status, r.match.kickoff]), [["single", 2, 2, "FINAL", "2027-12-05T19:00:00Z"]], "fin-1");
  eq(E.tieAggregate(final.ties["f5-1"]), { A: 2, B: 1 }, "f5-1 aggregate (volta com mando do lado B)");
});

test("lock: empate no jogo único exige pênaltis coerentes; placar decisivo não aceita o lado errado", () => {
  let s = E.registerDraw(E.emptyState(), DATA, "fase-1", [{ id: "a", sideA: "X", sideB: "Y", kickoffs: { single: "2027-01-06T22:00:00Z" } }]);
  s = E.saveLeg(s, "a", "single", { goalsHome: 0, goalsAway: 0, status: "FINAL" });
  throwsCode(() => E.lockTie(s, DATA, "a", "A"), "PENALTIES_REQUIRED");
  throwsCode(() => E.lockTie(s, DATA, "a", "A", { penalties: { A: 3, B: 4 } }), "SIDE_CONTRADICTS_PENALTIES");
  s = E.saveLeg(s, "a", "single", { goalsHome: 2, goalsAway: 1, status: "FINAL" });
  throwsCode(() => E.lockTie(s, DATA, "a", "B"), "SIDE_CONTRADICTS_SCORE");
});

test("score: totais, exatos e posições = esperado À MÃO", () => {
  const r = E.rankEntries(final, DATA, CONFIG, final.entries);
  r.forEach(it => {
    eq(it.score.total, EXPECTED.totals[it.entry.id], `total ${it.entry.id}`);
    eq(it.rank, EXPECTED.ranks[it.entry.id], `rank ${it.entry.id}`);
  });
  const d = E.scoreEntry(final, DATA, CONFIG, final.entries[0]).detail;
  eq([d.legs["f1-1:single"], d.ties["f1-1"], d.legs["fin-1:single"], d.ties["fin-1"], d.champion],
     [{ pts: 10, type: "exact" }, { pts: 5, type: "hit" }, { pts: 1, type: "side" }, { pts: 5, type: "hit" }, { pts: 30, type: "exact" }], "Alpha: jogos únicos pontuados");
});

test("score: a final na forma LEGADA (first + second fantasma) pontua igual à forma single", () => {
  const legacy = toLegacyFinalShape(final);
  final.entries.forEach(e => eq(E.scoreEntry(legacy, DATA, CONFIG, e).total, EXPECTED.totals[e.id], e.id));
  eq(E.payouts(legacy, DATA, CONFIG).payouts.map(p => p.amount), [10.5, 2.25, 2.25], "payouts");
});

test("pódio e rateio: só pagas; empatados dividem a soma das posições (2º+3º)", () => {
  const po = E.payouts(final, DATA, CONFIG);
  eq([po.pot, po.champion, po.runnerUp], [15, "Clube 8", "Clube 6"], "pot/podium");
  eq(po.payouts.map(p => [p.id, p.place, p.amount, p.tied]), [["fx-e1", 1, 10.5, false], ["fx-e3", 2, 2.25, true], ["fx-e4", 2, 2.25, true]], "payouts");
  assert(!po.payouts.some(p => p.id === "fx-e2"), "unpaid entry must not be paid");
});

test("plano de e-mails: uma chave por perna encerrada, lida pelo MESMO readLegs (jogos únicos = `single`)", () => {
  const plan = E.planResultEmails(final, DATA, CONFIG, T("2027-12-06T00:00:00Z"));
  eq(plan.items.filter(i => i.kind === "result").map(i => i.ledgerKey), [
    "fase-1:f1-1:single", "fase-2:f2-1:single", "fase-5:f5-1:first", "fase-5:f5-1:second",
    "semifinal:sf-1:first", "semifinal:sf-1:second", "semifinal:sf-2:first", "semifinal:sf-2:second", "final:fin-1:single"], "ledger keys");
  assert(plan.items.some(i => i.kind === "winners" && i.manualOnly), "winners item (manual only)");
  eq(plan.warnings, [], "no warnings once every kickoff is known");
  assert(/NONE/.test(plan.sender), "inert: no sender");
});

test("R2: final sorteada sem kickoff aparece como KICKOFF_MISSING no plano", () => {
  const s = JSON.parse(JSON.stringify(final));
  s.ties["fin-1"].legs.single.kickoff = null;
  const plan = E.planResultEmails(s, DATA, CONFIG, T("2027-11-01T00:00:00Z"));
  eq(plan.warnings, [{ code: "KICKOFF_MISSING", ledgerKey: "final:fin-1:single" }], "warning");
});

test("R3: gravar o kickoff oficial da final NÃO reabre o prazo manual", () => {
  const s = JSON.parse(JSON.stringify(final));
  eq(new Date(E.effectiveCutoffMs(s, CONFIG, "final")).toISOString(), "2027-10-31T18:00:00.000Z", "cutoff stays the manual one");
  eq(E.phaseLifecycle(s, DATA, CONFIG, "final", T("2027-11-10T00:00:00Z")).state, "PICKS_CLOSED", "closed after manual cutoff");
});

test("auditoria Python independente (--state) concorda com o motor, nas duas formas da final", () => {
  const dir = mkdtempSync(join(tmpdir(), "cdb2027-flow-"));
  try {
    [final, toLegacyFinalShape(final)].forEach((st, i) => {
      const f = join(dir, `s${i}.json`);
      writeFileSync(f, JSON.stringify(st));
      const out = JSON.parse(execFileSync("python3", [join(AQUI, "audit_scoring.py"), "--state", f], { encoding: "utf8" }));
      st.entries.forEach(e => {
        const js = E.rankEntries(st, DATA, CONFIG, st.entries).find(x => x.entry.id === e.id);
        eq([out.scores[e.id].total, out.scores[e.id].exact, out.scores[e.id].rank], [js.score.total, js.score.exact, js.rank], `${e.id} shape#${i}`);
      });
      eq(out.payouts.payouts.map(p => p.amount), E.payouts(st, DATA, CONFIG).payouts.map(p => p.amount), `payouts shape#${i}`);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
