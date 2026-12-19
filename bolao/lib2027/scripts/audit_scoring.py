"""
audit_scoring.py — Libertadores - 2027 (bolao/lib2027) scoring/ranking self-audit.

Run standalone:
  python3 bolao/lib2027/scripts/audit_scoring.py

Same philosophy as bolao/cdb2026/scripts/audit_scoring.py: an INDEPENDENT Python implementation
of the rules (never imports or evaluates the JS), checked against

  1. bolao/cdb2026/js/config.js — Eduardo, 2026-12-03: "mesmas regras de 2026 ... para todas
     competições". Every points/money constant of lib2027 must equal the CDB2026 knockout values
     (exact 10 / result 5 / side 1, who advances 5, champion 30, runner-up 20, US$5, 70/20/10).
     A different value is only legitimate with Eduardo's approval, in the same PR as the config;
  2. the rule flags that have NO 2026 precedent or are still open (group-qualifier bonus OFF,
     PENDENTE single-match score basis, sumPositions prize tie, DB/e-mail off) and the pool start
     (Eduardo, 2026-12-03: "Inscrições na fase de grupos, a gente começa na fase de grupos e não
     pré libertadores" — registration opens/closes with grupos-1, no late entry);
  3. the phase model in js/data.js — the pool starts at the group stage (NO preliminary phase),
     the final is a SINGLE_MATCH (lesson R1) and the other knockout phases are TWO_LEG;
  4. scoring_fixtures.json — the SAME fixture the JS engine (js/engine.js) must reproduce in
     test_scoring_parity.mjs, in both knockout modes (bracket and per-phase ties), plus the R1
     legacy variant (final stored as {first} + phantom {second} must score identically).

No network, no database, no e-mail. This app has no sender.
"""
import copy
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
BOLAO = APP.parent

LEGS = {"TWO_LEG": ["first", "second"], "SINGLE_MATCH": ["single"]}


# ── parsing (regex over the JS literals — no JS engine) ────────────────────────────────────────
def _block(src, name):
    m = re.search(r"\b" + re.escape(name) + r"\s*:\s*\{", src)
    if not m:
        raise ValueError(f"block {name!r} not found")
    i, depth = m.end(), 1
    while depth:
        depth += {"{": 1, "}": -1}.get(src[i], 0)
        i += 1
    return src[m.end():i - 1]


def _num(src, key):
    m = re.search(r"\b" + re.escape(key) + r"\s*:\s*([0-9.]+)", src)
    if not m:
        raise ValueError(f"key {key!r} not found")
    return float(m.group(1))


def load_lib_constants(path=APP / "js" / "config.js"):
    src = Path(path).read_text(encoding="utf-8")
    sc = _block(src, "scoring")
    match = _block(sc, "match")
    bonus = _block(sc, "bonus")
    prizes = _block(src, "prizes")
    return {
        "entryFee": _num(src, "entryFee"),
        "prizes": (_num(prizes, "first"), _num(prizes, "second"), _num(prizes, "third")),
        "exact": _num(match, "exact"), "result": _num(match, "result"), "side": _num(match, "side"),
        "tieBonus": _num(sc, "tieBonus"),
        "champion": _num(bonus, "champion"), "runnerUp": _num(bonus, "runnerUp"),
    }


def load_cdb2026_constants(path=BOLAO / "cdb2026" / "js" / "config.js"):
    return load_lib_constants(path)


def lib_config_src():
    return (APP / "js" / "config.js").read_text(encoding="utf-8")


def load_phases(path=APP / "js" / "data.js"):
    src = Path(path).read_text(encoding="utf-8")
    start = src.index("phases: [")
    end = src.index("\n  ],", start)
    rows = re.findall(r'id:\s*"([\w-]+)",\s*stage:\s*"(\w+)",\s*format:\s*"(\w+)"', src[start:end])
    return [(pid, stage, fmt) for pid, stage, fmt in rows]


# ── independent engine ────────────────────────────────────────────────────────────────────────
def is_goal(v):
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 20


def has_score(m):
    return bool(m) and is_goal(m.get("goalsA")) and is_goal(m.get("goalsB"))


