#!/usr/bin/env node
/**
 * TRILHA DE PALPITES 2027 — EXECUTADA num PostgreSQL de verdade (PGlite, efêmero, em memória).
 *
 * Par estático (CI): `test_pick_audit_trail.mjs`. Este prova o COMPORTAMENTO de
 * supabase/migrations/20261206120000_pools_2027_pick_audit_trail.sql sobre a cadeia de DDL real:
 * registro de cada escrita, prazo no servidor, override só na própria transação, histórico
 * só-acrescenta (inclusive para o dono), leitura pública só de fase fechada e sem PII, prazo
 * congelado, 2026 intocado (A/B) — e fecha o ciclo rodando o auditor Python
 * (bolao/shared/scripts/pick_history_audit.py) sobre a saída REAL da RPC, inclusive contra
 * adulteração feita direto no banco.
 *
 * Nenhuma rede, nenhuma credencial, nenhum contato com produção.
 *
 *   mkdir -p /tmp/pg && (cd /tmp/pg && npm i @electric-sql/pglite@0.2.17)
 *   PGLITE_DIR=/tmp/pg/node_modules node scripts/db/test_pick_audit_trail_pglite.mjs
 *   (WRITE_FIXTURES=1 regrava bolao/shared/scripts/fixtures/pick_history_*.json)
 *
 * Sem PGLITE_DIR, sai com SKIP (código 0) dizendo por quê — nunca finge ter rodado.
 */

import { readFileSync, readdirSync, existsSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PGLITE_DIR = process.env.PGLITE_DIR;
if (!PGLITE_DIR || !existsSync(join(PGLITE_DIR, "@electric-sql/pglite"))) {
  console.log("SKIP: PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (ver cabeçalho).");
  process.exit(0);
}
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, "@electric-sql/pglite/dist/index.js")).href);
const { citext } = await import(pathToFileURL(join(PGLITE_DIR, "@electric-sql/pglite/dist/contrib/citext.js")).href);

const MIG = "20261206120000_pools_2027_pick_audit_trail.sql";
const AUDITOR = join(RAIZ, "bolao/shared/scripts/pick_history_audit.py");

function prepara(sql) {
  return "set search_path to public, extensions; set row_security = on; set check_function_bodies = off;\n" +
    sql.replace(/\bCONCURRENTLY\b/gi, "").replace(/^\s*CREATE EXTENSION IF NOT EXISTS "?pgcrypto"?[^;]*;/gim, "");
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
  catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; await db.exec("rollback; reset role; reset all").catch(() => {}); }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

