#!/usr/bin/env node
/**
 * test_import_official.mjs — gate do importador de dados oficiais da Libertadores - 2027
 * (scripts/import_official.mjs).
 *
 * O bolão começa na FASE DE GRUPOS (decisão do Eduardo, 2026-12-03). Com amostras realistas
 * (contrato lib2027.official.v1: vagas + sorteio dos grupos com 96 jogos e ids ESPN do catálogo +
 * um sorteio da fase 1 da pré-Libertadores; scoreboard ESPN conmebol.libertadores no formato real)
 * e com fontes malformadas, prova que o importador:
 *   - LÊ o sorteio das preliminares e o IGNORA com aviso: nunca grava data/official/fase-*.json nem
 *     cria fase palpitável; um arquivo só com preliminares não muda nada;
 *   - grava data/official/grupos.json e as vagas em data.js, e o JSON gravado é aceito pelo MOTOR
 *     (registerGroupDraw), o mesmo que o admin usa; a 1ª rodada abre e a inscrição fecha no prazo dela;
 *   - dry-run padrão não escreve nada (R11); 2º --apply = "sem mudança";
 *   - ESPN completa horários pelo PAR de ids e ignora (com aviso) evento que não casa (inclusive
 *     jogo da pré-Libertadores);
 *   - prazo só antecipa (R3): nos grupos, horário mais tarde é RECUSADO; na chave, mantido via cutoffAt;
 *   - recusa clube fora do catálogo, clube em duas vagas, fase de entrada inválida, clube sorteado
 *     sem vaga, número errado de clubes vindos da pré-Libertadores, grupo incompleto, jogo
 *     faltando, perna "first" na FINAL de jogo único (R1), "single" em fase de ida e volta,
 *     kickoff sem fuso / fora da semana oficial / fora da temporada, sorteio desconhecido, ESPN
 *     antes de haver sorteio, jogo ESPN iniciado e formato desconhecido (código 3).
 * Cada cenário usa uma CÓPIA temporária do app; o app real não é tocado (R8).
 *
 * Run: node bolao/lib2027/scripts/test_import_official.mjs
 */
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import vm from "node:vm";
import { run } from "./import_official.mjs";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
const FIX = join(AQUI, "fixtures", "intake");
const OFFICIAL = JSON.parse(readFileSync(join(FIX, "official_group_draw.json"), "utf8"));
const ESPN = join(FIX, "espn_libertadores_grupos.json");
const tmps = [];
process.on("exit", () => tmps.forEach(d => rmSync(d, { recursive: true, force: true })));

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const clone = o => JSON.parse(JSON.stringify(o));
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

function appCopy() {
  const d = mkdtempSync(join(tmpdir(), "lib2027-intake-")); tmps.push(d);
  mkdirSync(join(d, "js"));
  for (const f of ["data.js", "config.js", "engine.js"]) copyFileSync(join(APP, "js", f), join(d, "js", f));
  return d;
}
function hashDir(d) {
  const h = createHash("sha256");
  const walk = p => { for (const f of readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const q = join(p, f.name); if (f.isDirectory()) walk(q); else if (!f.name.endsWith(".json") || q.includes("official")) h.update(q.slice(d.length)).update(readFileSync(q)); } };
  walk(d); return h.digest("hex");
}
const load = (d, f, g) => { const c = { window: {} }; vm.runInNewContext(readFileSync(join(d, "js", f), "utf8"), c); return c.window[g]; };
async function imp(root, ...args) { const lines = []; const code = await run([...args, "--app-root", root], l => lines.push(l)); return { code, out: lines.join("\n") }; }
const src = (root, doc) => { const p = join(root, "src.json"); writeFileSync(p, JSON.stringify(doc)); return p; };
const offFile = (root, id = "grupos") => join(root, "data", "official", `${id}.json`);
const offDir = root => join(root, "data", "official");
const prelimFiles = root => ["fase-1", "fase-2", "fase-3", "preliminares"].filter(id => existsSync(offFile(root, id)));
// chave (sorteio das oitavas) montada com clubes dos grupos da amostra; horários nas semanas oficiais
function knockoutDraw(doc, r16Hour = "21:30") {
  const g = doc.draws.grupos.groups, L = "ABCDEFGH".split("");
  const ties = L.map((x, i) => ({ id: `O${i + 1}`, teamA: g[L[(i + 1) % 8]][1], teamB: g[x][0],
    legs: { first: { kickoff: `2027-08-1${i % 2 ? 1 : 0}T${r16Hour}:00-03:00`, home: "A" }, second: { kickoff: `2027-08-1${i % 2 ? 8 : 7}T21:30:00-03:00`, home: "B" } } }));
  const kickoffs = { F: { single: { kickoff: "2027-11-27T17:00:00-03:00" } } };
  ["Q1", "Q2", "Q3", "Q4"].forEach(id => { kickoffs[id] = { first: { kickoff: "2027-09-08T21:30:00-03:00" }, second: { kickoff: "2027-09-15T21:30:00-03:00" } }; });
  ["S1", "S2"].forEach(id => { kickoffs[id] = { first: { kickoff: "2027-10-13T21:30:00-03:00" }, second: { kickoff: "2027-10-20T21:30:00-03:00" } }; });
  return { ties, kickoffs };
}
// troca um clube por outro em todo o sorteio dos grupos (grupos + jogos), mantendo-o coerente
function swapClub(doc, from, to) {
  const d = doc.draws.grupos;
  for (const k of Object.keys(d.groups)) d.groups[k] = d.groups[k].map(c => c === from ? to : c);
  for (const m of d.matches) { if (m.home === from) m.home = to; if (m.away === from) m.away = to; }
}

