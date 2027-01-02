"""Provedor de e-mail dos senders de servidor: um lugar só para escolher e montar a chamada.

Até 2027-01 cada sender montava o corpo do EmailJS por conta própria (o mesmo bloco copiado). Este
módulo guarda a ESCOLHA do provedor e a forma da requisição; ele não decide se pode enviar. As
travas continuam em cada sender (`real_send_allowed()` / `_SEND_AUTHORIZED`), antes de chamar aqui.

Provedor, pela variável `BOLAO_EMAIL_PROVIDER`:
  - `emailjs` (padrão, e o que vale sem a variável): o corpo é byte a byte o de antes;
  - `resend`: POST https://api.resend.com/emails com `RESEND_API_KEY` (segredo) e remetente em
    `BOLAO_EMAIL_FROM` (ex.: "Bolao <remetente@example.invalid>"); `BOLAO_EMAIL_REPLY_TO`
    é opcional.
Valor desconhecido, ou `resend` sem chave/remetente, levanta `EmailConfigError`: nunca cai em
silêncio para outro provedor.

Uso (nos senders):
    url, body, headers = email_transport.build_request(addr, subject, html, emailjs=EMAILJS)
    status = email_transport.post(url, body, headers)      # ou o _TRANSPORT injetado do teste
onde EMAILJS = {"url", "service_id", "template_id", "user_id", "headers"} do próprio sender.
"""
import json
import os
import urllib.error
import urllib.request

PROVIDER_ENV = "BOLAO_EMAIL_PROVIDER"
PROVIDERS = ("emailjs", "resend")
RESEND_URL = "https://api.resend.com/emails"


class EmailConfigError(RuntimeError):
    """Provedor pedido sem a configuração que ele exige."""


def provider():
    v = (os.environ.get(PROVIDER_ENV) or "emailjs").strip().lower()
    if v not in PROVIDERS:
        raise EmailConfigError(f"{PROVIDER_ENV}={v!r} desconhecido (use {' ou '.join(PROVIDERS)})")
    return v


def build_request(addr, subject, html, *, emailjs):
    """Devolve (url, corpo em bytes, cabeçalhos) para o provedor escolhido."""
    p = provider()
    if p == "emailjs":
        # Mesma ordem de chaves de sempre: o corpo não muda para quem fica no EmailJS.
        body = json.dumps({
            "service_id": emailjs["service_id"], "template_id": emailjs["template_id"],
            "user_id": emailjs["user_id"],
            "template_params": {"to_email": addr, "entry_name": subject,
                                "receipt_code": subject, "html_message": html},
        }).encode()
        return emailjs["url"], body, dict(emailjs["headers"])
    key = (os.environ.get("RESEND_API_KEY") or "").strip()
    frm = (os.environ.get("BOLAO_EMAIL_FROM") or "").strip()
    if not key or not frm:
        raise EmailConfigError("resend exige RESEND_API_KEY e BOLAO_EMAIL_FROM")
    msg = {"from": frm, "to": [addr], "subject": subject, "html": html}
    reply = (os.environ.get("BOLAO_EMAIL_REPLY_TO") or "").strip()
    if reply:
        msg["reply_to"] = reply
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
               "User-Agent": "ferrarilabs-bolao-mailer"}
    return RESEND_URL, json.dumps(msg).encode(), headers


def post(url, body, headers, timeout=20):
    """POST de verdade. Devolve o status HTTP (erro HTTP devolve o código, não levanta)."""
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
