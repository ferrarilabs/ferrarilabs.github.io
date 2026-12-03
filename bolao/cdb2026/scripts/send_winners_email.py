"""
send_winners_email.py — e-mail FINAL de vencedores do Bolão Copa do Brasil 2026.

Copiado do e-mail de vencedores da Copa do Mundo 2026 (bolao/copa2026/scripts/send_result_email.py:
compute_final_payouts() + build_podium_html(), enviado com a final de 2026-07-19): mesmo bloco de
pódio, mesmos cartões com medalha/colocação/nome/valor, mesma frase "Assim como <time>, você também
é Campeão — só que do nosso bolão!", mesmo agradecimento e pote. Adaptado ao CDB2026:
  * só português (decisão do Eduardo para o CDB2026 em 2026-08-01: "Não precisa versão em inglês");
  * a Copa do Brasil não tem disputa de 3º lugar: o 1º do bolão é pareado com o campeão e o 2º com
    o vice; o 3º do bolão não tem time pareado;
  * desempate do CDB2026 (total, acertou campeão, acertou vice, mais placares exatos);
  * regra de empate no prêmio (Eduardo, 2026-12-02): entradas empatadas dividem IGUALMENTE a SOMA
    dos prêmios das posições que ocupam juntas. A Copa dividia só o prêmio da primeira posição do
    grupo e deixava a seguinte sem dono — não copiado;
  * só entradas PAGAS concorrem a prêmio; o pote é (entradas pagas) x entryFee.

NADA SAI SEM VERIFICAÇÃO FORTE. `verify_and_compute()` recusa, com código, quando qualquer item falha:
  1. o estado tem a final gravada: um confronto, placar do jogo único, status FINAL, classificado;
  2. a ESPN diz que a final ACABOU (status final, inclusive pênaltis) e concorda com o estado no
     placar por time e no campeão; empate exige status de pênaltis, exatamente um vencedor e placar
     de pênaltis;
  3. uma SEGUNDA fonte independente (não ESPN — ge, CBF, Sofascore...) concorda no campeão, no
     placar e, se houver, nos pênaltis. Ela entra pela linha de comando (`--confirm-*`), com a URL;
  4. cada entrada é pontuada por DUAS implementações independentes
     (audit_scoring.score_entry_site e winners_independent_scoring.score) e elas concordam em
     total, placares exatos, campeão e vice — e na classificação final;
  5. a auditoria estática de scoring passa (audit_scoring.run_static_audit);
  6. o rateio fecha: a soma dos prêmios é igual ao pote.

MODOS (exatamente um):
  --dry-run            nada é gravado, nada é enviado; o HTML vai para --out. Lê o estado de
                       --state-file (ou a projeção PÚBLICA via anon, que não tem e-mails) e a ESPN de
                       --espn-file (ou ao vivo).
  --preview-to-owner   um único e-mail, para o organizador (ADMIN_EMAIL), assunto com [PRÉVIA]. Exige
                       BOLAO_ALLOW_REAL_SEND="I UNDERSTAND". Não grava no ledger.
  --send               todos os participantes. Exige BOLAO_ALLOW_REAL_SEND="I UNDERSTAND", a
                       credencial do servidor e o ledger LEGÍVEL: se o ledger não puder ser lido, ou
                       já tiver QUALQUER registro deste e-mail (qualquer status), recusa. Idempotência
                       durável: nunca envia duas vezes. (Diferente do e-mail de perna, aqui o ledger
                       falha FECHADO: atrasar um e-mail de prêmio é melhor que mandar dois.)

Exemplos:
  python3 send_winners_email.py --dry-run --state-file estado.json --espn-file espn.json \\
      --confirm-champion Palmeiras --confirm-score "Grêmio 1-1 Palmeiras" --confirm-penalties 4-5 \\
      --confirm-source-url https://ge.globo.com/... --out /tmp/vencedores.html
"""
from __future__ import annotations

import argparse
import html as _html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[1] / "shared" / "scripts"))

import audit_scoring  # noqa: E402  (implementação 1)
import winners_independent_scoring as indep  # noqa: E402  (implementação 2)
import subject_policy as _subject_policy  # noqa: E402

SUPABASE_URL = "https://cmhqkkfczotdnssupkni.supabase.co"
ANON_KEY = "sb_publishable_9eJsJzMcROuj9SFOMVUTvA_mWVz0fG5"
STATE_ID = "cdb2026"
SITE_URL = "https://www.ferrarilabs.com/bolao/cdb2026/"
ESPN_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/soccer/bra.copa_do_brazil/scoreboard?dates={d}"
EMAILJS_URL = "https://api.emailjs.com/api/v1.0/email/send"
EMAILJS_KEY = "GBZFujsJBET6modve"
EMAILJS_SVC = "service_o4hyzxr"
EMAILJS_TMPL = "template_xq7yzzb"
ADMIN_EMAIL = "emferrari@gmail.com"
EMAILJS_HEADERS = {
    "Content-Type": "application/json",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
    "Origin": "https://ferrarilabs.github.io",
    "Referer": "https://ferrarilabs.github.io/bolao/cdb2026/",
}

