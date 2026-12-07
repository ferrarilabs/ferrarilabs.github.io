#!/usr/bin/env node
/**
 * import_official.mjs — Copa do Mundo Feminina - 2027: recebe os dados OFICIAIS da FIFA quando
 * saírem (sorteio de 11/12/2026, horários, classificadas da repescagem, 16 classificadas).
 *
 * Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
 * mas já deixe o framework pronto para receber quando sair." Contrato e runbook:
 * bolao/copafem2027/docs/DATA_INTAKE.md.
 *
 * Fontes (uma por execução):
 *   --source official ARQ.json   arquivo transcrito da FIFA no contrato `copafem2027.official.v1`
 *   --source espn-file A.json…   payload(s) salvos do scoreboard ESPN `fifa.wwc` (horários + confrontos)
 *   --source espn-live [--dates 20270624,…]  leitura pública da ESPN, uma consulta por dia
 *
 * Valida ANTES de gravar: seleção existe (DATA.flags) ou é marcador de repescagem ("Play-off N"),
 * nenhuma seleção duas vezes, Brasil em A1, posições do jogo pertencem ao grupo, cada rodada do
 * grupo usa as 4 posições uma vez, 6 confrontos distintos por grupo, mata-mata SEMPRE jogo único
 * (lição R1: `two_leg` recusado), datas dentro da Copa (24/06–25/07/2027), horário HH:MM,
 * classificadas 1A..2H coerentes com os grupos. Prazo ÚNICO (`stages.groupCutoffIso`) = kickoff da
 * abertura − 1h, e SÓ ANTECIPA (lição R3). Desde a v0.4 (decisão de 2026-12-03, "palpites totais,
 * sem abrir dessa vez") não existe prazo do mata-mata: o horário do M49 é só dado de exibição.
 *
 * `--dry-run` (padrão) imprime o diff e não grava (R11); `--apply` grava js/data.js e js/config.js;
 * rodar de novo com a mesma fonte = "sem mudança" (idempotente). Depois de gravar, relê o data.js
 * e confere que ele carrega exatamente o objeto pretendido (se não, desfaz e falha).
 * Nunca manda e-mail, nunca fala com banco, nunca toca outro app.
 *
 * Saída: 0 ok · 2 fonte inválida · 3 formato não reconhecido ("publicado mas formato mudou") ·
 * 4 recusado por proteção. Em 2/3/4 nada é gravado.
 */
import { readFileSync, writeFileSync, renameSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const AQUI = dirname(fileURLToPath(import.meta.url));
const DEFAULT_APP = resolve(AQUI, "..");
export const CONTRACT = "copafem2027.official.v1";
const FIRST_DAY = "2027-06-24", GROUP_LAST = "2027-07-08", KO_FIRST = "2027-07-10", LAST_DAY = "2027-07-25";
const GROUPS = "ABCDEFGH".split("");
const SEED_KEYS = GROUPS.flatMap(g => [`1${g}`, `2${g}`]);
const PLAYOFF_RE = /^Play-off \d$/;
const ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard";
const ESPN_UA = "curl/8.7.1"; // a ESPN recusa UA de navegador falsificado (bolao/shared/scripts/espn_provider.py)
// Nomes que a ESPN/FIFA usam e o app não (o app usa os nomes de DATA.flags).
const DEFAULT_ALIASES = { "USA": "United States", "Korea Republic": "South Korea", "Korea DPR": "North Korea", "DPR Korea": "North Korea",
  "China PR": "China", "Ireland": "Republic of Ireland", "Brasil": "Brazil", "Côte d'Ivoire": "Ivory Coast" };
// Cidade-sede -> código de DATA.venues (a Arena Pernambuco fica em São Lourenço da Mata).
const CITY_TO_VENUE = { "rio de janeiro": "RIO", "sao paulo": "SAO", "brasilia": "BSB", "belo horizonte": "BHZ",
  "fortaleza": "FOR", "porto alegre": "POA", "salvador": "SSA", "recife": "REC", "sao lourenco da mata": "REC" };
const EXIT = { OK: 0, INVALID: 2, FORMAT: 3, REFUSED: 4 };

class IntakeError extends Error {
  constructor(code, problems) { super(problems.join("; ")); this.code = code; this.problems = problems; }
}

const fold = s => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function loadGlobal(file, name) {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(file, "utf8"), ctx, { filename: file });
  return ctx.window[name];
}

