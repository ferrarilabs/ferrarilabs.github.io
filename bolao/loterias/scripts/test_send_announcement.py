#!/usr/bin/env python3
"""
Convite/lembretes da Mega da Virada (send_announcement.py) — sem rede, sem banco, sem provedor.

Prende:
  1. deduplicação por endereço (minúsculo), domínio reservado nunca recebe;
  2. quem já está no sorteio (por e-mail OU por nome) não recebe lembrete;
  3. EXATAMENTE UMA VEZ por (onda, pessoa): segunda execução não chama o provedor de novo, e só
     quem falhou é reenviado;
  4. texto sem aprovação (hash) não sai; sem BOLAO_ALLOW_REAL_SEND não sai;
  5. lembrete com participante sem contato é suspenso (não cobra quem já pagou);
  6. fora da janela (antes do dia do lembrete ou depois do prazo) não faz nada;
  7. o log não tem endereço nenhum.

Uso: python3 bolao/loterias/scripts/test_send_announcement.py
"""
import contextlib
import io
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import send_announcement as A  # noqa: E402

falhas = []


def checa(nome, cond, detalhe=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {detalhe}" if detalhe else ""))
    if not cond:
        falhas.append(nome)


# ── banco falso (m8m9) com a semântica do servidor: pending -> in_flight -> sent | pending ──
class BancoFalso:
    def __init__(self):
        self.ev = {}

    def status(self, k):
        e = self.ev.get(k)
        return {"status": e["status"]} if e else None

    def emit_outbox(self, k, tipo, payload=None, correlation_id=None):
        if k not in self.ev:
            self.ev[k] = {"id": f"id-{len(self.ev)}", "tipo": tipo, "status": "pending"}
            return self.ev[k]["id"], True
        return self.ev[k]["id"], False

    def claim(self, owner, event_type=None, lease_seconds=900):
        for k, e in self.ev.items():
            if e["tipo"] == event_type and e["status"] == "pending":
                e["status"] = "in_flight"
                return {"outbox_event_id": e["id"], "idempotency_key": k}
        return None

    def settle(self, eid, outcome, provider_message_id=None, failure_category=None):
        for e in self.ev.values():
            if e["id"] == eid:
                assert e["status"] == "in_flight", "liquidar o que não está in_flight é recusado"
                e["status"] = "sent" if outcome == "success" else "pending"
                return e["status"]


FONTES = [
    ("loterias", "Ana Souza", "Ana@example.invalid"),
    ("futebol:main", "Ana", "ana@example.invalid "),        # mesma pessoa, outra fonte
    ("futebol:br2026", "Bruno Lima", "bruno@example.invalid"),
    ("futebol:cdb2026", "Teste", "alguem@example.com"),      # reservado: nunca recebe
    ("futebol:cdb2026", "Sem", ""),                          # vazio
    ("loterias", "Carla Dias", "carla@example.invalid"),
]


# Valores sintéticos montados em tempo de execução (regra de fixture do repositório): CPF todo de
# zeros e e-mail em domínio reservado. Os reais vêm dos segredos LOTERIAS_PIX_KEY/RECEIPT_EMAIL.
PIX_FALSO = ".".join(["000"] * 3) + "-" + "00"
EMAIL_FALSO = "organizador" + "@" + "exemplo.invalid"


def roda(argv, banco, transporte, fontes=FONTES, participantes=(["Ana Souza"], [], []),
         agora=None, aprovar=True, permitir=True, pix=PIX_FALSO):
    """Executa main() com tudo injetado; devolve (rc, log, chamadas_ao_provedor)."""
    chamadas = []

    def transp(url, body, headers):
        chamadas.append(body)
        return transporte(body)

    orig = (A.contatos_loterias, A.contatos_futebol, A.participantes_do_sorteio, A._TRANSPORT,
            A.TEXTOS_APROVADOS.copy(), A.datetime)
    # Os endereços dos fixtures usam domínios reservados (regra do repositório: nada de endereço
    # com cara de real). Só durante o envio simulado o filtro deixa example.invalid passar; o
    # example.com continua barrado — e a seção 1 prova o filtro de produção, sem troca nenhuma.
    orig_res = A.dominio_reservado
    A.dominio_reservado = lambda d: d != "example.invalid"
    A.contatos_loterias = lambda: [f for f in fontes if f[0] == "loterias"]
    A.contatos_futebol = lambda: [f for f in fontes if f[0] != "loterias"]
    A.participantes_do_sorteio = lambda: participantes
    A._TRANSPORT = transp
    for o in A.ONDAS:
        A.TEXTOS_APROVADOS[o] = A.hash_texto(o) if aprovar else "PENDENTE"
    agora = agora or datetime(2026, 12, 10, 15, 0, tzinfo=timezone.utc)

    class DT(datetime):
        @classmethod
        def now(cls, tz=None):
            return agora
    A.datetime = DT
    sys.modules["m8m9"] = banco
    env_antes = os.environ.get(A._ALLOW_ENV)
    pix_antes = os.environ.get("LOTERIAS_PIX_KEY")
    mail_antes = os.environ.get("LOTERIAS_RECEIPT_EMAIL")
    os.environ["LOTERIAS_RECEIPT_EMAIL"] = EMAIL_FALSO
    if pix is None:
        os.environ.pop("LOTERIAS_PIX_KEY", None)
    else:
        os.environ["LOTERIAS_PIX_KEY"] = pix
    if permitir:
        os.environ[A._ALLOW_ENV] = A._ALLOW_TOKEN
    else:
        os.environ.pop(A._ALLOW_ENV, None)
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            rc = A.main(argv)
    finally:
        (A.contatos_loterias, A.contatos_futebol, A.participantes_do_sorteio, A._TRANSPORT,
         tp, A.datetime) = orig
        A.dominio_reservado = orig_res
        A.TEXTOS_APROVADOS.clear()
        A.TEXTOS_APROVADOS.update(tp)
        if env_antes is None:
            os.environ.pop(A._ALLOW_ENV, None)
        else:
            os.environ[A._ALLOW_ENV] = env_antes
        if pix_antes is None:
            os.environ.pop("LOTERIAS_PIX_KEY", None)
        else:
            os.environ["LOTERIAS_PIX_KEY"] = pix_antes
        if mail_antes is None:
            os.environ.pop("LOTERIAS_RECEIPT_EMAIL", None)
        else:
            os.environ["LOTERIAS_RECEIPT_EMAIL"] = mail_antes
    return rc, out.getvalue(), chamadas


ok = lambda body: (200, "ok")  # noqa: E731

print("\nCONVITE / LEMBRETES — Mega da Virada\n")

print("1. endereços")
_res = A.dominio_reservado
A.dominio_reservado = lambda d: d != "example.invalid"   # ver o comentário em roda()
p = A.junta(FONTES)
ja_por_email = A.ja_entraram(p, [], ["Bruno@example.invalid"])
A.dominio_reservado = _res
checa("em produção todo domínio reservado é descartado",
      A.normaliza_email("ana@example.invalid") is None and A.normaliza_email("x@example.com") is None)
checa("dedupe por endereço e reservados fora", sorted(p) == ["ana@example.invalid", "bruno@example.invalid",
                                                            "carla@example.invalid"], str(sorted(p)))
checa("a mesma pessoa guarda as duas origens", p["ana@example.invalid"]["origens"] == {"loterias", "futebol:main"})
checa("primeiro nome", A.primeiro_nome("ana souza") == "Ana" and A.primeiro_nome("") == "tudo bem")
checa("já no sorteio por NOME (sem acento/caixa)",
      A.ja_entraram(p, ["ANA SOUZA"], []) == {"ana@example.invalid"})
checa("já no sorteio por E-MAIL", ja_por_email == {"bruno@example.invalid"})

print("\n2. exatamente uma vez")
b = BancoFalso()
rc, log, ch = roda(["--onda", "convite", "--apply"], b, ok)
checa("convite: 3 envios", rc == 0 and len(ch) == 3, f"rc={rc} chamadas={len(ch)}")
checa("o log não tem endereço", "@" not in log, log[-300:])
checa("a chave Pix entra no e-mail enviado", all(PIX_FALSO.encode() in b for b in ch))
checa("nenhum e-mail sai com {pix} literal", not any(b"{pix}" in b for b in ch))
checa("o e-mail do comprovante entra no texto", all(EMAIL_FALSO.encode() in b for b in ch))
checa("nenhuma marcação {email_comprovante} sobra", not any(b"{email_comprovante}" in b for b in ch))
checa("a chave Pix NUNCA vai para o log", PIX_FALSO not in log)
rc2, log2, ch2 = roda(["--onda", "convite", "--apply"], b, ok)
checa("segunda execução: ZERO chamadas ao provedor", rc2 == 0 and len(ch2) == 0, f"chamadas={len(ch2)}")

b = BancoFalso()
estado = {"n": 0}


def falha_um(body):
    estado["n"] += 1
    return (500, "erro") if estado["n"] == 2 else (200, "ok")


rc, log, ch = roda(["--onda", "convite", "--apply"], b, falha_um)
checa("falha parcial devolve rc=1", rc == 1 and len(ch) == 3, f"rc={rc}")
rc2, log2, ch2 = roda(["--onda", "convite", "--apply"], b, ok)
checa("reexecução reenvia SÓ quem falhou", rc2 == 0 and len(ch2) == 1, f"chamadas={len(ch2)}")

print("\n3. portões")
rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok, aprovar=False)
checa("texto não aprovado: nada sai", rc == 5 and not ch, f"rc={rc}")
rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok, permitir=False)
checa("sem BOLAO_ALLOW_REAL_SEND: nada sai", rc == 4 and not ch and "BLOCKED_UNAUTHORIZED" in log, f"rc={rc}")
rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok, pix=None)
checa("sem LOTERIAS_PIX_KEY: nada sai", rc == 6 and not ch and "PIX_KEY_MISSING" in log, f"rc={rc}")
rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok, pix="12345")
checa("chave fora do formato de CPF: nada sai", rc == 6 and not ch, f"rc={rc}")
_assunto = A.ONDAS["convite"]["assunto"]
A.ONDAS["convite"]["assunto"] = "Pagamento até 29/12"   # o defeito real do convite de 2026-12-09
try:
    rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok)
    checa("assunto com '/' (chegaria como &#x2F;): nada sai", rc == 8 and not ch and "SUBJECT_UNSAFE" in log, f"rc={rc}")
    rc, log, ch = roda(["--onda", "convite", "--dry-run"], BancoFalso(), ok)
    checa("e o dry-run também acusa", rc == 8 and "SUBJECT_UNSAFE" in log, f"rc={rc}")
