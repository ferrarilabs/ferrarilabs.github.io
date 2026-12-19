/*
 * engine.js — Libertadores - 2027: motor PURO do bolão (sem DOM, sem rede, sem storage).
 *
 * Navegador: `window.Lib2027Engine` (script comum). Node: require()/createRequire. Toda função é
 * pura: recebe o estado `s`, os dados (`data` = window.BOLAO_DATA) e a configuração
 * (`config` = window.BOLAO_CONFIG) e devolve objetos novos — o estado de entrada nunca é mutado.
 *
 * ORIGEM: o motor de fases do CDB2026 (bolao/cdb2026/js/app.js) — fases dinâmicas, prazo por
 * fase, confrontos registrados pelo operador — COPIADO, não compartilhado (governança: scoring é
 * por app). matchPoints(), bônus por confronto (pelo TIME, #440), campeão/vice, desempate
 * rankEntriesBy() e o rateio "soma das posições" são transcrições do CDB2026 com a única
 * diferença de orientação explicada em "PLACAR A/B" abaixo.
 *
 * Transcrição independente em Python: bolao/lib2027/scripts/audit_scoring.py. Os dois motores
 * pontuam o MESMO fixture (scripts/scoring_fixtures.json) — se divergirem, um gate reprova.
 *
 * PLACAR A/B (decisão de modelo, lição R14 do plano 2027): todo placar de confronto — palpite e
 * resultado — é gravado na orientação do CONFRONTO (`goalsA` = gols do lado A, `goalsB` = do lado
 * B), nunca mandante/visitante. O mandante de cada perna é só exibição (`legs[leg].home`). No
 * CDB2026 a orientação era a do mandante e a volta invertia — isso gerou o AUDIT-05 (placar da
 * volta impresso invertido). Na Libertadores, a partir das quartas o mandante da volta é "o mais
 * bem colocado na campanha" (2026), que nem o participante nem a chave conhecem com antecedência.
 * Com A/B o agregado é soma direta e nenhum leitor precisa saber quem mandou.
 *
 * INÍCIO NA FASE DE GRUPOS (decisão do Eduardo, 2026-12-03: "Inscrições na fase de grupos, a gente
 * começa na fase de grupos e não pré libertadores"). O motor só conhece as fases de `data.phases`
 * (grupos-1…6 e mata-mata); as preliminares não existem para ele — registerDraw("fase-1") é
 * recusado como fase desconhecida, e não há pontuação nem janela para elas.
 *
 * JOGO ÚNICO (lição R1, final do CDB2026 v3.155/v3.156): `SINGLE_MATCH` é forma de primeira
 * classe. createTie() cria SÓ `legs.single`; saveLegResult() recusa "first"/"second" numa fase de
 * jogo único (e "single" numa de ida e volta). Leitura defensiva: tieLeg(tie, "single") usa
 * singleMatchOf() — `single` com placar, senão `first` com placar (estado legado), senão o que
 * existir; uma `second` num jogo único é FANTASMA e é ignorada. audit_scoring.py tem a mesma regra.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Lib2027Engine = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ENGINE_VERSION = "lib2027-engine-2";
  // Muda só quando a REGRA muda (valores, desempate, o que conta como acerto). Ver CHANGELOG.
  // "-groupstart" (v0.3.0, 2026-12-03): o bolão começa na fase de grupos — preliminares fora.
  var SCORING_RULE_VERSION = "rules-2026-07-13+lib2027-groupstart";

  var LIFECYCLE = Object.freeze({
    WAITING_FOR_OFFICIAL_DRAW: "WAITING_FOR_OFFICIAL_DRAW",
    WAITING_FOR_TEAMS: "WAITING_FOR_TEAMS",
    DRAW_LOCKED_CUTOFF_PENDING: "DRAW_LOCKED_CUTOFF_PENDING",
    PICKS_OPEN: "PICKS_OPEN",
    PICKS_CLOSED: "PICKS_CLOSED",
  });
  var KNOCKOUT_WINDOW = "mata-mata";

  /* ── básicos ───────────────────────────────────────────────────────────── */

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function legsFor(format) {
    if (format === "TWO_LEG") return ["first", "second"];
    if (format === "SINGLE_MATCH") return ["single"];
    return [];
  }
  function isGoal(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 20; }
  function parseGoal(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 20 ? n : null;
  }
  function hasScore(m) { return !!m && isGoal(m.goalsA) && isGoal(m.goalsB); }
  function isFinalStatus(m) { return !!m && String(m.status || "").toUpperCase() === "FINAL"; }

  function phaseDef(data, phaseId) {
    for (var i = 0; i < data.phases.length; i++) if (data.phases[i].id === phaseId) return data.phases[i];
    return null;
  }
  function phaseOfTie(data, tieId) {
    for (var i = 0; i < data.phases.length; i++) {
      var p = data.phases[i];
      if (p.tieIds && p.tieIds.indexOf(tieId) >= 0) return p;
    }
    return null;
  }
  function phaseOfGroupMatch(s, matchId) {
    var ph = (s && s.phases) || {};
    for (var id in ph) if (ph[id] && ph[id].matches && ph[id].matches[matchId]) return id;
    return null;
  }
  function bracketMode(config) { return !!(config && config.knockout && config.knockout.drawFixesPath); }

  // "W:E1" -> {kind:"winner", tie:"E1"}; anything else -> null (a club id).
  function parseRef(v) {
    var m = /^([WL]):(\S+)$/.exec(String(v == null ? "" : v));
    return m ? { kind: m[1] === "W" ? "winner" : "loser", tie: m[2] } : null;
  }
  function clubKnown(data, s, id) {
    return !!(id && ((data.clubs && data.clubs[id]) || (s && s.extraClubs && s.extraClubs[id])));
  }

  /* ── leitura de confrontos oficiais ───────────────────────────────────── */

  // Regra canônica do jogo único (a MESMA de audit_scoring.single_match_of()).
  function singleMatchOf(legs) {
    var sg = legs && legs.single, f = legs && legs.first;
    if (hasScore(sg)) return sg;
    if (hasScore(f)) return f;
    return sg || f || null;
  }
  function tieLeg(tie, leg) {
    return leg === "single" ? singleMatchOf(tie && tie.legs) : (tie && tie.legs ? tie.legs[leg] || null : null);
  }
  function getTie(s, data, tieId) {
    var p = phaseOfTie(data, tieId);
    var t = p && s && s.phases && s.phases[p.id] && s.phases[p.id].ties ? s.phases[p.id].ties[tieId] : null;
    return t || null;
  }

  // Times OFICIAIS de um confronto: o clube gravado, ou o vencedor oficial do confronto de origem.
  function officialTieTeams(s, data, tieId, _depth) {
    var depth = _depth || 0;
    var tie = getTie(s, data, tieId);
    if (!tie || depth > 12) return { teamA: null, teamB: null };
    function side(team, ref) {
      if (team) return team;
      var r = parseRef(ref);
      if (!r) return null;
      return r.kind === "winner" ? officialQualified(s, data, r.tie, depth + 1) : officialLoser(s, data, r.tie, depth + 1);
    }
    return { teamA: side(tie.teamA, tie.sideA), teamB: side(tie.teamB, tie.sideB) };
  }
  function officialQualified(s, data, tieId, _depth) {
    var tie = getTie(s, data, tieId);
    if (!tie || !(tie.advanceSide === "A" || tie.advanceSide === "B")) return null;
    var t = officialTieTeams(s, data, tieId, _depth);
    return tie.advanceSide === "A" ? t.teamA : t.teamB;
  }
  function officialLoser(s, data, tieId, _depth) {
    var tie = getTie(s, data, tieId);
    if (!tie || !(tie.advanceSide === "A" || tie.advanceSide === "B")) return null;
    var t = officialTieTeams(s, data, tieId, _depth);
    return tie.advanceSide === "A" ? t.teamB : t.teamA;
  }

  /* ── pontuação por partida (CDB2026 matchPoints, orientação A/B) ──────── */

  // Mutuamente exclusivo: exato 10 | resultado 5 | gols de um lado 1 (por lado). null = sem
  // resultado ou sem palpite (não pontua, não é "erro").
  function matchPoints(pick, result, sc) {
    if (!pick || !result || !hasScore(result)) return null;
    if (!hasScore(pick)) return null;
    if (pick.goalsA === result.goalsA && pick.goalsB === result.goalsB) return { pts: sc.exact, type: "exact" };
    var ps = Math.sign(pick.goalsA - pick.goalsB), rs = Math.sign(result.goalsA - result.goalsB);
    if (ps === rs) return { pts: sc.result, type: "result" };
    var pts = 0;
    if (pick.goalsA === result.goalsA) pts += sc.side;
    if (pick.goalsB === result.goalsB) pts += sc.side;
    return { pts: pts, type: pts > 0 ? "side" : "miss" };
  }
  // Partida de grupo: mandante = A.
  function groupAsAB(m) { return m ? { goalsA: m.goalsHome, goalsB: m.goalsAway, status: m.status } : null; }

  function aggregate(legsObj, format) {
    var legs = legsFor(format), a = 0, b = 0;
    for (var i = 0; i < legs.length; i++) {
      var m = legs[i] === "single" ? singleMatchOf(legsObj) : legsObj && legsObj[legs[i]];
      if (!hasScore(m)) return null;
      a += m.goalsA; b += m.goalsB;
    }
    return legs.length ? { a: a, b: b } : null;
  }
  // Lado que avança num palpite/resultado: agregado decisivo manda; empate -> advanceSide (pênaltis).
  function pickSide(p, format) {
    if (!p) return null;
    var agg = aggregate(p.legs, format);
    if (agg && agg.a !== agg.b) return agg.a > agg.b ? "A" : "B";
    return p.advanceSide === "A" || p.advanceSide === "B" ? p.advanceSide : null;
  }

  /**
   * validateTiePick(pick, format) -> null | "missing" | "missingLeg" | "tieNeedsAdvance" |
   *   "inconsistentAdvance". Regra do CDB2026 validatePicks(): todas as pernas com placar 0–20;
   *   agregado empatado exige quem avança; agregado decisivo não pode contradizer advanceSide.
   */
  function validateTiePick(p, format) {
    if (!p) return "missing";
    var legs = legsFor(format);
    for (var i = 0; i < legs.length; i++) {
      var m = p.legs && p.legs[legs[i]];
      if (!hasScore(m)) return "missingLeg";
    }
    var agg = aggregate(p.legs, format);
    if (agg.a === agg.b) return (p.advanceSide === "A" || p.advanceSide === "B") ? null : "tieNeedsAdvance";
    var side = agg.a > agg.b ? "A" : "B";
    if (p.advanceSide && p.advanceSide !== side) return "inconsistentAdvance";
    return null;
  }
  function validateGroupPick(p) {
    if (!p) return "missing";
    return isGoal(p.goalsHome) && isGoal(p.goalsAway) ? null : "missingScore";
  }

  /* ── chave (mata-mata) ────────────────────────────────────────────────── */

  var BRACKET_ROUNDS = [{ id: "R16" }, { id: "QF" }, { id: "SF" }, { id: "F" }];
  function knockoutPhases(data) { return data.phases.filter(function (p) { return p.stage === "knockout"; }); }

  // Lados de um confronto do mata-mata: do sorteio registrado ou, sem ele, da topologia padrão.
  function bracketSides(s, data, tieId) {
    var tie = getTie(s, data, tieId);
    if (tie && (tie.sideA || tie.sideB)) return [tie.sideA || null, tie.sideB || null];
    var topo = data.knockoutTopology || {};
    return topo[tieId] ? topo[tieId].slice() : [null, null];
  }

  /**
   * bracketSpec(s, data) -> spec para BolaoBracket.defineBracket() (bolao/shared/bracket).
   * Oitavas: lados semeados "O1-A"/"O1-B". Demais: "Winner Match <tie>" (formato aceito pelo core).
   */
  function bracketSpec(s, data) {
    var matches = [];
    knockoutPhases(data).forEach(function (p) {
      p.tieIds.forEach(function (id) {
        var a, b;
        if (p.bracketRound === "R16") { a = id + "-A"; b = id + "-B"; }
        else {
          var sides = bracketSides(s, data, id);
          var ra = parseRef(sides[0]), rb = parseRef(sides[1]);
          a = ra ? (ra.kind === "winner" ? "Winner Match " : "Loser Match ") + ra.tie : (sides[0] || id + "-A");
          b = rb ? (rb.kind === "winner" ? "Winner Match " : "Loser Match ") + rb.tie : (sides[1] || id + "-B");
        }
        matches.push({ id: id, round: p.bracketRound, a: a, b: b, phase: p.id, format: p.format });
      });
    });
    return { rounds: BRACKET_ROUNDS, matches: matches, final: "F" };
  }
  function bracketSeeds(s, data) {
    var seeds = {};
    var p = phaseDef(data, "oitavas");
    p.tieIds.forEach(function (id) {
      var t = getTie(s, data, id);
      if (t && t.teamA) seeds[id + "-A"] = t.teamA;
      if (t && t.teamB) seeds[id + "-B"] = t.teamB;
    });
    return seeds;
  }

  // Resolvedor próprio (independente do core compartilhado): times PREVISTOS de cada confronto do
  // mata-mata segundo os palpites do participante, a partir das oitavas oficiais.
  function predictedBracket(s, data, picks) {
    var spec = bracketSpec(s, data), seeds = bracketSeeds(s, data);
    var out = {}, winners = {}, losers = {};
    var byId = {};
    spec.matches.forEach(function (m) { byId[m.id] = m; });
    function team(slot) {
      var mm = /^(Winner|Loser) Match (\S+)$/.exec(slot);
      if (!mm) return seeds[slot] || null;
      resolveOne(mm[2]);
      return (mm[1] === "Winner" ? winners : losers)[mm[2]] || null;
    }
    function resolveOne(id) {
      if (out[id]) return;
      var m = byId[id];
      out[id] = { teamA: null, teamB: null, side: null, winner: null, loser: null };
      var a = team(m.a), b = team(m.b);
      var side = (a && b) ? pickSide((picks || {})[id], m.format) : null;
      out[id] = { teamA: a, teamB: b, side: side, winner: side ? (side === "A" ? a : b) : null, loser: side ? (side === "A" ? b : a) : null };
      if (side) { winners[id] = out[id].winner; losers[id] = out[id].loser; }
    }
    spec.matches.forEach(function (m) { resolveOne(m.id); });
    return out;
  }

  /* ── prazos e ciclo de vida (CDB2026 effectivePhaseCutoffMs/phaseLifecycle) ── */

  function phaseKickoffs(s, data, phaseId) {
    var p = phaseDef(data, phaseId), ph = s && s.phases && s.phases[phaseId];
    var out = [];
    if (!p || !ph) return out;
    if (p.format === "GROUP_ROUND") {
      Object.keys(ph.matches || {}).forEach(function (k) { out.push(ph.matches[k].kickoff || null); });
    } else {
      Object.keys(ph.ties || {}).forEach(function (k) {
        var t = ph.ties[k];
        legsFor(p.format).forEach(function (leg) { var m = tieLeg(t, leg); out.push(m ? m.kickoff || null : null); });
      });
    }
    return out;
  }
  function firstKickoffMs(s, data, phaseId) {
    var best = null;
    phaseKickoffs(s, data, phaseId).forEach(function (k) {
      if (!k) return;
      var ms = new Date(k).getTime();
      if (isFinite(ms) && (best === null || ms < best)) best = ms;
    });
    return best;
  }
  /**
   * Prazo da fase: 1º kickoff conhecido − offset. Um prazo manual (`cutoffAt`) MAIS CEDO prevalece:
   * o horário do jogo só ANTECIPA, nunca adia (lição R3 — a final do CDB2026 quase reabriu). Sem
   * kickoff, vale o manual; sem nenhum dos dois, null (fase não abre — lição R2).
   */
  function effectiveCutoffMs(s, data, config, phaseId) {
    var first = firstKickoffMs(s, data, phaseId);
    var manual = s && s.phases && s.phases[phaseId] && s.phases[phaseId].cutoffAt;
    var manualMs = manual ? new Date(manual).getTime() : NaN;
    var offset = (config && config.picks && typeof config.picks.cutoffOffsetMs === "number") ? config.picks.cutoffOffsetMs : 3600000;
    if (first !== null) {
      var derived = first - offset;
      return isFinite(manualMs) ? Math.min(manualMs, derived) : derived;
    }
    return isFinite(manualMs) ? manualMs : null;
  }

  function drawIsOfficial(d) { return !!(d && typeof d.source === "string" && d.source.trim() && d.at); }
  function phaseRegisteredCount(s, data, phaseId) {
    var p = phaseDef(data, phaseId), ph = s && s.phases && s.phases[phaseId];
    if (!p || !ph) return 0;
    return Object.keys((p.format === "GROUP_ROUND" ? ph.matches : ph.ties) || {}).length;
  }
  function phaseDrawLocked(s, data, phaseId) {
    var p = phaseDef(data, phaseId), ph = s && s.phases && s.phases[phaseId];
    return !!(p && ph && drawIsOfficial(ph.officialDraw) && phaseRegisteredCount(s, data, phaseId) === p.expected);
  }
  function phaseTeamsKnown(s, data, phaseId) {
    var p = phaseDef(data, phaseId), ph = s && s.phases && s.phases[phaseId];
    if (!p || !ph) return false;
    if (p.format === "GROUP_ROUND") {
      return Object.keys(ph.matches || {}).every(function (k) { return ph.matches[k].home && ph.matches[k].away; });
    }
    return p.tieIds.every(function (id) { var t = officialTieTeams(s, data, id); return !!(t.teamA && t.teamB); });
  }
  // Janela de palpite de uma fase: no modo chave, as quatro fases do mata-mata são UMA janela.
  function windowOf(data, config, phaseId) {
    var p = phaseDef(data, phaseId);
    return p && p.stage === "knockout" && bracketMode(config) ? KNOCKOUT_WINDOW : phaseId;
  }
  function windowIds(data, config) {
    var seen = [], out = [];
    data.phases.forEach(function (p) {
      var w = windowOf(data, config, p.id);
      if (seen.indexOf(w) < 0) { seen.push(w); out.push(w); }
    });
    return out;
  }
  function windowPhases(data, config, windowId) {
    if (windowId === KNOCKOUT_WINDOW) return knockoutPhases(data).map(function (p) { return p.id; });
    return [windowId];
  }

  /**
   * windowLifecycle(s, data, config, windowId, now) -> {state, cutoffMs, open, phases}
   * Estado DERIVADO de fatos independentes (CDB2026 2026-08-11): sorteio oficial registrado com o
   * número certo de confrontos? times conhecidos? prazo conhecido? já passou? Várias janelas podem
   * estar abertas ao mesmo tempo (as seis rodadas de grupos abrem juntas no sorteio de 17/03).
   * Chave (modo drawFixesPath): exige o sorteio das QUATRO fases do mata-mata registrado (oitavas
   * com clubes, demais com a topologia) e trava inteira no prazo das oitavas.
   */
  function windowLifecycle(s, data, config, windowId, now) {
    var t = now == null ? Date.now() : now;
    var ids = windowPhases(data, config, windowId);
    var head = ids[0];
    var drawn = ids.every(function (id) { return phaseDrawLocked(s, data, id); });
    if (!drawn) return { state: LIFECYCLE.WAITING_FOR_OFFICIAL_DRAW, cutoffMs: null, open: false, phases: ids };
    var cutoffMs = effectiveCutoffMs(s, data, config, head);
    if (cutoffMs !== null && t >= cutoffMs) return { state: LIFECYCLE.PICKS_CLOSED, cutoffMs: cutoffMs, open: false, phases: ids };
    if (!phaseTeamsKnown(s, data, head)) return { state: LIFECYCLE.WAITING_FOR_TEAMS, cutoffMs: cutoffMs, open: false, phases: ids };
    var requireKick = !(config && config.picks && config.picks.requireKickoffToOpen === false);
    if (cutoffMs === null || (requireKick && firstKickoffMs(s, data, head) === null)) {
      return { state: LIFECYCLE.DRAW_LOCKED_CUTOFF_PENDING, cutoffMs: null, open: false, phases: ids };
    }
    return { state: LIFECYCLE.PICKS_OPEN, cutoffMs: cutoffMs, open: true, phases: ids };
  }
  function phaseLifecycle(s, data, config, phaseId, now) {
    return windowLifecycle(s, data, config, windowOf(data, config, phaseId), now);
  }
  function openWindows(s, data, config, now) {
    return windowIds(data, config).filter(function (w) { return windowLifecycle(s, data, config, w, now).open; });
  }

  /* ── inscrição (uma entrada para o bolão inteiro; roster congelado = CDB2026) ── */

  /**
   * registrationState -> {open, notYetOpen, closesAtMs, late}
   * Inscrição NA FASE DE GRUPOS (decisão do Eduardo, 2026-12-03). ABRE quando a janela de
   * `opensWithPhase` (grupos-1) está PICKS_OPEN — sorteio oficial dos grupos registrado e horário
   * oficial conhecido — e FECHA no prazo de `closesWithPhase` (grupos-1: 1º kickoff − 1h; um
   * `closesAt` manual ou `s.registrationClosedAt` mais cedo prevalece). Reabrir palpites de fases
   * seguintes (a chave do mata-mata) NUNCA reabre inscrição (invariante do CDB2026
   * `entryRosterFrozen`: PICKS_OPEN pode alternar por fase; ENTRY_CREATION_ALLOWED não volta a
   * true). Sem `opensWithPhase`, abre desde já (comportamento anterior). `lateEntry.allowed`
   * (desligado) estenderia até o prazo de `untilPhase`.
   */
  function registrationState(s, data, config, now) {
    var t = now == null ? Date.now() : now;
    var reg = (config && config.registration) || {};
    var late = reg.lateEntry && reg.lateEntry.allowed;
    var phaseId = late ? (reg.lateEntry.untilPhase || reg.closesWithPhase) : reg.closesWithPhase;
    var cands = [];
    var phaseCut = phaseId ? effectiveCutoffMs(s, data, config, phaseId) : null;
    if (phaseCut !== null) cands.push(phaseCut);
    if (!late && reg.closesAt) { var m = new Date(reg.closesAt).getTime(); if (isFinite(m)) cands.push(m); }
    if (s && s.registrationClosedAt) { var c = new Date(s.registrationClosedAt).getTime(); if (isFinite(c)) cands.push(c); }
    var closes = cands.length ? Math.min.apply(null, cands) : null;
    var beforeClose = closes === null || t < closes;
    // Abertura: a janela da fase de abertura tem de estar aberta (sorteio + horário oficiais). Depois
    // do prazo, `beforeClose` é falso para sempre — nada reabre.
    var opened = !reg.opensWithPhase || (phaseDef(data, reg.opensWithPhase) !== null &&
      windowLifecycle(s, data, config, windowOf(data, config, reg.opensWithPhase), t).open);
    return { open: beforeClose && opened, notYetOpen: beforeClose && !opened, closesAtMs: closes, late: !!late };
  }

  /* ── palpites: completude, mescla respeitando prazo ───────────────────── */

  /** Problemas que impedem salvar: toda janela ABERTA tem de estar completa (CDB2026). */
  function validateOpenWindows(picks, s, data, config, now) {
    var issues = [];
    picks = picks || {};
    openWindows(s, data, config, now).forEach(function (w) {
      if (w === KNOCKOUT_WINDOW) {
        var pred = predictedBracket(s, data, picks.ties || {});
        bracketSpec(s, data).matches.forEach(function (m) {
          var pr = pred[m.id];
          if (!pr.teamA || !pr.teamB) { issues.push({ window: w, id: m.id, code: "waiting" }); return; }
          var code = validateTiePick((picks.ties || {})[m.id], m.format);
          if (code) issues.push({ window: w, id: m.id, code: code });
        });
        return;
      }
      var p = phaseDef(data, w), ph = s.phases[w];
      if (p.format === "GROUP_ROUND") {
        Object.keys(ph.matches).sort().forEach(function (mid) {
          var code = validateGroupPick((picks.groupMatches || {})[mid]);
          if (code) issues.push({ window: w, id: mid, code: code });
        });
      } else {
        p.tieIds.forEach(function (id) {
          var code = validateTiePick((picks.ties || {})[id], p.format);
          if (code) issues.push({ window: w, id: id, code: code });
        });
      }
    });
    return issues;
  }

  /**
   * mergePicksForSave(oldPicks, newPicks, s, data, config, now) -> {picks, ignored}
   * Só os palpites de janelas ABERTAS agora são aceitos; os de janelas fechadas (ou ainda não
   * abertas) permanecem EXATAMENTE como estavam. É o "prazo por fase" aplicado no salvamento.
   */
  function mergePicksForSave(oldPicks, newPicks, s, data, config, now) {
    var out = { ties: clone((oldPicks && oldPicks.ties) || {}), groupMatches: clone((oldPicks && oldPicks.groupMatches) || {}) };
    if (oldPicks && oldPicks.groupQualifiers) out.groupQualifiers = clone(oldPicks.groupQualifiers);
    var open = openWindows(s, data, config, now), ignored = [];
    function windowOfTie(id) { var p = phaseOfTie(data, id); return p ? windowOf(data, config, p.id) : null; }
    var nt = (newPicks && newPicks.ties) || {};
    var tieKeys = Object.keys(nt).concat(Object.keys(out.ties)).filter(function (k, i, a) { return a.indexOf(k) === i; });
    tieKeys.forEach(function (id) {
      var w = windowOfTie(id);
      if (w && open.indexOf(w) >= 0) {
        if (nt[id]) out.ties[id] = clone(nt[id]); else delete out.ties[id];
      } else if (JSON.stringify(nt[id] || null) !== JSON.stringify(out.ties[id] || null) && nt[id] !== undefined) {
        ignored.push(id);
      }
    });
    var ng = (newPicks && newPicks.groupMatches) || {};
    Object.keys(ng).forEach(function (mid) {
      var w = phaseOfGroupMatch(s, mid);
      if (w && open.indexOf(w) >= 0) out.groupMatches[mid] = clone(ng[mid]);
      else if (JSON.stringify(ng[mid]) !== JSON.stringify(out.groupMatches[mid] || null)) ignored.push(mid);
    });
    return { picks: out, ignored: ignored };
  }

  /* ── pontuação da entrada (CDB2026 scoreEntry) ───────────────────────── */

  function predictedAdvancer(entry, s, data, config, tieId, _pred) {
    var p = phaseOfTie(data, tieId);
    var pick = ((entry && entry.picks && entry.picks.ties) || {})[tieId];
    if (!pick || !p) return null;
    if (p.stage === "knockout" && bracketMode(config)) {
      var pred = _pred || predictedBracket(s, data, entry.picks.ties);
      return pred[tieId] ? pred[tieId].winner : null;
    }
    var side = pickSide(pick, p.format);
    if (!side) return null;
    // SIDE vs TEAM (#440): o bônus é do TIME que a entrada previu (snapshot do palpite).
    var off = officialTieTeams(s, data, tieId);
    var tA = pick.teamA !== undefined ? pick.teamA : off.teamA;
    var tB = pick.teamB !== undefined ? pick.teamB : off.teamB;
    return side === "A" ? tA : tB;
  }

  /** Final oficialmente decidida: classificado gravado + jogo único com placar e status FINAL. */
  function finalDecided(s, data) {
    var tie = getTie(s, data, "F");
    if (!tie || !(tie.advanceSide === "A" || tie.advanceSide === "B")) return null;
    var m = tieLeg(tie, "single");
    if (!hasScore(m) || !isFinalStatus(m)) return null;
    var t = officialTieTeams(s, data, "F");
    if (!t.teamA || !t.teamB) return null;
    return { tie: tie, match: m, champion: tie.advanceSide === "A" ? t.teamA : t.teamB,
             runnerUp: tie.advanceSide === "A" ? t.teamB : t.teamA, teamA: t.teamA, teamB: t.teamB };
  }
  function predictedPodium(entry, s, data, config, _pred) {
    var picks = (entry && entry.picks && entry.picks.ties) || {};
    if (bracketMode(config)) {
      var pred = _pred || predictedBracket(s, data, picks);
      return { champion: pred.F ? pred.F.winner : null, runnerUp: pred.F ? pred.F.loser : null };
    }
    var p = picks.F;
    var side = pickSide(p, "SINGLE_MATCH");
    if (!side) return { champion: null, runnerUp: null };
    return { champion: side === "A" ? p.teamA : p.teamB, runnerUp: side === "A" ? p.teamB : p.teamA };
  }

  /** Bônus de classificados do grupo — SEM PRECEDENTE em 2026, desligado por padrão. */
  function groupQualifierPoints(entry, s, config) {
    var gq = config && config.scoring && config.scoring.groupQualifier;
    var out = { pts: 0, detail: {} };
    if (!gq || !gq.enabled) return out;
    var off = (s && s.groupsFinal) || {}, mine = (entry && entry.picks && entry.picks.groupQualifiers) || {};
    Object.keys(off).sort().forEach(function (g) {
      var o = off[g] || {}, p = mine[g] || {};
      if (!o.first || !o.second) return;
      var pts = 0;
      [["first", "second"], ["second", "first"]].forEach(function (pair) {
        var t = p[pair[0]];
        if (!t) return;
        if (t === o[pair[0]]) pts += gq.perQualifier + gq.exactPosition;
        else if (t === o[pair[1]]) pts += gq.perQualifier;
      });
      out.detail[g] = pts; out.pts += pts;
    });
    return out;
  }

  /**
   * scoreEntry(entry, s, data, config) -> {total, detail:{matches, ties, champion?, runnerUp?, groupQualifier}}
   * - partida (mata-mata, cada perna; grupo, cada jogo): matchPoints — pela VAGA
   *   (tie id + perna), como o CDB2026: o clube real "herda" a posição do palpite;
   * - quem avança: tieBonus quando o TIME previsto é o TIME classificado (#440);
   * - campeão/vice: só com a final decidida (finalDecided).
   */
  function scoreEntry(entry, s, data, config) {
    var sc = config.scoring, total = 0;
    var detail = { matches: {}, ties: {}, groupQualifier: {} };
    var picks = (entry && entry.picks) || {};
    var pred = bracketMode(config) ? predictedBracket(s, data, picks.ties || {}) : null;
    data.phases.forEach(function (p) {
      var ph = s && s.phases && s.phases[p.id];
      if (!ph) return;
      if (p.format === "GROUP_ROUND") {
        Object.keys(ph.matches || {}).sort().forEach(function (mid) {
          var r = matchPoints(groupAsAB((picks.groupMatches || {})[mid]), groupAsAB(ph.matches[mid]), sc.match);
          if (!r) return;
          detail.matches[mid] = r; total += r.pts;
        });
        return;
      }
      p.tieIds.forEach(function (tieId) {
        var tie = (ph.ties || {})[tieId];
        if (!tie) return;
        var pk = (picks.ties || {})[tieId] || null;
        legsFor(p.format).forEach(function (leg) {
          var pl = pk ? (leg === "single" ? singleMatchOf(pk.legs) : pk.legs && pk.legs[leg]) : null;
          var r = matchPoints(pl, tieLeg(tie, leg), sc.match);
          if (!r) return;
          detail.matches[tieId + ":" + leg] = r; total += r.pts;
        });
        var real = officialQualified(s, data, tieId);
        if (real && pk) {
          var mine = predictedAdvancer(entry, s, data, config, tieId, pred);
          if (mine) {
            var hit = mine === real;
            detail.ties[tieId] = { pts: hit ? sc.tieBonus : 0, type: hit ? "hit" : "miss" };
            total += detail.ties[tieId].pts;
          }
        }
      });
    });
    var fin = finalDecided(s, data);
    if (fin) {
      var pp = predictedPodium(entry, s, data, config, pred);
      if (pp.champion) {
        var hc = pp.champion === fin.champion;
        detail.champion = { pts: hc ? sc.bonus.champion : 0, type: hc ? "exact" : "miss" };
        total += detail.champion.pts;
      }
      if (pp.runnerUp) {
        var hr = pp.runnerUp === fin.runnerUp;
        detail.runnerUp = { pts: hr ? sc.bonus.runnerUp : 0, type: hr ? "exact" : "miss" };
        total += detail.runnerUp.pts;
      }
    }
    var gq = groupQualifierPoints(entry, s, config);
    detail.groupQualifier = gq.detail; total += gq.pts;
    return { total: total, detail: detail };
  }

  function hitChampion(d) { return d && d.champion && d.champion.pts > 0 ? 1 : 0; }
  function hitRunnerUp(d) { return d && d.runnerUp && d.runnerUp.pts > 0 ? 1 : 0; }
  function countExact(d) {
    var n = 0;
    Object.keys((d && d.matches) || {}).forEach(function (k) { if (d.matches[k].type === "exact") n++; });
    return n;
  }
  function rankKey(it) { return it.total + ":" + hitChampion(it.detail) + ":" + hitRunnerUp(it.detail) + ":" + countExact(it.detail); }

  /** CDB2026 rankEntriesBy(): total → campeão → vice → exatos; empatados dividem o rank; sem nome. */
  function rankEntries(entries, s, data, config) {
    var scored = (entries || []).map(function (e, i) {
      var r = scoreEntry(e, s, data, config);
      return { entry: e, total: r.total, detail: r.detail, _i: i };
    });
    scored.sort(function (a, b) {
      return (b.total - a.total) || (hitChampion(b.detail) - hitChampion(a.detail)) ||
        (hitRunnerUp(b.detail) - hitRunnerUp(a.detail)) || (countExact(b.detail) - countExact(a.detail)) || (a._i - b._i);
    });
    var rank = 0, prev = null;
    scored.forEach(function (it, i) {
      var k = rankKey(it);
      if (k !== prev) { rank = i + 1; prev = k; }
      it.rank = rank; it.key = k; delete it._i;
    });
    return scored;
  }

  /** Rateio 70/20/10 entre PAGAS; empatados dividem a SOMA das posições ocupadas; centavos. */
  function payouts(ranked, pot, prizes) {
    var pct = [prizes.first, prizes.second, prizes.third], groups = [], out = [];
    ranked.forEach(function (it) {
      var last = groups[groups.length - 1];
      if (last && last[0].key === it.key) last.push(it); else groups.push([it]);
    });
    var place = 1;
    for (var gi = 0; gi < groups.length && place <= pct.length; gi++) {
      var g = groups[gi], share = 0;
      for (var pl = place; pl < place + g.length; pl++) if (pl <= pct.length) share += pct[pl - 1];
      var amount = Math.round((pot * share / g.length) * 100) / 100;
      g.forEach(function (it) { out.push({ id: it.entry.id, entryName: it.entry.entryName || "?", place: place, amount: amount, tied: g.length > 1 }); });
      place += g.length;
    }
    return out;
  }
  function liveEntries(s) {
    var del = {};
    ((s && s.deletedIds) || []).forEach(function (id) { del[id] = 1; });
    return ((s && s.entries) || []).filter(function (e) { return !del[e.id]; });
  }
  /** Resultado final do bolão — null até a final estar oficialmente decidida. */
  function finalStandings(s, data, config) {
    var fin = finalDecided(s, data);
    if (!fin) return null;
    var paid = (s && s.paid) || {};
    var entries = liveEntries(s).filter(function (e) { return paid[e.id]; });
    var pot = entries.length * (config.entryFee || 5);
    if (!pot) return null;
    var ranked = rankEntries(entries, s, data, config);
    return { pot: pot, payouts: payouts(ranked, pot, config.prizes), champion: fin.champion, runnerUp: fin.runnerUp };
  }

  /* ── operador: registrar sorteios e resultados (forma de produção) ───── */

  function emptyState() {
    return { entries: [], deletedIds: [], paid: {}, phases: {}, groups: {}, groupsFinal: {}, extraClubs: {} };
  }
  function legShell(spec, defHome) {
    spec = spec || {};
    return { kickoff: spec.kickoff || null, home: spec.home === "B" ? "B" : spec.home === "A" ? "A" : defHome,
             goalsA: null, goalsB: null, status: "SCHEDULED" };
  }
  /**
   * createTie(format, spec) — R1: SINGLE_MATCH cria SÓ `legs.single`. Pernas que não pertencem ao
   * formato são RECUSADAS (não ignoradas): um "first" numa final é erro do operador, não um detalhe.
   */
  function createTie(format, spec) {
    var allowed = legsFor(format);
    if (!allowed.length) throw new Error("createTie: formato sem confronto: " + format);
    var given = Object.keys((spec && spec.legs) || {});
    given.forEach(function (k) { if (allowed.indexOf(k) < 0) throw new Error("createTie: perna '" + k + "' não existe em " + format + " (permitidas: " + allowed.join(", ") + ")"); });
    var legs = {};
    allowed.forEach(function (leg, i) { legs[leg] = legShell(spec.legs && spec.legs[leg], leg === "second" ? "B" : "A"); });
    var t = { legs: legs, advanceSide: null };
    if (spec.teamA) t.teamA = String(spec.teamA); else if (spec.sideA) t.sideA = String(spec.sideA);
    if (spec.teamB) t.teamB = String(spec.teamB); else if (spec.sideB) t.sideB = String(spec.sideB);
    return t;
  }

  /**
   * registerDraw(s, data, phaseId, {source, at, cutoffAt?, ties:[{id, teamA|sideA, teamB|sideB, legs}]})
   * Valida: fase de confrontos, ids da fase, número esperado, clubes do catálogo (ou referência
   * "W:<tie>" a um confronto de fase anterior), clube repetido, pernas do formato. Devolve novo estado.
   */
  function registerDraw(s, data, phaseId, draw) {
    var p = phaseDef(data, phaseId);
    if (!p || p.format === "GROUP_ROUND") throw new Error("registerDraw: fase de confrontos desconhecida: " + phaseId);
    if (!draw || !drawIsOfficial(draw)) throw new Error("registerDraw: sorteio precisa de source e at (proveniência)");
    var ties = draw.ties || [];
    if (ties.length !== p.expected) throw new Error("registerDraw: " + phaseId + " espera " + p.expected + " confrontos, veio " + ties.length);
    var seen = {}, clubs = {};
    var out = {};
    ties.forEach(function (td) {
      if (p.tieIds.indexOf(td.id) < 0) throw new Error("registerDraw: confronto " + td.id + " não pertence a " + phaseId);
      if (seen[td.id]) throw new Error("registerDraw: confronto repetido " + td.id);
      seen[td.id] = 1;
      ["A", "B"].forEach(function (side) {
        var team = td["team" + side], ref = td["side" + side];
        if (team) {
          if (!clubKnown(data, s, String(team))) throw new Error("registerDraw: clube desconhecido " + team + " (" + td.id + ") — use o id ESPN");
          if (clubs[team]) throw new Error("registerDraw: clube " + team + " em dois confrontos");
          clubs[team] = 1;
        } else {
          var r = parseRef(ref);
          if (!r) throw new Error("registerDraw: " + td.id + " lado " + side + " sem clube nem referência");
          var src = phaseOfTie(data, r.tie);
          if (!src || data.phases.indexOf(src) >= data.phases.indexOf(p)) throw new Error("registerDraw: referência " + ref + " não é de fase anterior");
        }
      });
      out[td.id] = createTie(p.format, td);
    });
    var ns = clone(s || emptyState());
    ns.phases = ns.phases || {};
    ns.phases[phaseId] = { officialDraw: { source: String(draw.source), at: String(draw.at) },
                           cutoffAt: draw.cutoffAt || null, ties: out };
    return ns;
  }

  /**
   * registerGroupDraw(s, data, {source, at, groups:{A:[4 ids],…}, matches:[{id, group, round, home, away, kickoff}]})
   * 8 grupos × 4, 96 jogos (16 por rodada), cada clube 6 jogos, todos do próprio grupo.
   */
  function registerGroupDraw(s, data, draw) {
    if (!draw || !drawIsOfficial(draw)) throw new Error("registerGroupDraw: sorteio precisa de source e at");
    var groups = draw.groups || {}, letters = Object.keys(groups).sort();
    if (letters.join("") !== "ABCDEFGH") throw new Error("registerGroupDraw: grupos A–H obrigatórios");
    var groupOf = {};
    letters.forEach(function (g) {
      if ((groups[g] || []).length !== 4) throw new Error("registerGroupDraw: grupo " + g + " precisa de 4 clubes");
      groups[g].forEach(function (c) {
        if (!clubKnown(data, s, String(c))) throw new Error("registerGroupDraw: clube desconhecido " + c);
        if (groupOf[c]) throw new Error("registerGroupDraw: clube " + c + " em dois grupos");
        groupOf[c] = g;
      });
    });
    var rounds = {}, games = {}, ids = {};
    (draw.matches || []).forEach(function (m) {
      if (ids[m.id]) throw new Error("registerGroupDraw: jogo repetido " + m.id);
      ids[m.id] = 1;
      if (!(m.round >= 1 && m.round <= 6)) throw new Error("registerGroupDraw: rodada inválida em " + m.id);
      if (groupOf[m.home] !== m.group || groupOf[m.away] !== m.group || m.home === m.away) throw new Error("registerGroupDraw: " + m.id + " fora do grupo " + m.group);
      rounds[m.round] = rounds[m.round] || {};
      rounds[m.round][m.id] = { id: m.id, group: m.group, round: m.round, home: String(m.home), away: String(m.away),
                                kickoff: m.kickoff || null, goalsHome: null, goalsAway: null, status: "SCHEDULED" };
      games[m.home] = (games[m.home] || 0) + 1; games[m.away] = (games[m.away] || 0) + 1;
    });
    for (var r = 1; r <= 6; r++) if (Object.keys(rounds[r] || {}).length !== 16) throw new Error("registerGroupDraw: rodada " + r + " precisa de 16 jogos");
    Object.keys(groupOf).forEach(function (c) { if (games[c] !== 6) throw new Error("registerGroupDraw: clube " + c + " com " + (games[c] || 0) + " jogos (esperado 6)"); });
    var ns = clone(s || emptyState());
    ns.groups = clone(groups);
    for (var k = 1; k <= 6; k++) {
      ns.phases["grupos-" + k] = { officialDraw: { source: String(draw.source), at: String(draw.at) }, cutoffAt: null, matches: rounds[k] };
    }
    return ns;
  }

  /**
   * registerKnockoutDraw(s, data, {source, at, ties:[{id:"O1", teamA, teamB, legs}], topology?, kickoffs?})
   * Um sorteio (02/06) cria as QUATRO fases do mata-mata: oitavas com clubes; quartas, semi e
   * final com os lados da topologia (padrão data.knockoutTopology). A final nasce JOGO ÚNICO (R1).
   * `legs` opcionais por confronto não-oitavas vêm em `kickoffs` ({Q1:{first:{kickoff}}, F:{single:{kickoff}}}).
   */
  function registerKnockoutDraw(s, data, draw) {
    var ns = registerDraw(s, data, "oitavas", { source: draw.source, at: draw.at, cutoffAt: draw.cutoffAt, ties: draw.ties });
    var topo = Object.assign({}, data.knockoutTopology || {}, draw.topology || {});
    ["quartas", "semifinal", "final"].forEach(function (pid) {
      var p = phaseDef(data, pid);
      ns = registerDraw(ns, data, pid, {
        source: draw.source, at: draw.at,
        ties: p.tieIds.map(function (id) {
          if (!topo[id]) throw new Error("registerKnockoutDraw: topologia sem " + id);
          return { id: id, sideA: topo[id][0], sideB: topo[id][1], legs: (draw.kickoffs || {})[id] };
        }),
      });
    });
    return ns;
  }

  /** setKickoff — gravar/alterar o horário de uma perna (operador). Perna fora do formato: erro. */
  function setKickoff(s, data, tieId, leg, kickoff) {
    var p = phaseOfTie(data, tieId);
    if (!p) throw new Error("setKickoff: confronto desconhecido " + tieId);
    if (legsFor(p.format).indexOf(leg) < 0) throw new Error("setKickoff: perna '" + leg + "' não existe em " + p.format);
    var ns = clone(s), t = ns.phases[p.id] && ns.phases[p.id].ties[tieId];
    if (!t) throw new Error("setKickoff: confronto " + tieId + " não registrado");
    t.legs[leg].kickoff = kickoff || null;
    return ns;
  }

  /**
   * saveLegResult(s, data, tieId, leg, {goalsA, goalsB, status, advanceSide?})
   * Recusa perna fora do formato (R1). Com todas as pernas FINAL, grava o classificado: agregado
   * decisivo decide; empate exige `advanceSide` (pênaltis — nunca somados ao placar).
   */
  function saveLegResult(s, data, tieId, leg, res) {
    var p = phaseOfTie(data, tieId);
    if (!p) throw new Error("saveLegResult: confronto desconhecido " + tieId);
    if (legsFor(p.format).indexOf(leg) < 0) throw new Error("saveLegResult: perna '" + leg + "' não existe em " + p.format + " (" + tieId + ")");
    var ga = parseGoal(res && res.goalsA), gb = parseGoal(res && res.goalsB);
    if (ga === null || gb === null) throw new Error("saveLegResult: placar inválido (0–20)");
    var ns = clone(s), t = ns.phases[p.id] && ns.phases[p.id].ties[tieId];
    if (!t) throw new Error("saveLegResult: confronto " + tieId + " não registrado");
    var teams = officialTieTeams(ns, data, tieId);
    if (!teams.teamA || !teams.teamB) throw new Error("saveLegResult: " + tieId + " ainda sem os dois clubes");
    var m = t.legs[leg] || legShell(null, leg === "second" ? "B" : "A");
    m.goalsA = ga; m.goalsB = gb; m.status = (res.status || "FINAL").toUpperCase();
    t.legs[leg] = m;
    var all = legsFor(p.format).every(function (l) { var x = tieLeg(t, l); return hasScore(x) && isFinalStatus(x); });
    t.advanceSide = null;
    if (all) {
      var agg = aggregate(t.legs, p.format);
      if (agg.a !== agg.b) t.advanceSide = agg.a > agg.b ? "A" : "B";
      else if (res.advanceSide === "A" || res.advanceSide === "B") t.advanceSide = res.advanceSide;
      else throw new Error("saveLegResult: agregado empatado em " + tieId + " — informe quem avançou nos pênaltis");
    }
    return ns;
  }
  function saveGroupResult(s, data, matchId, res) {
    var pid = phaseOfGroupMatch(s, matchId);
    if (!pid) throw new Error("saveGroupResult: jogo desconhecido " + matchId);
    var gh = parseGoal(res && res.goalsHome), ga = parseGoal(res && res.goalsAway);
    if (gh === null || ga === null) throw new Error("saveGroupResult: placar inválido (0–20)");
    var ns = clone(s), m = ns.phases[pid].matches[matchId];
    m.goalsHome = gh; m.goalsAway = ga; m.status = (res.status || "FINAL").toUpperCase();
    return ns;
  }

  /* ── provedor (ESPN): casamento SÓ por id ────────────────────────────── */

  function espnCompetitors(ev) {
    var c = ev && ev.competitions && ev.competitions[0] ? ev.competitions[0].competitors : ev && ev.competitors;
    return Array.isArray(c) ? c : [];
  }
  function espnStatus(ev) {
    var st = (ev && ev.status && ev.status.type) || (ev && ev.competitions && ev.competitions[0] && ev.competitions[0].status && ev.competitions[0].status.type) || {};
    if (st.completed) return "FINAL";
    if (st.state === "in") return "LIVE";
    return "SCHEDULED";
  }
  function espnById(ev) {
    var by = {};
    espnCompetitors(ev).forEach(function (c) { if (c && c.team && c.team.id != null) by[String(c.team.id)] = c; });
    return by;
  }
  /**
   * espnEventToLeg(event, teamA, teamB) -> {goalsA, goalsB, status, home, penaltiesA, penaltiesB} | null
   * Casa por id ESPN do PAR de clubes; o placar é traduzido por id, nunca por posição/homeAway
   * (lição R14: na final de 2026 a ESPN marcou o Palmeiras como "home" num campo neutro).
   */
  // PLACAR DOS 90 MINUTOS (decisão do Eduardo, 2026-12-18; CONFIG.rules.singleMatchScoreBasis).
  // O `score` da ESPN de um jogo que foi à prorrogação INCLUI os gols da prorrogação (é o placar de
  // 120 min). Então: jogo que passou dos 90 (status AET/PEN/prorrogação, ou período > 2) usa a soma
  // dos DOIS primeiros tempos de `linescores`; sem esse detalhe, os gols voltam `null` — o operador
  // grava à mão o placar dos 90. Nunca devolver o de 120 como se fosse o dos 90.
  function espnPast90(ev) {
    var all = [ev && ev.status, ev && ev.competitions && ev.competitions[0] && ev.competitions[0].status];
    return all.some(function (st) {
      if (!st) return false;
      var name = String((st.type && st.type.name) || "") + " " + String((st.type && (st.type.detail || st.type.shortDetail)) || "");
      return /AET|_PEN\b|PEN$|EXTRA|SHOOTOUT|\bET\b|prorroga/i.test(name) || Number(st.period) > 2;
    });
  }
  function espnRegulationGoals(c) {
    var ls = c && c.linescores;
    if (!Array.isArray(ls) || ls.length < 2) return null;
    var h1 = parseGoal(ls[0] && (ls[0].value != null ? ls[0].value : ls[0].displayValue));
    var h2 = parseGoal(ls[1] && (ls[1].value != null ? ls[1].value : ls[1].displayValue));
    return h1 === null || h2 === null ? null : h1 + h2;
  }
  function espnEventToLeg(ev, teamA, teamB) {
    if (!teamA || !teamB) return null;
    var by = espnById(ev), ids = Object.keys(by);
    if (ids.length !== 2 || !by[teamA] || !by[teamB]) return null;
    var a = by[teamA], b = by[teamB];
    var past90 = espnPast90(ev);
    var ga = past90 ? espnRegulationGoals(a) : parseGoal(a.score);
    var gb = past90 ? espnRegulationGoals(b) : parseGoal(b.score);
    if (ga === null || gb === null) { ga = null; gb = null; }
    var out = { goalsA: ga, goalsB: gb, status: espnStatus(ev), home: a.homeAway === "home" ? "A" : b.homeAway === "home" ? "B" : null,
                penaltiesA: a.shootoutScore != null ? Number(a.shootoutScore) : null,
                penaltiesB: b.shootoutScore != null ? Number(b.shootoutScore) : null };
    if (past90) out.past90 = true;
    return out;
  }
  function espnEventToGroupMatch(ev, match) {
    var leg = espnEventToLeg(ev, match && match.home, match && match.away);
    return leg ? { goalsHome: leg.goalsA, goalsAway: leg.goalsB, status: leg.status } : null;
  }

  /* ── exemplo determinístico (prévia e testes) ─────────────────────────── */

  // Os 32 clubes do EXEMPLO = os 32 mais fortes do catálogo (data.js tem 40 clubes com id ESPN).
  function exampleRoster(data) {
    var ids = Object.keys(data.clubs).sort(function (a, b) { return (data.clubs[b].strength || 0) - (data.clubs[a].strength || 0) || (a < b ? -1 : 1); });
    return { groups: ids.slice(0, 32) };
  }
  function exampleScore(seed) { return [(seed * 7) % 4, (seed * 5 + 1) % 3]; }

  /**
   * buildExampleState(data, config, baseMs, upTo) — competição EXEMPLO, determinística.
   * O bolão começa na fase de grupos (decisão 2026-12-03): não há preliminares no exemplo.
   * upTo: "groups" (grupos sorteados e abertos — inscrição aberta), "knockout" (grupos jogados,
   * chave aberta — inscrição encerrada), "done" (tudo jogado, final decidida).
   * Datas relativas a baseMs. Fonte marcada "EXEMPLO". Usa as funções de operador acima — o mesmo
   * caminho de produção (R1: a final nasce e é gravada como jogo único).
   */
  function buildExampleState(data, config, baseMs, upTo) {
    var day = 864e5, base = baseMs;
    var R = exampleRoster(data), seq = 0;
    var s = emptyState();
    s.example = true;
    var src = { source: "EXEMPLO — não é sorteio oficial", at: new Date(base).toISOString() };
    var stagesDone = { groups: 0, knockout: 1, done: 2 }[upTo || "groups"];
    if (stagesDone === undefined) throw new Error("buildExampleState: etapa desconhecida " + upTo + " (groups | knockout | done)");
    function iso(d, h) { return new Date(base + d * day + (h || 0) * 36e5).toISOString(); }
    function playTies(phaseId) {
      var p = phaseDef(data, phaseId);
      p.tieIds.forEach(function (id) {
        legsFor(p.format).forEach(function (leg) {
          var sc = exampleScore(++seq);
          var res = { goalsA: sc[0], goalsB: sc[1], status: "FINAL" };
          var lastLeg = leg === legsFor(p.format)[legsFor(p.format).length - 1];
          if (lastLeg) res.advanceSide = seq % 2 ? "A" : "B";
          s = saveLegResult(s, data, id, leg, res);
        });
      });
    }
    // grupos: 32 clubes (no real: 28 diretos + os 4 que vêm da pré-Libertadores, fora do bolão)
    var g32 = R.groups;
    var groups = {}, letters = "ABCDEFGH".split("");
    letters.forEach(function (g, gi) { groups[g] = [g32[gi], g32[8 + gi], g32[16 + gi], g32[24 + gi]]; });
    var gOff = stagesDone >= 1 ? -170 : 3;
    var rr = [[[0, 1], [2, 3]], [[0, 2], [3, 1]], [[3, 0], [1, 2]], [[1, 0], [3, 2]], [[2, 0], [1, 3]], [[0, 3], [2, 1]]];
    var rdays = [0, 7, 21, 28, 42, 49];
    var matches = [];
    letters.forEach(function (g, gi) {
      rr.forEach(function (pairs, ri) {
        pairs.forEach(function (pr, pi) {
          matches.push({ id: g + (ri + 1) + "-" + (pi + 1), group: g, round: ri + 1, home: groups[g][pr[0]], away: groups[g][pr[1]],
                         kickoff: iso(gOff + rdays[ri], gi % 4 + pi) });
        });
      });
    });
    s = registerGroupDraw(s, data, Object.assign({}, src, { groups: groups, matches: matches }));
    if (stagesDone === 0) return s;
    matches.forEach(function (m) { var sc = exampleScore(++seq); s = saveGroupResult(s, data, m.id, { goalsHome: sc[0], goalsAway: sc[1], status: "FINAL" }); });
    // classificação simplificada para o EXEMPLO: 1º e 2º = os dois primeiros do pote do grupo.
    letters.forEach(function (g) { s.groupsFinal[g] = { first: groups[g][0], second: groups[g][1] }; });
    var kOff = stagesDone >= 2 ? -101 : 4;
    var o = letters.map(function (g, i) {
      var other = letters[(i + 1) % 8];
      return { id: "O" + (i + 1), teamA: groups[other][1], teamB: groups[g][0],
               legs: { first: { kickoff: iso(kOff, i % 3), home: "A" }, second: { kickoff: iso(kOff + 7, i % 3), home: "B" } } };
    });
    var kick = { F: { single: { kickoff: iso(kOff + 100, 0) } } };
    ["Q1", "Q2", "Q3", "Q4"].forEach(function (id, i) { kick[id] = { first: { kickoff: iso(kOff + 28, i) }, second: { kickoff: iso(kOff + 35, i) } }; });
    ["S1", "S2"].forEach(function (id, i) { kick[id] = { first: { kickoff: iso(kOff + 63, i) }, second: { kickoff: iso(kOff + 70, i) } }; });
    s = registerKnockoutDraw(s, data, Object.assign({}, src, { ties: o, kickoffs: kick }));
    if (stagesDone === 1) return s;
    playTies("oitavas"); playTies("quartas"); playTies("semifinal"); playTies("final");
    return s;
  }

  return {
    ENGINE_VERSION: ENGINE_VERSION,
    SCORING_RULE_VERSION: SCORING_RULE_VERSION,
    LIFECYCLE: LIFECYCLE,
    KNOCKOUT_WINDOW: KNOCKOUT_WINDOW,
    legsFor: legsFor, parseGoal: parseGoal, hasScore: hasScore, parseRef: parseRef,
    phaseDef: phaseDef, phaseOfTie: phaseOfTie, phaseOfGroupMatch: phaseOfGroupMatch,
    singleMatchOf: singleMatchOf, tieLeg: tieLeg, getTie: getTie,
    officialTieTeams: officialTieTeams, officialQualified: officialQualified,
    matchPoints: matchPoints, aggregate: aggregate, pickSide: pickSide,
    validateTiePick: validateTiePick, validateGroupPick: validateGroupPick,
    bracketSpec: bracketSpec, bracketSeeds: bracketSeeds, predictedBracket: predictedBracket,
    firstKickoffMs: firstKickoffMs, effectiveCutoffMs: effectiveCutoffMs,
    phaseDrawLocked: phaseDrawLocked, windowOf: windowOf, windowIds: windowIds, windowPhases: windowPhases,
    windowLifecycle: windowLifecycle, phaseLifecycle: phaseLifecycle, openWindows: openWindows,
    registrationState: registrationState,
    validateOpenWindows: validateOpenWindows, mergePicksForSave: mergePicksForSave,
    scoreEntry: scoreEntry, rankEntries: rankEntries, payouts: payouts, finalDecided: finalDecided,
    finalStandings: finalStandings, predictedPodium: predictedPodium, liveEntries: liveEntries,
    hitChampion: hitChampion, hitRunnerUp: hitRunnerUp, countExact: countExact,
    emptyState: emptyState, createTie: createTie, registerDraw: registerDraw,
    registerGroupDraw: registerGroupDraw, registerKnockoutDraw: registerKnockoutDraw,
    setKickoff: setKickoff, saveLegResult: saveLegResult, saveGroupResult: saveGroupResult,
    espnEventToLeg: espnEventToLeg, espnEventToGroupMatch: espnEventToGroupMatch,
    buildExampleState: buildExampleState,
  };
});
