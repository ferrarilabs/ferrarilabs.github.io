"""
audit_scoring.py — Copa do Mundo Feminina - 2027 (bolao/copafem2027) scoring/ranking self-audit.

Run standalone:
  python3 bolao/copafem2027/scripts/audit_scoring.py

The fourth app's equivalent of the three audit_scoring.py runs in bolao/CLAUDE.md. Same
philosophy as bolao/copa2026/scripts/audit_scoring.py: an INDEPENDENT Python implementation of
the scoring rules, checked against

  1. the app's own config (bolao/copafem2027/js/config.js) — every money/points constant;
  2. the golden master's config (bolao/copa2026/js/config.js) — the proposal is "identical to
     copa2026" (PENDENTE DE APROVAÇÃO DO EDUARDO). If Eduardo approves different values, update
     PROPOSAL_MATCHES_COPA2026 below deliberately, in the same PR as the config change;
  3. the official FIFA bracket topology (M49–M64) parsed from js/data.js;
  4. scoring_fixtures.json — the SAME fixture the JS core (bolao/shared/bracket/bracket_core.js)
     must reproduce in test_scoring_parity.mjs. Two engines, one expected answer: a drift in
     either one fails a gate.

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
PROPOSAL_MATCHES_COPA2026 = True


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


def load_constants(config_path):
    src = Path(config_path).read_text(encoding="utf-8")
    return {p: _num_after(src, p) for p in CONST_PATHS}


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


def rank(topology, entries, results, official_seeds, c):
    import functools
    scored = [(e, score_entry(topology, e, results, official_seeds, c)) for e in entries]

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
    pct = {1: c["prizes.first"], 2: c["prizes.second"], 3: c["prizes.third"]}
    out = []
    for r in (1, 2, 3):
        group = [it for it in ranked if it["rank"] == r]
        for it in group:
            out.append({"id": it["entry"]["id"], "rank": r, "amount": round(pot * pct[r] / len(group), 6),
                        "tied": len(group) > 1})
    return out


# ── checks ───────────────────────────────────────────────────────────────────────────────────
def check_constants_are_copa2026_proposal():
    mine = load_constants(APP / "js" / "config.js")
    gold = load_constants(REPO_BOLAO / "copa2026" / "js" / "config.js")
    if PROPOSAL_MATCHES_COPA2026 and mine != gold:
        diff = {k: (mine[k], gold[k]) for k in mine if mine[k] != gold[k]}
        return False, f"config differs from copa2026 proposal: {diff}"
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
        return False, 'rules.advanceRule must be "slot" (copa2026 semantics) until Eduardo decides otherwise'
    if not re.search(r'payoutTieRule:\s*"copa2026"', src):
        return False, 'rules.payoutTieRule must be "copa2026" (proposal) until Eduardo decides (alternative: "sumPositions")'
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

    entries = [{"id": e["id"], "entryName": e["entryName"], "picks": expand(e["picks"], e.get("override")),
                "seeds": fx["officialSeeds"], "expected": e["expected"]} for e in fx["entries"]]
    return fx, entries


def check_fixture_parity():
    c = load_constants(APP / "js" / "config.js")
    fx, entries = _fixture()
    ranked = rank(EXPECTED_TOPOLOGY, entries, fx["results"], fx["officialSeeds"], c)
    errs = []
    for it in ranked:
        exp, got = it["entry"]["expected"], dict(it["score"], rank=it["rank"])
        for k in ("total", "exact", "podiumHits", "bonusTotal", "rank"):
            if exp[k] != got[k]:
                errs.append(f"{it['entry']['id']}.{k}: got {got[k]} want {exp[k]}")
    order = [it["entry"]["id"] for it in ranked]
    if order != fx["expectedDisplayOrder"]:
        errs.append(f"display order {order} != {fx['expectedDisplayOrder']}")
    pays = payouts(ranked, fx["pot"], c)
    want = [{"id": p["id"], "rank": p["rank"], "amount": p["amount"], "tied": p["tied"]} for p in fx["expectedPayouts"]]
    got = [{"id": p["id"], "rank": p["rank"], "amount": round(p["amount"], 2), "tied": p["tied"]} for p in pays]
    if got != want:
        errs.append(f"payouts {got} != {want}")
    return (not errs), "; ".join(errs)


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


def check_tie_split_and_skipped_rank():
    c = load_constants(APP / "js" / "config.js")
    fake = [{"entry": {"id": i}, "rank": r} for i, r in (("a", 1), ("b", 1), ("c", 3))]
    got = [(p["id"], p["rank"], round(p["amount"], 2), p["tied"]) for p in payouts(fake, 100, c)]
    want = [("a", 1, 35.0, True), ("b", 1, 35.0, True), ("c", 3, 10.0, False)]
    if got != want:
        return False, f"{got} != {want}"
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
    ("constants = copa2026 proposal (PENDENTE DE APROVAÇÃO)", check_constants_are_copa2026_proposal),
    ("rules flags: slot rule, copa2026 tie split, DB off, e-mail off", check_rules_flags),
    ("knockout topology = FIFA M49–M64", check_topology),
    ("match points table (10 / 5 / 1)", check_match_points_table),
    ("perfect bracket = 16×15 + 55", check_perfect_bracket),
    ("no podium bonus before Final / 3rd place", check_no_bonus_before_final),
    ("tie split + skipped rank (copa2026 payouts)", check_tie_split_and_skipped_rank),
    ("shared fixture parity (same expected values as bracket_core.js)", check_fixture_parity),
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