finally:
    A.ONDAS["convite"]["assunto"] = _assunto
checa("dry-run não chama provedor nem grava", roda(["--onda", "convite", "--dry-run"], BancoFalso(), ok)[2] == [])
checa("texto aprovado de verdade bate com o código", all(
    A.TEXTOS_APROVADOS.get(o) in (A.hash_texto(o), "PENDENTE") for o in A.ONDAS))
fora = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok, agora=fora)
checa("depois do prazo: nada a fazer", rc == 0 and not ch and "OUT_OF_WINDOW" in log)

lembretes = [o for o in A.ONDAS if A.ONDAS[o]["so_quem_nao_entrou"]]
if lembretes:
    print("\n4. lembretes")
    o = lembretes[0]
    dia = datetime.fromisoformat(A.ONDAS[o]["desde"]).astimezone(timezone.utc)
    rc, log, ch = roda(["--onda", o, "--apply"], BancoFalso(), ok, agora=dia)
    checa(f"{o}: quem já entrou não recebe", rc == 0 and len(ch) == 2, f"chamadas={len(ch)}")
    rc, log, ch = roda(["--onda", o, "--apply"], BancoFalso(), ok, agora=dia,
                       participantes=(["Ana Souza", "Fulano"], [], ["Fulano"]))
    checa(f"{o}: participante sem contato suspende o lembrete", rc == 3 and not ch, f"rc={rc}")
    antes = datetime.fromisoformat(A.ONDAS[o]["desde"]).astimezone(timezone.utc).replace(hour=0) \
        .replace(day=datetime.fromisoformat(A.ONDAS[o]["desde"]).day - 1)
    rc, log, ch = roda(["--onda", o, "--apply"], BancoFalso(), ok, agora=antes)
    checa(f"{o}: antes do dia do lembrete, nada", rc == 0 and not ch and "OUT_OF_WINDOW" in log)

