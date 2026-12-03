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
 * First consumer: bolao/copafem2027/ (group stage). API documentation: README.md (section 5).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BolaoFixtures = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSION = "1.0.0";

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
   * rankTotals([{entry, score}]) -> sorted [{entry, score, rank, tieKey}]
   * Same cascade as BolaoBracket.rankEntries (copa2026): total desc -> exact desc -> podiumHits
   * desc; still tied = shared rank; display-only final order is entryName uppercased in REVERSE
   * code-unit order. `score.podiumHits` is read first, then `score.bonus.podiumHits`.
   * Output feeds BolaoBracket.payouts unchanged.
   */
  function rankTotals(items) {
    function hits(s) { return s.podiumHits != null ? s.podiumHits : (s.bonus && s.bonus.podiumHits) || 0; }
    var scored = (items || []).map(function (it) { return { entry: it.entry, score: it.score }; });
    scored.sort(function (x, y) {
      if (y.score.total !== x.score.total) return y.score.total - x.score.total;
      if (y.score.exact !== x.score.exact) return y.score.exact - x.score.exact;
      if (hits(y.score) !== hits(x.score)) return hits(y.score) - hits(x.score);
      var a = String(x.entry.entryName || "").toUpperCase(), b = String(y.entry.entryName || "").toUpperCase();
      return a < b ? 1 : a > b ? -1 : 0;
    });
    var rank = 0, prev = null;
    scored.forEach(function (it, i) {
      var key = it.score.total + ":" + it.score.exact + ":" + hits(it.score);
      if (key !== prev) rank = i + 1;
      prev = key;
      it.rank = rank; it.tieKey = key;
    });
    return scored;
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
  };
});
