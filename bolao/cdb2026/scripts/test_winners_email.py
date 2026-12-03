"""
test_winners_email.py — e-mail final de vencedores do CDB2026 (send_winners_email.py).

Cobre CADA ramo de verificação com fixtures sintéticas (sem rede, sem Supabase, sem e-mail):
estado da final, ESPN (status, placar, pênaltis, campeão), segunda fonte, pontuação dupla,
auditoria estática, pagos/pote/rateio com empate, ledger durável (já enviado / ilegível), modos
(--dry-run não toca rede nem grava; --send/--preview recusam sem autorização; arquivo só no dry-run),
escape de HTML e política de assunto.

Base: o snapshot sintético cdb_email_parity_state_2026-11-01.json, com as semifinais decididas
como de fato foram (Grêmio 2x0 / 1x1 Atlético-MG; Palmeiras 1x0, 1x2 Vasco e 5x4 nos pênaltis) e a
final Grêmio x Palmeiras materializada como o operador faria.

Uso: python3 bolao/cdb2026/scripts/test_winners_email.py
"""
import copy
import io
import itertools
import json
import os
import sys
import tempfile
import urllib.request
from contextlib import redirect_stdout
from pathlib import Path

os.environ["BOLAO_TEST_RUN"] = "1"
os.environ.pop("BOLAO_ALLOW_REAL_SEND", None)
os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import send_winners_email as W  # noqa: E402
import winners_independent_scoring as indep  # noqa: E402
import audit_scoring  # noqa: E402


def _no_network(*a, **k):
    raise AssertionError("REDE PROIBIDA NO TESTE")


urllib.request.urlopen = _no_network
W.urllib.request.urlopen = _no_network

ok = fail = 0


def T(name, fn):
    global ok, fail
    try:
        with redirect_stdout(io.StringIO()):
            fn()
        print(f"  ✓ {name}")
        ok += 1
    except Exception as ex:  # noqa: BLE001
        print(f"  ✗ {name}\n      {type(ex).__name__}: {ex}")
        fail += 1


def refuses(code, fn):
    try:
        fn()
    except W.VerificationError as ex:
        assert ex.code == code, f"esperado {code}, veio {ex.code}: {ex.detail}"
        return
    raise AssertionError(f"esperado {code}, nada recusado")


FIX = json.loads((HERE / "fixtures" / "cdb_email_parity_state_2026-11-01.json").read_text(encoding="utf-8"))
FINAL_ID = "espn-gremio_palmeiras"


def base_state():
    s = copy.deepcopy(FIX)
    s.pop("_o_que_e", None)
    sf = s["phases"]["semifinal"]["ties"]
    pv, ag = sf["espn-palmeiras_vasco"], sf["espn-atletico-mg_gremio"]
    pv["matches"]["first"].update({"goalsHome": 0, "goalsAway": 1, "status": "FINAL"})
    pv["matches"]["second"].update({"goalsHome": 1, "goalsAway": 2, "status": "FINAL"})
    pv["qualifiedTeamId"] = "B"
    ag["matches"]["first"].update({"goalsHome": 2, "goalsAway": 0, "status": "FINAL"})
    ag["matches"]["second"].update({"goalsHome": 1, "goalsAway": 1, "status": "FINAL"})
    ag["qualifiedTeamId"] = "A"
    s["phases"]["final"]["ties"] = {FINAL_ID: {"teamA": "Grêmio", "teamB": "Palmeiras", "qualifiedTeamId": None,
        "matches": {"single": {"homeTeam": "Grêmio", "awayTeam": "Palmeiras", "kickoff": "2026-12-06T19:00:00Z",
                               "status": "SCHEDULED", "goalsHome": None, "goalsAway": None}}}}
    s["paid"] = {e["id"]: True for e in s["entries"]}
    for e in s["entries"]:
        e["participantEmail"] = f"{e['id']}@example.invalid"
    return s


def decided(gA, gB, q):
    s = base_state()
    t = s["phases"]["final"]["ties"][FINAL_ID]
    t["matches"]["single"].update({"goalsHome": gA, "goalsAway": gB, "status": "FINAL"})
    t["qualifiedTeamId"] = q
    return s