console.log("lib2027 — importador de dados oficiais (o bolão começa na fase de grupos)");

await test("dry-run padrão: diff sem escrita (R11); preliminares lidas e IGNORADAS", async () => {
  const root = appCopy(); const p = src(root, OFFICIAL); const before = hashDir(root);
  const r = await imp(root, "--source", "official", p);
  assert(r.code === 0 && /DRY-RUN: nada gravado/.test(r.out) && /grupos\.json: NOVO — 8 grupos, 96 jogos, 96 horário/.test(r.out), r.out);
  assert(/fase-1: sorteio da pré-Libertadores lido \(3 confronto\(s\)\) e IGNORADO/.test(r.out), r.out);
  assert(!/fase-1\.json/.test(r.out), "nenhum arquivo de preliminar planejado");
  assert(hashDir(root) === before && !existsSync(offDir(root)), "dry-run gravou");
});

await test("--apply grava grupos.json + vagas (nunca fase-*.json); o motor aceita; rodada 1 abre e fecha a inscrição; 2º apply idempotente", async () => {
  const root = appCopy(); const p = src(root, OFFICIAL);
  let r = await imp(root, "--source", "official", p, "--apply");
  assert(r.code === 0, r.out);
  eq(prelimFiles(root), [], "arquivo de preliminar gravado");
  const D = load(root, "data.js", "BOLAO_DATA"), C = load(root, "config.js", "BOLAO_CONFIG");
  const arg2 = D.qualified.find(q => q.slot === "ARG-2");
  assert(arg2.club === "17" && arg2.status === "FATO", JSON.stringify(arg2));
  assert(!D.phases.some(ph => /^fase-/.test(ph.id)), "importador criou fase de preliminar");
  const E = require(join(root, "js", "engine.js"));
  const payload = JSON.parse(readFileSync(offFile(root), "utf8"));
  assert(payload.source && payload.at, "proveniência no JSON");
  const s = E.registerGroupDraw(E.emptyState(), D, payload);
  eq(Object.keys(s.groups).length, 8, "8 grupos no motor");
  const now = Date.parse("2027-03-20T12:00:00Z");
  eq(E.openWindows(s, D, C, now), ["grupos-1", "grupos-2", "grupos-3", "grupos-4", "grupos-5", "grupos-6"], "as 6 rodadas abrem");
  const reg = E.registrationState(s, D, C, now);
  // 1º jogo da rodada 1 na amostra: terça 06/04 19:00 -03:00 = 22:00Z → prazo 21:00Z
  eq([reg.open, reg.closesAtMs], [true, Date.parse("2027-04-06T21:00:00Z")], "inscrição aberta até 1h antes da rodada 1");
  const h = hashDir(root);
  r = await imp(root, "--source", "official", p, "--apply");
  assert(r.code === 0 && /APPLY: sem mudança/.test(r.out), r.out);
  assert(hashDir(root) === h, "2º apply mudou bytes");
});

