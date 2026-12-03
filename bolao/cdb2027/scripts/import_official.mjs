#!/usr/bin/env node
/**
 * import_official.mjs — Copa do Brasil - 2027: recebe os SORTEIOS e HORÁRIOS oficiais da CBF,
 * fase a fase, quando saírem (1ª fase em 06/01/2027 … final única em 05/12/2027).
 *
 * Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
 * mas já deixe o framework pronto para receber quando sair." Contrato e runbook:
 * bolao/cdb2027/docs/DATA_INTAKE.md.
 *
 * Modelo do app (igual ao CDB2026): quem joga contra quem NUNCA fica em js/data.js — o operador
 * cadastra cada sorteio (`registerDraw` em js/engine.js). Este importador produz o cadastro pronto,
 * validado pelo PRÓPRIO motor, e o versiona em data/official/<fase>.json (proveniência); imprime
 * também as linhas "id;lado A;lado B;kickoff1;kickoff2" que o admin aceita.
 *
 * Fontes (uma por execução, sempre com --phase):
 *   --source official ARQ.json   contrato `cdb2027.official.v1` (transcrito do sorteio/tabela da CBF)
 *   --source cbf-html PAG.html   página da tabela da CBF salva (formato REAL: blocos `__next_f` com
 *                                `"data":[{"id_jogo","num_jogo","grupo","rodada","mandante","visitante",
 *                                "local","data","hora"}]`, visto na página da CDB 2026 em 2026-12-03)
 *   --source cbf-json ARQ.json   a mesma lista de jogos em JSON
 *
 * Valida: fase existe; forma da fase (`single` = uma perna; `two_leg` = ida e volta; perna fora da
 * forma é RECUSADA — lição R1, a final do CDB2026); número de confrontos = `expectedTies` (REC 2026;
 * `--allow-count-change` se o REC 2027 mudar); clube não repete; "vencedor de" só de confronto já
 * importado de fase anterior do mesmo bloco (motor); kickoff com fuso, dentro de ±7 dias das datas
 * oficiais da fase e da temporada. Prazo só ANTECIPA (R3): reimportar com horário mais tarde mantém o
 * prazo anterior via `cutoffAt`. `--dry-run` padrão (R11); `--apply` idempotente.
 * Saída: 0 ok · 2 inválido · 3 formato não reconhecido ("publicado mas formato mudou") · 4 recusado.
 */
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const DEFAULT_APP = resolve(AQUI, "..");
export const CONTRACT = "cdb2027.official.v1";
const SEASON_FIRST = "2027-01-01", SEASON_LAST = "2027-12-12";
const CBF_URL = "https://www.cbf.com.br/futebol-brasileiro/tabelas/copa-do-brasil/profissional/2027";
const EXIT = { OK: 0, INVALID: 2, FORMAT: 3, REFUSED: 4 };
const DAY = 86400e3;

class IntakeError extends Error { constructor(code, problems) { super(problems.join("; ")); this.code = code; this.problems = problems; } }
const clone = o => JSON.parse(JSON.stringify(o));
const loadGlobal = (file, name) => { const c = { window: {} }; vm.runInNewContext(readFileSync(file, "utf8"), c, { filename: file }); return c.window[name]; };
const hasTz = s => typeof s === "string" && /T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(new Date(s).getTime());
const dump = o => JSON.stringify(o, null, 2) + "\n";
function writeAtomic(p, text) { const t = `${p}.tmp-${process.pid}`; writeFileSync(t, text); renameSync(t, p); }
const sideStr = s => (s && typeof s === "object" ? `W:${s.winnerOf}` : String(s));

// ─── fontes -> { ties:[{id, sideA, sideB, kickoffs:{leg:iso}, venues:{leg}}] } ───────────────
function fromOfficial(doc, phaseId) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || !doc.draws) throw new IntakeError(EXIT.FORMAT, ["sem `draws` — publicado mas formato mudou?"]);
  const p = [];
  if (doc.contract !== CONTRACT) p.push(`\`contract\` deve ser "${CONTRACT}", veio ${JSON.stringify(doc.contract)}`);
  if (!doc.source || !doc.source.url || !doc.source.retrievedAt) p.push("`source.url` e `source.retrievedAt` são obrigatórios (proveniência)");
  if (!doc.draws[phaseId]) p.push(`o arquivo não tem \`draws["${phaseId}"]\` (fases no arquivo: ${Object.keys(doc.draws).join(", ") || "nenhuma"})`);
  if (p.length) throw new IntakeError(EXIT.INVALID, p);
  const ties = (doc.draws[phaseId].ties || []).map(t => ({
    ...t,
    sideA: typeof t.sideA === "string" && /^W:/i.test(t.sideA) ? { winnerOf: t.sideA.slice(2).trim() } : t.sideA,
    sideB: typeof t.sideB === "string" && /^W:/i.test(t.sideB) ? { winnerOf: t.sideB.slice(2).trim() } : t.sideB,
  }));
  return { ties, meta: { url: doc.source.url, at: doc.source.retrievedAt } };
}

