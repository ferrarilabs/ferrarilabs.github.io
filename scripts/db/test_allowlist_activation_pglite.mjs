#!/usr/bin/env node
/**
 * ATIVAÇÃO DA ALLOWLIST × REAPLICAÇÃO — executado num PostgreSQL de verdade (PGlite, efêmero).
 *
 * Achado da auditoria de 2026-12-07: "a prova `ALLOWLIST_NAO_VAZIA` de 20261203120300 abortaria
 * qualquer reaplicação depois da ativação do br2027". Este teste mede o que acontece de fato e
 * prova o contrato de ativação (`activationProblems()` em submit_entry_allowlist_state.mjs):
 *
 *   R1  a cadeia de DDL real constrói (falha tolerada só a de sempre, num banco vazio);
 *   R2  a cadeia + a migração de ativação DOCUMENTADA (texto exato de 2027_DB_MIGRATIONS.md, como
 *       arquivo virtual `<ts>_submit_entry_activate_br2027.sql`) satisfaz o contrato estático;
 *   R3  ativação aplica: allowlist ['br2027'], pool open, a prova reaplicável roda; anon inscreve;
 *   R4  a migração de ativação é reaplicável (inclusive com entrada gravada);
 *   R5  reaplicar TODAS as migrações 2027 em ordem, com a de ativação no lugar dela: nenhuma
 *       aborta por causa da allowlist; estado final = allowlist ['br2027'], open, entrada intacta,
 *       nova inscrição aceita;
 *   R6  reaplicar 20261203120300 SOZINHA, fora de ordem: NÃO aborta (a prova dela é vácua: ela
 *       redefine a allowlist vazia antes) — falha FECHADO (allowlist [], br2027 recusado); reaplicar
 *       a ativação restaura;
 *   R7  a prova ainda pega allowlist aberta sem ativação:
 *       (a) estático: migração comum abrindo a allowlist, ativação com pool a mais, redefinição
 *           depois da ativação, prova "vazia" frágil, ativação sem prova — todas reprovam;
 *       (b) SQL: a prova da ativação recusa pool allowlistado sem escritor (cdb2027) e a transação
 *           volta inteira;
 *       (c) SQL: uma prova "allowlist vazia" SEM a redefinição antes (a forma frágil que A4 proíbe)
 *           aborta mesmo depois da ativação — é o risco que a auditoria descreveu.
 *
 * Nenhuma rede, nenhuma credencial, nenhum contato com produção. Dados sintéticos (example.com).
 *
 *   PGLITE_DIR=~/.cache/fl-staging/node_modules node scripts/db/test_allowlist_activation_pglite.mjs
 *
 * Sem PGLITE_DIR, sai com SKIP (código 0) dizendo por quê — nunca finge ter rodado.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PGLITE_DIR = process.env.PGLITE_DIR;
if (!PGLITE_DIR || !existsSync(join(PGLITE_DIR, "@electric-sql/pglite"))) {
  console.log("SKIP: PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (ver cabeçalho).");
  process.exit(0);
}
const { constroi, prepara } = await import(pathToFileURL(join(RAIZ, "scripts/staging/lib/db.mjs")).href);
const { sqlDeAtivacao } = await import(pathToFileURL(join(RAIZ, "scripts/staging/lib/seed.mjs")).href);
const { migrationSources, activationProblems, ACTIVATION_FILE } = await import(pathToFileURL(join(RAIZ, "scripts/db/submit_entry_allowlist_state.mjs")).href);

const FALHA_ESPERADA = "20260813230000_operator_approved_email_canonicalization.sql";
// Pré-existente e SEM relação com a allowlist: depois de 20261213120000 (confrontos do sorteio),
// reaplicar 20261207120000 aborta DE PROPÓSITO em B-1 ("nao e corrigido em silencio" — C11 de
// test_copafem2027_entry_pglite.mjs). É a única recusa tolerada em R5, e é registrada no relatório.
const RECUSA_COPAFEM = { file: "20261207120000_copafem2027_entry_writer.sql", re: /COPAFEM2027_JOGO_DIVERGENTE/ };
const W2027 = "20261203120300_submit_entry_normalized_writer_2027.sql";
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");

let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { console.log(`  ✓ ${m}`); pass++; } else { console.log(`  ✗ ${m}${extra ? `\n      ${extra}` : ""}`); fail++; } };

console.log("\nAtivação da allowlist × reaplicação — execução real (PGlite)\n");
const { db, relatorio } = await constroi();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const tenta = async (sql) => { try { await db.exec(sql); return "ok"; } catch (e) { await db.exec("rollback").catch(() => {}); return e.message; } };
const estado = async () => (await q(`select bolao.submit_entry_allowed_pools() a,
  (select status::text from bolao.pools where slug = 'br2027') s,
  (select count(*)::int from bolao.pool_entries pe join bolao.pools pl using (pool_id) where pl.slug = 'br2027' and pe.deleted_at is null) n`))[0];
const PICKS = `{"g4":["Flamengo","Palmeiras","Botafogo","Fluminense"],
  "sa6":["Corinthians","Bahia","Cruzeiro","Vasco da Gama","Internacional","Grêmio"],
  "z4":["Ceará","Juventude","Sport","Fortaleza"]}`;
async function inscreve(ref) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role anon");
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
    return (await tx.query(`select public.submit_entry('br2027','QA Ativacao','qa-ativacao@example.com',$1::jsonb,null,'Zelle',$2) r`, [PICKS, ref])).rows[0].r;
  }).catch((e) => ({ erro: e.message }));
}

// R1
const inesperadas = relatorio.falhas.filter((f) => !f.file.endsWith(FALHA_ESPERADA));
ok(inesperadas.length === 0, `R1 cadeia real: ${relatorio.arquivos.length} arquivos; falha tolerada só ${FALHA_ESPERADA}`,
  inesperadas.map((f) => `${f.file}: ${f.erro}`).join(" | "));
ok(JSON.stringify((await estado()).a) === "[]", "R1 allowlist vazia antes da ativação");

// R2 — a ativação documentada, como o arquivo de migração que ela será
const fontes = migrationSources();
const ultimoTs = fontes.map((f) => f.file.slice(0, 14)).sort().pop();
const ACT_FILE = `${(BigInt(ultimoTs) + 1n).toString()}_submit_entry_activate_br2027.sql`;
const ACT_SQL = sqlDeAtivacao(ler("docs/bolao/2027_DB_MIGRATIONS.md"));
ok(ACTIVATION_FILE.test(ACT_FILE), `R2 nome da ativação no padrão do contrato (${ACT_FILE})`);
const probR2 = activationProblems([...fontes, { file: ACT_FILE, sql: ACT_SQL }]);
ok(probR2.length === 0, "R2 cadeia real + ativação documentada satisfazem o contrato estático (A1–A4)", probR2.join(" | "));

// R3
let r = await tenta(prepara(ACT_SQL));
let e = await estado();
ok(r === "ok" && JSON.stringify(e.a) === '["br2027"]' && e.s === "open", `R3 ativação aplica com a prova reaplicável: ${r}; ${JSON.stringify(e)}`);
const ins1 = await inscreve("qa-ativacao-1");
ok(ins1.created === true, `R3 anon inscreve no br2027 ativado: ${JSON.stringify(ins1).slice(0, 120)}`);

// R4
r = await tenta(prepara(ACT_SQL));
e = await estado();
ok(r === "ok" && JSON.stringify(e.a) === '["br2027"]' && e.s === "open" && e.n === 1, `R4 ativação reaplicada com entrada gravada: ${r}; ${JSON.stringify(e)}`);

// R5 — todas as migrações 2027 + a ativação, em ordem
const de2027 = [...fontes.filter((f) => f.file >= "20261203120000"), { file: ACT_FILE, sql: ACT_SQL }];
const recusas = [];
for (const f of de2027) {
  const res = await tenta(prepara(f.sql));
  if (res !== "ok") recusas.push({ file: f.file, erro: res });
}
const alheias = recusas.filter((x) => !(x.file === RECUSA_COPAFEM.file && RECUSA_COPAFEM.re.test(x.erro)));
ok(alheias.length === 0 && !recusas.some((x) => /ALLOWLIST|ATIVACAO|SUBMIT_ABERTO/.test(x.erro)),
  `R5 ${de2027.length} migrações 2027 + ativação reaplicadas em ordem: nenhuma recusa da allowlist` +
  (recusas.length ? ` (tolerada, pré-existente: ${recusas.map((x) => x.file.slice(0, 14) + " " + x.erro.slice(0, 40)).join("; ")})` : ""),
  alheias.map((x) => `${x.file}: ${x.erro}`).join(" | "));
e = await estado();
ok(JSON.stringify(e.a) === '["br2027"]' && e.s === "open" && e.n === 1, `R5 estado final: allowlist ['br2027'], open, entrada intacta: ${JSON.stringify(e)}`);
const ins2 = await inscreve("qa-ativacao-2");
ok(ins2.created === true, `R5 nova inscrição aceita depois da reaplicação: ${JSON.stringify(ins2).slice(0, 120)}`);
const corpo = (await q("select prosrc from pg_proc where oid = 'public.submit_entry(text,text,text,jsonb,text,text,text)'::regprocedure"))[0].prosrc;
console.log(`      (registro: depois de R5 o submit_entry ${/'copafem2027'/.test(corpo) ? "TEM" : "NÃO tem"} o ramo do copafem2027 —` +
  ` ${recusas.length ? "20261207120000 recusou a reaplicação, então vale o corpo de 12-03" : "20261207120000 reaplicou"})`);

// R6 — 20261203120300 sozinha, fora de ordem
r = await tenta(prepara(ler(`supabase/migrations/${W2027}`)));
e = await estado();
ok(r === "ok", `R6 ${W2027} reaplicada sozinha depois da ativação NÃO aborta: ${r}`);
ok(JSON.stringify(e.a) === "[]" && e.n === 2, `R6 ... e falha FECHADO: allowlist [] (entradas preservadas): ${JSON.stringify(e)}`);
const ins3 = await inscreve("qa-ativacao-3");
ok(/competicao invalida/.test(ins3.erro || ""), `R6 br2027 recusado depois dela: ${ins3.erro}`);
r = await tenta(prepara(ACT_SQL));
const ins4 = await inscreve("qa-ativacao-4");
ok(r === "ok" && ins4.created === true, `R6 reaplicar a ativação restaura: ${r}; ${JSON.stringify(ins4).slice(0, 80)}`);

// R7a — estático
const ACT_CDB = ACT_SQL.replace("array['br2027']", "array['br2027','cdb2027']");
const COMUM_ABRE = `create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable as $$ select array['br2027']::text[] $$;`;
const COMUM_FECHA = COMUM_ABRE.replace("array['br2027']", "array[]");
const PROVA_FRAGIL = "do $v$ begin if cardinality(bolao.submit_entry_allowed_pools()) <> 0 then raise exception 'ALLOWLIST_NAO_VAZIA'; end if; end $v$;";
const ts = (n) => `${(BigInt(ultimoTs) + BigInt(n)).toString()}`;
const mut = [
  ["migração comum abre a allowlist", [{ file: `${ts(1)}_abre_br2027.sql`, sql: COMUM_ABRE }], /sem migração de ativação: br2027/],
  ["ativação com pool a mais (cdb2027)", [{ file: ACT_FILE, sql: ACT_CDB }], /sem migração de ativação: cdb2027/],
  ["redefinição comum depois da ativação", [{ file: ACT_FILE, sql: ACT_SQL }, { file: `${ts(2)}_fecha.sql`, sql: COMUM_FECHA }], /depois de uma ativação/],
  ["prova 'vazia' frágil", [{ file: `${ts(1)}_prova.sql`, sql: PROVA_FRAGIL }], /prova "allowlist vazia"/],
  ["ativação sem a prova reaplicável", [{ file: ACT_FILE, sql: ACT_SQL.replace(/do \$verifica\$[\s\S]*?\$verifica\$;/, "") }], /sem a prova reaplicável/],
  ["ativação que não ativa o pool do nome", [{ file: ACT_FILE.replace("br2027", "br2027_copafem2027"), sql: ACT_SQL }], /ativa copafem2027 pelo nome/],
];
for (const [nome, extra, re] of mut) {
  const p = activationProblems([...fontes, ...extra]);
  ok(p.some((x) => re.test(x)), `R7a estático reprova: ${nome}`, p.join(" | ") || "nenhum problema");
}

// R7b — SQL: a prova da ativação pega pool sem escritor; transação volta
r = await tenta(prepara(ACT_CDB));
e = await estado();
ok(/ATIVACAO_SEM_ESCRITOR: cdb2027/.test(r) && JSON.stringify(e.a) === '["br2027"]',
  `R7b ativação com cdb2027 (sem escritor) aborta e nada muda: ${r.slice(0, 90)}; allowlist ${JSON.stringify(e.a)}`);

// R7c — SQL: a forma frágil abortaria depois da ativação (por isso A4)
r = await tenta(PROVA_FRAGIL);
ok(/ALLOWLIST_NAO_VAZIA/.test(r), `R7c prova "vazia" sem redefinir antes aborta depois da ativação (o risco descrito): ${r}`);

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
