#!/usr/bin/env python3
"""Testes do acionador do e-mail de resultado (should_kick_result_emails.py)."""
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from should_kick_result_emails import pending_legs  # noqa: E402

NOW = datetime(2026, 11, 1, 23, 40, tzinfo=timezone.utc)


def estado(**legs):
    return {"phases": {"semifinal": {"ties": {"t": {"matches": legs}}}}}


def perna(kickoff, gh=None, ga=None):
    return {"kickoff": kickoff, "goalsHome": gh, "goalsAway": ga}


falhas = 0


def caso(nome, cond):
    global falhas
    print(("ok   " if cond else "FAIL ") + nome)
    falhas += 0 if cond else 1


# O caso real de 2026-11-01: Grêmio x Atlético-MG, kickoff 21:30Z, terminou 23:32Z sem execução.
caso("jogo recém-terminado sem placar aciona",
     len(pending_legs(estado(first=perna("2026-11-01T21:30:00+00:00")), NOW)) == 1)
caso("perna com placar gravado não aciona",
     pending_legs(estado(first=perna("2026-11-01T21:30:00+00:00", 2, 0)), NOW) == [])
caso("jogo ao vivo aciona",
     len(pending_legs(estado(first=perna("2026-11-01T23:00:00Z")), NOW)) == 1)
caso("kickoff daqui a 3 min aciona (a execução espera o jogo)",
     len(pending_legs(estado(first=perna("2026-11-01T23:43:00Z")), NOW)) == 1)
caso("kickoff daqui a 1h não aciona",
     pending_legs(estado(first=perna("2026-11-02T00:40:00Z")), NOW) == [])
caso("kickoff há mais de 4h não aciona",
     pending_legs(estado(first=perna("2026-11-01T19:30:00Z")), NOW) == [])
caso("volta de semana que vem não aciona",
     pending_legs(estado(second=perna("2026-11-07T21:00:00+00:00")), NOW) == [])
caso("perna sem kickoff não aciona",
     pending_legs(estado(first={"goalsHome": None}), NOW) == [])
caso("kickoff ilegível não quebra",
     pending_legs(estado(first=perna("TBD")), NOW) == [])
caso("estado vazio não quebra", pending_legs({}, NOW) == [])
caso("placar 0x0 conta como gravado",
     pending_legs(estado(first=perna("2026-11-01T21:30:00Z", 0, 0)), NOW) == [])


# FINAL EM PRODUÇÃO (2026-12-02): `first` (Grêmio em casa) + `second` FANTASMA, ambas sem kickoff
# até o operador gravar o horário oficial. O jogo único sai como "single" e a fantasma nunca aciona.
FNOW = datetime(2026, 12, 6, 20, 30, tzinfo=timezone.utc)


def final_prod(kickoff_first, gh=None, ga=None, kickoff_second=None):
    return {"phases": {"final": {"ties": {"espn-gremio_palmeiras": {"matches": {
        "first": {"kickoff": kickoff_first, "goalsHome": gh, "goalsAway": ga},
        "second": {"kickoff": kickoff_second, "goalsHome": None, "goalsAway": None}}}}}}}


caso("final sem kickoff (estado de hoje) não aciona",
     pending_legs(final_prod(None), FNOW) == [])
caso("final com kickoff 19:00Z gravado aciona durante o jogo, como 'single'",
     pending_legs(final_prod("2026-12-06T19:00:00+00:00"), FNOW)
     == [("final", "espn-gremio_palmeiras", "single", "2026-12-06T19:00:00+00:00")])
caso("final com placar gravado em 'first' não aciona de novo",
     pending_legs(final_prod("2026-12-06T19:00:00+00:00", 1, 1), FNOW) == [])
caso("a 'second' fantasma nunca aciona, mesmo com kickoff",
     pending_legs(final_prod(None, kickoff_second="2026-12-06T19:00:00Z"), FNOW) == [])
caso("final aciona 5 min antes do kickoff",
     len(pending_legs(final_prod("2026-12-06T19:00:00Z"),
                      datetime(2026, 12, 6, 18, 56, tzinfo=timezone.utc))) == 1)

sys.exit(1 if falhas else 0)
