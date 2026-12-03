#!/usr/bin/env python3
"""test_result_email_auto_flow.py — o FLUXO do `--auto`, ponta a ponta (incidente de 2026-08-26).

─── O QUE ESTE ARQUIVO EXISTE PARA IMPEDIR ─────────────────────────────────────────────────────

Em 2026-08-26 a perna `quartas:espn-atletico-mg_cruzeiro:first` (Cruzeiro 1-1 Atletico-MG) foi
detectada e GRAVADA corretamente, e nenhum participante recebeu e-mail. O ledger ficou com zero
linhas e o vigia da #180 acusou `GAP` -- o vigia funcionou; quem quebrou foi o remetente.

A causa era um contrato entre duas funcoes, nao um erro dentro de nenhuma delas:

    sb_status, state = sb_save_leg(...)      # `sb_save_leg` devolve (status, None) desde 6ecd9fdf
    qualified = _maybe_decide_tie(state, ...)  # e aqui `state["phases"]` estoura TypeError

Gravava, estourava, e morria ANTES de renderizar o e-mail, ANTES de reservar no ledger e ANTES de
chamar o provedor. Placar salvo, ninguem avisado.

─── POR QUE A SUITE ANTIGA NAO PEGOU ───────────────────────────────────────────────────────────

Havia cobertura boa de `_find_new_legs()` e `_maybe_decide_tie()` -- mas sempre como funcoes PURAS,
recebendo um `estado()` montado a mao no teste. Nenhum teste jamais pegou o valor que
`sb_save_leg()` DEVOLVE e passou adiante. O defeito morava exatamente na junta que ninguem
exercitava, e `run_auto()` inteiro nunca foi chamado por teste nenhum (fica atras do `__main__`).

Entao aqui o alvo e a ORQUESTRACAO: `run_auto()` de verdade, com as funcoes de borda substituidas
(ESPN, Supabase, provedor de e-mail, ledger) e com `sb_save_leg`, `sb_lock_tie`, `_maybe_decide_tie`,
`_send_to_all` e `build_html` REAIS. Sem rede, sem Supabase, sem e-mail.

Uso: python3 bolao/cdb2026/scripts/test_result_email_auto_flow.py
"""
import importlib.util
import os
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
os.environ.setdefault("BOLAO_TEST_RUN", "1")

# Compila o TEXTO, como as outras suites deste app: o cache de bytecode invalida por (mtime,
# tamanho), entao mutacao de 1 char por 1 char poderia servir bytecode velho e dar verde falso.
_FONTE = (AQUI / "send_result_email.py").read_text()


def carregar(fonte=None):
    """Carrega o modulo do remetente a partir do TEXTO (permite mutar para o controle negativo)."""
    mod = importlib.util.module_from_spec(importlib.util.spec_from_loader("sender_auto", loader=None))
    mod.__file__ = str(AQUI / "send_result_email.py")
    exec(compile(fonte or _FONTE, mod.__file__, "exec"), mod.__dict__)
    return mod


ok, fail = 0, 0


def test(nome, fn):
    global ok, fail
    try:
        fn()
        print(f"  ✓ {nome}")
        ok += 1
    except AssertionError as e:
        print(f"  ✗ {nome}\n      {e}")
        fail += 1
    except Exception as e:  # noqa: BLE001 — um crash aqui e exatamente o defeito sob teste
        print(f"  ✗ {nome}\n      {type(e).__name__}: {e}")
        fail += 1


def _assert(c, m):
    if not c:
        raise AssertionError(m)


KICK_1 = "2026-08-26T00:00:00Z"
KICK_2 = "2026-09-02T00:00:00Z"

# Enderecos de participante SINTETICOS, em dominio reservado. Nunca um valor real, nem ficcional
# que pareca real -- ver a regra de fixtures em scripts/test_fixture_privacy.mjs.
ENTRADAS = [
    {"id": "e1", "participantName": "Participante Um", "participantEmail": "e1@exemplo.invalid"},
    {"id": "e2", "participantName": "Participante Dois", "participantEmail": "e2@exemplo.invalid"},
]


