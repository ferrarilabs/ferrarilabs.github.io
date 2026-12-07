#!/usr/bin/env node
/**
 * copafem2027 — the COMPLETE pool with TOTAL picks in a real browser, desktop and mobile.
 *
 * Why: the cdb2026 lesson (test_bracket_browser.mjs) — a unit gate agreed with the core while the
 * page rendered "undefined". This drives the real app like a participant would.
 *
 * v0.4 (Eduardo, 2026-12-03: "entra só na fase de grupos, depois não entra mais. Palpites totais,
 * sem abrir dessa vez"): ONE entry, ONE window, everything at once.
 *
 *   desktop 1366 (fixed clock AGORA = 2026-12-01: before the opener):
 *     bracket placeholders before any group pick -> one window, no edit-by-code / late-entry UI ->
 *     keyboard score entry -> a complete group shows its predicted table and seeds the bracket
 *     (M49 side A = group A winner) -> a tie the score can't break asks the participant, blocks
 *     saving, and the CHOICE seeds the bracket -> save blocked while group matches are missing ->
 *     group simulator seeds all 16 -> bracket: keyboard propagation, winner-first clicks, R16
 *     change clears dependents, opponent change flags review -> changing a GROUP score re-seeds
 *     and clears the bracket picks that depended on it -> save blocked while the bracket is
 *     incomplete -> simulator + ONE save stores groups + tie choices + seeds + bracket (receipt
 *     code) -> ranking row + read-only detail -> admin group result scores immediately ->
 *     tiebreak criteria in the rules (3 languages) -> closed window: everything read-only, save
 *     refused, no new entry possible -> language switch.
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

// Instante fixo de todos os contextos: antes da abertura da temporada 2027 (o prazo único (CONFIG.groupCutoffIso, 2027-06-24) ainda não passou).
const AGORA = new Date("2026-12-01T12:00:00-03:00");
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
  // Relógio FIXO (mesmo padrão de bolao/scripts/audit_countdown_layout.mjs, #876): sem ele a suíte
  // dependia da data real e quebraria sozinha quando o prazo único (CONFIG.groupCutoffIso, 2027-06-24) ainda não passou.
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
  await page.waitForSelector('[data-match="49"]');
  await page.waitForSelector('#groupStageList [data-gm="A-1"]');
  return { ctx, page, errors, foreign };
}
const card = (page, id) => page.locator(`#bracketMount [data-match="${id}"]`);
const teamText = (page, id, side) => card(page, id).locator(`.bkt-team[data-side="${side}"] .bkt-pick__name`).textContent();
const stored = (page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{"entries":[]}'), STORE);
const gm = (page, id, side) => page.locator(`#groupStageList [data-gm="${id}"] input[data-gm-side="${side}"]`);
async function fillGroup(page, g, scores) {
  for (let i = 0; i < 6; i++) {
    await gm(page, `${g}-${i + 1}`, "A").fill(String(scores[i][0]));
    await gm(page, `${g}-${i + 1}`, "B").fill(String(scores[i][1]));
  }
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); }

console.log("\ncopafem2027 — palpites totais no navegador (desktop)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 1366, height: 900 });

  await test("before any group pick: R16 shows group placeholders, controls disabled", async () => {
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

  await test("ONE window: both steps open until the single deadline; no edit-by-code, no late-entry path", async () => {
    assert((await page.locator("#stageNav .stage-step.is-open").count()) === 2, "both steps open together");
    assert(/prazo único/.test(await page.textContent("#stageNav")), "single deadline stated");
    assert((await page.locator("#editByCodeCard").count()) === 0, "edit-by-code card must not exist");
    assert((await page.locator("#exampleOn, #exampleOff").count()) === 0, "example-teams switch must not exist");
    assert((await page.locator("#groupStageList .gm-row").count()) === 48, "48 group rows");
    assert(await gm(page, "A-1", "A").isEnabled(), "group input disabled");
    assert(/Brazil/.test(await gm(page, "A-1", "A").getAttribute("aria-label")), "input label names the team");
    assert((await page.textContent("#saveEntry")).includes("completa"), "single save label");
    assert(/Prazo único/.test(await page.textContent("#cutoffLabel")), "countdown label");
  });

  await test("group stage: keyboard score entry updates progress", async () => {
    await gm(page, "A-1", "A").focus();
    await page.keyboard.type("1");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    assert((await page.textContent("#groupProgressText")) === "1/48", `progress ${await page.textContent("#groupProgressText")}`);
    assert(/is-complete/.test(await page.locator('#groupStageList [data-gm="A-1"]').getAttribute("class")), "row not complete");
  });

  // Group A: Brazil (A1) wins everything; A2 and A3 level on points, GD and GF and drew each other
  // -> a tie for 2nd that only the participant can break.
  await test("complete group: predicted table + 1st seeds M49; an unbreakable tie for 2nd asks the participant", async () => {
    await fillGroup(page, "A", [[1, 0], [1, 0], [1, 0], [0, 1], [0, 2], [1, 1]]);
    const tbl = page.locator('[data-standings="A"] .mini-standings');
    assert(await tbl.isVisible(), "predicted table not shown");
    assert(/Brazil/.test(await tbl.locator("tbody tr").first().textContent()), "Brazil 1st");
    assert((await teamText(page, "49", "A")) === "Brazil", `M49 A = ${await teamText(page, "49", "A")}`);
    assert((await teamText(page, "51", "B")) === "2º do Grupo A", "2A must wait for the participant's choice");
    assert(await page.locator('[data-standings="A"] .tie-chooser.is-pending').isVisible(), "tie chooser");
  });

  await test("save is blocked while group matches are missing (nothing stored)", async () => {
    await page.fill("#entryName", "Teste Completo");
    await page.fill("#payerName", "Fixture");
    await page.selectOption("#paymentMethod", "Zelle");
    await page.click("#saveEntry");
    assert((await stored(page)).entries.length === 0, "entry saved while incomplete");
  });

  await test("the participant's tie choice resolves the table and seeds 2A", async () => {
    await page.locator('[data-standings="A"] select[data-tie-pos="0"]').selectOption("A3");
    assert(!(await page.locator('[data-standings="A"] .tie-chooser.is-pending').count()), "still pending");
    assert((await teamText(page, "51", "B")) === "Posição A3", `M51 B = ${await teamText(page, "51", "B")}`);
  });

  await test("group simulator: 48/48, every group seeded (ties pre-ordered, editable), R16 complete", async () => {
    await page.click("#groupSmartPick");
    assert((await page.textContent("#groupProgressText")) === "48/48", "48/48");
    for (const id of R16) assert(!/Grupo/.test(await teamText(page, id, "A") + await teamText(page, id, "B")), `M${id} still a placeholder`);
    assert((await teamText(page, "49", "A")) === "Brazil", "Brazil wins group A");
    assert(!(await page.locator("#seedSourceCard .seed-pending").count()), "groups still pending");
  });
  await shot(page, "desktop-groups");

  await test("keyboard score entry propagates the winner to the quarter-final", async () => {
    await card(page, "49").locator('input[data-side="A"]').focus();
    await page.keyboard.type("2");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.type("0");
    assert((await teamText(page, "57", "A")) === "Brazil", `QF side A = ${await teamText(page, "57", "A")}`);
    assert((await card(page, "49").locator('.bkt-team[data-side="A"] .bkt-pick').getAttribute("aria-pressed")) === "true", "aria-pressed");
  });

  await test("winner-first clicks fill the whole tree (side A everywhere -> champion Brazil)", async () => {
    for (const id of ORDER) await card(page, id).locator('.bkt-team[data-side="A"] .bkt-pick').click();
    assert((await teamText(page, "64", "A")) === "Brazil", "Final side A");
    assert(/Brazil/.test(await page.textContent("#championPreview")), "champion preview");
  });
  await shot(page, "desktop-filled");

  await test("changing an R16 winner clears dependent picks, highlights and announces them", async () => {
    const other = await teamText(page, "49", "B");
    await card(page, "49").locator('.bkt-team[data-side="B"] .bkt-pick').click();
    for (const id of ["57", "61", "64"]) assert(/is-cleared/.test(await card(page, id).getAttribute("class")), `M${id} not highlighted`);
    const status = await page.textContent("#bracketMount .bkt-status");
    assert(/M57/.test(status) && /M61/.test(status) && /M64/.test(status), `announcement: ${status}`);
    assert((await teamText(page, "57", "A")) === other, "the other team moved into M57");
    assert((await page.textContent("#championPreview")).trim() === "", "champion cleared");
    for (const id of ["49", "57", "61", "64"]) await card(page, id).locator('.bkt-team[data-side="A"] .bkt-pick').click();
    assert(/Brazil/.test(await page.textContent("#championPreview")), "champion back");
  });

  await test("changing a GROUP score re-seeds the bracket and clears the picks that relied on the old team", async () => {
    // Brazil now loses all three: group A changes winner, Brazil leaves M49 -> its picks are cleared.
    await gm(page, "A-1", "A").fill("0"); await gm(page, "A-1", "B").fill("3");
    await gm(page, "A-3", "A").fill("0"); await gm(page, "A-3", "B").fill("3");
    await gm(page, "A-5", "A").fill("3"); await gm(page, "A-5", "B").fill("0");
    assert((await teamText(page, "49", "A")) !== "Brazil", "M49 still Brazil");
    assert(!/Brazil/.test(await teamText(page, "51", "B")), "Brazil can't be 2nd either");
    for (const id of ["57", "61", "64"]) assert(/is-cleared/.test(await card(page, id).getAttribute("class")), `M${id} not cleared`);
    assert((await page.textContent("#championPreview")).trim() === "", "champion cleared");
  });

  await test("save is blocked while the bracket is incomplete (nothing stored)", async () => {
    await page.click("#saveEntry");
    assert((await stored(page)).entries.length === 0, "saved with an incomplete bracket");
  });

  let code = "";
  await test("ONE save stores everything: 48 group picks, tie choices, 16 seeds (draw positions), 16 bracket picks", async () => {
    await page.click("#smartPick");
    assert((await page.textContent("#progressText")) === "16/16", `progress ${await page.textContent("#progressText")}`);
    await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    code = (/FEM27-[0-9A-F]{8}/.exec(await page.textContent("#latestReceiptBox")) || [""])[0];
    assert(code, "receipt code");
    const st = await stored(page);
    const e = st.entries[0];
    assert(st.entries.length === 1, `entries ${st.entries.length}`);
    assert(Object.keys(e.groupScores).length === 48 && Object.keys(e.picks).length === 16, "groups + bracket");
    assert(Object.keys(e.seeds).length === 16 && Object.values(e.seeds).every(v => /^[A-H][1-4]$/.test(v)), `seeds ${JSON.stringify(e.seeds)}`);
    assert(e.groupTiebreaks && typeof e.groupTiebreaks === "object", "tie choices stored");
    assert(!("lateEntry" in e) && !("knockoutSavedAt" in e), "no second-stage fields");
    assert(e.diagnostics.preview === true, "local preview entry");
    assert((await page.textContent("#groupProgressText")) === "0/48", "form reset");
  });
  await shot(page, "desktop-saved");

  await test("ranking row + read-only detail shows group picks, predicted 1st/2nd and the bracket", async () => {
    await page.click('[data-section="ranking"]');
    assert(/Teste Completo/.test(await page.textContent("#rankingList")), "ranking row");
    assert(/oitavas 0\/16/.test(await page.textContent("#rankingList .rank-tb")), "tiebreak levels shown");
    await page.click("[data-rank-toggle]");
    assert((await page.locator("[data-rank-detail] .detail-gm").count()) === 48, "48 group picks in detail");
    assert(/1º\/2º previstos/.test(await page.textContent("[data-rank-detail]")), "predicted qualifiers");
    const ro = page.locator("[data-rank-detail] .bkt");
    assert(await ro.isVisible(), "read-only bracket not shown");
    assert(await ro.locator(".bkt-pick").first().isDisabled(), "read-only bracket must be disabled");
    assert((await ro.locator(".bkt-pick__name").first().textContent()).trim().length > 0, "team names rendered");
  });
  await shot(page, "desktop-ranking");

  await test("admin group result scores immediately", async () => {
    const st = await stored(page);
    const p = st.entries[0].groupScores["A-1"];
    await page.click('[data-section="admin"]');
    const row = page.locator('[data-gresult="A-1"]');
    await row.locator('[data-r="goalsA"]').fill(String(p.goalsA));
    await row.locator('[data-r="goalsB"]').fill(String(p.goalsB));
    await row.locator("[data-save-gresult]").click();
    await page.click('[data-section="ranking"]');
    assert((await page.textContent("#rankingList .ranking-row__score")).trim() === "15", `score ${await page.textContent("#rankingList .ranking-row__score")}`);
    assert(/Grupos 15/.test(await page.textContent("#rankingList .rank-parts")), "group part");
  });

  await test("rules: tiebreak criteria (total -> exact -> R16 qualifiers -> champion -> runner-up -> shared) in 3 languages", async () => {
    await page.click('[data-section="rules"]');
    const want = { "pt-BR": [/Maior pontuação total/, /placares exatos/, /oitavas/, /campeã/, /vice/, /compartilhada/],
                   "es": [/Mayor puntuación total/, /marcadores exactos/, /octavos/, /campeona/, /subcampeona/, /compartida/],
                   "en-US": [/Highest total score/, /exact scores/, /Round-of-16/, /champion/, /runner-up/, /shared/] };
    for (const [lng, res] of Object.entries(want)) {
      await page.click(`[data-lang="${lng}"]`);
      const items = await page.locator("#rulesTiebreak li").allTextContents();
      assert(items.length === 6, `${lng}: ${items.length} items`);
      res.forEach((re, i) => assert(re.test(items[i]), `${lng} item ${i + 1}: ${items[i]}`));
    }
    await page.click('[data-lang="pt-BR"]');
  });

  await test("closed window: inputs, tie choices and bracket read-only; save refused; no new entry", async () => {
    await page.click('[data-section="admin"]');
    await page.selectOption("#previewPhase", "closed");
    await page.click('[data-section="entry"]');
    assert(await page.locator("#saveEntry").isDisabled(), "save enabled while closed");
    assert(!(await gm(page, "B-1", "A").isEnabled()), "group input editable while closed");
    assert(await page.locator("#groupSmartPick").isDisabled() && await page.locator("#smartPick").isDisabled(), "simulators enabled");
    assert(await card(page, "49").locator(".bkt-pick").first().isDisabled(), "bracket editable while closed");
    assert(/Encerrado/.test(await page.textContent("#countdown")), "countdown not closed");
    await page.evaluate(() => document.querySelector("#saveEntry").click());   // even a forced click
    assert((await stored(page)).entries.length === 1, "an entry was created after the deadline");
    await page.click('[data-section="admin"]');
    await page.selectOption("#previewPhase", "auto");
    await page.click('[data-section="entry"]');
    assert(await page.locator("#saveEntry").isEnabled(), "auto (before the opener) reopens the preview");
  });

  await test("language switch relabels the bracket (EN-US)", async () => {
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

console.log("\ncopafem2027 — palpites totais no navegador (mobile)\n");
{
  const { ctx, page, errors, foreign } = await openPage({ width: 390, height: 844 });

  await test("mobile: group inputs usable, no horizontal page scroll", async () => {
    await gm(page, "B-1", "B").fill("3");
    assert((await gm(page, "B-1", "B").inputValue()) === "3", "typed value");
    const box = await gm(page, "B-1", "A").boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= 390, `input off-screen ${JSON.stringify(box)}`);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });

  await page.click("#groupSmartPick");
  await test("mobile: predicted table and tie chooser fit the screen", async () => {
    const t = await page.locator('[data-standings="B"]').boundingBox();
    assert(t && t.x >= 0 && t.x + t.width <= 390, `standings off-screen ${JSON.stringify(t)}`);
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    assert(sw <= iw, `scrollWidth ${sw} > ${iw}`);
  });
  await shot(page, "mobile-groups");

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
