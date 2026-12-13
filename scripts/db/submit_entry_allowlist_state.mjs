#!/usr/bin/env node
/**
 * ESTADO DA ALLOWLIST DO `submit_entry`, LIDO DAS MIGRAÇÕES — para os guardas "não publicado".
 *
 * Os guardas dos apps de 2027 (`bolao/<app>/scripts/test_unpublished_guard.mjs`,
 * `bolao/br2027/tests/test_unpublished_scaffold.mjs`) proibiam QUALQUER menção ao app em
 * `supabase/`. A migração dos pools de 2027 (autorizada pelo Eduardo em 2026-12-03) precisa nomear
 * os pools para criá-los separados — então a regra foi estreitada para o que ela de fato protegia:
 * o app não pode RECEBER ENTRADA enquanto não estiver publicado. Isso é verificável aqui:
 *
 *   allowedPools()  o array que a definição MAIS RECENTE de `bolao.submit_entry_allowed_pools()`
 *                   devolve (a allowlist do `submit_entry`, 20261203120300+);
 *   writerPools()   os pools para os quais a definição MAIS RECENTE de `public.submit_entry` tem
 *                   escritor normalizado (`p_pool_id not in (...)`).
 *
 * "Mais recente" = última migração, na ordem do nome (timestamp), que define a função — a mesma
 * ordem em que a integração do Supabase aplica. Sem rede e sem banco.
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIR = join(RAIZ, "supabase/migrations");
const NOME_DE_MIGRACAO = /^\d{14}_[a-z0-9_]+\.sql$/;

const semComentario = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");

export function migrationFiles() {
  return readdirSync(DIR).filter((f) => NOME_DE_MIGRACAO.test(f)).sort();
}

/** Corpo (entre os delimitadores $tag$) da ÚLTIMA definição de `qualifiedName`, ou null. */
export function latestFunctionBody(qualifiedName) {
  const [schema, nome] = qualifiedName.split(".");
  const re = new RegExp(
    `create\\s+or\\s+replace\\s+function\\s+(?:"?${schema}"?\\.)?"?${nome}"?\\s*\\(` +
    `[\\s\\S]*?\\bas\\s+(\\$[a-z0-9_]*\\$)([\\s\\S]*?)\\1`, "gi");
  let ultimo = null;
  for (const f of migrationFiles()) {
    const sql = readFileSync(join(DIR, f), "utf8");
    for (const m of sql.matchAll(re)) {
      // `submit_entry` sem schema só conta quando o schema pedido é public.
      if (!new RegExp(`function\\s+"?${schema}"?\\.`, "i").test(m[0]) && schema !== "public") continue;
      ultimo = { file: f, body: m[2] };
    }
  }
  return ultimo;
}

const literais = (s) => [...s.matchAll(/'([a-z0-9_]+)'/gi)].map((m) => m[1]);

/** Pools na allowlist vigente do submit_entry. Vazio quando a função ainda não existe. */
export function allowedPools() {
  const def = latestFunctionBody("bolao.submit_entry_allowed_pools");
  if (!def) return [];
  const m = semComentario(def.body).match(/array\s*\[([^\]]*)\]/i);
  return m ? literais(m[1]) : [];
}

/** Pools com escritor normalizado na definição vigente de public.submit_entry. */
export function writerPools() {
  const def = latestFunctionBody("public.submit_entry");
  if (!def) return [];
  const m = semComentario(def.body).match(/p_pool_id\s+not\s+in\s*\(([^)]*)\)/i);
  return m ? literais(m[1]) : [];
}

/**
 * Regra estreitada dos guardas "não publicado": uma menção ao app em `supabase/` só é aceita
 * em migração/rollback, e só enquanto o pool NÃO estiver na allowlist do submit_entry.
 * Devolve a lista de problemas (vazia = ok).
 */
export function unpublishedSupabaseProblems(tracked, read, poolId, re = new RegExp(poolId, "i"), allowed = allowedPools()) {
  const problemas = [];
  for (const f of tracked) {
    if (!f.startsWith("supabase/")) continue;
    if (!re.test(read(f))) continue;
    if (!/^supabase\/(migrations|rollbacks)\//.test(f)) {
      problemas.push(`${f} menciona ${poolId} fora de migração/rollback (Edge Function/config = PR próprio)`);
    }
  }
  if (allowed.includes(poolId)) {
    problemas.push(`${poolId} está na allowlist do submit_entry, mas o app não está publicado`);
  }
  return problemas;
}

