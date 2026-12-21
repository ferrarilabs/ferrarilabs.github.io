#!/usr/bin/env python3
"""
test_import_official.py — gate do importador da tabela oficial do BR2027 (scripts/import_official.py).

Prova, com amostras realistas (formato real da ESPN e contrato br2027.fixtures.v1) e com fontes
malformadas, que o importador:
  - aceita a tabela válida e grava o snapshot no formato que o app lê;
  - em DRY-RUN (padrão) não escreve NENHUM byte (lição R11);
  - é idempotente (2º --apply = "sem mudança", arquivos idênticos);
  - só ANTECIPA o prazo `cutoffIso`, nunca adia (lição R3);
  - recusa clube inexistente, duplicata, clube duas vezes na rodada, rodada incompleta, ida e volta
    (`two_leg`, lição R1), data fora da temporada, horário sem fuso, jogo ESPN já iniciado,
    sobrescrever snapshot com resultado e fonte em formato desconhecido (código 3).

Cada cenário roda numa CÓPIA temporária do app (js/data.js, js/config.js, data/) — o app real do
repositório nunca é tocado (lição R8: o teste declara seus próprios dados).

Uso: python3 bolao/br2027/tests/test_import_official.py
"""
import atexit
import copy
import hashlib
import io
import json
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
FIX = HERE / "fixtures" / "intake"
sys.path.insert(0, str(APP / "scripts"))
import import_official as imp  # noqa: E402

OK = 0


def caso(nome):
    def deco(fn):
        global OK
        fn()
        OK += 1
        print(f"  ok  {nome}")
        return fn
    return deco


_TMP = []
atexit.register(lambda: [shutil.rmtree(d, ignore_errors=True) for d in _TMP])


def app_copy() -> Path:
    d = Path(tempfile.mkdtemp(prefix="br2027-intake-"))
    _TMP.append(d)
    for sub in ("js", "data"):
        (d / sub).mkdir()
    for f in ("js/data.js", "js/config.js"):
        shutil.copy(APP / f, d / f)
    # Snapshot de partida do cenário: o esboço vazio (sem calendário), fixo no teste — o app real
    # já recebeu a tabela básica (2026-12-21) e os cenários não podem depender disso (lição R8).
    shutil.copy(FIX / "empty_snapshot.json", d / "data/espn-normalized.json")
    return d


def tree_hash(d: Path) -> str:
    h = hashlib.sha256()
    for p in sorted(d.rglob("*")):
        if p.is_file():
            h.update(str(p.relative_to(d)).encode())
            h.update(p.read_bytes())
    return h.hexdigest()


def run(root: Path, *args) -> tuple[int, str]:
    buf = io.StringIO()
    rc = imp.run(["fixtures", *args, "--app-root", str(root)], out=buf)
    return rc, buf.getvalue()


def write_doc(root: Path, doc) -> str:
    p = root / "src.json"
    p.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    return str(p)


