#!/usr/bin/env node
/**
 * TRILHA DE PALPITES 2027 — prova ESTÁTICA (CI, sem banco, sem rede).
 *
 * O par executado (`test_pick_audit_trail_pglite.mjs`) prova o comportamento num PostgreSQL real;
 * este prova a FORMA, e é o que impede a trilha de ser contornada por código NOVO:
 *
 *   T1  as duas tabelas da trilha não têm GRANT de escrita para ninguém e revogam os clientes;
 *   T2  só-acrescenta: UPDATE/DELETE (linha) e TRUNCATE (comando) recusados por gatilho, nas duas;
 *   T3  TODA tabela de palpite criada em qualquer migração (`bolao.*predictions`) tem o gatilho
 *       `pick_audit_trail` e um ramo em `pick_audit_describe` — um escritor novo de palpite
 *       (cdb2027/lib2027/copafem2027) numa tabela nova sem trilha REPROVA aqui;
 *   T4  horário, ator, caminho, sequência e hashes são calculados no BEFORE INSERT do servidor;
 *       o prazo é aplicado ali (PICK_CUTOFF_CLOSED) e o override exige a MESMA transação (txid);
 *   T5  leitura pública: lista fechada de pools, só fase com prazo passado, sem fonte de PII,
 *       dono delimitado, EXECUTE para anon; override sem EXECUTE para cliente;
 *   T6  pré-envio de vencedores: cada app 2027 tem `winners_presend_checks.py`, que roda o
 *       autoaudit ANTES da trilha com `require_all_closed=True`; qualquer remetente ou workflow
 *       de vencedores/final de app 2027 que exista tem de passar por ele.
 *
 * Uso: node scripts/db/test_pick_audit_trail.mjs
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIG = "supabase/migrations/20261206120000_pools_2027_pick_audit_trail.sql";
const APPS = ["br2027", "cdb2027", "lib2027", "copafem2027"];
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const semComentario = (s) => s.replace(/--[^\n]*/g, " ");

