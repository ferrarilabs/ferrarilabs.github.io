"""
test_espn_provider.py — unit tests for the shared ESPN provider (checkpoints C/C2/D).

Run: python3 bolao/shared/scripts/test_espn_provider.py

All tests use synthetic fixtures (Time Alfa / Time Beta) and injected fake fetchers — NO real
network calls, no real ESPN data, matching this task's hard constraint of fully deterministic,
synthetic test data.
"""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import espn_provider as ep  # noqa: E402


def fake_opener_ok(payload_json: str):
    def _opener(url, timeout_s):
        return payload_json.encode("utf-8")
    return _opener


def fake_opener_fails(n_times: int, then_json: str = None):
    calls = {"n": 0}
    def _opener(url, timeout_s):
        calls["n"] += 1
        if calls["n"] <= n_times:
            raise ep.FetchError("simulated timeout")
        return (then_json or "{}").encode("utf-8")
    return _opener


def fake_opener_always_timeout():
    def _opener(url, timeout_s):
        raise TimeoutError("simulated timeout: no response within deadline")
    return _opener


SCOREBOARD_FIXTURE = """
{
  "events": [
    {
      "id": "1",
      "date": "2026-08-12T23:30Z",
      "season": {"year": 2026, "type": 1, "slug": "temporada-ficticia"},
      "competitions": [{
        "status": {"type": {"state": "post"}},
        "venue": {"fullName": "Estadio Exemplo"},
        "competitors": [
          {"homeAway": "home", "score": "2", "team": {"displayName": "Time Alfa"}},
          {"homeAway": "away", "score": "1", "team": {"displayName": "Time Beta"}}
        ]
      }]
    }
  ]
}
"""

STANDINGS_FIXTURE = """
{
  "children": [{
    "standings": {
      "entries": [
        {"team": {"displayName": "Time Alfa", "abbreviation": "ALF"},
         "stats": [{"name": "points", "value": 30}, {"name": "gamesPlayed", "value": 15}]},
        {"team": {"displayName": "Time Beta", "abbreviation": "BET"},
         "stats": [{"name": "points", "value": 28}, {"name": "gamesPlayed", "value": 15}]}
      ]
    }
  }]
}
"""

MALFORMED_FIXTURE = '{"unexpected": "shape"}'


class FetchJsonTests(unittest.TestCase):
    def test_success_first_try(self):
        r = ep.fetch_json("https://fake/scoreboard", opener=fake_opener_ok(SCOREBOARD_FIXTURE))
        self.assertTrue(r.ok)
        self.assertEqual(r.attempts, 1)
        self.assertIsNotNone(r.fetchedAt)

    def test_retries_then_succeeds(self):
        r = ep.fetch_json(
            "https://fake/scoreboard", retries=3, backoff_s=0,
            opener=fake_opener_fails(2, SCOREBOARD_FIXTURE),
        )
        self.assertTrue(r.ok)
        self.assertEqual(r.attempts, 3)

    def test_exhausts_retries_and_fails(self):
        r = ep.fetch_json(
            "https://fake/scoreboard", retries=2, backoff_s=0,
            opener=fake_opener_fails(99),
        )
        self.assertFalse(r.ok)
        self.assertIsNotNone(r.error)

    def test_timeout_is_treated_as_a_retryable_failure(self):
        r = ep.fetch_json(
            "https://fake/scoreboard", retries=3, backoff_s=0,
            opener=fake_opener_always_timeout(),
        )
        self.assertFalse(r.ok)
        self.assertIn("timeout", r.error.lower())
        self.assertEqual(r.attempts, 3)  # proves it actually retried 3 times, not gave up early


class ValidationTests(unittest.TestCase):
    def test_scoreboard_shape_valid(self):
        import json
        self.assertEqual(ep.validate_scoreboard_shape(json.loads(SCOREBOARD_FIXTURE)), [])

    def test_scoreboard_shape_rejects_malformed(self):
        import json
        problems = ep.validate_scoreboard_shape(json.loads(MALFORMED_FIXTURE))
        self.assertTrue(len(problems) > 0)

    def test_standings_shape_valid(self):
        import json
        self.assertEqual(ep.validate_standings_shape(json.loads(STANDINGS_FIXTURE)), [])

    def test_standings_shape_rejects_malformed(self):
        import json
        problems = ep.validate_standings_shape(json.loads(MALFORMED_FIXTURE))
        self.assertTrue(len(problems) > 0)