# Nomes da ESPN -> nomes gravados no bolão (mesma tabela do resto do app).
ESPN_ALIASES = {"Vasco da Gama": "Vasco"}
ESPN_FINAL_STATUSES = {"STATUS_FULL_TIME", "STATUS_FINAL", "STATUS_FINAL_PEN", "STATUS_FINAL_AET"}

LEDGER_POOL = "cdb2026"
LEDGER_EVENT = "WINNERS_EMAIL"
LEDGER_ENTITY = "final:winners"

_ALLOW_ENV = "BOLAO_ALLOW_REAL_SEND"
_ALLOW_TOKEN = "I UNDERSTAND"
_TRANSPORT = None   # teste injeta callable(url, body, headers) -> status


class VerificationError(Exception):
    def __init__(self, code, detail):
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


def _config_money():
    """entryFee e prizes LIDOS do config.js — a mesma fonte do site, nunca uma terceira cópia."""
    cfg = (HERE.parent / "js" / "config.js").read_text(encoding="utf-8")
    fee = re.search(r"\bentryFee\s*:\s*(\d+(?:\.\d+)?)", cfg)
    pr = re.search(r"prizes\s*:\s*\{\s*first\s*:\s*([\d.]+)\s*,\s*second\s*:\s*([\d.]+)\s*,\s*third\s*:\s*([\d.]+)\s*\}", cfg)
    if not (fee and pr):
        raise VerificationError("CONFIG_UNREADABLE", "não achei entryFee/prizes no config.js")
    prizes = [float(pr.group(1)), float(pr.group(2)), float(pr.group(3))]
    if abs(sum(prizes) - 1.0) > 1e-9:
        raise VerificationError("CONFIG_PRIZES_NOT_100", f"prizes somam {sum(prizes)}")
    return float(fee.group(1)), prizes


def esc(v):
    return _html.escape(str(v if v is not None else ""), quote=True)


def _money(a):
    s = f"{a:.2f}"
    return s[:-3] if s.endswith(".00") else s


# ── 1. Estado ────────────────────────────────────────────────────────────────────────────────
def final_from_state(state):
    ties = ((state.get("phases") or {}).get("final") or {}).get("ties") or {}
    if len(ties) != 1:
        raise VerificationError("STATE_FINAL_MISSING",
                                f"a fase final tem {len(ties)} confronto(s) gravado(s); esperado 1")
    tie_id, tie = next(iter(ties.items()))
    # Jogo unico gravado como "single" OU como "first" (o servidor so aceita first/second; a final
    # de producao foi criada por create-tie com first + uma "second" fantasma, que e ignorada).
    m = audit_scoring.single_match_of(tie.get("matches")) or {}
    if m.get("goalsHome") is None or m.get("goalsAway") is None:
        raise VerificationError("STATE_FINAL_NO_SCORE", "o jogo único da final não tem placar gravado")
    if (m.get("status") or "").upper() != "FINAL":
        raise VerificationError("STATE_FINAL_NOT_FINAL", f"status do jogo da final = {m.get('status')!r}")
    q = tie.get("qualifiedTeamId")
    if q not in ("A", "B"):
        raise VerificationError("STATE_FINAL_NOT_LOCKED", "a final não tem classificado (campeão) gravado")
    a, b = tie.get("teamA"), tie.get("teamB")
    # Placar por TIME (o mandante gravado na perna é o lado A; a fonte é o nome do time).
    by_team = {m.get("homeTeam") or a: m["goalsHome"], m.get("awayTeam") or b: m["goalsAway"]}
    if set(by_team) != {a, b}:
        raise VerificationError("STATE_FINAL_TEAMS", f"times da perna {sorted(by_team)} != confronto {[a, b]}")
    champion = a if q == "A" else b
    if by_team[a] != by_team[b]:
        decided = a if by_team[a] > by_team[b] else b
        if decided != champion:
            raise VerificationError("STATE_FINAL_INCONSISTENT",
                                    f"placar {by_team} aponta {decided}, classificado gravado {champion}")
    return {"tieId": tie_id, "teamA": a, "teamB": b, "goals": by_team, "champion": champion,
            "runnerUp": b if champion == a else a, "kickoff": m.get("kickoff")}


