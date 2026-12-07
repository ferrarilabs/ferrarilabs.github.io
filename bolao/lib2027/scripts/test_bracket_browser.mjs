#!/usr/bin/env node
/**
 * lib2027 — the app in a REAL browser, desktop and mobile.
 *
 * Why: the cdb2026 lesson (test_bracket_browser.mjs) — a unit gate agreed with the engine while
 * the page rendered "undefined". This drives the real page like a participant and the operator:
 *
 *   desktop 1366: nothing drawn -> no preliminary window exists, every window "aguardando
 *     sorteio", save disabled, registration NOT open yet (the pool starts at the group stage —
 *     Eduardo, 2026-12-03) -> operator loads the group example -> registration open until 1h
 *     before matchday 1, six group rounds open, the bracket NOT pickable at registration -> save
 *     blocked while incomplete -> simulator + save (local entry, LIB27 code, 96 group picks) ->
 *     knockout example: registration closed, the existing entry is edited ->
 *     bracket clicks propagate -> a leg score that contradicts the click flips the qualifier and
 *     rebuilds the next tie -> simulator + save: the final pick has ONLY the single leg (R1) ->
 *     everything played: podium + prize banner, read-only bracket in "Ver palpites" -> EN-US.
 *   mobile 390: round tabs, leg rows and group rows without horizontal page scroll.
 *   both: zero runtime errors, zero requests to any origin but the local static server.
 *
 * Set LIB2027_SHOTS_DIR=<dir> to also write screenshots (never into the repo by default).
 * Run: node bolao/lib2027/scripts/test_bracket_browser.mjs
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "../../scripts/static_server.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const PORT = 8327;   // único: ver bolao/scripts/test_harness_ports_unique.mjs
const URL_APP = `http://127.0.0.1:${PORT}/bolao/lib2027/`;
const SHOTS = process.env.LIB2027_SHOTS_DIR || "";
const KEY = "bolao_lib_2027_preview_state";

// Instante fixo de todos os contextos: antes da abertura da temporada 2027 (nenhuma janela real do calendário de 2027 começou).
const AGORA = new Date("2026-12-01T12:00:00-03:00");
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
  // Relógio FIXO (mesmo padrão de bolao/scripts/audit_countdown_layout.mjs, #876): sem ele a suíte
  // dependia da data real e quebraria sozinha quando nenhuma janela real do calendário de 2027 começou.
  await ctx.clock.install({ time: AGORA });
  const page = await ctx.newPage();
  const errors = [], foreign = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    // Same benign CSP-in-<meta> notice the golden master (copa2026) emits for frame-ancestors.
    if (m.type() === "error" && !/frame-ancestors/.test(m.text())) errors.push(m.text());
  });
  page.on("request", r => { if (!r.url().startsWith(`http://127.0.0.1:${PORT}/`) && !r.url().startsWith("data:")) foreign.push(r.url()); });
  page.on("dialog", d => d.accept());
  await page.goto(URL_APP);
  await page.waitForSelector('[data-window="grupos-1"]');
  return { ctx, page, errors, foreign };
}
const win = (page, w) => page.locator(`[data-window="${w}"]`);
const stored = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || "null"), KEY);
async function loadExample(page, kind) {
  await page.click('[data-section="admin"]');
  await page.click(`[data-example="${kind}"]`);
  await page.click('[data-section="entry"]');
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); }
const card = (page, id) => page.locator(`#bracketMount [data-match="${id}"]`);
const teamText = (page, id, side) => card(page, id).locator(`.bkt-team[data-side="${side}"] .bkt-pick__name`).textContent();

console.log("\nlib2027 — navegador (desktop)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 1366, height: 900 });

  await test("nothing drawn: 7 windows (6 group rounds + bracket), NO preliminary window, save disabled, registration not open yet", async () => {
    const ws = await page.locator("[data-window]").evaluateAll(ws => ws.map(w => [w.dataset.window, w.dataset.state]));
    assert(ws.length === 7 && ws.every(([, s]) => s === "WAITING_FOR_OFFICIAL_DRAW"), `windows ${JSON.stringify(ws)}`);
    assert(!ws.some(([w]) => /^fase-/.test(w)), "a preliminary window is rendered");
    assert(await page.locator("#saveEntry").isDisabled(), "save enabled with nothing open");
    assert(/Inscrições ainda não abertas/.test(await page.textContent("#registrationLine")), "registration line");
    assert(await page.locator("#identityFields").isHidden(), "new-entry form must be hidden before the group stage");
  });
  await shot(page, "desktop-empty");

  await test("admin offers only group-stage and knockout draws/examples (no preliminaries)", async () => {
    await page.click('[data-section="admin"]');
    const opts = await page.locator("#drawPhase option").evaluateAll(os => os.map(o => o.value));
    assert(JSON.stringify(opts) === '["grupos","mata-mata"]', `draw targets ${opts}`);
    const ex = await page.locator("[data-example]").evaluateAll(bs => bs.map(b => b.dataset.example));
    assert(JSON.stringify(ex) === '["groups","knockout","done"]', `examples ${ex}`);
    await page.click('[data-section="entry"]');
  });

  await loadExample(page, "groups");
  await test("group example: registration open until 1h before matchday 1; six rounds open; bracket NOT pickable yet", async () => {
    assert(/Inscrições abertas até/.test(await page.textContent("#registrationLine")), "registration should be open");
    assert(await page.locator("#identityFields").isVisible(), "new-entry form visible");
    for (let r = 1; r <= 6; r++) assert((await win(page, "grupos-" + r).getAttribute("data-state")) === "PICKS_OPEN", `round ${r}`);
    assert((await win(page, "mata-mata").getAttribute("data-state")) === "WAITING_FOR_OFFICIAL_DRAW", "bracket must wait for the R16 draw");
    assert((await page.locator("#bracketMount").count()) === 0, "bracket mounted at registration");
    assert((await page.textContent("#progressText")) === "0/96", `progress ${await page.textContent("#progressText")}`);
  });

  await test("save is blocked while a group pick is missing and without identity (nothing stored)", async () => {
    const w = win(page, "grupos-1");
    await w.locator('input[data-gm="A1-1"][data-side="H"]').fill("2");
    await w.locator('input[data-gm="A1-1"][data-side="A"]').fill("1");
    await page.click("#saveEntry");
    const st = await stored(page);
    assert(!st || st.entries.length === 0, "saved while incomplete");
  });

  await test("simulator + save: local entry with LIB27 code and the 96 group picks", async () => {
    await page.click("#smartPick");
    assert((await page.textContent("#progressText")) === "96/96", `progress ${await page.textContent("#progressText")}`);
    const w = win(page, "grupos-1");
    await w.locator('input[data-gm="A1-1"][data-side="H"]').fill("2");
    await w.locator('input[data-gm="A1-1"][data-side="A"]').fill("1");
    await page.fill("#entryName", "Teste Libertadores");
    await page.fill("#payerName", "Fixture");
    await page.selectOption("#paymentMethod", "Zelle");
    await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    assert(/LIB27-[0-9A-F]{8}/.test(await page.textContent("#latestReceiptBox")), "receipt code");
    const st = await stored(page);
    const e = st.entries[0];
    assert(st.entries.length === 1 && e.diagnostics.preview === true, "local entry");
    assert(Object.keys(e.picks.groupMatches).length === 96 && Object.keys(e.picks.ties).length === 0, "96 group picks, no tie picks");
    assert(e.picks.groupMatches["A1-1"].goalsHome === 2 && e.picks.groupMatches["A1-1"].goalsAway === 1, "A1-1 pick");
  });
  await shot(page, "desktop-groups");

  await loadExample(page, "knockout");
  await test("knockout example: registration closed (no late entry), existing entry selectable, bracket window open", async () => {
    assert(/Inscrições encerradas/.test(await page.textContent("#registrationLine")), "registration should be closed");
    await page.selectOption("#entrySelect", "");
    assert(await page.locator("#identityFields").isHidden(), "new-entry form must be hidden (no late entry)");
    assert(await page.locator("#entryHead .preview-note").isVisible(), "registration-closed note for a new entry");
    const id = (await stored(page)).entries[0].id;
    await page.selectOption("#entrySelect", id);
    assert((await win(page, "mata-mata").getAttribute("data-state")) === "PICKS_OPEN", "knockout window");
    assert((await page.locator("#bracketMount [data-match]").count()) === 15, "15 ties in the bracket");
  });

  await test("bracket clicks propagate to the quarter-final and the leg panel follows", async () => {
    await card(page, "O1").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await card(page, "O2").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    const a = await teamText(page, "O1", "A");
    assert((await teamText(page, "Q1", "A")) === a, `Q1 side A ${await teamText(page, "Q1", "A")} != ${a}`);
    assert(await page.locator('#koLegs input[data-tie="Q1"]').count() === 4, "Q1 leg inputs appear");
  });

  await test("a leg score that contradicts the click flips the qualifier and rebuilds the next tie", async () => {
    const b = await teamText(page, "O1", "B");
    const legs = page.locator("#koLegs");
    await legs.locator('input[data-tie="O1"][data-leg="first"][data-side="A"]').fill("0");
    await legs.locator('input[data-tie="O1"][data-leg="first"][data-side="B"]').fill("2");
    await legs.locator('input[data-tie="O1"][data-leg="second"][data-side="A"]').fill("1");
    await legs.locator('input[data-tie="O1"][data-leg="second"][data-side="B"]').fill("0");
    assert((await teamText(page, "Q1", "A")) === b, "Q1 side A should now be the O1 side-B club");
    assert((await card(page, "O1").locator('.bkt-team[data-side="B"] .bkt-pick').getAttribute("aria-pressed")) === "true", "O1 B pressed");
    assert(new RegExp(b).test(await legs.locator('[data-tie-card="Q1"]').textContent()), "leg panel rebuilt with the new club");
  });

  await test("simulator + save: 15 knockout picks; the final pick has ONLY the single leg (R1)", async () => {
    await page.click("#smartPick");
    assert((await page.textContent("#progressText")) === "15/15", `progress ${await page.textContent("#progressText")}`);
    assert(/Seu campeão/.test(await page.textContent("#championPreview")), "champion preview");
    await page.click("#saveEntry");
    const e = (await stored(page)).entries[0];
    const ko = ["O1", "O2", "O3", "O4", "O5", "O6", "O7", "O8", "Q1", "Q2", "Q3", "Q4", "S1", "S2", "F"];
    assert(ko.every(id => e.picks.ties[id]), "missing knockout picks");
    assert(JSON.stringify(Object.keys(e.picks.ties.F.legs)) === '["single"]', `final legs ${Object.keys(e.picks.ties.F.legs)}`);
    assert(e.picks.groupMatches["A1-1"].goalsHome === 2 && e.picks.groupMatches["A1-1"].goalsAway === 1, "closed group pick kept");
  });
  await shot(page, "desktop-bracket");

  await test("everything played: paid entry -> podium + prize banner; read-only bracket in 'Ver palpites'", async () => {
    await loadExample(page, "done");
    await page.click('[data-section="admin"]');
    await page.locator("[data-paid]").first().check();
    await page.click('[data-section="ranking"]');
    await page.waitForSelector("#podiumBanner:not(.hidden)");
    // one paid entry: pot US$5, 1st place = 70% (CDB2026 finalPodiumPayouts: no 2nd/3rd entry, no 2nd/3rd prize)
    const banner = await page.textContent("#podiumBanner");
    assert(/\$3\.50/.test(banner), `70% of US$5 to the only paid entry: ${banner.replace(/\s+/g, " ")}`);
    await page.click("[data-rank-toggle]");
    const ro = page.locator("[data-rank-detail] .bkt");
    assert(await ro.isVisible(), "read-only bracket not shown");
    assert(await ro.locator(".bkt-pick").first().isDisabled(), "read-only bracket must be disabled");
    assert((await page.locator("[data-rank-detail] .picks-table tbody tr").count()) > 20, "picks table");
  });
  await shot(page, "desktop-ranking");

  await test("games: single-match final shows ONE match (no phantom 2nd leg)", async () => {
    await page.click('[data-section="games"]');
    const txt = await page.locator('[data-games-phase="final"]').textContent();
    assert(/Jogo único/.test(txt) && !/Volta/.test(txt), `final row: ${txt.slice(0, 160)}`);
  });

  await test("language switch (EN-US) relabels windows", async () => {
    await page.click('[data-section="entry"]');
    await page.click('[data-lang="en-US"]');
    assert(/Knockouts/.test(await win(page, "mata-mata").locator("h3").textContent()), "EN window title");
    await page.click('[data-lang="pt-BR"]');
  });

  await test("no runtime errors and no request leaves the local server", async () => {
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
    assert(foreign.length === 0, `foreign requests: ${foreign.join(", ")}`);
  });
  await ctx.close();
}

console.log("\nlib2027 — navegador (mobile)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 390, height: 844 });
  await loadExample(page, "knockout");

  await test("mobile: bracket tablist visible, only the R16 panel shown", async () => {
    assert(await page.locator("#bracketMount .bkt-tabs").isVisible(), "tabs hidden");
    const visible = await page.locator("#bracketMount .bkt-col").evaluateAll(cs => cs.filter(c => !c.hidden).map(c => c.dataset.round));
    assert(JSON.stringify(visible) === '["R16"]', `visible panels ${visible}`);
  });
  await test("mobile: picks propagate across panels via 'Próxima fase'", async () => {
    await card(page, "O1").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await card(page, "O2").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await page.locator('#bracketMount .bkt-col[data-round="R16"] .bkt-nav').click();
    assert(await card(page, "Q1").isVisible(), "QF panel");
  });
  await page.click("#smartPick");
  await shot(page, "mobile-bracket");
  await test("mobile: no horizontal page scroll with the bracket and leg rows", async () => {
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });
  await loadExample(page, "groups");
  await test("mobile: six group rounds open, 16 rows each, no horizontal page scroll", async () => {
    for (let r = 1; r <= 6; r++) assert((await win(page, "grupos-" + r).locator("[data-gm-row]").count()) === 16, `round ${r}`);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });
  await shot(page, "mobile-groups");

  await test("mobile: no runtime errors and no foreign requests", async () => {
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
    assert(foreign.length === 0, `foreign requests: ${foreign.join(", ")}`);
  });
  await ctx.close();
}

await browser.close();
srv.stop();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
