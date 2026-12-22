#!/usr/bin/env python3
"""
import_official.py — BR2027: recebe a TABELA DETALHADA da Série A 2027 quando a CBF/ESPN publicar.

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair." Contrato de dados e runbook em
bolao/br2027/docs/DATA_INTAKE.md.

O que faz (e o que NÃO faz):
  - lê UMA fonte: payload(s) de scoreboard da ESPN (`--source espn-file`, salvos à mão, ou
    `--source espn-live`, leitura pública e educada) OU um arquivo oficial transcrito da CBF no
    contrato `br2027.fixtures.v1` (`--source official`);
  - VALIDA tudo antes de gravar qualquer coisa: clubes existem em js/data.js, sem duplicata, jogo
    único (`shape: "single"` — lição R1 do docs/bolao/2027_PLAN.md: a Série A não tem ida e volta,
    `two_leg` é recusado), datas dentro da temporada (27/01/2027–01/12/2027), horário com fuso;
  - prazo de inscrição: o kickoff oficial SÓ ANTECIPA o `cutoffIso` do config.js, nunca adia
    (lição R3). Kickoff mais tarde que o prazo atual -> prazo mantido, e o diff diz isso;
  - `--dry-run` (PADRÃO) imprime o diff e não grava nada (lição R11: o teste prova zero escrita);
    `--apply` grava data/espn-normalized.json e, se for o caso, a linha `cutoffIso` do config.js;
  - idempotente: rodar de novo com a mesma fonte não muda nenhum byte ("sem mudança").
  - NUNCA manda e-mail, NUNCA fala com o banco, NUNCA toca em outro app.

Uso:
  python3 bolao/br2027/scripts/import_official.py fixtures --source official ARQUIVO.json
  python3 bolao/br2027/scripts/import_official.py fixtures --source cbf-html PAGINA_SALVA.html   (ou cbf-json)
  python3 bolao/br2027/scripts/import_official.py fixtures --source espn-file P1.json [P2.json ...]
  python3 bolao/br2027/scripts/import_official.py fixtures --source espn-live [--dates 20270127,...]
  ... [--apply] [--alias "Nome ESPN=Nome do bolão"] [--app-root DIR]

Saída: 0 = ok (dry-run ou aplicado ou sem mudança); 2 = fonte inválida (nada gravado);
3 = formato da fonte não reconhecido ("publicado mas formato mudou"); 4 = recusado por proteção
(snapshot já tem jogo encerrado/ao vivo).
"""
from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import os
import re
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_APP_ROOT = HERE.parent

CONTRACT = "br2027.fixtures.v1"
SEASON = 2027
# Calendário oficial CBF 2027 (docs/bolao/2027_PLAN.md §1.1): 1ª rodada qua 27/01/2027, 38ª qua
# 01/12/2027; datas-reserva 18/11 e 24/11 caem dentro da janela. Horário de Brasília.
SEASON_FIRST_DAY = "2027-01-27"
SEASON_LAST_DAY = "2027-12-01"
ROUNDS = 38
MATCHES_PER_ROUND = 10
BRT = timezone(timedelta(hours=-3))

# Mesmo alias do BR2026 (bolao/br2026/scripts/sync_espn.py, produção 2026-07-14). Copiado, não
# importado: os apps não compartilham código mutável.
DEFAULT_ALIASES = {"Athletico-PR": "Athletico Paranaense"}
# Nomes da própria CBF (classificação embutida na página serie-a/2026, lida em 2026-12-03) que
# diferem de js/data.js. Nome novo da CBF para um promovido -> `--alias`, nunca adivinhação.
CBF_ALIASES = {"Atlético Mineiro": "Atlético-MG", "Coritiba SAF": "Coritiba", "Santos FC": "Santos",
               "Vasco da Gama Saf": "Vasco da Gama", "Vasco da Gama SAF": "Vasco da Gama"}