# ── 2. ESPN ──────────────────────────────────────────────────────────────────────────────────
def normalize_espn_events(raw):
    """Aceita o scoreboard cru da ESPN ({"events": [...]}) ou uma lista de eventos já normalizados."""
    events = raw.get("events") if isinstance(raw, dict) else raw
    out = []
    for e in events or []:
        if "competitions" not in e:
            out.append(e)
            continue
        c = e["competitions"][0]
        st = (e.get("status") or c.get("status") or {}).get("type") or {}
        side = {x.get("homeAway"): x for x in c.get("competitors") or []}
        h, a = side.get("home") or {}, side.get("away") or {}

        def name(x):
            n = ((x.get("team") or {}).get("displayName")) or ""
            return ESPN_ALIASES.get(n, n)

        def num(v):
            try:
                return int(v)
            except (TypeError, ValueError):
                return None

        out.append({
            "id": e.get("id"), "date": e.get("date"), "statusName": (st.get("name") or "").upper(),
            "completed": bool(st.get("completed")),
            "homeTeam": name(h), "awayTeam": name(a),
            "homeScore": num(h.get("score")), "awayScore": num(a.get("score")),
            "homeWinner": h.get("winner") is True, "awayWinner": a.get("winner") is True,
            "homeShootout": num(h.get("shootoutScore")), "awayShootout": num(a.get("shootoutScore")),
        })
    return out


def fetch_espn_final_events(kickoff_iso):
    """Ao vivo: scoreboard do dia do jogo (e da véspera/dia seguinte, por fuso), com UA de curl."""
    from datetime import datetime, timedelta
    base = datetime.fromisoformat((kickoff_iso or "2026-12-06T19:00:00Z").replace("Z", "+00:00"))
    out = []
    for delta in (-1, 0, 1):
        d = (base + timedelta(days=delta)).strftime("%Y%m%d")
        req = urllib.request.Request(ESPN_SCOREBOARD.format(d=d), headers={"User-Agent": "curl/8.7.1"})
        with urllib.request.urlopen(req, timeout=20) as r:
            out.extend(normalize_espn_events(json.loads(r.read())))
    return out


def verify_espn(final, events):
    pair = {final["teamA"], final["teamB"]}
    cands = [e for e in events if {e.get("homeTeam"), e.get("awayTeam")} == pair]
    # O mesmo par pode ter se enfrentado antes; fica com o evento mais próximo do horário gravado.
    if final.get("kickoff") and len(cands) > 1:
        from datetime import datetime
        k = datetime.fromisoformat(final["kickoff"].replace("Z", "+00:00"))
        cands.sort(key=lambda e: abs((datetime.fromisoformat(str(e.get("date")).replace("Z", "+00:00")) - k).total_seconds()))
    if not cands:
        raise VerificationError("ESPN_EVENT_NOT_FOUND", f"nenhum evento da ESPN para {sorted(pair)}")
    ev = cands[0]
    if ev.get("statusName") not in ESPN_FINAL_STATUSES or not ev.get("completed"):
        raise VerificationError("ESPN_NOT_FINAL",
                                f"ESPN {ev.get('id')}: status {ev.get('statusName')} completed={ev.get('completed')}")
    by_team = {ev["homeTeam"]: ev.get("homeScore"), ev["awayTeam"]: ev.get("awayScore")}
    if by_team != final["goals"]:
        raise VerificationError("ESPN_SCORE_MISMATCH", f"ESPN {by_team} != estado {final['goals']}")
    pens = None
    if by_team[final["teamA"]] == by_team[final["teamB"]]:
        if "FINAL_PEN" not in ev["statusName"]:
            raise VerificationError("ESPN_PENALTIES_UNCONFIRMED",
                                    f"empate no placar e status {ev['statusName']} (sem pênaltis finais)")
        if ev.get("homeWinner") == ev.get("awayWinner"):
            raise VerificationError("ESPN_PENALTIES_UNCONFIRMED", "flags de vencedor ambíguos")
        if ev.get("homeShootout") is None or ev.get("awayShootout") is None:
            raise VerificationError("ESPN_PENALTIES_UNCONFIRMED", "placar dos pênaltis ausente")
        pens = {ev["homeTeam"]: ev["homeShootout"], ev["awayTeam"]: ev["awayShootout"]}
        espn_champion = ev["homeTeam"] if ev["homeWinner"] else ev["awayTeam"]
        if pens[espn_champion] <= pens[[t for t in pens if t != espn_champion][0]]:
            raise VerificationError("ESPN_PENALTIES_UNCONFIRMED", f"vencedor {espn_champion} sem maioria nos pênaltis {pens}")
    else:
        espn_champion = max(by_team, key=by_team.get)
    if espn_champion != final["champion"]:
        raise VerificationError("ESPN_WINNER_MISMATCH", f"ESPN campeão {espn_champion} != estado {final['champion']}")
    return {"eventId": ev.get("id"), "status": ev["statusName"], "penalties": pens}


# ── 3. Segunda fonte ───────────────────────────────────────────────────────────────────────────
_SCORE_RE = re.compile(r"^\s*(.+?)\s+(\d{1,2})\s*[-x×]\s*(\d{1,2})\s+(.+?)\s*$")


