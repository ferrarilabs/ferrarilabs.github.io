#!/usr/bin/env node
/**
 * REENVIO DE COMPROVANTE DOS POOLS 2027 — prova ESTÁTICA, roda no CI (sem rede, sem banco).
 *
 * A migração 20261218120000_pool2027_receipt_resend_request cria `public.request_receipt_resend`
 * (anon) DESLIGADA. O par EXECUTADO num PostgreSQL de verdade é `test_receipt_resend_pglite.mjs`
 * (local, PGlite). Este prova a FORMA e reprova quando algo muda sozinho:
 *
 *   R1  migração e rollback existem; o rollback recusa com dados e remove os cinco objetos;
 *   R2  ALLOWLIST: a definição vigente de `bolao.receipt_resend_allowed_pools()` é vazia, salvo
 *       por migração de ativação (contrato abaixo) — hoje: VAZIA;
 *   R3  RPC: pool só da lista 2027 e edição ≥ 2027; TODA saída normal é `return v_ok`
 *       (= {"ok": true}); a fila recebe só {pool, entryId}; nenhum INSERT grava o e-mail digitado;
 *   R4  ACL: RPC revoga PUBLIC e concede só anon/authenticated/service_role; resolvedor só
 *       service_role; log com RLS forçada e sem GRANT; nenhuma coluna de e-mail cru no log;
 *   R5  prova dentro da migração: redefine a allowlist vazia ANTES de provar, e a RPC recusa os
 *       sete pools (2026 e 2027);
 *   R6  limites num lugar só (`bolao.receipt_resend_limits()`), iguais à tabela da documentação;
 *   R7  CONTRATO DE ATIVAÇÃO (com mutações): nome `<ts>_receipt_resend_activate_<pool>…`, só pool
 *       2027 nomeado, prova `RESEND_ATIVACAO_INVALIDA`, consumidor presente no repositório; a
 *       ativação documentada em docs/bolao/2027_DB_MIGRATIONS.md satisfaz o contrato.
 *
 * Uso: node scripts/db/test_receipt_resend_request.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIG_FILE = "20261218120000_pool2027_receipt_resend_request.sql";
const MIG = `supabase/migrations/${MIG_FILE}`;
const RB = "supabase/rollbacks/20261218120000_pool2027_receipt_resend_request.rollback.sql";
const DOC = "docs/bolao/2027_DB_MIGRATIONS.md";
const POOLS_2027 = ["br2027", "cdb2027", "lib2027", "copafem2027"];
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const semComentario = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");

let pass = 0, fail = 0;
const test = (n, f) => {
  try { f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

// ── contrato da allowlist, sobre uma lista [{file, sql}] em ordem ──────────────────────────────
export const ACTIVATION_FILE = /^\d{14}_receipt_resend_activate_((?:[a-z0-9]+)(?:_[a-z0-9]+)*)\.sql$/;
const DEF = /create\s+or\s+replace\s+function\s+"?bolao"?\."?receipt_resend_allowed_pools"?\s*\([\s\S]*?\bas\s+(\$[a-z0-9_]*\$)([\s\S]*?)\1/gi;
const PROVA_VAZIA = /cardinality\s*\(\s*bolao\.receipt_resend_allowed_pools\s*\(\s*\)\s*\)\s*<>\s*0/i;
function definicoes(sql) {
  return [...semComentario(sql).matchAll(DEF)].map((m) => {
    const a = m[2].match(/array\s*\[([^\]]*)\]/i);
    return { index: m.index, pools: a ? [...a[1].matchAll(/'([a-z0-9_]+)'/gi)].map((x) => x[1]) : null };
  });
}
/** Problemas do contrato. `consumidor` = há consumidor de entrega no repositório. */
export function contractProblems(fontes, { consumidor }) {
  const problemas = [];
  const ativados = new Set();
  let ultima = [];
  for (const { file, sql } of fontes) {
    const defs = definicoes(sql);
    const ativa = ACTIVATION_FILE.exec(file);
    if (ativa) {
      const nomeados = ativa[1].split("_");
      for (const p of nomeados) {
        if (!POOLS_2027.includes(p)) problemas.push(`${file}: ativa '${p}', que não é pool 2027`);
        ativados.add(p);
      }
      if (defs.length !== 1) problemas.push(`${file}: ativação precisa definir a allowlist exatamente uma vez (achei ${defs.length})`);
      for (const p of nomeados) if (defs[0] && !(defs[0].pools || []).includes(p)) problemas.push(`${file}: ativa ${p} pelo nome, mas não o põe na allowlist`);
      if (!/RESEND_ATIVACAO_INVALIDA/.test(sql) || !/foreach\s+p\s+in\s+array\s+bolao\.receipt_resend_allowed_pools\(\)/i.test(sql)) {
        problemas.push(`${file}: ativação sem a prova reaplicável (RESEND_ATIVACAO_INVALIDA)`);
      }
    }
    for (const d of defs) {
      if (d.pools === null) { problemas.push(`${file}: allowlist sem literal array[...] legível`); continue; }
      if (!ativa && d.pools.length) problemas.push(`${file}: migração comum põe pool(s) na allowlist do reenvio: ${d.pools.join(",")}`);
      const fora = d.pools.filter((p) => !ativados.has(p) || !POOLS_2027.includes(p));
      if (fora.length) problemas.push(`${file}: allowlist com pool(s) sem ativação 2027: ${fora.join(",")}`);
      ultima = d.pools;
    }
    const prova = PROVA_VAZIA.exec(semComentario(sql));
    if (prova && !(defs.length && defs[0].index < prova.index && defs[0].pools && defs[0].pools.length === 0)) {
      problemas.push(`${file}: prova "allowlist vazia" sem redefini-la vazia antes no mesmo arquivo`);
    }
  }
  if (ultima.length && !consumidor) {
    problemas.push(`allowlist do reenvio com ${ultima.join(",")} sem consumidor de entrega no repositório`);
  }
  return { problemas, vigente: ultima };
}