class NormalizationTests(unittest.TestCase):
    def test_normalize_scoreboard(self):
        import json
        out = ep.normalize_scoreboard(json.loads(SCOREBOARD_FIXTURE), aliases={})
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["homeTeam"], "Time Alfa")
        self.assertEqual(out[0]["awayTeam"], "Time Beta")
        self.assertEqual(out[0]["homeScore"], 2)
        self.assertEqual(out[0]["awayScore"], 1)

    def test_normalize_applies_alias(self):
        import json
        aliased = SCOREBOARD_FIXTURE.replace("Time Alfa", "Alfa FC (alias source name)")
        out = ep.normalize_scoreboard(json.loads(aliased), aliases={"Alfa FC (alias source name)": "Time Alfa"})
        self.assertEqual(out[0]["homeTeam"], "Time Alfa")

    def test_normalize_standings(self):
        import json
        out = ep.normalize_standings(json.loads(STANDINGS_FIXTURE), aliases={})
        self.assertEqual(out[0]["name"], "Time Alfa")
        self.assertEqual(out[0]["points"], 30)


class SnapshotTests(unittest.TestCase):
    def test_fresh_success_writes_non_stale_snapshot(self):
        fr = ep.fetch_json("https://fake", opener=fake_opener_ok(SCOREBOARD_FIXTURE))
        snap, outcome = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=None)
        self.assertTrue(outcome.wrote)
        self.assertFalse(snap["stale"])
        self.assertIsNotNone(snap["generatedAt"])
        self.assertIsNotNone(snap["sourceUpdatedAt"])
        self.assertEqual(len(snap["matches"]), 1)
        self.assertIsNotNone(snap["payloadHash"])
        self.assertEqual(snap["competitionId"], "test.comp")
        self.assertEqual(snap["provider"], "espn")

    def test_fetch_failure_with_no_previous_marks_stale_no_data(self):
        fr = ep.FetchResult(ok=False, error="simulated network failure", attempts=3, fetchedAt=ep.now_iso())
        snap, outcome = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=None)
        self.assertFalse(outcome.wrote)
        self.assertTrue(snap["stale"])
        self.assertEqual(snap["matches"], [])

    def test_fetch_failure_with_previous_preserves_last_known_good_and_marks_stale(self):
        previous = {
            "schemaVersion": 1, "competitionId": "test.comp", "provider": "espn",
            "generatedAt": "2026-08-01T00:00:00Z", "sourceUpdatedAt": "2026-08-01T00:00:00Z",
            "stale": False, "staleReason": None, "payloadHash": "abc123",
            "matches": [{"homeTeam": "Time Alfa", "awayTeam": "Time Beta", "homeScore": 2, "awayScore": 1}],
        }
        fr = ep.FetchResult(ok=False, error="simulated network failure", attempts=3, fetchedAt=ep.now_iso())
        snap, outcome = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=previous)
        self.assertFalse(outcome.wrote)
        self.assertTrue(snap["stale"])
        self.assertIsNotNone(snap["staleReason"])
        # Last-known-good MATCHES + payloadHash are preserved unchanged.
        self.assertEqual(snap["matches"], previous["matches"])
        self.assertEqual(snap["payloadHash"], previous["payloadHash"])

    def test_malformed_payload_with_previous_preserves_last_known_good(self):
        previous = {
            "schemaVersion": 1, "competitionId": "test.comp", "provider": "espn",
            "generatedAt": "2026-08-01T00:00:00Z", "sourceUpdatedAt": "2026-08-01T00:00:00Z",
            "stale": False, "staleReason": None, "payloadHash": "abc123",
            "matches": [{"homeTeam": "Time Alfa", "awayTeam": "Time Beta", "homeScore": 2, "awayScore": 1}],
        }
        fr = ep.fetch_json("https://fake", opener=fake_opener_ok(MALFORMED_FIXTURE))
        snap, outcome = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=previous)
        self.assertFalse(outcome.wrote)
        self.assertTrue(snap["stale"])
        self.assertEqual(snap["matches"], previous["matches"])

    def test_payload_hash_stable_and_changes_with_content(self):
        import json
        m1 = ep.normalize_scoreboard(json.loads(SCOREBOARD_FIXTURE), aliases={})
        h1a = ep.payload_hash(m1)
        h1b = ep.payload_hash(m1)
        self.assertEqual(h1a, h1b)  # stable across repeated calls
        changed = SCOREBOARD_FIXTURE.replace('"score": "2"', '"score": "3"')
        m2 = ep.normalize_scoreboard(json.loads(changed), aliases={})
        self.assertNotEqual(h1a, ep.payload_hash(m2))  # changes when content changes


