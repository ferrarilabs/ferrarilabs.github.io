#!/usr/bin/env node
/**
 * REENVIO DE COMPROVANTE DOS POOLS 2027 — EXECUTADO num PostgreSQL de verdade (PGlite, efêmero).
 *
 * O par estático (`test_receipt_resend_request.mjs`) roda no CI e prova a FORMA. Este prova o
 * COMPORTAMENTO de supabase/migrations/20261218120000_pool2027_receipt_resend_request.sql sobre a
 * cadeia de DDL real do repositório (construtor do staging, `scripts/staging/lib/db.mjs`).
 *
 *   E1  a cadeia real constrói (falha tolerada só a de sempre) e a allowlist nasce VAZIA;
 *   E2  DESLIGADO: anon recebe "competicao invalida" para TODO pool (2026 e 2027), nada gravado;
 *   E3  ACL: anon/authenticated executam a RPC; o resolvedor é só service_role; o log não tem
 *       GRANT para cliente;
 *   E4  ativação DOCUMENTADA (texto de 2027_DB_MIGRATIONS.md) só neste banco, para br2027 e
 *       copafem2027, reaplicável; com br2026 ela ABORTA; br2026 posto na allowlist à força continua
 *       recusado pela RPC; cdb2027 (fora da allowlist) recusado;
 *   E5  e-mail existente (com caixa/espaços diferentes): {"ok":true}; enfileira SÓ as entradas
 *       registradas deste pool — nem a removida, nem a do outro pool com o mesmo e-mail;
 *       payload = {pool, entryId}, sem endereço; chave com pool, entrada e balde de tempo;
 *   E6  e-mail inexistente: resposta IDÊNTICA, nada enfileirado; o log não guarda e-mail nem IP;
 *   E7  limite por ENTRADA: 1 a cada 24h (resposta idêntica quando barrado) e 3 em 7 dias;
 *   E8  limite por E-MAIL: 3/hora; o 4º pedido não enfileira (resposta idêntica);
 *   E9  limite por REDE: 10/hora por IP (cf-connecting-ip, x-forwarded-for) e balde compartilhado
 *       sem cabeçalho;
 *   E10 sintaxe do e-mail inválida levanta erro;
 *   E11 resolvedor: devolve o e-mail REGISTRADO (não o digitado); fecha para evento inexistente,
 *       tipo errado, liquidado, payload adulterado, entrada removida, entrada de outro pool,
 *       e-mail divergente em bolao_entry_private e pool desligado;
 *   E12 reaplicar a migração duas vezes, com dados e depois da ativação: aplica, volta a allowlist
 *       VAZIA (falha fechado) e preserva o log;
 *   E13 o rollback RECUSA com dados; sem dados reverte, e a migração reaplica depois.
 *
 * Nenhuma rede, nenhuma credencial, nenhum contato com produção. Dados sintéticos (.invalid).
 *
 *   PGLITE_DIR=~/.cache/fl-staging/node_modules node scripts/db/test_receipt_resend_pglite.mjs
 *
 * Sem PGLITE_DIR, sai com SKIP (código 0) dizendo por quê — nunca finge ter rodado.
 */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PGLITE_DIR = process.env.PGLITE_DIR;
if (!PGLITE_DIR || !existsSync(join(PGLITE_DIR, "@electric-sql/pglite"))) {
  console.log("SKIP: PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (ver cabeçalho).");
  process.exit(0);
}
const { constroi, prepara } = await import(pathToFileURL(join(RAIZ, "scripts/staging/lib/db.mjs")).href);

const MIG = "supabase/migrations/20261218120000_pool2027_receipt_resend_request.sql";
const RB = "supabase/rollbacks/20261218120000_pool2027_receipt_resend_request.rollback.sql";
const FALHA_ESPERADA = "20260813230000_operator_approved_email_canonicalization.sql";
const TIPO = "pool2027.receipt_resend";
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { console.log(`  ✓ ${m}`); pass++; } else { console.log(`  ✗ ${m}${extra ? `\n      ${extra}` : ""}`); fail++; } };

