#!/usr/bin/env python3
"""
ABERTURA DE SORTEIO NO BANCO — caminho de operador, server-side.

─── POR QUE ESTE ARQUIVO PRECISOU EXISTIR ──────────────────────────────────────────────────────

Desde o cutover de 2026-08-22 o banco e o sistema de registro e `data.js` e PROJECAO dele
(`generate_public_projection.mjs --check` reprova qualquer divergencia). Mas o unico caminho de
escrita que sobrou foi `operator_payments.py`, que exige um `participation_id` JA EXISTENTE. Nada
criava o sorteio nem as participacoes de um sorteio NOVO -- o backfill historico foi SQL avulso.
Resultado medido em 2026-10-27: o primeiro sorteio depois do cutover nao tinha como entrar no site
sem editar `data.js` a mao, que e exatamente o que o gate proibe.

─── O QUE FAZ ──────────────────────────────────────────────────────────────────────────────────

Le um MANIFESTO versionado (revisado em PR) e, para o sorteio dele:

    1. garante a linha em `lottery_draws`      (mesmo pool do ultimo sorteio)
    2. garante uma participacao por pessoa      (`lottery_participations`)
    3. registra cada contribuicao               (via `SupabasePaymentWriter`, o escritor existente)

Tudo e RESOLVIDO antes de qualquer escrita: um nome que nao casa com exatamente um participante
do banco reprova a execucao inteira com ZERO escritas. Reexecutar e seguro: cada passo procura o
que ja existe antes de inserir, e a contribuicao herda a idempotencia por `operator_client_ref`.

─── O QUE NUNCA FAZ ────────────────────────────────────────────────────────────────────────────

Nao cria participante novo (identidade por nome e fraca -- ver #298; pessoa nova e decisao do
Eduardo, nao inferencia). Nao edita nem apaga linha existente -- com UMA excecao desde
2026-12-20: `lottery_participations.cotas` sobe quando uma contribuicao nova compra mais cotas
(N x preco da cota de lottery_policy.json = N cotas; ver `operator_payments.decide_cotas`). Nao recebe referencia de pagamento:
o repositorio e PUBLICO e o GitHub imprime inputs de workflow no log, entao o manifesto carrega so o
que ja e publico no site (nome, valor, meio, data/hora).

Uso:
    python3 operator_open_draw.py --manifest ../operations/2026-10-28.json            # dry-run
    python3 operator_open_draw.py --manifest ../operations/2026-10-28.json --apply
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import unicodedata
from datetime import date, datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import operator_payments as op  # noqa: E402

OperatorError = op.OperatorError
RESERVA_0211 = "Reserva dos ganhadores de 02/11"
METODOS = ("Zelle", "Venmo", "Cash App", "Pix", "PayPal", "Fundo próprio (organizador)", RESERVA_0211)


def _reserva(metodo: str) -> dict:
    """A reserva com este rotulo em lottery_reserves.json."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import lottery_core as L  # noqa: E402
    for r in L.le_reservas():
        if r["label"] == metodo:
            return r
    raise OperatorError(f"reserva {metodo!r} nao existe em lottery_reserves.json")


def _norm(nome: str) -> str:
    """Comparacao de nome sem caixa nem acento. NAO e similaridade: so igualdade normalizada."""
    s = unicodedata.normalize("NFKD", str(nome)).encode("ascii", "ignore").decode()
    return " ".join(s.casefold().split())