CBF_TABLE_URL = "https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027"

ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard"
# A ESPN devolve 403 para UA de navegador falsificado e para UA "custom"; aceita o do curl
# (achado documentado em bolao/shared/scripts/espn_provider.py).
ESPN_UA = "curl/8.7.1"

EXIT_OK, EXIT_INVALID, EXIT_FORMAT, EXIT_REFUSED = 0, 2, 3, 4


class IntakeError(Exception):
    def __init__(self, code: int, problems: list[str]):
        super().__init__("; ".join(problems))
        self.code = code
        self.problems = problems


# ─── leitura do app ──────────────────────────────────────────────────────────────────────────
def load_teams(app_root: Path) -> list[str]:
    src = (app_root / "js" / "data.js").read_text(encoding="utf-8")
    m = re.search(r"teams:\s*\[(.*?)\]", src, re.S)
    if not m:
        raise IntakeError(EXIT_INVALID, ["js/data.js sem `teams: [...]`"])
    return re.findall(r'"([^"]+)"', m.group(1))


CUTOFF_RE = re.compile(r'^(\s*cutoffIso:\s*")([^"]+)(",.*)$', re.M)


def load_cutoff(app_root: Path) -> tuple[str, str]:
    src = (app_root / "js" / "config.js").read_text(encoding="utf-8")
    m = CUTOFF_RE.search(src)
    if not m:
        raise IntakeError(EXIT_INVALID, ["js/config.js sem a linha `cutoffIso: \"...\"`"])
    return src, m.group(2)


def parse_iso(value) -> datetime | None:
    """Data/hora COM fuso. Sem fuso -> None (recusado: "19:00" de onde?)."""
    if not isinstance(value, str):
        return None
    v = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z", v):  # forma curta da ESPN
        v = v[:-1] + ":00+00:00"
    v = v.replace("Z", "+00:00")
    try:
        dt = datetime.fromisoformat(v)
    except ValueError:
        return None
    return dt if dt.tzinfo else None


def iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def slug(s: str) -> str:
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


# ─── adaptadores de fonte -> lista canônica ─────────────────────────────────────────────────
def canonical_from_official(doc) -> tuple[list[dict], dict]:
    if not isinstance(doc, dict) or "matches" not in doc:
        raise IntakeError(EXIT_FORMAT, ["arquivo oficial sem `matches` — não está no contrato "
                                        f"{CONTRACT} (publicado mas formato mudou?)"])
    problems = []
    if doc.get("contract") != CONTRACT:
        problems.append(f"`contract` deve ser {CONTRACT!r}, veio {doc.get('contract')!r}")
    if doc.get("season") != SEASON:
        problems.append(f"`season` deve ser {SEASON}, veio {doc.get('season')!r}")
    src = doc.get("source")
    if not isinstance(src, dict) or not src.get("url") or not src.get("retrievedAt"):
        problems.append("`source.url` e `source.retrievedAt` são obrigatórios (proveniência)")
    if not isinstance(doc["matches"], list):
        problems.append("`matches` não é lista")
    if problems:
        raise IntakeError(EXIT_INVALID, problems)
    out = []
    for i, m in enumerate(doc["matches"]):
        if not isinstance(m, dict):
            problems.append(f"matches[{i}] não é objeto")
            continue
        out.append({
            "idx": i, "round": m.get("round"), "matchNumber": m.get("matchNumber"),
            "kickoff": m.get("kickoff"), "date": m.get("date"), "dateWindow": m.get("dateWindow"),
            "home": m.get("home"), "away": m.get("away"),
            "venue": m.get("venue"), "city": m.get("city"),
            "shape": m.get("shape", "single"), "legs": m.get("legs"),
            "espnId": None, "homeId": None, "awayId": None,
        })
    if problems:
        raise IntakeError(EXIT_INVALID, problems)
    return out, {"provider": "cbf", "sourceUrl": src["url"], "retrievedAt": src["retrievedAt"]}


