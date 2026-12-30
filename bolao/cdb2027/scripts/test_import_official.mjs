#!/usr/bin/env node
/**
 * test_import_official.mjs — gate do importador de sorteios/horários oficiais da Copa do Brasil -
 * 2027 (scripts/import_official.mjs).
 *
 * Amostras realistas no formato REAL da página de tabela da CBF (blocos `__next_f` com
 * `"data":[{"id_jogo", "num_jogo", "grupo", "rodada", "mandante", "visitante", "local", "data",
 * "hora"}]`, visto na CDB 2026 em 2026-12-03) e no contrato cdb2027.official.v1, mais fontes
 * malformadas. Prova que o importador:
 *   - grava data/official/<fase>.json e o JSON é aceito pelo MOTOR (registerDraw, o do admin);
 *   - dry-run padrão não escreve nada (R11); 2º --apply = "sem mudança";
 *   - jogo único tem UMA perna e ida e volta DUAS; perna fora da forma é recusada (R1), inclusive
 *     dois jogos num confronto da final única;
 *   - horário mais tarde mantém o prazo via cutoffAt; mais cedo antecipa (R3);
 *   - recusa clube repetido, confronto a menos (expectedTies), volta sem inverter o mando, kickoff
 *     sem fuso/longe das datas oficiais, "vencedor de" inexistente, e formato desconhecido (3).
 * Cada cenário usa uma CÓPIA temporária de js/data.js + js/config.js; o app real não é tocado (R8):
 * o data/official/ versionado (fase-1 real, 2026-12-29) sai do teste byte a byte igual.
 *
 * Run: node bolao/cdb2027/scripts/test_import_official.mjs
 */
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";
import { run } from "./import_official.mjs";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const APP = join(AQUI, "..");
const FIX = join(AQUI, "fixtures", "intake");
const E = require(join(APP, "js", "engine.js"));
const tmps = [];
process.on("exit", () => tmps.forEach(d => rmSync(d, { recursive: true, force: true })));

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const clone = o => JSON.parse(JSON.stringify(o));
const load = (d, f, g) => { const c = { window: {} }; vm.runInNewContext(readFileSync(join(d, "js", f), "utf8"), c); return c.window[g]; };

function appCopy() {
  const d = mkdtempSync(join(tmpdir(), "cdb2027-intake-")); tmps.push(d);
  mkdirSync(join(d, "js"));
  for (const f of ["data.js", "config.js"]) copyFileSync(join(APP, "js", f), join(d, "js", f));
  return d;
}
async function imp(root, ...args) { const lines = []; const code = await run([...args, "--app-root", root], l => lines.push(l)); return { code, out: lines.join("\n") }; }
const off = (root, ph) => join(root, "data", "official", `${ph}.json`);
const read = p => readFileSync(p, "utf8");

// Página CBF sintética no formato real: `games` -> HTML com o JSON partido em dois blocos __next_f.
function cbfPage(games) {
  const flight = `28:["$","section",null,{"children":[["$","$L2c",null,{"data":${JSON.stringify(games)},"type":"eliminacao"}]]}]\n`;
  const h = Math.floor(flight.length / 2);
  return `<!DOCTYPE html><html><body>\n${[flight.slice(0, h), flight.slice(h)].map(p => `<script>self.__next_f.push([1,${JSON.stringify(p)}])</script>`).join("\n")}\n</body></html>\n`;
}
const jogo = (num, grupo, rodada, home, away, data, hora, local) => ({ id_jogo: String(800000 + num), num_jogo: String(num), rodada: String(rodada), grupo,
  mandante: { id: "0", nome: home, url_escudo: "", gols: null, panaltis: "0" }, visitante: { id: "0", nome: away, url_escudo: "", gols: null, panaltis: "0" },
  local, campeonato: "Copa do Brasil", data: ` ${data}`, hora, qtd_alteracoes_jogo: 0, documentos: null });
const write = (root, name, text) => { const p = join(root, name); writeFileSync(p, text); return p; };

const F1 = read(join(FIX, "cbf_fase1_page.html"));
// Retrato do data/official/ REAL antes dos cenários (existe desde a importação da 1ª fase 2027).
const realOfficial = () => { const d = join(APP, "data", "official"); return existsSync(d) ? readdirSync(d).sort().map(f => f + "\n" + read(join(d, f))).join("\n--\n") : null; };
const REAL_BEFORE = realOfficial();
const F5_GAMES = JSON.parse(read(join(FIX, "cbf_fase5_games.json")));

console.log("cdb2027 — importador de sorteios/horários oficiais");

