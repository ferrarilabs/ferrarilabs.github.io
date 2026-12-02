"""
send_final_email.py — e-mail FINAL do Bolão Brasileirão 2026: campeão, vice, 3º, premiação.

POR QUE EXISTE (2026-12-02): o BR2026 nunca teve e-mail de encerramento. A Copa do Mundo 2026
tinha (bolao/copa2026/scripts/send_result_email.py: compute_final_payouts()/build_podium_html());
este arquivo segue o MESMO layout, tom e estrutura (cabeçalho, pódio com cards, ranking, rodapé),
adaptado aos dados do Brasileirão. Dinheiro real é pago com base neste e-mail, então NADA sai
sem que TODAS as verificações abaixo passem; qualquer falha aborta com um código de motivo e
zero envios.

VERIFICAÇÕES (todas obrigatórias, nesta ordem):
  SELF_AUDIT          audit_scoring.py + desempate reverso-alfabético de rank_entries()
  CONFIG_DRIFT        prêmios/inscrição/pontuação daqui == bolao/br2026/js/config.js
  (a) SEASON_*        ESPN: 20 times == DATA.teams, todos com 38 jogos; nenhum jogo em andamento
                      ou agendado; adiado só se rejogado; turno+returno completo (380 jogos, cada
                      mandante x visitante exatamente uma vez)
      RESULTS_TABLE_MISMATCH  V/E/D/GP/GC recalculados dos 380 placares == classificação ESPN
      ESPN_ORDER_INCONSISTENT ordem ESPN viola pontos > vitórias > saldo > gols pró
  (b) SECOND_SOURCE_* Sofascore (temporada 87678 conferida como 2026) com ordem, pontos e jogos
                      idênticos nas 20 posições. Fora do ar -> SECOND_SOURCE_UNAVAILABLE, a não
                      ser que o operador passe --confirm-table-sha <sha256 da ordem> depois de
                      conferir a tabela da CBF à mão (o sha é impresso em toda execução).
  (c) TODOS os critérios da CBF, em ordem: pontos, vitórias, saldo, gols pró, confronto direto
      (só entre dois clubes), menos vermelhos, menos amarelos, sorteio. Empates numa fronteira que
      afeta pontuação são resolvidos aqui (cartões contados de duas formas a partir do resumo ESPN
      de cada jogo: CARD_COUNT_DISAGREEMENT / CARDS_UNAVAILABLE). Sorteio numa fronteira ->
      TIEBREAK_REQUIRES_DRAW, nunca envia. A tabela que segue adiante é a ordem RESOLVIDA, e ela
      ainda precisa da 2ª fonte (ou da confirmação do operador) concordando.
  (d) SCORING_CROSSCHECK_MISMATCH  duas implementações independentes de pontuação + desempate
      concordam entrada a entrada; INVALID_PICKS / DUPLICATE_ENTRY_IDS / OFFICIAL_RESULTS_MISMATCH
      PRIZES: só entradas pagas; pote = pagas × US$5; 70/20/10. Empate completo: os empatados
      dividem igualmente a SOMA dos prêmios das posições que ocupam juntos (documentado no
      e-mail e no CHANGELOG). Ex.: dois empatados em 1º dividem 70%+20%; o 3º leva 10%.

MODOS:
  --dry-run            renderiza HTML+texto em arquivo, imprime o resumo. ZERO escrita, ZERO envio.
  --preview-to-owner   envia SÓ para o organizador (ADMIN_EMAIL de send_round_email.py), assunto
                       [PRÉVIA]. Sem ledger. Exige BOLAO_ALLOW_REAL_SEND.
  --send               envia para todos. Exige BOLAO_ALLOW_REAL_SEND="I UNDERSTAND", conjunto de
                       destinatários completo e o ledger durável (bolao_round_notif_jobs, chave
                       br2026:final-results:v1, reserva atômica). Nunca envia duas vezes.

Uso:
  python3 send_final_email.py --dry-run [--confirm-table-sha SHA] [--out PREFIXO]
  python3 send_final_email.py --preview-to-owner [--confirm-table-sha SHA]
  python3 send_final_email.py --send [--confirm-table-sha SHA]
Entradas de fixture (SÓ com --dry-run, para QA offline): --state-file --standings-file
  --games-file --sofascore-file --sofascore-seasons-file --summaries-file --no-live
"""

import argparse
import hashlib
import html as _html
import itertools
import json
import os
import re
import sys
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "..", "shared", "scripts"))

import audit_scoring  # noqa: E402
import send_round_email as S  # noqa: E402  (transporte, destinatários, ledger atômico, ESPN)
import subject_policy as _subject_policy  # noqa: E402
from round_notification_ledger import (  # noqa: E402
    ROUND_STATE, RECIPIENT_STATE, CLAIMABLE_STATES, stable_hash, recipient_set_hash,
)

IDEMPOTENCY_KEY = "br2026:final-results:v1"
# Linha do job final na MESMA tabela do ledger de rodada (bolao_round_notif_jobs). round_number 0
# não colide com rodada nenhuma (1..38), e AtomicRoundLedgerRepo.list_by_prefix filtra por prefixo.
FINAL_JOB_ROUND_NUMBER = 0
LEASE_MS = 15 * 60 * 1000

SITE_URL = "https://www.ferrarilabs.com/bolao/br2026/"
ENTRY_FEE_CENTS = 500
PRIZE_PCTS = (70, 20, 10)          # % do pote para 1º, 2º, 3º — config.js prizes
TEAMS_IN_LEAGUE = 20
GAMES_PER_TEAM = 38
TOTAL_MATCHES = TEAMS_IN_LEAGUE * GAMES_PER_TEAM // 2

# Fronteiras em que a ORDEM entre dois clubes muda pontuação: posição exata no G4 (1-4) e no Z4
# (17-20), e entrada/saída de G4 (4|5), Sul-Americana 7-12 (6|7, 12|13) e Z4 (16|17).
SCORING_BOUNDARIES = ((1, 2), (2, 3), (3, 4), (4, 5), (6, 7), (12, 13), (16, 17),
                      (17, 18), (18, 19), (19, 20))

SOFASCORE_TOURNAMENT_ID = 325
SOFASCORE_SEASON_ID = 87678
SOFASCORE_STANDINGS_URL = (f"https://www.sofascore.com/api/v1/unique-tournament/"
                           f"{SOFASCORE_TOURNAMENT_ID}/season/{SOFASCORE_SEASON_ID}/standings/total")
SOFASCORE_SEASONS_URL = f"https://www.sofascore.com/api/v1/unique-tournament/{SOFASCORE_TOURNAMENT_ID}/seasons"
HTTP_HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
}

# Nome da Sofascore (normalizado: sem acento, minúsculo, só [a-z0-9]) -> nome canônico (ESPN/DATA).
SOFASCORE_ALIASES = {
    "athletico": "Athletico Paranaense", "athleticoparanaense": "Athletico Paranaense",
    "athleticopr": "Athletico Paranaense", "cap": "Athletico Paranaense",
    "atleticomineiro": "Atlético-MG", "atleticomg": "Atlético-MG", "galo": "Atlético-MG",
    "bragantino": "Red Bull Bragantino", "redbullbragantino": "Red Bull Bragantino",
    "rbbragantino": "Red Bull Bragantino",
    "vasco": "Vasco da Gama", "vascodagama": "Vasco da Gama", "crvascodagama": "Vasco da Gama",
    "clubedoremo": "Remo", "remo": "Remo",
    "botafogorj": "Botafogo", "botafogo": "Botafogo",
    "saopaulofc": "São Paulo", "saopaulo": "São Paulo",
    "gremio": "Grêmio", "vitoria": "Vitória", "ecvitoria": "Vitória",
    "sccorinthianspaulista": "Corinthians", "corinthians": "Corinthians",
    "internacional": "Internacional", "scinternacional": "Internacional",
}


class FinalAbort(Exception):
    def __init__(self, code, detail=""):
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


def _esc(value):
    return _html.escape("" if value is None else str(value), quote=True)


def _norm_key(name):
    s = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]", "", s.lower())


def usd(cents):
    return f"US$ {cents // 100}.{cents % 100:02d}"


# ── Fontes ─────────────────────────────────────────────────────────────────────────────────────
def load_data_teams():
    src = open(os.path.join(HERE, "..", "js", "data.js"), encoding="utf-8").read()
    bloco = re.search(r"teams:\s*\[(.*?)\]", src, re.S).group(1)
    return re.findall(r'"([^"]+)"', bloco)


