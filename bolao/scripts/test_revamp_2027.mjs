#!/usr/bin/env node
/**
 * test_revamp_2027.mjs — o revamp da área de bolões (docs/bolao/REVAMP.md) no navegador REAL.
 *
 * Mede geometria e comportamento, não "a página carregou":
 *   1. hub /bolao/ e /bolao/anteriores/ em 320/375/390/430/1280: sem rolagem horizontal, todo alvo
 *      de toque ≥ 44 px, contraste AA de todo texto visível, zero requisição externa, zero erro;
 *      selo de status em cada bolão 2027 (A1) e nenhum link para app não publicado.
 *   2. os quatro apps 2027 em 375 e 1280: selo + prazo absoluto (A1/A2), "o que você vai palpitar"
 *      e "quantas entradas, US$ 5 cada" (D5/J1), reenvio do comprovante DESLIGADO e dizendo por quê
 *      (C1), frescor honesto (G1), componentes novos com alvo ≥ 44 px e campo ≥ 16 px, sem rolagem.
 *   3. fluxos (375 px): erro de gravação ao lado do campo (I1), aviso de entrada duplicada (J2),
 *      prêmio ao vivo (F2), critério de desempate (F1), campeão/vice em jogo e máximo possível
 *      (E1/E2), "por que X pontos" (D2), distribuição dos palpites depois do fechamento (H1), nota
 *      de placar do mata-mata (D3), assistente de edição por código (C3) e o aviso de versão nova
 *      quando o `?v=` da página muda (G2).
 *
 * Capturas opcionais: REVAMP_SHOTS_DIR=/caminho node bolao/scripts/test_revamp_2027.mjs
 * Uso: node bolao/scripts/test_revamp_2027.mjs
 */
import { chromium } from "playwright";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "./static_server.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PORT = 8429;   // único: ver bolao/scripts/test_harness_ports_unique.mjs
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.REVAMP_SHOTS_DIR || "";
// Relógio fixo antes de qualquer prazo de 2027: a suíte não muda de resultado conforme o dia.
const AGORA = new Date("2026-12-13T12:00:00-05:00");

let pass = 0, fail = 0;
async function test(n, f) {
  try { await f(); console.log(`  ✓ ${n}`); pass++; }
  catch (e) { console.log(`  ✗ ${n}\n      ${String(e.message).split("\n")[0]}`); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const srv = await startStaticServer(PORT, ROOT);
const browser = await chromium.launch();

async function open(path, width, { wait } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.clock.install({ time: AGORA });
  const page = await ctx.newPage();
  const errors = [], foreign = [];
  page.on("pageerror", e => errors.push(e.message));
  // "Failed to load resource" de um recurso EXTERNO é o corte da rota abaixo (proposital), não erro do site.
  page.on("console", m => {
    if (m.type() !== "error" || /frame-ancestors/.test(m.text())) return;
    const from = (m.location() && m.location().url) || "";
    if (/^Failed to load resource/.test(m.text()) && from && !from.startsWith(BASE)) return;
    errors.push(m.text());
  });
  page.on("request", r => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith("data:")) foreign.push(u); });
  page.on("dialog", d => d.accept());
  // br2027 carrega bibliotecas de CDN (CSP dele permite); aqui elas são cortadas para medir só o site.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  await page.goto(BASE + path);
  if (wait) await page.waitForSelector(wait);
  return { ctx, page, errors, foreign };
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); }

// Geometria e contraste medidos na página.
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const smallTargets = (page, scope) => page.evaluate((scope) => {
  const vis = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden"; };
  return [...document.querySelectorAll(`${scope} a, ${scope} button, ${scope} summary, ${scope} input, ${scope} select`)]
    .filter(e => vis(e) && !e.closest(".s27-skip"))
    .filter(e => e.getBoundingClientRect().height < 44 - 0.5)
    .map(e => `${e.tagName}.${e.className} "${(e.textContent || e.placeholder || "").trim().slice(0, 24)}" h=${e.getBoundingClientRect().height.toFixed(1)}`);
}, scope);
const smallInputs = (page, scope) => page.evaluate((scope) => [...document.querySelectorAll(`${scope} input, ${scope} select, ${scope} textarea`)]
  .filter(e => e.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(e).fontSize) < 16)
  .map(e => `${e.tagName}#${e.id} ${getComputedStyle(e).fontSize}`), scope);
