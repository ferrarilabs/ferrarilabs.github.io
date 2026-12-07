"""
espn_provider.py — shared server-side ESPN fetch/validate/normalize provider.

Football-hardening checkpoint C. Replaces direct browser->ESPN fetches (no CORS guarantee,
documented incidents: cdb2026 "Vasco da Gama" vs "Vasco" name mismatch 2026-08-01, br2026
"Athletico-PR" vs "Athletico Paranaense" name mismatch 2026-07-14 — see
docs/bolao/FOOTBALL_HARDENING_INCIDENT_AUDIT.md) with a controlled pipeline:

    ESPN endpoint --fetch(timeout+retry)--> raw JSON
                  --validate--> reject malformed/incomplete payloads
                  --normalize--> stable shape, team-name aliasing applied once, server-side
                  --write--> versioned JSON checked into bolao/{app}/data/espn-normalized.json

The frontend (checkpoint F) reads that checked-in JSON, never ESPN directly. If a refresh fails,
the last-known-good file on disk is preserved UNCHANGED except for a `stale: true` marker and a
`staleSince` timestamp — never silently dropped, never silently treated as fresh.

Stdlib only (urllib), no third-party dependencies — same constraint as this repo's other Python
scripts (audit_scoring.py, send_result_email.py) so it runs with a bare `python3` on any machine
that can already run those.

This module NEVER sends email, NEVER writes to Supabase, NEVER writes real results — it only
produces a normalized JSON snapshot of upstream data. Result-locking remains a separate,
human-in-the-loop admin action in each app, unchanged by this module.
"""
from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Callable, Optional

SCHEMA_VERSION = 1
DEFAULT_TIMEOUT_S = 10
DEFAULT_RETRIES = 3
DEFAULT_RETRY_BACKOFF_S = 1.5


class FetchError(Exception):
    """Raised when a fetch exhausts all retries."""


class ValidationError(Exception):
    """Raised when a payload fails shape validation — never written as if it were good data."""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@dataclass
class FetchResult:
    ok: bool
    data: Optional[dict] = None
    error: Optional[str] = None
    attempts: int = 0
    fetchedAt: Optional[str] = None


def fetch_json(
    url: str,
    *,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    retries: int = DEFAULT_RETRIES,
    backoff_s: float = DEFAULT_RETRY_BACKOFF_S,
    opener: Optional[Callable[[str, float], bytes]] = None,
) -> FetchResult:
    """Fetch a URL as JSON with timeout + retry. `opener` is injectable for tests (no real
    network calls needed to exercise this function's retry/timeout/error-shape logic)."""
    _open = opener or _default_opener
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            raw = _open(url, timeout_s)
            data = json.loads(raw)
            return FetchResult(ok=True, data=data, attempts=attempt, fetchedAt=now_iso())
        except Exception as exc:  # noqa: BLE001 — deliberately broad: any failure retries the same way
            last_err = str(exc)
            if attempt < retries:
                time.sleep(backoff_s * attempt)
    return FetchResult(ok=False, error=last_err, attempts=retries, fetchedAt=now_iso())


def scoreboard_window_urls(base_url: str, *, days_back: int, days_ahead: int,
                            today: Optional[date] = None) -> list[str]:
    """`base_url` must NOT already contain a `dates=` param (e.g. '.../bra.1/scoreboard').
    Returns one URL per day in [today-days_back, today+days_ahead] using ESPN's single-date
    `dates=YYYYMMDD` form.

    Exists because ESPN silently stopped accepting the `dates=YYYYMMDD-YYYYMMDD` range form this
    provider used since inception — confirmed empirically 2026-10-18 (every width, even a 2-day
    range, now 400s with "Failed to get events endpoint"), while the single-date form and no
    `dates` param at all both still return 200. See Issue #465."""
    base_date = today or datetime.now(timezone.utc).date()
    sep = "&" if "?" in base_url else "?"
    return [f"{base_url}{sep}dates={(base_date + timedelta(days=offset)).strftime('%Y%m%d')}"
            for offset in range(-days_back, days_ahead + 1)]


def overdue_scoreboard_urls(base_url: str, output_path: str, *, max_days: int = 10,
                            now: Optional[datetime] = None) -> list[str]:
    """One single-date URL per day holding a match the snapshot on disk still has unfinished more
    than 4h after kickoff, most recent days first and capped at `max_days` per run.

    The rolling window never looks back again: when the snapshot stopped reaching main from
    2026-10-18 to 2026-11-02, 24 matches stayed frozen outside it until a manual backfill, and two
    of them kept counting as live in the BR2026 table. Sources' terminal states are never inferred
    here; this only asks ESPN again. A kickoff is queried on its UTC day and the day before, since
    ESPN files a 00:30Z match under the previous date."""
    current = now or datetime.now(timezone.utc)
    previous = read_snapshot(output_path)
    if not is_schema_compatible(previous):
        return []
    days = set()
    for match in (previous or {}).get("matches") or []:
        if match.get("state") == "post" or match.get("completed"):
            continue
        if match.get("statusName") in ("STATUS_POSTPONED", "STATUS_CANCELED", "STATUS_SUSPENDED"):
            continue
        try:
            kickoff = datetime.fromisoformat(str(match.get("date")).replace("Z", "+00:00"))
        except ValueError:
            continue
        if current - kickoff > timedelta(hours=4):
            days.update({kickoff.date(), (kickoff - timedelta(days=1)).date()})
    sep = "&" if "?" in base_url else "?"
    return [f"{base_url}{sep}dates={day.strftime('%Y%m%d')}"
            for day in sorted(days, reverse=True)[:max_days]]


