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

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  console.log(JSON.stringify({ allowedPools: allowedPools(), writerPools: writerPools() }));
}
