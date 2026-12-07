/*
 * fixture_core.js — pure scoring for per-match score picks on a FIXED fixture list (a group
 * stage, a league round, preliminary ties' legs…). Companion of bracket_core.js: the bracket
 * covers knockout trees whose teams depend on earlier picks; this module covers matches whose two
 * teams are known in advance, so there is nothing to propagate.
 *
 * Shared, self-contained module (no DOM, no network, no storage). Browser global
 * window.BolaoFixtures; Node require() exports the same object. Every function is pure.
 *
 * Rule values ALWAYS come from the caller's config — nothing here hardcodes points.
 * Two combination rules, each mirroring a 2026 app byte for byte:
 *   "copa2026"  (default) — bolao/copa2026/js/app.js matchPoints(): exact score XOR one point per
 *               side whose goals match, PLUS `result` when the outcome is right. In copa2026 the
 *               outcome was "who advances"; on a fixture it is win/draw/loss.
 *   "exclusive" — bolao/cdb2026/js/app.js matchPoints(): exact, else result, else one point per
 *               side whose goals match; never summed.
 *
 * v1.2 (2026-12-03, additive): groupStandings/groupSeeds (predicted group table -> bracket seeds,
 * FIFA criteria computable from scores + the participant's choice for the rest) and an optional
 * tiebreak cascade for rankTotals. Defaults unchanged.
 *
 * v1.3 (2026-12-07, additive): groupStandings/groupSeeds accept opts.criteria = "fifaWwc2027"
 * (FIFA Women's World Cup 2027 regulations, art. 13.1: head-to-head BEFORE overall goal
 * difference). Omitted = "fifaWwc2023", the v1.2 behaviour, byte-identical.
 *
 * First consumer: bolao/copafem2027/ (group stage). API documentation: README.md (section 5).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BolaoFixtures = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSION = "1.3.0";

  // Same rule as bracket_core.parseScore (copa2026): integer 0–20, anything else is null.
  function parseScore(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 20) return null;
    return n;
  }

  /** "A" (side A wins), "D" (draw), "B" (side B wins) or null when a score is missing/invalid. */
  function outcome(p) {
    if (!p) return null;
    var a = parseScore(p.goalsA), b = parseScore(p.goalsB);
    if (a === null || b === null) return null;
    return a > b ? "A" : a < b ? "B" : "D";
  }

  /** null when the pick has two valid scores, else "missing" | "missingScore" | "invalidScore". */
  function validateScorePick(p) {
    if (!p) return "missing";
    var hasA = p.goalsA !== null && p.goalsA !== undefined && p.goalsA !== "";
    var hasB = p.goalsB !== null && p.goalsB !== undefined && p.goalsB !== "";
    if (!hasA || !hasB) return "missingScore";
    if (parseScore(p.goalsA) === null || parseScore(p.goalsB) === null) return "invalidScore";
    return null;
  }

  /** Fixture ids whose pick is not complete (use to block saving). Keeps the given order. */
  function pendingFixtures(ids, picks) {
    picks = picks || {};
    return (ids || []).filter(function (id) { return validateScorePick(picks[id]) !== null; });
  }

  /**
   * scoreFixture(pick, result, rules) -> null | {pts, exact, resultCorrect, goalsACorrect, goalsBCorrect}
   * rules = { scoring: {exactScore, result, oneTeamGoals}, combine?: "copa2026" | "exclusive" }.
   * null until both the pick and the result have two valid scores (an unplayed match scores nothing).
   */
  function scoreFixture(p, r, rules) {
    var po = outcome(p), ro = outcome(r);
    if (!po || !ro) return null;
    var sc = rules.scoring;
    var combine = rules.combine || "copa2026";
    if (combine !== "copa2026" && combine !== "exclusive") throw new Error("fixtures: unknown combine rule " + combine);
    var pA = parseScore(p.goalsA), pB = parseScore(p.goalsB);
    var rA = parseScore(r.goalsA), rB = parseScore(r.goalsB);
    var exact = pA === rA && pB === rB;
    var resultCorrect = po === ro;
    var gA = !exact && pA === rA;
    var gB = !exact && pB === rB;
    var pts = 0;
    if (combine === "exclusive") {
      if (exact) pts = sc.exactScore;
      else if (resultCorrect) { pts = sc.result; gA = false; gB = false; }
      else pts = (gA ? sc.oneTeamGoals : 0) + (gB ? sc.oneTeamGoals : 0);
    } else {
      if (exact) pts += sc.exactScore;
      else { if (gA) pts += sc.oneTeamGoals; if (gB) pts += sc.oneTeamGoals; }
      if (resultCorrect) pts += sc.result;
    }
    return { pts: pts, exact: exact, resultCorrect: resultCorrect, goalsACorrect: gA, goalsBCorrect: gB };
  }

  /**
   * scoreFixtures(ids, picks, results, rules) -> {total, exact, resultHits, scored, perMatch}
   * Sums scoreFixture over `ids` (only ids listed are scored: a stray pick or result never counts).
   */
  function scoreFixtures(ids, picks, results, rules) {
    picks = picks || {}; results = results || {};
    var total = 0, exact = 0, resultHits = 0, scored = 0, perMatch = {};
    (ids || []).forEach(function (id) {
      var mp = scoreFixture(picks[id], results[id], rules);
      perMatch[id] = mp;
      if (!mp) return;
      scored++;
      total += mp.pts;
      if (mp.exact) exact++;
      if (mp.resultCorrect) resultHits++;
    });
    return { total: total, exact: exact, resultHits: resultHits, scored: scored, perMatch: perMatch };
  }

  /**
   * combine(fixtureScore, bracketScore) -> {total, exact, podiumHits, fixtureTotal, bracketTotal, bonus}
   * Adds a fixture-stage score (scoreFixtures) and a bracket score (BolaoBracket.scoreEntry) into
   * one pool score. Either part may be null (stage not played / no picks). Exact scores are summed
   * across both stages (the tiebreak counts every exact score of the pool); podium hits come from
   * the bracket only.
   */
  function combine(fx, bk) {
    var noBonus = { champion: 0, runnerUp: 0, third: 0, fourth: 0, total: 0, podiumHits: 0 };
    var fTotal = fx ? fx.total : 0, bTotal = bk ? bk.total : 0;
    var bonus = (bk && bk.bonus) || noBonus;
    return {
      total: fTotal + bTotal,
      exact: (fx ? fx.exact : 0) + (bk ? bk.exact : 0),
      podiumHits: bonus.podiumHits || 0,
      fixtureTotal: fTotal,
      bracketTotal: bTotal,
      bonus: bonus,
      fixture: fx || null,
      bracket: bk || null,
    };
  }

  /**
   * rankTotals([{entry, score}], opts?) -> sorted [{entry, score, rank, tieKey}]
   * Default cascade = BolaoBracket.rankEntries (copa2026): total desc -> exact desc -> podiumHits
   * desc; still tied = shared rank; display-only final order is entryName uppercased in REVERSE
   * code-unit order. `score.podiumHits` is read first, then `score.bonus.podiumHits`.
   *
   * opts.tiebreak (added v1.2, 2026-12-03; omitted = the default above, byte-identical): the
   * levels compared AFTER total, in order, each desc. An item is a score field name ("exact",
   * "r16Hits", …; a missing field counts 0) or a function (score) -> number. The rank advances
   * whenever ANY level changes (composite tieKey "total:k1:k2:…" — the br2026 rankEntries pattern).
   * Output feeds BolaoBracket.payouts unchanged.
   */
  function rankTotals(items, opts) {
    function hits(s) { return s.podiumHits != null ? s.podiumHits : (s.bonus && s.bonus.podiumHits) || 0; }
    var levels = (opts && Array.isArray(opts.tiebreak)) ? opts.tiebreak.map(function (k) {
      if (typeof k === "function") return k;
      if (typeof k !== "string" || !k) throw new Error("fixtures: tiebreak level must be a field name or a function");
      return function (s) { var v = s[k]; return typeof v === "number" ? v : (v === true ? 1 : 0); };
    }) : [function (s) { return s.exact; }, hits];
    function key(s) { return [s.total].concat(levels.map(function (f) { return f(s); })); }
    var scored = (items || []).map(function (it) { return { entry: it.entry, score: it.score, _k: key(it.score) }; });
    scored.sort(function (x, y) {
      for (var i = 0; i < x._k.length; i++) if (y._k[i] !== x._k[i]) return y._k[i] - x._k[i];
      var a = String(x.entry.entryName || "").toUpperCase(), b = String(y.entry.entryName || "").toUpperCase();
      return a < b ? 1 : a > b ? -1 : 0;
    });
    var rank = 0, prev = null;
    scored.forEach(function (it, i) {
      var k = it._k.join(":");
      delete it._k;
      if (k !== prev) rank = i + 1;
      prev = k;
      it.rank = rank; it.tieKey = k;
    });
    return scored;
  }

  /* ── group standings from predicted scores (added v1.2, 2026-12-03) ─────── */

  function tally(teams, fixtures, picks, pts) {
    var rows = {};
    teams.forEach(function (t) { rows[t] = { team: t, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, pts: 0 }; });
    (fixtures || []).forEach(function (f) {
      var A = rows[f.a], B = rows[f.b];
      if (!A || !B) return;                    // only matches AMONG `teams` count (head-to-head)
      var p = picks && picks[f.id];
      if (validateScorePick(p) !== null) return;
      var ga = parseScore(p.goalsA), gb = parseScore(p.goalsB);
      A.played++; B.played++;
      A.gf += ga; A.ga += gb; B.gf += gb; B.ga += ga;
      if (ga > gb) { A.won++; B.lost++; A.pts += pts.win; }
      else if (ga < gb) { B.won++; A.lost++; B.pts += pts.win; }
      else { A.drawn++; B.drawn++; A.pts += pts.draw; B.pts += pts.draw; }
    });
    teams.forEach(function (t) { rows[t].gd = rows[t].gf - rows[t].ga; });
    return rows;
  }
  function cmpRows(x, y) { return (y.pts - x.pts) || (y.gd - x.gd) || (y.gf - x.gf); }
  function sameRow(x, y) { return cmpRows(x, y) === 0; }
  function runs(list, rows) {
    var out = [];
    list.forEach(function (t) {
      var last = out[out.length - 1];
      if (last && sameRow(rows[last[0]], rows[t])) last.push(t); else out.push([t]);
    });
    return out;
  }

  /**
   * groupStandings(teams, fixtures, picks, opts?) -> {table, order, ties, unresolved, complete}
   *
   * Predicted group table from score picks, using ONLY the FIFA criteria that scores can decide.
   * Criteria = FIFA Women's World Cup 2023 regulations (the 2027 regulations are PENDENTE — not
   * published on 2026-12-03): a) points, b) goal difference, c) goals scored, all group matches;
   * teams still level on a–c: d) points, e) goal difference, f) goals scored in the matches AMONG
   * those teams — applied once, as the 2023 text reads (no recursive re-application). g) fair play
   * and h) drawing of lots cannot come from scores: a cluster still level after f) is ordered by
   * `opts.manualOrder` (the participant's own choice, an array of teams) when it lists every team of
   * the cluster; otherwise the cluster is reported as unresolved and kept in `teams` order as a
   * placeholder — never randomised.
   *
   *   teams      ["A1","A2","A3","A4"] (any stable ids; their order is only the placeholder order)
   *   fixtures   [{id, a, b}] — a/b are team ids; fixtures with a team outside `teams` are ignored
   *   picks      {fixtureId: {goalsA, goalsB}}; a missing/invalid pick is simply not counted
   *   opts       {points: {win: 3, draw: 1}, manualOrder: [...], decisive: n, criteria}
   *
   * opts.criteria = "fifaWwc2027" (v1.3) follows the 2027 regulations, art. 13.1, instead:
   *   teams equal on points over all group matches ->
   *   Step 1: a) points, b) goal difference, c) goals scored in the matches AMONG those teams;
   *   Step 2: teams still equal -> a)-c) again over the matches among the remaining teams only
   *           (repeated while it separates someone); if that decides nothing -> d) goal difference,
   *           e) goals scored over ALL group matches, in order, without restarting step 1.
   *   f) team conduct (cards) and step 3 (FIFA ranking) cannot come from scores: what is still
   *   level is the participant's choice (`manualOrder`), exactly as in the 2023 mode.
   * Returns
   *   table      [{team, pos, played, won, drawn, lost, gf, ga, gd, pts}] in final order
   *   order      team ids in final order
   *   ties       [{teams, from, to, resolvedBy: "choice" | null}] — clusters level after f)
   *   unresolved [[team…]] — unresolved ties touching positions 1..opts.decisive (default: all)
   *   complete   every fixture among `teams` has a valid pick
   */
  function groupStandings(teams, fixtures, picks, opts) {
    opts = opts || {};
    var pts = { win: 3, draw: 1 };
    if (opts.points) { if (opts.points.win != null) pts.win = opts.points.win; if (opts.points.draw != null) pts.draw = opts.points.draw; }
    teams = (teams || []).slice();
    var own = (fixtures || []).filter(function (f) { return teams.indexOf(f.a) >= 0 && teams.indexOf(f.b) >= 0; });
    var all = tally(teams, own, picks, pts);
    var pos = function (t) { return teams.indexOf(t); };
    var manual = Array.isArray(opts.manualOrder) ? opts.manualOrder : [];
    var order = [], ties = [];
    // A cluster no criterion computable from scores separates: the participant's choice orders it
    // when it lists every team of the cluster; otherwise it is reported unresolved.
    var leave = function (sc) {
      if (sc.length === 1) { order.push(sc[0]); return; }
      var chosen = sc.every(function (t) { return manual.indexOf(t) >= 0; });
      if (chosen) sc = sc.slice().sort(function (x, y) { return manual.indexOf(x) - manual.indexOf(y); });
      ties.push({ teams: sc.slice(), from: order.length + 1, to: order.length + sc.length, resolvedBy: chosen ? "choice" : null });
      sc.forEach(function (t) { order.push(t); });
    };
    if (opts.criteria === "fifaWwc2027") {
      var overall = function (x, y) { return (y.gd - x.gd) || (y.gf - x.gf); };
      var stepD = function (cluster) {
        var sub = cluster.slice().sort(function (x, y) { return overall(all[x], all[y]) || pos(x) - pos(y); });
        var out = [];
        sub.forEach(function (t) {
          var last = out[out.length - 1];
          if (last && overall(all[last[0]], all[t]) === 0) last.push(t); else out.push([t]);
        });
        out.forEach(leave);
      };
      var headToHead = function (cluster) {
        var h2h = tally(cluster, own, picks, pts);
        var sub = cluster.slice().sort(function (x, y) { return cmpRows(h2h[x], h2h[y]) || pos(x) - pos(y); });
        var parts = runs(sub, h2h);
        if (parts.length === 1) { stepD(cluster); return; }
        parts.forEach(function (sc) { if (sc.length === 1) order.push(sc[0]); else headToHead(sc); });
      };
      var byPoints = teams.slice().sort(function (x, y) { return (all[y].pts - all[x].pts) || pos(x) - pos(y); });
      var level = [];
      byPoints.forEach(function (t) {
        var last = level[level.length - 1];
        if (last && all[last[0]].pts === all[t].pts) last.push(t); else level.push([t]);
      });
      level.forEach(function (cluster) { if (cluster.length === 1) order.push(cluster[0]); else headToHead(cluster); });
    } else {
    var sorted = teams.slice().sort(function (x, y) { return cmpRows(all[x], all[y]) || pos(x) - pos(y); });
    runs(sorted, all).forEach(function (cluster) {
      if (cluster.length === 1) { order.push(cluster[0]); return; }
      var h2h = tally(cluster, own, picks, pts);
      var sub = cluster.slice().sort(function (x, y) { return cmpRows(h2h[x], h2h[y]) || pos(x) - pos(y); });
      runs(sub, h2h).forEach(leave);
    });
    }
    var decisive = opts.decisive || teams.length;
    return {
      table: order.map(function (t, i) { return Object.assign({}, all[t], { pos: i + 1 }); }),
      order: order,
      ties: ties,
      unresolved: ties.filter(function (t) { return !t.resolvedBy && t.from <= decisive; }).map(function (t) { return t.teams.slice(); }),
      complete: own.every(function (f) { return validateScorePick(picks && picks[f.id]) === null; }),
    };
  }

  /**
   * groupSeeds(groups, fixtures, picks, opts?) -> {seeds, standings, incomplete, unresolved}
   * Bracket seeds from predicted group tables: {"1A": <team>, "2A": <team>, …} for the top
   * `opts.qualify` (default 2) of each group. A group seeds nothing until all its fixtures have a
   * pick; then every qualifying position NOT covered by an unresolved tie is seeded, and the
   * positions inside one wait for the participant's choice (listed in `unresolved`).
   *   groups    {A: ["A1","A2","A3","A4"], …}
   *   fixtures  [{id, group, a, b}]
   *   opts      {qualify, points, manualOrder: {A: [...], …}, criteria} (criteria: see groupStandings)
   * Best-placed 3rd teams are not handled (no consumer needs them; a caller would add a ranking
   * across groups on top of `standings`).
   */
  function groupSeeds(groups, fixtures, picks, opts) {
    opts = opts || {};
    var q = opts.qualify || 2, mo = opts.manualOrder || {};
    var out = { seeds: {}, standings: {}, incomplete: [], unresolved: {} };
    Object.keys(groups || {}).forEach(function (g) {
      var fx = (fixtures || []).filter(function (f) { return f.group === g; });
      var st = groupStandings(groups[g], fx, picks, { points: opts.points, manualOrder: mo[g], decisive: q, criteria: opts.criteria });
      out.standings[g] = st;
      if (!st.complete) { out.incomplete.push(g); return; }
      if (st.unresolved.length) out.unresolved[g] = st.unresolved;
      // A qualifying position is seeded unless an unresolved tie covers it (a clear winner is
      // seeded even while 2nd place waits for the participant's choice).
      var open = {};
      st.ties.forEach(function (t) { if (!t.resolvedBy) for (var p = t.from; p <= t.to; p++) open[p] = true; });
      for (var i = 0; i < q; i++) if (!open[i + 1]) out.seeds[(i + 1) + g] = st.order[i];
    });
    return out;
  }

  return {
    VERSION: VERSION,
    parseScore: parseScore,
    outcome: outcome,
    validateScorePick: validateScorePick,
    pendingFixtures: pendingFixtures,
    scoreFixture: scoreFixture,
    scoreFixtures: scoreFixtures,
    combine: combine,
    rankTotals: rankTotals,
    groupStandings: groupStandings,
    groupSeeds: groupSeeds,
  };
});