const lowContrast = (page, scope) => page.evaluate((scope) => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] == null ? 1 : p[3] }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; } return { r: 0, g: 0, b: 0, a: 1 }; };
  const out = [];
  document.querySelectorAll(`${scope} *`).forEach(el => {
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) return;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!r.width || cs.visibility === "hidden" || el.closest("[hidden],details:not([open]) > :not(summary)")) return;
    const fg = parse(cs.color), bg = bgOf(el);
    if (!fg) return;
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
    const need = (size >= 24 || (bold && size >= 18.66)) ? 3 : 4.5;
    if (ratio < need) out.push(`${el.tagName}.${el.className} "${el.textContent.trim().slice(0, 24)}" ${ratio.toFixed(2)}<${need}`);
  });
  return out;
}, scope);

// ─── 1. páginas estáticas ──────────────────────────────────────────────────────────────────────
console.log("hub e anteriores");
for (const path of ["/bolao/", "/bolao/anteriores/"]) {
  for (const w of [320, 375, 390, 430, 1280]) {
    await test(`${path} ${w}px: sem rolagem horizontal, alvos ≥ 44 px, contraste AA, nada externo`, async () => {
      const { ctx, page, errors, foreign } = await open(path, w);
      assert(await overflowX(page) <= 0, `transborda ${await overflowX(page)}px`);
      const small = await smallTargets(page, "body"); assert(!small.length, `alvo < 44: ${small[0]}`);
      const low = await lowContrast(page, "body"); assert(!low.length, `contraste: ${low[0]}`);
      assert(!errors.length, `erro: ${errors[0]}`); assert(!foreign.length, `externa: ${foreign[0]}`);
      if (w === 320 || w === 1280) await shot(page, `${path === "/bolao/" ? "hub" : "anteriores"}-${w}`);
      await ctx.close();
    });
  }
}
await test("hub: selo de status em cada bolão 2027 e nenhum link para app não publicado", async () => {
  const { ctx, page } = await open("/bolao/", 375);
  const pools = await page.$$eval(".s27-pool", ps => ps.map(p => ({ badge: p.querySelector(".ux-badge")?.textContent, what: p.querySelector("dd")?.textContent })));
  assert(pools.length === 4 && pools.every(p => p.badge && p.what), JSON.stringify(pools));
  const hrefs = await page.$$eval("a[href]", as => as.map(a => a.getAttribute("href")));
  assert(!hrefs.some(h => /(br|cdb|lib|copafem)2027/.test(h)), `link 2027: ${hrefs.filter(h => /2027/.test(h))}`);
  await ctx.close();
});

// ─── 2. apps 2027 ─────────────────────────────────────────────────────────────────────────────
const APPS = [
  { id: "copafem2027", wait: '#groupStageList [data-gm="A-1"]' },
  { id: "cdb2027", wait: "#uxStatus .ux-badge" },
  { id: "lib2027", wait: "#uxStatus .ux-badge" },
  { id: "br2027", wait: "#uxStatus .ux-badge" },
];
console.log("apps 2027");
for (const app of APPS) {
  for (const w of [375, 1280]) {
    await test(`${app.id} ${w}px: selo + prazo, o que palpitar, reenvio honesto, frescor, sem rolagem`, async () => {
      const { ctx, page, errors, foreign } = await open(`/bolao/${app.id}/`, w, { wait: app.wait });
      await page.waitForSelector("#uxStatus .ux-badge");
      const st = await page.evaluate(() => ({
        badge: document.querySelector("#uxStatus [data-ux-status]")?.dataset.uxStatus,
        deadline: document.querySelector("#uxStatus .ux-status__deadline")?.textContent || "",
        how: document.querySelector("[data-ux-howto]")?.textContent || "",
        resend: document.querySelector("[data-ux-resend]")?.dataset.uxResend,
        resendBtn: document.querySelector("[data-ux-resend] button")?.disabled,
        resendWhy: document.querySelector("[data-ux-resend] .ux-resend__status")?.textContent || "",
        fresh: [...document.querySelectorAll("[data-ux-fresh]")].map(e => e.dataset.uxFresh),
      }));
      assert(["soon", "open", "closing", "closed", "live", "final"].includes(st.badge), `selo ${st.badge}`);
      assert(/ ET\b/.test(st.deadline) || /a definir/.test(st.deadline), `prazo ${st.deadline}`);
      assert(/US\$ 5 cada/.test(st.how) && st.how.length > 60, `como: ${st.how}`);
      assert(st.resend === "off" && st.resendBtn === true && /servidor/.test(st.resendWhy), `reenvio ${JSON.stringify(st)}`);
      assert(st.fresh.length >= 1, "sem linha de frescor");
      assert(await overflowX(page) <= 0, `transborda ${await overflowX(page)}px`);
      const scope = "#uxStatus, [data-ux-howto], [data-ux-resend], [data-ux-wizard]";
      const small = await smallTargets(page, `:is(${scope})`); assert(!small.length, `alvo < 44: ${small[0]}`);
      const tiny = await smallInputs(page, "html.s27"); assert(!tiny.length, `campo < 16px: ${tiny[0]}`);
      const low = await lowContrast(page, `:is(${scope})`); assert(!low.length, `contraste: ${low[0]}`);
      assert(!errors.length, `erro: ${errors[0]}`);
      assert(!foreign.filter(u => !/cdn\.jsdelivr\.net/.test(u)).length, `externa: ${foreign[0]}`);
      if (w === 375 || w === 1280) await shot(page, `${app.id}-${w}`);
      await ctx.close();
    });
  }
}