// ─── fontes -> pacote canônico { draw?, qualified?, pendingSlots?, schedule?, officialSeeds? } ──
function fromOfficial(doc) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new IntakeError(EXIT.FORMAT, ["arquivo não é um objeto JSON"]);
  const known = ["draw", "qualified", "pendingSlots", "schedule", "officialSeeds"];
  if (!known.some(k => k in doc)) throw new IntakeError(EXIT.FORMAT, [`nenhum conjunto conhecido (${known.join(", ")}) — publicado mas formato mudou?`]);
  const p = [];
  if (doc.contract !== CONTRACT) p.push(`\`contract\` deve ser "${CONTRACT}", veio ${JSON.stringify(doc.contract)}`);
  if (!doc.source || !doc.source.url || !doc.source.retrievedAt) p.push("`source.url` e `source.retrievedAt` são obrigatórios (proveniência)");
  if (p.length) throw new IntakeError(EXIT.INVALID, p);
  return { pkg: doc, meta: { provider: "fifa", url: doc.source.url, retrievedAt: doc.source.retrievedAt } };
}

function fromEspn(payloads, DATA, aliases) {
  const byDayVenue = new Map();
  for (const m of [...DATA.groupMatches, ...DATA.knockoutMatches]) {
    const k = `${m.date}|${m.venue}`;
    if (byDayVenue.has(k)) throw new IntakeError(EXIT.INVALID, [`data.js: dois jogos em ${k} — casamento por data+sede impossível`]);
    byDayVenue.set(k, m);
  }
  const groupMatches = [], knockoutMatches = [], seen = new Set();
  payloads.forEach((data, i) => {
    if (!data || !Array.isArray(data.events)) throw new IntakeError(EXIT.FORMAT, [`payload ESPN #${i + 1} sem events[] (formato mudou?)`]);
    for (const ev of data.events) {
      const comp = ev && Array.isArray(ev.competitions) ? ev.competitions[0] : null;
      const cs = comp && Array.isArray(comp.competitors) ? comp.competitors : null;
      const home = cs && cs.find(c => c.homeAway === "home"), away = cs && cs.find(c => c.homeAway === "away");
      if (!comp || !home || !away) throw new IntakeError(EXIT.FORMAT, [`evento ESPN ${ev && ev.id} sem competitions[0]/mandante/visitante`]);
      if (seen.has(ev.id)) continue;
      seen.add(ev.id);
      const kick = new Date(comp.date || ev.date);
      if (Number.isNaN(kick.getTime())) throw new IntakeError(EXIT.INVALID, [`evento ESPN ${ev.id}: data inválida ${comp.date}`]);
      const brt = new Date(kick.getTime() - 3 * 3600e3).toISOString();
      const date = brt.slice(0, 10), timeBRT = brt.slice(11, 16);
      const v = comp.venue || {};
      const venue = CITY_TO_VENUE[fold((v.address || {}).city)];
      if (!venue) throw new IntakeError(EXIT.INVALID, [`evento ESPN ${ev.id}: sede ${JSON.stringify(v.fullName)} / ${JSON.stringify((v.address || {}).city)} não é sede da Copa 2027`]);
      const m = byDayVenue.get(`${date}|${venue}`);
      if (!m) throw new IntakeError(EXIT.INVALID, [`evento ESPN ${ev.id}: nenhum jogo do calendário FIFA em ${date} (${venue})`]);
      const state = ((comp.status || {}).type || {}).state;
      const nm = t => { const n = (t.team || {}).displayName; return aliases[n] || n; };
      if (m.group) groupMatches.push({ id: m.id, date, venue, timeBRT, homeTeam: nm(home), awayTeam: nm(away), espnId: ev.id, espnState: state });
      else knockoutMatches.push({ id: m.id, date, venue, timeBRT, espnId: ev.id, espnState: state });
    }
  });
  return { pkg: { schedule: { groupMatches, knockoutMatches } }, meta: { provider: "espn", url: ESPN_SCOREBOARD, retrievedAt: null } };
}

