#!/usr/bin/env python3
"""
Estado do ciclo de vida das loterias — o motor CONECTADO ao produto.

═══ O QUE ISTO FECHA ════════════════════════════════════════════════════════════════════════════

Existiam a política, o motor de prêmio e o livro-razão, e nada que os ligasse ao que o
participante vê. "Motor pronto, não conectado" é uma forma cara de não ter feito: a regra de
US$500M morava num arquivo de configuração que nenhuma tela lia, então na prática quem decidia
abrir bolão continuava sendo a memória de alguém.

Este módulo produz UM documento — `lottery_status.json` — que é a resposta completa a "e agora?":

    cada jogo:  jackpot anunciado, cash, próximo sorteio, ELEGÍVEL ou não, e por quê
    o próximo:  o jogo escolhido pela política, ou NENHUM
    o caixa:    prêmio do último sorteio e carryover disponível, DERIVADOS do livro-razão
    o sorteio:  em que ponto do ciclo ele está

A UI e o e-mail leem ESTE arquivo. Duas telas calculando elegibilidade por conta própria é como
se cria a divergência entre o que o site diz e o que o sistema faz.

═══ O CICLO ═════════════════════════════════════════════════════════════════════════════════════

    CLOSED ──▶ ELIGIBLE ──▶ OPEN ──▶ LOCKED ──▶ AWAITING_RESULT ──▶ SETTLED ──▶ CARRYOVER
              (automático)  (op.)   (automático)   (automático)     (automático)

O que é AUTOMÁTICO: medir jackpot, decidir elegibilidade, travar na hora do sorteio, esperar
resultado, liquidar, e levar o saldo adiante.

O que NÃO é: GASTAR. Não existe função de compra neste módulo, nem credencial de pagamento, nem
cliente HTTP que fale com meio de pagamento. A transição para OPEN — que é onde dinheiro passa a
ser recolhido — é declarada pelo operador. O sistema RECOMENDA; quem paga decide.
"""

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parents[2]
sys.path.insert(0, str(AQUI))

import lottery_core as L      # noqa: E402
import lottery_sources as S   # noqa: E402

SAIDA = RAIZ / "bolao" / "loterias" / "config" / "lottery_status.json"


# ═══ JANELA PÓS-SORTEIO (2026-12-09) ═════════════════════════════════════════════════════════
#
# Às 23:11 ET de 08/12 o status gravou a Mega Millions de 11/12 com US$820M, ELEGÍVEL. O jackpot
# de 08/12 tinha saído e o oficial do sorteio seguinte era US$50M; a API da megamillions.com só
# atualizou o objeto `Jackpot` às 00:06 ET, uma hora depois de publicar os números. Nessa hora a
# data do próximo sorteio já estava no futuro, então a guarda do sorteio passado deixava passar.
#
# Logo depois de um sorteio, nenhuma fonte sabe ainda se o jackpot saiu: o número anunciado é o
# de antes do sorteio. Nessa janela o jogo fica NÃO MEDIDO (UNKNOWN), que não autoriza nem nega
# nada, em vez de um número que parece certo.
JANELA_POS_SORTEIO = timedelta(hours=6)
_DIAS = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4,
         "saturday": 5, "sunday": 6}


def ultimo_sorteio(cfg_jogo, agora):
    """Instante (UTC) do sorteio mais recente do jogo até `agora`, pelo calendário da política."""
    hh, mm = (int(x) for x in cfg_jogo["drawTimeEt"].split(":"))
    dias = {_DIAS[d] for d in cfg_jogo["drawDays"]}
    local = agora.astimezone(S.FUSO_SORTEIO)
    for n in range(8):
        dia = (local - timedelta(days=n)).date()
        if dia.weekday() not in dias:
            continue
        inst = datetime(dia.year, dia.month, dia.day, hh, mm, tzinfo=S.FUSO_SORTEIO)
        if inst <= local:
            return inst.astimezone(timezone.utc)
    return None


def em_atualizacao(cfg_jogo, agora):
    """True se `agora` cai na janela em que o jackpot do próximo sorteio ainda não é confiável."""
    ult = ultimo_sorteio(cfg_jogo, agora)
    return ult is not None and agora < ult + JANELA_POS_SORTEIO