class SchemaCompatibilityTests(unittest.TestCase):
    def test_no_previous_is_compatible(self):
        self.assertTrue(ep.is_schema_compatible(None))

    def test_matching_schema_version_is_compatible(self):
        self.assertTrue(ep.is_schema_compatible({"schemaVersion": ep.SCHEMA_VERSION}))

    def test_future_schema_version_is_incompatible(self):
        self.assertFalse(ep.is_schema_compatible({"schemaVersion": ep.SCHEMA_VERSION + 1}))

    def test_missing_schema_version_key_is_incompatible(self):
        self.assertFalse(ep.is_schema_compatible({"matches": []}))


class AtomicWriteTests(unittest.TestCase):
    def test_write_then_read_roundtrip(self):
        import tempfile, os
        fr = ep.fetch_json("https://fake", opener=fake_opener_ok(SCOREBOARD_FIXTURE))
        snap, _ = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=None)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "espn-normalized.json")
            ep.write_snapshot_atomic(path, snap)
            back = ep.read_snapshot(path)
            self.assertEqual(back, snap)

    def test_read_snapshot_missing_file_returns_none(self):
        self.assertIsNone(ep.read_snapshot("/nonexistent/path/does-not-exist.json"))

    def test_atomic_write_leaves_no_temp_file_behind_on_success(self):
        import tempfile, os
        fr = ep.fetch_json("https://fake", opener=fake_opener_ok(SCOREBOARD_FIXTURE))
        snap, _ = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=None)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "espn-normalized.json")
            ep.write_snapshot_atomic(path, snap)
            leftover = [f for f in os.listdir(d) if f.startswith(".espn-snapshot-")]
            self.assertEqual(leftover, [])

    def test_atomic_write_never_overwrites_valid_file_with_invalid_payload(self):
        """The exact requirement: a write missing required keys must be rejected BEFORE the
        destination file is ever touched — proven here by writing a good snapshot first, then
        attempting (and expecting to fail) an invalid write, then confirming the original good
        file on disk is completely untouched (byte-identical)."""
        import tempfile, os
        fr = ep.fetch_json("https://fake", opener=fake_opener_ok(SCOREBOARD_FIXTURE))
        good_snap, _ = ep.build_snapshot(kind="scoreboard", competition_id="test.comp", provider="espn", fetch_result=fr, aliases={}, previous=None)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "espn-normalized.json")
            ep.write_snapshot_atomic(path, good_snap)
            with open(path, "rb") as f:
                before_bytes = f.read()

            broken_snap = {"matches": []}  # missing every other required key
            with self.assertRaises(ep.ValidationError):
                ep.write_snapshot_atomic(path, broken_snap)

            with open(path, "rb") as f:
                after_bytes = f.read()
            self.assertEqual(before_bytes, after_bytes)

    def test_atomic_write_rejects_snapshot_missing_required_keys_before_any_disk_write(self):
        import tempfile, os
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "espn-normalized.json")
            with self.assertRaises(ep.ValidationError):
                ep.write_snapshot_atomic(path, {"matches": []})
            self.assertFalse(os.path.exists(path))  # destination never created at all


# ─── Issue #465: ESPN dropped `dates=RANGE` support — windowed single-date fetch + merge ───────

class ScoreboardWindowUrlsTests(unittest.TestCase):
    def test_one_url_per_day_single_date_form(self):
        import datetime
        urls = ep.scoreboard_window_urls(
            "https://fake/scoreboard", days_back=1, days_ahead=1,
            today=datetime.date(2026, 10, 18),
        )
        self.assertEqual(urls, [
            "https://fake/scoreboard?dates=20261017",
            "https://fake/scoreboard?dates=20261018",
            "https://fake/scoreboard?dates=20261019",
        ])

    def test_appends_with_ampersand_when_base_url_already_has_a_query_string(self):
        import datetime
        urls = ep.scoreboard_window_urls(
            "https://fake/scoreboard?limit=500", days_back=0, days_ahead=0,
            today=datetime.date(2026, 10, 18),
        )
        self.assertEqual(urls, ["https://fake/scoreboard?limit=500&dates=20261018"])