def verify_second_source(final, espn, champion, score, penalties, url):
    if not (champion and score and url):
        raise VerificationError("SECOND_SOURCE_MISSING",
                                "informe --confirm-champion, --confirm-score e --confirm-source-url")
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    if not url.lower().startswith("https://") or not host:
        raise VerificationError("SECOND_SOURCE_BAD_URL", f"URL inválida: {url!r}")
    if "espn" in host:
        raise VerificationError("SECOND_SOURCE_NOT_INDEPENDENT", f"{host} é a própria ESPN")
    m = _SCORE_RE.match(score)
    if not m:
        raise VerificationError("SECOND_SOURCE_BAD_SCORE", f"use 'TimeA N-M TimeB', veio {score!r}")
    t1, g1, g2, t2 = m.group(1), int(m.group(2)), int(m.group(3)), m.group(4)
    if {t1, t2} != {final["teamA"], final["teamB"]}:
        raise VerificationError("SECOND_SOURCE_MISMATCH", f"times {t1}/{t2} != final {final['teamA']}/{final['teamB']}")
    if {t1: g1, t2: g2} != final["goals"]:
        raise VerificationError("SECOND_SOURCE_MISMATCH", f"placar {score!r} != {final['goals']}")
    if champion != final["champion"]:
        raise VerificationError("SECOND_SOURCE_MISMATCH", f"campeão {champion!r} != {final['champion']!r}")
    if espn["penalties"]:
        if not penalties:
            raise VerificationError("SECOND_SOURCE_MISSING", "final nos pênaltis: informe --confirm-penalties N-M (ordem do placar)")
        pm = re.match(r"^\s*(\d{1,2})\s*[-x×]\s*(\d{1,2})\s*$", penalties)
        if not pm or {t1: int(pm.group(1)), t2: int(pm.group(2))} != espn["penalties"]:
            raise VerificationError("SECOND_SOURCE_MISMATCH", f"pênaltis {penalties!r} != ESPN {espn['penalties']}")
    elif penalties:
        raise VerificationError("SECOND_SOURCE_MISMATCH", "segunda fonte fala em pênaltis; a ESPN não")
    return {"url": url, "host": host}


# ── 4. Pontuação dupla + rateio ────────────────────────────────────────────────────────────────
def double_score(state):
    phases = state.get("phases") or {}
    rank2 = indep.ranking(state)
    rows, divergencias = [], []
    for pos, e, s2 in rank2:
        total1, det1 = audit_scoring.score_entry_site(e, phases)
        exact1 = sum(1 for d in det1["matches"].values() if d["type"] == "exact")
        ch1 = 1 if (det1.get("champion") or {}).get("type") == "exact" else 0
        ru1 = 1 if (det1.get("runnerUp") or {}).get("type") == "exact" else 0
        a = (total1, exact1, ch1, ru1)
        b = (s2["total"], s2["exact"], s2["champion"], s2["runnerUp"])
        if a != b:
            divergencias.append(f"{e.get('id')}: impl1={a} impl2={b}")
        rows.append({"id": e.get("id"), "entryName": e.get("entryName") or "?", "position": pos,
                     "total": s2["total"], "exact": s2["exact"], "champion": s2["champion"],
                     "runnerUp": s2["runnerUp"]})
    if divergencias:
        raise VerificationError("SCORING_DISAGREE", "; ".join(divergencias))
    # A classificação da implementação 1 tem de ser a mesma.
    k1 = sorted(rows, key=lambda r: (-r["total"], -r["champion"], -r["runnerUp"], -r["exact"]))
    if [r["position"] for r in k1] != [r["position"] for r in rows]:
        raise VerificationError("SCORING_DISAGREE", "ordem de classificação diverge")
    return rows


def compute_prizes(rows, paid, fee, prizes):
    """Rateio entre entradas PAGAS. Empatados dividem igualmente a SOMA dos prêmios das posições
    que ocupam juntos (ex.: dois empatados em 1º dividem 1º+2º; o próximo é 3º)."""
    elig = [r for r in rows if paid.get(r["id"])]
    pot = len(elig) * fee
    if not elig or pot <= 0:
        raise VerificationError("NO_PAID_ENTRIES", "nenhuma entrada paga — não há pote")
    key = lambda r: (r["total"], r["champion"], r["runnerUp"], r["exact"])  # noqa: E731
    groups = []
    for r in elig:
        if groups and key(groups[-1][0]) == key(r):
            groups[-1].append(r)
        else:
            groups.append([r])
    payouts, place = [], 1
    for g in groups:
        if place > len(prizes):
            break
        occupied = range(place, place + len(g))
        share_pct = sum(prizes[p - 1] for p in occupied if p <= len(prizes))
        amount = round(pot * share_pct / len(g), 2)
        for r in g:
            payouts.append({"id": r["id"], "entryName": r["entryName"], "place": place,
                            "amount": amount, "tied": len(g) > 1, "tiedCount": len(g)})
        place += len(g)
    distributed = round(sum(p["amount"] for p in payouts), 2)
    expected = round(pot * sum(prizes[: min(len(prizes), len(elig))]), 2)
    if abs(distributed - expected) > 0.011 * max(1, len(payouts)):
        raise VerificationError("POT_MISMATCH", f"distribuído {distributed} != esperado {expected}")
    return {"pot": pot, "payouts": payouts, "paidCount": len(elig)}


