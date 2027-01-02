#!/usr/bin/env python3
"""
E-mail de RESULTADO da Mega da Virada 2026 (concurso 3100) — comando de operador.

O e-mail é montado só do que está GRAVADO: o resultado no data.js (registrado por
`register_virada_result.py`, com duas fontes ou colado) e o caixa no livro em reais (liquidado por
`settle_draw.py --draw 2027-01-01`). Nada é buscado, calculado de novo ou convertido aqui.

─── TRÊS MODOS (fecham por padrão) ────────────────────────────────────────────────────────────

    --dry-run    monta o e-mail, grava a prévia em HTML num arquivo local (fora do git) e mostra
                 o plano: contagens e o CÓDIGO DE APROVAÇÃO. Nenhum provedor, nenhuma linha no banco.
    --preview    manda a prévia SÓ para o organizador (endereço fixo, ADMIN_EMAIL), com faixa
                 "PRÉVIA" e assunto "[PRÉVIA]". Exige BOLAO_ALLOW_REAL_SEND="I UNDERSTAND".
    --apply      manda para TODOS os participantes do sorteio. Exige, além da autorização:
                   --aprovado <código>   o código impresso no dry-run/prévia. Se o conteúdo mudar
                                         (resultado, caixa, texto), o código muda e o envio recusa:
                                         o que sai é exatamente o que o organizador viu;
                   caixa liquidado       sem lançamento da Virada no livro em reais, recusa;
                   conjunto completo     participante sem contato bloqueia TUDO (tudo ou nada).

─── EXATAMENTE UMA VEZ POR PESSOA ─────────────────────────────────────────────────────────────

Cada destinatário é uma obrigação durável no banco (bolao.outbox_events, ponte m8m9) com chave
`virada-result:2027-01-01:v1:<sha256(email)[:16]>`. Já `sent`: pula. Rodar de novo, cair no meio
ou disparar duas vezes não manda segundo e-mail.

O log é público: só contagens e o código, nunca endereço.

Uso (no runner):
    python3 send_virada_result_email.py --dry-run
    python3 send_virada_result_email.py --preview
    python3 send_virada_result_email.py --apply --aprovado <código>
"""
import argparse
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
sys.path.insert(0, str(AQUI.parents[1] / "shared" / "scripts"))

import megasena_virada as V  # noqa: E402

RAIZ = AQUI.parents[2]
DATA_JS = RAIZ / "bolao" / "loterias" / "js" / "data.js"
PREVIA_PADRAO = AQUI / "email" / "generated" / "virada-resultado-previa.html"   # gitignored
SITE = "https://www.ferrarilabs.com/bolao/loterias/"
VERDE, VERDE_ESCURO = "#209869", "#0b5d3b"

EMAILJS_URL = "https://api.emailjs.com/api/v1.0/email/send"
EMAILJS_KEY = "GBZFujsJBET6modve"
EMAILJS_SVC = "service_o4hyzxr"
EMAILJS_TMPL = "template_xq7yzzb"
# Copiados verbatim de send_announcement.py: o EmailJS valida a Origin contra a allowlist do painel.
EMAILJS_HEADERS = {
    "Content-Type": "application/json",
    "User-Agent": ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                   "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"),
    "origin": "https://ferrarilabs.github.io",
    "Referer": "https://ferrarilabs.github.io/bolao/loterias/powerball/",
}
_EMAILJS = {"url": EMAILJS_URL, "service_id": EMAILJS_SVC, "template_id": EMAILJS_TMPL,
            "user_id": EMAILJS_KEY, "headers": EMAILJS_HEADERS}
import email_transport  # noqa: E402  (bolao/shared/scripts, já no sys.path)
_ALLOW_ENV = "BOLAO_ALLOW_REAL_SEND"
_ALLOW_TOKEN = "I UNDERSTAND"
_TRANSPORT = None   # testes injetam aqui; produção usa urllib

ASSUNTO = "Resultado da Mega da Virada 2026 (concurso 3100)"
ASSUNTO_ESCAPAVEL = re.compile(r"[/&<>\"'`=]")   # o EmailJS escapa estes no assunto


def esc(v):
    return html.escape("" if v is None else str(v), quote=True)


def primeiro_nome(n):
    n = (n or "").strip()
    return n.split()[0].capitalize() if n else "tudo bem"


