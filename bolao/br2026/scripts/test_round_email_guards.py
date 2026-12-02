"""
test_round_email_guards.py — guardas do e-mail de rodada do BR2026 acrescentadas em 2026-12-02.

STANDINGS_STALE_ZERO_WRITES          (A2) classificacao sem a rodada nao envia nem grava nada
SETTLEMENT_USES_REALISTIC_MATCH_END  (A3) a janela de assentamento conta do FIM estimado do jogo
DRY_RUN_ZERO_DB_WRITES               (A4) --dry-run nao grava ledger, job nem auditoria
HTML_ESCAPES_DYNAMIC_VALUES          (A9) nome de participante/time nunca vira marcacao
FINAL_ROUND_FOOTER_IS_NOT_PROVISIONAL     ultima rodada nao diz "pontuacao provisoria"

Hermetico: sem rede, sem banco, sem provedor. O ledger e o dublê fiel das RPCs
(round_notif_rpc_fake.py), e o que se mede e o que o "banco" recebeu.

Executar: BOLAO_TEST_RUN=1 python3 bolao/br2026/scripts/test_round_email_guards.py
"""

import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

os.environ["BOLAO_TEST_RUN"] = "1"
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import send_round_email as S
import round_state as RS
from round_notification_ledger import RoundLedger
from round_notif_rpc_fake import FakeRoundNotifStore, make_round_rpc_caller
import test_recipient_completeness as TRC

TEAMS = [f"Time {i:02d}" for i in range(1, 21)]
WRITE_RPCS = ("upsert_bolao_notif_round_job", "claim_bolao_notif_round_job")


def _snapshot_match(mid, home, away, status="STATUS_FULL_TIME", completed=True):
    return {"id": mid, "date": "2026-11-01T22:00Z", "state": "post" if completed else "pre",
            "statusName": status, "completed": completed, "homeTeam": home, "awayTeam": away,
            "homeScore": 1, "awayScore": 0}


def _season_snapshot(rounds_played):
    """Calendario sintetico: em cada 'rodada' i, o time k joga contra o time 19-k."""
    matches = []
    for r in range(rounds_played):
        for k in range(10):
            matches.append(_snapshot_match(f"m{r}-{k}", TEAMS[k], TEAMS[19 - k]))
    return {"matches": matches}


def _standings(played):
    return [{"name": t, "rank": i + 1, "gd": 0, "gf": 0, "played": played} for i, t in enumerate(TEAMS)]


class _SnapshotFile:
    def __init__(self, data):
        self.data = data

    def __enter__(self):
        self.tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
        json.dump(self.data, self.tmp)
        self.tmp.close()
        self.orig = S.SEASON_SNAPSHOT_PATH
        S.SEASON_SNAPSHOT_PATH = self.tmp.name
        return self

    def __exit__(self, *a):
        S.SEASON_SNAPSHOT_PATH = self.orig
        os.unlink(self.tmp.name)


