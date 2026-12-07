#!/usr/bin/env node
/**
 * Testes HERMÉTICOS do staging local (scripts/staging/): só as funções puras — parse de filtros do
 * PostgREST, mapa SQLSTATE→HTTP, resolução de sobrecarga, papel pela chave, divisão de SQL e as
 * reescritas servidas (config.js/HTML). Sem banco, sem rede, sem navegador: roda no CI.
 *
 * O comportamento ponta a ponta (PGlite + Playwright) é `scripts/staging/smoke.mjs`, que fica fora
 * do CI de propósito (PGlite não é dependência do repositório).
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { statusDoSqlstate, parseLeitura, parseLista, sqlLeitura, escolheSobrecarga, sqlChamada, papelDaChave } from "./lib/postgrest.mjs";
import { reescreveConfig, reescreveHtml, chaveDeOverride } from "./lib/rewrite.mjs";
import { divideSql } from "./lib/sql_split.mjs";
import { sqlDeAtivacao } from "./lib/seed.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../..");
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const lanca = (f, re) => { try { f(); } catch (e) { if (re && !re.test(e.message)) throw new Error(`mensagem errada: ${e.message}`); return e; } throw new Error("deveria ter lançado"); };

console.log("\nStaging local — funções puras do shim e das reescritas\n");

test("SQLSTATE → HTTP segue a tabela do PostgREST (P0001=400, 42501 anon=401/autenticado=403, 23505=409, 42883=404)", () => {
  eq([statusDoSqlstate("P0001"), statusDoSqlstate("42501", false), statusDoSqlstate("42501", true), statusDoSqlstate("23505"),
    statusDoSqlstate("42883"), statusDoSqlstate("22P02"), statusDoSqlstate("53300"), statusDoSqlstate("P0002")],
  [400, 401, 403, 409, 404, 400, 503, 500], "status");
});

test("leitura: eq/in/order/limit; in.() respeita aspas", () => {
  const p = parseLeitura(new URLSearchParams('select=id,state&id=in.(br2027,"a,b")&order=id.desc.nullslast&limit=2'));
  eq(p.select, ["id", "state"], "select");
  eq(p.filtros, [{ col: "id", op: "in", valores: ["br2027", "a,b"] }], "filtros");
  eq(p.order, [{ col: "id", dir: "desc", nulls: "last" }], "order");
  const { sql, params } = sqlLeitura("bolao_state_normalized_public", p);
  assert(/"id" in \(\$1, \$2\)/.test(sql) && /order by "id" desc nulls last/.test(sql) && /limit 2/.test(sql), sql);
  eq(params, ["br2027", "a,b"], "params");
  eq(parseLista("()"), [], "lista vazia");
});

test("leitura: recurso não emulado é RECUSADO (or, not, embed, alias, json path, operador like)", () => {
  for (const qs of ["or=(a.eq.1)", "select=id,x:state", "select=state->entries", "select=*,pools(*)", "id=like.br*", "id=not.eq.x"]) {
    const e = lanca(() => parseLeitura(new URLSearchParams(qs)));
    assert(e.unsupported === true, `${qs} não marcou unsupported`);
  }
});

test("sobrecarga: corpo precisa casar parâmetros nomeados; faltando obrigatório = nenhuma", () => {
  const f = { args: [{ nome: "p_pool_id", tipo: "text" }, { nome: "p_entry_name", tipo: "text" }, { nome: "p_client_ref", tipo: "text" }], nDefaults: 1 };
  eq(escolheSobrecarga([f], ["p_pool_id", "p_entry_name"]).length, 1, "sem o opcional");
  eq(escolheSobrecarga([f], ["p_pool_id"]).length, 0, "faltando obrigatório");
  eq(escolheSobrecarga([f], ["p_pool_id", "p_entry_name", "x"]).length, 0, "chave estranha");
  const c = sqlChamada("submit_entry", { ...f, retset: false, composto: false, rettipo: "jsonb" }, ["p_pool_id", "p_entry_name"]);
  assert(/json_to_record\(\$1::json\) as _a\("p_pool_id" text, "p_entry_name" text\)/.test(c.sql) && /"p_pool_id" := _a\."p_pool_id"/.test(c.sql), c.sql);
  eq(c.forma, "escalar", "forma");
});

test("papel pela chave: sb_publishable_* e a anon local → anon; a service local → service_role; sem chave/errada → erro", () => {
  const k = { anon: "staging-anon-x", service: "staging-service-y" };
  eq(papelDaChave("sb_publishable_abc", k).papel, "anon", "publishable");
  eq(papelDaChave("staging-service-y", k).papel, "service_role", "service");
  assert(papelDaChave("", k).erro && papelDaChave("sb_secret_zzz", k).erro, "chave inválida aceita");
});

test("config.js REAL do br2027: url do Supabase → origem local; database.enabled só muda quando pedido; nada de supabase.co sobra", () => {
  const src = readFileSync(join(RAIZ, "bolao/br2027/js/config.js"), "utf8");
  const r = reescreveConfig(src, "http://127.0.0.1:9");
  assert(!/supabase\.co"/.test(r.texto) && r.texto.includes('url: "http://127.0.0.1:9"'), "url não trocada");
  assert(/database: \{[\s\S]*?\n    enabled: false/.test(r.texto), "database.enabled mudou sem pedido");
  const r2 = reescreveConfig(src, "http://127.0.0.1:9", ["database", "emailjs"]);
  eq(r2.trocas.filter((t) => t.endsWith(".enabled")), ["database.enabled", "emailjs.enabled"], "trocas");
  assert(/database: \{[\s\S]*?\n    enabled: true/.test(r2.texto), "database.enabled não ligou");
  assert(/liveGateway: \{[\s\S]*?\n    enabled: false/.test(r2.texto), "liveGateway foi ligado junto");
  lanca(() => reescreveConfig(src, "http://127.0.0.1:9", ["liveGateway"]), /não permitido/);
});

test("fail-closed: config que continua apontando para supabase.co depois da troca é recusado", () => {
  // `wss://` não casa a troca (só https://<projeto>.supabase.co); a checagem final tem de pegar.
  lanca(() => reescreveConfig('x = { url: "wss://projeto-ficticio.supabase.co" }', "http://127.0.0.1:9"), /recusando/);
});

test("HTML REAL do br2027: tag do EmailJS (com integrity) vira stub; boot é o 1º script do <head>; CSP intacto", () => {
  const src = readFileSync(join(RAIZ, "bolao/br2027/index.html"), "utf8");
  const r = reescreveHtml(src);
  assert(!/@emailjs\/browser/.test(r.texto) && r.texto.includes("/__staging/emailjs-stub.js"), "emailjs não trocado");
  assert(/<head>\s*<script src="\/__staging\/boot\.js"><\/script>/.test(r.texto), "boot não é o primeiro");
  const csp = (t) => /Content-Security-Policy" content="([^"]*)"/.exec(t)[1];
  eq(csp(r.texto), csp(src), "CSP");
  eq(chaveDeOverride(readFileSync(join(RAIZ, "bolao/br2027/js/app.js"), "utf8")), "br2027_allow_production_writes", "chave de override");
});

test("divideSql respeita $$, $tag$, aspas e comentários", () => {
  const sql = "create function f() returns int as $$ select 1; $$ language sql; -- a;b\nselect 'x;y'; /* c; */ grant select on t to anon;\n" +
    "do $v$ begin perform 1; end $v$;";
  eq(divideSql(sql).length, 4, "comandos");
});

test("ativação: extrai o bloco SQL da seção do documento (formato de docs/bolao/2027_DB_MIGRATIONS.md)", () => {
  const md = "# T\n\n## Ativação do BR2027 (PR própria)\n\ntexto\n\n```sql\nbegin;\ncreate or replace function bolao.submit_entry_allowed_pools()\n" +
    "returns text[] language sql immutable as $$ select array['br2027']::text[] $$;\ncommit;\n```\n\n## Outra\n```sql\nselect 1;\n```\n";
  assert(/array\['br2027'\]/.test(sqlDeAtivacao(md)), "bloco errado");
  lanca(() => sqlDeAtivacao("## Outra\n```sql\nselect 1;\n```"), /sem a seção/);
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