def _bolas(numeros, acertos=()):
    celulas = []
    for n in numeros:
        acerto = n in acertos
        celulas.append(
            f'<td style="padding:0 3px 4px 0"><div style="width:30px;height:30px;line-height:30px;'
            f'border-radius:50%;text-align:center;font-weight:bold;font-size:13px;'
            f'font-family:Arial,Helvetica,sans-serif;'
            f'background:{VERDE if acerto else "#f2f2f2"};color:{"#fff" if acerto else "#1a1a1a"};'
            f'border:1px solid {VERDE if acerto else "#ccc"}">{n:02d}</div></td>')
    # Até 20 números: linhas de 7 bolas (7 × 33px ≈ 231px), para caber num celular de 320px sem
    # depender de CSS que o cliente de e-mail possa ignorar.
    linhas = ["<tr>" + "".join(celulas[i:i + 7]) + "</tr>" for i in range(0, len(celulas), 7)]
    return ('<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">'
            + "".join(linhas) + "</table>")


def caixa_em_reais(draw, lancamentos):
    """O caixa da Virada lido do livro em reais. None se ainda não foi liquidado."""
    deste = [e for e in lancamentos if e.get("poolId") == draw["id"]]
    if not deste:
        return None
    soma = {}
    for e in deste:
        soma[e["type"]] = soma.get(e["type"], 0) + e["amountCents"]
    saldo = sum(e["amountCents"] for e in deste)
    div = V.divisao_por_cota(saldo, draw.get("participants") or [])
    return {"disponivel": soma.get("CARRYOVER_IN", 0), "apostas": -soma.get("TICKET_PURCHASE", 0),
            "premio": soma.get("PRIZE_CREDIT", 0), "ajustes": soma.get("OPERATOR_ADJUSTMENT", 0),
            "saldo": saldo, "divisao": div}


