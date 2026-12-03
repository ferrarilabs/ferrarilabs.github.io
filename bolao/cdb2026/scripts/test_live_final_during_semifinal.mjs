#!/usr/bin/env node
/**
 * CDB2026 — a final AO VIVO aparece mesmo com a fase ativa ainda na semifinal (2026-12-03).
 *
 * Forma de produção antes da final de 06/12: `espnSync.activePhaseId = "semifinal"` (open-picks não
 * roda na final), a final materializada como `espn-gremio_palmeiras` com `first` + `second`
 * fantasma, e os palpites da final guardados no id de SLOT `final-1`.
 *
 * Dois defeitos reproduzidos pela caça a bugs pré-final, ambos no navegador:
 *   F1 fetchLiveTies() varria só a fase ativa: a final ao vivo nunca aparecia (hero "próxima partida
 *      ainda não disponível", sem placar, sem "Ranking ao vivo").
 *   F2 liveScoreEntry() lia o palpite só pelo id real: o ranking ao vivo somava zero da final para
 *      todo mundo (todos os palpites estão em `final-1`).
 *
 * HERMÉTICO: servidor local, gateway ao vivo e Supabase mockados na ROTA, relógio fixo, nome/e-mail
 * sintéticos.
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "../../scripts/static_server.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const PORT = 8271; // único: ver bolao/scripts/test_harness_ports_unique.mjs

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };

const PROV = { authority: "CBF", source: "fixture", channel: "fixture",
               ingestedAt: "2020-01-01T00:00:00Z", validatedAt: "2020-01-01T00:00:00Z" };
const perna = (homeTeam, awayTeam) => ({ homeTeam, awayTeam, kickoff: null, status: "SCHEDULED",
                                         goalsHome: null, goalsAway: null });
const ESTADO = {
  entries: [], deletedIds: [], paid: {}, results: {}, auditLog: [], meta: {},
  espnSync: { activePhaseId: "semifinal" },
  phases: {
    quartas: {
      cutoffAt: "2020-01-01T00:00:00Z",
      ties: {
        "espn-gremio_internacional": { teamA: "Internacional", teamB: "Grêmio", matches: {}, qualifiedTeamId: "B" },
        "espn-atletico-mg_cruzeiro": { teamA: "Cruzeiro", teamB: "Atlético-MG", matches: {}, qualifiedTeamId: "B" },
        "espn-vasco_vitoria": { teamA: "Vasco", teamB: "Vitória", matches: {}, qualifiedTeamId: "A" },
        "espn-palmeiras_santos": { teamA: "Palmeiras", teamB: "Santos", matches: {}, qualifiedTeamId: "A" },
      },
      officialDraw: { authority: "CBF", source: "fixture", ingestedAt: "2020-01-01T00:00:00Z",
                      validatedAt: "2020-01-01T00:00:00Z", bracketHash: "fixture" },
    },
    semifinal: {
      cutoffAt: "2020-01-01T00:00:00Z",
      ties: {
        "espn-atletico-mg_gremio": { teamA: "Grêmio", teamB: "Atlético-MG", matches: {}, qualifiedTeamId: "A" },
        "espn-palmeiras_vasco": { teamA: "Vasco", teamB: "Palmeiras", matches: {}, qualifiedTeamId: "B" },
      },
      topology: { slots: {
        "sf-1": { sideA: { winnerOf: "espn-gremio_internacional" }, sideB: { winnerOf: "espn-atletico-mg_cruzeiro" } },
        "sf-2": { sideA: { winnerOf: "espn-vasco_vitoria" }, sideB: { winnerOf: "espn-palmeiras_santos" } },
      }, provenance: PROV },
    },
    final: {
      cutoffAt: "2020-01-01T00:00:00Z",
      ties: { "espn-gremio_palmeiras": { teamA: "Grêmio", teamB: "Palmeiras", qualifiedTeamId: null,
        matches: { first: { ...perna("Grêmio", "Palmeiras"), kickoff: "2026-12-06T19:00:00+00:00" },
                   second: perna("Palmeiras", "Grêmio") } } },
      topology: { slots: {
        "final-1": { sideA: { winnerOf: "espn-atletico-mg_gremio" }, sideB: { winnerOf: "espn-palmeiras_vasco" } },
      }, provenance: PROV },
    },
  },
};
// Palpite da final no id de SLOT, como todas as entradas reais: Grêmio 1 × 0.
ESTADO.entries = [{
  id: "e1", entryName: "Participante Um", payerName: "Participante Um", paymentMethod: "CashApp",
  participantEmail: "participante.um@example.invalid", createdAt: "2020-01-01T00:00:00.000Z",
  picks: { matches: { "final-1": { single: { goalsHome: 1, goalsAway: 0 } } },
           // Só o palpite da final: total oficial 0 antes do apito, então tudo no ranking ao vivo
           // vem da partida em andamento.
           qualified: { "final-1": "A" } },
}];
ESTADO.paid = { e1: true };

const AGORA = Date.parse("2026-12-06T19:30:00Z");
const AO_VIVO = {
  id: "401913106", date: "2026-12-06T19:00Z", state: "in", statusName: "STATUS_FIRST_HALF",
  statusDescription: "First Half", statusShortDetail: "30'", statusDetail: "30'", completed: false,
  homeTeam: "Grêmio", awayTeam: "Palmeiras", homeTeamId: "6273", awayTeamId: "2029",
  homeScore: 1, awayScore: 0, homeWinner: false, awayWinner: false,
  venue: "Arena BRB Mané Garrincha", city: "Brasília", clockSec: 1800, clockStr: "30'", period: 1,
  details: [],
};

const srv = await startStaticServer(PORT, RAIZ);
const browser = await chromium.launch();

async function abrir() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: "block" });
  await ctx.clock.install({ time: AGORA });
  const corpoGateway = JSON.stringify({ schemaVersion: 1, competition: "cdb2026", provider: "espn",
    observedAt: new Date(AGORA - 10e3).toISOString(), servedAt: new Date(AGORA).toISOString(),
    ageSeconds: 10, stale: false, staleReason: null, matches: [AO_VIVO] });
  await ctx.route("**/functions/v1/live-football**", r =>
    r.fulfill({ status: 200, contentType: "application/json", body: corpoGateway }));
  await ctx.route("**/functions/v1/**", r => r.abort());
  await ctx.route("**/rest/v1/**", r => r.abort());
  await ctx.route("**/data/espn-normalized.json*", r => r.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ schemaVersion: 1, competitionId: "bra.copa_do_brazil", provider: "espn",
      generatedAt: "2026-12-06T19:29:50Z", sourceUpdatedAt: "2026-12-06T19:29:50Z", stale: false,
      staleReason: null, payloadHash: "fixture", matches: [AO_VIVO] }) }));
  await ctx.route("**cdn.jsdelivr.net/**", r =>
    r.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(s => localStorage.setItem("bolao_cdb2026_state", JSON.stringify(s)), ESTADO);
  await page.goto(`http://localhost:${PORT}/bolao/cdb2026/`, { waitUntil: "load" });
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(400); await page.clock.runFor(2000); }
  const out = await page.evaluate(() => {
    const card = document.getElementById("liveTieCard");
    const rh = document.getElementById("liveRankingHero");
    return {
      liveMatches: card ? card.querySelectorAll(".live-match").length : 0,
      cardText: card ? card.innerText.replace(/\s+/g, " ") : "",
      rankingVisible: !!rh && !rh.classList.contains("hidden"),
      rankingText: rh ? rh.innerText.replace(/\s+/g, " ") : "",
    };
  });
  await ctx.close();
  return { ...out, errors };
}