await test("arquivo SÓ com preliminares: lido, ignorado, nada gravado, nenhuma fase palpitável", async () => {
  const root = appCopy(); const doc = clone(OFFICIAL); delete doc.draws.grupos; delete doc.qualified;
  doc.draws["fase-2"] = { ties: [] }; doc.draws["fase-3"] = { ties: [] };
  const before = hashDir(root);
  const r = await imp(root, "--source", "official", src(root, doc), "--apply");
  assert(r.code === 0 && /APPLY: sem mudança/.test(r.out), r.out);
  for (const id of ["fase-1", "fase-2", "fase-3"]) assert(new RegExp(`${id}: sorteio da pré-Libertadores lido .* IGNORADO`).test(r.out), `${id} sem aviso\n${r.out}`);
  assert(hashDir(root) === before && !existsSync(offDir(root)), "gravou algo");
});

await test("ESPN completa horários pelo par de ids; jogo da pré-Libertadores não casa (aviso)", async () => {
  const root = appCopy();
  const doc = clone(OFFICIAL);
  for (const m of doc.draws.grupos.matches) if (m.id === "A1-1" || m.id === "A1-2") m.kickoff = null;
  assert((await imp(root, "--source", "official", src(root, doc), "--apply")).code === 0);
  const r = await imp(root, "--source", "espn-file", ESPN, "--apply");
  assert(r.code === 0 && /2 horário\(s\) casados/.test(r.out) && /770001.*não casa/.test(r.out), r.out);
  const ms = Object.fromEntries(JSON.parse(readFileSync(offFile(root), "utf8")).matches.map(m => [m.id, m]));
  assert(ms["A1-1"].kickoff === "2027-04-06T23:00:00.000Z" && ms["A1-2"].kickoff === "2027-04-07T00:30:00.000Z", JSON.stringify([ms["A1-1"], ms["A1-2"]]));
  // o returno (mesmo par, mando invertido) NÃO recebe o horário do turno
  const back = Object.values(ms).find(m => m.home === ms["A1-1"].away && m.away === ms["A1-1"].home);
  eq(back.kickoff, OFFICIAL.draws.grupos.matches.find(m => m.id === back.id).kickoff, `returno ${back.id} intocado`);
  eq(prelimFiles(root), [], "ESPN de preliminar não cria arquivo");
});

await test("prazo só ANTECIPA (R3): nos grupos, horário mais tarde é RECUSADO; mais cedo antecipa", async () => {
  const root = appCopy();
  assert((await imp(root, "--source", "official", src(root, OFFICIAL), "--apply")).code === 0);
  const before = hashDir(root);
  const later = clone(OFFICIAL);
  for (const m of later.draws.grupos.matches) if (m.round === 1) m.kickoff = m.kickoff.replace(/T\d\d:\d\d/, "T23:00");
  let r = await imp(root, "--source", "official", src(root, later), "--apply");
  assert(r.code === 2 && /grupos-1: o novo horário ADIARIA o prazo/.test(r.out), r.out);
  assert(hashDir(root) === before, "gravou algo");
  const earlier = clone(OFFICIAL); earlier.draws.grupos.matches.find(m => m.id === "A1-1").kickoff = "2027-04-06T15:00:00-03:00";
  r = await imp(root, "--source", "official", src(root, earlier), "--apply");
  assert(r.code === 0 && /grupos-1: prazo ANTECIPADO/.test(r.out), r.out);
});

await test("chave (sorteio das oitavas): horário mais tarde preserva o prazo via cutoffAt (R3); motor trava a chave nele", async () => {
  const root = appCopy();
  const doc = clone(OFFICIAL); doc.draws["mata-mata"] = knockoutDraw(OFFICIAL);
  assert((await imp(root, "--source", "official", src(root, doc), "--apply")).code === 0);
  const later = clone(doc); later.draws["mata-mata"] = knockoutDraw(OFFICIAL, "23:00");
  const r = await imp(root, "--source", "official", src(root, later), "--apply");
  assert(r.code === 0 && /oitavas: horário mais tarde — prazo MANTIDO/.test(r.out), r.out);
  const f = JSON.parse(readFileSync(offFile(root, "mata-mata"), "utf8"));
  // 1º kickoff antigo: 10/08 21:30 -03:00 = 00:30Z de 11/08; prazo = 23:30Z de 10/08
  assert(f.cutoffAt === "2027-08-10T23:30:00.000Z", f.cutoffAt);
  const E = require(join(root, "js", "engine.js")); const D = load(root, "data.js", "BOLAO_DATA"); const C = load(root, "config.js", "BOLAO_CONFIG");
  const s = E.registerKnockoutDraw(E.registerGroupDraw(E.emptyState(), D, JSON.parse(readFileSync(offFile(root), "utf8"))), D, f);
  eq(E.windowLifecycle(s, D, C, E.KNOCKOUT_WINDOW, 0).cutoffMs, Date.parse("2027-08-10T23:30:00Z"), "motor usa o prazo preservado");
});