def monta_template(draw, lancamentos):
    """
    HTML do e-mail com {primeiro} e {sua_parte} por preencher. Puro.

    Devolve (html, avisos). O CÓDIGO DE APROVAÇÃO é o hash deste template + assunto: o que é igual
    para todo mundo. A parte pessoal (nome e valor da pessoa) deriva das cotas, que estão no data.js.
    """
    r = draw.get("result") or {}
    if not r.get("numbers"):
        raise V.ResultadoRecusado("o resultado da Virada ainda não foi registrado no data.js")
    resultado = V.resultado_do_data_js(draw)
    apostas = V.apostas_do_sorteio(draw)
    pr = V.premio(apostas, resultado)
    if V.reais_para_centavos(r.get("premiosGanhos") or 0) != pr["totalCents"]:
        raise V.ResultadoRecusado("PREMIO_DIVERGENTE entre o data.js e o motor — não monto o e-mail")
    caixa = caixa_em_reais(draw, lancamentos)
    avisos = [] if caixa else ["CAIXA_NAO_LIQUIDADO"]

    sorteados = resultado["numbers"]
    proc = ("conferido em duas fontes públicas independentes (" + ", ".join(resultado["fontes"]) + ")"
            if resultado["verificacao"] == "DUAS_FONTES" else
            "informado pelo organizador a partir da divulgação oficial da Caixa")
    linhas_rateio = "".join(
        f'<tr><td style="padding:3px 0;color:#475569">{V.NOME_FAIXA[f]} ({f} acertos)'
        f'{"" if f not in resultado["ganhadores"] else " · " + format(int(resultado["ganhadores"][f]), ",").replace(",", ".") + " ganhadores"}</td>'
        f'<td style="padding:3px 0;text-align:right;font-weight:bold;white-space:nowrap">{V.brl(resultado["rateioCents"][f])}</td></tr>'
        for f in V.FAIXAS if f in resultado["rateioCents"])

    if pr["linhas"]:
        premiados = "".join(
            f'<div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:6px;padding:8px 10px;margin:0 0 8px">'
            f'<div style="font-size:12px;color:#475569;margin-bottom:4px">Jogo {l["jogo"]:02d} · '
            f'{len(apostas[l["jogo"] - 1]["numbers"])} números</div>'
            f'{_bolas(apostas[l["jogo"] - 1]["numbers"], sorteados)}'
            f'<div style="font-size:13px;font-weight:bold;color:{VERDE_ESCURO}">{esc(l["label"])} · {V.brl(l["amountCents"])}</div></div>'
            for l in pr["linhas"])
        resumo_premio = (f'<p style="font-size:15px;margin:12px 0 4px"><strong>Ganhamos {V.brl(pr["totalCents"])}</strong> '
                         f'em {len(pr["linhas"])} de {len(apostas)} jogos (valor do rateio oficial, antes do '
                         f'imposto de renda que a Caixa retém na fonte).</p>')
    else:
        premiados = ""
        resumo_premio = (f'<p style="font-size:15px;margin:12px 0 4px">Nenhum dos nossos {len(apostas)} jogos foi '
                         f'premiado desta vez.</p>')

    if caixa:
        d = caixa["divisao"]
        linhas = [("Reais disponíveis para a compra", V.brl(caixa["disponivel"])),
                  ("Apostas", "-" + V.brl(caixa["apostas"]))]
        if caixa["premio"]:
            linhas.append(("Prêmio (rateio oficial, bruto)", V.brl(caixa["premio"])))
        if caixa["ajustes"]:
            linhas.append(("Imposto de renda retido pela Caixa", V.brl(caixa["ajustes"])))
        linhas.append(("Saldo do bolão em reais", V.brl(caixa["saldo"])))
        linhas.append((f"Por cota ({d['cotas']} cotas)", V.brl(d["porCotaCents"])))
        tabela = "".join(
            f'<tr><td style="padding:3px 0;color:#475569">{esc(k)}</td>'
            f'<td style="padding:3px 0;text-align:right;font-weight:bold;white-space:nowrap">{esc(v)}</td></tr>' for k, v in linhas)
        bloco_caixa = (
            f'<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:14px;margin:16px 0">'
            f'<div style="font-size:11px;color:#666;text-transform:uppercase;margin-bottom:8px">Caixa do bolão (em reais)</div>'
            f'<table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">{tabela}</table>'
            f'<p style="font-size:13px;margin:10px 0 0">{{sua_parte}}</p>'
            f'<p style="font-size:12px;color:#666;margin:8px 0 0">O dinheiro fica em reais. Nada é convertido '
            f'para dólar sem decisão do grupo; se decidirmos converter, usamos a cotação PTAX de venda do Banco '
            f'Central do dia da conversão. Cada um cuida dos próprios impostos.</p></div>')
    else:
        bloco_caixa = ('<p style="font-size:13px;color:#475569">O caixa em reais ainda está sendo fechado; '
                       'o saldo e a divisão por cota aparecem no site.</p>')

    corpo = f"""<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
{{faixa_previa}}<div style="max-width:600px;margin:0 auto;padding:12px">
<div style="background:{VERDE};color:#fff;padding:18px;border-radius:8px 8px 0 0">
  <div style="font-size:20px;font-weight:bold">Mega da Virada 2026 — resultado</div>
  <div style="font-size:13px;opacity:.9">Concurso {int(resultado["concurso"])} · {esc(draw["drawing"]["drawDateLabel"])}</div>
</div>
<div style="background:#fff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;padding:16px">
<p style="font-size:15px;margin:0 0 12px">Oi {{primeiro}},</p>
<div style="font-size:11px;color:#666;text-transform:uppercase;margin-bottom:6px">Dezenas sorteadas</div>
{_bolas(sorteados, sorteados)}
<div style="font-size:11px;color:#666;margin:2px 0 12px">{"-".join(f"{n:02d}" for n in sorteados)} · {esc(proc)}</div>
{resumo_premio}
{premiados}
<div style="font-size:11px;color:#666;text-transform:uppercase;margin:14px 0 4px">Rateio oficial (por ganhador)</div>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">{linhas_rateio}</table>
{bloco_caixa}
<p style="font-size:13px"><a href="{SITE}" style="color:{VERDE_ESCURO};font-weight:bold">Ver todos os jogos no site</a></p>
<p style="font-size:11px;color:#999;border-top:1px solid #e2e8f0;padding-top:8px">Ferrari Lotteries · Mega da Virada.
Resultado registrado em {esc(r.get("checkedAt"))}. Este e-mail é informativo e não constitui aconselhamento fiscal ou financeiro.</p>
</div></div></body></html>"""
    return corpo, avisos


def codigo_de_aprovacao(template):
    return hashlib.sha256((ASSUNTO + "\n" + template).encode("utf-8")).hexdigest()[:16]


def personaliza(template, nome, cotas, caixa, previa=False):
    if caixa:
        parte = (f"Sua parte ({cotas} cota{'s' if cotas != 1 else ''}): "
                 f"<strong>{V.brl(caixa['divisao']['porCotaCents'] * cotas)}</strong>")
    else:
        parte = ""
    faixa = ('<div style="background:#fff3cd;color:#7a5b00;text-align:center;padding:8px;font-weight:bold;'
             'font-size:13px">PRÉVIA para o organizador — ainda não foi enviado aos participantes.</div>'
             if previa else "")
    return (template.replace("{primeiro}", esc(primeiro_nome(nome))).replace("{sua_parte}", parte)
            .replace("{faixa_previa}", faixa))