def load_config_constants():
    src = open(os.path.join(HERE, "..", "js", "config.js"), encoding="utf-8").read()
    fee = int(re.search(r"entryFee:\s*(\d+)", src).group(1))
    pm = re.search(r"prizes:\s*\{\s*first:\s*([\d.]+),\s*second:\s*([\d.]+),\s*third:\s*([\d.]+)", src)
    prizes = tuple(round(float(x) * 100) for x in pm.groups())
    g4 = [int(x) for x in re.search(r"g4Exact:\s*\[([^\]]*)\]", src).group(1).split(",")]
    nums = {k: int(re.search(rf"{k}:\s*(\d+)", src).group(1)) for k in ("g4Group", "z4Exact", "z4Group", "sa6Hit")}
    return {"entryFee": fee, "prizes": prizes, "g4Exact": g4, **nums}


def _http_json(url):
    req = urllib.request.Request(url, headers=HTTP_HEADERS)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def parse_espn_standings(raw):
    """Classificação ESPN completa (com V/E/D/GP/GC), nomes já com o alias do site."""
    child = (raw.get("children") or [{}])[0]
    st = child.get("standings") or {}
    season = st.get("season")
    rows = []
    for e in st.get("entries") or []:
        stats = {s.get("name"): s.get("value") for s in (e.get("stats") or [])}
        name = (e.get("team") or {}).get("displayName", "")
        if not name:
            continue

        def n(k):
            v = stats.get(k)
            return int(v) if isinstance(v, (int, float)) else None
        rows.append({
            "name": S.TEAM_ALIASES.get(name, name), "rank": n("rank") or 99,
            "played": n("gamesPlayed"), "points": n("points"), "wins": n("wins"),
            "draws": n("ties"), "losses": n("losses"), "gf": n("pointsFor"), "ga": n("pointsAgainst"),
            "gd": n("pointDifferential"),
        })
    # Mesma ordenação do site (fetchStandings() em app.js): rank, saldo, gols pró, nome.
    rows.sort(key=lambda t: (t["rank"], -(t["gd"] or 0), -(t["gf"] or 0), t["name"]))
    return {"season": season, "rows": rows}


def parse_sofascore(standings_raw, seasons_raw):
    """[(nome canônico, pontos, jogos)] por posição — ou FinalAbort SECOND_SOURCE_*."""
    seasons = (seasons_raw or {}).get("seasons") or []
    alvo = next((s for s in seasons if s.get("id") == SOFASCORE_SEASON_ID), None)
    if not alvo or "2026" not in f"{alvo.get('year', '')} {alvo.get('name', '')}":
        raise FinalAbort("SECOND_SOURCE_UNAVAILABLE",
                         f"temporada {SOFASCORE_SEASON_ID} da Sofascore não confere como 2026 ({alvo})")
    tabelas = (standings_raw or {}).get("standings") or []
    if not tabelas:
        raise FinalAbort("SECOND_SOURCE_UNAVAILABLE", "Sofascore sem tabela")
    tab = tabelas[0]
    ut = ((tab.get("tournament") or {}).get("uniqueTournament") or {}).get("id")
    if ut not in (None, SOFASCORE_TOURNAMENT_ID):
        raise FinalAbort("SECOND_SOURCE_UNAVAILABLE", f"torneio inesperado na Sofascore: {ut}")
    out = []
    for row in sorted(tab.get("rows") or [], key=lambda r: r.get("position", 99)):
        team = row.get("team") or {}
        nome = None
        for cand in (team.get("name"), team.get("shortName"), team.get("slug")):
            k = _norm_key(cand)
            if k in SOFASCORE_ALIASES:
                nome = SOFASCORE_ALIASES[k]
                break
            for t in load_data_teams():
                if _norm_key(t) == k:
                    nome = t
                    break
            if nome:
                break
        if not nome:
            raise FinalAbort("SECOND_SOURCE_UNAVAILABLE",
                             f"time da Sofascore sem mapeamento: {team.get('name')!r}")
        out.append({"position": row.get("position"), "name": nome,
                    "points": row.get("points"), "played": row.get("matches")})
    return out


# ── (a) Temporada completa ───────────────────────────────────────────────────────────────────
def verify_season_complete(espn, season_games, data_teams):
    rows = espn["rows"]
    if espn.get("season") not in (None, 2026, "2026"):
        raise FinalAbort("ESPN_SEASON_MISMATCH", f"classificação ESPN é da temporada {espn.get('season')}")
    if len(rows) != TEAMS_IN_LEAGUE or {t["name"] for t in rows} != set(data_teams):
        raise FinalAbort("TEAMS_MISMATCH",
                         f"{len(rows)} times; fora de DATA.teams: "
                         f"{sorted({t['name'] for t in rows} ^ set(data_teams))}")
    sem_dado = [t["name"] for t in rows
                if any(not isinstance(t.get(k), int) for k in ("played", "points", "wins", "draws",
                                                               "losses", "gf", "ga", "gd"))]
    if sem_dado:
        raise FinalAbort("ESPN_STANDINGS_MALFORMED", f"estatística ausente na classificação: {sem_dado}")
    incompletos = [f"{t['name']}={t['played']}" for t in rows if t["played"] != GAMES_PER_TEAM]
    if incompletos:
        raise FinalAbort("SEASON_INCOMPLETE",
                         f"times sem {GAMES_PER_TEAM} jogos na classificação ESPN: {incompletos}")
    finais, adiados, abertos = [], [], []
    for g in season_games.values():
        if g["final"]:
            finais.append(g)
        elif g["postponed"]:
            adiados.append(g)
        else:
            abertos.append(g)
    if abertos:
        raise FinalAbort("SEASON_INCOMPLETE",
                         f"{len(abertos)} jogo(s) em andamento/agendado(s): "
                         f"{[(g['id'], g['home'], g['away'], g['statusName']) for g in abertos][:10]}")
    pares = {}
    for g in finais:
        pares.setdefault((g["home"], g["away"]), []).append(g["id"])
    for g in adiados:
        if not pares.get((g["home"], g["away"])):
            raise FinalAbort("POSTPONED_NOT_REPLAYED",
                             f"jogo adiado {g['id']} ({g['home']} x {g['away']}) sem rejogo final")
    esperado = {(h, a) for h in data_teams for a in data_teams if h != a}
    faltando = sorted(esperado - set(pares))
    duplicados = sorted(k for k, v in pares.items() if len(v) > 1)
    estranhos = sorted(set(pares) - esperado)
    if len(finais) != TOTAL_MATCHES or faltando or duplicados or estranhos:
        raise FinalAbort("SCHEDULE_INCONSISTENT",
                         f"{len(finais)} jogos finais (esperado {TOTAL_MATCHES}); faltando={faltando[:5]} "
                         f"duplicados={duplicados[:5]} fora_da_liga={estranhos[:5]}")
    return finais, adiados


def recompute_table(finais):
    tab = {}
    for g in finais:
        try:
            gh, ga = int(g["goalsHome"]), int(g["goalsAway"])
        except (TypeError, ValueError):
            raise FinalAbort("RESULTS_TABLE_MISMATCH", f"placar ilegível no jogo {g['id']}")
        for team, pro, contra in ((g["home"], gh, ga), (g["away"], ga, gh)):
            t = tab.setdefault(team, {"wins": 0, "draws": 0, "losses": 0, "gf": 0, "ga": 0})
            t["gf"] += pro
            t["ga"] += contra
            if pro > contra:
                t["wins"] += 1
            elif pro == contra:
                t["draws"] += 1
            else:
                t["losses"] += 1
    return tab


def verify_results_table(espn_rows, finais):
    """V/E/D/GP/GC recalculados == ESPN. Pontos != 3V+E (punição do STJD) vira nota que exige 2ª fonte."""
    tab = recompute_table(finais)
    diverg, ajustes = [], []
    for t in espn_rows:
        c = tab.get(t["name"], {})
        for k in ("wins", "draws", "losses", "gf", "ga"):
            if c.get(k) != t.get(k):
                diverg.append(f"{t['name']}.{k}: ESPN={t.get(k)} placares={c.get(k)}")
        if t.get("points") != 3 * c.get("wins", 0) + c.get("draws", 0):
            ajustes.append(f"{t['name']}: ESPN={t.get('points')} pts, 3V+E={3 * c.get('wins', 0) + c.get('draws', 0)}")
    if diverg:
        raise FinalAbort("RESULTS_TABLE_MISMATCH", "; ".join(diverg[:10]))
    return ajustes