def canonical_from_espn(payloads: list) -> tuple[list[dict], dict]:
    out, seen_ids = [], set()
    for p_i, data in enumerate(payloads):
        if not isinstance(data, dict) or not isinstance(data.get("events"), list):
            raise IntakeError(EXIT_FORMAT, [f"payload ESPN #{p_i + 1} sem `events[]` (formato mudou?)"])
        for ev in data["events"]:
            comp = (ev.get("competitions") or [None])[0] if isinstance(ev, dict) else None
            if not isinstance(comp, dict):
                raise IntakeError(EXIT_FORMAT, [f"evento ESPN {ev.get('id') if isinstance(ev, dict) else '?'} sem competitions[0]"])
            cs = comp.get("competitors") or []
            home = next((c for c in cs if c.get("homeAway") == "home"), None)
            away = next((c for c in cs if c.get("homeAway") == "away"), None)
            if not home or not away:
                raise IntakeError(EXIT_FORMAT, [f"evento ESPN {ev.get('id')} sem mandante/visitante"])
            eid = str(ev.get("id") or "")
            if eid in seen_ids:  # o mesmo jogo em dois dias consultados: mesma partida, não duplicata
                continue
            seen_ids.add(eid)
            state = (((comp.get("status") or {}).get("type")) or {}).get("state")
            venue = comp.get("venue") or {}
            out.append({
                "idx": len(out), "round": None, "matchNumber": None,
                "kickoff": comp.get("date") or ev.get("date"), "date": None,
                "home": (home.get("team") or {}).get("displayName"),
                "away": (away.get("team") or {}).get("displayName"),
                "venue": venue.get("fullName"), "city": (venue.get("address") or {}).get("city"),
                "shape": "single", "legs": None, "espnId": eid,
                "homeId": (home.get("team") or {}).get("id"), "awayId": (away.get("team") or {}).get("id"),
                "espnState": state,
            })
    return out, {"provider": "espn", "sourceUrl": ESPN_SCOREBOARD, "retrievedAt": None}


def cbf_games_from_html(text: str) -> list:
    """Página da tabela da CBF salva (Next.js): os jogos vêm embutidos no JSON dos blocos
    `self.__next_f.push`, como listas `"data":[{"id_jogo": ...}]` — formato REAL visto na página da
    Copa do Brasil 2026 em 2026-12-03 (a da Série A 2026, depois da última rodada, só trazia a
    classificação). Sem esses blocos ou sem lista de jogos = formato mudou (código 3)."""
    parts = re.findall(r'self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)', text)
    if not parts:
        raise IntakeError(EXIT_FORMAT, ["página da CBF sem os blocos `__next_f` (o site mudou de tecnologia?)"])
    flight = "".join(json.loads(x) for x in parts)
    games, dec = [], json.JSONDecoder()
    for m in re.finditer(r'"data":\[\{"id_jogo"', flight):
        try:
            arr, _ = dec.raw_decode(flight, m.start() + len('"data":'))
        except ValueError as exc:
            raise IntakeError(EXIT_FORMAT, [f"lista de jogos da CBF ilegível: {exc}"])
        games += arr
    if not games:
        raise IntakeError(EXIT_FORMAT, ["página da CBF sem lista de jogos (`id_jogo`) — publicado mas formato mudou, "
                                        "ou a página ainda não traz a tabela"])
    return games