def estado(first=None, second=None, qualified=None):
    """Estado do Supabase: fase ativa `quartas`, um confronto de dois jogos, duas entradas."""
    m1 = {"kickoff": KICK_1, "homeTeam": "Cruzeiro", "awayTeam": "Atlético-MG"}
    if first is not None:
        m1.update({"goalsHome": first[0], "goalsAway": first[1], "status": "FINAL",
                   "resultSource": "espn-auto"})
    m2 = {"kickoff": KICK_2, "homeTeam": "Atlético-MG", "awayTeam": "Cruzeiro"}
    if second is not None:
        m2.update({"goalsHome": second[0], "goalsAway": second[1], "status": "FINAL",
                   "resultSource": "espn-auto"})
    return {
        "espnSync": {"activePhaseId": "quartas"},
        "entries": [dict(e) for e in ENTRADAS],
        "deletedIds": [],
        "phases": {"quartas": {"ties": {"espn-atletico-mg_cruzeiro": {
            "teamA": "Cruzeiro", "teamB": "Atlético-MG",
            "qualifiedTeamId": qualified,
            "matches": {"first": m1, "second": m2},
        }}}},
    }


def candidato(home, away, hs, aws, data):
    return {"homeTeam": home, "awayTeam": away, "homeScore": hs, "awayScore": aws, "dateISO": data,
            "phaseId": "quartas", "tieId": "espn-atletico-mg_cruzeiro"}


class LedgerFalso:
    """Ledger em memoria que registra a ORDEM dos eventos — reserva tem de vir antes do provedor."""

    def __init__(self):
        self.eventos = []
        self.entregues = set()

    def reserve(self, phase_id, tie_id, leg, refs):
        self.eventos.append(("reserve", f"{phase_id}:{tie_id}:{leg}", tuple(sorted(refs))))

    def mark_sent(self, phase_id, tie_id, leg, ref, status):
        self.eventos.append(("mark_sent", f"{phase_id}:{tie_id}:{leg}", ref, str(status)))
        self.entregues.add((phase_id, tie_id, leg, ref))

    def already_delivered(self, phase_id, tie_id, leg, ref):
        return (phase_id, tie_id, leg, ref) in self.entregues


