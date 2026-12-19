"""
audit_scoring.py — Copa do Mundo Feminina - 2027 (bolao/copafem2027) scoring/ranking self-audit.

Run standalone:
  python3 bolao/copafem2027/scripts/audit_scoring.py

The fourth app's equivalent of the three audit_scoring.py runs in bolao/CLAUDE.md. Same
philosophy as bolao/copa2026/scripts/audit_scoring.py: an INDEPENDENT Python implementation of
the scoring rules, checked against

The pool is COMPLETE with TOTAL picks (Eduardo, 2026-12-03: "entra só na fase de grupos, depois
não entra mais. Palpites totais, sem abrir dessa vez. Para desempate usa criterio similar ao
BR2026"): ONE entry, ONE fee, ONE deadline (before the opener) covering the score of the 48 group
matches AND the whole knockout bracket (M49–M64), which is seeded by the 1st/2nd of the entry's
OWN predicted group tables (FIFA criteria computable from scores — 2027 Women's World Cup
regulations, art. 13.1: head-to-head before overall goal difference — plus the participant's
choice for ties scores can't break). Ranking: total -> exact scores -> R16 qualifiers right -> champion -> runner-up -> shared.

  1. the app's own config (bolao/copafem2027/js/config.js) — every money/points constant;
  2. the golden master's config (bolao/copa2026/js/config.js) — DECIDED 2026-12-03: "mesmas
     regras de 2026". The group-stage values have no 2026 precedent and are locked to the
     closest analogue (copa2026 knockout values: result == advance) — CONFIRMED by Eduardo on
     2026-12-07. Changing any of them is a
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


def match_points(p, r, c, pick_teams=None, real_teams=None):
    """Knockout match, rule "teamAdvance" (owner decision 2026-12-06; = bracket_core.js scoreMatch):
    goals compared side by side in the SLOT (the score counts for the slot even with other teams),
    the advance point only when the TEAM the entry sent through (resolved from its own bracket) is
    the team that really went through. Without team context the advance point is never awarded."""
    if not p or not r or r.get("advanceSide") not in ("A", "B"):
        return None
    pa, pb = parse_score(p.get("goalsA")), parse_score(p.get("goalsB"))
    ra, rb = parse_score(r.get("goalsA")), parse_score(r.get("goalsB"))
    if None in (pa, pb, ra, rb):
        return None
    exact = pa == ra and pb == rb
    pts = c["scoring.exactScore"] if exact else (
        (c["scoring.oneTeamGoals"] if pa == ra else 0) + (c["scoring.oneTeamGoals"] if pb == rb else 0))
    ps = side_of(p)
    p_win = (pick_teams or (None, None))[0 if ps == "A" else 1] if ps in ("A", "B") else None
    r_win = (real_teams or (None, None))[0 if r["advanceSide"] == "A" else 1]
    advance = p_win is not None and p_win == r_win
    if advance:
        pts += c["scoring.advance"]
    return {"pts": pts, "exact": exact, "advance": advance}


def outcome(a, b):
    return "A" if a > b else ("B" if a < b else "D")


# ── predicted group tables (independent of fixture_core.js groupStandings) ──────────────────────
WIN, DRAW = 3, 1


def table(teams, matches, picks):
    """Points / goal difference / goals scored over the matches whose two teams are in `teams`."""
    rows = {t: {"pts": 0, "gf": 0, "ga": 0} for t in teams}
    for m in matches:
        if m["a"] not in rows or m["b"] not in rows:
            continue
        p = picks.get(m["id"]) or {}
        a, b = parse_score(p.get("goalsA")), parse_score(p.get("goalsB"))
        if a is None or b is None:
            continue
        rows[m["a"]]["gf"] += a; rows[m["a"]]["ga"] += b
        rows[m["b"]]["gf"] += b; rows[m["b"]]["ga"] += a
        if a > b:
            rows[m["a"]]["pts"] += WIN
        elif b > a:
            rows[m["b"]]["pts"] += WIN
        else:
            rows[m["a"]]["pts"] += DRAW; rows[m["b"]]["pts"] += DRAW
    return {t: (r["pts"], r["gf"] - r["ga"], r["gf"]) for t, r in rows.items()}


def standings(teams, matches, picks, manual=None, decisive=2):
    """FIFA Women's World Cup 2027 regulations, art. 13.1, as far as scores can decide.
    Teams equal on points over all group matches -> step 1: a) points, b) goal difference,
    c) goals scored in the matches AMONG them; step 2: a)-c) again over the matches among the
    teams still level only (repeated while it separates anyone), and when that decides nothing,
    d) goal difference and e) goals scored over all group matches, in that order (no restart).
    f) team conduct and step 3 (FIFA ranking) are not in the score: what is still level is ordered
    by the participant's `manual` list when it names every team of the cluster, else reported
    unresolved (kept in draw order). Returns (order, points, ties, unresolved)."""
    manual = manual or []
    own = [m for m in matches if m["a"] in teams and m["b"] in teams]
    full = table(teams, own, picks)
    order, ties = [], []

    def split(ts, key):
        """`ts` grouped by equal `key(t)`, best first (draw order inside a group)."""
        groups = {}
        for t in ts:
            groups.setdefault(key(t), []).append(t)
        return [sorted(groups[k], key=teams.index) for k in sorted(groups, reverse=True)]

    def settle(cluster):
        if len(cluster) == 1:
            order.append(cluster[0]); return
        chosen = all(t in manual for t in cluster)
        if chosen:
            cluster = sorted(cluster, key=manual.index)
        ties.append({"teams": list(cluster), "from": len(order) + 1, "resolvedBy": "choice" if chosen else None})
        order.extend(cluster)

    def among(cluster):
        mini = table(cluster, own, picks)
        parts = split(cluster, lambda t: mini[t])
        if len(parts) == 1:
            for part in split(cluster, lambda t: (full[t][1], full[t][2])):
                settle(part)
            return
        for part in parts:
            if len(part) == 1:
                order.append(part[0])
            else:
                among(part)

    for level in split(teams, lambda t: full[t][0]):
        if len(level) == 1:
            order.append(level[0])
        else:
            among(level)
    unresolved = [t["teams"] for t in ties if t["resolvedBy"] is None and t["from"] <= decisive]
    return order, [full[t][0] for t in order], ties, unresolved


def predicted_seeds(group_matches, picks, tiebreaks):
    """{"1A": "A3", ...} from an entry's own group picks; a group with a missing pick seeds nothing,
    and a qualifying position inside an unresolved tie waits for the participant's choice."""
    seeds = {}
    for g in "ABCDEFGH":
        teams = [f"{g}{i}" for i in range(1, 5)]
        ms = [m for m in group_matches if m["group"] == g]
        if any(parse_score((picks.get(m["id"]) or {}).get("goalsA")) is None or
               parse_score((picks.get(m["id"]) or {}).get("goalsB")) is None for m in ms):
            continue
        order, _p, ties, _u = standings(teams, ms, picks, (tiebreaks or {}).get(g))
        undecided = {p for t in ties if t["resolvedBy"] is None for p in range(t["from"], t["from"] + len(t["teams"]))}
        for pos in (1, 2):
            if pos not in undecided:
                seeds[f"{pos}{g}"] = order[pos - 1]
    return seeds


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
    real = set(official_seeds.values())
    r16 = len({t for t in (entry.get("seeds") or {}).values() if t in real})
    return {"total": k["total"] + g_total, "groupTotal": g_total, "knockoutTotal": k["total"],
            "exact": k["exact"] + g_exact, "podiumHits": k["podiumHits"], "bonusTotal": k["bonusTotal"],
            "r16Hits": r16, "championHit": k["championHit"], "runnerUpHit": k["runnerUpHit"]}


