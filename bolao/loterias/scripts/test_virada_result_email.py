#!/usr/bin/env python3
"""
E-mail de resultado da Mega da Virada: dry-run não envia, prévia só para o organizador, envio só
com o código aprovado e o caixa liquidado, tudo ou nada nos destinatários, exatamente uma vez.

Hermético: transporte e outbox (m8m9) falsos, data.js e livros temporários, contatos sintéticos
em domínio reservado (.invalid).

Uso: python3 bolao/loterias/scripts/test_virada_result_email.py
"""
import io
import os
import sys
import tempfile
from contextlib import redirect_stdout
from pathlib import Path

os.environ["BOLAO_TEST_RUN"] = "1"
os.environ.pop("BOLAO_ALLOW_REAL_SEND", None)
AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))

import megasena_virada as V  # noqa: E402
import register_virada_result as R  # noqa: E402
import send_virada_result_email as E  # noqa: E402
import test_virada_result as T  # noqa: E402  (fixtures: data.js sintético, fontes falsas)

falhas = []


def checa(nome, cond, detalhe=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {detalhe}" if detalhe else ""))
    if not cond:
        falhas.append(nome)


class OutboxFalso:
    def __init__(self):
        self.estado, self.eventos = {}, {}

    def status(self, k):
        return {"status": self.estado[k]} if k in self.estado else None

    def emit_outbox(self, k, tipo, payload=None):
        self.estado.setdefault(k, "pending")
        self.eventos[k] = tipo
        return k, True

    def claim(self, dono, event_type=None):
        k = next((k for k, t in self.eventos.items() if t == event_type and self.estado[k] == "pending"), None)
        if k is None:
            return None
        self.estado[k] = "in_flight"
        return {"outbox_event_id": k}

    def settle(self, eid, desfecho, **kw):
        self.estado[eid] = "sent" if desfecho == "success" else "pending"


chamadas = []


def transporte(url, body, headers):
    chamadas.append(body)
    return 200, "ok"


def roda(argv, **kw):
    linhas = []
    rc = E.main(argv, saida=linhas.append, **kw)
    return rc, "\n".join(linhas)


with tempfile.TemporaryDirectory() as tmp:
    dj = T.data_js_sintetico(Path(tmp) / "data.js")
    brl = str(Path(tmp) / "brl.jsonl")
    previa = Path(tmp) / "previa.html"

    print("\nANTES DO RESULTADO")
    rc, out = roda(["--dry-run", "--out", str(previa)], data_js=dj, ledger_brl=brl)
    checa("sem resultado gravado: NOT_READY, nada montado", rc != 0 and "NOT_READY" in out, out[-120:])

    buf = io.StringIO()
    with redirect_stdout(buf):
        R.executa(T.args(data_js=str(dj), gravar=True), fetcher=T.fetcher(), agora=T.DEPOIS)
    draw = next(d for d in R.carrega_draws(dj) if d["id"] == "2027-01-01")
    contatos = [{"name": p["name"], "email": f"participante{i}@example.invalid"}
                for i, p in enumerate(draw["participants"])]
    contatos.append({"name": "Alguem De Fora", "email": "fora@example.invalid"})

    print("\nDRY-RUN")
    chamadas.clear()
    E._TRANSPORT = transporte
    rc, out = roda(["--dry-run", "--out", str(previa)], data_js=dj, ledger_brl=brl)
    html = previa.read_text(encoding="utf-8")
    checa("dry-run: DRY_RUN_OK, zero chamadas ao provedor", rc == 0 and "DRY_RUN_OK" in out and not chamadas)
    checa("dry-run avisa que o caixa em reais não está liquidado", "liquidado   NÃO" in out)
    checa("prévia: dezenas, prêmio em reais e faixa PRÉVIA",
          "09-13-21-32-33-59" in html and "R$ 25.163,40" in html and "PRÉVIA" in html)
    checa("prévia: nenhum valor em dólar no corpo", "US$" not in html and "$" not in html.replace("R$", ""))
    checa("prévia: sem bola especial / Powerball", "Powerball" not in html and "Mega Ball" not in html)
    checa("prévia: sem endereço de e-mail", "@" not in html)
    checa("assunto sem caractere que o EmailJS escapa", not E.ASSUNTO_ESCAPAVEL.search(E.ASSUNTO))
    cod_sem_caixa = E.codigo_de_aprovacao(E.monta_template(draw, [])[0])

    print("\nPRÉVIA")
    rc, out = roda(["--preview"], data_js=dj, ledger_brl=brl)
    checa("prévia sem BOLAO_ALLOW_REAL_SEND: bloqueada, zero chamadas",
          rc != 0 and "BLOCKED_UNAUTHORIZED" in out and not chamadas, out[-100:])
    os.environ["BOLAO_ALLOW_REAL_SEND"] = "I UNDERSTAND"
    rc, out = roda(["--preview"], data_js=dj, ledger_brl=brl)
    import send_result_email as S
    checa("prévia: UMA chamada, só para o organizador, assunto [PRÉVIA]",
          rc == 0 and len(chamadas) == 1 and S.ADMIN_EMAIL.encode() in chamadas[0]
          and "[PR\\u00c9VIA]".encode() in chamadas[0], out[-120:])
    checa("o log da prévia não tem endereço", "@" not in out)

    print("\nENVIO")
    chamadas.clear()
    ob = OutboxFalso()
    rc, out = roda(["--apply"], data_js=dj, ledger_brl=brl, contatos=contatos, m8m9=ob)
    checa("sem código de aprovação: NOT_APPROVED, zero chamadas", rc != 0 and "NOT_APPROVED" in out and not chamadas)
    rc, out = roda(["--apply", "--aprovado", cod_sem_caixa], data_js=dj, ledger_brl=brl, contatos=contatos, m8m9=ob)
    checa("caixa não liquidado: NOT_SETTLED, zero chamadas", rc != 0 and "NOT_SETTLED" in out and not chamadas, out[-100:])

    V.liquida_virada(draw, str(Path(tmp) / "usd.jsonl"), brl)
    rc, out = roda(["--apply", "--aprovado", cod_sem_caixa], data_js=dj, ledger_brl=brl, contatos=contatos, m8m9=ob)
    checa("depois de liquidar o conteúdo muda: o código antigo não vale", rc != 0 and "NOT_APPROVED" in out and not chamadas)
    template, _ = E.monta_template(draw, V.L.le_ledger(brl))
    codigo = E.codigo_de_aprovacao(template)
    checa("o caixa aparece: saldo e valor por cota em reais",
          "R$ 25.171,90" in template and "Por cota" in template and "PTAX" in template)
    rc, out = roda(["--apply", "--aprovado", codigo], data_js=dj, ledger_brl=brl, contatos=contatos[1:], m8m9=ob)
    checa("participante sem contato: RECIPIENT_SET_INCOMPLETE, zero chamadas",
          rc != 0 and "RECIPIENT_SET_INCOMPLETE" in out and not chamadas, out[-100:])
    rc, out = roda(["--apply", "--aprovado", codigo], data_js=dj, ledger_brl=brl, contatos=contatos, m8m9=ob)
    n = len(draw["participants"])
    checa(f"envio: {n} chamada(s), só para participantes do sorteio", rc == 0 and "SENT" in out
          and len(chamadas) == n and not any(b"fora@" in c for c in chamadas), out[-100:])
    checa("o log do envio não tem endereço", "@" not in out)
    checa("cada e-mail traz a parte da pessoa", all(b"Sua parte" in c for c in chamadas))
    rc, out = roda(["--apply", "--aprovado", codigo], data_js=dj, ledger_brl=brl, contatos=contatos, m8m9=ob)
    checa("rodar de novo: zero chamadas novas (exatamente uma vez)", rc == 0 and len(chamadas) == n
          and f"já enviados antes {n}" in out, out[-100:])

    print("\nMUTAÇÃO (tem de ficar vermelha)")
    original = E.resolve
    E.resolve = lambda draw, contatos: (original(draw, contatos)[0], [])   # ignora quem falta
    chamadas.clear()
    rc, out = roda(["--apply", "--aprovado", codigo], data_js=dj, ledger_brl=brl, contatos=[], m8m9=OutboxFalso())
    E.resolve = original
    checa("MUTAÇÃO sem tudo-ou-nada => o portão deixa de recusar (prova que ele morde)",
          "RECIPIENT_SET_INCOMPLETE" not in out)
    os.environ.pop("BOLAO_ALLOW_REAL_SEND", None)
    E._TRANSPORT = None

print("\n" + "=" * 78)
if falhas:
    print(f"VIRADA_RESULT_EMAIL = FALHOU ({len(falhas)})")
    for f in falhas:
        print(f"    - {f}")
    sys.exit(1)
print("VIRADA_RESULT_EMAIL = PASS")