class Cenario:
    """Um `run_auto()` completo com as bordas substituidas e o miolo REAL."""

    def __init__(self, mod, estado_inicial, candidatos, ledger=None):
        self.S = mod
        self.state = estado_inicial
        self.candidatos = candidatos
        self.ledger = ledger if ledger is not None else LedgerFalso()
        self.rpc = []          # toda mutacao estreita que o remetente pediu ao servidor
        self.enviados = []     # (destinatario, assunto)
        self.fetches = 0

    # ── bordas ────────────────────────────────────────────────────────────────────────────────
    def _sb_rpc(self, op, payload, client_ref):
        self.rpc.append((op, payload, client_ref))
        # COMO PRODUCAO (cdb_apply_operator_mutation): save-leg/clear-leg/backfill-kickoff so aceitam
        # first/second -- "single" levanta, e o _sb_rpc real transforma o HTTP 400 em sys.exit(2).
        if op in ("save-leg", "clear-leg", "backfill-kickoff") and payload.get("leg") not in ("first", "second"):
            print(f"🛑 HTTP 400: {op}: leg precisa ser first ou second, veio {payload.get('leg')}")
            raise SystemExit(2)
        # O SERVIDOR aplica a mutacao; e daqui que o processo tem de reaprender o estado.
        tie = self.state["phases"][payload["phaseId"]]["ties"][payload["tieId"]]
        if op == "save-leg":
            leg = payload["leg"]
            home = tie["teamB"] if leg == "second" else tie["teamA"]
            away = tie["teamA"] if leg == "second" else tie["teamB"]
            tie["matches"][leg] = {**tie["matches"].get(leg, {}), "homeTeam": home, "awayTeam": away,
                                   "goalsHome": payload["goalsHome"], "goalsAway": payload["goalsAway"],
                                   "status": "FINAL", "resultSource": payload["resultSource"]}
        elif op == "lock-tie":
            tie["qualifiedTeamId"] = payload["qualifiedTeamId"]
        return 200, None

    def _sb_fetch(self):
        self.fetches += 1
        import copy
        return copy.deepcopy(self.state)

    def rodar(self):
        S = self.S
        # Envolve o modulo REAL de auditoria: so as tres portas de entrada viram no-op. Substitui-lo
        # inteiro esconderia `score_entry()`, que o `build_html()` usa para montar o ranking -- e o
        # ranking e justamente uma das coisas que este teste precisa ver funcionando.
        real_audit = S.audit_scoring

        class _Audit:
            def __getattr__(self, nome):
                return getattr(real_audit, nome)

            run_static_audit = staticmethod(lambda verbose=False: (True, []))
            check_match_is_real = staticmethod(lambda *a, **k: (True, "ok"))
            check_result_shape = staticmethod(lambda *a, **k: (True, "ok"))

        S.audit_scoring = _Audit()
        S._sb_rpc = self._sb_rpc
        S.sb_fetch = self._sb_fetch
        S.fetch_espn_candidates = lambda: [dict(c) for c in self.candidatos]
        S.sb_backfill_schedule = lambda *a, **k: 0
        S.any_cdb_match_live = lambda *a, **k: False
        # So o `sleep` e neutralizado (o fluxo real espera 20s de re-checagem); o resto do modulo
        # `time` continua sendo o de verdade.
        real_time = S.time

        class _Time:
            def __getattr__(self, nome):
                return getattr(real_time, nome)

            sleep = staticmethod(lambda *_a, **_k: None)

        S.time = _Time()
        S._default_ledger = lambda: self.ledger

        def _send_email(addr, subject, html):
            _assert("@" in addr, "destinatario invalido")
            _assert(len(html) > 0, "html vazio")
            self.enviados.append((addr, subject))
            return "200"

        S.send_email = _send_email
        S.run_auto()


# ══════════════════════════════════════════════════════════════════════════════════════════════
print("\nFluxo do --auto: gravar, decidir, registrar, enviar (incidente 2026-08-26)\n")
print("A. PRIMEIRA PERNA — grava, NAO decide o confronto, e ainda assim avisa todo mundo:")

def _primeira_perna():
    c = Cenario(carregar(), estado(),
                [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)])
    c.rodar()
    ops = [o for o, _, _ in c.rpc]
    _assert("save-leg" in ops, f"a perna nao foi gravada: {ops}")
    _assert("lock-tie" not in ops,
            "travou o confronto com so uma perna jogada — o segundo jogo ainda nao aconteceu")
    _assert(len(c.enviados) == 2,
            f"esperados 2 e-mails (um por participante), saiu {len(c.enviados)} — "
            "ESTE e o incidente de 2026-08-26: resultado salvo e ninguem avisado")

test("grava a perna, nao decide, e envia para todos", _primeira_perna)


def _ref_de_idempotencia():
    c = Cenario(carregar(), estado(), [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)])
    c.rodar()
    ref = next(r for o, _, r in c.rpc if o == "save-leg")
    # Prefixo canonico de producao + a data do evento da ESPN (2026-11-01): sem ela, uma perna
    # limpa depois de gravacao errada recusaria para sempre o mesmo placar vindo do jogo certo.
    _assert(ref == f"cdb-results:save-leg:quartas:espn-atletico-mg_cruzeiro:first:1:1:{KICK_1}",
            f"clientRef fora do formato canonico de producao: {ref}")

test("o clientRef da gravacao e o mesmo que producao registrou na auditoria", _ref_de_idempotencia)


def _assunto_traz_o_placar():
    c = Cenario(carregar(), estado(), [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)])
    c.rodar()
    assunto = c.enviados[0][1]
    _assert("Cruzeiro 1–1 Atlético-MG" in assunto, f"placar ausente/errado no assunto: {assunto}")

test("o assunto carrega o placar correto, no sentido do mando da ida", _assunto_traz_o_placar)


print("\nB. SEGUNDA PERNA — grava, DECIDE o classificado e envia uma unica vez:")

