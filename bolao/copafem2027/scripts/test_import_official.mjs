#!/usr/bin/env node
/**
 * test_import_official.mjs — gate do importador de dados oficiais da Copa do Mundo Feminina - 2027
 * (scripts/import_official.mjs).
 *
 * Com amostras realistas (contrato copafem2027.official.v1 com sorteio, repescagem e horários; e o
 * formato real do scoreboard da ESPN `fifa.wwc`) e com fontes malformadas, prova que o importador:
 *   - grava sorteio/horários/classificadas e o data.js gravado CARREGA o objeto pretendido;
 *   - dry-run (padrão) não escreve nenhum byte (R11); 2º --apply = "sem mudança" (idempotente);
 *   - prazos só ANTECIPAM (R3) — kickoff mais tarde mantém o prazo;
 *   - recusa seleção inexistente, seleção repetida, Brasil fora de A1, posição de outro grupo,
 *     rodada do grupo com posição repetida, mata-mata `two_leg` (R1), data fora da Copa, horário
 *     inválido, classificadas incoerentes com o sorteio, chave FIFA alterada, mudança de
 *     confronto depois de publicado, jogo ESPN já iniciado e formato desconhecido (código 3).
 * Cada cenário roda numa CÓPIA temporária do app; o app real não é tocado (R8).
 *
 * Run: node bolao/copafem2027/scripts/test_import_official.mjs
 */
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { run } from "./import_official.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
const FIX = join(AQUI, "fixtures", "intake");
const OFFICIAL = JSON.parse(readFileSync(join(FIX, "official_draw_2026-12-11.json"), "utf8"));
const ESPN = join(FIX, "espn_fifa_wwc_group_md1.json");
const tmps = [];
process.on("exit", () => tmps.forEach(d => rmSync(d, { recursive: true, force: true })));

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); console.log(`  ✓ ${n}`); pass++; }
                               catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };

function appCopy() {
  const d = mkdtempSync(join(tmpdir(), "copafem-intake-"));
  tmps.push(d);
  mkdirSync(join(d, "js"));
  // Base = o app ANTES do sorteio (cópia congelada em fixtures/intake/predraw, de 2026-12-13):
  // depois da importação real o data.js do app já tem grupos e horários.
  for (const f of ["data.js", "config.js"]) copyFileSync(join(FIX, "predraw", "js", f), join(d, "js", f));
  return d;
}
const hashDir = d => { const h = createHash("sha256"); for (const f of readdirSync(join(d, "js")).sort()) h.update(f).update(readFileSync(join(d, "js", f))); return h.digest("hex"); };
const APP_HASH = hashDir(APP);
const load = (d, f, g) => { const c = { window: {} }; vm.runInNewContext(readFileSync(join(d, "js", f), "utf8"), c); return c.window[g]; };
async function imp(root, ...args) { const lines = []; const code = await run([...args, "--app-root", root], l => lines.push(l)); return { code, out: lines.join("\n") }; }
function srcFile(root, doc) { const p = join(root, "src.json"); writeFileSync(p, JSON.stringify(doc)); return p; }
const clone = o => JSON.parse(JSON.stringify(o));

console.log("copafem2027 — importador de dados oficiais");