def score_entry(topology, entry, results, official_seeds, c):
    total, exact = 0, 0
    pred_teams, _pp = resolve(topology, entry.get("seeds") or official_seeds, entry["picks"])
    real_teams, _rp = resolve(topology, official_seeds, results)
    for mid in topology:
        mp = match_points(entry["picks"].get(mid), results.get(mid), c, pred_teams.get(mid), real_teams.get(mid))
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
    return {"total": total + btotal, "exact": exact, "podiumHits": hits, "bonusTotal": btotal,
            "championHit": 1 if bonus["champion"] > 0 else 0, "runnerUpHit": 1 if bonus["runnerUp"] > 0 else 0}


# Participant tiebreak (owner decision 2026-12-03, "similar ao BR2026"): after the total, in order.
TIEBREAK = [("exactScores", "exact"), ("r16Qualifiers", "r16Hits"), ("champion", "championHit"), ("runnerUp", "runnerUpHit")]
RANK_KEYS = ["total"] + [k for _n, k in TIEBREAK]


def rank_scored(scored):
    """[(entry, score)] -> ranked; rank advances whenever ANY level changes (BR2026 composite key)."""
    import functools

    def cmp(x, y):
        for k in RANK_KEYS:
            if x[1][k] != y[1][k]:
                return y[1][k] - x[1][k]
        a, b = x[0]["entryName"].upper(), y[0]["entryName"].upper()
        return 1 if a < b else (-1 if a > b else 0)   # reverse code-unit order (copa2026)

    scored = sorted(scored, key=functools.cmp_to_key(cmp))
    out, r, prev = [], 0, None
    for i, (e, s) in enumerate(scored):
        key = tuple(s[k] for k in RANK_KEYS)
        if key != prev:
            r = i + 1
        prev = key
        out.append({"entry": e, "score": s, "rank": r})
    return out


