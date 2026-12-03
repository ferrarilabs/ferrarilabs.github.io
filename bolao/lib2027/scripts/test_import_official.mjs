#!/usr/bin/env node
/**
 * test_import_official.mjs — gate do importador de dados oficiais da Libertadores - 2027
 * (scripts/import_official.mjs).
 *
 * Com amostras realistas (contrato lib2027.official.v1: vagas + sorteio da fase 1 com ids ESPN do
 * catálogo; scoreboard ESPN conmebol.libertadores no formato real) e com fontes malformadas,
 * prova que o importador:
 *   - grava data/official/fase-1.json e as vagas em data.js, e o JSON gravado é aceito pelo MOTOR
 *     (registerDraw), o mesmo que o admin usa;
 *   - dry-run padrão não escreve nada (R11); 2º --apply = "sem mudança";
 *   - ESPN completa horários pelo PAR de ids e ignora (com aviso) evento que não casa;
 *   - reimportar com horário MAIS TARDE mantém o prazo via cutoffAt (R3); mais cedo antecipa;
 *   - recusa clube fora do catálogo, clube em duas vagas, clube sorteado sem vaga, confronto
 *     repetido, perna "first" na FINAL de jogo único (R1), "single" em fase de ida e volta,
 *     kickoff sem fuso / fora da semana oficial, sorteio desconhecido, ESPN antes de haver
 *     sorteio, jogo ESPN iniciado e formato desconhecido (código 3).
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
const OFFICIAL = JSON.parse(readFileSync(join(FIX, "official_prelim_draw.json"), "utf8"));
const ESPN = join(FIX, "espn_libertadores_fase1.json");
const tmps = [];
process.on("exit", () => tmps.forEach(d => rmSync(d, { recursive: true, force: true })));

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const clone = o => JSON.parse(JSON.stringify(o));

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
const offFile = root => join(root, "data", "official", "fase-1.json");

console.log("lib2027 — importador de dados oficiais");

await test("dry-run padrão: diff sem escrita (R11)", async () => {
  const root = appCopy(); const p = src(root, OFFICIAL); const before = hashDir(root);
  const r = await imp(root, "--source", "official", p);
  assert(r.code === 0 && /DRY-RUN: nada gravado/.test(r.out) && /fase-1\.json: NOVO — 3 confrontos, 6 horário/.test(r.out), r.out);
  assert(hashDir(root) === before && !existsSync(offFile(root)), "dry-run gravou");
});

await test("--apply grava fase-1.json + vagas; o motor aceita o JSON gravado; 2º apply idempotente", async () => {
  const root = appCopy(); const p = src(root, OFFICIAL);
  let r = await imp(root, "--source", "official", p, "--apply");
  assert(r.code === 0, r.out);
  const D = load(root, "data.js", "BOLAO_DATA");
  const bol4 = D.qualified.find(q => q.slot === "BOL-4");
  assert(bol4.club === "2687" && bol4.status === "FATO", JSON.stringify(bol4));
  const E = require(join(root, "js", "engine.js"));
  const payload = JSON.parse(readFileSync(offFile(root), "utf8"));
  assert(payload.source && payload.at, "proveniência no JSON");
  const s = E.registerDraw(E.emptyState(), D, "fase-1", payload);
  assert(Object.keys(s.phases["fase-1"].ties).length === 3, "motor");
  const h = hashDir(root);
  r = await imp(root, "--source", "official", p, "--apply");
  assert(r.code === 0 && /APPLY: sem mudança/.test(r.out), r.out);
  assert(hashDir(root) === h, "2º apply mudou bytes");
});

await test("ESPN completa horários pelo par de ids; evento sem par vira aviso", async () => {
  const root = appCopy();
  const doc = clone(OFFICIAL); delete doc.draws["fase-1"].ties[0].legs;
  assert((await imp(root, "--source", "official", src(root, doc), "--apply")).code === 0);
  const r = await imp(root, "--source", "espn-file", ESPN, "--apply");
  assert(r.code === 0 && /2 horário\(s\) casados/.test(r.out) && /770009.*não casa/.test(r.out), r.out);
  const e1 = JSON.parse(readFileSync(offFile(root), "utf8")).ties.find(t => t.id === "E1");
  assert(e1.legs.first.kickoff === "2027-02-03T23:00:00.000Z" && e1.legs.second.kickoff === "2027-02-10T22:00:00.000Z", JSON.stringify(e1.legs));
  assert(e1.legs.second.home === "B", "mando da volta pelo mandante ESPN");
});

await test("prazo só ANTECIPA: horário mais tarde preserva o prazo via cutoffAt (R3)", async () => {
  const root = appCopy();
  assert((await imp(root, "--source", "official", src(root, OFFICIAL), "--apply")).code === 0);
  const later = clone(OFFICIAL);
  later.draws["fase-1"].ties.forEach(t => { t.legs.first.kickoff = t.legs.first.kickoff.replace(/T\d\d:\d\d/, "T23:00"); });
  const r = await imp(root, "--source", "official", src(root, later), "--apply");
  assert(r.code === 0 && /prazo MANTIDO/.test(r.out), r.out);
  const f = JSON.parse(readFileSync(offFile(root), "utf8"));
  // 1º kickoff antigo: E3 03/02 19:00 -03:00 = 22:00Z; prazo = 21:00Z
  assert(f.cutoffAt === "2027-02-03T21:00:00.000Z", f.cutoffAt);
  const E = require(join(root, "js", "engine.js")); const D = load(root, "data.js", "BOLAO_DATA"); const C = load(root, "config.js", "BOLAO_CONFIG");
  const s = E.registerDraw(E.emptyState(), D, "fase-1", f);
  assert(E.effectiveCutoffMs(s, D, C, "fase-1") === Date.parse("2027-02-03T21:00:00Z"), "motor usa o prazo preservado");
});

await test("horário mais cedo ANTECIPA o prazo", async () => {
  const root = appCopy();
  await imp(root, "--source", "official", src(root, OFFICIAL), "--apply");
  const earlier = clone(OFFICIAL); earlier.draws["fase-1"].ties[2].legs.first.kickoff = "2027-02-02T19:00:00-03:00";
  const r = await imp(root, "--source", "official", src(root, earlier), "--apply");
  assert(r.code === 0 && /prazo ANTECIPADO/.test(r.out), r.out);
  assert(!("cutoffAt" in JSON.parse(readFileSync(offFile(root), "utf8"))), "sem cutoffAt quando antecipa");
});

const recusa = (nome, mutate, esperado, code = 2) => test(`recusa: ${nome}`, async () => {
  const root = appCopy(); const doc = clone(OFFICIAL); mutate(doc); const before = hashDir(root);
  const r = await imp(root, "--source", "official", src(root, doc), "--apply");
  assert(r.code === code, `code=${r.code}\n${r.out}`);
  assert(r.out.includes(esperado), r.out);
  assert(hashDir(root) === before && !existsSync(offFile(root)), "gravou algo");
});

await recusa("clube fora do catálogo", d => { d.qualified[0].club = "999999"; }, "fora do catálogo");
await recusa("clube em duas vagas", d => { d.qualified[1].club = "2687"; }, "em duas vagas");
await recusa("clube sorteado sem vaga", d => { d.draws["fase-1"].ties[2].teamB = "3"; }, "sem estar em nenhuma vaga");
await recusa("clube de outra fase de entrada", d => { d.draws["fase-1"].ties[2].teamB = "2670"; }, "entrada em \"fase-2\"");
await recusa("confronto com clube repetido (motor)", d => { d.draws["fase-1"].ties[1].teamA = "9283"; }, "motor recusou");
await recusa("faltando confronto (motor: 3 esperados)", d => { d.draws["fase-1"].ties.pop(); }, "espera 3 confrontos");
await recusa("perna \"single\" em fase de ida e volta", d => { d.draws["fase-1"].ties[0].legs = { single: { kickoff: "2027-02-03T21:30:00-03:00" } }; }, "não existe em TWO_LEG");
await recusa("final de jogo único com perna \"first\" (R1)", d => {
  d.draws["mata-mata"] = { ties: [], kickoffs: { F: { first: { kickoff: "2027-11-27T17:00:00-03:00" } } } };
}, "não existe em SINGLE_MATCH");
await recusa("kickoff sem fuso", d => { d.draws["fase-1"].ties[0].legs.first.kickoff = "2027-02-03T21:30:00"; }, "SEM FUSO");
await recusa("kickoff fora da semana oficial", d => { d.draws["fase-1"].ties[0].legs.first.kickoff = "2027-03-24T21:30:00-03:00"; }, "fora das semanas oficiais");
await recusa("kickoff fora da temporada", d => { d.draws["fase-1"].ties[0].legs.first.kickoff = "2028-02-03T21:30:00-03:00"; }, "fora da temporada");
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
  assert(!existsSync(join(APP, "data", "official", "fase-1.json")), "data/official criado no app real");
  assert(load(APP, "data.js", "BOLAO_DATA").qualified.find(q => q.slot === "BOL-4").club === null, "data.js real mudou");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
