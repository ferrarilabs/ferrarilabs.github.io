#!/usr/bin/env node
/**
 * CONTADOR REGRESSIVO — NUNCA UMA CÉLULA ÓRFÃ.
 *
 * POR QUE: no print do iPhone que o Eduardo mandou em 2026-08-09, o contador do próximo jogo
 * aparecia como "00 H" e "12 MIN" numa linha e "59 S" sozinho embaixo — ocupando a região central
 * do card, onde deveria estar o placar.
 *
 * CAUSA: `.count-grid` tinha `grid-template-columns: repeat(2, 1fr)` no mobile, um override local
 * que a Copa (referência visual canônica) nunca teve. Com 4 células (D/H/M/S) duas colunas dão
 * 2×2 e parecem propositais. Mas a célula de DIAS some quando falta menos de um dia — sobram 3, e
 * 3 em duas colunas viram 2 + 1 órfã. **O layout quebrava exatamente quando o contador mais
 * importa: perto do jogo.** É por isso que ninguém tinha visto antes; a maior parte do tempo o
 * contador tem 4 células.
 *
 * A lição que vira gate: um grid com número VARIÁVEL de células não pode ter contagem de colunas
 * fixa. A verificação abaixo não olha o CSS — mede quantas linhas as células realmente ocupam, em
 * várias larguras, para pegar qualquer regressão futura independente de como ela seja escrita.
 *
 * ─── HERMÉTICO (2026-12-06) ───────────────────────────────────────────────────────────────────
 *
 * A primeira versão abria os apps REAIS contra o relógio REAL e os dados REAIS (Supabase, snapshot
 * ESPN do checkout). Funcionou enquanto algum app tinha um contador na tela: a Copa encerrou o
 * prazo em 04/07, o BR2026 carregou o gate sozinho com o "próximo jogo" até a última rodada — e em
 * 06/12/2026, com o BR2026 encerrado e a final da Copa do Brasil AO VIVO, nenhum app tinha contador.
 * O gate passou a falhar com "nenhum contador renderizado" em TODO PR, sem nenhuma mudança de
 * código: o resultado dependia do calendário, não do layout.
 *
 * Agora cada app abre num CENÁRIO fixo: relógio fixo (`clock.install`), rede externa abortada, e
 * o estado/calendário servidos por fixture (localStorage/rota), como as suítes irmãs
 * (bolao/cdb2026/scripts/test_live_final_during_semifinal.mjs,
 * bolao/br2026/scripts/test_post_match_state_transition.mjs). Cada cenário declara QUAIS
 * variantes do contador ele precisa produzir (3 células = menos de um dia, a da célula órfã;
 * 4 células = com dias) e o gate falha se um cenário perder o alvo — não só se a suíte inteira
 * perder.
 *
 * Uso: node bolao/scripts/audit_countdown_layout.mjs
 */

import { startStaticServer } from "./static_server.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = 8213;
const WIDTHS = [320, 390, 414, 768, 1280];

