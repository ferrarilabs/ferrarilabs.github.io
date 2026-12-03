#!/usr/bin/env node
/**
 * copafem2027 — the COMPLETE pool in a real browser (group stage + bracket), desktop and mobile.
 *
 * Why: the cdb2026 lesson (test_bracket_browser.mjs) — a unit gate agreed with the core while the
 * page rendered "undefined". This drives the real app like a participant would:
 *
 *   desktop 1366, stage 1 (real clock: before the opener): bracket read-only with placeholders ->
 *     keyboard score entry in a group match -> save blocked while group matches are missing ->
 *     group simulator + save -> local receipt with a code, entry has 48 group picks, no bracket.
 *   desktop 1366, stage 2 (preview: example qualifiers force the knockout window): group picks
 *     locked -> entry loaded BY RECEIPT CODE -> keyboard score entry propagates to the QF ->
 *     winner-first clicks fill the tree -> changing an R16 winner CLEARS dependent picks
 *     (highlighted + announced) -> changing only an opponent FLAGS the pick for review -> save
 *     blocked while incomplete -> simulator + save updates the SAME entry (same code) -> ranking
 *     row + read-only detail (groups + bracket) -> admin group result scores immediately -> late
 *     entry (knockout only) -> closed phase disables saving -> language switch.
 *   mobile 390: group-stage cards without horizontal scroll; round tabs (ARIA tablist, arrow
 *     keys), one round visible, next/prev buttons, no horizontal page scroll.
 *   both: zero requests to any origin other than the local static server (the app is local-only).
 *
 * Set COPAFEM_SHOTS_DIR=<dir> to also write screenshots (never into the repo by default).
 * Run: node bolao/copafem2027/scripts/test_bracket_browser.mjs
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "../../scripts/static_server.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const PORT = 8317;   // único: ver bolao/scripts/test_harness_ports_unique.mjs
const URL_APP = `http://127.0.0.1:${PORT}/bolao/copafem2027/`;
const SHOTS = process.env.COPAFEM_SHOTS_DIR || "";

let pass = 0, fail = 0;
async function test(n, f) {
  try { await f(); console.log(`  ✓ ${n}`); pass++; }
  catch (e) { console.log(`  ✗ ${n}\n      ${e.message.split("\n")[0]}`); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const R16 = ["49", "50", "53", "54", "51", "52", "55", "56"];
const STORE = "bolao_copafem_2027_preview_state";
const ORDER = ["49", "50", "51", "52", "53", "54", "55", "56", "57", "58", "59", "60", "61", "62", "63", "64"];

const srv = await startStaticServer(PORT, RAIZ);
const browser = await chromium.launch();

async function openPage(viewport) {
  const ctx = await browser.newContext({ viewport });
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
  await page.waitForSelector('[data-match="49"]');
  await page.waitForSelector('#groupStageList [data-gm="A-1"]');
  return { ctx, page, errors, foreign };
}
const card = (page, id) => page.locator(`#bracketMount [data-match="${id}"]`);
const teamText = (page, id, side) => card(page, id).locator(`.bkt-team[data-side="${side}"] .bkt-pick__name`).textContent();
const stored = (page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{"entries":[]}'), STORE);
const gm = (page, id, side) => page.locator(`#groupStageList [data-gm="${id}"] input[data-gm-side="${side}"]`);
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); }

console.log("\ncopafem2027 — bracket no navegador (desktop)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 1366, height: 900 });

  await test("before qualifiers: R16 shows group placeholders, controls disabled", async () => {
    assert((await teamText(page, "49", "A")) === "1º do Grupo A", `got ${await teamText(page, "49", "A")}`);
    assert((await teamText(page, "57", "A")) === "Vencedora M49", "QF placeholder");
    assert(await card(page, "49").locator(".bkt-pick").first().isDisabled(), "button should be disabled");
  });
  await shot(page, "desktop-empty");

  await test("desktop tree: 4 columns side by side, tabs hidden, 3rd place stacked under Final", async () => {
    assert(await page.locator("#bracketMount .bkt-tabs").isHidden(), "tabs visible on desktop");
    const xs = await page.locator("#bracketMount .bkt-col").evaluateAll(cs => cs.map(c => Math.round(c.getBoundingClientRect().left)));
    assert(xs.length === 4 && xs[0] < xs[1] && xs[1] < xs[2] && xs[2] < xs[3], `columns ${xs}`);
    const fin = await card(page, "64").boundingBox(), third = await card(page, "63").boundingBox();
    assert(Math.abs(fin.x - third.x) < 2 && third.y > fin.y, "3rd place under the Final");
  });

  let code = "";
  await test("stage 1 open: stage nav, 48 group matches, group inputs enabled, bracket read-only", async () => {
    assert(/aberta/.test(await page.textContent("#stageNav .stage-step.is-open")), "stage 1 not open");
    assert((await page.locator("#groupStageList .gm-row").count()) === 48, "48 group rows");
    assert(await gm(page, "A-1", "A").isEnabled(), "group input disabled");
    assert(/Brazil/.test(await gm(page, "A-1", "A").getAttribute("aria-label")), "input label names the team");
    assert(await page.locator("#editByCodeCard").isHidden(), "edit-by-code must be hidden in stage 1");
    assert((await page.textContent("#saveEntry")).includes("1ª fase"), "save label");
  });

  await test("group stage: keyboard score entry updates progress", async () => {
    await gm(page, "A-1", "A").focus();
    await page.keyboard.type("2");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    assert((await page.textContent("#groupProgressText")) === "1/48", `progress ${await page.textContent("#groupProgressText")}`);
    assert(/is-complete/.test(await page.locator('#groupStageList [data-gm="A-1"]').getAttribute("class")), "row not complete");
  });

  await test("stage 1 save blocked while group matches are missing (nothing stored)", async () => {
    await page.fill("#entryName", "Teste Completo");
    await page.fill("#payerName", "Fixture");
    await page.selectOption("#paymentMethod", "Zelle");
    await page.click("#saveEntry");
    assert((await stored(page)).entries.length === 0, "entry saved while incomplete");
  });

  await test("group simulator + save: receipt code, entry has 48 group picks and no bracket yet", async () => {
    await page.click("#groupSmartPick");
    assert((await page.textContent("#groupProgressText")) === "48/48", "48/48");
    await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    code = (/FEM27-[0-9A-F]{8}/.exec(await page.textContent("#latestReceiptBox")) || [""])[0];
    assert(code, "receipt code");
    const st = await stored(page);
    assert(st.entries.length === 1 && Object.keys(st.entries[0].groupScores).length === 48, "48 group picks stored");
    assert(Object.keys(st.entries[0].picks).length === 0, "no bracket yet");
    assert(st.entries[0].groupScores["A-2"].goalsA === 1, "neutral simulator 1-1 for unknown teams");
  });
  await shot(page, "desktop-groups-saved");

  await page.click("#exampleOn");
  await test("stage 2 (preview): group inputs locked, edit-by-code card shown, entry loaded by code", async () => {
    assert(!(await gm(page, "A-1", "A").isEnabled()), "group inputs must lock in stage 2");
    assert(await page.locator("#editByCodeCard").isVisible(), "edit-by-code hidden");
    await page.fill("#editCodeInput", code.toLowerCase());
    await page.click("#editCodeLoad");
    assert(/Teste Completo/.test(await page.textContent("#editByCodeCard .edit-mode-banner")), "banner");
    assert(await page.locator("#entryName").evaluate(el => el.readOnly), "entry name read-only in edit mode");
    assert((await page.textContent("#saveEntry")).includes(code), "save label names the code");
    assert((await gm(page, "A-1", "A").inputValue()) === "2", "loaded entry's group picks shown");
  });

  await test("example qualifiers seed the R16 (M49 = Brazil × Mexico)", async () => {
    assert((await teamText(page, "49", "A")) === "Brazil", "M49 A");
    assert((await teamText(page, "49", "B")) === "Mexico", "M49 B");
  });

  await test("keyboard score entry propagates the winner to the quarter-final", async () => {
    await card(page, "49").locator('input[data-side="A"]').focus();
    await page.keyboard.type("2");
    await page.keyboard.press("Tab"); // → Mexico button
    await page.keyboard.press("Tab"); // → Mexico goals
    await page.keyboard.type("0");
    assert((await teamText(page, "57", "A")) === "Brazil", `QF side A = ${await teamText(page, "57", "A")}`);
    assert((await card(page, "49").locator('.bkt-team[data-side="A"] .bkt-pick').getAttribute("aria-pressed")) === "true", "aria-pressed");
    const label = await card(page, "49").locator('input[data-side="B"]').getAttribute("aria-label");
    assert(/Mexico/.test(label), `input label ${label}`);
  });

  await test("winner-first clicks fill the whole tree (side A everywhere -> champion Brazil)", async () => {
    for (const id of ORDER) await card(page, id).locator('.bkt-team[data-side="A"] .bkt-pick').click();
    assert((await teamText(page, "64", "A")) === "Brazil", "Final side A");
    assert(/Brazil/.test(await page.textContent("#championPreview")), "champion preview");
  });
  await shot(page, "desktop-filled");

  await test("changing an R16 winner clears dependent picks, highlights and announces them", async () => {
    await card(page, "49").locator('.bkt-team[data-side="B"] .bkt-pick').click();
    for (const id of ["57", "61", "64"]) assert(/is-cleared/.test(await card(page, id).getAttribute("class")), `M${id} not highlighted`);
    assert(!/is-cleared/.test(await card(page, "63").getAttribute("class")), "M63 should stay (dormant)");
    const status = await page.textContent("#bracketMount .bkt-status");
    assert(/M57/.test(status) && /M61/.test(status) && /M64/.test(status), `announcement: ${status}`);
    assert((await teamText(page, "57", "A")) === "Mexico", "Mexico moved into M57");
    assert((await page.textContent("#championPreview")).trim() === "", "champion cleared");
  });
  await shot(page, "desktop-invalidated");

  await test("changing only the opponent keeps the pick and flags it for review", async () => {
    for (const id of ["57", "61", "64"]) await card(page, id).locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await card(page, "50").locator('.bkt-team[data-side="B"] .bkt-pick').click(); // Colombia replaces USA in M57-B
    assert(/is-review/.test(await card(page, "57").getAttribute("class")), "M57 not flagged");
    assert((await card(page, "57").locator('.bkt-team[data-side="A"] .bkt-pick').getAttribute("aria-pressed")) === "true", "pick kept");
    await card(page, "57").locator(".bkt-review-ok").click();
    assert(!/is-review/.test(await card(page, "57").getAttribute("class")), "OK did not clear review");
  });

  await test("bracket save is blocked while scores are missing (entry unchanged)", async () => {
    await page.click("#saveEntry");
    const st = await stored(page);
    assert(st.entries.length === 1 && Object.keys(st.entries[0].picks).length === 0, "bracket saved while incomplete");
  });

  await test("simulator + save completes the SAME entry (same code, groups kept)", async () => {
    await page.click("#smartPick");
    assert((await page.textContent("#progressText")) === "16/16", `progress ${await page.textContent("#progressText")}`);
    await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    assert((await page.textContent("#latestReceiptBox")).includes(code), "same receipt code");
    const st = await stored(page);
    const e = st.entries[0];
    assert(st.entries.length === 1, `entries ${st.entries.length}`);
    assert(Object.keys(e.picks).length === 16 && Object.keys(e.groupScores).length === 48 && e.knockoutSavedAt, "both stages stored");
    assert(e.diagnostics.preview === true, "local preview entry");
    assert(!(await page.locator("#entryName").evaluate(el => el.readOnly)), "edit mode left");
  });

  await test("ranking row + read-only detail shows group picks and the bracket", async () => {
    await page.click('[data-section="ranking"]');
    assert(/Teste Completo/.test(await page.textContent("#rankingList")), "ranking row");
    await page.click("[data-rank-toggle]");
    assert((await page.locator("[data-rank-detail] .detail-gm").count()) === 48, "48 group picks in detail");
    const ro = page.locator("[data-rank-detail] .bkt");
    assert(await ro.isVisible(), "read-only bracket not shown");
    assert(await ro.locator(".bkt-pick").first().isDisabled(), "read-only bracket must be disabled");
  });
  await shot(page, "desktop-ranking");

  await test("admin group result scores immediately (A-1 2-0 = exact + result = 15)", async () => {
    await page.click('[data-section="admin"]');
    const row = page.locator('[data-gresult="A-1"]');
    await row.locator('[data-r="goalsA"]').fill("2");
    await row.locator('[data-r="goalsB"]').fill("0");
    await row.locator("[data-save-gresult]").click();
    await page.click('[data-section="ranking"]');
    assert((await page.textContent("#rankingList .ranking-row__score")).trim() === "15", `score ${await page.textContent("#rankingList .ranking-row__score")}`);
    assert(/Grupos 15/.test(await page.textContent("#rankingList .rank-parts")), "group part");
  });

  await test("late entry in the knockout window: knockout only, flagged, 0 in groups", async () => {
    await page.click('[data-section="entry"]');
    await page.fill("#entryName", "Atrasada");
    await page.fill("#payerName", "Fixture");
    await page.selectOption("#paymentMethod", "Venmo");
    await page.click("#smartPick");
    await page.click("#saveEntry");
    const st = await stored(page);
    const late = st.entries.find(e => e.entryName === "Atrasada");
    assert(st.entries.length === 2 && late && late.lateEntry === true, "late entry stored");
    assert(Object.keys(late.groupScores).length === 0 && Object.keys(late.picks).length === 16, "knockout only");
  });

  await test("closed phase disables saving and locks the bracket", async () => {
    await page.click('[data-section="admin"]');
    await page.selectOption("#previewPhase", "closed");
    await page.click('[data-section="entry"]');
    assert(await page.locator("#saveEntry").isDisabled(), "save enabled while closed");
    assert(await card(page, "49").locator(".bkt-pick").first().isDisabled(), "bracket editable while closed");
    await page.click('[data-section="admin"]');
    await page.selectOption("#previewPhase", "knockout");
    await page.click('[data-section="entry"]');
  });

  await test("language switch relabels the bracket (EN-US)", async () => {
    await page.click('[data-section="entry"]');
    await page.click('[data-lang="en-US"]');
    assert((await page.textContent('#bracketMount .bkt-col[data-round="R16"] .bkt-col__title')) === "Round of 16", "EN round title");
    await page.click('[data-lang="pt-BR"]');
  });

  await test("no runtime errors and no request leaves the local server", async () => {
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
    assert(foreign.length === 0, `foreign requests: ${foreign.join(", ")}`);
  });
  await ctx.close();
}

console.log("\ncopafem2027 — bracket no navegador (mobile)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 390, height: 844 });

  await test("mobile stage 1: group inputs usable, no horizontal page scroll", async () => {
    await gm(page, "B-1", "B").fill("3");
    assert((await gm(page, "B-1", "B").inputValue()) === "3", "typed value");
    const box = await gm(page, "B-1", "A").boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 390, `input off-screen ${JSON.stringify(box)}`);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });
  await shot(page, "mobile-groups");

  await page.click("#exampleOn");

  await test("mobile: tablist visible, only the R16 panel shown", async () => {
    assert(await page.locator("#bracketMount .bkt-tabs").isVisible(), "tabs hidden");
    const visible = await page.locator("#bracketMount .bkt-col").evaluateAll(cs => cs.filter(c => !c.hidden).map(c => c.dataset.round));
    assert(JSON.stringify(visible) === '["R16"]', `visible panels ${visible}`);
    for (const id of R16) assert(await card(page, id).isVisible(), `M${id} hidden`);
  });
  await shot(page, "mobile-r16");

  await test("mobile: arrow keys move between rounds (aria-selected follows)", async () => {
    await page.locator('#bracketMount [role="tab"]').first().focus();
    await page.keyboard.press("ArrowRight");
    const sel = await page.locator('#bracketMount [role="tab"][aria-selected="true"]').textContent();
    assert(sel === "Quartas", `selected ${sel}`);
    assert(await card(page, "57").isVisible() && !(await card(page, "49").isVisible()), "QF panel not shown");
    await page.keyboard.press("Home");
  });

  await test("mobile: picks propagate across panels via 'Próxima fase'", async () => {
    await card(page, "49").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await page.locator('#bracketMount .bkt-col[data-round="R16"] .bkt-nav').click();
    assert(await card(page, "57").isVisible(), "QF panel");
    assert((await teamText(page, "57", "A")) === "Brazil", "propagated on mobile");
  });
  await shot(page, "mobile-qf");

  await test("mobile: no horizontal page scroll", async () => {
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });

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