def mede_jogos(cfg, fetcher=None, agora=None):
    """
    Jackpot corrente de cada jogo, com procedência. Falha de UM jogo não derruba o outro.

    Um erro de rede na Mega Millions não pode apagar a medição da Powerball do documento: a UI
    ficaria sem saber de nenhum dos dois por causa de um. Cada jogo carrega o próprio erro.
    """
    jogos = {}
    for jogo in cfg["games"]:
        try:
            # A janela vale para toda leitura real. Com `fetcher` de teste e sem `agora`
            # explícito, o relógio de parede tornaria o teste instável perto de um sorteio.
            ref = agora or datetime.now(timezone.utc)
            if (fetcher is None or agora is not None) and em_atualizacao(cfg["games"][jogo], ref):
                raise S.ResultadoInvalido(
                    "JACKPOT_EM_ATUALIZACAO: sorteio de "
                    f"{ultimo_sorteio(cfg['games'][jogo], ref).isoformat()} há menos de "
                    f"{int(JANELA_POS_SORTEIO.total_seconds() // 3600)}h; a fonte ainda pode "
                    "anunciar o jackpot de antes do sorteio")
            # Precedência oficial -> NC, a MESMA dos resultados. powerball.com devolve a casca
            # sem conteúdo em cerca de metade das requisições; sem a secundária, metade das
            # leituras concluía "não medido" para uma fonte que estava no ar.
            j, tentativas = S.jackpot_pronto(jogo, agora=agora, fetcher=fetcher)
            if j is None:
                raise S.ResultadoInvalido(
                    "; ".join(f"{t['source']}: {t.get('motivo', 'ok')}" for t in tentativas))
            jogos[jogo] = {
                "game": jogo,
                "label": cfg["games"][jogo]["label"],
                "advertisedAnnuityCents": j["advertisedAnnuityCents"],
                "cashValueCents": j.get("cashValueCents"),
                # DATA DE CALENDÁRIO NO LESTE — a identidade do sorteio. O instante fica em
                # `nextDrawAt`; misturar os dois foi o defeito que exibia a Powerball um dia
                # à frente e corrompia o desempate por "sorteio mais cedo".
                "nextDrawDate": j.get("nextDrawDate"),
                "nextDrawAt": j.get("nextDrawAt"),
                "source": j.get("source"),
                "verificationState": j.get("verificationState"),
                "fetchedAt": j.get("fetchedAt"),
                "sourceHash": j.get("sourceHash"),
                "eligible": L.elegivel(j["advertisedAnnuityCents"], cfg),
                "state": L.estado_do_jogo(j["advertisedAnnuityCents"], cfg),
                "error": None,
            }
        except Exception as e:  # noqa: BLE001
            # `eligible: False` com erro NÃO é o mesmo que "medi e não qualifica". A UI precisa
            # distinguir: um jogo que não pôde ser medido não autoriza nem nega nada.
            jogos[jogo] = {"game": jogo, "label": cfg["games"][jogo]["label"],
                           "advertisedAnnuityCents": None, "cashValueCents": None,
                           "nextDrawDate": None, "eligible": False, "state": "UNKNOWN",
                           "error": f"{type(e).__name__}: {e}"[:200]}
    return jogos


def escolhe(jogos, cfg):
    """O próximo pool segundo a política. Devolve o jogo escolhido ou None."""
    candidatos = [{"game": g["game"], "jackpotCents": g["advertisedAnnuityCents"],
                   "drawDate": g["nextDrawDate"] or "9999-12-31"}
                  for g in jogos.values()
                  if g["eligible"] and g["advertisedAnnuityCents"] is not None]
    return L.escolhe_proximo_pool(candidatos, cfg)


def estado_do_sorteio(draw, agora=None):
    """
    Em que ponto do ciclo este sorteio está. Derivado do que está gravado, nunca declarado.

    Um campo `status` escrito à mão em `data.js` diverge do fato assim que alguém esquece de
    atualizá-lo — e "planejamento" é o que ainda está lá no sorteio de 12/08, que já foi
    sorteado, pago e liquidado. Por isso o estado é CALCULADO.
    """
    agora = agora or datetime.now(timezone.utc)
    if not draw:
        return "CLOSED", "nenhum sorteio registrado"
    tem_resultado = bool((draw.get("result") or {}).get("numbers"))
    iso = (draw.get("drawing") or {}).get("drawDateIso")
    sorteou = False
    if iso:
        try:
            sorteou = datetime.fromisoformat(iso) <= agora
        except ValueError:
            sorteou = False
    if tem_resultado:
        return "SETTLED", "resultado oficial gravado e prêmio creditado"
    if sorteou:
        return "AWAITING_RESULT", "o sorteio já ocorreu; aguardando publicação oficial"
    # `open_next_draw.py` cria `sharedTickets` com `series: []`: o objeto existe desde a
    # abertura. O que trava as entradas e ter serie comprada, nao a chave existir.
    if (draw.get("sharedTickets") or {}).get("series"):
        return "LOCKED", "bilhetes comprados; entradas encerradas"
    if draw.get("participants"):
        return "OPEN", "recolhendo contribuições"
    return "ELIGIBLE", "pool aberto pela política, ainda sem participantes"


