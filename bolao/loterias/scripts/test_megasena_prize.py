#!/usr/bin/env python3
"""
Motor de prêmio de RATEIO (Mega-Sena / Mega da Virada) — `lottery_core.premio_parimutuel`.

O que este teste prende:

  1. A contagem de faixas de uma aposta de n números é combinatória: C(k, j) · C(n − k, 6 − j).
     Os casos de 7, 8 e 10 números conferem com a tabela de desdobramento que a própria Caixa
     publica (ex.: 8 números com a sena = 1 sena + 12 quinas + 15 quadras).
  2. O valor vem do RATEIO OFICIAL por ganhador; faixa premiada sem rateio LEVANTA — nada de zero
     nem de estimativa.
  3. Aposta inválida (repetido, fora de 1-60, menos de 6 ou mais de 20 números) é recusada.
  4. Os jogos americanos continuam exatamente como antes (o despacho só olha `pariMutuel`).

A política aqui é SINTÉTICA de propósito: o teste prende a matemática, não preço nem data, que vêm
da fonte oficial e moram em lottery_policy.json.

Uso: python3 bolao/loterias/scripts/test_megasena_prize.py
"""
import copy
import sys
from math import comb
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lottery_core as L  # noqa: E402

falhas = []


def checa(nome, cond, detalhe=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {detalhe}" if detalhe else ""))
    if not cond:
        falhas.append(nome)


def levanta(fn, trecho):
    try:
        fn()
    except Exception as e:  # noqa: BLE001 — o teste é justamente sobre a mensagem
        return trecho in str(e)
    return False


BASE = L.carrega_config()
CFG = copy.deepcopy(BASE)
CFG["specialGames"] = {"megasena": {
    "label": "Mega-Sena (teste)", "pariMutuel": True, "currency": "BRL", "matrixVerified": True,
    "pick": 6, "mainRange": [1, 60], "betSizeRange": [6, 20],
    "tiers": [
        {"hits": 6, "label": "Sena", "plural": "Senas", "jackpot": True},
        {"hits": 5, "label": "Quina", "plural": "Quinas"},
        {"hits": 4, "label": "Quadra", "plural": "Quadras"},
    ],
}}
RES = {"numbers": [4, 15, 23, 38, 41, 59],
       "prizesByHits": {"6": 10_000_000_00, "5": 50_000_00, "4": 1_000_00}}


def p(nums, res=RES):
    return L.premio_da_aposta("megasena", {"numbers": nums}, res, CFG)


print("\nMOTOR DE RATEIO — Mega-Sena\n")

print("1. aposta simples (6 números)")
r = p([4, 15, 23, 38, 41, 59])
checa("6 acertos = 1 Sena, valor do rateio", r and r["label"] == "1 Sena" and r["amountCents"] == 10_000_000_00
      and r["jackpot"] is True and r["currency"] == "BRL", str(r))
r = p([4, 15, 23, 38, 41, 1])
checa("5 acertos = 1 Quina", r and r["label"] == "1 Quina" and r["amountCents"] == 50_000_00, str(r))
r = p([4, 15, 23, 38, 2, 1])
checa("4 acertos = 1 Quadra", r and r["label"] == "1 Quadra" and r["amountCents"] == 1_000_00, str(r))
checa("3 acertos = nada", p([4, 15, 23, 3, 2, 1]) is None)

print("\n2. apostas múltiplas: tabela de desdobramento da Caixa")
r = p([4, 15, 23, 38, 41, 59, 1])
checa("7 números com a sena = 1 Sena + 6 Quinas",
      r["label"] == "1 Sena + 6 Quinas" and r["amountCents"] == 10_000_000_00 + 6 * 50_000_00, str(r))
r = p([4, 15, 23, 38, 41, 1, 2])
checa("7 números com 5 acertos = 2 Quinas + 5 Quadras",
      r["label"] == "2 Quinas + 5 Quadras" and r["amountCents"] == 2 * 50_000_00 + 5 * 1_000_00, str(r))
r = p([4, 15, 23, 38, 41, 59, 1, 2])
checa("8 números com a sena = 1 Sena + 12 Quinas + 15 Quadras",
      r["label"] == "1 Sena + 12 Quinas + 15 Quadras", str(r))
r = p([4, 15, 23, 38, 1, 2, 3, 5, 6, 7])
checa("10 números com 4 acertos = 15 Quadras", r["label"] == "15 Quadras" and r["amountCents"] == 15 * 1_000_00, str(r))
fora = [x for x in range(1, 61) if x not in RES["numbers"]][:15]
r = p(fora + [15, 23, 38, 41, 59])  # 20 números: 15 não sorteados + 5 sorteados (sem o 4)
checa("20 números com 5 acertos: contagem combinatória",
      r["label"] == f"{comb(5,5)*comb(15,1)} Quinas + {comb(5,4)*comb(15,2)} Quadras", str(r))

print("\n3. prova da fórmula contra força bruta (todas as combinações de 6)")
from itertools import combinations  # noqa: E402
import random  # noqa: E402
rnd = random.Random(20261231)
ok = True
for _ in range(300):
    n = rnd.randint(6, 12)
    aposta = rnd.sample(range(1, 61), n)
    esperado = {6: 0, 5: 0, 4: 0}
    for c in combinations(aposta, 6):
        h = len(set(c) & set(RES["numbers"]))
        if h in esperado:
            esperado[h] += 1
    total = sum(esperado[j] * RES["prizesByHits"][str(j)] for j in esperado)
    r = p(aposta)
    got = r["amountCents"] if r else 0
    if got != total:
        ok = False
        print("    divergiu:", aposta, esperado, r)
        break
checa("300 apostas aleatórias de 6 a 12 números = força bruta", ok)

print("\n4. rateio oficial é obrigatório")
sem_quina = {"numbers": RES["numbers"], "prizesByHits": {"6": 1, "4": 1}}
checa("quina premiada sem rateio levanta RATEIO_AUSENTE",
      levanta(lambda: p([4, 15, 23, 38, 41, 1], sem_quina), "RATEIO_AUSENTE"))
checa("faixa NÃO premiada não exige rateio", p([4, 15, 23, 3, 2, 1], sem_quina) is None)

print("\n5. aposta inválida é recusada")
checa("número repetido", levanta(lambda: p([4, 4, 23, 38, 41, 59]), "APOSTA_INVALIDA"))
checa("fora de 1-60", levanta(lambda: p([4, 15, 23, 38, 41, 61]), "APOSTA_INVALIDA"))
checa("5 números", levanta(lambda: p([4, 15, 23, 38, 41]), "APOSTA_INVALIDA"))
checa("21 números", levanta(lambda: p(list(range(1, 22))), "APOSTA_INVALIDA"))
checa("resultado com repetido", levanta(lambda: p([1, 2, 3, 4, 5, 6], {"numbers": [1, 1, 2, 3, 4, 5]}),
                                        "RESULTADO_INVALIDO"))

print("\n6. jogos americanos intactos e jogo desconhecido recusado")
mm = L.config_do_jogo("megamillions", CFG)
checa("megamillions continua em games", mm is BASE["games"]["megamillions"] or mm == BASE["games"]["megamillions"])
checa("jogo inexistente levanta JOGO_DESCONHECIDO",
      levanta(lambda: L.config_do_jogo("quina", CFG), "JOGO_DESCONHECIDO"))
checa("specialGames não entra na lista de jogos medidos", "megasena" not in CFG["games"])

print("\n7. dólar comercial (PTAX), para quando o grupo decidir converter")
import lottery_sources as S  # noqa: E402
api = {"value": [{"cotacaoCompra": 5.772, "cotacaoVenda": 5.7726, "dataHoraCotacao": "2026-12-08 13:05:25"}]}
q = S.interpreta_ptax(api, "2026-12-08")
checa("lê compra e venda do Banco Central", q["compra"] == 5.772 and q["venda"] == 5.7726, str(q))
checa("dia sem PTAX (fim de semana/feriado) levanta, não cai para outro dia",
      levanta(lambda: S.interpreta_ptax({"value": []}, "2026-12-06"), "PTAX_INDISPONIVEL"))
checa("cotação absurda levanta", levanta(lambda: S.interpreta_ptax(
    {"value": [{"cotacaoCompra": 57.7, "cotacaoVenda": 57.8}]}, "2026-12-08"), "PTAX_ABSURDA"))
checa("compra maior que venda levanta", levanta(lambda: S.interpreta_ptax(
    {"value": [{"cotacaoCompra": 5.9, "cotacaoVenda": 5.8}]}, "2026-12-08"), "PTAX_ABSURDA"))
checa("URL monta a data no formato do Banco Central (MM-DD-AAAA)",
      "'12-08-2026'" in S.PTAX_URL.format(data="12-08-2026"))
checa("livro em reais é OUTRO arquivo", L.LEDGER_BRL != L.LEDGER and L.LEDGER_BRL.name == "lottery_ledger_brl.jsonl")

print("\n" + "=" * 78)
if falhas:
    print(f"MEGASENA_PRIZE = FALHOU ({len(falhas)})")
    for f in falhas:
        print(f"    - {f}")
    sys.exit(1)
print("MEGASENA_PRIZE = PASS")