function migracoes() {
  const dir = join(RAIZ, "supabase/migrations");
  return readdirSync(dir).filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)).sort()
    .map((file) => ({ file, sql: readFileSync(join(dir, file), "utf8") }));
}
/** Consumidor = arquivo em bolao/ (não teste) que cita o tipo do evento E o resolvedor. */
function temConsumidor() {
  const achados = [];
  const anda = (d) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) { anda(p); continue; }
      if (!/\.(py|mjs|js|ts)$/.test(n) || /^test_|\.test\./.test(n)) continue;
      const t = readFileSync(p, "utf8");
      if (t.includes("pool2027.receipt_resend") && t.includes("op_pool2027_receipt_resend_recipient")) achados.push(relative(RAIZ, p));
    }
  };
  anda(join(RAIZ, "bolao"));
  return achados;
}

console.log("\nReenvio de comprovante 2027 — forma (estático)\n");
const mig = existsSync(join(RAIZ, MIG)) ? ler(MIG) : "";
const s = semComentario(mig);
const corpo = (ini) => {
  const i = s.indexOf(ini);
  assert(i >= 0, `não achei ${ini}`);
  const j = s.indexOf("\n$$;", i);
  assert(j > i, `fim de ${ini} não encontrado`);
  return s.slice(i, j);
};

test("R1 migração e rollback; rollback recusa com dados e remove os cinco objetos", () => {
  assert(mig, `${MIG} ausente`);
  assert(existsSync(join(RAIZ, RB)), `${RB} ausente`);
  const rb = semComentario(ler(RB));
  assert(/ROLLBACK_RECUSADO[\s\S]*receipt_resend_requests/.test(rb) && /event_type\s*=\s*'pool2027\.receipt_resend'/.test(rb), "rollback sem recusa com dados");
  for (const o of ["function if exists public.request_receipt_resend(text, text)", "function if exists public.op_pool2027_receipt_resend_recipient(uuid)",
    "table if exists bolao.receipt_resend_requests", "function if exists bolao.receipt_resend_limits()", "function if exists bolao.receipt_resend_allowed_pools()"]) {
    assert(rb.includes(`drop ${o}`), `rollback não remove ${o}`);
  }
  assert(!/update\s+bolao\.outbox_events|delete\s+from\s+bolao\.outbox_events|drop\s+table[^;]*outbox/i.test(rb), "rollback não pode mexer na fila");
});

const consumidores = temConsumidor();
const contrato = contractProblems(migracoes(), { consumidor: consumidores.length > 0 });
test("R2 allowlist do reenvio: contrato respeitado na cadeia real e VAZIA hoje", () => {
  assert(contrato.problemas.length === 0, contrato.problemas.join(" | "));
  const ativacoes = migracoes().filter((f) => ACTIVATION_FILE.test(f.file));
  if (ativacoes.length === 0) assert(contrato.vigente.length === 0, `allowlist vigente não vazia sem ativação: ${contrato.vigente}`);
  console.log(`      (vigente: [${contrato.vigente.join(",")}]; ativações: ${ativacoes.length}; consumidor: ${consumidores.join(",") || "nenhum"})`);
});

