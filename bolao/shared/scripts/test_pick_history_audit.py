"""
Prova offline (sem rede) do auditor da trilha de palpites 2027 (pick_history_audit.py).

Os fixtures foram gravados pela execução REAL de public.pool_pick_audit num PostgreSQL (PGlite,
scripts/db/test_pick_audit_trail_pglite.mjs com WRITE_FIXTURES=1): os hashes vêm do banco, então
este teste prova que a codificação do Python é a MESMA do SQL. O fixture do br2027 contém de
propósito dois overrides (1 e 5) e uma linha inserida direto pelo dono ('forjado'), sem palpite
publicado correspondente.

Uso: python3 bolao/shared/scripts/test_pick_history_audit.py
"""
import copy
import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import pick_history_audit as A  # noqa: E402

FX = HERE / "fixtures"
BR = json.loads((FX / "pick_history_br2027.json").read_text(encoding="utf-8"))
BR_STATE = json.loads((FX / "pick_history_br2027_state.json").read_text(encoding="utf-8"))
CDB = json.loads((FX / "pick_history_cdb2027.json").read_text(encoding="utf-8"))
ACK = [o["overrideId"] for o in BR["overrides"]]

passed = failed = 0


def test(name):
    def deco(fn):
        global passed, failed
        try:
            fn()
            print(f"  ✓ {name}")
            passed += 1
        except AssertionError as ex:
            print(f"  ✗ {name}\n      {ex}")
            failed += 1
        return fn
    return deco


def findings(doc, pool, **kw):
    return A.audit(doc, pool, **kw)[0]


def without_forged(doc):
    """Sem a linha forjada (que é a última da cadeia 'entry') — cadeia continua íntegra."""
    d = copy.deepcopy(doc)
    d["history"] = [h for h in d["history"] if h["pickKey"] != "forjado"]
    return d


@test("hash do Python == hash do PostgreSQL em toda linha real (br2027 e cdb2027)")
def _():
    for doc in (BR, CDB):
        for r in doc["history"]:
            assert A.row_hash(doc["pool"], r) == r["rowHash"], f"{doc['pool']} {r['phase']}#{r['seq']}"


@test("cdb2027 sem override: aprovado")
def _():
    assert findings(CDB, "cdb2027") == []


@test("br2027: override NÃO reconhecido reprova, citando id e motivo")
def _():
    f = findings(BR, "br2027")
    assert any("override 1" in x and "não reconhecido" in x for x in f), f
    assert any("override 5" in x for x in f), f


@test("br2027: reconhecendo os overrides, cadeia e prazos aprovam")
def _():
    assert findings(BR, "br2027", acknowledged_overrides=ACK) == []


@test("estado == trilha: a linha forjada pelo dono (sem palpite publicado) reprova")
def _():
    f = findings(BR, "br2027", acknowledged_overrides=ACK, state=BR_STATE)
    assert len(f) == 1 and "forjado" in f[0], f


@test("estado == trilha: sem a linha forjada, o estado publicado bate com a trilha")
def _():
    assert findings(without_forged(BR), "br2027", acknowledged_overrides=ACK, state=BR_STATE) == []


@test("estado divergente da trilha reprova (palpite publicado ≠ último valor registrado)")
def _():
    st = copy.deepcopy(BR_STATE)
    st["entries"][0]["picks"]["g4"][0] = "Remo"
    f = findings(without_forged(BR), "br2027", acknowledged_overrides=ACK, state=st)
    assert any("g4:1" in x and "Remo" in x for x in f), f


@test("valor reescrito numa linha reprova (rowHash)")
def _():
    d = copy.deepcopy(CDB)
    r = next(h for h in d["history"] if h["op"] == "INSERT")
    r["newValue"] = '{"qualified": "B"}'
    assert any("rowHash" in x for x in findings(d, "cdb2027"))


@test("horário reescrito para antes do prazo reprova (rowHash)")
def _():
    d = copy.deepcopy(BR)
    late = next(h for h in d["history"] if h.get("overrideId") == 1)
    late["recordedAt"] = "2026-01-01T00:00:00.000000Z"
    late["afterCutoff"] = False
    late["overrideId"] = None
    assert any("rowHash" in x for x in findings(d, "br2027", acknowledged_overrides=ACK))


@test("linha do meio removida reprova (buraco + prevHash)")
def _():
    d = copy.deepcopy(BR)
    d["history"] = [h for h in d["history"] if not (h["phase"] == "entry" and h["seq"] == 4)]
    f = findings(d, "br2027", acknowledged_overrides=ACK)
    assert any("buraco" in x for x in f) and any("prevHash" in x for x in f), f


