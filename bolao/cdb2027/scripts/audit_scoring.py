"""
audit_scoring.py — Copa do Brasil - 2027 (bolao/cdb2027) scoring/ranking self-audit.

Run standalone:
  python3 bolao/cdb2027/scripts/audit_scoring.py
  python3 bolao/cdb2027/scripts/audit_scoring.py --state <state.json>   # prints JSON scores

An INDEPENDENT Python implementation of the bolão rules (it never runs or imports the JS engine),
checked against:

  1. js/config.js — every money/points constant must be the 2026 transcription ("mesmas regras de
     2026", Eduardo 2026-12-03) AND equal bolao/cdb2026/js/config.js, read live;
  2. js/data.js — 9 phases, ids/order/shape (1ª–4ª e final `single`, 5ª–semifinal `two_leg`),
     every phase in exactly one bracket block;
  3. scoring_fixtures.json — the SAME fixture js/engine.js must reproduce
     (test_scoring_parity.mjs): leg reader cases (incl. the CDB2026 production shape
     first+ghost second for a single match), per-leg points, and the full-flow scenario
     (single 1st-phase tie, single final) with hand-computed totals, ranks and payouts.

No network, no database, no e-mail. This app has no sender.
"""
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
BOLAO = APP.parent

EXPECTED_2026 = {
    "entryFee": 5, "prizes.first": 0.70, "prizes.second": 0.20, "prizes.third": 0.10,
    "scoring.match.exact": 10, "scoring.match.result": 5, "scoring.match.side": 1,
    "scoring.tieBonus": 5, "scoring.bonus.champion": 30, "scoring.bonus.runnerUp": 20,
}
EXPECTED_PHASES = [
    ("fase-1", 1, "single"), ("fase-2", 2, "single"), ("fase-3", 3, "single"), ("fase-4", 4, "single"),
    ("fase-5", 5, "two_leg"), ("oitavas", 6, "two_leg"), ("quartas", 7, "two_leg"),
    ("semifinal", 8, "two_leg"), ("final", 9, "single"),
]
LEGS = {"single": ["single"], "two_leg": ["first", "second"]}
LEG_HOME = {"single": "A", "first": "A", "second": "B"}

failures = []


def check(cond, msg):
    if not cond:
        failures.append(msg)


# ── parsing config.js (brace-aware, no JS execution) ──────────────────────────────────────────
def _block(src, key):
    m = re.search(r"\b" + re.escape(key) + r"\s*:\s*\{", src)
    if not m:
        raise ValueError(f"block {key!r} not found")
    i, depth = m.end() - 1, 0
    for j in range(i, len(src)):
        if src[j] == "{":
            depth += 1
        elif src[j] == "}":
            depth -= 1
            if depth == 0:
                return src[i + 1:j]
    raise ValueError(f"unbalanced block {key!r}")


def _outer(src, i):
    depth = 0
    for j in range(i, len(src)):
        if src[j] == "{":
            depth += 1
        elif src[j] == "}":
            depth -= 1
            if depth == 0:
                return src[i + 1:j]
    raise ValueError("unbalanced config object")


def config_value(src, path):
    parts = path.split(".")
    src = re.sub(r"(?m)^\s*//.*$|\s//[^\n\"']*$", "", src)   # drop // comments (whole-line and trailing)
    start = src.index("{", src.index("_CONFIG"))
    block = _outer(src, start)
    for part in parts[:-1]:
        block = _block(block, part)
    # only top-level keys of this block: drop nested {...}
    flat, depth = [], 0
    for ch in block:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        elif depth == 0:
            flat.append(ch)
    m = re.search(r"\b" + re.escape(parts[-1]) + r"\s*:\s*([0-9.]+)", "".join(flat))
    if not m:
        raise ValueError(f"key {path!r} not found")
    return float(m.group(1))


def parse_data_phases(src):
    out = []
    for m in re.finditer(r'\{\s*id:\s*"([^"]+)",\s*order:\s*(\d+),\s*name:\s*"[^"]*",\s*shape:\s*"([^"]+)",\s*block:\s*"([^"]+)"', src):
        out.append((m.group(1), int(m.group(2)), m.group(3), m.group(4)))
    return out


def parse_blocks(src):
    blocks = {}
    for m in re.finditer(r'\{\s*id:\s*"([^"]+)",\s*phases:\s*\[([^\]]*)\]', src):
        blocks[m.group(1)] = re.findall(r'"([^"]+)"', m.group(2))
    return blocks


# ── independent rules ─────────────────────────────────────────────────────────────────────────
def scored(m):
    return bool(m) and m.get("goalsHome") is not None and m.get("goalsAway") is not None