def tree_hash_file(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


REAL_SNAPSHOT_HASH = tree_hash_file(APP / "data/espn-normalized.json")
VALID = json.loads((FIX / "official_r1_r2.json").read_text(encoding="utf-8"))
ESPN = str(FIX / "espn_scoreboard_20270127.json")

print("BR2027 — importador da tabela oficial")


@caso("dry-run padrão: mostra o diff e não grava nenhum byte (R11)")
def _():
    root = app_copy()
    before = tree_hash(root)
    rc, out = run(root, "--source", "official", write_doc(root, VALID))
    (root / "src.json").unlink()
    assert rc == 0, out
    assert "DRY-RUN: nada gravado" in out and "+ cbf-2027-001" in out, out
    assert tree_hash(root) == before, "dry-run alterou arquivos"


@caso("--apply grava snapshot no formato do app; 2º --apply é idempotente (mesmos bytes)")
def _():
    root = app_copy()
    src = write_doc(root, VALID)
    rc, out = run(root, "--source", "official", src, "--apply")
    assert rc == 0, out
    snap = json.loads((root / "data/espn-normalized.json").read_text(encoding="utf-8"))
    assert snap["competitionId"] == "bra.1" and snap["stale"] is False and snap["provider"] == "cbf"
    assert len(snap["matches"]) == 20
    m = next(x for x in snap["matches"] if x["id"] == "cbf-2027-001")
    assert m["state"] == "pre" and m["date"] == "2027-01-27T22:00Z" and m["homeTeam"] == "Athletico Paranaense"
    tbd = next(x for x in snap["matches"] if x["id"] == "cbf-2027-020")
    assert tbd["timeTbd"] is True and tbd["date"] == "2027-02-01"
    h1 = tree_hash(root)
    rc, out = run(root, "--source", "official", src, "--apply")
    assert rc == 0 and "sem mudança" in out, out
    assert tree_hash(root) == h1, "2º apply mudou bytes"


@caso("prazo só ANTECIPA: kickoff 11:00 -> cutoffIso 10:00 de Brasília (antes do fallback 12:00)")
def _():
    root = app_copy()
    doc = copy.deepcopy(VALID)
    doc["matches"][0]["kickoff"] = "2027-01-27T11:00:00-03:00"  # antes do fallback (12:00)
    rc, out = run(root, "--source", "official", write_doc(root, doc), "--apply")
    assert rc == 0 and "ANTECIPADO" in out, out
    cfg = (root / "js/config.js").read_text(encoding="utf-8")
    assert 'cutoffIso: "2027-01-27T10:00:00-03:00"' in cfg, cfg[cfg.find("cutoffIso"):][:80]


@caso("prazo NUNCA adia: kickoff depois do prazo atual mantém cutoffIso (R3)")
def _():
    root = app_copy()
    cfg_before = (root / "js/config.js").read_text(encoding="utf-8")
    rc, out = run(root, "--source", "official", write_doc(root, VALID), "--apply")
    assert rc == 0 and "prazo: mantido" in out, out
    assert (root / "js/config.js").read_text(encoding="utf-8") == cfg_before


@caso("ESPN (formato real do scoreboard) com alias; nome sem alias é recusado")
def _():
    root = app_copy()
    rc, out = run(root, "--source", "espn-file", ESPN)
    assert rc == 2 and "Vila Nova FC" in out and "--alias" in out, out
    rc, out = run(root, "--source", "espn-file", ESPN, "--alias", "Vila Nova FC=Vila Nova", "--apply")
    assert rc == 0, out
    snap = json.loads((root / "data/espn-normalized.json").read_text(encoding="utf-8"))
    ids = {m["id"] for m in snap["matches"]}
    assert "401900001" in ids and snap["provider"] == "espn"
    assert any(m["homeTeam"] == "Athletico Paranaense" for m in snap["matches"])  # alias padrão do BR2026


@caso("CBF (página salva, formato real `id_jogo` nos blocos __next_f): nomes da CBF mapeados, horário vazio = a definir")
def _():
    root = app_copy()
    rc, out = run(root, "--source", "cbf-html", str(FIX / "cbf_page_r1.html"), "--apply")
    assert rc == 0, out
    snap = json.loads((root / "data/espn-normalized.json").read_text(encoding="utf-8"))
    assert len(snap["matches"]) == 10 and snap["provider"] == "cbf"
    m = next(x for x in snap["matches"] if x["id"] == "cbf-2027-002")
    assert m["awayTeam"] == "Atlético-MG" and m["date"] == "2027-01-27T22:00Z" and m["venue"] == "OBA" and m["city"] == "Goiânia", m
    assert next(x for x in snap["matches"] if x["id"] == "cbf-2027-010")["timeTbd"] is True
    rc, out = run(root, "--source", "cbf-html", str(FIX / "cbf_page_r1.html"), "--apply")
    assert rc == 0 and "sem mudança" in out, out


@caso("CBF publicada sem lista de jogos -> código 3 (publicado mas formato mudou), nada gravado")
def _():
    root = app_copy()
    before = tree_hash(root)
    rc, out = run(root, "--source", "cbf-html", str(FIX / "cbf_page_no_games.html"), "--apply")
    assert rc == 3 and "sem lista de jogos" in out, out
    rc, out = run(root, "--source", "cbf-html", str(FIX / "official_r1_r2.json"))
    assert rc == 3 and "__next_f" in out, out
    assert tree_hash(root) == before


def recusa(nome, mutate, esperado, code=2):
    @caso(f"recusa: {nome}")
    def _():
        root = app_copy()
        before = tree_hash(root)
        doc = copy.deepcopy(VALID)
        mutate(doc)
        rc, out = run(root, "--source", "official", write_doc(root, doc), "--apply")
        (root / "src.json").unlink()
        assert rc == code, f"rc={rc}\n{out}"
        assert esperado in out, out
        assert tree_hash(root) == before, "fonte inválida gravou algo"


recusa("clube que não existe em data.js", lambda d: d["matches"][0].update(home="Botafogo"), "não existe em js/data.js")
recusa("mesmo mandante×visitante duas vezes",
       lambda d: d["matches"][10].update(home=d["matches"][0]["home"], away=d["matches"][0]["away"]), "duplicata")
recusa("número de jogo repetido", lambda d: d["matches"][1].update(matchNumber=1), "número do jogo")
recusa("clube jogando duas vezes na rodada", lambda d: d["matches"][1].update(away=d["matches"][0]["home"]),
       "jogando duas vezes")
recusa("rodada pela metade", lambda d: d["matches"].pop(), "rodada publicada pela metade")
recusa("ida e volta (two_leg) — R1", lambda d: d["matches"][0].update(shape="two_leg", legs=2), "jogo único")
recusa("data fora da temporada", lambda d: d["matches"][0].update(kickoff="2027-12-05T16:00:00-03:00"), "fora da temporada")
recusa("horário sem fuso", lambda d: d["matches"][0].update(kickoff="2027-01-27T19:00:00"), "SEM FUSO")
recusa("contrato/temporada errados", lambda d: d.update(season=2026), "`season` deve ser 2027")
recusa("sem proveniência", lambda d: d.pop("source"), "proveniência")
recusa("formato mudou (sem `matches`)", lambda d: d.pop("matches"), "formato mudou", code=3)


@caso("formato desconhecido de arquivo real salvo -> código 3, nada gravado")
def _():
    root = app_copy()
    before = tree_hash(root)
    rc, out = run(root, "--source", "official", str(FIX / "official_format_changed.json"), "--apply")
    assert rc == 3 and "FORMATO NÃO RECONHECIDO" in out, out
    assert tree_hash(root) == before


@caso("JSON corrompido -> código 3")
def _():
    root = app_copy()
    p = root / "bad.json"
    p.write_text('{"contract": "br2027.fixtures.v1", "matches": [', encoding="utf-8")
    rc, out = run(root, "--source", "official", str(p))
    assert rc == 3, out


@caso("jogo ESPN já iniciado é recusado (importador só recebe calendário)")
def _():
    root = app_copy()
    data = json.loads(Path(ESPN).read_text(encoding="utf-8"))
    data["events"][0]["competitions"][0]["status"]["type"]["state"] = "in"
    p = root / "live.json"
    p.write_text(json.dumps(data), encoding="utf-8")
    rc, out = run(root, "--source", "espn-file", str(p), "--alias", "Vila Nova FC=Vila Nova")
    assert rc == 2 and "estado 'in'" in out, out


@caso("snapshot com jogo encerrado não é sobrescrito (código 4)")
def _():
    root = app_copy()
    snap = json.loads((root / "data/espn-normalized.json").read_text(encoding="utf-8"))
    snap["matches"] = [{"id": "x", "state": "post", "homeTeam": "Flamengo", "awayTeam": "Santos"}]
    (root / "data/espn-normalized.json").write_text(json.dumps(snap), encoding="utf-8")
    before = tree_hash(root)
    rc, out = run(root, "--source", "official", write_doc(root, VALID), "--apply")
    (root / "src.json").unlink()
    assert rc == 4 and "RECUSADO" in out, out
    assert tree_hash(root) == before


@caso("temporada completa sintética (38 rodadas × 10, cada par uma vez) passa")
def _():
    root = app_copy()
    teams = imp.load_teams(root)
    arr, ms, n = teams[:], [], 0
    rounds = []
    for r in range(19):
        rounds.append([(arr[i], arr[19 - i]) if (r + i) % 2 == 0 else (arr[19 - i], arr[i]) for i in range(10)])
        arr = [arr[0], arr[-1]] + arr[1:-1]
    rounds += [[(b, a) for a, b in rnd] for rnd in rounds]
    import datetime as dt
    d0 = dt.date(2027, 1, 27)
    for r, rnd in enumerate(rounds, 1):
        day = d0 + dt.timedelta(days=(r - 1) * 8)
        for h, a in rnd:
            n += 1
            ms.append({"round": r, "matchNumber": n, "kickoff": f"{day.isoformat()}T20:00:00-03:00", "home": h, "away": a,
                       "venue": "Estádio", "city": "Cidade"})
    doc = {**VALID, "matches": ms}
    rc, out = run(root, "--source", "official", write_doc(root, doc))
    assert rc == 0 and "tabela parcial" not in out, out


@caso("tabela BÁSICA: `dateWindow` vai para o snapshot só em jogo sem horário")
def _():
    root = app_copy()
    doc = copy.deepcopy(VALID)
    tbd = next(m for m in doc["matches"] if m["kickoff"] is None)
    tbd["dateWindow"] = f"{tbd['date'][8:10]}/{tbd['date'][5:7]} ou 02/02"
    rc, out = run(root, "--source", "official", write_doc(root, doc), "--apply")
    assert rc == 0, out
    snap = json.loads((root / "data/espn-normalized.json").read_text(encoding="utf-8"))
    m = next(x for x in snap["matches"] if x["id"] == f"cbf-2027-{tbd['matchNumber']:03d}")
    assert m["timeTbd"] is True and m["dateWindow"] == tbd["dateWindow"], m
    assert all("dateWindow" not in x for x in snap["matches"] if not x["timeTbd"])


recusa("`dateWindow` com horário definido", lambda d: d["matches"][0].update(dateWindow="27/01 ou 28/01"),
       "só existe com horário a definir")
recusa("`dateWindow` fora do formato", lambda d: next(m for m in d["matches"] if m["kickoff"] is None).update(
       dateWindow="fim de semana"), "fora do formato")
recusa("`dateWindow` que não começa em `date`", lambda d: next(m for m in d["matches"] if m["kickoff"] is None).update(
       dateWindow="25/12 ou 26/12"), "não começa em `date`")


@caso("o app real do repositório não foi tocado por nenhum cenário")
def _():
    assert tree_hash_file(APP / "data/espn-normalized.json") == REAL_SNAPSHOT_HASH, "um cenário gravou no app real"


print(f"\n{OK} casos OK")
