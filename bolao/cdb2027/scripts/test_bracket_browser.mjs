#!/usr/bin/env node
/**
 * cdb2027 — a CHAVE no navegador REAL, desktop e mobile.
 *
 * Lição do CDB2026 (test_bracket_browser.mjs): um gate de unidade concordava com o núcleo enquanto
 * a página mostrava "undefined". Aqui o app é dirigido como um participante:
 *
 *   desktop 1366: 9 fases "aguardando sorteio" -> confrontos de EXEMPLO -> a chave do bloco
 *     inicial abre de uma vez (1ª, 2ª e 3ª fase lado a lado) e a 5ª fase em bloco próprio ->
 *     jogo único tem UMA perna, ida e volta tem DUAS -> clicar quem avança propaga -> placar
 *     decisivo decide e propaga (foco preservado) -> empate pede pênaltis pela chave -> mudar um
 *     vencedor anterior APAGA o palpite seguinte (anunciado) -> salvar bloqueado incompleto ->
 *     salvar -> comprovante + ranking + "Ver palpites" somente leitura com os placares ->
 *     admin grava resultado e trava o classificado -> Jogos mostra -> troca de idioma.
 *   mobile 390: abas por fase (tablist), uma fase visível, sem rolagem horizontal da página.
 *   ambos: zero requisição fora do servidor local; nenhum erro de console.
 *
 * Run: node bolao/cdb2027/scripts/test_bracket_browser.mjs
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "../../scripts/static_server.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const PORT = 8327;   // único: ver bolao/scripts/test_harness_ports_unique.mjs
const URL_APP = `http://127.0.0.1:${PORT}/bolao/cdb2027/`;
const SHOTS = process.env.CDB2027_SHOTS_DIR || "";

let pass = 0, fail = 0;
async function test(n, f) {
  try { await f(); console.log(`  ✓ ${n}`); pass++; }
  catch (e) { console.log(`  ✗ ${n}\n      ${e.message.split("\n")[0]}`); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const srv = await startStaticServer(PORT, RAIZ);
const browser = await chromium.launch();

async function openPage(viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [], foreign = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/frame-ancestors/.test(m.text())) errors.push(m.text()); });
  page.on("request", r => { if (!r.url().startsWith(`http://127.0.0.1:${PORT}/`) && !r.url().startsWith("data:")) foreign.push(r.url()); });
  page.on("dialog", d => d.accept());
  await page.goto(URL_APP);
  await page.waitForSelector("#phaseStatus .phase-row");
  return { ctx, page, errors, foreign };
}
const blk = (page, b) => page.locator(`[data-block="${b}"]`);
const card = (page, b, id) => blk(page, b).locator(`.bkt-match[data-match="${id}"]`);
const teamName = (page, b, id, side) => card(page, b, id).locator(`.bkt-team[data-side="${side}"] .bkt-pick__name`).textContent();
const pick = (page, b, id, side) => card(page, b, id).locator(`.bkt-team[data-side="${side}"] .bkt-pick`).click();
const legInput = (page, b, id, leg, g) => blk(page, b).locator(`.score-panel [data-tie="${id}"] [data-leg="${leg}"] input[data-g="${g}"]`);
async function score(page, b, id, leg, h, a) {
  await legInput(page, b, id, leg, "goalsHome").fill(String(h));
  await legInput(page, b, id, leg, "goalsAway").fill(String(a));
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); }

console.log("\ncdb2027 — chave no navegador (desktop)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 1366, height: 900 });

  await test("vazio: 9 fases aguardando sorteio, nenhuma chave, salvar desabilitado", async () => {
    assert(await page.locator("#phaseStatus .phase-row").count() === 9, "9 phase rows");
    assert(await page.locator('#phaseStatus [data-state="WAITING_FOR_OFFICIAL_DRAW"]').count() === 9, "all waiting");
    assert(await page.locator("#blocksMount .block-card").count() === 0, "no block");
    assert(await page.locator("#saveEntry").isDisabled(), "save disabled");
  });

  await page.click("#exampleOn");
  await page.waitForSelector('[data-block="inicial"] .bkt-match');
  await shot(page, "desktop-example");

  await test("exemplo: bloco inicial abre 1ª+2ª+3ª fase de uma vez (colunas lado a lado); 5ª fase em bloco próprio", async () => {
    const xs = await blk(page, "inicial").locator(".bkt-col").evaluateAll(cs => cs.map(c => Math.round(c.getBoundingClientRect().left)));
    assert(xs.length === 3 && xs[0] < xs[1] && xs[1] < xs[2], `columns ${xs}`);
    assert(await blk(page, "fase-5").locator(".bkt-match").count() === 2, "fase-5 ties");
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Vencedor de f1-1", `placeholder: ${await teamName(page, "inicial", "f2-1", "A")}`);
    assert(await page.locator('#phaseStatus [data-state="PICKS_OPEN"]').count() === 4, "4 open phases");
  });

  await test("forma: jogo único = 1 perna 'Jogo único'; ida e volta = 'Ida' + 'Volta'", async () => {
    const one = blk(page, "inicial").locator('.score-panel [data-tie="f1-1"] .leg-row');
    assert(await one.count() === 1 && /Jogo único/.test(await one.textContent()), "single leg");
    const two = blk(page, "fase-5").locator('.score-panel [data-tie="f5-1"] .leg-row');
    assert(await two.count() === 2, "two legs");
    assert(/Ida/.test(await two.nth(0).textContent()) && /Volta/.test(await two.nth(1).textContent()), "labels");
  });

  await test("clicar quem avança propaga para a fase seguinte", async () => {
    await pick(page, "inicial", "f1-1", "A");
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Exemplo 1", "propagated");
  });

  await test("placar decisivo decide e propaga; foco fica no campo", async () => {
    await score(page, "inicial", "f1-1", "single", 0, 2);
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Exemplo 2", "score decided B");
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.dataset.g);
    assert(focused === "goalsAway", `focus on ${focused}`);
    assert(/Exemplo 2 avança pelo placar/.test(await blk(page, "inicial").locator('[data-tie="f1-1"] .score-note').textContent()), "note");
  });

  await test("empate pede pênaltis pela chave; clicar o time resolve", async () => {
    await score(page, "inicial", "f1-2", "single", 1, 1);
    assert(/pênaltis/.test(await blk(page, "inicial").locator('[data-tie="f1-2"] .score-note').textContent()), "asks penalties");
    await pick(page, "inicial", "f1-2", "B");
    assert(/Exemplo 4 avança nos pênaltis/.test(await blk(page, "inicial").locator('[data-tie="f1-2"] .score-note').textContent()), "pens note");
    assert((await teamName(page, "inicial", "f2-1", "B")) === "Exemplo 4", "propagated");
  });

  await test("mudar um vencedor anterior APAGA o palpite seguinte e anuncia", async () => {
    await pick(page, "inicial", "f2-1", "A");                 // Exemplo 2 avança na 2ª fase
    await score(page, "inicial", "f1-1", "single", 3, 0);     // agora Exemplo 1 vence a 1ª fase
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Exemplo 1", "new team");
    assert(await card(page, "inicial", "f2-1").locator('.bkt-team[data-side="A"] .bkt-pick').getAttribute("aria-pressed") === "false", "pick cleared");
    assert(/removid/.test(await page.locator("#entryStatus").textContent() + await blk(page, "inicial").locator(".bkt-status").textContent()), "announced");
  });

  await test("salvar com confrontos faltando é bloqueado", async () => {
    await page.fill("#entryName", "Teste #1"); await page.fill("#payerName", "Teste");
    await page.selectOption("#paymentMethod", "Zelle");
    await page.click("#saveEntry");
    await page.waitForSelector(".bolao-toast.error");
    assert(await page.locator("#rankingList .rank-row").count() === 0, "nothing saved");
  });

  await test("preencher tudo (inclusive ida e volta) e salvar: comprovante + ranking", async () => {
    for (const id of ["f1-3", "f1-4"]) await score(page, "inicial", id, "single", 2, 0);
    for (const id of ["f2-1", "f2-2", "f3-1"]) await score(page, "inicial", id, "single", 1, 0);
    for (const id of ["f5-1", "f5-2"]) { await score(page, "fase-5", id, "first", 1, 0); await score(page, "fase-5", id, "second", 0, 0); }
    assert((await page.locator("#progressText").textContent()) === "9/9", await page.locator("#progressText").textContent());
    await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    assert(/CDB27-/.test(await page.locator("#latestReceiptBox").textContent()), "receipt code");
  });
  await shot(page, "desktop-saved");

  await test("ranking: linha da entrada; 'Ver palpites' mostra a chave somente leitura com os placares", async () => {
    await page.click('[data-section="ranking"]');
    assert(await page.locator("#rankingList .rank-row").count() === 1, "one row");
    await page.click("[data-rank-toggle]");
    const detail = page.locator("[data-rank-detail]");
    assert(await detail.locator(".bkt.is-readonly").count() === 2, "two read-only blocks");
    assert(/Jogo único 3×0/.test(await detail.locator('.bkt-match[data-match="f1-1"] .bkt-annot').textContent()), "single leg summary");
    assert(/Ida 1×0 · Volta 0×0/.test(await detail.locator('.bkt-match[data-match="f5-1"] .bkt-annot').textContent()), "two-leg summary");
  });

  await test("admin (local): gravar jogo único e travar; Jogos mostra placar e classificado; ranking pontua", async () => {
    await page.click('[data-section="admin"]');
    const row = page.locator('#adminArea .admin-result[data-tie="f1-1"][data-leg="single"]');
    await row.locator('[data-r="goalsHome"]').fill("3"); await row.locator('[data-r="goalsAway"]').fill("0");
    await row.locator('[data-r="final"]').check();
    await row.locator("[data-save-leg]").click();
    const lock = page.locator('#adminArea .admin-lock[data-tie="f1-1"]');
    await lock.locator('[data-r="side"]').selectOption("A");
    await lock.locator("[data-lock]").click();
    await page.click('[data-section="games"]');
    const g = page.locator('[data-games-phase="fase-1"] [data-tie="f1-1"]');
    assert(/3 × 0/.test(await g.textContent()) && /Exemplo 1 classificado/.test(await g.textContent()), await g.textContent());
    await page.click('[data-section="ranking"]');
    assert((await page.locator("#rankingList .ranking-row__score").first().textContent()).trim() === "15", "10 exact + 5 qualified");
  });

  await test("idioma: en-US troca nomes de fase e da chave", async () => {
    await page.click('[data-section="entry"]');
    await page.click('[data-lang="en-US"]');
    assert(/Round 1/.test(await page.locator("#phaseStatus").textContent()), "phase names");
    assert(/Single match/.test(await blk(page, "inicial").locator('.score-panel [data-tie="f2-1"]').textContent()), "leg label");
    await page.click('[data-lang="pt-BR"]');
  });

  await test("zero requisição externa; nenhum erro de console", async () => {
    assert(foreign.length === 0, `foreign: ${foreign.join(", ")}`);
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
  });
  await ctx.close();
}

console.log("\ncdb2027 — chave no navegador (mobile)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 390, height: 844 });
  await page.click("#exampleOn");
  await page.waitForSelector('[data-block="inicial"] .bkt-match');
  await shot(page, "mobile-example");

  await test("mobile: abas por fase, uma fase visível; setas trocam de fase", async () => {
    const tabs = blk(page, "inicial").locator('.bkt-tabs [role="tab"]');
    assert(await tabs.count() === 3 && await blk(page, "inicial").locator(".bkt-tabs").isVisible(), "tabs");
    const visible = await blk(page, "inicial").locator(".bkt-col").evaluateAll(cs => cs.filter(c => !c.hidden).length);
    assert(visible === 1, `visible cols ${visible}`);
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    assert(await tabs.nth(1).getAttribute("aria-selected") === "true", "arrow moved");
  });

  await test("mobile: placar no painel funciona e não há rolagem horizontal da página", async () => {
    await score(page, "inicial", "f1-1", "single", 2, 1);
    assert(/Exemplo 1 avança/.test(await blk(page, "inicial").locator('[data-tie="f1-1"] .score-note').textContent()), "note");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(over <= 1, `page overflows by ${over}px`);
  });

  await test("mobile: zero requisição externa; nenhum erro de console", async () => {
    assert(foreign.length === 0, `foreign: ${foreign.join(", ")}`);
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
  });
  await ctx.close();
}

await browser.close();
srv.stop();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