def rank(topology, entries, results, official_seeds, c, group_results=None):
    return rank_scored([(e, score_pool(topology, e, results, group_results or {}, official_seeds, c)) for e in entries])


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
    if not re.search(r'advanceRule:\s*"teamAdvance"', src):
        return False, 'rules.advanceRule must be "teamAdvance" (owner decision 2026-12-06: score by slot, +5 by team)'
    if not re.search(r'knockoutScoreBasis:\s*"90min"', src):
        return False, 'rules.knockoutScoreBasis must be "90min" (owner decision 2026-12-18: only the 90-minute score counts)'
    if not re.search(r'payoutTieRule:\s*"sumPositions"', src):
        return False, 'rules.payoutTieRule must be "sumPositions" (owner decision, Dec 2026)'
    if not re.search(r'groupCombine:\s*"copa2026"', src):
        return False, 'rules.groupCombine must be "copa2026" (copa2026 matchPoints formula on group matches)'
    if not re.search(r'seedMode:\s*"groupPicks"', src):
        return False, 'bracket.seedMode must be "groupPicks" (owner decision 2026-12-03: total picks, one window)'
    if not re.search(r'standingsCriteria:\s*"fifaWwc2027"', src):
        return False, 'bracket.standingsCriteria must be "fifaWwc2027" (FIFA 2027 regulations, art. 13.1; this audit implements only those)'
    if not re.search(r'qualifyPerGroup:\s*2\b', src) or not re.search(r"points:\s*\{\s*win:\s*3,\s*draw:\s*1\s*\}", src):
        return False, "bracket.qualifyPerGroup must be 2 and points {win: 3, draw: 1} (2027 format: top 2, no best thirds)"
    m = re.search(r"tiebreak:\s*\[([^\]]*)\]", src)
    got = re.findall(r'"(\w+)"', m.group(1)) if m else None
    if got != [n for n, _k in TIEBREAK]:
        return False, f"rules.tiebreak must be {[n for n, _k in TIEBREAK]} (owner decision 2026-12-03), got {got}"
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
        if spec == "=groupResults":
            return {k: dict(v) for k, v in fx["groupResults"].items()}
        m = re.match(r"^=all:(\d+):(\d+)$", spec)
        return {gid: {"goalsA": int(m.group(1)), "goalsB": int(m.group(2))} for gid in GROUP_IDS}

    def expand_tiebreaks(spec):
        if spec == "=none":
            return {}
        return {g: [f"{g}{i}" for i in (range(1, 5) if spec == "=draw" else range(4, 0, -1))] for g in "ABCDEFGH"}

    gm = load_group_matches()
    entries = []
    for e in fx["entries"]:
        gs = expand_groups(e["groupPicks"])
        slots = predicted_seeds(gm, gs, expand_tiebreaks(e["groupTiebreaks"]))
        names = {k: fx["draw"][v[0]][int(v[1]) - 1] for k, v in slots.items()}
        entries.append({"id": e["id"], "entryName": e["entryName"], "picks": expand(e["picks"], e.get("override")),
                        "groupScores": gs, "paid": e["paid"], "slots": slots, "seeds": names,
                        "expected": e["expected"], "expectedSeeds": e["expectedSeeds"]})
    return fx, entries