def valida_manifesto(m: dict) -> dict:
    """Puro. Reprova cedo o que nao pode virar fato financeiro."""
    op._require(isinstance(m, dict), "manifesto precisa ser um objeto")
    try:
        date.fromisoformat(m.get("draw_date") or "")
    except ValueError as ex:
        raise OperatorError(f"draw_date invalida: {m.get('draw_date')!r}") from ex
    for k in ("jackpot", "cash_value"):
        if m.get(k) is not None:
            op._require(isinstance(m[k], (int, float)) and m[k] > 0, f"{k} invalido: {m[k]!r}")
    entradas = m.get("contributions")
    op._require(isinstance(entradas, list) and entradas, "manifesto sem contribuicoes")
    # PESSOA NOVA E DECISAO DO EDUARDO, declarada por nome no manifesto revisado em PR. Sem estar
    # aqui, um nome que nao existe no banco continua reprovando a execucao (ver planeja).
    novos = m.get("new_participants") or []
    op._require(isinstance(novos, list) and all(isinstance(n, str) and n.strip() for n in novos),
                "new_participants precisa ser uma lista de nomes")
    nomes_entrada = {_norm(e.get("name") or "") for e in entradas}
    for n in novos:
        op._require(_norm(n) in nomes_entrada, f"new_participants: {n} sem contribuicao no manifesto")
    preco = op.preco_cota_cents()
    vistos = set()
    for i, e in enumerate(entradas):
        nome = (e.get("name") or "").strip()
        op._require(nome, f"contribuicao {i}: name vazio")
        op._require(_norm(nome) not in vistos, f"contribuicao {i}: {nome} repetido no manifesto")
        vistos.add(_norm(nome))
        op._amount(e.get("amount"))
        op._require(float(e["amount"]) > 0, f"contribuicao {i}: valor precisa ser positivo")
        op._require(e.get("method") in METODOS, f"contribuicao {i}: metodo desconhecido {e.get('method')!r}")
        try:
            cotas_da_entrada(e, preco)
        except OperatorError as ex:
            raise OperatorError(f"contribuicao {i} ({nome}): {ex}") from ex
        if e.get("method") == RESERVA_0211:
            # A reserva tem dono: so os ganhadores de 02/11, uma cota de US$10 cada.
            reserva = _reserva(RESERVA_0211)
            op._require(_norm(nome) in {_norm(n) for n in reserva.get("beneficiaries") or []},
                        f"contribuicao {i}: {nome} nao e ganhador de 02/11 -- a reserva nao paga a cota dele")
            op._require(float(e["amount"]) == 10,
                        f"contribuicao {i}: a reserva paga exatamente uma cota de US$10")
            # Cada sorteio pago pela reserva e uma decisao do organizador, listada em paysDraws, com
            # o lancamento reserva:<id>-><sorteio> no livro. Outro uso e outra decisao.
            op._require(m["draw_date"] in (reserva.get("paysDraws") or []),
                        f"contribuicao {i}: a reserva de 02/11 nao paga cotas do sorteio de {m['draw_date']}")
        try:
            pago = datetime.fromisoformat(e.get("paid_at") or "")
        except ValueError as ex:
            raise OperatorError(f"contribuicao {i}: paid_at invalido {e.get('paid_at')!r}") from ex
        op._require(pago.tzinfo is not None, f"contribuicao {i}: paid_at sem fuso")
        op._require("external_reference" not in e,
                    f"contribuicao {i}: referencia de pagamento NAO entra no manifesto (repo publico)")
    return m


def cotas_da_entrada(e: dict, preco_cents: int) -> int:
    """Cotas que esta contribuicao compra.

    Sem `cotas` na entrada: valor = N x preco vale N cotas; valor que nao e multiplo e recusado.
    Com `cotas` (so no manifesto revisado em PR, nunca pelo `add_contribution` do workflow): o
    organizador DECLAROU quantas cotas a entrada vale e o valor cobre pelo menos isso -- o caso do
    complemento de 05/12 (US$25 = 1 cota de US$10 + US$15 de complemento, decisao registrada no
    proprio manifesto).
    """
    if "cotas" not in e:
        return op.cotas_por_valor(e.get("amount"), preco_cents)
    n = e["cotas"]
    op._require(isinstance(n, int) and not isinstance(n, bool) and n >= 1, f"cotas declaradas invalidas: {n!r}")
    op._require(op._cents(e.get("amount")) >= n * preco_cents,
                f"cotas declaradas {n} custam {n * preco_cents / 100:.2f}, mais que o valor {e.get('amount')}")
    return n