// ─── 3. fluxos ────────────────────────────────────────────────────────────────────────────────
console.log("fluxos (copafem2027, 375 px)");
{
  const STORE = "bolao_copafem_2027_preview_state";
  const { ctx, page, errors } = await open("/bolao/copafem2027/", 375, { wait: '#groupStageList [data-gm="A-1"]' });
  await test("I1: salvar sem nome mostra o erro AO LADO do campo, com aria-invalid", async () => {
    await page.click("#saveEntry");
    const r = await page.evaluate(() => {
      const inp = document.querySelector("#entryName"), err = document.querySelector(".ux-error[data-ux-err]");
      return { invalid: inp.getAttribute("aria-invalid"), text: err?.textContent || "", next: err && inp.closest("label").nextElementSibling === err };
    });
    assert(r.invalid === "true" && r.next && r.text.length > 10, JSON.stringify(r));
  });
  const fill = async (name) => {
    await page.fill("#entryName", name); await page.fill("#payerName", "Teste");
    await page.fill("#participantEmail", "pessoa@example.invalid"); await page.selectOption("#paymentMethod", "Zelle");
    await page.click("#groupSmartPick"); await page.click("#smartPick");
  };
  await test("J2: segunda entrada com o mesmo e-mail avisa ANTES de criar; 'Criar mais uma' cria", async () => {
    await fill("Teste #1"); await page.click("#saveEntry");
    await page.waitForSelector("#latestReceiptBox:not(.hidden)");
    assert(/Salvo às \d\d:\d\d/.test(await page.textContent("#latestReceiptBox")), "sem 'Salvo às HH:MM'");
    await fill("Teste #2"); await page.click("#saveEntry");
    await page.waitForSelector(".ux-dup");
    let n = await page.evaluate(k => JSON.parse(localStorage.getItem(k)).entries.length, STORE);
    assert(n === 1, `criou sem avisar (${n})`);
    assert(/1 entrada/.test(await page.textContent(".ux-dup")), "texto do aviso");
    await page.click('[data-ux-dup="new"]');
    await page.waitForFunction(k => JSON.parse(localStorage.getItem(k)).entries.length === 2, STORE);
  });
  await test("F1/F2/E1/E2/D2/H1/G1: depois do fechamento e de resultados", async () => {
    await page.evaluate(k => {
      const s = JSON.parse(localStorage.getItem(k));
      s.previewPhase = "closed";
      s.entries.forEach(e => { s.paid[e.id] = true; });
      const ids = ["A-1", "A-2", "B-1"];
      ids.forEach((id, i) => { const p = s.entries[0].groupScores[id]; s.groupResults[id] = i ? { goalsA: p.goalsA, goalsB: p.goalsB } : { goalsA: 9, goalsB: 9 }; });
      s.resultsAt = new Date(Date.now() - 5 * 60e3).toISOString();
      localStorage.setItem(k, JSON.stringify(s));
    }, STORE);
    await page.reload(); await page.waitForSelector('#groupStageList [data-gm="A-1"]');
    await page.click('.nav [data-section="ranking"]');
    const r = await page.evaluate(() => ({
      prize: document.querySelector("[data-ux-prize]")?.dataset.uxPrize, prizeText: document.querySelector("[data-ux-prize]")?.textContent || "",
      tb: [...document.querySelectorAll("[data-ux-tb]")].map(e => e.textContent), picks: document.querySelectorAll("[data-ux-pick]").length,
      max: document.querySelector("[data-ux-max]")?.textContent || "", fresh: document.querySelector("#uxRankFresh")?.textContent || "",
      badge: document.querySelector("#uxStatus [data-ux-status]")?.dataset.uxStatus,
    }));
    assert(r.prize === "live" && /US\$ 10\.00/.test(r.prizeText) && /US\$ 7\.00/.test(r.prizeText), `prêmio ${r.prizeText}`);
    assert(r.tb.length === 1 && /todos os critérios/.test(r.tb[0]), `desempate ${JSON.stringify(r.tb)}`);
    assert(r.picks === 4 && /Máximo possível: \d+ · em jogo: \d+/.test(r.max), `picks ${r.picks} max ${r.max}`);
    assert(/Atualizado há 5 min/.test(r.fresh), `frescor ${r.fresh}`);
    assert(r.badge === "live", `selo depois do fechamento com resultados: ${r.badge}`);
    await page.click("[data-rank-toggle]");
    const why = await page.$$eval(".picks-detail .ux-why li", ls => ls.map(l => l.textContent));
    assert(why.some(t => /^10: placar exato/.test(t)) && why.some(t => /^\+5: resultado certo/.test(t)) && why.some(t => /^0: errou/.test(t)), `why ${JSON.stringify(why)}`);
    await shot(page, "copafem2027-ranking-375");
    await page.click('.nav [data-section="games"]');
    const d = await page.evaluate(() => ({ n: document.querySelectorAll(".ux-dist-wrap").length, ko: document.querySelector("[data-ux-ko-note]")?.textContent || "" }));
    assert(d.n === 48, `distribuição em ${d.n} jogos`);
    assert(/90 minutos/.test(d.ko) && /Prorrogação e pênaltis não entram no placar/.test(d.ko), `nota do mata-mata: ${d.ko}`);
    assert(await overflowX(page) <= 0, "transborda");
  });
  await test("G2: quando o ?v= da página muda, aparece 'Nova versão disponível'", async () => {
    await page.route(/ux-version-check=/, r => r.fulfill({ status: 200, contentType: "text/html", body: '<script defer src="js/app.js?v=outra-versao"></script>' }));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForSelector(".ux-update button");
    const h = await page.$eval(".ux-update button", b => b.getBoundingClientRect().height);
    assert(h >= 44, `botão ${h}px`);
  });
  await test("sem erro de runtime", async () => { assert(!errors.length, errors[0]); });
  await ctx.close();
}