// ─── aplicar + validar ─────────────────────────────────────────────────────────────────────
function applyPackage(DATA, CONFIG, pkg, opts) {
  const D = clone(DATA), P = [], W = [];
  const isTeam = t => typeof t === "string" && Object.prototype.hasOwnProperty.call(D.flags, t);
  const alias = t => (typeof t === "string" && opts.aliases[t]) || t;
  const inDay = (d, a, b) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= a && d <= b;

  // 1) sorteio
  if (pkg.draw !== undefined) {
    const g = pkg.draw && pkg.draw.groups;
    if (!g || typeof g !== "object") P.push("`draw.groups` ausente");
    else {
      for (const L of GROUPS) {
        const row = g[L];
        if (!Array.isArray(row) || row.length !== 4) { P.push(`grupo ${L}: precisa de 4 posições, veio ${JSON.stringify(row)}`); continue; }
        D.groups[L] = row.map(t => (t === null ? null : alias(t)));
        D.groups[L].forEach((t, i) => {
          if (t !== null && !isTeam(t) && !PLAYOFF_RE.test(t))
            P.push(`${L}${i + 1}: ${JSON.stringify(t)} não existe em DATA.flags (seleção errada, falta --alias, ou bandeira nova a cadastrar à mão)`);
        });
      }
      const extra = Object.keys(g).filter(k => !GROUPS.includes(k));
      if (extra.length) P.push(`grupos desconhecidos: ${extra.join(", ")}`);
    }
  }
  // 2) classificadas (repescagens) e vagas pendentes
  if (pkg.qualified !== undefined) {
    if (!Array.isArray(pkg.qualified)) P.push("`qualified` não é lista");
    else {
      D.qualified = pkg.qualified.map(q => ({ ...q, team: alias(q && q.team) }));
      D.qualified.forEach((q, i) => {
        if (!isTeam(q.team)) P.push(`qualified[${i}]: ${JSON.stringify(q.team)} não existe em DATA.flags`);
        if (!["CONMEBOL", "UEFA", "CONCACAF", "AFC", "CAF", "OFC"].includes(q.conf)) P.push(`qualified[${i}]: confederação ${JSON.stringify(q.conf)} inválida`);
      });
      if (D.qualified.length > D.format.teams) P.push(`${D.qualified.length} classificadas > ${D.format.teams}`);
      const lost = DATA.qualified.filter(o => !D.qualified.some(q => q.team === o.team)).map(o => o.team);
      if (lost.length) P.push(`classificada(s) sumiram da lista: ${lost.join(", ")} — a fonte está incompleta?`);
    }
  }
  if (pkg.pendingSlots !== undefined) {
    const ps = pkg.pendingSlots;
    if (!ps || typeof ps !== "object" || Object.values(ps).some(n => !Number.isInteger(n) || n < 0)) P.push("`pendingSlots` deve ser { chave: inteiro ≥ 0 }");
    else D.pendingSlots = ps;
  }
  if (D.qualified.length + Object.values(D.pendingSlots).reduce((a, b) => a + b, 0) !== D.format.teams)
    P.push(`classificadas (${D.qualified.length}) + vagas pendentes (${Object.values(D.pendingSlots).reduce((a, b) => a + b, 0)}) ≠ ${D.format.teams}`);

  // seleções no sorteio: únicas, Brasil em A1, todas classificadas
  const drawn = GROUPS.flatMap(L => D.groups[L]).filter(t => t !== null);
  const dupT = [...new Set(drawn.filter((t, i) => drawn.indexOf(t) !== i))];
  if (dupT.length) P.push(`seleção sorteada duas vezes: ${dupT.join(", ")}`);
  if (D.groups.A[0] !== "Brazil") P.push(`A1 tem de ser Brazil (país-sede, fixado pela FIFA), veio ${JSON.stringify(D.groups.A[0])}`);
  const qset = new Set(D.qualified.map(q => q.team));
  const notQ = drawn.filter(t => isTeam(t) && !qset.has(t));
  if (notQ.length) P.push(`sorteada(s) sem estar em \`qualified\`: ${notQ.join(", ")}`);
  const posOf = t => { for (const L of GROUPS) { const i = D.groups[L].indexOf(t); if (i >= 0) return `${L}${i + 1}`; } return null; };

  // 3) calendário: confrontos, datas, sedes, horários
  const sch = pkg.schedule;
  if (sch !== undefined) {
    if (!sch || typeof sch !== "object") P.push("`schedule` não é objeto");
    const gmById = Object.fromEntries(D.groupMatches.map(m => [m.id, m]));
    const koById = Object.fromEntries(D.knockoutMatches.map(m => [m.id, m]));
    const seenIds = new Set();
    for (const s of (sch && sch.groupMatches) || []) {
      const m = gmById[s.id];
      if (!m) { P.push(`jogo de grupo ${JSON.stringify(s.id)} não existe (ids A-1..H-6 são as chaves dos palpites)`); continue; }
      if (seenIds.has(s.id)) { P.push(`jogo ${s.id} duas vezes na fonte`); continue; }
      seenIds.add(s.id);
      if (s.espnState && s.espnState !== "pre") P.push(`${s.id}: jogo ESPN ${s.espnId} já ${s.espnState} — o importador só recebe calendário`);
      if (s.shape !== undefined && s.shape !== "single") P.push(`${s.id}: forma ${JSON.stringify(s.shape)} — jogo de grupo é único (R1)`);
      if (s.date !== undefined) { if (!inDay(s.date, FIRST_DAY, GROUP_LAST)) P.push(`${s.id}: data ${s.date} fora da fase de grupos ${FIRST_DAY}..${GROUP_LAST}`); else m.date = s.date; }
      if (s.venue !== undefined) { if (!D.venues[s.venue]) P.push(`${s.id}: sede ${JSON.stringify(s.venue)} não existe em DATA.venues`); else m.venue = s.venue; }
      if (s.timeBRT !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.timeBRT)) P.push(`${s.id}: horário ${JSON.stringify(s.timeBRT)} não é HH:MM (Brasília)`); else m.timeBRT = s.timeBRT; }
      let a = s.a, b = s.b;
      if (s.homeTeam !== undefined) { // ESPN: confronto pelos nomes -> posições do sorteio
        a = posOf(s.homeTeam); b = posOf(s.awayTeam);
        if (!a || !b) { P.push(`${s.id}: ${s.homeTeam} × ${s.awayTeam} não estão no sorteio (importe o sorteio antes)`); continue; }
      }
      if (a !== undefined || b !== undefined) {
        if (![a, b].every(x => typeof x === "string" && x[0] === m.group && /^[A-H][1-4]$/.test(x)) || a === b) {
          P.push(`${s.id}: posições ${a}×${b} não são duas posições distintas do grupo ${m.group}`); continue;
        }
        const swappedOnly = a === m.b && b === m.a;
        if (!swappedOnly && (a !== m.a || b !== m.b)) W.push(`${s.id}: confronto ${m.a}×${m.b} -> ${a}×${b} (MUDA o significado dos palpites desse id)`);
        if (swappedOnly) W.push(`${s.id}: mando invertido ${m.a}×${m.b} -> ${a}×${b} (placar do palpite é lido por posição a/b)`);
        if ((a !== m.a || b !== m.b) && CONFIG.preview !== true) P.push(`${s.id}: mudar confronto/mando depois de publicado é proibido (palpites existentes perderiam o sentido)`);
        m.a = a; m.b = b;
        delete m.pairingTbc;
      } else if (s.confirmed === true) delete m.pairingTbc;
    }
    for (const s of (sch && sch.knockoutMatches) || []) {
      const m = koById[s.id];
      if (!m) { P.push(`jogo de mata-mata ${JSON.stringify(s.id)} não existe (49..64)`); continue; }
      if (s.espnState && s.espnState !== "pre") P.push(`M${s.id}: jogo ESPN ${s.espnId} já ${s.espnState}`);
      if ((s.shape !== undefined && s.shape !== "single") || (s.legs !== undefined && s.legs !== 1))
        P.push(`M${s.id}: forma ${JSON.stringify(s.shape)}/legs=${JSON.stringify(s.legs)} — na Copa todo mata-mata é jogo único (R1)`);
      if ((s.a !== undefined && s.a !== m.a) || (s.b !== undefined && s.b !== m.b)) P.push(`M${s.id}: a chave FIFA é fixa (${m.a}×${m.b}); a fonte diz ${s.a}×${s.b}`);
      if (s.date !== undefined) { if (!inDay(s.date, KO_FIRST, LAST_DAY)) P.push(`M${s.id}: data ${s.date} fora do mata-mata ${KO_FIRST}..${LAST_DAY}`); else m.date = s.date; }
      if (s.venue !== undefined) { if (!D.venues[s.venue]) P.push(`M${s.id}: sede ${JSON.stringify(s.venue)} inexistente`); else m.venue = s.venue; }
      if (s.timeBRT !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.timeBRT)) P.push(`M${s.id}: horário ${JSON.stringify(s.timeBRT)} não é HH:MM`); else m.timeBRT = s.timeBRT; }
    }
    // integridade de cada grupo depois de aplicar
    for (const L of GROUPS) {
      const ms = D.groupMatches.filter(m => m.group === L);
      const pairs = ms.map(m => [m.a, m.b].sort().join("-"));
      const dupP = pairs.filter((p, i) => pairs.indexOf(p) !== i);
      if (dupP.length) P.push(`grupo ${L}: confronto repetido ${[...new Set(dupP)].join(", ")}`);
      for (const md of [1, 2, 3]) {
        const pos = ms.filter(m => m.md === md).flatMap(m => [m.a, m.b]);
        if (new Set(pos).size !== 4) P.push(`grupo ${L} rodada ${md}: posições ${pos.join(",")} — cada uma deve jogar uma vez`);
      }
    }
  }
  // 4) classificadas do mata-mata
  if (pkg.officialSeeds !== undefined) {
    const s = pkg.officialSeeds || {};
    const keys = Object.keys(s).sort(), want = [...SEED_KEYS].sort();
    if (!same(keys, want)) P.push(`officialSeeds precisa exatamente de ${SEED_KEYS.join(",")} (veio ${keys.join(",")})`);
    const vals = Object.values(s).map(alias);
    if (new Set(vals).size !== vals.length) P.push("officialSeeds: seleção repetida");
    for (const k of keys) {
      const t = alias(s[k]);
      if (!isTeam(t)) P.push(`officialSeeds ${k}: ${JSON.stringify(s[k])} não existe em DATA.flags`);
      else if (!D.groups[k[1]] || !D.groups[k[1]].includes(t)) P.push(`officialSeeds ${k}: ${t} não está no grupo ${k[1]} do sorteio`);
    }
    if (!P.length) D.officialSeeds = Object.fromEntries(SEED_KEYS.map(k => [k, alias(s[k])]));
  }

  // 5) prazo único: kickoff da abertura − 1h, só antecipa (não há janela do mata-mata)
  const C = { groupCutoffIso: CONFIG.stages.groupCutoffIso };
  const cut = [];
  const deadline = (key, m) => {
    if (!m || !m.timeBRT) return;
    const cand = new Date(new Date(`${m.date}T${m.timeBRT}:00-03:00`).getTime() - 3600e3);
    const cur = new Date(C[key]);
    const iso = new Date(cand.getTime() - 3 * 3600e3).toISOString().slice(0, 19) + "-03:00";
    if (cand < cur) { cut.push(`${key}: ANTECIPADO ${C[key]} -> ${iso} (kickoff de ${m.id} − 1h)`); C[key] = iso; }
    else if (cand > cur) cut.push(`${key}: mantido ${C[key]} (kickoff de ${m.id} − 1h = ${iso} seria MAIS TARDE; só antecipa — R3)`);
  };
  deadline("groupCutoffIso", D.groupMatches.find(m => m.id === D.openingMatch));
  return { D, C, problems: P, warnings: W, cutoffLines: cut };
}

