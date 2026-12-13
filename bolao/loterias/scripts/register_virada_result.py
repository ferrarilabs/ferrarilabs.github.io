#!/usr/bin/env python3
"""
Registra o resultado da Mega da Virada (concurso 3100) no data.js — comando de OPERADOR.

A Caixa bloqueia acesso dos EUA, então o resultado entra por um destes dois caminhos (detalhes no
cabeçalho de `megasena_virada.py`):

  fontes   espelho público da API da Caixa (loteriascaixa-api) CRUZADO com a matéria do g1.
           Só grava se as duas concordarem nas dezenas e no rateio de toda faixa que o bolão
           acertou. A matéria do g1 é achada no índice; se não for, passe --g1-url.

  colado   o organizador cola as dezenas e o rateio (reais por ganhador). As fontes ainda são
           consultadas: se alguma responder com OUTRO valor, recusa. Se nenhuma responder, vale o
           colado (procedência "COLADO_PELO_ORGANIZADOR", que aparece no site e no e-mail).

Sem --gravar é ensaio: busca, confere, calcula o prêmio e mostra o que gravaria. Nada escrito.

    python3 register_virada_result.py --modo fontes
    python3 register_virada_result.py --modo fontes --g1-url https://g1.globo.com/.../....ghtml
    python3 register_virada_result.py --modo colado --dezenas "09 13 21 32 33 59" \\
        --rateio "6=181892881,09;5=11931,42;4=216,76"
    ... --gravar        # escreve o data.js (e só ele; a liquidação é settle_draw.py)

Nenhum e-mail sai daqui. Saída: RESULT_STATUS = <estado> e código 0 só quando deu certo (ou quando
o resultado idêntico já estava gravado).
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import megasena_virada as V  # noqa: E402

RAIZ = AQUI.parents[2]
DATA_JS = RAIZ / "bolao" / "loterias" / "js" / "data.js"


def carrega_draws(caminho):
    leitor = ("const fs=require('fs'),vm=require('vm');const sb={window:{}};vm.createContext(sb);"
              "vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sb);"
              "process.stdout.write(JSON.stringify(sb.window.POWERBALL_DRAWS||[]));")
    out = subprocess.run(["node", "-e", leitor, str(caminho)], capture_output=True, text=True,
                         timeout=30, check=True)
    return json.loads(out.stdout)


def premio_pela_pagina(caminho, draw_id, resultado):
    """O MESMO prêmio calculado pela regra da página (data.js prizeForTicket), em centavos."""
    rateio = {f: V.centavos_para_reais(c) for f, c in resultado["rateioCents"].items()}
    script = """
const fs=require('fs'),vm=require('vm');const sb={window:{}};vm.createContext(sb);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),sb);
const d=sb.window.POWERBALL_DRAWS.find(x=>x.id===process.argv[2]);
const off=JSON.parse(process.argv[3]); const gt=sb.window.LOTTERY_GAME_TYPES.megasena; let t=0;
d.sharedTickets.series.forEach(s=>(s.numeros||[]).forEach(str=>{
  const a=sb.window.LOTTERY_TICKETS.parse(str); const p=gt.prizeForTicket(a,off); if(p) t+=Math.round(p.amount*100);}));