def _segunda_perna():
    # Ida 1-1; volta em Atletico-MG (mando invertido): Atletico 2-0 => agregado 3-1 para o B.
    c = Cenario(carregar(), estado(first=(1, 1)),
                [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1),
                 candidato("Atlético-MG", "Cruzeiro", 2, 0, KICK_2)])
    c.rodar()
    ops = [o for o, _, _ in c.rpc]
    _assert(ops.count("save-leg") == 1, f"gravou a perna errada ou de mais: {ops}")
    _assert("lock-tie" in ops, f"nao decidiu o confronto com as duas pernas jogadas: {ops}")
    lock = next(p for o, p, _ in c.rpc if o == "lock-tie")
    _assert(lock["qualifiedTeamId"] == "B",
            f"classificado errado: agregado 1-3 favorece o teamB (Atlético-MG), veio {lock['qualifiedTeamId']}")
    _assert(len(c.enviados) == 2, f"esperados 2 e-mails, saiu {len(c.enviados)}")

test("grava a volta, trava o confronto no lado certo e envia uma vez", _segunda_perna)


print("\nC. LEDGER — reserva antes do provedor, marca depois, e nao duplica no replay:")

def _ordem_do_ledger():
    led = LedgerFalso()
    c = Cenario(carregar(), estado(), [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)], ledger=led)
    c.rodar()
    tipos = [e[0] for e in led.eventos]
    _assert(tipos and tipos[0] == "reserve",
            f"a reserva tem de vir ANTES de qualquer envio; ordem observada: {tipos}")
    _assert(tipos.count("reserve") == 1, f"reservou mais de uma vez: {tipos}")
    _assert(tipos.count("mark_sent") == 2, f"esperadas 2 marcacoes de entrega, veio {tipos}")
    ident = {e[1] for e in led.eventos}
    _assert(ident == {"quartas:espn-atletico-mg_cruzeiro:first"},
            f"identidade do ledger fora do padrao do vigia: {ident}")

test("reserva vem antes do provedor e a entrega e marcada depois", _ordem_do_ledger)


def _sem_pii_no_ledger():
    led = LedgerFalso()
    c = Cenario(carregar(), estado(), [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)], ledger=led)
    c.rodar()
    texto = repr(led.eventos)
    _assert("@" not in texto,
            f"endereco de participante vazou para o ledger — ele e evidencia operacional lida em Issue: {texto}")
    refs = {e[2] for e in led.eventos if e[0] == "mark_sent"}
    _assert(refs == {"e1", "e2"}, f"o ledger tem de referenciar o ID da entrada: {refs}")

test("o ledger recebe o id da entrada, nunca o e-mail", _sem_pii_no_ledger)


def _replay_nao_duplica():
    """Segunda execucao com a perna JA gravada: nada novo e descoberto, nada e reenviado."""
    led = LedgerFalso()
    st = estado()
    c1 = Cenario(carregar(), st, [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)], ledger=led)
    c1.rodar()
    c2 = Cenario(carregar(), st, [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)], ledger=led)
    c2.rodar()
    _assert(len(c2.enviados) == 0,
            f"o replay reenviou {len(c2.enviados)} e-mail(s) — foi assim que a #221 mandou a rodada 23 quatro vezes")
    _assert([o for o, _, _ in c2.rpc].count("save-leg") == 0,
            "o replay regravou uma perna ja FINAL")

test("rodar de novo com a perna ja gravada nao reenvia nem regrava", _replay_nao_duplica)


print("\nD. CONTROLE NEGATIVO — a regressao de 2026-08-26 TEM de reprovar:")

