#!/usr/bin/env python3
"""
Mega da Virada 2026 (Mega-Sena, concurso 3100) — resultado, prêmio e liquidação EM REAIS.

Parte 3 do bolão da Virada (as partes 1 e 2 estão no CHANGELOG de 2026-12-09). Este módulo é a
lógica; os comandos de operador são `register_virada_result.py` (resultado), `settle_draw.py
--draw 2027-01-01` (liquidação, que delega para cá) e `send_virada_result_email.py` (e-mail).

═══ POR QUE O RESULTADO PRECISA DE DUAS FONTES ══════════════════════════════════════════════════

A Caixa responde 403 para quem está nos EUA (inclusive o runner do GitHub). Não existe fonte
OFICIAL acessível daqui. Um espelho público da API da Caixa (loteriascaixa-api) responde, mas é
um terceiro: sozinho, um erro dele viraria dinheiro errado para todo mundo. O g1 publica cada
concurso com as dezenas e o rateio. Os dois são independentes; o resultado só vale quando:

  - as duas fontes trazem o MESMO concurso e as MESMAS seis dezenas, e
  - o rateio (valor por ganhador) de toda faixa que o bolão acertou é IGUAL nas duas, ao centavo;

ou quando o organizador COLA as dezenas e o rateio explicitamente (modo `colado`). Mesmo colado,
se alguma fonte responder com outro valor, o registro é recusado: colar não serve para atropelar
uma divergência, só para suprir a falta de fonte.

═══ DINHEIRO EM REAIS NUM LIVRO SEPARADO ════════════════════════════════════════════════════════

Decisão do organizador (2026-12-09): compra, prêmio e sobra da Virada ficam em reais, no livro
`config/lottery_ledger_brl.jsonl` (`lottery_core.LEDGER_BRL`), e só viram dólar se o grupo decidir
(PTAX de venda do dia). Aqui nada converte: `simula_ptax` só MOSTRA quanto daria.

No livro em DÓLAR a Virada entra e sai inteira (as cotas são CONTRIBUTION e o mesmo valor sai como
CARRYOVER_OUT "convertido para reais"), para que o caixa americano nunca conte esse dinheiro.

Centavos inteiros em tudo; nenhum float decide dinheiro. Os valores em reais do data.js (que é
JavaScript e mostra reais com vírgula) são convertidos por `Decimal(str(x))`, nunca `x * 100`.
"""

import hashlib
import html as _html
import json
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from math import comb
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import lottery_core as L  # noqa: E402

JOGO = "megasena"
SORTEIO = "2027-01-01"
GRACE = timedelta(minutes=10)

ESPELHO_URL = "https://loteriascaixa-api.herokuapp.com/api/megasena/{concurso}"
G1_INDICE = ("https://g1.globo.com/loterias/mega-sena/",
             "https://g1.globo.com/loterias/mega-sena/index/feed/pagina-2.ghtml",
             "https://g1.globo.com/loterias/mega-sena/index/feed/pagina-3.ghtml")
USER_AGENT = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")

FAIXAS = ("6", "5", "4")   # sena, quina, quadra
NOME_FAIXA = {"6": "Sena", "5": "Quina", "4": "Quadra"}


class ResultadoRecusado(RuntimeError):
    """O resultado não pode ser gravado. A mensagem diz por quê; nada foi escrito."""


