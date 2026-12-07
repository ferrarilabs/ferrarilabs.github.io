/**
 * test_hero_boot_loading.mjs — BR2027: o hero não pisca "Próxima partida ainda não disponível"
 * no primeiro load.
 *
 * O defeito: o ticker de 1 s chama renderLiveCard() antes de fetchSchedule() (ou da 1ª observação
 * ao vivo) responder. Com `_schedule` ainda vazio, a política do hero (#246) cai em
 * SCHEDULE_UNKNOWN e o card afirmava "ainda não disponível" por ~1 s — mesmo com a próxima partida
 * a caminho. "Carregando" e "desconhecido" são estados diferentes; o hero passou a distingui-los.
 *
 * Cenários, com relógio FIXO (ctx.clock.install) e nada saindo da máquina:
 *   A. calendário PENDURADO: aos 1,5 s o hero está montado, diz "Carregando…" com aria-busy e
 *      NÃO diz "ainda não disponível"; passado o teto de 8 s ele volta a dizer a verdade.
 *   B. calendário vazio respondido: o hero diz "ainda não disponível" (comportamento anterior).
 *   C. calendário com partida futura: o hero mostra a próxima partida (comportamento anterior).
 *
 * Template: bolao/shared/scripts/test_hero_always_mounted.mjs (invariante: o hero sempre existe).
 *
 * Uso: node bolao/br2027/tests/test_hero_boot_loading.mjs
 */
import { launchChromium } from "../../cdb2026/scripts/visual/playwright_loader.mjs";
import { startStaticServer } from "../../scripts/static_server.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PORT = 8367; // único: ver bolao/scripts/test_harness_ports_unique.mjs
const AGORA = Date.parse("2027-03-10T15:00:00Z");
const H = 60 * 60 * 1000;
const iso = off => new Date(AGORA + off).toISOString();
const UNKNOWN = "ainda não disponível";

let pass = 0, fail = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function test(nome, fn) {
  try { await fn(); console.log(`  ✓ ${nome}`); pass++; }
  catch (e) { console.log(`  ✗ ${nome}\n      ${e.message}`); fail++; }
}

function snapshot(matches) {
  return JSON.stringify({
    schemaVersion: 1, competitionId: "bra.1", provider: "espn",
    generatedAt: iso(0), sourceUpdatedAt: iso(0), stale: false, staleReason: null,
    payloadHash: "fixture", matches,
  });
}

function evento({ id, offsetMs, homeTeam, awayTeam }) {
  return {
    id, date: iso(offsetMs), state: "pre", statusName: "STATUS_SCHEDULED",
    statusDescription: "pre", statusShortDetail: "", statusDetail: "",
    completed: false, homeTeam, awayTeam, homeTeamId: `${id}-h`, awayTeamId: `${id}-a`,
    homeScore: null, awayScore: null, homeWinner: null, awayWinner: null,
    venue: "Estádio Fixture", city: "Cidade Fixture", clockSec: null, clockStr: "", period: null, details: [],
  };
}

/** `body === null` pendura a resposta (fetch nunca resolve), simulando rede lenta no 1º load. */
async function abrir(browser, body) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, serviceWorkers: "block" });
  await ctx.clock.install({ time: AGORA });
  await ctx.route(u => !u.href.startsWith(`http://localhost:${PORT}/`), r => r.abort());
  await ctx.route("**/data/espn-*.json*", async route => {
    if (body === null) return; // nunca responde
    await route.fulfill({ status: 200, contentType: "application/json", body });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/bolao/br2027/`, { waitUntil: "domcontentloaded", timeout: 20000 });
  return { ctx, page, errors };
}

const hero = page => page.evaluate(() => {
  const c = document.getElementById("liveMatchCard");
  return {
    mounted: !!c && !c.classList.contains("hidden"),
    text: c ? c.textContent.replace(/\s+/g, " ").trim() : "",
    busy: !!(c && c.querySelector('[aria-busy="true"]')),
    boot: c ? c.dataset.heroBoot || "" : "",
  };
});

const server = await startStaticServer(PORT, ROOT);
const browser = await launchChromium();
console.log("\nBR2027 — hero no primeiro load (sem flash de 'ainda não disponível')\n");

try {
  {
    const { ctx, page, errors } = await abrir(browser, null);
    await page.clock.runFor(1500);
    const h = await hero(page);
    await test("A. calendário pendurado, t=1,5 s: hero montado", () => assert(h.mounted, JSON.stringify(h)));
    await test("A. calendário pendurado, t=1,5 s: NÃO afirma 'ainda não disponível'",
      () => assert(!h.text.includes(UNKNOWN), `hero: "${h.text}"`));
    await test("A. calendário pendurado, t=1,5 s: diz 'Carregando…' com aria-busy",
      () => assert(h.text.includes("Carregando") && h.busy && h.boot === "loading", JSON.stringify(h)));
    await page.clock.runFor(8000);
    const depois = await hero(page);
    await test("A. passado o teto de 8 s: hero volta a dizer a verdade, sem aria-busy",
      () => assert(depois.mounted && depois.text.includes(UNKNOWN) && !depois.busy && depois.boot === "resolved",
        JSON.stringify(depois)));
    await test("A. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
  {
    const { ctx, page, errors } = await abrir(browser, snapshot([]));
    await page.waitForFunction(() => document.getElementById("liveMatchCard")?.dataset.heroBoot === "resolved",
      null, { timeout: 15000 }).catch(() => {});
    await page.clock.runFor(1100);
    const h = await hero(page);
    await test("B. calendário vazio respondido: 'ainda não disponível' (comportamento anterior)",
      () => assert(h.mounted && h.text.includes(UNKNOWN) && !h.busy, JSON.stringify(h)));
    await test("B. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
  {
    const body = snapshot([evento({ id: "fixture-h1", offsetMs: 26 * H,
      homeTeam: "Fixture FC Alpha", awayTeam: "Fixture FC Beta" })]);
    const { ctx, page, errors } = await abrir(browser, body);
    await page.waitForFunction(() => document.getElementById("liveMatchCard")?.dataset.heroBoot === "resolved",
      null, { timeout: 15000 }).catch(() => {});
    await page.clock.runFor(1100);
    const h = await hero(page);
    await test("C. calendário com partida futura: hero mostra a próxima partida",
      () => assert(h.mounted && h.text.includes("Fixture FC Alpha") && !h.text.includes(UNKNOWN) && !h.busy,
        JSON.stringify(h)));
    await test("C. sem erro de página", () => assert(!errors.length, errors.join(" | ")));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
console.log(fail ? "✗ BR2027 HERO BOOT LOADING FAILED" : "✓ BR2027 HERO BOOT LOADING OK");
process.exit(fail ? 1 : 0);
