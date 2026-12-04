#!/usr/bin/env node
/**
 * import_official.mjs — Libertadores - 2027: recebe os dados OFICIAIS da CONMEBOL quando saírem
 * (vagas que faltam, sorteio dos grupos com os 96 jogos, sorteio das oitavas/chave, horários de
 * cada perna e da final).
 *
 * O BOLÃO COMEÇA NA FASE DE GRUPOS (decisão do Eduardo, 2026-12-03: "Inscrições na fase de grupos,
 * a gente começa na fase de grupos e não pré libertadores"). Sorteios/jogos das fases preliminares
 * (fase-1, fase-2, fase-3 da pré-Libertadores) podem vir no arquivo da CONMEBOL e são LIDOS, mas
 * IGNORADOS com aviso: nunca viram fase palpitável nem arquivo em data/official/. Eventos ESPN das
 * preliminares não casam com nenhum confronto importado e também são só aviso.
 *
 * Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
 * mas já deixe o framework pronto para receber quando sair." Contrato e runbook:
 * bolao/lib2027/docs/DATA_INTAKE.md.
 *
 * Modelo do app: o sorteio é REGISTRADO PELO OPERADOR (admin → "Registrar sorteio", JSON). Este
 * importador produz exatamente esse JSON, já validado pelas MESMAS funções do motor
 * (js/engine.js: registerDraw / registerGroupDraw / registerKnockoutDraw), e o versiona em
 * data/official/<fase>.json (proveniência no repo). As vagas vão direto para js/data.js
 * (`qualified[].club`).
 *
 * Fontes: --source official ARQ.json (contrato `lib2027.official.v1`, transcrito da CONMEBOL) |
 *         --source espn-file A.json… | --source espn-live [--dates …] (só HORÁRIOS de confrontos
 *         já importados; casamento pelo PAR de ids ESPN, nunca por nome).
 *
 * Valida: clube no catálogo (id ESPN), vaga existe, clube em duas vagas, confronto/jogo do motor
 * (número esperado, ids da fase, clube repetido, referência W: de fase anterior), formato da fase
 * (TWO_LEG = first/second; a final é SINGLE_MATCH = só `single` — lição R1), kickoff com fuso e
 * dentro da semana oficial da fase (±6 dias) e da temporada, clube sorteado tem de estar nas vagas.
 * Prazo: o kickoff só ANTECIPA (R3) — reimportar com horário mais tarde preserva o prazo anterior
 * via `cutoffAt` (o motor usa o mais cedo); na fase de grupos (sem `cutoffAt` por rodada no motor)
 * isso é RECUSADO e vira decisão do Eduardo.
 * `--dry-run` padrão sem escrita (R11); `--apply` idempotente. Sem e-mail, sem banco.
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
export const CONTRACT = "lib2027.official.v1";
const SEASON_FIRST = "2027-01-15", SEASON_LAST = "2027-11-30";
const DRAW_ORDER = ["grupos", "mata-mata"];
// Sorteios da pré-Libertadores: reconhecidos (não são "formato desconhecido"), mas fora do bolão.
export const PRELIM_DRAWS = ["fase-1", "fase-2", "fase-3", "preliminares"];
// `qualified[].entry` é FATO DO TORNEIO (onde o clube entra na Libertadores), não fase do bolão.
const ENTRY_STAGES = ["grupos", "fase-2", "fase-1"];
// FATO [WIKI-27]: 28 clubes diretos + os 4 vencedores da fase 3 da pré-Libertadores = 32 nos grupos.
const GROUP_CLUBS_FROM_PRELIM = 4;
const ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/scoreboard";
const ESPN_UA = "curl/8.7.1";
const EXIT = { OK: 0, INVALID: 2, FORMAT: 3, REFUSED: 4 };
const DAY = 86400e3;

class IntakeError extends Error { constructor(code, problems) { super(problems.join("; ")); this.code = code; this.problems = problems; } }
const clone = o => JSON.parse(JSON.stringify(o));
const loadGlobal = (file, name) => { const c = { window: {} }; vm.runInNewContext(readFileSync(file, "utf8"), c, { filename: file }); return c.window[name]; };
const hasTz = s => typeof s === "string" && /T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(new Date(s).getTime());
const dump = o => JSON.stringify(o, null, 2) + "\n";
function writeAtomic(p, text) { const t = `${p}.tmp-${process.pid}`; writeFileSync(t, text); renameSync(t, p); }

function phaseWeeks(DATA, phaseId) {
  if (phaseId === "grupos") return DATA.phases.filter(p => p.stage === "groups").flatMap(p => p.weeks);
  if (phaseId === "mata-mata") return DATA.phases.filter(p => p.stage === "knockout").flatMap(p => p.weeks);
  return (DATA.phases.find(p => p.id === phaseId) || {}).weeks || [];
}
function nearWeek(iso, weeks) {
  const t = new Date(iso).getTime();
  return weeks.some(w => Math.abs(t - new Date(`${w}T12:00:00-03:00`).getTime()) <= 6 * DAY);
}
function kickoffsOf(phaseId, payload) {
  const out = [];
  if (phaseId === "grupos") for (const m of payload.matches || []) out.push([m.id, m.kickoff, `grupos-${m.round}`]);
  else {
    for (const t of payload.ties || []) for (const [leg, l] of Object.entries(t.legs || {})) out.push([`${t.id}/${leg}`, l && l.kickoff, phaseId]);
    for (const [id, legs] of Object.entries(payload.kickoffs || {})) for (const [leg, l] of Object.entries(legs || {})) out.push([`${id}/${leg}`, l && l.kickoff, phaseId]);
  }
  return out;
}

// Aplica os payloads em ordem de calendário com as funções do motor (as mesmas do admin).
function buildState(E, DATA, files) {
  let s = E.emptyState();
  for (const id of DRAW_ORDER) {
    const p = files[id];
    if (!p) continue;
    if (id === "grupos") s = E.registerGroupDraw(s, DATA, clone(p));
    else if (id === "mata-mata") s = E.registerKnockoutDraw(s, DATA, clone(p));
    else s = E.registerDraw(s, DATA, id, clone(p));
  }
  return s;
}
const phasesOfFile = (DATA, id) => id === "grupos" ? DATA.phases.filter(p => p.stage === "groups").map(p => p.id)
  : id === "mata-mata" ? DATA.phases.filter(p => p.stage === "knockout").map(p => p.id) : [id];

function fromOfficial(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new IntakeError(EXIT.FORMAT, ["arquivo não é objeto JSON"]);
  if (!("qualified" in doc) && !("draws" in doc)) throw new IntakeError(EXIT.FORMAT, ["sem `qualified` nem `draws` — publicado mas formato mudou?"]);
  const p = [];
  if (doc.contract !== CONTRACT) p.push(`\`contract\` deve ser "${CONTRACT}", veio ${JSON.stringify(doc.contract)}`);
  if (!doc.source || !doc.source.url || !doc.source.retrievedAt) p.push("`source.url` e `source.retrievedAt` são obrigatórios (proveniência)");
  const unknown = Object.keys(doc.draws || {}).filter(k => !DRAW_ORDER.includes(k) && !PRELIM_DRAWS.includes(k));
  if (unknown.length) p.push(`sorteio(s) desconhecido(s): ${unknown.join(", ")} (use ${DRAW_ORDER.join(", ")})`);
  if (p.length) throw new IntakeError(EXIT.INVALID, p);
  return doc;
}

export async function run(argv, log = console.log) {
  const a = { source: null, inputs: [], apply: false, dates: null, app: DEFAULT_APP };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--source") a.source = argv[++i];
    else if (x === "--apply") a.apply = true;
    else if (x === "--dry-run") a.apply = false;
    else if (x === "--dates") a.dates = argv[++i].split(",");
    else if (x === "--app-root") a.app = argv[++i];
    else if (x === "--help" || x === "-h") { log("uso: import_official.mjs --source official|espn-file|espn-live [ARQ...] [--apply] [--dates AAAAMMDD,...]"); return EXIT.OK; }
    else if (x.startsWith("--")) { log(`ERRO: opção desconhecida ${x}`); return EXIT.INVALID; }
    else a.inputs.push(x);
  }
  const dataPath = join(a.app, "js", "data.js"), cfgPath = join(a.app, "js", "config.js");
  const offDir = join(a.app, "data", "official");
  try {
    if (!["official", "espn-file", "espn-live"].includes(a.source)) throw new IntakeError(EXIT.INVALID, ["--source official|espn-file|espn-live é obrigatório"]);
    const E = require(join(a.app, "js", "engine.js"));
    const dataSrc = readFileSync(dataPath, "utf8");
    const DATA = loadGlobal(dataPath, "BOLAO_DATA"), CONFIG = loadGlobal(cfgPath, "BOLAO_CONFIG");
    const readJson = f => { try { return JSON.parse(readFileSync(f, "utf8")); } catch (e) { throw new IntakeError(EXIT.FORMAT, [`não consegui ler JSON de ${f}: ${e.message}`]); } };
    const oldFiles = {}, oldText = {};
    for (const id of DRAW_ORDER) { const f = join(offDir, `${id}.json`); if (existsSync(f)) { oldText[id] = readFileSync(f, "utf8"); oldFiles[id] = JSON.parse(oldText[id]); } }
    const newFiles = clone(oldFiles);
    const P = [], W = [];
    let D = clone(DATA), meta;

    if (a.source === "official") {
      if (a.inputs.length !== 1) throw new IntakeError(EXIT.INVALID, ["--source official recebe exatamente 1 arquivo"]);
      const doc = fromOfficial(readJson(a.inputs[0]));
      meta = { url: doc.source.url, at: doc.source.retrievedAt };
      // 1) vagas
      const seenClub = new Map();
      for (const [i, q] of (doc.qualified || []).entries()) {
        const slot = D.qualified.find(s => s.slot === q.slot);
        if (!slot) { P.push(`qualified[${i}]: vaga ${JSON.stringify(q.slot)} não existe em data.js`); continue; }
        const club = q.club == null ? null : String(q.club);
        if (club && !D.clubs[club]) { P.push(`${q.slot}: clube ${club} fora do catálogo (cadastre em data.js \`clubs\` com o id ESPN e o nome pt-BR)`); continue; }
        if (q.entry && !ENTRY_STAGES.includes(q.entry)) P.push(`${q.slot}: fase de entrada ${JSON.stringify(q.entry)} inválida (use ${ENTRY_STAGES.join(", ")})`);
        if (slot.club && club && slot.club !== club) W.push(`${q.slot}: clube ${slot.club} -> ${club} (troca de vaga)`);
        slot.club = club; if (q.entry) slot.entry = q.entry;
        if (club) { slot.status = "FATO"; delete slot.candidates; }
      }
      for (const s of D.qualified) if (s.club) { if (seenClub.has(s.club)) P.push(`clube ${s.club} (${D.clubs[s.club] ? D.clubs[s.club].name : "?"}) em duas vagas: ${seenClub.get(s.club)} e ${s.slot}`); else seenClub.set(s.club, s.slot); }
      // 2) sorteios
      for (const [id, raw] of Object.entries(doc.draws || {})) {
        if (PRELIM_DRAWS.includes(id)) {
          const n = (raw && (raw.ties || raw.matches) || []).length;
          W.push(`${id}: sorteio da pré-Libertadores lido (${n} confronto(s)) e IGNORADO — o bolão começa na fase de grupos (decisão 2026-12-03)`);
          continue;
        }
        const payload = { source: meta.url, at: meta.at, ...clone(raw) };
        delete payload.contract;
        // R1 explícito: formato de pernas por fase
        if (id !== "grupos") {
          const fmtOf = tieId => (D.phases.find(p => (p.tieIds || []).includes(tieId)) || {}).format;
          const legCheck = (tieId, legs) => {
            const fmt = fmtOf(tieId), allowed = fmt === "SINGLE_MATCH" ? ["single"] : ["first", "second"];
            for (const k of Object.keys(legs || {})) if (!allowed.includes(k)) P.push(`${tieId}: perna "${k}" não existe em ${fmt} (permitidas: ${allowed.join(", ")}) — R1`);
          };
          for (const t of payload.ties || []) legCheck(t.id, t.legs);
          for (const [tid, legs] of Object.entries(payload.kickoffs || {})) legCheck(tid, legs);
        }
        for (const [where, k, ph] of kickoffsOf(id, payload)) {
          if (k == null) continue;
          if (!hasTz(k)) { P.push(`${where}: kickoff ${JSON.stringify(k)} inválido ou SEM FUSO`); continue; }
          const day = new Date(new Date(k).getTime() - 3 * 3600e3).toISOString().slice(0, 10);
          if (day < SEASON_FIRST || day > SEASON_LAST) P.push(`${where}: ${day} fora da temporada ${SEASON_FIRST}..${SEASON_LAST}`);
          else if (!nearWeek(k, id === "grupos" ? phaseWeeks(D, ph) : phaseWeeks(D, id))) P.push(`${where}: ${day} fora das semanas oficiais da fase (${(id === "grupos" ? phaseWeeks(D, ph) : phaseWeeks(D, id)).join(", ")})`);
        }
        const vagas = new Set(D.qualified.filter(s => s.club).map(s => s.club));
        const drawn = id === "grupos" ? Object.values(payload.groups || {}).flat() : (payload.ties || []).flatMap(t => [t.teamA, t.teamB]);
        const entryOf = new Map(D.qualified.filter(s => s.club).map(s => [s.club, s.entry]));
        for (const c of drawn.filter(Boolean).map(String)) {
          if (!vagas.has(c)) P.push(`${id}: clube ${c} sorteado sem estar em nenhuma vaga (\`qualified\`)`);
        }
        if (id === "grupos") {
          const fromPrelim = drawn.filter(Boolean).map(String).filter(c => vagas.has(c) && entryOf.get(c) !== "grupos");
          if (fromPrelim.length !== GROUP_CLUBS_FROM_PRELIM) P.push(`grupos: ${fromPrelim.length} clube(s) com entrada na pré-Libertadores (esperado ${GROUP_CLUBS_FROM_PRELIM}: os vencedores da fase 3)`);
        }
        newFiles[id] = payload;
      }
    } else {
      const payloads = a.source === "espn-file" ? (a.inputs.length ? a.inputs.map(readJson) : (() => { throw new IntakeError(EXIT.INVALID, ["--source espn-file precisa de 1+ arquivos"]); })())
        : await espnLive(a.dates);
      meta = { url: ESPN_SCOREBOARD, at: a.source === "espn-file" ? new Date(Math.max(...a.inputs.map(f => statSync(f).mtimeMs))).toISOString() : new Date().toISOString() };
      if (!Object.keys(newFiles).length) throw new IntakeError(EXIT.REFUSED, ["nenhum sorteio importado ainda — a ESPN só completa HORÁRIOS de confrontos já importados do arquivo oficial"]);
      let n = 0;
      for (const [pi, d] of payloads.entries()) {
        if (!d || !Array.isArray(d.events)) throw new IntakeError(EXIT.FORMAT, [`payload ESPN #${pi + 1} sem events[] (formato mudou?)`]);
        for (const ev of d.events) {
          const comp = (ev.competitions || [])[0];
          const cs = comp && comp.competitors;
          if (!comp || !Array.isArray(cs) || cs.length < 2) throw new IntakeError(EXIT.FORMAT, [`evento ESPN ${ev.id} sem competitors`]);
          const state = ((comp.status || {}).type || {}).state;
          if (state && state !== "pre") { P.push(`evento ESPN ${ev.id} já ${state} — o importador só recebe calendário`); continue; }
          const ids = cs.map(c => String((c.team || {}).id)).sort().join("|");
          const home = String((cs.find(c => c.homeAway === "home") || {}).team?.id || "");
          const kick = comp.date || ev.date;
          if (!hasTz(kick.length === 17 ? kick.replace("Z", ":00Z") : kick)) { P.push(`evento ESPN ${ev.id}: data ${kick} inválida`); continue; }
          const iso = new Date(kick).toISOString();
          let hit = false;
          for (const id of DRAW_ORDER) {
            const f = newFiles[id]; if (!f) continue;
            if (id === "grupos") {
              // Grupos: turno e returno têm o MESMO par de clubes — casa pelo par ORDENADO (mandante
              // ESPN = mandante do jogo), senão um evento gravaria o horário nos dois jogos.
              for (const m of f.matches || []) if ([String(m.home), String(m.away)].sort().join("|") === ids && String(m.home) === home) { if (m.kickoff !== iso) { m.kickoff = iso; n++; } hit = true; }
            } else for (const t of f.ties || []) {
              if (!t.teamA || !t.teamB || [String(t.teamA), String(t.teamB)].sort().join("|") !== ids) continue;
              const ph = D.phases.find(p => p.id === id);
              const leg = ph.format === "SINGLE_MATCH" ? "single" : (home === String(t.teamA) ? "first" : "second");
              t.legs = t.legs || {}; t.legs[leg] = { ...(t.legs[leg] || {}), kickoff: iso, home: home === String(t.teamA) ? "A" : "B" };
              n++; hit = true;
            }
          }
          if (!hit) W.push(`evento ESPN ${ev.id} (${ids}) não casa com nenhum confronto importado — ignorado`);
        }
      }
      log(`ESPN: ${n} horário(s) casados pelo par de ids`);
    }

    // 3) validação pelo motor (as MESMAS funções do admin), em ordem de calendário
    let sNew = null, sOld = null;
    if (!P.length) {
      try { sNew = buildState(E, D, newFiles); } catch (e) { P.push(`motor recusou: ${e.message}`); }
      try { sOld = Object.keys(oldFiles).length ? buildState(E, DATA, oldFiles) : null; } catch { sOld = null; } // arquivo antigo inválido: sem baseline de prazo (comentado: nada a preservar)
    }
    // 4) prazo só antecipa (R3)
    const cutLines = [];
    if (sNew && sOld) {
      for (const id of Object.keys(oldFiles)) {
        for (const ph of phasesOfFile(DATA, id)) {
          const before = E.effectiveCutoffMs(sOld, DATA, CONFIG, ph), after = E.effectiveCutoffMs(sNew, D, CONFIG, ph);
          if (before == null || after == null || after <= before) { if (before != null && after != null && after < before) cutLines.push(`${ph}: prazo ANTECIPADO ${new Date(before).toISOString()} -> ${new Date(after).toISOString()}`); continue; }
          if (id === "grupos") P.push(`${ph}: o novo horário ADIARIA o prazo (${new Date(before).toISOString()} -> ${new Date(after).toISOString()}); na fase de grupos isso exige decisão do Eduardo (R3)`);
          else if (id === "mata-mata" && ph !== "oitavas") continue; // a chave trava no prazo das oitavas (drawFixesPath)
          else { newFiles[id].cutoffAt = new Date(before).toISOString(); cutLines.push(`${ph}: horário mais tarde — prazo MANTIDO em ${new Date(before).toISOString()} via cutoffAt (só antecipa, R3)`); }
        }
      }
      try { sNew = buildState(E, D, newFiles); } catch (e) { P.push(`motor recusou: ${e.message}`); }
    }
    if (P.length) throw new IntakeError(EXIT.INVALID, P);

    // 5) serialização + diff
    const slotLine = s => `    { ${Object.entries(s).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")} },`;
    let newData = dataSrc;
    for (const s of D.qualified) {
      const old = DATA.qualified.find(o => o.slot === s.slot);
      if (JSON.stringify(old) === JSON.stringify(s)) continue;
      const re = new RegExp(`^    \\{ slot: "${s.slot}",.*\\},$`, "m");
      if (!re.test(newData)) throw new IntakeError(EXIT.INVALID, [`data.js: linha da vaga ${s.slot} não encontrada — formato do arquivo mudou`]);
      newData = newData.replace(re, () => slotLine(s));
    }
    const fileChanges = DRAW_ORDER.filter(id => newFiles[id] && dump(newFiles[id]) !== oldText[id]);
    log(`lib2027 import (${a.source}) — fonte ${meta.url} (${meta.at})`);
    W.forEach(w => log(`  aviso: ${w}`));
    log(`js/data.js: ${newData === dataSrc ? "sem mudança" : "alterado"}`);
    if (newData !== dataSrc) { const A = dataSrc.split("\n"), B = newData.split("\n"); A.forEach((l, i) => { if (l !== B[i]) log(`  - ${l.trim()}\n  + ${B[i].trim()}`); }); }
    for (const id of DRAW_ORDER) {
      if (!newFiles[id]) continue;
      if (!fileChanges.includes(id)) { log(`data/official/${id}.json: sem mudança`); continue; }
      const f = newFiles[id];
      const n = id === "grupos" ? `${Object.keys(f.groups || {}).length} grupos, ${(f.matches || []).length} jogos` : `${(f.ties || []).length} confrontos`;
      const ks = kickoffsOf(id, f).filter(k => k[1]).length;
      log(`data/official/${id}.json: ${oldText[id] ? "ATUALIZADO" : "NOVO"} — ${n}, ${ks} horário(s)`);
      if (oldText[id]) { const A = oldText[id].split("\n"), B = dump(f).split("\n"); const sa = new Set(A), sb = new Set(B); A.filter(l => !sb.has(l)).slice(0, 80).forEach(l => log(`  - ${l.trim()}`)); B.filter(l => !sa.has(l)).slice(0, 80).forEach(l => log(`  + ${l.trim()}`)); }
    }
    cutLines.forEach(l => log(`prazo ${l}`));
    const changed = newData !== dataSrc || fileChanges.length > 0;
    if (!a.apply) { log(`DRY-RUN: nada gravado.${changed ? " Rode de novo com --apply para gravar." : ""}`); return EXIT.OK; }
    if (!changed) { log("APPLY: sem mudança — nenhum arquivo tocado."); return EXIT.OK; }
    if (fileChanges.length) mkdirSync(offDir, { recursive: true });
    for (const id of fileChanges) writeAtomic(join(offDir, `${id}.json`), dump(newFiles[id]));
    if (newData !== dataSrc) writeAtomic(dataPath, newData);
    const back = loadGlobal(dataPath, "BOLAO_DATA");
    if (JSON.stringify(back.qualified) !== JSON.stringify(D.qualified)) {
      writeAtomic(dataPath, dataSrc);
      throw new IntakeError(EXIT.INVALID, ["autoverificação falhou: data.js gravado não reproduz as vagas pretendidas — desfeito"]);
    }
    log("APPLY: gravado. Registrar no admin e release: bolao/lib2027/docs/DATA_INTAKE.md.");
    return EXIT.OK;
  } catch (e) {
    if (!(e instanceof IntakeError)) throw e;
    const label = { [EXIT.FORMAT]: "FORMATO NÃO RECONHECIDO (publicado mas formato mudou?)", [EXIT.REFUSED]: "RECUSADO", [EXIT.INVALID]: "FONTE INVÁLIDA" }[e.code];
    log(`${label} — nada gravado:`);
    e.problems.slice(0, 60).forEach(p => log(`  - ${p}`));
    return e.code;
  }
}

async function espnLive(dates) {
  const get = async url => {
    let back = 2000;
    for (let i = 0; i < 3; i++) {
      try { const r = await fetch(url, { headers: { "User-Agent": ESPN_UA } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
      catch (e) { if (i === 2) throw new IntakeError(EXIT.FORMAT, [`ESPN não respondeu ${url}: ${e.message}`]); await new Promise(r => setTimeout(r, back)); back *= 2; }
    }
  };
  if (!dates) throw new IntakeError(EXIT.INVALID, ["--source espn-live precisa de --dates AAAAMMDD,… (os dias da fase)"]);
  const out = [];
  for (const d of dates) { out.push(await get(`${ESPN_SCOREBOARD}?dates=${d}`)); await new Promise(r => setTimeout(r, 1000)); }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) run(process.argv.slice(2)).then(c => process.exit(c));