def verify_and_compute(state, espn_events, second, run_static=True):
    if run_static:
        ok, _ = audit_scoring.run_static_audit(verbose=False)
        if not ok:
            raise VerificationError("SELF_AUDIT_FAILED", "audit_scoring.run_static_audit falhou")
    final = final_from_state(state)
    espn = verify_espn(final, espn_events)
    src2 = verify_second_source(final, espn, second.get("champion"), second.get("score"),
                                second.get("penalties"), second.get("url"))
    rows = double_score(state)
    fee, prizes = _config_money()
    money = compute_prizes(rows, state.get("paid") or {}, fee, prizes)
    return {"final": final, "espn": espn, "second": src2, "rows": rows, "money": money}


# ── 5. HTML (bloco de pódio copiado do e-mail da Copa do Mundo) ────────────────────────────────
LABEL = {1: "Campeão", 2: "Vice-campeão", 3: "3º lugar"}
MEDAL = {1: "🥇", 2: "🥈", 3: "🥉"}


def build_podium_html(info):
    final = info["final"]
    team_for_place = {1: final["champion"], 2: final["runnerUp"], 3: None}

    def congrats(p):
        team = team_for_place.get(p["place"]) if not p["tied"] else None
        if not team:
            return ""
        text = (f"Parabéns, {esc(p['entryName'])}! Assim como {esc(team)}, você também é "
                f"{LABEL[p['place']]} — só que do nosso bolão! 🏆")
        return f'<div style="font-size:11px;color:#374151;margin-top:6px;font-style:italic">{text}</div>'

    def card(p):
        note = ('<div style="font-size:11px;color:#9ca3af;margin-top:4px">Empate — valor dividido entre os empatados</div>'
                if p["tied"] else "")
        return f"""<div style="background:white;border:1px solid #e2e8f0;border-radius:12px;padding:16px;text-align:center">
      <div style="font-size:30px;line-height:1;margin-bottom:6px">{MEDAL.get(p['place'], '🏅')}</div>
      <div style="font-size:10px;font-weight:900;text-transform:uppercase;letter-spacing:.06em;color:#6b7280;margin-bottom:4px">{LABEL.get(p['place'], str(p['place']) + 'º lugar')}</div>
      <div style="font-size:15px;font-weight:700;margin-bottom:4px">{esc(p['entryName'])}</div>
      <div style="font-size:22px;font-weight:900;color:#16a34a">${_money(p['amount'])}</div>
      {note}
      {congrats(p)}
    </div>"""

    cards = "".join(card(p) for p in info["money"]["payouts"])
    return f"""
  <div style="background:linear-gradient(135deg,#78350f,#451a03);border:2px solid #f59e0b;border-radius:14px;padding:22px 18px;margin-bottom:22px;text-align:center">
    <div style="font-size:20px;font-weight:900;color:white;margin-bottom:16px">🏆 Resultado Final do Bolão!</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px">
      {cards}
    </div>
    <div style="font-size:13px;color:#fde68a;margin-bottom:14px">
      Obrigado a todos que participaram! Foi um prazer acompanhar a Copa do Brasil com vocês.
    </div>
    <div style="font-size:11px;color:#fbbf2480">Pote total: ${_money(info['money']['pot'])}</div>
  </div>
"""


def final_line(info):
    f = info["final"]
    a, b = f["teamA"], f["teamB"]
    line = f"{esc(a)} {f['goals'][a]} × {f['goals'][b]} {esc(b)}"
    pens = info["espn"]["penalties"]
    if pens:
        line += f" <span style=\"color:#6b7280\">(pênaltis: {esc(a)} {pens[a]} × {pens[b]} {esc(b)})</span>"
    return line