let pass = 0, fail = 0;
const test = (n, f) => {
  try { f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

console.log("\nTrilha de palpites 2027 — forma (estático)\n");
const sql = semComentario(ler(MIG));
const low = sql.toLowerCase();

test("T1 trilha e overrides: clientes revogados, nenhum GRANT de escrita, só SELECT ao leitor delimitado", () => {
  for (const t of ["pick_history", "pick_cutoff_overrides"]) {
    assert(new RegExp(`revoke all on table bolao\\.${t} from public, anon, authenticated, service_role`).test(low), `${t}: revoke ausente`);
    const grants = [...low.matchAll(new RegExp(`grant ([a-z, ]+) on table bolao\\.${t} to ([a-z_, ]+)`, "g"))];
    assert(grants.length === 1 && grants[0][1].trim() === "select" && grants[0][2].trim() === "bolao_public_reader",
      `${t}: grants inesperados ${JSON.stringify(grants.map((g) => g[0]))}`);
    assert(new RegExp(`alter table bolao\\.${t} force row level security`).test(low), `${t}: sem FORCE RLS`);
  }
  // nenhuma outra migração concede algo nelas
  for (const f of readdirSync(join(RAIZ, "supabase/migrations")).filter((f) => f.endsWith(".sql") && !MIG.endsWith(f))) {
    assert(!/grant[^;]*on (table )?bolao\.pick_(history|cutoff_overrides)/i.test(semComentario(ler("supabase/migrations/" + f))), `${f} concede na trilha`);
  }
});

test("T2 só-acrescenta: UPDATE/DELETE por linha e TRUNCATE por comando recusados nas duas tabelas", () => {
  for (const t of ["pick_history", "pick_cutoff_overrides"]) {
    assert(new RegExp(`before update or delete on bolao\\.${t}\\s+for each row execute function bolao\\.append_only_guard\\(\\)`).test(low), `${t}: sem guarda de linha`);
    assert(new RegExp(`before truncate on bolao\\.${t}\\s+for each statement execute function bolao\\.append_only_guard\\(\\)`).test(low), `${t}: sem guarda de truncate`);
  }
  assert(/raise exception 'append_only:/.test(low), "guarda não levanta exceção");
});

test("T3 TODA tabela de palpite das migrações tem o gatilho da trilha e um ramo no describe", () => {
  const tabelas = new Set();
  for (const f of readdirSync(join(RAIZ, "supabase/migrations")).filter((f) => /^\d{14}_.*\.sql$/.test(f))) {
    for (const m of semComentario(ler("supabase/migrations/" + f)).matchAll(/create table (?:if not exists )?bolao\."?([a-z_]*predictions)"?/gi)) tabelas.add(m[1].toLowerCase());
  }
  assert(tabelas.has("predictions") && tabelas.has("classification_predictions"), `descoberta falhou: ${[...tabelas]}`);
  for (const t of tabelas) {
    assert(new RegExp(`after insert or update or delete on bolao\\.${t}\\s+for each row execute function bolao\\.pick_audit_trail\\(\\)`).test(low),
      `bolao.${t} sem gatilho pick_audit_trail — palpite gravado ali escaparia da trilha`);
    assert(low.includes(`p_table = '${t}'`), `pick_audit_describe sem ramo para ${t}`);
  }
});

test("T4 servidor calcula horário/ator/caminho/cadeia; prazo NULL = fechado; override só no mesmo txid", () => {
  const f = low.slice(low.indexOf("function bolao.pick_history_before_insert"), low.indexOf("create trigger pick_history_server_fields"));
  for (const x of ["new.recorded_at     := v_now", "v_now       timestamptz := clock_timestamp()", "new.actor           := bolao.pick_audit_actor()",
                   "new.write_path      := bolao.pick_audit_path()", "new.override_id := null", "o.txid = txid_current()",
                   "new.phase_cutoff_at is null or v_now >= new.phase_cutoff_at", "pick_cutoff_closed", "pg_advisory_xact_lock",
                   "new.chain_seq := coalesce(v_seq, 0) + 1", "new.row_hash  := encode(sha256("]) {
    assert(f.includes(x), `before insert sem: ${x}`);
  }
  assert(/before insert on bolao\.pick_history\s+for each row execute function bolao\.pick_history_before_insert\(\)/.test(low), "gatilho before insert ausente");
  assert(/after update of entry_cutoff_at on bolao\.pools/.test(low) && /after insert or update of cutoff_at, slug on bolao\.competition_edition_phases/.test(low),
    "mudança de prazo fora da trilha");
});

test("T5 leitura pública: lista fechada, só fase fechada, sem PII, dono delimitado; override fora do alcance de cliente", () => {
  const ini = low.indexOf("create or replace function public.pool_pick_audit");
  const f = low.slice(ini, low.indexOf("$pool_pick_audit$;", ini));
  assert(ini > 0 && f.length > 500, "corpo de pool_pick_audit não encontrado");
  assert(f.includes("p_pool_id in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')"), "lista de pools não fechada");
  assert(f.includes("p.cutoff_at is not null and p.cutoff_at <= now()"), "filtro de fase fechada ausente");
  assert(/h\.phase_key in \(select c\.phase_key from closed c\)/.test(f) && /o\.phase_key in \(select c\.phase_key from closed c\)/.test(f), "histórico/overrides sem filtro de fase fechada");
  for (const proibido of ["participants", "bolao_entry_private", "bolao_state", "email", "payer", "payment"]) {
    assert(!f.includes(proibido), `leitura pública toca ${proibido}`);
  }
  assert(/alter function public\.pool_pick_audit\(text\) owner to bolao_public_reader/.test(low), "dono não é o leitor delimitado");
  assert(/grant execute on function public\.pool_pick_audit\(text\) to anon, authenticated, service_role/.test(low), "anon sem execute");
  assert(/revoke all on function bolao\.pick_cutoff_override_begin\(text, text, text\) from public/.test(low), "override sem revoke");
  assert(!/grant execute on function bolao\.pick_cutoff_override_begin/.test(low), "override concedido a alguém");
  const model = JSON.parse(ler("bolao/shared/safety/function_access_model.json"));
  const rat = JSON.parse(ler("bolao/shared/safety/ratified_rpc_exposure.json"));
  assert(model.classifications?.["public.pool_pick_audit/1"]?.class === "CLIENT_RPC", "pool_pick_audit sem classe CLIENT_RPC");
  assert((rat.ratified || []).some((r) => r.key === "public.pool_pick_audit/1"), "pool_pick_audit não ratificada");
});

test("T6 pré-envio de vencedores 2027: autoaudit ANTES da trilha, todas as fases fechadas; remetentes/workflows passam por ele", () => {
  const shared = ler("bolao/shared/scripts/winners_presend_2027.py");
  const iSelf = shared.indexOf("ok, out = self_audit(app)"), iTrail = shared.indexOf("pha.audit_pool(");
  assert(iSelf > 0 && iTrail > iSelf, "ordem autoaudit → trilha não garantida");
  assert(/require_all_closed=True/.test(shared.slice(iTrail, iTrail + 300)), "pré-envio sem require_all_closed=True");
  assert(/SELF_AUDIT_FAILED/.test(shared) && /PICK_HISTORY_FAILED/.test(shared), "códigos de recusa ausentes");
  for (const a of APPS) {
    const p = `bolao/${a}/scripts/winners_presend_checks.py`;
    assert(existsSync(join(RAIZ, p)), `${p} ausente`);
    const w = ler(p);
    assert(w.includes(`APP = "${a}"`) && w.includes("from winners_presend_2027 import"), `${p} não aponta para o próprio app`);
    assert(existsSync(join(RAIZ, `bolao/${a}/scripts/audit_scoring.py`)), `${a} sem autoaudit`);
    const remetentes = readdirSync(join(RAIZ, `bolao/${a}/scripts`))
      .filter((f) => /winner|vencedor|final_email|send_.*final/i.test(f) && f !== "winners_presend_checks.py" && !f.startsWith("test_"));
    for (const r of remetentes) {
      assert(ler(`bolao/${a}/scripts/${r}`).includes("winners_presend_checks"), `bolao/${a}/scripts/${r} não chama winners_presend_checks`);
    }
  }
  for (const f of readdirSync(join(RAIZ, ".github/workflows"))) {
    if (!/(br2027|cdb2027|lib2027|copafem2027)/.test(f) || !/winner|vencedor|final/i.test(f)) continue;
    assert(ler(".github/workflows/" + f).includes("winners_presend_checks.py"), `.github/workflows/${f} sem o passo de pré-envio`);
  }
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