@test("cadeia inteira recalculada (fraude do dono) é pega pela âncora de uma execução anterior")
def _():
    good = without_forged(BR)
    _, summary = A.audit(good, "br2027", acknowledged_overrides=ACK)
    anchor = summary["heads"]
    d = copy.deepcopy(good)
    prev = A.GENESIS
    for r in sorted(d["history"], key=lambda r: r["seq"]):
        if r["pickKey"] == "g4:1" and r["op"] == "INSERT":
            r["newValue"] = "Remo"
        r["prevHash"] = prev
        r["rowHash"] = A.row_hash("br2027", r)
        prev = r["rowHash"]
    assert findings(d, "br2027", acknowledged_overrides=ACK) == [], "a cadeia recalculada é íntegra sozinha"
    f = findings(d, "br2027", acknowledged_overrides=ACK, anchor=anchor)
    assert any("âncora" in x and "reescrita" in x for x in f), f


@test("mudança de palpite depois do prazo SEM override reprova mesmo com hash válido")
def _():
    d = copy.deepcopy(CDB)
    r = dict(next(h for h in d["history"] if h["op"] == "INSERT"))
    last = max(d["history"], key=lambda h: h["seq"])
    r.update(seq=last["seq"] + 1, op="UPDATE", oldValue=r["newValue"], newValue='{"qualified": "B"}',
             recordedAt="2099-01-01T00:00:00.000000Z", prevHash=last["rowHash"])
    r["rowHash"] = A.row_hash("cdb2027", r)
    d["history"].append(r)
    f = findings(d, "cdb2027")
    assert any("depois do prazo" in x and "SEM override" in x for x in f), f


@test("servidor expondo fase ainda aberta reprova; 'closed' incoerente com o relógio reprova")
def _():
    d = copy.deepcopy(CDB)
    for p in d["phases"]:
        if p["phase"] == "oitavas":
            p["closed"] = False
    f = findings(d, "cdb2027")
    assert any("NÃO fechada" in x for x in f) and any("incoerente" in x for x in f), f


@test("--require-all-closed: fase com prazo no futuro bloqueia o envio")
def _():
    d = copy.deepcopy(CDB)
    d["phases"].append({"phase": "final", "cutoffAt": "2099-01-01T00:00:00.000000Z", "closed": False})
    assert any("ainda não passou" in x for x in findings(d, "cdb2027", require_all_closed=True))
    assert findings(d, "cdb2027") == []


@test("falha fechado: documento nulo, pool errado, pool fora da lista, RPC ilegível")
def _():
    assert findings(None, "cdb2027")
    assert any("esperado" in x for x in findings(CDB, "lib2027"))
    for call in (lambda: A.audit_pool("cdb2026", doc=CDB),
                 lambda: A.audit_pool("cdb2027", fetch=lambda p: (_ for _ in ()).throw(OSError("rede")))):
        try:
            call()
            raise AssertionError("deveria ter recusado")
        except A.PickHistoryAuditError:
            pass


@test("CLI: código 1 sem reconhecer override, 0 reconhecendo; âncora gravada")
def _():
    with tempfile.TemporaryDirectory() as t:
        p = Path(t) / "doc.json"
        p.write_text(json.dumps(without_forged(BR)), encoding="utf-8")
        assert A.main(["--pool", "br2027", "--file", str(p)]) == 1
        args = ["--pool", "br2027", "--file", str(p), "--anchor", str(Path(t) / "a.json")]
        for o in ACK:
            args += ["--acknowledge-override", str(o)]
        assert A.main(args) == 0
        assert json.loads((Path(t) / "a.json").read_text())["entry"]["seq"] > 0


import winners_precheck_2027 as P  # noqa: E402


@test("pré-envio: autoaudit reprovado recusa ANTES de olhar a trilha (SELF_AUDIT_FAILED)")
def _():
    olhou = []
    try:
        P.run_presend("cdb2027", doc=CDB, self_audit=lambda a: (False, "x"),
                      fetch=lambda p: olhou.append(p))
        raise AssertionError("deveria recusar")
    except P.PresendRefused as ex:
        assert ex.code == "SELF_AUDIT_FAILED" and not olhou, ex


@test("pré-envio: trilha reprovada recusa (PICK_HISTORY_FAILED); fase aberta também; aprovada passa")
def _():
    ok = lambda a: (True, "")  # noqa: E731
    bad = copy.deepcopy(CDB)
    bad["history"][-1]["newValue"] = "x"
    aberta = copy.deepcopy(CDB)
    aberta["phases"].append({"phase": "final", "cutoffAt": "2099-01-01T00:00:00.000000Z", "closed": False})
    for d in (bad, aberta):
        try:
            P.run_presend("cdb2027", doc=d, self_audit=ok)
            raise AssertionError("deveria recusar")
        except P.PresendRefused as ex:
            assert ex.code == "PICK_HISTORY_FAILED", ex
    assert P.run_presend("cdb2027", doc=CDB, self_audit=ok)["pickHistory"]["rows"] == len(CDB["history"])
    try:
        P.run_presend("br2027", doc=without_forged(BR), self_audit=ok)
        raise AssertionError("override não reconhecido deveria recusar")
    except P.PresendRefused as ex:
        assert ex.code == "PICK_HISTORY_FAILED" and "override" in ex.detail
    P.run_presend("br2027", doc=without_forged(BR), state=BR_STATE, acknowledged_overrides=ACK, self_audit=ok)


print(f"\n  {passed} passed, {failed} failed\n")
sys.exit(1 if failed else 0)