def single_match_of(legs):
    """R1: `single` with a score, else `first` with a score (legacy), else whichever exists."""
    legs = legs or {}
    s, f = legs.get("single"), legs.get("first")
    if has_score(s):
        return s
    if has_score(f):
        return f
    return s or f


def leg_of(legs, leg):
    return single_match_of(legs) if leg == "single" else (legs or {}).get(leg)


def match_points(pick, res, c):
    if not pick or not res or not has_score(res) or not has_score(pick):
        return None
    if pick["goalsA"] == res["goalsA"] and pick["goalsB"] == res["goalsB"]:
        return {"pts": c["exact"], "type": "exact"}

    def sign(x):
        return (x > 0) - (x < 0)

    if sign(pick["goalsA"] - pick["goalsB"]) == sign(res["goalsA"] - res["goalsB"]):
        return {"pts": c["result"], "type": "result"}
    pts = (c["side"] if pick["goalsA"] == res["goalsA"] else 0) + (c["side"] if pick["goalsB"] == res["goalsB"] else 0)
    return {"pts": pts, "type": "side" if pts else "miss"}


def aggregate(legs, fmt):
    a = b = 0
    for leg in LEGS[fmt]:
        m = leg_of(legs, leg)
        if not has_score(m):
            return None
        a += m["goalsA"]
        b += m["goalsB"]
    return a, b


def pick_side(p, fmt):
    if not p:
        return None
    agg = aggregate(p.get("legs"), fmt)
    if agg and agg[0] != agg[1]:
        return "A" if agg[0] > agg[1] else "B"
    return p.get("advanceSide") if p.get("advanceSide") in ("A", "B") else None


