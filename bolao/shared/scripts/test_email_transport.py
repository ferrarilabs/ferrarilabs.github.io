"""Testes de bolao/shared/scripts/email_transport.py (escolha do provedor de e-mail).

Hermético: nenhuma chamada de rede. A sentinela de provedor fica armada o tempo todo, então se
algum caminho tentar falar com o EmailJS ou com a Resend de verdade, o teste falha.

Uso: python3 bolao/shared/scripts/test_email_transport.py
"""
import json
import os
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import email_transport as T  # noqa: E402
import provider_tripwire  # noqa: E402

provider_tripwire.install()

EMAILJS = {"url": "https://api." + "emailjs" + ".com/api/v1.0/email/send", "service_id": "service_SYNTH",
           "template_id": "template_SYNTH", "user_id": "SYNTH-PUBLIC-KEY",
           "headers": {"Content-Type": "application/json", "Origin": "https://ferrarilabs.github.io"}}
ADDR = "participante@example.invalid"
ENV = ("BOLAO_EMAIL_PROVIDER", "RESEND_API_KEY", "BOLAO_EMAIL_FROM", "BOLAO_EMAIL_REPLY_TO")
falhas = []


def checa(nome, cond, det=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {det}" if det and not cond else ""))
    if not cond:
        falhas.append(nome)


def limpa():
    for k in ENV:
        os.environ.pop(k, None)


def legado(addr, subject, html):
    # O corpo que os senders montavam à mão até 2027-01 (copiado daqui para o teste).
    return json.dumps({
        "service_id": EMAILJS["service_id"], "template_id": EMAILJS["template_id"], "user_id": EMAILJS["user_id"],
        "template_params": {"to_email": addr, "entry_name": subject,
                            "receipt_code": subject, "html_message": html},
    }).encode()


print("\nemail_transport\n")

limpa()
url, body, headers = T.build_request(ADDR, "Assunto — teste", "<p>olá</p>", emailjs=EMAILJS)
checa("sem variável: EmailJS", T.provider() == "emailjs" and url == EMAILJS["url"])
checa("EmailJS: corpo byte a byte o de antes", body == legado(ADDR, "Assunto — teste", "<p>olá</p>"))
checa("EmailJS: cabeçalhos do sender (Origin da allowlist)", headers == EMAILJS["headers"])
headers["X"] = "1"
checa("EmailJS: cabeçalhos devolvidos são cópia", "X" not in EMAILJS["headers"])

os.environ["BOLAO_EMAIL_PROVIDER"] = " EmailJS "
checa("valor com espaço/maiúscula ainda é EmailJS", T.provider() == "emailjs")

os.environ["BOLAO_EMAIL_PROVIDER"] = "provedor-inexistente"
try:
    T.build_request(ADDR, "s", "h", emailjs=EMAILJS)
    checa("provedor desconhecido recusa", False, "não levantou")
except T.EmailConfigError:
    checa("provedor desconhecido recusa (não cai para outro)", True)

os.environ["BOLAO_EMAIL_PROVIDER"] = "resend"
try:
    T.build_request(ADDR, "s", "h", emailjs=EMAILJS)
    checa("resend sem chave recusa", False, "não levantou")
except T.EmailConfigError:
    checa("resend sem chave/remetente recusa", True)

os.environ["RESEND_API_KEY"] = "re_SYNTH_KEY"
try:
    T.build_request(ADDR, "s", "h", emailjs=EMAILJS)
    checa("resend sem remetente recusa", False, "não levantou")
except T.EmailConfigError:
    checa("resend com chave mas sem remetente recusa", True)

os.environ["BOLAO_EMAIL_FROM"] = "Bolao Sintetico <remetente@example.invalid>"
url, body, headers = T.build_request(ADDR, "Assunto / com barra", "<p>olá</p>", emailjs=EMAILJS)
msg = json.loads(body)
checa("resend: URL da API", url == T.RESEND_URL)
checa("resend: um destinatário só", msg["to"] == [ADDR])
checa("resend: assunto e HTML sem mudança", msg["subject"] == "Assunto / com barra" and msg["html"] == "<p>olá</p>")
checa("resend: remetente da variável", msg["from"] == os.environ["BOLAO_EMAIL_FROM"])
checa("resend: sem reply_to quando não pedido", "reply_to" not in msg)
checa("resend: chave só no cabeçalho Authorization",
      headers["Authorization"] == "Bearer re_SYNTH_KEY" and "re_SYNTH_KEY" not in body.decode())
checa("resend: nada do EmailJS no corpo", "template_params" not in msg and "user_id" not in msg)

os.environ["BOLAO_EMAIL_REPLY_TO"] = "respostas@example.invalid"
_, body, _ = T.build_request(ADDR, "s", "h", emailjs=EMAILJS)
checa("resend: reply_to quando pedido", json.loads(body).get("reply_to") == "respostas@example.invalid")

# post() de verdade: a sentinela tem de barrar antes de qualquer byte sair.
for u in (EMAILJS["url"], T.RESEND_URL):
    try:
        T.post(u, b"{}", {})
        checa(f"sentinela barra post() real ({u.split('/')[2]})", False, "passou")
    except provider_tripwire.ProviderReachedError:
        checa(f"sentinela barra post() real ({u.split('/')[2]})", True)

limpa()
print()
if falhas:
    print(f"EMAIL_TRANSPORT = FALHOU ({len(falhas)})")
    for f in falhas:
        print("    - " + f)
    sys.exit(1)
print("EMAIL_TRANSPORT = PASS")
