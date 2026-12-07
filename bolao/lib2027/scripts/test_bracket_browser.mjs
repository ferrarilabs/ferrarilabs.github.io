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
 *   mobile 390: the bracket is a TREE by default (bracket_view v1.1, Eduardo 2026-12-07: "sim,
 *     bracket no celular"): pills toolbar (aria-current, arrow keys); "Ver em lista" = the round
 *     tabs (tablist, one round) with 'Próxima fase'; leg rows and group rows without horizontal
 *     page scroll.
 *   mobile 320 / 375 / 430: all 4 rounds in the tree, reachable by scrolling INSIDE the component,
 *     controls >= 44px, click propagation in the tree, read-only tree in 'Ver palpites' (375).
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

  // v1.1 (Eduardo 2026-12-07: "sim, bracket no celular"): the TREE is the mobile default — was one
  // round at a time behind tabs. The tab assertions still run, in the "Ver em lista" view below.
  await test("mobile: the bracket is a tree by default — 4 rounds side by side in the component's own scroller", async () => {
    const ti = await treeInfo(page, "#bracketMount");
    assert(ti.mtree && !ti.list, "tree view is not the mobile default");
    assert(JSON.stringify(ti.cols.map(c => c.round)) === '["R16","QF","SF","F"]' && ti.cols.every(c => c.shown), `columns ${JSON.stringify(ti.cols)}`);
    assert(JSON.stringify(ti.cols.map(c => c.cards)) === "[8,4,2,1]", `cards ${ti.cols.map(c => c.cards)}`);
    assert(ti.cols[0].left < ti.cols[1].left && ti.cols[1].left < ti.cols[2].left && ti.cols[2].left < ti.cols[3].left, "rounds not side by side");
    assert(ti.sw > ti.cw && /x/.test(ti.snap) && /mandatory/.test(ti.snap), `scroller ${ti.sw}/${ti.cw} ${ti.snap}`);
    assert(ti.navShown && ti.barRole === "toolbar" && JSON.stringify(ti.pills.map(p => p.current)) === '["true",null,null,null]', `pills ${JSON.stringify(ti.pills)}`);
    assert(ti.pills.every(p => p.role === null && p.selected === null), "tree pills must not claim to be tabs");
    assertNoPageHScroll(ti, "390");
  });
  await test("mobile tree: arrow keys / Home / End on the pills move aria-current and scroll the tree", async () => {
    await page.locator("#bracketMount .bkt-mnav .bkt-tab").first().focus();
    await page.keyboard.press("ArrowRight");
    await settled(page, "#bracketMount", 1);
    await page.keyboard.press("End");
    await settled(page, "#bracketMount", 3);
    await page.keyboard.press("Home");
    await settled(page, "#bracketMount", 0);
  });
  await test("mobile: 'Ver em lista' = bracket tablist visible, only the R16 panel shown", async () => {
    await page.locator("#bracketMount .bkt-viewtoggle").click();
    assert(await page.locator("#bracketMount .bkt-tabs").isVisible(), "tabs hidden");
    const visible = await page.locator("#bracketMount .bkt-col").evaluateAll(cs => cs.filter(c => !c.hidden).map(c => c.dataset.round));
    assert(JSON.stringify(visible) === '["R16"]', `visible panels ${visible}`);
  });
  await test("mobile list view: picks propagate across panels via 'Próxima fase'", async () => {
    await card(page, "O1").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await card(page, "O2").locator('.bkt-team[data-side="A"] .bkt-pick').click();
    await page.locator('#bracketMount .bkt-col[data-round="R16"] .bkt-nav').click();
    assert(await card(page, "Q1").isVisible(), "QF panel");
  });
  await test("mobile: 'Ver chave' brings the tree back on the round the list was on", async () => {
    await page.locator("#bracketMount .bkt-viewtoggle").click();
    const ti = await treeInfo(page, "#bracketMount");
    assert(ti.mtree && ti.cols.every(c => c.shown), "tree not restored");
    await settled(page, "#bracketMount", 1);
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

console.log("\nlib2027 — bracket tree on mobile (320 / 375 / 430)\n");
for (const w of [320, 375, 430]) {
  const { ctx, page, errors, foreign } = await openPage({ width: w, height: 844 });
  await loadExample(page, "knockout");

  await test(`${w}px: tree with all 4 rounds and 15 ties, pills bar, no horizontal page scroll`, async () => {
    const ti = await treeInfo(page, "#bracketMount");
    assert(ti.mtree && JSON.stringify(ti.cols.map(c => c.cards)) === "[8,4,2,1]" && ti.cols.every(c => c.shown), `cards ${ti.cols.map(c => c.cards)}`);
    assert(ti.cols.every(c => c.width <= ti.cw), "a round is wider than the scroller");
    assert(ti.pills.length === 4 && ti.navShown, "pills");
    assertNoPageHScroll(ti, `${w}`);
  });

  await test(`${w}px: every round reachable by its pill — the tree scrolls (never the page) and its first tie is on screen`, async () => {
    const vh = page.viewportSize().height;
    for (let i = 0; i < 4; i++) {
      await page.locator("#bracketMount").evaluate(n => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - 260));
      await tapPill(page, "#bracketMount", i);
      await page.waitForTimeout(400);
      const ti = await treeInfo(page, "#bracketMount");
      assertNoPageHScroll(ti, `${w} pill ${i}`);
      const first = await page.locator(`#bracketMount .bkt-col[data-round="${ti.cols[i].round}"] .bkt-match`).first().boundingBox();
      assert(first && first.y >= 0 && first.y + first.height <= vh, `${ti.cols[i].round}: first tie off screen ${JSON.stringify(first)}`);
    }
    await page.locator("#bracketMount").evaluate(n => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - 260));
    await tapPill(page, "#bracketMount", 0);
  });

  await test(`${w}px: editable in the tree — every control >= 44px`, async () => {
    const cs = await controlSizes(page, "#bracketMount");
    assert(cs.picks === 16, `enabled pick buttons: ${cs.picks} (R16 only before any pick)`);
    assert(cs.bad.length === 0, cs.bad.join(", "));
  });

  await test(`${w}px: clicks in the tree propagate R16 -> QF -> SF -> Final; the leg panel follows`, async () => {
    const clickA = id => card(page, id).locator('.bkt-team[data-side="A"] .bkt-pick').click();
    const a = await teamText(page, "O1", "A");
    for (const id of ["O1", "O2", "O3", "O4"]) await clickA(id);
    assert((await teamText(page, "Q1", "A")) === a, `Q1 side A ${await teamText(page, "Q1", "A")}`);
    for (const id of ["Q1", "Q2"]) await clickA(id);   // inside the scroller, off to the right
    assert((await teamText(page, "S1", "A")) === a, "S1 side A");
    for (const id of ["O5", "O6", "O7", "O8", "Q3", "Q4", "S2", "S1"]) await clickA(id);
    assert((await teamText(page, "F", "A")) === a, "Final side A");
    assert(await page.locator('#koLegs input[data-tie="F"]').count() > 0, "leg inputs of the Final");
    const cs = await controlSizes(page, "#bracketMount");
    assert(cs.bad.length === 0, `after propagation: ${cs.bad.join(", ")}`);
    assertNoPageHScroll(await treeInfo(page, "#bracketMount"), `${w} after edits`);
  });
  await shot(page, `mobile-${w}-tree-edit`);

  if (w === 375) {
    await test("375px: read-only tree in 'Ver palpites' (all rounds, nothing editable, no page scroll)", async () => {
      // an entry made while registration is open (group example), then everything played
      await loadExample(page, "groups");
      await page.click("#smartPick");
      await page.fill("#entryName", "Teste Celular");
      await page.fill("#payerName", "Fixture");
      await page.selectOption("#paymentMethod", "Zelle");
      await page.click("#saveEntry");
      await page.waitForSelector("#latestReceiptBox:not(.hidden)");
      await loadExample(page, "done");
      await page.click('[data-section="ranking"]');
      await page.click("[data-rank-toggle]");
      const sel = "[data-rank-detail] .bkt";
      const ti = await treeInfo(page, sel);
      assert(ti.mtree && JSON.stringify(ti.cols.map(c => c.cards)) === "[8,4,2,1]", `read-only tree ${ti.cols.map(c => c.cards)}`);
      assert(await page.locator(`${sel} .bkt-pick:not(:disabled)`).count() === 0, "read-only control enabled");
      await tapPill(page, sel, 3);
      assertNoPageHScroll(await treeInfo(page, sel), "375 read-only");
    });
    await shot(page, "mobile-375-readonly");
  }

  await test(`${w}px: no runtime errors and no foreign requests`, async () => {
    assert(errors.length === 0, `errors: ${errors.join(" | ")}`);
    assert(foreign.length === 0, `foreign requests: ${foreign.join(", ")}`);
  });
  await ctx.close();
}

await browser.close();
srv.stop();
console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