class Model:
    def __init__(self, state, phases, topology, bracket_mode):
        self.s = state
        self.phases = phases  # [(id, stage, format, tieIds)]
        self.bracket = bracket_mode
        self.topology = topology
        self.tie_phase = {}
        for pid, stage, fmt, ties in phases:
            for t in ties:
                self.tie_phase[t] = (pid, stage, fmt)

    def tie(self, tid):
        pid = self.tie_phase[tid][0]
        return ((self.s.get("phases") or {}).get(pid) or {}).get("ties", {}).get(tid)

    def teams(self, tid, depth=0):
        t = self.tie(tid)
        if not t or depth > 12:
            return None, None

        def side(team, ref):
            if team:
                return team
            m = re.match(r"^([WL]):(\S+)$", ref or "")
            if not m:
                return None
            return self.winner(m.group(2), depth + 1) if m.group(1) == "W" else self.loser(m.group(2), depth + 1)

        return side(t.get("teamA"), t.get("sideA")), side(t.get("teamB"), t.get("sideB"))

    def winner(self, tid, depth=0):
        t = self.tie(tid)
        if not t or t.get("advanceSide") not in ("A", "B"):
            return None
        a, b = self.teams(tid, depth)
        return a if t["advanceSide"] == "A" else b

    def loser(self, tid, depth=0):
        t = self.tie(tid)
        if not t or t.get("advanceSide") not in ("A", "B"):
            return None
        a, b = self.teams(tid, depth)
        return b if t["advanceSide"] == "A" else a

    # predicted bracket from the participant's picks, seeded by the official round of 16
    def predicted(self, picks):
        out = {}

        def sides(tid):
            t = self.tie(tid)
            if t and (t.get("sideA") or t.get("sideB")):
                return t.get("sideA"), t.get("sideB")
            return tuple(self.topology[tid])

        def resolve(tid):
            if tid in out:
                return out[tid]
            pid, stage, fmt = self.tie_phase[tid]
            if pid == "oitavas":
                t = self.tie(tid) or {}
                a, b = t.get("teamA"), t.get("teamB")
            else:
                ra, rb = sides(tid)

                def slot(ref):
                    m = re.match(r"^([WL]):(\S+)$", ref)
                    r = resolve(m.group(2))
                    return r["winner"] if m.group(1) == "W" else r["loser"]

                a, b = slot(ra), slot(rb)
            side = pick_side(picks.get(tid), fmt) if (a and b) else None
            out[tid] = {"teamA": a, "teamB": b,
                        "winner": (a if side == "A" else b) if side else None,
                        "loser": (b if side == "A" else a) if side else None}
            return out[tid]

        for pid, stage, fmt, ties in self.phases:
            if stage == "knockout":
                for t in ties:
                    resolve(t)
        return out

    def final_decided(self):
        t = self.tie("F")
        if not t or t.get("advanceSide") not in ("A", "B"):
            return None
        m = single_match_of(t.get("legs"))
        if not has_score(m) or str(m.get("status", "")).upper() != "FINAL":
            return None
        a, b = self.teams("F")
        if not a or not b:
            return None
        return (a, b) if t["advanceSide"] == "A" else (b, a)

    def score(self, entry, c):
        picks = entry.get("picks") or {}
        ptie = picks.get("ties") or {}
        total, exact = 0, 0
        tie_bonus = 0
        pred = self.predicted(ptie) if self.bracket else None
        for pid, stage, fmt, ties in self.phases:
            ph = (self.s.get("phases") or {}).get(pid)
            if not ph:
                continue
            if fmt == "GROUP_ROUND":
                for mid in sorted(ph.get("matches", {})):
                    m = ph["matches"][mid]
                    pk = (picks.get("groupMatches") or {}).get(mid)
                    r = match_points(pk and {"goalsA": pk.get("goalsHome"), "goalsB": pk.get("goalsAway")},
                                     {"goalsA": m.get("goalsHome"), "goalsB": m.get("goalsAway")}, c)
                    if r:
                        total += r["pts"]
                        exact += r["type"] == "exact"
                continue
            for tid in ties:
                t = (ph.get("ties") or {}).get(tid)
                if not t:
                    continue
                pk = ptie.get(tid)
                for leg in LEGS[fmt]:
                    pl = leg_of(pk.get("legs"), leg) if pk else None
                    r = match_points(pl, leg_of(t.get("legs"), leg), c)
                    if r:
                        total += r["pts"]
                        exact += r["type"] == "exact"
                real = self.winner(tid)
                if real and pk:
                    if stage == "knockout" and self.bracket:
                        mine = pred[tid]["winner"]
                    else:
                        side = pick_side(pk, fmt)
                        offa, offb = self.teams(tid)
                        ta = pk["teamA"] if "teamA" in pk else offa
                        tb = pk["teamB"] if "teamB" in pk else offb
                        mine = (ta if side == "A" else tb) if side else None
                    if mine:
                        pts = c["tieBonus"] if mine == real else 0
                        total += pts
                        tie_bonus += pts
        champ = runner = None
        fin = self.final_decided()
        if fin:
            if self.bracket:
                pc, pr = pred["F"]["winner"], pred["F"]["loser"]
            else:
                p = ptie.get("F")
                side = pick_side(p, "SINGLE_MATCH")
                pc = (p["teamA"] if side == "A" else p["teamB"]) if side else None
                pr = (p["teamB"] if side == "A" else p["teamA"]) if side else None
            if pc:
                champ = c["champion"] if pc == fin[0] else 0
                total += champ
            if pr:
                runner = c["runnerUp"] if pr == fin[1] else 0
                total += runner
        return {"total": int(total), "exact": exact, "champion": champ, "runnerUp": runner, "tieBonus": int(tie_bonus)}


def rank(scored):
    """CDB2026 rankEntriesBy: total -> champion hit -> runner-up hit -> exact count; stable; no name."""
    def key(x):
        sc = x[1]
        return (sc["total"], 1 if sc["champion"] else 0, 1 if sc["runnerUp"] else 0, sc["exact"])
    order = sorted(range(len(scored)), key=lambda i: tuple(-v for v in key(scored[i])) + (i,))
    out, prev, r = [], None, 0
    for pos, i in enumerate(order):
        k = key(scored[i])
        if k != prev:
            r, prev = pos + 1, k
        out.append((scored[i][0], scored[i][1], r, k))
    return out