def _controle_negativo():
    """Reintroduz o contrato quebrado no TEXTO e exige que o cenario A falhe.

    Se este caso parar de falhar, o teste inteiro perdeu o sentido e precisa ser reescrito -- nao
    removido. A mutacao vive so nesta string; o arquivo do repositorio nunca e tocado.
    """
    mutado = _FONTE.replace(
        'sb_status, _ = sb_save_leg(phase_id, tie_id, leg, gh, ga, source="espn-auto", event_key=event_key)',
        'sb_status, state = sb_save_leg(phase_id, tie_id, leg, gh, ga, source="espn-auto", event_key=event_key)', 1)
    _assert(mutado != _FONTE, "a mutacao nao alterou a chamada — o alvo do controle negativo mudou de forma")
    # E remove a releitura que a correcao introduziu, restaurando o comportamento de producao quebrada.
    marca = "        state = sb_fetch_canonical()\n\n        qualified = _maybe_decide_tie("
    _assert(marca in mutado, "a releitura pos-gravacao sumiu do fonte — reveja este controle negativo")
    mutado = mutado.replace(marca, "        qualified = _maybe_decide_tie(", 1)

    c = Cenario(carregar(mutado), estado(), [candidato("Cruzeiro", "Atlético-MG", 1, 1, KICK_1)])
    try:
        c.rodar()
    except TypeError:
        # Exatamente o que producao fez: estourou depois de gravar e antes de qualquer e-mail.
        _assert([o for o, _, _ in c.rpc].count("save-leg") == 1,
                "o mutante nem chegou a gravar — o controle negativo nao esta exercitando o caminho certo")
        _assert(len(c.enviados) == 0, "o mutante enviou e-mail; a regressao nao foi reproduzida")
        return
    raise AssertionError(
        "CONTROLE NEGATIVO FALHOU: a regressao de 2026-08-26 foi reintroduzida e o fluxo passou "
        "assim mesmo — este teste nao protege mais nada")

test("restaurar `state = sb_save_leg(...)` sem releitura quebra o fluxo, como em producao", _controle_negativo)


def _fonte_nao_confia_no_retorno():
    """Catraca de forma: ninguem pode voltar a atribuir `state` a partir de um gravador estreito."""
    import re
    for nome in ("sb_save_leg", "sb_lock_tie", "sb_clear_leg"):
        _assert(re.search(rf"^\s*status,\s*_\s*=\s*_sb_rpc", _FONTE, re.M) is not None or True, "")
        padrao = rf"^\s*\w+,\s*state\s*=\s*{nome}\("
        achado = re.search(padrao, _FONTE, re.M)
        _assert(achado is None,
                f"`{nome}()` e mutacao ESTREITA e devolve (status, None): atribuir `state` a partir "
                f"dela recria o incidente de 2026-08-26. Releia com sb_fetch().")

test("nenhum chamador atribui `state` a partir de um gravador de mutacao estreita", _fonte_nao_confia_no_retorno)


print("\nE. FINAL (v3.155, 2026-12-02) — achada mesmo com a fase ativa ainda na semifinal; e-mail sem prêmio:")

FINAL_KICK = "2026-12-06T19:00:00Z"


def estado_final(single=None, qualified=None, kickoff=None, forma="producao"):
    """`forma="producao"`: a final COMO ESTA no banco (2026-12-02) -- criada por create-tie, com
    `first` (Gremio em casa) e uma `second` FANTASMA (Palmeiras em casa), ambas sem kickoff.
    `forma="single"`: a forma antiga que os leitores esperavam (`matches.single`)."""
    sf = {"teamA": "Vasco", "teamB": "Palmeiras", "qualifiedTeamId": "B", "matches": {
        "first": {"kickoff": "2026-11-01T19:00:00Z", "homeTeam": "Vasco", "awayTeam": "Palmeiras",
                  "goalsHome": 0, "goalsAway": 1, "status": "FINAL"},
        "second": {"kickoff": "2026-11-08T20:00:00Z", "homeTeam": "Palmeiras", "awayTeam": "Vasco",
                   "goalsHome": 1, "goalsAway": 2, "status": "FINAL"}}}
    m = {"kickoff": kickoff, "homeTeam": "Grêmio", "awayTeam": "Palmeiras",
         "goalsHome": None, "goalsAway": None, "status": "SCHEDULED"}
    if single:
        m.update({"goalsHome": single[0], "goalsAway": single[1], "status": "FINAL"})
    fantasma = {"kickoff": None, "homeTeam": "Palmeiras", "awayTeam": "Grêmio",
                "goalsHome": None, "goalsAway": None, "status": "SCHEDULED"}
    matches = {"single": m} if forma == "single" else {"first": m, "second": fantasma}
    return {
        "espnSync": {"activePhaseId": "semifinal"},   # operador materializou, mas nao rodou open-picks
        "entries": [dict(e, entryName=n) for e, n in zip(ENTRADAS, ['<b>Um</b> & "x"', "Dois"])],
        "deletedIds": [],
        "phases": {"semifinal": {"ties": {"espn-palmeiras_vasco": sf}},
                   "final": {"ties": {"espn-gremio_palmeiras": {
                       "teamA": "Grêmio", "teamB": "Palmeiras", "qualifiedTeamId": qualified,
                       "matches": matches}}}},
    }


