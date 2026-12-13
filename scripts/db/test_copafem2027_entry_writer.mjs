#!/usr/bin/env node
/**
 * ESCRITOR DO COPAFEM2027 — prova ESTÁTICA, roda no CI (sem rede, sem banco).
 *
 * A migração 20261207120000_copafem2027_entry_writer dá ao Bolão Copa do Mundo Feminina - 2027 o
 * caminho normalizado de `submit_entry` (allowlist continua VAZIA). O par EXECUTADO, num
 * PostgreSQL de verdade, é `test_copafem2027_entry_pglite.mjs` (local, PGlite). Este prova a FORMA
 * e o acoplamento com o app, e reprova quando um dos lados muda sozinho:
 *
 *   W1  migração e rollback existem; o rollback devolve EXATAMENTE os corpos anteriores de
 *       submit_entry (20261203120300) e da projeção 2027 (20261203120200) e recusa com entrada;
 *   W2  os 64 jogos da migração são IGUAIS aos do app (data.js): ids, lados de grupo, sementes
 *       das oitavas e referências estruturais das quartas à final — um pareamento novo da FIFA
 *       reprova até uma migração nova acertar os jogos;
 *   W3  submit_entry vigente: escritores br2027+copafem2027, allowlist VAZIA, o ramo do br2027
 *       com as MESMAS frases de 20261203120300, uma recusa por regra no ramo copafem2027, o
 *       mínimo canônico gravado (nada de time/semente), prazo NULL = fechado com `>=`;
 *   W4  projeção: copafem2027 emite groupScores/groupTiebreaks/picks só do modelo normalizado;
 *   W5  docs/bolao/2027_DB_MIGRATIONS.md tem a ativação com a forma esperada (allowlist, prazo
 *       único no pool e nas duas fases, status open) — é o texto que os testes locais executam;
 *   W6  app: payload = a forma que o servidor exige; mata-mata sem times; TODA recusa do servidor
 *       vira mensagem específica (nunca a genérica) nos 3 idiomas;
 *   W8  o servidor recalcula a classificação (FIFA 2027, mesmo critério/pontos do app) e recusa
 *       empate decisivo sem escolha e posição fora de empate escolhido;
 *   W7  app: prazo comparado como o servidor (segundo inteiro antes do prazo; no instante exato,
 *       e sem prazo, FECHADO) — o achado do br2027 (`Date.now() > cutoff`) não se repete aqui.
 *
 * Uso: node scripts/db/test_copafem2027_entry_writer.mjs
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { allowedPools, writerPools, latestFunctionBody } from "./submit_entry_allowlist_state.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIG = "supabase/migrations/20261207120000_copafem2027_entry_writer.sql";
const RB = "supabase/rollbacks/20261207120000_copafem2027_entry_writer.rollback.sql";
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const semComentario = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
const norm = (s) => s.replace(/\s+/g, " ").trim();

let pass = 0, fail = 0;
const test = (n, f) => {
  try { f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

function bloco(texto, inicio, fim) {
  const i = texto.indexOf(inicio);
  assert(i >= 0, `início não encontrado: ${inicio.slice(0, 60)}`);
  const j = texto.indexOf(fim, i);
  assert(j > i, `fim não encontrado: ${fim}`);
  return texto.slice(i, j + fim.length);
}

console.log("\nEscritor do copafem2027 — forma (estático)\n");
const mig = existsSync(join(RAIZ, MIG)) ? ler(MIG) : "";
const ctx = { window: {} };
vm.runInNewContext(ler("bolao/copafem2027/js/data.js"), ctx);
const DATA = ctx.window.BOLAO_DATA;

test("W1 migração e rollback; rollback devolve os corpos anteriores e recusa com entrada", () => {
  assert(mig, `${MIG} ausente`);
  assert(existsSync(join(RAIZ, RB)), `${RB} ausente`);
  const rb = ler(RB);
  const SUB_INI = "CREATE OR REPLACE FUNCTION public.submit_entry(", SUB_FIM = "end $function$;";
  const PROJ_INI = "create or replace function bolao.pool2027_public_document(", PROJ_FIM = "$pool2027_public$;";
  assert(bloco(rb, SUB_INI, SUB_FIM) === bloco(ler("supabase/migrations/20261203120300_submit_entry_normalized_writer_2027.sql"), SUB_INI, SUB_FIM),
    "rollback não devolve o submit_entry de 20261203120300 byte a byte");
  assert(bloco(rb, PROJ_INI, PROJ_FIM) === bloco(ler("supabase/migrations/20261203120200_pools_2027_public_projection.sql"), PROJ_INI, PROJ_FIM),
    "rollback não devolve a projeção de 20261203120200 byte a byte");
  assert(/ROLLBACK_RECUSADO/.test(rb) && /pl\.slug = 'copafem2027'/.test(rb), "rollback sem recusa quando há entrada");
  assert(/alter function bolao\.pool2027_public_document\(text\) owner to bolao_public_reader/.test(rb), "rollback não devolve o dono delimitado");
});

test("W2 os 64 jogos da migração são os do app (data.js)", () => {
  const s = semComentario(mig);
  const simples = new Map([...s.matchAll(/\('([A-H]-[1-6]|49|5[0-6])', '([A-H][1-4]|[12][A-H])', '([A-H][1-4]|[12][A-H])'\)/g)].map((m) => [m[1], [m[2], m[3]]]));
  const estrut = new Map([...s.matchAll(/\('(5[7-9]|6[0-4])', '(\d+)', '(winner|loser)', '(\d+)', '(winner|loser)'\)/g)].map((m) => [m[1], [m[2], m[3], m[4], m[5]]]));
  assert(simples.size === 56 && estrut.size === 8, `esperava 56 + 8 jogos, achei ${simples.size} + ${estrut.size}`);
  // Correções de pareamento posteriores (ex.: 20261213120000, sorteio oficial): cada tupla
  // (id, antigo_a, antigo_b, novo_a, novo_b) só vale se o "antigo" for o lado vigente.
  for (const f of readdirSync(join(RAIZ, "supabase/migrations")).filter((n) => /^\d{14}_copafem2027_.*pairings.*\.sql$/.test(n)).sort()) {
    const c = semComentario(ler(`supabase/migrations/${f}`));
    for (const t of c.matchAll(/\('([A-H]-[1-6])', '([A-H][1-4])', '([A-H][1-4])', '([A-H][1-4])', '([A-H][1-4])'\)/g)) {
      assert(JSON.stringify(simples.get(t[1])) === JSON.stringify([t[2], t[3]]), `${f}: jogo ${t[1]} corrige de ${t[2]},${t[3]} mas o vigente é ${simples.get(t[1])}`);
      simples.set(t[1], [t[4], t[5]]);
    }
  }
  for (const m of DATA.groupMatches) {
    assert(JSON.stringify(simples.get(m.id)) === JSON.stringify([m.a, m.b]), `jogo ${m.id}: migração ${simples.get(m.id)} ≠ data.js ${m.a},${m.b}`);
  }
  for (const m of DATA.knockoutMatches) {
    if (m.round === "R16") {
      assert(JSON.stringify(simples.get(m.id)) === JSON.stringify([m.a, m.b]), `jogo ${m.id}: migração ${simples.get(m.id)} ≠ data.js ${m.a},${m.b}`);
      continue;
    }
    const p = (x) => { const r = /^(Winner|Loser) Match (\d+)$/.exec(x); return [r[2], r[1].toLowerCase()]; };
    assert(JSON.stringify(estrut.get(m.id)) === JSON.stringify([...p(m.a), ...p(m.b)]), `jogo ${m.id}: estrutura ${estrut.get(m.id)} ≠ data.js ${m.a} / ${m.b}`);
  }
  assert(DATA.groupMatches.length === 48 && DATA.knockoutMatches.length === 16, "data.js mudou de tamanho");
  assert(/'copafem2027:' \|\| r\.id/.test(s) && !/provider_match_ref\s*=\s*r\.id\b/.test(s), "provider_match_ref sem o prefixo do pool");
  assert(/kickoff_at/.test(mig) && !/insert into bolao\.matches \([^)]*kickoff_at/.test(s), "a migração grava horário (a FIFA não publicou)");
  assert(/COPAFEM2027_JOGO_DIVERGENTE/.test(s), "jogo existente com outra forma não aborta");
});

test("W3 submit_entry: escritores, allowlist vazia, ramo br2027 intacto, uma recusa por regra, mínimo canônico", () => {
  assert(allowedPools().length === 0, `allowlist não vazia: ${allowedPools()}`);
  assert(JSON.stringify(writerPools()) === '["br2027","copafem2027"]', `escritores: ${writerPools()}`);
  const def = latestFunctionBody("public.submit_entry");
  assert(def && def.file === MIG.split("/").pop(), `definição vigente em ${def && def.file}`);
  const b = semComentario(def.body);
  const antigo = semComentario(latestFunctionBodyIn("supabase/migrations/20261203120300_submit_entry_normalized_writer_2027.sql"));
  // Cada recusa do br2027 continua com a MESMA frase (o app br2027 e o smoke dependem delas).
  const frasesAntigas = [...antigo.matchAll(/raise exception '([^']+)'/g)].map((m) => m[1]);
  assert(frasesAntigas.length >= 14, `parser cego: ${frasesAntigas.length} frases`);
  for (const f of frasesAntigas) assert(b.includes(`raise exception '${f}'`), `frase do br2027 sumiu: ${f}`);
  // O bloco de palpites do br2027 é o mesmo texto (normalizado o espaço).
  const brAntigo = norm(bloco(antigo, "if (select count(*) from jsonb_object_keys(p_picks)) <> 3", "clube repetido entre os palpites';"));
  assert(norm(b).includes(brAntigo), "validação de palpites do br2027 mudou");
  assert(norm(b).includes(norm(bloco(antigo, "insert into bolao.classification_predictions", "with ordinality as e(v, ord);"))), "escrita do br2027 mudou");
  for (const regra of [
    "picks precisa ter exatamente groupScores, groupTiebreaks e picks",
    "groupScores precisa ter exatamente os 48 jogos de grupos",
    "placar invalido no jogo % (goalsA e goalsB inteiros de 0 a 20)",
    "groupTiebreaks: grupo % inexistente",
    "groupTiebreaks[%] precisa ser lista de 2 a 4 posicoes",
    "groupTiebreaks[%]: posicao fora do grupo",
    "groupTiebreaks[%]: posicao repetida",
    "picks precisa ter exatamente os 16 jogos do mata-mata",
    "advanceSide ausente ou invalido no jogo %",
    "advanceSide incoerente com o placar no jogo %",
    "groupTiebreaks[%]: empate que decide 1o/2o sem escolha (%)",
    "groupTiebreaks[%]: posicao fora de empate escolhido (%)",
  ]) assert(b.includes(`'submit_entry: ${regra}`), `recusa ausente: ${regra}`);
  // Prazo: o MESMO relógio e a MESMA comparação do br2027 (NULL = fechado).
  assert(/v_now\s+timestamptz := date_trunc\('second', now\(\)\)/.test(b) && /if v_cutoff is null or v_now >= v_cutoff then/.test(b), "prazo mudou");
  // Chaves dos jogos validadas contra bolao.matches DA EDIÇÃO, não contra uma lista no código.
  assert((b.match(/ph\.competition_edition_id = v_edition and ph\.slug = 'grupos'/g) || []).length >= 2, "groupScores não é validado contra os jogos da edição");
  assert((b.match(/ph\.competition_edition_id = v_edition and ph\.slug = 'mata-mata'/g) || []).length >= 2, "picks não é validado contra os jogos da edição");
  // Mínimo canônico: placares/lado em predictions, escolhas em classification_predictions; NADA de time/semente.
  const ramo = b.slice(b.indexOf("perform set_config('bolao.pick_write_path', 'rpc:submit_entry', true)"));
  assert(ramo.length > 100, "ramo de escrita do copafem2027 sem caminho declarado para a trilha");
  assert(/insert into bolao\.predictions \(pool_entry_id, match_id, predicted_goals_home, predicted_goals_away, predicted_qualified_side\)/.test(ramo), "predictions com colunas inesperadas");
  assert(/'tiebreak:' \|\| t\.key/.test(ramo), "escolhas de empate fora de classification_predictions/tiebreak:");
  assert(!/display_home|display_away|home_team|away_team|seeds|teamA|teamB/.test(ramo.slice(0, ramo.indexOf("bolao_entry_private"))), "o escritor grava time/semente");
  assert(/ph\.competition_edition_id = v_edition;/.test(ramo), "palpite pode apontar para jogo de outra edição");
});

test("W4 projeção: copafem2027 emite groupScores/groupTiebreaks/picks só do modelo normalizado", () => {
  const proj = latestFunctionBody("bolao.pool2027_public_document");
  assert(proj && proj.file === MIG.split("/").pop(), `projeção vigente em ${proj && proj.file}`);
  const p = semComentario(proj.body);
  for (const k of ["'groupScores'", "'groupTiebreaks'", "when p_pool_slug = 'copafem2027' then"]) assert(p.includes(k), `projeção sem ${k}`);
  assert(!/\bparticipants\b|bolao_entry_private|bolao_state\b|email|payer|payment_method/i.test(p), "projeção lê fonte com PII");
  assert(p.includes("and p_pool_slug in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')"), "lista fechada da projeção mudou");
  const antiga = semComentario(latestFunctionBodyIn("supabase/migrations/20261203120200_pools_2027_public_projection.sql", "bolao.pool2027_public_document"));
  assert(norm(p).includes(norm(bloco(antiga, "case when p_pool_slug = 'br2027' then", "group by cp.zone) z)"))), "ramo br2027 da projeção mudou");
});

test("W5 a ativação documentada tem a forma esperada (é o texto que os testes locais executam)", () => {
  const md = ler("docs/bolao/2027_DB_MIGRATIONS.md");
  const sec = md.split(/^## /m).find((s) => /^Ativação do COPAFEM2027/.test(s));
  assert(sec, 'docs/bolao/2027_DB_MIGRATIONS.md sem "## Ativação do COPAFEM2027"');
  const sql = (/```sql\n([\s\S]*?)```/.exec(sec) || [])[1] || "";
  assert(/array\['copafem2027'\]::text\[\]/.test(sql), "ativação sem allowlist copafem2027");
  assert(/set entry_cutoff_at = '<PRAZO_UTC>'::timestamptz\s+where slug = 'copafem2027' and entry_cutoff_at is null/.test(sql), "ativação sem prazo do pool");
  assert(/set cutoff_at = pl\.entry_cutoff_at[\s\S]*ph\.slug in \('grupos', 'mata-mata'\)/.test(sql), "ativação sem o MESMO prazo nas duas fases");
  assert(/set status = 'open' where slug = 'copafem2027' and status = 'frozen'/.test(sql), "ativação sem status open");
  assert(/^begin;[\s\S]*commit;\s*$/m.test(sql.replace(/^--[^\n]*\n/gm, "")), "ativação fora de uma transação");
});

const app = ler("bolao/copafem2027/js/app.js");
function fnSrc(name) {
  const i = app.search(new RegExp(`\\n\\s*(?:async\\s+)?function\\s+${name}\\s*\\(`));
  assert(i >= 0, `${name}() não encontrada no app`);
  let d = 0, j = app.indexOf("{", app.indexOf(")", i));
  for (let k = j; k < app.length; k++) { if (app[k] === "{") d++; else if (app[k] === "}" && --d === 0) return app.slice(i, k + 1); }
  throw new Error(`${name}() desbalanceada`);
}

test("W6 app: payload na forma do servidor, mata-mata sem times, toda recusa com mensagem específica nos 3 idiomas", () => {
  const sub = fnSrc("submitRemote");
  assert(/p_picks: \{ groupScores: gs, groupTiebreaks: tb, picks: knockoutPayload\(picks\) \}/.test(sub), "payload fora da forma {groupScores, groupTiebreaks, picks}");
  assert(/p_pool_id: DB\.stateId/.test(sub) && /p_client_ref: clientRef/.test(sub), "pool/idempotência ausentes do payload");
  const kp = fnSrc("knockoutPayload");
  assert(/out\[id\] = \{ goalsA: Core\.parseScore\(p\.goalsA\), goalsB: Core\.parseScore\(p\.goalsB\), advanceSide: Core\.outcomeSide\(p\) \};/.test(kp), "payload do mata-mata não é só placar + lado");
  // Avalia serverErrorText de verdade com cada recusa que o ramo copafem2027 pode levantar.
  const fn = vm.runInNewContext(`(${fnSrc("serverErrorText").trim()})`, { t: (k) => k, teamLabel: (x) => x });
  const def = semComentario(latestFunctionBody("public.submit_entry").body);
  const msgs = [...def.matchAll(/raise exception '(submit_entry: [^']+)'/g)].map((m) => m[1].replace(/%/g, "49").replace("jogo 49 (goalsA e goalsB", "jogo A-1 (goalsA e goalsB").replace("groupTiebreaks[49]", "groupTiebreaks[B]").replace("grupo 49", "grupo Z"));
  assert(msgs.length >= 25, `parser cego: ${msgs.length} recusas`);
  const genericas = msgs.filter((m) => !/clientRef|clube|g4|taxa vigente/.test(m) && fn(m) === "srvGeneric");
  assert(genericas.length === 0, `recusa sem mensagem específica: ${genericas.join(" | ")}`);
  assert(fn("PICK_CUTOFF_CLOSED: copafem2027/grupos fechou em …") === "cutoffClosed", "prazo da trilha sem mensagem de prazo");
  assert(fn("submit_entry: groupTiebreaks[C]: empate que decide 1o/2o sem escolha (C1/C3)") === "srvTieRequired", "empate decisivo sem escolha sem mensagem própria");
  assert(fn("submit_entry: groupTiebreaks[C]: posicao fora de empate escolhido (C2)") === "srvTieExtra", "posição fora de empate sem mensagem própria");
  const i18n = { window: {} };
  vm.runInNewContext(ler("bolao/copafem2027/js/i18n.js"), i18n);
  const I = i18n.window.BOLAO_I18N;
  const usados = [...new Set([...app.matchAll(/\bt\("([a-zA-Z]+)"/g)].map((m) => m[1]))];
  for (const lang of ["pt-BR", "es", "en-US"]) {
    for (const k of usados) assert(typeof I[lang][k] === "string" && I[lang][k].length > 0, `${lang} sem a chave ${k}`);
  }
});

test("W8 servidor recalcula a classificação (FIFA 2027 art. 13.1) e exige escolha para empate decisivo", () => {
  const b = semComentario(latestFunctionBody("public.submit_entry").body);
  assert(/v_st := bolao\.copafem2027_group_standings\(v_slots, v_fx, v_gs, v_listed\);/.test(b), "submit_entry não recalcula a classificação");
  assert(/t->>'resolvedBy' is null and \(t->>'from'\)::int <= 2/.test(b), "empate decisivo (1º/2º) sem escolha não é recusado");
  assert(/where t->>'resolvedBy' = 'choice'/.test(b) && /not \(x = any \(coalesce\(v_chosen/.test(b), "posição fora de empate escolhido não é recusada");
  const sqlTxt = semComentario(mig);
  for (const f of ["copafem2027_tally", "copafem2027_h2h", "copafem2027_group_standings"]) {
    assert(new RegExp(`create or replace function bolao\\.${f}\\(`).test(sqlTxt), `função ${f} ausente`);
    assert(new RegExp(`revoke all on function bolao\\.${f}\\([^)]*\\) from public;`).test(sqlTxt), `função ${f} sem revoke`);
    assert(!new RegExp(`grant [a-z ,]+ on function bolao\\.${f}`, "i").test(sqlTxt), `função ${f} concedida a alguém`);
    assert(new RegExp(`drop function if exists bolao\\.${f}\\(`).test(ler(RB)), `rollback não remove ${f}`);
  }
  // Pontos 3/1 = config.js bracket.points; critério = o do app (o mesmo que o audit_scoring exige).
  const cfg = { window: {} };
  vm.runInNewContext(ler("bolao/copafem2027/js/config.js"), cfg);
  const B = cfg.window.BOLAO_CONFIG.bracket;
  assert(B.standingsCriteria === "fifaWwc2027" && B.points.win === 3 && B.points.draw === 1 && B.qualifyPerGroup === 2,
    `o servidor implementa fifaWwc2027 com 3/1 e 2 classificados; o app está em ${B.standingsCriteria} ${JSON.stringify(B.points)} ${B.qualifyPerGroup}`);
  assert(/when l\.pro > l\.contra then 3 when l\.pro = l\.contra then 1/.test(sqlTxt), "pontos do servidor ≠ 3/1");
});

test("W7 app: prazo comparado como o servidor (segundo inteiro; no instante exato e sem prazo = fechado)", () => {
  const openAt = vm.runInNewContext(`(${fnSrc("openAt").trim()})`, {});
  const server = (now, cut) => Number.isFinite(cut) && Math.floor(now / 1000) * 1000 < cut; // date_trunc('second', now()) < cutoff
  const c = Date.parse("2027-06-24T14:00:00Z");
  const casos = [[c - 1001, c], [c - 1, c], [c, c], [c + 1, c], [c + 999, c], [c + 1500, c + 500], [c + 400, c + 500], [c - 600, c + 500], [c, NaN]];
  for (const [n, cut] of casos) assert(openAt(n, cut) === server(n, cut), `openAt(${n - c}ms, ${cut - c}) ≠ servidor`);
  assert(openAt(c - 1, c) === true && openAt(c, c) === false && openAt(c, NaN) === false, "semântica de borda errada");
  assert(/return openAt\(Date\.now\(\), cutoffMs\(\)\) \? "open" : "closed";/.test(fnSrc("phase")), "phase() não usa openAt");
  assert(/if \(dbOn\(\) && _remoteLoaded\) \{ const c = state\(\)\.cutoffAt; return c \? ms\(c\) : NaN; \}/.test(fnSrc("cutoffMs")), "prazo do servidor (NULL = fechado) não é o usado com o banco ligado");
});

function latestFunctionBodyIn(file, nome = "public.submit_entry") {
  const s = ler(file);
  const ini = nome === "public.submit_entry" ? "CREATE OR REPLACE FUNCTION public.submit_entry(" : `create or replace function ${nome}(`;
  const fim = nome === "public.submit_entry" ? "end $function$;" : "$pool2027_public$;";
  return bloco(s, ini, fim);
}

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
