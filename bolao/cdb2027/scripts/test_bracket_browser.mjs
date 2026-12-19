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
 *   mobile 390: a chave é ÁRVORE por padrão (bracket_view v1.1, Eduardo 2026-12-07: "sim, bracket
 *     no celular"): pílulas (toolbar, aria-current, setas); "Ver em lista" = abas por fase
 *     (tablist), uma fase visível; sem rolagem horizontal da página.
 *   mobile 320 / 375 / 430: todas as fases na árvore, alcançáveis rolando DENTRO do componente,
 *     controles >= 44px, propagação na árvore, "Ver palpites" somente leitura em árvore (375).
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
const PORT = 8337;   // único: ver bolao/scripts/test_harness_ports_unique.mjs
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

// ── mobile tree (bracket_view v1.1) helpers ──
// Everything the mobile assertions need, measured in the page in one go. `sel` = the bracket's
// host (or the .bkt itself).
const treeInfo = (page, sel) => page.locator(sel).first().evaluate(host => {
  const bkt = host.matches(".bkt") ? host : host.querySelector(".bkt");
  const tree = bkt.querySelector(".bkt-tree"), tr = tree.getBoundingClientRect();
  const nav = bkt.querySelector(".bkt-mnav"), nr = nav.getBoundingClientRect();
  return {
    mtree: bkt.classList.contains("is-mtree"), list: bkt.classList.contains("is-list"),
    snap: getComputedStyle(tree).scrollSnapType, overflowX: getComputedStyle(tree).overflowX,
    sw: tree.scrollWidth, cw: tree.clientWidth, sl: tree.scrollLeft,
    cols: [...tree.querySelectorAll(":scope > .bkt-col")].map(c => {
      const r = c.getBoundingClientRect();
      return { round: c.dataset.round, shown: !c.hidden && getComputedStyle(c).display !== "none",
        left: Math.round(r.left - tr.left), width: Math.round(r.width), cards: c.querySelectorAll(".bkt-match").length };
    }),
    pills: [...nav.querySelectorAll(".bkt-tab")].map(b => ({ text: b.textContent, current: b.getAttribute("aria-current"), role: b.getAttribute("role"), selected: b.getAttribute("aria-selected") })),
    barRole: bkt.querySelector(".bkt-tabs").getAttribute("role"), navShown: !nav.hidden && nr.height > 0,
    right: Math.max(bkt.getBoundingClientRect().right, nav.hidden ? 0 : nr.right, tr.right),
    pageOver: document.documentElement.scrollWidth - window.innerWidth, scrollX: window.scrollX, iw: window.innerWidth,
  };
});
// The component's scroller has settled with column i fully inside it and its pill aria-current.
async function settled(page, sel, i) {
  await page.waitForFunction(([s, k]) => {
    const host = document.querySelector(s), bkt = host.matches(".bkt") ? host : host.querySelector(".bkt");
    const tree = bkt.querySelector(".bkt-tree"), col = tree.querySelectorAll(":scope > .bkt-col")[k];
    const tr = tree.getBoundingClientRect(), r = col.getBoundingClientRect();
    const pill = bkt.querySelectorAll(".bkt-mnav .bkt-tab")[k];
    const sl = String(tree.scrollLeft), again = tree.dataset.testLastSl === sl;
    tree.dataset.testLastSl = sl;
    return again && r.left >= tr.left - 2 && r.right <= tr.right + 2 && pill.getAttribute("aria-current") === "true";
  }, [sel, i], { timeout: 5000, polling: 100 });
}
// Pills are the round navigation of the tree: tap one, wait for the (smooth) scroll to settle.
async function tapPill(page, sel, i) {
  await page.locator(sel).first().locator(".bkt-mnav .bkt-tab").nth(i).click();
  await settled(page, sel, i);
}
// No horizontal PAGE scroll: neither the document nor any part of the bracket past the viewport.
function assertNoPageHScroll(ti, where) {
  assert(ti.pageOver <= 0, `${where}: page scrollWidth exceeds the viewport by ${ti.pageOver}px`);
  assert(ti.right <= ti.iw + 1, `${where}: bracket reaches x=${ti.right} > ${ti.iw}`);
  assert(ti.scrollX === 0, `${where}: page scrolled sideways (scrollX ${ti.scrollX})`);
}
// Every enabled control of the bracket is a >= 44px touch target; inputs >= 16px (no iOS zoom).
const controlSizes = (page, sel) => page.locator(sel).first().evaluate(host => {
  const bkt = host.matches(".bkt") ? host : host.querySelector(".bkt");
  const bad = [];
  bkt.querySelectorAll(".bkt-goals:not(:disabled), .bkt-pick:not(:disabled), .bkt-mnav:not([hidden]) .bkt-tab, .bkt-mnav:not([hidden]) .bkt-viewtoggle").forEach(e => {
    const r = e.getBoundingClientRect(), fs = parseFloat(getComputedStyle(e).fontSize);
    if (r.height < 44 || r.width < 44) bad.push(`${e.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (e.matches("input") && fs < 16) bad.push(`${e.className} font ${fs}px`);
  });
  return { bad, inputs: bkt.querySelectorAll(".bkt-goals:not(:disabled)").length, picks: bkt.querySelectorAll(".bkt-pick:not(:disabled)").length };
});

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
    // D1 (revamp fase 2): o caminho em linguagem natural, não o id do confronto.
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Quem passar entre Exemplo 1 e Exemplo 2", `placeholder: ${await teamName(page, "inicial", "f2-1", "A")}`);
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

  // v1.1 (Eduardo 2026-12-07: "sim, bracket no celular"): a ÁRVORE é o padrão no celular — antes era
  // uma fase por vez atrás de abas. As asserções das abas continuam, na visão "Ver em lista".
  await test("mobile: a chave é árvore por padrão — 3 fases lado a lado no rolador do próprio componente", async () => {
    const ti = await treeInfo(page, '[data-block="inicial"] .bracket-host');
    assert(ti.mtree && !ti.list, "árvore não é o padrão no celular");
    assert(JSON.stringify(ti.cols.map(c => c.cards)) === "[4,2,1]" && ti.cols.every(c => c.shown), `colunas ${JSON.stringify(ti.cols)}`);
    assert(ti.cols[0].left < ti.cols[1].left && ti.cols[1].left < ti.cols[2].left, "fases não estão lado a lado");
    assert(ti.sw > ti.cw && /x/.test(ti.snap) && /mandatory/.test(ti.snap), `rolador ${ti.sw}/${ti.cw} ${ti.snap}`);
    assert(ti.navShown && ti.barRole === "toolbar" && JSON.stringify(ti.pills.map(p => p.current)) === '["true",null,null]', `pílulas ${JSON.stringify(ti.pills)}`);
    assert(ti.pills.every(p => p.role === null && p.selected === null), "pílulas da árvore não são abas");
    assertNoPageHScroll(ti, "390");
    const t5 = await treeInfo(page, '[data-block="fase-5"] .bracket-host');
    assert(t5.mtree && !t5.navShown && JSON.stringify(t5.cols.map(c => c.cards)) === "[2]", "bloco de uma fase: sem barra, coluna inteira");
  });
  await test("mobile árvore: setas/Home/End nas pílulas movem aria-current e rolam a chave", async () => {
    await blk(page, "inicial").locator(".bkt-mnav .bkt-tab").first().focus();
    await page.keyboard.press("ArrowRight");
    await settled(page, '[data-block="inicial"] .bracket-host', 1);
    await page.keyboard.press("End");
    await settled(page, '[data-block="inicial"] .bracket-host', 2);
    await page.keyboard.press("Home");
    await settled(page, '[data-block="inicial"] .bracket-host', 0);
  });

  await test("mobile: 'Ver em lista' = abas por fase, uma fase visível; setas trocam de fase", async () => {
    await blk(page, "inicial").locator(".bkt-viewtoggle").click();
    const tabs = blk(page, "inicial").locator('.bkt-tabs [role="tab"]');
    assert(await tabs.count() === 3 && await blk(page, "inicial").locator(".bkt-tabs").isVisible(), "tabs");
    const visible = await blk(page, "inicial").locator(".bkt-col").evaluateAll(cs => cs.filter(c => !c.hidden).length);
    assert(visible === 1, `visible cols ${visible}`);
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    assert(await tabs.nth(1).getAttribute("aria-selected") === "true", "arrow moved");
    await blk(page, "inicial").locator(".bkt-viewtoggle").click();
    const ti = await treeInfo(page, '[data-block="inicial"] .bracket-host');
    assert(ti.mtree && ti.cols.every(c => c.shown), "'Ver chave' não voltou para a árvore");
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

console.log("\ncdb2027 — chave em árvore no celular (320 / 375 / 430)\n");
for (const w of [320, 375, 430]) {
  const { ctx, page, errors, foreign } = await openPage({ width: w, height: 844 });
  await page.click("#exampleOn");
  await page.waitForSelector('[data-block="inicial"] .bkt-match');
  const host = '[data-block="inicial"] .bracket-host';

  await test(`${w}px: árvore com as 3 fases e 7 confrontos, barra de pílulas, sem rolagem horizontal da página`, async () => {
    const ti = await treeInfo(page, host);
    assert(ti.mtree && JSON.stringify(ti.cols.map(c => c.cards)) === "[4,2,1]" && ti.cols.every(c => c.shown), `colunas ${ti.cols.map(c => c.cards)}`);
    assert(ti.cols.every(c => c.width <= ti.cw), "fase mais larga que o rolador");
    assert(ti.pills.length === 3 && ti.navShown, "pílulas");
    assertNoPageHScroll(ti, `${w}`);
    assertNoPageHScroll(await treeInfo(page, '[data-block="fase-5"] .bracket-host'), `${w} fase-5`);
  });

  await test(`${w}px: cada fase alcançável pela pílula — rola a chave (nunca a página) e o 1º confronto fica na tela`, async () => {
    const vh = page.viewportSize().height;
    for (let i = 0; i < 3; i++) {
      await page.locator(host).evaluate(n => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - 260));
      await tapPill(page, host, i);
      await page.waitForTimeout(400);
      const ti = await treeInfo(page, host);
      assertNoPageHScroll(ti, `${w} pílula ${i}`);
      const first = await page.locator(`${host} .bkt-col[data-round="${ti.cols[i].round}"] .bkt-match`).first().boundingBox();
      assert(first && first.y >= 0 && first.y + first.height <= vh, `${ti.cols[i].round}: 1º confronto fora da tela ${JSON.stringify(first)}`);
    }
    await page.locator(host).evaluate(n => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - 260));
    await tapPill(page, host, 0);
  });

  await test(`${w}px: editável na árvore — todo controle >= 44px`, async () => {
    const cs = await controlSizes(page, host);
    assert(cs.picks === 8, `botões habilitados: ${cs.picks} (só a 1ª fase antes de escolher)`);
    assert(cs.bad.length === 0, cs.bad.join(", "));
  });

  await test(`${w}px: escolher na árvore propaga 1ª -> 2ª -> 3ª fase; placar do painel segue valendo`, async () => {
    await pick(page, "inicial", "f1-1", "A");
    await pick(page, "inicial", "f1-2", "B");
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Exemplo 1" && (await teamName(page, "inicial", "f2-1", "B")) === "Exemplo 4", "2ª fase");
    await pick(page, "inicial", "f2-1", "B");   // dentro do rolador, à direita
    assert((await teamName(page, "inicial", "f3-1", "A")) === "Exemplo 4", `3ª fase: ${await teamName(page, "inicial", "f3-1", "A")}`);
    await score(page, "inicial", "f1-1", "single", 0, 2);
    assert((await teamName(page, "inicial", "f2-1", "A")) === "Exemplo 2", "placar decidiu B");
    const cs = await controlSizes(page, host);
    assert(cs.bad.length === 0, `depois de propagar: ${cs.bad.join(", ")}`);
    assertNoPageHScroll(await treeInfo(page, host), `${w} depois de editar`);
  });
  await shot(page, `mobile-${w}-tree-edit`);

  if (w === 375) {
    await test("375px: chave somente leitura em 'Ver palpites' é árvore, nada editável, sem rolagem da página", async () => {
      for (const id of ["f1-1", "f1-2", "f1-3", "f1-4"]) await score(page, "inicial", id, "single", 2, 0);
      for (const id of ["f2-1", "f2-2", "f3-1"]) await score(page, "inicial", id, "single", 1, 0);
      for (const id of ["f5-1", "f5-2"]) { await score(page, "fase-5", id, "first", 1, 0); await score(page, "fase-5", id, "second", 0, 0); }
      await page.fill("#entryName", "Teste Celular"); await page.fill("#payerName", "Teste");
      await page.selectOption("#paymentMethod", "Zelle");
      await page.click("#saveEntry");
      await page.waitForSelector("#latestReceiptBox:not(.hidden)");
      await page.click('[data-section="ranking"]');
      await page.click("[data-rank-toggle]");
      const sel = "[data-rank-detail] .bkt";
      const ti = await treeInfo(page, sel);
      assert(ti.mtree && JSON.stringify(ti.cols.map(c => c.cards)) === "[4,2,1]", `árvore somente leitura ${ti.cols.map(c => c.cards)}`);
      assert(await page.locator("[data-rank-detail] .bkt-pick:not(:disabled)").count() === 0, "controle habilitado na leitura");
      await tapPill(page, sel, 2);
      assertNoPageHScroll(await treeInfo(page, sel), "375 somente leitura");
    });
    await shot(page, "mobile-375-readonly");
  }

  await test(`${w}px: zero requisição externa; nenhum erro de console`, async () => {
    assert(foreign.length === 0, `foreign: ${foreign.join(", ")}`);
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
  });
  await ctx.close();
}

await browser.close();
srv.stop();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