// ─── serialização no formato do data.js (linha a linha, comentários preservados) ─────────────
const q = v => (v === null ? "null" : JSON.stringify(v));
const gmLine = m => `    { id: ${q(m.id)}, group: ${q(m.group)}, md: ${m.md}, date: ${q(m.date)}, venue: ${q(m.venue)}, a: ${q(m.a)}, b: ${q(m.b)}, timeBRT: ${q(m.timeBRT)}${m.pairingTbc ? ", pairingTbc: true" : ""} },`;
const koLine = m => `    { id: ${q(m.id)}, round: ${q(m.round)}, a: ${q(m.a)}, b: ${q(m.b)}, date: ${q(m.date)}, venue: ${q(m.venue)}, timeBRT: ${q(m.timeBRT)} },`;
const objInline = o => `{ ${Object.entries(o).map(([k, v]) => `${/^[A-Za-z_]\w*$/.test(k) ? k : JSON.stringify(k)}: ${q(v)}`).join(", ")} }`;

function patchData(src, OLD, D) {
  let out = src;
  const rep = (re, text, what) => {
    if (!re.test(out)) throw new IntakeError(EXIT.INVALID, [`data.js: trecho de ${what} não encontrado — formato do arquivo mudou`]);
    out = out.replace(re, () => text);
  };
  if (!same(OLD.groups, D.groups))
    rep(/^  groups: \{\n[\s\S]*?\n  \},$/m, `  groups: {\n${GROUPS.map(L => `    ${L}: [${D.groups[L].map(q).join(", ")}],`).join("\n")}\n  },`, "groups");
  if (!same(OLD.qualified, D.qualified))
    rep(/^  qualified: \[\n[\s\S]*?\n  \],$/m, `  qualified: [\n${D.qualified.map(x => `    ${objInline(x)},`).join("\n")}\n  ],`, "qualified");
  if (!same(OLD.pendingSlots, D.pendingSlots)) rep(/^  pendingSlots: .*,$/m, `  pendingSlots: ${objInline(D.pendingSlots)},`, "pendingSlots");
  if (!same(OLD.officialSeeds, D.officialSeeds)) rep(/^  officialSeeds: .*,$/m, `  officialSeeds: ${objInline(D.officialSeeds)},`, "officialSeeds");
  D.groupMatches.forEach((m, i) => { if (!same(m, OLD.groupMatches[i])) rep(new RegExp(`^    \\{ id: "${m.id}", group: .*\\},$`, "m"), gmLine(m), `jogo ${m.id}`); });
  D.knockoutMatches.forEach((m, i) => { if (!same(m, OLD.knockoutMatches[i])) rep(new RegExp(`^    \\{ id: "${m.id}", round: .*\\},$`, "m"), koLine(m), `M${m.id}`); });
  return out;
}