print("\n5. agendamento (cron diário; o script escolhe a onda pela data)")
dt = lambda t: datetime.fromisoformat(t)  # noqa: E731
checa("14/12 10h ET = lembrete-15", A.onda_do_dia(dt("2026-12-14T15:00:00+00:00")) == "lembrete-15")
checa("19, 24 e 28/12 = lembrete-10, -5, -1",
      [A.onda_do_dia(dt(f"2026-12-{d}T15:00:00+00:00")) for d in (19, 24, 28)] == ["lembrete-10", "lembrete-5", "lembrete-1"])
checa("antes das 10h ET do dia = None (não adianta)", A.onda_do_dia(dt("2026-12-14T05:24:00+00:00")) is None)
checa("cron atrasado ~20h (15/12 11h47Z) ainda manda o lembrete-15", A.onda_do_dia(dt("2026-12-15T11:47:00+00:00")) == "lembrete-15")
checa("passadas 24h = None (texto 'faltam N dias' não sai velho)", A.onda_do_dia(dt("2026-12-15T15:00:00+00:00")) is None)
checa("atrasado de 28/12 ainda vale até 29/12 10h ET", A.onda_do_dia(dt("2026-12-29T14:59:00+00:00")) == "lembrete-1")
checa("mesmo dia/mês em 2027 = None (não volta a disparar)", A.onda_do_dia(dt("2027-12-14T15:00:00+00:00")) is None)
rc, log, ch = roda(["--onda", "agendada", "--apply"], BancoFalso(), ok, agora=dt("2026-12-16T15:00:00+00:00"))
checa("agendada num dia sem lembrete: nada a fazer, nenhum envio", rc == 0 and not ch and "NOTHING_SCHEDULED" in log)
rc, log, ch = roda(["--onda", "agendada", "--apply"], BancoFalso(), ok, agora=dt("2026-12-14T15:00:00+00:00"))
checa("agendada em 14/12 manda o lembrete-15 só para quem não entrou", rc == 0 and len(ch) == 2, f"rc={rc} n={len(ch)}")
banco_ag = BancoFalso()
rc1, _, ch1 = roda(["--onda", "agendada", "--apply"], banco_ag, ok, agora=dt("2026-12-19T15:00:00+00:00"))
rc2, _, ch2 = roda(["--onda", "agendada", "--apply"], banco_ag, ok, agora=dt("2026-12-19T23:00:00+00:00"))
rc3, _, ch3 = roda(["--onda", "agendada", "--apply"], banco_ag, ok, agora=dt("2026-12-20T11:00:00+00:00"))
checa("várias rodadas agendadas no mesmo período: o lembrete sai UMA vez por pessoa",
      rc1 == rc2 == rc3 == 0 and len(ch1) == 2 and not ch2 and not ch3, f"{len(ch1)}/{len(ch2)}/{len(ch3)}")