await test("dry-run padrão mostra o diff e não grava nada (R11)", async () => {
  const root = appCopy(); const src = srcFile(root, OFFICIAL); const before = hashDir(root);
  const { code, out } = await imp(root, "--source", "official", src);
  assert(code === 0, out); assert(/DRY-RUN: nada gravado/.test(out) && /\+ A: \["Brazil", "Norway"/.test(out), out);
  assert(hashDir(root) === before, "dry-run alterou arquivos");
});

await test("--apply grava sorteio, horários e classificadas; data.js carrega o objeto pretendido; 2º apply idempotente", async () => {
  const root = appCopy(); const src = srcFile(root, OFFICIAL);
  let r = await imp(root, "--source", "official", src, "--apply");
  assert(r.code === 0, r.out);
  const D = load(root, "data.js", "BOLAO_DATA");
  assert(D.groups.A.join() === "Brazil,Norway,Argentina,Jamaica", D.groups.A.join());
  assert(D.groups.E[3] === "Play-off 1", "marcador de repescagem preservado");
  assert(D.groupMatches.every(m => m.timeBRT && !m.pairingTbc), "horários/confirmados");
  assert(D.knockoutMatches.find(m => m.id === "49").timeBRT === "20:00", "M49");
  assert(D.qualified.length === 29 && D.pendingSlots.UEFA === 0, "qualified/pendingSlots");
  assert(D.groupMatches.length === 48 && D.knockoutMatches.length === 16, "contagem");
  const h = hashDir(root);
  r = await imp(root, "--source", "official", src, "--apply");
  assert(r.code === 0 && /sem mudança/.test(r.out), r.out);
  assert(hashDir(root) === h, "2º apply mudou bytes");
});

await test("grafias OFICIAIS da FIFA (página de classificadas, 05/12/2026) entram sem --alias", async () => {
  // Como a FIFA escreve: "China PR", "DPR Korea", "Korea Republic", "USA", "Ireland". Em 07/12 a
  // grafia "DPR Korea" era recusada (só existia "Korea DPR") — e o sorteio sai com essa grafia.
  const root = appCopy();
  const fifa = { "China PR": "China", "DPR Korea": "North Korea", "Korea Republic": "South Korea", "USA": "United States", "Ireland": "Republic of Ireland" };
  const q = clone(OFFICIAL.qualified).map(x => { const back = Object.keys(fifa).find(k => fifa[k] === x.team); return back ? { ...x, team: back } : x; });
  assert(Object.keys(fifa).every(k => q.some(x => x.team === k)), "a fixture deveria conter as 5 seleções");
  const r = await imp(root, "--source", "official", srcFile(root, { contract: OFFICIAL.contract, source: OFFICIAL.source, qualified: q, pendingSlots: OFFICIAL.pendingSlots }), "--apply");
  assert(r.code === 0, r.out);
  const D = load(root, "data.js", "BOLAO_DATA");
  for (const [k, v] of Object.entries(fifa)) assert(D.qualified.some(x => x.team === v) && !D.qualified.some(x => x.team === k), `${k} -> ${v}`);
});

await test("prazo único só ANTECIPA: abertura 19:00 mantém 12:00; M49 10:00 NÃO cria prazo do mata-mata (R3, v0.4)", async () => {
  const root = appCopy(); const doc = clone(OFFICIAL);
  doc.schedule.knockoutMatches.find(m => m.id === "49").timeBRT = "10:00";
  const { code, out } = await imp(root, "--source", "official", srcFile(root, doc), "--apply");
  assert(code === 0, out);
  assert(/groupCutoffIso: mantido/.test(out) && !/knockoutCutoffIso/.test(out), out);
  const C = load(root, "config.js", "BOLAO_CONFIG");
  assert(C.stages.groupCutoffIso === "2027-06-24T12:00:00-03:00", C.stages.groupCutoffIso);
  assert(!("knockoutCutoffIso" in C.stages), "a knockout deadline appeared in config.js");
  assert(load(root, "data.js", "BOLAO_DATA").knockoutMatches.find(m => m.id === "49").timeBRT === "10:00", "M49 time stored as display data");
});

await test("abertura às 11:00 antecipa groupCutoffIso para 10:00", async () => {
  const root = appCopy(); const doc = clone(OFFICIAL);
  doc.schedule.groupMatches.find(m => m.id === "A-1").timeBRT = "11:00";
  const { code, out } = await imp(root, "--source", "official", srcFile(root, doc), "--apply");
  assert(code === 0, out);
  assert(load(root, "config.js", "BOLAO_CONFIG").stages.groupCutoffIso === "2027-06-24T10:00:00-03:00", out);
});

await test("ESPN (formato real fifa.wwc) depois do sorteio: horários + confrontos por nome, com alias", async () => {
  const root = appCopy();
  const draw = clone(OFFICIAL); delete draw.schedule;
  assert((await imp(root, "--source", "official", srcFile(root, draw), "--apply")).code === 0, "sorteio");
  const { code, out } = await imp(root, "--source", "espn-file", ESPN, "--apply");
  assert(code === 0, out);
  const D = load(root, "data.js", "BOLAO_DATA");
  const a1 = D.groupMatches.find(m => m.id === "A-1"), b2 = D.groupMatches.find(m => m.id === "B-2");
  assert(a1.timeBRT === "19:00" && !a1.pairingTbc, JSON.stringify(a1));
  assert(b2.timeBRT === "21:00" && b2.a === "B3" && b2.b === "B4" && !b2.pairingTbc, JSON.stringify(b2));
});

await test("ESPN antes do sorteio: recusa (seleções não estão no sorteio)", async () => {
  const root = appCopy(); const before = hashDir(root);
  const { code, out } = await imp(root, "--source", "espn-file", ESPN, "--apply");
  assert(code === 2 && /não estão no sorteio/.test(out), out);
  assert(hashDir(root) === before);
});

const recusa = (nome, mutate, esperado, code = 2) => test(`recusa: ${nome}`, async () => {
  const root = appCopy(); const doc = clone(OFFICIAL); mutate(doc);
  const before = hashDir(root);
  const r = await imp(root, "--source", "official", srcFile(root, doc), "--apply");
  assert(r.code === code, `code=${r.code}\n${r.out}`);
  assert(r.out.includes(esperado), r.out);
  assert(hashDir(root) === before, "fonte inválida gravou algo");
});

await recusa("seleção inexistente", d => { d.draw.groups.B[1] = "Atlantis"; }, "não existe em DATA.flags");
await recusa("seleção sorteada duas vezes", d => { d.draw.groups.B[1] = "Norway"; }, "duas vezes");
await recusa("Brasil fora de A1", d => { d.draw.groups.A = ["Norway", "Brazil", "Argentina", "Jamaica"]; }, "A1 tem de ser Brazil");
await recusa("grupo com 3 posições", d => { d.draw.groups.C = ["United States", "Australia", "Morocco"]; }, "precisa de 4 posições");
await recusa("sorteada sem estar classificada", d => { d.qualified = d.qualified.filter(q => q.team !== "Republic of Ireland"); d.pendingSlots.UEFA = 1; }, "sem estar em `qualified`");
await recusa("classificadas + vagas ≠ 32", d => { d.pendingSlots.UEFA = 2; }, "≠ 32");
await recusa("posição de outro grupo", d => { d.schedule.groupMatches[6].a = "A1"; }, "não são duas posições distintas do grupo B");
await recusa("rodada do grupo com posição repetida", d => { const m = d.schedule.groupMatches[7]; m.a = "B1"; m.b = "B3"; }, "cada uma deve jogar uma vez");
await recusa("mata-mata em ida e volta (R1)", d => { d.schedule.knockoutMatches[15].shape = "two_leg"; d.schedule.knockoutMatches[15].legs = 2; }, "jogo único");
await recusa("chave FIFA alterada", d => { d.schedule.knockoutMatches[0].b = "2C"; }, "a chave FIFA é fixa");
await recusa("data fora da Copa", d => { d.schedule.groupMatches[0].date = "2027-08-01"; }, "fora da fase de grupos");
await recusa("horário inválido", d => { d.schedule.groupMatches[0].timeBRT = "7pm"; }, "não é HH:MM");
await recusa("jogo inexistente", d => { d.schedule.groupMatches.push({ id: "I-1", timeBRT: "12:00" }); }, "não existe");
await recusa("classificadas do mata-mata fora do grupo", d => {
  d.officialSeeds = Object.fromEntries("ABCDEFGH".split("").flatMap(L => [[`1${L}`, d.draw.groups[L][0]], [`2${L}`, d.draw.groups[L][1]]]));
  d.officialSeeds["2A"] = "Spain";
}, "não está no grupo A");
await recusa("contrato errado", d => { d.contract = "copafem2027.official.v0"; }, "`contract` deve ser");
await recusa("sem proveniência", d => { delete d.source; }, "proveniência");

await test("mudar confronto depois de publicado (preview:false) é recusado", async () => {
  const root = appCopy();
  const cfg = join(root, "js", "config.js");
  writeFileSync(cfg, readFileSync(cfg, "utf8").replace("preview: true,", "preview: false,"));
  const doc = clone(OFFICIAL); const m = doc.schedule.groupMatches.find(x => x.id === "B-1"); m.a = "B2"; m.b = "B1";
  const r = await imp(root, "--source", "official", srcFile(root, doc));
  assert(r.code === 2 && /depois de publicado/.test(r.out), r.out);
});

await test("classificadas do mata-mata coerentes são gravadas (officialSeeds)", async () => {
  const root = appCopy(); const doc = clone(OFFICIAL);
  doc.officialSeeds = Object.fromEntries("ABCDEFGH".split("").flatMap(L => [[`1${L}`, doc.draw.groups[L][0]], [`2${L}`, doc.draw.groups[L][1]]]));
  const r = await imp(root, "--source", "official", srcFile(root, doc), "--apply");
  assert(r.code === 0, r.out);
  assert(load(root, "data.js", "BOLAO_DATA").officialSeeds["2H"] === "North Korea");
});

await test("formato desconhecido -> código 3, nada gravado", async () => {
  const root = appCopy(); const before = hashDir(root);
  const r = await imp(root, "--source", "official", join(FIX, "official_format_changed.json"), "--apply");
  assert(r.code === 3 && /FORMATO NÃO RECONHECIDO/.test(r.out), r.out);
  assert(hashDir(root) === before);
});

await test("JSON corrompido -> código 3", async () => {
  const root = appCopy(); const p = join(root, "bad.json"); writeFileSync(p, '{"contract": ');
  assert((await imp(root, "--source", "official", p)).code === 3);
});

await test("jogo ESPN já iniciado é recusado", async () => {
  const root = appCopy();
  const draw = clone(OFFICIAL); delete draw.schedule;
  await imp(root, "--source", "official", srcFile(root, draw), "--apply");
  const e = JSON.parse(readFileSync(ESPN, "utf8")); e.events[0].competitions[0].status.type.state = "in";
  const p = join(root, "live.json"); writeFileSync(p, JSON.stringify(e));
  const r = await imp(root, "--source", "espn-file", p);
  assert(r.code === 2 && /já in/.test(r.out), r.out);
});

await test("o app real não foi tocado", async () => {
  assert(hashDir(APP) === APP_HASH, "js/ do app real mudou durante o teste");
  const P = load(join(FIX, "predraw"), "data.js", "BOLAO_DATA");
  assert(P.groups.B.every(x => x === null) && Object.keys(P.officialSeeds).length === 0, "fixture predraw não é mais pré-sorteio");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