// ─── CONTRATO DE ATIVAÇÃO (auditoria de 2026-12-07) ─────────────────────────────────────────
//
// A allowlist só pode ganhar um pool por uma MIGRAÇÃO DE ATIVAÇÃO, cujo nome diz quais pools ela
// ativa: `<timestamp>_submit_entry_activate_<pool>[_<pool>…].sql` (texto em
// docs/bolao/2027_DB_MIGRATIONS.md). A regra que este módulo aplica, sobre a cadeia inteira, na
// ordem de aplicação:
//
//   A1  toda definição de `bolao.submit_entry_allowed_pools()` devolve um subconjunto dos pools
//       ativados por migrações de ativação até ali (inclusive a própria) — "allowlist ⊆ ativados";
//   A2  uma migração de ativação inclui na allowlist os pools que o nome dela ativa, define a
//       allowlist uma vez só e traz a prova reaplicável (marca `ATIVACAO_SEM_ESCRITOR`);
//   A3  depois da primeira ativação, só migração de ativação redefine a allowlist — uma migração
//       comum que a redefinisse fecharia (ou reabriria) pool ativo em silêncio;
//   A4  nenhuma migração prova "allowlist vazia" sem redefini-la vazia ANTES, no mesmo arquivo: uma
//       prova assim aborta qualquer reaplicação depois da ativação (o risco que a auditoria apontou
//       em 20261203120300 — que NÃO o tem, porque redefine a função vazia antes da prova).
export const ACTIVATION_FILE = /^\d{14}_submit_entry_activate_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;
const DEF_ALLOWLIST = /create\s+or\s+replace\s+function\s+"?bolao"?\."?submit_entry_allowed_pools"?\s*\([\s\S]*?\bas\s+(\$[a-z0-9_]*\$)([\s\S]*?)\1/gi;
const PROVA_VAZIA = /(?:cardinality|array_length)\s*\(\s*bolao\.submit_entry_allowed_pools\s*\(\s*\)[^)]*\)\s*(?:<>|!=|>)\s*0/gi;

/** [{ file, sql }] de todas as migrações, na ordem de aplicação. */
export function migrationSources() {
  return migrationFiles().map((f) => ({ file: f, sql: readFileSync(join(DIR, f), "utf8") }));
}

/** Problemas do contrato de ativação (vazio = ok). `sources` = [{ file, sql }] na ordem. */
export function activationProblems(sources = migrationSources()) {
  const problemas = [];
  const ativados = new Set();
  let houveAtivacao = false;
  for (const { file, sql } of sources) {
    const limpo = semComentario(sql);
    const ativacao = ACTIVATION_FILE.exec(file);
    const defs = [...limpo.matchAll(DEF_ALLOWLIST)].map((m) => {
      const a = m[2].match(/array\s*\[([^\]]*)\]/i);
      return { idx: m.index, pools: a ? literais(a[1]) : null };
    });
    if (ativacao) {
      const nomeados = ativacao[1].split("_");
      nomeados.forEach((p) => ativados.add(p));
      if (defs.length !== 1) problemas.push(`${file}: migração de ativação precisa definir a allowlist exatamente uma vez (achei ${defs.length})`);
      for (const p of nomeados) if (defs[0] && !(defs[0].pools || []).includes(p)) problemas.push(`${file}: ativa ${p} pelo nome, mas não o põe na allowlist`);
      if (!/ATIVACAO_SEM_ESCRITOR/.test(limpo)) problemas.push(`${file}: migração de ativação sem a prova reaplicável (ATIVACAO_SEM_ESCRITOR)`);
      houveAtivacao = true;
    } else if (defs.length && houveAtivacao) {
      problemas.push(`${file}: redefine a allowlist depois de uma ativação sem ser migração de ativação (fecharia/reabriria pool ativo em silêncio)`);
    }
    for (const d of defs) {
      if (d.pools === null) { problemas.push(`${file}: allowlist sem literal array[...] legível`); continue; }
      const fora = d.pools.filter((p) => !ativados.has(p));
      if (fora.length) problemas.push(`${file}: allowlist com pool(s) sem migração de ativação: ${fora.join(",")}`);
    }
    for (const m of limpo.matchAll(PROVA_VAZIA)) {
      const antes = defs.filter((d) => d.idx < m.index);
      if (!antes.length || antes[antes.length - 1].pools?.length !== 0) {
        problemas.push(`${file}: prova "allowlist vazia" sem redefini-la vazia antes no mesmo arquivo — abortaria a reaplicação depois da ativação`);
      }
    }
  }
  return problemas;
}

/** Pools ativados por migração de ativação na cadeia. */
export function activatedPools(sources = migrationSources()) {
  return [...new Set(sources.flatMap(({ file }) => (ACTIVATION_FILE.exec(file)?.[1].split("_") ?? [])))];
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify({ allowedPools: allowedPools(), writerPools: writerPools(), activatedPools: activatedPools(), activationProblems: activationProblems() }));
}