# ── TRANSPORTE ─────────────────────────────────────────────────────────────────────────────────
def real_send_allowed():
    if os.environ.get("PYTEST_CURRENT_TEST") or os.environ.get("BOLAO_TEST_RUN"):
        if _TRANSPORT is None:
            return False, "processo de teste"
    if os.environ.get(_ALLOW_ENV) == _ALLOW_TOKEN:
        return True, None
    return False, f"sem autorizacao explicita ({_ALLOW_ENV})"


def send_email(addr, subject, html_msg):
    ok, motivo = real_send_allowed()
    if not ok:
        return False, f"EMAIL_SEND_BLOCKED: {motivo}"
    # Provedor escolhido em bolao/shared/scripts/email_transport.py (EmailJS por padrão).
    try:
        url, body, headers = email_transport.build_request(addr, subject, html_msg, emailjs=_EMAILJS)
    except email_transport.EmailConfigError as e:
        return False, f"EMAIL_CONFIG: {e}"
    if _TRANSPORT is not None:
        st, _ = _TRANSPORT(url, body, headers)
    else:
        st = email_transport.post(url, body, headers)
    return (isinstance(st, int) and 200 <= st < 300) or st == "ok", f"HTTP {st}"


def chave(email, draw_id=V.SORTEIO):
    return f"virada-result:{draw_id}:v1:" + hashlib.sha256(email.encode()).hexdigest()[:16]


# ── CONTATOS (só no runner, a partir dos segredos) ─────────────────────────────────────────────
def contatos_padrao(draw_id):
    import send_result_email as S
    return S.load_participants_from_private_env(draw_id) or []