try {
  console.log("\nCDB2026 — final ao vivo com a fase ativa na semifinal\n");
  const r = await abrir();
  test("sem erro de página", () => assert(r.errors.length === 0, JSON.stringify(r.errors)));
  test("F1 FINAL_AO_VIVO_APARECE — card ao vivo com Grêmio × Palmeiras", () =>
    assert(r.liveMatches === 1 && /Grêmio/.test(r.cardText) && /Palmeiras/.test(r.cardText),
      `card ao vivo ausente: ${r.liveMatches} jogos; ${r.cardText.slice(0, 200)}`));
  test("F1 hero não diz 'não disponível' durante a final", () =>
    assert(!/não disponível/i.test(r.cardText), r.cardText.slice(0, 200)));
  test("F1 'Ranking ao vivo' visível", () => assert(r.rankingVisible, "ranking ao vivo escondido"));
  // Placar exato 1 × 0 do palpite `final-1` vale 10 pontos (matchPoints). Sem o fallback de slot,
  // o ranking ao vivo mostra 0.
  test("F2 RANKING_AO_VIVO_LE_PALPITE_DO_SLOT — Participante Um soma os 10 do placar exato", () =>
    assert(/Participante Um\s*10\b/.test(r.rankingText),
      `ranking ao vivo: ${r.rankingText.slice(0, 300)}`));
} finally {
  await browser.close();
  await srv.stop();
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
console.log(fail === 0 ? "✓ CDB LIVE FINAL DURING SEMIFINAL PASSED" : "✗ CDB LIVE FINAL DURING SEMIFINAL FAILED");
process.exit(fail === 0 ? 0 : 1);