class StandingsCompleteness(unittest.TestCase):
    def test_classificacao_consistente_passa(self):
        season = S.merge_season_games(
            {g["id"]: S._norm_game(g) for g in _season_snapshot(5)["matches"]}, {})
        self.assertEqual(S.standings_completeness_problems(_standings(5), season), [])

    def test_classificacao_defasada_um_time_reprova(self):
        season = {g["id"]: S._norm_game(g) for g in _season_snapshot(5)["matches"]}
        tabela = _standings(5)
        tabela[3]["played"] = 4
        problemas = S.standings_completeness_problems(tabela, season)
        self.assertEqual(len(problemas), 1)
        self.assertIn("Time 04", problemas[0])

    def test_classificacao_sem_gamesPlayed_reprova(self):
        season = {g["id"]: S._norm_game(g) for g in _season_snapshot(1)["matches"]}
        tabela = _standings(1)
        del tabela[0]["played"]
        self.assertTrue(S.standings_completeness_problems(tabela, season))

    def test_jogo_adiado_nao_conta_e_rejogo_conta(self):
        snap = _season_snapshot(2)
        snap["matches"][0]["statusName"] = "STATUS_POSTPONED"
        snap["matches"][0]["completed"] = False
        season = {g["id"]: S._norm_game(g) for g in snap["matches"]}
        tabela = _standings(2)
        # Time 01 e Time 20 tem 1 jogo final (o outro foi adiado)
        tabela[0]["played"] = 1
        tabela[19]["played"] = 1
        self.assertEqual(S.standings_completeness_problems(tabela, season), [])
        # rejogo chega pela leitura AO VIVO (formato scoreboard) -> ambos voltam a 2
        live = {"r1": {"id": "r1", "home": "Time 01", "away": "Time 20", "completed": True,
                       "statusName": "STATUS_FULL_TIME", "statusState": "post",
                       "goalsHome": "1", "goalsAway": "1"}}
        season2 = S.merge_season_games(season, live)
        self.assertTrue(S.standings_completeness_problems(tabela, season2))
        self.assertEqual(S.standings_completeness_problems(_standings(2), season2), [])

    def test_leitura_ao_vivo_vence_o_snapshot(self):
        snap = _season_snapshot(1)
        snap["matches"][0]["completed"] = False
        snap["matches"][0]["statusName"] = "STATUS_SCHEDULED"
        season = {g["id"]: S._norm_game(g) for g in snap["matches"]}
        live = {"m0-0": {"id": "m0-0", "home": "Time 01", "away": "Time 20", "completed": True,
                         "statusName": "STATUS_FULL_TIME", "statusState": "post"}}
        merged = S.merge_season_games(season, live)
        self.assertEqual(S.standings_completeness_problems(_standings(1), merged), [])

    def test_temporada_final_exige_20_times_com_38(self):
        self.assertTrue(S.season_is_final(_standings(38)))
        t = _standings(38)
        t[5]["played"] = 37
        self.assertFalse(S.season_is_final(t))


class StandingsStaleBlocksRoundWithZeroWrites(unittest.TestCase):
    """O caminho de producao (`_process_round`) com o portao REAL e o ledger fiel."""

    def setUp(self):
        self.store = FakeRoundNotifStore()
        self.orig = {k: getattr(S, k) for k in ("fetch_standings", "_ROUND_RPC_CALLER", "_TRANSPORT")}
        S._ROUND_RPC_CALLER = make_round_rpc_caller(self.store)
        self.calls = []
        S._TRANSPORT = lambda url, body, headers: (self.calls.append(body), 200)[1]

    def tearDown(self):
        for k, v in self.orig.items():
            setattr(S, k, v)

    def _run(self, tabela, snapshot):
        rd = {"roundNumber": 30, "canonicalFixtureIds": [f"m4-{k}" for k in range(10)],
              "expectedFixtureCount": 10,
              "dateRangeUtc": ["2026-11-01T22:00:00+00:00", "2026-11-01T22:00:00+00:00"]}
        cand = {"roundNumber": 30, "facts": {"expectedCount": 10, "finalCount": 10, "nonTerminalCount": 0}}
        obs = {}
        for k in range(10):
            g = {"id": f"m4-{k}", "home": TEAMS[k], "away": TEAMS[19 - k], "completed": True,
                 "goalsHome": "1", "goalsAway": "0", "statusName": "STATUS_FULL_TIME",
                 "statusState": "post", "date": datetime(2026, 11, 1, 22, tzinfo=timezone.utc)}
            obs[g["id"]] = {"_game": g}
        entries = [TRC._entry("e1", "a@example.invalid")]
        S.fetch_standings = lambda: tabela
        ledger = RoundLedger(S.AtomicRoundLedgerRepo(),
                             now=lambda: int(datetime.now(timezone.utc).timestamp() * 1000))
        with _SnapshotFile(snapshot):
            return S._process_round(cand, {"rounds": [rd]}, obs,
                                    {"entries": entries, "deletedIds": []}, ledger, False)

    def test_tabela_da_rodada_anterior_bloqueia_sem_gravar_nada(self):
        out = self._run(_standings(4), _season_snapshot(5))
        self.assertEqual(out["blocked"], "STANDINGS_STALE")
        self.assertFalse(out["wouldSend"])
        self.assertEqual(self.calls, [], "nenhuma chamada ao provedor")
        escritas = [n for n, _ in self.store.rpc_calls if n in WRITE_RPCS]
        self.assertEqual(escritas, [], "STANDINGS_STALE nao pode gravar no ledger")
        self.assertEqual(self.store.rows, {})

    def test_tabela_atualizada_segue_o_caminho_normal(self):
        # BOLAO_TEST_RUN: send_email() com _TRANSPORT injetado chama o dublê, nunca a rede.
        out = self._run(_standings(5), _season_snapshot(5))
        self.assertNotEqual(out.get("blocked"), "STANDINGS_STALE")
        self.assertEqual(len(self.calls), 1)

    def test_run_auto_nao_grava_auditoria_quando_so_houve_STANDINGS_STALE(self):
        fonte = open(os.path.join(HERE, "send_round_email.py"), encoding="utf-8").read()
        self.assertIn('so_defasada = all(r.get("blocked") == "STANDINGS_STALE"', fonte)
        self.assertIn("if not dry_run and not so_defasada:", fonte)


