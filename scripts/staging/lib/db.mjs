/**
 * Banco de homologação EFÊMERO — PGlite (PostgreSQL 16 em WASM, em memória do processo).
 *
 * Aplica a cadeia de DDL REAL do repositório, na ordem do modelo de execução canônico
 * (`scripts/db/ddl_execution_order.mjs` → `bolao/shared/safety/ddl_execution_model.json`):
 * `supabase/migrations/*.sql` (EXECUTED_BY_CLI) intercaladas com `bolao/shared/sql/*.sql`
 * (MANUAL_ONLY), cada uma no instante em que foi aplicada em produção. Nada é reescrito além das
 * diferenças de AMBIENTE de `prepara()` e do tratamento dos baselines ADOTADOS (abaixo) — tudo
 * listado no README e devolvido em `relatorio`.
 *
 * Bootstrap de papéis/esquemas = o de `scripts/db/test_pools_2027_separation_pglite.mjs` (PR #847),
 * com uma diferença deliberada: `auth.role()/uid()/jwt()` leem `request.jwt.claims`, como no
 * Supabase, porque o shim define esse GUC por requisição. Nenhuma migração atual chama `auth.*`.
 *
 * Sem rede, sem credencial. `@electric-sql/pglite` NÃO é dependência do repositório: aponte
 * `PGLITE_DIR` para um node_modules fora da árvore (ver README).
 */

import { writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { divideSql } from "./sql_split.mjs";

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const OUT = join(RAIZ, "staging-out");

/** Carrega o PGlite de PGLITE_DIR ou lança com a instrução de instalação. */
export async function carregaPglite() {
  const dir = process.env.PGLITE_DIR;
  if (!dir || !existsSync(join(dir, "@electric-sql/pglite/dist/index.js"))) {
    throw new Error(
      "PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (fora do repositório):\n" +
      "  mkdir -p ~/.cache/fl-staging && (cd ~/.cache/fl-staging && npm i @electric-sql/pglite@0.2.17)\n" +
      "  export PGLITE_DIR=~/.cache/fl-staging/node_modules");
  }
  const { PGlite } = await import(pathToFileURL(join(dir, "@electric-sql/pglite/dist/index.js")).href);
  const { citext } = await import(pathToFileURL(join(dir, "@electric-sql/pglite/dist/contrib/citext.js")).href);
  return { PGlite, citext };
}

/**
 * Árvore de onde a DDL é lida. Sem `ref`: a árvore de trabalho. Com `ref` (ex.:
 * `origin/feat/db-2027-pools` enquanto a PR #847 não estiver em main): os arquivos daquele commit,
 * extraídos com `git archive` para `staging-out/trees/<sha>/` (só leitura do git).
 */
export function arvoreDaDdl(ref) {
  if (!ref) return { root: RAIZ, label: "árvore de trabalho" };
  const sha = execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: RAIZ, encoding: "utf8" }).trim();
  const root = join(OUT, "trees", sha);
  if (!existsSync(join(root, ".completo"))) {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true });
    const caminhos = ["supabase/migrations", "bolao/shared/sql", "bolao/shared/safety/ddl_execution_model.json",
      "docs/bolao/2027_DB_MIGRATIONS.md"];
    const existentes = caminhos.filter((p) => {
      try { execFileSync("git", ["cat-file", "-e", `${sha}:${p}`], { cwd: RAIZ, stdio: "ignore" }); return true; }
      catch { return false; } // caminho ausente naquele commit: simplesmente não é extraído
    });
    const tar = execFileSync("git", ["archive", "--format=tar", sha, ...existentes], { cwd: RAIZ, maxBuffer: 1 << 28 });
    execFileSync("tar", ["-x", "-C", root], { input: tar });
    writeFileSync(join(root, ".completo"), sha + "\n");
  }
  return { root, label: `${ref} (${sha.slice(0, 12)})` };
}

/**
 * Diferenças de AMBIENTE, não de semântica (idênticas às do teste PGlite da PR #847):
 *  - PGlite executa cada arquivo num único bloco: `CONCURRENTLY` sai (o índice nasce igual).
 *  - pgcrypto não existe no PGlite; `gen_random_uuid()`/`sha256()` são do núcleo (PG13+/PG11+).
 *  - O privilégio `MAINTAIN` é do PostgreSQL 17 (a produção); o PGlite 0.2.x é PG16 e recusa o
 *    GRANT inteiro. Só a palavra sai da lista; os demais privilégios do mesmo GRANT ficam.
 */