def read_legs(tie):
    """Transcription of the leg reader: single -> 'single' (or legacy scored 'first'), ghost
    'second' ignored; two_leg -> first (home A), second (home B). Unknown shape = error."""
    legs = tie.get("legs") or {}
    shape = tie.get("shape")
    if shape == "single":
        s, f = legs.get("single"), legs.get("first")
        m = s if scored(s) else f if scored(f) else (s or f or None)
        return [("single", m, "A")]
    if shape == "two_leg":
        return [("first", legs.get("first"), "A"), ("second", legs.get("second"), "B")]
    raise ValueError(f"bad shape {shape!r}")


def match_points(pick, result, sc):
    if not pick or not result or result.get("goalsHome") is None or result.get("goalsAway") is None:
        return None
    ph, pa, rh, ra = pick.get("goalsHome"), pick.get("goalsAway"), result["goalsHome"], result["goalsAway"]
    if ph is None or pa is None:
        return None
    if ph == rh and pa == ra:
        return sc["exact"], "exact"
    sign = lambda x: (x > 0) - (x < 0)
    if sign(ph - pa) == sign(rh - ra):
        return sc["result"], "result"
    pts = (sc["side"] if ph == rh else 0) + (sc["side"] if pa == ra else 0)
    return pts, ("side" if pts else "miss")


def real_team(state, tie, side, depth=0):
    if depth > 20:
        raise ValueError("cycle")
    s = tie.get("sideA" if side == "A" else "sideB")
    if isinstance(s, str):
        return s
    if isinstance(s, dict) and "winnerOf" in s:
        up = state["ties"].get(s["winnerOf"])
        if not up or up.get("qualifiedSide") not in ("A", "B"):
            return None
        return real_team(state, up, up["qualifiedSide"], depth + 1)
    return None


def pick_side(tie, phase_rule, pick):
    tot = {"A": 0, "B": 0}
    for leg in LEGS[tie["shape"]]:
        pl = (pick.get("legs") or {}).get(leg)
        if not pl or not isinstance(pl.get("goalsHome"), int) or not isinstance(pl.get("goalsAway"), int):
            tot = None
            break
        if LEG_HOME[leg] == "A":
            tot["A"] += pl["goalsHome"]; tot["B"] += pl["goalsAway"]
        else:
            tot["A"] += pl["goalsAway"]; tot["B"] += pl["goalsHome"]
    if tot and tot["A"] != tot["B"]:
        return "A" if tot["A"] > tot["B"] else "B"
    if tot and phase_rule == "advantage" and tie.get("advantageSide"):
        return tie["advantageSide"]
    return pick.get("advanceSide") if pick.get("advanceSide") in ("A", "B") else None


def score_entry(state, cfg, rules_by_phase, phase_order, entry):
    sc = cfg["scoring"]
    total, exact = 0, 0
    picks = entry.get("picks") or {}
    ties = sorted(state["ties"].values(), key=lambda t: (phase_order[t["phaseId"]], t["id"]))
    for tie in ties:
        pk = picks.get(tie["id"])
        if not pk:
            continue
        for leg, match, _home in read_legs(tie):
            r = match_points((pk.get("legs") or {}).get(leg), match, sc["match"])
            if r:
                total += r[0]
                exact += 1 if r[1] == "exact" else 0
        if tie.get("qualifiedSide") in ("A", "B"):
            side = pick_side(tie, rules_by_phase[tie["phaseId"]], pk)
            if side:
                pred = pk.get("team" + side) or real_team(state, tie, side)
                if pred and pred == real_team(state, tie, tie["qualifiedSide"]):
                    total += sc["tieBonus"]
    champ_hit = ru_hit = 0
    finals = [t for t in state["ties"].values() if t["phaseId"] == "final"]
    fin = sorted(finals, key=lambda t: t["id"])[0] if finals else None
    if fin and fin.get("qualifiedSide") in ("A", "B"):
        q = fin["qualifiedSide"]; o = "B" if q == "A" else "A"
        off_c, off_r = real_team(state, fin, q), real_team(state, fin, o)
        pk = picks.get(fin["id"])
        side = pick_side(fin, rules_by_phase["final"], pk) if pk else None
        if side:
            other = "B" if side == "A" else "A"
            pc = pk.get("team" + side) or real_team(state, fin, side)
            pr = pk.get("team" + other) or real_team(state, fin, other)
            if off_c and pc and pc == off_c:
                total += sc["bonus"]["champion"]; champ_hit = 1
            if off_r and pr and pr == off_r:
                total += sc["bonus"]["runnerUp"]; ru_hit = 1
    return {"total": total, "exact": exact, "key": (total, champ_hit, ru_hit, exact)}