const recusa = (nome, mutate, esperado, code = 2) => test(`recusa: ${nome}`, async () => {
  const root = appCopy(); const doc = clone(OFFICIAL); mutate(doc); const before = hashDir(root);
  const r = await imp(root, "--source", "official", src(root, doc), "--apply");
  assert(r.code === code, `code=${r.code}\n${r.out}`);
  assert(r.out.includes(esperado), r.out);
  assert(hashDir(root) === before && !existsSync(offDir(root)), "gravou algo");
});

await recusa("clube fora do catálogo", d => { d.qualified[0].club = "999999"; }, "fora do catálogo");
await recusa("clube em duas vagas", d => { d.qualified[1].club = "2029"; }, "em duas vagas");
await recusa("fase de entrada inválida (fase-3 não é entrada)", d => { d.qualified[0].entry = "fase-3"; }, "fase de entrada \"fase-3\" inválida");
await recusa("clube sorteado sem vaga", d => { swapClub(d, "3", "10318"); }, "sem estar em nenhuma vaga");
await recusa("5 clubes vindos da pré-Libertadores nos grupos", d => { swapClub(d, "3", "19002"); }, "5 clube(s) com entrada na pré-Libertadores (esperado 4");
await recusa("grupo com 3 clubes (motor)", d => { d.draws.grupos.groups.A = d.draws.grupos.groups.A.slice(0, 3); }, "motor recusou");
await recusa("faltando jogo (motor: 16 por rodada)", d => { d.draws.grupos.matches.pop(); }, "16 jogos");
await recusa("perna \"single\" em fase de ida e volta", d => { d.draws["mata-mata"] = knockoutDraw(OFFICIAL); d.draws["mata-mata"].ties[0].legs = { single: { kickoff: "2027-08-11T21:30:00-03:00" } }; }, "não existe em TWO_LEG");
await recusa("final de jogo único com perna \"first\" (R1)", d => {
  d.draws["mata-mata"] = { ties: [], kickoffs: { F: { first: { kickoff: "2027-11-27T17:00:00-03:00" } } } };
}, "não existe em SINGLE_MATCH");
await recusa("kickoff sem fuso", d => { d.draws.grupos.matches[0].kickoff = "2027-04-06T19:00:00"; }, "SEM FUSO");
await recusa("kickoff fora da semana oficial", d => { d.draws.grupos.matches[0].kickoff = "2027-03-24T21:30:00-03:00"; }, "fora das semanas oficiais");
await recusa("kickoff fora da temporada", d => { d.draws.grupos.matches[0].kickoff = "2028-04-06T21:30:00-03:00"; }, "fora da temporada");
await recusa("sorteio desconhecido", d => { d.draws["fase-9"] = { ties: [] }; }, "sorteio(s) desconhecido(s)");
await recusa("contrato errado", d => { d.contract = "x"; }, "`contract` deve ser");
await recusa("sem proveniência", d => { delete d.source; }, "proveniência");

await test("ESPN antes de qualquer sorteio: recusado (código 4)", async () => {
  const root = appCopy();
  const r = await imp(root, "--source", "espn-file", ESPN);
  assert(r.code === 4 && /nenhum sorteio importado/.test(r.out), r.out);
});

await test("jogo ESPN já iniciado: recusado", async () => {
  const root = appCopy();
  await imp(root, "--source", "official", src(root, OFFICIAL), "--apply");
  const e = JSON.parse(readFileSync(ESPN, "utf8")); e.events[0].competitions[0].status.type.state = "post";
  const p = join(root, "live.json"); writeFileSync(p, JSON.stringify(e));
  const r = await imp(root, "--source", "espn-file", p);
  assert(r.code === 2 && /já post/.test(r.out), r.out);
});

await test("formato desconhecido -> código 3; JSON corrompido -> código 3", async () => {
  const root = appCopy();
  assert((await imp(root, "--source", "official", join(FIX, "official_format_changed.json"))).code === 3);
  const p = join(root, "bad.json"); writeFileSync(p, "{");
  assert((await imp(root, "--source", "official", p)).code === 3);
});

await test("o app real não foi tocado", async () => {
  assert(!existsSync(join(APP, "data", "official")), "data/official criado no app real");
  assert(load(APP, "data.js", "BOLAO_DATA").qualified.find(q => q.slot === "ARG-2").club === null, "data.js real mudou");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
