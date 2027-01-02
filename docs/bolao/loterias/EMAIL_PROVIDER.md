# Provedor de e-mail das loterias (EmailJS → Resend)

Decisão do organizador em 2027-01-01: sair do EmailJS (plano pago) para um provedor gratuito que
atenda ao volume real (11–30 destinatários por envio, algumas centenas por mês no pico). A escolha
foi a **Resend** (plano grátis: 3.000/mês, 100/dia, API e SMTP, domínio próprio), num subdomínio
só do bolão, para a reputação de envio ficar separada do e-mail corporativo.

## O que já existe (etapa 1)

- `bolao/shared/scripts/email_transport.py`: escolhe o provedor e monta a requisição para os
  senders Python das loterias (`send_result_email.py`, `send_virada_result_email.py`,
  `send_announcement.py`). Não decide se pode enviar; as travas continuam em cada sender.
- `bolao/loterias/scripts/email/send.mjs` (`sendEmailJob`, bilhetes): a mesma escolha no lado Node.
- Variáveis:

  | variável | o quê |
  |---|---|
  | `BOLAO_EMAIL_PROVIDER` | `emailjs` (padrão, sem a variável) ou `resend` |
  | `RESEND_API_KEY` | segredo do repositório (só com `resend`) |
  | `BOLAO_EMAIL_FROM` | remetente, ex. `Ferrari Lotteries <bolao@SUBDOMINIO>` |
  | `BOLAO_EMAIL_REPLY_TO` | opcional: para onde vão as respostas |

- Sem a variável, nada muda: o corpo do EmailJS é byte a byte o de antes (teste `email-transport`).
- Valor desconhecido, ou `resend` sem chave/remetente, **falha**: nunca cai em silêncio para o
  outro provedor.
- A sentinela de verificação (`provider_tripwire.py`) barra também a Resend.

## Próximas etapas (cada uma com o OK do organizador)

1. **Conta e domínio** — o organizador cria a conta na Resend (login dele) e um subdomínio de
   envio; os registros DNS (SPF/DKIM/DMARC) entram no Cloudflare. Chave de API com permissão só de
   envio, guardada como segredo `RESEND_API_KEY`.
2. **Workflows** — `powerball-results-email.yml`, `powerball_ticket_email.yml`,
   `loterias_announcement_email.yml` e `loterias_virada_result_email.yml` passam a repassar
   `BOLAO_EMAIL_PROVIDER` (variável do repositório), `RESEND_API_KEY` e `BOLAO_EMAIL_FROM` ao passo
   que envia. É mudança de workflow de notificação: declarar em `CHANGE_INTENT.json`.
3. **Primeiro envio** — prévia só para o organizador pela Resend, conferida na caixa dele
   (remetente, assunto, links, não cair em spam); só então o envio real de um sorteio.
4. **Recibos dos bolões 2027** — sair do navegador (chave pública) para a fila no banco (padrão do
   CDB2026, `send_entry_saved_confirmation.py`).
5. **Desligar o EmailJS** — depois de um mês sem falha, tirar o plano pago e a chave pública.

## Voltar atrás

Apagar a variável `BOLAO_EMAIL_PROVIDER` (ou pôr `emailjs`): o próximo envio volta ao EmailJS, sem
deploy. Os apps de 2026 (arquivados) continuam no EmailJS e não foram tocados.