def build_html(info):
    prize_by_id = {p["id"]: p for p in info["money"]["payouts"]}
    rows_html = ""
    for r in info["rows"]:
        prize = prize_by_id.get(r["id"])
        # Medalha e destaque seguem o PRÊMIO (só entradas pagas concorrem), igual aos cartões do
        # pódio: uma entrada não paga no top 3 aparece com a posição numérica, sem medalha.
        medal = MEDAL.get(prize["place"], f"{r['position']}.") if prize else f"{r['position']}."
        bg = "#fffbe6" if prize else "white"
        rows_html += (
            f'<tr style="background:{bg}"><td style="padding:7px 10px;text-align:center">{medal}</td>'
            f'<td style="padding:7px 10px">{esc(r["entryName"])}</td>'
            f'<td style="padding:7px 10px;text-align:center;font-weight:700">{r["total"]}</td>'
            f'<td style="padding:7px 10px;text-align:right;color:#16a34a;font-weight:700">'
            f'{"$" + _money(prize["amount"]) if prize else ""}</td></tr>')
    th = 'style="padding:8px 10px;text-align:left;font-weight:600;color:#374151"'
    th_c = th.replace("text-align:left", "text-align:center")
    th_r = th.replace("text-align:left", "text-align:right")
    tbl = ('style="width:100%;border-collapse:collapse;background:white;border:1px solid #e2e8f0;'
           'border-radius:8px;overflow:hidden;font-size:13px;margin-bottom:20px"')
    f = info["final"]
    return f"""
<div style="font-family:sans-serif;max-width:620px;margin:0 auto;color:#1a1a1a">
  <div style="background:linear-gradient(135deg,#059669,#065f46);color:white;padding:24px;border-radius:12px 12px 0 0;text-align:center">
    <div style="font-size:26px;font-weight:700;margin-bottom:4px">🏅 Bolão do Ferrari — Copa do Brasil 2026</div>
    <div style="opacity:.8;font-size:13px">Resultado final</div>
  </div>
  <div style="background:#f8fafc;padding:20px 24px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 12px 12px">
    {build_podium_html(info)}
    <div style="background:white;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px">
      <div style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px">Final da Copa do Brasil 2026</div>
      <div style="font-size:16px;font-weight:700">{final_line(info)}</div>
      <div style="font-size:13px;color:#16a34a;margin-top:4px">🏆 {esc(f['champion'])} é o campeão · vice: {esc(f['runnerUp'])}</div>
    </div>
    <div style="font-size:12px;color:#6b7280;font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">🏅 Classificação final</div>
    <table {tbl}>
      <thead><tr style="background:#f1f5f9"><th {th_c}>#</th><th {th}>Entrada</th>
      <th {th_c}>Total</th><th {th_r}>Prêmio</th></tr></thead>
      <tbody>{rows_html}</tbody>
    </table>
    <div style="font-size:11px;color:#9ca3af;margin-top:-14px;margin-bottom:20px">
      Desempate: total de pontos, acertou o campeão, acertou o vice, mais placares exatos. Persistindo o
      empate, os empatados dividem igualmente a soma dos prêmios das posições que ocupam.
      Prêmios: 70% / 20% / 10% do pote ({info['money']['paidCount']} entradas pagas × US$5).
    </div>
    <div style="height:1px;background:#e2e8f0;margin:20px 0"></div>
    <div style="text-align:center;font-size:12px;color:#9ca3af">
      <a href="{SITE_URL}" style="color:#059669;text-decoration:none">ferrarilabs.com/bolao/cdb2026/</a>
      &nbsp;·&nbsp; Bolão do Ferrari · Copa do Brasil 2026
    </div>
  </div>
</div>
"""


def subject_for(info, preview=False):
    texto = f"Resultado Final do Bolão — Copa do Brasil 2026 — Campeão: {info['final']['champion']}"
    if preview:
        texto = "[PRÉVIA] " + texto
    return _subject_policy.assunto("FUTEBOL_RESULTADO_FINAL_CAMPEAO", texto)


# ── 6. Envio (fail-closed) + ledger durável (fail-closed) ──────────────────────────────────────
def real_send_allowed():
    if os.environ.get("PYTEST_CURRENT_TEST") or os.environ.get("BOLAO_TEST_RUN"):
        return False, "processo de teste"
    if os.environ.get(_ALLOW_ENV) == _ALLOW_TOKEN:
        return True, None
    return False, f"sem autorizacao explicita ({_ALLOW_ENV})"


KILL_SWITCH = HERE.parent / "EMAIL_KILL_SWITCH"