def monta(cfg=None, draws=None, fetcher=None, agora=None, ledger=None):
    cfg = cfg or L.carrega_config()
    agora = agora or datetime.now(timezone.utc)
    jogos = mede_jogos(cfg, fetcher=fetcher, agora=agora)
    escolhido = escolhe(jogos, cfg)

    if draws is None:
        import settle_draw as SD
        draws = SD.carrega_draws()
    ultimo = draws[-1] if draws else None
    ciclo, porque = estado_do_sorteio(ultimo, agora)

    ev = L.le_ledger(ledger)
    premios = [e for e in ev if e["type"] == "PRIZE_CREDIT"]
    limiar = int(cfg["threshold"]["minJackpotCents"])

    return {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "threshold": {
            "minJackpotCents": limiar,
            "comparison": cfg["threshold"]["comparison"],
            "basis": cfg["threshold"]["basis"],
            "label": "Novo bolão somente quando o jackpot anunciado ultrapassar US$500 milhões.",
        },
        "games": jogos,
        "nextPool": ({"game": escolhido["game"],
                      "label": cfg["games"][escolhido["game"]]["label"],
                      "jackpotCents": escolhido["jackpotCents"],
                      "drawDate": escolhido["drawDate"]} if escolhido else None),
        "funds": {
            # Tudo DERIVADO do extrato. Não existe saldo guardado que possa divergir.
            "lastDrawWinningsCents": premios[-1]["amountCents"] if premios else 0,
            "lastDrawId": premios[-1].get("poolId") if premios else None,
            # Sem as reservas de ganhadores: esse dinheiro tem dono (ver lottery_core.reservas).
            "carryoverAvailableCents": L.saldo_do_bolao(ledger),
            "reserves": L.reservas(ledger),
            "ledgerEntries": len(ev),
        },
        "currentDraw": {
            "id": (ultimo or {}).get("id"),
            "game": (ultimo or {}).get("gameType"),
            "lifecycleState": ciclo,
            "reason": porque,
            "result": (ultimo or {}).get("result"),
        },
        "autoPurchase": bool(cfg.get("autoPurchase")),
        "_doc": ("Documento gerado; nao editar a mao. A UI e o e-mail leem daqui para que exista "
                 "UMA resposta para 'ha bolao novo?'. Elegibilidade e ESTRITAMENTE > US$500M "
                 "sobre a anuidade anunciada do PROXIMO sorteio."),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(SAIDA))
    ap.add_argument("--print", action="store_true")
    args = ap.parse_args()

    doc = monta()
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n",
                              encoding="utf-8")

    print(f"ESTADO DAS LOTERIAS  ({doc['generatedAt']})\n")
    print(f"  LIMIAR  > {L.dinheiro(doc['threshold']['minJackpotCents'])} "
          f"({doc['threshold']['comparison']}, {doc['threshold']['basis']})\n")
    for g in doc["games"].values():
        if g.get("error"):
            print(f"  {g['label']:<14} NAO MEDIDO — {g['error'][:60]}")
            continue
        print(f"  {g['label']:<14} {L.dinheiro(g['advertisedAnnuityCents']):>20}  "
              f"cash {L.dinheiro(g['cashValueCents'] or 0):>16}  "
              f"sorteio {g['nextDrawDate']}  {g['state']}")
    np = doc["nextPool"]
    print(f"\n  NEXT_ELIGIBLE_GAME = {np['label'] if np else 'NONE'}")
    if not np:
        print("    nenhum jackpot ultrapassa o limiar — o carryover fica PARADO, "
              "sem bolao novo")
    f = doc["funds"]
    print(f"\n  ultimo premio        {L.dinheiro(f['lastDrawWinningsCents'])} "
          f"({f['lastDrawId']})")
    print(f"  carryover disponivel {L.dinheiro(f['carryoverAvailableCents'])}")
    for r in f.get("reserves") or []:
        print(f"  {r['label']:<40} {L.dinheiro(r['cents'])} ({r['beneficiaryCount']} pessoas)")
    print(f"\n  sorteio {doc['currentDraw']['id']}: {doc['currentDraw']['lifecycleState']} "
          f"— {doc['currentDraw']['reason']}")
    print(f"  AUTO_PURCHASE = {'YES' if doc['autoPurchase'] else 'NO'}")
    print(f"\n  escrito em {args.out}")
    if args.print:
        print(json.dumps(doc, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