export function semMaintain(sql) {
  return sql.replace(/(GRANT\s+[A-Z, ]*?),\s*MAINTAIN\b/g, "$1").replace(/(GRANT\s+)MAINTAIN\s*,\s*/g, "$1");
}
export function prepara(sql) {
  return "set search_path to public, extensions; set row_security = on; set check_function_bodies = off;\n" +
    semMaintain(sql).replace(/\bCONCURRENTLY\b/gi, "")
       .replace(/^\s*CREATE EXTENSION IF NOT EXISTS "?pgcrypto"?[^;]*;/gim, "");
}

export const BOOTSTRAP = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create role supabase_admin nologin; create role authenticator nologin;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  create schema extensions;`;

// Linhas mínimas que asserções DE DADOS de migrações antigas exigem (as mesmas do teste da PR #847).
// Sintéticas e vazias: NENHUM dado real de 2026 entra aqui.
export const SEED_MINIMO = `insert into public.bolao_state(id,state) values
  ('main','{"results":{},"entries":[]}'),('br2026','{"roundEmail":{},"entries":[]}'),
  ('cdb2026','{"entries":[]}') on conflict do nothing`;

/**
 * Baseline ADOTADO (`PROVENANCE: BASELINE_ADOPTED_AT_CURRENT_STATE`): em produção foi registrado
 * com `supabase migration repair` e NÃO executado — ele descreve o estado que já existia. Numa
 * reconstrução, alguns objetos dele já nasceram antes (ex.: `bolao_state_public` vem de
 * `bolao/shared/sql/015`, aplicado em 08-10). Executar o arquivo inteiro aborta no primeiro
 * "already exists" e PERDE todo o resto (RLS, grants). Por isso ele roda comando a comando e só o
 * erro de objeto duplicado é tolerado — e contado no relatório. Qualquer outro erro é falha.
 */
const ADOTADO = /PROVENANCE:\s*BASELINE_ADOPTED_AT_CURRENT_STATE/;
const DUPLICADO = new Set(["42P07", "42710", "42723", "42P06", "42701"]);

/** Lista ordenada [{file, text}] usando o MÓDULO CANÔNICO de ordem do repositório. */
export async function fontesOrdenadas(root) {
  const mod = await import(pathToFileURL(join(RAIZ, "scripts/db/ddl_execution_order.mjs")).href);
  return mod.orderedDdlSources({ root });
}

/**
 * Constrói o banco do zero (≈1–2 s). Devolve { db, relatorio }.
 * `relatorio.falhas` lista TODO arquivo que não aplicou no PGlite — nunca é escondida.
 */
export async function constroi({ ref, log = () => {} } = {}) {
  const { PGlite, citext } = await carregaPglite();
  const arvore = arvoreDaDdl(ref);
  const fontes = await fontesOrdenadas(arvore.root);
  const db = new PGlite({ extensions: { citext } });
  await db.exec(BOOTSTRAP);
  const falhas = [], toleradosAdotados = [];
  let semeado = false;
  for (const f of fontes) {
    if (ADOTADO.test(f.text)) {
      await db.exec("set search_path to public, extensions; set check_function_bodies = off;");
      for (const cmd of divideSql(semMaintain(f.text).replace(/\bCONCURRENTLY\b/gi, ""))) {
        try { await db.exec(cmd); }
        catch (e) {
          if (DUPLICADO.has(e.code)) toleradosAdotados.push({ file: f.file, erro: e.message });
          else falhas.push({ file: f.file, erro: `${e.code || "?"} ${e.message} [comando: ${cmd.slice(0, 80).replace(/\s+/g, " ")}]` });
        }
      }
    } else {
      try { await db.exec(prepara(f.text)); }
      catch (e) { await db.exec("rollback").catch(() => {}); falhas.push({ file: f.file, erro: `${e.code || "?"} ${e.message}` }); }
    }
    if (!semeado) {
      const t = await db.query("select to_regclass('public.bolao_state') is not null as ok");
      if (t.rows[0].ok) { await db.exec(SEED_MINIMO); semeado = true; }
    }
  }
  await db.exec("reset role; reset all;");
  const relatorio = { arvore: arvore.label, root: arvore.root, arquivos: fontes.map((f) => f.file), falhas, toleradosAdotados };
  log(`DDL: ${fontes.length} arquivos de ${arvore.label}; ${falhas.length} não aplicaram; ` +
      `${toleradosAdotados.length} "já existe" tolerados em baseline adotado.`);
  return { db, relatorio };
}
