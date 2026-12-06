"""
winners_independent_scoring.py — SEGUNDA implementação da pontuação do CDB2026, escrita do zero.

Para que serve: o e-mail de vencedores (`send_winners_email.py`) só pode sair quando DUAS
implementações independentes concordam, entrada por entrada, no total, nos placares exatos e nos
acertos de campeão/vice. A primeira é `audit_scoring.score_entry_site()` (transcrição de
`scoreEntry()` de app.js, com paridade testada em `test_email_scoring_parity.mjs`). Esta aqui NÃO
importa `audit_scoring` nem copia a estrutura dele: parte das REGRAS publicadas
(docs/bolao/CDB2026_RULES_AND_MODEL.md e a aba Regras do site) e as aplica por IDENTIDADE DE TIME.

Regras implementadas (rules-2026-07-13):
  * por partida, mutuamente exclusivas: placar exato 10; resultado certo (V/E/D) 5; senão 1 por
    time com gols exatos;
  * por confronto: +5 se o TIME que a entrada previu como classificado é o time que avançou;
  * pódio: +30 campeão, +20 vice — campeão/vice PREVISTOS saem do chaveamento da própria entrada
    (quartas -> semifinal -> final), nunca do lado A/B aplicado aos times reais;
  * placar de semifinal/final é palpitado por VAGA (sf-1, sf-2, final-1); quando o confronto real
    existe, o palpite salvo sob o id real tem prioridade (o mesmo contrato do site);
  * mando nominal do bolão: ida/jogo único = lado A em casa; volta = lado B em casa;
  * pênaltis nunca entram no placar; quem avança é o `qualifiedTeamId` gravado.
Desempate: total, acertou campeão, acertou vice, mais placares exatos.

Somente leitura e sem rede. Nada aqui grava, envia ou consulta serviço.
"""

PTS = {"exact": 10, "result": 5, "side": 1, "qualified": 5, "champion": 30, "runnerUp": 20}
LEGS = {"oitavas": ("first", "second"), "quartas": ("first", "second"),
        "semifinal": ("first", "second"), "final": ("single",)}
SCORED_PHASES = ("oitavas", "quartas", "semifinal", "final")
SLOT_PHASES = ("semifinal", "final")


def _ties(state, phase):
    return ((state.get("phases") or {}).get(phase) or {}).get("ties") or {}


def _winner(tie):
    q = (tie or {}).get("qualifiedTeamId")
    return tie.get("teamA") if q == "A" else tie.get("teamB") if q == "B" else None


def _find_tie(state, tie_id):
    for phase in (state.get("phases") or {}).values():
        t = ((phase or {}).get("ties") or {}).get(tie_id)
        if t is not None:
            return t
    return None


def _slots(state, phase):
    topo = ((state.get("phases") or {}).get(phase) or {}).get("topology") or {}
    return topo.get("slots") or {}


def _real_team_of(state, winner_of):
    t = _find_tie(state, winner_of)
    return _winner(t) if t else None


def _real_slot_ids(state, phase):
    """{realTieId: slotId} casando pelo CONJUNTO dos dois vencedores reais da vaga."""
    out = {}
    for slot_id, slot in _slots(state, phase).items():
        a = _real_team_of(state, ((slot.get("sideA") or {}).get("winnerOf")))
        b = _real_team_of(state, ((slot.get("sideB") or {}).get("winnerOf")))
        if not (a and b):
            continue
        for tid, t in _ties(state, phase).items():
            if {t.get("teamA"), t.get("teamB")} == {a, b}:
                out[tid] = slot_id
    return out


def _pick(picks_map, real_id, slot_id):
    picks_map = picks_map or {}
    if real_id in picks_map:
        return picks_map[real_id]
    if slot_id and slot_id in picks_map:
        return picks_map[slot_id]
    return None