def payouts(ranked, pot, prizes):
    """Tied entries split the SUM of the positions they occupy (Eduardo, Dec 2026); cents."""
    groups = []
    for it in ranked:
        if groups and groups[-1][0][3] == it[3]:
            groups[-1].append(it)
        else:
            groups.append([it])
    out, place = [], 1
    for g in groups:
        if place > len(prizes):
            break
        share = sum(prizes[p - 1] for p in range(place, place + len(g)) if p <= len(prizes))
        amount = round(pot * share / len(g) + 1e-9, 2)
        for it in g:
            out.append({"id": it[0]["id"], "entryName": it[0].get("entryName", "?"), "place": place,
                        "amount": amount, "tied": len(g) > 1})
        place += len(g)
    return out


def model_for(state, bracket_mode):
    src = (APP / "js" / "data.js").read_text(encoding="utf-8")
    phases = []
    for m in re.finditer(r'\{ id: "([\w-]+)", stage: "(\w+)", format: "(\w+)"([^}]*)\}', src):
        ties = re.findall(r'"([A-Z]\d?)"', re.search(r"tieIds:\s*\[([^\]]*)\]", m.group(4)).group(1)) if "tieIds" in m.group(4) else []
        phases.append((m.group(1), m.group(2), m.group(3), ties))
    topo_src = _block(src, "knockoutTopology")
    topology = {k: (a, b) for k, a, b in re.findall(r'(\w+):\s*\["([^"]+)",\s*"([^"]+)"\]', topo_src)}
    return Model(state, phases, topology, bracket_mode)


def evaluate(state, c, bracket_mode):
    mdl = model_for(state, bracket_mode)
    deleted = set(state.get("deletedIds") or [])
    entries = [e for e in state.get("entries", []) if e["id"] not in deleted]
    scored = [(e, mdl.score(e, c)) for e in entries]
    ranked = rank(scored)
    res = {e["id"]: {"total": sc["total"], "rank": r, "exact": sc["exact"], "champion": sc["champion"],
                     "runnerUp": sc["runnerUp"], "tieBonus": sc["tieBonus"]} for e, sc, r, _k in ranked}
    standings = None
    fin = mdl.final_decided()
    paid = state.get("paid") or {}
    paid_scored = [(e, sc) for e, sc in scored if paid.get(e["id"])]
    if fin and paid_scored:
        pot = len(paid_scored) * c["entryFee"]
        standings = {"pot": pot, "payouts": payouts(rank(paid_scored), pot, c["prizes"]),
                     "champion": fin[0], "runnerUp": fin[1]}
    return {"entries": res, "order": [e["id"] for e, _s, _r, _k in ranked], "standings": standings}


def _norm(x):
    """JSON-normalise numbers (JS has no int/float split)."""
    return json.loads(json.dumps(x), parse_float=lambda v: float(v) if float(v) != int(float(v)) else int(float(v)))


# ── checks ──────────────────────────────────────────────────────────────────────────────────
def check_rules_match_cdb2026():
    lib, cdb = load_lib_constants(), load_cdb2026_constants()
    if lib != cdb:
        diff = {k: (lib[k], cdb[k]) for k in lib if lib[k] != cdb.get(k)}
        return False, f"lib2027 != cdb2026: {diff}"
    want = {"exact": 10, "result": 5, "side": 1, "tieBonus": 5, "champion": 30, "runnerUp": 20, "entryFee": 5}
    bad = {k: lib[k] for k, v in want.items() if lib[k] != v}
    if bad or lib["prizes"] != (0.70, 0.20, 0.10):
        return False, f"unexpected values: {bad} prizes={lib['prizes']}"
    return True, ""