class SettlementUsesRealisticEnd(unittest.TestCase):
    def _round_state(self, kickoff_ago, now):
        kickoff = now - kickoff_ago
        rd = {"roundNumber": 30, "canonicalFixtureIds": ["g1"], "expectedFixtureCount": 1}
        raw = {"g1": {"id": "g1", "date": kickoff, "home": "A", "away": "B", "completed": True,
                      "goalsHome": "1", "goalsAway": "0", "statusName": "STATUS_FULL_TIME",
                      "statusState": "post"}}
        orig = S.datetime

        class _Frozen(datetime):
            @classmethod
            def now(cls, tz=None):
                return now
        S.datetime = _Frozen
        try:
            obs = S._observations_for_round(rd, raw)
        finally:
            S.datetime = orig
        return obs, RS.derive_round_notification_state(rd, obs, None, now=now)["state"]

    def test_terminalAt_e_inicio_mais_duracao_estimada(self):
        now = datetime(2026, 12, 3, 2, 30, tzinfo=timezone.utc)
        obs, _ = self._round_state(timedelta(hours=2), now)
        esperado = (now - timedelta(hours=2)) + S.ESTIMATED_MATCH_SPAN
        self.assertEqual(obs["g1"]["terminalAt"], esperado.isoformat())
        self.assertGreaterEqual(S.ESTIMATED_MATCH_SPAN, timedelta(hours=2, minutes=15))

    def test_jogo_recem_encerrado_ainda_nao_assentou(self):
        # antes: terminalAt = inicio -> 1h50 depois do inicio ja "assentado" ha 1h45
        now = datetime(2026, 12, 3, 2, 30, tzinfo=timezone.utc)
        _, st = self._round_state(timedelta(hours=1, minutes=50), now)
        self.assertEqual(st, RS.ROUND_COMPLETE_UNSETTLED)
        _, st = self._round_state(timedelta(hours=2, minutes=17), now)
        self.assertEqual(st, RS.ROUND_COMPLETE_UNSETTLED)

    def test_depois_do_fim_estimado_mais_assentamento_fica_pronta(self):
        now = datetime(2026, 12, 3, 2, 30, tzinfo=timezone.utc)
        _, st = self._round_state(S.ESTIMATED_MATCH_SPAN + RS.SETTLEMENT_WINDOW + timedelta(minutes=1), now)
        self.assertEqual(st, RS.ROUND_READY_TO_NOTIFY)