def fetch_json_many(
    urls: list[str],
    *,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    retries: int = DEFAULT_RETRIES,
    backoff_s: float = DEFAULT_RETRY_BACKOFF_S,
    opener: Optional[Callable[[str, float], bytes]] = None,
) -> FetchResult:
    """Fetch several URLs (one per day — see scoreboard_window_urls) and merge their 'events'
    arrays into a single FetchResult, as if one wide-range request had succeeded. A URL that
    fails all its own retries is skipped rather than failing the whole batch — ok=True as long as
    at least one URL succeeded; run_sync()'s merge-by-id step keeps whatever was already on disk
    for the day(s) that failed, same as a normal stale fallback would for a single-URL fetch."""
    merged_events: list = []
    errors: list[str] = []
    fetched_at = None
    for url in urls:
        r = fetch_json(url, timeout_s=timeout_s, retries=retries, backoff_s=backoff_s, opener=opener)
        if r.ok:
            fetched_at = r.fetchedAt
            merged_events.extend((r.data or {}).get("events") or [])
        else:
            errors.append(f"{url}: {r.error}")
    if fetched_at is None:
        return FetchResult(ok=False, error="; ".join(errors) or "all date-window fetches failed",
                            attempts=len(urls), fetchedAt=now_iso())
    return FetchResult(ok=True, data={"events": merged_events}, attempts=len(urls), fetchedAt=fetched_at)


def merge_matches_by_id(previous_matches: Optional[list], new_matches: Optional[list]) -> list[dict]:
    """Pure merge: new entries win over old ones with the same id; old entries whose id isn't in
    `new_matches` (i.e. outside the fetched date window) pass through unchanged. Needed because
    build_snapshot() fully replaces `matches` with whatever one fetch produced (its own tested
    contract — see SnapshotTests) — without this, a windowed fetch would shrink the committed
    calendar down to just the days queried instead of refreshing a slice of it."""
    by_id: dict = {}
    for m in (previous_matches or []):
        if isinstance(m, dict) and m.get("id") is not None:
            by_id[m["id"]] = m
    for m in (new_matches or []):
        if isinstance(m, dict) and m.get("id") is not None:
            by_id[m["id"]] = m
    return sorted(by_id.values(), key=lambda m: m.get("date") or "")


# ─── GUARDA DE TEMPORADA (2026-12-03, branch fix/espn-season-guard) ──────────────────────────
#
# Cada bolão é COMPLETAMENTE separado (princípio do Eduardo). Até aqui o provider pedia `bra.1` e
# `bra.copa_do_brazil` SEM temporada e mesclava por id tudo o que a ESPN devolvesse. Consequência
# medida numa auditoria de separação: a partir de ~2027-01-17 a janela rolante (+10 dias) traria a
# 1ª rodada de 2027 para dentro de `bolao/br2026/data/espn-normalized.json`, e a classificação
# "pelada" (sem `season`) viraria a tabela de 2027 quando a ESPN trocasse de temporada —
# quebrando a tabela FINAL, o pódio, o confronto direto e o `seasonCompleteNow` do BR2026. O mesmo
# valeria para o CDB2026 a partir de fev/2027, e ao contrário para um futuro br2027.
#
# Comportamento da API pública, verificado em 2026-12-03 (somente leitura):
#   - standings: `?season=YYYY` é respeitado (2025 devolve a tabela de 2025; 2027 ainda não tem
#     `children`). O payload traz `season.year` no topo e `children[0].standings.season`.
#   - scoreboard: `dates=YYYYMMDD` PREVALECE sobre `season=` (dates=20250601&season=2026 devolve
#     jogos de 2025). Por isso o parâmetro sozinho NÃO protege o scoreboard: o filtro por evento
#     abaixo é a guarda de verdade. Cada evento traz `season: {year, type, slug}`.
#
# Regra (falha fechada): um evento só entra se `season.year` == temporada do app E a data cair na
# janela da temporada. Temporada desconhecida, data ausente ou ilegível => DESCARTADO e logado.
# A temporada vem do config de cada app (`espn.season` em `bolao/<app>/js/config.js`), nunca de
# uma constante aqui.

