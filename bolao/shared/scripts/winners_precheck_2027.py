"""
winners_precheck_2027.py — checagens OBRIGATÓRIAS antes de qualquer e-mail de vencedores dos
bolões 2027 (br2027, cdb2027, lib2027, copafem2027). Cada app expõe isto em
`bolao/<app>/scripts/winners_precheck.py`; o `send_winners_email.py` de cada app (quando
existir) chama `run()` ANTES de renderizar ou enviar qualquer coisa, e o workflow roda o CLI como
passo próprio. o gate `pick-audit-trail` (scripts/db/test_pick_audit_trail.mjs, T6) reprova um remetente ou
workflow de vencedores 2027 que não passe por aqui.

Ordem (a primeira falha recusa o envio, com código):
  1. SELF_AUDIT_FAILED     — o autoaudit de pontuação do app (`scripts/audit_scoring.py`, o mesmo
                             que o e-mail de vencedores do cdb2026 roda) não passou;
  2. PICK_HISTORY_FAILED   — a trilha PÚBLICA de palpites (`pick_history_audit.audit_pool`) não
                             prova que nenhum palpite mudou depois do prazo da sua fase, ou alguma
                             fase com prazo ainda está aberta, ou há override não reconhecido pelo
                             organizador (`--acknowledge-override ID`).

Uso: python3 bolao/<app>/scripts/winners_precheck.py [--file doc.json] [--state-file s.json]
         [--acknowledge-override ID ...] [--anchor ancora.json]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import pick_history_audit as pha  # noqa: E402

BOLAO = HERE.parents[1]


class PresendRefused(Exception):
    def __init__(self, code, detail):
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


def run_self_audit(app):
    """O autoaudit estático de pontuação do app, como processo isolado (código de saída)."""
    script = BOLAO / app / "scripts" / "audit_scoring.py"
    r = subprocess.run([sys.executable, "-I", str(script)], cwd=str(script.parent),
                       capture_output=True, text=True, timeout=600)
    return r.returncode == 0, (r.stdout + r.stderr)[-2000:]


def run_presend(app, doc=None, state=None, acknowledged_overrides=(), anchor=None,
                self_audit=run_self_audit, fetch=pha.fetch_live):
    if app not in pha.POOLS_2027:
        raise PresendRefused("APP_UNKNOWN", app)
    ok, out = self_audit(app)
    if not ok:
        raise PresendRefused("SELF_AUDIT_FAILED", f"bolao/{app}/scripts/audit_scoring.py falhou:\n{out}")
    try:
        summary = pha.audit_pool(app, doc=doc, acknowledged_overrides=acknowledged_overrides, anchor=anchor,
                                 state=state, require_all_closed=True, fetch=fetch)
    except pha.PickHistoryAuditError as ex:
        raise PresendRefused("PICK_HISTORY_FAILED", "\n".join(ex.findings))
    return {"selfAudit": "ok", "pickHistory": summary}


def main(app, argv=None):
    ap = argparse.ArgumentParser(description=f"Pré-envio do e-mail de vencedores do {app}")
    ap.add_argument("--file", help="documento de pool_pick_audit salvo (senão, lê ao vivo)")
    ap.add_argument("--state-file")
    ap.add_argument("--acknowledge-override", action="append", default=[], type=int, metavar="ID")
    ap.add_argument("--anchor")
    a = ap.parse_args(argv)
    doc = json.loads(Path(a.file).read_text(encoding="utf-8")) if a.file else None
    state = json.loads(Path(a.state_file).read_text(encoding="utf-8")) if a.state_file else None
    anchor = None
    if a.anchor and Path(a.anchor).exists():
        anchor = json.loads(Path(a.anchor).read_text(encoding="utf-8"))
    try:
        res = run_presend(app, doc, state, a.acknowledge_override, anchor)
    except PresendRefused as ex:
        print(f"🛑 PRÉ-ENVIO RECUSADO ({app}) — {ex.code}\n{ex.detail}")
        return 1
    if a.anchor:
        Path(a.anchor).write_text(json.dumps(res["pickHistory"]["heads"], indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"✓ pré-envio {app}: autoaudit de pontuação ok; trilha de palpites ok "
          f"({res['pickHistory']['rows']} linhas, overrides reconhecidos {res['pickHistory']['overrides'] or 'nenhum'})")
    return 0