def planeja(m: dict, banco: dict, operador: str) -> dict:
    """Puro: decide TUDO a partir do estado lido. Nenhuma escrita acontece se isto levantar.

    `banco` = {"draws": [...], "participants": [...], "participations": [...]} lido do PostgREST.
    """
    draws = sorted(banco["draws"], key=lambda d: d["draw_date"])
    op._require(draws, "banco sem nenhum sorteio — nao ha pool de onde herdar")
    pools = {d["pool_id"] for d in draws}
    op._require(len(pools) == 1, f"{len(pools)} pools distintos no banco — recuso escolher um")
    pool_id = pools.pop()

    alvo = [d for d in draws if d["draw_date"] == m["draw_date"]]
    op._require(len(alvo) <= 1, f"{len(alvo)} linhas para {m['draw_date']} — duplicata no banco")
    draw = alvo[0] if alvo else None
    op._require(draw or m["draw_date"] > draws[-1]["draw_date"],
                f"{m['draw_date']} e anterior ao ultimo sorteio do banco — nao abro sorteio no passado")

    por_nome: dict[str, list] = {}
    for p in banco["participants"]:
        por_nome.setdefault(_norm(p["display_name"]), []).append(p)

    novos = {_norm(n) for n in m.get("new_participants") or []}
    problemas, itens = [], []
    for e in m["contributions"]:
        candidatos = por_nome.get(_norm(e["name"]), [])
        if _norm(e["name"]) in novos:
            if candidatos:
                problemas.append(f"{e['name']}: declarado novo, mas ja existe no banco")
            else:
                itens.append({"entrada": e, "participant_id": None, "novo": True,
                              "display_name": e["name"].strip(), "participation_id": None})
            continue
        if len(candidatos) != 1:
            problemas.append(f"{e['name']}: {len(candidatos)} participante(s) no banco com esse nome")
            continue
        pessoa = candidatos[0]
        existentes = [pa for pa in banco["participations"]
                      if draw and pa["draw_id"] == draw["draw_id"]
                      and pa["participant_id"] == pessoa["participant_id"]]
        if len(existentes) > 1:
            problemas.append(f"{e['name']}: {len(existentes)} participacoes no mesmo sorteio")
            continue
        item = {"entrada": e, "participant_id": pessoa["participant_id"],
                "display_name": pessoa["display_name"],
                "participation_id": existentes[0]["participation_id"] if existentes else None}
        if existentes:
            # A mesma decisao que `registra_contribuicao` toma na escrita, tomada AQUI para que uma
            # participacao incoerente reprove o manifesto inteiro com ZERO escritas.
            pa = existentes[0]
            txns = [t for t in banco.get("transactions", []) if t["participation_id"] == pa["participation_id"]]
            req = requisicao_de_contribuicao(item, pa["participation_id"], operador)
            try:
                if req.get("cotas_declaradas") is not None:
                    op._require(op._cotas_inteiras(pa.get("cotas", 1)) == req["cotas_declaradas"],
                                f"cotas declaradas {req['cotas_declaradas']}, participacao tem {pa.get('cotas')}")
                else:
                    op.decide_cotas(pa.get("cotas", 1), sum(op._cents(t["amount"]) for t in txns),
                                    op._cents(req["amount"]), req["cota_price_cents"],
                                    req["operator_client_ref"] in {t.get("operator_client_ref") for t in txns})
            except OperatorError as ex:
                problemas.append(f"{e['name']}: {ex}")
                continue
        itens.append(item)
    if problemas:
        raise OperatorError("manifesto nao resolve deterministicamente — ZERO escritas:\n  - "
                            + "\n  - ".join(problemas))

    return {"pool_id": pool_id, "draw": draw, "draw_date": m["draw_date"],
            "jackpot": m.get("jackpot"), "cash_value": m.get("cash_value"),
            "operador": operador, "itens": itens}


def requisicao_de_contribuicao(item: dict, participation_id: str, operador: str) -> dict:
    """Mesma construcao e mesma chave de idempotencia de `operator_payments.py`."""
    e = item["entrada"]
    req = op.build_request({
        "operation": "record_payment", "operator": operador, "participation_id": participation_id,
        "amount": e["amount"], "method": e["method"],
        "intent_date": datetime.fromisoformat(e["paid_at"]).date().isoformat(),
        **({"cotas_declaradas": e["cotas"]} if "cotas" in e else {}),
    })
    req["paid_at"] = e["paid_at"]
    return req


def resumo(plano: dict) -> str:
    d = plano["draw"]
    linhas = [f"sorteio {plano['draw_date']}: "
              + (f"JA EXISTE ({d['draw_id'][:8]}…)" if d else "CRIAR")
              + f" · pool {plano['pool_id'][:8]}… · jackpot {plano['jackpot']}"]
    for it in plano["itens"]:
        e = it["entrada"]
        pa = it["participation_id"]
        linhas.append(f"  {it['display_name']:<28} {float(e['amount']):>7.2f} "
                      f"{cotas_da_entrada(e, op.preco_cota_cents())} cota(s) {e['method']:<10} "
                      f"participacao {'existe ' + pa[:8] + '…' if pa else 'CRIAR'}"
                      + (" · PARTICIPANTE NOVO" if it.get("novo") else ""))
    total = sum(float(it["entrada"]["amount"]) for it in plano["itens"])
    linhas.append(f"  TOTAL {len(plano['itens'])} contribuicao(oes) = {total:.2f}")
    return "\n".join(linhas)