def canonical_from_cbf(games: list) -> tuple[list[dict], dict]:
    out = []
    for i, g in enumerate(games):
        if not isinstance(g, dict) or not isinstance(g.get("mandante"), dict) or not isinstance(g.get("visitante"), dict):
            raise IntakeError(EXIT_FORMAT, [f"jogo CBF #{i + 1} sem mandante/visitante (formato mudou?)"])
        d = str(g.get("data") or "").strip()
        h = str(g.get("hora") or "").strip()
        md = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", d)
        if d and not md:
            raise IntakeError(EXIT_FORMAT, [f"jogo CBF {g.get('num_jogo')}: data {d!r} fora do formato DD/MM/AAAA"])
        date_iso = f"{md.group(3)}-{md.group(2)}-{md.group(1)}" if md else None
        kickoff = f"{date_iso}T{h}:00-03:00" if date_iso and re.fullmatch(r"\d{2}:\d{2}", h) and h != "00:00" else None
        local = [x.strip() for x in str(g.get("local") or "").split(" - ")]
        try:
            rnd = int(g.get("rodada")) if g.get("rodada") not in (None, "") else None
            num = int(g.get("num_jogo")) if g.get("num_jogo") not in (None, "") else None
        except (TypeError, ValueError):
            raise IntakeError(EXIT_FORMAT, [f"jogo CBF #{i + 1}: rodada/num_jogo não numéricos"])
        out.append({
            "idx": i, "round": rnd, "matchNumber": num, "kickoff": kickoff, "date": date_iso,
            "home": g["mandante"].get("nome"), "away": g["visitante"].get("nome"),
            "venue": local[0] if local and local[0] else None, "city": local[1] if len(local) > 1 else None,
            "shape": "single", "legs": None, "espnId": None, "homeId": None, "awayId": None,
        })
    return out, {"provider": "cbf", "sourceUrl": CBF_TABLE_URL, "retrievedAt": None}