def read_app_season(config_js_path, block: str = "espn") -> Optional[int]:
    """Lê `<block>.season` (ano com 4 dígitos) de um `bolao/<app>/js/config.js`. Devolve None se
    o arquivo, o bloco ou a chave não existirem — NUNCA levanta, porque `sync_espn.CONFIG` é
    importado por scripts de e-mail (cdb2026/send_result_email.py) e um import que explode
    derrubaria o envio em vez de só marcar o snapshot como stale. `run_sync()` trata None como
    falha fechada."""
    import re
    try:
        with open(config_js_path, "r", encoding="utf-8") as f:
            src = f.read()
    except OSError:
        return None
    m = re.search(r"(?m)^\s*" + re.escape(block) + r"\s*:\s*\{", src)
    if not m:
        return None
    # Recorta o bloco por contagem de chaves, ignorando comentários de linha e strings.
    i, depth, start = m.end() - 1, 0, m.end()
    in_str = None
    while i < len(src):
        ch = src[i]
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if ch == in_str:
                in_str = None
        elif ch in "\"'`":
            in_str = ch
        elif ch == "/" and src[i + 1:i + 2] == "/":
            nl = src.find("\n", i)
            i = len(src) if nl < 0 else nl
            continue
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
        i += 1
    body = src[start:i]
    # Só chaves de primeiro nível do bloco: remove sub-objetos antes de procurar `season:`.
    flat, d = [], 0
    for line in body.splitlines():
        code = line.split("//", 1)[0]
        if d == 0:
            flat.append(code)
        d += code.count("{") - code.count("}")
    sm = re.search(r"(?m)^\s*season\s*:\s*(\d{4})\s*,?\s*$", "\n".join(flat))
    return int(sm.group(1)) if sm else None


def is_valid_season(season) -> bool:
    return isinstance(season, int) and not isinstance(season, bool) and 2000 <= season <= 2100


def with_season_param(url: str, season: int) -> str:
    """Acrescenta `season=YYYY` a uma URL da ESPN (standings e scoreboard)."""
    sep = "&" if "?" in url else "?"
    return f"{url}{sep}season={season}"


# Janela de datas da temporada Y: [Y-01-01T00:00Z, (Y+1)-01-01T06:00Z). As 6h de tolerância no fim
# cobrem um jogo noturno de 31/12 no horário de Brasília (21h BRT = 00h UTC do dia seguinte); a
# ESPN encerra as temporadas brasileiras em `YYYY-12-31T04:59Z`/`05:00Z`, dentro dessa folga.
_SEASON_END_TOLERANCE = timedelta(hours=6)


def season_window(season: int) -> tuple[datetime, datetime]:
    start = datetime(season, 1, 1, tzinfo=timezone.utc)
    end = datetime(season + 1, 1, 1, tzinfo=timezone.utc) + _SEASON_END_TOLERANCE
    return start, end


def _parse_espn_date(value) -> Optional[datetime]:
    if not isinstance(value, str) or not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def event_season_year(ev) -> Optional[int]:
    season = ev.get("season") if isinstance(ev, dict) else None
    year = season.get("year") if isinstance(season, dict) else None
    return year if is_valid_season(year) else None


def event_season_problem(ev, season: int) -> Optional[str]:
    """None se o evento pertence à temporada `season`; senão, o motivo do descarte."""
    ev_id = ev.get("id") if isinstance(ev, dict) else None
    year = event_season_year(ev)
    if year is None:
        return f"evento {ev_id!r}: temporada desconhecida (sem season.year) — descartado"
    if year != season:
        return f"evento {ev_id!r}: temporada {year} != {season} — descartado"
    when = _parse_espn_date(ev.get("date"))
    if when is None:
        return f"evento {ev_id!r}: data ausente/ilegível — descartado"
    start, end = season_window(season)
    if not (start <= when < end):
        return f"evento {ev_id!r}: data {ev.get('date')} fora da janela da temporada {season} — descartado"
    return None


def filter_events_to_season(data: dict, season: int) -> tuple[dict, list[str]]:
    """Pura: devolve (payload só com os eventos da temporada, motivos dos descartes). Roda ANTES da
    normalização e do merge por id, então um evento de outra temporada nunca chega ao snapshot.
    Payload sem `events` em lista volta intacto — a validação de forma decide o que fazer dele."""
    if not isinstance(data, dict) or not isinstance(data.get("events"), list):
        return data, []
    kept, dropped = [], []
    for ev in data["events"]:
        problem = event_season_problem(ev, season) if isinstance(ev, dict) else None
        if problem:
            dropped.append(problem)
        else:
            kept.append(ev)
    if not dropped:
        return data, []
    out = dict(data)
    out["events"] = kept
    return out, dropped