class SupabaseDrawWriter:
    """Leitura e as duas insercoes estruturais. Contribuicao vai pelo escritor de pagamento."""

    def __init__(self, pagamentos):
        self.pg = pagamentos

    def le(self) -> dict:
        r = self.pg._request
        return {
            "draws": r("GET", "lottery_draws?select=draw_id,pool_id,draw_date&order=draw_date"),
            "participants": r("GET", "lottery_participants?select=participant_id,display_name"),
            "participations": r("GET", "lottery_participations?select=participation_id,participant_id,draw_id,cotas"),
            # Para decidir as cotas antes de gravar (ver `planeja`). Sem referencia de pagamento.
            "transactions": r("GET", "lottery_payment_transactions?select=participation_id,amount,operator_client_ref"),
        }

    def cria_sorteio(self, plano: dict) -> str:
        linha = {"pool_id": plano["pool_id"], "draw_date": plano["draw_date"]}
        if plano["jackpot"] is not None:
            linha["jackpot_estimate"] = plano["jackpot"]
        if plano["cash_value"] is not None:
            linha["cash_value_estimate"] = plano["cash_value"]
        return self.pg._request("POST", "lottery_draws", [linha], prefer="return=representation")[0]["draw_id"]

    def cria_participante(self, display_name: str) -> str:
        # So o nome. Contato fica no segredo de contatos, nunca no banco nem no repositorio.
        return self.pg._request("POST", "lottery_participants", [{"display_name": display_name}],
                                prefer="return=representation")[0]["participant_id"]

    def cria_participacao(self, participant_id: str, pool_id: str, draw_id: str, cotas: int) -> str:
        # Ja nasce com as cotas que a contribuicao compra (antes: sempre 1, ate 2026-12-20).
        linha = {"participant_id": participant_id, "pool_id": pool_id, "draw_id": draw_id, "cotas": cotas}
        return self.pg._request("POST", "lottery_participations", [linha],
                                prefer="return=representation")[0]["participation_id"]


def aplica(plano: dict, escritor) -> list:
    draw_id = plano["draw"]["draw_id"] if plano["draw"] else escritor.cria_sorteio(plano)
    out = []
    for it in plano["itens"]:
        if it.get("novo") and not it["participant_id"]:
            it["participant_id"] = escritor.cria_participante(it["display_name"])
        pa = it["participation_id"] or escritor.cria_participacao(
            it["participant_id"], plano["pool_id"], draw_id, cotas_da_entrada(it["entrada"], op.preco_cota_cents()))
        res = op.registra_contribuicao(requisicao_de_contribuicao(it, pa, plano["operador"]), escritor.pg)
        out.append({"name": it["display_name"], "participation_id": pa, **res})
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description="Abre um sorteio do Powerball no banco (server-side)")
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--operator", default=os.environ.get("GITHUB_ACTOR", ""))
    ap.add_argument("--apply", action="store_true", help="sem esta flag o padrao e dry-run")
    a = ap.parse_args(argv)

    try:
        operador = a.operator.strip()
        op._require(operador, "operator (identidade do operador) e obrigatorio")
        m = valida_manifesto(json.load(open(a.manifest, encoding="utf-8")))
        from powerball_payment_writer import SupabasePaymentWriter  # import tardio: so o runner o tem
        from powerball_payment_writer import OperatorError as ErroDoEscritor
        escritor = SupabaseDrawWriter(SupabasePaymentWriter())
        plano = planeja(m, escritor.le(), operador)
    except (OperatorError, OSError, json.JSONDecodeError) as ex:
        print(f"REJECTED: {ex}")
        return 2

    print(resumo(plano))
    if not a.apply:
        print("DRY RUN — nada foi gravado. Repita com --apply para executar.")
        return 0

    try:
        resultado = aplica(plano, escritor)
    except (OperatorError, ErroDoEscritor) as ex:
        print(f"FALHOU NO MEIO: {ex}\nReexecutar e seguro: o que ja foi gravado e reconhecido.")
        return 1
    for r in resultado:
        cotas = f" cotas {r['cotas']['de']}->{r['cotas']['para']}" if r.get("cotas") else ""
        print(f"  {r['name']:<28} {'GRAVADO' if r.get('applied') else 'ja existia'} "
              f"participacao {r['participation_id'][:8]}… txn {r['transaction_id'][:8]}…{cotas}")
    print(f"APPLIED — {sum(1 for r in resultado if r.get('applied'))} nova(s), "
          f"{sum(1 for r in resultado if r.get('already'))} ja existente(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