class OverdueScoreboardUrlsTests(unittest.TestCase):
    NOW = datetime(2026, 11, 5, 18, 0, tzinfo=timezone.utc)

    def urls(self, matches, **kwargs):
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "snapshot.json")
            Path(path).write_text(json.dumps({"schemaVersion": 1, "matches": matches}))
            return ep.overdue_scoreboard_urls("https://fake/scoreboard", path, now=self.NOW, **kwargs)

    def test_frozen_match_is_queried_on_its_day_and_the_day_before(self):
        urls = self.urls([{"state": "in", "date": "2026-10-18T19:00Z"}])
        self.assertEqual(urls, ["https://fake/scoreboard?dates=20261018",
                                "https://fake/scoreboard?dates=20261017"])

    def test_finished_postponed_recent_and_future_matches_are_ignored(self):
        self.assertEqual(self.urls([
            {"state": "post", "date": "2026-10-18T19:00Z"},
            {"state": "pre", "statusName": "STATUS_POSTPONED", "date": "2026-10-18T19:00Z"},
            {"state": "in", "date": "2026-11-05T15:00Z"},
            {"state": "pre", "date": "2026-11-20T15:00Z"},
            {"state": "pre", "date": "sem data"},
        ]), [])

    def test_cap_keeps_the_most_recent_days(self):
        urls = self.urls([{"state": "pre", "date": f"2026-10-{d:02d}T19:00Z"} for d in range(1, 21)],
                         max_days=2)
        self.assertEqual(urls, ["https://fake/scoreboard?dates=20261020",
                                "https://fake/scoreboard?dates=20261019"])

    def test_missing_snapshot_asks_nothing(self):
        self.assertEqual(ep.overdue_scoreboard_urls("https://fake/s", "/nao/existe.json", now=self.NOW), [])


class FetchJsonManyTests(unittest.TestCase):
    def test_merges_events_from_every_url_that_succeeds(self):
        day1 = '{"events": [{"id": "1"}]}'
        day2 = '{"events": [{"id": "2"}]}'
        by_url = {"https://fake/a": day1, "https://fake/b": day2}

        def opener(url, timeout_s):
            return by_url[url].encode("utf-8")

        r = ep.fetch_json_many(["https://fake/a", "https://fake/b"], opener=opener)
        self.assertTrue(r.ok)
        self.assertEqual([e["id"] for e in r.data["events"]], ["1", "2"])

    def test_one_failing_url_does_not_discard_the_others(self):
        day_ok = '{"events": [{"id": "1"}]}'

        def opener(url, timeout_s):
            if url == "https://fake/bad":
                raise ep.FetchError("simulated 400")
            return day_ok.encode("utf-8")

        r = ep.fetch_json_many(["https://fake/bad", "https://fake/good"],
                                retries=1, opener=opener)
        self.assertTrue(r.ok)
        self.assertEqual([e["id"] for e in r.data["events"]], ["1"])

    def test_all_urls_failing_is_a_failed_fetch(self):
        def opener(url, timeout_s):
            raise ep.FetchError("simulated 400")

        r = ep.fetch_json_many(["https://fake/a", "https://fake/b"], retries=1, opener=opener)
        self.assertFalse(r.ok)


class MergeMatchesByIdTests(unittest.TestCase):
    def test_new_entry_overrides_old_entry_with_same_id(self):
        old = [{"id": "1", "state": "pre"}]
        new = [{"id": "1", "state": "post"}]
        merged = ep.merge_matches_by_id(old, new)
        self.assertEqual(merged, [{"id": "1", "state": "post"}])

    def test_old_entry_outside_the_window_passes_through_unchanged(self):
        old = [{"id": "1", "date": "2026-01-01"}, {"id": "2", "date": "2026-10-18"}]
        new = [{"id": "2", "date": "2026-10-18", "state": "post"}]
        merged = ep.merge_matches_by_id(old, new)
        self.assertEqual(len(merged), 2)
        self.assertIn({"id": "1", "date": "2026-01-01"}, merged)

    def test_result_is_sorted_by_date(self):
        old = [{"id": "2", "date": "2026-10-18"}]
        new = [{"id": "1", "date": "2026-01-01"}]
        merged = ep.merge_matches_by_id(old, new)
        self.assertEqual([m["id"] for m in merged], ["1", "2"])


