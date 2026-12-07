#!/usr/bin/env node
/**
 * SMOKE do staging (Playwright + banco efêmero). Exemplo do "QA monstro": nada aqui toca produção.
 *
 *  1. sobe banco + shim + estático (processo próprio, porta 8472), com `database.enabled` e
 *     `emailjs.enabled` do br2027 LIGADOS SÓ NA RESPOSTA SERVIDA (simula a PR de ativação);
 *  2. abre /bolao/br2027/ num Chromium em que TODA requisição para fora de 127.0.0.1 é abortada e
 *     listada (a do EmailJS é gravada em staging-out/emails/, nunca enviada);
 *  3. preenche o formulário de verdade → `submit_entry` é RECUSADO (allowlist vazia = produção hoje);
 *  4. aplica no banco efêmero o texto EXATO da ativação de docs/bolao/2027_DB_MIGRATIONS.md;
 *  5. salva de novo pelo navegador → confere a linha em bolao.pool_entries / bolao_entry_private /
 *     classification_predictions, a projeção pública (sem PII) via shim como anon, a tela e o
 *     comprovante capturado.
 *
 *   PGLITE_DIR=<node_modules com pglite> node scripts/staging/smoke.mjs
 * Enquanto a PR #847 não estiver em main, a DDL vem de origin/feat/db-2027-pools (automático,
 * avisado) ou de STAGING_REF.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { sobe } from "./lib/server.mjs";
import { RAIZ, OUT } from "./lib/db.mjs";
import { clubesBr2027 } from "./lib/seed.mjs";

const SMOKE_PORT = 8472;
let ref = process.env.STAGING_REF;
const temMigracoes2027 = readdirSync(join(RAIZ, "supabase/migrations")).some((f) => /_pools_2027_registry\.sql$/.test(f));
if (!ref && !temMigracoes2027) {
  try { execFileSync("git", ["rev-parse", "--verify", "origin/feat/db-2027-pools^{commit}"], { cwd: RAIZ, stdio: "ignore" }); ref = "origin/feat/db-2027-pools"; }
  catch { console.error("A árvore não tem as migrações 2027 (PR #847) e origin/feat/db-2027-pools não existe. Defina STAGING_REF."); process.exit(1); }
  console.log(`AVISO: migrações 2027 ausentes da árvore de trabalho — DDL lida de ${ref} (PR #847 ainda não mesclada).`);
}

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { console.log(`  ✓ ${m}`); pass++; } else { console.log(`  ✗ ${m}`); fail++; } };

const s = await sobe({ port: SMOKE_PORT, ref, habilitar: { br2027: ["database", "emailjs"] }, permitirEscrita: true, log: (m) => console.log("  " + m) });
const emailsAntes = new Set(readdirSync(join(OUT, "emails")));
const bloqueadas = [];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ serviceWorkers: "block", locale: "pt-BR" });
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "127.0.0.1" || u.hostname === "localhost") return route.continue();
    // Tudo que sai de 127.0.0.1 é ABORTADO, sem exceção por host. Requisição com corpo (ex.: uma
    // API de e-mail chamada por fora do stub) é gravada em staging-out/emails/ antes de abortar,
    // para o QA ver o que TERIA saído.
    const corpo = route.request().postData();
    if (corpo) await fetch(`${s.base}/__staging/emails`, { method: "POST", body: JSON.stringify({ origem: "playwright-route-bloqueada", url: u.href, corpo }) });
    bloqueadas.push(`${route.request().method()} ${u.host}${u.pathname}${corpo ? " (corpo gravado, não enviado)" : ""}`);
    return route.abort("blockedbyclient");
  });
  const page = await ctx.newPage();
  const consoleMsgs = [];
  page.on("console", (m) => consoleMsgs.push(`${m.type()}: ${m.text()}`));
  page.on("dialog", (d) => { consoleMsgs.push(`dialog: ${d.message()}`); d.dismiss(); });

  console.log("\nSmoke — staging br2027\n");
  const resp = await page.goto(`${s.base}/bolao/br2027/`, { waitUntil: "load" });
  ok(resp.status() === 200, "página /bolao/br2027/ servida pelo staging");
  const cfg = await page.evaluate(() => ({ url: window.BR2027_CONFIG.database.url, db: window.BR2027_CONFIG.database.enabled, mail: window.BR2027_CONFIG.emailjs.enabled }));
  ok(cfg.url === s.base && cfg.db === true && cfg.mail === true, `config servido aponta para o shim (${cfg.url}), database/emailjs ligados só na resposta`);

  const clubes = clubesBr2027();
  const preenche = async (nome) => {
    await page.click('.nav button[data-section="entry"]');
    await page.fill("#entryName", nome);
    await page.fill("#payerName", "Pagador QA Smoke");
    await page.fill("#participantEmail", "qa.smoke@example.com");
    await page.selectOption("#paymentMethod", "CashApp");
    const ids = ["br-g4-1", "br-g4-2", "br-g4-3", "br-g4-4", "br-sa-1", "br-sa-2", "br-sa-3", "br-sa-4", "br-sa-5", "br-sa-6", "br-z4-17", "br-z4-18", "br-z4-19", "br-z4-20"];
    for (let i = 0; i < ids.length; i++) await page.selectOption(`#${ids[i]}`, clubes[i]);
  };
  const rpcSubmit = () => page.waitForResponse((r) => r.url().endsWith("/rest/v1/rpc/submit_entry"));

  // ── 1. recusado com allowlist vazia ──────────────────────────────────────────────────────
  await preenche("QA Smoke 01");
  const [r1] = await Promise.all([rpcSubmit(), page.click("#saveEntryBtn")]);
  const c1 = await r1.json();
  ok(r1.status() === 400 && c1.code === "P0001" && c1.message === "submit_entry: competicao invalida",
    `allowlist vazia: POST rpc/submit_entry → HTTP ${r1.status()} ${JSON.stringify(c1)}`);
  const n0 = (await s.db.query("select count(*)::int n from bolao.pool_entries")).rows[0].n;
  ok(n0 === 0, `nenhuma linha em bolao.pool_entries depois da recusa (${n0})`);
  await page.waitForTimeout(300);
  const toast1 = await page.locator(".bolao-toasts").innerText().catch(() => "");
  ok(toast1.trim().length > 0, `a tela avisa a recusa (toast): ${JSON.stringify(toast1.trim().split("\n").slice(-1)[0] || "")}`);

  // ── 2. ativação (texto exato do documento), só no banco efêmero ─────────────────────────
  const at = await (await fetch(`${s.base}/__staging/seed`, { method: "POST", body: JSON.stringify({ cenario: "ativa-br2027" }) })).json();
  ok(JSON.stringify(at.depois?.allow) === JSON.stringify(["br2027"]) && at.depois?.status === "open",
    `ativação de docs/bolao/2027_DB_MIGRATIONS.md aplicada: allowlist=${JSON.stringify(at.depois?.allow)} status=${at.depois?.status} prazo=${at.depois?.cutoff}`);

  // ── 3. inscrição completa pelo navegador ───────────────────────────────────────────────
  const [r2] = await Promise.all([rpcSubmit(), page.click("#saveEntryBtn")]);
  const c2 = await r2.json();
  ok(r2.status() === 200 && c2.created === true && /^[0-9a-f-]{36}$/.test(c2.entryId), `ativado: rpc/submit_entry → HTTP ${r2.status()} ${JSON.stringify(c2)}`);
  const id = c2.entryId;
  const pe = (await s.db.query(`select pe.pool_entry_id::text a, pe.legacy_entry_id::text b, pe.display_label, pe.state::text, pl.slug,
      pe.expected_fee_amount::text fee from bolao.pool_entries pe join bolao.pools pl using (pool_id)`)).rows;
  ok(pe.length === 1 && pe[0].a === id && pe[0].b === id && pe[0].slug === "br2027" && pe[0].display_label === "QA Smoke 01",
    `bolao.pool_entries: ${JSON.stringify(pe)}`);
  const pv = (await s.db.query("select pool_id, participant_email, payer_name, payment_method from public.bolao_entry_private where entry_ref = $1", [id])).rows;
  ok(pv.length === 1 && pv[0].participant_email === "qa.smoke@example.com" && pv[0].payment_method === "cashapp", `bolao_entry_private (PII só aqui): ${JSON.stringify(pv)}`);
  const cp = (await s.db.query("select zone, count(*)::int n from bolao.classification_predictions where pool_entry_id = $1 group by 1 order by 1", [id])).rows;
  ok(JSON.stringify(cp) === JSON.stringify([{ zone: "g4", n: 4 }, { zone: "sa6", n: 6 }, { zone: "z4", n: 4 }]), `classification_predictions: ${JSON.stringify(cp)}`);

  const pub = await (await fetch(`${s.base}/rest/v1/bolao_state_normalized_public?id=eq.br2027&select=id,state`, { headers: { apikey: "sb_publishable_staging" } })).json();
  const ent = pub[0]?.state?.entries ?? [];
  ok(ent.length === 1 && ent[0].id === id && ent[0].picks?.g4?.[0] === clubes[0], `projeção pública (anon, via shim) tem a entrada ${id}`);
  ok(!/example\.com|participantEmail|payerName|paymentMethod/.test(JSON.stringify(pub)), "projeção pública sem e-mail/pagador/meio de pagamento");
  const outros = await (await fetch(`${s.base}/rest/v1/bolao_state_normalized_public?id=in.(cdb2027,lib2027,copafem2027)&select=id,state`, { headers: { apikey: "sb_publishable_staging" } })).json();
  ok(outros.length === 3 && outros.every((r) => r.state.entries.length === 0), "cdb2027/lib2027/copafem2027 continuam sem entradas");

  await page.waitForTimeout(500);
  const tela = await page.evaluate((entryId) => {
    const st = JSON.parse(localStorage.getItem(window.BR2027_CONFIG.storeKey) || "{}");
    const box = document.getElementById("receiptBox");
    return { noEstadoLocal: (st.entries || []).some((e) => e.id === entryId),
      comprovante: box && !box.classList.contains("hidden") ? (box.querySelector(".receipt-code")?.textContent || "") : "",
      toast: document.querySelector(".bolao-toasts")?.innerText.trim().split("\n").slice(-1)[0] || "" };
  }, id);
  ok(tela.noEstadoLocal, "o app recarregou o estado do servidor (loadRemoteState via shim) e a entrada está no estado local");
  ok(tela.comprovante.length > 0, `a tela mostra o comprovante (código ${tela.comprovante}); toast: ${JSON.stringify(tela.toast)}`);
  await page.click('.nav button[data-section="ranking"]');
  await page.waitForTimeout(300);
  const noRanking = await page.evaluate(() => document.getElementById("ranking").innerText.includes("QA Smoke 01"));
  ok(noRanking, "a aba Ranking lista \"QA Smoke 01\"");

  await page.waitForTimeout(800);
  const novos = readdirSync(join(OUT, "emails")).filter((f) => !emailsAntes.has(f));
  ok(novos.length >= 1, `comprovante CAPTURADO (não enviado): ${novos.map((f) => "staging-out/emails/" + f).join(", ") || "nenhum"}`);

  // ── 4. relógio: navegador por ?staging_now; servidor só movendo entry_cutoff_at ───────────
  const p2 = await ctx.newPage();
  await p2.goto(`${s.base}/bolao/br2027/?staging_now=2027-01-27T16:00:00Z`, { waitUntil: "load" });
  await p2.waitForTimeout(300);
  const rel = await p2.evaluate(() => ({ agora: new Date().toISOString(),
    navPalpites: document.querySelector('.nav button[data-section="entry"]')?.disabled === true,
    selects: document.getElementById("br-g4-1")?.disabled === true }));
  ok(rel.agora.startsWith("2027-01-27T16:00") && rel.navPalpites && rel.selects,
    `?staging_now: o navegador vê ${rel.agora}; o app trava a aba Palpites e os selects (prazo do app passou)`);
  await p2.close();
  await fetch(`${s.base}/__staging/seed`, { method: "POST", body: JSON.stringify({ cenario: "prazo", pool: "br2027", cutoff: new Date(Date.now() - 60000).toISOString() }) });
  const r3 = await fetch(`${s.base}/rest/v1/rpc/submit_entry`, { method: "POST", headers: { apikey: "sb_publishable_staging", "Content-Type": "application/json" },
    body: JSON.stringify({ p_pool_id: "br2027", p_entry_name: "QA Smoke 02", p_participant_email: "qa.smoke2@example.com",
      p_picks: { g4: clubes.slice(0, 4), sa6: clubes.slice(4, 10), z4: clubes.slice(10, 14) } }) });
  const c3 = await r3.json();
  ok(r3.status === 400 && /prazo encerrado/.test(c3.message), `prazo do SERVIDOR movido para o passado (entry_cutoff_at): HTTP ${r3.status} ${c3.message}`);

  const unicas = [...new Set(bloqueadas)];
  console.log(`\n  requisições externas bloqueadas (${unicas.length} distintas, ${bloqueadas.length} no total):`);
  for (const b of unicas) console.log(`    - ${b}`);
  const avisos = consoleMsgs.filter((m) => /staging|submit_entry|EMAIL|Email/.test(m));
  if (avisos.length) { console.log("  console do app (filtrado):"); for (const m of avisos.slice(0, 12)) console.log(`    ${m.slice(0, 220)}`); }
} finally {
  await browser.close();
  await s.fecha();
}
console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
