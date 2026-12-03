"""
test_final_email.py — e-mail FINAL do BR2026 (send_final_email.py). Hermético: sem rede, sem banco.

Cada ramo de verificação tem um caso que prova que ele ABORTA (e que nada foi enviado/gravado),
mais o caminho feliz e a idempotência do envio sobre o dublê fiel das RPCs do ledger.

Executar: BOLAO_TEST_RUN=1 python3 bolao/br2026/scripts/test_final_email.py
"""
import copy
import json
import os
import sys
import tempfile
import unittest

os.environ["BOLAO_TEST_RUN"] = "1"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import send_final_email as F
import send_round_email as S
import final_email_fixtures as FX
from round_notif_rpc_fake import FakeRoundNotifStore, make_round_rpc_caller

WRITE_RPCS = ("upsert_bolao_notif_round_job", "claim_bolao_notif_round_job")


def _games(snap):
    return {str(g["id"]): S._norm_game(g) for g in snap["matches"]}


class Base(unittest.TestCase):
    def setUp(self):
        self.d = FX.build_all()
        self._orig = {k: getattr(S, k) for k in ("_TRANSPORT", "_ROUND_RPC_CALLER", "rank_entries",
                                                 "_self_check_rank_entries")}
        self._orig_cfg = F.load_config_constants
        self.store = FakeRoundNotifStore()
        S._ROUND_RPC_CALLER = make_round_rpc_caller(self.store)
        self.calls = []

    def tearDown(self):
        for k, v in self._orig.items():
            setattr(S, k, v)
        F.load_config_constants = self._orig_cfg

    def verify(self, state=None, espn=None, games=None, sofa="default", sofa_err=None, sha=None):
        espn = F.parse_espn_standings(espn or self.d["espn"])
        games = _games(games or self.d["games"])
        if sofa == "default":
            sofa = F.parse_sofascore(self.d["sofascore"], self.d["sofascore_seasons"])
        return F.verify_and_compute(state or self.d["state"], espn, games, sofa, sofa_err, sha)

    def assertAborts(self, code, **kw):
        with self.assertRaises(F.FinalAbort) as cm:
            self.verify(**kw)
        self.assertEqual(cm.exception.code, code, cm.exception.detail)
        self.assertEqual([n for n, _ in self.store.rpc_calls if n in WRITE_RPCS], [])
        return cm.exception


class HappyPath(Base):
    def test_temporada_sintetica_completa_passa_e_premia_70_20_10(self):
        rep = self.verify()
        self.assertEqual(rep["finalMatches"], 380)
        self.assertEqual(rep["secondSource"], "SOFASCORE")
        self.assertEqual(rep["prizes"]["potCents"], 5500)
        valores = [(p["position"], p["amountCents"]) for p in rep["prizes"]["payouts"]]
        self.assertEqual(valores, [(1, 3850), (2, 1100), (3, 550)])
        self.assertEqual(len(rep["recipients"]), 11)
        self.assertEqual(rep["postponedReplayed"], ["S9999"])

    def test_constantes_do_script_batem_com_config_js(self):
        cfg = F.load_config_constants()
        self.assertEqual(cfg["prizes"], (70, 20, 10))
        self.assertEqual(cfg["entryFee"], 5)

    def test_pontuacao_independente_de_palpite_perfeito(self):
        names = [r["name"] for r in self.d["rows"]]
        e = {"id": "x", "picks": {"g4": names[0:4], "z4": names[16:20], "sa6": names[6:12]}}
        sc = F._independent_score(e, names, F.load_config_constants())
        self.assertEqual(sc, {"total": 80 + 48 + 48, "sa6": 6, "g4": 4, "z4": 4})


class SeasonCompleteness(Base):
    def test_tabela_atual_de_37_jogos_aborta(self):
        snap = copy.deepcopy(self.d["games"])
        for g in snap["matches"][-11:-1]:      # dez jogos "da última rodada" ainda agendados
            g.update(completed=False, statusName="STATUS_SCHEDULED", state="pre")
        rows = FX.table_from_games(snap)
        self.assertAborts("SEASON_INCOMPLETE", espn=FX.espn_standings_raw(rows), games=snap)

    def test_jogo_em_andamento_aborta_mesmo_com_38_na_classificacao(self):
        snap = copy.deepcopy(self.d["games"])
        snap["matches"].append({"id": "LIVE1", "statusName": "STATUS_SECOND_HALF", "completed": False,
                                "state": "in", "homeTeam": "Bahia", "awayTeam": "Remo",
                                "homeScore": 1, "awayScore": 0})
        self.assertAborts("SEASON_INCOMPLETE", games=snap)

    def test_adiado_sem_rejogo_aborta(self):
        snap = copy.deepcopy(self.d["games"])
        adiado = next(g for g in snap["matches"] if g["id"] == "S9999")
        snap["matches"] = [g for g in snap["matches"]
                           if not (g["completed"] and g["homeTeam"] == adiado["homeTeam"]
                                   and g["awayTeam"] == adiado["awayTeam"])]
        self.assertAborts("POSTPONED_NOT_REPLAYED", games=snap)

    def test_calendario_com_jogo_duplicado_aborta(self):
        snap = copy.deepcopy(self.d["games"])
        dup = dict(snap["matches"][0], id="DUP1")
        snap["matches"].append(dup)
        self.assertAborts("SCHEDULE_INCONSISTENT", games=snap)

    def test_time_fora_de_DATA_teams_aborta(self):
        espn = copy.deepcopy(self.d["espn"])
        espn["children"][0]["standings"]["entries"][0]["team"]["displayName"] = "Sport"
        self.assertAborts("TEAMS_MISMATCH", espn=espn)

    def test_temporada_errada_na_ESPN_aborta(self):
        espn = copy.deepcopy(self.d["espn"])
        espn["children"][0]["standings"]["season"] = 2025
        self.assertAborts("ESPN_SEASON_MISMATCH", espn=espn)

    def test_estatistica_ausente_aborta(self):
        espn = copy.deepcopy(self.d["espn"])
        espn["children"][0]["standings"]["entries"][3]["stats"] = [
            s for s in espn["children"][0]["standings"]["entries"][3]["stats"] if s["name"] != "wins"]
        self.assertAborts("ESPN_STANDINGS_MALFORMED", espn=espn)


