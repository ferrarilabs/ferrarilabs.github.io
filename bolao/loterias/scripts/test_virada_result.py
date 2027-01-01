#!/usr/bin/env python3
"""
Mega da Virada (parte 3): registro do resultado com duas fontes ou colado, prêmio em reais,
liquidação no livro em reais e divisão por cota.

Tudo hermético: as fontes (espelho da API da Caixa e g1) são respostas SINTÉTICAS injetadas, os
livros são temporários e o data.js é uma cópia com bilhetes sintéticos. O resultado e o rateio
usados são os PÚBLICOS da Virada 2025 (concurso 2955), só para ter valores realistas.

Uso: python3 bolao/loterias/scripts/test_virada_result.py
"""
import argparse
import copy
import io
import json
import os
import re
import sys
import tempfile
from contextlib import redirect_stdout
from datetime import datetime, timezone
from itertools import combinations
from pathlib import Path

os.environ.setdefault("BOLAO_TEST_RUN", "1")
AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import megasena_virada as V  # noqa: E402
import register_virada_result as R  # noqa: E402
import settle_draw as SD  # noqa: E402

falhas = []


def checa(nome, cond, detalhe=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {detalhe}" if detalhe else ""))
    if not cond:
        falhas.append(nome)


def recusa(fn, trecho):
    try:
        fn()
    except V.ResultadoRecusado as e:
        return trecho in str(e)
    except Exception as e:  # noqa: BLE001
        return trecho in str(e)
    return False


NUMS = [9, 13, 21, 32, 33, 59]
RATEIO = {"6": 18189288109, "5": 1193142, "4": 21676}
APOSTAS_TXT = ["09-13-21-32-33-01-02", "09-13-21-32-40-41", "01-02-03-04-05-06", "01-02-03-04-05-06-07-08"]
ESPELHO = {"loteria": "megasena", "concurso": 3100, "data": "01/01/2027",
           "dezenas": ["09", "13", "21", "32", "33", "59"],
           "premiacoes": [{"descricao": "6 acertos", "faixa": 1, "ganhadores": 6, "valorPremio": 1.8189288109E8},
                          {"descricao": "5 acertos", "faixa": 2, "ganhadores": 3921, "valorPremio": 11931.42},
                          {"descricao": "4 acertos", "faixa": 3, "ganhadores": 308315, "valorPremio": 216.76}]}
G1_URL = "https://g1.globo.com/loterias/noticia/2027/01/01/mega-da-virada-concurso-3100-resultado.ghtml"
G1 = ("<html><h1>Mega da Virada 2026: concurso 3.100 tem seis ganhadores</h1>"
      "<p class='content-text__container'>Veja os números sorteados: 09 - 13 - 21 - 32 - 33 - 59</p>"
      "<p>6 acertos - 6 apostas ganhadoras: R$ 181.892.881,09</p>"
      "<p>5 acertos - 3.921 apostas ganhadoras: R$ 11.931,42</p>"
      "<p>4 acertos - 308.315 apostas ganhadoras: R$ 216,76</p></html>")
INDICE = f'<a href="{G1_URL}">resultado</a><a href="https://g1.globo.com/x/mega-sena-3100-pode-pagar.ghtml">x</a>'
DEPOIS = datetime(2027, 1, 1, 15, 0, tzinfo=timezone.utc)
ANTES = datetime(2027, 1, 1, 14, 5, tzinfo=timezone.utc)   # 11h05 de Brasília: dentro da carência


def fetcher(espelho=ESPELHO, g1=G1, indice=INDICE, falha=()):
    def f(url):
        if "espelho" in falha and "loteriascaixa" in url:
            raise OSError("fora do ar")
        if "g1" in falha and "g1.globo" in url:
            raise OSError("fora do ar")
        if "loteriascaixa" in url:
            return copy.deepcopy(espelho)
        if url == G1_URL:
            return g1
        if "g1.globo.com/loterias/mega-sena" in url:
            return indice
        raise OSError(f"url inesperada {url}")
    return f


def apostas():
    return [{"numbers": sorted(int(x) for x in t.split("-")), "serial": "SYNTH-1", "texto": t}
            for t in APOSTAS_TXT]


def forca_bruta(nums_aposta, sorteio, rateio):
    total = 0
    for c in combinations(nums_aposta, 6):
        k = len(set(c) & set(sorteio))
        if str(k) in rateio:
            total += rateio[str(k)] if k >= 4 else 0
    return total


# ── data.js sintético: o real, com bilhetes e financeBRL sintéticos na Virada ─────────────────
def data_js_sintetico(destino, finance_brl=True, serie_qtd=None, previous=None):
    s = R.DATA_JS.read_text(encoding="utf-8")
    i = s.index('id: "2027-01-01"')
    cabeca, bloco = s[:i], s[i:]
    # Os bilhetes e o financeBRL REAIS (quando a compra já entrou no data.js) saem: o teste monta
    # os seus, e misturar os dois daria uma conta que não é nem a real nem a sintética.
    bloco, n = re.subn(r"sharedTickets: \{.*?\n    \},", "sharedTickets: {\n      compradoPor: null,\n"
                       "      dataComprovante: null,\n      valorPorTicket: 6,\n      series: []\n    },",
                       bloco, count=1, flags=re.S)
    assert n == 1, "sharedTickets da Virada não encontrado no data.js"
    bloco = re.sub(r"    financeBRL: \{.*?\n    \},\n", "", bloco, count=1, flags=re.S)
    assert not re.search(r"^\s*financeBRL: \{", bloco, flags=re.M), "financeBRL real ficou no data.js sintético"
    # O resultado REAL (gravado depois do sorteio de 01/01/2027) também sai: o teste grava o seu.
    bloco = re.sub(r"    result: \{.*?\n    \},\n    profit:", "    result: null,\n    profit:", bloco, count=1, flags=re.S)
    assert re.search(r"^    result: null,$", bloco, flags=re.M), "resultado da Virada não ficou nulo no data.js sintético"
    serie = ("series: [{ serial: \"SYNTH-VIRADA-1\", qtd: %d, jogos: \"1–4\", valorTotal: 222, numeros: [%s] }]"
             % (serie_qtd or len(APOSTAS_TXT), ", ".join(json.dumps(t) for t in APOSTAS_TXT)))
    bloco = bloco.replace("series: []", serie, 1)
    # Participantes SINTÉTICOS além do organizador (nenhum nome real no repositório).
    bloco = bloco.replace("participants: [\n", "participants: [\n"
                          '      { name: "Participante Sintetico A", cotas: 2, valor: 20, metodo: "Zelle", data: "20/12/2026", '
                          'hora: "1:00:00 PM", status: "verificado", state: "NC" },\n'
                          '      { name: "Participante Sintetico B", cotas: 1, valor: 10, metodo: "Pix", data: "21/12/2026", '
                          'hora: "2:00:00 PM", status: "verificado", state: "NC" },\n', 1)
    if finance_brl:
        bloco = bloco.replace("    finance: {", "    financeBRL: { reaisDisponiveis: 230.50, cotacaoUsada: 5.4, "
                              "valorApostas: 222, sobra: 8.50, irRetido: null },\n\n    finance: {", 1)
    if previous:
        bloco = bloco.replace("previousDrawId: null", f'previousDrawId: "{previous}"', 1)
    Path(destino).write_text(cabeca + bloco, encoding="utf-8")
    return destino


def args(**kw):
    base = {"modo": "fontes", "dezenas": None, "rateio": None, "g1_url": None, "gravar": False,
            "data_js": None}
    base.update(kw)
    return argparse.Namespace(**base)


def roda(a, **kw):
    linhas = []
    cod, estado = R.executa(a, saida=linhas.append, **kw)
    return cod, estado, "\n".join(linhas)


def main():
    print("\nFONTES — leitura")
    e = V.le_espelho(ESPELHO, 3100, "01/01/2027")
    checa("espelho: dezenas e rateio em centavos exatos", e["numbers"] == NUMS and e["rateioCents"] == RATEIO,
          str(e["rateioCents"]))
    checa("espelho: concurso errado recusa (o espelho devolve o último quando o pedido não existe)",
          recusa(lambda: V.le_espelho({**ESPELHO, "concurso": 3099}, 3100, "01/01/2027"), "concurso"))
    checa("espelho: data errada recusa", recusa(lambda: V.le_espelho({**ESPELHO, "data": "31/12/2026"}, 3100, "01/01/2027"), "data"))
    checa("espelho: dezena repetida recusa",
          recusa(lambda: V.le_espelho({**ESPELHO, "dezenas": ["09"] * 6}, 3100, "01/01/2027"), "dezenas inválidas"))
    g = V.le_g1(G1, 3100)
    checa("g1: dezenas e rateio", g["numbers"] == NUMS and g["rateioCents"] == RATEIO, str(g["rateioCents"]))
    checa("g1: matéria de outro concurso recusa", recusa(lambda: V.le_g1(G1.replace("3.100", "3.099"), 3100), "não cita"))
    g0 = V.le_g1(G1.replace("6 acertos - 6 apostas ganhadoras: R$ 181.892.881,09", "6 acertos - Não houve acertador"), 3100)
    checa("g1: 'não houve acertador' vira zero ganhador", g0["rateioCents"]["6"] == 0 and g0["ganhadores"]["6"] == 0)
    gsem = V.le_g1(G1.replace("<p>4 acertos - 308.315 apostas ganhadoras: R$ 216,76</p>", ""), 3100)
    checa("g1: faixa não citada fica de fora (não vira zero)", "4" not in gsem["rateioCents"])
    checa("g1: achar a matéria no índice ignora 'pode pagar'", V.acha_materia_g1(3100, fetcher()) == G1_URL)
    c = V.le_colado("09, 13 21-32 33 59", "6=181.892.881,09; 5=11931,42;4=R$ 216,76", 3100)
    checa("colado: dezenas e rateio em qualquer formato razoável", c["numbers"] == NUMS and c["rateioCents"] == RATEIO)
    checa("colado: 5 dezenas recusa", recusa(lambda: V.le_colado("09 13 21 32 33", "4=1", 3100), "6"))

    print("\nCONCORDÂNCIA")
    A = apostas()
    r = V.concilia([e, g], A)
    checa("duas fontes iguais -> DUAS_FONTES", r["verificacao"] == "DUAS_FONTES" and r["numbers"] == NUMS)
    checa("dezena diferente recusa",
          recusa(lambda: V.concilia([e, {**g, "numbers": [9, 13, 21, 32, 33, 60]}], A), "DIVERGENCIA_DE_DEZENAS"))
    g_quina = copy.deepcopy(g); g_quina["rateioCents"]["5"] += 1
    checa("rateio 1 centavo diferente numa faixa acertada recusa",
          recusa(lambda: V.concilia([e, g_quina], A), "DIVERGENCIA_DE_RATEIO"))
    checa("uma fonte só recusa", recusa(lambda: V.concilia([e], A), "FONTE_UNICA"))
    g_sem_quina = copy.deepcopy(g); del g_sem_quina["rateioCents"]["5"]
    checa("faixa acertada com valor em uma fonte só recusa",
          recusa(lambda: V.concilia([e, g_sem_quina], A), "RATEIO_EM_UMA_FONTE"))
    checa("colado sem fonte nenhuma vale, com procedência explícita",
          V.concilia([], A, c)["verificacao"] == "COLADO_PELO_ORGANIZADOR")
    checa("colado contra fonte que discorda recusa",
          recusa(lambda: V.concilia([e], A, {**c, "numbers": [1, 2, 3, 4, 5, 6]}), "DIVERGENCIA_DE_DEZENAS"))
    c_sem = copy.deepcopy(c); del c_sem["rateioCents"]["5"]
    checa("colado sem rateio de faixa acertada recusa", recusa(lambda: V.concilia([], A, c_sem), "RATEIO_AUSENTE"))

    print("\nPRÊMIO (reais, rateio oficial)")
    pr = V.premio(A, r)
    esperado = sum(forca_bruta(a["numbers"], NUMS, RATEIO) for a in A)
    checa("motor = força bruta sobre todas as combinações de 6", pr["totalCents"] == esperado == 2516340,
          f"{pr['totalCents']} / {esperado}")
    checa("aposta de 7 com 5 acertos = 2 quinas + 5 quadras", pr["linhas"][0]["label"] == "2 Quinas + 5 Quadras",
          pr["linhas"][0]["label"])
    checa("custo: C(n,6) × R$ 6,00 (7 números = R$ 42, 8 = R$ 168)",
          V.custo_aposta_centavos(7) == 4200 and V.custo_aposta_centavos(8) == 16800 and V.custo_das_apostas(A) == 22200)
    checa("aposta de 21 números recusa", recusa(lambda: V.custo_aposta_centavos(21), "APOSTA_INVALIDA"))
    checa("hash muda se o rateio muda", V.hash_resultado(r) != V.hash_resultado({**r, "rateioCents": {**RATEIO, "4": 1}}))

    with tempfile.TemporaryDirectory() as tmp:
        print("\nREGISTRO (register_virada_result.executa, data.js sintético)")
        dj = data_js_sintetico(Path(tmp) / "data.js")
        original = dj.read_text(encoding="utf-8")
        cod, est, out = roda(args(data_js=str(dj)), fetcher=fetcher(), agora=ANTES)
        checa("antes do sorteio + 10 min: nada", est == "DRAW_NOT_OCCURRED" and cod != 0, est)
        cod, est, out = roda(args(data_js=str(dj)), fetcher=fetcher(), agora=DEPOIS)
        checa("ensaio com duas fontes: OK e NADA escrito", est == "DRY_RUN_OK" and dj.read_text(encoding="utf-8") == original, est)
        checa("ensaio mostra o prêmio em reais", "R$ 25.163,40" in out, out[-300:])
        cod, est, out = roda(args(data_js=str(dj)), fetcher=fetcher(falha=("g1",)), agora=DEPOIS)
        checa("g1 fora do ar: recusa (fonte única)", est == "SOURCES_DISAGREE_OR_MISSING" and cod != 0, est)
        esp_div = copy.deepcopy(ESPELHO); esp_div["dezenas"][5] = "60"
        cod, est, out = roda(args(data_js=str(dj), gravar=True), fetcher=fetcher(espelho=esp_div), agora=DEPOIS)
        checa("fontes divergentes com --gravar: recusa e data.js intacto",
              est == "SOURCES_DISAGREE_OR_MISSING" and dj.read_text(encoding="utf-8") == original, est)
        cod, est, out = roda(args(data_js=str(dj), modo="colado", dezenas="09 13 21 32 33 59",
                                  rateio="6=181892881,09;5=11931,40;4=216,76", gravar=True),
                             fetcher=fetcher(), agora=DEPOIS)
        checa("colado que contradiz a fonte (quina 2 centavos menor): recusa", est == "SOURCES_DISAGREE_OR_MISSING", est)
        cod, est, out = roda(args(data_js=str(dj), gravar=True), fetcher=fetcher(), agora=DEPOIS)
        checa("duas fontes + --gravar: RECORDED", est == "RECORDED" and cod == 0, est)
        d = next(x for x in R.carrega_draws(dj) if x["id"] == "2027-01-01")
        res = d["result"]
        checa("data.js: dezenas, rateio em reais, prêmio, procedência",
              res["numbers"] == NUMS and res["rateio"] == {"6": 181892881.09, "5": 11931.42, "4": 216.76}
              and res["premiosGanhos"] == 25163.4 and res["verificacao"] == "DUAS_FONTES"
              and res["special"] is None and res["concurso"] == 3100, json.dumps(res)[:200])
        checa("data.js: o resto do arquivo é byte a byte o mesmo",
              dj.read_text(encoding="utf-8").replace(V.literal_resultado(r, pr, res["checkedAt"]), "result: null") == original)
        cod, est, out = roda(args(data_js=str(dj), gravar=True), fetcher=fetcher(), agora=DEPOIS)
        checa("rodar de novo: ALREADY_RECORDED, nada muda", est == "ALREADY_RECORDED" and cod == 0, est)
        cod, est, out = roda(args(data_js=str(dj), modo="colado", dezenas="01 02 03 04 05 06",
                                  rateio="6=1;5=1;4=1", gravar=True), fetcher=fetcher(falha=("g1", "espelho")), agora=DEPOIS)
        checa("resultado diferente sobre um gravado: RESULT_CONFLICT", est == "RESULT_CONFLICT" and cod != 0, est)

        dj2 = data_js_sintetico(Path(tmp) / "data2.js")
        cod, est, out = roda(args(data_js=str(dj2), modo="colado", dezenas="59 33 32 21 13 09",
                                  rateio="6=181892881,09;5=11931,42;4=216,76", gravar=True),
                             fetcher=fetcher(falha=("g1", "espelho")), agora=DEPOIS)
        d2 = next(x for x in R.carrega_draws(dj2) if x["id"] == "2027-01-01")
        checa("colado sem fonte: grava com procedência COLADO_PELO_ORGANIZADOR",
              est == "RECORDED" and d2["result"]["verificacao"] == "COLADO_PELO_ORGANIZADOR", est)
        dj3 = data_js_sintetico(Path(tmp) / "data3.js", serie_qtd=5)
        cod, est, out = roda(args(data_js=str(dj3)), fetcher=fetcher(), agora=DEPOIS)
        checa("serial com qtd diferente das apostas cadastradas: recusa", est == "TICKETS_INVALID", est)

        print("\nLIQUIDAÇÃO (livros temporários)")
        usd, brl = str(Path(tmp) / "usd.jsonl"), str(Path(tmp) / "brl.jsonl")
        rel = V.liquida_virada(d, usd, brl)
        tipos = sorted((g["livro"], g["type"]) for g in rel["gravados"])
        checa("dólar: CONTRIBUTION + CARRYOVER_OUT; reais: CARRYOVER_IN + TICKET_PURCHASE + PRIZE_CREDIT",
              tipos == sorted([("USD", "CONTRIBUTION"), ("USD", "CARRYOVER_OUT"), ("BRL", "CARRYOVER_IN"),
                               ("BRL", "TICKET_PURCHASE"), ("BRL", "PRIZE_CREDIT")]), str(tipos))
        checa("livro em dólar: a Virada soma ZERO (não vira caixa americano)", V.L.saldo(usd) == 0, str(V.L.saldo(usd)))
        checa("livro em reais: 230,50 − 222,00 + 25.163,40 = 25.171,90", V.saldo_brl("2027-01-01", brl) == 2517190,
              V.brl(V.saldo_brl("2027-01-01", brl)))
        rel2 = V.liquida_virada(d, usd, brl)
        checa("reliquidar grava zero", not rel2["gravados"] and len(rel2["ja_existiam"]) == 5)
        d_ir = copy.deepcopy(d); d_ir["financeBRL"]["irRetido"] = 7.5
        V.liquida_virada(d_ir, usd, brl)
        checa("IR retido registrado pelo organizador entra como ajuste negativo",
              V.saldo_brl("2027-01-01", brl) == 2517190 - 750)
        d_mal = copy.deepcopy(d); d_mal["financeBRL"]["valorApostas"] = 216
        checa("valorApostas diferente de C(n,6)×R$6: recusa", recusa(lambda: V.liquida_virada(d_mal, usd, brl), "FINANCE_BRL_NAO_CONFERE"))
        d_sobra = copy.deepcopy(d); d_sobra["financeBRL"]["sobra"] = 8.49
        checa("sobra que não fecha: recusa", recusa(lambda: V.liquida_virada(d_sobra, usd, brl), "FINANCE_BRL_NAO_CONFERE"))
        d_sem = copy.deepcopy(d); d_sem.pop("financeBRL")
        checa("sem financeBRL: recusa", recusa(lambda: V.liquida_virada(d_sem, usd, brl), "FINANCE_BRL_AUSENTE"))
        d_prem = copy.deepcopy(d); d_prem["result"]["premiosGanhos"] = 25163.39
        checa("prêmio do data.js 1 centavo diferente do motor: recusa",
              recusa(lambda: V.liquida_virada(d_prem, Path(tmp) / "u2", Path(tmp) / "b2"), "PREMIO_DIVERGENTE"))
        d_prev = copy.deepcopy(d); d_prev["previousDrawId"] = "2026-12-08"
        checa("Virada dentro da corrente de crédito em dólar: recusa",
              recusa(lambda: V.liquida_virada(d_prev, Path(tmp) / "u3", Path(tmp) / "b3"), "FORA da corrente"))
        checa("settle_draw.liquida nunca liquida a Virada pelas pernas em dólar",
              recusa(lambda: SD.liquida(d, None, ledger=Path(tmp) / "u4", verificar_ao_vivo=False), "MEGASENA_USA_LIQUIDACAO_PROPRIA"))

        print("\nDIVISÃO POR COTA E PTAX")
        ps = [{"name": "Participante A", "cotas": 2}, {"name": "Participante B", "cotas": 1}]
        div = V.divisao_por_cota(1000, ps)
        checa("R$ 10,00 por 3 cotas = R$ 3,33 por cota e 1 centavo de resto (não inventado)",
              div["porCotaCents"] == 333 and div["restoCents"] == 1
              and [x["cents"] for x in div["porParticipante"]] == [666, 333], str(div))
        # Sorteio real de 2027-01-01 depois da correcao de cotas (2026-12-20): 10 pessoas com 1 cota
        # e Amanda Quaresma com 3 (US$30) = 13 cotas. Antes da correcao o banco dizia 11 cotas e ela
        # levaria 1/11 em vez de 3/13.
        virada = [{"name": f"Participante {i}", "cotas": 1} for i in range(1, 11)]
        virada.append({"name": "Amanda Quaresma", "cotas": 3})
        div = V.divisao_por_cota(1300000, virada)
        amanda = next(x for x in div["porParticipante"] if x["name"] == "Amanda Quaresma")
        checa("Virada 2027-01-01: 13 cotas; Amanda (3 cotas) leva 3/13 do saldo e cada um dos outros 1/13",
              div["cotas"] == 13 and div["porCotaCents"] == 100000 and div["restoCents"] == 0
              and amanda["cents"] * 13 == 1300000 * 3
              and all(x["cents"] == 100000 for x in div["porParticipante"] if x["name"] != "Amanda Quaresma"),
              str(div))
        div = V.divisao_por_cota(2517191, virada)
        amanda = next(x for x in div["porParticipante"] if x["name"] == "Amanda Quaresma")
        checa("Virada 2027-01-01 com saldo que nao divide: Amanda = 3 x por cota, resto < 13 centavos guardado",
              div["porCotaCents"] == 2517191 // 13 and amanda["cents"] == 3 * (2517191 // 13)
              and div["restoCents"] == 2517191 % 13 > 0
              and sum(x["cents"] for x in div["porParticipante"]) + div["restoCents"] == 2517191, str(div))
        div_bug = V.divisao_por_cota(1300000, virada[:10] + [{"name": "Amanda Quaresma", "cotas": 1}])
        checa("controle: com o bug (cotas 1) eram 11 cotas e ela levaria 1/11 — a divisao muda de verdade",
              div_bug["cotas"] == 11 and div_bug["porParticipante"][-1]["cents"] != amanda["cents"])
        sim = V.simula_ptax(54321, "2027-01-04", fetcher=lambda u: {"value": [
            {"cotacaoCompra": 5.43, "cotacaoVenda": 5.4321, "dataHoraCotacao": "2027-01-04 13:00"}]})
        checa("simulação PTAX: R$ 543,21 / 5,4321 = US$ 100,00 (só mostra)", sim["usdCents"] == 10000, str(sim))

        print("\nsettle_draw.py --draw 2027-01-01 (dry-run e real, livros temporários)")
        dj_s = data_js_sintetico(Path(tmp) / "data_s.js")
        roda(args(data_js=str(dj_s), gravar=True), fetcher=fetcher(), agora=DEPOIS)
        usd_s, brl_s = Path(tmp) / "usd_s.jsonl", Path(tmp) / "brl_s.jsonl"
        buf = io.StringIO()
        sys.argv = ["settle_draw.py", "--draw", "2027-01-01", "--data-js", str(dj_s), "--ledger", str(usd_s),
                    "--ledger-brl", str(brl_s), "--dry-run"]
        with redirect_stdout(buf):
            rc = SD.main()
        checa("dry-run: SETTLE_STATUS = DRY_RUN_OK e nenhum livro criado",
              rc == 0 and "DRY_RUN_OK" in buf.getvalue() and not usd_s.exists() and not brl_s.exists(), buf.getvalue()[-200:])
        checa("dry-run mostra o saldo e a divisão por cota", "SALDO EM REAIS DA VIRADA" in buf.getvalue()
              and "por cota" in buf.getvalue())
        buf = io.StringIO()
        sys.argv = sys.argv[:-1]
        with redirect_stdout(buf):
            rc = SD.main()
        checa("real: SETTLED e livro em reais gravado", rc == 0 and "SETTLED" in buf.getvalue()
              and V.saldo_brl("2027-01-01", brl_s) == 2517190)
        dj_n = data_js_sintetico(Path(tmp) / "data_n.js", finance_brl=False)
        buf = io.StringIO()
        sys.argv = ["settle_draw.py", "--draw", "2027-01-01", "--data-js", str(dj_n), "--ledger", str(Path(tmp) / "x"),
                    "--ledger-brl", str(Path(tmp) / "y"), "--dry-run"]
        with redirect_stdout(buf):
            rc = SD.main()
        checa("sem financeBRL: REFUSED com código != 0", rc != 0 and "REFUSED" in buf.getvalue())

    print("\n" + "=" * 78)
    if falhas:
        print(f"VIRADA_RESULT = FALHOU ({len(falhas)})")
        for f in falhas:
            print(f"    - {f}")
        sys.exit(1)
    print("VIRADA_RESULT = PASS")


if __name__ == "__main__":
    main()
