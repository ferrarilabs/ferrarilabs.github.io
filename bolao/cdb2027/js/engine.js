/*
 * engine.js — Copa do Brasil - 2027: motor PURO do bolão (sem DOM, sem rede, sem storage).
 *
 * Navegador: window.CDB2027Engine (carregar depois de ../shared/bracket/bracket_core.js).
 * Node: require("bolao/cdb2027/js/engine.js").
 *
 * Herdado do CDB2026 (bolao/cdb2026/js/app.js): fases dinâmicas, prazo por fase, confrontos
 * cadastrados pelo operador depois de cada sorteio, pontuação "rules-2026-07-13" (por perna
 * 10/5/1, classificado 5, campeão 30, vice 20), desempate total -> campeão -> vice -> exatos,
 * rateio "sumPositions" entre pagas.
 *
 * LIÇÃO R1 (final do CDB2026 criada com duas pernas e kickoff nulo; nada a pontuava): a FORMA do
 * confronto é dado de primeira classe. `tie.shape` ∈ {"single","two_leg"} sai SEMPRE da fase
 * (data.js), nunca de quem cadastra; `registerDraw` cria `legs.single` para jogo único;
 * `saveLeg` só aceita as pernas da forma; e TODA leitura de perna — site, pontuação, prazo,
 * plano de e-mails, pódio — passa por UMA função: `readLegs(tie)`. A auditoria Python
 * (scripts/audit_scoring.py) tem a sua transcrição independente (`read_legs`) e as duas são
 * comparadas pelo mesmo fixture.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../../shared/bracket/bracket_core.js"));
  } else {
    root.CDB2027Engine = factory(root.BolaoBracket);
  }
})(typeof self !== "undefined" ? self : this, function (Core) {
  "use strict";

  var VERSION = "0.1.0";
  var SHAPES = Object.freeze({ single: ["single"], two_leg: ["first", "second"] });
  var LEG_HOME = Object.freeze({ single: "A", first: "A", second: "B" });

  function EngineError(code, detail) {
    var e = new Error(code + (detail ? ": " + detail : ""));
    e.code = code;
    return e;
  }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function isInt(v, max) { return Number.isInteger(v) && v >= 0 && v <= (max == null ? 30 : max); }

  /* ── estrutura (data.js) ─────────────────────────────────────────────── */

  function phaseDef(DATA, phaseId) {
    var p = (DATA.phases || []).filter(function (x) { return x.id === phaseId; })[0];
    if (!p) throw EngineError("UNKNOWN_PHASE", phaseId);
    return p;
  }
  function shapeForPhase(DATA, phaseId) {
    var s = phaseDef(DATA, phaseId).shape;
    if (!SHAPES[s]) throw EngineError("BAD_PHASE_SHAPE", phaseId + "=" + s);
    return s;
  }
  function legsOf(shape) {
    if (!SHAPES[shape]) throw EngineError("BAD_SHAPE", String(shape));
    return SHAPES[shape].slice();
  }
  function blockOfPhase(DATA, phaseId) {
    return phaseDef(DATA, phaseId).block;
  }
  function phasesOfBlock(DATA, blockId) {
    return (DATA.phases || []).filter(function (p) { return p.block === blockId; })
      .sort(function (a, b) { return a.order - b.order; }).map(function (p) { return p.id; });
  }
  function emptyMatch(leg, kickoff) {
    return { homeSide: LEG_HOME[leg], kickoff: kickoff || null, venue: null,
             goalsHome: null, goalsAway: null, status: "SCHEDULED" };
  }
  function emptyState() {
    return { entries: [], deletedIds: [], paid: {}, phases: {}, ties: {}, rosterFrozen: false, auditLog: [] };
  }

  /* ── LEITOR ÚNICO DE PERNAS (R1) ─────────────────────────────────────── */

  function scored(m) { return !!m && m.goalsHome != null && m.goalsAway != null; }

  /**
   * readLegs(tie) -> [{leg, match, homeSide}] na ordem cronológica.
   * single : a perna "single". Aceita também a forma LEGADA de produção do CDB2026 (servidor que
   *          só conhece first/second): usa `single` se tiver placar, senão `first` se tiver
   *          placar, senão o que existir; `second` num jogo único é FANTASMA e é ignorada.
   * two_leg: "first" (mando do lado A) e "second" (mando do lado B). Perna ausente = match null.
   * Lança BAD_SHAPE se a forma não for conhecida — nunca "adivinha" a forma pelas pernas.
   */
  function readLegs(tie) {
    if (!tie) throw EngineError("NO_TIE");
    var legs = tie.legs || {};
    if (tie.shape === "single") {
      var s = legs.single, f = legs.first;
      var m = scored(s) ? s : scored(f) ? f : (s || f || null);
      return [{ leg: "single", match: m || null, homeSide: "A" }];
    }
    if (tie.shape === "two_leg") {
      return [{ leg: "first", match: legs.first || null, homeSide: "A" },
              { leg: "second", match: legs.second || null, homeSide: "B" }];
    }
    throw EngineError("BAD_SHAPE", String(tie.shape));
  }

  // Gols por LADO (A/B) de uma perna lida — nunca por mandante/visitante.
  function sideGoals(rl) {
    if (!scored(rl.match)) return null;
    var h = rl.match.goalsHome, a = rl.match.goalsAway;
    return rl.homeSide === "A" ? { A: h, B: a } : { A: a, B: h };
  }
  // Agregado do confronto (pênaltis NUNCA entram). null enquanto faltar alguma perna.
  function tieAggregate(tie) {
    var tot = { A: 0, B: 0 };
    var legs = readLegs(tie);
    for (var i = 0; i < legs.length; i++) {
      var g = sideGoals(legs[i]);
      if (!g) return null;
      tot.A += g.A; tot.B += g.B;
    }
    return tot;
  }
  function tieKickoffs(tie) {
    return readLegs(tie).map(function (rl) { return rl.match && rl.match.kickoff ? rl.match.kickoff : null; });
  }
  function allLegsFinal(tie) {
    return readLegs(tie).every(function (rl) {
      return scored(rl.match) && String(rl.match.status || "").toUpperCase() === "FINAL";
    });
  }

  /* ── lados do confronto ──────────────────────────────────────────────── */

  // Um lado é um clube (string) ou {winnerOf: tieId}.
  function isRef(side) { return !!side && typeof side === "object" && typeof side.winnerOf === "string"; }
  function qualifiedTeam(state, tieId, seen) {
    var tie = state.ties && state.ties[tieId];
    if (!tie || !(tie.qualifiedSide === "A" || tie.qualifiedSide === "B")) return null;
    return realTeam(state, tie, tie.qualifiedSide, seen);
  }
  // Clube REAL num lado (resolve "vencedor de X" pelo resultado oficial). null se ainda não definido.
  function realTeam(state, tie, side, seen) {
    var s = side === "A" ? tie.sideA : tie.sideB;
    if (typeof s === "string") return s;
    if (isRef(s)) {
      seen = seen || {};
      if (seen[s.winnerOf]) throw EngineError("CYCLE", s.winnerOf);
      seen[s.winnerOf] = true;
      return qualifiedTeam(state, s.winnerOf, seen);
    }
    return null;
  }
  function tiesOfPhase(state, phaseId) {
    return Object.keys(state.ties || {}).map(function (id) { return state.ties[id]; })
      .filter(function (t) { return t.phaseId === phaseId; })
      .sort(function (a, b) { return cmpId(a.id, b.id); });
  }
  function cmpId(x, y) {
    var rx = /^(.*?)(\d+)$/.exec(x), ry = /^(.*?)(\d+)$/.exec(y);
    if (rx && ry && rx[1] === ry[1]) return Number(rx[2]) - Number(ry[2]);
    return x < y ? -1 : x > y ? 1 : 0;
  }

  /* ── mutações de OPERADOR (puras: devolvem estado novo) ──────────────── */

  function audit(st, action, detail, at) {
    st.auditLog = (st.auditLog || []).concat([{ at: at || new Date().toISOString(), action: action, detail: detail }]);
  }

  /**
   * registerDraw(state, DATA, phaseId, ties, {at, source, cutoffAt})
   * ties: [{id, sideA, sideB, kickoffs?:{leg: iso}, advantageSide?}]
   * A forma vem da FASE. Um lado "vencedor de" tem de apontar para um confronto já cadastrado de
   * uma fase ANTERIOR do MESMO bloco, e cada vencedor só pode ser consumido uma vez.
   */
  function registerDraw(state, DATA, phaseId, ties, opts) {
    opts = opts || {};
    var def = phaseDef(DATA, phaseId);
    var shape = shapeForPhase(DATA, phaseId);
    var st = clone(state) || emptyState();
    st.ties = st.ties || {}; st.phases = st.phases || {};
    if (!Array.isArray(ties) || !ties.length) throw EngineError("NO_TIES", phaseId);
    if (tiesOfPhase(st, phaseId).length && !opts.replace) throw EngineError("PHASE_ALREADY_DRAWN", phaseId);
    if (opts.replace) tiesOfPhase(st, phaseId).forEach(function (t) { delete st.ties[t.id]; });
    var consumed = {}, clubs = {};
    Object.keys(st.ties).forEach(function (id) {
      ["sideA", "sideB"].forEach(function (k) { var s = st.ties[id][k]; if (isRef(s)) consumed[s.winnerOf] = id; });
    });
    ties.forEach(function (t) {
      var id = String(t.id || "").trim();
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw EngineError("BAD_TIE_ID", id);
      if (st.ties[id]) throw EngineError("DUPLICATE_TIE", id);
      var tie = { id: id, phaseId: phaseId, shape: shape, sideA: null, sideB: null, legs: {},
                  qualifiedSide: null, penalties: null, advantageSide: null };
      ["A", "B"].forEach(function (side) {
        var raw = t["side" + side];
        if (typeof raw === "string") {
          var club = raw.trim();
          if (!club) throw EngineError("EMPTY_SIDE", id + side);
          if (clubs[club]) throw EngineError("CLUB_TWICE", club);
          clubs[club] = true;
          tie["side" + side] = club;
        } else if (isRef(raw)) {
          var src = st.ties[raw.winnerOf];
          if (!src) throw EngineError("REF_UNKNOWN", raw.winnerOf);
          var srcDef = phaseDef(DATA, src.phaseId);
          if (srcDef.block !== def.block || srcDef.order >= def.order) throw EngineError("REF_NOT_EARLIER_SAME_BLOCK", raw.winnerOf);
          if (consumed[raw.winnerOf]) throw EngineError("REF_CONSUMED_TWICE", raw.winnerOf);
          consumed[raw.winnerOf] = id;
          tie["side" + side] = { winnerOf: raw.winnerOf };
        } else throw EngineError("BAD_SIDE", id + side);
      });
      legsOf(shape).forEach(function (leg) {
        tie.legs[leg] = emptyMatch(leg, t.kickoffs && t.kickoffs[leg]);
      });
      if (t.advantageSide === "A" || t.advantageSide === "B") {
        if (def.drawRule !== "advantage") throw EngineError("ADVANTAGE_NOT_IN_RULE", id);
        tie.advantageSide = t.advantageSide;
      }
      st.ties[id] = tie;
    });
    st.phases[phaseId] = Object.assign({ cutoffAt: null, cutoffOffsetMs: null }, st.phases[phaseId] || {},
      { drawRegisteredAt: opts.at || new Date().toISOString(), drawSource: opts.source || null });
    if (opts.cutoffAt) st.phases[phaseId].cutoffAt = opts.cutoffAt;
    audit(st, "register-draw", { phaseId: phaseId, ties: ties.length, source: opts.source || null }, opts.at);
    return st;
  }

  /** saveLeg(state, tieId, leg, {goalsHome?, goalsAway?, status?, kickoff?, venue?}) */
  function saveLeg(state, tieId, leg, patch, opts) {
    var st = clone(state);
    var tie = st.ties && st.ties[tieId];
    if (!tie) throw EngineError("UNKNOWN_TIE", tieId);
    if (legsOf(tie.shape).indexOf(leg) < 0) throw EngineError("LEG_NOT_IN_SHAPE", tieId + ":" + leg + " (" + tie.shape + ")");
    if (tie.qualifiedSide && patch && ("goalsHome" in patch || "goalsAway" in patch)) throw EngineError("TIE_LOCKED", tieId);
    var m = Object.assign(emptyMatch(leg), tie.legs[leg] || {});
    patch = patch || {};
    ["goalsHome", "goalsAway"].forEach(function (k) {
      if (!(k in patch)) return;
      if (patch[k] !== null && !isInt(patch[k])) throw EngineError("BAD_SCORE", tieId + ":" + leg + " " + k + "=" + patch[k]);
      m[k] = patch[k];
    });
    if ("kickoff" in patch) {
      if (patch.kickoff !== null && !Number.isFinite(new Date(patch.kickoff).getTime())) throw EngineError("BAD_KICKOFF", String(patch.kickoff));
      m.kickoff = patch.kickoff;
    }
    if ("venue" in patch) m.venue = patch.venue || null;
    if ("status" in patch) {
      var stt = String(patch.status || "").toUpperCase();
      if (["SCHEDULED", "FINAL", "POSTPONED", "CANCELED"].indexOf(stt) < 0) throw EngineError("BAD_STATUS", stt);
      if (stt === "FINAL" && !scored(m)) throw EngineError("FINAL_WITHOUT_SCORE", tieId + ":" + leg);
      m.status = stt;
    }
    m.homeSide = LEG_HOME[leg];
    tie.legs[leg] = m;
    audit(st, "save-leg", { tieId: tieId, leg: leg }, opts && opts.at);
    return st;
  }

  /**
   * lockTie(state, DATA, tieId, side, {penalties:{A,B}})
   * Grava o classificado oficial. Recusa se o resultado das pernas contradiz o lado:
   *   - agregado decisivo -> o lado tem de ser o vencedor do agregado (sem gol fora — REC 2026);
   *   - agregado empatado + drawRule "penalties" -> exige placar de pênaltis coerente;
   *   - agregado empatado + drawRule "advantage" -> o lado tem de ser `tie.advantageSide`.
   */
  function lockTie(state, DATA, tieId, side, opts) {
    opts = opts || {};
    var st = clone(state);
    var tie = st.ties && st.ties[tieId];
    if (!tie) throw EngineError("UNKNOWN_TIE", tieId);
    if (!(side === "A" || side === "B")) throw EngineError("BAD_SIDE", String(side));
    if (!allLegsFinal(tie)) throw EngineError("LEGS_NOT_FINAL", tieId);
    if (!realTeam(st, tie, "A") || !realTeam(st, tie, "B")) throw EngineError("TEAMS_UNKNOWN", tieId);
    var agg = tieAggregate(tie);
    var rule = phaseDef(DATA, tie.phaseId).drawRule;
    var pens = null;
    if (agg.A !== agg.B) {
      if ((agg.A > agg.B ? "A" : "B") !== side) throw EngineError("SIDE_CONTRADICTS_SCORE", tieId);
    } else if (rule === "advantage") {
      if (tie.advantageSide !== side) throw EngineError("SIDE_CONTRADICTS_ADVANTAGE", tieId);
    } else {
      var p = opts.penalties;
      if (!p || !isInt(p.A, 50) || !isInt(p.B, 50) || p.A === p.B) throw EngineError("PENALTIES_REQUIRED", tieId);
      if ((p.A > p.B ? "A" : "B") !== side) throw EngineError("SIDE_CONTRADICTS_PENALTIES", tieId);
      pens = { A: p.A, B: p.B };
    }
    tie.qualifiedSide = side;
    tie.penalties = pens;
    audit(st, "lock-tie", { tieId: tieId, side: side }, opts.at);
    return st;
  }

  function setPhaseCutoff(state, phaseId, iso, opts) {
    var st = clone(state);
    st.phases = st.phases || {};
    if (iso !== null && !Number.isFinite(new Date(iso).getTime())) throw EngineError("BAD_CUTOFF", String(iso));
    st.phases[phaseId] = Object.assign({ cutoffAt: null, cutoffOffsetMs: null }, st.phases[phaseId] || {}, { cutoffAt: iso });
    audit(st, "set-cutoff", { phaseId: phaseId, cutoffAt: iso }, opts && opts.at);
    return st;
  }

  /* ── prazo e ciclo de vida por fase ──────────────────────────────────── */

  function firstKickoffMs(state, phaseId) {
    var earliest = null;
    tiesOfPhase(state, phaseId).forEach(function (tie) {
      tieKickoffs(tie).forEach(function (k) {
        if (!k) return;
        var ms = new Date(k).getTime();
        if (Number.isFinite(ms) && (earliest === null || ms < earliest)) earliest = ms;
      });
    });
    return earliest;
  }
  // CDB2026 effectivePhaseCutoffMs() (v3.156): kickoff − offset; um manual mais cedo prevalece;
  // o horário do jogo nunca ADIA um prazo manual. Sem kickoff, vale o manual (ou null).
  function effectiveCutoffMs(state, CONFIG, phaseId) {
    var ph = (state.phases || {})[phaseId] || {};
    var manualMs = ph.cutoffAt ? new Date(ph.cutoffAt).getTime() : NaN;
    var k = firstKickoffMs(state, phaseId);
    if (k !== null) {
      var override = ph.cutoffOffsetMs;
      var derived = k - (override != null ? override : ((CONFIG.rules && CONFIG.rules.cutoffOffsetMs) || 3600000));
      if (override == null && Number.isFinite(manualMs)) return Math.min(manualMs, derived);
      return derived;
    }
    return Number.isFinite(manualMs) ? manualMs : null;
  }

  var LIFECYCLE = Object.freeze({
    WAITING_FOR_OFFICIAL_DRAW: "WAITING_FOR_OFFICIAL_DRAW",
    DRAW_LOCKED_CUTOFF_PENDING: "DRAW_LOCKED_CUTOFF_PENDING",
    PICKS_OPEN: "PICKS_OPEN",
    PICKS_CLOSED: "PICKS_CLOSED",
  });
  /** Sem sorteio cadastrado -> aguardando; sorteio sem prazo conhecido -> FECHADO (regra CDB2026
   *  2026-08-11: palpite não abre sem data e horário). */
  function phaseLifecycle(state, DATA, CONFIG, phaseId, now) {
    phaseDef(DATA, phaseId);
    var ph = (state.phases || {})[phaseId] || {};
    var n = tiesOfPhase(state, phaseId).length;
    if (!ph.drawRegisteredAt || !n) return { state: LIFECYCLE.WAITING_FOR_OFFICIAL_DRAW, cutoffMs: null, ties: n, open: false };
    var c = effectiveCutoffMs(state, CONFIG, phaseId);
    if (c === null) return { state: LIFECYCLE.DRAW_LOCKED_CUTOFF_PENDING, cutoffMs: null, ties: n, open: false };
    if (now >= c) return { state: LIFECYCLE.PICKS_CLOSED, cutoffMs: c, ties: n, open: false };
    return { state: LIFECYCLE.PICKS_OPEN, cutoffMs: c, ties: n, open: true };
  }
  function openPhases(state, DATA, CONFIG, now) {
    return DATA.phases.filter(function (p) { return phaseLifecycle(state, DATA, CONFIG, p.id, now).open; })
      .map(function (p) { return p.id; });
  }

  /* ── inscrição (tardia) ──────────────────────────────────────────────── */

  function entryCreationStatus(state, DATA, CONFIG, now) {
    if (state.rosterFrozen) return { allowed: false, reason: "ROSTER_FROZEN" };
    var fz = CONFIG.rules && CONFIG.rules.entryRosterFreezeAtPhase;
    if (fz && phaseLifecycle(state, DATA, CONFIG, fz, now).state !== LIFECYCLE.WAITING_FOR_OFFICIAL_DRAW) {
      return { allowed: false, reason: "ROSTER_FROZEN_AT_" + fz.toUpperCase() };
    }
    if (!openPhases(state, DATA, CONFIG, now).length) return { allowed: false, reason: "NO_OPEN_PHASE" };
    return { allowed: true, reason: null };
  }

  /* ── palpites ────────────────────────────────────────────────────────── */

  // Agregado PREVISTO por lado a partir das pernas do palpite (mesma orientação de readLegs).
  function pickAggregate(shape, pick) {
    var tot = { A: 0, B: 0 }, legs = legsOf(shape);
    for (var i = 0; i < legs.length; i++) {
      var pl = pick && pick.legs && pick.legs[legs[i]];
      if (!pl || !isInt(pl.goalsHome, 20) || !isInt(pl.goalsAway, 20)) return null;
      if (LEG_HOME[legs[i]] === "A") { tot.A += pl.goalsHome; tot.B += pl.goalsAway; }
      else { tot.A += pl.goalsAway; tot.B += pl.goalsHome; }
    }
    return tot;
  }
  /** null se válido; senão "missingScore" | "invalidScore" | "tieNeedsAdvance" | "inconsistentAdvance" | "advantageMismatch" */
  function validateTiePick(tie, DATA, pick) {
    var legs = legsOf(tie.shape);
    for (var i = 0; i < legs.length; i++) {
      var pl = pick && pick.legs && pick.legs[legs[i]];
      if (!pl || pl.goalsHome == null || pl.goalsAway == null || pl.goalsHome === "" || pl.goalsAway === "") return "missingScore";
      if (!isInt(pl.goalsHome, 20) || !isInt(pl.goalsAway, 20)) return "invalidScore";
    }
    var agg = pickAggregate(tie.shape, pick);
    var adv = pick.advanceSide;
    if (agg.A !== agg.B) return adv && adv !== (agg.A > agg.B ? "A" : "B") ? "inconsistentAdvance" : null;
    if (phaseDef(DATA, tie.phaseId).drawRule === "advantage" && tie.advantageSide) {
      return adv && adv !== tie.advantageSide ? "advantageMismatch" : null;
    }
    return adv === "A" || adv === "B" ? null : "tieNeedsAdvance";
  }
  /** Lado que o palpite classifica (placar decisivo manda; empate -> pênaltis/vantagem). */
  function pickSide(tie, DATA, pick) {
    var agg = pickAggregate(tie.shape, pick);
    if (agg && agg.A !== agg.B) return agg.A > agg.B ? "A" : "B";
    if (agg && phaseDef(DATA, tie.phaseId).drawRule === "advantage" && tie.advantageSide) return tie.advantageSide;
    return pick && (pick.advanceSide === "A" || pick.advanceSide === "B") ? pick.advanceSide : null;
  }
  /** Normaliza um palpite: força advanceSide pelo placar decisivo (ou pela vantagem). */
  function normalizePick(tie, DATA, pick) {
    var p = clone(pick) || {};
    var agg = pickAggregate(tie.shape, p);
    if (agg && agg.A !== agg.B) p.advanceSide = agg.A > agg.B ? "A" : "B";
    else if (agg && phaseDef(DATA, tie.phaseId).drawRule === "advantage" && tie.advantageSide) p.advanceSide = tie.advantageSide;
    return p;
  }

  /* ── chave (bracket) por bloco, sobre bolao/shared/bracket ───────────── */

  function seedKey(tieId, side) { return tieId + ":" + side; }

  /**
   * editableBracket(state, DATA, CONFIG, blockId, entryPicks, now) -> null | {def, seeds, tieIds}
   * Só os confrontos de fases ABERTAS entram na chave editável. Um lado "vencedor de X" vira:
   *   - referência viva ("Winner Match X") se X também está aberto (o palpite propaga);
   *   - semente com o vencedor REAL se X já está decidido;
   *   - semente com o vencedor que a PRÓPRIA entrada escolheu em X (fase fechada, sem resultado);
   *   - semente vazia (lado desconhecido) se nada disso existir.
   * Palpites de fases fechadas nunca entram aqui — por isso nunca são alterados pela UI.
   */
  function editableBracket(state, DATA, CONFIG, blockId, entryPicks, now) {
    var open = {};
    openPhases(state, DATA, CONFIG, now).forEach(function (p) { open[p] = true; });
    var phases = phasesOfBlock(DATA, blockId).filter(function (p) { return open[p] && tiesOfPhase(state, p).length; });
    if (!phases.length) return null;
    var inDef = {};
    phases.forEach(function (p) { tiesOfPhase(state, p).forEach(function (t) { inDef[t.id] = true; }); });
    var seeds = {}, matches = [], picks = entryPicks || {};
    phases.forEach(function (p) {
      tiesOfPhase(state, p).forEach(function (t) {
        var sides = {};
        ["A", "B"].forEach(function (side) {
          var s = t["side" + side];
          if (isRef(s) && inDef[s.winnerOf]) { sides[side] = "Winner Match " + s.winnerOf; return; }
          var key = seedKey(t.id, side);
          sides[side] = key;
          var team = typeof s === "string" ? s : qualifiedTeam(state, s.winnerOf);
          if (!team && isRef(s)) {
            var up = state.ties[s.winnerOf], pk = picks[s.winnerOf];
            var ps = up && pk ? pickSide(up, DATA, pk) : null;
            if (ps) team = ps === "A" ? pk.teamA : pk.teamB;
          }
          if (team) seeds[key] = team;
        });
        matches.push({ id: t.id, round: p, a: sides.A, b: sides.B });
      });
    });
    var last = matches[matches.length - 1].id;
    var def = Core.defineBracket({ rounds: phases.map(function (p) { return { id: p, label: phaseDef(DATA, p).name }; }),
                                   matches: matches, final: last });
    return { def: def, seeds: seeds, tieIds: Object.keys(inDef) };
  }

  /**
   * snapshotBracket(state, DATA, blockId, entryPicks) -> null | {def, seeds}
   * Vista SOMENTE LEITURA ("Ver palpites"): cada confronto mostra exatamente os dois clubes do
   * snapshot do palpite (o que a pessoa viu ao palpitar) ou, sem palpite, os clubes reais.
   * Sem referências: nada é reconciliado, nada some da tela.
   */
  function snapshotBracket(state, DATA, blockId, entryPicks) {
    var phases = phasesOfBlock(DATA, blockId).filter(function (p) { return tiesOfPhase(state, p).length; });
    if (!phases.length) return null;
    var seeds = {}, matches = [], picks = entryPicks || {};
    phases.forEach(function (p) {
      tiesOfPhase(state, p).forEach(function (t) {
        var pk = picks[t.id];
        ["A", "B"].forEach(function (side) {
          var team = pk && pk["team" + side] ? pk["team" + side] : realTeam(state, t, side);
          if (team) seeds[seedKey(t.id, side)] = team;
        });
        matches.push({ id: t.id, round: p, a: seedKey(t.id, "A"), b: seedKey(t.id, "B") });
      });
    });
    var def = Core.defineBracket({ rounds: phases.map(function (p) { return { id: p, label: phaseDef(DATA, p).name }; }),
                                   matches: matches, final: matches[matches.length - 1].id });
    return { def: def, seeds: seeds };
  }

  /**
   * savePicks(state, DATA, CONFIG, entry, picks, now) -> state novo
   * entry: {id, entryName, ...} (nova ou existente). Aceita palpites SÓ de confrontos de fases
   * abertas; palpites já gravados de fases fechadas são preservados byte a byte. Cada palpite é
   * normalizado (placar decisivo decide quem avança) e validado.
   */
  function savePicks(state, DATA, CONFIG, entry, picks, now) {
    var st = clone(state);
    var deleted = {};
    (st.deletedIds || []).forEach(function (id) { deleted[id] = true; });
    var existing = (st.entries || []).filter(function (e) { return e.id === entry.id && !deleted[e.id]; })[0];
    if (!existing) {
      var cs = entryCreationStatus(st, DATA, CONFIG, now);
      if (!cs.allowed) throw EngineError("ENTRY_CREATION_CLOSED", cs.reason);
    }
    var open = {};
    openPhases(st, DATA, CONFIG, now).forEach(function (p) { open[p] = true; });
    var next = Object.assign({}, existing ? existing.picks : {});
    Object.keys(picks || {}).forEach(function (tieId) {
      var tie = st.ties[tieId];
      if (!tie) throw EngineError("UNKNOWN_TIE", tieId);
      if (!open[tie.phaseId]) throw EngineError("PHASE_NOT_OPEN", tie.phaseId + " (" + tieId + ")");
      var p = normalizePick(tie, DATA, picks[tieId]);
      var code = validateTiePick(tie, DATA, p);
      if (code) throw EngineError("INVALID_PICK", tieId + ": " + code);
      var keep = { advanceSide: p.advanceSide, teamA: p.teamA || null, teamB: p.teamB || null, legs: {} };
      legsOf(tie.shape).forEach(function (leg) { keep.legs[leg] = { goalsHome: p.legs[leg].goalsHome, goalsAway: p.legs[leg].goalsAway }; });
      next[tieId] = keep;
    });
    var at = new Date(now).toISOString();
    if (existing) {
      st.entries = st.entries.map(function (e) { return e.id === entry.id ? Object.assign({}, e, { picks: next, updatedAt: at }) : e; });
    } else {
      st.entries = (st.entries || []).concat([Object.assign({}, entry, { picks: next, createdAt: entry.createdAt || at,
        joinedOpenPhases: Object.keys(open) })]);
    }
    return st;
  }

  /* ── pontuação (rules-2026-07-13) ────────────────────────────────────── */

  // Por perna, mutuamente exclusivo. Mesmo código do CDB2026 matchPoints().
  function matchPoints(pick, result, sc) {
    if (!pick || !result || result.goalsHome == null || result.goalsAway == null) return null;
    if (pick.goalsHome == null || pick.goalsAway == null) return null;
    if (pick.goalsHome === result.goalsHome && pick.goalsAway === result.goalsAway) return { pts: sc.exact, type: "exact" };
    if (Math.sign(pick.goalsHome - pick.goalsAway) === Math.sign(result.goalsHome - result.goalsAway)) return { pts: sc.result, type: "result" };
    var pts = 0;
    if (pick.goalsHome === result.goalsHome) pts += sc.side;
    if (pick.goalsAway === result.goalsAway) pts += sc.side;
    return { pts: pts, type: pts > 0 ? "side" : "miss" };
  }

  // Time que a ENTRADA previu classificar (snapshot do palpite; sem snapshot, o time real do lado).
  function predictedQualified(state, DATA, tie, pick) {
    var side = pickSide(tie, DATA, pick);
    if (!side) return null;
    return pick["team" + side] || realTeam(state, tie, side);
  }

  function finalTie(state) { return tiesOfPhase(state, "final")[0] || null; }

  /** Pódio oficial: só quando a final está travada. */
  function officialPodium(state) {
    var f = finalTie(state);
    if (!f || !(f.qualifiedSide === "A" || f.qualifiedSide === "B")) return { champion: null, runnerUp: null };
    var other = f.qualifiedSide === "A" ? "B" : "A";
    return { champion: realTeam(state, f, f.qualifiedSide), runnerUp: realTeam(state, f, other) };
  }
  function predictedPodium(state, DATA, entry) {
    var f = finalTie(state);
    var pk = f && entry && entry.picks ? entry.picks[f.id] : null;
    if (!f || !pk) return { champion: null, runnerUp: null };
    var side = pickSide(f, DATA, pk);
    if (!side) return { champion: null, runnerUp: null };
    var other = side === "A" ? "B" : "A";
    return { champion: pk["team" + side] || realTeam(state, f, side), runnerUp: pk["team" + other] || realTeam(state, f, other) };
  }

  /**
   * scoreEntry(state, DATA, CONFIG, entry) -> {total, exact, detail:{legs, ties, champion?, runnerUp?}}
   * Placar por VAGA (id do confronto + perna), como no CDB2026 ("o placar migra por vaga");
   * bônus de classificado pelo TIME previsto (CDB2026 #440).
   */
  function scoreEntry(state, DATA, CONFIG, entry) {
    var sc = CONFIG.scoring, total = 0, exact = 0;
    var detail = { legs: {}, ties: {} };
    var picks = (entry && entry.picks) || {};
    DATA.phases.forEach(function (ph) {
      tiesOfPhase(state, ph.id).forEach(function (tie) {
        var pk = picks[tie.id];
        if (!pk) return;
        readLegs(tie).forEach(function (rl) {
          var r = matchPoints(pk.legs && pk.legs[rl.leg], rl.match, sc.match);
          if (!r) return;
          detail.legs[tie.id + ":" + rl.leg] = r;
          total += r.pts;
          if (r.type === "exact") exact++;
        });
        if (tie.qualifiedSide === "A" || tie.qualifiedSide === "B") {
          var pred = predictedQualified(state, DATA, tie, pk);
          if (pred) {
            var hit = pred === realTeam(state, tie, tie.qualifiedSide);
            detail.ties[tie.id] = { pts: hit ? sc.tieBonus : 0, type: hit ? "hit" : "miss" };
            total += detail.ties[tie.id].pts;
          }
        }
      });
    });
    var off = officialPodium(state), pred = predictedPodium(state, DATA, entry);
    if (off.champion && pred.champion) {
      var hc = pred.champion === off.champion;
      detail.champion = { pts: hc ? sc.bonus.champion : 0, type: hc ? "exact" : "miss" };
      total += detail.champion.pts;
    }
    if (off.runnerUp && pred.runnerUp) {
      var hr = pred.runnerUp === off.runnerUp;
      detail.runnerUp = { pts: hr ? sc.bonus.runnerUp : 0, type: hr ? "exact" : "miss" };
      total += detail.runnerUp.pts;
    }
    return { total: total, exact: exact, detail: detail };
  }

  function rankKey(s) {
    return [s.total, s.detail.champion && s.detail.champion.type === "exact" ? 1 : 0,
            s.detail.runnerUp && s.detail.runnerUp.type === "exact" ? 1 : 0, s.exact];
  }
  /** Cascata do CDB2026 rankEntriesBy(): total -> campeão -> vice -> placares exatos. Empate = mesma posição. */
  function rankEntries(state, DATA, CONFIG, entries) {
    var scored_ = entries.map(function (e) { var s = scoreEntry(state, DATA, CONFIG, e); return { entry: e, score: s, key: rankKey(s) }; });
    scored_.sort(function (a, b) {
      for (var i = 0; i < 4; i++) if (b.key[i] !== a.key[i]) return b.key[i] - a.key[i];
      return 0;
    });
    var rank = 0, prev = null;
    scored_.forEach(function (it, i) {
      var k = it.key.join(":");
      if (k !== prev) { rank = i + 1; prev = k; }
      it.rank = rank;
    });
    return scored_;
  }
  function liveEntries(state) {
    var del = {};
    (state.deletedIds || []).forEach(function (id) { del[id] = true; });
    return (state.entries || []).filter(function (e) { return !del[e.id]; });
  }
  /** Final decidida no estado: confronto travado, jogo único com placar e status FINAL (via readLegs). */
  function finalDecided(state) {
    var f = finalTie(state);
    if (!f || !(f.qualifiedSide === "A" || f.qualifiedSide === "B")) return null;
    var rl = readLegs(f)[0];
    if (!scored(rl.match) || String(rl.match.status || "").toUpperCase() !== "FINAL") return null;
    return { tie: f, match: rl.match };
  }
  /** Rateio entre PAGAS; empatados dividem a SOMA das posições que ocupam (CDB2026 finalPodiumPayouts). */
  function payouts(state, DATA, CONFIG) {
    var dec = finalDecided(state);
    if (!dec) return null;
    var paid = state.paid || {};
    var entries = liveEntries(state).filter(function (e) { return paid[e.id]; });
    var pot = entries.length * (CONFIG.entryFee || 5);
    if (!pot) return null;
    var pct = [CONFIG.prizes.first, CONFIG.prizes.second, CONFIG.prizes.third];
    var ranked = rankEntries(state, DATA, CONFIG, entries);
    var groups = [];
    ranked.forEach(function (it) {
      var last = groups[groups.length - 1];
      if (last && last[0].rank === it.rank) last.push(it); else groups.push([it]);
    });
    var out = [], place = 1;
    for (var gi = 0; gi < groups.length && place <= pct.length; gi++) {
      var g = groups[gi], share = 0;
      for (var p = place; p < place + g.length; p++) if (p <= pct.length) share += pct[p - 1];
      var amount = Math.round((pot * share / g.length) * 100) / 100;
      g.forEach(function (it) { out.push({ id: it.entry.id, entryName: it.entry.entryName || "?", place: place, amount: amount, tied: g.length > 1 }); });
      place += g.length;
    }
    var pod = officialPodium(state);
    return { pot: pot, payouts: out, champion: pod.champion, runnerUp: pod.runnerUp };
  }

  /* ── plano de e-mails (INERTE: nenhum remetente existe neste app) ────── */

  /**
   * planResultEmails(state, DATA, CONFIG, now) -> {items, warnings}
   * O que um futuro `--auto` faria, lido com o MESMO readLegs(): uma chave de ledger por perna
   * encerrada (`<fase>:<confronto>:<perna>`), um item "winners" quando a final está decidida, e
   * avisos R2 (perna de fase sorteada sem kickoff — sem kickoff nenhum vigia aciona).
   */
  function planResultEmails(state, DATA, CONFIG, now) {
    var items = [], warnings = [];
    DATA.phases.forEach(function (ph) {
      var lc = phaseLifecycle(state, DATA, CONFIG, ph.id, now);
      tiesOfPhase(state, ph.id).forEach(function (tie) {
        readLegs(tie).forEach(function (rl) {
          var m = rl.match;
          if (!m || !m.kickoff) {
            if (lc.state !== LIFECYCLE.WAITING_FOR_OFFICIAL_DRAW) warnings.push({ code: "KICKOFF_MISSING", ledgerKey: ph.id + ":" + tie.id + ":" + rl.leg });
            return;
          }
          if (scored(m) && String(m.status).toUpperCase() === "FINAL") {
            items.push({ kind: "result", ledgerKey: ph.id + ":" + tie.id + ":" + rl.leg, phaseId: ph.id, tieId: tie.id, leg: rl.leg, kickoff: m.kickoff });
          }
        });
      });
    });
    if (finalDecided(state)) items.push({ kind: "winners", ledgerKey: "final:winners", manualOnly: true });
    return { items: items, warnings: warnings, sender: "NONE (inert preview)" };
  }

  return {
    VERSION: VERSION, SHAPES: SHAPES, LEG_HOME: LEG_HOME, LIFECYCLE: LIFECYCLE,
    EngineError: EngineError, emptyState: emptyState,
    phaseDef: phaseDef, shapeForPhase: shapeForPhase, legsOf: legsOf, blockOfPhase: blockOfPhase, phasesOfBlock: phasesOfBlock,
    readLegs: readLegs, sideGoals: sideGoals, tieAggregate: tieAggregate, allLegsFinal: allLegsFinal,
    isRef: isRef, realTeam: realTeam, qualifiedTeam: qualifiedTeam, tiesOfPhase: tiesOfPhase,
    registerDraw: registerDraw, saveLeg: saveLeg, lockTie: lockTie, setPhaseCutoff: setPhaseCutoff,
    firstKickoffMs: firstKickoffMs, effectiveCutoffMs: effectiveCutoffMs, phaseLifecycle: phaseLifecycle, openPhases: openPhases,
    entryCreationStatus: entryCreationStatus,
    pickAggregate: pickAggregate, validateTiePick: validateTiePick, pickSide: pickSide, normalizePick: normalizePick,
    editableBracket: editableBracket, snapshotBracket: snapshotBracket, savePicks: savePicks,
    matchPoints: matchPoints, predictedQualified: predictedQualified, officialPodium: officialPodium, predictedPodium: predictedPodium,
    scoreEntry: scoreEntry, rankEntries: rankEntries, liveEntries: liveEntries, finalDecided: finalDecided, payouts: payouts,
    planResultEmails: planResultEmails,
  };
});
