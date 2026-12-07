/**
 * test_tie_prob.mjs — prova o modelo de confronto de `bolao/shared/js/tie_prob.js`.
 *
 * Origem: final da Copa do Brasil 2026 (2026-12-06), card ao vivo do cdb2026 mostrando o Grêmio
 * com ~60% PERDENDO por 0–2. Cada bloco abaixo trava um dos defeitos daquele modelo:
 *   - placar ao vivo ignorado          → "ao vivo: Grêmio 0–2 aos 60'"
 *   - mando em campo neutro            → "campo neutro"
 *   - empate contado duas vezes        → "ajuste Elo = vitória + ½ empate"
 *   - ordem da barra na volta          → "volta: saída na ordem do confronto"
 *
 * Determinístico e hermético: sem rede, sem relógio, sem browser.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SRC = readFileSync(join(ROOT, "bolao/shared/js/tie_prob.js"), "utf8");
const sandbox = { Math, Number };
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox);
const TP = sandbox.BOLAO_TIE_PROB;

let failed = 0, passed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;
const sums1 = (r) => near(r.pA + r.pB, 1, 1e-9);

// ── campo neutro ──────────────────────────────────────────────────────────────────────────────
{
  const r = TP.tieAdvanceProb(75, 75, "SINGLE_MATCH", { neutralVenue: true });
  check("campo neutro, forças iguais: 50/50", near(r.pA, 0.5, 1e-6) && sums1(r), JSON.stringify(r));
  const l = TP.legLambdas(75, 75, { neutralVenue: true });
  check("campo neutro, forças iguais: lambdas simétricos", near(l.lambdaHome, l.lambdaAway, 1e-3), JSON.stringify(l));
  const comMando = TP.tieAdvanceProb(75, 75, "SINGLE_MATCH");
  check("com mando, forças iguais: mandante > 50%", comMando.pA > 0.5 && sums1(comMando), JSON.stringify(comMando));
  // O caso real: Grêmio (75) nominalmente "mandante" contra Palmeiras (85) em campo neutro.
  const final = TP.tieAdvanceProb(75, 85, "SINGLE_MATCH", { neutralVenue: true });
  check("final em campo neutro: o mais fraco NÃO é favorito", final.pA < 0.5, JSON.stringify(final));
  // Controle negativo: com o mando indevido o mais fraco sobe — prova que o flag faz diferença.
  const indevido = TP.tieAdvanceProb(75, 85, "SINGLE_MATCH");
  check("controle: mando indevido infla o mais fraco", indevido.pA > final.pA, `${indevido.pA} vs ${final.pA}`);
}

// ── ajuste Elo = vitória + ½ empate (sem dupla contagem) ──────────────────────────────────────
for (const [h, a, neutral] of [[75, 85, false], [85, 75, false], [70, 70, false], [60, 90, true]]) {
  const opts = { neutralVenue: neutral };
  const l = TP.legLambdas(h, a, opts);
  const m = TP.matchProb(l.lambdaHome, l.lambdaAway);
  const exp = TP.eloExpectation(h, a, opts);
  check(`ajuste Elo ${h}×${a}${neutral ? " neutro" : ""}: pWin + ½pDraw = expectativa`,
        near(m.pH + 0.5 * m.pD, exp, 1e-3), `${(m.pH + 0.5 * m.pD).toFixed(4)} vs ${exp.toFixed(4)}`);
  // Controle negativo: o ajuste antigo (vitória pura = expectativa) NÃO bate com esta grade.
  check(`controle ${h}×${a}: vitória pura ≠ expectativa`, !near(m.pH, exp, 1e-2), `${m.pH} vs ${exp}`);
}

// ── soma 1 em todo caminho ────────────────────────────────────────────────────────────────────
for (const fmt of ["SINGLE_MATCH", "TWO_LEG"]) {
  check(`pré-jogo ${fmt}: soma 1`, sums1(TP.tieAdvanceProb(68, 81, fmt)));
}

// ── ao vivo: Grêmio 0–2 Palmeiras aos 60' (jogo único, campo neutro) ─────────────────────────
{
  const r = TP.liveTieAdvanceProb({
    strengthA: 75, strengthB: 85, format: "SINGLE_MATCH", neutralVenue: true,
    live: { homeTeamIsA: true, homeGoals: 0, awayGoals: 2, minute: 60 }, leg1: null,
  });
  check("ao vivo: Grêmio 0–2 aos 60' fica abaixo de 10%", r.pA < 0.10 && sums1(r), JSON.stringify(r));
  const pre = TP.tieAdvanceProb(75, 85, "SINGLE_MATCH", { neutralVenue: true });
  check("ao vivo ≠ pré-jogo quando o placar mudou", Math.abs(r.pA - pre.pA) > 0.2, `${r.pA} vs ${pre.pA}`);
  // Mesmo jogo, mandante nominal invertido: a saída continua na ordem do confronto.
  const inv = TP.liveTieAdvanceProb({
    strengthA: 75, strengthB: 85, format: "SINGLE_MATCH", neutralVenue: true,
    live: { homeTeamIsA: false, homeGoals: 2, awayGoals: 0, minute: 60 }, leg1: null,
  });
  check("ao vivo, campo neutro: trocar o mandante nominal não muda nada", near(inv.pA, r.pA, 1e-9), `${inv.pA} vs ${r.pA}`);
}

// ── minuto ≥ 90 colapsa no placar atual ──────────────────────────────────────────────────────
{
  const base = { strengthA: 80, strengthB: 70, format: "SINGLE_MATCH", leg1: null };
  const v = TP.liveTieAdvanceProb({ ...base, live: { homeTeamIsA: true, homeGoals: 2, awayGoals: 1, minute: 90 } });
  check("90': vitória de A → 100% A", near(v.pA, 1, 1e-9), JSON.stringify(v));
  const d = TP.liveTieAdvanceProb({ ...base, live: { homeTeamIsA: true, homeGoals: 1, awayGoals: 1, minute: 95 } });
  check("90'+: empate → pênaltis 50/50", near(d.pA, 0.5, 1e-9), JSON.stringify(d));
}

// ── volta de TWO_LEG: saída na ordem do confronto (mandante da volta = teamB) ─────────────────
{
  // Ida: A 0×3 B. Volta em andamento no campo de B, 0×0 aos 80'. B está muito perto da vaga.
  const r = TP.liveTieAdvanceProb({
    strengthA: 80, strengthB: 70, format: "TWO_LEG",
    live: { homeTeamIsA: false, homeGoals: 0, awayGoals: 0, minute: 80 },
    leg1: { goalsA: 0, goalsB: 3 },
  });
  check("volta: B com 3 de vantagem no agregado aos 80' > 95%", r.pB > 0.95 && sums1(r), JSON.stringify(r));
  // A virando na volta: B (mandante) 0×4 A aos 89' → agregado A 4×3.
  const v = TP.liveTieAdvanceProb({
    strengthA: 80, strengthB: 70, format: "TWO_LEG",
    live: { homeTeamIsA: false, homeGoals: 0, awayGoals: 4, minute: 90 },
    leg1: { goalsA: 0, goalsB: 3 },
  });
  check("volta: gols do VISITANTE (teamA) contam para A", near(v.pA, 1, 1e-9), JSON.stringify(v));
  // Ida em andamento: a volta inteira ainda entra; empate na ida aos 90' ≈ pré-jogo só da volta.
  const ida = TP.liveTieAdvanceProb({
    strengthA: 70, strengthB: 70, format: "TWO_LEG",
    live: { homeTeamIsA: true, homeGoals: 0, awayGoals: 0, minute: 90 }, leg1: null,
  });
  check("ida 0×0 encerrada, forças iguais: a volta em casa de B favorece B", ida.pB > 0.5 && sums1(ida), JSON.stringify(ida));
}

// ── rótulo das barras ─────────────────────────────────────────────────────────────────────────
{
  const live = { homeTeamIsA: true, homeGoals: 0, awayGoals: 1, minute: 30 };
  check("modo: partida não iniciada → prematch", TP.probBarsMode(false, null) === "prematch");
  check("modo: ao vivo com placar → live", TP.probBarsMode(true, live) === "live");
  check("modo: ao vivo SEM placar → prematch-labelled", TP.probBarsMode(true, null) === "prematch-labelled");
  check("modo: ao vivo com placar incompleto → prematch-labelled",
        TP.probBarsMode(true, { homeTeamIsA: true, homeGoals: 0 }) === "prematch-labelled");
  check("rótulo pré-jogo é o texto combinado", TP.PREMATCH_LABEL === "pré-jogo");
}

console.log(`\n  ${passed} passed, ${failed} failed`);
if (failed) { console.log("✗ TIE PROB FAILED"); process.exit(1); }
console.log("✓ TIE PROB PASSED");