def _predicted_team_for_side(state, entry, side_ref):
    """O time que a ENTRADA colocou nesta vaga: o vencedor que ela escolheu no confronto de origem.

    Sem escolha válida para a origem, vale o vencedor real da origem (mesmo contrato do site:
    `resolveParticipantPredicted()` cai para `resolveParticipant()`)."""
    origin = (side_ref or {}).get("winnerOf")
    if not origin:
        return None
    qualified = (entry.get("picks") or {}).get("qualified") or {}
    origin_tie = _find_tie(state, origin)
    choice = qualified.get(origin)
    if origin_tie is not None and choice in ("A", "B"):
        team = origin_tie.get("teamA") if choice == "A" else origin_tie.get("teamB")
        if team:
            return team
    if origin_tie is None:
        # Origem e uma VAGA de semifinal (a final aponta para o id real da semifinal; pode ser o id
        # de vaga em estados antigos). Resolve pela previsao da propria entrada.
        return None
    return _winner(origin_tie)


def _predicted_semifinal(state, entry):
    """{slotId: (timeA, timeB)} previstos pela entrada para cada vaga de semifinal."""
    out = {}
    for slot_id, slot in _slots(state, "semifinal").items():
        out[slot_id] = (_predicted_team_for_side(state, entry, slot.get("sideA")),
                        _predicted_team_for_side(state, entry, slot.get("sideB")))
    return out


def _predicted_semifinal_winner(state, entry, slot_id, real_of_slot):
    sides = _predicted_semifinal(state, entry).get(slot_id) or (None, None)
    if not (sides[0] and sides[1]):
        return None
    q = (entry.get("picks") or {}).get("qualified") or {}
    choice = _pick(q, real_of_slot.get(slot_id), slot_id)
    if choice == "A":
        return sides[0]
    if choice == "B":
        return sides[1]
    return None


def predicted_final(state, entry):
    """(timeA, timeB) da final PREVISTA pela entrada, na orientação estrutural da final."""
    fin = _slots(state, "final").get("final-1") or {}
    semi_real_to_slot = _real_slot_ids(state, "semifinal")
    real_of_slot = {v: k for k, v in semi_real_to_slot.items()}

    def side(ref):
        origin = (ref or {}).get("winnerOf")
        slot_id = semi_real_to_slot.get(origin, origin)
        return _predicted_semifinal_winner(state, entry, slot_id, real_of_slot)

    return side(fin.get("sideA")), side(fin.get("sideB"))


def predicted_podium(state, entry):
    a, b = predicted_final(state, entry)
    if not (a and b):
        return None, None
    final_real = _real_slot_ids(state, "final")
    real_final_id = next(iter(final_real), None)
    q = (entry.get("picks") or {}).get("qualified") or {}
    choice = _pick(q, real_final_id, "final-1")
    if choice == "A":
        return a, b
    if choice == "B":
        return b, a
    return None, None


def leg_points(pick, goals_home, goals_away):
    """(pontos, tipo) ou None se não há palpite ou resultado."""
    if not isinstance(pick, dict) or goals_home is None or goals_away is None:
        return None
    ph, pa = pick.get("goalsHome"), pick.get("goalsAway")
    if ph is None or pa is None:
        return None
    if ph == goals_home and pa == goals_away:
        return PTS["exact"], "exact"

    def sign(x):
        return (x > 0) - (x < 0)

    if sign(ph - pa) == sign(goals_home - goals_away):
        return PTS["result"], "result"
    p = (PTS["side"] if ph == goals_home else 0) + (PTS["side"] if pa == goals_away else 0)
    return p, ("side" if p else "miss")


def _result_leg(tie, leg):
    """A perna gravada. O jogo unico da final pode estar gravado como "first": o servidor so aceita
    first/second (create-tie cria as duas maos; save-leg recusa "single"). Vale a que tiver placar,
    "single" antes de "first"; a "second" de um jogo unico e fantasma e nunca e lida."""
    ms = tie.get("matches") or {}
    if leg != "single":
        return ms.get(leg) or {}
    for k in ("single", "first"):
        m = ms.get(k) or {}
        if m.get("goalsHome") is not None and m.get("goalsAway") is not None:
            return m
    return ms.get("single") or ms.get("first") or {}