console.log("\nTrilha de palpites 2027 — execução real (PGlite)\n");
const { db, falhas } = await constroi();
const q = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await q(sql, params))[0];
const falha = async (sql, re) => {
  try { await db.exec(sql); } catch (e) { await db.exec("rollback").catch(() => {}); await db.exec("reset role").catch(() => {});
    if (re && !re.test(e.message)) throw new Error(`falhou com a mensagem errada: ${e.message}`); return e.message; }
  throw new Error(`deveria ter falhado: ${sql.slice(0, 140)}`);
};
const asAnon = async (sql, params) => {
  await db.exec(`set role anon; select set_config('request.jwt.claims', '{"role":"anon"}', false)`);
  try { return await q(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claims', '', false)"); }
};
const audit = async (slug) => (await asAnon("select public.pool_pick_audit($1) d", [slug]))[0].d;
const hist = async (slug) => q(`select h.* from bolao.pick_history h where h.pool_slug = $1 order by phase_key, chain_seq`, [slug]);
const auditor = (doc, args = [], state) => {
  const dir = mkdtempSync(join(tmpdir(), "pickaudit-"));
  writeFileSync(join(dir, "doc.json"), JSON.stringify(doc));
  const extra = [];
  if (state) { writeFileSync(join(dir, "state.json"), JSON.stringify(state)); extra.push("--state-file", join(dir, "state.json")); }
  const r = spawnSync("python3", ["-I", AUDITOR, "--pool", doc.pool, "--file", join(dir, "doc.json"), ...extra, ...args], { encoding: "utf8" });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
};
const PICKS = `{"g4":["Flamengo","Palmeiras","Botafogo","Fluminense"],
  "sa6":["Corinthians","Bahia","Cruzeiro","Vasco da Gama","Internacional","Grêmio"],
  "z4":["Ceará","Juventude","Sport","Fortaleza"]}`;
const PRIVADO = /participantEmail|payerName|paymentMethod|@|example\.invalid|Zé Pagador/;

await test("a cadeia de DDL real aplica, inclusive a trilha, e a trilha é REAPLICÁVEL", async () => {
  assert(falhas.length === 0 || !falhas.some(([p]) => p.includes("2026120")), falhas.map((x) => x.join(": ")).join(" | "));
  await db.exec(prepara(readFileSync(join(RAIZ, "supabase/migrations", MIG), "utf8")));
  await db.exec(prepara(readFileSync(join(RAIZ, "supabase/migrations", MIG), "utf8")));
  const n = await one(`select count(*)::int n from pg_trigger where not tgisinternal and tgname like '%pick%'`);
  assert(n.n === 11, `esperava 11 gatilhos, achei ${n.n}`);
});

// ativação simulada do br2027 (só neste banco efêmero), prazo no futuro
await db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable
               set search_path = pg_catalog as $$ select array['br2027']::text[] $$;
               update bolao.pools set status = 'open', entry_cutoff_at = now() + interval '30 days' where slug = 'br2027';`);
let idA, idB;

await test("inscrição pública (anon via submit_entry) grava 14 linhas INSERT por entrada, com ator e caminho do servidor", async () => {
  idA = (await asAnon(`select public.submit_entry('br2027','Time A','a@example.invalid',$1::jsonb,'Zé Pagador','Zelle','r-a') r`, [PICKS]))[0].r.entryId;
  idB = (await asAnon(`select public.submit_entry('br2027','Time B','b@example.invalid',$1::jsonb,null,null,'r-b') r`, [PICKS]))[0].r.entryId;
  const h = await hist("br2027");
  const ins = h.filter((r) => r.op === "INSERT");
  assert(ins.length === 28, `esperava 28 INSERT, veio ${ins.length}`);
  assert(ins.every((r) => r.actor === "anon" && r.write_path === "rpc:submit_entry" && !r.after_cutoff), JSON.stringify(ins[0]));
  assert(ins.filter((r) => r.entry_ref === idA).map((r) => r.pick_key).sort().join(",").includes("g4:1,g4:2"), "chaves");
  const seqs = h.filter((r) => r.phase_key === "entry").map((r) => r.chain_seq);
  assert(seqs.every((s, i) => s === i + 1), `sequência com buraco: ${seqs}`);
});

await test("ANTES do prazo a leitura pública não expõe NADA do histórico", async () => {
  const d = await audit("br2027");
  assert(d.history.length === 0 && d.overrides.length === 0, JSON.stringify(d).slice(0, 200));
  assert(d.phases.find((p) => p.phase === "entry").closed === false, "fase entry marcada fechada");
});

await test("antes do prazo: alteração vira UPDATE (antigo → novo); alteração que não muda valor não gera linha", async () => {
  await db.exec(`select set_config('bolao.pick_write_path','teste:edicao',false)`);
  await db.exec(`update bolao.classification_predictions set club_name = 'Santos'
                  where pool_entry_id = '${idA}' and zone = 'z4' and ordinal = 4`);
  await db.exec(`update bolao.classification_predictions set club_name = club_name where pool_entry_id = '${idA}'`);
  await db.exec(`select set_config('bolao.pick_write_path','',false)`);
  const u = (await hist("br2027")).filter((r) => r.op === "UPDATE");
  assert(u.length === 1 && u[0].old_value === "Fortaleza" && u[0].new_value === "Santos" && u[0].write_path === "teste:edicao", JSON.stringify(u));
});

await test("prazo passa (mudança de prazo registrada); depois dele INSERT/UPDATE/DELETE de palpite são RECUSADOS", async () => {
  await db.exec("update bolao.pools set entry_cutoff_at = clock_timestamp() - interval '1 millisecond' where slug = 'br2027'");
  const c = (await hist("br2027")).filter((r) => r.op === "CUTOFF");
  assert(c.length >= 1 && c.at(-1).after_cutoff === false, "mudança de prazo antes de passar não registrada");
  const antes = (await hist("br2027")).length;
  await falha(`update bolao.classification_predictions set club_name = 'Vitória' where pool_entry_id = '${idA}' and zone = 'g4' and ordinal = 1`, /PICK_CUTOFF_CLOSED/);
  await falha(`delete from bolao.classification_predictions where pool_entry_id = '${idB}' and zone = 'g4' and ordinal = 1`, /PICK_CUTOFF_CLOSED/);
  await falha(`insert into bolao.classification_predictions (pool_entry_id, zone, ordinal, club_name) values ('${idB}','x',1,'Remo')`, /PICK_CUTOFF_CLOSED/);
  await falha(`select public.submit_entry('br2027','Tarde','c@example.invalid',$$${PICKS}$$)`, /prazo encerrado|PICK_CUTOFF_CLOSED/);
  assert((await hist("br2027")).length === antes, "recusa deixou linha");
  assert((await one(`select club_name from bolao.classification_predictions where pool_entry_id = '${idA}' and zone='g4' and ordinal=1`)).club_name === "Flamengo", "palpite mudou");
});

await test("prazo que já passou é CONGELADO: nem adiar nem antecipar sem override", async () => {
  await falha("update bolao.pools set entry_cutoff_at = clock_timestamp() + interval '1 day' where slug = 'br2027'", /PICK_CUTOFF_CLOSED/);
  await falha("update bolao.pools set entry_cutoff_at = clock_timestamp() - interval '1 day' where slug = 'br2027'", /PICK_CUTOFF_CLOSED/);
});

let ovId;
await test("override: só na MESMA transação, só para o pool+fase dele; fica registrado e carimba a linha", async () => {
  await db.exec(`begin; select bolao.pick_cutoff_override_begin('br2027','entry','correcao de digitacao confirmada pelo participante');
    update bolao.classification_predictions set club_name = 'Mirassol' where pool_entry_id = '${idB}' and zone = 'sa6' and ordinal = 6; commit;`);
  const r = (await hist("br2027")).at(-1);
  assert(r.op === "UPDATE" && r.after_cutoff === true && r.override_id !== null && r.new_value === "Mirassol", JSON.stringify(r));
  ovId = Number(r.override_id);
  // reaproveitar o id em outra transação não vale
  await falha(`begin; select set_config('bolao.pick_override', '${ovId}', true);
    update bolao.classification_predictions set club_name = 'Paysandu' where pool_entry_id = '${idB}' and zone = 'sa6' and ordinal = 5; commit;`, /PICK_CUTOFF_CLOSED/);
  // override de outro pool não abre este
  await db.exec(`insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal, cutoff_at)
                 select competition_edition_id, 'oitavas', 1, now() + interval '1 hour' from bolao.pools where slug = 'cdb2027'`);
  await falha(`begin; select bolao.pick_cutoff_override_begin('cdb2027','oitavas','override de outro pool, nao vale aqui');
    update bolao.classification_predictions set club_name = 'Paysandu' where pool_entry_id = '${idB}' and zone = 'sa6' and ordinal = 5; commit;`, /PICK_CUTOFF_CLOSED/);
  await falha(`select bolao.pick_cutoff_override_begin('br2027','entry','x@y.invalid contato')`, /pick_cutoff_overrides_reason_ck/);
  await falha(`select bolao.pick_cutoff_override_begin('br2027','entry','curto')`, /pick_cutoff_overrides_reason_ck/);
});

await test("SÓ-ACRESCENTA: UPDATE, DELETE e TRUNCATE recusados até para o dono; clientes sem privilégio nenhum", async () => {
  await falha("update bolao.pick_history set new_value = 'X' where chain_seq = 1", /APPEND_ONLY/);
  await falha("delete from bolao.pick_history where chain_seq = 1", /APPEND_ONLY/);
  await falha("truncate bolao.pick_history", /APPEND_ONLY|cannot truncate/);
  await falha("update bolao.pick_cutoff_overrides set reason = 'outro motivo qualquer'", /APPEND_ONLY/);
  await falha("delete from bolao.pick_cutoff_overrides", /APPEND_ONLY/);
  for (const role of ["anon", "authenticated", "service_role"]) {
    await falha(`set role ${role}; select * from bolao.pick_history`, /permission denied/);
    await falha(`set role ${role}; insert into bolao.pick_history (pool_id) values (null)`, /permission denied/);
    await falha(`set role ${role}; select bolao.pick_cutoff_override_begin('br2027','entry','tentativa de cliente')`, /permission denied/);
  }
  await db.exec("reset role");
});

await test("inserção direta do dono NÃO forja horário, ator, sequência nem hash (o servidor recalcula)", async () => {
  await db.exec(`begin; select bolao.pick_cutoff_override_begin('br2027','entry','teste de insercao direta pelo dono');
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pick_key, op, new_value, recorded_at, recorded_at_txt,
      after_cutoff, actor, write_path, prev_hash, row_hash)
    select pool_id, 'x', 'entry', 999, 'forjado', 'INSERT', 'v', '2020-01-01', '2020-01-01', false, 'anon', 'submit_entry', 'f', 'f'
      from bolao.pools where slug = 'br2027'; commit;`);
  const r = (await hist("br2027")).at(-1);
  assert(r.chain_seq !== 999 && r.recorded_at_txt.startsWith(String(new Date().getUTCFullYear())) && r.actor === "postgres"
    && r.write_path === "sql" && r.prev_hash.length === 64 && r.row_hash.length === 64 && r.override_id !== null, JSON.stringify(r));
});

let docBr;
await test("DEPOIS do prazo a leitura pública expõe a fase inteira, com overrides, sem PII", async () => {
  docBr = await audit("br2027");
  assert(docBr.phases.find((p) => p.phase === "entry").closed === true, "entry não fechada");
  assert(docBr.history.length === (await hist("br2027")).length, "histórico incompleto");
  assert(docBr.overrides.length >= 2, "overrides ausentes");
  assert(!PRIVADO.test(JSON.stringify(docBr)), "PII na leitura pública");
  assert((await asAnon("select public.pool_pick_audit('cdb2026') d"))[0].d === null, "serviu pool 2026");
  assert((await asAnon("select public.pool_pick_audit('main') d"))[0].d === null, "serviu main");
});

await test("auditor Python sobre a saída REAL: reprova override não reconhecido; aprova reconhecendo; estado == trilha", async () => {
  const ovs = docBr.overrides.map((o) => String(o.overrideId));
  const r1 = auditor(docBr);
  assert(r1.code === 1 && /não reconhecido/.test(r1.out), r1.out);
  const state = (await one("select state from public.bolao_state_normalized_public where id = 'br2027'")).state;
  // a linha forjada pelo dono ('forjado') não tem palpite publicado correspondente: o auditor tem de apontar
  const r2 = auditor(docBr, ovs.flatMap((o) => ["--acknowledge-override", o]), state);
  assert(r2.code === 1 && /estado x trilha:.*forjado/.test(r2.out) && !/rowHash|cadeia/.test(r2.out), r2.out);
  const limpo = { ...docBr, history: docBr.history.filter((h) => !(h.phase === "entry" && h.seq === 5)) };
  const r3 = auditor(limpo, ovs.flatMap((o) => ["--acknowledge-override", o]));
  assert(r3.code === 1 && /buraco|prevHash/.test(r3.out), "remover uma linha do meio tem de quebrar a cadeia: " + r3.out);
  // remover a CAUDA não quebra a cadeia — é para isso que existe a âncora
  const dir = mkdtempSync(join(tmpdir(), "pickanchor-"));
  const ack = ovs.flatMap((o) => ["--acknowledge-override", o]);
  const semForjado = { ...docBr, history: docBr.history.filter((h) => h.pickKey !== "forjado") };
  assert(auditor(semForjado, [...ack, "--anchor", join(dir, "a.json")]).code === 0, "primeira execução deveria gravar a âncora");
  const cauda = { ...semForjado, history: semForjado.history.slice(0, -1) };
  const r4 = auditor(cauda, [...ack, "--anchor", join(dir, "a.json")]);
  assert(r4.code === 1 && /âncora .* sumiu/.test(r4.out), "cauda removida não detectada pela âncora: " + r4.out);
  if (process.env.WRITE_FIXTURES === "1") {
    const dir = join(RAIZ, "bolao/shared/scripts/fixtures");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pick_history_br2027.json"), JSON.stringify(docBr, null, 1) + "\n");
    writeFileSync(join(dir, "pick_history_br2027_state.json"), JSON.stringify(state, null, 1) + "\n");
  }
});

await test("adulteração FEITA NO BANCO (gatilho desligado pelo dono) é detectada pelo auditor", async () => {
  await db.exec(`alter table bolao.pick_history disable trigger pick_history_append_only;
    update bolao.pick_history set new_value = 'Adulterado' where pool_slug = 'br2027' and chain_seq = 3;
    alter table bolao.pick_history enable trigger pick_history_append_only;`);
  const d = await audit("br2027");
  const ovs = d.overrides.flatMap((o) => ["--acknowledge-override", String(o.overrideId)]);
  const r = auditor(d, ovs);
  assert(r.code === 1 && /entry#3: rowHash não confere/.test(r.out), r.out);
});

await test("cdb2027 (bolao.predictions): fase sem prazo recusa; fase aberta registra e fica oculta; fechada expõe e recusa", async () => {
  await db.exec(`
    insert into bolao.participants (display_name) values ('P27');
    insert into bolao.pool_entries (pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency, legacy_entry_id, display_label, submitted_at)
      select (select pool_id from bolao.pools where slug='cdb2027'), participant_id, 'main', 5, 'USD', gen_random_uuid(), 'P27', now()
        from bolao.participants where display_name = 'P27';
    insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal)
      select competition_edition_id, 'quartas', 2 from bolao.pools where slug = 'cdb2027';
    insert into bolao.ties (competition_edition_phase_id, slug)
      select ph.competition_edition_phase_id, 'cdb2027:o-1' from bolao.competition_edition_phases ph
        join bolao.pools pl on pl.competition_edition_id = ph.competition_edition_id where pl.slug='cdb2027' and ph.slug='oitavas';
    insert into bolao.ties (competition_edition_phase_id, slug)
      select ph.competition_edition_phase_id, 'cdb2027:q-1' from bolao.competition_edition_phases ph
        join bolao.pools pl on pl.competition_edition_id = ph.competition_edition_id where pl.slug='cdb2027' and ph.slug='quartas';`);
  const e = (await one("select pe.pool_entry_id from bolao.pool_entries pe join bolao.pools pl using (pool_id) where pl.slug='cdb2027'")).pool_entry_id;
  const tie = async (s) => (await one("select tie_id from bolao.ties where slug = $1", [s])).tie_id;
  await falha(`insert into bolao.predictions (pool_entry_id, tie_id, predicted_qualified_side) values ('${e}','${await tie("cdb2027:q-1")}','A')`, /PICK_CUTOFF_CLOSED.*prazo nao definido/);
  await db.exec(`insert into bolao.predictions (pool_entry_id, tie_id, predicted_qualified_side) values ('${e}','${await tie("cdb2027:o-1")}','A')`);
  await db.exec(`update bolao.predictions set locked = true where pool_entry_id = '${e}'`);
  const h = (await hist("cdb2027")).filter((r) => r.phase_key === "oitavas" && r.op !== "CUTOFF");
  assert(h.length === 1 && h[0].pick_key === "tie:cdb2027:o-1" && h[0].new_value === '{"qualified": "A"}', JSON.stringify(h));
  assert((await audit("cdb2027")).history.length === 0, "fase aberta exposta");
  await db.exec(`update bolao.competition_edition_phases set cutoff_at = clock_timestamp() - interval '1 millisecond' where slug = 'oitavas'
                   and competition_edition_id = (select competition_edition_id from bolao.pools where slug='cdb2027')`);
  await falha(`update bolao.predictions set predicted_qualified_side = 'B' where pool_entry_id = '${e}'`, /PICK_CUTOFF_CLOSED/);
  await falha(`update bolao.competition_edition_phases set slug = 'oitavas-x' where slug = 'oitavas'`, /slug nao muda/);
  await falha(`delete from bolao.competition_edition_phases where slug = 'oitavas'`, /nao pode ser apagada/);
  const d = await audit("cdb2027");
  assert(d.history.length >= 2 && d.history.every((r) => r.phase === "oitavas"), JSON.stringify(d.history));
  // 'quartas' não tem prazo (não há palpite possível): não bloqueia; a cadeia de 'oitavas' fecha
  const r = auditor(d, ["--require-all-closed"]);
  assert(r.code === 0, r.out);
  if (process.env.WRITE_FIXTURES === "1") {
    writeFileSync(join(RAIZ, "bolao/shared/scripts/fixtures/pick_history_cdb2027.json"), JSON.stringify(d, null, 1) + "\n");
  }
});

await test("A/B: escritas reais do cdb2026 idênticas com os gatilhos da trilha ligados e desligados; zero linha de 2026", async () => {
  const E = "6f1c1d1e-0000-4000-8000-000000000009";
  await db.exec(`
    insert into bolao.competitions (slug, name, kind) values ('copa-do-brasil-teste','CDB','knockout') on conflict do nothing;
    insert into bolao.competition_editions (competition_id, season_label, season_start_year)
      select competition_id, '2026', 2026 from bolao.competitions where slug = 'copa-do-brasil-teste' on conflict do nothing;
    insert into bolao.pools (competition_edition_id, slug, name)
      select ce.competition_edition_id, 'cdb2026', 'CDB 2026' from bolao.competition_editions ce
        join bolao.competitions c using (competition_id) where c.slug = 'copa-do-brasil-teste' and ce.season_start_year = 2026
      on conflict do nothing;
    insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal, cutoff_at)
      select competition_edition_id, 'final', 9, now() - interval '1 day' from bolao.pools where slug = 'cdb2026';
    insert into bolao.participants (display_name) values ('P26');
    insert into bolao.pool_entries (pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency, legacy_entry_id, display_label, submitted_at)
      select (select pool_id from bolao.pools where slug='cdb2026'), participant_id, 'main', 5, 'USD', '${E}', 'P26', now()
        from bolao.participants where display_name = 'P26';
    update public.bolao_state set state = '{"entries":[{"id":"${E}","entryName":"P26"}],"paid":{},"deletedIds":[],
      "phases":{"final":{"ties":{}}},"espnSync":{"activePhaseId":"final"}}' where id = 'cdb2026';`);
  const cenario = `
    select public.cdb_apply_operator_mutation('create-tie', '{"phaseId":"final","tieId":"final-1","teamA":"819","teamB":"6086"}', 'op', 'c1');
    select public.cdb_apply_operator_mutation('save-leg', '{"phaseId":"final","tieId":"final-1","leg":"first","goalsHome":1,"goalsAway":0}', 'op', 'c2');
    select public.cdb_apply_operator_mutation('lock-tie', '{"phaseId":"final","tieId":"final-1","qualifiedTeamId":"A"}', 'op', 'c4');
    select bolao.cdb_mirror_entry_picks((select pool_entry_id from bolao.pool_entries where legacy_entry_id = '${E}'),
      '{"matches":{"final-1":{"first":{"goalsHome":1,"goalsAway":0}}},"qualified":{"final-1":"A"}}', now());
    update bolao.competition_edition_phases set cutoff_at = now() where slug = 'final';`;
  const foto = async () => JSON.stringify({
    preds: await q(`select p.predicted_goals_home, p.predicted_goals_away, p.predicted_qualified_side, p.locked
                      from bolao.predictions p join bolao.pool_entries pe using (pool_entry_id) where pe.legacy_entry_id = '${E}'
                     order by 1 nulls last, 3 nulls last`),
    ties: await q(`select slug, team_a, team_b, qualified_side from bolao.ties where slug = 'final-1'`),
    hist2026: (await one(`select count(*)::int n from bolao.pick_history h join bolao.pools pl using (pool_id) where pl.slug = 'cdb2026'`)).n,
  });
  const TRIGS = [["bolao.predictions", "predictions_pick_audit"], ["bolao.classification_predictions", "classification_predictions_pick_audit"],
    ["bolao.pools", "pools_pick_cutoff_trail"], ["bolao.competition_edition_phases", "competition_edition_phases_pick_cutoff_trail"],
    ["bolao.competition_edition_phases", "competition_edition_phases_pick_delete_guard"]];
  const total = async () => (await one("select count(*)::int n from bolao.pick_history")).n;
  const n0 = await total();
  const roda = async () => { await db.exec("begin"); try { await db.exec(cenario); return await foto(); } finally { await db.exec("rollback"); } };
  const ligadas = await roda();
  for (const [t, g] of TRIGS) await db.exec(`alter table ${t} disable trigger ${g}`);
  let desligadas;
  try { desligadas = await roda(); } finally { for (const [t, g] of TRIGS) await db.exec(`alter table ${t} enable trigger ${g}`); }
  const L = JSON.parse(ligadas);
  assert(L.preds.length >= 1 && L.ties.length === 1, `cenário não exercitou: ${ligadas}`);
  assert(L.hist2026 === 0, "2026 gerou linha de trilha");
  assert(ligadas === desligadas, `difere:\n ligadas    ${ligadas}\n desligadas ${desligadas}`);
  assert(await total() === n0, "trilha mudou");
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
