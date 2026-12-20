#!/usr/bin/env python3
"""
CORRECAO AUDITADA DE COTAS de UMA participacao -- caminho de operador, server-side.

─── POR QUE EXISTE ──────────────────────────────────────────────────────────────────────────────

Ate 2026-12-20 o escritor (`operator_open_draw.py`) criava toda participacao com `cotas = 1` e
nenhuma contribuicao seguinte mudava isso. Quem pagou varias cotas de uma vez ficou no banco com
cotas 1 e o valor cheio -- e a divisao do premio (megasena_virada.divisao_por_cota) divide por
COTAS. O escritor foi corrigido para as escritas novas; o que ja estava gravado errado precisa de
uma correcao que seja revisada, guardada e repetivel sem efeito.

─── O QUE FAZ ───────────────────────────────────────────────────────────────────────────────────

Le um ARQUIVO DE CORRECAO versionado em `bolao/loterias/operations/corrections/` (revisado em PR,
com o motivo) e muda `lottery_participations.cotas` de UMA participacao -- e nada mais:

  * so se a participacao (sorteio + nome, cada um resolvendo para exatamente uma linha) estiver
    hoje com as cotas e o liquido que o arquivo declara em `expected`;
  * so se o resultado for coerente: cotas_novas x preco da cota (lottery_policy.json) = liquido;
  * PATCH com guarda otimista (`cotas=eq.<lido>`): se alguem mudou a linha no meio, 0 linhas e erro;
  * idempotente: se ja estiver com as cotas novas e o mesmo liquido, sai com JA_APLICADA, sem gravar.

Nao toca em transacao (o razao e imutavel), em outra participacao, nem em data.js.

Sem `--apply` e simulacao: le, decide e imprime o plano.

Uso:
    python3 operator_correct_cotas.py --correction ../operations/corrections/<arquivo>.json
    python3 operator_correct_cotas.py --correction ../operations/corrections/<arquivo>.json --apply
"""

from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import operator_payments as op  # noqa: E402
from operator_open_draw import _norm  # noqa: E402

OperatorError = op.OperatorError
CHAVES = {"_o_que_e", "id", "draw_date", "name", "expected", "set_cotas", "reason"}


def valida_correcao(c: dict) -> dict:
    """Puro. Formato fechado: chave a mais ou a menos reprova."""
    op._require(isinstance(c, dict), "correcao precisa ser um objeto")
    op._require(set(c) == CHAVES, f"correcao aceita exatamente {sorted(CHAVES)}; veio {sorted(c)}")
    for k in ("id", "draw_date", "name", "reason"):
        op._require(isinstance(c[k], str) and c[k].strip(), f"{k} vazio")
    esp = c["expected"]
    op._require(isinstance(esp, dict) and set(esp) == {"cotas", "net_amount"},
                "expected precisa de exatamente cotas e net_amount")
    for n in (esp["cotas"], c["set_cotas"]):
        op._require(isinstance(n, int) and not isinstance(n, bool) and n >= 1, f"cotas invalidas: {n!r}")
    op._require(c["set_cotas"] != esp["cotas"], "set_cotas igual ao esperado: nao ha o que corrigir")
    op._cents(esp["net_amount"])
    return c


def planeja_correcao(c: dict, estado: dict, preco_cents: int) -> dict:
    """Puro. `estado` = {"draws", "participants", "participations", "transactions"} JA FILTRADOS
    para o sorteio e o nome da correcao, como `SupabaseCotasWriter.le` devolve."""
    op._require(len(estado["draws"]) == 1, f"{len(estado['draws'])} sorteio(s) em {c['draw_date']}")
    pessoas = [p for p in estado["participants"] if _norm(p["display_name"]) == _norm(c["name"])]
    op._require(len(pessoas) == 1, f"{len(pessoas)} participante(s) com o nome {c['name']!r}")
    pas = [pa for pa in estado["participations"]
           if pa["draw_id"] == estado["draws"][0]["draw_id"] and pa["participant_id"] == pessoas[0]["participant_id"]]
    op._require(len(pas) == 1, f"{len(pas)} participacao(oes) de {c['name']} em {c['draw_date']}")
    pa = pas[0]
    liquido = sum(op._cents(t["amount"]) for t in estado["transactions"]
                  if t["participation_id"] == pa["participation_id"])
    atual = op._cotas_inteiras(pa["cotas"])
    esperado = op._cents(c["expected"]["net_amount"])

    op._require(liquido == esperado,
                f"liquido da participacao e {liquido / 100:.2f}, a correcao espera "
                f"{esperado / 100:.2f} — NADA foi gravado")
    op._require(c["set_cotas"] * preco_cents == liquido,
                f"{c['set_cotas']} cotas x {preco_cents / 100:.2f} != liquido {liquido / 100:.2f} — "
                "a correcao deixaria a participacao incoerente")
    if atual == c["set_cotas"]:
        acao = "JA_APLICADA"
    else:
        op._require(atual == c["expected"]["cotas"],
                    f"participacao tem cotas {pa['cotas']}, a correcao espera {c['expected']['cotas']} — "
                    "NADA foi gravado")
        acao = "APLICAR"
    return {"acao": acao, "participation_id": pa["participation_id"], "de": pa["cotas"],
            "para": c["set_cotas"], "liquido_cents": liquido, "nome": pessoas[0]["display_name"],
            "draw_date": c["draw_date"]}


