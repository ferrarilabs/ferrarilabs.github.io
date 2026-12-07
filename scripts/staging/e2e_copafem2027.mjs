#!/usr/bin/env node
/**
 * E2E do caminho de inscrição do COPAFEM2027 no staging (Playwright + banco efêmero). Nada aqui
 * toca produção: o banco é o PGlite do staging, o Supabase é o shim local, o e-mail é CAPTURADO.
 *
 *  1. sobe banco + shim + estático (porta 8473), com `database.enabled`/`emailjs.enabled` do
 *     copafem2027 LIGADOS SÓ NA RESPOSTA SERVIDA (simula o PR de publicação) e o override de
 *     escrita do app (o guard de isolamento bloqueia navegador automatizado);
 *  2. a página da prévia NÃO carrega a biblioteca do EmailJS (o PR de publicação acrescenta a tag
 *     e abre o CSP). Aqui o stub do staging — que só GRAVA em staging-out/emails/ — é injetado pelo
 *     Playwright no lugar da tag. Toda requisição para fora de 127.0.0.1 é abortada e listada;
 *  3. antes da ativação: o app mostra o prazo FECHADO (o servidor publica `cutoffAt: null` = fechado,
 *     e o app trata o prazo como o servidor) e o `submit_entry` direto (anon) é recusado;
 *  4. aplica no banco efêmero a ativação EXATA de docs/bolao/2027_DB_MIGRATIONS.md (prazo sintético);
 *  5. inscrição completa pelo navegador (48 placares + bracket pelos simuladores do próprio app) →
 *     linha no normalizado, PII só no privado, comprovante na tela, e-mail CAPTURADO (participante +
 *     cópia do admin), entrada no Ranking, projeção pública (anon) sem PII;
 *  5b. empate de 4 no grupo A que decide 1º/2º: o app barra sem escolha; um cliente que pula a tela é
 *     recusado pelo SERVIDOR (que recalcula a classificação); escolhida a ordem na tabela, entra;
 *  6. prazo vencido: o prazo do SERVIDOR passa com a página aberta → o salvar é RECUSADO e o toast diz
 *     o motivo; recarregando, o app mostra o prazo encerrado; `?staging_now=` depois do prazo trava.
 *
 *   PGLITE_DIR=<node_modules com pglite> node scripts/staging/e2e_copafem2027.mjs
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { sobe } from "./lib/server.mjs";
import { RAIZ, OUT } from "./lib/db.mjs";

const PORT = 8473;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { console.log(`  ✓ ${m}`); pass++; } else { console.log(`  ✗ ${m}`); fail++; } };

function sqlAtivacao(prazoIso) {
  const md = readFileSync(join(RAIZ, "docs/bolao/2027_DB_MIGRATIONS.md"), "utf8");
  const sec = md.split(/^## /m).find((s) => /^Ativação do COPAFEM2027/.test(s));
  if (!sec) throw new Error('docs/bolao/2027_DB_MIGRATIONS.md sem "## Ativação do COPAFEM2027"');
  return /```sql\n([\s\S]*?)```/.exec(sec)[1].replace("<PRAZO_UTC>", prazoIso);
}

const s = await sobe({ port: PORT, habilitar: { copafem2027: ["database", "emailjs"] }, permitirEscrita: true, log: (m) => console.log("  " + m) });
const sql = async (q, params = []) => {
  const r = await fetch(`${s.base}/__staging/sql`, { method: "POST", body: JSON.stringify({ sql: q, params }) });
  const j = await r.json();
  if (!r.ok) throw new Error(`sql: ${j.erro}`);
  return j.rows;
};
const anon = { apikey: "sb_publishable_staging", "Content-Type": "application/json" };
const emailsAntes = new Set(readdirSync(join(OUT, "emails")));
const stub = await (await fetch(`${s.base}/__staging/emailjs-stub.js`)).text();
const bloqueadas = [];
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ serviceWorkers: "block", locale: "pt-BR" });
  await ctx.addInitScript({ content: stub });
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "127.0.0.1" || u.hostname === "localhost") return route.continue();
    const corpo = route.request().postData();
    if (corpo) await fetch(`${s.base}/__staging/emails`, { method: "POST", body: JSON.stringify({ origem: "playwright-route-bloqueada", url: u.href, corpo }) });
    bloqueadas.push(`${route.request().method()} ${u.host}${u.pathname}`);
    return route.abort("blockedbyclient");
  });
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("dialog", (d) => d.accept());
  const toast = async () => (await page.locator(".bolao-toasts").innerText().catch(() => "")).trim().split("\n").slice(-1)[0] || "";

  console.log("\nE2E — staging copafem2027 (inscrição)\n");
  const resp = await page.goto(`${s.base}/bolao/copafem2027/`, { waitUntil: "load" });
  ok(resp.status() === 200, "página /bolao/copafem2027/ servida pelo staging");
  const cfg = await page.evaluate(() => ({ url: window.BOLAO_CONFIG.database.url, db: window.BOLAO_CONFIG.database.enabled,
    mail: window.BOLAO_CONFIG.emailjs.enabled, stub: !!window.emailjs }));
  ok(cfg.url === s.base && cfg.db === true && cfg.mail === true && cfg.stub,
    `config servido aponta para o shim (${cfg.url}); database/emailjs ligados SÓ na resposta; stub do EmailJS no lugar da tag`);
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content.replace(/\s+/g, " "));
  ok(/connect-src 'self';/.test(csp) && /script-src 'self';/.test(csp), "CSP servido idêntico ao do repositório (connect-src/script-src 'self')");

  // ── 3. antes da ativação: fechado nos dois lados ─────────────────────────────────────────
  await page.waitForTimeout(500);
  const fechado = await page.evaluate(() => ({ countdown: document.getElementById("countdown").textContent,
    salvar: document.getElementById("saveEntry").disabled, inputs: document.querySelector("#groupStageList input")?.disabled }));
  ok(fechado.salvar && fechado.inputs && /encerrad|fechad/i.test(fechado.countdown),
    `prazo do servidor NULL → app FECHADO como o servidor (contagem: ${JSON.stringify(fechado.countdown)}; salvar e placares desabilitados)`);
  const r0 = await fetch(`${s.base}/rest/v1/rpc/submit_entry`, { method: "POST", headers: anon,
    body: JSON.stringify({ p_pool_id: "copafem2027", p_entry_name: "QA direto", p_participant_email: "qa.direto@example.com", p_picks: {} }) });
  const c0 = await r0.json();
  ok(r0.status === 400 && c0.message === "submit_entry: competicao invalida", `allowlist vazia: POST rpc/submit_entry → HTTP ${r0.status} ${c0.message}`);

  // ── 4. ativação (texto exato do documento), só no banco efêmero ─────────────────────────
  const prazo = new Date(Math.ceil((Date.now() + 2 * 86400e3) / 1000) * 1000).toISOString();
  await s.db.exec(sqlAtivacao(prazo));  // vários comandos: direto no banco efêmero do processo
  const at = (await sql("select bolao.submit_entry_allowed_pools() allow, status::text st from bolao.pools where slug = 'copafem2027'"))[0];
  ok(JSON.stringify(at.allow) === '["copafem2027"]' && at.st === "open", `ativação de docs/bolao/2027_DB_MIGRATIONS.md aplicada: ${JSON.stringify(at)} prazo ${prazo}`);

  // ── 5. inscrição pelo navegador ─────────────────────────────────────────────────────────
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(600);
  const aberto = await page.evaluate(() => !document.getElementById("saveEntry").disabled);
  ok(aberto, "depois da ativação o app abre (prazo do servidor no futuro)");
  const preenche = async (nome) => {
    await page.click('.nav button[data-section="entry"]');
    await page.fill("#entryName", nome);
    await page.fill("#payerName", "Pagadora QA E2E");
    await page.fill("#participantEmail", "qa.e2e@example.com");
    await page.selectOption("#paymentMethod", "Venmo");
    await page.click("#groupSmartPick");
    await page.click("#smartPick");
  };
  await preenche("QA Fem E2E 01");
  const rpc = () => page.waitForResponse((r) => r.url().endsWith("/rest/v1/rpc/submit_entry"));
  const [r1] = await Promise.all([rpc(), page.click("#saveEntry")]);
  const c1 = await r1.json();
  ok(r1.status() === 200 && c1.created === true, `rpc/submit_entry pelo navegador → HTTP ${r1.status()} ${JSON.stringify(c1)}`);
  const id = c1.entryId;
  const corpo = JSON.parse(r1.request().postData());
  ok(JSON.stringify(Object.keys(corpo.p_picks)) === '["groupScores","groupTiebreaks","picks"]'
    && Object.keys(corpo.p_picks.groupScores).length === 48 && Object.keys(corpo.p_picks.picks).length === 16
    && Object.values(corpo.p_picks.picks).every((p) => JSON.stringify(Object.keys(p)) === '["goalsA","goalsB","advanceSide"]'),
    "payload enviado: 48 placares, desempates, 16 jogos só com placar + lado (sem times, sem sementes)");
  const linhas = (await sql(`select (select count(*)::int from bolao.predictions where pool_entry_id = $1::uuid) preds,
    (select count(*)::int from bolao.classification_predictions where pool_entry_id = $1::uuid) tbs,
    (select participant_email || '|' || payment_method from public.bolao_entry_private where entry_ref = $1::text) priv,
    (select display_label from bolao.pool_entries where pool_entry_id = $1::uuid) nome`, [id]))[0];
  ok(linhas.preds === 64 && linhas.nome === "QA Fem E2E 01" && linhas.priv === "qa.e2e@example.com|venmo",
    `banco: 64 palpites + ${linhas.tbs} escolhas de empate; PII só no privado (${linhas.priv})`);
  await page.waitForTimeout(800);
  const tela = await page.evaluate(() => {
    const box = document.getElementById("latestReceiptBox");
    return { comprovante: box && !box.classList.contains("hidden") ? box.querySelector("code")?.textContent : "",
      texto: box?.innerText || "", toast: document.querySelector(".bolao-toasts")?.innerText || "" };
  });
  ok(/^FEM27-[0-9A-F]{8}$/.test(tela.comprovante || "") && /Inscrição registrada/.test(tela.texto),
    `comprovante na tela: ${tela.comprovante}; toast: ${JSON.stringify(tela.toast.trim().split("\n").slice(-1)[0])}`);
  await page.waitForTimeout(800);
  const novos = readdirSync(join(OUT, "emails")).filter((f) => !emailsAntes.has(f)).map((f) => JSON.parse(readFileSync(join(OUT, "emails", f), "utf8")));
  const part = novos.find((e) => e.params?.to_email === "qa.e2e@example.com");
  const adm = novos.find((e) => /^Nova entrada \(Copa do Mundo Feminina - 2027\)/.test(e.params?.entry_name || ""));
  ok(part && adm && part.templateId === "template_xq7yzzb" && adm.templateId === "template_4sgp5r9"
    && part.params.receipt_code === tela.comprovante && /QA Fem E2E 01/.test(part.params.html_message),
    `e-mail CAPTURADO (nunca enviado): participante + cópia do admin, código ${part?.params?.receipt_code}`);
  ok(novos.every((e) => e.origem === "emailjs-browser-stub"), "todo e-mail passou pelo stub (nenhum pela rede)");
  await page.click('.nav button[data-section="ranking"]');
  await page.waitForTimeout(400);
  const ranking = await page.evaluate(() => document.getElementById("rankingList").innerText);
  ok(ranking.includes("QA Fem E2E 01"), "a aba Ranking lista \"QA Fem E2E 01\" (lida do servidor)");
  await page.click(`[data-rank-toggle="${id}"]`);
  await page.waitForTimeout(300);
  const detalhe = await page.evaluate((i) => document.querySelector(`[data-rank-detail="${i}"]`)?.innerText || "", id);
  ok(/A-1/.test(detalhe) && /1A|1º|Brazil|A\d/.test(detalhe), "\"Ver palpites\" monta os placares e o bracket derivado dos próprios palpites");
  const pub = await (await fetch(`${s.base}/rest/v1/bolao_state_normalized_public?id=eq.copafem2027&select=id,state`, { headers: anon })).json();
  const ent = pub[0]?.state?.entries || [];
  ok(ent.length === 1 && ent[0].id === id && Object.keys(ent[0].groupScores).length === 48 && !("seeds" in ent[0]), "projeção pública (anon, via shim) tem a entrada, sem sementes");
  ok(!/example\.com|@|Pagadora|venmo|participantEmail|payerName|paymentMethod/i.test(JSON.stringify(pub)), "projeção pública sem e-mail/pagador/meio");

  // ── 5b. empate que decide 1º/2º: o participante escolhe pelo navegador ──────────────────
  await page.click('.nav button[data-section="entry"]');
  await preenche("QA Fem E2E empate");
  for (const id of ["A-1", "A-2", "A-3", "A-4", "A-5", "A-6"]) {
    await page.fill(`[data-gm="${id}"] input[data-gm-side="A"]`, "1");
    await page.fill(`[data-gm="${id}"] input[data-gm-side="B"]`, "1");
  }
  await page.waitForTimeout(300);
  const nAntesTie = (await sql("select count(*)::int n from bolao.pool_entries"))[0].n;
  const chamadasAntes = (await (await fetch(`${s.base}/__staging/calls`)).json()).length;
  await page.click("#saveEntry");
  await page.waitForTimeout(400);
  const tTie = await toast();
  const chamadasDepois = (await (await fetch(`${s.base}/__staging/calls`)).json()).length;
  ok(tTie === "Grupo A: escolha a ordem das seleções empatadas." && chamadasDepois === chamadasAntes
    && (await sql("select count(*)::int n from bolao.pool_entries"))[0].n === nAntesTie,
    `grupo A todo 1x1 (empate de 4 que decide 1º/2º) sem escolha: o app barra antes do servidor (toast ${JSON.stringify(tTie)}, nenhuma chamada)`);
  // O servidor recusa a mesma entrada se um cliente pular a tela (mensagem do servidor, nada gravado).
  const direto = await page.evaluate(async (base) => {
    const c = window.BOLAO_CONFIG.database;
    const gs = {}; document.querySelectorAll("#groupStageList [data-gm]").forEach((r) => {
      const v = r.querySelectorAll("input"); gs[r.dataset.gm] = { goalsA: Number(v[0].value), goalsB: Number(v[1].value) }; });
    const ko = {}; for (let i = 49; i <= 64; i++) ko[String(i)] = { goalsA: 1, goalsB: 0, advanceSide: "A" };
    const r = await fetch(base + "/rest/v1/rpc/submit_entry", { method: "POST", headers: { apikey: c.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ p_pool_id: "copafem2027", p_entry_name: "QA direto", p_participant_email: "qa.direto2@example.com",
        p_picks: { groupScores: gs, groupTiebreaks: {}, picks: ko } }) });
    return { status: r.status, body: await r.json() };
  }, s.base);
  ok(direto.status === 400 && /groupTiebreaks\[A\]: empate que decide 1o\/2o sem escolha \(A1\/A2\/A3\/A4\)/.test(direto.body.message),
    `cliente que pula a escolha: o SERVIDOR recalcula a classificação e recusa → HTTP ${direto.status} ${direto.body.message}`);
  const selA = page.locator('#groupStageList select[data-tie-group="A"]');
  ok(await selA.count() === 4, `a tabela do grupo A mostra a escolha de ordem (${await selA.count()} posições)`);
  await selA.nth(0).selectOption("A3");
  await selA.nth(1).selectOption("A1");
  await selA.nth(2).selectOption("A4");
  await page.waitForTimeout(300);
  await page.click("#smartPick");             // a mudança de sementes limpa jogos do bracket: refaz pelo simulador
  await page.waitForTimeout(300);
  const [rt] = await Promise.all([rpc(), page.click("#saveEntry")]);
  const ct = await rt.json();
  const ordemA = (await sql(`select array_agg(club_name order by ordinal) o from bolao.classification_predictions
    where pool_entry_id = $1::uuid and zone = 'tiebreak:A'`, [ct.entryId]))[0]?.o;
  ok(rt.status() === 200 && ct.created === true && JSON.stringify(ordemA) === '["A3","A1","A4","A2"]',
    `escolhida a ordem A3, A1, A4 (A2 completada pelo app) → aceita; o banco guarda ${JSON.stringify(ordemA)}`);
  const pubT = await (await fetch(`${s.base}/rest/v1/bolao_state_normalized_public?id=eq.copafem2027&select=state`, { headers: anon })).json();
  const eT = pubT[0].state.entries.find((e) => e.id === ct.entryId);
  ok(JSON.stringify(eT?.groupTiebreaks?.A) === '["A3","A1","A4","A2"]', "projeção pública devolve a escolha de desempate do grupo A");

  // ── 6. prazo vencido ────────────────────────────────────────────────────────────────────
  await page.click('.nav button[data-section="entry"]');
  await preenche("QA Fem E2E 02");
  await sql("update bolao.pools set entry_cutoff_at = clock_timestamp() - interval '1 second' where slug = 'copafem2027'");
  const antes = (await sql("select count(*)::int n from bolao.pool_entries"))[0].n;
  const [r2] = await Promise.all([rpc(), page.click("#saveEntry")]);
  const c2 = await r2.json();
  await page.waitForTimeout(400);
  const t2 = await toast();
  const depois = (await sql("select count(*)::int n from bolao.pool_entries"))[0].n;
  ok(r2.status() === 400 && /prazo encerrado/.test(c2.message) && t2 === "O prazo de inscrições foi encerrado." && depois === antes,
    `prazo do servidor vencido com a página aberta → HTTP ${r2.status()} ${c2.message}; toast: ${JSON.stringify(t2)}; nada gravado`);
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(600);
  const fechou = await page.evaluate(() => document.getElementById("saveEntry").disabled && document.querySelector("#groupStageList input").disabled);
  ok(fechou, "recarregando: o app lê o prazo do servidor e mostra a inscrição encerrada");
  const p2 = await ctx.newPage();
  await p2.goto(`${s.base}/bolao/copafem2027/?staging_now=${encodeURIComponent(new Date(Date.parse(prazo) + 1000).toISOString())}`, { waitUntil: "load" });
  await p2.waitForTimeout(400);
  const rel = await p2.evaluate(() => ({ agora: new Date().toISOString(), salvar: document.getElementById("saveEntry").disabled }));
  ok(rel.salvar, `?staging_now (${rel.agora}) depois do prazo: salvar desabilitado`);
  await p2.close();

  const unicas = [...new Set(bloqueadas)];
  console.log(`\n  requisições externas bloqueadas (${unicas.length} distintas): ${unicas.join(", ") || "nenhuma"}`);
  const avisos = logs.filter((m) => /COPAFEM2027|staging|error/i.test(m));
  if (avisos.length) { console.log("  console do app (filtrado):"); for (const m of avisos.slice(0, 12)) console.log(`    ${m.slice(0, 200)}`); }
} finally {
  await browser.close();
  await s.fecha();
}
console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
