"""
winners_presend_checks.py — pré-envio OBRIGATÓRIO do e-mail de vencedores do copafem2027.

Roda, nesta ordem, o autoaudit de pontuação (scripts/audit_scoring.py) e o auditor público da
trilha de palpites (bolao/shared/scripts/pick_history_audit.py: nenhum palpite mudou depois do
prazo da sua fase). Qualquer falha RECUSA o envio. O send_winners_email.py deste app, quando
existir, chama `run()` antes de enviar; o workflow roda este arquivo como passo próprio.
Detalhes: bolao/shared/scripts/winners_presend_2027.py.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared" / "scripts"))
from winners_presend_2027 import PresendRefused, main, run_presend  # noqa: E402,F401

APP = "copafem2027"


def run(**kw):
    return run_presend(APP, **kw)


if __name__ == "__main__":
    sys.exit(main(APP))