console.log("\nReenvio de comprovante 2027 — execução real (PGlite)\n");
const { db, relatorio } = await constroi();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const um = async (sql, p) => (await q(sql, p))[0];
const tenta = async (sql) => { try { await db.exec(sql); return "ok"; } catch (e) { await db.exec("rollback").catch(() => {}); return e.message; } };

async function comoPapel(papel, fn, headers) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${papel}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: papel })]);
    if (headers != null) await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify(headers)]);
    return fn(tx);
  });
}
/** Pede o reenvio como anon (o navegador). Devolve { r } (jsonb já parseado) ou { erro }. */
async function pede(pool, email, headers = { "cf-connecting-ip": "203.0.113.10" }, papel = "anon") {
  try {
    return { r: await comoPapel(papel, async (tx) => (await tx.query("select public.request_receipt_resend($1, $2) r", [pool, email])).rows[0].r, headers) };
  } catch (e) { return { erro: e.message }; }
}
async function resolve_(id, papel = "service_role") {
  try {
    return await comoPapel(papel, async (tx) => (await tx.query("select * from public.op_pool2027_receipt_resend_recipient($1)", [id])).rows[0]);
  } catch (e) { return { erro: e.message }; }
}
const eventos = async () => q(`select outbox_event_id id, idempotency_key k, payload, status::text from bolao.outbox_events
  where event_type = '${TIPO}' order by created_at, idempotency_key`);
const limpa = async () => {
  await db.exec(`delete from bolao.receipt_resend_requests; delete from bolao.outbox_events where event_type = '${TIPO}'`);
};
// Simula a passagem do tempo: o log anda para trás e a chave do evento antigo sai do balde do dia.
let envelhecimentos = 0;
const envelhece = async (horas) => {
  envelhecimentos++;
  await db.exec(`update bolao.receipt_resend_requests set requested_at = requested_at - interval '${horas} hours';
    update bolao.outbox_events set idempotency_key = idempotency_key || ':antigo-${envelhecimentos}', created_at = created_at - interval '${horas} hours'
     where event_type = '${TIPO}' and idempotency_key not like '%:antigo-%'`);
};
const ALLOW = (pools) => `create or replace function bolao.receipt_resend_allowed_pools() returns text[]
  language sql immutable set search_path = pg_catalog as $$ select array[${pools.map((p) => `'${p}'`).join(",")}]::text[] $$;`;

// ── E1 ──────────────────────────────────────────────────────────────────────────────────────
const inesperadas = relatorio.falhas.filter((f) => !f.file.endsWith(FALHA_ESPERADA));
ok(inesperadas.length === 0 && relatorio.arquivos.some((f) => f.endsWith("20261218120000_pool2027_receipt_resend_request.sql")),
  `E1 cadeia real (${relatorio.arquivos.length} arquivos, inclui 20261218120000); falha tolerada só ${FALHA_ESPERADA}`,
  inesperadas.map((f) => `${f.file}: ${f.erro}`).join(" | "));
ok((await um("select cardinality(bolao.receipt_resend_allowed_pools()) n")).n === 0, "E1 allowlist do reenvio VAZIA");

// ── fixtures: entradas sintéticas gravadas como o escritor 2027 grava ──────────────────────────
async function entrada(pool, nome, email, { deleted = false, privado = email } = {}) {
  const id = (await um("select gen_random_uuid()::text id")).id;
  await db.query(`
    with pl as (select pl.pool_id, f.pool_fee_schedule_id, f.fee_amount, f.currency from bolao.pools pl
                  join bolao.pool_fee_schedule f on f.pool_id = pl.pool_id and f.effective_to is null where pl.slug = $1),
         pa as (insert into bolao.participants (display_name, email) values ($2, $3) returning participant_id)
    insert into bolao.pool_entries (pool_entry_id, pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency,
       pool_fee_schedule_id, state, submitted_at, legacy_entry_id, display_label, is_demo)
    select $4::uuid, pl.pool_id, pa.participant_id, 'main', pl.fee_amount, pl.currency, pl.pool_fee_schedule_id,
           'submitted', now() - interval '1 day', $4::uuid, $2, false from pl, pa`, [pool, nome, email, id]);
  if (privado !== null) {
    await db.query(`insert into public.bolao_entry_private (pool_id, entry_ref, participant_email) values ($1, $2, $3)`, [pool, id, privado]);
  }
  if (deleted) await db.query("update bolao.pool_entries set deleted_at = now(), state = 'withdrawn' where pool_entry_id = $1", [id]);
  return id;
}
const EMAIL_A = "Fan.One@Resend.invalid";           // como foi REGISTRADO (caixa mista)
const DIGITADO_A = "  fan.one@RESEND.INVALID ";     // como o solicitante digita
const A1 = await entrada("br2027", "QA Um", EMAIL_A);
const A2 = await entrada("br2027", "QA Um bis", EMAIL_A);
const AX = await entrada("br2027", "QA Um removida", EMAIL_A, { deleted: true });
const AF = await entrada("copafem2027", "QA Um outra", EMAIL_A);
const B1 = await entrada("br2027", "QA Dois", "fan.two@resend.invalid");
const C1 = await entrada("br2027", "QA Tres", "fan.three@resend.invalid", { privado: "outra.pessoa@resend.invalid" });