class RunSyncWindowedMergeTests(unittest.TestCase):
    """run_sync() with config["source_urls"] set — the path sync_espn.py now uses for the
    scoreboard kind, since the previous single `dates=RANGE` URL stopped working (#465)."""

    def test_windowed_fetch_preserves_matches_outside_the_window_and_updates_matches_inside_it(self):
        import tempfile, os

        old_in_window = {
            "id": "1", "date": "2026-10-18T00:00Z", "state": "pre", "statusName": "STATUS_SCHEDULED",
            "completed": False, "homeTeam": "Time Alfa", "awayTeam": "Time Beta",
            "homeTeamId": None, "awayTeamId": None, "homeScore": None, "awayScore": None,
            "homeWinner": None, "awayWinner": None, "venue": None, "city": "",
            "clockSec": None, "clockStr": "", "period": None, "details": [],
        }
        old_outside_window = {**old_in_window, "id": "99", "date": "2026-01-01T00:00Z"}
        previous_snapshot = {
            "schemaVersion": ep.SCHEMA_VERSION, "competitionId": "bra.1", "provider": "espn",
            "generatedAt": "2026-09-15T00:00:00Z", "sourceUpdatedAt": "2026-09-15T00:00:00Z",
            "stale": False, "staleReason": None,
            "payloadHash": ep.payload_hash([old_in_window, old_outside_window]),
            "matches": [old_in_window, old_outside_window],
        }

        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "espn-normalized.json")
            ep.write_snapshot_atomic(path, previous_snapshot)

            def opener(url, timeout_s):
                return SCOREBOARD_FIXTURE.encode("utf-8")

            cfg = {
                "competition_id": "bra.1", "provider": "espn", "kind": "scoreboard",
                "source_urls": ["https://fake/scoreboard?dates=20261018"],
                "output_path": path, "aliases": {}, "season": 2026,
            }
            outcome = ep.run_sync(cfg, opener=opener)
            self.assertTrue(outcome.wrote)
            written = ep.read_snapshot(path)
            ids = sorted(m["id"] for m in written["matches"])
            self.assertEqual(ids, ["1", "99"])
            refreshed = next(m for m in written["matches"] if m["id"] == "1")
            self.assertEqual(refreshed["state"], "post")  # refreshed from the fixture, not "pre"
            preserved = next(m for m in written["matches"] if m["id"] == "99")
            self.assertEqual(preserved["date"], "2026-01-01T00:00Z")  # untouched, outside window


# ─── GUARDA DE TEMPORADA (fix/espn-season-guard) ────────────────────────────────────────────────
# Eventos e tabela FALSOS de 2027 (times fictícios) precisam ser recusados por um app de 2026 — e,
# ao contrário, dados de 2026 por um app de 2027. Nenhuma chamada de rede.

REPO = Path(__file__).resolve().parents[3]


def _event(ev_id, date, year=None, home="Time Alfa", away="Time Beta", state="post"):
    ev = {
        "id": ev_id, "date": date,
        "competitions": [{
            "status": {"type": {"state": state}},
            "competitors": [
                {"homeAway": "home", "score": "1", "team": {"displayName": home}},
                {"homeAway": "away", "score": "0", "team": {"displayName": away}},
            ],
        }],
    }
    if year is not None:
        ev["season"] = {"year": year, "type": 1, "slug": f"temporada-{year}"}
    return ev


def _standings(year_top=None, year_child=None, leader="Time Alfa", points=30):
    st = {"entries": [
        {"team": {"displayName": leader, "abbreviation": "ALF"},
         "stats": [{"name": "points", "value": points}, {"name": "gamesPlayed", "value": 1}]},
        {"team": {"displayName": "Time Beta", "abbreviation": "BET"},
         "stats": [{"name": "points", "value": 0}, {"name": "gamesPlayed", "value": 1}]},
    ]}
    if year_child is not None:
        st["season"] = year_child
    data = {"children": [{"standings": st}]}
    if year_top is not None:
        data["season"] = {"year": year_top, "displayName": f"Temporada {year_top}"}
    return data


