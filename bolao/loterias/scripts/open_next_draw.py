#!/usr/bin/env python3
"""Abre o PROXIMO sorteio do bolao (Powerball ou Mega Millions).

POR QUE EXISTE
--------------
Abrir sorteio era operacao manual: editar `js/data.js` a mao. Isso acoplou duas coisas que nao
tem relacao nenhuma -- ABRIR o bolao e TER os bilhetes. Na pratica o bolao so passava a existir
quando o Eduardo ja tinha comprado os jogos, entao entre um sorteio e outro nao havia pool aberto
para as pessoas entrarem, e a coleta de participantes competia com o relogio do sorteio.

O modelo real e PROGRESSIVO:

    abre o sorteio  ->  participantes entram  ->  pagamentos confirmam  ->  bilhetes sao
    comprados  ->  numeros sao lancados  ->  sorteio acontece  ->  resultado + e-mail

Zero participantes e um estado VALIDO. Zero bilhetes e um estado VALIDO. O sorteio e o mesmo
objeto do inicio ao fim -- nada aqui recria nada.

O QUE ESTE SCRIPT NUNCA FAZ
---------------------------
Nao inventa participante, e-mail, pagamento, txId, numero de bilhete nem resultado. Esses sao
fatos de negocio; so o Eduardo os tem. O script cria o sorteio VAZIO e correto, e as ferramentas
incrementais preenchem depois.

Uso:
    python3 open_next_draw.py --dry-run     # mostra o diff, nao grava
    python3 open_next_draw.py --apply       # grava
    python3 open_next_draw.py --apply --jackpot 950000000 --cash 410000000
    python3 open_next_draw.py --apply --game megamillions --jackpot 505000000 --cash 213300000
"""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

AQUI = os.path.dirname(os.path.abspath(__file__))
DATA_JS = os.path.join(AQUI, "..", "js", "data.js")

# Calendario, hora e preco de cada jogo. Powerball: segunda (0), quarta (2) e sabado (5), 22:59 ET,
# US$3 com Power Play. Mega Millions: terca (1) e sexta (4), 23:00 ET, US$5.
JOGOS = {
    "powerball": {"dias": (0, 2, 5), "hora": (22, 59), "preco": 3, "nome": "Powerball Jackpot"},
    "megamillions": {"dias": (1, 4), "hora": (23, 0), "preco": 5, "nome": "Mega Millions Jackpot"},
    # Mega da Virada (Caixa): sorteio anual, data SEMPRE explícita (--draw), horário de Brasília,
    # preço em reais da aposta simples (lottery_policy.json -> specialGames.megasena, com a fonte).
    "megasena": {"dias": (), "hora": (11, 0), "preco": 6, "nome": "Mega da Virada",
                 "fuso": "America/Sao_Paulo", "rotulo_fuso": "Brasília"},
}


def proximo_dia_de_sorteio(depois_de, jogo="powerball"):
    """Primeira data de sorteio ESTRITAMENTE depois de `depois_de`.

    Derivada do calendario real do jogo, nunca de "hoje + 2". Entre um sabado e a segunda ha 2
    dias; entre segunda e quarta, 2; entre quarta e sabado, 3. Somar um intervalo fixo erraria em
    um terco dos casos.
    """
    d = depois_de + timedelta(days=1)
    while d.weekday() not in JOGOS[jogo]["dias"]:
        d += timedelta(days=1)
    return d


def carrega_draws():
    leitor = (
        "const fs=require('fs'),vm=require('vm');const sb={window:{}};vm.createContext(sb);"
        "vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sb);"
        "process.stdout.write(JSON.stringify(sb.window.POWERBALL_DRAWS||[]));"
    )
    out = subprocess.run(["node", "-e", leitor, DATA_JS], capture_output=True, text=True, timeout=20)
    if out.returncode != 0:
        raise RuntimeError(f"nao consegui ler data.js: {out.stderr.strip()[:300]}")
    return json.loads(out.stdout)


