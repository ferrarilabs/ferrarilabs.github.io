"""final_email_fixtures.py — temporada SINTÉTICA de 38 rodadas para testar send_final_email.py.

NÃO é arquivo de teste (sem prefixo test_): é suporte, usado por test_final_email.py e pelo QA
manual do --dry-run. Tudo aqui é determinístico e fictício: placares gerados por fórmula, nomes de
participante genéricos, e-mails só em domínio reservado (.invalid).

CLI (QA): python3 final_email_fixtures.py <diretório>  -> grava state.json, espn_standings.json,
games.json, sofascore.json, sofascore_seasons.json nesse diretório.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import send_final_email as F  # noqa: E402

SOFA_NAMES = {"Athletico Paranaense": "Athletico", "Atlético-MG": "Atlético Mineiro",
              "Red Bull Bragantino": "Bragantino", "Vasco da Gama": "Vasco da Gama"}


def season_games(teams=None, postponed_pair=True):
    """380 jogos finais (turno e returno), mais um jogo adiado cujo rejogo é o jogo final."""
    teams = teams or F.load_data_teams()
    games = []
    n = 0
    for ih, h in enumerate(teams):
        for ia, a in enumerate(teams):
            if h == a:
                continue
            n += 1
            gh = max(0, (ia - ih + 21) // 9 + ((ih * 7 + ia * 3) % 3 == 0))
            ga = max(0, (ih - ia + 19) // 11 + ((ih + ia * 5) % 4 == 0))
            games.append({"id": f"S{n:04d}", "date": "2026-11-01T22:00Z", "state": "post",
                          "statusName": "STATUS_FULL_TIME", "completed": True,
                          "homeTeam": h, "awayTeam": a, "homeScore": gh, "awayScore": ga})
    if postponed_pair:
        g = games[5]
        games.append({"id": "S9999", "date": "2026-02-25T20:00Z", "state": "post",
                      "statusName": "STATUS_POSTPONED", "completed": False,
                      "homeTeam": g["homeTeam"], "awayTeam": g["awayTeam"],
                      "homeScore": 0, "awayScore": 0})
    return {"matches": games}


def table_from_games(snapshot):
    tab = {}
    for g in snapshot["matches"]:
        if not g["completed"]:
            continue
        for t, pro, con in ((g["homeTeam"], g["homeScore"], g["awayScore"]),
                            (g["awayTeam"], g["awayScore"], g["homeScore"])):
            r = tab.setdefault(t, {"name": t, "played": 0, "wins": 0, "draws": 0, "losses": 0, "gf": 0, "ga": 0})
            r["played"] += 1
            r["gf"] += pro
            r["ga"] += con
            r["wins"] += pro > con
            r["draws"] += pro == con
            r["losses"] += pro < con
    rows = list(tab.values())
    for r in rows:
        r["points"] = 3 * r["wins"] + r["draws"]
        r["gd"] = r["gf"] - r["ga"]
    rows.sort(key=lambda r: (-r["points"], -r["wins"], -r["gd"], -r["gf"], r["name"]))
    return rows


def espn_standings_raw(rows, season=2026):
    def stat(k, v):
        return {"name": k, "value": float(v)}
    entries = []
    for i, r in enumerate(rows):
        entries.append({"team": {"displayName": r["name"]}, "stats": [
            stat("rank", i + 1), stat("gamesPlayed", r["played"]), stat("points", r["points"]),
            stat("wins", r["wins"]), stat("ties", r["draws"]), stat("losses", r["losses"]),
            stat("pointsFor", r["gf"]), stat("pointsAgainst", r["ga"]), stat("pointDifferential", r["gd"])]})
    return {"children": [{"standings": {"season": season, "entries": entries}}]}


def sofascore_raw(rows):
    return {"standings": [{"tournament": {"name": "Brasileirão Série A", "uniqueTournament": {"id": 325}},
                           "rows": [{"position": i + 1, "team": {"name": SOFA_NAMES.get(r["name"], r["name"])},
                                     "matches": r["played"], "wins": r["wins"], "draws": r["draws"],
                                     "losses": r["losses"], "scoresFor": r["gf"], "scoresAgainst": r["ga"],
                                     "points": r["points"]} for i, r in enumerate(rows)]}]}


SOFA_SEASONS = {"seasons": [{"id": 87678, "year": "2026", "name": "Brasileirão Série A 2026"},
                            {"id": 72034, "year": "2025", "name": "Brasileirão Série A 2025"}]}


def entries_state(rows, n=11):
    names = [r["name"] for r in rows]
    entries, paid = [], {}
    for k in range(n):
        rot = names[k:] + names[:k]                   # palpites variados, sempre válidos
        if k % 2:
            rot = rot[::-1]
        g4, z4, sa6 = rot[0:4], rot[16:20], rot[6:12]
        eid = f"fx-{k:02d}"
        nome = "Eduardo Ferrari" if k == 0 else f"Participante {chr(65 + k)}"
        entries.append({"id": eid, "entryName": nome, "participantEmail": f"p{k:02d}@example.invalid",
                        "picks": {"g4": g4, "z4": z4, "sa6": sa6}})
        paid[eid] = True
    return {"entries": entries, "paid": paid, "deletedIds": []}


def build_all():
    snap = season_games()
    rows = table_from_games(snap)
    return {"games": snap, "rows": rows, "espn": espn_standings_raw(rows), "sofascore": sofascore_raw(rows),
            "sofascore_seasons": SOFA_SEASONS, "state": entries_state(rows)}


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    d = build_all()
    for nome, chave in (("state.json", "state"), ("espn_standings.json", "espn"), ("games.json", "games"),
                        ("sofascore.json", "sofascore"), ("sofascore_seasons.json", "sofascore_seasons")):
        with open(os.path.join(out, nome), "w", encoding="utf-8") as fh:
            json.dump(d[chave], fh, ensure_ascii=False, indent=1)
    print(f"fixtures gravadas em {out}")
