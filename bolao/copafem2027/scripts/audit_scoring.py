"""
audit_scoring.py — Copa do Mundo Feminina - 2027 (bolao/copafem2027) scoring/ranking self-audit.

Run standalone:
  python3 bolao/copafem2027/scripts/audit_scoring.py

The fourth app's equivalent of the three audit_scoring.py runs in bolao/CLAUDE.md. Same
philosophy as bolao/copa2026/scripts/audit_scoring.py: an INDEPENDENT Python implementation of
the scoring rules, checked against

The pool is COMPLETE (Eduardo, 2026-12-03): stage 1 = score picks for the 48 group matches,
stage 2 = knockout bracket (M49–M64) seeded by the official qualifiers. One entry, one fee.

  1. the app's own config (bolao/copafem2027/js/config.js) — every money/points constant;
  2. the golden master's config (bolao/copa2026/js/config.js) — DECIDED 2026-12-03: "mesmas
     regras de 2026". The group-stage values have no 2026 precedent and are locked to the
     closest analogue (copa2026 knockout values: result == advance). Changing any of them is a
     deliberate change in the same PR as the config;
  3. the official FIFA bracket topology (M49–M64) and the 48-match group schedule from js/data.js;
  4. scoring_fixtures.json — the SAME fixture the JS path (bolao/shared/bracket/fixture_core.js +
     bracket_core.js) must reproduce in test_scoring_parity.mjs. Two engines, one expected answer:
     a drift in either one fails a gate.

No network, no database, no e-mail. This app has no sender; nothing here can send anything.
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
REPO_BOLAO = APP.parent

# FIFA Women's World Cup 2027 knockout topology (FIFA match schedule, 2026-08-20; see data.js).
EXPECTED_TOPOLOGY = {
    "49": ("1A", "2B"), "50": ("1C", "2D"), "51": ("1B", "2A"), "52": ("1D", "2C"),
    "53": ("1E", "2F"), "54": ("1G", "2H"), "55": ("1F", "2E"), "56": ("1H", "2G"),
    "57": ("W49", "W50"), "58": ("W53", "W54"), "59": ("W51", "W52"), "60": ("W55", "W56"),
    "61": ("W57", "W58"), "62": ("W59", "W60"), "63": ("L61", "L62"), "64": ("W61", "W62"),
}
FINAL, THIRD = "64", "63"
RULES_MATCH_COPA2026 = True   # owner decision 2026-12-03 ("mesmas regras de 2026")
GROUP_IDS = [f"{g}-{i}" for g in "ABCDEFGH" for i in range(1, 7)]


# ── parsing ──────────────────────────────────────────────────────────────────────────────────
def _num_after(src, path):
    """Reads a numeric literal for a dotted key path (e.g. 'scoring.exactScore') from config.js."""
    block = src
    for part in path.split(".")[:-1]:
        m = re.search(r"\b" + re.escape(part) + r"\s*:\s*\{([^{}]*)\}", block)
        if not m:
            raise ValueError(f"block {part!r} not found")
        block = m.group(1)
    key = path.split(".")[-1]
    m = re.search(r"\b" + re.escape(key) + r"\s*:\s*([0-9.]+)", block)
    if not m:
        raise ValueError(f"key {path!r} not found")
    return float(m.group(1))


CONST_PATHS = ["entryFee", "prizes.first", "prizes.second", "prizes.third",
               "scoring.exactScore", "scoring.advance", "scoring.oneTeamGoals",
               "bonus.champion", "bonus.runnerUp", "bonus.third", "bonus.fourth"]
GROUP_PATHS = ["groupScoring.exactScore", "groupScoring.result", "groupScoring.oneTeamGoals"]


def load_constants(config_path, paths=None):
    src = Path(config_path).read_text(encoding="utf-8")
    return {p: _num_after(src, p) for p in (paths or CONST_PATHS)}


def load_app_constants():
    return load_constants(APP / "js" / "config.js", CONST_PATHS + GROUP_PATHS)


def load_group_matches(data_path=APP / "js" / "data.js"):
    src = Path(data_path).read_text(encoding="utf-8")
    start = src.index("groupMatches: [")
    end = src.index("\n  ],", start)
    rows = re.findall(r'id:\s*"([A-H]-\d)",\s*group:\s*"([A-H])",\s*md:\s*(\d),\s*date:\s*"([\d-]+)",\s*venue:\s*"(\w+)",\s*a:\s*"([A-H]\d)",\s*b:\s*"([A-H]\d)"',
                      src[start:end])
    return [{"id": i, "group": g, "md": int(md), "date": d, "venue": v, "a": a, "b": b} for i, g, md, d, v, a, b in rows]


def load_topology(data_path=APP / "js" / "data.js"):
    src = Path(data_path).read_text(encoding="utf-8")
    start = src.index("knockoutMatches: [")
    end = src.index("\n  ],", start)
    rows = re.findall(r'id:\s*"(\d+)",\s*round:\s*"(\w+)",\s*a:\s*"([^"]+)",\s*b:\s*"([^"]+)"', src[start:end])

    def norm(s):
        m = re.match(r"^(Winner|Loser) Match (\d+)$", s)
        return (m.group(1)[0] + m.group(2)) if m else s

    return {mid: (norm(a), norm(b)) for mid, _r, a, b in rows}


# ── independent engine ───────────────────────────────────────────────────────────────────────
def parse_score(v):
    if v is None or v == "":
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    if n != int(n) or n < 0 or n > 20:
        return None
    return int(n)


def side_of(p):
    """Advancing side of a pick/result: decisive score wins, else advanceSide."""
    if not p:
        return None
    a, b = parse_score(p.get("goalsA")), parse_score(p.get("goalsB"))
    if a is not None and b is not None and a != b:
        return "A" if a > b else "B"
    s = p.get("advanceSide")
    return s if s in ("A", "B") else None


def topo_order(topology):
    order, seen = [], set()

    def visit(mid):
        if mid in seen:
            return
        for s in topology[mid]:
            if s[0] in "WL" and s[1:].isdigit():
                visit(s[1:])
        seen.add(mid)
        order.append(mid)

    for mid in sorted(topology, key=int):
        visit(mid)
    return order


def resolve(topology, seeds, picks):
    """Teams per match + podium from a set of picks/results (winners propagate)."""
    winners, losers, teams = {}, {}, {}

    def team(slot):
        if slot[0] == "W" and slot[1:].isdigit():
            return winners.get(slot[1:])
        if slot[0] == "L" and slot[1:].isdigit():
            return losers.get(slot[1:])
        return seeds.get(slot)

    for mid in topo_order(topology):
        a, b = team(topology[mid][0]), team(topology[mid][1])
        teams[mid] = (a, b)
        s = side_of(picks.get(mid)) if (a and b) else None
        if s:
            winners[mid], losers[mid] = (a, b) if s == "A" else (b, a)
    pod = {"champion": winners.get(FINAL), "runnerUp": losers.get(FINAL),
           "third": winners.get(THIRD), "fourth": losers.get(THIRD)}
    return teams, pod


def match_points(p, r, c):
    """copa2026 matchPoints(), slot rule: same side advancing + side-by-side goals."""
    if not p or not r or r.get("advanceSide") not in ("A", "B"):
        return None
    pa, pb = parse_score(p.get("goalsA")), parse_score(p.get("goalsB"))
    ra, rb = parse_score(r.get("goalsA")), parse_score(r.get("goalsB"))
    if None in (pa, pb, ra, rb):
        return None
    exact = pa == ra and pb == rb
    pts = c["scoring.exactScore"] if exact else (
        (c["scoring.oneTeamGoals"] if pa == ra else 0) + (c["scoring.oneTeamGoals"] if pb == rb else 0))
    if side_of(p) == r["advanceSide"]:
        pts += c["scoring.advance"]
    return {"pts": pts, "exact": exact}


def outcome(a, b):
    return "A" if a > b else ("B" if a < b else "D")


def group_points(p, r, c):
    """Group-stage match: copa2026 matchPoints() with 'advance' read as win/draw/loss.
    exact XOR one point per side with exact goals, PLUS `result` when the outcome is right."""
    if not p or not r:
        return None
    pa, pb = parse_score(p.get("goalsA")), parse_score(p.get("goalsB"))
    ra, rb = parse_score(r.get("goalsA")), parse_score(r.get("goalsB"))
    if None in (pa, pb, ra, rb):
        return None
    exact = pa == ra and pb == rb
    pts = c["groupScoring.exactScore"] if exact else (
        (c["groupScoring.oneTeamGoals"] if pa == ra else 0) + (c["groupScoring.oneTeamGoals"] if pb == rb else 0))
    if outcome(pa, pb) == outcome(ra, rb):
        pts += c["groupScoring.result"]
    return {"pts": pts, "exact": exact}


def score_groups(entry, group_results, c):
    total, exact = 0, 0
    for gid in GROUP_IDS:
        mp = group_points((entry.get("groupScores") or {}).get(gid), group_results.get(gid), c)
        if mp:
            total += mp["pts"]
            exact += 1 if mp["exact"] else 0
    return total, exact


def score_pool(topology, entry, results, group_results, official_seeds, c):
    """Whole pool = group stage + bracket (+ podium bonus). Exact scores add up across stages."""
    k = score_entry(topology, entry, results, official_seeds, c)
    g_total, g_exact = score_groups(entry, group_results, c)
    return {"total": k["total"] + g_total, "groupTotal": g_total, "knockoutTotal": k["total"],
            "exact": k["exact"] + g_exact, "podiumHits": k["podiumHits"], "bonusTotal": k["bonusTotal"]}


def score_entry(topology, entry, results, official_seeds, c):
    total, exact = 0, 0
    for mid in topology:
        mp = match_points(entry["picks"].get(mid), results.get(mid), c)
        if mp:
            total += mp["pts"]
            exact += 1 if mp["exact"] else 0
    bonus = {"champion": 0, "runnerUp": 0, "third": 0, "fourth": 0}
    _t, real = resolve(topology, official_seeds, results)
    if real["champion"] or real["third"]:
        _t2, pred = resolve(topology, entry.get("seeds") or official_seeds, entry["picks"])
        for k, ck in (("champion", "bonus.champion"), ("runnerUp", "bonus.runnerUp"),
                      ("third", "bonus.third"), ("fourth", "bonus.fourth")):
            if pred[k] and pred[k] == real[k]:
                bonus[k] = c[ck]
    hits = sum(1 for k in ("champion", "runnerUp", "third") if bonus[k] > 0)
    btotal = sum(bonus.values())
    return {"total": total + btotal, "exact": exact, "podiumHits": hits, "bonusTotal": btotal}


def rank(topology, entries, results, official_seeds, c, group_results=None):
    import functools
    scored = [(e, score_pool(topology, e, results, group_results or {}, official_seeds, c)) for e in entries]

    def cmp(x, y):
        for k in ("total", "exact", "podiumHits"):
            if x[1][k] != y[1][k]:
                return y[1][k] - x[1][k]
        a, b = x[0]["entryName"].upper(), y[0]["entryName"].upper()
        return 1 if a < b else (-1 if a > b else 0)   # reverse code-unit order (copa2026)

    scored.sort(key=functools.cmp_to_key(cmp))
    out, r, prev = [], 0, None
    for i, (e, s) in enumerate(scored):
        key = (s["total"], s["exact"], s["podiumHits"])
        if key != prev:
            r = i + 1
        prev = key
        out.append({"entry": e, "score": s, "rank": r})
    return out


def payouts(ranked, pot, c):
    """payoutTieRule "sumPositions" (decided Dec 2026): a tied group splits the SUM of the shares
    of every position it occupies; rounded to cents. `ranked` must already be PAID entries only."""
    pct = {1: c["prizes.first"], 2: c["prizes.second"], 3: c["prizes.third"]}
    groups = []
    for it in ranked:
        if groups and groups[-1][0]["rank"] == it["rank"]:
            groups[-1].append(it)
        else:
            groups.append([it])
    out, place = [], 1
    for g in groups:
        if place > 3:
            break
        share = sum(pct[p] for p in range(place, place + len(g)) if p <= 3)
        amt = round(pot * share / len(g) + 1e-9, 2)
        for it in g:
            out.append({"id": it["entry"]["id"], "rank": place, "amount": amt, "tied": len(g) > 1})
        place += len(g)
    return out


# ── checks ───────────────────────────────────────────────────────────────────────────────────
def check_constants_are_copa2026():
    mine = load_app_constants()
    gold = load_constants(REPO_BOLAO / "copa2026" / "js" / "config.js")
    if RULES_MATCH_COPA2026 and any(mine[k] != gold[k] for k in gold):
        diff = {k: (mine[k], gold[k]) for k in gold if mine[k] != gold[k]}
        return False, f"config differs from copa2026 (owner decision: same rules as 2026): {diff}"
    # Group stage: no 2026 precedent -> closest analogue = copa2026 knockout values.
    analog = {"groupScoring.exactScore": "scoring.exactScore", "groupScoring.result": "scoring.advance",
              "groupScoring.oneTeamGoals": "scoring.oneTeamGoals"}
    bad = {k: (mine[k], gold[v]) for k, v in analog.items() if mine[k] != gold[v]}
    if bad:
        return False, f"group-stage values drifted from the copa2026 analogue: {bad}"
    expected = {"entryFee": 5, "prizes.first": .7, "prizes.second": .2, "prizes.third": .1,
                "scoring.exactScore": 10, "scoring.advance": 5, "scoring.oneTeamGoals": 1,
                "bonus.champion": 25, "bonus.runnerUp": 15, "bonus.third": 10, "bonus.fourth": 5}
    bad = {k: mine[k] for k in expected if abs(mine[k] - expected[k]) > 1e-9}
    if bad:
        return False, f"unexpected constants: {bad}"
    if abs(mine["prizes.first"] + mine["prizes.second"] + mine["prizes.third"] - 1) > 1e-9:
        return False, "prize split does not sum to 100%"
    return True, ""


def check_rules_flags():
    src = (APP / "js" / "config.js").read_text(encoding="utf-8")
    if not re.search(r'advanceRule:\s*"slot"', src):
        return False, 'rules.advanceRule must be "slot" (copa2026 semantics)'
    if not re.search(r'payoutTieRule:\s*"sumPositions"', src):
        return False, 'rules.payoutTieRule must be "sumPositions" (owner decision, Dec 2026)'
    if not re.search(r'groupCombine:\s*"copa2026"', src):
        return False, 'rules.groupCombine must be "copa2026" (copa2026 matchPoints formula on group matches)'
    if not re.search(r'seedMode:\s*"official"', src):
        return False, 'bracket.seedMode must be "official" (bracket opens after the groups; see CHANGELOG v0.2.0)'
    if not re.search(r"database:\s*\{\s*enabled:\s*false", src):
        return False, "database must stay disabled in the unpublished app"
    if not re.search(r"emailjs:\s*\{\s*enabled:\s*false", src):
        return False, "emailjs must stay disabled in the unpublished app"
    return True, ""


def check_topology():
    topo = load_topology()
    if topo != EXPECTED_TOPOLOGY:
        diff = {k: (topo.get(k), v) for k, v in EXPECTED_TOPOLOGY.items() if topo.get(k) != v}
        extra = set(topo) - set(EXPECTED_TOPOLOGY)
        return False, f"data.js knockoutMatches != FIFA topology: {diff} extra={extra}"
    seeds = [s for pair in list(topo.values())[:8] for s in pair]
    if sorted(seeds) != sorted(f"{p}{g}" for g in "ABCDEFGH" for p in "12"):
        return False, "R16 must use each group winner and runner-up exactly once"
    return True, ""


def _fixture():
    fx = json.loads((HERE / "scoring_fixtures.json").read_text(encoding="utf-8"))
    order = topo_order(EXPECTED_TOPOLOGY)

    def expand(spec, override):
        if spec == "=results":
            p = {k: dict(v) for k, v in fx["results"].items()}
        else:
            m = re.match(r"^=all([AB]):(\d+):(\d+)$", spec)
            p = {mid: {"goalsA": int(m.group(2)), "goalsB": int(m.group(3)), "advanceSide": m.group(1)} for mid in order}
        p.update(override or {})
        return p

    def expand_groups(spec):
        if spec == "=none":
            return {}
        if spec == "=groupResults":
            return {k: dict(v) for k, v in fx["groupResults"].items()}
        m = re.match(r"^=all:(\d+):(\d+)$", spec)
        return {gid: {"goalsA": int(m.group(1)), "goalsB": int(m.group(2))} for gid in GROUP_IDS}

    entries = [{"id": e["id"], "entryName": e["entryName"], "picks": expand(e["picks"], e.get("override")),
                "groupScores": expand_groups(e["groupPicks"]), "paid": e["paid"],
                "seeds": fx["officialSeeds"], "expected": e["expected"]} for e in fx["entries"]]
    return fx, entries


def check_fixture_parity():
    c = load_app_constants()
    fx, entries = _fixture()
    if sorted(fx["groupResults"]) != sorted(GROUP_IDS):
        return False, "fixture groupResults must cover exactly the 48 group matches"
    ranked = rank(EXPECTED_TOPOLOGY, entries, fx["results"], fx["officialSeeds"], c, fx["groupResults"])
    errs = []
    for it in ranked:
        exp, got = it["entry"]["expected"], dict(it["score"], rank=it["rank"])
        for k in ("total", "groupTotal", "knockoutTotal", "exact", "podiumHits", "bonusTotal", "rank"):
            if exp[k] != got[k]:
                errs.append(f"{it['entry']['id']}.{k}: got {got[k]} want {exp[k]}")
    order = [it["entry"]["id"] for it in ranked]
    if order != fx["expectedDisplayOrder"]:
        errs.append(f"display order {order} != {fx['expectedDisplayOrder']}")
    paid = [e for e in entries if e["paid"]]
    pays = payouts(rank(EXPECTED_TOPOLOGY, paid, fx["results"], fx["officialSeeds"], c, fx["groupResults"]), fx["pot"], c)
    want = [{"id": p["id"], "rank": p["rank"], "amount": p["amount"], "tied": p["tied"]} for p in fx["expectedPayouts"]]
    if pays != want:
        errs.append(f"payouts {pays} != {want}")
    return (not errs), "; ".join(errs)


def check_group_schedule():
    gm = load_group_matches()
    if [m["id"] for m in gm] != GROUP_IDS:
        return False, f"data.js groupMatches ids != A-1..H-6 in order (got {len(gm)})"
    for g in "ABCDEFGH":
        ms = [m for m in gm if m["group"] == g]
        pairs = sorted(tuple(sorted((m["a"], m["b"]))) for m in ms)
        want = sorted(tuple(sorted((f"{g}{x}", f"{g}{y}"))) for x in range(1, 5) for y in range(x + 1, 5))
        if pairs != want:
            return False, f"group {g} is not a single round robin: {pairs}"
        if sorted(m["md"] for m in ms) != [1, 1, 2, 2, 3, 3]:
            return False, f"group {g}: two matches per matchday expected"
    if not all("2027-06-24" <= m["date"] <= "2027-07-08" for m in gm):
        return False, "group match outside 24 Jun - 8 Jul 2027"
    first = min(m["date"] for m in gm)
    opener = [m for m in gm if m["date"] == first]
    if [m["id"] for m in opener] != ["A-1"] or opener[0]["venue"] != "RIO":
        return False, f"opening match must be A-1 at Maracanã on {first}: {opener}"
    return True, ""


def check_stage_windows():
    src = (APP / "js" / "config.js").read_text(encoding="utf-8")
    g = re.search(r'groupCutoffIso:\s*"([^"]+)"', src)
    k = re.search(r'knockoutCutoffIso:\s*"([^"]+)"', src)
    if not (g and k):
        return False, "stages.groupCutoffIso / stages.knockoutCutoffIso missing"
    from datetime import datetime
    gi, ki = datetime.fromisoformat(g.group(1)), datetime.fromisoformat(k.group(1))
    # Before the opener (24 Jun) and before M49 (10 Jul); the bracket window starts after the last
    # group match (8 Jul). Times are provisional (FIFA kickoff times unknown) but dates are not.
    if gi.date().isoformat() > "2027-06-24":
        return False, f"group cutoff {gi} is after the opening match day"
    if not ("2027-07-08" < ki.date().isoformat() <= "2027-07-10"):
        return False, f"knockout cutoff {ki} must fall after the group stage and no later than M49 day"
    if not re.search(r"lateKnockoutEntries:\s*(true|false)", src):
        return False, "stages.lateKnockoutEntries must be explicit"
    return True, ""


def check_group_points_table():
    c = load_app_constants()
    cases = [
        ({"goalsA": 2, "goalsB": 1}, {"goalsA": 2, "goalsB": 1}, 15),
        ({"goalsA": 1, "goalsB": 1}, {"goalsA": 1, "goalsB": 1}, 15),
        ({"goalsA": 2, "goalsB": 0}, {"goalsA": 2, "goalsB": 1}, 6),
        ({"goalsA": 1, "goalsB": 1}, {"goalsA": 2, "goalsB": 2}, 5),
        ({"goalsA": 0, "goalsB": 1}, {"goalsA": 3, "goalsB": 1}, 1),
        ({"goalsA": 0, "goalsB": 3}, {"goalsA": 1, "goalsB": 2}, 5),
        ({"goalsA": 2, "goalsB": 2}, {"goalsA": 0, "goalsB": 1}, 0),
    ]
    for p, r, want in cases:
        got = group_points(p, r, c)["pts"]
        if got != want:
            return False, f"{p} vs {r}: {got} != {want}"
    if group_points({"goalsA": 1, "goalsB": 0}, {"goalsA": None, "goalsB": None}, c) is not None:
        return False, "an unplayed group match must not be scored"
    return True, ""


def check_perfect_pool():
    c = load_app_constants()
    seeds = {f"{p}{g}": f"T{p}{g}" for g in "ABCDEFGH" for p in "12"}
    res = {mid: {"goalsA": 2, "goalsB": 0, "advanceSide": "A"} for mid in EXPECTED_TOPOLOGY}
    gres = {gid: {"goalsA": 1, "goalsB": 1} for gid in GROUP_IDS}
    s = score_pool(EXPECTED_TOPOLOGY, {"picks": res, "seeds": seeds, "groupScores": gres}, res, gres, seeds, c)
    per = c["groupScoring.exactScore"] + c["groupScoring.result"]
    want = 48 * per + 16 * (c["scoring.exactScore"] + c["scoring.advance"]) + 55
    if s["total"] != want or s["exact"] != 64:
        return False, f"perfect pool {s}, expected total {want} (48x{per} + 16x15 + 55) and 64 exact"
    return True, ""


def check_perfect_bracket():
    c = load_constants(APP / "js" / "config.js")
    seeds = {f"{p}{g}": f"T{p}{g}" for g in "ABCDEFGH" for p in "12"}
    res = {mid: {"goalsA": 2, "goalsB": 0, "advanceSide": "A"} for mid in EXPECTED_TOPOLOGY}
    s = score_entry(EXPECTED_TOPOLOGY, {"picks": res, "seeds": seeds}, res, seeds, c)
    want = 16 * (c["scoring.exactScore"] + c["scoring.advance"]) + 55
    if s["total"] != want or s["podiumHits"] != 3 or s["bonusTotal"] != 55:
        return False, f"perfect bracket {s}, expected total {want}, podiumHits 3, bonus 55"
    return True, ""


def check_no_bonus_before_final():
    c = load_constants(APP / "js" / "config.js")
    seeds = {f"{p}{g}": f"T{p}{g}" for g in "ABCDEFGH" for p in "12"}
    res = {mid: {"goalsA": 1, "goalsB": 0, "advanceSide": "A"} for mid in EXPECTED_TOPOLOGY if mid not in (FINAL, THIRD)}
    picks = {mid: {"goalsA": 1, "goalsB": 0, "advanceSide": "A"} for mid in EXPECTED_TOPOLOGY}
    s = score_entry(EXPECTED_TOPOLOGY, {"picks": picks, "seeds": seeds}, res, seeds, c)
    if s["bonusTotal"] != 0:
        return False, f"bonus awarded before final/3rd decided: {s}"
    return True, ""


def check_tie_split_sum_positions():
    c = load_app_constants()
    fake = [{"entry": {"id": i}, "rank": r} for i, r in (("a", 1), ("b", 1), ("c", 3), ("d", 4))]
    got = [(p["id"], p["rank"], p["amount"], p["tied"]) for p in payouts(fake, 100, c)]
    want = [("a", 1, 45.0, True), ("b", 1, 45.0, True), ("c", 3, 10.0, False)]
    if got != want:
        return False, f"{got} != {want}"
    three = [p["amount"] for p in payouts([{"entry": {"id": i}, "rank": r} for i, r in (("a", 1), ("b", 2), ("c", 2), ("d", 2))], 30, c)]
    if three != [21.0, 3.0, 3.0, 3.0]:
        return False, f"three-way tie for 2nd: {three}"
    return True, ""


def check_match_points_table():
    c = load_constants(APP / "js" / "config.js")
    cases = [
        ({"goalsA": 2, "goalsB": 1, "advanceSide": "A"}, {"goalsA": 2, "goalsB": 1, "advanceSide": "A"}, 15),
        ({"goalsA": 2, "goalsB": 0, "advanceSide": "A"}, {"goalsA": 2, "goalsB": 1, "advanceSide": "A"}, 6),
        ({"goalsA": 1, "goalsB": 1, "advanceSide": "B"}, {"goalsA": 1, "goalsB": 1, "advanceSide": "A"}, 10),
        ({"goalsA": 0, "goalsB": 1, "advanceSide": "B"}, {"goalsA": 3, "goalsB": 1, "advanceSide": "A"}, 1),
        ({"goalsA": 0, "goalsB": 3, "advanceSide": "B"}, {"goalsA": 1, "goalsB": 2, "advanceSide": "B"}, 5),
    ]
    for p, r, want in cases:
        got = match_points(p, r, c)["pts"]
        if got != want:
            return False, f"{p} vs {r}: {got} != {want}"
    if match_points({"goalsA": 1, "goalsB": 0}, {"goalsA": 1, "goalsB": 0}, c) is not None:
        return False, "result without advanceSide must not be scored"
    return True, ""


CHECKS = [
    ("constants = copa2026 (decided 2026-12-03) + group stage = copa2026 analogue", check_constants_are_copa2026),
    ("rules flags: slot rule, sumPositions tie split, official seeds, DB off, e-mail off", check_rules_flags),
    ("knockout topology = FIFA M49–M64", check_topology),
    ("group schedule = 8 round robins A-1..H-6, opener A-1 at Maracanã", check_group_schedule),
    ("stage windows: groups before the opener, bracket after the groups / before M49", check_stage_windows),
    ("knockout match points table (10 / 5 / 1)", check_match_points_table),
    ("group match points table (exact 10 + result 5 / goals 1)", check_group_points_table),
    ("perfect bracket = 16×15 + 55", check_perfect_bracket),
    ("perfect pool = 48×15 + 16×15 + 55", check_perfect_pool),
    ("no podium bonus before Final / 3rd place", check_no_bonus_before_final),
    ("prize ties split the sum of occupied positions (sumPositions)", check_tie_split_sum_positions),
    ("shared fixture parity (same expected values as fixture_core.js + bracket_core.js)", check_fixture_parity),
]


def run_static_audit(verbose=True):
    ok_all = True
    for name, fn in CHECKS:
        try:
            ok, detail = fn()
        except Exception as ex:  # a crashing check is a failing check, never a silent pass
            ok, detail = False, f"crashed: {ex!r}"
        ok_all &= ok
        if verbose:
            print(f"  {'✓' if ok else '✗'} {name}" + (f" — {detail}" if detail and not ok else ""))
    return ok_all


if __name__ == "__main__":
    print("Running copafem2027 scoring/ranking static self-audit...\n")
    ok = run_static_audit()
    print("\n" + ("✓ ALL CHECKS PASSED" if ok else "✗ AUDIT FAILED — see above"))
    sys.exit(0 if ok else 1)