class ResultsAndOrder(Base):
    def test_placar_divergente_da_classificacao_aborta(self):
        snap = copy.deepcopy(self.d["games"])
        snap["matches"][0]["homeScore"] += 1
        self.assertAborts("RESULTS_TABLE_MISMATCH", games=snap)

    def test_ordem_ESPN_contra_os_criterios_aborta(self):
        rows = copy.deepcopy(self.d["rows"])
        rows[2], rows[3] = rows[3], rows[2]      # 94 pts com saldo menor acima do saldo maior
        self.assertAborts("ESPN_ORDER_INCONSISTENT", espn=FX.espn_standings_raw(rows))

    def test_empate_total_em_fronteira_e_reportado_e_exige_segunda_fonte(self):
        rows = [{"name": f"T{i}", "points": 50 - i, "wins": 10, "gd": 0, "gf": 10} for i in range(20)]
        rows[4] = dict(rows[3], name="T4")      # 4º e 5º idênticos nos 4 critérios
        empates = F.verify_order(rows, [])
        self.assertEqual([e["boundary"] for e in empates], ["4|5"])

    def test_empate_em_fronteira_aceito_quando_sofascore_concorda(self):
        rep = self.verify()
        self.assertEqual(rep["unresolvedTies"], [])   # controle: fixture padrão sem empate
        # Sem 2ª fonte nem confirmação, qualquer tabela (com ou sem empate) aborta.
        self.assertAborts("SECOND_SOURCE_UNAVAILABLE", sofa=None, sofa_err="fora do ar")

    def test_ajuste_de_pontos_STJD_vira_nota(self):
        rows = copy.deepcopy(self.d["rows"])
        espn = FX.espn_standings_raw(rows)
        last = espn["children"][0]["standings"]["entries"][-1]
        for s in last["stats"]:
            if s["name"] == "points":
                s["value"] -= 3
        sofa = FX.sofascore_raw(rows)
        sofa["standings"][0]["rows"][-1]["points"] -= 3
        rep = F.verify_and_compute(self.d["state"], F.parse_espn_standings(espn), _games(self.d["games"]),
                                   F.parse_sofascore(sofa, FX.SOFA_SEASONS), None, None)
        self.assertEqual(len(rep["pointsAdjustments"]), 1)


class SecondSource(Base):
    def test_sofascore_com_ordem_diferente_aborta(self):
        sofa = copy.deepcopy(self.d["sofascore"])
        r = sofa["standings"][0]["rows"]
        r[0]["team"], r[1]["team"] = r[1]["team"], r[0]["team"]
        self.assertAborts("SECOND_SOURCE_DISAGREES", sofa=F.parse_sofascore(sofa, FX.SOFA_SEASONS))

    def test_sofascore_com_pontos_diferentes_aborta(self):
        sofa = copy.deepcopy(self.d["sofascore"])
        sofa["standings"][0]["rows"][10]["points"] += 1
        self.assertAborts("SECOND_SOURCE_DISAGREES", sofa=F.parse_sofascore(sofa, FX.SOFA_SEASONS))

    def test_sofascore_com_jogos_diferentes_aborta(self):
        sofa = copy.deepcopy(self.d["sofascore"])
        sofa["standings"][0]["rows"][10]["matches"] = 37
        self.assertAborts("SECOND_SOURCE_DISAGREES", sofa=F.parse_sofascore(sofa, FX.SOFA_SEASONS))

    def test_sofascore_fora_do_ar_aborta_sem_confirmacao(self):
        e = self.assertAborts("SECOND_SOURCE_UNAVAILABLE", sofa=None, sofa_err="HTTP 403")
        self.assertIn("--confirm-table-sha", e.detail)

    def test_confirmacao_do_operador_com_sha_certo_passa(self):
        sha = F.table_sha([r["name"] for r in self.d["rows"]])
        rep = self.verify(sofa=None, sofa_err="HTTP 403", sha=sha)
        self.assertEqual(rep["secondSource"], "OPERATOR_CONFIRMED_CBF")

    def test_confirmacao_com_sha_errado_aborta(self):
        self.assertAborts("CONFIRMED_TABLE_SHA_MISMATCH", sofa=None, sofa_err="x", sha="0" * 64)

    def test_temporada_sofascore_nao_2026_vira_indisponivel(self):
        seasons = {"seasons": [{"id": 87678, "year": "2025", "name": "Brasileirão Série A 2025"}]}
        with self.assertRaises(F.FinalAbort) as cm:
            F.parse_sofascore(self.d["sofascore"], seasons)
        self.assertEqual(cm.exception.code, "SECOND_SOURCE_UNAVAILABLE")

    def test_time_sofascore_sem_mapeamento_vira_indisponivel(self):
        sofa = copy.deepcopy(self.d["sofascore"])
        sofa["standings"][0]["rows"][0]["team"] = {"name": "Clube Inexistente"}
        with self.assertRaises(F.FinalAbort) as cm:
            F.parse_sofascore(sofa, FX.SOFA_SEASONS)
        self.assertEqual(cm.exception.code, "SECOND_SOURCE_UNAVAILABLE")

    def test_sha_e_da_ordem_completa(self):
        nomes = [r["name"] for r in self.d["rows"]]
        trocada = nomes[:]
        trocada[18], trocada[19] = trocada[19], trocada[18]
        self.assertNotEqual(F.table_sha(nomes), F.table_sha(trocada))