def _h2h_points(a, b, finais):
    pa = pb = 0
    for g in finais:
        if {g["home"], g["away"]} != {a, b}:
            continue
        ga_, gb_ = (int(g["goalsHome"]), int(g["goalsAway"])) if g["home"] == a else (int(g["goalsAway"]), int(g["goalsHome"]))
        pa += 3 if ga_ > gb_ else 1 if ga_ == gb_ else 0
        pb += 3 if gb_ > ga_ else 1 if ga_ == gb_ else 0
    return pa, pb


def verify_order(espn_rows, finais):
    """Ordem ESPN coerente com os critérios computáveis da CBF; devolve empates não computáveis."""
    crit = lambda t: (t["points"], t["wins"], t["gd"], t["gf"])  # noqa: E731
    for i in range(len(espn_rows) - 1):
        a, b = espn_rows[i], espn_rows[i + 1]
        if crit(a) < crit(b):
            raise FinalAbort("ESPN_ORDER_INCONSISTENT",
                             f"{i + 1}º {a['name']} {crit(a)} abaixo de {i + 2}º {b['name']} {crit(b)} "
                             f"(pontos, vitórias, saldo, gols pró)")
    empates = []
    for (p, q) in SCORING_BOUNDARIES:
        a, b = espn_rows[p - 1], espn_rows[q - 1]
        if crit(a) == crit(b):
            ha, hb = _h2h_points(a["name"], b["name"], finais)
            empates.append({"boundary": f"{p}|{q}", "teams": [a["name"], b["name"]],
                            "criteria": list(crit(a)), "h2hPoints": [ha, hb],
                            "h2hAgreesWithEspn": ha >= hb})
    return empates


# ── Critérios de desempate da CBF, completos ─────────────────────────────────────────────────
#
# Ordem oficial (Regulamento Específico do Brasileirão Série A): pontos, vitórias, saldo de gols,
# gols pró, confronto direto (SÓ entre dois clubes), menos cartões vermelhos, menos cartões
# amarelos, sorteio. Os quatro primeiros vêm da classificação e são conferidos contra os 380
# placares; o confronto direto sai dos placares; os cartões saem do resumo de cada jogo na ESPN.
#
# CONTAGEM DE CARTÕES (decisão documentada, 2026-12-02): a CBF conta cartões vermelhos e amarelos
# recebidos; a expulsão conta UM vermelho. Contamos de DUAS formas a partir do resumo de cada jogo
# na ESPN: (1) eventos (`keyEvents`), em que o amarelo do jogador expulso no MESMO jogo não entra
# na conta de amarelos (segundo amarelo = vermelho); (2) o boxscore (`yellowCards`/`redCards`).
# MEDIDO em jogos reais: as duas formas NÃO batem jogo a jogo — o boxscore às vezes conta o
# amarelo anterior à expulsão (401841026, 401841276) e às vezes não (401840811, 401840995), e há
# expulsão no boxscore sem evento correspondente (401841155). Por isso a exigência é sobre o
# RESULTADO: as duas contagens têm de produzir a MESMA ordem entre os clubes empatados (e a mesma
# conclusão de empate). Se divergirem -> CARD_COUNT_DISAGREEMENT; se faltarem dados ->
# CARDS_UNAVAILABLE. Nesses dois casos a ÚNICA saída é o operador conferir a classificação final
# na CBF e passar --confirm-table-sha: o script testa as ordens possíveis do grupo empatado e só
# aceita a que reproduz exatamente o sha confirmado. A Sofascore (2ª fonte natural) responde 403 a
# cliente automatizado; todo empate em fronteira continua exigindo a confirmação independente da
# tabela final inteira (Sofascore ou --confirm-table-sha).
# Empate também nos amarelos nas DUAS contagens -> sorteio: NUNCA envia (TIEBREAK_REQUIRES_DRAW).
CBF_CRITERIA = ("PONTOS", "VITORIAS", "SALDO", "GOLS_PRO", "CONFRONTO_DIRETO",
                "CARTOES_VERMELHOS", "CARTOES_AMARELOS", "SORTEIO")


def card_counts_from_summary(summary, team):
    """{"events": (vermelhos, amarelos), "boxscore": (vermelhos, amarelos)} de UM jogo, UM clube."""
    al = lambda n: S.TEAM_ALIASES.get(n or "", n or "")  # noqa: E731
    box = None
    for t in ((summary.get("boxscore") or {}).get("teams") or []):
        if al((t.get("team") or {}).get("displayName")) == team:
            st = {s.get("name"): s.get("displayValue", s.get("value")) for s in (t.get("statistics") or [])}
            try:
                box = (int(float(st["redCards"])), int(float(st["yellowCards"])))
            except (KeyError, TypeError, ValueError):
                box = None
    ev = [k for k in (summary.get("keyEvents") or [])
          if al((k.get("team") or {}).get("displayName")) == team]

    def quem(k):
        ps = k.get("participants") or [{"athlete": a} for a in (k.get("athletesInvolved") or [])]
        return tuple(sorted((p.get("athlete") or {}).get("displayName") or "" for p in ps))

    def tipo(k):
        return f"{(k.get('type') or {}).get('text', '')} {(k.get('type') or {}).get('type', '')}".lower()
    vermelhos = [k for k in ev if "red card" in tipo(k) or "second yellow" in tipo(k)]
    expulsos = {quem(k) for k in vermelhos}
    amarelos = [k for k in ev if "yellow card" in tipo(k) and "second yellow" not in tipo(k)
                and "red card" not in tipo(k) and quem(k) not in expulsos]
    return {"events": (len(vermelhos), len(amarelos)), "boxscore": box}


def season_cards(team, finais, fetch_summary):
    """{"events": (V, A), "boxscore": (V, A)} da temporada de um clube (as duas contagens)."""
    tot = {"events": [0, 0], "boxscore": [0, 0]}
    for g in finais:
        if team not in (g["home"], g["away"]):
            continue
        try:
            summ = fetch_summary(g["id"])
        except Exception as exc:
            raise FinalAbort("CARDS_UNAVAILABLE", f"resumo do jogo {g['id']} indisponível ({type(exc).__name__})")
        c = card_counts_from_summary(summ or {}, team)
        if c["boxscore"] is None:
            raise FinalAbort("CARDS_UNAVAILABLE", f"jogo {g['id']}: {team} sem cartões no boxscore")
        for fonte in ("events", "boxscore"):
            for i in (0, 1):
                tot[fonte][i] += c[fonte][i]
    return {k: tuple(v) for k, v in tot.items()}


def _toca_fronteira(posicoes):
    s = set(posicoes)
    return any(p in s and q in s for p, q in SCORING_BOUNDARIES)


def _cards_order(grupo, cartoes, fonte, base_pos):
    """(ordem, pares empatados em fronteira) segundo UMA contagem."""
    ordem = sorted(grupo, key=lambda t: cartoes[t["name"]][fonte])   # estável: menos V, depois menos A
    empates = [(ordem[k]["name"], ordem[k + 1]["name"], base_pos + k, base_pos + k + 1)
               for k in range(len(ordem) - 1)
               if cartoes[ordem[k]["name"]][fonte] == cartoes[ordem[k + 1]["name"]][fonte]
               and _toca_fronteira([base_pos + k, base_pos + k + 1])]
    return ordem, empates