def check_rule_flags():
    src = lib_config_src()
    problems = []
    gq = _block(_block(src, "scoring"), "groupQualifier") if "groupQualifier" in src else ""
    if not re.search(r"enabled:\s*false", gq):
        problems.append("groupQualifier must stay enabled:false (no 2026 precedent — needs Eduardo)")
    if not re.search(r'payoutTieRule:\s*"sumPositions"', src):
        problems.append('payoutTieRule must be "sumPositions" (Dec 2026 decision)')
    if not re.search(r'singleMatchScoreBasis:\s*"90min"', src):
        problems.append("singleMatchScoreBasis must be 90min (Eduardo, 2026-12-18: only the 90-minute score counts)")
    if not re.search(r"penaltiesInScore:\s*false", src):
        problems.append("penalties never count in the score (2026 rule)")
    if not re.search(r"database:\s*\{\s*enabled:\s*false", src) or not re.search(r"emailjs:\s*\{\s*enabled:\s*false", src):
        problems.append("database/emailjs must be disabled")
    reg = _block(src, "registration") if "registration" in src else ""
    if not re.search(r'opensWithPhase:\s*"grupos-1"', reg) or not re.search(r'closesWithPhase:\s*"grupos-1"', reg):
        problems.append('registration must open and close with "grupos-1" (pool starts at the group stage, 2026-12-03)')
    if not re.search(r"lateEntry:\s*\{\s*allowed:\s*false", reg):
        problems.append("lateEntry must stay allowed:false (no late entries after the group-stage cutoff)")
    return (not problems), "; ".join(problems)


def check_phase_model():
    phases = load_phases()
    ids = [p[0] for p in phases]
    # Eduardo, 2026-12-03: the pool starts at the group stage — no preliminary phase, ever.
    want = [f"grupos-{i}" for i in range(1, 7)] + ["oitavas", "quartas", "semifinal", "final"]
    if ids != want:
        return False, f"phases {ids} (expected group stage -> final, no preliminaries)"
    stages = {p[1] for p in phases}
    if stages != {"groups", "knockout"}:
        return False, f"stages {sorted(stages)} (only groups/knockout belong to the pool)"
    fmt = {p[0]: p[2] for p in phases}
    if fmt["final"] != "SINGLE_MATCH":
        return False, "final must be SINGLE_MATCH (lesson R1)"
    for pid in ["oitavas", "quartas", "semifinal"]:
        if fmt[pid] != "TWO_LEG":
            return False, f"{pid} must be TWO_LEG"
    if any(fmt[f"grupos-{i}"] != "GROUP_ROUND" for i in range(1, 7)):
        return False, "group rounds must be GROUP_ROUND"
    return True, ""


def check_match_points_table():
    c = {"exact": 10, "result": 5, "side": 1}
    cases = [
        ((2, 1), (2, 1), 10), ((1, 0), (2, 1), 5), ((0, 0), (1, 1), 5), ((2, 0), (2, 3), 1),
        ((0, 1), (2, 1), 1), ((3, 0), (0, 3), 0), ((1, 1), (2, 0), 0), ((0, 2), (2, 2), 1), ((0, 2), (1, 2), 5),
    ]
    for p, r, want in cases:
        got = match_points({"goalsA": p[0], "goalsB": p[1]}, {"goalsA": r[0], "goalsB": r[1]}, c)["pts"]
        if got != want:
            return False, f"{p} vs {r}: {got} != {want}"
    if match_points({"goalsA": 1, "goalsB": 0}, {"goalsA": None, "goalsB": None}, c) is not None:
        return False, "no result must mean no score"
    return True, ""


def check_single_match_rule():
    a = {"goalsA": 1, "goalsB": 0, "status": "FINAL"}
    b = {"goalsA": 2, "goalsB": 2, "status": "FINAL"}
    empty = {"goalsA": None, "goalsB": None}
    cases = [({"single": a}, a), ({"first": a}, a), ({"single": empty, "first": a}, a),
             ({"single": a, "first": b}, a), ({"first": a, "second": b}, a), ({"single": empty}, empty)]
    for legs, want in cases:
        if single_match_of(legs) is not want:
            return False, f"single_match_of({list(legs)}) wrong"
    if aggregate({"first": a, "second": b}, "SINGLE_MATCH") != (1, 0):
        return False, "phantom second leg leaked into a single-match aggregate"
    return True, ""


def check_payout_sum_positions():
    def it(i, k):
        return ({"id": i, "entryName": i}, None, 0, k)
    # two tied for 1st share 70+20; 3rd alone gets 10
    got = payouts([it("a", 1), it("b", 1), it("c", 2)], 100, (0.7, 0.2, 0.1))
    if [(p["id"], p["amount"]) for p in got] != [("a", 45.0), ("b", 45.0), ("c", 10.0)]:
        return False, f"1,1,3: {got}"
    got = payouts([it("a", 1), it("b", 2), it("c", 2), it("d", 2)], 40, (0.7, 0.2, 0.1))
    if [(p["id"], p["amount"]) for p in got] != [("a", 28.0), ("b", 4.0), ("c", 4.0), ("d", 4.0)]:
        return False, f"1,2,2,2: {got}"
    return True, ""