test("R3 RPC: lista 2027 + edição; sempre {ok:true}; fila só {pool, entryId}; e-mail digitado nunca gravado", () => {
  const rpc = corpo("create or replace function public.request_receipt_resend(");
  assert(/security definer/i.test(rpc) && /set search_path = pg_catalog, public/.test(rpc), "RPC sem security definer/search_path fixo");
  assert(/not \(p_pool_id = any \(bolao\.receipt_resend_allowed_pools\(\)\)\)/.test(rpc), "RPC não consulta a allowlist");
  assert(/p_pool_id not in \('br2027', 'cdb2027', 'lib2027', 'copafem2027'\)/.test(rpc), "RPC sem a lista fechada de pools 2027");
  assert(/v_year < 2027/.test(rpc), "RPC sem a recusa de edição < 2027");
  assert(/v_ok\s+constant jsonb := jsonb_build_object\('ok', true\)/.test(rpc), "v_ok não é a constante {ok:true}");
  const retornos = [...rpc.matchAll(/\breturn\b\s*([^;]*);/gi)].map((m) => m[1].trim()).filter((r) => r !== "s jsonb" && !/^jsonb$/i.test(r));
  assert(retornos.length >= 2 && retornos.every((r) => r === "v_ok"), `toda saída normal tem de ser 'return v_ok' (achei: ${retornos.join(" / ")})`);
  const ins = [...rpc.matchAll(/insert into ([\w.]+)\s*\(([^)]*)\)\s*values\s*\(([\s\S]*?)\)\s*(?:on conflict[^;]*)?;/gi)];
  assert(ins.length === 3, `esperava 3 INSERTs (log barrado, fila, log), achei ${ins.length}`);
  for (const m of ins) assert(!/\bp_email\b|\bv_email\b/.test(m[3]), `INSERT em ${m[1]} grava o e-mail digitado`);
  const fila = ins.find((m) => m[1] === "bolao.outbox_events");
  assert(fila && /jsonb_build_object\('pool', p_pool_id, 'entryId', v_entry::text\)/.test(fila[3]), "payload da fila não é exatamente {pool, entryId}");
  assert(/'pool2027\.receipt_resend:' \|\| p_pool_id \|\| ':' \|\| v_entry::text \|\| ':d' \|\| v_bucket::text/.test(fila[3]), "chave de idempotência sem pool/entrada/balde");
  assert(/on conflict \(idempotency_key\) do nothing/.test(rpc), "fila sem on conflict do nothing");
  assert(/pe\.deleted_at is null/.test(rpc) && /pe\.pool_id = v_pool/.test(rpc) && /lower\(trim\(p\.email::text\)\) = v_email/.test(rpc),
    "busca sem pool/remoção/normalização");
});

test("R4 ACL: RPC só os três papéis; resolvedor só service_role; log fechado e sem e-mail cru", () => {
  assert(/revoke all on function public\.request_receipt_resend\(text, text\) from public;/.test(s), "RPC não revoga PUBLIC");
  assert(/grant execute on function public\.request_receipt_resend\(text, text\) to anon, authenticated, service_role;/.test(s), "RPC sem grant explícito aos três papéis");
  assert(/revoke all on function public\.op_pool2027_receipt_resend_recipient\(uuid\) from public, anon, authenticated;/.test(s), "resolvedor não revoga cliente");
  const grantsRes = [...s.matchAll(/grant [^;]*op_pool2027_receipt_resend_recipient[^;]*;/gi)].map((m) => m[0]);
  assert(grantsRes.length === 1 && /to service_role;$/.test(grantsRes[0]), `resolvedor com grant além de service_role: ${grantsRes}`);
  const res = corpo("create or replace function public.op_pool2027_receipt_resend_recipient(");
  assert(/v_ev\.event_type <> 'pool2027\.receipt_resend'/.test(res) && /not in \('pending', 'in_flight'\)/.test(res)
    && /pe\.deleted_at is null/.test(res) && /EMAIL_DIVERGENTE/.test(res) && /receipt_resend_allowed_pools/.test(res), "resolvedor sem algum dos fechamentos");
  assert(/alter table bolao\.receipt_resend_requests enable row level security;/.test(s) && /alter table bolao\.receipt_resend_requests force row level security;/.test(s), "log sem RLS forçada");
  assert(/revoke all on table bolao\.receipt_resend_requests from public, anon, authenticated;/.test(s), "log sem revoke");
  assert(!/grant [^;]*receipt_resend_requests/i.test(s) && !/create policy/i.test(s), "log com GRANT ou política");
  const tabela = /create table if not exists bolao\.receipt_resend_requests \(([\s\S]*?)\n\);/.exec(s);
  assert(tabela, "tabela de log não encontrada");
  const colunas = [...tabela[1].matchAll(/^\s+(\w+)\s+(?:uuid|text|timestamptz|integer|uuid\[\])/gm)].map((m) => m[1]);
  assert(colunas.filter((c) => /email|ip\b|address/.test(c)).every((c) => c === "email_hash"), `coluna suspeita no log: ${colunas}`);
});