def espn_raw(gA, gB, status="STATUS_FULL_TIME", completed=True, penA=None, penB=None, winA=None, ev_id="401913106"):
    if winA is None:
        winA = gA > gB if gA != gB else (penA or 0) > (penB or 0)
    comp = [
        {"homeAway": "home", "team": {"displayName": "Grêmio"}, "score": str(gA), "winner": bool(winA),
         **({"shootoutScore": penA} if penA is not None else {})},
        {"homeAway": "away", "team": {"displayName": "Palmeiras"}, "score": str(gB), "winner": (not winA) if (gA != gB or penA is not None) else False,
         **({"shootoutScore": penB} if penB is not None else {})},
    ]
    return {"events": [{"id": ev_id, "date": "2026-12-06T19:00Z",
                        "status": {"type": {"name": status, "completed": completed}},
                        "competitions": [{"competitors": comp}]}]}


def ev(*a, **k):
    return W.normalize_espn_events(espn_raw(*a, **k))


GE = "https://ge.globo.com/futebol/copa-do-brasil/final"


def second(champion, score, pens=None, url=GE):
    return {"champion": champion, "score": score, "penalties": pens, "url": url}


def run(s, events, sec):
    return W.verify_and_compute(s, events, sec, run_static=False)


print("\nCDB2026 — e-mail de vencedores\n")

# ── caminho feliz ─────────────────────────────────────────────────────────────────────────────
def t_happy_regulation():
    info = run(decided(2, 1, "A"), ev(2, 1), second("Grêmio", "Grêmio 2-1 Palmeiras"))
    assert info["final"]["champion"] == "Grêmio" and info["espn"]["penalties"] is None
    m = info["money"]
    assert m["pot"] == 5 * len(FIX["entries"]), m
    assert abs(sum(p["amount"] for p in m["payouts"]) - m["pot"]) < 0.05, m


def t_happy_penalties():
    info = run(decided(1, 1, "B"), ev(1, 1, "STATUS_FINAL_PEN", penA=4, penB=5),
               second("Palmeiras", "Palmeiras 1-1 Grêmio", "5-4"))
    assert info["final"]["champion"] == "Palmeiras"
    assert info["espn"]["penalties"] == {"Grêmio": 4, "Palmeiras": 5}
    html = W.build_html(info)
    assert "pênaltis" in html and "Palmeiras</b>" not in html


T("final no tempo normal: verifica, pontua e fecha o pote", t_happy_regulation)
T("final nos pênaltis: exige FINAL_PEN e placar dos pênaltis; segunda fonte em qualquer ordem", t_happy_penalties)