def resumo(c: dict, plano: dict) -> str:
    return (f"correcao {c['id']}: {plano['nome']} em {plano['draw_date']} "
            f"(participacao {plano['participation_id'][:8]}…) · liquido {plano['liquido_cents'] / 100:.2f} · "
            f"cotas {op._cotas_inteiras(plano['de'])} -> {plano['para']} · {plano['acao']}\n"
            f"motivo: {c['reason']}")


class SupabaseCotasWriter:
    """Leitura filtrada e o UNICO PATCH. Tudo pela credencial do runner."""

    def __init__(self, pagamentos):
        self.pg = pagamentos

    def le(self, c: dict) -> dict:
        r = self.pg._request
        draws = r("GET", f"lottery_draws?draw_date=eq.{c['draw_date']}&select=draw_id,draw_date")
        participants = r("GET", "lottery_participants?select=participant_id,display_name")
        ids = ",".join(d["draw_id"] for d in draws) or "00000000-0000-0000-0000-000000000000"
        participations = r("GET", f"lottery_participations?draw_id=in.({ids})"
                                  "&select=participation_id,participant_id,draw_id,cotas")
        pids = ",".join(p["participation_id"] for p in participations) or "00000000-0000-0000-0000-000000000000"
        transactions = r("GET", f"lottery_payment_transactions?participation_id=in.({pids})"
                                "&select=participation_id,amount")
        return {"draws": draws, "participants": participants, "participations": participations,
                "transactions": transactions}

    def aplica(self, plano: dict) -> None:
        self.pg.atualiza_cotas(plano["participation_id"], plano["de"], plano["para"])


def main(argv=None):
    ap = argparse.ArgumentParser(description="Correcao auditada de cotas de uma participacao")
    ap.add_argument("--correction", required=True)
    ap.add_argument("--apply", action="store_true", help="sem esta flag o padrao e dry-run")
    a = ap.parse_args(argv)
    try:
        with open(a.correction, encoding="utf-8") as f:
            c = valida_correcao(json.load(f))
        preco = op.preco_cota_cents()
        from powerball_payment_writer import SupabasePaymentWriter  # import tardio: so o runner o tem
        from powerball_payment_writer import OperatorError as ErroDoEscritor
        escritor = SupabaseCotasWriter(SupabasePaymentWriter())
        plano = planeja_correcao(c, escritor.le(c), preco)
    except (OperatorError, OSError, json.JSONDecodeError) as ex:
        print(f"REJECTED: {ex}")
        return 2
    except Exception as ex:  # noqa: BLE001 -- erro do escritor (PostgREST/credencial) sai como REJECTED
        print(f"REJECTED: {type(ex).__name__}: {ex}")
        return 2

    print(resumo(c, plano))
    if plano["acao"] == "JA_APLICADA":
        print("JA_APLICADA — nada a gravar.")
        return 0
    if not a.apply:
        print("DRY RUN — nada foi gravado. Repita com apply para executar.")
        return 0
    try:
        escritor.aplica(plano)
        depois = planeja_correcao(c, escritor.le(c), preco)
    except (OperatorError, ErroDoEscritor) as ex:
        print(f"FALHOU: {ex}")
        return 1
    op._require(depois["acao"] == "JA_APLICADA", "releitura depois do PATCH nao confirma a correcao")
    print(f"APPLIED — cotas {op._cotas_inteiras(plano['de'])} -> {plano['para']}; releitura confirma.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