def _goals_by_side(tie, leg):
    """(gols do mandante nominal, gols do visitante nominal) — mandante nominal = lado A na
    ida/jogo único e lado B na volta, traduzido pelo NOME do time gravado na perna."""
    m = _result_leg(tie, leg)
    gh, ga = m.get("goalsHome"), m.get("goalsAway")
    if gh is None or ga is None:
        return None, None
    home_side_team = tie.get("teamB") if leg == "second" else tie.get("teamA")
    rec_home = m.get("homeTeam")
    if rec_home and rec_home != home_side_team and m.get("awayTeam") == home_side_team:
        return ga, gh
    return gh, ga


def score(state, entry):
    """{'total', 'exact', 'champion', 'runnerUp', 'items'}"""
    picks = entry.get("picks") or {}
    pm, pq = picks.get("matches") or {}, picks.get("qualified") or {}
    total, exact, items = 0, 0, []
    for phase in SCORED_PHASES:
        slot_of_real = _real_slot_ids(state, phase) if phase in SLOT_PHASES else {}
        pred_semis = _predicted_semifinal(state, entry) if phase == "semifinal" else {}
        for tid, tie in _ties(state, phase).items():
            slot_id = slot_of_real.get(tid)
            leg_picks = _pick(pm, tid, slot_id) or {}
            for leg in LEGS[phase]:
                gh, ga = _goals_by_side(tie, leg)
                r = leg_points((leg_picks or {}).get(leg) if isinstance(leg_picks, dict) else None, gh, ga)
                if r:
                    total += r[0]
                    exact += r[1] == "exact"
                    items.append((f"{tid}:{leg}", r[0], r[1]))
            real_w = _winner(tie)
            choice = _pick(pq, tid, slot_id)
            # Final: sem bonus de classificado, so campeao/vice (decisao do Eduardo, 2026-12-06).
            if real_w and choice and phase != "final":
                if phase == "semifinal":
                    sides = pred_semis.get(slot_id) or (None, None)
                elif phase == "final":
                    sides = predicted_final(state, entry)
                else:
                    sides = (tie.get("teamA"), tie.get("teamB"))
                predicted = sides[0] if choice == "A" else sides[1]
                hit = bool(predicted) and predicted == real_w
                total += PTS["qualified"] if hit else 0
                items.append((f"{tid}:qualified", PTS["qualified"] if hit else 0, "hit" if hit else "miss"))
    champ_hit = runner_hit = 0
    fties = _ties(state, "final")
    if len(fties) == 1:
        ft = next(iter(fties.values()))
        champ = _winner(ft)
        if champ:
            runner = ft.get("teamB") if champ == ft.get("teamA") else ft.get("teamA")
            pc, pr = predicted_podium(state, entry)
            if pc:
                champ_hit = int(pc == champ)
                runner_hit = int(pr == runner)
                total += PTS["champion"] * champ_hit + PTS["runnerUp"] * runner_hit
                items.append(("podium:champion", PTS["champion"] * champ_hit, "exact" if champ_hit else "miss"))
                items.append(("podium:runnerUp", PTS["runnerUp"] * runner_hit, "exact" if runner_hit else "miss"))
    return {"total": total, "exact": exact, "champion": champ_hit, "runnerUp": runner_hit, "items": items}


def rank_key(s):
    return (s["total"], s["champion"], s["runnerUp"], s["exact"])


def ranking(state):
    """[(posição, entrada, score)] — entradas apagadas ficam de fora; empate real divide posição."""
    deleted = set(state.get("deletedIds") or [])
    rows = [(e, score(state, e)) for e in state.get("entries") or [] if e.get("id") not in deleted]
    rows.sort(key=lambda r: rank_key(r[1]), reverse=True)
    out, pos = [], 0
    for i, (e, s) in enumerate(rows):
        if i == 0 or rank_key(s) != rank_key(rows[i - 1][1]):
            pos = i + 1
        out.append((pos, e, s))
    return out