def _norm(n):
    import unicodedata
    n = unicodedata.normalize("NFKD", n or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", n).strip().lower()


def resolve(draw, contatos):
    """(destinatarios, sem_contato). Destinatário = participante do sorteio com e-mail. Puro."""
    por_nome = {_norm(c.get("name")): (c.get("email") or "").strip() for c in contatos}
    dest, faltam = [], []
    for p in draw.get("participants") or []:
        e = por_nome.get(_norm(p.get("name")))
        if e and re.match(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$", e):
            dest.append({"name": p["name"], "email": e.lower(), "cotas": int(p.get("cotas") or 0)})
        else:
            faltam.append(p.get("name"))
    if len({d["email"] for d in dest}) != len(dest):
        faltam.append("(endereço repetido entre participantes)")
    return dest, faltam


def main(argv=None, data_js=None, ledger_brl=None, contatos=None, m8m9=None, saida=print):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--preview", action="store_true")
    g.add_argument("--apply", action="store_true")
    ap.add_argument("--aprovado", help="código de aprovação (impresso no dry-run e na prévia)")
    ap.add_argument("--out", help="onde gravar a prévia HTML no dry-run")
    a = ap.parse_args(argv)

    import register_virada_result as R
    draws = R.carrega_draws(data_js or DATA_JS)
    draw = next((d for d in draws if d.get("id") == V.SORTEIO and d.get("gameType") == V.JOGO), None)
    saida("=" * 72)
    saida(f"  MEGA DA VIRADA — E-MAIL DE RESULTADO ({'dry-run' if a.dry_run else 'prévia' if a.preview else 'envio'})")
    saida("=" * 72)
    if draw is None:
        saida("  sorteio da Virada não está no data.js\n\n  VIRADA_EMAIL_STATUS = DRAW_NOT_FOUND")
        return 2
    lancamentos = V.L.le_ledger(ledger_brl or V.L.LEDGER_BRL)
    try:
        template, avisos = monta_template(draw, lancamentos)
    except (V.ResultadoRecusado, ValueError) as e:
        saida(f"  🛑 {e}\n\n  VIRADA_EMAIL_STATUS = NOT_READY")
        return 3
    caixa = caixa_em_reais(draw, lancamentos)
    codigo = codigo_de_aprovacao(template)
    saida(f"  participantes do sorteio   {len(draw.get('participants') or [])}")
    saida(f"  caixa em reais liquidado   {'sim' if caixa else 'NÃO'}")
    saida(f"  código de aprovação        {codigo}")
    if ASSUNTO_ESCAPAVEL.search(ASSUNTO):
        saida("  🛑 assunto com caractere que o EmailJS escapa\n\n  VIRADA_EMAIL_STATUS = SUBJECT_UNSAFE")
        return 8

    if a.dry_run:
        destino = Path(a.out) if a.out else PREVIA_PADRAO
        destino.parent.mkdir(parents=True, exist_ok=True)
        org = next((p for p in draw.get("participants") or [] if p.get("status") == "organizador"),
                   (draw.get("participants") or [{}])[0])
        destino.write_text(personaliza(template, org.get("name"), int(org.get("cotas") or 1), caixa, previa=True),
                           encoding="utf-8")
        saida(f"  prévia gravada em          {destino}")
        saida("\n  DRY-RUN — nenhum e-mail enviado, nenhuma linha gravada")
        saida("\n  VIRADA_EMAIL_STATUS = DRY_RUN_OK")
        return 0

    permitido, motivo = real_send_allowed()
    if not permitido:
        saida(f"\n  🛑 envio não autorizado: {motivo}\n\n  VIRADA_EMAIL_STATUS = BLOCKED_UNAUTHORIZED")
        return 4

    if a.preview:
        import send_result_email as S   # ADMIN_EMAIL: o endereço do organizador, já no repositório
        org = next((p for p in draw.get("participants") or [] if p.get("status") == "organizador"), {})
        ok, msg = send_email(S.ADMIN_EMAIL, "[PRÉVIA] " + ASSUNTO,
                             personaliza(template, org.get("name"), int(org.get("cotas") or 1), caixa, previa=True))
        saida(f"\n  prévia {'enviada ao organizador' if ok else 'FALHOU: ' + msg}")
        saida(f"  para enviar a todos, depois de conferir: --apply --aprovado {codigo}")
        saida("\n  VIRADA_EMAIL_STATUS = " + ("PREVIEW_SENT" if ok else "PREVIEW_FAILED"))
        return 0 if ok else 1

    # ── envio a todos ───────────────────────────────────────────────────────────────────────
    if a.aprovado != codigo:
        saida(f"\n  🛑 código de aprovação {'ausente' if not a.aprovado else 'diferente'}: o conteúdo atual é "
              f"{codigo}. Rode a prévia, confira e aprove ESTE código.\n\n  VIRADA_EMAIL_STATUS = NOT_APPROVED")
        return 5
    if not caixa:
        saida("\n  🛑 o caixa em reais não foi liquidado (settle_draw.py --draw 2027-01-01) — o e-mail "
              "afirmaria um caixa que não existe.\n\n  VIRADA_EMAIL_STATUS = NOT_SETTLED")
        return 6
    dest, faltam = resolve(draw, contatos if contatos is not None else contatos_padrao(V.SORTEIO))
    saida(f"  destinatários resolvidos   {len(dest)}")
    if faltam:
        saida(f"\n  🛑 {len(faltam)} participante(s) sem contato resolvido — TUDO OU NADA: zero enviados."
              f"\n\n  VIRADA_EMAIL_STATUS = RECIPIENT_SET_INCOMPLETE")
        return 7

    if m8m9 is None:
        import m8m9 as _m
        m8m9 = _m
    enviados, pulados, falhos = 0, 0, 0
    for d in dest:
        k = chave(d["email"])
        st = m8m9.status(k)
        if st and st.get("status") == "sent":
            pulados += 1
            continue
        tipo = "virada-result." + k.split(":", 1)[1]
        evento_id, _ = m8m9.emit_outbox(k, tipo, payload={"draw": V.SORTEIO, "codigo": codigo})
        trabalho = m8m9.claim(f"virada-result-{os.getpid()}", event_type=tipo)
        if trabalho is None:
            pulados += 1
            continue
        try:
            sucesso, _ = send_email(d["email"], ASSUNTO, personaliza(template, d["name"], d["cotas"], caixa))
        except Exception:  # noqa: BLE001 — vira transient e é reprocessado; nada de endereço no log
            sucesso = False
        m8m9.settle(trabalho.get("outbox_event_id", evento_id), "success" if sucesso else "transient_failure",
                    provider_message_id="emailjs" if sucesso else None,
                    failure_category=None if sucesso else "provider_error")
        if sucesso:
            enviados += 1
        else:
            falhos += 1
        if _TRANSPORT is None:
            time.sleep(1.5)
    saida(f"\n  enviados {enviados} · já enviados antes {pulados} · falharam {falhos}")
    if falhos:
        saida("\n  VIRADA_EMAIL_STATUS = PARTIAL (rodar de novo reenvia só quem falhou)")
        return 1
    saida("\n  VIRADA_EMAIL_STATUS = SENT")
    return 0


if __name__ == "__main__":
    sys.exit(main())