def _match(ev_id, date):
    return {"id": ev_id, "date": date, "state": "post", "statusName": None, "statusDescription": None,
            "statusShortDetail": None, "statusDetail": None, "completed": None,
            "homeTeam": "Time Alfa", "awayTeam": "Time Beta", "homeTeamId": None, "awayTeamId": None,
            "homeScore": 1, "awayScore": 0, "homeWinner": None, "awayWinner": None,
            "venue": None, "city": "", "clockSec": None, "clockStr": "", "period": None, "details": []}


def _snapshot(matches, competition="bra.1"):
    return {"schemaVersion": ep.SCHEMA_VERSION, "competitionId": competition, "provider": "espn",
            "generatedAt": "2026-12-01T00:00:00Z", "sourceUpdatedAt": "2026-12-01T00:00:00Z",
            "stale": False, "staleReason": None, "payloadHash": ep.payload_hash(matches),
            "matches": matches}


def _opener_for(payload):
    raw = json.dumps(payload).encode("utf-8")
    def _opener(url, timeout_s):
        return raw
    return _opener


class ReadAppSeasonTests(unittest.TestCase):
    def _cfg(self, text):
        d = tempfile.mkdtemp()
        self.addCleanup(__import__("shutil").rmtree, d, ignore_errors=True)
        p = Path(d) / "config.js"
        p.write_text(text, encoding="utf-8")
        return p

    def test_live_2026_apps_declare_2026_in_their_own_config(self):
        self.assertEqual(ep.read_app_season(REPO / "bolao/br2026/js/config.js"), 2026)
        self.assertEqual(ep.read_app_season(REPO / "bolao/cdb2026/js/config.js"), 2026)

    def test_reads_only_the_espn_block_top_level_key(self):
        p = self._cfg('window.X = {\n  apiFootball: {\n    season: 1999,\n  },\n'
                      '  espn: {\n    // season: 1998 (comentário não conta)\n'
                      '    nested: { season: 1997 },\n    leagueSlug: "x{y}",\n    season: 2027,\n  },\n};\n')
        self.assertEqual(ep.read_app_season(p), 2027)

    def test_missing_block_key_or_file_is_none_never_raises(self):
        self.assertIsNone(ep.read_app_season(self._cfg('window.X = { espn: { leagueSlug: "x" } };\n')))
        self.assertIsNone(ep.read_app_season(self._cfg('window.X = { other: { season: 2026 } };\n')))
        self.assertIsNone(ep.read_app_season("/caminho/que/nao/existe/config.js"))