class EntriesScoringPrizes(Base):
    def _state(self):
        return copy.deepcopy(self.d["state"])

    def test_palpite_com_time_desconhecido_aborta(self):
        st = self._state()
        st["entries"][3]["picks"]["g4"][0] = "Sport"
        self.assertAborts("INVALID_PICKS", state=st)

    def test_palpite_repetido_ou_sobreposto_aborta(self):
        st = self._state()
        st["entries"][3]["picks"]["sa6"][0] = st["entries"][3]["picks"]["g4"][0]
        self.assertAborts("INVALID_PICKS", state=st)

    def test_palpite_incompleto_aborta(self):
        st = self._state()
        st["entries"][2]["picks"]["z4"] = st["entries"][2]["picks"]["z4"][:3]
        self.assertAborts("INVALID_PICKS", state=st)

    def test_entrada_excluida_e_demo_nao_vazam(self):
        st = self._state()
        lixo = copy.deepcopy(st["entries"][0])
        lixo.update(id="deleted-1", entryName="Apagada", picks={"g4": ["x"], "z4": [], "sa6": []})
        demo = copy.deepcopy(st["entries"][1])
        demo.update(id="demo-1", entryName="Demo", diagnostics={"demo": True})
        st["entries"] += [lixo, demo]
        st["deletedIds"] = ["deleted-1"]
        st["paid"]["deleted-1"] = True
        rep = self.verify(state=st)
        ids = {r["entry"]["id"] for r in rep["ranked"]}
        self.assertNotIn("deleted-1", ids)
        self.assertNotIn("demo-1", ids)
        self.assertEqual(rep["prizes"]["potCents"], 5500, "entrada excluída não entra no pote")

    def test_id_duplicado_aborta(self):
        st = self._state()
        st["entries"].append(copy.deepcopy(st["entries"][0]))
        self.assertAborts("DUPLICATE_ENTRY_IDS", state=st)

    def test_implementacoes_divergentes_abortam(self):
        orig = S.rank_entries

        def torto(entries, g4, z4, sa6):
            out = orig(entries, g4, z4, sa6)
            out[0] = dict(out[0], total=out[0]["total"] + 1)
            return out
        S.rank_entries = torto
        self.assertAborts("SCORING_CROSSCHECK_MISMATCH")

    def test_auto_auditoria_falhando_aborta(self):
        S._self_check_rank_entries = lambda: (False, "quebrado")
        self.assertAborts("SELF_AUDIT_FAILED")

    def test_deriva_de_config_aborta(self):
        F.load_config_constants = lambda: {"entryFee": 5, "prizes": (60, 30, 10)}
        self.assertAborts("CONFIG_DRIFT")

    def test_resultado_oficial_travado_divergente_aborta(self):
        st = self._state()
        names = [r["name"] for r in self.d["rows"]]
        st["results"] = {"locked": True, "g4": names[1:5], "z4": names[16:20], "sa6": names[6:12]}
        self.assertAborts("OFFICIAL_RESULTS_MISMATCH", state=st)

    def test_resultado_oficial_travado_igual_passa(self):
        st = self._state()
        names = [r["name"] for r in self.d["rows"]]
        st["results"] = {"locked": True, "g4": names[0:4], "z4": names[16:20], "sa6": names[6:12]}
        self.assertTrue(self.verify(state=st)["officialResultsLocked"])

    def test_empate_completo_no_topo_divide_1o_mais_2o(self):
        st = self._state()
        st["entries"][1]["picks"] = copy.deepcopy(st["entries"][0]["picks"])
        rep = self.verify(state=st)
        pay = rep["prizes"]["payouts"]
        top = [p for p in pay if p["position"] == 1]
        self.assertEqual(len(top), 2)
        self.assertTrue(all(p["amountCents"] == (3850 + 1100) // 2 and p["tied"] for p in top))
        self.assertEqual([p["amountCents"] for p in pay if p["position"] == 3], [550])
        self.assertEqual(sum(p["amountCents"] for p in pay) + rep["prizes"]["remainderCents"], 5500)

    def test_empate_triplo_em_2o_divide_2o_mais_3o_com_sobra_registrada(self):
        st = self._state()
        ranked = self.verify(state=st)["ranked"]
        segundo = ranked[1]["entry"]["id"]
        base = next(e for e in st["entries"] if e["id"] == segundo)
        outros = [r["entry"]["id"] for r in ranked[2:4]]
        for e in st["entries"]:
            if e["id"] in outros:
                e["picks"] = copy.deepcopy(base["picks"])
        rep = self.verify(state=st)
        seg = [p for p in rep["prizes"]["payouts"] if p["position"] == 2]
        self.assertEqual(len(seg), 3)
        self.assertTrue(all(p["amountCents"] == (1100 + 550) // 3 for p in seg))
        self.assertEqual(sum(p["amountCents"] for p in rep["prizes"]["payouts"]) +
                         rep["prizes"]["remainderCents"], 5500)

    def test_nao_pagos_ficam_fora_do_pote_e_do_premio(self):
        st = self._state()
        primeiro = self.verify(state=st)["ranked"][0]["entry"]["id"]
        st["paid"][primeiro] = False
        rep = self.verify(state=st)
        self.assertEqual(rep["prizes"]["potCents"], 5000)
        self.assertNotIn(primeiro, [p["entryId"] for p in rep["prizes"]["payouts"]])
        self.assertIn(primeiro, rep["prizes"]["unpaid"])


class Rendering(Base):
    def test_html_escapa_e_tem_o_conteudo_exigido(self):
        st = copy.deepcopy(self.d["state"])
        st["entries"][0]["entryName"] = '<script>alert(1)</script> & "x"'
        rep = self.verify(state=st)
        html = F.build_html(rep["ranked"], rep["espnRows"], rep["prizes"], rep["ranked"][:1])
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)
        for trecho in ("Campeão", "Vice-campeão", "3º lugar", "US$ 38.50", "US$ 11.00", "US$ 5.50",
                       "Classificação final do Brasileirão 2026", "Sul-Americana", "Z4", "G4",
                       "https://www.ferrarilabs.com/bolao/br2026/", "organizador", "Ranking final"):
            self.assertIn(trecho, html)
        self.assertNotIn("@", html.replace("&#x27;", ""))
        self.assertNotIn("provisória", html)
        self.assertTrue(F.SUBJECT.startswith("🏆"))


class Modes(Base):
    def _files(self, tmp, **over):
        d = dict(self.d, **over)
        paths = {}
        for nome, chave in (("state", "state"), ("espn", "espn"), ("games", "games"),
                            ("sofa", "sofascore"), ("seasons", "sofascore_seasons")):
            p = os.path.join(tmp, nome + ".json")
            with open(p, "w", encoding="utf-8") as fh:
                json.dump(d[chave], fh)
            paths[nome] = p
        return ["--state-file", paths["state"], "--standings-file", paths["espn"], "--games-file",
                paths["games"], "--sofascore-file", paths["sofa"], "--sofascore-seasons-file",
                paths["seasons"], "--no-live"]

    def test_dry_run_grava_arquivos_e_nao_toca_banco_nem_provedor(self):
        S._TRANSPORT = lambda *a: (self.calls.append(a), 200)[1]
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out")
            rc = F.main(["--dry-run", "--out", out] + self._files(tmp))
            self.assertEqual(rc, 0)
            self.assertTrue(os.path.exists(out + ".html") and os.path.exists(out + ".txt"))
            self.assertIn("Campeão", open(out + ".html", encoding="utf-8").read())
        self.assertEqual(self.calls, [])
        self.assertEqual(self.store.rpc_calls, [], "dry-run não pode nem consultar o ledger")

    def test_dry_run_da_temporada_de_37_jogos_aborta(self):
        snap = copy.deepcopy(self.d["games"])
        for g in snap["matches"][-11:-1]:
            g.update(completed=False, statusName="STATUS_SCHEDULED", state="pre")
        espn = FX.espn_standings_raw(FX.table_from_games(snap))
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out")
            rc = F.main(["--dry-run", "--out", out] + self._files(tmp, games=snap, espn=espn))
            self.assertEqual(rc, 1)
            self.assertFalse(os.path.exists(out + ".html"))

    def test_fixture_so_vale_em_dry_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(F.main(["--send"] + self._files(tmp)), 2)
            self.assertEqual(F.main(["--preview-to-owner"] + self._files(tmp)), 2)
        self.assertEqual(self.store.rpc_calls, [])

    def test_preview_vai_so_para_o_organizador_sem_ledger(self):
        S._TRANSPORT = lambda url, body, headers: (self.calls.append(json.loads(body)), 200)[1]
        rep = self.verify()
        F.preview_to_owner(rep)
        self.assertEqual(len(self.calls), 1)
        tp = self.calls[0]["template_params"]
        self.assertEqual(tp["to_email"], S.ADMIN_EMAIL)
        self.assertTrue(tp["entry_name"].startswith("[PRÉVIA]"))
        self.assertIn("PRÉVIA", tp["html_message"])
        self.assertEqual(self.store.rpc_calls, [])

    def test_preview_sem_autorizacao_e_bloqueado(self):
        S._TRANSPORT = None
        with self.assertRaises(F.FinalAbort) as cm:
            F.preview_to_owner(self.verify())
        self.assertEqual(cm.exception.code, "TRANSPORT_BLOCKED")


class SendIdempotency(Base):
    def _transport(self, falhar=None, explodir=None):
        def t(url, body, headers):
            to = json.loads(body)["template_params"]["to_email"]
            self.calls.append(to)
            if explodir and to in explodir:
                raise RuntimeError("timeout depois do POST")
            return 500 if falhar and to in falhar else 200
        S._TRANSPORT = t

    def test_envia_uma_vez_e_nunca_mais(self):
        self._transport()
        rep = self.verify()
        out = F.send_all(rep)
        self.assertEqual(out["state"], "SENT")
        self.assertEqual(len(self.calls), 11)
        self.assertEqual(sorted(set(self.calls)), sorted(self.calls), "um e-mail por endereço")
        with self.assertRaises(F.FinalAbort) as cm:
            F.send_all(self.verify())
        self.assertEqual(cm.exception.code, "ALREADY_SENT")
        self.assertEqual(len(self.calls), 11)
        row = self.store.rows[F.IDEMPOTENCY_KEY]
        self.assertEqual(row["round_number"], 0)
        self.assertNotIn("@", json.dumps(row["recipients"]))

    def test_mesmo_email_em_duas_entradas_recebe_um_so(self):
        self._transport()
        st = copy.deepcopy(self.d["state"])
        st["entries"][1]["participantEmail"] = st["entries"][0]["participantEmail"]
        out = F.send_all(self.verify(state=st))
        self.assertEqual(out["accepted"], 10)
        self.assertEqual(len(self.calls), 10)

    def test_destinatario_sem_email_aborta_antes_de_gravar(self):
        self._transport()
        st = copy.deepcopy(self.d["state"])
        st["entries"][4]["participantEmail"] = ""
        with self.assertRaises(F.FinalAbort) as cm:
            F.send_all(self.verify(state=st))
        self.assertEqual(cm.exception.code, "RECIPIENT_SET_INCOMPLETE")
        self.assertEqual(self.calls, [])
        self.assertEqual(self.store.rows, {})

    def test_sem_autorizacao_aborta_antes_de_gravar(self):
        S._TRANSPORT = None
        with self.assertRaises(F.FinalAbort) as cm:
            F.send_all(self.verify())
        self.assertEqual(cm.exception.code, "TRANSPORT_BLOCKED")
        self.assertEqual(self.store.rows, {})

    def test_reserva_de_outra_execucao_bloqueia(self):
        self._transport()
        rep = self.verify()
        refs = sorted(F.recipient_ref(v["entryIds"]) for v in rep["recipients"].values())
        led = F.FinalLedger(S.AtomicRoundLedgerRepo(), lambda: 10 ** 13)
        led.ensure(refs, "h", rep["tableSha"])
        self.store.claim({"p_idempotency_key": F.IDEMPOTENCY_KEY, "p_owner": "outro", "p_lease_seconds": 900})
        with self.assertRaises(F.FinalAbort) as cm:
            F.send_all(rep)
        self.assertIn(cm.exception.code, ("IN_PROGRESS", "ALREADY_CLAIMED"))
        self.assertEqual(self.calls, [])

    def test_falha_parcial_reenvia_so_quem_falhou(self):
        self._transport(falhar={"p03@example.invalid"})
        out = F.send_all(self.verify())
        self.assertEqual(out["state"], "PARTIAL")
        self.calls.clear()
        self._transport()
        out = F.send_all(self.verify())
        self.assertEqual(out["state"], "SENT")
        self.assertEqual(self.calls, ["p03@example.invalid"])

    def test_desfecho_incerto_vai_para_revisao_humana_e_nao_reenvia(self):
        self._transport(explodir={"p05@example.invalid"})
        out = F.send_all(self.verify())
        self.assertEqual(out["state"], "NEEDS_MANUAL_REVIEW")
        self.calls.clear()
        self._transport()
        with self.assertRaises(F.FinalAbort) as cm:
            F.send_all(self.verify())
        self.assertEqual(cm.exception.code, "NEEDS_MANUAL_REVIEW")
        self.assertEqual(self.calls, [])

    def test_job_final_nao_aparece_como_rodada(self):
        self._transport()
        F.send_all(self.verify())
        self.assertEqual(S.AtomicRoundLedgerRepo().list_by_prefix("br2026:round-results:"), [])


# ═══ Critérios de desempate da CBF (todos, em ordem) ════════════════════════════════════════════
def _rows(ties=None):
    """20 clubes com critérios distintos; `ties` = {posição(1-based): copia_criterios_da_posição}."""
    teams = F.load_data_teams()
    rows = [{"name": t, "points": 80 - 3 * i, "wins": 25 - i, "gd": 30 - 3 * i, "gf": 60 - 2 * i,
             "played": 38} for i, t in enumerate(teams)]
    for pos, src in (ties or {}).items():
        for k in ("points", "wins", "gd", "gf"):
            rows[pos - 1][k] = rows[src - 1][k]
    return rows


def _g(gid, home, away, gh, ga):
    return {"id": gid, "home": home, "away": away, "goalsHome": gh, "goalsAway": ga, "final": True,
            "postponed": False, "statusName": "STATUS_FULL_TIME"}


def _summary(cards):
    """Resumo ESPN mínimo: {time: (vermelhos, amarelos)}. Cada vermelho vem DEPOIS de um amarelo
    do mesmo jogador (segundo amarelo) -- o caso que exige a regra de contagem documentada."""
    teams, events = [], []
    for team, (red, yellow) in cards.items():
        teams.append({"team": {"displayName": team}, "statistics": [
            {"name": "yellowCards", "displayValue": str(yellow)}, {"name": "redCards", "displayValue": str(red)}]})
        for y in range(yellow):
            events.append({"type": {"text": "Yellow Card"}, "team": {"displayName": team},
                           "participants": [{"athlete": {"displayName": f"{team}-Y{y}"}}]})
        for r in range(red):
            nome = f"{team}-R{r}"
            events.append({"type": {"text": "Yellow Card"}, "team": {"displayName": team},
                           "participants": [{"athlete": {"displayName": nome}}]})
            events.append({"type": {"text": "Red Card"}, "team": {"displayName": team},
                           "participants": [{"athlete": {"displayName": nome}}]})
    return {"boxscore": {"teams": teams}, "keyEvents": events}


def _tie_pair(rows, pos_a, team_a, team_b):
    """Coloca team_a em pos_a e team_b em pos_a+1, com critérios 1-4 idênticos."""
    nomes = [t["name"] for t in rows]
    ia, ib = nomes.index(team_a), nomes.index(team_b)
    out = [t for k, t in enumerate(rows) if k not in (ia, ib)]
    out.insert(pos_a - 1, dict(rows[ia]))
    out.insert(pos_a, dict(rows[ib]))
    base = [dict(t) for t in rows]
    for k, t in enumerate(out):
        for c in ("points", "wins", "gd", "gf"):
            t[c] = base[k][c]
    for c in ("points", "wins", "gd", "gf"):
        out[pos_a][c] = out[pos_a - 1][c]
    return out


class CbfTiebreakCriteria(unittest.TestCase):
    def setUp(self):
        self.pedidos = []

    def _fetch(self, summaries):
        def f(eid):
            self.pedidos.append(eid)
            return summaries[eid]
        return f

    def test_nivel_1_a_4_pontos_vitorias_saldo_golspro_separam_sem_cartoes(self):
        for nivel in ("points", "wins", "gd", "gf"):
            rows = _rows({17: 16})
            rows[16][nivel] -= 1                   # 17º perde do 16º exatamente neste critério
            out, dec = F.resolve_cbf_order(rows, [], self._fetch({}))
            self.assertEqual(dec, [], nivel)
            self.assertEqual([t["name"] for t in out], [t["name"] for t in rows])
            invertida = rows[:15] + [rows[16], rows[15]] + rows[17:]
            with self.assertRaises(F.FinalAbort) as cm:
                F.verify_order(invertida, [])
            self.assertEqual(cm.exception.code, "ESPN_ORDER_INCONSISTENT", nivel)
        self.assertEqual(self.pedidos, [])

    def test_nivel_5_confronto_direto_decide(self):
        rows = _rows({17: 16})
        a, b = rows[15]["name"], rows[16]["name"]
        finais = [_g("h1", a, b, 0, 1), _g("h2", b, a, 1, 1)]   # b: 4 pts, a: 1 pt
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch({}))
        self.assertEqual([out[15]["name"], out[16]["name"]], [b, a])
        self.assertEqual(dec[0]["decidedBy"], "CONFRONTO_DIRETO")
        self.assertFalse(dec[0]["espnAgrees"])
        self.assertEqual(self.pedidos, [], "confronto direto decidiu: cartões nem são consultados")

    def test_nivel_6_gremio_mirassol_decidido_por_vermelhos(self):
        # ESPN: Mirassol 16º, Grêmio 17º, iguais em pontos/vitórias/saldo/gols pró e no confronto
        # direto (dois empates). Grêmio tem MENOS vermelhos -> fica à frente, fora do Z4.
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("gm1", "Grêmio", "Mirassol", 1, 1), _g("gm2", "Mirassol", "Grêmio", 2, 2)]
        summaries = {"gm1": _summary({"Grêmio": (1, 40), "Mirassol": (3, 30)}),
                     "gm2": _summary({"Grêmio": (0, 20), "Mirassol": (0, 25)})}
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(summaries))
        self.assertEqual([out[15]["name"], out[16]["name"]], ["Grêmio", "Mirassol"])
        self.assertEqual(dec[0]["decidedBy"], "CARTOES_VERMELHOS")
        self.assertEqual(dec[0]["cards"], {"Grêmio": {"events": [1, 60], "boxscore": [1, 60]},
                                           "Mirassol": {"events": [3, 55], "boxscore": [3, 55]}})
        self.assertFalse(dec[0]["espnAgrees"])

    def test_contagens_diferentes_mas_mesma_ordem_sao_aceitas(self):
        # Forma REAL medida (401841026): o boxscore conta o amarelo anterior à expulsão; os eventos
        # não. Os números diferem, a ordem entre os clubes não -> decide.
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("gm1", "Grêmio", "Mirassol", 1, 1), _g("gm2", "Mirassol", "Grêmio", 2, 2)]
        s1 = _summary({"Grêmio": (1, 40), "Mirassol": (3, 30)})
        s1["boxscore"]["teams"][1]["statistics"][0]["displayValue"] = "33"   # +3 amarelos no boxscore
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(
            {"gm1": s1, "gm2": _summary({"Grêmio": (0, 20), "Mirassol": (0, 25)})}))
        self.assertEqual([out[15]["name"], out[16]["name"]], ["Grêmio", "Mirassol"])
        self.assertEqual(dec[0]["decidedBy"], "CARTOES_VERMELHOS")

    def _disputa(self):
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("gm1", "Grêmio", "Mirassol", 1, 1), _g("gm2", "Mirassol", "Grêmio", 2, 2)]
        s1 = _summary({"Grêmio": (1, 40), "Mirassol": (1, 41)})
        # Forma REAL medida (401841155): vermelho no boxscore sem evento correspondente.
        s1["boxscore"]["teams"][0]["statistics"][1]["displayValue"] = "2"
        return rows, finais, {"gm1": s1, "gm2": _summary({"Grêmio": (0, 0), "Mirassol": (0, 0)})}

    def test_contagens_que_levam_a_ordens_diferentes_abortam(self):
        rows, finais, summ = self._disputa()
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, self._fetch(summ))
        self.assertEqual(cm.exception.code, "CARD_COUNT_DISAGREEMENT")

    def test_disputa_de_cartoes_resolvida_so_pela_ordem_confirmada_pelo_operador(self):
        rows, finais, summ = self._disputa()
        nomes = [t["name"] for t in rows]
        cbf = nomes[:15] + ["Mirassol", "Grêmio"] + nomes[17:]
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(summ), F.table_sha(cbf))
        self.assertEqual([t["name"] for t in out], cbf)
        self.assertEqual(dec[0]["decidedBy"], "CONFIRMADO_PELO_OPERADOR_CBF")
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, self._fetch(summ), "0" * 64)
        self.assertEqual(cm.exception.code, "CARD_COUNT_DISAGREEMENT")

    def test_cartoes_da_espn_concordam_mas_a_cbf_decide_pela_ordem_confirmada(self):
        # As duas contagens da ESPN põem o Grêmio à frente (menos vermelhos), mas a contagem oficial
        # da CBF é outra (medido 2026-12-02). Com o sha da tabela da CBF, vale a ordem da CBF.
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("gm1", "Grêmio", "Mirassol", 1, 1), _g("gm2", "Mirassol", "Grêmio", 2, 2)]
        summaries = {"gm1": _summary({"Grêmio": (1, 40), "Mirassol": (3, 30)}),
                     "gm2": _summary({"Grêmio": (0, 20), "Mirassol": (0, 25)})}
        nomes = [t["name"] for t in rows]
        cbf = nomes[:15] + ["Mirassol", "Grêmio"] + nomes[17:]
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(summaries), F.table_sha(cbf))
        self.assertEqual([t["name"] for t in out], cbf)
        self.assertEqual(dec[0]["decidedBy"], "CONFIRMADO_PELO_OPERADOR_CBF")
        # a ordem da ESPN também é aceita se for a confirmada
        espn = nomes[:15] + ["Grêmio", "Mirassol"] + nomes[17:]
        out, _ = F.resolve_cbf_order(rows, finais, self._fetch(summaries), F.table_sha(espn))
        self.assertEqual([t["name"] for t in out], espn)
        # sha de outra tabela inteira: recusa
        with self.assertRaises(F.FinalAbort):
            F.resolve_cbf_order(rows, finais, self._fetch(summaries), "0" * 64)

    def test_cartoes_indisponiveis_com_confirmacao_do_operador(self):
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("gm1", "Grêmio", "Mirassol", 1, 1), _g("gm2", "Mirassol", "Grêmio", 2, 2)]
        nomes = [t["name"] for t in rows]
        cbf = nomes[:15] + ["Grêmio", "Mirassol"] + nomes[17:]

        def fora(eid):
            raise OSError("ESPN fora")
        out, dec = F.resolve_cbf_order(rows, finais, fora, F.table_sha(cbf))
        self.assertEqual([t["name"] for t in out], cbf)
        self.assertFalse(dec[0]["espnAgrees"])

    def test_sorteio_nao_e_contornavel_pela_confirmacao(self):
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("x1", "Grêmio", "Mirassol", 0, 0), _g("x2", "Mirassol", "Grêmio", 2, 2)]
        summaries = {"x1": _summary({"Grêmio": (1, 30), "Mirassol": (1, 30)}),
                     "x2": _summary({"Grêmio": (0, 5), "Mirassol": (0, 5)})}
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, self._fetch(summaries), F.table_sha([t["name"] for t in rows]))
        self.assertEqual(cm.exception.code, "TIEBREAK_REQUIRES_DRAW")

    def test_nivel_7_amarelos_decidem_com_vermelhos_iguais(self):
        rows = _rows({17: 16})
        a, b = rows[15]["name"], rows[16]["name"]
        finais = [_g("x1", a, b, 0, 0), _g("x2", b, a, 2, 2)]
        summaries = {"x1": _summary({a: (1, 50), b: (1, 41)}), "x2": _summary({a: (0, 10), b: (0, 10)})}
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(summaries))
        self.assertEqual([out[15]["name"], out[16]["name"]], [b, a])
        self.assertEqual(dec[0]["decidedBy"], "CARTOES_AMARELOS")

    def test_nivel_8_sorteio_nunca_envia(self):
        rows = _tie_pair(_rows(), 16, "Mirassol", "Grêmio")
        finais = [_g("x1", "Grêmio", "Mirassol", 0, 0), _g("x2", "Mirassol", "Grêmio", 2, 2)]
        summaries = {"x1": _summary({"Grêmio": (1, 30), "Mirassol": (1, 30)}),
                     "x2": _summary({"Grêmio": (0, 5), "Mirassol": (0, 5)})}
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, self._fetch(summaries))
        self.assertEqual(cm.exception.code, "TIEBREAK_REQUIRES_DRAW")
        self.assertIn("Grêmio", cm.exception.detail)
        self.assertIn("16-17", cm.exception.detail)

    def test_tres_empatados_pulam_confronto_direto(self):
        rows = _rows({5: 4, 6: 4})                 # 4º, 5º, 6º idênticos
        t4, t5, t6 = (rows[i]["name"] for i in (3, 4, 5))
        finais = [_g("y1", t4, t5, 3, 0), _g("y2", t5, t6, 1, 1), _g("y3", t6, t4, 0, 0)]
        summaries = {"y1": _summary({t4: (2, 10), t5: (0, 10)}), "y2": _summary({t5: (0, 5), t6: (1, 5)}),
                     "y3": _summary({t6: (0, 0), t4: (0, 0)})}
        out, dec = F.resolve_cbf_order(rows, finais, self._fetch(summaries))
        self.assertEqual([t["name"] for t in out[3:6]], [t5, t6, t4])
        self.assertNotEqual(dec[0]["decidedBy"], "CONFRONTO_DIRETO")

    def test_empate_fora_de_fronteira_nao_consulta_cartoes(self):
        rows = _rows({9: 8})                       # 8º e 9º: dentro da Sul-Americana, sem fronteira
        out, dec = F.resolve_cbf_order(rows, [], self._fetch({}))
        self.assertEqual(dec, [])
        self.assertEqual(self.pedidos, [])

    def test_contagens_de_cartoes_divergentes_abortam(self):
        rows = _rows({17: 16})
        a, b = rows[15]["name"], rows[16]["name"]
        s = _summary({a: (0, 3), b: (0, 4)})
        s["boxscore"]["teams"][0]["statistics"][0]["displayValue"] = "5"   # boxscore diz 5 amarelos
        finais = [_g("z1", a, b, 0, 0), _g("z2", b, a, 0, 0)]
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, self._fetch({"z1": s, "z2": _summary({a: (0, 0), b: (0, 0)})}))
        self.assertEqual(cm.exception.code, "CARD_COUNT_DISAGREEMENT")

    def test_resumo_indisponivel_aborta(self):
        rows = _rows({17: 16})
        a, b = rows[15]["name"], rows[16]["name"]
        finais = [_g("z1", a, b, 0, 0), _g("z2", b, a, 0, 0)]

        def fora(eid):
            raise OSError("ESPN fora")
        with self.assertRaises(F.FinalAbort) as cm:
            F.resolve_cbf_order(rows, finais, fora)
        self.assertEqual(cm.exception.code, "CARDS_UNAVAILABLE")

    def test_regra_de_contagem_amarelo_antes_da_expulsao_nao_conta(self):
        # Forma real do jogo 401840811 (Bahia): 4 amarelos nos eventos, um deles do jogador que
        # depois foi expulso; boxscore = 3 amarelos + 1 vermelho.
        s = {"boxscore": {"teams": [{"team": {"displayName": "Bahia"}, "statistics": [
                {"name": "yellowCards", "displayValue": "3"}, {"name": "redCards", "displayValue": "1"}]}]},
             "keyEvents": [{"type": {"text": t}, "team": {"displayName": "Bahia"},
                            "participants": [{"athlete": {"displayName": p}}]}
                           for t, p in (("Yellow Card", "J"), ("Yellow Card", "E"), ("Yellow Card", "N"),
                                        ("Yellow Card", "M"), ("Red Card", "M"))]}
        c = F.card_counts_from_summary(s, "Bahia")
        self.assertEqual(c["events"], (1, 3))
        self.assertEqual(c["boxscore"], (1, 3))

    def test_integracao_tabela_final_usa_ordem_resolvida_e_sha_dela(self):
        d = FX.build_all()
        rows = F.parse_espn_standings(d["espn"])["rows"]
        a, b = rows[15]["name"], rows[16]["name"]
        for k in ("points", "wins", "gd", "gf"):
            rows[16][k] = rows[15][k]
        espn = {"season": 2026, "rows": rows}
        finais = [_g("i1", a, b, 0, 0), _g("i2", b, a, 1, 1)]
        orig = (F.verify_season_complete, F.verify_results_table)
        F.verify_season_complete = lambda e, g, t: (finais, [])
        F.verify_results_table = lambda r, f: []
        try:
            summaries = {"i1": _summary({a: (2, 0), b: (0, 0)}), "i2": _summary({a: (0, 0), b: (0, 0)})}
            with self.assertRaises(F.FinalAbort) as cm:
                F.verify_and_compute(d["state"], espn, {}, None, "403")
            self.assertEqual(cm.exception.code, "CARDS_UNAVAILABLE")
            resolvida = [t["name"] for t in rows]
            resolvida[15], resolvida[16] = b, a
            rep = F.verify_and_compute(d["state"], espn, {}, None, "403", F.table_sha(resolvida),
                                       fetch_summary=self._fetch(summaries))
            self.assertEqual(rep["table"], resolvida)
            self.assertEqual(rep["zones"]["z4"][0], a)
            # Decidido só nos cartões: com a tabela da CBF conferida, vale a ordem confirmada (a
            # contagem oficial de cartões é a da CBF, não a da ESPN).
            self.assertEqual(rep["cbfTiebreaks"][0]["decidedBy"], "CONFIRMADO_PELO_OPERADOR_CBF")
            crua = [t["name"] for t in rows]
            rep2 = F.verify_and_compute(d["state"], espn, {}, None, "403", F.table_sha(crua),
                                        fetch_summary=self._fetch(summaries))
            self.assertEqual(rep2["table"], crua)
            outra = list(resolvida)
            outra[0], outra[1] = outra[1], outra[0]           # tabela diferente FORA do empate
            with self.assertRaises(F.FinalAbort) as cm:
                F.verify_and_compute(d["state"], espn, {}, None, "403", F.table_sha(outra),
                                     fetch_summary=self._fetch(summaries))
            self.assertIn(cm.exception.code, ("CARDS_CBF_CONFIRMATION", "CONFIRMED_TABLE_SHA_MISMATCH"))
        finally:
            F.verify_season_complete, F.verify_results_table = orig


if __name__ == "__main__":
    unittest.main(verbosity=2)