# ─── validação ───────────────────────────────────────────────────────────────────────────────
def validate(rows: list[dict], teams: list[str], aliases: dict) -> tuple[list[dict], list[str], list[str]]:
    """Devolve (partidas normalizadas, problemas, avisos). Qualquer problema = nada é gravado."""
    team_set = set(teams)
    problems, warnings, out = [], [], []
    first, last = datetime.fromisoformat(SEASON_FIRST_DAY).date(), datetime.fromisoformat(SEASON_LAST_DAY).date()
    for r in rows:
        tag = f"jogo #{r['idx'] + 1}"
        home = aliases.get(r["home"], r["home"]) if isinstance(r["home"], str) else None
        away = aliases.get(r["away"], r["away"]) if isinstance(r["away"], str) else None
        for side, name, raw in (("mandante", home, r["home"]), ("visitante", away, r["away"])):
            if not name:
                problems.append(f"{tag}: {side} ausente")
            elif name not in team_set:
                problems.append(f"{tag}: {side} {raw!r} não existe em js/data.js "
                                f"(clube errado ou falta --alias \"{raw}=<nome do bolão>\")")
        if home and home == away:
            problems.append(f"{tag}: mandante = visitante ({home})")
        if r.get("shape") != "single" or r.get("legs") not in (None, 1):
            problems.append(f"{tag}: forma {r.get('shape')!r}/legs={r.get('legs')!r} — a Série A é jogo "
                            "único por partida (R1: `single`); ida e volta não existe aqui")
        rnd = r.get("round")
        if rnd is not None and (not isinstance(rnd, int) or not 1 <= rnd <= ROUNDS):
            problems.append(f"{tag}: rodada {rnd!r} fora de 1..{ROUNDS}")
        kick = parse_iso(r.get("kickoff")) if r.get("kickoff") is not None else None
        if r.get("kickoff") is not None and kick is None:
            problems.append(f"{tag}: kickoff {r.get('kickoff')!r} inválido ou SEM FUSO (use -03:00)")
        day = kick.astimezone(BRT).date() if kick else None
        if kick is None and r.get("kickoff") is None:
            if isinstance(r.get("date"), str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", r["date"]):
                day = datetime.fromisoformat(r["date"]).date()
                warnings.append(f"{tag}: só data ({r['date']}), horário a definir — não entra no prazo")
            else:
                problems.append(f"{tag}: sem `kickoff` e sem `date` (AAAA-MM-DD)")
        # Tabela BÁSICA da CBF: a rodada tem uma janela ("27/01 ou 28/01"), não um dia. `date` é o 1º
        # dia da janela; `dateWindow` é o texto da CBF, só para exibição, e só vale sem horário.
        win = r.get("dateWindow")
        if win is not None:
            if r.get("kickoff") is not None:
                problems.append(f"{tag}: `dateWindow` só existe com horário a definir (`kickoff` null)")
            elif not isinstance(win, str) or not re.fullmatch(r"\d{2}/\d{2}(?:(?:, | ou )\d{2}/\d{2})*", win):
                problems.append(f"{tag}: `dateWindow` {win!r} fora do formato \"DD/MM, DD/MM ou DD/MM\"")
            elif day and win[:5] != day.strftime("%d/%m"):
                problems.append(f"{tag}: `dateWindow` {win!r} não começa em `date` ({r.get('date')})")
        if day and not (first <= day <= last):
            problems.append(f"{tag}: {day.isoformat()} fora da temporada {SEASON_FIRST_DAY}..{SEASON_LAST_DAY}")
        if r.get("espnState") not in (None, "pre"):
            problems.append(f"{tag}: jogo ESPN {r['espnId']} com estado {r['espnState']!r} — o importador "
                            "só recebe calendário (jogos não iniciados)")
        out.append({**r, "home": home, "away": away, "kick": kick, "day": day})

    # duplicatas
    def dup(keyf, label):
        seen = {}
        for m in out:
            k = keyf(m)
            if k is None:
                continue
            if k in seen:
                problems.append(f"duplicata ({label}): jogo #{seen[k] + 1} e jogo #{m['idx'] + 1} = {k}")
            else:
                seen[k] = m["idx"]
    dup(lambda m: (m["home"], m["away"]) if m["home"] and m["away"] else None, "mesmo mandante×visitante")
    dup(lambda m: m.get("matchNumber"), "número do jogo")
    dup(lambda m: m.get("espnId") or None, "id ESPN")
    by_round: dict[int, list] = {}
    for m in out:
        if isinstance(m.get("round"), int):
            by_round.setdefault(m["round"], []).append(m)
    for rnd, ms in sorted(by_round.items()):
        clubs = [t for m in ms for t in (m["home"], m["away"]) if t]
        rep = sorted({t for t in clubs if clubs.count(t) > 1})
        if rep:
            problems.append(f"rodada {rnd}: clube(s) jogando duas vezes: {', '.join(rep)}")
        if len(ms) != MATCHES_PER_ROUND:
            problems.append(f"rodada {rnd}: {len(ms)} jogos (esperado {MATCHES_PER_ROUND}) — rodada "
                            "publicada pela metade não entra")
    per_team: dict[str, int] = {}
    for m in out:
        for t in (m["home"], m["away"]):
            if t:
                per_team[t] = per_team.get(t, 0) + 1
    over = sorted(t for t, n in per_team.items() if n > 2 * (len(teams) - 1))
    if over:
        problems.append(f"clube(s) com mais de {2 * (len(teams) - 1)} jogos: {', '.join(over)}")
    if by_round and len(by_round) < ROUNDS:
        warnings.append(f"tabela parcial: {len(by_round)} de {ROUNDS} rodadas (ok — reimporte quando sair o resto)")
    if not out:
        problems.append("nenhum jogo na fonte")
    return out, problems, warnings


# ─── saída ───────────────────────────────────────────────────────────────────────────────────
def to_snapshot_match(m: dict) -> dict:
    if m.get("espnId"):
        mid = m["espnId"]
    elif m.get("matchNumber") is not None:
        mid = f"cbf-{SEASON}-{int(m['matchNumber']):03d}"
    else:
        mid = f"br{SEASON}-r{m.get('round') or 0:02d}-{slug(m['home'])}-{slug(m['away'])}"
    date = iso_utc(m["kick"]) if m["kick"] else (m["day"].isoformat() if m["day"] else None)
    return {
        "id": mid, "date": date, "state": "pre",
        "statusName": "STATUS_SCHEDULED", "statusDescription": "Scheduled",
        "statusShortDetail": "", "statusDetail": "", "completed": False,
        "homeTeam": m["home"], "awayTeam": m["away"],
        "homeTeamId": m.get("homeId"), "awayTeamId": m.get("awayId"),
        "homeScore": None, "awayScore": None, "homeWinner": None, "awayWinner": None,
        "venue": m.get("venue") or "", "city": m.get("city") or "",
        "clockSec": None, "clockStr": "", "period": None, "details": [],
        "round": m.get("round"), "timeTbd": m["kick"] is None,
        **({"dateWindow": m["dateWindow"]} if m.get("dateWindow") and m["kick"] is None else {}),
    }


def payload_hash(matches) -> str:
    canonical = json.dumps(matches, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_snapshot(matches: list[dict], meta: dict) -> dict:
    matches = sorted(matches, key=lambda x: (x["date"] or "9999", x["id"]))
    return {
        "schemaVersion": 1, "competitionId": "bra.1", "provider": meta["provider"],
        "generatedAt": meta["retrievedAt"], "sourceUpdatedAt": meta["retrievedAt"],
        "stale": False, "staleReason": None, "payloadHash": payload_hash(matches),
        "sourceUrl": meta["sourceUrl"], "importedBy": "bolao/br2027/scripts/import_official.py",
        "matches": matches,
    }


def dump(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def write_atomic(path: Path, text: str) -> None:
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(tmp, path)


def match_diff(old: list[dict], new: list[dict]) -> list[str]:
    o, n = {m["id"]: m for m in old}, {m["id"]: m for m in new}
    lines = []
    for mid in sorted(n.keys() - o.keys()):
        m = n[mid]
        lines.append(f"  + {mid}  R{m.get('round') or '?'}  {m['date']}  {m['homeTeam']} x {m['awayTeam']}  ({m['venue']})")
    for mid in sorted(o.keys() - n.keys()):
        m = o[mid]
        lines.append(f"  - {mid}  {m.get('date')}  {m.get('homeTeam')} x {m.get('awayTeam')}")
    for mid in sorted(o.keys() & n.keys()):
        ch = [f"{k}: {o[mid].get(k)!r} -> {n[mid].get(k)!r}" for k in ("date", "homeTeam", "awayTeam", "venue", "city", "round")
              if o[mid].get(k) != n[mid].get(k)]
        if ch:
            later = ""
            od, nd = parse_iso(o[mid].get("date")), parse_iso(n[mid].get("date"))
            if od and nd and nd > od:
                later = "  [kickoff ADIADO — o prazo do bolão não acompanha]"
            lines.append(f"  ~ {mid}  " + "; ".join(ch) + later)
    return lines


# ─── execução ────────────────────────────────────────────────────────────────────────────────
def espn_live_payloads(dates: list[str] | None, *, delay_s: float = 1.0, max_requests: int = 400) -> list:
    """Leitura pública da ESPN, uma consulta por dia (a ESPN recusa intervalo — Issue #465),
    com pausa entre consultas e recuo exponencial em erro. Nunca escreve nada remoto."""
    def get(url):
        back = 2.0
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": ESPN_UA})
                with urllib.request.urlopen(req, timeout=20) as r:  # noqa: S310 — host fixo da ESPN
                    return json.loads(r.read())
            except Exception as exc:  # noqa: BLE001
                if attempt == 2:
                    raise IntakeError(EXIT_FORMAT, [f"ESPN não respondeu {url}: {exc}"])
                time.sleep(back)
                back *= 2
    if not dates:
        base = get(f"{ESPN_SCOREBOARD}?dates={SEASON_FIRST_DAY.replace('-', '')}")
        cal = ((base.get("leagues") or [{}])[0]).get("calendar") or []
        dates = sorted({str(d)[:10].replace("-", "") for d in cal if str(d).startswith(str(SEASON))})
        if not dates:
            raise IntakeError(EXIT_FORMAT, ["ESPN ainda não tem o calendário 2027 de bra.1 (calendar vazio)"])
    out = []
    for d in dates[:max_requests]:
        out.append(get(f"{ESPN_SCOREBOARD}?dates={d}"))
        time.sleep(delay_s)
    return out


def run(argv=None, *, out=sys.stdout) -> int:
    ap = argparse.ArgumentParser(prog="import_official.py", description=__doc__.split("\n")[1])
    ap.add_argument("dataset", choices=["fixtures"], help="BR2027 só tem a tabela (fixtures + estádios)")
    ap.add_argument("--source", required=True, choices=["official", "cbf-html", "cbf-json", "espn-file", "espn-live"])
    ap.add_argument("inputs", nargs="*", help="arquivo(s) da fonte (official: 1; espn-file: 1+)")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", default=True, help="padrão: só mostra o diff")
    mode.add_argument("--apply", action="store_true", help="grava data/espn-normalized.json e o prazo")
    ap.add_argument("--alias", action="append", default=[], help='"Nome na fonte=Nome em js/data.js"')
    ap.add_argument("--dates", help="espn-live: AAAAMMDD separados por vírgula (padrão: calendário da ESPN)")
    ap.add_argument("--app-root", default=str(DEFAULT_APP_ROOT), help=argparse.SUPPRESS)
    a = ap.parse_intermixed_args(argv)
    app_root = Path(a.app_root)
    p = lambda *s: print(*s, file=out)  # noqa: E731

    aliases = dict(DEFAULT_ALIASES)
    for spec in a.alias:
        if "=" not in spec:
            p(f"ERRO: --alias {spec!r} sem '='")
            return EXIT_INVALID
        k, v = spec.split("=", 1)
        aliases[k.strip()] = v.strip()

    try:
        teams = load_teams(app_root)
        if a.source == "official":
            if len(a.inputs) != 1:
                raise IntakeError(EXIT_INVALID, ["--source official recebe exatamente 1 arquivo"])
            try:
                doc = json.loads(Path(a.inputs[0]).read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise IntakeError(EXIT_FORMAT, [f"não consegui ler JSON de {a.inputs[0]}: {exc}"])
            rows, meta = canonical_from_official(doc)
        elif a.source in ("cbf-html", "cbf-json"):
            if len(a.inputs) != 1:
                raise IntakeError(EXIT_INVALID, [f"--source {a.source} recebe exatamente 1 arquivo salvo"])
            try:
                raw = Path(a.inputs[0]).read_text(encoding="utf-8")
                games = cbf_games_from_html(raw) if a.source == "cbf-html" else json.loads(raw)
            except (OSError, ValueError) as exc:
                raise IntakeError(EXIT_FORMAT, [f"não consegui ler {a.inputs[0]}: {exc}"])
            if isinstance(games, dict):
                games = games.get("data") or games.get("jogos")
            if not isinstance(games, list):
                raise IntakeError(EXIT_FORMAT, ["JSON da CBF não é lista de jogos (`id_jogo`) — formato mudou?"])
            aliases = {**CBF_ALIASES, **aliases}
            rows, meta = canonical_from_cbf(games)
            meta["retrievedAt"] = datetime.fromtimestamp(Path(a.inputs[0]).stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        else:
            if a.source == "espn-file":
                if not a.inputs:
                    raise IntakeError(EXIT_INVALID, ["--source espn-file precisa de 1+ arquivos"])
                payloads = []
                for f in a.inputs:
                    try:
                        payloads.append(json.loads(Path(f).read_text(encoding="utf-8")))
                    except (OSError, ValueError) as exc:
                        raise IntakeError(EXIT_FORMAT, [f"não consegui ler JSON de {f}: {exc}"])
                retrieved = max(datetime.fromtimestamp(Path(f).stat().st_mtime, timezone.utc) for f in a.inputs)
            else:
                payloads = espn_live_payloads(a.dates.split(",") if a.dates else None)
                retrieved = datetime.now(timezone.utc)
            rows, meta = canonical_from_espn(payloads)
            meta["retrievedAt"] = retrieved.strftime("%Y-%m-%dT%H:%M:%SZ")
        matches, problems, warnings = validate(rows, teams, aliases)
        if problems:
            raise IntakeError(EXIT_INVALID, problems)

        snap_path = app_root / "data" / "espn-normalized.json"
        old_text = snap_path.read_text(encoding="utf-8") if snap_path.exists() else ""
        old = json.loads(old_text) if old_text else {"matches": []}
        started = [m for m in old.get("matches") or [] if m.get("state") not in (None, "pre")]
        if started:
            raise IntakeError(EXIT_REFUSED, [f"o snapshot atual já tem {len(started)} jogo(s) iniciado(s)/encerrado(s) "
                                             "— o importador de calendário não sobrescreve resultados"])
        new_matches = [to_snapshot_match(m) for m in matches]
        new_snap = build_snapshot(new_matches, meta)
        if old.get("payloadHash") == new_snap["payloadHash"] and old.get("provider") == new_snap["provider"]:
            new_snap = old  # idempotente: mesmo conteúdo -> mesmos bytes (não reescreve generatedAt)
        new_text = dump(new_snap) if new_snap is not old else old_text

        cfg_src, cutoff_now = load_cutoff(app_root)
        kicks = [m["kick"] for m in matches if m["kick"]]
        cutoff_line = "prazo: nenhum kickoff com horário na fonte — `cutoffIso` mantido"
        new_cfg = cfg_src
        if kicks:
            candidate = min(kicks) - timedelta(hours=1)
            current = parse_iso(cutoff_now)
            if current is None:
                raise IntakeError(EXIT_INVALID, [f"config.js cutoffIso atual {cutoff_now!r} sem fuso"])
            if candidate < current:
                new_iso = candidate.astimezone(BRT).isoformat()
                new_cfg = CUTOFF_RE.sub(lambda mm: mm.group(1) + new_iso + mm.group(3), cfg_src, count=1)
                cutoff_line = f"prazo: ANTECIPADO {cutoff_now} -> {new_iso} (1º kickoff {iso_utc(min(kicks))} − 1h)"
            else:
                cutoff_line = (f"prazo: mantido {cutoff_now} (1º kickoff − 1h = {candidate.astimezone(BRT).isoformat()} "
                               "seria MAIS TARDE; o importador só antecipa — lição R3)")

        p(f"BR2027 import ({a.source}) — {len(matches)} jogo(s), fonte {meta['sourceUrl']}")
        for w in warnings:
            p(f"  aviso: {w}")
        diff = match_diff(old.get("matches") or [], new_snap["matches"])
        p(f"data/espn-normalized.json: {'sem mudança' if new_text == old_text else f'{len(diff)} alteração(ões)'}")
        for line in diff[:400]:
            p(line)
        if len(diff) > 400:
            p(f"  ... (+{len(diff) - 400})")
        p(cutoff_line)
        if new_cfg != cfg_src:
            for line in difflib.unified_diff(cfg_src.splitlines(), new_cfg.splitlines(), "js/config.js", "js/config.js", n=0, lineterm=""):
                p("  " + line)

        changed = new_text != old_text or new_cfg != cfg_src
        if not a.apply:
            p("DRY-RUN: nada gravado." + (" Rode de novo com --apply para gravar." if changed else ""))
            return EXIT_OK
        if not changed:
            p("APPLY: sem mudança — nenhum arquivo tocado.")
            return EXIT_OK
        if new_text != old_text:
            write_atomic(snap_path, new_text)
        if new_cfg != cfg_src:
            write_atomic(app_root / "js" / "config.js", new_cfg)
        p("APPLY: gravado. Próximos passos em bolao/br2027/docs/DATA_INTAKE.md (CHANGELOG, siteVersion, cachebust, npm run check).")
        return EXIT_OK
    except IntakeError as exc:
        label = {EXIT_FORMAT: "FORMATO NÃO RECONHECIDO (publicado mas formato mudou?)",
                 EXIT_REFUSED: "RECUSADO", EXIT_INVALID: "FONTE INVÁLIDA"}[exc.code]
        p(f"{label} — nada gravado:")
        for pr in exc.problems[:60]:
            p(f"  - {pr}")
        if len(exc.problems) > 60:
            p(f"  ... (+{len(exc.problems) - 60})")
        return exc.code


if __name__ == "__main__":
    sys.exit(run())