function patchConfig(src, CONFIG, C) {
  let out = src;
  for (const k of ["groupCutoffIso"]) {
    if (C[k] === CONFIG.stages[k]) continue;
    const re = new RegExp(`^(\\s*${k}:\\s*")[^"]+(",?.*)$`, "m");
    if (!re.test(out)) throw new IntakeError(EXIT.INVALID, [`config.js sem a linha ${k}`]);
    out = out.replace(re, (_, a, b) => a + C[k] + b);
  }
  return out;
}

function lineDiff(a, b) {
  const A = a.split("\n"), B = b.split("\n"), out = [];
  if (A.length === B.length) { A.forEach((l, i) => { if (l !== B[i]) out.push(`  - ${l.trim()}`, `  + ${B[i].trim()}`); }); return out; }
  const sa = new Set(A), sb = new Set(B);
  A.filter(l => !sb.has(l)).forEach(l => out.push(`  - ${l.trim()}`));
  B.filter(l => !sa.has(l)).forEach(l => out.push(`  + ${l.trim()}`));
  return out;
}

function writeAtomic(path, text) { const tmp = `${path}.tmp-${process.pid}`; writeFileSync(tmp, text); renameSync(tmp, path); }

async function espnLive(dates) {
  const get = async url => {
    let back = 2000;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, { headers: { "User-Agent": ESPN_UA } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
      } catch (e) {
        if (i === 2) throw new IntakeError(EXIT.FORMAT, [`ESPN não respondeu ${url}: ${e.message}`]);
        await new Promise(res => setTimeout(res, back)); back *= 2;
      }
    }
  };
  if (!dates) {
    const base = await get(`${ESPN_SCOREBOARD}?dates=${FIRST_DAY.replace(/-/g, "")}`);
    const cal = ((base.leagues || [{}])[0].calendar || []).map(d => String(d.value || d).slice(0, 10).replace(/-/g, ""));
    dates = [...new Set(cal.filter(d => d.startsWith("2027")))].sort();
    if (!dates.length) throw new IntakeError(EXIT.FORMAT, ["ESPN ainda não tem calendário de fifa.wwc 2027"]);
  }
  const out = [];
  for (const d of dates) { out.push(await get(`${ESPN_SCOREBOARD}?dates=${d}`)); await new Promise(r => setTimeout(r, 1000)); }
  return out;
}