// ── E2 desligado ────────────────────────────────────────────────────────────────────────────
const TODOS = ["br2027", "cdb2027", "lib2027", "copafem2027", "br2026", "cdb2026", "main"];
const recusas = [];
for (const p of TODOS) recusas.push([p, await pede(p, DIGITADO_A)]);
ok(recusas.every(([, r]) => r.erro === "request_receipt_resend: competicao invalida"),
  "E2 desligado: os 7 pools (2026 e 2027) recusados com 'competicao invalida'", JSON.stringify(recusas));
ok((await um("select count(*)::int n from bolao.receipt_resend_requests")).n === 0 && (await eventos()).length === 0,
  "E2 nada gravado (log e fila vazios)");

// ── E3 ACL ──────────────────────────────────────────────────────────────────────────────────
const acl = await um(`select
  has_function_privilege('anon','public.request_receipt_resend(text,text)','execute') a_rpc,
  has_function_privilege('authenticated','public.request_receipt_resend(text,text)','execute') u_rpc,
  has_function_privilege('anon','public.op_pool2027_receipt_resend_recipient(uuid)','execute') a_res,
  has_function_privilege('authenticated','public.op_pool2027_receipt_resend_recipient(uuid)','execute') u_res,
  has_function_privilege('service_role','public.op_pool2027_receipt_resend_recipient(uuid)','execute') s_res,
  has_table_privilege('anon','bolao.receipt_resend_requests','select') a_log,
  has_table_privilege('authenticated','bolao.receipt_resend_requests','insert') u_log,
  (select relforcerowsecurity from pg_class where oid = 'bolao.receipt_resend_requests'::regclass) forca,
  (select count(*)::int from pg_policies where schemaname = 'bolao' and tablename = 'receipt_resend_requests') politicas`);
ok(acl.a_rpc && acl.u_rpc && !acl.a_res && !acl.u_res && acl.s_res && !acl.a_log && !acl.u_log && acl.forca && acl.politicas === 0,
  "E3 RPC anon/authenticated; resolvedor só service_role; log sem GRANT, RLS forçada, zero políticas", JSON.stringify(acl));
const anonRes = await resolve_("00000000-0000-0000-0000-000000000000", "anon");
ok(/permission denied/.test(anonRes.erro || ""), `E3 anon chamando o resolvedor: ${anonRes.erro}`);