def _fixture():
    return json.loads((HERE / "scoring_fixtures.json").read_text(encoding="utf-8"))


def _cmp(got, want, label):
    g, w = _norm(got), _norm(want)
    if g != w:
        return False, f"{label}: got {json.dumps(g)[:400]} want {json.dumps(w)[:400]}"
    return True, ""


def check_fixture_bracket_mode():
    fx = _fixture()
    return _cmp(evaluate(fx["state"], load_lib_constants(), True), fx["expected"]["bracket"], "bracket mode")


def check_fixture_ties_mode():
    fx = _fixture()
    return _cmp(evaluate(fx["state"], load_lib_constants(), False), fx["expected"]["ties"], "ties mode")


def check_fixture_r1_legacy_final():
    fx = _fixture()
    st = copy.deepcopy(fx["state"])
    st["phases"]["final"]["ties"]["F"]["legs"] = fx["variants"]["legacyFinalFirstLeg"]["finalLegs"]
    if "single" in st["phases"]["final"]["ties"]["F"]["legs"]:
        return False, "variant must not carry `single`"
    return _cmp(evaluate(st, load_lib_constants(), True), fx["expected"]["bracket"], "legacy {first}+phantom {second} final")


def check_fixture_perfect_is_hand_computable():
    """Perfect entry = 125 exact matches (96 group + 29 knockout legs) × 10 + 15 ties × 5 + 30 + 20
    (no engine involved; no preliminary phase since 2026-12-03)."""
    fx = _fixture()
    st = fx["state"]
    legs = sum(len(LEGS[fmt]) * len(st["phases"][pid]["ties"]) for pid, _s, fmt in load_phases() if fmt != "GROUP_ROUND")
    groups = sum(len(st["phases"][pid]["matches"]) for pid, _s, fmt in load_phases() if fmt == "GROUP_ROUND")
    ties = sum(len(st["phases"][pid]["ties"]) for pid, _s, fmt in load_phases() if fmt != "GROUP_ROUND")
    want = (legs + groups) * 10 + ties * 5 + 30 + 20
    got = fx["expected"]["bracket"]["entries"]["fx-perfect"]["total"]
    if (legs, groups, ties) != (29, 96, 15) or got != want:
        return False, f"legs={legs} groups={groups} ties={ties} want {want} got {got}"
    return True, ""


CHECKS = [
    ("RULES_MATCH_CDB2026: constants = CDB2026 knockout rules (decision 2026-12-03)", check_rules_match_cdb2026),
    ("rule flags: group bonus OFF, single-match basis PENDENTE, sumPositions, DB/e-mail off, registration = grupos-1, no late entry", check_rule_flags),
    ("phase model: starts at the group stage (no prelims), 6 group rounds, R16/QF/SF two-leg, final SINGLE_MATCH (R1)", check_phase_model),
    ("match points table (10 / 5 / 1, mutually exclusive)", check_match_points_table),
    ("single-match rule: single > first > phantom second ignored (R1)", check_single_match_rule),
    ("prize tie: sum of occupied positions", check_payout_sum_positions),
    ("fixture, bracket mode (same expected values as js/engine.js)", check_fixture_bracket_mode),
    ("fixture, per-phase ties mode", check_fixture_ties_mode),
    ("fixture, R1 legacy final {first}+{second} scores identically", check_fixture_r1_legacy_final),
    ("fixture perfect entry = hand count (125×10 + 15×5 + 30 + 20)", check_fixture_perfect_is_hand_computable),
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
    print("Running lib2027 scoring/ranking static self-audit...\n")
    ok = run_static_audit()
    print("\n" + ("✓ ALL CHECKS PASSED" if ok else "✗ AUDIT FAILED — see above"))
    sys.exit(0 if ok else 1)