# 2026-12-20: pedidos do organizador — excluir uma pessoa de todas as ondas, saudação com o nome
# certo, e quem já pagou (lido do banco) não recebe lembrete mesmo sem e-mail resolvido.
os.environ["LOTERIAS_ANNOUNCEMENT_OVERRIDES"] = json.dumps({
    "excluir": ["Bruno@example.invalid"], "nomes": {"carla@example.invalid": "Carla Certa"}})
_res = A.dominio_reservado
A.dominio_reservado = lambda d: d != "example.invalid"
try:
    aj = A.ajustes()
    pp = A.aplica_ajustes(A.junta(FONTES), aj)
    checa("excluído a pedido some da lista (qualquer onda)", "bruno@example.invalid" not in pp)
    checa("nome da saudação corrigido pelo organizador", pp["carla@example.invalid"]["nome"] == "Carla Certa")
    rc, log, ch = roda(["--onda", "convite", "--apply"], BancoFalso(), ok)
    checa("convite também respeita a exclusão", rc == 0 and not any("bruno@" in c.decode() if isinstance(c, bytes) else "bruno@" in c for c in ch), f"rc={rc}")
    rc, log, ch = roda(["--onda", "lembrete-15", "--apply"], BancoFalso(), ok,
                       agora=dt("2026-12-14T15:00:00+00:00"))
    corpos = [c.decode() if isinstance(c, bytes) else c for c in ch]
    checa("lembrete com a saudação corrigida", any("Oi Carla," in c for c in corpos) and not any("bruno@" in c for c in corpos))