// ── E4 ativação simulada (SÓ neste banco) ────────────────────────────────────────────────────
const secAt = ler("docs/bolao/2027_DB_MIGRATIONS.md").split(/^### /m).find((x) => /^Ativação do reenvio/.test(x));
const ATIVACAO = (pools) => /```sql\n([\s\S]*?)```/.exec(secAt)[1].replace("<POOLS>", pools.map((p) => `'${p}'`).join(","));
const at1 = await tenta(prepara(ATIVACAO(["br2027", "copafem2027"])));
const vig = (await um("select bolao.receipt_resend_allowed_pools() a")).a;
ok(at1 === "ok" && JSON.stringify(vig) === '["br2027","copafem2027"]', `E4 ativação DOCUMENTADA (br2027, copafem2027) aplica com a prova: ${at1}; ${JSON.stringify(vig)}`);
ok((await tenta(prepara(ATIVACAO(["br2027", "copafem2027"])))) === "ok", "E4 ativação documentada é reaplicável");
const at26 = await tenta(prepara(ATIVACAO(["br2027", "br2026"])));
ok(/RESEND_ATIVACAO_INVALIDA: br2026 \(request_receipt_resend: competicao invalida\)/.test(at26)
  && JSON.stringify((await um("select bolao.receipt_resend_allowed_pools() a")).a) === '["br2027","copafem2027"]',
  `E4 ativação com br2026 ABORTA e a transação volta inteira: ${at26}`);
// Por engano, sem a prova: br2026 na allowlist mesmo assim.
await db.exec(ALLOW(["br2027", "copafem2027", "br2026"]));
const r26 = await pede("br2026", DIGITADO_A);
const rcdb = await pede("cdb2027", DIGITADO_A);
ok(r26.erro === "request_receipt_resend: competicao invalida", `E4 br2026 recusado mesmo allowlistado: ${r26.erro}`);
ok(rcdb.erro === "request_receipt_resend: competicao invalida", `E4 cdb2027 fora da allowlist recusado: ${rcdb.erro}`);

// ── E5 e-mail existente ─────────────────────────────────────────────────────────────────────
const rA = await pede("br2027", DIGITADO_A);
const ev = await eventos();
const ids = ev.map((e) => e.payload.entryId).sort();
ok(JSON.stringify(rA.r) === '{"ok": true}' || JSON.stringify(rA.r) === '{"ok":true}', `E5 resposta: ${JSON.stringify(rA)}`);
ok(JSON.stringify(ids) === JSON.stringify([A1, A2].sort()), "E5 enfileira exatamente as 2 entradas registradas do br2027 (nem a removida, nem a do copafem2027)",
  JSON.stringify({ ids, A1, A2, AX, AF }));
ok(ev.every((e) => JSON.stringify(Object.keys(e.payload).sort()) === '["entryId","pool"]' && e.payload.pool === "br2027"
  && !JSON.stringify(e.payload).includes("@")), "E5 payload = {pool, entryId}, sem endereço", JSON.stringify(ev.map((e) => e.payload)));
ok(ev.every((e) => new RegExp(`^${TIPO.replace(".", "\\.")}:br2027:${e.payload.entryId}:d\\d+$`).test(e.k)),
  "E5 chave de idempotência = tipo:pool:entrada:balde-do-dia", ev.map((e) => e.k).join(" "));
const log1 = await um("select * from bolao.receipt_resend_requests order by requested_at desc limit 1");
ok(log1.outcome === "queued" && log1.matched_count === 2 && log1.email_hash === sha("email:fan.one@resend.invalid")
  && log1.network_hash === sha("net:203.0.113.10") && log1.network_source === "cf-connecting-ip",
  "E5 log: queued, 2 casadas, hash do e-mail NORMALIZADO e do IP", JSON.stringify(log1));

// ── E6 e-mail inexistente ───────────────────────────────────────────────────────────────────
const antes6 = (await eventos()).length;
const rN = await pede("br2027", "ninguem@resend.invalid", { "cf-connecting-ip": "203.0.113.11" });
ok(JSON.stringify(rN.r) === JSON.stringify(rA.r), `E6 resposta IDÊNTICA para e-mail inexistente: ${JSON.stringify(rN)}`);
ok((await eventos()).length === antes6, "E6 nada enfileirado");
const logTxt = JSON.stringify(await q("select * from bolao.receipt_resend_requests"));
ok(!logTxt.includes("@") && !logTxt.includes("203.0.113") && !/resend\.invalid/i.test(logTxt), "E6 o log não guarda e-mail nem IP crus");
ok((await um("select count(*)::int n from bolao.receipt_resend_requests where outcome = 'no_match'")).n === 1, "E6 log: no_match");

// ── E7 limite por ENTRADA ───────────────────────────────────────────────────────────────────
await limpa();
const pedeB = (ip) => pede("br2027", "FAN.TWO@resend.invalid", { "cf-connecting-ip": ip });
let rb = await pedeB("198.51.100.1");
ok((await eventos()).length === 1, "E7 1º pedido de B enfileira 1");
rb = await pedeB("198.51.100.2");
ok(JSON.stringify(rb.r) === JSON.stringify(rA.r) && (await eventos()).length === 1, "E7 2º pedido em <24h: resposta idêntica, nada novo");
ok((await um("select outcome from bolao.receipt_resend_requests order by requested_at desc, receipt_resend_request_id limit 1")) &&
  (await um("select count(*)::int n from bolao.receipt_resend_requests where outcome = 'throttled_entry'")).n === 1, "E7 log: throttled_entry");
await envelhece(25);
await pedeB("198.51.100.3");
ok((await eventos()).length === 2, "E7 depois de 24h: enfileira de novo (2 na semana)");
await envelhece(25);
await pedeB("198.51.100.4");
ok((await eventos()).length === 3, "E7 depois de mais 24h: 3 na semana");
await envelhece(25);
rb = await pedeB("198.51.100.5");
ok((await eventos()).length === 3 && JSON.stringify(rb.r) === JSON.stringify(rA.r), "E7 4º em 7 dias: teto semanal (3) barra, resposta idêntica");
await envelhece(24 * 5);
await pedeB("198.51.100.6");
ok((await eventos()).length === 4, "E7 passados 7 dias do 1º: volta a enfileirar");

// ── E8 limite por E-MAIL ────────────────────────────────────────────────────────────────────
await limpa();
for (let i = 0; i < 3; i++) await pede("br2027", "inexistente.x@resend.invalid", { "cf-connecting-ip": `192.0.2.${i + 1}` });
const r8 = await pede("br2027", "inexistente.x@resend.invalid", { "cf-connecting-ip": "192.0.2.9" });
ok(JSON.stringify(r8.r) === JSON.stringify(rA.r) && (await um("select count(*)::int n from bolao.receipt_resend_requests where outcome = 'throttled_requester'")).n === 1,
  "E8 4º pedido do mesmo e-mail em 1h: throttled_requester, resposta idêntica");
await limpa();
for (let i = 0; i < 3; i++) await pede("br2027", `${i ? " " : ""}fan.one@resend.INVALID`, { "cf-connecting-ip": `192.0.2.${20 + i}` });
// 1º pedido enfileirou A1/A2; os 2 seguintes barrados por entrada. Zera só a fila e as marcas de entrada:
await db.exec(`delete from bolao.outbox_events where event_type = '${TIPO}'; update bolao.receipt_resend_requests set queued_entry_ids = '{}', outcome = 'no_match'`);
const r8b = await pede("br2027", DIGITADO_A, { "cf-connecting-ip": "192.0.2.30" });
ok(JSON.stringify(r8b.r) === JSON.stringify(rA.r) && (await eventos()).length === 0,
  "E8 e-mail que CASA, entradas elegíveis, mas 4º pedido em 1h: nada enfileirado");

// ── E9 limite por REDE ──────────────────────────────────────────────────────────────────────
await limpa();
for (let i = 0; i < 10; i++) await pede("br2027", `varre${i}@resend.invalid`, { "x-forwarded-for": "198.51.100.77, 10.0.0.1" });
const r9 = await pede("br2027", "fan.two@resend.invalid", { "x-forwarded-for": "198.51.100.77, 10.0.0.2" });
const l9 = await um("select network_source, network_hash from bolao.receipt_resend_requests limit 1");
ok(l9.network_source === "x-forwarded-for" && l9.network_hash === sha("net:198.51.100.77"), "E9 x-forwarded-for: primeiro item, hash do IP", JSON.stringify(l9));
ok(JSON.stringify(r9.r) === JSON.stringify(rA.r) && (await eventos()).length === 0
  && (await um("select count(*)::int n from bolao.receipt_resend_requests where outcome = 'throttled_requester'")).n === 1,
  "E9 11º pedido da mesma rede em 1h (e-mail que casa): barrado, nada enfileirado, resposta idêntica");
const r9b = await pede("br2027", "fan.two@resend.invalid", { "cf-connecting-ip": "198.51.100.78" });
ok(JSON.stringify(r9b.r) === JSON.stringify(rA.r) && (await eventos()).length === 1, "E9 outra rede: enfileira");
await limpa();
for (let i = 0; i < 10; i++) await pede("br2027", `semcab${i}@resend.invalid`, {});
await pede("br2027", "fan.two@resend.invalid", null); // sem request.headers nenhum
const l9c = await q("select network_source s, network_hash h, outcome from bolao.receipt_resend_requests");
ok(l9c.every((x) => x.s === "none" && x.h === sha("net:none")) && (await eventos()).length === 0
  && l9c.filter((x) => x.outcome === "throttled_requester").length === 1, "E9 sem cabeçalho: balde compartilhado 'none', 11º barrado",
  JSON.stringify(l9c.map((x) => x.outcome)));

// ── E10 sintaxe ─────────────────────────────────────────────────────────────────────────────
await limpa();
const sint = [];
for (const e of ["nao-e-email", "", "   ", null, "a@b", "dois@@resend.invalid", "x".repeat(250) + "@resend.invalid"]) sint.push(await pede("br2027", e));
ok(sint.every((r) => r.erro === "request_receipt_resend: e-mail ausente ou com sintaxe invalida"), "E10 sintaxe inválida levanta erro", JSON.stringify(sint));
ok((await um("select count(*)::int n from bolao.receipt_resend_requests")).n === 0, "E10 ... e não grava nada");

// ── E11 resolvedor ──────────────────────────────────────────────────────────────────────────
await limpa();
await pede("br2027", DIGITADO_A, { "cf-connecting-ip": "203.0.113.50" });
await pede("br2027", "fan.three@resend.invalid", { "cf-connecting-ip": "203.0.113.51" });
const ev11 = await eventos();
const evA1 = ev11.find((e) => e.payload.entryId === A1), evA2 = ev11.find((e) => e.payload.entryId === A2);
const evC1 = ev11.find((e) => e.payload.entryId === C1);
const res1 = await resolve_(evA1.id);
ok(res1.allowed === true && res1.recipient === EMAIL_A && res1.pool === "br2027" && res1.entry_id === A1 && res1.reason === "OK",
  `E11 devolve o e-mail REGISTRADO (${EMAIL_A}), não o digitado`, JSON.stringify(res1));
const fechado = (r, motivo) => r.allowed === false && r.recipient === null && r.reason === motivo;
ok(fechado(await resolve_("00000000-0000-0000-0000-000000000000"), "EVENTO_INEXISTENTE"), "E11 evento inexistente: fechado");
const canario = await um(`insert into bolao.outbox_events (idempotency_key, channel, event_type, payload)
  values ('canary.probe:qa-resend', 'email', 'canary.probe', $1::jsonb) returning outbox_event_id id`, [JSON.stringify({ pool: "br2027", entryId: A1 })]);
ok(fechado(await resolve_(canario.id), "TIPO_ERRADO"), "E11 tipo errado (mesmo payload): fechado");
const adult = await um(`insert into bolao.outbox_events (idempotency_key, channel, event_type, payload)
  values ('${TIPO}:qa-adulterado', 'email', '${TIPO}', $1::jsonb) returning outbox_event_id id`,
  [JSON.stringify({ pool: "br2027", entryId: A1, email: "atacante@resend.invalid" })]);
ok(fechado(await resolve_(adult.id), "PAYLOAD_INVALIDO"), "E11 payload com chave a mais (endereço injetado): fechado");
const cruz = await um(`insert into bolao.outbox_events (idempotency_key, channel, event_type, payload)
  values ('${TIPO}:qa-cruzado', 'email', '${TIPO}', $1::jsonb) returning outbox_event_id id`, [JSON.stringify({ pool: "copafem2027", entryId: A1 })]);
ok(fechado(await resolve_(cruz.id), "ENTRADA_INDISPONIVEL"), "E11 entrada de OUTRO pool: fechado");
await db.query("update bolao.outbox_events set status = 'in_flight', lease_owner = 'qa', lease_expires_at = now() + interval '5 minutes' where outbox_event_id = $1", [evA1.id]);
ok((await resolve_(evA1.id)).allowed === true, "E11 em voo (lease): ainda resolve");
await db.query("update bolao.outbox_events set status = 'sent', lease_owner = null, lease_expires_at = null where outbox_event_id = $1", [evA1.id]);
ok(fechado(await resolve_(evA1.id), "EVENTO_LIQUIDADO"), "E11 liquidado (sent): fechado");
await db.query("update bolao.pool_entries set deleted_at = now(), state = 'withdrawn' where pool_entry_id = $1", [A2]);
ok(fechado(await resolve_(evA2.id), "ENTRADA_INDISPONIVEL"), "E11 entrada removida depois de enfileirar: fechado");
ok(fechado(await resolve_(evC1.id), "EMAIL_DIVERGENTE"), "E11 bolao_entry_private diverge de participants: fechado");
const evB = (await pede("br2027", "fan.two@resend.invalid", { "cf-connecting-ip": "203.0.113.52" }), (await eventos()).find((e) => e.payload.entryId === B1));
ok((await resolve_(evB.id)).allowed === true, "E11 B resolve com a allowlist ligada");
await db.exec(ALLOW([]));
ok(fechado(await resolve_(evB.id), "POOL_NAO_ATIVO"), "E11 allowlist desligada depois de enfileirar: fechado");
await db.exec(ALLOW(["br2027", "copafem2027", "br2026"]));
await db.exec("delete from bolao.outbox_events where event_type = 'canary.probe'");

// ── E12 reaplicar a migração (duas vezes, com dados, depois da ativação) ──────────────────────
const nLog = (await um("select count(*)::int n from bolao.receipt_resend_requests")).n;
const re1 = await tenta(prepara(ler(MIG)));
const re2 = await tenta(prepara(ler(MIG)));
ok(re1 === "ok" && re2 === "ok", `E12 migração reaplicada 2x com dados e ativação simulada: ${re1} / ${re2}`);
ok((await um("select cardinality(bolao.receipt_resend_allowed_pools()) n")).n === 0
  && (await pede("br2027", DIGITADO_A)).erro === "request_receipt_resend: competicao invalida",
  "E12 ... falha FECHADO: allowlist volta VAZIA, br2027 recusado");
ok((await um("select count(*)::int n from bolao.receipt_resend_requests")).n === nLog && nLog > 0, `E12 ... log preservado (${nLog} linhas)`);

// ── E13 rollback ────────────────────────────────────────────────────────────────────────────
const rb1 = await tenta(prepara(ler(RB)));
ok(/ROLLBACK_RECUSADO: bolao\.receipt_resend_requests/.test(rb1), `E13 rollback com log RECUSA: ${rb1}`);
await db.exec("delete from bolao.receipt_resend_requests");
const rb2 = await tenta(prepara(ler(RB)));
ok(/ROLLBACK_RECUSADO: ha eventos pool2027\.receipt_resend/.test(rb2), `E13 rollback com evento na fila RECUSA: ${rb2}`);
await limpa();
const rb3 = await tenta(prepara(ler(RB)));
const sumiu = await um(`select to_regprocedure('public.request_receipt_resend(text,text)') a, to_regprocedure('public.op_pool2027_receipt_resend_recipient(uuid)') b,
  to_regclass('bolao.receipt_resend_requests') c, to_regprocedure('bolao.receipt_resend_allowed_pools()') d, to_regprocedure('bolao.receipt_resend_limits()') e`);
ok(rb3 === "ok" && Object.values(sumiu).every((v) => v === null), `E13 rollback sem dados reverte tudo: ${rb3}`, JSON.stringify(sumiu));
const pe = await um("select count(*)::int n from bolao.pool_entries");
ok(pe.n === 6, "E13 ... e não toca entradas");
const re3 = await tenta(prepara(ler(MIG)));
ok(re3 === "ok" && (await um("select cardinality(bolao.receipt_resend_allowed_pools()) n")).n === 0, `E13 migração reaplica depois do rollback: ${re3}`);

console.log(`\n${pass} ok, ${fail} falha(s)\n`);
process.exit(fail ? 1 : 0);
