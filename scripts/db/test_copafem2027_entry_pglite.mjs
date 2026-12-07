#!/usr/bin/env node
/**
 * ESCRITOR DO COPAFEM2027 — EXECUTADO num PostgreSQL de verdade (PGlite, efêmero, em memória).
 *
 * O par estático (`test_copafem2027_entry_writer.mjs`) roda no CI e prova a FORMA. Este prova o
 * COMPORTAMENTO da migração 20261207120000 sobre a cadeia de DDL real do repositório, montada pelo
 * construtor do STAGING (`scripts/staging/lib/db.mjs`: ordem canônica de
 * `scripts/db/ddl_execution_order.mjs`, baselines adotados comando a comando — o banco fica tão
 * fechado quanto a produção; nenhuma falha de DDL é engolida: a única tolerada é a listada abaixo).
 *
 *   C1  allowlist VAZIA: copafem2027 recusado antes de qualquer escrita;
 *   C2  a ativação de docs/bolao/2027_DB_MIGRATIONS.md (texto EXATO, prazo sintético) só neste banco;
 *   C3  inscrição completa como anon: pool_entries, 64 predictions, escolhas de empate, PII só em
 *       bolao_entry_private, projeção = o que foi enviado;
 *   C4  uma recusa por regra de validação (e nenhuma linha gravada em cada uma);
 *   C5  idempotência por clientRef (e o mesmo clientRef em outro pool cria outra entrada);
 *   C6  trilha de palpites: uma linha por palpite, ator anon, caminho rpc:submit_entry, cadeia;
 *   C7  projeção pública sem PII (como anon);
 *   C8  G1: palpite de entrada copafem2027 apontando para jogo de outra edição é recusado;
 *   C9  isolamento: br2026/cdb2026/main e cdb2027/lib2027 intactos; br2027 só muda com a entrada dele;
 *   C10 paridade: as entradas da fixture oficial (scoring_fixtures.json) gravadas e LIDAS DO BANCO
 *       pontuam igual no motor JS e no audit_scoring.py, e igual ao esperado da fixture;
 *   C11 reaplicar a migração com entradas não muda nada; o rollback RECUSA com entrada;
 *   C12 prazo: no instante exato recusado, um segundo antes aceito; fase do mata-mata fechada →
 *       PICK_CUTOFF_CLOSED; prazo do pool vencido → recusado;
 *   C13 num banco novo sem entrada: rollback devolve o estado anterior e a migração reaplica.
 *
 * Nenhuma rede, nenhuma credencial, nenhum contato com produção. Dados sintéticos (example.com).
 *
 *   PGLITE_DIR=~/.cache/fl-staging/node_modules node scripts/db/test_copafem2027_entry_pglite.mjs
 *
 * Sem PGLITE_DIR, sai com SKIP (código 0) dizendo por quê — nunca finge ter rodado.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import vm from "node:vm";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PGLITE_DIR = process.env.PGLITE_DIR;
if (!PGLITE_DIR || !existsSync(join(PGLITE_DIR, "@electric-sql/pglite"))) {
  console.log("SKIP: PGLITE_DIR não aponta para um node_modules com @electric-sql/pglite (ver cabeçalho).");
  process.exit(0);
}
const { constroi } = await import(pathToFileURL(join(RAIZ, "scripts/staging/lib/db.mjs")).href);

const MIG = "supabase/migrations/20261207120000_copafem2027_entry_writer.sql";
const RB = "supabase/rollbacks/20261207120000_copafem2027_entry_writer.rollback.sql";
// Única falha de DDL esperada (README do staging, diferença 4): corrige UM endereço real e aborta
// num banco vazio. Qualquer outra falha reprova este teste.
const FALHA_ESPERADA = "20260813230000_operator_approved_email_canonicalization.sql";
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");

let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { console.log(`  ✓ ${m}`); pass++; } else { console.log(`  ✗ ${m}${extra ? `\n      ${extra}` : ""}`); fail++; } };

// ── app: o MESMO data.js/config.js e os MESMOS motores do navegador ──────────────────────────
const require = createRequire(import.meta.url);
const Core = require(join(RAIZ, "bolao/shared/bracket/bracket_core.js"));
const Fx = require(join(RAIZ, "bolao/shared/bracket/fixture_core.js"));
const carrega = (f, g) => { const c = { window: {} }; vm.runInNewContext(ler(f), c); return c.window[g]; };
const DATA = carrega("bolao/copafem2027/js/data.js", "BOLAO_DATA");
const CONFIG = carrega("bolao/copafem2027/js/config.js", "BOLAO_CONFIG");
const FXJ = JSON.parse(ler("bolao/copafem2027/scripts/scoring_fixtures.json"));
const DEF = Core.defineBracket({ rounds: DATA.knockoutRounds, matches: DATA.knockoutMatches, final: DATA.finalMatch, thirdPlace: DATA.thirdPlaceMatch });
const GROUP_IDS = DATA.groupMatches.map((m) => m.id);
const GROUPS = Object.keys(DATA.groups);
const SLOTS = Object.fromEntries(GROUPS.map((g) => [g, DATA.groups[g].map((_, i) => g + (i + 1))]));

// ── banco ─────────────────────────────────────────────────────────────────────────────────────
async function banco() {
  const { db, relatorio } = await constroi({});
  const inesperadas = relatorio.falhas.filter((f) => !f.file.endsWith(FALHA_ESPERADA));
  if (inesperadas.length) throw new Error("DDL que não aplicou: " + JSON.stringify(inesperadas));
  return { db, relatorio };
}
async function comoPapel(db, papel, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${papel}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: papel })]);
    return fn(tx);
  });
}
async function submit(db, pool, nome, email, picks, ref = null, extra = {}) {
  try {
    const r = await comoPapel(db, "anon", async (tx) => (await tx.query(
      "select public.submit_entry($1,$2,$3,$4::jsonb,$5,$6,$7) as r",
      [pool, nome, email, JSON.stringify(picks), extra.payer ?? "Pagador QA", extra.method ?? "Zelle", ref])).rows[0].r);
    return { r };
  } catch (e) { return { erro: e.message, code: e.code }; }
}
const um = async (db, sql, p = []) => (await db.query(sql, p)).rows[0];
const conta = async (db) => um(db, `select (select count(*)::int from bolao.pool_entries) e, (select count(*)::int from bolao.predictions) p,
  (select count(*)::int from bolao.classification_predictions) c, (select count(*)::int from public.bolao_entry_private) v,
  (select count(*)::int from bolao.participants) pa, (select count(*)::int from bolao.pick_history where op <> 'CUTOFF') h`);
async function projecao(db, id) {
  return comoPapel(db, "anon", async (tx) => (await tx.query("select state from public.bolao_state_normalized_public where id = $1", [id])).rows[0]?.state);
}
function sqlAtivacao(prazoIso) {
  const md = ler("docs/bolao/2027_DB_MIGRATIONS.md");
  const sec = md.split(/^## /m).find((s) => /^Ativação do COPAFEM2027/.test(s));
  const sql = /```sql\n([\s\S]*?)```/.exec(sec)[1];
  if (!sql.includes("<PRAZO_UTC>")) throw new Error("ativação sem o marcador <PRAZO_UTC>");
  return sql.replace("<PRAZO_UTC>", prazoIso);
}

// ── uma entrada válida, montada pelo MESMO motor do app ─────────────────────────────────────
function lcg(seed) { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; }
function entradaValida(seed) {
  const rnd = lcg(seed);
  const gs = {};
  for (const id of GROUP_IDS) gs[id] = { goalsA: Math.floor(rnd() * 4), goalsB: Math.floor(rnd() * 4) };
  // Grupo A todo empatado (1x1): empate de quatro que o placar não desempata — exige escolha.
  for (const id of GROUP_IDS.filter((x) => x.startsWith("A-"))) gs[id] = { goalsA: 1, goalsB: 1 };
  // Empates que o placar não resolve: a ordem do sorteio (o "escolher" do participante).
  let pr = Fx.groupSeeds(SLOTS, DATA.groupMatches, gs, { qualify: 2, points: CONFIG.bracket.points, manualOrder: {} });
  const tb = {};
  for (const g of GROUPS) {
    const ties = pr.standings[g].ties.filter((x) => x.from <= 2);
    if (ties.length) tb[g] = ties.flatMap((x) => x.teams.slice().sort());
  }
  pr = Fx.groupSeeds(SLOTS, DATA.groupMatches, gs, { qualify: 2, points: CONFIG.bracket.points, manualOrder: tb });
  let picks = {};
  for (const id of DEF.order) {
    const a = Math.floor(rnd() * 3), b = Math.floor(rnd() * 3);
    const patch = { goalsA: a, goalsB: b };
    if (a === b) patch.advanceSide = rnd() < 0.5 ? "A" : "B";
    picks = Core.applyPick(DEF, pr.seeds, picks, id, patch).picks;
  }
  const ko = {};
  for (const id of DEF.order) ko[id] = { goalsA: picks[id].goalsA, goalsB: picks[id].goalsB, advanceSide: Core.outcomeSide(picks[id]) };
  return { groupScores: gs, groupTiebreaks: tb, picks: ko };
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const sem = (o, k) => { const c = clone(o); delete c[k]; return c; };

// ── pontuação: motor JS (composição do app) e audit_scoring.py ───────────────────────────────
const RULES = { scoring: CONFIG.scoring, bonus: CONFIG.bonus, advanceRule: CONFIG.rules.advanceRule, pickMode: CONFIG.rules.pickMode };
const GROUP_RULES = { scoring: CONFIG.groupScoring, combine: CONFIG.rules.groupCombine };
const TB_FIELDS = { exactScores: "exact", r16Qualifiers: "r16Hits", champion: "championHit", runnerUp: "runnerUpHit" };
const nomes = (seeds) => Object.fromEntries(Object.entries(seeds).map(([k, v]) => [k, FXJ.draw[v[0]][+v[1] - 1]]));
function pontuaJs(entradas) {
  const score = (e) => {
    const seeds = Fx.groupSeeds(SLOTS, DATA.groupMatches, e.groupScores, { qualify: 2, points: CONFIG.bracket.points, manualOrder: e.groupTiebreaks || {} }).seeds;
    const fx = Fx.scoreFixtures(GROUP_IDS, e.groupScores, FXJ.groupResults, GROUP_RULES);
    const mine = nomes(seeds);
    const bk = Core.scoreEntry(DEF, { picks: e.picks, seeds: mine }, FXJ.results, RULES, { officialSeeds: FXJ.officialSeeds });
    const sc = Fx.combine(fx, bk);
    const real = new Set(Object.values(FXJ.officialSeeds));
    sc.r16Hits = new Set(Object.values(mine).filter((t) => real.has(t))).size;
    sc.championHit = bk.bonus.champion > 0 ? 1 : 0;
    sc.runnerUpHit = bk.bonus.runnerUp > 0 ? 1 : 0;
    return sc;
  };
  return Fx.rankTotals(entradas.map((e) => ({ entry: e, score: score(e) })), { tiebreak: CONFIG.rules.tiebreak.map((k) => TB_FIELDS[k]) })
    .map((it) => ({ id: it.entry.fid, rank: it.rank, total: it.score.total, groupTotal: it.score.fixtureTotal,
      knockoutTotal: it.score.bracketTotal, exact: it.score.exact, r16Hits: it.score.r16Hits,
      championHit: it.score.championHit, runnerUpHit: it.score.runnerUpHit }));
}
const PY = `
import json, sys
sys.path.insert(0, ${JSON.stringify(join(RAIZ, "bolao/copafem2027/scripts"))})
import audit_scoring as a
fx = json.loads(open(${JSON.stringify(join(RAIZ, "bolao/copafem2027/scripts/scoring_fixtures.json"))}).read())
c = a.load_app_constants(); gm = a.load_group_matches()
out = []
for e in json.load(sys.stdin):
    slots = a.predicted_seeds(gm, e["groupScores"], e["groupTiebreaks"])
    e["seeds"] = {k: fx["draw"][v[0]][int(v[1]) - 1] for k, v in slots.items()}
    out.append(e)
r = a.rank(a.EXPECTED_TOPOLOGY, out, fx["results"], fx["officialSeeds"], c, fx["groupResults"])
print(json.dumps([{"id": it["entry"]["fid"], "rank": it["rank"], "total": it["score"]["total"], "groupTotal": it["score"]["groupTotal"],
  "knockoutTotal": it["score"]["knockoutTotal"], "exact": it["score"]["exact"], "r16Hits": it["score"]["r16Hits"],
  "championHit": it["score"]["championHit"], "runnerUpHit": it["score"]["runnerUpHit"]} for it in r]))
`;
const pontuaPy = (entradas) => JSON.parse(execFileSync("python3", ["-I", "-c", PY], { input: JSON.stringify(entradas), encoding: "utf8" }));

// ═══════════════════════════════════════════════════════════════════════════════════════════
console.log("\ncopafem2027 — escritor normalizado, executado (PGlite)\n");
const { db, relatorio } = await banco();
ok(true, `DDL real: ${relatorio.arquivos.length} arquivos; falha tolerada só ${FALHA_ESPERADA} (banco vazio)`);

const md5 = async (id) => (await um(db, "select md5(state::text) h from public.bolao_state_normalized_public where id = $1", [id])).h;
const legado = async (id) => (await um(db, "select md5(state::text) h from public.bolao_state where id = $1", [id])).h;
const outros = {};
for (const id of ["br2026", "cdb2026", "main", "br2027", "cdb2027", "lib2027"]) outros[id] = [await md5(id), await legado(id)];

// C1
const valida = entradaValida(7);
const c1 = await submit(db, "copafem2027", "QA Fem 01", "qa.fem01@example.com", valida, "ref-c1");
const n0 = await conta(db);
ok(c1.erro === "submit_entry: competicao invalida" && n0.e === 0 && n0.p === 0, `C1 allowlist vazia → ${c1.erro}; linhas: ${JSON.stringify(n0)}`);

// C2
const prazo = new Date(Math.ceil((Date.now() + 2 * 86400e3) / 1000) * 1000).toISOString();
await db.exec(sqlAtivacao(prazo));
const at = await um(db, `select bolao.submit_entry_allowed_pools() allow, pl.status::text st, pl.entry_cutoff_at = $1::timestamptz pool_ok,
  (select count(*)::int from bolao.competition_edition_phases ph where ph.competition_edition_id = pl.competition_edition_id and ph.cutoff_at = pl.entry_cutoff_at) fases
  from bolao.pools pl where pl.slug = 'copafem2027'`, [prazo]);
ok(JSON.stringify(at.allow) === '["copafem2027"]' && at.st === "open" && at.pool_ok && at.fases === 2,
  `C2 ativação documentada aplicada SÓ aqui: allowlist ${JSON.stringify(at.allow)}, ${at.st}, prazo ${prazo} no pool e nas 2 fases`);

// C3
const c3 = await submit(db, "copafem2027", "QA Fem 01", "qa.fem01@example.com", valida, "ref-c3", { payer: "Pagadora QA 01", method: "CashApp" });
const id1 = c3.r?.entryId;
ok(c3.r?.created === true && /^[0-9a-f-]{36}$/.test(id1 || ""), `C3 inscrição completa como anon: ${JSON.stringify(c3.r || c3.erro)}`);
const linhas = await um(db, `select
  (select count(*)::int from bolao.predictions p where p.pool_entry_id = $1) preds,
  (select count(*)::int from bolao.predictions p join bolao.matches m using (match_id) join bolao.competition_edition_phases ph using (competition_edition_phase_id)
    where p.pool_entry_id = $1 and ph.slug = 'grupos' and p.predicted_qualified_side is null) grupos,
  (select count(*)::int from bolao.predictions p join bolao.matches m using (match_id) join bolao.competition_edition_phases ph using (competition_edition_phase_id)
    where p.pool_entry_id = $1 and ph.slug = 'mata-mata' and p.predicted_qualified_side in ('A','B')) mata,
  (select count(*)::int from bolao.predictions p where p.pool_entry_id = $1 and (p.display_home is not null or p.display_away is not null)) com_time,
  (select count(*)::int from bolao.classification_predictions cp where cp.pool_entry_id = $1 and cp.zone like 'tiebreak:%') tb,
  (select string_agg(participant_email || '|' || payer_name || '|' || payment_method, ',') from public.bolao_entry_private where entry_ref = $1::text and pool_id = 'copafem2027') priv,
  (select legacy_entry_id = pool_entry_id from bolao.pool_entries where pool_entry_id = $1) mesmo_id`, [id1]);
const nTb = Object.values(valida.groupTiebreaks).reduce((n, l) => n + l.length, 0);
ok(linhas.preds === 64 && linhas.grupos === 48 && linhas.mata === 16 && linhas.com_time === 0 && linhas.tb === nTb && linhas.mesmo_id,
  `C3 normalizado: 48 placares de grupo + 16 do mata-mata com lado, ${linhas.tb} escolhas de empate, nenhum time gravado`, JSON.stringify(linhas));
ok(linhas.priv === "qa.fem01@example.com|Pagadora QA 01|cashapp", `C3 PII só em bolao_entry_private: ${linhas.priv}`);
const pub1 = await projecao(db, "copafem2027");
const e1 = pub1.entries.find((e) => e.id === id1);
ok(e1 && JSON.stringify(e1.groupScores) === JSON.stringify(Object.fromEntries(Object.entries(valida.groupScores).sort()))
  && JSON.stringify(Object.keys(e1.picks).sort()) === JSON.stringify(Object.keys(valida.picks).sort())
  && Object.keys(valida.picks).every((k) => JSON.stringify(e1.picks[k]) === JSON.stringify(valida.picks[k]))
  && JSON.stringify(e1.groupTiebreaks) === JSON.stringify(Object.fromEntries(Object.entries(valida.groupTiebreaks).sort())),
  "C3 projeção pública devolve exatamente groupScores/groupTiebreaks/picks enviados");
const leg = (await um(db, "select state from public.bolao_state where id = 'copafem2027'")).state;
ok(leg.entries.length === 1 && leg.entries[0].id === id1 && !JSON.stringify(leg).includes("@"), "C3 espelho legado (bolao_state) = projeção, sem e-mail");

// C4 — uma recusa por regra; nenhuma linha nova em cada uma
const antes = await conta(db);
const gs = valida.groupScores, ko = valida.picks;
const casos = [
  ["chaves de topo exatas", sem(valida, "groupTiebreaks"), /picks precisa ter exatamente groupScores, groupTiebreaks e picks$/],
  ["chave de topo extra (seeds do cliente)", { ...valida, seeds: { "1A": "A1" } }, /picks precisa ter exatamente groupScores, groupTiebreaks e picks$/],
  ["objetos", { ...valida, groupScores: [] }, /precisam ser objetos$/],
  ["47 placares de grupo", { ...valida, groupScores: sem(gs, "H-6") }, /exatamente os 48 jogos de grupos/],
  ["jogo de grupo inexistente", { ...valida, groupScores: { ...sem(gs, "H-6"), "I-1": { goalsA: 1, goalsB: 0 } } }, /exatamente os 48 jogos de grupos/],
  ["jogo de mata-mata em groupScores", { ...valida, groupScores: { ...sem(gs, "H-6"), "49": { goalsA: 1, goalsB: 0 } } }, /exatamente os 48 jogos de grupos/],
  ["placar 21", { ...valida, groupScores: { ...gs, "B-3": { goalsA: 21, goalsB: 0 } } }, /placar invalido no jogo B-3 \(goalsA e goalsB/],
  ["placar negativo", { ...valida, groupScores: { ...gs, "C-2": { goalsA: 1, goalsB: -1 } } }, /placar invalido no jogo C-2 /],
  ["placar fracionário", { ...valida, groupScores: { ...gs, "D-4": { goalsA: 1.5, goalsB: 0 } } }, /placar invalido no jogo D-4 /],
  ["placar como texto", { ...valida, groupScores: { ...gs, "E-1": { goalsA: "2", goalsB: 0 } } }, /placar invalido no jogo E-1 /],
  ["placar faltando um lado", { ...valida, groupScores: { ...gs, "F-5": { goalsA: 2 } } }, /placar invalido no jogo F-5 /],
  ["campo extra no placar de grupo", { ...valida, groupScores: { ...gs, "G-6": { goalsA: 2, goalsB: 0, teamA: "G2" } } }, /placar invalido no jogo G-6 /],
  ["desempate de grupo inexistente", { ...valida, groupTiebreaks: { Z: ["Z1", "Z2"] } }, /groupTiebreaks: grupo Z inexistente$/],
  ["desempate com 1 posição", { ...valida, groupTiebreaks: { A: ["A1"] } }, /groupTiebreaks\[A\] precisa ser lista de 2 a 4 posicoes$/],
  ["desempate com 5 posições", { ...valida, groupTiebreaks: { A: ["A1", "A2", "A3", "A4", "A1"] } }, /groupTiebreaks\[A\] precisa ser lista de 2 a 4 posicoes$/],
  ["desempate que não é lista", { ...valida, groupTiebreaks: { A: "A1,A2" } }, /groupTiebreaks\[A\] precisa ser lista de 2 a 4 posicoes$/],
  ["desempate com posição de outro grupo", { ...valida, groupTiebreaks: { A: ["A1", "B2"] } }, /groupTiebreaks\[A\]: posicao fora do grupo$/],
  ["desempate com nome de seleção", { ...valida, groupTiebreaks: { A: ["Brazil", "A2"] } }, /groupTiebreaks\[A\]: posicao fora do grupo$/],
  ["desempate com posição repetida", { ...valida, groupTiebreaks: { A: ["A1", "A1", "A2"] } }, /groupTiebreaks\[A\]: posicao repetida$/],
  ["15 jogos de mata-mata", { ...valida, picks: sem(ko, "64") }, /exatamente os 16 jogos do mata-mata/],
  ["jogo de mata-mata inexistente", { ...valida, picks: { ...sem(ko, "64"), "65": ko["64"] } }, /exatamente os 16 jogos do mata-mata/],
  ["placar 21 no mata-mata", { ...valida, picks: { ...ko, "49": { goalsA: 21, goalsB: 0, advanceSide: "A" } } }, /placar invalido no jogo 49 \(goalsA, goalsB e advanceSide/],
  ["time no palpite de mata-mata", { ...valida, picks: { ...ko, "50": { ...ko["50"], teamA: "A1" } } }, /placar invalido no jogo 50 /],
  ["advanceSide ausente", { ...valida, picks: { ...ko, "51": { goalsA: 1, goalsB: 1, x: 1 } } }, /advanceSide ausente ou invalido no jogo 51$/],
  ["advanceSide inválido", { ...valida, picks: { ...ko, "52": { goalsA: 1, goalsB: 1, advanceSide: "C" } } }, /advanceSide ausente ou invalido no jogo 52$/],
  ["advanceSide nulo com placar decisivo", { ...valida, picks: { ...ko, "53": { goalsA: 2, goalsB: 0, advanceSide: null } } }, /advanceSide ausente ou invalido no jogo 53$/],
  ["advanceSide incoerente (2x1 → B)", { ...valida, picks: { ...ko, "64": { goalsA: 2, goalsB: 1, advanceSide: "B" } } }, /advanceSide incoerente com o placar no jogo 64$/],
  ["advanceSide incoerente (0x3 → A)", { ...valida, picks: { ...ko, "63": { goalsA: 0, goalsB: 3, advanceSide: "A" } } }, /advanceSide incoerente com o placar no jogo 63$/],
];
for (const [nome, p, re] of casos) {
  const r = await submit(db, "copafem2027", "QA Fem recusa", "qa.recusa@example.com", p, null);
  ok(r.erro && re.test(r.erro) && r.code === "P0001", `C4 ${nome} → ${r.erro || JSON.stringify(r.r)}`);
}
const empate = clone(valida);
empate.picks["49"] = { goalsA: 1, goalsB: 1, advanceSide: "B" };
const forma = await submit(db, "copafem2027", "QA Fem 02", "qa.fem02@example.com", empate, null);
ok(forma.r?.created === true, "C4 controle: empate no mata-mata com o lado escolhido (B) é ACEITO");
const r1 = await submit(db, "copafem2027", " ", "qa@example.com", valida);
const r2 = await submit(db, "copafem2027", "QA", "sem-arroba.example.com", valida);
const r3 = await submit(db, "copafem2027", "QA", "qa@example.com", valida, null, { method: "Pix com cartão" });
ok(/entryName ausente/.test(r1.erro) && /e-mail ausente/.test(r2.erro) && /paymentMethod fora/.test(r3.erro), "C4 nome/e-mail/meio: as mesmas recusas do br2027");
const depois = await conta(db);
ok(depois.e === antes.e + 1 && depois.p === antes.p + 64 && depois.v === antes.v + 1,
  `C4 nenhuma recusa gravou nada (só o controle aceito entrou): ${JSON.stringify(antes)} → ${JSON.stringify(depois)}`);

// C5 — idempotência
const i1 = await submit(db, "copafem2027", "QA Fem idem", "qa.idem@example.com", valida, "ref-idem");
const n5 = await conta(db);
const i2 = await submit(db, "copafem2027", "QA Fem idem", "qa.idem@example.com", valida, "ref-idem");
const n6 = await conta(db);
ok(i1.r?.created === true && i2.r?.created === false && i2.r?.entryId === i1.r?.entryId && JSON.stringify(n5) === JSON.stringify(n6),
  `C5 mesmo clientRef: devolve a MESMA entrada (created:false) e não grava nada (${JSON.stringify(i2.r)})`);
await db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable set search_path = pg_catalog
  as $$ select array['br2027','copafem2027']::text[] $$; update bolao.pools set status = 'open' where slug = 'br2027';`);
const outrosBr2027 = await md5("br2027");
const clubes = carrega("bolao/br2027/js/data.js", "BR2027_DATA").teams;
const b1 = await submit(db, "br2027", "QA BR idem", "qa.br@example.com", { g4: clubes.slice(0, 4), sa6: clubes.slice(4, 10), z4: clubes.slice(10, 14) }, "ref-idem");
ok(b1.r?.created === true && b1.r.entryId !== i1.r.entryId, "C5 o mesmo clientRef no br2027 cria OUTRA entrada (contrato por pool)");
const cruz = await submit(db, "br2027", "QA cruzado", "qa.x@example.com", valida, null);
const cruz2 = await submit(db, "copafem2027", "QA cruzado", "qa.x@example.com", { g4: clubes.slice(0, 4), sa6: clubes.slice(4, 10), z4: clubes.slice(10, 14) }, null);
ok(/exatamente g4, sa6 e z4/.test(cruz.erro) && /exatamente groupScores/.test(cruz2.erro), "C5 palpites de um pool não entram no outro (cada ramo valida a sua forma)");

// C6 — trilha
const trilha = await um(db, `select count(*)::int n, count(distinct actor) atores, string_agg(distinct actor, ',') ator, string_agg(distinct write_path, ',') caminho,
  string_agg(distinct phase_key, ',' order by phase_key) fases, bool_and(not after_cutoff) antes, bool_and(op = 'INSERT') ins,
  count(*) filter (where pick_key like 'match:copafem2027:%')::int jogos, count(*) filter (where pick_key like 'tiebreak:%')::int tbs
  from bolao.pick_history where pool_slug = 'copafem2027' and entry_ref = $1::text`, [id1]);
ok(trilha.n === 64 + nTb && trilha.jogos === 64 && trilha.tbs === nTb && trilha.ator === "anon" && trilha.caminho === "rpc:submit_entry"
  && trilha.fases === "entry,grupos,mata-mata" && trilha.antes && trilha.ins,
  `C6 trilha: 1 linha por palpite (64 jogos + ${nTb} escolhas), ator anon, caminho rpc:submit_entry, fases ${trilha.fases}`, JSON.stringify(trilha));
const cadeia = await db.query(`select phase_key, chain_seq, prev_hash, row_hash, lag(row_hash) over (partition by phase_key order by chain_seq) anterior
  from bolao.pick_history where pool_slug = 'copafem2027' order by phase_key, chain_seq`);
ok(cadeia.rows.every((r) => r.chain_seq === 1 ? r.prev_hash === "0".repeat(64) : r.prev_hash === r.anterior), `C6 cadeia SHA-256 contínua por fase (${cadeia.rows.length} linhas)`);
const pubAudit = await comoPapel(db, "anon", async (tx) => (await tx.query("select public.pool_pick_audit('copafem2027') d")).rows[0].d);
ok(pubAudit.history.length === 0 && pubAudit.phases.length === 3, "C6 leitura pública da trilha: nada antes do prazo (3 fases listadas)");

// C7 — projeção sem PII, como anon
const pubTxt = JSON.stringify(await projecao(db, "copafem2027"));
ok(!/@|example\.com|Pagador|cashapp|CashApp|participantEmail|payerName|paymentMethod|clientRef/i.test(pubTxt), "C7 projeção pública (anon) sem e-mail, pagador, meio, clientRef");
const anonPriv = await comoPapel(db, "anon", async (tx) => { try { await tx.query("select count(*) from public.bolao_entry_private"); return "LEU"; } catch (e) { return e.code; } });
ok(anonPriv !== "LEU", `C7 anon não lê bolao_entry_private (${anonPriv})`);

// C8 — G1
await db.exec(`insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal)
  select competition_edition_id, 'qa-fase', 99 from bolao.pools where slug = 'lib2027';
  insert into bolao.matches (competition_edition_phase_id, provider_match_ref, home_team, away_team)
  select ph.competition_edition_phase_id, 'lib2027:qa-1', 'X', 'Y' from bolao.competition_edition_phases ph join bolao.pools pl using (competition_edition_id)
   where pl.slug = 'lib2027' and ph.slug = 'qa-fase'`);
let g1;
try { await db.query(`insert into bolao.predictions (pool_entry_id, match_id, predicted_goals_home, predicted_goals_away)
  select $1::uuid, match_id, 1, 0 from bolao.matches where provider_match_ref = 'lib2027:qa-1'`, [id1]); g1 = "ACEITO"; }
catch (e) { g1 = e.message; }
ok(/POOL_SCOPE_VIOLATION/.test(g1), `C8 G1: palpite do copafem2027 em jogo de outra edição → ${g1.slice(0, 90)}`);
await db.exec(`delete from bolao.matches where provider_match_ref = 'lib2027:qa-1'; delete from bolao.competition_edition_phases where slug = 'qa-fase'`);

// C9 — isolamento
for (const id of ["br2026", "cdb2026", "main", "cdb2027", "lib2027"]) {
  ok(JSON.stringify([await md5(id), await legado(id)]) === JSON.stringify(outros[id]), `C9 ${id}: projeção e linha legada intactas`);
}
ok(outrosBr2027 === outros.br2027[0], "C9 br2027 intacto até receber a própria entrada (C5)");
const fora = await um(db, `select count(*)::int n from bolao.predictions p join bolao.pool_entries pe using (pool_entry_id) join bolao.pools pl using (pool_id)
  join bolao.matches m using (match_id) where pl.slug = 'copafem2027' and m.provider_match_ref not like 'copafem2027:%'`);
ok(fora.n === 0, "C9 nenhum palpite do copafem2027 aponta para jogo sem o prefixo do pool");

// C10 — paridade com a fixture oficial, entradas LIDAS DO BANCO
const expGroups = (spec) => spec === "=groupResults" ? clone(FXJ.groupResults)
  : (([, a, b]) => Object.fromEntries(GROUP_IDS.map((id) => [id, { goalsA: +a, goalsB: +b }])))(/^=all:(\d+):(\d+)$/.exec(spec));
const expTb = (spec) => spec === "=none" ? {} : Object.fromEntries(GROUPS.map((g) => [g, spec === "=draw" ? SLOTS[g].slice() : SLOTS[g].slice().reverse()]));
const expPicks = (spec, ov) => {
  let p;
  if (spec === "=results") p = clone(FXJ.results);
  else { const m = /^=all([AB]):(\d+):(\d+)$/.exec(spec); p = Object.fromEntries(DEF.order.map((id) => [id, { goalsA: +m[2], goalsB: +m[3], advanceSide: m[1] }])); }
  return Object.assign(p, ov || {});
};
const fid = {};
for (const e of FXJ.entries) {
  const r = await submit(db, "copafem2027", e.entryName, `qa.${e.id}@example.com`,
    { groupScores: expGroups(e.groupPicks), groupTiebreaks: expTb(e.groupTiebreaks), picks: expPicks(e.picks, e.override) }, `fx-${e.id}`);
  if (!r.r) ok(false, `C10 fixture ${e.id} recusada: ${r.erro}`);
  else fid[r.r.entryId] = e.id;
}
const lidas = (await projecao(db, "copafem2027")).entries.filter((e) => fid[e.id]).map((e) => ({ ...e, fid: fid[e.id] }));
ok(lidas.length === FXJ.entries.length && lidas.every((e) => !("seeds" in e)), `C10 ${lidas.length} entradas da fixture gravadas e lidas da projeção (sem sementes)`);
const js = pontuaJs(lidas), py = pontuaPy(lidas);
const porId = (l) => JSON.stringify([...l].sort((a, b) => a.id.localeCompare(b.id)));
ok(porId(js) === porId(py), "C10 motor JS == audit_scoring.py sobre as entradas lidas do banco", `JS ${porId(js)}\n      PY ${porId(py)}`);
const esperado = FXJ.entries.map((e) => ({ id: e.id, rank: e.expected.rank, total: e.expected.total, groupTotal: e.expected.groupTotal,
  knockoutTotal: e.expected.knockoutTotal, exact: e.expected.exact, r16Hits: e.expected.r16Hits, championHit: e.expected.championHit, runnerUpHit: e.expected.runnerUpHit }));
ok(porId(py) === porId(esperado), "C10 banco == valores esperados da fixture (total, grupos, mata-mata, exatos, oitavas, campeã, vice, posição)", `PY  ${porId(py)}\n      EXP ${porId(esperado)}`);
ok(JSON.stringify(js.map((x) => x.id)) === JSON.stringify(FXJ.expectedDisplayOrder), `C10 ordem do ranking = expectedDisplayOrder (${js.map((x) => x.id).join(", ")})`);

// C11 — reaplicar não muda nada; rollback recusa com entrada
const antesRe = [await conta(db), await md5("copafem2027")];
let re = "ok";
try { await db.exec("set search_path to public, extensions;" + ler(MIG)); } catch (e) { re = e.message; await db.exec("rollback").catch(() => {}); }
ok(re === "ok" && JSON.stringify([await conta(db), await md5("copafem2027")]) === JSON.stringify(antesRe), `C11 migração reaplicada com entradas: ${re}, nada mudou`);
let rb = "aplicou";
try { await db.exec(ler(RB)); } catch (e) { rb = e.message; await db.exec("rollback").catch(() => {}); }
const aindaEscreve = await um(db, "select count(*)::int n from bolao.matches where provider_match_ref like 'copafem2027:%'");
ok(/ROLLBACK_RECUSADO/.test(rb) && aindaEscreve.n === 64, `C11 rollback com entrada → ${rb.slice(0, 80)}; 64 jogos intactos`);

// C12 — prazo
const borda = async (expr) => db.transaction(async (tx) => {
  await tx.exec(`update bolao.pools set entry_cutoff_at = ${expr} where slug = 'copafem2027'`);
  await tx.exec("set local role anon");
  try { return (await tx.query("select public.submit_entry('copafem2027','QA borda','qa.borda@example.com',$1::jsonb) r", [JSON.stringify(valida)])).rows[0].r; }
  catch (e) { return { erro: e.message }; }
  finally { await tx.rollback(); }
}).catch((e) => ({ erro: e.message }));
const noInstante = await borda("date_trunc('second', now())");
const umSegAntes = await borda("date_trunc('second', now()) + interval '1 second'");
ok(/prazo encerrado/.test(noInstante.erro || "") && umSegAntes.created === true,
  `C12 no instante exato do prazo → recusado (${noInstante.erro}); com o prazo 1 s adiante → aceito (transações desfeitas)`);
await db.exec(`update bolao.competition_edition_phases ph set cutoff_at = clock_timestamp() - interval '1 millisecond'
  from bolao.pools pl where pl.slug = 'copafem2027' and ph.competition_edition_id = pl.competition_edition_id and ph.slug = 'mata-mata'`);
const n12 = await conta(db);
const fase = await submit(db, "copafem2027", "QA fase fechada", "qa.fase@example.com", valida);
ok(/PICK_CUTOFF_CLOSED: copafem2027\/mata-mata/.test(fase.erro || "") && JSON.stringify(await conta(db)) === JSON.stringify(n12),
  `C12 pool aberto mas fase mata-mata fechada → ${String(fase.erro).slice(0, 70)}…; nada gravado`);
await db.exec(`update bolao.pools set entry_cutoff_at = clock_timestamp() - interval '1 second' where slug = 'copafem2027'`);
const vencido = await submit(db, "copafem2027", "QA atrasada", "qa.atraso@example.com", valida);
ok(/^submit_entry: prazo encerrado em /.test(vencido.erro || "") && JSON.stringify(await conta(db)) === JSON.stringify(n12), `C12 prazo do pool vencido → ${vencido.erro}`);
await db.close();

// C13 — banco novo sem entrada: rollback e reaplicação
const b2 = await banco();
let rb2 = "ok";
try { await b2.db.exec(ler(RB)); } catch (e) { rb2 = e.message; }
await b2.db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable set search_path = pg_catalog
  as $$ select array['copafem2027']::text[] $$;`);
const pos = await submit(b2.db, "copafem2027", "QA", "qa@example.com", valida);
const jogos = await um(b2.db, "select count(*)::int n from bolao.matches where provider_match_ref like 'copafem2027:%'");
ok(rb2 === "ok" && pos.erro === "submit_entry: competicao sem escritor normalizado" && jogos.n === 0,
  `C13 rollback sem entrada: submit_entry volta a recusar o copafem2027 (${pos.erro}), 0 jogos`);
await b2.db.exec(`create or replace function bolao.submit_entry_allowed_pools() returns text[] language sql immutable set search_path = pg_catalog
  as $$ select array[]::text[] $$;`);
let re2 = "ok";
try { await b2.db.exec("set search_path to public, extensions;" + ler(MIG)); } catch (e) { re2 = e.message; }
const jogos2 = await um(b2.db, "select count(*)::int n from bolao.matches where provider_match_ref like 'copafem2027:%'");
ok(re2 === "ok" && jogos2.n === 64, `C13 migração reaplicada depois do rollback: ${re2}, ${jogos2.n} jogos`);
await b2.db.close();

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