def resolve_cbf_order(rows, finais, fetch_summary, confirm_sha=None):
    """Ordem final pelos critérios COMPLETOS da CBF nos empates que afetam pontuação.

    Devolve (linhas na ordem resolvida, decisões). Empates fora de fronteira mantêm a ordem ESPN
    (não mudam pontuação). Sorteio necessário numa fronteira -> FinalAbort TIEBREAK_REQUIRES_DRAW.
    Cartões indisponíveis/divergentes -> FinalAbort, salvo ordem confirmada pelo operador (sha).
    """
    crit = lambda t: (t["points"], t["wins"], t["gd"], t["gf"])  # noqa: E731
    segmentos, decisoes, disputas, i = [], [], [], 0
    while i < len(rows):
        j = i
        while j < len(rows) and crit(rows[j]) == crit(rows[i]):
            j += 1
        grupo = rows[i:j]
        posicoes = list(range(i + 1, j + 1))
        if len(grupo) < 2 or not _toca_fronteira(posicoes):
            segmentos.append(grupo)
            i = j
            continue
        espn_ordem = [t["name"] for t in grupo]
        decidido_por, cartoes = None, {}
        if len(grupo) == 2:
            a, b = grupo
            ha, hb = _h2h_points(a["name"], b["name"], finais)
            if ha != hb:
                grupo = [a, b] if ha > hb else [b, a]
                decidido_por = "CONFRONTO_DIRETO"
        if decidido_por is None:
            try:
                cartoes = {t["name"]: season_cards(t["name"], finais, fetch_summary) for t in grupo}
                ord_ev, emp_ev = _cards_order(grupo, cartoes, "events", i + 1)
                ord_bx, emp_bx = _cards_order(grupo, cartoes, "boxscore", i + 1)
                if emp_ev and emp_bx and emp_ev == emp_bx:
                    x, y, p, q = emp_bx[0]
                    raise FinalAbort("TIEBREAK_REQUIRES_DRAW",
                                     f"{x} e {y} (posições {p}-{q}) empatados em todos os critérios até "
                                     f"cartões amarelos (V,A) eventos={cartoes[x]['events']}/{cartoes[y]['events']} "
                                     f"boxscore={cartoes[x]['boxscore']}/{cartoes[y]['boxscore']} — a CBF decide "
                                     f"por sorteio; a regra do bolão para este caso ainda não foi definida")
                if [t["name"] for t in ord_ev] != [t["name"] for t in ord_bx] or emp_ev or emp_bx:
                    raise FinalAbort("CARD_COUNT_DISAGREEMENT",
                                     f"posições {posicoes}: as duas contagens de cartões da ESPN levam a "
                                     f"ordens diferentes — " + "; ".join(
                                         f"{n}: eventos={c['events']} boxscore={c['boxscore']}"
                                         for n, c in cartoes.items()))
                if confirm_sha:
                    # A contagem OFICIAL de cartões é a da CBF, e ela difere da ESPN (medido em
                    # 2026-12-02 na tabela da CBF: Grêmio 10V/96A e Mirassol 10V/95A, contra 6-7V e
                    # 90-97A nas contagens da ESPN). Com a tabela da CBF conferida pelo operador, a
                    # ordem dos clubes separados SÓ pelos cartões é a que reproduz o sha confirmado,
                    # mesmo quando as duas contagens da ESPN concordam entre si.
                    raise FinalAbort("CARDS_CBF_CONFIRMATION",
                                     f"posições {posicoes}: ordem decidida nos cartões — vale a da CBF")
                grupo = ord_bx
                reds = [cartoes[t["name"]]["boxscore"][0] for t in grupo]
                reds_ev = [cartoes[t["name"]]["events"][0] for t in grupo]
                decidido_por = ("CARTOES_VERMELHOS" if len(set(reds)) == len(reds)
                                and len(set(reds_ev)) == len(reds_ev) else "CARTOES_AMARELOS")
            except FinalAbort as fa:
                if fa.code == "TIEBREAK_REQUIRES_DRAW" or not confirm_sha:
                    raise
                disputas.append((len(segmentos), fa))
                decidido_por = "CONFIRMADO_PELO_OPERADOR_CBF"
        decisoes.append({"positions": posicoes, "teams": [t["name"] for t in grupo],
                         "criteria": list(crit(grupo[0])), "decidedBy": decidido_por,
                         "cards": {k: {f: list(v) for f, v in c.items()} for k, c in cartoes.items()},
                         "espnOrder": espn_ordem, "espnAgrees": espn_ordem == [t["name"] for t in grupo]})
        segmentos.append(grupo)
        i = j

    if disputas:
        # Só a ordem que reproduz EXATAMENTE o sha confirmado pelo operador (conferido na CBF).
        alvo = confirm_sha.strip().lower()
        escolhas = [list(itertools.permutations(segmentos[k])) for k, _ in disputas]
        for combo in itertools.product(*escolhas):
            tentativa = list(segmentos)
            for (k, _), perm in zip(disputas, combo):
                tentativa[k] = list(perm)
            ordem = [t for seg in tentativa for t in seg]
            if table_sha([t["name"] for t in ordem]) == alvo:
                for d in decisoes:
                    if d["decidedBy"] == "CONFIRMADO_PELO_OPERADOR_CBF":
                        d["teams"] = [t["name"] for t in ordem[d["positions"][0] - 1:d["positions"][-1]]]
                        d["espnAgrees"] = d["teams"] == d["espnOrder"]
                return ordem, decisoes
        primeiro = disputas[0][1]
        raise FinalAbort(primeiro.code, primeiro.detail + " — e --confirm-table-sha não corresponde a "
                                                          "nenhuma ordem possível dos clubes empatados")
    return [t for seg in segmentos for t in seg], decisoes


def fetch_espn_summary(event_id):
    return S._espn_get(f"https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/summary?event={event_id}")


def table_sha(names):
    return hashlib.sha256("|".join(names).encode("utf-8")).hexdigest()


# ── (b) Segunda fonte ────────────────────────────────────────────────────────────────────────
def verify_second_source(espn_rows, sofascore, sofascore_error, confirm_sha):
    nomes = [t["name"] for t in espn_rows]
    sha = table_sha(nomes)
    if sofascore is not None:
        problemas = []
        if len(sofascore) != TEAMS_IN_LEAGUE:
            problemas.append(f"Sofascore com {len(sofascore)} times")
        for i, (e, s) in enumerate(zip(espn_rows, sofascore)):
            if e["name"] != s["name"] or e["points"] != s["points"] or e["played"] != s["played"]:
                problemas.append(f"{i + 1}º ESPN={e['name']}/{e['points']}pts/{e['played']}j "
                                 f"Sofascore={s['name']}/{s['points']}pts/{s['played']}j")
        if problemas:
            raise FinalAbort("SECOND_SOURCE_DISAGREES", "; ".join(problemas[:10]))
        return {"method": "SOFASCORE", "tableSha": sha}
    if confirm_sha:
        if confirm_sha.strip().lower() != sha:
            raise FinalAbort("CONFIRMED_TABLE_SHA_MISMATCH",
                             f"--confirm-table-sha não confere com a ordem ESPN atual ({sha})")
        return {"method": "OPERATOR_CONFIRMED_CBF", "tableSha": sha}
    raise FinalAbort("SECOND_SOURCE_UNAVAILABLE",
                     f"{sofascore_error}. Confira a tabela da CBF e, se idêntica, rode com "
                     f"--confirm-table-sha {sha}")


# ── (d) Entradas, pontuação e prêmios ────────────────────────────────────────────────────────
def validate_entries(state, data_teams):
    deleted = set(state.get("deletedIds") or [])
    entries = [e for e in (state.get("entries") or [])
               if e.get("id") not in deleted and not (e.get("diagnostics") or {}).get("demo")]
    ids = [e.get("id") for e in entries]
    if len(ids) != len(set(ids)) or any(not i for i in ids):
        raise FinalAbort("DUPLICATE_ENTRY_IDS", "id de entrada vazio ou repetido")
    if not entries:
        raise FinalAbort("NO_ENTRIES", "nenhuma entrada válida")
    teams = set(data_teams)
    invalidas = []
    for e in entries:
        p = e.get("picks") or {}
        g4, z4, sa6 = list(p.get("g4") or []), list(p.get("z4") or []), list(p.get("sa6") or [])
        erros = []
        if len(g4) != 4 or len(z4) != 4 or len(sa6) != 6:
            erros.append("tamanho")
        todos = g4 + z4 + sa6
        if any(not t for t in todos):
            erros.append("vazio")
        if any(t and t not in teams for t in todos):
            erros.append("time desconhecido")
        if len(set(todos)) != len(todos):
            erros.append("repetido/sobreposto")
        if not str(e.get("entryName") or "").strip():
            erros.append("sem nome")
        if erros:
            invalidas.append(f"{e.get('id')}: {', '.join(erros)}")
    if invalidas:
        raise FinalAbort("INVALID_PICKS", "; ".join(invalidas))
    return entries


def _independent_score(entry, table_names, cfg):
    """2ª implementação, escrita a partir das REGRAS (posição do time na tabela), não do código.

    Pontos por palpite: G4 posição i (0-3) — time terminou exatamente em i -> g4Exact[i]; terminou
    no G4 em outra posição -> g4Group. Z4 posição i — time terminou em 17+i -> z4Exact; no Z4 em
    outra -> z4Group. Sul-Americana — cada time escolhido que terminou entre 7º e 12º -> sa6Hit.
    """
    pos = {name: i + 1 for i, name in enumerate(table_names)}
    p = entry["picks"]
    total = sa6_hits = g4_exact = z4_exact = 0
    for i, t in enumerate(p["g4"]):
        if pos[t] == i + 1:
            total += cfg["g4Exact"][i]
            g4_exact += 1
        elif pos[t] <= 4:
            total += cfg["g4Group"]
    for i, t in enumerate(p["z4"]):
        if pos[t] == 17 + i:
            total += cfg["z4Exact"]
            z4_exact += 1
        elif pos[t] >= 17:
            total += cfg["z4Group"]
    for t in p["sa6"]:
        if 7 <= pos[t] <= 12:
            total += cfg["sa6Hit"]
            sa6_hits += 1
    return {"total": total, "sa6": sa6_hits, "g4": g4_exact, "z4": z4_exact}