process.stdout.write(String(t));
"""
    out = subprocess.run(["node", "-e", script, str(caminho), draw_id,
                          json.dumps({"numbers": resultado["numbers"], "rateio": rateio})],
                         capture_output=True, text=True, timeout=30, check=True)
    return int(out.stdout)


def executa(args, fetcher=None, agora=None, saida=print):
    """Núcleo testável. Devolve (código, estado)."""
    caminho = Path(args.data_js or DATA_JS)
    draws = carrega_draws(caminho)
    draw = next((d for d in draws if d.get("id") == V.SORTEIO), None)
    if draw is None or draw.get("gameType") != V.JOGO:
        saida(f"  sorteio {V.SORTEIO} (Mega-Sena) não está no data.js")
        return 2, "DRAW_NOT_FOUND"
    cfg = V.L.carrega_config()
    concurso = int(V.regras(cfg)["virada2026"]["concurso"])
    data_br = V.momento_do_sorteio(cfg).strftime("%d/%m/%Y")

    agora = agora or datetime.now(timezone.utc)
    if not V.sorteio_ja_ocorreu(agora, cfg):
        saida(f"  o sorteio é em {V.momento_do_sorteio(cfg).isoformat()} — antes disso não existe resultado")
        return 3, "DRAW_NOT_OCCURRED"

    try:
        apostas = V.apostas_do_sorteio(draw, cfg)
    except V.ResultadoRecusado as e:
        saida(f"  🛑 {e}")
        return 4, "TICKETS_INVALID"
    if not apostas:
        saida("  sorteio sem apostas cadastradas — nada a conferir")
        return 4, "NO_TICKETS"

    leituras, falhas = [], []
    for nome, f in (("espelho", lambda: V.busca_espelho(concurso, data_br, fetcher)),
                    ("g1", lambda: V.busca_g1(concurso, args.g1_url, fetcher))):
        try:
            leituras.append(f())
            saida(f"  {nome:<8} respondeu: {leituras[-1]['numbers']}  rateio "
                  + ", ".join(f"{k}={V.brl(v)}" for k, v in sorted(leituras[-1]['rateioCents'].items(), reverse=True)))
        except Exception as e:  # noqa: BLE001 — fonte fora do ar é estado normal; quem decide é concilia()
            falhas.append(f"{nome}: {str(e)[:160]}")
            saida(f"  {nome:<8} sem resposta utilizável: {str(e)[:160]}")

    colado = None
    if args.modo == "colado":
        try:
            colado = V.le_colado(args.dezenas, args.rateio, concurso)
        except V.ResultadoRecusado as e:
            saida(f"  🛑 {e}")
            return 5, "PASTE_INVALID"
    try:
        resultado = V.concilia(leituras, apostas, colado)
    except V.ResultadoRecusado as e:
        saida(f"  🛑 {e}")
        return 6, "SOURCES_DISAGREE_OR_MISSING"

    try:
        pr = V.premio(apostas, resultado, cfg)
    except ValueError as e:
        saida(f"  🛑 {e}")
        return 6, "RATEIO_MISSING"
    pagina = premio_pela_pagina(caminho, V.SORTEIO, resultado)
    if pagina != pr["totalCents"]:
        saida(f"  🛑 PREMIO_DIVERGENTE: motor Python {V.brl(pr['totalCents'])} != página {V.brl(pagina)}")
        return 7, "PRIZE_ENGINES_DIVERGE"

    saida(f"\n  concurso      {resultado['concurso']}")
    saida(f"  dezenas       {'-'.join(f'{n:02d}' for n in resultado['numbers'])}")
    saida(f"  verificação   {resultado['verificacao']} ({', '.join(resultado['fontes'])})")
    for f in V.FAIXAS:
        if f in resultado["rateioCents"]:
            saida(f"  rateio {V.NOME_FAIXA[f]:<7}{V.brl(resultado['rateioCents'][f]):>22}")
    saida(f"  prêmio bruto  {V.brl(pr['totalCents'])} em {len(pr['linhas'])} de {len(apostas)} apostas")
    for l in pr["linhas"]:
        saida(f"     jogo {l['jogo']:02d}  {l['label']}  {V.brl(l['amountCents'])}")
    saida(f"  hash          {V.hash_resultado(resultado)}")

    existente = V.resultado_do_data_js(draw)
    if existente:
        mesmo = (existente["numbers"] == resultado["numbers"]
                 and all(existente["rateioCents"].get(f) == resultado["rateioCents"].get(f)
                         for f in V.faixas_premiadas(apostas, resultado["numbers"])))
        if mesmo:
            saida("\n  já gravado exatamente este resultado — nada a fazer")
            return 0, "ALREADY_RECORDED"
        saida("\n  🛑 RESULT_CONFLICT: o data.js já tem OUTRO resultado para a Virada. Não sobrescrevo; "
              "correção é decisão do organizador, com PR própria.")
        return 8, "RESULT_CONFLICT"

    checked = agora.astimezone(ZoneInfo("America/New_York")).strftime("%d/%m/%Y %H:%M ET")
    literal = V.literal_resultado(resultado, pr, checked)
    if not args.gravar:
        saida("\n  ENSAIO — nada gravado (use --gravar)")
        return 0, "DRY_RUN_OK"
    conteudo = caminho.read_text(encoding="utf-8")
    novo = V.grava_no_data_js(conteudo, V.SORTEIO, literal)
    caminho.write_text(novo, encoding="utf-8")
    # Relê pelo Node: o arquivo tem de continuar JavaScript válido e trazer o que acabou de entrar.
    relido = next(d for d in carrega_draws(caminho) if d["id"] == V.SORTEIO)
    if V.resultado_do_data_js(relido)["numbers"] != resultado["numbers"]:
        caminho.write_text(conteudo, encoding="utf-8")
        saida("  🛑 releitura do data.js não confere — arquivo restaurado")
        return 9, "WRITE_VERIFY_FAILED"
    saida(f"\n  gravado em {caminho.relative_to(RAIZ) if caminho.is_relative_to(RAIZ) else caminho}")
    return 0, "RECORDED"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modo", choices=("fontes", "colado"), required=True)
    ap.add_argument("--dezenas", help="modo colado: as seis dezenas")
    ap.add_argument("--rateio", help="modo colado: 6=...;5=...;4=... (reais por ganhador)")
    ap.add_argument("--g1-url", help="matéria do g1 com o resultado (se o índice não achar)")
    ap.add_argument("--gravar", action="store_true", help="escreve o data.js (sem isto é ensaio)")
    ap.add_argument("--data-js", help=argparse.SUPPRESS)
    args = ap.parse_args(argv)
    if args.modo == "colado" and not (args.dezenas and args.rateio):
        ap.error("modo colado exige --dezenas e --rateio")
    print("=" * 72)
    print(f"  MEGA DA VIRADA — REGISTRO DO RESULTADO ({args.modo}{'' if args.gravar else ', ensaio'})")
    print("=" * 72)
    codigo, estado = executa(args)
    print(f"\n  RESULT_STATUS = {estado}")
    print("  EMAILS_SENT = 0")
    return codigo


if __name__ == "__main__":
    sys.exit(main())