test("R5 prova na migração: allowlist redefinida vazia ANTES; os sete pools recusados", () => {
  const def = s.search(/create or replace function bolao\.receipt_resend_allowed_pools\(\)/);
  const prova = s.indexOf("do $verifica$");
  assert(def >= 0 && prova > def, "prova antes (ou sem) a redefinição da allowlist");
  assert(/select array\[\]::text\[\]/.test(s.slice(def, prova)), "a migração não define a allowlist VAZIA");
  const bloco = s.slice(prova);
  assert(/RESEND_ALLOWLIST_NAO_VAZIA/.test(bloco) && /RESEND_ABERTO/.test(bloco), "prova sem as marcas");
  for (const p of ["br2027", "cdb2027", "lib2027", "copafem2027", "br2026", "cdb2026", "main"]) assert(bloco.includes(`'${p}'`), `prova não cobre ${p}`);
  assert(/sqlerrm <> 'request_receipt_resend: competicao invalida'/.test(bloco), "prova não exige a recusa por competição");
  assert(contractProblems([{ file: MIG_FILE, sql: mig }], { consumidor: false }).problemas.length === 0, "a própria migração viola o contrato");
});

test("R6 limites num lugar só, iguais à documentação", () => {
  const lim = corpo("create or replace function bolao.receipt_resend_limits(");
  const valores = Object.fromEntries([...lim.matchAll(/'(\w+)',\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
  const esperado = { entry_min_interval_hours: 24, entry_week_cap: 3, email_per_hour: 3, network_per_hour: 10, max_entries_per_request: 10 };
  assert(JSON.stringify(valores) === JSON.stringify(esperado), `limites mudaram: ${JSON.stringify(valores)}`);
  const doc = ler(DOC);
  for (const [k, v] of Object.entries(esperado)) assert(new RegExp("\\| `" + k + "` \\| " + v + " \\|").test(doc), `documentação sem ${k}=${v}`);
  const rpc = corpo("create or replace function public.request_receipt_resend(");
  assert(!/>=\s*\d|interval '\d+ hours'/.test(rpc.replace(/interval '1 hour'|interval '7 days'/g, "")), "limite numérico solto no corpo da RPC (use receipt_resend_limits)");
});

test("R7 contrato de ativação: documentada passa; mutações reprovam", () => {
  const doc = ler(DOC);
  const sec = doc.split(/^### /m).find((x) => /^Ativação do reenvio/.test(x));
  assert(sec, "seção 'Ativação do reenvio' ausente na documentação");
  const sql = /```sql\n([\s\S]*?)```/.exec(sec)?.[1];
  assert(sql && sql.includes("<POOLS>"), "ativação documentada sem o marcador <POOLS>");
  const base = migracoes();
  const ts = (n) => (BigInt(base.at(-1).file.slice(0, 14)) + BigInt(n)).toString();
  const at = (pools, n = 1) => ({ file: `${ts(n)}_receipt_resend_activate_${pools.join("_")}.sql`, sql: sql.replace("<POOLS>", pools.map((p) => `'${p}'`).join(",")) });
  const P = (extra, consumidor = true) => contractProblems([...base, ...extra], { consumidor }).problemas;
  assert(P([at(["br2027"])]).length === 0, `ativação documentada (br2027) reprovou: ${P([at(["br2027"])])}`);
  assert(P([at(["br2027"]), at(["br2027", "copafem2027"], 2)]).length === 0, "segunda ativação acumulando pools reprovou");
  assert(P([at(["br2027"])], false).some((x) => /sem consumidor/.test(x)), "ativação sem consumidor passou");
  assert(P([at(["br2026"])]).some((x) => /não é pool 2027/.test(x)), "ativação de br2026 passou");
  const comMais = { ...at(["br2027"]), sql: at(["br2027"]).sql.replace("array['br2027']", "array['br2027','cdb2027']") };
  assert(P([comMais]).some((x) => /sem ativação 2027: cdb2027/.test(x)), "ativação com pool a mais passou");
  const comum = { file: `${ts(1)}_qualquer_coisa.sql`, sql: at(["br2027"]).sql };
  assert(P([comum]).some((x) => /migração comum/.test(x)), "migração comum abrindo a allowlist passou");
  const semProva = { ...at(["br2027"]), sql: at(["br2027"]).sql.replace(/do \$verifica\$[\s\S]*\$verifica\$;/, "") };
  assert(P([semProva]).some((x) => /sem a prova/.test(x)), "ativação sem prova passou");
  const fragil = { file: `${ts(2)}_fragil.sql`, sql: "do $v$ begin if cardinality(bolao.receipt_resend_allowed_pools()) <> 0 then raise exception 'x'; end if; end $v$;" };
  assert(P([at(["br2027"]), fragil]).some((x) => /sem redefini-la vazia/.test(x)), "prova 'vazia' frágil passou");
});

console.log(`\n${pass} ok, ${fail} falha(s)\n`);
process.exit(fail ? 1 : 0);