def standings_season_years(data) -> list:
    """Temporadas declaradas por um payload de standings: `season.year` no topo e
    `children[0].standings.season`. Só entram valores que são anos válidos."""
    years = []
    if not isinstance(data, dict):
        return years
    top = data.get("season")
    if isinstance(top, dict) and is_valid_season(top.get("year")):
        years.append(top["year"])
    children = data.get("children")
    if isinstance(children, list) and children and isinstance(children[0], dict):
        st = children[0].get("standings")
        if isinstance(st, dict) and is_valid_season(st.get("season")):
            years.append(st["season"])
    return years


def standings_season_problem(data, season: int) -> Optional[str]:
    """None se a tabela é da temporada `season`. Falha fechada: nenhuma temporada declarada, ou
    QUALQUER temporada declarada diferente, recusa a tabela inteira (o snapshot anterior fica,
    marcado stale) — uma tabela de outro ano nunca substitui a tabela do app."""
    years = standings_season_years(data)
    if not years:
        return f"standings sem temporada declarada (esperado {season}) — recusado"
    wrong = sorted({y for y in years if y != season})
    if wrong:
        return f"standings da temporada {wrong} != {season} — recusado"
    return None


def _default_opener(url: str, timeout_s: float) -> bytes:
    # ESPN's public endpoints 403 a custom/unfamiliar User-Agent string but accept curl's default
    # (found empirically while wiring up checkpoint C2 — plain `curl` with no -A flag and
    # `curl/8.x` both return 200; a descriptive UA like "bolao-espn-provider/1.0" or a spoofed
    # Chrome UA both got 403). Not spoofing a browser, just not identifying as an unrecognized
    # custom client either.
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8.7.1"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # noqa: S310 — fixed https ESPN hosts only
        if resp.status != 200:
            raise FetchError(f"HTTP {resp.status}")
        return resp.read()


def validate_scoreboard_shape(data: dict) -> list[str]:
    """Returns a list of validation problems (empty = valid). Mirrors check_result_shape()'s
    philosophy in audit_scoring.py: validate the SHAPE before trusting the content, never trust
    upstream blindly just because the HTTP call succeeded."""
    problems = []
    if not isinstance(data, dict):
        return ["payload is not a JSON object"]
    events = data.get("events")
    if events is None:
        problems.append("missing 'events' key")
    elif not isinstance(events, list):
        problems.append("'events' is not a list")
    else:
        for i, ev in enumerate(events):
            if not isinstance(ev, dict):
                problems.append(f"events[{i}] is not an object")
                continue
            comps = ev.get("competitions")
            if not isinstance(comps, list) or not comps:
                problems.append(f"events[{i}] missing competitions")
                continue
            comp = comps[0]
            competitors = comp.get("competitors") if isinstance(comp, dict) else None
            if not isinstance(competitors, list) or len(competitors) < 2:
                problems.append(f"events[{i}] competitions[0] missing 2 competitors")
    return problems


def validate_standings_shape(data: dict) -> list[str]:
    problems = []
    if not isinstance(data, dict):
        return ["payload is not a JSON object"]
    children = data.get("children")
    if not isinstance(children, list) or not children:
        problems.append("missing/empty 'children'")
        return problems
    entries = (children[0] or {}).get("standings", {}).get("entries")
    if not isinstance(entries, list):
        problems.append("children[0].standings.entries missing or not a list")
    return problems


def normalize_team_name(name: str, aliases: dict) -> str:
    """Single, server-side place team-name aliasing happens now — was duplicated per-app,
    client-side, hand-maintained (CDB_ESPN_NAME_ALIASES, ESPN_SCOREBOARD_NAME_ALIASES). Kept as a
    plain dict lookup (same mechanism, just moved and shared) rather than fuzzy-matching, since
    fuzzy matching a real team name wrong is worse than a clear miss that shows up in validation."""
    return aliases.get(name, name)


