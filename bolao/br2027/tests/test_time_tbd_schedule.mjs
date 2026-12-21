/**
 * test_time_tbd_schedule.mjs — BR2027: jogos da TABELA BÁSICA da CBF (data prevista, horário a
 * definir) aparecem no dia certo e não congelam o prazo.
 *
 * O defeito que isto fecha (2026-12-21): o importador grava jogo sem horário com `date` só com o
 * dia ("2027-01-27") e `timeTbd: true`. O app fazia `new Date("2027-01-27")` = meia-noite UTC =
 * 26/01 às 21:00 em Brasília: o jogo aparecia no DIA ANTERIOR, com um horário inventado, e
 * freezeSeasonCutoff() congelava o prazo em 26/01 às 20:00 — antes do prazo real (27/01 12:00).
 *
 * Cenários (relógio fixo, nada sai da máquina):
 *   A. só jogos sem horário (1ª rodada) + um jogo com horário na 5ª: o hero mostra
 *      "1ª rodada · 27/01 ou 28/01 · Horário a definir" sem contador; a lista agrupa pela rodada
 *      e diz "A definir"; nenhum "21:00"; o prazo NÃO é congelado (vale C.cutoffIso).
 *   B. controle: o mesmo calendário com horário real congela o prazo em kickoff − 1 h
 *      (prova que o cenário A mede algo).
 *   C. jogo com horário e jogo sem horário no MESMO dia: não congela (o sem horário pode ser antes).
 *
 * Uso: node bolao/br2027/tests/test_time_tbd_schedule.mjs
 */
import { launchChromium } from "../../cdb2026/scripts/visual/playwright_loader.mjs";
import { startStaticServer } from "../../scripts/static_server.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PORT = 8373; // único: ver bolao/scripts/test_harness_ports_unique.mjs
const AGORA = Date.parse("2026-12-22T15:00:00Z");

let pass = 0, fail = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function test(nome, fn) {
  try { await fn(); console.log(`  ✓ ${nome}`); pass++; }
  catch (e) { console.log(`  ✗ ${nome}\n      ${e.message}`); fail++; }
}

function jogo({ id, date, round, homeTeam, awayTeam, tbd = false, dateWindow }) {
  return {
    id, date, state: "pre", statusName: "STATUS_SCHEDULED", statusDescription: "Scheduled",
    statusShortDetail: "", statusDetail: "", completed: false, homeTeam, awayTeam,
    homeTeamId: null, awayTeamId: null, homeScore: null, awayScore: null, homeWinner: null, awayWinner: null,
    venue: "", city: "", clockSec: null, clockStr: "", period: null, details: [],
    round, timeTbd: tbd, ...(dateWindow ? { dateWindow } : {}),
  };
}
const snapshot = matches => JSON.stringify({
  schemaVersion: 1, competitionId: "bra.1", provider: "cbf", generatedAt: "2026-12-21T15:00:00Z",
  sourceUpdatedAt: "2026-12-21T15:00:00Z", stale: false, staleReason: null, payloadHash: "fixture", matches,
});
const R1 = (tbd) => [
  jogo({ id: "cbf-2027-001", round: 1, homeTeam: "Fluminense", awayTeam: "Mirassol",
    ...(tbd ? { date: "2027-01-27", tbd: true, dateWindow: "27/01 ou 28/01" } : { date: "2027-01-27T22:00Z" }) }),
  jogo({ id: "cbf-2027-002", round: 1, homeTeam: "Vasco da Gama", awayTeam: "Corinthians",
    ...(tbd ? { date: "2027-01-27", tbd: true, dateWindow: "27/01 ou 28/01" } : { date: "2027-01-27T23:30Z" }) }),
];
const R5 = jogo({ id: "cbf-2027-041", round: 5, date: "2027-03-10T22:00Z", homeTeam: "Fluminense", awayTeam: "Grêmio" });

async function abrir(browser, body) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
  await ctx.clock.install({ time: AGORA });
  await ctx.route(u => !u.href.startsWith(`http://localhost:${PORT}/`), r => r.abort());
  await ctx.route("**/data/espn-*.json*", route =>
    route.fulfill({ status: 200, contentType: "application/json", body }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/bolao/br2027/`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await page.waitForFunction(() => document.querySelector("#gamesList .game-date-header"), null, { timeout: 15000 });
  await page.clock.runFor(1100);
  return { ctx, page, errors };
}

const ler = page => page.evaluate(() => {
  const txt = el => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const hero = document.getElementById("liveMatchCard");
  const st = JSON.parse(localStorage.getItem(window.BR2027_CONFIG.storeKey) || "{}");
  return {
    hero: txt(hero),
    heroCountdown: !!hero?.querySelector(".count-grid"),
    headers: [...document.querySelectorAll("#gamesList .game-date-header")].map(txt),
    list: txt(document.getElementById("gamesList")),
    cutoffAt: st.cutoffAt || null,
  };
});

const server = await startStaticServer(PORT, ROOT);
const browser = await launchChromium();
console.log("\nBR2027 — tabela básica (horário a definir)\n");

try {
  {
    const { ctx, page, errors } = await abrir(browser, snapshot([...R1(true), R5]));
    const v = await ler(page);
    await test("A. hero: próxima partida da 1ª rodada com a janela da CBF e 'Horário a definir'",
      () => assert(v.hero.includes("Fluminense") && v.hero.includes("1ª rodada · 27/01 ou 28/01 · Horário a definir"), v.hero));
    await test("A. hero: sem contador regressivo para horário inventado", () => assert(!v.heroCountdown, v.hero));
    await test("A. lista: 1ª rodada agrupada pela rodada, antes da 5ª",
      () => assert(v.headers[0] === "1ª rodada · 27/01 ou 28/01 · Horário a definir" && v.headers.length === 2, JSON.stringify(v.headers)));
    await test("A. lista: 'A definir' e nenhum '21:00' (meia-noite UTC lida como horário)",
      () => assert(v.list.includes("A definir") && !v.list.includes("21:00"), v.list.slice(0, 300)));
    await test("A. prazo NÃO congelado a partir de jogo sem horário nem do jogo de março",
      () => assert(v.cutoffAt === null, `cutoffAt=${v.cutoffAt}`));
    await test("A. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await abrir(browser, snapshot([...R1(false), R5]));
    const v = await ler(page);
    await test("B. controle: com horário real o prazo congela em kickoff − 1 h",
      () => assert(v.cutoffAt === "2027-01-27T21:00:00.000Z", `cutoffAt=${v.cutoffAt}`));
    await test("B. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
  {
    const misto = [jogo({ id: "cbf-2027-001", round: 1, date: "2027-01-27T13:00Z", homeTeam: "Fluminense", awayTeam: "Mirassol" }),
      R1(true)[1], R5];
    const { ctx, page, errors } = await abrir(browser, snapshot(misto));
    const v = await ler(page);
    await test("C. jogo com horário + jogo sem horário no mesmo dia: não congela",
      () => assert(v.cutoffAt === null, `cutoffAt=${v.cutoffAt}`));
    await test("C. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
console.log(fail ? "✗ BR2027 TIME TBD FAILED" : "✓ BR2027 TIME TBD OK");
process.exit(fail ? 1 : 0);