export async function run(argv, log = console.log) {
  const args = { source: null, inputs: [], apply: false, aliases: { ...DEFAULT_ALIASES }, dates: null, app: DEFAULT_APP };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--source") args.source = argv[++i];
    else if (a === "--apply") args.apply = true;
    else if (a === "--dry-run") args.apply = false;
    else if (a === "--alias") { const [k, ...v] = String(argv[++i]).split("="); if (!v.length) { log(`ERRO: --alias ${k} sem '='`); return EXIT.INVALID; } args.aliases[k.trim()] = v.join("=").trim(); }
    else if (a === "--dates") args.dates = argv[++i].split(",");
    else if (a === "--app-root") args.app = argv[++i];
    else if (a === "--help" || a === "-h") { log("uso: import_official.mjs --source official|espn-file|espn-live [ARQ...] [--apply] [--alias 'X=Y'] [--dates AAAAMMDD,...]"); return EXIT.OK; }
    else if (a.startsWith("--")) { log(`ERRO: opção desconhecida ${a}`); return EXIT.INVALID; }
    else args.inputs.push(a);
  }
  const dataPath = join(args.app, "js", "data.js"), cfgPath = join(args.app, "js", "config.js");
  try {
    if (!["official", "espn-file", "espn-live"].includes(args.source)) throw new IntakeError(EXIT.INVALID, ["--source official|espn-file|espn-live é obrigatório"]);
    const dataSrc = readFileSync(dataPath, "utf8"), cfgSrc = readFileSync(cfgPath, "utf8");
    const DATA = loadGlobal(dataPath, "BOLAO_DATA"), CONFIG = loadGlobal(cfgPath, "BOLAO_CONFIG");
    const readJson = f => { try { return JSON.parse(readFileSync(f, "utf8")); } catch (e) { throw new IntakeError(EXIT.FORMAT, [`não consegui ler JSON de ${f}: ${e.message}`]); } };
    let src;
    if (args.source === "official") {
      if (args.inputs.length !== 1) throw new IntakeError(EXIT.INVALID, ["--source official recebe exatamente 1 arquivo"]);
      src = fromOfficial(readJson(args.inputs[0]));
    } else {
      if (args.source === "espn-file" && !args.inputs.length) throw new IntakeError(EXIT.INVALID, ["--source espn-file precisa de 1+ arquivos"]);
      const payloads = args.source === "espn-file" ? args.inputs.map(readJson) : await espnLive(args.dates);
      src = fromEspn(payloads, DATA, args.aliases);
      src.meta.retrievedAt = args.source === "espn-file"
        ? new Date(Math.max(...args.inputs.map(f => statSync(f).mtimeMs))).toISOString() : new Date().toISOString();
    }
    const { D, C, problems, warnings, cutoffLines } = applyPackage(DATA, CONFIG, src.pkg, args);
    if (problems.length) throw new IntakeError(EXIT.INVALID, problems);
    const newData = patchData(dataSrc, DATA, D), newCfg = patchConfig(cfgSrc, CONFIG, C);

    log(`copafem2027 import (${args.source}) — fonte ${src.meta.url} (${src.meta.retrievedAt})`);
    warnings.forEach(w => log(`  aviso: ${w}`));
    log(`js/data.js: ${newData === dataSrc ? "sem mudança" : "alterado"}`);
    lineDiff(dataSrc, newData).slice(0, 300).forEach(l => log(l));
    cutoffLines.forEach(l => log(`prazo ${l}`));
    if (newCfg !== cfgSrc) lineDiff(cfgSrc, newCfg).forEach(l => log(l));
    const changed = newData !== dataSrc || newCfg !== cfgSrc;
    if (!args.apply) { log(`DRY-RUN: nada gravado.${changed ? " Rode de novo com --apply para gravar." : ""}`); return EXIT.OK; }
    if (!changed) { log("APPLY: sem mudança — nenhum arquivo tocado."); return EXIT.OK; }
    writeAtomic(dataPath, newData);
    writeAtomic(cfgPath, newCfg);
    // Autoverificação: o data.js gravado tem de carregar EXATAMENTE o objeto pretendido.
    const back = loadGlobal(dataPath, "BOLAO_DATA");
    if (!same(back, D)) {
      writeAtomic(dataPath, dataSrc); writeAtomic(cfgPath, cfgSrc);
      throw new IntakeError(EXIT.INVALID, ["autoverificação falhou: data.js gravado não reproduz o objeto pretendido — desfeito"]);
    }
    log("APPLY: gravado. Próximos passos em bolao/copafem2027/docs/DATA_INTAKE.md (CHANGELOG, siteVersion, cachebust, npm run check).");
    return EXIT.OK;
  } catch (e) {
    if (!(e instanceof IntakeError)) throw e;
    const label = { [EXIT.FORMAT]: "FORMATO NÃO RECONHECIDO (publicado mas formato mudou?)", [EXIT.REFUSED]: "RECUSADO", [EXIT.INVALID]: "FONTE INVÁLIDA" }[e.code];
    log(`${label} — nada gravado:`);
    e.problems.slice(0, 60).forEach(p => log(`  - ${p}`));
    return e.code;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  run(process.argv.slice(2)).then(code => process.exit(code));
}