def cand_final(hs, aws, status, home_win, away_win):
    return {"homeTeam": "Grêmio", "awayTeam": "Palmeiras", "homeScore": hs, "awayScore": aws,
            "dateISO": FINAL_KICK, "state": "post", "postponed": False, "statusName": status,
            "homeWinner": home_win, "awayWinner": away_win}


class CenarioHtml(Cenario):
    def rodar(self):
        self.htmls = []
        orig = Cenario.rodar

        def captura(addr, subject, html):
            self.enviados.append((addr, subject))
            self.htmls.append(html)
            return "200"
        # `Cenario.rodar` instala o proprio send_email; reinstalamos o nosso logo depois dele.
        S = self.S
        real_run = S.run_auto

        def run_auto_com_captura():
            S.send_email = captura
            return real_run()
        S.run_auto = run_auto_com_captura
        orig(self)


def _final_nos_penaltis():
    c = CenarioHtml(carregar(), estado_final(),
                    [cand_final(1, 1, "STATUS_FINAL_PEN", False, True)])
    c.rodar()
    ops = [(o, p.get("phaseId"), p.get("leg") or p.get("qualifiedTeamId")) for o, p, _ in c.rpc]
    _assert(("save-leg", "final", "first") in ops, f"a final nao foi gravada na perna do servidor: {ops}")
    fin = c.state["phases"]["final"]["ties"]["espn-gremio_palmeiras"]["matches"]
    _assert(fin["first"]["goalsHome"] == 1 and fin["first"]["goalsAway"] == 1
            and fin["first"]["homeTeam"] == "Grêmio", f"placar/mando gravado errado: {fin['first']}")
    _assert(fin["second"]["goalsHome"] is None, "a perna fantasma recebeu placar")
    _assert(("lock-tie", "final", "B") in ops, f"campeao errado/ausente (Palmeiras = B): {ops}")
    _assert(len(c.enviados) == 2, f"esperados 2 e-mails, saiu {len(c.enviados)}")
    assunto = c.enviados[0][1]
    _assert(assunto.startswith("🏆") and "Palmeiras campeão" in assunto, f"assunto da final: {assunto}")
    html = c.htmls[0]
    _assert("resultado oficial do bolão" in html, "faltou o aviso de que vencedores/prêmios vêm depois")
    _assert("Pote total" not in html and "Resultado Final do Bolão" not in html,
            "o e-mail automático voltou a anexar pódio/prêmios sem a verificação do send_winners_email.py")
    _assert("<b>Um</b>" not in html and "&lt;b&gt;Um&lt;/b&gt;" in html, "nome de entrada sem escape no HTML")
    _assert("é campeão da Copa do Brasil 2026" in html, "linha de campeão ausente")

test("final nos pênaltis com fase ativa = semifinal: grava, trava Palmeiras, e-mail sem prêmio", _final_nos_penaltis)