def rank(state, cfg, rules_by_phase, phase_order, entries):
    scored_ = [(e, score_entry(state, cfg, rules_by_phase, phase_order, e)) for e in entries]
    scored_.sort(key=lambda x: x[1]["key"], reverse=True)   # stable for equal keys
    out, prev, r = [], None, 0
    for i, (e, s) in enumerate(scored_):
        if s["key"] != prev:
            r, prev = i + 1, s["key"]
        out.append((e, s, r))
    return out


def payouts(state, cfg, rules_by_phase, phase_order):
    finals = [t for t in state["ties"].values() if t["phaseId"] == "final"]
    if not finals or finals[0].get("qualifiedSide") not in ("A", "B"):
        return None
    leg = read_legs(finals[0])[0][1]
    if not scored(leg) or str(leg.get("status", "")).upper() != "FINAL":
        return None
    deleted = set(state.get("deletedIds") or [])
    paid = state.get("paid") or {}
    entries = [e for e in state["entries"] if e["id"] not in deleted and paid.get(e["id"])]
    pot = len(entries) * cfg["entryFee"]
    if not pot:
        return None
    pct = [cfg["prizes"]["first"], cfg["prizes"]["second"], cfg["prizes"]["third"]]
    groups = []
    for e, s, r in rank(state, cfg, rules_by_phase, phase_order, entries):
        if groups and groups[-1][0][2] == r:
            groups[-1].append((e, s, r))
        else:
            groups.append([(e, s, r)])
    out, place = [], 1
    for g in groups:
        if place > 3:
            break
        share = sum(pct[p - 1] for p in range(place, place + len(g)) if p <= 3)
        amount = round(pot * share / len(g) * 100 + 1e-9) / 100
        for e, _s, _r in g:
            out.append({"id": e["id"], "place": place, "amount": amount, "tied": len(g) > 1})
        place += len(g)
    return {"pot": pot, "payouts": out}


# ── checks ────────────────────────────────────────────────────────────────────────────────────
def load_cfg():
    src = (APP / "js" / "config.js").read_text(encoding="utf-8")
    vals = {p: config_value(src, p) for p in EXPECTED_2026}
    cfg = {
        "entryFee": vals["entryFee"],
        "prizes": {k: vals["prizes." + k] for k in ("first", "second", "third")},
        "scoring": {
            "match": {k: int(vals["scoring.match." + k]) for k in ("exact", "result", "side")},
            "tieBonus": int(vals["scoring.tieBonus"]),
            "bonus": {"champion": int(vals["scoring.bonus.champion"]), "runnerUp": int(vals["scoring.bonus.runnerUp"])},
        },
    }
    return src, vals, cfg