def score_and_rank(entries, table_names, cfg):
    g4, sa6, z4 = table_names[0:4], table_names[6:12], table_names[16:20]
    primary = S.rank_entries(entries, g4, z4, sa6)  # == app.js rankEntries()
    indep = {e["id"]: _independent_score(e, table_names, cfg) for e in entries}
    # Rank independente: posição = 1 + quantas entradas têm chave de desempate estritamente melhor.
    chave = {i: (v["total"], v["sa6"], v["g4"], v["z4"]) for i, v in indep.items()}
    indep_rank = {i: 1 + sum(1 for k in chave.values() if k > chave[i]) for i in chave}
    problemas = []
    for r in primary:
        eid = r["entry"]["id"]
        prim = (r["total"], S.count_sa6_hits(r["entry"], sa6), S.count_exact(r["entry"], g4, "g4"),
                S.count_exact(r["entry"], z4, "z4"))
        if prim != chave[eid] or r["rank"] != indep_rank[eid]:
            problemas.append(f"{eid}: primária={prim}/rank {r['rank']} independente={chave[eid]}/rank {indep_rank[eid]}")
    if problemas:
        raise FinalAbort("SCORING_CROSSCHECK_MISMATCH", "; ".join(problemas))
    ranked = [{"entry": r["entry"], "total": r["total"], "rank": r["rank"],
               "key": chave[r["entry"]["id"]]} for r in primary]
    return ranked, {"g4": g4, "sa6": sa6, "z4": z4}


def verify_official_results(state, zones):
    """Se o admin travou resultado oficial (s.results.locked), o site pontua por ELE."""
    res = state.get("results") or {}
    if res.get("locked") and res.get("g4") and res.get("z4"):
        if list(res["g4"]) != zones["g4"] or list(res["z4"]) != zones["z4"] or \
                list(res.get("sa6") or []) != zones["sa6"]:
            raise FinalAbort("OFFICIAL_RESULTS_MISMATCH",
                             "resultado oficial travado no site difere da tabela final verificada")
        return True
    return False