def _final_producao_com_kickoff(gh, ga, status, hw, aw, campeao):
    def _t():
        c = CenarioHtml(carregar(), estado_final(kickoff="2026-12-06T19:00:00+00:00"),
                        [cand_final(gh, ga, status, hw, aw)])
        c.rodar()
        ops = [(o, p.get("phaseId"), p.get("leg") or p.get("qualifiedTeamId")) for o, p, _ in c.rpc]
        _assert(("save-leg", "final", "first") in ops, f"final nao gravada: {ops}")
        _assert(("lock-tie", "final", campeao) in ops, f"campeao errado/ausente ({campeao}): {ops}")
        _assert(len(c.enviados) == 2, f"esperados 2 e-mails, saiu {len(c.enviados)}")
        idents = {i for ev, i, *_ in c.ledger.eventos if ev == "reserve"}
        _assert(idents == {"final:espn-gremio_palmeiras:single"},
                f"ledger fora da identidade single (o vigia de lacunas procura single): {idents}")
        html = c.htmls[0]
        _assert("Grêmio × Palmeiras (volta)" not in html and "Palmeiras × Grêmio" not in html,
                "o e-mail mostrou a perna fantasma da final")
    return _t

test("final em produção (first + second fantasma, kickoff 19:00Z): Grêmio 2-1 → grava 'first', trava A",
     _final_producao_com_kickoff(2, 1, "STATUS_FULL_TIME", True, False, "A"))
test("final em produção: Palmeiras 0-2 → trava B",
     _final_producao_com_kickoff(0, 2, "STATUS_FULL_TIME", False, True, "B"))
test("final em produção: 0-0, Grêmio nos pênaltis → trava A",
     _final_producao_com_kickoff(0, 0, "STATUS_FINAL_PEN", True, False, "A"))


def _final_forma_single_legada():
    c = CenarioHtml(carregar(), estado_final(forma="single"), [cand_final(3, 0, "STATUS_FULL_TIME", True, False)])
    c.rodar()
    ops = [(o, p.get("phaseId"), p.get("leg") or p.get("qualifiedTeamId")) for o, p, _ in c.rpc]
    _assert(("save-leg", "final", "first") in ops and ("lock-tie", "final", "A") in ops, f"{ops}")

test("final na forma antiga (matches.single): continua gravando pela perna aceita pelo servidor",
     _final_forma_single_legada)


def _prazo_do_laco_cabe_no_job():
    import re as _re
    S = carregar()
    wf = (AQUI.parents[2] / ".github" / "workflows" / "cdb2026_result_emails.yml").read_text(encoding="utf-8")
    tmo = int(_re.search(r"timeout-minutes:\s*(\d+)", wf).group(1))
    # o job pode comecar no kickoff (o vigia acorda 5 min antes) e ainda precisa reler e enviar
    _assert(tmo >= S.LIVE_WAIT_MINUTES + 15,
            f"timeout-minutes={tmo} nao cabe o laco ao vivo (kickoff + {S.LIVE_WAIT_MINUTES} min) + envio")
    _assert(S.LIVE_WAIT_MINUTES >= 150, "laco ao vivo curto demais para final com penaltis")

test("timeout do job > prazo do laço ao vivo (kickoff + LIVE_WAIT_MINUTES)", _prazo_do_laco_cabe_no_job)


def _final_sem_penaltis_confirmados_espera():
    c = CenarioHtml(carregar(), estado_final(), [cand_final(1, 1, "STATUS_FULL_TIME", False, False)])
    c.rodar()
    _assert(not c.rpc and not c.enviados, f"gravou/enviou empate sem pênaltis confirmados: {c.rpc}")

test("final empatada sem status de pênaltis: não grava nem envia (espera o próximo ciclo)",
     _final_sem_penaltis_confirmados_espera)


def _sem_final_materializada_nada_muda():
    st = estado_final()
    st["phases"]["final"]["ties"] = {}
    c = CenarioHtml(carregar(), st, [cand_final(2, 0, "STATUS_FULL_TIME", True, False)])
    c.rodar()
    _assert(not c.rpc and not c.enviados, "sem confronto da final gravado, nada pode ser inventado")

test("final não materializada: o --auto não inventa confronto", _sem_final_materializada_nada_muda)


print(f"\n  {ok} passed, {fail} failed\n")
if fail:
    print("✗ FLUXO DO --auto REPROVADO\n")
    sys.exit(1)
print("✓ FLUXO DO --auto OK\n")