def send_email(addr, subject, html):
    # Disjuntor do CDB (o mesmo arquivo que os outros senders do app respeitam): presente = nada sai.
    if KILL_SWITCH.exists():
        raise RuntimeError("CDB_EMAIL_KILL_SWITCH ativo. Nenhuma mensagem enviada.")
    if _TRANSPORT is None:
        allowed, why = real_send_allowed()
        if not allowed:
            raise RuntimeError(f"EMAIL_SEND_BLOCKED: {why}. Nenhuma mensagem enviada.")
    body = json.dumps({"service_id": EMAILJS_SVC, "template_id": EMAILJS_TMPL, "user_id": EMAILJS_KEY,
                       "template_params": {"to_email": addr.strip(), "entry_name": subject,
                                           "receipt_code": subject, "html_message": html}}).encode()
    if _TRANSPORT is not None:
        return _TRANSPORT(EMAILJS_URL, body, EMAILJS_HEADERS)
    req = urllib.request.Request(EMAILJS_URL, data=body, headers=EMAILJS_HEADERS, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        if r.status >= 300:
            raise RuntimeError(f"provedor respondeu {r.status}")
        return r.status


def _service_key():
    k = (os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not k:
        raise VerificationError("NO_SERVER_CREDENTIAL", "SUPABASE_SERVICE_ROLE_KEY ausente")
    return k


def _rpc(name, payload):
    k = _service_key()
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/rpc/{name}", data=json.dumps(payload).encode(),
                                 method="POST", headers={"apikey": k, "Authorization": f"Bearer {k}",
                                                         "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        txt = r.read().decode()
    return json.loads(txt) if txt.strip() else None


def ledger_key(entry_ref):
    return f"{LEDGER_POOL}:{LEDGER_EVENT}:{LEDGER_ENTITY}:{entry_ref}"


class WinnersLedger:
    """Ledger durável em `bolao_notif_jobs` (pool cdb2026, evento próprio). Aqui ele falha FECHADO."""

    def __init__(self, rpc=_rpc):
        self._rpc = rpc

    def existing(self):
        try:
            rows = self._rpc("bolao_notif_status_by_pool", {"p_pool_id": LEDGER_POOL}) or []
        except Exception as ex:  # noqa: BLE001
            raise VerificationError("LEDGER_UNAVAILABLE", f"não consegui ler o ledger: {ex}") from ex
        prefix = f"{LEDGER_POOL}:{LEDGER_EVENT}:{LEDGER_ENTITY}:"
        return {r.get("idempotency_key"): (r.get("status") or "") for r in rows
                if str(r.get("idempotency_key") or "").startswith(prefix)}

    def reserve(self, entry_ref):
        return self._rpc("enqueue_bolao_notif", {
            "p_pool_id": LEDGER_POOL, "p_entity_id": LEDGER_ENTITY, "p_event_type": LEDGER_EVENT,
            "p_event_version": 1, "p_entry_ref": entry_ref, "p_idempotency_key": ledger_key(entry_ref),
            "p_payload": {"recipients": [{"entryRef": entry_ref, "state": "PENDING"}]},
            "p_template_id": "cdb2026-winners", "p_template_version": 1, "p_max_attempts": 1,
            "p_schema_version": 1})

    def settle(self, entry_ref, ok, provider_id=None, error=None):
        self._rpc("set_bolao_notif_recipient", {
            "p_idempotency_key": ledger_key(entry_ref), "p_entry_ref": entry_ref,
            "p_state": "ACCEPTED" if ok else "FAILED",
            "p_provider_message_id": str(provider_id or "") if ok else None,
            "p_error": None if ok else str(error or "")[:120]})
        self._rpc("settle_bolao_notif", {"p_idempotency_key": ledger_key(entry_ref)})


def recipients(state):
    """[(entry_id, endereço)] — uma vez por endereço; entradas apagadas ficam de fora."""
    deleted = set(state.get("deletedIds") or [])
    seen, out = set(), []
    for e in state.get("entries") or []:
        if e.get("id") in deleted:
            continue
        addr = (e.get("participantEmail") or "").strip().rstrip(",").strip()
        if "@" not in addr or "." not in addr.split("@")[-1] or addr.lower() in seen:
            continue
        seen.add(addr.lower())
        out.append((str(e.get("id")), addr))
    return out


def send_all(state, info, ledger, sleep=time.sleep):
    rcpts = recipients(state)
    active = [e for e in state.get("entries") or [] if e.get("id") not in set(state.get("deletedIds") or [])]
    if not rcpts:
        raise VerificationError("NO_RECIPIENTS", "nenhum destinatário — o estado não tem e-mails (projeção pública?)")
    sem_email = [str(e.get("id")) for e in active
                 if (e.get("participantEmail") or "").strip().lower() not in {a.lower() for _, a in rcpts}]
    if sem_email:
        print(f"ATENÇÃO: {len(sem_email)} entrada(s) sem e-mail válido próprio (endereço repetido ou ausente): {sem_email}")
    ja = ledger.existing()
    if ja:
        raise VerificationError("ALREADY_SENT_OR_ATTEMPTED",
                                f"o ledger já tem {len(ja)} registro(s) deste e-mail ({sorted(set(ja.values()))}); nada enviado")
    html, subject = build_html(info), subject_for(info)
    sent, errors = 0, []
    for ref, addr in rcpts:
        ledger.reserve(ref)
        try:
            status = send_email(addr, subject, html)
            ledger.settle(ref, True, status)
            sent += 1
            print(f"  OK → entry:{ref}")
        except Exception as ex:  # noqa: BLE001
            errors.append(f"entry:{ref}: {ex}")
            print(f"  ERRO → entry:{ref}: {ex}")
            try:
                ledger.settle(ref, False, error=ex)
            except Exception as ex2:  # noqa: BLE001 — já registrado como erro acima
                print(f"  LEDGER: falha ao registrar erro de entry:{ref}: {ex2}")
        sleep(3)
    return sent, errors


# ── 7. Leitura de fontes ─────────────────────────────────────────────────────────────────────
def load_state_file(path):
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(raw, list):
        raw = raw[0]
    return raw.get("state", raw)


def fetch_public_state():
    """Projeção PÚBLICA (anon) — sem e-mails. Serve para --dry-run ao vivo."""
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/bolao_state_normalized_public?id=eq.{STATE_ID}&select=state",
        headers={"apikey": ANON_KEY, "Authorization": f"Bearer {ANON_KEY}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        rows = json.loads(r.read())
    if not rows:
        raise VerificationError("STATE_UNAVAILABLE", "projeção pública vazia")
    return rows[0]["state"]


def fetch_private_state():
    k = _service_key()
    req = urllib.request.Request(f"{SUPABASE_URL}/rest/v1/bolao_state?id=eq.{STATE_ID}&select=state",
                                 headers={"apikey": k, "Authorization": f"Bearer {k}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        rows = json.loads(r.read())
    if not rows:
        raise VerificationError("STATE_UNAVAILABLE", "bolao_state sem linha cdb2026")
    return rows[0]["state"]


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--preview-to-owner", action="store_true")
    mode.add_argument("--send", action="store_true")
    p.add_argument("--state-file")
    p.add_argument("--espn-file")
    p.add_argument("--out")
    p.add_argument("--confirm-champion")
    p.add_argument("--confirm-score")
    p.add_argument("--confirm-penalties")
    p.add_argument("--confirm-source-url")
    a = p.parse_args(argv)

    second = {"champion": a.confirm_champion, "score": a.confirm_score,
              "penalties": a.confirm_penalties, "url": a.confirm_source_url}
    try:
        if a.state_file:
            if not a.dry_run:
                raise VerificationError("STATE_FILE_ONLY_FOR_DRY_RUN", "envio real lê o estado do servidor, nunca de arquivo")
            state = load_state_file(a.state_file)
        else:
            state = fetch_public_state() if a.dry_run else fetch_private_state()
        if a.espn_file:
            if not a.dry_run:
                raise VerificationError("ESPN_FILE_ONLY_FOR_DRY_RUN", "envio real consulta a ESPN ao vivo")
            events = normalize_espn_events(json.loads(Path(a.espn_file).read_text(encoding="utf-8")))
        else:
            kickoff = None
            try:
                kickoff = final_from_state(state).get("kickoff")
            except VerificationError:
                pass
            events = fetch_espn_final_events(kickoff)
        info = verify_and_compute(state, events, second)
    except VerificationError as ex:
        print(f"🛑 RECUSADO — {ex.code}: {ex.detail}")
        return 2

    f = info["final"]
    print(f"✓ Final verificada: {f['teamA']} {f['goals'][f['teamA']]}x{f['goals'][f['teamB']]} {f['teamB']} "
          f"— campeão {f['champion']} (ESPN {info['espn']['eventId']} {info['espn']['status']}; 2ª fonte {info['second']['host']})")
    print(f"✓ {len(info['rows'])} entradas pontuadas por 2 implementações, sem divergência")
    print(f"✓ Pote US${_money(info['money']['pot'])} ({info['money']['paidCount']} pagas):")
    for pz in info["money"]["payouts"]:
        print(f"    {pz['place']}º {pz['entryName']}: US${_money(pz['amount'])}{' (empate)' if pz['tied'] else ''}")

    html = build_html(info)
    if a.dry_run:
        if a.out:
            Path(a.out).write_text(html, encoding="utf-8")
            print(f"DRY-RUN — HTML gravado em {a.out}. Nada enviado, nada gravado.")
        else:
            print("DRY-RUN — nada enviado, nada gravado (use --out para salvar o HTML).")
        print(f"Assunto: {subject_for(info)}")
        return 0

    allowed, why = real_send_allowed()
    if not allowed and _TRANSPORT is None:
        print(f"🛑 RECUSADO — EMAIL_SEND_BLOCKED: {why}")
        return 3
    if a.preview_to_owner:
        send_email(ADMIN_EMAIL, subject_for(info, preview=True), html)
        print("PRÉVIA enviada ao organizador (1 e-mail). Ledger não tocado.")
        return 0
    try:
        sent, errors = send_all(state, info, WinnersLedger())
    except VerificationError as ex:
        print(f"🛑 RECUSADO — {ex.code}: {ex.detail}")
        return 2
    print(f"ENVIO: {sent} enviados, {len(errors)} erros")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
