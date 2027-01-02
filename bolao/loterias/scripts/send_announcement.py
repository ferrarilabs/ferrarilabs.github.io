#!/usr/bin/env python3
"""
Convite e lembretes da MEGA DA VIRADA 2026 — para todos os participantes de todos os bolões.

─── O QUE O ORGANIZADOR PEDIU (2026-12-09) ─────────────────────────────────────────────────────

  "manda email para todos avisando que vamos jogar ... pode enviar para todos os participantes
   ate de outros bolões"  -> CONVITE para quem já participou de qualquer bolão (loterias, Copa,
                             Brasileirão, Copa do Brasil), cada endereço uma vez.
  "conforme for chegando perto do prazo mande email para os que nao participaram ainda ... 15
   dias antes, 10 dias antes, 5 dias antes e até 1 dia antes do prazo"
                          -> LEMBRETES só para quem ainda não entrou no sorteio de 2027-01-01.

Os textos são os APROVADOS pelo organizador e moram em ONDAS abaixo. Texto novo = aprovação
nova: o hash de cada texto é gravado em TEXTOS_APROVADOS e o envio real recusa texto que não
bate (um ajuste "pequeno" no texto sem aprovação deixa de sair).

─── DE ONDE VÊM OS ENDEREÇOS (só no runner confiável) ─────────────────────────────────────────

  loterias  segredos POWERBALL_PRIVATE_* resolvidos pelo MESMO parser do e-mail de resultado
            (send_result_email.load_participants_from_private_env), sorteio a sorteio.
  futebol   bolao_state (main = Copa 2026, br2026, cdb2026) com a chave de serviço:
            participantEmail de cada entrada.

Deduplicação por endereço (minúsculo). Domínio reservado (.invalid, .test, example.*) nunca recebe.
Nada de endereço, nome completo ou contato vai para o log: só contagens. O log do runner é público.

─── EXATAMENTE UMA VEZ POR PESSOA E POR ONDA ──────────────────────────────────────────────────

Cada (onda, destinatário) vira uma obrigação durável no banco (bolao.outbox_events, ponte m8m9)
com chave determinística `announcement:mega-virada-2026:<onda>:v1:<sha256(email)[:16]>`. Já `sent`: pula.
Rodar de novo, cair no meio ou o agendador disparar duas vezes não manda segundo e-mail.

─── PORTÕES (fecham por padrão) ───────────────────────────────────────────────────────────────

    --dry-run (padrão do workflow)   lê, conta e para. Nenhum provedor, nenhuma linha no banco.
    BOLAO_ALLOW_REAL_SEND="I UNDERSTAND"   sem isso, nada sai
    texto aprovado                    hash do texto da onda = TEXTOS_APROVADOS[onda]
    janela da onda                    lembrete só no dia dele ou depois, e nunca depois do prazo
    conjunto completo                 sorteio com participante sem contato -> não envia lembrete
                                      (mandaria "você ainda não entrou" para quem já pagou)

Uso (no runner):
    python3 send_announcement.py --onda convite --dry-run
    python3 send_announcement.py --onda convite --apply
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
from datetime import datetime, timedelta, timezone
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
sys.path.insert(0, str(AQUI.parents[1] / "shared" / "scripts"))

SUPABASE_URL = "https://cmhqkkfczotdnssupkni.supabase.co"
ESTADOS_FUTEBOL = ("main", "br2026", "cdb2026")   # main = Copa do Mundo 2026
SORTEIO = "2027-01-01"
PRAZO = datetime.fromisoformat("2026-12-29T23:59:00-05:00")
SITE = "https://www.ferrarilabs.com/bolao/loterias/"
COTACAO_URL = "https://www.google.com/finance/quote/USD-BRL"   # dólar comercial ao vivo

EMAILJS_URL = "https://api.emailjs.com/api/v1.0/email/send"
EMAILJS_KEY = "GBZFujsJBET6modve"
EMAILJS_SVC = "service_o4hyzxr"
EMAILJS_TMPL = "template_xq7yzzb"
# Copiados verbatim dos senders comprovados (ver o comentário em
# bolao/cdb2026/scripts/send_invitation_email.py): o EmailJS valida a Origin contra a allowlist do
# painel dele, e um valor fora da lista devolve 403 para todos.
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

# {pix} é a chave Pix (CPF do organizador) e {email_comprovante} o e-mail dele para o comprovante.
# NÃO moram no repositório, que é público e tem portões de dado pessoal: vêm dos segredos
# LOTERIAS_PIX_KEY e LOTERIAS_RECEIPT_EMAIL só na hora do envio e nunca vão para o log. O hash de
# aprovação cobre o texto COM as marcações — o texto aprovado é o mesmo.
PAGAMENTO = """Como pagar (US$ 10 por cota):
- Zelle: 914-406-5027
- Venmo: @Eduardo-Ferrari
- Cash App: $EduardoFerrari
- Pix, para quem está no Brasil: o equivalente a US$ 10 por cota em reais, pelo dólar comercial do dia e da hora do pagamento (cotação ao vivo: https://www.google.com/finance/quote/USD-BRL). Chave Pix (CPF): {pix}
  No comentário do Pix, escreva "Bolão Mega da Virada". Depois do Pix, mande o comprovante para {email_comprovante}. Isso é obrigatório: sem o comprovante eu não consigo identificar o pagamento e a cota não entra."""

PRAZO_FIRME = ("O prazo é firme e não haverá exceções: depois dele eu transfiro o dinheiro para o Brasil e "
               "compro os jogos, e essa transação não tem como ser refeita para incluir mais alguém.")

LISTA = """Depois de pagar, seu nome aparece na lista do bolão: https://www.ferrarilabs.com/bolao/loterias/
Se em algumas horas ele não aparecer, me avise pelo WhatsApp."""

def _lembrete(faltam, desde):
    abertura = ("o prazo para entrar é amanhã, terça-feira, 29/12, às 23h59 (horário de Nova York)."
                if faltam == 1 else
                f"faltam {faltam} dias. O prazo para entrar é terça-feira, 29/12/2026, às 23h59 "
                "(horário de Nova York).")
    return {
        "desde": desde,
        "so_quem_nao_entrou": True,
        "assunto": ("Último dia amanhã: bolão da Mega da Virada (prazo 29.12, 23h59 NY)" if faltam == 1
                    else f"Bolão da Mega da Virada: faltam {faltam} dias para entrar (prazo 29.12)"),
        "corpo": """Oi {primeiro},

Lembrete do bolão da Mega da Virada 2026: """ + abertura + " " + PRAZO_FIRME + """

- Sorteio: sexta-feira, 01/01/2027, às 11h de Brasília (9h em Nova York)
- Prêmio estimado pela Caixa: mais de R$ 1 bilhão
- Cota: US$ 10. Pode comprar mais de uma; cada cota vale uma parte igual do bolão.
- É um bolão de loteria, separado dos bolões de futebol.

""" + PAGAMENTO + """

""" + LISTA + """

Abraço,
Eduardo Ferrari""",
    }


# ── TEXTOS (aprovados pelo organizador; ver TEXTOS_APROVADOS) ──────────────────────────────────
ONDAS = {
    "convite": {
        "desde": None,
        "so_quem_nao_entrou": False,
        "assunto": "Bolão da Mega da Virada 2026: quer participar? Pagamento até 29.12",
        "corpo": """Oi {primeiro},

Vamos fazer um bolão da Mega da Virada 2026, e você está convidado. É um bolão de loteria, separado dos bolões de futebol.

O sorteio
- Sexta-feira, 01/01/2027, às 11h de Brasília (9h em Nova York)
- Prêmio estimado pela Caixa: mais de R$ 1 bilhão

A cota
- US$ 10 por cota. Pode comprar mais de uma; cada cota vale uma parte igual do bolão.
- Todo o dinheiro das cotas vira apostas da Mega-Sena, que eu compro pelo app da Caixa. A conversão de dólar para real é a do dia da transferência Nubank US → Nubank BR, sem taxas.
- Antes do sorteio, todos os jogos e o comprovante ficam no site, e os números vão por e-mail.
- Se por algum motivo a compra não puder ser feita, devolvo o valor da cota.

Se ganharmos
- Contam todos os prêmios: sena, quina e quadra.
- O prêmio fica em reais. Se o grupo decidir converter, usamos o dólar comercial do dia (cotação PTAX do Banco Central).
- A Caixa retém o imposto de renda na fonte, e o que recebermos é dividido igualmente por cota.

PRAZO: pagamento até terça-feira, 29/12/2026, às 23h59 (horário de Nova York), contando a hora em que o pagamento chega. """ + PRAZO_FIRME + """

""" + PAGAMENTO + """

""" + LISTA + """

Abraço,
Eduardo Ferrari""",
    },
    # Lembretes só para quem AINDA NÃO entrou (pedido do organizador, 2026-12-09), às 10h de NY.
    "lembrete-15": _lembrete(15, "2026-12-14T10:00:00-05:00"),
    "lembrete-10": _lembrete(10, "2026-12-19T10:00:00-05:00"),
    "lembrete-5": _lembrete(5, "2026-12-24T10:00:00-05:00"),
    "lembrete-1": _lembrete(1, "2026-12-28T10:00:00-05:00"),
}

# sha256 do (assunto + "\n" + corpo) de cada onda APROVADA. Texto sem entrada aqui, ou com hash
# diferente, não é enviado de verdade — só aparece no --dry-run.
TEXTOS_APROVADOS = {
    # aprovado em 2026-12-09 ("pode mandar assim, prazo 23h59 de NY"), com as mudanças pedidas
    # depois: prêmio fica em reais / PTAX se convertermos, prazo firme sem exceções, e a versão "à
    # prova de perguntas óbvias" com Pix e devolução ("pode botar meu CPF ... pode ficar") e o
    # comprovante do Pix por e-mail ("pede para as pessoas mandarem o comprovante de pix para meu email")
    # e o comentário "Bolão Mega da Virada" no Pix, com o link da cotação ao vivo
    # 2026-12-10: data do assunto "29/12" -> "29.12" em todas as ondas (o EmailJS escapa "/" e o
    # convite chegou com "29&#x2F;12"). Pedido do organizador: "tem que ajustar essas coisas
    # cosmeticas antes de sair qualquer coisa". Só o assunto mudou; o corpo é o mesmo aprovado.
    "convite": "71a242e5edf4b26fb1f61016c694966997a420064c1e7ef9543b70cc203fd226",
    # lembretes aprovados em 2026-12-09 ("pode aprovar os lembretes e mandar quando passar")
    "lembrete-15": "fbb1ee4fb02da31582e939280da671e3aeda0dc44124c07409204d8add1d0bba",
    "lembrete-10": "8dbcad04fb778ef3e73fa2259bdf3a6b12dbc687ef0c8febe74c5f8f03441d1a",
    "lembrete-5": "375fb0e15581e6e30de20bdb34bd676e767892e8c56f0975a8fce9f8ced1acda",
    "lembrete-1": "4c10e9828cd4a3707bee4002c9da816a93e1577f9c97c426a1de35dc061951c8",
}


# O assunto passa pelo template do EmailJS com {{chaves duplas}}, que escapa HTML no servidor: "/"
# chegou como o texto literal "&#x2F;" no convite de 2026-12-09 ("Pagamento até 29&#x2F;12").
# Mesmo motivo de subjectSafeDate() em email/render.mjs e _fmt_date_range_subject() no BR2026:
# data de assunto usa ".". O corpo vai por {{{html_message}}} e não é afetado.
ASSUNTO_ESCAPAVEL = re.compile(r"[/&<>\"'`=]")


def assunto_seguro(assunto):
    return not ASSUNTO_ESCAPAVEL.search(assunto)


def hash_texto(onda):
    o = ONDAS[onda]
    return hashlib.sha256((o["assunto"] + "\n" + o["corpo"]).encode("utf-8")).hexdigest()


# ── ENDEREÇOS ──────────────────────────────────────────────────────────────────────────────────
CPF_RE = re.compile(r"^\d{3}\.\d{3}\.\d{3}-\d{2}$")
EMAIL_RE = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[A-Za-z]{2,}$")
RESERVADOS = (".invalid", ".test", ".example", ".localhost")


def dominio_reservado(dominio):
    """Domínio reservado (RFC 2606/6761) nunca recebe: é endereço de teste, não de gente."""
    return dominio.endswith(RESERVADOS) or dominio.startswith("example.") or ".example." in dominio


def normaliza_email(e):
    e = (e or "").strip().rstrip(",").strip().lower()
    if not EMAIL_RE.match(e):
        return None
    if dominio_reservado(e.split("@", 1)[1]):
        return None
    return e


def normaliza_nome(n):
    import unicodedata
    n = unicodedata.normalize("NFKD", n or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", n).strip().lower()


def primeiro_nome(n):
    n = (n or "").strip()
    return n.split()[0].capitalize() if n else "tudo bem"


def junta(fontes):
    """Puro. fontes: lista de (origem, nome, email). Devolve {email: {"nome", "origens"}}."""
    pessoas = {}
    for origem, nome, email in fontes:
        e = normaliza_email(email)
        if not e:
            continue
        p = pessoas.setdefault(e, {"nome": (nome or "").strip(), "origens": set()})
        if not p["nome"] and nome:
            p["nome"] = nome.strip()
        p["origens"].add(origem)
    return pessoas


def ja_entraram(pessoas, nomes_participantes, emails_participantes):
    """Puro. Endereços que JÁ estão no sorteio (por e-mail ou por nome)."""
    nomes = {normaliza_nome(n) for n in nomes_participantes}
    mails = {normaliza_email(e) for e in emails_participantes} - {None}
    return {e for e, p in pessoas.items() if e in mails or normaliza_nome(p["nome"]) in nomes}


def _sb_key():
    k = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not k:
        raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY ausente — só roda no runner confiável "
                           "(sem ela a leitura voltaria vazia e pareceria 'ninguém para avisar')")
    return k


def contatos_futebol():
    key = _sb_key()
    ids = ",".join(ESTADOS_FUTEBOL)
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/bolao_state?id=in.({ids})&select=id,state",
        headers={"apikey": key, "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        linhas = json.loads(r.read().decode("utf-8"))
    achados = {l["id"] for l in linhas}
    faltando = set(ESTADOS_FUTEBOL) - achados
    if faltando:
        raise RuntimeError(f"bolao_state sem as linhas {sorted(faltando)} — lista incompleta, não envio")
    out = []
    for l in linhas:
        for e in ((l.get("state") or {}).get("entries") or []):
            # Quem PARTICIPA, não quem pagou: o organizador pagou entradas de outras pessoas e o
            # e-mail delas saía com "Oi Eduardo" (2026-12-20).
            nome = e.get("participantName") or e.get("payerName") or e.get("entryName") or ""
            out.append((f"futebol:{l['id']}", nome, e.get("participantEmail")))
    return out


def contatos_loterias():
    import send_result_email as S
    out = []
    ids = [d["id"] for lista in S.DRAWS.values() for d in lista]
    for draw_id in ids:
        for p in S.load_participants_from_private_env(draw_id) or []:
            out.append(("loterias", p.get("name"), p.get("email")))
    return out


def ajustes():
    """Ajustes privados do organizador (segredo LOTERIAS_ANNOUNCEMENT_OVERRIDES, JSON), nunca no repo:
      {"excluir": [e-mails que não recebem NENHUMA onda],
       "nomes": {e-mail: nome usado na saudação},
       "aliases": {nome do participante no sorteio: e-mail}}
    Ausente = sem ajustes. JSON inválido = erro (não envio às cegas)."""
    bruto = (os.environ.get("LOTERIAS_ANNOUNCEMENT_OVERRIDES") or "").strip()
    if not bruto:
        return {"excluir": set(), "nomes": {}, "aliases": {}}
    try:
        d = json.loads(bruto)
    except ValueError as exc:
        raise RuntimeError("LOTERIAS_ANNOUNCEMENT_OVERRIDES não é JSON válido — não envio") from exc
    return {"excluir": {normaliza_email(e) for e in d.get("excluir") or []} - {None},
            "nomes": {normaliza_email(e): n for e, n in (d.get("nomes") or {}).items() if normaliza_email(e)},
            "aliases": {normaliza_nome(n): e for n, e in (d.get("aliases") or {}).items()}}


def aplica_ajustes(pessoas, aj):
    """Puro. Tira os excluídos e corrige o nome da saudação."""
    out = {}
    for e, p in pessoas.items():
        if e in aj["excluir"]:
            continue
        out[e] = dict(p, nome=aj["nomes"].get(e, p["nome"]))
    return out


def nomes_no_banco():
    """Nomes de quem JÁ pagou a Virada, lidos do BANCO (fonte de verdade). O data.js só é
    sincronizado antes da compra: em 19/12/2026 ele tinha só o organizador e o lembrete foi para
    quem já tinha pago."""
    key = _sb_key()
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/rpc/lottery_public_open_draws", data=b"{}", method="POST",
        headers={"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        linhas = json.loads(r.read().decode("utf-8"))
    nomes = [l["name"] for l in linhas if str(l.get("draw_date")) == SORTEIO and l.get("name")]
    if not nomes:
        raise RuntimeError(f"banco sem participantes em {SORTEIO} — lista incompleta, não envio")
    return nomes


def participantes_do_sorteio():
    """(nomes, emails, sem_email) de quem já está na Virada: banco + data.js, e-mail pelo segredo
    de contatos ou pelos aliases do organizador. `sem_email` = nomes sem e-mail resolvido (o main
    ainda tenta casar pelo nome com a lista de contatos antes de suspender)."""
    import send_result_email as S
    draw = next((d for lista in S.DRAWS.values() for d in lista if d.get("id") == SORTEIO), None)
    if draw is None:
        raise RuntimeError(f"sorteio {SORTEIO} não está no data.js")
    nomes = [p["name"] for p in (draw.get("participants") or []) if p.get("name")]
    for n in nomes_no_banco():
        if normaliza_nome(n) not in {normaliza_nome(x) for x in nomes}:
            nomes.append(n)
    resolvidos = {normaliza_nome(p.get("name")): p.get("email")
                  for p in (S.load_participants_from_private_env(SORTEIO) or [])}
    resolvidos.update(ajustes()["aliases"])
    emails = [resolvidos.get(normaliza_nome(n)) for n in nomes]
    sem_email = [n for n, e in zip(nomes, emails) if not e]
    return nomes, [e for e in emails if e], sem_email


def sem_contato_real(sem_email, pessoas):
    """Puro. Dos participantes sem e-mail resolvido, os que também não casam pelo NOME com nenhum
    contato: não dá para saber qual endereço tirar, então o lembrete é suspenso."""
    nomes = {normaliza_nome(p["nome"]) for p in pessoas.values()}
    return [n for n in sem_email if normaliza_nome(n) not in nomes]


# ── ENVIO ──────────────────────────────────────────────────────────────────────────────────────
def real_send_allowed():
    if os.environ.get("PYTEST_CURRENT_TEST") or os.environ.get("BOLAO_TEST_RUN"):
        return False, "processo de teste"
    if os.environ.get(_ALLOW_ENV) == _ALLOW_TOKEN:
        return True, None
    return False, f"sem autorizacao explicita ({_ALLOW_ENV})"


def corpo_html(texto):
    blocos = []
    for par in texto.split("\n\n"):
        linhas = [html.escape(l) for l in par.split("\n")]
        blocos.append('<p style="margin:0 0 12px;line-height:1.5">' + "<br>".join(linhas) + "</p>")
    h = "".join(blocos)
    for url in (SITE, COTACAO_URL):
        h = h.replace(html.escape(url), f'<a href="{url}">{url}</a>')
    return f'<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#1f2937">{h}</div>'


def send_email(addr, subject, html_msg):
    if _TRANSPORT is None:
        ok, motivo = real_send_allowed()
        if not ok:
            return False, f"EMAIL_SEND_BLOCKED: {motivo}"
    # Provedor escolhido em bolao/shared/scripts/email_transport.py (EmailJS por padrão).
    try:
        url, body, headers = email_transport.build_request(addr, subject, html_msg, emailjs=_EMAILJS)
    except email_transport.EmailConfigError as e:
        return None, f"EMAIL_CONFIG: {e}"
    if _TRANSPORT is not None:
        return _TRANSPORT(url, body, headers)
    st = email_transport.post(url, body, headers)
    return st, ("ok" if isinstance(st, int) and 200 <= st < 300 else f"HTTP {st}")


def chave(onda, email):
    return f"announcement:mega-virada-2026:{onda}:v1:" + hashlib.sha256(email.encode()).hexdigest()[:16]


def janela_ok(onda, agora):
    o = ONDAS[onda]
    if agora > PRAZO:
        return False, "prazo de pagamento já passou"
    if o["desde"] and agora < datetime.fromisoformat(o["desde"]):
        return False, f"antes do dia do lembrete ({o['desde']})"
    return True, None


# Quanto tempo depois do horário marcado (`desde`) a onda ainda vale para a rodada agendada.
# O cron do GitHub chega a atrasar ~20h (14/12/2026: a rodada das 10h só rodou no dia 15 e o
# lembrete-15 não saiu). Com 24h de tolerância e várias rodadas por dia, uma rodada atrasada ainda
# manda o lembrete devido; o texto ("faltam N dias") fica, no máximo, um dia adiantado. Não duplica:
# cada (onda, e-mail) tem chave própria na outbox e quem já recebeu é pulado.
TOLERANCIA_AGENDADA = timedelta(hours=24)


def onda_do_dia(agora):
    """Onda de lembrete vigente em `agora` (desde <= agora < desde + 24h), ou None. Puro."""
    vigente, inicio = None, None
    for nome, o in ONDAS.items():
        if not o["desde"]:
            continue
        desde = datetime.fromisoformat(o["desde"])
        if desde <= agora < desde + TOLERANCIA_AGENDADA and (inicio is None or desde > inicio):
            vigente, inicio = nome, desde
    return vigente


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--onda", required=True, choices=sorted(ONDAS) + ["agendada"],
                    help="'agendada' = o lembrete vigente (até 24h depois do horário marcado), usado pelo cron do workflow")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    a = ap.parse_args(argv)
    if a.onda == "agendada":
        hoje = onda_do_dia(datetime.now(timezone.utc))
        if hoje is None:
            print("  nenhum lembrete agendado para hoje — nada a fazer")
            print("\n  ANNOUNCEMENT_STATUS = NOTHING_SCHEDULED")
            return 0
        a.onda = hoje
    onda = ONDAS[a.onda]

    print("=" * 72)
    print(f"  MEGA DA VIRADA 2026 — {a.onda.upper()}")
    print("=" * 72)
    agora = datetime.now(timezone.utc)
    ok, motivo = janela_ok(a.onda, agora)
    if not ok:
        print(f"  fora da janela: {motivo} — nada a fazer")
        print("\n  ANNOUNCEMENT_STATUS = OUT_OF_WINDOW")
        return 0

    fontes = contatos_loterias() + contatos_futebol()
    pessoas = junta(fontes)
    por_origem = {}
    for p in pessoas.values():
        for o in p["origens"]:
            por_origem[o] = por_origem.get(o, 0) + 1
    print(f"  endereços únicos      {len(pessoas)}")
    for o in sorted(por_origem):
        print(f"    {o:<22} {por_origem[o]}")

    aj = ajustes()
    pessoas = aplica_ajustes(pessoas, aj)
    if aj["excluir"]:
        print(f"  excluídos a pedido    {len(aj['excluir'])}")
    alvos = dict(pessoas)
    if onda["so_quem_nao_entrou"]:
        nomes, emails, sem_email = participantes_do_sorteio()
        sem_contato = sem_contato_real(sem_email, pessoas)
        if sem_contato:
            # Sem o contato de quem entrou, ele receberia "você ainda não entrou". Não envio.
            # Nomes de participantes já são públicos no site; e-mail nunca sai no log.
            print(f"  🛑 {len(sem_contato)} participante(s) do sorteio sem contato resolvido — "
                  f"lembrete suspenso para não cobrar quem já pagou: {', '.join(sem_contato)}")
            print("\n  ANNOUNCEMENT_STATUS = BLOCKED_INCOMPLETE_PARTICIPANTS")
            return 3
        dentro = ja_entraram(pessoas, nomes, emails)
        for e in dentro:
            alvos.pop(e, None)
        print(f"  já no sorteio         {len(dentro)}  (não recebem o lembrete)")
    print(f"  a enviar              {len(alvos)}")
    aprovado = TEXTOS_APROVADOS.get(a.onda) == hash_texto(a.onda)
    print(f"  texto aprovado        {'sim' if aprovado else 'NÃO'}  ({hash_texto(a.onda)[:12]})")
    if not assunto_seguro(onda["assunto"]):
        # Vale também no dry-run: o ensaio tem de mostrar o defeito, não só o envio recusar.
        print("\n  🛑 assunto com caractere que o EmailJS escapa (/ & < > \" ' ` =) — chegaria como "
              "&#x2F; etc. no e-mail. Nada enviado.")
        print("\n  ANNOUNCEMENT_STATUS = SUBJECT_UNSAFE")
        return 8

    if a.dry_run:
        print("\n  DRY-RUN — nenhum e-mail enviado, nenhuma linha gravada")
        print("\n  ANNOUNCEMENT_STATUS = DRY_RUN_OK")
        return 0
    if not aprovado:
        print("\n  🛑 texto desta onda não está aprovado (TEXTOS_APROVADOS) — nada enviado")
        print("\n  ANNOUNCEMENT_STATUS = TEXT_NOT_APPROVED")
        return 5
    pix = (os.environ.get("LOTERIAS_PIX_KEY") or "").strip()
    if "{pix}" in onda["corpo"] and not CPF_RE.match(pix):
        # Sem a chave o e-mail sairia com "{pix}" literal ou vazio — instrução de pagamento quebrada.
        print("\n  🛑 chave Pix ausente ou fora do formato de CPF (segredo LOTERIAS_PIX_KEY) — nada enviado")
        print("\n  ANNOUNCEMENT_STATUS = PIX_KEY_MISSING")
        return 6
    email_comprovante = (os.environ.get("LOTERIAS_RECEIPT_EMAIL") or "").strip()
    email_comprovante = email_comprovante if EMAIL_RE.match(email_comprovante) else None
    if "{email_comprovante}" in onda["corpo"] and not email_comprovante:
        print("\n  🛑 e-mail do comprovante ausente ou inválido (segredo LOTERIAS_RECEIPT_EMAIL) — nada enviado")
        print("\n  ANNOUNCEMENT_STATUS = RECEIPT_EMAIL_MISSING")
        return 7
    permitido, motivo = real_send_allowed()
    if not permitido:
        print(f"\n  🛑 envio real não autorizado: {motivo}")
        print("\n  ANNOUNCEMENT_STATUS = BLOCKED_UNAUTHORIZED")
        return 4

    import m8m9
    enviados, pulados, falhos = 0, 0, 0
    for email, p in sorted(alvos.items()):
        k = chave(a.onda, email)
        st = m8m9.status(k)
        if st and st.get("status") == "sent":   # bolao.outbox_status: pending|in_flight|sent|dead
            pulados += 1
            continue
        tipo = "announcement." + k.split(":", 1)[1]
        evento_id, _ = m8m9.emit_outbox(k, tipo, payload={"onda": a.onda})
        trabalho = m8m9.claim(f"announcement-{os.getpid()}", event_type=tipo)
        if trabalho is None:
            pulados += 1   # outro processo está com ele, ou já foi liquidado
            continue
        texto = (onda["corpo"].replace("{primeiro}", primeiro_nome(p["nome"])).replace("{pix}", pix)
                 .replace("{email_comprovante}", email_comprovante))
        try:
            st, _ = send_email(email, onda["assunto"], corpo_html(texto))
            sucesso = st in (200, "ok") or (isinstance(st, int) and 200 <= st < 300)
        except Exception:  # noqa: BLE001 — a falha vira transient e é reprocessada; nada vaza
            sucesso = False
        m8m9.settle(trabalho.get("outbox_event_id", evento_id),
                    "success" if sucesso else "transient_failure",
                    provider_message_id="emailjs" if sucesso else None,
                    failure_category=None if sucesso else "provider_error")
        if sucesso:
            enviados += 1
        else:
            falhos += 1
        time.sleep(1.5)   # EmailJS: sem rajada

    print(f"\n  enviados {enviados} · já enviados antes {pulados} · falharam {falhos}")
    if falhos:
        print("\n  ANNOUNCEMENT_STATUS = PARTIAL (rodar de novo reenvia só quem falhou)")
        return 1
    print("\n  ANNOUNCEMENT_STATUS = SENT")
    return 0


if __name__ == "__main__":
    sys.exit(main())