await test("dry-run padrão (página CBF real da 1ª fase): diff e linhas do admin, sem escrita (R11)", async () => {
  const root = appCopy();
  const r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", join(FIX, "cbf_fase1_page.html"));
  assert(r.code === 0 && /DRY-RUN: nada gravado/.test(r.out) && /20 confronto\(s\) single/.test(r.out), r.out);
  assert(/g101;.*;2027-01-06T16:00:00-03:00/.test(r.out), "linha do admin");
  assert(!existsSync(off(root, "fase-1")), "dry-run gravou");
});

await test("--apply grava fase-1.json; o motor aceita; 2º apply idempotente", async () => {
  const root = appCopy();
  let r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", join(FIX, "cbf_fase1_page.html"), "--apply");
  assert(r.code === 0, r.out);
  const D = load(root, "data.js", "CDB2027_DATA"), f = JSON.parse(read(off(root, "fase-1")));
  const s = E.registerDraw(E.emptyState(), D, "fase-1", f.ties, { at: f.at, source: f.source });
  const t = E.tiesOfPhase(s, "fase-1");
  assert(t.length === 20 && t.every(x => x.shape === "single" && Object.keys(x.legs).join() === "single"), "forma single (R1)");
  const before = read(off(root, "fase-1"));
  r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", join(FIX, "cbf_fase1_page.html"), "--apply");
  assert(r.code === 0 && /APPLY: sem mudança/.test(r.out) && read(off(root, "fase-1")) === before, r.out);
});

await test("ida e volta (5ª fase, cbf-json): duas pernas, mando invertido, sede por perna", async () => {
  const root = appCopy();
  const r = await imp(root, "--phase", "fase-5", "--source", "cbf-json", join(FIX, "cbf_fase5_games.json"), "--apply");
  assert(r.code === 0, r.out);
  const f = JSON.parse(read(off(root, "fase-5")));
  assert(f.ties.length === 16 && f.ties.every(t => t.kickoffs.first && t.kickoffs.second), "duas pernas");
  const D = load(root, "data.js", "CDB2027_DATA");
  const s = E.registerDraw(E.emptyState(), D, "fase-5", f.ties, { at: f.at, source: f.source });
  assert(E.tiesOfPhase(s, "fase-5").every(t => Object.keys(t.legs).sort().join() === "first,second"), "motor two_leg");
});

await test("contrato oficial com \"vencedor de\" (W:) de fase anterior do mesmo bloco", async () => {
  const root = appCopy();
  await imp(root, "--phase", "fase-1", "--source", "cbf-html", join(FIX, "cbf_fase1_page.html"), "--apply");
  const doc = JSON.parse(read(join(FIX, "official_fase2.json")));
  const r = await imp(root, "--phase", "fase-2", "--source", "official", join(FIX, "official_fase2.json"), "--apply");
  assert(r.code === 0, r.out);
  assert(JSON.parse(read(off(root, "fase-2"))).ties.length === doc.draws["fase-2"].ties.length);
});

await test("prazo só ANTECIPA: horário mais tarde mantém o prazo via cutoffAt (R3); mais cedo antecipa", async () => {
  const root = appCopy();
  await imp(root, "--phase", "fase-1", "--source", "cbf-html", join(FIX, "cbf_fase1_page.html"), "--apply");
  const games = clone(JSON.parse(read(join(FIX, "cbf_fase1_games.json"))));
  const later = games.map(g => ({ ...g, hora: "22:00" }));
  let r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", write(root, "later.html", cbfPage(later)), "--apply");
  assert(r.code === 0 && /prazo MANTIDO/.test(r.out), r.out);
  const kept = JSON.parse(read(off(root, "fase-1"))).cutoffAt;
  assert(kept === "2027-01-06T18:00:00.000Z", kept); // 1º jogo 06/01 16:00 BRT = 19:00Z; −1h
  const earlier = games.map((g, i) => ({ ...g, hora: i === 0 ? "15:00" : g.hora }));
  r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", write(root, "earlier.html", cbfPage(earlier)), "--apply");
  assert(r.code === 0 && /prazo ANTECIPADO/.test(r.out), r.out);
  const D = load(root, "data.js", "CDB2027_DATA"), C = load(root, "config.js", "CDB2027_CONFIG");
  const f = JSON.parse(read(off(root, "fase-1")));
  const s = E.registerDraw(E.emptyState(), D, "fase-1", f.ties, { at: f.at, source: f.source, cutoffAt: f.cutoffAt });
  assert(E.effectiveCutoffMs(s, C, "fase-1") === Date.parse("2027-01-06T17:00:00Z"), "motor usa o mais cedo");
});