def compute_prizes(ranked, state):
    """Prêmios entre as entradas PAGAS. Empate completo divide a soma das posições ocupadas."""
    paid = state.get("paid") or {}
    pagos = [r for r in ranked if paid.get(r["entry"]["id"])]
    pot = len(pagos) * ENTRY_FEE_CENTS
    if not pot:
        raise FinalAbort("NO_PAID_ENTRIES", "nenhuma entrada paga — pote zero")
    premios = [pot * pct // 100 for pct in PRIZE_PCTS]
    premios[0] += pot - sum(premios)            # centavo de arredondamento do pote vai ao 1º
    payouts, pos, distribuido, sobra = [], 1, 0, 0
    i = 0
    while i < len(pagos):
        j = i
        while j < len(pagos) and pagos[j]["key"] == pagos[i]["key"]:
            j += 1
        grupo = pagos[i:j]
        ocupadas = range(pos, pos + len(grupo))
        soma = sum(premios[p - 1] for p in ocupadas if p <= len(premios))
        if soma:
            cada = soma // len(grupo)
            sobra += soma - cada * len(grupo)
            for r in grupo:
                payouts.append({"entryId": r["entry"]["id"], "entryName": r["entry"].get("entryName", ""),
                                "position": pos, "points": r["total"], "amountCents": cada,
                                "tied": len(grupo) > 1, "tiedWith": len(grupo)})
                distribuido += cada
        pos += len(grupo)
        i = j
    if distribuido + sobra != pot:
        raise FinalAbort("PRIZE_ARITHMETIC", f"distribuído {distribuido} + sobra {sobra} != pote {pot}")
    return {"potCents": pot, "paidCount": len(pagos), "unpaid": [r["entry"]["id"] for r in ranked
                                                                  if not paid.get(r["entry"]["id"])],
            "payouts": payouts, "remainderCents": sobra}


def build_recipients(entries):
    """{email_lower: {"addr", "entryIds"}}; e-mail ausente/inválido -> lista de ids sem endereço."""
    por_email, faltando = {}, []
    for e in entries:
        addr = (e.get("participantEmail") or "").strip().rstrip(",").strip()
        if "@" not in addr or "." not in addr.split("@")[-1]:
            faltando.append(e["id"])
            continue
        por_email.setdefault(addr.lower(), {"addr": addr, "entryIds": []})["entryIds"].append(e["id"])
    return por_email, faltando


# ── Conteúdo (layout da Copa: send_result_email.py build_html()/build_podium_html()) ─────────
MEDAL = {1: "🥇", 2: "🥈", 3: "🥉"}
LABEL = {1: "Campeão", 2: "Vice-campeão", 3: "3º lugar"}


def pts_color(pts):
    return "#16a34a" if pts > 0 else "#9ca3af"


def build_podium_html(prizes):
    cards = ""
    for p in prizes["payouts"]:
        rotulo = LABEL.get(p["position"], f"{p['position']}º lugar")
        nota = (f'<div style="font-size:11px;color:#9ca3af;margin-top:4px">Empate entre {p["tiedWith"]} '
                f'— prêmio dividido entre os empatados</div>') if p["tied"] else ""
        cards += f"""<div style="background:white;border:1px solid #e2e8f0;border-radius:12px;padding:16px;text-align:center">
      <div style="font-size:30px;line-height:1;margin-bottom:6px">{MEDAL.get(p['position'], '🏅')}</div>
      <div style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.06em;color:#6b7280;margin-bottom:4px">{_esc(rotulo)}</div>
      <div style="font-size:15px;font-weight:700;margin-bottom:4px;color:#111827">{_esc(p['entryName'])}</div>
      <div style="font-size:12px;color:#374151;margin-bottom:4px">{_esc(p['points'])} pts</div>
      <div style="font-size:22px;font-weight:900;color:#16a34a">{_esc(usd(p['amountCents']))}</div>
      {nota}
    </div>"""
    return f"""
  <div style="background:linear-gradient(135deg,#78350f,#451a03);border:2px solid #f59e0b;border-radius:14px;padding:22px 18px;margin-bottom:22px;text-align:center">
    <div style="font-size:20px;font-weight:900;color:white;margin-bottom:16px">🏆 Resultado Final do Bolão!</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px">
      {cards}
    </div>
    <div style="font-size:13px;color:#fde68a;margin-bottom:14px">
      Parabéns aos vencedores! Obrigado a todos que participaram — foi um prazer acompanhar o Brasileirão com vocês.
    </div>
    <div style="font-size:11px;color:#fbbf24">Pote total: {_esc(usd(prizes['potCents']))} ({_esc(prizes['paidCount'])} entradas pagas × {_esc(usd(ENTRY_FEE_CENTS))}) · 70% / 20% / 10%</div>
  </div>
"""


def build_html(ranked, espn_rows, prizes, personal=None):
    thead_style = 'style="background:#f1f5f9"'
    th = 'style="padding:8px 10px;text-align:left;font-weight:600;color:#374151"'
    tbl = ('style="width:100%;border-collapse:collapse;background:white;border:1px solid #e2e8f0;'
           'border-radius:8px;overflow:hidden;font-size:13px;margin-bottom:20px"')

    ranking_rows = ""
    for r in ranked:
        medal = MEDAL.get(r["rank"], f"{r['rank']}.")
        bg = "#fffbe6" if r["rank"] <= 3 else "white"
        ranking_rows += (f'<tr style="background:{bg}"><td style="padding:7px 10px;text-align:center">{_esc(medal)}</td>'
                         f'<td style="padding:7px 10px">{_esc(r["entry"].get("entryName", ""))}</td>'
                         f'<td style="padding:7px 10px;text-align:center;font-weight:700;color:{pts_color(r["total"])}">'
                         f'{_esc(r["total"])}</td></tr>')

    zona = lambda p: ("G4", "#dcfce7") if p <= 4 else ("Sul-Americana", "#fef3c7") if 7 <= p <= 12 \
        else ("Z4", "#fee2e2") if p >= 17 else ("", "white")  # noqa: E731
    tabela_rows = ""
    for i, t in enumerate(espn_rows):
        p = i + 1
        nome_zona, bg = zona(p)
        tabela_rows += (f'<tr style="background:{bg}"><td style="padding:6px 10px;text-align:center">{p}</td>'
                        f'<td style="padding:6px 10px">{_esc(t["name"])}</td>'
                        f'<td style="padding:6px 10px;text-align:center;font-weight:700">{_esc(t["points"])}</td>'
                        f'<td style="padding:6px 10px;text-align:center">{_esc(t["wins"])}</td>'
                        f'<td style="padding:6px 10px;text-align:center">{_esc(t["gd"])}</td>'
                        f'<td style="padding:6px 10px;font-size:11px;color:#6b7280">{_esc(nome_zona)}</td></tr>')

    pessoal = ""
    if personal:
        linhas = "<br>".join(f'<b>{_esc(r["entry"].get("entryName", ""))}</b>: {_esc(r["rank"])}º lugar — '
                             f'{_esc(r["total"])} pts' for r in personal)
        pessoal = f"""<div style="background:white;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Sua classificação final</div>
      <div style="font-size:15px">{linhas}</div>
    </div>"""

    return f"""
<div style="font-family:sans-serif;max-width:620px;margin:0 auto;color:#1a1a1a">

  <div style="background:linear-gradient(135deg,#1d4ed8,#1e40af);color:white;padding:24px;border-radius:12px 12px 0 0;text-align:center">
    <div style="font-size:26px;font-weight:700;margin-bottom:4px">🏆 Bolão do Ferrari — Brasileirão 2026</div>
    <div style="opacity:.8;font-size:13px">Resultado final · Brasileirão encerrado</div>
  </div>

  <div style="background:#f8fafc;padding:20px 24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px">
{build_podium_html(prizes)}
    {pessoal}
    <div style="font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">🏅 Ranking final do bolão</div>
    <table {tbl}>
      <thead><tr {thead_style}><th {th} style="text-align:center">#</th><th {th}>Entrada</th><th {th} style="text-align:center">Total</th></tr></thead>
      <tbody>{ranking_rows}</tbody>
    </table>
    <div style="font-size:11px;color:#9ca3af;margin-top:-14px;margin-bottom:20px">
      Desempate: pontos, depois mais acertos da Sul-Americana, depois mais posições exatas do G4, depois do Z4.
      Persistindo o empate, os empatados dividem igualmente a soma dos prêmios das posições que ocupam juntos.
    </div>

    <div style="font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">📋 Classificação final do Brasileirão 2026</div>
    <table {tbl}>
      <thead><tr {thead_style}><th {th} style="text-align:center">#</th><th {th}>Time</th><th {th} style="text-align:center">Pts</th><th {th} style="text-align:center">V</th><th {th} style="text-align:center">SG</th><th {th}>Zona</th></tr></thead>
      <tbody>{tabela_rows}</tbody>
    </table>

    <div style="background:white;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px;font-size:13px;color:#374151">
      💵 <b>Pagamento dos prêmios:</b> o organizador do bolão faz o pagamento diretamente aos vencedores.
    </div>

    <div style="height:1px;background:#e2e8f0;margin:20px 0"></div>
    <div style="text-align:center;font-size:12px;color:#9ca3af">
      <a href="{SITE_URL}" style="color:#1d4ed8;text-decoration:none">www.ferrarilabs.com/bolao/br2026/</a>
      &nbsp;·&nbsp; Bolão do Ferrari · Brasileirão 2026
    </div>
  </div>
</div>
"""


def build_text(ranked, espn_rows, prizes):
    out = ["BOLÃO DO FERRARI — BRASILEIRÃO 2026 — RESULTADO FINAL", ""]
    for p in prizes["payouts"]:
        empate = f" (empate entre {p['tiedWith']}, prêmio dividido)" if p["tied"] else ""
        out.append(f"{LABEL.get(p['position'], str(p['position']) + 'º')}: {p['entryName']} — "
                   f"{p['points']} pts — {usd(p['amountCents'])}{empate}")
    out += ["", f"Pote: {usd(prizes['potCents'])} ({prizes['paidCount']} entradas pagas) · 70/20/10", "",
            "RANKING FINAL"]
    out += [f"{r['rank']:>2}. {r['entry'].get('entryName', '')} — {r['total']} pts" for r in ranked]
    out += ["", "CLASSIFICAÇÃO FINAL DO BRASILEIRÃO"]
    out += [f"{i + 1:>2}. {t['name']} — {t['points']} pts ({t['wins']}V, SG {t['gd']})" for i, t in enumerate(espn_rows)]
    out += ["", "Pagamento: o organizador do bolão paga os vencedores diretamente.", SITE_URL]
    return "\n".join(out)


SUBJECT = _subject_policy.assunto("FUTEBOL_RESULTADO_FINAL_CAMPEAO",
                                  "Bolão Brasileirão 2026 — resultado final e vencedores")


# ── Verificação completa ──────────────────────────────────────────────────────────────────────
def verify_and_compute(state, espn, season_games, sofascore=None, sofascore_error=None,
                       confirm_sha=None, fetch_summary=None):
    """Roda TODAS as verificações. Devolve o relatório completo ou levanta FinalAbort."""
    ok, _ = audit_scoring.run_static_audit(verbose=False)
    ok2, why = S._self_check_rank_entries()
    if not (ok and ok2):
        raise FinalAbort("SELF_AUDIT_FAILED", why or "audit_scoring.py falhou")
    cfg = load_config_constants()
    esperado = {"entryFee": ENTRY_FEE_CENTS // 100, "prizes": PRIZE_PCTS,
                "g4Exact": audit_scoring.G4_EXACT, "g4Group": audit_scoring.G4_GROUP,
                "z4Exact": audit_scoring.Z4_EXACT, "z4Group": audit_scoring.Z4_GROUP,
                "sa6Hit": audit_scoring.SA6_HIT}
    if cfg != esperado:
        raise FinalAbort("CONFIG_DRIFT", f"config.js={cfg} script={esperado}")
    data_teams = load_data_teams()

    rows = espn["rows"]
    finais, adiados = verify_season_complete(espn, season_games, data_teams)
    ajustes = verify_results_table(rows, finais)
    empates = verify_order(rows, finais)
    # Critérios 5-8 da CBF (confronto direto, vermelhos, amarelos, sorteio) nos empates que mudam
    # pontuação. A tabela verificada daqui em diante é a ordem RESOLVIDA, não a ordem crua da ESPN.
    def _sem_resumo(event_id):
        raise RuntimeError("nenhuma fonte de resumo de jogo configurada")
    rows, desempates = resolve_cbf_order(rows, finais, fetch_summary or _sem_resumo, confirm_sha)
    segunda = verify_second_source(rows, sofascore, sofascore_error, confirm_sha)
    if (ajustes or empates) and segunda["method"] not in ("SOFASCORE", "OPERATOR_CONFIRMED_CBF"):
        raise FinalAbort("UNRESOLVED_TIE", "empate/ajuste sem confirmação independente")

    names = [t["name"] for t in rows]
    entries = validate_entries(state, data_teams)
    ranked, zones = score_and_rank(entries, names, cfg)
    official_locked = verify_official_results(state, zones)
    prizes = compute_prizes(ranked, state)
    recipients, faltando = build_recipients(entries)
    return {
        "tableSha": segunda["tableSha"], "secondSource": segunda["method"],
        "table": names, "espnRows": rows, "pointsAdjustments": ajustes, "unresolvedTies": empates,
        "cbfTiebreaks": desempates,
        "postponedReplayed": [g["id"] for g in adiados], "finalMatches": len(finais),
        "entries": entries, "ranked": ranked, "zones": zones, "officialResultsLocked": official_locked,
        "prizes": prizes, "recipients": recipients, "recipientsMissing": faltando,
    }


def print_summary(rep):
    print("\n══ RESUMO DA VERIFICAÇÃO ══")
    print(f"  jogos finais: {rep['finalMatches']}  adiados rejogados: {rep['postponedReplayed']}")
    print(f"  2ª fonte: {rep['secondSource']}  tableSha: {rep['tableSha']}")
    print(f"  ajustes de pontos (STJD): {rep['pointsAdjustments'] or 'nenhum'}")
    print(f"  empates sem critério computável em fronteira de pontuação: {rep['unresolvedTies'] or 'nenhum'}")
    for d in rep["cbfTiebreaks"]:
        print(f"  DESEMPATE CBF posições {d['positions']}: {d['teams']} decidido por {d['decidedBy']}"
              f" cartões(V,A)={d['cards'] or '-'}" + ("" if d["espnAgrees"] else f" — ESPN DIVERGIA: {d['espnOrder']}"))
    print(f"  G4={rep['zones']['g4']}\n  SA(7-12)={rep['zones']['sa6']}\n  Z4={rep['zones']['z4']}")
    print(f"  pote: {usd(rep['prizes']['potCents'])} ({rep['prizes']['paidCount']} pagas); "
          f"não pagas: {len(rep['prizes']['unpaid'])}; sobra de arredondamento: {rep['prizes']['remainderCents']}c")
    for p in rep["prizes"]["payouts"]:
        print(f"  PRÊMIO {p['position']}º {p['entryName']} {p['points']} pts -> {usd(p['amountCents'])}"
              + (" (empate)" if p["tied"] else ""))
    print("  ranking:")
    for r in rep["ranked"]:
        print(f"    {r['rank']:>2}. {r['entry'].get('entryName', '')} — {r['total']} pts {r['key']}")
    print(f"  destinatários: {len(rep['recipients'])} endereço(s); entradas sem e-mail válido: "
          f"{len(rep['recipientsMissing'])}")


# ── Ledger do envio final ─────────────────────────────────────────────────────────────────────
class FinalLedger:
    """Mesma semântica de RoundLedger (round_notification_ledger.py), chave fixa do e-mail final.

    AT_MOST_ONCE_UNTIL_ACCEPT: SENT e NEEDS_MANUAL_REVIEW nunca reenviam; SENDING de uma execução
    morta vira UNCERTAIN (revisão humana), nunca "reenviar por via das dúvidas".
    """

    def __init__(self, repo, now_ms):
        self.repo = repo
        self.now = now_ms

    def get(self):
        return self.repo.get(IDEMPOTENCY_KEY)

    def recover_expired(self):
        rec = self.get()
        if not rec or rec.get("state") not in (ROUND_STATE["CLAIMED"], ROUND_STATE["SENDING"]):
            return rec
        if rec.get("leaseUntil") and rec["leaseUntil"] > self.now():
            return rec
        morreu = rec["state"] == ROUND_STATE["SENDING"]
        recipients = [dict(r, state=RECIPIENT_STATE["UNCERTAIN"])
                      if morreu and r["state"] == RECIPIENT_STATE["SENDING"] else r
                      for r in rec["recipients"]]
        nxt = dict(rec, recipients=recipients, claimedBy=None, leaseUntil=None, updatedAt=self.now(),
                   state=ROUND_STATE["NEEDS_MANUAL_REVIEW"] if morreu else ROUND_STATE["READY"])
        self.repo.put(IDEMPOTENCY_KEY, nxt)
        return nxt

    def ensure(self, refs, content_hash, table_hash):
        rsh = recipient_set_hash(refs)
        rec = self.get()
        if rec:
            st = rec.get("state")
            if st in (ROUND_STATE["SENT"], ROUND_STATE["NEEDS_MANUAL_REVIEW"]):
                raise FinalAbort("ALREADY_SENT" if st == ROUND_STATE["SENT"] else "NEEDS_MANUAL_REVIEW",
                                 f"job final já em {st} — nada a enviar")
            if st not in CLAIMABLE_STATES:
                raise FinalAbort("IN_PROGRESS", f"job final em {st} com lease ativo")
            mudou = (rec.get("contentHash") != content_hash or rec.get("recipientSetHash") != rsh
                     or rec.get("fixtureSetHash") != table_hash)
            algum_aceito = any(r["state"] == RECIPIENT_STATE["ACCEPTED"] for r in rec["recipients"])
            if mudou and algum_aceito:
                raise FinalAbort("CONTENT_CHANGED_AFTER_PARTIAL_SEND",
                                 "conteúdo/destinatários mudaram depois de entrega parcial — revisão humana")
            if mudou:
                rec = dict(rec, contentHash=content_hash, recipientSetHash=rsh, fixtureSetHash=table_hash,
                           expectedRecipientCount=len(refs), resolvedRecipientCount=len(refs),
                           recipients=[{"entryRef": r, "state": RECIPIENT_STATE["PENDING"],
                                        "providerMessageId": None, "lastError": None} for r in refs],
                           updatedAt=self.now())
                self.repo.put(IDEMPOTENCY_KEY, rec)
            return rec
        rec = {"schemaVersion": 1, "idempotencyKey": IDEMPOTENCY_KEY, "roundNumber": FINAL_JOB_ROUND_NUMBER,
               "state": ROUND_STATE["READY"], "expectedRecipientCount": len(refs),
               "resolvedRecipientCount": len(refs), "contentHash": content_hash,
               "recipientSetHash": rsh, "fixtureSetHash": table_hash,
               "recipients": [{"entryRef": r, "state": RECIPIENT_STATE["PENDING"],
                               "providerMessageId": None, "lastError": None} for r in refs],
               "attemptCount": 0, "claimedBy": None, "leaseUntil": None,
               "createdAt": self.now(), "updatedAt": self.now(), "sentAt": None}
        self.repo.put(IDEMPOTENCY_KEY, rec)
        return rec

    def claim(self, owner):
        return self.repo.claim_atomic(IDEMPOTENCY_KEY, owner, self.now() + LEASE_MS, self.now())

    def _update(self, **changes):
        rec = self.get()
        nxt = dict(rec, updatedAt=self.now(), **changes)
        self.repo.put(IDEMPOTENCY_KEY, nxt)
        return nxt

    def mark_sending(self):
        rec = self.get()
        return self._update(state=ROUND_STATE["SENDING"], attemptCount=rec["attemptCount"] + 1)

    def record(self, ref, state, provider_message_id=None, error=None):
        rec = self.get()
        recipients = [dict(r, state=state, providerMessageId=provider_message_id, lastError=error)
                      if r["entryRef"] == ref else r for r in rec["recipients"]]
        return self._update(recipients=recipients)

    def settle(self):
        rec = self.get()
        total = len(rec["recipients"])
        aceitos = sum(1 for r in rec["recipients"] if r["state"] == RECIPIENT_STATE["ACCEPTED"])
        incertos = sum(1 for r in rec["recipients"] if r["state"] == RECIPIENT_STATE["UNCERTAIN"])
        if incertos:
            st = ROUND_STATE["NEEDS_MANUAL_REVIEW"]
        elif aceitos == total and total:
            st = ROUND_STATE["SENT"]
        elif aceitos:
            st = ROUND_STATE["PARTIAL"]
        else:
            st = ROUND_STATE["FAILED"]
        return self._update(state=st, claimedBy=None, leaseUntil=None,
                            sentAt=self.now() if st == ROUND_STATE["SENT"] else rec.get("sentAt"))


def recipient_ref(entry_ids):
    """Referência opaca do destinatário no ledger: ids de entrada, NUNCA o endereço."""
    return "+".join(sorted(entry_ids))


def _personal(rep, entry_ids):
    return [r for r in rep["ranked"] if r["entry"]["id"] in entry_ids]


def send_all(rep, now_ms=None):
    """Envio real para todos. Toda trava ANTES da primeira escrita no ledger."""
    now_ms = now_ms or (lambda: int(datetime.now(timezone.utc).timestamp() * 1000))
    if rep["recipientsMissing"]:
        raise FinalAbort("RECIPIENT_SET_INCOMPLETE",
                         f"{len(rep['recipientsMissing'])} entrada(s) sem e-mail válido: {rep['recipientsMissing']}")
    if S._TRANSPORT is None:
        permitido, why = S.real_send_allowed()
        if not permitido:
            raise FinalAbort("TRANSPORT_BLOCKED", why)
    ok, why = S.atomic_ledger_available()
    if not ok:
        raise FinalAbort("LEDGER_UNAVAILABLE", why)

    base_html = build_html(rep["ranked"], rep["espnRows"], rep["prizes"])
    content_hash = stable_hash(base_html)
    alvos = {recipient_ref(v["entryIds"]): v for v in rep["recipients"].values()}
    ledger = FinalLedger(S.AtomicRoundLedgerRepo(), now_ms)
    ledger.recover_expired()
    ledger.ensure(sorted(alvos), content_hash, rep["tableSha"])
    if not ledger.claim(f"gh-actions-{os.environ.get('GITHUB_RUN_ID', 'local')}"):
        raise FinalAbort("ALREADY_CLAIMED", "reserva atômica recusada (outra execução ou estado terminal)")
    rec = ledger.mark_sending()

    estado = {r["entryRef"]: r["state"] for r in rec["recipients"]}
    calls = aceitos = falhas = incertos = 0
    for ref, dest in sorted(alvos.items()):
        if estado.get(ref) not in (RECIPIENT_STATE["PENDING"], RECIPIENT_STATE["FAILED"]):
            continue
        html = build_html(rep["ranked"], rep["espnRows"], rep["prizes"], _personal(rep, dest["entryIds"]))
        ledger.record(ref, RECIPIENT_STATE["SENDING"])
        try:
            saida = S.send_email(dest["addr"], SUBJECT, html)
        except Exception as exc:  # depois do POST: desfecho desconhecido
            calls += 1
            incertos += 1
            ledger.record(ref, RECIPIENT_STATE["UNCERTAIN"], error=f"{type(exc).__name__}: {str(exc)[:120]}")
            print(f"    ? entry:{ref}: INCERTO ({type(exc).__name__})")
            continue
        if isinstance(saida, tuple) and saida[0] is False:
            falhas += 1
            ledger.record(ref, RECIPIENT_STATE["FAILED"], error=str(saida[1])[:160])
            continue
        calls += 1
        status = saida[0] if isinstance(saida, tuple) else saida
        if isinstance(status, int) and 200 <= status < 300:
            aceitos += 1
            ledger.record(ref, RECIPIENT_STATE["ACCEPTED"], provider_message_id=str(status))
            print(f"    ✓ entry:{ref}")
        else:
            falhas += 1
            ledger.record(ref, RECIPIENT_STATE["FAILED"], error=f"HTTP {status}")
            print(f"    ✗ entry:{ref}: HTTP {status}")
    final = ledger.settle()
    print(f"\nFINAL_EMAIL_RUN key={IDEMPOTENCY_KEY} targeted={len(alvos)} providerCalls={calls} "
          f"accepted={aceitos} failed={falhas} uncertain={incertos} status={final['state']}")
    return {"state": final["state"], "providerCalls": calls, "accepted": aceitos,
            "failed": falhas, "uncertain": incertos}


def owner_entry_ids(rep):
    alvo = S.ADMIN_EMAIL.strip().lower()
    ids = [e["id"] for e in rep["entries"] if (e.get("participantEmail") or "").strip().lower() == alvo]
    if not ids:
        ids = [e["id"] for e in rep["entries"] if (e.get("entryName") or "").strip() == "Eduardo Ferrari"]
    return ids


def preview_to_owner(rep):
    """Só para o organizador (ADMIN_EMAIL, o mesmo do e-mail de rodada). Sem ledger."""
    if S._TRANSPORT is None:
        permitido, why = S.real_send_allowed()
        if not permitido:
            raise FinalAbort("TRANSPORT_BLOCKED", why)
    html = build_html(rep["ranked"], rep["espnRows"], rep["prizes"], _personal(rep, owner_entry_ids(rep)))
    html = ('<div style="background:#f59e0b;color:#000;padding:10px 16px;border-radius:8px;font-weight:900;'
            'margin-bottom:14px;text-align:center">⚠️ PRÉVIA — só para o organizador. Nada foi enviado aos '
            'participantes.</div>') + html
    saida = S.send_email(S.ADMIN_EMAIL, "[PRÉVIA] " + SUBJECT, html)
    print(f"PREVIEW_TO_OWNER resultado={saida if not isinstance(saida, tuple) else saida[0]}")
    return saida


# ── Coleta de dados ───────────────────────────────────────────────────────────────────────────
def collect_live():
    state = S.sb_fetch()
    espn = parse_espn_standings(S._espn_get(S.ESPN_STANDINGS))
    hoje = datetime.now(timezone.utc).date()
    try:
        live = S.fetch_scoreboard_window(hoje - timedelta(days=21), hoje + timedelta(days=1))
    except Exception as exc:
        raise FinalAbort("ESPN_UNAVAILABLE", f"scoreboard: {type(exc).__name__}")
    games = S.merge_season_games(S.load_season_snapshot(), live)
    try:
        sofa = parse_sofascore(_http_json(SOFASCORE_STANDINGS_URL), _http_json(SOFASCORE_SEASONS_URL))
        erro = None
    except FinalAbort as fa:
        sofa, erro = None, fa.detail
    except Exception as exc:
        sofa, erro = None, f"Sofascore inacessível ({type(exc).__name__}: {str(exc)[:80]})"
    return state, espn, games, sofa, erro


def collect_from_files(a):
    def load(p):
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    state = load(a.state_file)
    espn = parse_espn_standings(load(a.standings_file))
    games = S.load_season_snapshot(a.games_file) if a.games_file else S.load_season_snapshot()
    if not a.no_live:
        hoje = datetime.now(timezone.utc).date()
        games = S.merge_season_games(games, S.fetch_scoreboard_window(hoje - timedelta(days=21),
                                                                      hoje + timedelta(days=1)))
    sofa, erro = None, "Sofascore não fornecida (--sofascore-file)"
    if a.sofascore_file:
        try:
            sofa = parse_sofascore(load(a.sofascore_file),
                                   load(a.sofascore_seasons_file) if a.sofascore_seasons_file else {})
            erro = None
        except FinalAbort as fa:
            sofa, erro = None, fa.detail
    return state, espn, games, sofa, erro


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    modo = ap.add_mutually_exclusive_group(required=True)
    modo.add_argument("--dry-run", action="store_true")
    modo.add_argument("--preview-to-owner", action="store_true")
    modo.add_argument("--send", action="store_true")
    ap.add_argument("--confirm-table-sha", default="")
    ap.add_argument("--out", default="br2026_final_email_dryrun")
    for f in ("--state-file", "--standings-file", "--games-file", "--sofascore-file", "--sofascore-seasons-file",
              "--summaries-file"):
        ap.add_argument(f)
    ap.add_argument("--no-live", action="store_true")
    a = ap.parse_args(argv)

    fixtures = any([a.state_file, a.standings_file, a.games_file, a.sofascore_file, a.summaries_file, a.no_live])
    if fixtures and not a.dry_run:
        print("🛑 FIXTURE_INPUT_ONLY_IN_DRY_RUN: dados de arquivo só valem com --dry-run.")
        return 2
    if fixtures and not (a.state_file and a.standings_file):
        print("🛑 --state-file e --standings-file são obrigatórios juntos.")
        return 2

    modo_nome = "DRY-RUN" if a.dry_run else "PREVIEW-TO-OWNER" if a.preview_to_owner else "SEND"
    print(f"BR2026 E-MAIL FINAL — modo {modo_nome}")
    try:
        state, espn, games, sofa, erro = collect_from_files(a) if fixtures else collect_live()
        summaries = fetch_espn_summary
        if fixtures:
            cards = {}
            if a.summaries_file:
                with open(a.summaries_file, encoding="utf-8") as fh:
                    cards = json.load(fh)
            summaries = lambda eid: cards[str(eid)]  # noqa: E731
        rows = espn["rows"]
        print(f"  ordem ESPN crua (antes dos critérios 5-8 da CBF): {[t['name'] for t in rows]}")
        rep = verify_and_compute(state, espn, games, sofa, erro, a.confirm_table_sha or None,
                                 fetch_summary=summaries)
        print(f"  ordem final verificada: {rep['table']}")
        print(f"  tableSha (sha256 de '|'.join(ordem final)): {rep['tableSha']}")
        print_summary(rep)
        if a.dry_run:
            pessoal = _personal(rep, owner_entry_ids(rep))
            with open(a.out + ".html", "w", encoding="utf-8") as fh:
                fh.write(build_html(rep["ranked"], rep["espnRows"], rep["prizes"], pessoal))
            with open(a.out + ".txt", "w", encoding="utf-8") as fh:
                fh.write(f"Assunto: {SUBJECT}\n\n" + build_text(rep["ranked"], rep["espnRows"], rep["prizes"]))
            print(f"\nDRY-RUN: {a.out}.html e {a.out}.txt gravados. ZERO escrita no banco, ZERO envio.")
            if rep["recipientsMissing"]:
                print(f"  ⚠️ --send abortaria: RECIPIENT_SET_INCOMPLETE ({len(rep['recipientsMissing'])})")
            print("FINAL_EMAIL_VERDICT=READY")
            return 0
        if a.preview_to_owner:
            preview_to_owner(rep)
            return 0
        out = send_all(rep)
        return 0 if out["state"] == ROUND_STATE["SENT"] else 1
    except FinalAbort as fa:
        print(f"\n🛑 FINAL_EMAIL_ABORTED reason={fa.code}\n   {fa.detail}\n   Nada enviado.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