finally:
    os.environ.pop("LOTERIAS_ANNOUNCEMENT_OVERRIDES", None)
    A.dominio_reservado = _res
os.environ["LOTERIAS_ANNOUNCEMENT_OVERRIDES"] = "{nao e json"
try:
    try:
        A.ajustes(); quebrou = False
    except RuntimeError:
        quebrou = True
    checa("ajustes com JSON inválido: erro, não envia às cegas", quebrou)
finally:
    os.environ.pop("LOTERIAS_ANNOUNCEMENT_OVERRIDES", None)
A.dominio_reservado = lambda d: d != "example.invalid"
pp = A.junta(FONTES)
A.dominio_reservado = _res
checa("pagante sem e-mail resolvido mas com nome na lista de contatos NÃO suspende",
      A.sem_contato_real(["Bruno Lima"], pp) == [])
checa("pagante que não casa com contato nenhum suspende (e o nome aparece)",
      A.sem_contato_real(["Fulano Novo"], pp) == ["Fulano Novo"])
rc, log, ch = roda(["--onda", "lembrete-15", "--apply"], BancoFalso(), ok,
                   participantes=(["Ana Souza", "Bruno Lima"], [], ["Bruno Lima"]),
                   agora=dt("2026-12-14T15:00:00+00:00"))
checa("quem pagou (pelo nome) não recebe o lembrete", rc == 0 and len(ch) == 1, f"rc={rc} n={len(ch)}")
checa("todas as ondas têm texto aprovado de verdade", all(A.TEXTOS_APROVADOS[o] == A.hash_texto(o) for o in A.ONDAS))
checa("nenhum assunto tem caractere que o EmailJS escapa (chegaria como &#x2F;)",
      all(A.assunto_seguro(A.ONDAS[o]["assunto"]) for o in A.ONDAS),
      [A.ONDAS[o]["assunto"] for o in A.ONDAS if not A.assunto_seguro(A.ONDAS[o]["assunto"])])
checa("o portão do assunto morde: '29/12' é recusado", not A.assunto_seguro("Pagamento até 29/12"))

print("\n" + "=" * 78)
if falhas:
    print(f"SEND_ANNOUNCEMENT = FALHOU ({len(falhas)})")
    for f in falhas:
        print(f"    - {f}")
    sys.exit(1)
print("SEND_ANNOUNCEMENT = PASS")