function cbfGamesFromHtml(text) {
  const parts = [...text.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map(m => JSON.parse(m[1]));
  if (!parts.length) throw new IntakeError(EXIT.FORMAT, ["página da CBF sem os blocos `__next_f` (o site mudou de tecnologia?)"]);
  const flight = parts.join("");
  const games = [];
  const re = /"data":\[\{"id_jogo"/g;
  let m;
  while ((m = re.exec(flight))) {
    const start = m.index + '"data":'.length;
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = start; i < flight.length; i++) {
      const c = flight[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === "[" || c === "{") depth++; else if (c === "]" || c === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    if (end < 0) throw new IntakeError(EXIT.FORMAT, ["lista de jogos da CBF truncada"]);
    try { games.push(...JSON.parse(flight.slice(start, end))); } catch (e) { throw new IntakeError(EXIT.FORMAT, [`lista de jogos da CBF ilegível: ${e.message}`]); }
  }
  if (!games.length) throw new IntakeError(EXIT.FORMAT, ["página da CBF sem lista de jogos (`id_jogo`) — publicado mas formato mudou, ou a fase ainda não foi sorteada"]);
  return games;
}

function fromCbfGames(games, def) {
  if (!Array.isArray(games)) throw new IntakeError(EXIT.FORMAT, ["JSON da CBF não é lista de jogos (`id_jogo`) — formato mudou?"]);
  const P = [], byTie = new Map();
  games.forEach((g, i) => {
    if (!g || typeof g !== "object" || !g.mandante || !g.visitante) throw new IntakeError(EXIT.FORMAT, [`jogo CBF #${i + 1} sem mandante/visitante`]);
    const key = String(g.grupo || "").trim() || `JOGO ${g.num_jogo}`;
    const num = (/(\d+)/.exec(key) || [])[1];
    if (!num) throw new IntakeError(EXIT.FORMAT, [`jogo CBF ${g.num_jogo}: \`grupo\` ${JSON.stringify(g.grupo)} sem número de confronto`]);
    const d = String(g.data || "").trim(), h = String(g.hora || "").trim();
    const md = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
    if (d && !md) throw new IntakeError(EXIT.FORMAT, [`jogo CBF ${g.num_jogo}: data ${JSON.stringify(d)} fora de DD/MM/AAAA`]);
    const kickoff = md && /^\d{2}:\d{2}$/.test(h) && h !== "00:00" ? `${md[3]}-${md[2]}-${md[1]}T${h}:00-03:00` : null;
    const rodada = String(g.rodada || "1").trim();
    const t = byTie.get(num) || { id: `g${num}`, legs: {} };
    if (t.legs[rodada]) P.push(`confronto ${key}: rodada ${rodada} repetida`);
    t.legs[rodada] = { home: String(g.mandante.nome || "").trim(), away: String(g.visitante.nome || "").trim(), kickoff, venue: String(g.local || "").trim() || null };
    byTie.set(num, t);
  });
  const ties = [];
  for (const t of byTie.values()) {
    const r = Object.keys(t.legs).sort();
    if (def.shape === "single" && r.length !== 1) { P.push(`${t.id}: ${r.length} jogos num confronto de JOGO ÚNICO (${def.id}) — R1`); continue; }
    if (def.shape === "two_leg" && r.join() !== "1,2") { P.push(`${t.id}: ida e volta precisa das rodadas 1 e 2, veio ${r.join(",")}`); continue; }
    const ida = t.legs[r[0]], volta = t.legs[r[1]];
    if (volta && (volta.home !== ida.away || volta.away !== ida.home)) P.push(`${t.id}: a volta (${volta.home} × ${volta.away}) não inverte o mando da ida (${ida.home} × ${ida.away})`);
    const kickoffs = def.shape === "single" ? { single: ida.kickoff } : { first: ida.kickoff, second: volta && volta.kickoff };
    const venues = def.shape === "single" ? { single: ida.venue } : { first: ida.venue, second: volta && volta.venue };
    ties.push({ id: t.id, sideA: ida.home, sideB: ida.away, kickoffs, venues });
  }
  if (P.length) throw new IntakeError(EXIT.INVALID, P);
  return ties.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

// ─── motor: aplica os arquivos importados em ordem de fase ──────────────────────────────────
function buildState(E, DATA, files) {
  let s = E.emptyState();
  for (const p of [...DATA.phases].sort((a, b) => a.order - b.order)) {
    const f = files[p.id];
    if (!f) continue;
    s = E.registerDraw(s, DATA, p.id, clone(f.ties), { at: f.at, source: f.source, cutoffAt: f.cutoffAt || null });
  }
  return s;
}

export async function run(argv, log = console.log) {
  const a = { source: null, inputs: [], apply: false, phase: null, allowCount: false, app: DEFAULT_APP };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--source") a.source = argv[++i];
    else if (x === "--phase") a.phase = argv[++i];
    else if (x === "--apply") a.apply = true;
    else if (x === "--dry-run") a.apply = false;
    else if (x === "--allow-count-change") a.allowCount = true;
    else if (x === "--app-root") a.app = argv[++i];
    else if (x === "--help" || x === "-h") { log("uso: import_official.mjs --phase <fase> --source official|cbf-html|cbf-json ARQ [--apply] [--allow-count-change]"); return EXIT.OK; }
    else if (x.startsWith("--")) { log(`ERRO: opção desconhecida ${x}`); return EXIT.INVALID; }
    else a.inputs.push(x);
  }
  const dataPath = join(a.app, "js", "data.js"), cfgPath = join(a.app, "js", "config.js");
  const offDir = join(a.app, "data", "official");
  try {
    if (!["official", "cbf-html", "cbf-json"].includes(a.source)) throw new IntakeError(EXIT.INVALID, ["--source official|cbf-html|cbf-json é obrigatório"]);
    if (a.inputs.length !== 1) throw new IntakeError(EXIT.INVALID, ["exatamente 1 arquivo de fonte"]);
    const E = require(join(DEFAULT_APP, "js", "engine.js")); // código sempre do repo; dados de --app-root
    const DATA = loadGlobal(dataPath, "CDB2027_DATA"), CONFIG = loadGlobal(cfgPath, "CDB2027_CONFIG");
    const def = (DATA.phases || []).find(p => p.id === a.phase);
    if (!def) throw new IntakeError(EXIT.INVALID, [`--phase ${JSON.stringify(a.phase)} não existe (use ${DATA.phases.map(p => p.id).join(", ")})`]);
    let raw;
    try { raw = readFileSync(a.inputs[0], "utf8"); } catch (e) { throw new IntakeError(EXIT.FORMAT, [`não consegui ler ${a.inputs[0]}: ${e.message}`]); }
    const parse = t => { try { return JSON.parse(t); } catch (e) { throw new IntakeError(EXIT.FORMAT, [`JSON ilegível em ${a.inputs[0]}: ${e.message}`]); } };
    let ties, meta;
    if (a.source === "official") ({ ties, meta } = fromOfficial(parse(raw), a.phase));
    else {
      let games = a.source === "cbf-html" ? cbfGamesFromHtml(raw) : parse(raw);
      if (games && !Array.isArray(games)) games = games.data || games.jogos;
      ties = fromCbfGames(games, def);
      meta = { url: CBF_URL, at: new Date(statSync(a.inputs[0]).mtimeMs).toISOString() };
    }

    // validações além do motor
    const P = [], W = [];
    const legsAllowed = def.shape === "single" ? ["single"] : ["first", "second"];
    const near = iso => def.dates.some(d => Math.abs(new Date(iso).getTime() - new Date(`${d}T12:00:00-03:00`).getTime()) <= 7 * DAY);
    for (const t of ties) {
      for (const k of Object.keys(t.kickoffs || {})) if (!legsAllowed.includes(k)) P.push(`${t.id}: perna "${k}" não existe numa fase ${def.shape} (${def.id}) — R1`);
      for (const k of legsAllowed) {
        const iso = t.kickoffs && t.kickoffs[k];
        if (iso == null) { W.push(`${t.id}/${k}: sem horário (a fase só abre com kickoff — R2)`); continue; }
        if (!hasTz(iso)) { P.push(`${t.id}/${k}: kickoff ${JSON.stringify(iso)} inválido ou SEM FUSO`); continue; }
        const day = new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
        if (day < SEASON_FIRST || day > SEASON_LAST) P.push(`${t.id}/${k}: ${day} fora da temporada`);
        else if (!near(iso)) P.push(`${t.id}/${k}: ${day} longe das datas oficiais da ${def.name} (${def.dates.join(", ")})`);
      }
      for (const side of ["sideA", "sideB"]) if (typeof t[side] === "string" && !t[side].trim()) P.push(`${t.id}: ${side} vazio`);
    }
    if (ties.length !== def.expectedTies) {
      const msg = `${def.id}: ${ties.length} confrontos, o REC 2026 prevê ${def.expectedTies}`;
      if (a.allowCount) W.push(`${msg} (--allow-count-change: aceito; registre o REC 2027 em data.js)`); else P.push(`${msg} — se o REC 2027 mudou, rode com --allow-count-change e atualize expectedTies`);
    }
    const ids = ties.map(t => t.id), dupIds = ids.filter((x, i) => ids.indexOf(x) !== i);
    if (dupIds.length) P.push(`confronto repetido: ${[...new Set(dupIds)].join(", ")}`);
    if (P.length) throw new IntakeError(EXIT.INVALID, P);

    // arquivos atuais + o novo; validação pelo motor (as mesmas funções do admin)
    const oldFiles = {}, oldText = {};
    for (const p of DATA.phases) { const f = join(offDir, `${p.id}.json`); if (existsSync(f)) { oldText[p.id] = readFileSync(f, "utf8"); oldFiles[p.id] = JSON.parse(oldText[p.id]); } }
    const payload = { phaseId: a.phase, source: meta.url, at: meta.at, ties: ties.map(t => ({ id: t.id, sideA: t.sideA, sideB: t.sideB, kickoffs: t.kickoffs, ...(t.venues ? { venues: t.venues } : {}) })) };
    const newFiles = { ...clone(oldFiles), [a.phase]: payload };
    let sNew;
    try { sNew = buildState(E, DATA, newFiles); } catch (e) { throw new IntakeError(EXIT.INVALID, [`motor recusou: ${e.message}`]); }
    const cut = [];
    if (oldFiles[a.phase]) {
      let sOld = null;
      try { sOld = buildState(E, DATA, oldFiles); } catch { sOld = null; } // arquivo antigo inválido: sem prazo anterior a preservar
      const before = sOld && E.effectiveCutoffMs(sOld, CONFIG, a.phase), after = E.effectiveCutoffMs(sNew, CONFIG, a.phase);
      if (before != null && after != null && after > before) {
        payload.cutoffAt = new Date(before).toISOString();
        cut.push(`horário mais tarde — prazo MANTIDO em ${payload.cutoffAt} via cutoffAt (só antecipa, R3)`);
        sNew = buildState(E, DATA, newFiles);
      } else if (before != null && after != null && after < before) cut.push(`prazo ANTECIPADO ${new Date(before).toISOString()} -> ${new Date(after).toISOString()}`);
      if (oldFiles[a.phase].cutoffAt && !payload.cutoffAt) payload.cutoffAt = oldFiles[a.phase].cutoffAt; // prazo manual anterior nunca some
    }

    const text = dump(payload);
    const changed = text !== oldText[a.phase];
    log(`cdb2027 import (${a.source}) — ${def.name}: ${ties.length} confronto(s) ${def.shape}, fonte ${meta.url} (${meta.at})`);
    W.forEach(w => log(`  aviso: ${w}`));
    log(`data/official/${a.phase}.json: ${!changed ? "sem mudança" : oldText[a.phase] ? "ATUALIZADO" : "NOVO"}`);
    if (changed && oldText[a.phase]) {
      const A = oldText[a.phase].split("\n"), B = text.split("\n"), sa = new Set(A), sb = new Set(B);
      A.filter(l => !sb.has(l)).slice(0, 80).forEach(l => log(`  - ${l.trim()}`));
      B.filter(l => !sa.has(l)).slice(0, 80).forEach(l => log(`  + ${l.trim()}`));
    }
    cut.forEach(l => log(`prazo ${l}`));
    log("linhas para o admin (\"id;lado A;lado B;kickoff1;kickoff2\"):");
    payload.ties.forEach(t => { const ks = legsAllowed.map(k => (t.kickoffs || {})[k] || ""); log(`  ${t.id};${sideStr(t.sideA)};${sideStr(t.sideB)};${ks.join(";")}`); });
    if (!a.apply) { log(`DRY-RUN: nada gravado.${changed ? " Rode de novo com --apply para gravar." : ""}`); return EXIT.OK; }
    if (!changed) { log("APPLY: sem mudança — nenhum arquivo tocado."); return EXIT.OK; }
    mkdirSync(offDir, { recursive: true });
    writeAtomic(join(offDir, `${a.phase}.json`), text);
    log("APPLY: gravado. Registrar no admin e release: bolao/cdb2027/docs/DATA_INTAKE.md.");
    return EXIT.OK;
  } catch (e) {
    if (!(e instanceof IntakeError)) throw e;
    const label = { [EXIT.FORMAT]: "FORMATO NÃO RECONHECIDO (publicado mas formato mudou?)", [EXIT.REFUSED]: "RECUSADO", [EXIT.INVALID]: "FONTE INVÁLIDA" }[e.code];
    log(`${label} — nada gravado:`);
    e.problems.slice(0, 60).forEach(p => log(`  - ${p}`));
    return e.code;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) run(process.argv.slice(2)).then(c => process.exit(c));