def normalize_scoreboard(data: dict, aliases: dict) -> list[dict]:
    events = data.get("events") or []
    out = []
    for ev in events:
        comp = (ev.get("competitions") or [{}])[0]
        competitors = comp.get("competitors") or []
        home = next((c for c in competitors if c.get("homeAway") == "home"), None)
        away = next((c for c in competitors if c.get("homeAway") == "away"), None)
        if not home or not away:
            continue
        status = comp.get("status") or {}
        status_type = status.get("type") or {}
        out.append({
            "id": ev.get("id"),
            "date": ev.get("date"),
            "state": status_type.get("state"),
            "statusName": status_type.get("name"),
            "statusDescription": status_type.get("description"),
            "statusShortDetail": status_type.get("shortDetail"),
            "statusDetail": status_type.get("detail"),
            "completed": status_type.get("completed"),
            "homeTeam": normalize_team_name((home.get("team") or {}).get("displayName", ""), aliases),
            "awayTeam": normalize_team_name((away.get("team") or {}).get("displayName", ""), aliases),
            "homeTeamId": (home.get("team") or {}).get("id"),
            "awayTeamId": (away.get("team") or {}).get("id"),
            "homeScore": _safe_int(home.get("score")),
            "awayScore": _safe_int(away.get("score")),
            "homeWinner": home.get("winner") if isinstance(home.get("winner"), bool) else None,
            "awayWinner": away.get("winner") if isinstance(away.get("winner"), bool) else None,
            "venue": (comp.get("venue") or {}).get("fullName"),
            "city": (((comp.get("venue") or {}).get("address")) or {}).get("city", ""),
            # Live-clock/period fields — carried through server-side now (previously read
            # straight off the raw ESPN payload client-side) so the frontend's existing
            # halftime/penalties/clock-pause detection logic can keep working unchanged after
            # migrating off the direct ESPN fetch (checkpoint C2).
            "clockSec": status.get("clock") if isinstance(status.get("clock"), (int, float)) else None,
            "clockStr": status.get("displayClock", ""),
            "period": status.get("period") if isinstance(status.get("period"), int) else None,
            # Minute-by-minute plays (goals/cards/subs) — comp.details only; the richer
            # per-event summary endpoint's keyEvents (fetchEspnEventSummary in the old
            # client-side code) is intentionally NOT fetched here for every match on every sync
            # to avoid an N+1 network fan-out server-side for matches that aren't even live;
            # kept as a documented, not silently dropped, scope reduction — see
            # docs/bolao/FOOTBALL_HARDENING_INCIDENT_AUDIT.md checkpoint C2 notes.
            "details": normalize_details(comp.get("details")),
        })
    return out


# Campos de `details` REALMENTE consumidos por extractMatchPlays() nos três apps (Copa/BR2026/
# CDB2026): type.text, type.name, scoringPlay, team.id, clock.value, clock.displayValue e
# athletesInvolved[].displayName/.shortName. Nada mais é lido.
#
# Por que normalizar em vez de repassar: repassando o `details` cru da ESPN, o snapshot do BR2026
# saía com 2 MB para 382 partidas (~5,5 KB por partida). O volume não é a jogada em si — é o que
# vem pendurado nela: `links` com URLs de jogador na ESPN, `fullName`, `position`, `jersey`, `id`
# de atleta. Isso (a) é peso que o NAVEGADOR baixa (o snapshot passa a ser servido ao cliente,
# então 2 MB viram 2 MB de download no mobile), (b) infla o histórico do git a cada refresh do
# snapshot no CI e (c) despeja dados pessoais de terceiros (nomes/URLs de atletas) num arquivo
# versionado, sem nenhum consumidor. Um "provider de normalização" que repassa o payload bruto não
# está normalizando.
#
# Whitelist explícita: campo novo que algum app venha a consumir precisa ser adicionado aqui de
# propósito, e o teste de contrato abaixo falha se o conjunto mudar sem intenção.
_DETAIL_ATHLETE_FIELDS = ("displayName", "shortName")


def normalize_details(details) -> list[dict]:
    if not isinstance(details, list):
        return []
    out = []
    for d in details:
        if not isinstance(d, dict):
            continue
        dtype = d.get("type") if isinstance(d.get("type"), dict) else {}
        clock = d.get("clock") if isinstance(d.get("clock"), dict) else {}
        team = d.get("team") if isinstance(d.get("team"), dict) else {}
        athletes = []
        raw_athletes = d.get("athletesInvolved")
        if not isinstance(raw_athletes, list):
            # O endpoint de summary usa participants[].athlete; os apps aceitam os dois formatos,
            # então o snapshot normaliza para o formato único athletesInvolved[].
            raw_athletes = [p.get("athlete") for p in (d.get("participants") or [])
                            if isinstance(p, dict)]
        for a in raw_athletes or []:
            if not isinstance(a, dict):
                continue
            trimmed = {k: a[k] for k in _DETAIL_ATHLETE_FIELDS if a.get(k)}
            if trimmed:
                athletes.append(trimmed)
        entry = {
            "type": {k: dtype[k] for k in ("text", "name") if dtype.get(k)},
            "scoringPlay": d.get("scoringPlay") is True,
            "team": {"id": str(team["id"])} if team.get("id") is not None else {},
            "clock": {k: clock[k] for k in ("value", "displayValue") if clock.get(k) is not None},
        }
        if athletes:
            entry["athletesInvolved"] = athletes
        out.append(entry)
    return out


def normalize_standings(data: dict, aliases: dict) -> list[dict]:
    children = data.get("children") or []
    entries = (children[0] or {}).get("standings", {}).get("entries") if children else []
    out = []
    for e in entries or []:
        team = e.get("team") or {}
        stats = {s.get("name"): s.get("value") for s in (e.get("stats") or []) if isinstance(s, dict)}
        out.append({
            "name": normalize_team_name(team.get("displayName", ""), aliases),
            "abbr": team.get("abbreviation"),
            "logo": ((team.get("logos") or [{}])[0] or {}).get("href", ""),
            "rank": stats.get("rank"),
            "points": stats.get("points"),
            "played": stats.get("gamesPlayed"),
            "wins": stats.get("wins"),
            "draws": stats.get("ties"),
            "losses": stats.get("losses"),
            "gf": stats.get("pointsFor"),
            "ga": stats.get("pointsAgainst"),
            "gd": stats.get("pointDifferential"),
        })
    return out