def bloco_do_sorteio(draw_id, anterior_id, credito, jackpot, cash, jogo="powerball", jackpot_minimo=False,
                     jackpot_fonte=None, jackpot_em=None, prazo=None):
    """Texto do novo sorteio, no MESMO estilo do arquivo (JS, chaves sem aspas)."""
    dt = date.fromisoformat(draw_id)
    g = JOGOS[jogo]
    # Fuso DO DIA do sorteio: um -04:00 fixo adianta o sorteio em 1h depois que o horario de verao acaba.
    instante = datetime(dt.year, dt.month, dt.day, *g["hora"],
                        tzinfo=ZoneInfo(g.get("fuso", "America/New_York")))
    label = f"{dt.strftime('%d/%m/%Y')} {instante.strftime('%H:%M')} {g.get('rotulo_fuso', 'ET')}"
    agora = datetime.now().astimezone().replace(microsecond=0).isoformat()
    jackpot_txt = str(jackpot) if jackpot is not None else "null"
    # Procedência do jackpot informado à mão (evento especial): a mesma tríade que
    # refresh_jackpot.py grava nos jogos americanos — fonte, quando foi publicado e de QUAL sorteio.
    prov = ""
    if jackpot is not None and jackpot_fonte:
        prov = (f'\n      jackpotSource: "{jackpot_fonte}",'
                f'\n      jackpotFetchedAt: "{jackpot_em}",'
                f'\n      jackpotDrawId: "{draw_id}",')
    # Fora da f-string de propósito: Python 3.11 (o do CI) não aceita barra invertida dentro de
    # expressão de f-string, e o 3.12 aceita — passava aqui e quebrava lá.
    minimo_txt = ('\n      jackpotMinimo: true, // a loteria divulgou só um piso ("mais de")'
                  if jackpot_minimo else "")
    prazo_txt = ""
    if prazo:
        prazo_txt = (f',\n      // Prazo de pagamento decidido pelo organizador; depois dele não entra ninguém.'
                     f'\n      paymentDeadlineIso: "{prazo[0]}",\n      paymentDeadlineLabel: "{prazo[1]}"')
    cash_txt = str(cash) if cash is not None else "null"
    # Evento especial (Mega da Virada) fica FORA da corrente de crédito: sem sorteio anterior.
    anterior_txt = f'"{anterior_id}"' if anterior_id else "null"
    return f"""  {{
    id: "{draw_id}",
    gameType: "{jogo}",
    status: "planejamento",
    createdAt: "{agora}",
    previousDrawId: {anterior_txt},

    drawing: {{
      name: "{g['nome']}",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: {jackpot_txt},{minimo_txt}{prov}
      cashValue: {cash_txt},
      drawDateIso: "{instante.isoformat()}",
      drawDateLabel: "{label}"{prazo_txt}
    }},

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [],

    // Sem bilhetes ainda. Os numeros entram depois da compra -- abrir o bolao nunca dependeu
    // de ja existirem jogos.
    sharedTickets: {{
      compradoPor: null,
      dataComprovante: null,
      valorPorTicket: {g['preco']},
      series: []
    }},

    finance: {{
      totalArrecadado: 0,
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: {credito},
      valorUtilizado: 0,
      valorGuardadoProximoSorteio: 0,
      ajustesPendentes: 0
    }},

    result: null,
    profit: null
  }}"""


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--apply", action="store_true")
    p.add_argument("--jackpot", type=int, default=None)
    p.add_argument("--cash", type=int, default=None)
    p.add_argument("--draw", default=None, help="forca uma data (YYYY-MM-DD); por padrao e derivada")
    p.add_argument("--game", default="powerball", choices=sorted(JOGOS))
    p.add_argument("--jackpot-fonte", default=None,
                   help="procedência do jackpot informado à mão (ex.: caixa_noticias_2026-11-03)")
    p.add_argument("--jackpot-em", default=None, help="ISO de quando a fonte publicou o valor")
    p.add_argument("--prazo-iso", default=None, help="prazo de pagamento (ISO)")
    p.add_argument("--prazo-rotulo", default=None, help="prazo de pagamento por extenso, para a página")
    p.add_argument("--jackpot-minimo", action="store_true",
                   help="a loteria divulgou só um piso ('mais de R$ 1 bilhão'); a página mostra 'mais de'")
    a = p.parse_args()
    if not (a.dry_run or a.apply):
        p.error("escolha --dry-run ou --apply")
    if not JOGOS[a.game]["dias"] and not a.draw:
        p.error(f"{a.game} não tem calendário fixo: informe a data com --draw")
    if a.jackpot is not None and not JOGOS[a.game]["dias"] and not (a.jackpot_fonte and a.jackpot_em):
        p.error("jackpot informado à mão precisa de procedência: --jackpot-fonte e --jackpot-em")

    draws = carrega_draws()
    if not draws:
        print("🛑 data.js nao tem sorteio nenhum — nao da para derivar o proximo.")
        return 2

    ultimo = draws[-1]
    alvo = a.draw or proximo_dia_de_sorteio(date.fromisoformat(ultimo["id"]), a.game).isoformat()

    print("=" * 68)
    print(f"  {a.game.upper()} — ABERTURA DO PROXIMO SORTEIO")
    print("=" * 68)
    print(f"  ultimo sorteio no data.js   {ultimo['id']}  "
          f"(resultado: {'sim' if (ultimo.get('result') or {}).get('numbers') else 'nao'})")
    print(f"  proximo sorteio derivado    {alvo}  "
          f"({date.fromisoformat(alvo).strftime('%A')})")

    # ── IDEMPOTENCIA ───────────────────────────────────────────────────────────────────────
    ja = next((d for d in draws if d["id"] == alvo), None)
    if ja:
        print(f"\n  ALREADY_OPEN — {alvo} ja existe no data.js.")
        print(f"    participantes  {len(ja.get('participants') or [])}")
        print(f"    series         {len((ja.get('sharedTickets') or {}).get('series') or [])}")
        print(f"    resultado      {'SIM' if (ja.get('result') or {}).get('numbers') else 'nao'}")
        print("    Nada foi alterado. Participantes, pagamentos e bilhetes preservados.")
        print("=" * 68)
        return 0

    # O sorteio anterior tem de estar RESOLVIDO antes de abrir o proximo: abrir por cima de um
    # sorteio sem resultado esconderia o pendente da pagina inicial, que mostra o ultimo da lista.
    if not (ultimo.get("result") or {}).get("numbers"):
        print(f"\n  🛑 BLOQUEADO: {ultimo['id']} ainda nao tem resultado gravado.")
        print("     Abrir o proximo agora tiraria o sorteio pendente da tela inicial.")
        print("=" * 68)
        return 1

    # ORIGEM DO CRÉDITO. O crédito dos jogos americanos é em dólar e anda só entre eles: a Mega da
    # Virada (evento em reais) NÃO usa o crédito (decisão do organizador em 2026-12-09: "nao use o
    # credito de $36") e também não é origem de crédito para o próximo bolão americano. Sem isto, o
    # primeiro bolão americano depois da Virada calcularia o crédito a partir dela e os US$36
    # guardados sumiriam do livro.
    americanos = ("powerball", "megamillions")
    if a.game in americanos:
        origem = next((d for d in reversed(draws) if (d.get("gameType") or "powerball") in americanos),
                      ultimo)
    else:
        origem = None
    fin = (origem or {}).get("finance") or {}
    credito = (int(((origem or {}).get("result") or {}).get("premiosGanhos") or 0) +
               int(fin.get("valorGuardadoProximoSorteio") or 0)) if origem else 0
    if origem is None:
        print(f"\n  {a.game}: evento especial, não usa o crédito do bolão americano (fica guardado)")
    # Premio que virou reserva de ganhadores (config/lottery_reserves.json) tem dono: nao entra
    # como credito do proximo sorteio. As cotas pagas por ela entram como contribuicao.
    sys.path.insert(0, AQUI)
    import lottery_core as L  # noqa: E402
    if origem and any(r["sourcePoolId"] == origem["id"] for r in L.le_reservas()):
        print(f"\n  {origem['id']} e origem de reserva de ganhadores: credito 0 (era {credito})")
        credito = 0

    print(f"\n  credito do anterior         {credito}  "
          f"(de {(origem or {}).get('id', '—')}: premios {((origem or {}).get('result') or {}).get('premiosGanhos')} + "
          f"guardado {fin.get('valorGuardadoProximoSorteio')})")
    print(f"  participantes               0   (valido: entram progressivamente)")
    print(f"  bilhetes                    0   (valido: comprados depois)")
    print(f"  resultado                   null")
    print(f"  jackpot                     {a.jackpot if a.jackpot is not None else 'null (a informar)'}")

    # previousDrawId é a ORIGEM do crédito: settle_draw.py lança o CARRYOVER a partir dele e confere
    # crédito == prêmio + guardado do anterior. Por isso o evento especial (crédito 0) NÃO tem anterior:
    # apontar para o último americano faria o portão do modelo e a liquidação cobrarem os US$36.
    anterior_id = origem["id"] if origem else None
    bloco = bloco_do_sorteio(alvo, anterior_id, credito, a.jackpot, a.cash, a.game, a.jackpot_minimo,
                             a.jackpot_fonte, a.jackpot_em,
                             (a.prazo_iso, a.prazo_rotulo) if a.prazo_iso and a.prazo_rotulo else None)

    fonte = open(DATA_JS, encoding="utf-8").read()
    # Fecha o array de sorteios. Ancora no fim do ARRAY, nao no fim do arquivo: depois dele ainda
    # vem a atribuicao de POWERBALL_DATA.
    m = re.search(r"\n\];\s*\n", fonte)
    if not m:
        print("\n  🛑 nao encontrei o fim de POWERBALL_DRAWS — recusando editar as cegas.")
        return 2

    novo = fonte[:m.start()] + ",\n\n" + bloco + fonte[m.start():]

    if a.dry_run:
        print("\n  DRY RUN — nada gravado. Bloco que seria inserido:\n")
        for linha in bloco.split("\n"):
            print("    " + linha)
        print("\n" + "=" * 68)
        return 0

    open(DATA_JS, "w", encoding="utf-8").write(novo)

    # Reler pelo Node: se o arquivo nao for JS valido, e melhor descobrir agora.
    depois = carrega_draws()
    criado = next((d for d in depois if d["id"] == alvo), None)
    if not criado:
        print("\n  🛑 gravei mas nao consigo reler o sorteio — revertendo.")
        open(DATA_JS, "w", encoding="utf-8").write(fonte)
        return 2

    problemas = []
    if criado.get("result") is not None:
        problemas.append("resultado nao e null")
    if (criado.get("sharedTickets") or {}).get("series"):
        problemas.append("herdou bilhetes")
    if criado.get("participants"):
        problemas.append("herdou participantes")
    if criado.get("previousDrawId") != anterior_id:
        problemas.append("previousDrawId errado")
    if len(depois) != len(draws) + 1:
        problemas.append("numero de sorteios inesperado")
    # O sorteio anterior nao pode ter sido tocado.
    anterior_depois = next(d for d in depois if d["id"] == ultimo["id"])
    if json.dumps(anterior_depois, sort_keys=True) != json.dumps(ultimo, sort_keys=True):
        problemas.append("o sorteio anterior foi alterado")

    if problemas:
        print(f"\n  🛑 invariantes violadas: {problemas} — revertendo.")
        open(DATA_JS, "w", encoding="utf-8").write(fonte)
        return 2

    print(f"\n  ✓ ABERTO: {alvo}")
    print(f"    total de sorteios agora   {len(depois)}")
    print(f"    sorteio anterior          intacto")
    print("=" * 68)
    return 0


if __name__ == "__main__":
    sys.exit(main())