class WrapperSeasonWiringTests(unittest.TestCase):
    """Os wrappers dos apps de 2026 passam a temporada do config para o provider e para a URL."""

    def _load(self, app):
        import importlib.util
        spec = importlib.util.spec_from_file_location(f"sync_{app}", REPO / f"bolao/{app}/scripts/sync_espn.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    def test_br2026_standings_and_scoreboard_are_pinned_to_2026(self):
        w = self._load("br2026")
        self.assertEqual(w.STANDINGS_CONFIG["season"], 2026)
        self.assertEqual(w.SCOREBOARD_CONFIG["season"], 2026)
        self.assertIn("season=2026", w.STANDINGS_CONFIG["source_url"])
        self.assertTrue(w.SCOREBOARD_CONFIG["source_urls"])
        for u in w.SCOREBOARD_CONFIG["source_urls"]:
            self.assertIn("season=2026", u)
            self.assertIn("/bra.1/scoreboard", u)

    def test_cdb2026_scoreboard_is_pinned_to_2026(self):
        w = self._load("cdb2026")
        self.assertEqual(w.CONFIG["season"], 2026)
        self.assertTrue(w.CONFIG["source_urls"])
        for u in w.CONFIG["source_urls"]:
            self.assertIn("season=2026", u)
            self.assertIn("/bra.copa_do_brazil/scoreboard", u)


class SeasonFilterTests(unittest.TestCase):
    def test_fake_2027_events_are_rejected_for_a_2026_app(self):
        data = {"events": [
            _event("a26", "2026-12-06T19:00Z", 2026),
            _event("x27", "2027-01-17T22:00Z", 2027),        # 1ª rodada de 2027
            _event("y27", "2026-12-20T22:00Z", 2027),        # temporada 2027 com data de 2026
            _event("z26", "2027-01-17T22:00Z", 2026),        # rotulado 2026 mas fora da janela
            _event("u00", "2026-12-06T19:00Z", None),        # temporada desconhecida
            _event("d00", None, 2026),                       # sem data
            _event("b00", "não-é-data", 2026),               # data ilegível
        ]}
        out, dropped = ep.filter_events_to_season(data, 2026)
        self.assertEqual([e["id"] for e in out["events"]], ["a26"])
        self.assertEqual(len(dropped), 6)
        self.assertTrue(all("descartado" in d for d in dropped))
        self.assertEqual(len(data["events"]), 7)  # pura: não muta a entrada

    def test_reverse_2026_events_are_rejected_for_a_2027_app(self):
        data = {"events": [_event("a26", "2026-12-06T19:00Z", 2026), _event("x27", "2027-01-17T22:00Z", 2027)]}
        out, dropped = ep.filter_events_to_season(data, 2027)
        self.assertEqual([e["id"] for e in out["events"]], ["x27"])
        self.assertEqual(len(dropped), 1)

    def test_window_edges(self):
        keep = ["2026-01-01T00:00Z", "2026-12-31T23:59Z", "2027-01-01T00:30Z", "2027-01-01T05:59Z"]
        drop = ["2025-12-31T23:59Z", "2027-01-01T06:00Z"]
        for d in keep:
            self.assertIsNone(ep.event_season_problem(_event("k", d, 2026), 2026), d)
        for d in drop:
            self.assertIsNotNone(ep.event_season_problem(_event("k", d, 2026), 2026), d)

    def test_payload_with_only_2026_events_is_returned_untouched(self):
        data = {"events": [_event("a26", "2026-12-06T19:00Z", 2026)]}
        out, dropped = ep.filter_events_to_season(data, 2026)
        self.assertIs(out, data)
        self.assertEqual(dropped, [])

    def test_standings_season_problem(self):
        self.assertIsNone(ep.standings_season_problem(_standings(2026, 2026), 2026))
        self.assertIsNone(ep.standings_season_problem(_standings(2026, None), 2026))
        self.assertIsNone(ep.standings_season_problem(_standings(None, 2026), 2026))
        self.assertIsNotNone(ep.standings_season_problem(_standings(2027, 2027), 2026))
        self.assertIsNotNone(ep.standings_season_problem(_standings(2026, 2027), 2026))  # divergente
        self.assertIsNotNone(ep.standings_season_problem(_standings(None, None), 2026))  # desconhecida
        self.assertIsNotNone(ep.standings_season_problem(_standings(2026, 2026), 2027))  # reverso

    def test_with_season_param(self):
        self.assertEqual(ep.with_season_param("https://h/x/scoreboard", 2026), "https://h/x/scoreboard?season=2026")
        self.assertEqual(ep.with_season_param("https://h/x?a=1", 2026), "https://h/x?a=1&season=2026")
        urls = ep.scoreboard_window_urls(ep.with_season_param("https://h/x/scoreboard", 2026),
                                         days_back=0, days_ahead=0, today=datetime(2026, 12, 3).date())
        self.assertEqual(urls, ["https://h/x/scoreboard?season=2026&dates=20261203"])


class RunSyncSeasonGuardTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(__import__("shutil").rmtree, self.dir, ignore_errors=True)
        self.path = str(Path(self.dir) / "snap.json")

    def _scoreboard_cfg(self, season=2026):
        cfg = {"competition_id": "bra.1", "provider": "espn", "kind": "scoreboard",
               "source_urls": ["https://fake/scoreboard?season=2026&dates=20270117"],
               "output_path": self.path, "aliases": {}}
        if season is not None:
            cfg["season"] = season
        return cfg

    def test_2027_round_never_merges_into_a_2026_snapshot(self):
        previous = _snapshot([_match("f26", "2026-12-06T19:00Z")])
        ep.write_snapshot_atomic(self.path, previous)
        payload = {"events": [_event("r27a", "2027-01-17T22:00Z", 2027, "Time Gama", "Time Delta"),
                              _event("r27b", "2027-01-18T00:30Z", 2027),
                              _event("r27c", "2027-01-18T19:00Z", None)]}
        before = Path(self.path).read_bytes()
        outcome = ep.run_sync(self._scoreboard_cfg(), opener=_opener_for(payload))
        self.assertFalse(outcome.wrote)
        self.assertEqual(outcome.reason, "unchanged")
        self.assertEqual(len([p for p in outcome.problems if "descartado" in p]), 3)
        self.assertEqual(Path(self.path).read_bytes(), before)  # byte a byte

    def test_mixed_payload_keeps_only_2026_events(self):
        ep.write_snapshot_atomic(self.path, _snapshot([_match("f26", "2026-12-06T19:00Z")]))
        payload = {"events": [_event("f26", "2026-12-06T19:00Z", 2026, state="in"),
                              _event("r27", "2027-01-17T22:00Z", 2027)]}
        outcome = ep.run_sync(self._scoreboard_cfg(), opener=_opener_for(payload))
        self.assertTrue(outcome.wrote)
        snap = ep.read_snapshot(self.path)
        self.assertEqual([m["id"] for m in snap["matches"]], ["f26"])
        self.assertEqual(snap["matches"][0]["state"], "in")  # o jogo de 2026 continua atualizando

    def test_2027_standings_never_overwrite_the_2026_table(self):
        ep.write_snapshot_atomic(self.path, _snapshot(
            ep.normalize_standings(_standings(2026, 2026, "Time Alfa", 80), {})))
        cfg = {"competition_id": "bra.1", "provider": "espn", "kind": "standings",
               "source_url": "https://fake/standings?season=2026", "output_path": self.path,
               "aliases": {}, "season": 2026}
        outcome = ep.run_sync(cfg, opener=_opener_for(_standings(2027, 2027, "Time Gama", 3)))
        self.assertTrue(outcome.stale)
        self.assertIn("guarda de temporada", " ".join(outcome.problems))
        snap = ep.read_snapshot(self.path)
        self.assertTrue(snap["stale"])
        self.assertEqual(snap["matches"][0]["name"], "Time Alfa")
        self.assertEqual(snap["matches"][0]["points"], 80)  # tabela de 2026 preservada

    def test_standings_without_declared_season_are_refused(self):
        ep.write_snapshot_atomic(self.path, _snapshot(ep.normalize_standings(_standings(2026, 2026), {})))
        cfg = {"competition_id": "bra.1", "provider": "espn", "kind": "standings",
               "source_url": "https://fake/standings", "output_path": self.path, "aliases": {}, "season": 2026}
        outcome = ep.run_sync(cfg, opener=_opener_for(_standings(None, None, "Time Gama", 3)))
        self.assertTrue(outcome.stale)
        self.assertEqual(ep.read_snapshot(self.path)["matches"][0]["name"], "Time Alfa")

    def test_2026_standings_still_refresh(self):
        cfg = {"competition_id": "bra.1", "provider": "espn", "kind": "standings",
               "source_url": "https://fake/standings?season=2026", "output_path": self.path,
               "aliases": {}, "season": 2026}
        outcome = ep.run_sync(cfg, opener=_opener_for(_standings(2026, 2026, "Time Alfa", 81)))
        self.assertTrue(outcome.wrote)
        self.assertFalse(outcome.stale)
        self.assertEqual(ep.read_snapshot(self.path)["matches"][0]["points"], 81)

    def test_missing_season_fails_closed_without_fetching(self):
        ep.write_snapshot_atomic(self.path, _snapshot([_match("f26", "2026-12-06T19:00Z")]))
        def opener(url, timeout_s):
            raise AssertionError("não deveria buscar nada sem temporada")
        for bad in (None, "2026", 0, True):
            outcome = ep.run_sync(self._scoreboard_cfg(season=bad), opener=opener)
            self.assertTrue(outcome.stale, bad)
            self.assertIn("guarda de temporada", " ".join(outcome.problems))
            snap = ep.read_snapshot(self.path)
            self.assertEqual([m["id"] for m in snap["matches"]], ["f26"])

    def test_reverse_a_2027_app_rejects_the_2026_table_and_events(self):
        cfg = {"competition_id": "bra.1", "provider": "espn", "kind": "standings",
               "source_url": "https://fake/standings?season=2027", "output_path": self.path,
               "aliases": {}, "season": 2027}
        outcome = ep.run_sync(cfg, opener=_opener_for(_standings(2026, 2026)))
        self.assertFalse(outcome.wrote)
        self.assertEqual(ep.read_snapshot(self.path)["matches"], [])
        path2 = str(Path(self.dir) / "sb.json")
        cfg2 = {**self._scoreboard_cfg(season=2027), "output_path": path2}
        ep.run_sync(cfg2, opener=_opener_for({"events": [_event("f26", "2026-12-06T19:00Z", 2026)]}))
        self.assertEqual(ep.read_snapshot(path2)["matches"], [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