# ══ DINHEIRO ═════════════════════════════════════════════════════════════════════════════════
def reais_para_centavos(valor):
    """Reais (número ou texto "1.234,56"/"1234.56") -> centavos int, arredondando meio para cima."""
    if valor is None:
        raise ValueError("valor ausente")
    if isinstance(valor, str):
        s = valor.strip().replace("R$", "").replace(" ", "")
        if "," in s:
            s = s.replace(".", "").replace(",", ".")
        d = Decimal(s)
    else:
        d = Decimal(str(valor))
    if d < 0:
        raise ValueError(f"valor negativo: {valor}")
    return int((d * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def centavos_para_reais(c):
    """Centavos -> número em reais com 2 casas (para o data.js, que é lido pela página)."""
    return float(Decimal(int(c)) / 100)


def brl(c):
    """Formato brasileiro: R$ 1.234,56."""
    neg = c < 0
    c = abs(int(c))
    inteiro, cent = divmod(c, 100)
    txt = f"{inteiro:,}".replace(",", ".") + f",{cent:02d}"
    return ("-" if neg else "") + "R$ " + txt


def usd(c):
    return f"US$ {c / 100:,.2f}"


# ══ APOSTAS ══════════════════════════════════════════════════════════════════════════════════
def regras(cfg=None):
    return L.config_do_jogo(JOGO, cfg or L.carrega_config())


def custo_aposta_centavos(n, cfg=None):
    """C(n,6) × preço da aposta simples (lottery_policy.json, com a fonte)."""
    g = regras(cfg)
    lo, hi = g["betSizeRange"]
    if not lo <= n <= hi:
        raise ValueError(f"APOSTA_INVALIDA: {n} números (aceita {lo} a {hi})")
    return comb(n, int(g["pick"])) * int(g["ticketPriceCents"])


def aposta_valida(nums, cfg=None):
    g = regras(cfg)
    lo, hi = g["mainRange"]
    n = len(nums)
    if len(set(nums)) != n:
        return f"número repetido: {nums}"
    if not g["betSizeRange"][0] <= n <= g["betSizeRange"][1]:
        return f"{n} números (aceita {g['betSizeRange'][0]} a {g['betSizeRange'][1]})"
    if any(x < lo or x > hi for x in nums):
        return f"número fora de {lo}-{hi}: {nums}"
    return None


def apostas_do_sorteio(draw, cfg=None):
    """
    As apostas do data.js ("04-15-23-38-41-59", 6 a 20 números, sem bola especial), validadas.

    Cada série tem de ter `qtd` igual ao número de apostas cadastradas: um serial com aposta
    faltando é um bilhete pago que ninguém confere.
    """
    st = draw.get("sharedTickets") or {}
    apostas, erros = [], []
    for s in st.get("series") or []:
        numeros = s.get("numeros") or []
        if int(s.get("qtd") or 0) != len(numeros):
            erros.append(f"serial {s.get('serial')}: qtd={s.get('qtd')} mas {len(numeros)} apostas cadastradas")
        for linha in numeros:
            if not re.fullmatch(r"\s*\d{1,2}(?:[\s-]+\d{1,2}){5,19}\s*", str(linha)):
                erros.append(f"aposta ilegível para a Mega-Sena: {linha!r}")
                continue
            nums = [int(x) for x in re.split(r"[\s-]+", linha.strip())]
            motivo = aposta_valida(nums, cfg)
            if motivo:
                erros.append(f"aposta inválida {linha!r}: {motivo}")
                continue
            apostas.append({"numbers": sorted(nums), "serial": s.get("serial"), "texto": linha})
    if erros:
        raise ResultadoRecusado("APOSTAS_INVALIDAS: " + "; ".join(erros))
    return apostas


def custo_das_apostas(apostas, cfg=None):
    return sum(custo_aposta_centavos(len(a["numbers"]), cfg) for a in apostas)


# ══ RESULTADO: FONTES ════════════════════════════════════════════════════════════════════════
def _confere_dezenas(nums, origem):
    if len(nums) != 6 or len(set(nums)) != 6 or any(not 1 <= n <= 60 for n in nums):
        raise ResultadoRecusado(f"{origem}: dezenas inválidas {nums}")
    return sorted(nums)


def le_espelho(dados, concurso, data_br):
    """
    Interpreta a resposta do espelho (loteriascaixa-api). Puro.

    `data_br` é a data do sorteio em dd/mm/aaaa: o espelho devolve o último concurso quando o pedido
    ainda não existe em alguns deploys, então concurso E data têm de bater.
    """
    if not isinstance(dados, dict) or dados.get("loteria") != "megasena":
        raise ResultadoRecusado("espelho: resposta não é da Mega-Sena")
    if int(dados.get("concurso") or 0) != int(concurso):
        raise ResultadoRecusado(f"espelho: concurso {dados.get('concurso')} != {concurso}")
    if dados.get("data") != data_br:
        raise ResultadoRecusado(f"espelho: data {dados.get('data')} != {data_br}")
    nums = _confere_dezenas([int(x) for x in dados.get("dezenas") or []], "espelho")
    rateio, ganhadores = {}, {}
    for p in dados.get("premiacoes") or []:
        m = re.match(r"\s*(\d) acertos", p.get("descricao") or "")
        if not m or m.group(1) not in FAIXAS:
            continue
        f = m.group(1)
        rateio[f] = reais_para_centavos(p.get("valorPremio") or 0)
        ganhadores[f] = int(p.get("ganhadores") or 0)
    return {"fonte": "loteriascaixa-api", "concurso": int(concurso), "numbers": nums,
            "rateioCents": rateio, "ganhadores": ganhadores}


def le_g1(pagina, concurso):
    """
    Interpreta uma matéria de resultado do g1. Puro.

    O g1 escreve "Veja os números sorteados: 08 - 12 - 33 - 37 - 39 - 60" e uma linha por faixa:
    "5 acertos - 38 apostas ganhadoras: R$ 23.349,62" (ou "6 acertos - Não houve acertador").
    A matéria tem de citar o concurso ("3100" ou "3.100"): matéria de outro concurso não serve.
    Faixa que a matéria não cita fica de fora (não vira zero).
    """
    texto = _html.unescape(re.sub(r"<[^>]+>", " ", pagina or ""))
    texto = re.sub(r"\s+", " ", texto)
    c = int(concurso)
    if not re.search(rf"(?<!\d)(?:{c}|{c // 1000}\.{c % 1000:03d})(?!\d)", texto):
        raise ResultadoRecusado(f"g1: a matéria não cita o concurso {c}")
    m = re.search(r"sorteados\s*:?\s*((?:\d{1,2}\s*[-–]\s*){5}\d{1,2})(?!\d)(?!\s*[-–]\s*\d)", texto, re.I)
    if not m:
        raise ResultadoRecusado("g1: não achei as seis dezenas sorteadas na matéria")
    nums = _confere_dezenas([int(x) for x in re.split(r"\s*[-–]\s*", m.group(1))], "g1")
    rateio, ganhadores = {}, {}
    for f, qtd, valor in re.findall(
            r"([456]) acertos\s*[-–]\s*([\d.]+) apostas? (?:ganhadoras?|vencedoras?)\s*:?\s*"
            r"R\$\s*([\d.]+,\d{2})", texto, re.I):
        rateio[f] = reais_para_centavos(valor)
        ganhadores[f] = int(qtd.replace(".", ""))
    for f in re.findall(r"([456]) acertos\s*[-–]\s*(?:não houve|nenhum[a]?) (?:acertador|ganhador|aposta)",
                        texto, re.I):
        rateio.setdefault(f, 0)
        ganhadores.setdefault(f, 0)
    return {"fonte": "g1", "concurso": c, "numbers": nums, "rateioCents": rateio,
            "ganhadores": ganhadores}


def le_colado(dezenas, rateio, concurso):
    """
    O que o organizador colou: dezenas "09 13 21 32 33 59" (ou com hífen/vírgula) e rateio
    "6=181892881,09;5=11931,42;4=216,76" (reais por ganhador). Puro.
    """
    if len(re.findall(r"\d+", dezenas or "")) != 6:
        raise ResultadoRecusado(f"colado: esperava exatamente 6 dezenas em {dezenas!r}")
    nums = _confere_dezenas([int(x) for x in re.findall(r"\d+", dezenas or "")], "colado")
    r = {}
    for parte in re.split(r"\s*;\s*", (rateio or "").strip()):
        if not parte:
            continue
        m = re.fullmatch(r"([456])\s*=\s*(?:R\$\s*)?([\d.,]+)", parte)
        if not m:
            raise ResultadoRecusado(f"colado: rateio ilegível {parte!r} (use 6=...;5=...;4=...)")
        r[m.group(1)] = reais_para_centavos(m.group(2))
    return {"fonte": "colado-pelo-organizador", "concurso": int(concurso), "numbers": nums,
            "rateioCents": r, "ganhadores": {}}


def _baixa(url, json_=False, fetcher=None, timeout=25):
    if fetcher is not None:
        return fetcher(url)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        corpo = r.read().decode("utf-8", errors="replace")
    return json.loads(corpo) if json_ else corpo


def busca_espelho(concurso, data_br, fetcher=None):
    return le_espelho(_baixa(ESPELHO_URL.format(concurso=concurso), True, fetcher), concurso, data_br)


def acha_materia_g1(concurso, fetcher=None):
    """URL da matéria de resultado do concurso nas páginas de índice do g1 (ou None)."""
    c = int(concurso)
    padrao = re.compile(rf'https://g1\.globo\.com/[^"\s]*?(?<!\d)(?:{c}|{c // 1000}-{c % 1000:03d})(?!\d)'
                        rf'[^"\s]*?\.ghtml')
    for indice in G1_INDICE:
        try:
            pagina = _baixa(indice, False, fetcher)
        except Exception:  # noqa: BLE001 — índice fora do ar: tenta o próximo, quem chama decide
            continue
        achados = [u for u in padrao.findall(pagina) if "pode-pagar" not in u]
        if achados:
            return sorted(set(achados))[0]
    return None


def busca_g1(concurso, url=None, fetcher=None):
    url = url or acha_materia_g1(concurso, fetcher)
    if not url:
        raise ResultadoRecusado(f"g1: matéria do concurso {concurso} não encontrada (passe --g1-url)")
    if not re.match(r"^https://g1\.globo\.com/", url):
        raise ResultadoRecusado(f"g1: endereço fora do g1: {url}")
    r = le_g1(_baixa(url, False, fetcher), concurso)
    r["url"] = url
    return r


# ══ RESULTADO: CONCORDÂNCIA ══════════════════════════════════════════════════════════════════
def faixas_premiadas(apostas, numeros):
    """Faixas que ALGUMA aposta do bolão acertou. Só elas precisam de rateio para pagar."""
    pick = 6
    out = set()
    for a in apostas:
        n = len(a["numbers"])
        k = len(set(a["numbers"]) & set(numeros))
        for f in FAIXAS:
            j = int(f)
            if comb(k, j) * comb(n - k, pick - j):
                out.add(f)
    return out


def concilia(leituras, apostas, colado=None):
    """
    Junta as leituras das fontes (e o valor colado, se houver) num resultado só, ou RECUSA.

    Regras:
      - qualquer divergência de dezenas, ou de rateio numa faixa citada por duas origens, recusa;
      - sem colado: precisa de DUAS fontes concordando nas dezenas e no rateio de toda faixa que
        o bolão acertou;
      - com colado: vale o colado, desde que nenhuma fonte que respondeu discorde dele.
    """
    origens = list(leituras) + ([colado] if colado else [])
    if not origens:
        raise ResultadoRecusado("nenhuma fonte respondeu e nada foi colado")
    base = origens[0]["numbers"]
    for o in origens[1:]:
        if o["numbers"] != base:
            raise ResultadoRecusado(
                f"DIVERGENCIA_DE_DEZENAS: {origens[0]['fonte']}={base} {o['fonte']}={o['numbers']}")
    rateio, ganhadores = {}, {}
    for f in FAIXAS:
        valores = {o["fonte"]: o["rateioCents"][f] for o in origens if f in o["rateioCents"]}
        if len(set(valores.values())) > 1:
            raise ResultadoRecusado(f"DIVERGENCIA_DE_RATEIO na faixa de {f} acertos: "
                                    + ", ".join(f"{k}={brl(v)}" for k, v in valores.items()))
        if valores:
            rateio[f] = next(iter(valores.values()))
        for o in origens:
            if f in o.get("ganhadores", {}):
                ganhadores.setdefault(f, o["ganhadores"][f])

    precisa = faixas_premiadas(apostas, base)
    if colado:
        faltam = [f for f in precisa if f not in colado["rateioCents"]]
        if faltam:
            raise ResultadoRecusado(f"RATEIO_AUSENTE: o bolão acertou a(s) faixa(s) {faltam} e o "
                                    f"rateio colado não traz o valor")
        estado = "COLADO_PELO_ORGANIZADOR"
    else:
        if len(leituras) < 2:
            raise ResultadoRecusado(
                f"FONTE_UNICA: só {[o['fonte'] for o in leituras]} respondeu. O resultado precisa de "
                f"duas fontes concordando, ou das dezenas e do rateio colados pelo organizador.")
        for f in precisa:
            com_valor = [o["fonte"] for o in leituras if f in o["rateioCents"]]
            if len(com_valor) < 2:
                raise ResultadoRecusado(
                    f"RATEIO_EM_UMA_FONTE: o bolão acertou {f} acertos e só {com_valor} traz o valor "
                    f"por ganhador. Cole o rateio (modo colado) ou espere a outra fonte publicar.")
        estado = "DUAS_FONTES"
    return {"numbers": base, "rateioCents": rateio, "ganhadores": ganhadores,
            "verificacao": estado, "fontes": [o["fonte"] for o in origens],
            "concurso": origens[0]["concurso"]}


# ══ PRÊMIO ═══════════════════════════════════════════════════════════════════════════════════
def premio(apostas, resultado, cfg=None):
    """Prêmio BRUTO (rateio oficial, antes do IR que a Caixa retém), aposta por aposta."""
    res = {"numbers": resultado["numbers"], "prizesByHits": resultado["rateioCents"]}
    linhas, total = [], 0
    for i, a in enumerate(apostas):
        p = L.premio_da_aposta(JOGO, {"numbers": a["numbers"]}, res, cfg)
        if not p:
            continue
        linhas.append({"jogo": i + 1, "aposta": a["texto"], "label": p["label"],
                       "amountCents": p["amountCents"], "jackpot": p["jackpot"]})
        total += p["amountCents"]
    return {"totalCents": total, "linhas": linhas,
            "jackpotHit": any(l["jackpot"] for l in linhas)}


def hash_resultado(resultado, draw_id=SORTEIO):
    """Identidade do resultado: concurso, dezenas e rateio (o rateio decide o dinheiro)."""
    corpo = {"game": JOGO, "drawDate": draw_id, "concurso": int(resultado["concurso"]),
             "numbers": sorted(int(n) for n in resultado["numbers"]),
             "rateioCents": {k: int(v) for k, v in sorted(resultado["rateioCents"].items())}}
    return hashlib.sha256(json.dumps(corpo, sort_keys=True, separators=(",", ":")).encode()
                          ).hexdigest()[:16]


def resultado_do_data_js(draw):
    """O resultado gravado no data.js de volta ao formato interno (centavos)."""
    r = draw.get("result") or {}
    if not r.get("numbers"):
        return None
    return {"numbers": sorted(int(n) for n in r["numbers"]),
            "rateioCents": {k: reais_para_centavos(v) for k, v in (r.get("rateio") or {}).items()},
            "ganhadores": r.get("ganhadores") or {}, "concurso": int(r.get("concurso") or 0),
            "verificacao": r.get("verificacao"), "fontes": r.get("fontes") or []}


# ══ ESCRITA NO data.js ═══════════════════════════════════════════════════════════════════════
def literal_resultado(resultado, pr, checked_at):
    """O objeto `result` em JavaScript, valores em reais (a página e o e-mail leem reais)."""
    rateio = {f: centavos_para_reais(resultado["rateioCents"][f])
              for f in FAIXAS if f in resultado["rateioCents"]}
    breakdown = [f"Jogo {l['jogo']:02d}: {l['label']} ({brl(l['amountCents'])})" for l in pr["linhas"]]
    return (
        "result: {\n"
        f'      numbers: {json.dumps(resultado["numbers"])},\n'
        "      special: null,\n"
        "      multiplier: null,\n"
        f'      concurso: {int(resultado["concurso"])},\n'
        f"      rateio: {json.dumps(rateio)},\n"
        f'      ganhadores: {json.dumps({f: resultado["ganhadores"][f] for f in FAIXAS if f in resultado["ganhadores"]})},\n'
        f"      checkedAt: {json.dumps(checked_at)},\n"
        f"      premiosGanhos: {centavos_para_reais(pr['totalCents'])},\n"
        f"      jackpotHit: {json.dumps(pr['jackpotHit'])},\n"
        f"      breakdown: {json.dumps(breakdown, ensure_ascii=False)},\n"
        f'      verificacao: {json.dumps(resultado["verificacao"])},\n'
        f'      fontes: {json.dumps(resultado["fontes"])},\n'
        f'      resultHash: {json.dumps(hash_resultado(resultado))}\n'
        "    }"
    )


def grava_no_data_js(conteudo, draw_id, literal):
    """Troca SÓ o `result: null` do sorteio alvo (mesma regra de write_result_into_data_js)."""
    ancora = f'id: "{draw_id}"'
    i = conteudo.find(ancora)
    if i == -1 or conteudo.find(ancora, i + 1) != -1:
        raise ResultadoRecusado(f"sorteio {draw_id} ausente ou repetido no data.js")
    bloco = conteudo[i + len(ancora):]
    rel = bloco.find("result: null")
    if rel == -1:
        raise ResultadoRecusado(f"sorteio {draw_id} não tem `result: null` para preencher")
    if re.search(r'\n    id: "', bloco[:rel]):
        raise ResultadoRecusado("a âncora `result: null` pertence a outro sorteio — recusando")
    at = i + len(ancora) + rel
    return conteudo[:at] + literal + conteudo[at + len("result: null"):]


# ══ LIQUIDAÇÃO ═══════════════════════════════════════════════════════════════════════════════
def financas_brl(draw, apostas, cfg=None):
    """
    `financeBRL` do sorteio, conferido. Gravado pelo organizador junto com os bilhetes:

        financeBRL: {
          reaisDisponiveis: 1086.50,  // reais que chegaram ao Brasil para a compra (transferência + Pix)
          cotacaoUsada: 5.4325,       // a cotação REAL que ele obteve (informativo)
          valorApostas: 1080.00,      // soma de C(n,6) × R$ 6,00 das apostas
          sobra: 6.50,                // reaisDisponiveis − valorApostas
          irRetido: null              // IR que a Caixa reteve no pagamento do prêmio (quando houver)
        }
    """
    f = draw.get("financeBRL")
    if not f:
        raise ResultadoRecusado(
            "FINANCE_BRL_AUSENTE: o sorteio não tem `financeBRL` (reais disponíveis, valor das apostas "
            "e sobra). Ele entra no data.js junto com os bilhetes, na PR da compra.")
    disp = reais_para_centavos(f.get("reaisDisponiveis"))
    gasto = reais_para_centavos(f.get("valorApostas"))
    sobra = reais_para_centavos(f.get("sobra"))
    calculado = custo_das_apostas(apostas, cfg)
    erros = []
    if gasto != calculado:
        erros.append(f"valorApostas {brl(gasto)} != soma de C(n,6) × preço das {len(apostas)} apostas "
                     f"{brl(calculado)}")
    if disp - gasto != sobra:
        erros.append(f"reaisDisponiveis {brl(disp)} − valorApostas {brl(gasto)} != sobra {brl(sobra)}")
    series_total = [s.get("valorTotal") for s in (draw.get("sharedTickets") or {}).get("series") or []]
    if series_total and all(v is not None for v in series_total):
        soma = sum(reais_para_centavos(v) for v in series_total)
        if soma != calculado:
            erros.append(f"soma de series[].valorTotal {brl(soma)} != custo das apostas {brl(calculado)}")
    if erros:
        raise ResultadoRecusado("FINANCE_BRL_NAO_CONFERE: " + "; ".join(erros))
    ir = f.get("irRetido")
    return {"disponivelCents": disp, "apostasCents": gasto, "sobraCents": sobra,
            "cotacao": f.get("cotacaoUsada"),
            "irRetidoCents": None if ir is None else reais_para_centavos(ir)}


def liquida_virada(draw, ledger_usd=None, ledger_brl=None, cfg=None):
    """
    Grava os lançamentos da Virada nos DOIS livros. Idempotente (chave por fato).

      dólar  CONTRIBUTION  +cotas                (data.js participants[].valor)
             CARRYOVER_OUT −cotas                "convertido para reais" (sai do caixa americano)
      reais  CARRYOVER_IN  +reaisDisponiveis     (financeBRL, com a cotação usada)
             TICKET_PURCHASE −C(n,6)×R$6 por aposta
             PRIZE_CREDIT  +rateio oficial × combinações premiadas (bruto)
             OPERATOR_ADJUSTMENT −irRetido       só se o organizador registrar o IR retido
    """
    if draw.get("gameType") != JOGO:
        raise ResultadoRecusado(f"{draw.get('id')} não é Mega-Sena")
    if draw.get("previousDrawId"):
        raise ResultadoRecusado("a Virada fica FORA da corrente de crédito em dólar "
                                f"(previousDrawId deveria ser null, é {draw.get('previousDrawId')!r})")
    if int((draw.get("finance") or {}).get("creditoSorteioAnterior") or 0):
        raise ResultadoRecusado("a Virada não usa crédito do bolão americano (creditoSorteioAnterior != 0)")
    pool = draw["id"]
    ledger_usd = ledger_usd or L.LEDGER
    ledger_brl = ledger_brl or L.LEDGER_BRL
    rel = {"pool": pool, "gravados": [], "ja_existiam": [], "providerCalls": 0}

    def lanca(livro, moeda, tipo, chave, cents, motivo, origem, extra=None):
        gravou, _ = L.append_ledger({"type": tipo, "idempotencyKey": chave, "poolId": pool,
                                     "amountCents": int(cents), "currency": moeda,
                                     "reason": motivo, "source": origem, **(extra or {})}, livro)
        (rel["gravados"] if gravou else rel["ja_existiam"]).append(
            {"livro": moeda, "type": tipo, "key": chave, "amountCents": int(cents)})

    apostas = apostas_do_sorteio(draw, cfg)
    fin = financas_brl(draw, apostas, cfg)
    cotas_usd = sum(int(Decimal(str(p.get("valor") or 0)) * 100)
                    for p in draw.get("participants") or [])
    rel["cotasUsdCents"] = cotas_usd
    rel["financeBRL"] = fin

    # ── dólar: entra e sai inteiro ──────────────────────────────────────────────────────────
    if cotas_usd:
        lanca(ledger_usd, "USD", "CONTRIBUTION", f"contrib:{JOGO}:{pool}", cotas_usd,
              f"{len(draw.get('participants') or [])} participantes da Mega da Virada",
              f"data.js:{pool}.participants")
        lanca(ledger_usd, "USD", "CARRYOVER_OUT", f"virada-para-reais:{pool}", -cotas_usd,
              f"convertido para reais ({brl(fin['disponivelCents'])}, cotação {fin['cotacao']}); "
              f"segue no livro em reais", f"data.js:{pool}.financeBRL")

    # ── reais ───────────────────────────────────────────────────────────────────────────────
    lanca(ledger_brl, "BRL", "CARRYOVER_IN", f"virada-de-dolar:{pool}", fin["disponivelCents"],
          f"reais disponíveis para a compra (cotação usada {fin['cotacao']})",
          f"data.js:{pool}.financeBRL.reaisDisponiveis", {"usdCents": cotas_usd})
    lanca(ledger_brl, "BRL", "TICKET_PURCHASE", f"tickets:{JOGO}:{pool}", -fin["apostasCents"],
          f"{len(apostas)} apostas (" + ", ".join(
              f"{n} números: {sum(1 for a in apostas if len(a['numbers']) == n)}"
              for n in sorted({len(a['numbers']) for a in apostas})) + ")",
          f"data.js:{pool}.sharedTickets",
          {"serials": sorted({a["serial"] for a in apostas if a["serial"]})})

    resultado = resultado_do_data_js(draw)
    rel["resultado"] = resultado
    if resultado:
        pr = premio(apostas, resultado, cfg)
        rel["premio"] = pr
        declarado = reais_para_centavos((draw.get("result") or {}).get("premiosGanhos") or 0)
        if declarado != pr["totalCents"]:
            raise ResultadoRecusado(
                f"PREMIO_DIVERGENTE: o motor calcula {brl(pr['totalCents'])} e o data.js declara "
                f"{brl(declarado)}. Nenhum dos dois é creditado sem explicar a diferença.")
        rhash = hash_resultado(resultado)
        gravado = (draw.get("result") or {}).get("resultHash")
        if gravado and gravado != rhash:
            raise ResultadoRecusado(f"RESULT_HASH_DIVERGENTE: data.js {gravado} != calculado {rhash}")
        rel["resultHash"] = rhash
        if pr["totalCents"]:
            lanca(ledger_brl, "BRL", "PRIZE_CREDIT", f"prize:{JOGO}:{pool}:{rhash}", pr["totalCents"],
                  "; ".join(f"jogo {l['jogo']}: {l['label']} {brl(l['amountCents'])}"
                            for l in pr["linhas"]),
                  f"rateio oficial ({resultado['verificacao']}: {', '.join(resultado['fontes'])}) "
                  f"sobre {len(apostas)} apostas", {"resultHash": rhash, "bruto": True})
        if fin["irRetidoCents"]:
            if fin["irRetidoCents"] > pr["totalCents"]:
                raise ResultadoRecusado("IR retido maior que o prêmio bruto")
            lanca(ledger_brl, "BRL", "OPERATOR_ADJUSTMENT", f"ir-retido:{JOGO}:{pool}",
                  -fin["irRetidoCents"], "imposto de renda retido na fonte pela Caixa no pagamento",
                  f"data.js:{pool}.financeBRL.irRetido")
    return rel


def saldo_brl(pool, ledger_brl=None):
    return sum(e["amountCents"] for e in L.le_ledger(ledger_brl or L.LEDGER_BRL)
               if e.get("poolId") == pool)


def divisao_por_cota(saldo_cents, participantes):
    """
    O saldo em reais dividido por cota, em centavos inteiros. Puro.

    Divisão exata não existe em geral: sobram até (cotas − 1) centavos. Eles NÃO são distribuídos
    aqui por regra inventada — ficam em `restoCents` e o organizador decide (ver CHANGELOG).
    """
    cotas = sum(int(p.get("cotas") or 0) for p in participantes)
    if cotas <= 0:
        raise ValueError("sorteio sem cotas")
    por_cota, resto = divmod(int(saldo_cents), cotas)
    return {"cotas": cotas, "porCotaCents": por_cota, "restoCents": resto,
            "porParticipante": [{"name": p.get("name"), "cotas": int(p.get("cotas") or 0),
                                 "cents": por_cota * int(p.get("cotas") or 0)}
                                for p in participantes if int(p.get("cotas") or 0) > 0]}


def simula_ptax(saldo_cents, dia, fetcher=None):
    """SÓ MOSTRA quanto o saldo daria em dólar pela PTAX de venda do dia. Não grava nada."""
    import lottery_sources as S
    ptax = S.ptax_do_dia(dia, fetcher=fetcher)
    venda = Decimal(str(ptax["venda"]))
    usd_cents = int((Decimal(int(saldo_cents)) / venda).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return {"dia": dia, "venda": ptax["venda"], "usdCents": usd_cents}


def momento_do_sorteio(cfg=None):
    return datetime.fromisoformat(regras(cfg)["virada2026"]["drawAtLocal"])


def sorteio_ja_ocorreu(agora=None, cfg=None):
    agora = agora or datetime.now(timezone.utc)
    return agora >= momento_do_sorteio(cfg) + GRACE