def check_fixture_parity():
    c = load_app_constants()
    fx, entries = _fixture()
    if sorted(fx["groupResults"]) != sorted(GROUP_IDS):
        return False, "fixture groupResults must cover exactly the 48 group matches"
    ranked = rank(EXPECTED_TOPOLOGY, entries, fx["results"], fx["officialSeeds"], c, fx["groupResults"])
    errs = []
    official = predicted_seeds(load_group_matches(), fx["groupResults"], {})
    if {k: fx["draw"][v[0]][int(v[1]) - 1] for k, v in official.items()} != fx["officialSeeds"]:
        errs.append("the real group results do not rebuild the official 16 qualifiers")
    for it in ranked:
        sl = it["entry"]["slots"]
        got_seeds = " ".join(f"{k}={sl[k]}" for k in sorted(sl, key=lambda k: (k[1], k[0])))
        if len(sl) != 16 or got_seeds != it["entry"]["expectedSeeds"]:
            errs.append(f"{it['entry']['id']}.seeds: got {got_seeds!r} want {it['entry']['expectedSeeds']!r}")
        exp, got = it["entry"]["expected"], dict(it["score"], rank=it["rank"])
        for k in ("total", "groupTotal", "knockoutTotal", "exact", "r16Hits", "championHit", "runnerUpHit",
                  "podiumHits", "bonusTotal", "rank"):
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
    """ONE window (owner decision 2026-12-03): everything locks at the group-stage cutoff, before
    the opener; no knockout window, no late entries."""
    src = (APP / "js" / "config.js").read_text(encoding="utf-8")
    g = re.search(r'groupCutoffIso:\s*"([^"]+)"', src)
    if not g:
        return False, "stages.groupCutoffIso missing"
    from datetime import datetime
    gi = datetime.fromisoformat(g.group(1))
    if gi.date().isoformat() > "2027-06-24":
        return False, f"group cutoff {gi} is after the opening match day"
    if re.search(r"knockoutCutoffIso\s*:", src):
        return False, "stages.knockoutCutoffIso must not exist: there is no second (knockout) window"
    if not re.search(r"lateKnockoutEntries:\s*false\b", src):
        return False, "stages.lateKnockoutEntries must be false (no entries after the group-stage cutoff)"
    return True, ""


def check_standings_cases():
    fx = json.loads((HERE / "scoring_fixtures.json").read_text(encoding="utf-8"))
    ms = [m for m in load_group_matches() if m["group"] == "A"]
    errs = []
    for case in fx["standingsCases"]:
        picks = {m["id"]: {"goalsA": sc[0], "goalsB": sc[1]} for m, sc in zip(ms, case["scores"])}
        order, pts, ties, unresolved = standings(["A1", "A2", "A3", "A4"], ms, picks, case.get("manualOrder"))
        got = (order, pts, [{"teams": t["teams"], "from": t["from"], "resolvedBy": t["resolvedBy"]} for t in ties], unresolved)
        want = (case["expectedOrder"], case["expectedPoints"], case["expectedTies"], case["expectedUnresolved"])
        if got != want:
            errs.append(f"{case['name']}: got {got} want {want}")
    if len(fx["standingsCases"]) < 11:
        errs.append("standingsCases shrank (points, head-to-head before GD, d), step-2 re-application, d)+e), "
                    "unresolved, cycle, choice, 4-way, 3rd/4th)")
    return (not errs), "; ".join(errs)


def check_tiebreak_cascade():
    fx = json.loads((HERE / "scoring_fixtures.json").read_text(encoding="utf-8"))
    ranked = rank_scored([({"id": c["id"], "entryName": c["entryName"]}, c) for c in fx["rankCases"]])
    got = [{"id": it["entry"]["id"], "rank": it["rank"]} for it in ranked]
    if got != fx["rankCasesExpected"]:
        return False, f"{got} != {fx['rankCasesExpected']}"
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
    same = ("X", "Y")
    for p, r, want in cases:
        got = match_points(p, r, c, same, same)["pts"]
        if got != want:
            return False, f"{p} vs {r}: {got} != {want}"
    if match_points({"goalsA": 1, "goalsB": 0}, {"goalsA": 1, "goalsB": 0}, c) is not None:
        return False, "result without advanceSide must not be scored"
    # Rule teamAdvance (owner decision 2026-12-06): score by SLOT, +5 only for the right TEAM.
    win = {"goalsA": 2, "goalsB": 1, "advanceSide": "A"}
    team_cases = [
        (("X", "Y"), ("Z", "W"), 10, "right side, wrong team: exact by slot, no +5"),
        (("X", "Y"), ("X", "W"), 15, "right team, other opponent: exact by slot + 5"),
        (("Y", "X"), ("X", "Y"), 10, "wrong finalists order (side A = Y): no +5 even with both teams right"),
    ]
    for pt, rt, want, why in team_cases:
        got = match_points(win, win, c, pt, rt)["pts"]
        if got != want:
            return False, f"{why}: {got} != {want}"
    if match_points(win, win, c)["pts"] != 10:
        return False, "without team context the +5 must never be awarded (fail closed)"
    return True, ""