// I1 nos outros três apps: o erro de validação vai para o lado do campo (não só um toast/alert).
console.log("I1 nos demais apps (375 px)");
// cdb/lib: a prévia sem sorteio fica "em breve"; o exemplo do próprio app abre a janela de palpites.
const EXAMPLE = {
  cdb2027: async page => { await page.click("#exampleOn"); await page.waitForSelector('[data-block="inicial"] .bkt-match'); },
  lib2027: async page => { await page.click('[data-section="admin"]'); await page.click('[data-example="groups"]'); await page.click('[data-section="entry"]'); },
};
for (const app of [{ id: "br2027", save: "#saveEntryBtn" }, { id: "cdb2027", save: "#saveEntry" }, { id: "lib2027", save: "#saveEntry" }]) {
  await test(`${app.id}: salvar sem dados mostra .ux-error junto de um campo`, async () => {
    const { ctx, page, errors } = await open(`/bolao/${app.id}/`, 375, { wait: "#uxStatus .ux-badge" });
    if (EXAMPLE[app.id]) await EXAMPLE[app.id](page);
    await page.evaluate(sel => document.querySelector(sel).click(), app.save);
    const r = await page.evaluate(() => {
      const err = document.querySelector(".ux-error[data-ux-err]");
      return { text: err ? err.textContent : "", invalid: !!document.querySelector('[aria-invalid="true"]'), host: err ? (err.closest("#uxDup") ? "dup" : "field") : "" };
    });
    // Fechado/sem janela aberta é estado legítimo da prévia: aí o app avisa e não valida campos.
    const status = await page.evaluate(() => document.querySelector("#uxStatus [data-ux-status]")?.dataset.uxStatus || "");
    console.log(`      (selo: ${status})`);
    assert(/open|closing/.test(status), `a prévia devia abrir com o exemplo; selo ${status}`);
    assert(r.text.length > 3 && (r.invalid || r.host === "dup"), JSON.stringify(r));
    assert(!errors.length, `erro: ${errors[0]}`);
    await ctx.close();
  });
}