let pass = 0, fail = 0, medidos = 0;
async function test(name, fn) {
  try { await fn(); console.log(`  ✓ ${name}`); pass++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${e.message}`); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const H = 3600e3, D = 24 * H;

// ─── Fixtures ────────────────────────────────────────────────────────────────────────────────

/** Evento no formato do snapshot ESPN normalizado (`data/espn-normalized.json`). */
function evento(id, kickoffMs, homeTeam, awayTeam) {
  return {
    id, date: new Date(kickoffMs).toISOString().replace(/:\d\d\.\d{3}Z$/, "Z"), state: "pre",
    statusName: "STATUS_SCHEDULED", statusDescription: "Scheduled", statusShortDetail: "",
    statusDetail: "", completed: false, homeTeam, awayTeam,
    homeTeamId: `${id}-h`, awayTeamId: `${id}-a`, homeScore: null, awayScore: null,
    homeWinner: null, awayWinner: null, venue: "Estádio Fixture", city: "Cidade Fixture",
    clockSec: null, clockStr: "", period: null, details: [],
  };
}
const snapshot = (competitionId, agora, matches) => JSON.stringify({
  schemaVersion: 1, competitionId, provider: "espn",
  generatedAt: new Date(agora).toISOString(), sourceUpdatedAt: new Date(agora).toISOString(),
  stale: false, staleReason: null, payloadHash: "fixture", matches,
});

/**
 * CDB2026: quartas com sorteio oficial travado e palpites ABERTOS (prazo `prazoMs` no futuro),
 * um confronto com a ida em `kickoffMs`. Contador do prazo + contador da próxima partida.
 */
function estadoCdb(prazoMs, kickoffMs) {
  const perna = (homeTeam, awayTeam, kickoff) => ({ homeTeam, awayTeam, kickoff, status: "SCHEDULED",
                                                    goalsHome: null, goalsAway: null });
  return {
    entries: [], deletedIds: [], paid: {}, results: {}, auditLog: [], meta: {},
    espnSync: { activePhaseId: "quartas" },
    phases: {
      quartas: {
        cutoffAt: new Date(prazoMs).toISOString(),
        ties: {
          "espn-gremio_internacional": { teamA: "Internacional", teamB: "Grêmio", qualifiedTeamId: null,
            matches: { first: perna("Internacional", "Grêmio", new Date(kickoffMs).toISOString()),
                       second: perna("Grêmio", "Internacional", new Date(kickoffMs + 7 * D).toISOString()) } },
        },
        officialDraw: { authority: "CBF", source: "fixture", ingestedAt: "2020-01-01T00:00:00Z",
                        validatedAt: "2020-01-01T00:00:00Z", bracketHash: "fixture" },
      },
    },
  };
}

/**
 * Cada cenário: app, instante fixo, preparo do contexto, e as contagens de célula que PRECISAM
 * aparecer (a cada largura). `perto` = menos de um dia → a variante de 3 células, a do defeito.
 */
const BR_AGORA = Date.parse("2026-07-15T15:00:00Z");     // 12:00 BRT; prazo BR2026 16/07 19:15 BRT
// Copa: DEPOIS do prazo (04/07), no mata-mata. Calendário vem de js/data.js (arquivado, estático).
// Antes do prazo a Copa também mostra a caixa de inscrição (#reopenBanner), cujo 2×2 no mobile é
// DESENHO dela (sempre 4 células, a de dias nunca some — ver styles.css @media 500px) e que nunca
// esteve no alcance deste gate: quando ele nasceu (09/08) o prazo da Copa já tinha passado.
const COPA_PERTO = Date.parse("2026-07-09T12:00:00Z");   // ~8h antes de um jogo das quartas
const COPA_LONGE = Date.parse("2026-07-16T12:00:00Z");   // ~2 dias antes da disputa de 3º
const CDB_AGORA = Date.parse("2026-08-10T15:00:00Z");    // estado 100% fixture

const CENARIOS = [
  { app: "copa2026", nome: "próximo jogo em menos de um dia", agora: COPA_PERTO, precisa: [3] },
  { app: "copa2026", nome: "próximo jogo em mais de um dia", agora: COPA_LONGE, precisa: [4] },
  { app: "br2026", nome: "próximo jogo em menos de um dia", agora: BR_AGORA, precisa: [3, 4],
    preparar: ctx => ctx.route("**/br2026/data/espn-normalized.json*", r => r.fulfill({
      status: 200, contentType: "application/json",
      body: snapshot("bra.1", BR_AGORA, [evento("fx-br-1", BR_AGORA + 3 * H, "Bahia", "Remo")]) })) },
  { app: "br2026", nome: "próximo jogo em mais de um dia", agora: BR_AGORA, precisa: [4],
    preparar: ctx => ctx.route("**/br2026/data/espn-normalized.json*", r => r.fulfill({
      status: 200, contentType: "application/json",
      body: snapshot("bra.1", BR_AGORA, [evento("fx-br-2", BR_AGORA + 3 * D, "Bahia", "Remo")]) })) },
  { app: "cdb2026", nome: "prazo e próxima partida em menos de um dia", agora: CDB_AGORA, precisa: [3],
    estado: estadoCdb(CDB_AGORA + 2 * H, CDB_AGORA + 5 * H) },
  { app: "cdb2026", nome: "prazo e próxima partida em mais de um dia", agora: CDB_AGORA, precisa: [4],
    estado: estadoCdb(CDB_AGORA + 2 * D, CDB_AGORA + 3 * D) },
];

const STORE_KEY = { cdb2026: "bolao_cdb2026_state" };

const PROBE = () => [...document.querySelectorAll(".count-grid")]
  .filter(g => g.getBoundingClientRect().height > 0)
  .map(g => {
    const cells = [...g.children].map(c => {
      const r = c.getBoundingClientRect();
      return {
        t: c.textContent.replace(/\s+/g, " ").trim(),
        top: Math.round(r.top), w: Math.round(r.width),
        overflow: c.scrollWidth > c.clientWidth + 1,
      };
    });
    return { linhas: new Set(cells.map(c => c.top)).size, cells };
  });

const pw = await import("playwright");
const server = await startStaticServer(PORT, ROOT);
const browser = await pw.chromium.launch();
const variantesMedidas = new Set();

console.log("\nLayout do contador regressivo (célula órfã / estouro) — cenários fixos\n");

for (const cen of CENARIOS) {
  for (const width of WIDTHS) {
    const rotulo = `[${cen.app} · ${cen.nome} @ ${width}px]`;
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    await ctx.clock.install({ time: cen.agora });
    // Nada sai da máquina: Supabase, gateway ao vivo, CDNs, ESPN, Polymarket. O que o cenário
    // precisa vem de fixture; o resto falha como falharia offline.
    await ctx.route(u => !u.href.startsWith(`http://localhost:${PORT}/`), r => r.abort());
    if (cen.preparar) await cen.preparar(ctx);
    if (cen.estado) {
      await ctx.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)),
                              [STORE_KEY[cen.app], cen.estado]);
    }
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${PORT}/bolao/${cen.app}/`, { waitUntil: "load" });
    // ESPERA A CONDIÇÃO, NÃO O RELÓGIO.
    //
    // Era `waitForTimeout(1200)`. Sob a carga da verify (várias suítes de navegador em paralelo)
    // 1200ms não bastavam: o contador era medido antes da fonte carregar, as células ficavam mais
    // largas do que ficarão, e o gate acusava "contador quebrado em 4 linhas" numa UI correta.
    //
    // Espera TODAS as variantes que o cenário exige existirem e as fontes estarem prontas.
    await page.waitForFunction(precisa => {
      const vis = [...document.querySelectorAll(".count-grid")]
        .filter(g => g.getBoundingClientRect().height > 0 && g.children.length > 0);
      return precisa.every(n => vis.some(g => g.children.length === n));
    }, cen.precisa, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
    await page.waitForTimeout(300);
    const grids = await page.evaluate(PROBE);
    await ctx.close();
    medidos += grids.length;
    for (const g of grids) variantesMedidas.add(g.cells.length);

    // Um cenário que não produziu o contador que ele existe para produzir não afirma nada.
    await test(`${rotulo} renderiza as variantes ${cen.precisa.join("+")} células`, () => {
      const tem = grids.map(g => g.cells.length);
      for (const n of cen.precisa) {
        assert(tem.includes(n), `esperava um contador de ${n} células; renderizou [${tem.join(", ")}] ` +
          `— o cenário perdeu o alvo (fixture ou relógio não bate mais com o app)`);
      }
    });

    await test(`${rotulo} todas as células do contador numa única linha`, () => {
      for (const g of grids) {
        assert(g.linhas === 1,
          `contador quebrado em ${g.linhas} linhas (${g.cells.length} células): ` +
          g.cells.map(c => `"${c.t}"`).join(" ") +
          " — é assim que nasce a célula órfã que o Eduardo fotografou");
      }
    });

    await test(`${rotulo} nenhuma célula do contador estoura seu próprio box`, () => {
      for (const g of grids) {
        const est = g.cells.filter(c => c.overflow);
        assert(est.length === 0,
          `célula cortada: ${est.map(c => `"${c.t}" (${c.w}px)`).join(", ")} — ` +
          `caber numa linha não pode custar legibilidade`);
      }
    });
  }
}

await browser.close();
server.stop();

// Um gate que não mediu nada não afirma nada — falha em vez de passar calado.
if (medidos === 0) {
  console.log("\n  ✗ nenhum contador renderizado em nenhum app/largura — a suíte perdeu o alvo\n");
  process.exit(1);
}
// As duas variantes precisam ter sido medidas: a de 3 células é a do defeito original.
for (const n of [3, 4]) {
  if (!variantesMedidas.has(n)) {
    console.log(`\n  ✗ nenhum contador de ${n} células medido — a variante ${n === 3 ? "da célula órfã " : ""}ficou sem cobertura\n`);
    process.exit(1);
  }
}

console.log(`\n  ${pass} passed, ${fail} failed   (${medidos} contadores medidos)`);
if (fail) { console.log("\n✗ COUNTDOWN LAYOUT FAILED\n"); process.exit(1); }
console.log("\n✓ ALL CHECKS PASSED\n");