const recusaCbf = (nome, phase, mutate, esperado, code = 2) => test(`recusa: ${nome}`, async () => {
  const root = appCopy();
  const games = clone(JSON.parse(read(join(FIX, phase === "fase-1" ? "cbf_fase1_games.json" : "cbf_fase5_games.json"))));
  const r = await imp(root, "--phase", phase, "--source", "cbf-html", write(root, "p.html", cbfPage(mutate(games) || games)), "--apply");
  assert(r.code === code, `code=${r.code}\n${r.out}`);
  assert(r.out.includes(esperado), r.out);
  assert(!existsSync(join(root, "data")), "gravou algo");
});

await recusaCbf("clube em dois confrontos (motor)", "fase-1", g => { g[1].mandante.nome = g[0].mandante.nome; }, "motor recusou");
await recusaCbf("confronto a menos que o REC 2026 (expectedTies)", "fase-1", g => g.slice(1), "o REC 2026 prevê 20");
await recusaCbf("dois jogos num confronto de jogo único (R1)", "fase-1", g => [...g, { ...g[0], id_jogo: "1", num_jogo: "999", rodada: "2" }], "JOGO ÚNICO");
await recusaCbf("ida e volta sem a volta", "fase-5", g => g.filter(x => !(x.grupo === "GRUPO 201" && x.rodada === "2")), "precisa das rodadas 1 e 2");
await recusaCbf("volta sem inverter o mando", "fase-5", g => { const v = g.find(x => x.grupo === "GRUPO 201" && x.rodada === "2"); [v.mandante, v.visitante] = [v.visitante, v.mandante]; }, "não inverte o mando");
await recusaCbf("data longe das datas oficiais da fase", "fase-1", g => { g[0].data = "20/03/2027"; }, "longe das datas oficiais");
await recusaCbf("data em formato desconhecido -> código 3", "fase-1", g => { g[0].data = "2027-01-06"; }, "DD/MM/AAAA", 3);

await test("recusa: final única com perna de ida (contrato oficial, R1)", async () => {
  const root = appCopy();
  const doc = { contract: "cdb2027.official.v1", source: { url: "https://www.cbf.com.br/", retrievedAt: "2027-11-08T12:00:00Z" },
    draws: { final: { ties: [{ id: "F", sideA: "Clube A", sideB: "Clube B", kickoffs: { first: "2027-12-05T16:00:00-03:00", second: "2027-12-12T16:00:00-03:00" } }] } } };
  const r = await imp(root, "--phase", "final", "--source", "official", write(root, "f.json", JSON.stringify(doc)), "--allow-count-change");
  assert(r.code === 2 && /perna "first" não existe numa fase single/.test(r.out), r.out);
});

await test("recusa: \"vencedor de\" confronto inexistente (motor) e kickoff sem fuso", async () => {
  const root = appCopy();
  const doc = JSON.parse(read(join(FIX, "official_fase2.json")));
  let r = await imp(root, "--phase", "fase-2", "--source", "official", write(root, "a.json", JSON.stringify(doc)));
  assert(r.code === 2 && /motor recusou/.test(r.out), r.out); // fase-1 ainda não importada
  doc.draws["fase-2"].ties[0].kickoffs.single = "2027-01-27T19:30:00";
  r = await imp(root, "--phase", "fase-2", "--source", "official", write(root, "b.json", JSON.stringify(doc)));
  assert(r.code === 2 && /SEM FUSO/.test(r.out), r.out);
});

await test("página CBF sem lista de jogos / sem __next_f / JSON quebrado -> código 3", async () => {
  const root = appCopy();
  let r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", write(root, "a.html", '<html><script>self.__next_f.push([1,"6:{}"])</script></html>'));
  assert(r.code === 3 && /sem lista de jogos/.test(r.out), r.out);
  r = await imp(root, "--phase", "fase-1", "--source", "cbf-html", write(root, "b.html", "<html>nada</html>"));
  assert(r.code === 3 && /__next_f/.test(r.out), r.out);
  r = await imp(root, "--phase", "fase-1", "--source", "official", write(root, "c.json", "{"));
  assert(r.code === 3, r.out);
});

await test("fase desconhecida e contrato errado são recusados", async () => {
  const root = appCopy();
  assert((await imp(root, "--phase", "fase-9", "--source", "official", join(FIX, "official_fase2.json"))).code === 2);
  const doc = JSON.parse(read(join(FIX, "official_fase2.json"))); doc.contract = "x";
  const r = await imp(root, "--phase", "fase-2", "--source", "official", write(root, "x.json", JSON.stringify(doc)));
  assert(r.code === 2 && /`contract` deve ser/.test(r.out), r.out);
});

await test("o app real não foi tocado", async () => { assert(realOfficial() === REAL_BEFORE, "data/official do app real mudou durante o teste"); });

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
