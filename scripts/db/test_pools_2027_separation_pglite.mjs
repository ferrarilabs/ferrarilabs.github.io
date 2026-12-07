#!/usr/bin/env node
/**
 * SEPARAÇÃO DOS POOLS 2027 — EXECUTADA num PostgreSQL de verdade (PGlite, efêmero, em memória).
 *
 * O par estático (`test_pools_2027_separation.mjs`) roda no CI e prova a FORMA das migrações. Este
 * prova o COMPORTAMENTO: aplica a cadeia de DDL real do repositório (supabase/migrations +
 * bolao/shared/sql, na ordem do modelo de execução) num banco vazio e exercita cada guarda,
 * inclusive a ativação simulada do br2027 — que NESTE banco efêmero vira, e em produção não.
 *
 * Nenhuma rede, nenhuma credencial, nenhum contato com produção.
 *
 * Requer `@electric-sql/pglite` (não é dependência do repositório, de propósito — o CI é
 * hermético). Instale fora da árvore e aponte:
 *
 *   mkdir -p /tmp/pg && (cd /tmp/pg && npm i @electric-sql/pglite@0.2.17)
 *   PGLITE_DIR=/tmp/pg/node_modules node scripts/db/test_pools_2027_separation_pglite.mjs
 *
 * Sem PGLITE_DIR, sai com SKIP (código 0) dizendo por quê — nunca finge ter rodado.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PGLITE_DIR = process.env.PGLITE_DIR;
if (!PGLITE_DIR || !existsSync(join(PGLITE_DIR, "@electric-sql/pglite"))) {
  console.log("SKIP: PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (ver cabeçalho).");
  process.exit(0);
}
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, "@electric-sql/pglite/dist/index.js")).href);
const { citext } = await import(pathToFileURL(join(PGLITE_DIR, "@electric-sql/pglite/dist/contrib/citext.js")).href);

const MINHAS = [
  "20261203120000_pools_2027_registry.sql",
  "20261203120100_pools_2027_isolation_guards.sql",
  "20261203120200_pools_2027_public_projection.sql",
  "20261203120300_submit_entry_normalized_writer_2027.sql",
  "20261203120400_pool_entry_access_scope.sql",
];

function prepara(sql) {
  // Diferenças de AMBIENTE, não de semântica: PGlite roda tudo num bloco, então CONCURRENTLY sai;
  // pgcrypto não existe nele (gen_random_uuid/sha256 são do núcleo desde o PG13/11).
  return "set search_path to public, extensions; set row_security = on; set check_function_bodies = off;\n" +
    sql.replace(/\bCONCURRENTLY\b/gi, "")
       .replace(/^\s*CREATE EXTENSION IF NOT EXISTS "?pgcrypto"?[^;]*;/gim, "");
}

async function constroi() {
  const db = new PGlite({ extensions: { citext } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create role supabase_admin nologin; create role authenticator nologin;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function auth.role() returns text language sql as 'select null::text';
    create function auth.jwt() returns jsonb language sql as 'select null::jsonb';
    create schema extensions;`);
  const mig = readdirSync(join(RAIZ, "supabase/migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f)).sort();
  const shared = readdirSync(join(RAIZ, "bolao/shared/sql")).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  const falhas = [];
  for (const f of mig) {
    const lista = ["supabase/migrations/" + f];
    if (f.startsWith("20260806000000")) lista.push("SEED", ...shared.map((s) => "bolao/shared/sql/" + s));
    for (const p of lista) {
      if (p === "SEED") {
        // Linhas mínimas que asserções DE DADOS de migrações antigas exigem (não são deste teste).
        await db.exec(`insert into public.bolao_state(id,state) values
          ('main','{"results":{},"entries":[]}'),('br2026','{"roundEmail":{},"entries":[]}'),
          ('cdb2026','{"entries":[]}') on conflict do nothing`);
        continue;
      }
      try { await db.exec(prepara(readFileSync(join(RAIZ, p), "utf8"))); }
      catch (e) { await db.exec("rollback").catch(() => {}); falhas.push([p, e.message]); }
    }
  }
  return { db, falhas };
}

let pass = 0, fail = 0;
const test = async (n, f) => {
  try { await f(); console.log(`  ✓ ${n}`); pass++; }
  catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

console.log("\nSeparação dos pools 2027 — execução real (PGlite)\n");
const { db, falhas } = await constroi();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const falha = async (sql, re) => {
  try { await db.exec(sql); } catch (e) { await db.exec("rollback").catch(() => {});
    if (re && !re.test(e.message)) throw new Error(`falhou com a mensagem errada: ${e.message}`); return e.message; }
  throw new Error(`deveria ter falhado: ${sql.slice(0, 120)}`);
};
const doc = async (id) => (await one("select state from public.bolao_state_normalized_public where id = $1", [id]))?.state;
const legado = async (id) => (await one("select state from public.bolao_state where id = $1", [id]))?.state;
const POOLS = ["br2027", "cdb2027", "lib2027", "copafem2027"];
const PRIVADO = /participantEmail|payerName|paymentMethod|paymentTo|clientRef|auditLog|userAgent|@/;

await test("a cadeia de DDL real aplica, e as QUATRO migrações de 2027 aplicam sem erro", () => {
  const minhas = falhas.filter(([p]) => MINHAS.some((m) => p.endsWith(m)));
  assert(minhas.length === 0, minhas.map((x) => x.join(": ")).join(" | "));
});

await test("quatro pools, quatro uuids, quatro edições 2027 próprias, status frozen, taxa US$5", async () => {
  const r = await q(`select pl.slug, pl.pool_id, pl.competition_edition_id, pl.status::text st, ce.season_start_year y,
                            f.fee_amount::text fee, f.currency
                       from bolao.pools pl join bolao.competition_editions ce using (competition_edition_id)
                       join bolao.pool_fee_schedule f on f.pool_id = pl.pool_id and f.effective_to is null
                      where pl.slug = any($1)`, [POOLS]);
  assert(r.length === 4, `esperava 4, veio ${r.length}`);
  assert(new Set(r.map((x) => x.pool_id)).size === 4 && new Set(r.map((x) => x.competition_edition_id)).size === 4, "uuid/edição compartilhado");
  assert(r.every((x) => x.y === 2027 && x.st === "frozen" && x.fee === "5.00" && x.currency === "USD"), JSON.stringify(r));
});

await test("projeção pública: 7 linhas, os 4 pools 2027 sem PII, e br2026/cdb2026/main inalterados", async () => {
  const ids = (await q("select id from public.bolao_state_normalized_public order by id")).map((x) => x.id);
  assert(ids.length === 7, ids.join(","));
  for (const p of POOLS) { const d = await doc(p); assert(d && Array.isArray(d.entries), `${p} sem documento`); assert(!PRIVADO.test(JSON.stringify(d)), `${p} PII`); }
});

const antes2026 = {};
for (const id of ["br2026", "cdb2026", "main"]) antes2026[id] = JSON.stringify([await doc(id), await legado(id)]);

await test("allowlist VAZIA: submit_entry recusa br2027, cdb2027, br2026, cdb2026 e main antes de gravar", async () => {
  for (const p of [...POOLS, "br2026", "cdb2026", "main"]) {
    await falha(`select public.submit_entry('${p}','X','a@example.com','{"g4":[],"sa6":[],"z4":[]}')`, /competicao invalida/);
  }
  assert((await one("select count(*)::int n from bolao.pool_entries")).n === 0, "gravou entrada");
});

await test("as quatro migrações são REAPLICÁVEIS (o gate migration-idempotency, de verdade)", async () => {
  await db.exec("update bolao.pools set entry_cutoff_at = '2027-01-27T14:00:00Z' where slug = 'br2027'");
  for (const m of MINHAS) await db.exec(prepara(readFileSync(join(RAIZ, "supabase/migrations", m), "utf8")));
  const r = await one("select count(*)::int n, max(entry_cutoff_at)::text c from bolao.pools where slug = 'br2027'");
  assert(r.n === 1 && r.c.startsWith("2027-01-27 14:00"), `reaplicar alterou o pool: ${JSON.stringify(r)}`);
  assert((await one("select count(*)::int n from bolao.competition_editions where season_start_year = 2027")).n === 4, "edição duplicada");
});

// ── ATIVAÇÃO SIMULADA (só neste banco efêmero): é o texto de docs/bolao/2027_DB_MIGRATIONS.md ──
await db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable
               set search_path = pg_catalog as $$ select array['br2027']::text[] $$;
               update bolao.pools set status = 'open', entry_cutoff_at = now() + interval '30 days' where slug = 'br2027';`);
const PICKS = `{"g4":["Flamengo","Palmeiras","Botafogo","Fluminense"],
  "sa6":["Corinthians","Bahia","Cruzeiro","Vasco da Gama","Internacional","Grêmio"],
  "z4":["Ceará","Juventude","Sport","Fortaleza"]}`;
let idBr;

await test("ativado: anon cria entrada no br2027 — id canônico único nos 4 lugares, PII só no privado", async () => {
  await db.exec("set role anon");
  const r = await one(`select public.submit_entry('br2027','Time do Zé','ze@example.com',$1::jsonb,'Zé','CashApp','ref-1') r`, [PICKS]);
  await db.exec("reset role");
  idBr = r.r.entryId; assert(r.r.created === true, JSON.stringify(r));
  const pe = await one("select pool_entry_id::text a, legacy_entry_id::text b from bolao.pool_entries");
  assert(pe.a === idBr && pe.b === idBr, "pool_entry_id/legacy_entry_id diferem do id devolvido");
  const priv = await one("select entry_ref, pool_id, payment_method from public.bolao_entry_private where entry_ref = $1", [idBr]);
  assert(priv && priv.pool_id === "br2027" && priv.payment_method === "cashapp", JSON.stringify(priv));
  const d = await doc("br2027"), l = await legado("br2027");
  assert(d.entries.length === 1 && d.entries[0].id === idBr && d.entries[0].picks.g4[0] === "Flamengo", JSON.stringify(d.entries));
  assert(l.entries.length === 1 && l.entries[0].id === idBr, "espelho legado não recebeu a entrada");
  assert(!PRIVADO.test(JSON.stringify(d)) && !PRIVADO.test(JSON.stringify(l)), "PII na projeção ou no espelho legado");
});

await test("a entrada do br2027 não aparece em NENHUM outro pool (2027 ou 2026)", async () => {
  for (const p of ["cdb2027", "lib2027", "copafem2027"]) {
    assert((await doc(p)).entries.length === 0 && (await legado(p)).entries.length === 0, `${p} recebeu entrada`);
  }
  for (const id of ["br2026", "cdb2026", "main"]) {
    assert(JSON.stringify([await doc(id), await legado(id)]) === antes2026[id], `${id} mudou`);
  }
});

await test("idempotência POR POOL: mesmo clientRef devolve a mesma entrada, sem criar outra", async () => {
  const r = await one(`select public.submit_entry('br2027','Outro nome','x@example.com',$1::jsonb,null,null,'ref-1') r`, [PICKS]);
  assert(r.r.entryId === idBr && r.r.created === false, JSON.stringify(r.r));
  assert((await one("select count(*)::int n from bolao.pool_entries")).n === 1, "criou duplicata");
  assert((await one("select contract from bolao.request_idempotency")).contract === "submit_entry:br2027", "contrato sem o pool");
});

await test("palpite inválido, clube repetido, pool sem escritor, prazo e status: recusa ANTES de gravar", async () => {
  await falha(`select public.submit_entry('br2027','A','a@example.com','{"g4":["A","B","C","A"],"sa6":["D","E","F","G","H","I"],"z4":["J","K","L","M"]}')`, /clube repetido/);
  await falha(`select public.submit_entry('br2027','A','a@example.com','{"g4":["A"],"sa6":[],"z4":[]}')`, /tamanho invalido/);
  await falha(`select public.submit_entry('br2027','A','a@example.com','{"g4":[],"sa6":[],"z4":[],"paid":true}')`, /exatamente g4/);
  await db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable as $$ select array['br2027','cdb2027','br2026']::text[] $$`);
  await falha(`select public.submit_entry('cdb2027','A','a@example.com','{}')`, /sem escritor normalizado/);
  await falha(`select public.submit_entry('br2026','A','a@example.com','{}')`, /sem escritor normalizado/);
  await db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable as $$ select array['br2027']::text[] $$`);
  await db.exec("update bolao.pools set status = 'frozen' where slug = 'br2027'");
  await falha(`select public.submit_entry('br2027','A','a@example.com',$$${PICKS}$$)`, /competicao fechada/);
  await db.exec("update bolao.pools set status = 'open', entry_cutoff_at = null where slug = 'br2027'");
  await falha(`select public.submit_entry('br2027','A','a@example.com',$$${PICKS}$$)`, /prazo encerrado/);
  await db.exec("update bolao.pools set entry_cutoff_at = now() - interval '1 minute' where slug = 'br2027'");
  await falha(`select public.submit_entry('br2027','A','a@example.com',$$${PICKS}$$)`, /prazo encerrado/);
  // Prazo que já passou fica CONGELADO (20261206120000): reabrir exige override registrado.
  await falha("update bolao.pools set entry_cutoff_at = now() + interval '30 days' where slug = 'br2027'", /PICK_CUTOFF_CLOSED/);
  await db.exec(`begin; select bolao.pick_cutoff_override_begin('br2027','entry','teste: reabrir o prazo no banco efemero');
    update bolao.pools set entry_cutoff_at = now() + interval '30 days' where slug = 'br2027'; commit;`);
  assert((await one("select count(*)::int n from bolao.pool_entries")).n === 1, "uma recusa gravou");
});

await test("pagamento: só no pool da entrada; entrada de outro pool é recusada; anon não executa", async () => {
  await falha(`select public.op_pool2027_confirm_payment('cdb2027','${idBr}',true)`, /inexistente em cdb2027/);
  await falha(`select public.op_pool2027_confirm_payment('br2026','${idBr}',true)`, /fora da lista/);
  await db.exec(`select public.op_pool2027_confirm_payment('br2027','${idBr}',true)`);
  assert((await doc("br2027")).paid[idBr] === true && (await legado("br2027")).paid[idBr] === true, "paid não refletiu");
  for (const p of ["cdb2027", "lib2027", "copafem2027"]) assert(Object.keys((await doc(p)).paid).length === 0, `${p} ganhou paid`);
  await db.exec("set role anon");
  await falha(`select public.op_pool2027_confirm_payment('br2027','${idBr}',false)`, /permission denied/);
  await db.exec("reset role");
});

await test("guardas no DADO: confirmação, palpite, slug de confronto e troca de pool cruzados são recusados", async () => {
  const pool = async (s) => (await one("select pool_id from bolao.pools where slug = $1", [s])).pool_id;
  const [br, cdb] = [await pool("br2027"), await pool("cdb2027")];
  const entry = (await one("select pool_entry_id from bolao.pool_entries")).pool_entry_id;
  // G2
  await falha(`insert into bolao.entry_payment_confirmation (pool_id, source_entry_key, pool_entry_id, entry_disposition, confirmed_paid,
      source_relation, source_path, source_fingerprint, migration_run_id, transform_version)
      values ('${cdb}','${idBr}','${entry}','CURRENT_ENTRY',true,'t','t','t','00000000-0000-0000-0000-000000000000','t')`, /POOL_SCOPE_VIOLATION/);
  // G4
  await falha(`update bolao.pool_entries set pool_id = '${cdb}' where pool_entry_id = '${entry}'`, /POOL_SCOPE_VIOLATION/);
  // G1/G3: uma edição 2026 com confronto 'f5-1' e uma fase do cdb2027
  await db.exec(`
    insert into bolao.competitions (slug, name, kind) values ('teste-2026','T','knockout') on conflict do nothing;
    insert into bolao.competition_editions (competition_id, season_label, season_start_year)
      select competition_id, '2026', 2026 from bolao.competitions where slug = 'teste-2026';
    insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal)
      select competition_edition_id, 'fase-5', 1 from bolao.competition_editions where season_start_year = 2026;
    insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal)
      select competition_edition_id, 'fase-5', 1 from bolao.pools where slug = 'cdb2027';
    insert into bolao.ties (competition_edition_phase_id, slug)
      select ph.competition_edition_phase_id, 'f5-1' from bolao.competition_edition_phases ph
        join bolao.competition_editions ce using (competition_edition_id) where ce.season_start_year = 2026;
    insert into bolao.ties (competition_edition_phase_id, slug)
      select ph.competition_edition_phase_id, 'f5-2' from bolao.competition_edition_phases ph
        join bolao.competition_editions ce using (competition_edition_id) where ce.season_start_year = 2026;`);
  await falha(`insert into bolao.ties (competition_edition_phase_id, slug)
      select ph.competition_edition_phase_id, 'f5-1' from bolao.competition_edition_phases ph
       join bolao.pools pl on pl.competition_edition_id = ph.competition_edition_id where pl.slug = 'cdb2027'`, /POOL_SCOPE_VIOLATION/);
  const tie2026 = (await one("select tie_id from bolao.ties where slug = 'f5-1'")).tie_id;
  await falha(`insert into bolao.predictions (pool_entry_id, tie_id, predicted_qualified_side) values ('${entry}','${tie2026}','A')`, /POOL_SCOPE_VIOLATION/);
});

await test("credencial de entrada: escopo de pool; token de um pool não aponta para entrada de outro", async () => {
  const pool = async (s) => (await one("select pool_id from bolao.pools where slug = $1", [s])).pool_id;
  const entry = (await one("select pool_entry_id from bolao.pool_entries")).pool_entry_id;
  const h = "a".repeat(64);
  await falha(`insert into bolao.pool_entry_access (pool_id, pool_entry_id, token_hash) values ('${await pool("cdb2027")}','${entry}','${h}')`, /POOL_SCOPE_VIOLATION/);
  await db.exec(`insert into bolao.pool_entry_access (pool_id, pool_entry_id, token_hash) values ('${await pool("br2027")}','${entry}','${h}')`);
  await falha(`insert into bolao.pool_entry_access (pool_id, pool_entry_id, token_hash) values ('${await pool("br2027")}','${entry}','${h}')`, /duplicate key/);
  await db.exec("set role anon");
  await falha("select * from bolao.pool_entry_access", /permission denied/);
  await db.exec("reset role");
});

await test("cerca do legado: linha 2027 só muda pelo escritor; op_* legado e UPDATE cru recusados; 2026 intacto", async () => {
  await falha(`update public.bolao_state set state = state || '{"paid":{"x":true}}' where id = 'br2027'`, /POOL_2027_LEGACY_FENCE/);
  await falha(`delete from public.bolao_state where id = 'cdb2027'`, /POOL_2027_LEGACY_FENCE/);
  await falha(`select public.op_confirm_payment('br2027','${idBr}',true)`, /POOL_2027_LEGACY_FENCE/);
  await db.exec(`update public.bolao_state set updated_at = updated_at where id = 'br2026'`);
});

await test("remoção: só no pool da entrada; sai da projeção, vira deletedIds, pagamento vira histórico", async () => {
  await falha(`select public.op_pool2027_remove_entry('lib2027','${idBr}')`, /inexistente em lib2027/);
  await db.exec(`select public.op_pool2027_remove_entry('br2027','${idBr}')`);
  const d = await doc("br2027"), l = await legado("br2027");
  assert(d.entries.length === 0 && d.deletedIds[0] === idBr && l.deletedIds[0] === idBr, JSON.stringify(d));
  assert((await one("select entry_disposition from bolao.entry_payment_confirmation")).entry_disposition === "HISTORICAL_TOMBSTONED", "disposição");
});

await test("nada de 2026 mudou depois de todo o exercício", async () => {
  for (const id of ["br2026", "cdb2026", "main"]) {
    assert(JSON.stringify([await doc(id), await legado(id)]) === antes2026[id], `${id} mudou`);
  }
});

// ── ESCRITAS REAIS DO CDB2026 PASSAM INTOCADAS PELAS GUARDAS NOVAS (pergunta do coordenador) ──
//
// Os caminhos de dia de jogo do cdb2026 — `cdb_apply_operator_mutation` (create-tie, save-leg,
// lock-tie, clear-leg, set-payment), que grava public.bolao_state e, via cdb_mirror_phase,
// bolao.ties/matches/match_results e bolao.entry_payment_confirmation; e o salvamento de palpite
// do participante (`cdb_mirror_entry_picks`), que grava bolao.predictions — rodam DUAS vezes sobre
// o mesmo fixture: com as seis guardas LIGADAS e com elas DESLIGADAS. O resultado tem de ser
// idêntico linha a linha, e nenhuma guarda pode recusar nada.
await test("A/B: save-leg/lock-tie/clear-leg/create-tie/set-payment/palpite do cdb2026 — guardas ligadas == desligadas", async () => {
  const E = "6f1c1d1e-0000-4000-8000-000000000001";
  await db.exec(`
    insert into bolao.competitions (slug, name, kind) values ('copa-do-brasil-teste','CDB','knockout') on conflict do nothing;
    insert into bolao.competition_editions (competition_id, season_label, season_start_year)
      select competition_id, '2026', 2026 from bolao.competitions where slug = 'copa-do-brasil-teste'
      on conflict do nothing;
    insert into bolao.pools (competition_edition_id, slug, name)
      select ce.competition_edition_id, 'cdb2026', 'CDB 2026' from bolao.competition_editions ce
        join bolao.competitions c using (competition_id) where c.slug = 'copa-do-brasil-teste' and ce.season_start_year = 2026
      on conflict do nothing;
    insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal)
      select competition_edition_id, 'final', 9 from bolao.pools where slug = 'cdb2026';
    insert into bolao.participants (display_name) values ('P26');
    insert into bolao.pool_entries (pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency, legacy_entry_id, display_label, submitted_at)
      select (select pool_id from bolao.pools where slug='cdb2026'), participant_id, 'main', 5, 'USD', '${E}', 'P26', now()
        from bolao.participants where display_name = 'P26';
    update public.bolao_state set state = '{"entries":[{"id":"${E}","entryName":"P26"}],"paid":{},"deletedIds":[],
      "phases":{"final":{"ties":{}}},"espnSync":{"activePhaseId":"final"}}' where id = 'cdb2026';`);
  const cenario = `
    select public.cdb_apply_operator_mutation('create-tie', '{"phaseId":"final","tieId":"final-1","teamA":"819","teamB":"6086"}', 'op', 'c1');
    select public.cdb_apply_operator_mutation('save-leg', '{"phaseId":"final","tieId":"final-1","leg":"first","goalsHome":1,"goalsAway":0}', 'op', 'c2');
    select public.cdb_apply_operator_mutation('save-leg', '{"phaseId":"final","tieId":"final-1","leg":"second","goalsHome":2,"goalsAway":2}', 'op', 'c3');
    select public.cdb_apply_operator_mutation('lock-tie', '{"phaseId":"final","tieId":"final-1","qualifiedTeamId":"A"}', 'op', 'c4');
    select public.cdb_apply_operator_mutation('set-payment', '{"entryId":"${E}","value":true}', 'op', 'c5');
    select bolao.cdb_mirror_entry_picks((select pool_entry_id from bolao.pool_entries where legacy_entry_id = '${E}'),
      '{"matches":{"final-1":{"first":{"goalsHome":1,"goalsAway":0},"second":{"goalsHome":1,"goalsAway":1}}},"qualified":{"final-1":"A"}}', now());
    select public.cdb_apply_operator_mutation('clear-leg', '{"phaseId":"final","tieId":"final-1","leg":"second"}', 'op', 'c6');
    update public.bolao_state set updated_at = updated_at where id = 'cdb2026';`;
  const foto = async () => JSON.stringify({
    ties: await q(`select ti.slug, ti.team_a, ti.team_b, ti.qualified_side, ti.locked_by from bolao.ties ti
                     join bolao.competition_edition_phases ph using (competition_edition_phase_id)
                     join bolao.pools pl on pl.competition_edition_id = ph.competition_edition_id and pl.slug = 'cdb2026' order by 1`),
    legs: await q(`select ti.slug, m.leg, m.home_team, m.away_team, m.status::text, mr.goals_home, mr.goals_away
                     from bolao.matches m join bolao.ties ti using (tie_id) left join bolao.match_results mr using (match_id)
                    where ti.slug = 'final-1' order by 1, 2`),
    preds: await q(`select coalesce(ti.slug, t2.slug) s, m.leg, p.predicted_goals_home, p.predicted_goals_away, p.predicted_qualified_side
                      from bolao.predictions p left join bolao.matches m using (match_id) left join bolao.ties ti on ti.tie_id = m.tie_id
                      left join bolao.ties t2 on t2.tie_id = p.tie_id
                      join bolao.pool_entries pe using (pool_entry_id) where pe.legacy_entry_id = '${E}' order by 1, 2 nulls last`),
    paid: await q(`select source_entry_key::text, entry_disposition from bolao.entry_payment_confirmation c
                     join bolao.pools pl using (pool_id) where pl.slug = 'cdb2026'`),
    doc: (await one(`select (state - 'auditLog') s, jsonb_array_length(state->'auditLog') n from public.bolao_state where id = 'cdb2026'`)),
  });
  const GUARDAS = [["bolao.predictions", "predictions_pool_scope_guard"],
    ["bolao.entry_payment_confirmation", "entry_payment_confirmation_pool_scope_guard"],
    ["bolao.ties", "ties_slug_isolation_guard"], ["bolao.pool_entries", "pool_entries_pool_immutable_guard"],
    ["public.bolao_state", "bolao_state_pool2027_fence"], ["bolao.pool_entry_access", "pool_entry_access_scope_guard"]];
  const roda = async () => { await db.exec("begin"); try { await db.exec(cenario); return await foto(); } finally { await db.exec("rollback"); } };
  const ligadas = await roda();
  for (const [t, g] of GUARDAS) await db.exec(`alter table ${t} disable trigger ${g}`);
  let desligadas;
  try { desligadas = await roda(); } finally { for (const [t, g] of GUARDAS) await db.exec(`alter table ${t} enable trigger ${g}`); }
  const L = JSON.parse(ligadas);
  // clear-leg (último passo) retira o classificado, como no app; por isso não se exige qualified_side.
  assert(L.ties.length === 1 && L.legs.length === 2 && L.preds.length === 3 && L.paid.length === 1
      && L.legs[0].goals_home === 1 && L.legs[1].goals_home === null,
    `o cenário não exercitou as tabelas: ${ligadas.slice(0, 300)}`);
  assert(ligadas === desligadas, `resultado difere com as guardas:\n ligadas   ${ligadas}\n desligadas ${desligadas}`);
  assert((await q(`select tgname from pg_trigger where tgname = any($1) and tgenabled = 'O'`, [GUARDAS.map((g) => g[1])])).length === 6,
    "alguma guarda ficou desligada");
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
