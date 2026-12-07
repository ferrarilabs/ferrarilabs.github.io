/*
 * bracket_core.js — pure state/logic for a single-elimination prediction bracket.
 *
 * Shared, self-contained module (no DOM, no network, no storage). Loaded in the browser as a
 * plain <script> (exposes window.BolaoBracket) and in Node via require()/createRequire (exports
 * the same object). Every function is pure: inputs are never mutated, outputs are new objects.
 *
 * First consumer: bolao/copafem2027/ (Copa do Mundo Feminina - 2027). Designed so CDB2027 and
 * Libertadores 2027 can reuse it: the tournament shape is DATA (a list of matches whose sides
 * are "seed keys" or "Winner Match N" / "Loser Match N" references), never code.
 *
 * Scoring defaults reproduce bolao/copa2026 EXACTLY (matchPoints/scoreEntry/podium/tiebreak/
 * payouts in bolao/copa2026/js/app.js). Rule values always come from the caller's config —
 * nothing here hardcodes points or prize percentages.
 *
 * API documentation: bolao/shared/bracket/README.md
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BolaoBracket = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSION = "1.0.0";

  /* ── slots ─────────────────────────────────────────────────────────────── */

  // "Winner Match 49" | "W49" | "W:49"  -> {kind:"winner", match:"49"}
  // "Loser Match 61"  | "L61" | "L:61"  -> {kind:"loser",  match:"61"}
  // anything else (e.g. "1A", "2B", "Brazil") -> {kind:"seed", key:<string>}
  function parseSlot(raw) {
    var s = String(raw == null ? "" : raw).trim();
    var m = /^(winner|loser)\s+match\s+(\S+)$/i.exec(s) || /^([WL]):?(\d+)$/.exec(s);
    if (m) {
      var k = m[1].charAt(0).toUpperCase() === "W" ? "winner" : "loser";
      return { kind: k, match: String(m[2]) };
    }
    return { kind: "seed", key: s };
  }

  /* ── definition ────────────────────────────────────────────────────────── */

  /**
   * defineBracket({ rounds:[{id,label?}], matches:[{id, round, a, b, ...meta}],
   *                 final:"64", thirdPlace?:"63" })
   * Validates the shape and precomputes topological order, feeds and display layout.
   * Throws Error with a precise message on any structural defect.
   */
  function defineBracket(spec) {
    if (!spec || !Array.isArray(spec.matches) || !spec.matches.length) throw new Error("bracket: matches[] required");
    if (!Array.isArray(spec.rounds) || !spec.rounds.length) throw new Error("bracket: rounds[] required");
    var roundIds = spec.rounds.map(function (r) { return String(r.id); });
    var byId = {};
    spec.matches.forEach(function (m) {
      var id = String(m.id);
      if (byId[id]) throw new Error("bracket: duplicate match id " + id);
      if (roundIds.indexOf(String(m.round)) < 0) throw new Error("bracket: match " + id + " has unknown round " + m.round);
      byId[id] = { id: id, round: String(m.round), slotA: parseSlot(m.a), slotB: parseSlot(m.b), meta: m };
    });
    var finalId = String(spec.final || "");
    if (!byId[finalId]) throw new Error("bracket: final match " + finalId + " not found");
    var thirdId = spec.thirdPlace ? String(spec.thirdPlace) : null;
    if (thirdId && !byId[thirdId]) throw new Error("bracket: third-place match " + thirdId + " not found");

    // feeds: where each match's winner/loser goes. Each output may be consumed at most once.
    var feeds = {};
    var seedKeys = [];
    Object.keys(byId).forEach(function (id) { feeds[id] = []; });
    Object.keys(byId).forEach(function (id) {
      ["A", "B"].forEach(function (side) {
        var sl = byId[id]["slot" + side];
        if (sl.kind === "seed") {
          if (!sl.key) throw new Error("bracket: match " + id + " side " + side + " is empty");
          if (seedKeys.indexOf(sl.key) >= 0) throw new Error("bracket: seed " + sl.key + " used twice");
          seedKeys.push(sl.key);
          return;
        }
        if (!byId[sl.match]) throw new Error("bracket: match " + id + " references unknown match " + sl.match);
        var dup = feeds[sl.match].some(function (f) { return f.kind === sl.kind; });
        if (dup) throw new Error("bracket: " + sl.kind + " of match " + sl.match + " consumed twice");
        feeds[sl.match].push({ kind: sl.kind, match: id, side: side });
      });
    });

    // topological order (sources first); detects cycles.
    var order = [], state = {};
    function visit(id, stack) {
      if (state[id] === 2) return;
      if (state[id] === 1) throw new Error("bracket: cycle through match " + id + " (" + stack.join(" -> ") + ")");
      state[id] = 1;
      ["slotA", "slotB"].forEach(function (k) {
        var sl = byId[id][k];
        if (sl.kind !== "seed") visit(sl.match, stack.concat(id));
      });
      state[id] = 2;
      order.push(id);
    }
    Object.keys(byId).sort(function (x, y) { return cmpId(x, y); }).forEach(function (id) { visit(id, []); });

    // display layout: per round, matches ordered so that each match sits next to its sibling
    // feeding the same next-round match (DFS from the final through winner slots).
    var layoutOrder = [];
    (function walk(id) {
      var mm = byId[id];
      ["slotA", "slotB"].forEach(function (k) {
        var sl = mm[k];
        if (sl.kind === "winner") walk(sl.match);
      });
      layoutOrder.push(id);
    })(finalId);
    var rounds = spec.rounds.map(function (r) {
      var rid = String(r.id);
      var inTree = layoutOrder.filter(function (id) { return byId[id].round === rid; });
      var rest = Object.keys(byId).filter(function (id) { return byId[id].round === rid && inTree.indexOf(id) < 0; })
        .sort(cmpId);
      return { id: rid, label: r.label || rid, matches: inTree.concat(rest) };
    });

    return Object.freeze({
      version: VERSION,
      matches: byId,
      order: order,
      feeds: feeds,
      rounds: rounds,
      final: finalId,
      thirdPlace: thirdId,
      seedKeys: seedKeys.slice(),
    });
  }

  function cmpId(x, y) {
    var nx = Number(x), ny = Number(y);
    if (!isNaN(nx) && !isNaN(ny)) return nx - ny;
    return x < y ? -1 : x > y ? 1 : 0;
  }

  /* ── picks ─────────────────────────────────────────────────────────────── */

  function parseScore(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 20) return null;
    return n;
  }

  // The side that advances according to a pick/result: decided by the score when it has a
  // winner, otherwise by advanceSide (draw -> extra time/penalties). Same rule as copa2026.
  function outcomeSide(p) {
    if (!p) return null;
    var a = parseScore(p.goalsA), b = parseScore(p.goalsB);
    if (a !== null && b !== null && a !== b) return a > b ? "A" : "B";
    return p.advanceSide === "A" || p.advanceSide === "B" ? p.advanceSide : null;
  }

  /**
   * Validates one pick. mode "score" (copa2026: both scores required, draw needs advanceSide,
   * advanceSide must agree with a decisive score) or "winner" (only advanceSide).
   * Returns null when valid, otherwise an error code string.
   */
  function validatePick(p, mode) {
    if (!p) return "missing";
    if (mode === "winner") return outcomeSide(p) ? null : "missingWinner";
    var hasA = p.goalsA !== null && p.goalsA !== undefined && p.goalsA !== "";
    var hasB = p.goalsB !== null && p.goalsB !== undefined && p.goalsB !== "";
    if (!hasA || !hasB) return "missingScore";
    var a = parseScore(p.goalsA), b = parseScore(p.goalsB);
    if (a === null || b === null) return "invalidScore";
    if (a === b) return (p.advanceSide === "A" || p.advanceSide === "B") ? null : "tieNeedsAdvance";
    var s = a > b ? "A" : "B";
    if (p.advanceSide && p.advanceSide !== s) return "inconsistentAdvance";
    return null;
  }

  function isComplete(p, mode) { return validatePick(p, mode) === null; }

  // Side this pick sends through the bracket. A pick PROPAGATES as soon as it names an advancing
  // side that does not contradict a valid score — so a participant can click winners round by
  // round and fill scores afterwards. "Complete" (progress / allowed to save) is stricter and
  // follows validatePick().
  function propagatingSide(p) {
    var code = validatePick(p, "score");
    if (code === "invalidScore" || code === "inconsistentAdvance") return null;
    var a = parseScore(p && p.goalsA), b = parseScore(p && p.goalsB);
    if (a !== null && b !== null && a !== b) return a > b ? "A" : "B";
    return p && (p.advanceSide === "A" || p.advanceSide === "B") ? p.advanceSide : null;
  }

  /* ── resolution ────────────────────────────────────────────────────────── */

  function slotTeam(sl, seeds, winners, losers) {
    if (sl.kind === "seed") {
      var t = seeds && seeds[sl.key];
      return t ? String(t) : null;
    }
    var map = sl.kind === "winner" ? winners : losers;
    return map[sl.match] || null;
  }

  /**
   * resolve(def, seeds, picks, {mode}) -> {
   *   matches: { id: {id, round, teamA, teamB, pick, side, winner, loser, complete} },
   *   podium: {champion, runnerUp, third, fourth},
   *   progress: {done, total}
   * }
   * seeds: { seedKey: teamName }. A side whose team is unknown resolves to null.
   * A pick propagates when both teams are known and it names a non-contradictory advancing side
   * (see propagatingSide); `complete` additionally requires validatePick(pick, mode) === null.
   */
  function resolve(def, seeds, picks, opts) {
    var mode = (opts && opts.mode) || "score";
    picks = picks || {};
    var winners = {}, losers = {}, out = {}, done = 0;
    def.order.forEach(function (id) {
      var m = def.matches[id];
      var a = slotTeam(m.slotA, seeds, winners, losers);
      var b = slotTeam(m.slotB, seeds, winners, losers);
      var p = picks[id] || null;
      var complete = !!(a && b && isComplete(p, mode));
      var side = (a && b) ? propagatingSide(p) : null;
      if (side) {
        winners[id] = side === "A" ? a : b;
        losers[id] = side === "A" ? b : a;
      }
      if (complete) done++;
      out[id] = { id: id, round: m.round, teamA: a, teamB: b, pick: p, side: side,
                  winner: winners[id] || null, loser: losers[id] || null, complete: complete };
    });
    return { matches: out, podium: podiumFrom(def, out), progress: { done: done, total: def.order.length } };
  }

  function podiumFrom(def, resolved) {
    var pod = { champion: null, runnerUp: null, third: null, fourth: null };
    var f = resolved[def.final];
    if (f && f.side) { pod.champion = f.winner; pod.runnerUp = f.loser; }
    if (def.thirdPlace) {
      var t = resolved[def.thirdPlace];
      if (t && t.side) { pod.third = t.winner; pod.fourth = t.loser; }
    }
    return pod;
  }

  /* ── consistency: propagation + invalidation ───────────────────────────── */

  function clonePicks(picks) {
    var o = {};
    Object.keys(picks || {}).forEach(function (k) { o[k] = Object.assign({}, picks[k]); });
    return o;
  }

  /**
   * reconcile(def, seeds, picks, {mode}) -> { picks, changes }
   *
   * Every stored pick carries a snapshot of the two teams it was made for (teamA/teamB). After
   * any upstream change (an earlier pick, a group-stage pick, or the official qualifiers), walk
   * the bracket in topological order and compare:
   *   - the team the pick sends through is no longer in this match  -> pick CLEARED
   *     ({type:"cleared", match, team})
   *   - the advancing team is still here but the opponent changed     -> pick KEPT, flagged
   *     review:true ({type:"opponentChanged", match, from, to})
   *   - the match has no known teams at all anymore and had a pick    -> pick CLEARED
   * Clearing cascades naturally: a cleared pick stops propagating, so the next match's slot
   * becomes unknown and its pick is cleared in the same pass.
   * Picks without a snapshot (legacy/imported) are adopted: snapshot is filled, no change.
   */
  function reconcile(def, seeds, picks, opts) {
    var mode = (opts && opts.mode) || "score";
    var next = clonePicks(picks);
    var changes = [];
    var winners = {}, losers = {}, decided = {};
    // Can `team` still arrive in slot `sl`, given what is decided so far upstream?
    function canReach(team, sl) {
      if (!team) return false;
      if (sl.kind === "seed") return !!seeds && seeds[sl.key] === team;
      if (decided[sl.match]) return (sl.kind === "winner" ? winners : losers)[sl.match] === team;
      var up = def.matches[sl.match];
      return canReach(team, up.slotA) || canReach(team, up.slotB);
    }
    def.order.forEach(function (id) {
      var m = def.matches[id];
      var a = slotTeam(m.slotA, seeds, winners, losers);
      var b = slotTeam(m.slotB, seeds, winners, losers);
      var p = next[id];
      if (p) {
        var hasSnap = ("teamA" in p) || ("teamB" in p);
        var chosen = outcomeSide(p);
        if (!hasSnap) {
          p.teamA = a; p.teamB = b;
        } else if (chosen) {
          var advTeam = chosen === "A" ? p.teamA : p.teamB;
          var curAdv = chosen === "A" ? a : b;
          var curOpp = chosen === "A" ? b : a;
          var snapOpp = chosen === "A" ? p.teamB : p.teamA;
          var advSlot = chosen === "A" ? m.slotA : m.slotB;
          if (curAdv ? curAdv !== advTeam : !canReach(advTeam, advSlot)) {
            // The team this pick sends through can no longer be here.
            changes.push({ type: "cleared", match: id, team: advTeam || null });
            delete next[id];
            p = null;
          } else if (curAdv && curOpp && snapOpp && curOpp !== snapOpp) {
            p.teamA = a; p.teamB = b; p.review = true;
            changes.push({ type: "opponentChanged", match: id, team: advTeam, from: snapOpp, to: curOpp });
          } else {
            // Unchanged, or DORMANT (a side is unknown for now but the advancing team can still
            // reach it): keep the pick; resolve() will not propagate it until both teams are known.
            if (a) p.teamA = a;
            if (b) p.teamB = b;
          }
        } else if ((a && p.teamA && a !== p.teamA) || (b && p.teamB && b !== p.teamB)) {
          // Partial pick (no advancing side yet) made for a pairing that no longer exists.
          changes.push({ type: "cleared", match: id, team: null });
          delete next[id];
          p = null;
        } else {
          if (a) p.teamA = a;
          if (b) p.teamB = b;
        }
      }
      var ps = (p && a && b) ? propagatingSide(p) : null;
      if (ps) {
        decided[id] = true;
        winners[id] = ps === "A" ? a : b;
        losers[id] = ps === "A" ? b : a;
      }
    });
    return { picks: next, changes: changes };
  }

  /**
   * applyPick(def, seeds, picks, matchId, patch, {mode}) -> { picks, changes }
   * Merges `patch` ({goalsA?, goalsB?, advanceSide?} or null to clear) into the match's pick,
   * snapshots the match's current teams, drops a now-contradictory advanceSide when the score
   * becomes decisive, then reconciles downstream. Never mutates its inputs.
   */
  function applyPick(def, seeds, picks, matchId, patch, opts) {
    var id = String(matchId);
    if (!def.matches[id]) throw new Error("bracket: unknown match " + id);
    var cur = resolve(def, seeds, picks, opts).matches[id];
    var next = clonePicks(picks);
    if (patch === null) {
      delete next[id];
    } else {
      var p = Object.assign({}, next[id] || {}, patch);
      p.teamA = cur.teamA; p.teamB = cur.teamB;
      delete p.review;
      var a = parseScore(p.goalsA), b = parseScore(p.goalsB);
      if (a !== null && b !== null && a !== b) p.advanceSide = a > b ? "A" : "B";
      next[id] = p;
    }
    return reconcile(def, seeds, next, opts);
  }

  /** Clears review flags (participant acknowledged the new opponent). */
  function acknowledge(picks, matchId) {
    var next = clonePicks(picks);
    if (next[matchId]) delete next[matchId].review;
    return next;
  }

  /** IDs of matches whose pick is missing/incomplete although both teams are known. */
  function pendingMatches(def, seeds, picks, opts) {
    var r = resolve(def, seeds, picks, opts);
    return def.order.filter(function (id) { return !r.matches[id].complete; });
  }

  /* ── scoring (copa2026-identical by default) ──────────────────────────── */

  /**
   * scoreMatch(pick, result, rules) -> null | {pts, exact, goalsACorrect, goalsBCorrect, advanceCorrect}
   * rules.scoring = {exactScore, advance, oneTeamGoals}.
   * rules.advanceRule:
   *   "slot" (default, copa2026): advance point when the SAME SIDE (A/B) of this match slot
   *          advances, and goals compared side by side — the participant's bracket position is
   *          scored against the real match played in that slot ("o time real herda a posição").
   *   "team": advance point only when the predicted advancing TEAM is the real advancing team;
   *           goal points only when the predicted pairing is exactly the real pairing.
   *   "teamAdvance" (copafem2027, owner decision 2026-12-06 — the same rule the 2027 knock-out apps apply
   *           in their own engines): goals compared by SLOT, exactly as "slot" ("o placar vale pela
   *           vaga"), but the advance point only when the predicted advancing TEAM is the real one
   *           ("só ganha extra se acertou exatamente quem se classificou"). In the final this means
   *           the +5 goes to whoever picked the champion, on top of the champion/runner-up bonus.
   *           Differs from "team" only in that a wrong pairing does NOT zero the goal points.
   * For "team" and "teamAdvance", pass ctx = {pickTeams:{teamA,teamB}, realTeams:{teamA,teamB}}
   * (scoreEntry does). Without ctx the advance point is never awarded (fail closed).
   */
  function scoreMatch(p, r, rules, ctx) {
    if (!p || !r) return null;
    // copa2026 matchPoints(): a result is scoreable only once advanceSide is recorded.
    var rSide = r.advanceSide === "A" || r.advanceSide === "B" ? r.advanceSide : null;
    if (!rSide) return null;
    var pA = parseScore(p.goalsA), pB = parseScore(p.goalsB);
    var mode = (rules && rules.pickMode) || "score";
    if (mode === "score" && (pA === null || pB === null)) return null;
    var rA = parseScore(r.goalsA), rB = parseScore(r.goalsB);
    if (mode === "score" && (rA === null || rB === null)) return null;
    var sc = rules.scoring;
    var pSide = outcomeSide(p);
    var advanceRule = rules.advanceRule || "slot";
    var sameTeams = true, advanceCorrect;
    if (advanceRule === "team" || advanceRule === "teamAdvance") {
      var pt = (ctx && ctx.pickTeams) || {}, rt = (ctx && ctx.realTeams) || {};
      var pWin = pSide === "A" ? pt.teamA : pSide === "B" ? pt.teamB : null;
      var rWin = rSide === "A" ? rt.teamA : rt.teamB;
      advanceCorrect = !!pWin && pWin === rWin;
      if (advanceRule === "team") sameTeams = !!pt.teamA && pt.teamA === rt.teamA && pt.teamB === rt.teamB;
    } else {
      advanceCorrect = pSide === rSide;
    }
    var exact = false, gA = false, gB = false, pts = 0;
    if (mode === "score" && sameTeams) {
      exact = pA === rA && pB === rB;
      gA = !exact && pA === rA;
      gB = !exact && pB === rB;
    }
    if (exact) pts += sc.exactScore;
    else { if (gA) pts += sc.oneTeamGoals; if (gB) pts += sc.oneTeamGoals; }
    if (advanceCorrect) pts += sc.advance;
    return { pts: pts, exact: exact, goalsACorrect: gA, goalsBCorrect: gB, advanceCorrect: advanceCorrect };
  }

  /** Official podium from real results + official seeds (null until final or 3rd decided). */
  function officialPodium(def, officialSeeds, results) {
    var r = resolve(def, officialSeeds, results, { mode: "winner" });
    var pod = r.podium;
    if (!pod.champion && !pod.third) return null;
    return pod;
  }

  /**
   * scoreEntry(def, entry, results, rules, {officialSeeds}) -> {
   *   total, matchTotal, exact, bonus:{champion,runnerUp,third,fourth,total,podiumHits}, perMatch
   * }
   * entry = {picks, seeds?}; entry.seeds (participant's predicted qualifiers) fall back to
   * officialSeeds. rules = {scoring, bonus, advanceRule?, pickMode?}.
   * Tiebreak inputs (exact, podiumHits) are computed exactly as copa2026: podiumHits counts
   * champion/runner-up/3rd hits, never 4th.
   */
  function scoreEntry(def, entry, results, rules, ctx) {
    var officialSeeds = (ctx && ctx.officialSeeds) || {};
    var entrySeeds = (entry && entry.seeds) || officialSeeds;
    var picks = (entry && entry.picks) || {};
    results = results || {};
    var pred = resolve(def, entrySeeds, picks, { mode: rules.pickMode || "score" });
    var real = resolve(def, officialSeeds, results, { mode: "winner" });
    var total = 0, exact = 0, perMatch = {};
    def.order.forEach(function (id) {
      var mp = scoreMatch(picks[id], results[id], rules, {
        pickTeams: { teamA: pred.matches[id].teamA, teamB: pred.matches[id].teamB },
        realTeams: { teamA: real.matches[id].teamA, teamB: real.matches[id].teamB },
      });
      perMatch[id] = mp;
      if (mp) { total += mp.pts; if (mp.exact) exact++; }
    });
    var matchTotal = total;
    var bonus = { champion: 0, runnerUp: 0, third: 0, fourth: 0, total: 0, podiumHits: 0 };
    var realPod = officialPodium(def, officialSeeds, results);
    if (realPod) {
      var pp = pred.podium, b = rules.bonus || {};
      if (pp.champion && pp.champion === realPod.champion) bonus.champion = b.champion || 0;
      if (pp.runnerUp && pp.runnerUp === realPod.runnerUp) bonus.runnerUp = b.runnerUp || 0;
      if (pp.third && pp.third === realPod.third) bonus.third = b.third || 0;
      if (pp.fourth && pp.fourth === realPod.fourth) bonus.fourth = b.fourth || 0;
      bonus.total = bonus.champion + bonus.runnerUp + bonus.third + bonus.fourth;
      bonus.podiumHits = (bonus.champion > 0 ? 1 : 0) + (bonus.runnerUp > 0 ? 1 : 0) + (bonus.third > 0 ? 1 : 0);
      total += bonus.total;
    }
    return { total: total, matchTotal: matchTotal, exact: exact, bonus: bonus, perMatch: perMatch, predictedPodium: pred.podium };
  }

  /**
   * rankEntries(def, entries, results, rules, ctx) -> [{entry, score, rank, tieKey}]
   * Cascade (copa2026): total desc -> exact scores desc -> podiumHits desc. Still tied = shared
   * rank. Display-only final order: entryName uppercased, REVERSE code-unit order (Z->A), the
   * same quirk copa2026 uses so its Python e-mail sender matches the site byte for byte.
   */
  function rankEntries(def, entries, results, rules, ctx) {
    var scored = (entries || []).map(function (e) { return { entry: e, score: scoreEntry(def, e, results, rules, ctx) }; });
    scored.sort(function (x, y) {
      if (y.score.total !== x.score.total) return y.score.total - x.score.total;
      if (y.score.exact !== x.score.exact) return y.score.exact - x.score.exact;
      if (y.score.bonus.podiumHits !== x.score.bonus.podiumHits) return y.score.bonus.podiumHits - x.score.bonus.podiumHits;
      var a = String(x.entry.entryName || "").toUpperCase(), b = String(y.entry.entryName || "").toUpperCase();
      return a < b ? 1 : a > b ? -1 : 0;
    });
    var rank = 0, prev = null;
    scored.forEach(function (it, i) {
      var key = it.score.total + ":" + it.score.exact + ":" + it.score.bonus.podiumHits;
      if (key !== prev) rank = i + 1;
      prev = key;
      it.rank = rank; it.tieKey = key;
    });
    return scored;
  }

  /**
   * payouts(ranked, pot, prizes, {tieRule}) -> [{id, entryName, rank, amount, tied}]
   * prizes = {first, second, third} fractions.
   * tieRule "copa2026" (default): mirrors copa2026 finalPodiumPayouts() — entries sharing a rank
   *   split THAT rank's share; a rank skipped by a tie (1,1,3) pays nothing for the skipped
   *   position. Amounts unrounded (formatting is the caller's job).
   * tieRule "sumPositions": mirrors cdb2026 finalPodiumPayouts() (Eduardo, 2026-12-02) — a tied
   *   group splits the SUM of the shares of every position it occupies; amounts rounded to cents.
   */
  function payouts(ranked, pot, prizes, opts) {
    var rule = (opts && opts.tieRule) || "copa2026";
    var pct = { 1: prizes.first, 2: prizes.second, 3: prizes.third };
    var out = [];
    if (rule === "sumPositions") {
      var groups = [];
      ranked.forEach(function (it) {
        var last = groups[groups.length - 1];
        if (last && last[0].rank === it.rank) last.push(it); else groups.push([it]);
      });
      var place = 1;
      for (var gi = 0; gi < groups.length && place <= 3; gi++) {
        var g = groups[gi], share = 0;
        for (var pl = place; pl < place + g.length; pl++) if (pl <= 3) share += pct[pl];
        var amt = Math.round((pot * share / g.length) * 100) / 100;
        g.forEach(function (it) {
          out.push({ id: it.entry.id, entryName: it.entry.entryName || "?", rank: place, amount: amt, tied: g.length > 1 });
        });
        place += g.length;
      }
      return out;
    }
    [1, 2, 3].forEach(function (r) {
      var group = ranked.filter(function (it) { return it.rank === r; });
      if (!group.length) return;
      var amount = (pot * pct[r]) / group.length;
      group.forEach(function (it) {
        out.push({ id: it.entry.id, entryName: it.entry.entryName || "?", rank: r, amount: amount, tied: group.length > 1 });
      });
    });
    return out;
  }

  /* ── group stage helper (optional seeding source) ─────────────────────── */

  /**
   * seedsFromGroupPicks({A:{first:"Brazil", second:"Japan"}, ...}) -> {"1A":"Brazil","2A":"Japan",...}
   * Lets a participant seed the bracket by picking each group's winner/runner-up (pre-tournament
   * mode). Ignores incomplete groups and a group whose first === second.
   */
  function seedsFromGroupPicks(groupPicks) {
    var seeds = {};
    Object.keys(groupPicks || {}).forEach(function (g) {
      var gp = groupPicks[g] || {};
      if (gp.first && gp.second && gp.first === gp.second) return;
      if (gp.first) seeds["1" + g] = gp.first;
      if (gp.second) seeds["2" + g] = gp.second;
    });
    return seeds;
  }

  return {
    VERSION: VERSION,
    parseSlot: parseSlot,
    defineBracket: defineBracket,
    parseScore: parseScore,
    outcomeSide: outcomeSide,
    validatePick: validatePick,
    isComplete: isComplete,
    propagatingSide: propagatingSide,
    resolve: resolve,
    reconcile: reconcile,
    applyPick: applyPick,
    acknowledge: acknowledge,
    pendingMatches: pendingMatches,
    scoreMatch: scoreMatch,
    officialPodium: officialPodium,
    scoreEntry: scoreEntry,
    rankEntries: rankEntries,
    payouts: payouts,
    seedsFromGroupPicks: seedsFromGroupPicks,
  };
});