# ── estado ────────────────────────────────────────────────────────────────────────────────────
def t_state_missing():
    s = decided(1, 0, "A"); s["phases"]["final"]["ties"] = {}
    refuses("STATE_FINAL_MISSING", lambda: run(s, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras")))


def t_state_no_score():
    s = base_state()
    refuses("STATE_FINAL_NO_SCORE", lambda: run(s, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras")))


def t_state_not_final():
    s = decided(1, 0, "A"); s["phases"]["final"]["ties"][FINAL_ID]["matches"]["single"]["status"] = "LIVE"
    refuses("STATE_FINAL_NOT_FINAL", lambda: run(s, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras")))


def t_state_not_locked():
    s = decided(1, 0, None)
    refuses("STATE_FINAL_NOT_LOCKED", lambda: run(s, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras")))


def t_state_inconsistent():
    s = decided(1, 0, "B")
    refuses("STATE_FINAL_INCONSISTENT", lambda: run(s, ev(1, 0), second("Palmeiras", "Grêmio 1-0 Palmeiras")))


T("estado sem confronto da final -> STATE_FINAL_MISSING", t_state_missing)
T("final sem placar -> STATE_FINAL_NO_SCORE", t_state_no_score)
T("final com status != FINAL -> STATE_FINAL_NOT_FINAL", t_state_not_final)
T("final sem campeão gravado -> STATE_FINAL_NOT_LOCKED", t_state_not_locked)
T("placar aponta um campeão e o gravado é outro -> STATE_FINAL_INCONSISTENT", t_state_inconsistent)

# ── ESPN ──────────────────────────────────────────────────────────────────────────────────────
S10 = decided(1, 0, "A")
SEC10 = second("Grêmio", "Grêmio 1-0 Palmeiras")
T("ESPN sem o evento -> ESPN_EVENT_NOT_FOUND",
  lambda: refuses("ESPN_EVENT_NOT_FOUND", lambda: run(S10, [], SEC10)))
T("ESPN ao vivo -> ESPN_NOT_FINAL",
  lambda: refuses("ESPN_NOT_FINAL", lambda: run(S10, ev(1, 0, "STATUS_IN_PROGRESS", completed=False), SEC10)))
T("ESPN 'final' mas completed=false -> ESPN_NOT_FINAL",
  lambda: refuses("ESPN_NOT_FINAL", lambda: run(S10, ev(1, 0, "STATUS_FULL_TIME", completed=False), SEC10)))
T("ESPN placar diferente -> ESPN_SCORE_MISMATCH",
  lambda: refuses("ESPN_SCORE_MISMATCH", lambda: run(S10, ev(2, 0), SEC10)))
S11 = decided(1, 1, "B")
SEC11 = second("Palmeiras", "Grêmio 1-1 Palmeiras", "4-5")
T("empate sem status de pênaltis -> ESPN_PENALTIES_UNCONFIRMED",
  lambda: refuses("ESPN_PENALTIES_UNCONFIRMED", lambda: run(S11, ev(1, 1, "STATUS_FULL_TIME", winA=False), SEC11)))
T("empate com flags de vencedor ambíguos -> ESPN_PENALTIES_UNCONFIRMED",
  lambda: refuses("ESPN_PENALTIES_UNCONFIRMED", lambda: run(S11, [dict(ev(1, 1, "STATUS_FINAL_PEN", penA=4, penB=5)[0], homeWinner=True, awayWinner=True)], SEC11)))
T("empate sem placar dos pênaltis -> ESPN_PENALTIES_UNCONFIRMED",
  lambda: refuses("ESPN_PENALTIES_UNCONFIRMED", lambda: run(S11, [dict(ev(1, 1, "STATUS_FINAL_PEN", penA=4, penB=5)[0], homeShootout=None)], SEC11)))
T("pênaltis: ESPN dá outro campeão -> ESPN_WINNER_MISMATCH",
  lambda: refuses("ESPN_WINNER_MISMATCH", lambda: run(S11, ev(1, 1, "STATUS_FINAL_PEN", penA=5, penB=4), SEC11)))

# ── segunda fonte ─────────────────────────────────────────────────────────────────────────────
T("segunda fonte ausente -> SECOND_SOURCE_MISSING",
  lambda: refuses("SECOND_SOURCE_MISSING", lambda: run(S10, ev(1, 0), second(None, None, url=None))))
T("segunda fonte é a ESPN -> SECOND_SOURCE_NOT_INDEPENDENT",
  lambda: refuses("SECOND_SOURCE_NOT_INDEPENDENT", lambda: run(S10, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras", url="https://www.espn.com.br/x"))))
T("segunda fonte sem https -> SECOND_SOURCE_BAD_URL",
  lambda: refuses("SECOND_SOURCE_BAD_URL", lambda: run(S10, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras", url="http://ge.globo.com/x"))))
T("segunda fonte com placar ilegível -> SECOND_SOURCE_BAD_SCORE",
  lambda: refuses("SECOND_SOURCE_BAD_SCORE", lambda: run(S10, ev(1, 0), second("Grêmio", "1-0"))))
T("segunda fonte discorda do campeão -> SECOND_SOURCE_MISMATCH",
  lambda: refuses("SECOND_SOURCE_MISMATCH", lambda: run(S10, ev(1, 0), second("Palmeiras", "Grêmio 1-0 Palmeiras"))))
T("segunda fonte discorda do placar -> SECOND_SOURCE_MISMATCH",
  lambda: refuses("SECOND_SOURCE_MISMATCH", lambda: run(S10, ev(1, 0), second("Grêmio", "Grêmio 2-0 Palmeiras"))))
T("pênaltis sem confirmação da segunda fonte -> SECOND_SOURCE_MISSING",
  lambda: refuses("SECOND_SOURCE_MISSING", lambda: run(S11, ev(1, 1, "STATUS_FINAL_PEN", penA=4, penB=5), second("Palmeiras", "Grêmio 1-1 Palmeiras"))))
T("pênaltis divergentes -> SECOND_SOURCE_MISMATCH",
  lambda: refuses("SECOND_SOURCE_MISMATCH", lambda: run(S11, ev(1, 1, "STATUS_FINAL_PEN", penA=4, penB=5), second("Palmeiras", "Grêmio 1-1 Palmeiras", "3-5"))))
T("segunda fonte fala de pênaltis num jogo decidido no tempo normal -> SECOND_SOURCE_MISMATCH",
  lambda: refuses("SECOND_SOURCE_MISMATCH", lambda: run(S10, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras", "5-4"))))

# ── pontuação dupla + auditoria ───────────────────────────────────────────────────────────────
def t_disagree():
    orig = indep.score
    try:
        def torto(state, entry):
            r = orig(state, entry); r = dict(r); r["total"] += 1 if entry["id"] == "e01" else 0; return r
        indep.score = torto
        refuses("SCORING_DISAGREE", lambda: run(S10, ev(1, 0), SEC10))
    finally:
        indep.score = orig


def t_self_audit():
    orig = audit_scoring.run_static_audit
    try:
        audit_scoring.run_static_audit = lambda verbose=True: (False, [])
        refuses("SELF_AUDIT_FAILED", lambda: W.verify_and_compute(S10, ev(1, 0), SEC10, run_static=True))
    finally:
        audit_scoring.run_static_audit = orig


def t_two_impl_agree_everywhere():
    n = 0
    for gA, gB in itertools.product(range(4), range(4)):
        for q in (["A"] if gA > gB else ["B"] if gB > gA else ["A", "B"]):
            s = decided(gA, gB, q)
            W.double_score(s)  # levanta se divergir
            n += 1
    s = base_state(); s["phases"]["final"]["ties"] = {}
    W.double_score(s)          # antes da final materializada
    assert n == 20


T("as duas implementações divergem -> SCORING_DISAGREE", t_disagree)
T("auditoria estática falha -> SELF_AUDIT_FAILED", t_self_audit)
T("as duas implementações concordam em todos os placares 0..3 da final (e antes dela)", t_two_impl_agree_everywhere)

# ── dinheiro ──────────────────────────────────────────────────────────────────────────────────
P = [0.70, 0.20, 0.10]


def rows(*specs):
    return [{"id": f"r{i}", "entryName": f"R{i}", "position": 0, "total": t, "champion": c, "runnerUp": r, "exact": x}
            for i, (t, c, r, x) in enumerate(specs)]


def t_tie_first_exact_money():
    rs = rows((100, 0, 0, 1), (100, 0, 0, 1), (90, 0, 0, 0), (80, 0, 0, 0), (70, 0, 0, 0), (60, 0, 0, 0),
              (50, 0, 0, 0), (40, 0, 0, 0), (30, 0, 0, 0), (20, 0, 0, 0))
    m = W.compute_prizes(rs, {r["id"]: True for r in rs}, 5, P)  # pote 50
    am = {p["id"]: (p["place"], p["amount"], p["tied"]) for p in m["payouts"]}
    assert am == {"r0": (1, 22.5, True), "r1": (1, 22.5, True), "r2": (3, 5.0, False)}, am


def t_tie_second_three_way():
    rs = rows((100, 0, 0, 0), (90, 0, 0, 0), (90, 0, 0, 0), (90, 0, 0, 0), (10, 0, 0, 0))
    m = W.compute_prizes(rs, {r["id"]: True for r in rs}, 6, P)  # pote 30
    am = {p["id"]: (p["place"], p["amount"]) for p in m["payouts"]}
    assert am == {"r0": (1, 21.0), "r1": (2, 3.0), "r2": (2, 3.0), "r3": (2, 3.0)}, am


def t_tiebreak_cascade_not_tie():
    rs = rows((100, 1, 0, 0), (100, 0, 1, 5), (100, 0, 1, 4))
    m = W.compute_prizes(rs, {r["id"]: True for r in rs}, 10, P)
    assert [(p["id"], p["place"], p["tied"]) for p in m["payouts"]] == [("r0", 1, False), ("r1", 2, False), ("r2", 3, False)]


def t_unpaid_excluded():
    rs = rows((200, 1, 1, 9), (100, 0, 0, 0), (90, 0, 0, 0), (80, 0, 0, 0))
    m = W.compute_prizes(rs, {"r1": True, "r2": True, "r3": True}, 5, P)
    assert m["pot"] == 15 and [p["id"] for p in m["payouts"]] == ["r1", "r2", "r3"], m


def t_no_paid():
    refuses("NO_PAID_ENTRIES", lambda: W.compute_prizes(rows((1, 0, 0, 0)), {}, 5, P))


def t_config_money():
    fee, pr = W._config_money()
    assert fee == 5 and pr == [0.70, 0.20, 0.10], (fee, pr)


T("2 empatados em 1º dividem 1º+2º; o próximo é 3º", t_tie_first_exact_money)
T("3 empatados em 2º dividem 2º+3º", t_tie_second_three_way)
T("desempate campeão > vice > exatos separa posições (sem empate)", t_tiebreak_cascade_not_tie)
T("entrada NÃO paga não concorre e não entra no pote", t_unpaid_excluded)
T("sem entrada paga -> NO_PAID_ENTRIES", t_no_paid)
T("entryFee/prizes lidos do config.js (5 / 70-20-10)", t_config_money)

# ── HTML / assunto ────────────────────────────────────────────────────────────────────────────
def t_escape():
    s = decided(1, 0, "A")
    s["entries"][0]["entryName"] = '<script>alert(1)</script> & "x"'
    info = run(s, ev(1, 0), SEC10)
    html = W.build_html(info)
    assert "<script>" not in html and "&lt;script&gt;" in html


def t_subject():
    info = run(S10, ev(1, 0), SEC10)
    subj = W.subject_for(info)
    ok_, why = W._subject_policy.valida_assunto("FUTEBOL_RESULTADO_FINAL_CAMPEAO", subj)
    assert ok_, why
    assert "Campeão: Grêmio" in subj and "[PRÉVIA]" in W.subject_for(info, preview=True)


T("nome de entrada é escapado no HTML", t_escape)
T("assunto passa pela política (🏆 exclusivo de campeão)", t_subject)

# ── ledger + envio ────────────────────────────────────────────────────────────────────────────
class FakeLedger:
    def __init__(self, existing=None, unreadable=False):
        self._existing, self._unreadable = existing or {}, unreadable
        self.reserved, self.settled = [], []

    def existing(self):
        if self._unreadable:
            raise W.VerificationError("LEDGER_UNAVAILABLE", "fora")
        return self._existing

    def reserve(self, ref):
        self.reserved.append(ref)

    def settle(self, ref, ok_, provider_id=None, error=None):
        self.settled.append((ref, ok_))


def with_transport(fn):
    calls = []
    W._TRANSPORT = lambda url, body, headers: calls.append(json.loads(body)) or 200
    try:
        fn(calls)
    finally:
        W._TRANSPORT = None


def t_send_happy():
    s = decided(1, 0, "A")
    s["entries"][1]["participantEmail"] = s["entries"][0]["participantEmail"].upper()  # duplicado
    s["deletedIds"] = [s["entries"][2]["id"]]
    info = run(s, ev(1, 0), SEC10)
    led = FakeLedger()

    def body(calls):
        sent, errors = W.send_all(s, info, led, sleep=lambda x: None)
        n_expected = len(s["entries"]) - 2
        assert sent == n_expected and not errors and len(calls) == n_expected, (sent, len(calls))
        assert len(set(c["template_params"]["to_email"].lower() for c in calls)) == n_expected
        assert led.reserved == [r for r, _ in W.recipients(s)] and all(ok_ for _, ok_ in led.settled)
        assert s["entries"][2]["participantEmail"] not in [c["template_params"]["to_email"] for c in calls]
    with_transport(body)


def t_send_already():
    info = run(S10, ev(1, 0), SEC10)

    def body(calls):
        refuses("ALREADY_SENT_OR_ATTEMPTED",
                lambda: W.send_all(S10, info, FakeLedger(existing={W.ledger_key("e01"): "pending"}), sleep=lambda x: None))
        assert calls == []
    with_transport(body)


def t_send_ledger_down():
    info = run(S10, ev(1, 0), SEC10)

    def body(calls):
        refuses("LEDGER_UNAVAILABLE", lambda: W.send_all(S10, info, FakeLedger(unreadable=True), sleep=lambda x: None))
        assert calls == []
    with_transport(body)


def t_send_no_recipients():
    s = decided(1, 0, "A")
    for e in s["entries"]:
        e.pop("participantEmail")
    info = run(s, ev(1, 0), SEC10)
    refuses("NO_RECIPIENTS", lambda: W.send_all(s, info, FakeLedger(), sleep=lambda x: None))


def t_real_send_blocked_in_test():
    try:
        W.send_email("x@example.invalid", "s", "h")
    except RuntimeError as ex:
        assert "EMAIL_SEND_BLOCKED" in str(ex)
        return
    raise AssertionError("envio real não foi bloqueado")


def t_kill_switch():
    d = Path(tempfile.mkdtemp()) / "EMAIL_KILL_SWITCH"
    d.write_text("on", encoding="utf-8")
    orig = W.KILL_SWITCH
    W.KILL_SWITCH = d
    calls = []
    W._TRANSPORT = lambda *a: calls.append(a) or 200
    try:
        W.send_email("x@example.invalid", "s", "h")
    except RuntimeError as ex:
        assert "KILL_SWITCH" in str(ex) and calls == []
        return
    finally:
        W.KILL_SWITCH, W._TRANSPORT = orig, None
    raise AssertionError("disjuntor ativo e o e-mail saiu")


T("disjuntor EMAIL_KILL_SWITCH presente: send_email recusa antes do provedor", t_kill_switch)
T("envio: um e-mail por endereço, apagadas fora, ledger reservado e liquidado", t_send_happy)
T("ledger já tem registro -> ALREADY_SENT_OR_ATTEMPTED, zero envios", t_send_already)
T("ledger ilegível -> LEDGER_UNAVAILABLE, zero envios (falha fechado)", t_send_ledger_down)
T("estado sem e-mails (projeção pública) -> NO_RECIPIENTS", t_send_no_recipients)
T("sem transporte injetado o envio real é bloqueado em teste", t_real_send_blocked_in_test)

# ── modos (main) ──────────────────────────────────────────────────────────────────────────────
def files(state, raw):
    d = tempfile.mkdtemp()
    sp, ep, out = Path(d, "s.json"), Path(d, "e.json"), Path(d, "o.html")
    sp.write_text(json.dumps(state), encoding="utf-8")
    ep.write_text(json.dumps(raw), encoding="utf-8")
    return str(sp), str(ep), out


ARGS10 = ["--confirm-champion", "Grêmio", "--confirm-score", "Grêmio 1-0 Palmeiras", "--confirm-source-url", GE]


def t_main_dry_run():
    sp, ep, out = files(S10, espn_raw(1, 0))
    calls = []
    W._TRANSPORT = lambda *a: calls.append(a) or 200
    try:
        rc = W.main(["--dry-run", "--state-file", sp, "--espn-file", ep, "--out", str(out)] + ARGS10)
    finally:
        W._TRANSPORT = None
    assert rc == 0 and out.exists() and "Resultado Final do Bolão" in out.read_text(encoding="utf-8")
    assert calls == [], "dry-run chamou o provedor"


def t_main_dry_run_refuses():
    sp, ep, out = files(base_state(), espn_raw(1, 0))
    rc = W.main(["--dry-run", "--state-file", sp, "--espn-file", ep, "--out", str(out)] + ARGS10)
    assert rc == 2 and not out.exists()


def t_main_send_needs_server_state():
    sp, ep, _ = files(S10, espn_raw(1, 0))
    assert W.main(["--send", "--state-file", sp, "--espn-file", ep] + ARGS10) == 2
    assert W.main(["--preview-to-owner", "--state-file", sp] + ARGS10) == 2


def t_main_modes_exclusive():
    try:
        with redirect_stdout(io.StringIO()):
            import contextlib
            with contextlib.redirect_stderr(io.StringIO()):
                W.main(["--dry-run", "--send"])
    except SystemExit as ex:
        assert ex.code == 2
        return
    raise AssertionError("aceitou dois modos")


T("--dry-run com arquivos: grava o HTML, zero rede, zero envio", t_main_dry_run)
T("--dry-run recusa (exit 2) e não grava HTML quando a final não está decidida", t_main_dry_run_refuses)
T("--send/--preview-to-owner nunca aceitam estado de arquivo", t_main_send_needs_server_state)
T("modos são mutuamente exclusivos", t_main_modes_exclusive)

# ── FORMA DE PRODUÇÃO da final (2026-12-02) ────────────────────────────────────────────────────
# create-tie gravou a final com `first` (Grêmio em casa) + uma `second` FANTASMA (Palmeiras em casa)
# e kickoff nulo; save-leg só aceita first/second, então o placar do domingo fica em `first`. Antes
# deste patch o e-mail recusava com STATE_FINAL_NO_SCORE e o site não mostrava pódio.
def producao(gA=None, gB=None, q=None, kickoff=None):
    s = base_state()
    t = s["phases"]["final"]["ties"][FINAL_ID]
    first = dict(t["matches"]["single"], kickoff=kickoff)
    if gA is not None:
        first.update({"goalsHome": gA, "goalsAway": gB, "status": "FINAL"})
    t["matches"] = {"first": first,
                    "second": {"homeTeam": "Palmeiras", "awayTeam": "Grêmio", "kickoff": None,
                               "status": "SCHEDULED", "goalsHome": None, "goalsAway": None}}
    t["qualifiedTeamId"] = q
    return s


def t_prod_regulation_same_as_single():
    a = run(producao(2, 1, "A"), ev(2, 1), second("Grêmio", "Grêmio 2-1 Palmeiras"))
    b = run(decided(2, 1, "A"), ev(2, 1), second("Grêmio", "Grêmio 2-1 Palmeiras"))
    assert a["final"]["goals"] == {"Grêmio": 2, "Palmeiras": 1} and a["final"]["champion"] == "Grêmio"
    assert [(r["id"], r["total"], r["position"]) for r in a["rows"]] == \
        [(r["id"], r["total"], r["position"]) for r in b["rows"]], "forma de produção pontua diferente"
    assert a["money"] == b["money"]


def t_prod_penalties():
    info = run(producao(0, 0, "A"), ev(0, 0, "STATUS_FINAL_PEN", penA=4, penB=3),
               second("Grêmio", "Grêmio 0-0 Palmeiras", "4-3"))
    assert info["final"]["champion"] == "Grêmio" and info["espn"]["penalties"] == {"Grêmio": 4, "Palmeiras": 3}


def t_prod_no_score_yet():
    refuses("STATE_FINAL_NO_SCORE", lambda: run(producao(), ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras")))


def t_prod_phantom_second_never_read():
    s = producao(1, 0, "A")
    s["phases"]["final"]["ties"][FINAL_ID]["matches"]["second"].update({"goalsHome": 5, "goalsAway": 0, "status": "FINAL"})
    info = run(s, ev(1, 0), second("Grêmio", "Grêmio 1-0 Palmeiras"))
    assert info["final"]["goals"] == {"Grêmio": 1, "Palmeiras": 0}, info["final"]["goals"]


T("forma de produção (first + second fantasma): pontua e rateia IGUAL à forma single", t_prod_regulation_same_as_single)
T("forma de produção nos pênaltis: Grêmio campeão por qualifiedTeamId + ESPN FINAL_PEN", t_prod_penalties)
T("forma de produção sem placar ainda (estado de hoje) -> STATE_FINAL_NO_SCORE", t_prod_no_score_yet)
T("a perna fantasma `second` nunca é lida como o jogo da final", t_prod_phantom_second_never_read)


# ── medalha da tabela segue o PRÊMIO, como o pódio ───────────────────────────────────────────
def t_medal_follows_prize():
    s = decided(2, 1, "A")
    info0 = run(s, ev(2, 1), second("Grêmio", "Grêmio 2-1 Palmeiras"))
    leader = info0["rows"][0]["id"]
    s["paid"][leader] = False                      # o 1º do ranking NÃO pagou
    info = run(s, ev(2, 1), second("Grêmio", "Grêmio 2-1 Palmeiras"))
    html = W.build_html(info)
    import re as _re
    linhas = _re.findall(r'<tr style="background:([^"]+)"><td[^>]*>([^<]+)</td>\s*<td[^>]*>([^<]+)</td>', html)
    nome_lider = next(r["entryName"] for r in info["rows"] if r["id"] == leader)
    lider = next(l for l in linhas if W._html.unescape(l[2]) == nome_lider)
    assert lider[1] == "1." and lider[0] == "white", f"não pago com medalha/destaque: {lider}"
    pagos = {p["entryName"]: p["place"] for p in info["money"]["payouts"]}
    for bg, medal, nome in linhas:
        nome = W._html.unescape(nome)
        if nome in pagos:
            assert medal == W.MEDAL[pagos[nome]] and bg != "white", f"{nome}: medalha {medal} != prêmio {pagos[nome]}"
    medalhas = [m for _, m, _ in linhas if m in W.MEDAL.values()]
    assert sorted(medalhas) == sorted(W.MEDAL[p["place"]] for p in info["money"]["payouts"]), medalhas


T("tabela: medalha/destaque só para quem leva prêmio (não pago no top 3 fica sem medalha)", t_medal_follows_prize)

print(f"\n{ok} passed, {fail} failed")
sys.exit(1 if fail else 0)