def check_final_advance_by_team():
    """Final, rule teamAdvance: +5 to whoever picked the CHAMPION (on top of Campeão); wrong
    finalists keep only the slot score; same side with the wrong champion gets no +5."""
    c = load_app_constants()
    seeds = {f"{p}{g}": f"T{p}{g}" for g in "ABCDEFGH" for p in "12"}
    all_a = {mid: {"goalsA": 2, "goalsB": 0, "advanceSide": "A"} for mid in EXPECTED_TOPOLOGY}
    entry = {"picks": {k: dict(v) for k, v in all_a.items()}, "seeds": seeds}
    teams, pod = resolve(EXPECTED_TOPOLOGY, seeds, all_a)
    # 1) the real final has the entry's champion against another team: +5 and the Campeão bonus
    res = {k: dict(v) for k, v in all_a.items()}
    semi_b = EXPECTED_TOPOLOGY[FINAL][1][1:]          # the semi-final feeding side B of the Final
    res[semi_b] = {"goalsA": 0, "goalsB": 2, "advanceSide": "B"}
    rt, rpod = resolve(EXPECTED_TOPOLOGY, seeds, res)
    if rpod["champion"] != pod["champion"] or rpod["runnerUp"] == pod["runnerUp"]:
        return False, "fixture setup: champion must match and runner-up differ"
    mp = match_points(entry["picks"][FINAL], res[FINAL], c, teams[FINAL], rt[FINAL])
    if mp["pts"] != c["scoring.exactScore"] + c["scoring.advance"]:
        return False, f"final with the right champion: {mp['pts']}"
    s = score_entry(EXPECTED_TOPOLOGY, entry, res, seeds, c)
    if s["championHit"] != 1 or s["runnerUpHit"] != 0:
        return False, "Campeão bonus must stack with the +5; runner-up wrong"
    # 2) wrong finalists: real final between two other teams, side A wins -> slot score, no +5
    res2 = {k: dict(v) for k, v in all_a.items()}
    semi_a = EXPECTED_TOPOLOGY[FINAL][0][1:]
    res2[semi_a] = {"goalsA": 0, "goalsB": 2, "advanceSide": "B"}
    res2[semi_b] = {"goalsA": 0, "goalsB": 2, "advanceSide": "B"}
    rt2, _ = resolve(EXPECTED_TOPOLOGY, seeds, res2)
    if set(rt2[FINAL]) & set(teams[FINAL]):
        return False, "fixture setup: finalists must both differ"
    mp2 = match_points(entry["picks"][FINAL], res2[FINAL], c, teams[FINAL], rt2[FINAL])
    if mp2["pts"] != c["scoring.exactScore"] or mp2["advance"]:
        return False, f"wrong finalists must keep only the slot score: {mp2}"
    return True, ""


CHECKS = [
    ("constants = copa2026 (decided 2026-12-03) + group stage = copa2026 analogue", check_constants_are_copa2026),
    ("rules flags: teamAdvance (score by slot, +5 by team), sumPositions, groupPicks seeding (top 2, 3/1 pts), BR2026-like tiebreak order, DB off, e-mail off", check_rules_flags),
    ("knockout topology = FIFA M49–M64", check_topology),
    ("group schedule = 8 round robins A-1..H-6, opener A-1 at Maracanã", check_group_schedule),
    ("single window: everything locks before the opener; no knockout window, no late entries", check_stage_windows),
    ("predicted group tables: FIFA 2027 art. 13.1 from scores, unresolved ties left to the participant", check_standings_cases),
    ("participant tiebreak: total -> exact -> R16 qualifiers -> champion -> runner-up -> shared", check_tiebreak_cascade),
    ("knockout match points table (10 / 5 / 1); +5 only for the right TEAM (teamAdvance)", check_match_points_table),
    ("final: +5 to whoever picked the champion, on top of Campeão; wrong finalists keep only the slot score", check_final_advance_by_team),
    ("group match points table (exact 10 + result 5 / goals 1)", check_group_points_table),
    ("perfect bracket = 16×15 + 55", check_perfect_bracket),
    ("perfect pool = 48×15 + 16×15 + 55", check_perfect_pool),
    ("no podium bonus before Final / 3rd place", check_no_bonus_before_final),
    ("prize ties split the sum of occupied positions (sumPositions)", check_tie_split_sum_positions),
    ("shared fixture parity: seeds from own group picks, scores, tiebreak levels, ranks, payouts (= fixture_core.js + bracket_core.js)", check_fixture_parity),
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