def _safe_int(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


@dataclass
class RefreshOutcome:
    wrote: bool
    stale: bool
    reason: str
    generatedAt: str
    sourceFetchedAt: Optional[str]
    problems: list[str] = field(default_factory=list)
    # Quantos confrontos o UPSTREAM trouxe com jogo em andamento nesta busca. Existe por causa de
    # um episódio concreto (2026-08-08 19:22 UTC): uma execução reportou `wrote=False unchanged`
    # enquanto havia jogo ao vivo de verdade, e as execuções vizinhas, com o MESMO código e o MESMO
    # arquivo anterior, gravaram normalmente. As evidências descartam bug de hash (seria
    # determinístico e teria reprovado sempre), falha de fetch e validação (ambas marcam stale=True)
    # e corrida de commit (nada havia sido commitado ainda). Sobra "o upstream devolveu, naquele
    # instante e para aquele runner, uma cópia sem o jogo ao vivo" — não reproduzível daqui.
    #
    # O problema real não era o episódio (a execução seguinte se recupera sozinha): era que
    # `unchanged` com jogo ao vivo acontecendo é INDISTINGUÍVEL de `unchanged` numa madrugada sem
    # jogo nenhum. Agora dá para distinguir, e o próximo caso fica diagnosticável em vez de virar
    # nota de rodapé.
    liveUpstream: Optional[int] = None


def payload_hash(matches) -> str:
    """sha256 of the normalized matches list, canonical JSON (sorted keys) so the hash is stable
    regardless of key insertion order. Used to detect "ESPN returned 200 but nothing actually
    changed" without depending on ESPN's own timestamps being reliable."""
    import hashlib
    canonical = json.dumps(matches, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _base_snapshot(*, competition_id: str, provider: str, generated_at: str,
                    source_updated_at: Optional[str], stale: bool, stale_reason: Optional[str],
                    matches, payload_hash_val: Optional[str]) -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "competitionId": competition_id,
        "provider": provider,
        "generatedAt": generated_at,
        "sourceUpdatedAt": source_updated_at,
        "stale": stale,
        "staleReason": stale_reason,
        "payloadHash": payload_hash_val,
        "matches": matches,
    }


def build_snapshot(
    *,
    kind: str,  # "scoreboard" | "standings"
    competition_id: str,
    provider: str,
    fetch_result: FetchResult,
    aliases: dict,
    previous: Optional[dict],
) -> tuple[dict, RefreshOutcome]:
    """Pure function: given a fetch result and the previous on-disk snapshot (or None), decides
    whether to write fresh normalized data or preserve-and-mark-stale. No I/O here — makes this
    trivially unit-testable with synthetic FetchResults, no real network or filesystem needed.

    Output shape matches the required cross-app snapshot contract exactly: schemaVersion,
    competitionId, generatedAt, sourceUpdatedAt, stale, staleReason, provider, payloadHash,
    matches."""
    generated_at = now_iso()

    if not fetch_result.ok:
        if previous is None:
            snap = _base_snapshot(
                competition_id=competition_id, provider=provider, generated_at=generated_at,
                source_updated_at=None, stale=True,
                stale_reason=f"fetch failed: {fetch_result.error}", matches=[], payload_hash_val=None,
            )
            return snap, RefreshOutcome(False, True, "fetch failed, no previous snapshot to fall back on", generated_at, None, [fetch_result.error or "unknown error"])
        snap = dict(previous)
        snap["schemaVersion"] = SCHEMA_VERSION
        snap["stale"] = True
        snap["staleReason"] = f"fetch failed: {fetch_result.error}"
        return snap, RefreshOutcome(False, True, "fetch failed, kept last-known-good", generated_at, previous.get("sourceUpdatedAt"), [fetch_result.error or "unknown error"])

    problems = validate_scoreboard_shape(fetch_result.data) if kind == "scoreboard" else validate_standings_shape(fetch_result.data)
    if problems:
        if previous is None:
            snap = _base_snapshot(
                competition_id=competition_id, provider=provider, generated_at=generated_at,
                source_updated_at=fetch_result.fetchedAt, stale=True,
                stale_reason=f"validation failed: {'; '.join(problems)}", matches=[], payload_hash_val=None,
            )
            return snap, RefreshOutcome(False, True, "validation failed, no previous snapshot", generated_at, fetch_result.fetchedAt, problems)
        snap = dict(previous)
        snap["schemaVersion"] = SCHEMA_VERSION
        snap["stale"] = True
        snap["staleReason"] = f"validation failed: {'; '.join(problems)}"
        return snap, RefreshOutcome(False, True, "validation failed, kept last-known-good", generated_at, previous.get("sourceUpdatedAt"), problems)

    normalized = normalize_scoreboard(fetch_result.data, aliases) if kind == "scoreboard" else normalize_standings(fetch_result.data, aliases)
    new_hash = payload_hash(normalized)
    live_upstream = sum(1 for m in normalized if isinstance(m, dict) and m.get("state") == "in") if kind == "scoreboard" else None
    snap = _base_snapshot(
        competition_id=competition_id, provider=provider, generated_at=generated_at,
        source_updated_at=fetch_result.fetchedAt, stale=False, stale_reason=None,
        matches=normalized, payload_hash_val=new_hash,
    )
    return snap, RefreshOutcome(True, False, "refreshed", generated_at, fetch_result.fetchedAt,
                                liveUpstream=live_upstream)


def is_schema_compatible(snapshot: Optional[dict]) -> bool:
    """A snapshot written by a future/incompatible schema version must never be silently treated
    as a valid previous-good baseline — that would let a schema migration corrupt the
    last-known-good chain. Only exact match on SCHEMA_VERSION is trusted as previous."""
    if snapshot is None:
        return True  # no previous snapshot at all is trivially "compatible" (nothing to reject)
    return snapshot.get("schemaVersion") == SCHEMA_VERSION


def write_snapshot_atomic(path: str, snapshot: dict) -> None:
    """Atomic write: serialize to a temp file in the SAME directory, validate the temp file
    round-trips as valid JSON with the required keys, then os.replace() it over the destination.
    os.replace() is atomic on POSIX and Windows — a reader (or a crashed writer) never observes a
    partially-written file, and a write that fails validation never touches the real path at all,
    so a valid last-known-good snapshot can never be clobbered by a broken one."""
    import os
    import tempfile

    required_keys = {"schemaVersion", "competitionId", "generatedAt", "sourceUpdatedAt",
                      "stale", "staleReason", "provider", "payloadHash", "matches"}
    missing = required_keys - set(snapshot.keys())
    if missing:
        raise ValidationError(f"refusing to write snapshot missing required keys: {sorted(missing)}")

    directory = os.path.dirname(os.path.abspath(path)) or "."
    # Cria o diretório se faltar. Sem isto, `mkstemp(dir=...)` levanta FileNotFoundError num
    # checkout onde `bolao/<app>/data/` ainda não existe — o que é exatamente o caso de um clone
    # novo ou de um app novo. Na branch original o diretório vinha versionado junto com o snapshot,
    # então o bug ficava escondido; reconstruindo o pipeline em cima do main limpo ele apareceu na
    # primeira execução. `exist_ok=True` mantém a operação idempotente.
    os.makedirs(directory, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".espn-snapshot-", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(snapshot, f, ensure_ascii=False, indent=2, sort_keys=False)
            f.write("\n")
        # Validate the temp file actually round-trips before it ever becomes the real file.
        with open(tmp_path, "r", encoding="utf-8") as f:
            reread = json.load(f)
        if set(required_keys) - set(reread.keys()):
            raise ValidationError("temp snapshot failed round-trip validation")
        os.replace(tmp_path, path)  # atomic on POSIX/Windows
    except Exception:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise


# Backward-compat alias — earlier checkpoint-C draft name, kept so anything already importing it
# (including its own tests before this revision) still works. New code should call
# write_snapshot_atomic() directly, which is the one with the atomicity + validation guarantee.
def write_snapshot(path: str, snapshot: dict) -> None:
    write_snapshot_atomic(path, snapshot)


def read_snapshot(path: str) -> Optional[dict]:
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def run_sync(config: dict, *, opener: Optional[Callable[[str, float], bytes]] = None) -> RefreshOutcome:
    """The one driver every per-app wrapper script calls. Each app's own script (e.g.
    bolao/cdb2026/scripts/sync_espn.py) supplies ONLY declarative config — competition id,
    source URL, kind, app-specific aliases, output path — no per-app reimplementation of
    fetch/validate/normalize/write logic, per checkpoint C2's requirement.

    config keys:
      competition_id: str   — e.g. "bra.copa_do_brazil"
      provider: str         — e.g. "espn"
      kind: str             — "scoreboard" | "standings"
      source_url: str       — single-URL fetch (standings; scoreboard before #465)
      source_urls: list[str] — OR a day-by-day window (see scoreboard_window_urls); mutually
                               exclusive with source_url. Required because ESPN's scoreboard
                               endpoint no longer accepts a `dates=RANGE` single query (#465) —
                               each URL here is one day's single-date query, merged below.
      output_path: str      — where to write bolao/{app}/data/espn-normalized.json
      aliases: dict         — app-specific team-name aliases beyond any shared defaults
      season: int           — OBRIGATÓRIO. Temporada do app, lida de `espn.season` no config.js
                               do app (read_app_season). Eventos/tabela de outra temporada são
                               descartados; sem season válida nada é buscado (falha fechada).
      timeout_s, retries, retry_backoff_s: optional, fall back to module defaults
    """
    output_path = config["output_path"]
    previous = read_snapshot(output_path)
    if not is_schema_compatible(previous):
        # A future/incompatible schema on disk must never be trusted as a fallback baseline —
        # treat it the same as "no previous snapshot" rather than silently reading a shape this
        # code doesn't understand.
        previous = None

    source_urls = config.get("source_urls")
    fetch_kwargs = dict(
        timeout_s=config.get("timeout_s", DEFAULT_TIMEOUT_S),
        retries=config.get("retries", DEFAULT_RETRIES),
        backoff_s=config.get("retry_backoff_s", DEFAULT_RETRY_BACKOFF_S),
        opener=opener,
    )
    # Guarda de temporada — falha fechada. Sem temporada válida no config do app nada é buscado:
    # o snapshot anterior fica, marcado stale com o motivo, em vez de mesclar dados de um ano
    # qualquer. Ver o bloco "GUARDA DE TEMPORADA" acima.
    season = config.get("season")
    season_log: list[str] = []
    if not is_valid_season(season):
        fetch_result = FetchResult(
            ok=False, attempts=0, fetchedAt=now_iso(),
            error=f"guarda de temporada: config sem `season` válida ({season!r}); nada foi buscado",
        )
    elif source_urls:
        fetch_result = fetch_json_many(source_urls, **fetch_kwargs)
    else:
        fetch_result = fetch_json(config["source_url"], **fetch_kwargs)
    if fetch_result.ok and is_valid_season(season):
        if config["kind"] == "scoreboard":
            filtered, season_log = filter_events_to_season(fetch_result.data, season)
            fetch_result = FetchResult(ok=True, data=filtered, attempts=fetch_result.attempts,
                                       fetchedAt=fetch_result.fetchedAt)
        else:
            problem = standings_season_problem(fetch_result.data, season)
            if problem:
                season_log = [problem]
                fetch_result = FetchResult(ok=False, error=f"guarda de temporada: {problem}",
                                           attempts=fetch_result.attempts,
                                           fetchedAt=fetch_result.fetchedAt)
    for line in season_log:
        print(f"[espn_provider:{config.get('competition_id')}:season={season}] {line}")
    snapshot, outcome = build_snapshot(
        kind=config["kind"],
        competition_id=config["competition_id"],
        provider=config.get("provider", "espn"),
        fetch_result=fetch_result,
        aliases=config.get("aliases", {}),
        previous=previous,
    )
    if season_log and config["kind"] == "scoreboard":
        # Descartes ficam visíveis no log do wrapper (`problems:`), não só no stdout acima.
        outcome.problems = list(outcome.problems) + season_log
    # Fetch de janela (`source_urls`): build_snapshot() SUBSTITUI `matches` inteiro pelo que veio
    # NESTE fetch (contrato dele, testado em SnapshotTests) — mas aqui o fetch cobre só um RECORTE
    # do calendário (ex.: ontem..+N dias), nunca a temporada inteira. Sem este passo o calendário
    # inteiro encolheria para só os dias consultados a cada rodada. merge_matches_by_id() devolve o
    # calendário completo: dias fora da janela mantêm a entrada anterior, dias dentro são
    # sobrescritos pelo que a ESPN devolveu agora.
    if source_urls and not snapshot.get("stale") and previous and previous.get("matches"):
        snapshot["matches"] = merge_matches_by_id(previous.get("matches"), snapshot["matches"])
        snapshot["payloadHash"] = payload_hash(snapshot["matches"])
    # ESCRITA IDEMPOTENTE: se o conteúdo upstream não mudou (mesmo payloadHash) e o snapshot em
    # disco continua válido, NÃO reescrever. Sem isto o `generatedAt` muda a cada execução e o
    # arquivo é reescrito sempre — no CI isso significa um commit novo de ~3,5 MB (os três apps
    # somados) a cada rodada do workflow, inflando o histórico do git indefinidamente para zero
    # informação nova. O marcador de stale continua sendo gravado normalmente quando o estado de
    # frescor MUDA, então uma fonte caindo nunca passa por "sem novidade".
    if (previous
            and not snapshot.get("stale")
            and not previous.get("stale")
            and previous.get("payloadHash")
            and previous.get("payloadHash") == snapshot.get("payloadHash")):
        outcome.wrote = False
        # `unchanged` COM jogo ao vivo no upstream é suspeito: durante um jogo o placar/relógio
        # mudam, então o payload normalizado deveria mudar também. Marcado com um motivo próprio
        # para aparecer no log e poder ser vigiado, em vez de se confundir com o `unchanged`
        # legítimo de quando não há jogo nenhum.
        outcome.reason = ("unchanged-while-live" if outcome.liveUpstream else "unchanged")
        return outcome
    write_snapshot_atomic(output_path, snapshot)
    return outcome