def main():
    src, vals, cfg = load_cfg()
    data_src = (APP / "js" / "data.js").read_text(encoding="utf-8")
    phases = parse_data_phases(data_src)
    phase_order = {p[0]: p[1] for p in phases}
    rules_by_phase = {}
    for m in re.finditer(r'id:\s*"([^"]+)",\s*order:[^}]*?drawRule:\s*"([^"]+)"', data_src, re.S):
        rules_by_phase[m.group(1)] = m.group(2)

    if "--state" in sys.argv:
        state = json.loads(Path(sys.argv[sys.argv.index("--state") + 1]).read_text(encoding="utf-8"))
        res = {e["id"]: score_entry(state, cfg, rules_by_phase, phase_order, e) for e in state["entries"]}
        ranked = {e["id"]: r for e, _s, r in rank(state, cfg, rules_by_phase, phase_order, state["entries"])}
        print(json.dumps({"scores": {k: {"total": v["total"], "exact": v["exact"], "rank": ranked[k]} for k, v in res.items()},
                          "payouts": payouts(state, cfg, rules_by_phase, phase_order)}, sort_keys=True))
        return 0

    # 1. config = 2026 transcription, and = live cdb2026 config
    for path, want in EXPECTED_2026.items():
        check(abs(vals[path] - want) < 1e-9, f"config {path} = {vals[path]} (2026 rule = {want})")
    cdb26 = (BOLAO / "cdb2026" / "js" / "config.js").read_text(encoding="utf-8")
    for path in EXPECTED_2026:
        check(abs(config_value(cdb26, path) - vals[path]) < 1e-9, f"config {path} differs from bolao/cdb2026/js/config.js")
    check(re.search(r'payoutTieRule:\s*"sumPositions"', src) is not None, "payoutTieRule must be sumPositions (Dec 2026 rule)")
    check(re.search(r'scoringRuleVersion:\s*"rules-2026-07-13"', src) is not None, "scoringRuleVersion must be rules-2026-07-13")
    check(re.search(r'database:\s*\{\s*enabled:\s*false', src) is not None, "database must be disabled")
    check(re.search(r'emailjs:\s*\{\s*enabled:\s*false', src) is not None, "emailjs must be disabled")
    check(re.search(r'extraTime:\s*"PENDENTE"', src) is not None, "finalRule.extraTime must stay PENDENTE until Eduardo decides")
    check(re.search(r'scoreBasis:\s*"90min"', src) is not None, "finalRule.scoreBasis must be 90min (Eduardo, 2026-12-18: only the 90-minute score counts)")

    # 2. structure
    check([(p[0], p[1], p[2]) for p in phases] == EXPECTED_PHASES, f"data.js phases {phases} != {EXPECTED_PHASES}")
    blocks = parse_blocks(data_src)
    covered = [ph for b in blocks.values() for ph in b]
    check(sorted(covered) == sorted(p[0] for p in EXPECTED_PHASES) and len(covered) == len(set(covered)),
          f"blocks must cover each phase exactly once: {blocks}")
    for pid, _o, _s, blk in phases:
        check(pid in blocks.get(blk, []), f"phase {pid} says block {blk} but the block does not list it")
    check(set(rules_by_phase) == set(phase_order) and all(v in ("penalties", "advantage") for v in rules_by_phase.values()),
          f"drawRule per phase: {rules_by_phase}")

    # 3. fixtures
    fx = json.loads((HERE / "scoring_fixtures.json").read_text(encoding="utf-8"))
    for c in fx["readLegs"]:
        got = [[leg, (m or {}).get("goalsHome"), (m or {}).get("goalsAway")] for leg, m, _h in read_legs(c["tie"])]
        check(got == c["expect"], f"read_legs {c['tie']} -> {got}, want {c['expect']}")
    for ph, pa, rh, ra, pts, typ in fx["matchPoints"]:
        got = match_points({"goalsHome": ph, "goalsAway": pa}, {"goalsHome": rh, "goalsAway": ra}, cfg["scoring"]["match"])
        check(got == (pts, typ), f"match_points {ph}x{pa} vs {rh}x{ra} -> {got}, want {(pts, typ)}")
    for case in fx["cases"]:
        st, exp = case["state"], case["expected"]
        for tie in st["ties"].values():
            want_shape = dict((p[0], p[2]) for p in phases)[tie["phaseId"]]
            check(tie["shape"] == want_shape, f"[{case['name']}] {tie['id']} shape {tie['shape']} != phase shape {want_shape}")
        ranked = rank(st, cfg, rules_by_phase, phase_order, st["entries"])
        for e, s, r in ranked:
            check(s["total"] == exp["totals"][e["id"]], f"[{case['name']}] total {e['id']} = {s['total']}, want {exp['totals'][e['id']]}")
            check(s["exact"] == exp["exact"][e["id"]], f"[{case['name']}] exact {e['id']} = {s['exact']}, want {exp['exact'][e['id']]}")
            check(r == exp["ranks"][e["id"]], f"[{case['name']}] rank {e['id']} = {r}, want {exp['ranks'][e['id']]}")
        po = payouts(st, cfg, rules_by_phase, phase_order)
        check(po is not None and po["pot"] == exp["pot"], f"[{case['name']}] pot {po and po['pot']} != {exp['pot']}")
        check(po is not None and po["payouts"] == exp["payouts"], f"[{case['name']}] payouts {po and po['payouts']} != {exp['payouts']}")
        if po:
            check(abs(sum(p["amount"] for p in po["payouts"]) - po["pot"]) < 0.011, f"[{case['name']}] payouts do not add up to the pot")

    print("\ncdb2027 audit_scoring.py — independent Python engine\n")
    if failures:
        for f in failures:
            print("  ✗", f)
        print(f"\nFAIL — {len(failures)} problem(s)\n")
        return 1
    print(f"  ✓ config = 2026 rules and = bolao/cdb2026 ({len(EXPECTED_2026)} constants, sumPositions, inert)")
    print(f"  ✓ structure: {len(phases)} phases, shapes, {len(blocks)} bracket blocks, drawRule per phase")
    print(f"  ✓ read_legs: {len(fx['readLegs'])} shapes (incl. CDB2026 production first+ghost)")
    print(f"  ✓ match_points: {len(fx['matchPoints'])} cases")
    print(f"  ✓ full-flow fixtures: {len(fx['cases'])} cases (totals, exact, ranks, sumPositions payouts)")
    print("\nPASS\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
