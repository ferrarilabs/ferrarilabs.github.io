#!/usr/bin/env node
/**
 * SEPARAÇÃO DOS POOLS 2027 — prova ESTÁTICA, roda no CI (sem rede, sem banco).
 *
 * "lembre-se que tudo deve ser separado" (Eduardo, 2026-12-03). As migrações 20261203120000..0400
 * criam br2027, cdb2027, lib2027 e copafem2027 como pools separados. Este gate impede que uma
 * edição futura desfaça isso em silêncio. O par EXECUTADO, com o banco de verdade, é
 * `test_pools_2027_separation_pglite.mjs` (exercita cada guarda; precisa de PGlite local).
 *
 * Verifica:
 *   S1  cada migração 2027 tem rollback em supabase/rollbacks/;
 *   S2  toda lista de pools nas migrações 2027 é EXATAMENTE {br2027,cdb2027,lib2027,copafem2027}
 *       — nenhuma lista mistura pool de 2026 com pool de 2027;
 *   S3  allowlist do submit_entry VAZIA; escritor normalizado só para br2027 e copafem2027
 *       (este desde 20261207120000); e a regra dos
 *       guardas "não publicado" REPROVA quando a allowlist ganha o pool (mutação);
 *   S4  submit_entry: idempotência e espelho com o pool no contrato; nenhum literal de 2026;
 *   S5  projeção 2027 não lê participants, bolao_entry_private nem bolao_state;
 *   S6  nenhuma migração 2027 toca o acesso/escrita do cdb2026 (cdb_entry_access,
 *       _cdb_entry_id_from_token, cdb_*) nem redefine read_document/cdb_public_document;
 *   S7  literais de pool 2026 nas migrações 2027: teto por arquivo, só pode encolher;
 *   S8  nas pastas dos apps 2027, nenhum literal de pool 2026 em contexto de id de pool
 *       (stateId, pool_id, POOL_ID, poolId, id=eq.);
 *   S9  as guardas G1–G5 e a credencial com escopo de pool existem;
 *   S10 contrato de ativação da allowlist (auditoria de 2026-12-07): allowlist ⊆ pools ativados por
 *       migração `<ts>_submit_entry_activate_<pool>.sql`; só ela redefine a allowlist depois da
 *       primeira ativação; nenhuma prova "allowlist vazia" que abortaria a reaplicação depois da
 *       ativação; a ativação DOCUMENTADA passa, e cada violação reprova (mutação). Execução real da
 *       reaplicação: test_allowlist_activation_pglite.mjs.
 *
 * Uso: node scripts/db/test_pools_2027_separation.mjs
 */

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  allowedPools, writerPools, latestFunctionBody, unpublishedSupabaseProblems,
  activationProblems, migrationSources,
} from "./submit_entry_allowlist_state.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIG = join(RAIZ, "supabase/migrations");
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const semComentario = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");

const POOLS_2027 = ["br2027", "cdb2027", "lib2027", "copafem2027"];
const MIGRACOES_2027 = [
  "20261203120000_pools_2027_registry.sql",
  "20261203120100_pools_2027_isolation_guards.sql",
  "20261203120200_pools_2027_public_projection.sql",
  "20261203120300_submit_entry_normalized_writer_2027.sql",
  "20261203120400_pool_entry_access_scope.sql",
  // 2026-12-07: escritor do copafem2027 (redefine submit_entry e a projeção 2027) — entra em TODAS
  // as provas abaixo, inclusive S6 (não toca cdb2026) e S7 (teto 0 de literais de 2026).
  "20261207120000_copafem2027_entry_writer.sql",
];
// S7 — onde um literal de 2026 é legítimo, e quantos: registro lê a competição do pool 2026
// (2: 'br2026','cdb2026'); projeção mantém as 3 linhas vivas inalteradas e prova que a função
// 2027 recusa 2026 (10); escritor prova que br2026 continua recusado (2). TETO: só encolhe.
const TETO_LITERAIS_2026 = {
  "20261203120000_pools_2027_registry.sql": 2,
  "20261203120100_pools_2027_isolation_guards.sql": 0,
  "20261203120200_pools_2027_public_projection.sql": 10,
  "20261203120300_submit_entry_normalized_writer_2027.sql": 2,
  "20261203120400_pool_entry_access_scope.sql": 0,
  // escritor copafem2027: o mesmo `'main'` de entry_label (ordinal) do br2027 em pool_entries (1).
  "20261207120000_copafem2027_entry_writer.sql": 1,
};