// ─── 4. revamp fase 2 (2026-12-18) ─────────────────────────────────────────────────────────────
console.log("revamp fase 2 (J3, C3, C1, D3/D4, D1, G5)");
for (const id of ["copafem2027", "cdb2027", "lib2027", "br2027"]) {
  for (const w of [375, 1280]) {
    await test(`${id} ${w}px: J3 como pagar com Copiar (handles do config) e Pix honesto; C1 desligado na prévia`, async () => {
      const { ctx, page, errors } = await open(`/bolao/${id}/`, w, { wait: "#uxStatus .ux-badge" });
      if (id === "br2027") await page.evaluate(() => document.querySelector('[data-section="payment"]').click());
      const r = await page.evaluate(() => {
        const host = document.querySelector("[data-ux-pay-box]") || document.querySelector("#payment");
        const cfg = window.BOLAO_CONFIG || window.CDB2027_CONFIG || window.BR2027_CONFIG;
        return { copies: [...host.querySelectorAll("[data-ux-copy]")].map(b => b.dataset.uxCopy),
          handles: Object.values(cfg.paymentMethods), pix: cfg.PIX, pixText: host.querySelector('[data-ux-pay="Pix"]')?.textContent || "",
          resend: document.querySelector("[data-ux-resend]")?.dataset.uxResend };
      });
      assert(JSON.stringify(r.copies) === JSON.stringify(r.handles), `copiar ${JSON.stringify(r.copies)} != config ${JSON.stringify(r.handles)}`);
      assert(r.pix === "" && /peça ao organizador/.test(r.pixText), `Pix ${JSON.stringify(r)}`);
      assert(r.resend === "off", "reenvio devia seguir desligado na prévia");
      const scope = id === "br2027" ? "#payment" : "[data-ux-pay-box]";
      const small = await smallTargets(page, scope); assert(!small.length, `alvo < 44: ${small[0]}`);
      const low = await lowContrast(page, scope); assert(!low.length, `contraste: ${low[0]}`);
      assert(await overflowX(page) <= 0, `transborda ${await overflowX(page)}px`);
      // Copiar: o handle vai para a área de transferência e a tela confirma.
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.locator(`${scope} [data-ux-copy]`).first().click();
      await page.waitForFunction(s => /Copiado|copiar/.test(document.querySelector(`${s} [data-ux-pay-status]`)?.textContent || ""), scope);
      assert(!errors.length, `erro: ${errors[0]}`);
      await ctx.close();
    });
  }
}
for (const id of ["br2027", "copafem2027"]) {
  await test(`${id}: C3 edição só pelo organizador (nota, sem assistente de código)`, async () => {
    const { ctx, page } = await open(`/bolao/${id}/`, 375, { wait: "#uxStatus .ux-badge" });
    const r = await page.evaluate(() => ({ note: document.querySelector("[data-ux-owner-edit]")?.textContent || "", wizard: !!document.querySelector("[data-ux-wizard]") }));
    assert(/organizador/.test(r.note) && !r.wizard, JSON.stringify(r));
    await ctx.close();
  });
}
for (const id of ["cdb2027", "lib2027"]) {
  await test(`${id}: C3 mantém o assistente por código`, async () => {
    const { ctx, page } = await open(`/bolao/${id}/`, 375, { wait: "#uxStatus .ux-badge" });
    assert(await page.evaluate(() => !!document.querySelector("[data-ux-wizard]") && !document.querySelector("[data-ux-owner-edit]")), "assistente");
    await ctx.close();
  });
}
// D4: os pontos de cada exemplo vêm do motor do app; a linha "1×1 nos 90, 2×1 na prorrogação" vale
// como 1×1 (decisão de 2026-12-18). Valores esperados = regras de cada app.
const EXPECT_EX = { copafem2027: ["15", "5", "15", "6", "0"], cdb2027: ["15", "10", "15", "6", "0"], lib2027: ["15", "10", "15", "6", "0"] };
for (const [id, want] of Object.entries(EXPECT_EX)) {
  for (const w of [375, 1280]) {
    await test(`${id} ${w}px: D3/D4 regras com nota dos 90 minutos e tabela de exemplos do motor`, async () => {
      const { ctx, page, errors } = await open(`/bolao/${id}/`, w, { wait: "#uxStatus .ux-badge" });
      await page.evaluate(() => document.querySelector('[data-section="rules"]').click());
      const r = await page.evaluate(() => ({
        pts: [...document.querySelectorAll("#rulesExamples [data-ux-ex-pts]")].map(tr => tr.dataset.uxExPts),
        why: [...document.querySelectorAll("#rulesExamples tbody tr td:last-child")].map(td => td.textContent),
        text: document.querySelector("#rules")?.textContent || "" }));
      assert(JSON.stringify(r.pts) === JSON.stringify(want), `pontos ${JSON.stringify(r.pts)} != ${JSON.stringify(want)}`);
      assert(r.why.every(t => !/pontos neste jogo/.test(t)), `explicação caiu para só o total: ${JSON.stringify(r.why)}`);
      assert(/90 minutos/.test(r.text) && !/PENDENTE \(regulamento 2027 não publicado; em 2026/.test(r.text) && !/90 min ou com prorrogação/.test(r.text) && !/90 minutos \+ prorrogação/.test(r.text), "texto de regra antigo");
      assert(await overflowX(page) <= 0, `transborda ${await overflowX(page)}px`);
      const low = await lowContrast(page, "#rulesExamples"); assert(!low.length, `contraste: ${low[0]}`);
      assert(!errors.length, `erro: ${errors[0]}`);
      await ctx.close();
    });
  }
}
await test("copafem2027: D1 caminho em linguagem natural antes de o time existir (nunca 'Vencedora M49')", async () => {
  const { ctx, page } = await open("/bolao/copafem2027/", 1280, { wait: "#bracketMount .bkt-match" });
  const names = await page.evaluate(() => [...document.querySelectorAll("#bracketMount .is-tbd .bkt-pick__name")].map(e => e.textContent));
  assert(names.some(n => /^Quem passar entre 1º A e 2º B$/.test(n)), `QF: ${names.slice(16, 20)}`);
  assert(names.some(n => /^Quem perder o jogo M61 \(Semifinais\)$/.test(n)), "3º lugar");
  assert(!names.some(n => /Vencedora M|Perdedora M/.test(n)), `slot cru: ${names.find(n => /M\d/.test(n))}`);
  await ctx.close();
});
await test("cdb2027: D1 jogos mostram 'Quem passar entre X e Y' em vez do id do confronto", async () => {
  const { ctx, page } = await open("/bolao/cdb2027/", 375, { wait: "#uxStatus .ux-badge" });
  await EXAMPLE.cdb2027(page);
  await page.evaluate(() => document.querySelector('[data-section="games"]').click());
  const txt = await page.textContent("#gamesList");
  assert(/Quem passar entre Exemplo 1 e Exemplo 2/.test(txt) && !/Vencedor de f\d/.test(txt), "caminho");
  await ctx.close();
});
for (const [id, btn, host] of [["copafem2027", "#groupSmartPick", "#uxSimGroups"], ["lib2027", "#smartPick", "#uxSim"]]) {
  await test(`${id}: G5 marca "Simulação" depois do simulador`, async () => {
    const { ctx, page, errors } = await open(`/bolao/${id}/`, 375, { wait: "#uxStatus .ux-badge" });
    if (id === "lib2027") await EXAMPLE.lib2027(page);
    assert(await page.evaluate(h => document.querySelector(h)?.hidden !== false, host), "marca visível antes de simular");
    await page.evaluate(b => document.querySelector(b).click(), btn);
    const r = await page.evaluate(h => ({ hidden: document.querySelector(h)?.hidden, text: document.querySelector(h)?.textContent || "" }), host);
    assert(r.hidden === false && /Simulação/.test(r.text), JSON.stringify(r));
    const low = await lowContrast(page, host); assert(!low.length, `contraste: ${low[0]}`);
    assert(!errors.length, `erro: ${errors[0]}`);
    await ctx.close();
  });
}

await browser.close();
await srv.close?.();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