class DryRunZeroWrites(unittest.TestCase):
    def setUp(self):
        self._orig = {k: getattr(S, k) for k in
                      ["sb_fetch", "sb_append_audit", "fetch_scoreboard_window", "fetch_standings",
                       "_TRANSPORT", "_ROUND_RPC_CALLER", "notification_states_from_atomic",
                       "EARLIEST_DURABLE_LEDGER_ROUND", "datetime", "check_standings_complete"]}
        self._sleep = S.time.sleep

    def tearDown(self):
        for k, v in self._orig.items():
            setattr(S, k, v)
        S.time.sleep = self._sleep

    def test_dry_run_nao_cria_job_nem_audita_nem_reivindica(self):
        h = TRC.Harness([TRC._entry("e1", "a@example.invalid"), TRC._entry("e2", "b@example.invalid")])
        h.install()
        auditorias = []
        S.sb_append_audit = lambda *a, **k: auditorias.append(a)
        out = S.run_auto(dry_run=True)
        self.assertIn(TRC.RODADA_TESTE, out["candidates"])
        escritas = [n for n, _ in h.round_notif_store.rpc_calls if n in WRITE_RPCS]
        self.assertEqual(escritas, [], f"dry-run gravou no ledger: {escritas}")
        self.assertEqual(h.round_notif_store.rows, {})
        self.assertEqual(auditorias, [])
        self.assertEqual(h.provider_calls, [])

    def test_dry_run_nao_recupera_lease_vencido_no_banco(self):
        h = TRC.Harness([TRC._entry("e1", "a@example.invalid")])
        h.install()
        S.sb_append_audit = lambda *a, **k: None
        vencido = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat().replace("+00:00", "Z")
        h.round_notif_store.save_row({
            "p_idempotency_key": "br2026:round-results:21:v1", "p_pool_id": "br2026",
            "p_round_number": 21, "p_state": "SENDING", "p_content_hash": "x",
            "p_recipient_set_hash": "y", "p_fixture_set_hash": "z",
            "p_recipients": [{"entryRef": "e1", "state": "SENDING"}], "p_lease_until": vencido})
        antes = json.dumps(h.round_notif_store.rows, sort_keys=True)
        h.round_notif_store.rpc_calls.clear()
        S.run_auto(dry_run=True)
        self.assertEqual(json.dumps(h.round_notif_store.rows, sort_keys=True), antes)
        self.assertEqual([n for n, _ in h.round_notif_store.rpc_calls if n in WRITE_RPCS], [])

    def test_overlay_recusa_claim(self):
        repo = S.DryRunOverlayRepo(S.AtomicRoundLedgerRepo())
        with self.assertRaises(RuntimeError):
            repo.claim_atomic("k", "o", 1, 0)

    def test_list_by_prefix_nao_mistura_job_final_com_rodadas(self):
        store = FakeRoundNotifStore()
        orig = S._ROUND_RPC_CALLER
        S._ROUND_RPC_CALLER = make_round_rpc_caller(store)
        try:
            for key, n in (("br2026:round-results:5:v1", 5), ("br2026:final-results:v1", 0)):
                store.save_row({"p_idempotency_key": key, "p_pool_id": "br2026", "p_round_number": n,
                                "p_state": "SENT", "p_content_hash": "a", "p_recipient_set_hash": "b",
                                "p_fixture_set_hash": "c"})
            keys = [r["idempotencyKey"] for r in S.AtomicRoundLedgerRepo().list_by_prefix("br2026:round-results:")]
            self.assertEqual(keys, ["br2026:round-results:5:v1"])
        finally:
            S._ROUND_RPC_CALLER = orig

    def test_workflow_nao_documenta_desarme_enganoso(self):
        wf = open(os.path.join(HERE, "..", "..", "..", ".github", "workflows", "br2026_round_emails.yml"),
                  encoding="utf-8").read()
        self.assertNotIn("DESARMAR = trocar --auto por --dry-run e remover", wf)


class HtmlEscapingAndFinalFooter(unittest.TestCase):
    def test_nomes_sao_escapados(self):
        jogos = [{"home": "<b>Casa</b>", "away": "A&B", "goalsHome": "1", "goalsAway": "<i>",
                  "date": datetime(2026, 11, 1, tzinfo=timezone.utc)}]
        res = S.build_round_results_html(jogos)
        self.assertNotIn("<b>Casa", res)
        self.assertIn("&lt;b&gt;Casa&lt;/b&gt;", res)
        self.assertIn("A&amp;B", res)
        tab = S.build_standings_html(["<script>x</script>"], [], [])
        self.assertNotIn("<script>", tab)
        html = S.build_participant_email_html("01/12", res, tab,
                                              {"entryName": '"><img src=x onerror=alert(1)>'},
                                              {"total": 10, "rank": 1, "movement": None})
        self.assertNotIn("<img", html)
        self.assertIn("&quot;&gt;&lt;img", html)

    def test_rodape_provisorio_e_final(self):
        args = ("01/12", "", "", {"entryName": "X"}, {"total": 1, "rank": 1, "movement": None})
        prov = S.build_participant_email_html(*args)
        self.assertIn("Pontuação provisória", prov)
        fim = S.build_participant_email_html(*args, season_final=True)
        self.assertNotIn("provisória", fim)
        self.assertIn("classificação final", fim)
        self.assertIn("vencedores", fim)


if __name__ == "__main__":
    unittest.main(verbosity=2)