let pass = 0, fail = 0;
const test = (n, f) => {
  try { f(); console.log(`  ✓ ${n}`); pass++; }
  catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };
const sql = Object.fromEntries(MIGRACOES_2027.map((f) => [f, existsSync(join(MIG, f)) ? readFileSync(join(MIG, f), "utf8") : null]));

console.log("\nSeparação dos pools 2027 — estático\n");

test("S1 as cinco migrações existem e cada uma tem rollback", () => {
  for (const f of MIGRACOES_2027) {
    assert(sql[f], `${f} ausente`);
    assert(existsSync(join(RAIZ, "supabase/rollbacks", f.replace(/\.sql$/, ".rollback.sql"))), `${f} sem rollback`);
  }
});

test("S2 toda lista de pools das migrações 2027 é exatamente os quatro pools de 2027", () => {
  let listas = 0;
  for (const f of MIGRACOES_2027) {
    for (const m of semComentario(sql[f]).matchAll(/\bin\s*\(([^()]*'[a-z0-9]+2027'[^()]*)\)/gi)) {
      const ids = [...m[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
      listas++;
      // A única lista menor permitida é a dos ESCRITORES (`p_pool_id not in (...)`), que S3 prova
      // ser exatamente br2027+copafem2027 desde 20261207120000; as demais são as quatro.
      if (ids.length === 1 && ids[0] === "br2027") continue;
      if (ids.every((x) => POOLS_2027.includes(x))
          && JSON.stringify([...ids].sort()) === JSON.stringify([...writerPools()].sort())
          && new RegExp(`p_pool_id\\s+not\\s+in\\s*\\(${m[1].replace(/[()]/g, "")}\\)`).test(semComentario(sql[f]))) continue;
      assert(JSON.stringify([...ids].sort()) === JSON.stringify([...POOLS_2027].sort()),
        `${f}: lista ${ids.join(",")} não é exatamente os quatro pools 2027`);
    }
  }
  assert(listas >= 8, `esperava ao menos 8 listas de pools, achei ${listas} — o parser ficou cego?`);
});

test("S3 allowlist VAZIA, escritores só br2027 e copafem2027, e a regra 'não publicado' morde (mutação)", () => {
  assert(allowedPools().length === 0, `allowlist não vazia: ${allowedPools().join(",")}`);
  // 2026-12-07: copafem2027 ganhou escritor (20261207120000) — continua FORA da allowlist.
  assert(JSON.stringify(writerPools()) === '["br2027","copafem2027"]', `escritores: ${writerPools().join(",")}`);
  const tracked = MIGRACOES_2027.map((f) => `supabase/migrations/${f}`);
  for (const p of POOLS_2027) {
    assert(unpublishedSupabaseProblems(tracked, (f) => ler(f), p).length === 0, `${p} reprovaria hoje`);
    const mutado = unpublishedSupabaseProblems(tracked, (f) => ler(f), p, new RegExp(p, "i"), [p]);
    assert(mutado.some((x) => /allowlist/.test(x)), `${p} na allowlist NÃO reprovou`);
  }
  const fora = unpublishedSupabaseProblems(["supabase/config.toml"], () => "copafem2027", "copafem2027");
  assert(fora.length === 1, "menção fora de migração/rollback não reprovou");
});

test("S4 submit_entry: contrato de idempotência com o pool, espelho do próprio pool, sem literal de 2026", () => {
  const def = latestFunctionBody("public.submit_entry");
  assert(def && def.file === "20261207120000_copafem2027_entry_writer.sql", `definição vigente em ${def && def.file}`);
  const b = semComentario(def.body);
  assert(/v_contract\s*:=\s*'submit_entry:'\s*\|\|\s*p_pool_id/.test(b), "contrato de idempotência sem o pool");
  assert(/ri\.contract\s*=\s*v_contract/.test(b), "busca de idempotência não filtra pelo contrato do pool");
  assert(/pool2027_sync_legacy\(p_pool_id\)/.test(b), "espelho legado não é do pool da chamada");
  assert(/where\s+pl\.slug\s*=\s*p_pool_id/.test(b), "pool não é resolvido pelo argumento");
  // 'main' fica de fora: é também o entry_label ordinal ("main", "main-2") de bolao.pool_entries.
  assert(!["br2026", "cdb2026", "copa2026"].some((p) => b.includes(`'${p}'`)), "literal de pool 2026 no corpo do submit_entry");
  assert(!/'(participantEmail|payerName|paymentMethod|paymentTo)'\s*,/.test(b), "submit_entry voltou a pôr PII no documento");
});

test("S5 projeção 2027 e espelho legado: só modelo normalizado, sem PII por construção", () => {
  const proj = latestFunctionBody("bolao.pool2027_public_document");
  assert(proj, "função de projeção ausente");
  assert(!/\bparticipants\b|bolao_entry_private|bolao_state\b|email|payer|payment_method/i.test(semComentario(proj.body)),
    "projeção 2027 lê fonte com PII");
  const sync = latestFunctionBody("bolao.pool2027_sync_legacy");
  assert(sync && /pool2027_public_document\(p_pool_slug\)/.test(sync.body), "espelho não deriva da projeção do mesmo pool");
});

test("S6 nenhuma migração 2027 toca acesso/escrita do cdb2026 nem redefine superfícies vivas", () => {
  for (const f of MIGRACOES_2027) {
    const s = semComentario(sql[f]);
    assert(!/cdb_entry_access|_cdb_entry_id_from_token|\bcdb_(save|my|apply|register|refresh|reserve|mirror)_/i.test(s),
      `${f} toca objeto do cdb2026`);
    assert(!/function\s+bolao\.(read_document|cdb_public_document)\b/i.test(s), `${f} redefine superfície viva`);
  }
});

test("S7 literais de pool 2026 nas migrações 2027 dentro do teto (só encolhe)", () => {
  for (const f of MIGRACOES_2027) {
    const n = (semComentario(sql[f]).match(/'(br2026|cdb2026|copa2026|main)'/g) || []).length;
    const teto = TETO_LITERAIS_2026[f];
    assert(n <= teto, `${f}: ${n} literais de 2026 > teto ${teto}`);
    assert(n === teto, `${f}: caiu para ${n}; aperte o teto (${teto}) — um teto frouxo deixa de medir`);
  }
});

test("S8 pastas dos apps 2027: nenhum literal de pool 2026 em contexto de id de pool", () => {
  const apps = readdirSync(join(RAIZ, "bolao")).filter((d) => /2027$/.test(d) && statSync(join(RAIZ, "bolao", d)).isDirectory());
  assert(apps.length >= 2, `achei só ${apps.join(",")}`);
  const ruins = [];
  const anda = (dir) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) { if (n !== "node_modules" && n !== "data") anda(p); continue; }
      if (!/\.(js|mjs|py|html|json)$/.test(n)) continue;
      readFileSync(p, "utf8").split("\n").forEach((linha, i) => {
        if (/^\s*(\/\/|#|\*)/.test(linha)) return;
        if (/(stateId|pool_?id|POOL_ID|poolId|p_pool_id|id=eq\.)/i.test(linha)
            && /["'`=.](br2026|cdb2026|copa2026)\b|["'`]main["'`]/.test(linha)) {
          ruins.push(`${p.slice(RAIZ.length + 1)}:${i + 1}`);
        }
      });
    }
  };
  for (const a of apps) anda(join(RAIZ, "bolao", a));
  assert(ruins.length === 0, `id de pool 2026 em app 2027: ${ruins.join(", ")}`);
});

test("S9 guardas G1–G5 e credencial com escopo de pool presentes", () => {
  const g = semComentario(sql["20261203120100_pools_2027_isolation_guards.sql"]);
  for (const t of ["predictions_pool_scope_guard", "entry_payment_confirmation_pool_scope_guard",
                   "ties_slug_isolation_guard", "pool_entries_pool_immutable_guard", "bolao_state_pool2027_fence"]) {
    assert(new RegExp(`create\\s+trigger\\s+${t}\\b`, "i").test(g), `gatilho ${t} ausente`);
  }
  const a = semComentario(sql["20261203120400_pool_entry_access_scope.sql"]);
  assert(/unique\s+index[\s\S]*?\(pool_id,\s*token_hash\)/i.test(a), "token não é único por pool");
  assert(/create\s+trigger\s+pool_entry_access_scope_guard/i.test(a), "guarda de escopo da credencial ausente");
  assert(!/grant\s+[a-z, ]+\s+on\s+table\s+bolao\.pool_entry_access/i.test(a), "credencial ganhou GRANT");
});

test("S10 contrato de ativação: allowlist ⊆ ativados, reaplicável, e cada violação reprova (mutação)", () => {
  const fontes = migrationSources();
  const hoje = activationProblems(fontes);
  assert(hoje.length === 0, hoje.join(" | "));
  // a ativação DOCUMENTADA, como o arquivo que ela será, satisfaz o contrato
  const md = ler("docs/bolao/2027_DB_MIGRATIONS.md");
  const sec = md.split(/^## /m).find((x) => /^Ativação do BR2027/.test(x));
  const act = sec && /```sql\n([\s\S]*?)```/.exec(sec)?.[1];
  assert(act, "bloco SQL da ativação do br2027 ausente do documento");
  const ts = fontes.map((f) => f.file.slice(0, 14)).sort().pop();
  const prox = (n) => (BigInt(ts) + BigInt(n)).toString();
  const ACT = { file: `${prox(1)}_submit_entry_activate_br2027.sql`, sql: act };
  const comAtivacao = activationProblems([...fontes, ACT]);
  assert(comAtivacao.length === 0, `ativação documentada reprovaria: ${comAtivacao.join(" | ")}`);
  const abre = "create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable as $$ select array['br2027']::text[] $$;";
  const mutacoes = [
    [[{ file: `${prox(1)}_qualquer.sql`, sql: abre }], /sem migração de ativação: br2027/],
    [[{ ...ACT, sql: act.replace("array['br2027']", "array['br2027','cdb2027']") }], /sem migração de ativação: cdb2027/],
    [[ACT, { file: `${prox(2)}_qualquer.sql`, sql: abre.replace("array['br2027']", "array[]") }], /depois de uma ativação/],
    [[{ file: `${prox(1)}_prova.sql`, sql: "do $v$ begin if cardinality(bolao.submit_entry_allowed_pools()) <> 0 then raise exception 'x'; end if; end $v$;" }], /prova "allowlist vazia"/],
    [[{ ...ACT, sql: act.replace(/ATIVACAO_SEM_ESCRITOR/g, "X") }], /sem a prova reaplicável/],
  ];
  for (const [extra, re] of mutacoes) {
    const p = activationProblems([...fontes, ...extra]);
    assert(p.some((x) => re.test(x)), `mutação não reprovou (${re}): ${p.join(" | ") || "nenhum problema"}`);
  }
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
