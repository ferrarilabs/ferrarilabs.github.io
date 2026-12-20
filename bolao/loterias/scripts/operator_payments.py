#!/usr/bin/env python3
"""
OPERACAO DE PAGAMENTO DO POWERBALL — caminho de operador, server-side (Issue #130, Opcao C).

─── A DECISAO QUE ESTE ARQUIVO IMPLEMENTA ───────────────────────────────────────────────────────

O dono decidiu, em 2026-08-22: o banco PostgreSQL/Supabase e o SISTEMA DE REGISTRO autoritativo de
participante, participacao e transacao de pagamento. GitHub Secrets guardam CREDENCIAL e
CONFIGURACAO -- nunca de novo o livro-caixa.

─── POR QUE NAO UM PAINEL NO NAVEGADOR ──────────────────────────────────────────────────────────

Porque o Powerball nao tem usuario autenticado nem caminho de JWT: um portao de admin no navegador
seria um hash de senha do lado do cliente guardando REGISTRO DE DINHEIRO. E porque dar CRUD de
`lottery_*` ao navegador reabriria exatamente o que a Issue #131 fechou em producao.

Aqui a autenticacao e a do GitHub -- conta real, 2FA real -- e a credencial privilegiada nunca sai
do runner. Nenhuma chave de banco entra em codigo de navegador.

─── QUATRO OPERACOES, E SO ELAS ─────────────────────────────────────────────────────────────────

    record_payment    registra uma contribuicao
    correct_payment   NAO edita: insere um `adjustment` que aponta para a original
    void_payment      NAO apaga: insere um `reversal` que aponta para a original
    list_payments     somente leitura

Operacao desconhecida FALHA FECHADO. Nao ha caminho generico de SQL.

─── O QUE O BANCO JA GARANTE, E QUE ESTE ARQUIVO NAO PRECISA REIMPLEMENTAR ─────────────────────

Desde a migracao 20260822134050 o proprio banco recusa: UPDATE de campo financeiro, DELETE de
historico, reversao sem alvo, auto-reversao, reversao dupla e `operator_client_ref` repetido. A
idempotencia NAO mora aqui -- mora num indice unico. Este arquivo constroi a chave; quem a impoe e
o PostgreSQL, que continua impondo mesmo se este script for contornado.

─── PII ─────────────────────────────────────────────────────────────────────────────────────────

`external_reference` (Zelle/Venmo) e mascarado em toda saida. O valor cheio vai para o banco, nunca
para o log do Actions, que e legivel por qualquer pessoa com acesso ao repositorio -- audiencia
maior do que o dado merece.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

OPERATIONS = ("record_payment", "correct_payment", "void_payment", "list_payments")

# Tipos do enum `payment_txn_type` que cada operacao pode emitir. Nao ha outro caminho.
OP_TXN_TYPE = {"record_payment": "contribution", "correct_payment": "adjustment", "void_payment": "reversal"}


class OperatorError(Exception):
    """Erro de contrato: entrada invalida, operacao desconhecida, invariante violado."""


def mask(value: str | None) -> str:
    """Referencia de pagamento em log/UI aparece mascarada. Sempre."""
    if not value:
        return "(none)"
    v = str(value)
    return v[:2] + "…" + v[-2:] if len(v) > 6 else "…"


def operator_client_ref(operation: str, participation_id: str, amount, external_reference: str | None,
                        operator: str, intent_date: str) -> str:
    """Identidade da ACAO do operador.

    Inclui a data da INTENCAO, nao o instante da execucao: reexecutar o mesmo dispatch depois de um
    erro transitorio tem de colidir, e duas intencoes legitimas em dias diferentes nao podem.

    NAO inclui o instante exato nem um contador -- se incluisse, toda reexecucao geraria uma chave
    nova e a idempotencia deixaria de existir justamente no caso em que ela importa.
    """
    material = "|".join([operation, str(participation_id), f"{amount}",
                         external_reference or "", operator, intent_date])
    return "op:" + hashlib.sha256(material.encode()).hexdigest()[:32]


def _require(cond, msg):
    if not cond:
        raise OperatorError(msg)


def _amount(raw) -> float:
    try:
        v = round(float(raw), 2)
    except (TypeError, ValueError) as ex:
        raise OperatorError(f"amount invalido: {raw!r}") from ex
    _require(v != 0, "amount nao pode ser zero")
    return v


# ══ COTAS ════════════════════════════════════════════════════════════════════════════════════
#
# Ate 2026-12-20 o caminho de operador gravava toda participacao com `cotas = 1` e nenhuma
# contribuicao seguinte mudava isso: quem pagava US$30 aparecia na RPC publica com cotas 1 /
# valor 30, e a divisao da Virada (megasena_virada.divisao_por_cota) divide por COTAS. Agora a
# contribuicao de N x preco vale N cotas, e o preco vem de UMA fonte: lottery_policy.json -> cota.

POLICY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "config", "lottery_policy.json")


def preco_cota_cents(caminho: str | None = None) -> int:
    """Preco de uma cota em centavos (lottery_policy.json -> cota.priceCents). Sem fallback."""
    with open(caminho or POLICY, encoding="utf-8") as f:
        v = (json.load(f).get("cota") or {}).get("priceCents")
    _require(isinstance(v, int) and not isinstance(v, bool) and v > 0,
             f"lottery_policy.json sem cota.priceCents valido: {v!r}")
    return v


def _cents(valor) -> int:
    """Centavos inteiros SEM arredondar: 10.004 nao vira 10.00 em silencio."""
    from decimal import Decimal, InvalidOperation
    try:
        d = Decimal(str(valor)) * 100
    except (InvalidOperation, TypeError, ValueError) as ex:
        raise OperatorError(f"valor invalido: {valor!r}") from ex
    _require(d == d.to_integral_value(), f"valor com fracao de centavo: {valor!r}")
    return int(d)


def cotas_por_valor(amount, preco_cents: int) -> int:
    """N cotas para uma contribuicao de N x preco. Qualquer outro valor e RECUSADO, nunca arredondado."""
    c = _cents(amount)
    _require(c > 0, f"contribuicao precisa ser positiva: {amount!r}")
    n, resto = divmod(c, preco_cents)
    _require(resto == 0,
             f"valor {c / 100:.2f} nao e multiplo inteiro da cota de {preco_cents / 100:.2f} — "
             f"recuso em vez de arredondar (ex.: {preco_cents / 100:.2f} = 1 cota, "
             f"{3 * preco_cents / 100:.2f} = 3 cotas)")
    return n


def _cotas_inteiras(cotas) -> int | None:
    """`cotas` do banco (numeric(10,4)) como inteiro, ou None se tiver fracao."""
    from decimal import Decimal
    d = Decimal(str(cotas))
    return int(d) if d == d.to_integral_value() else None


def decide_cotas(atual, liquido_cents: int, valor_cents: int, preco_cents: int, ja_gravada: bool):
    """Pura. Quantas cotas a participacao deve ter depois desta contribuicao.

    Devolve o novo valor de `cotas`, ou None quando nada deve mudar. A regra e uma so -- cotas x
    preco = liquido da participacao -- aplicada de forma que reexecutar seja seguro:

      * contribuicao NOVA: o estado anterior tem de ser coerente (cotas x preco = liquido antes) e
        as cotas sobem em N. Se ja estao no alvo (participacao criada com N cotas numa execucao
        que caiu antes de gravar a contribuicao), nada muda. Estado anterior incoerente e RECUSADO
        antes de qualquer escrita: somar N em cima de um erro so esconde o erro.
      * contribuicao JA GRAVADA (reexecucao): se a execucao anterior gravou o dinheiro e caiu antes
        de subir as cotas, completa; em qualquer outro caso nao mexe (historico fica como esta).

    `liquido_cents` e a soma de TODAS as transacoes da participacao (contribuicao, ajuste,
    reversao), incluindo esta quando `ja_gravada`.
    """
    n = valor_cents // preco_cents
    _require(n > 0 and n * preco_cents == valor_cents, "valor da contribuicao nao e multiplo da cota")
    c = _cotas_inteiras(atual)
    if ja_gravada:
        if c is not None and liquido_cents % preco_cents == 0 and c * preco_cents == liquido_cents - valor_cents:
            return c + n  # o dinheiro entrou, as cotas nao: completa
        return None
    alvo_cents = liquido_cents + valor_cents
    if c is not None and c * preco_cents == alvo_cents:
        return None
    _require(c is not None and c * preco_cents == liquido_cents,
             f"participacao incoerente ANTES desta contribuicao: cotas {atual} x "
             f"{preco_cents / 100:.2f} != liquido {liquido_cents / 100:.2f}. Corrija as cotas "
             f"(correcao auditada, operations/corrections/) antes de registrar mais dinheiro — ZERO escritas")
    return c + n


def build_request(args: dict) -> dict:
    """Valida e normaliza. NAO fala com o banco -- e o que torna isto testavel sem producao."""
    op = args.get("operation")
    _require(op in OPERATIONS, f"operacao desconhecida: {op!r} — permitidas: {', '.join(OPERATIONS)}")

    operator = (args.get("operator") or "").strip()
    _require(operator, "operator (identidade do operador) e obrigatorio")

    if op == "list_payments":
        return {"operation": op, "operator": operator, "participation_id": args.get("participation_id")}

    participation_id = (args.get("participation_id") or "").strip()
    _require(participation_id, "participation_id e obrigatorio")

    intent_date = (args.get("intent_date") or datetime.now(timezone.utc).date().isoformat())
    amount = _amount(args.get("amount"))
    ext = (args.get("external_reference") or None)

    req = {
        "operation": op,
        "txn_type": OP_TXN_TYPE[op],
        "operator": operator,
        "participation_id": participation_id,
        "amount": amount,
        "external_reference": ext,
        "method": args.get("method") or None,
        "intent_date": intent_date,
        "reason": (args.get("reason") or "").strip() or None,
        "reverses_transaction_id": (args.get("reverses_transaction_id") or "").strip() or None,
        "request_id": args.get("request_id") or None,
        "correlation_id": args.get("correlation_id") or None,
    }

    if op == "record_payment":
        # Contribuicao compra cotas inteiras: N x preco vale N cotas, o resto e recusado. Ajuste e
        # reversao nao compram cota e continuam como antes.
        preco = args.get("cota_price_cents") or preco_cota_cents()
        req["cota_price_cents"] = preco
        declaradas = args.get("cotas_declaradas")
        if declaradas is None:
            req["cotas"] = cotas_por_valor(args.get("amount"), preco)
        else:
            # So o manifesto revisado em PR declara (operator_open_draw.py); a CLI nao tem opcao.
            _require(isinstance(declaradas, int) and not isinstance(declaradas, bool) and declaradas >= 1,
                     f"cotas declaradas invalidas: {declaradas!r}")
            _require(_cents(args.get("amount")) >= declaradas * preco,
                     f"cotas declaradas {declaradas} custam {declaradas * preco / 100:.2f}, "
                     f"mais que o valor {_cents(args.get('amount')) / 100:.2f}")
            req["cotas"] = req["cotas_declaradas"] = declaradas

    if op in ("correct_payment", "void_payment"):
        _require(req["reason"], f"{op} exige `reason` — correcao financeira sem motivo nao e auditavel")
    if op == "void_payment":
        _require(req["reverses_transaction_id"],
                 "void_payment exige reverses_transaction_id — uma reversao sem alvo nao e uma reversao")
        _require(req["reverses_transaction_id"] != args.get("transaction_id"),
                 "auto-reversao e incoerente")

    req["operator_client_ref"] = operator_client_ref(
        op, participation_id, amount, ext, operator, intent_date)
    return req


def render(req: dict) -> str:
    """Resumo para o log. Referencia SEMPRE mascarada."""
    if req["operation"] == "list_payments":
        return f"list_payments participation={req.get('participation_id') or '(all)'} by {req['operator']}"
    cotas = f" cotas=+{req['cotas']}" if req.get("cotas") else ""
    return (f"{req['operation']} → type={req['txn_type']} amount={req['amount']:.2f}{cotas} "
            f"participation={req['participation_id']} ref={mask(req.get('external_reference'))} "
            f"client_ref={req['operator_client_ref'][:12]}… by {req['operator']}")


def execute(req: dict, writer, *, dry_run: bool = True) -> dict:
    """Executa via `writer` injetado.

    `writer` e injetado por contrato: nenhum teste alcanca o banco, e o caminho de producao usa o
    escritor real que so o runner consegue construir (a credencial e um secret do Actions).
    """
    if req["operation"] == "list_payments":
        return {"applied": False, "read_only": True, "rows": writer.list(req)}
    if dry_run:
        return {"applied": False, "dry_run": True, "would": render(req)}
    if req["operation"] == "record_payment":
        return registra_contribuicao(req, writer)
    return writer.insert_transaction(req)


def registra_contribuicao(req: dict, writer) -> dict:
    """Contribuicao + cotas da participacao, decidido ANTES de qualquer escrita.

    Ordem: le o estado (cotas, liquido, chaves ja gravadas) -> decide -> grava a transacao ->
    sobe as cotas com guarda otimista (`cotas` ainda igual ao lido). Se cair entre as duas
    escritas, reexecutar completa (ver `decide_cotas`, caso `ja_gravada`).

    `cotas_declaradas` (manifesto revisado em PR, ex.: complemento do organizador em 05/12) fixa
    o valor: a participacao tem de ja estar com ele, e nada e recalculado.
    """
    cotas_declaradas = req.get("cotas_declaradas")
    estado = writer.estado_participacao(req["participation_id"])
    ja = req["operator_client_ref"] in estado["refs"]
    if cotas_declaradas is not None:
        _require(_cotas_inteiras(estado["cotas"]) == cotas_declaradas,
                 f"cotas declaradas {cotas_declaradas} mas a participacao tem {estado['cotas']} — ZERO escritas")
        novas = None
    else:
        novas = decide_cotas(estado["cotas"], estado["liquido_cents"], _cents(req["amount"]),
                             req["cota_price_cents"], ja)
    res = writer.insert_transaction(req)
    if novas is not None:
        writer.atualiza_cotas(req["participation_id"], estado["cotas"], novas)
        res["cotas"] = {"de": _cotas_inteiras(estado["cotas"]), "para": novas}
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description="Operacao de pagamento do Powerball (server-side)")
    ap.add_argument("--operation", required=True, choices=OPERATIONS)
    ap.add_argument("--participation-id")
    ap.add_argument("--amount")
    ap.add_argument("--external-reference")
    ap.add_argument("--method")
    ap.add_argument("--reason")
    ap.add_argument("--reverses-transaction-id")
    ap.add_argument("--intent-date")
    ap.add_argument("--operator", default=os.environ.get("GITHUB_ACTOR", ""))
    ap.add_argument("--request-id", default=os.environ.get("GITHUB_RUN_ID"))
    ap.add_argument("--apply", action="store_true", help="sem esta flag o padrao e dry-run")
    args = ap.parse_args(argv)

    try:
        req = build_request({k.replace("-", "_"): v for k, v in vars(args).items()})
    except OperatorError as ex:
        print(f"REJECTED: {ex}")
        return 2

    print(render(req))
    if not args.apply:
        print("DRY RUN — nada foi gravado. Repita com --apply para executar.")
        return 0

    from powerball_payment_writer import SupabasePaymentWriter  # import tardio: so o runner o tem
    result = execute(req, SupabasePaymentWriter(), dry_run=False)
    print(json.dumps({k: v for k, v in result.items() if k != "external_reference"}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
