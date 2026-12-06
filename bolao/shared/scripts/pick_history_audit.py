"""
pick_history_audit.py — auditor PÚBLICO da trilha de palpites dos bolões 2027.

Lê `public.pool_pick_audit(<pool>)` (a mesma RPC que qualquer pessoa chama com a anon key; não
precisa de credencial do servidor) e PROVA, para cada fase cujo prazo já passou:

  1. CADEIA ÍNTEGRA: as linhas da fase formam a sequência 1..n sem buraco; cada `prevHash` é o
     `rowHash` da anterior; cada `rowHash` é o SHA-256 recalculado aqui da própria linha (mesma
     codificação `lp` de supabase/migrations/20261206120000_pools_2027_pick_audit_trail.sql).
     Uma linha apagada, inserida no meio ou reescrita quebra a cadeia.
  2. NENHUM PALPITE MUDOU DEPOIS DO PRAZO: toda linha de palpite tem `recordedAt` (relógio do
     SERVIDOR) anterior ao prazo FINAL da fase. A única exceção é uma linha com override de
     operador registrado — e mesmo essa REPROVA até o organizador reconhecer o override pelo id
     (`--acknowledge-override ID`). Mudança de prazo depois de passar segue a mesma regra.
  3. PRAZO COERENTE: a última mudança de prazo registrada na cadeia é o prazo publicado.
  4. ÂNCORA (opcional, `--anchor`): o arquivo guarda a última cabeça de cadeia verificada por
     fase; numa execução seguinte, a linha daquela posição tem de ter o MESMO hash — o que pega
     até uma reescrita completa da cadeia feita pelo dono do banco.
  5. ESTADO == TRILHA (opcional, `--state-file`, hoje para o br2027, único pool com escritor):
     o palpite publicado de cada entrada é exatamente o último valor da trilha, e toda entrada
     com palpite tem trilha.

Uso (código de saída 0 = aprovado, 1 = reprovado; nunca envia nada):
  python3 pick_history_audit.py --pool cdb2027                     # ao vivo
  python3 pick_history_audit.py --pool br2027 --file doc.json --state-file estado.json
  python3 pick_history_audit.py --pool cdb2027 --acknowledge-override 3 --anchor ancora.json

Usado pelo `winners_presend_checks.py` de cada app 2027, ao lado do autoaudit de pontuação: o
e-mail de vencedores é RECUSADO se este auditor reprovar.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

POOLS_2027 = ("br2027", "cdb2027", "lib2027", "copafem2027")
FORMAT = "pick-history/1"
GENESIS = "0" * 64
SUPABASE_URL = "https://cmhqkkfczotdnssupkni.supabase.co"
ANON_KEY = "sb_publishable_9eJsJzMcROuj9SFOMVUTvA_mWVz0fG5"


class PickHistoryAuditError(Exception):
    def __init__(self, findings):
        super().__init__("; ".join(findings[:5]) + (f" (+{len(findings) - 5})" if len(findings) > 5 else ""))
        self.findings = findings


def lp(fields):
    """Codificação com prefixo de tamanho; igual a bolao.pick_history_lp (length() conta caracteres)."""
    return "|".join("-" if f is None else f"{len(f)}:{f}" for f in fields)


def row_hash(pool, r):
    fields = [FORMAT, pool, r["phase"], str(r["seq"]), r.get("entryId"), r["pickKey"], r["op"],
              r.get("oldValue"), r.get("newValue"), r["recordedAt"], r.get("cutoffAtWrite"),
              "t" if r["afterCutoff"] else "f",
              None if r.get("overrideId") is None else str(r["overrideId"]),
              r["actor"], r["path"], r["prevHash"]]
    return hashlib.sha256(lp(fields).encode("utf-8")).hexdigest()


def parse_ts(s):
    if s is None:
        return None
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)


def fetch_live(pool, timeout=30):
    req = urllib.request.Request(
        f"{SUPABASE_URL}/rest/v1/rpc/pool_pick_audit",
        data=json.dumps({"p_pool_id": pool}).encode(),
        headers={"apikey": ANON_KEY, "Authorization": f"Bearer {ANON_KEY}",
                 "Content-Type": "application/json", "Accept": "application/json"},
        method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def reconstruct(doc):
    """{(fase, entryId, pickKey): valor} final segundo a trilha (DELETE remove)."""
    out = {}
    for r in doc.get("history") or []:
        if r["op"] == "CUTOFF":
            continue
        k = (r["phase"], r.get("entryId"), r["pickKey"])
        if r["op"] == "DELETE":
            out.pop(k, None)
        else:
            out[k] = r.get("newValue")
    return out


def _br2027_state_picks(state):
    out = {}
    for e in state.get("entries") or []:
        for zone, clubs in (e.get("picks") or {}).items():
            for i, club in enumerate(clubs or [], 1):
                out[("entry", e["id"], f"{zone}:{i}")] = club
    return out


def audit(doc, pool, acknowledged_overrides=(), anchor=None, state=None, require_all_closed=False):
    """Devolve (achados, resumo). Lista de achados vazia = aprovado."""
    f = []
    ack = {int(x) for x in acknowledged_overrides}
    if not isinstance(doc, dict):
        return [f"{pool}: documento ausente (RPC devolveu {doc!r}) — pool fora da lista ou trilha não implantada"], {}
    if doc.get("format") != FORMAT:
        f.append(f"formato inesperado: {doc.get('format')!r}")
    if doc.get("pool") != pool:
        f.append(f"documento é do pool {doc.get('pool')!r}, esperado {pool!r}")
    gen = parse_ts(doc.get("generatedAt"))
    phases = {p["phase"]: p for p in doc.get("phases") or []}
    overrides = {o["overrideId"]: o for o in doc.get("overrides") or []}

    for name, p in phases.items():
        cut = parse_ts(p.get("cutoffAt"))
        expected_closed = cut is not None and gen is not None and cut <= gen
        if bool(p.get("closed")) != expected_closed:
            f.append(f"fase {name}: closed={p.get('closed')} incoerente com cutoffAt={p.get('cutoffAt')} e generatedAt")
        if require_all_closed and cut is not None and not expected_closed:
            f.append(f"fase {name}: prazo {p.get('cutoffAt')} ainda não passou — trilha incompleta para o envio")

    by_phase = {}
    for r in doc.get("history") or []:
        by_phase.setdefault(r["phase"], []).append(r)

    heads = {}
    rows_checked = 0
    for name, rows in sorted(by_phase.items()):
        p = phases.get(name)
        if not p or not p.get("closed"):
            f.append(f"fase {name}: o servidor expôs histórico de fase NÃO fechada")
            continue
        final_cut = parse_ts(p.get("cutoffAt"))
        rows = sorted(rows, key=lambda r: r["seq"])
        prev = GENESIS
        last_cutoff_row = None
        for i, r in enumerate(rows, 1):
            rows_checked += 1
            tag = f"{name}#{r['seq']}"
            if r["seq"] != i:
                f.append(f"{tag}: sequência com buraco (esperado {i})")
            if r["prevHash"] != prev:
                f.append(f"{tag}: prevHash não é o hash da linha anterior — cadeia quebrada")
            if row_hash(pool, r) != r["rowHash"]:
                f.append(f"{tag}: rowHash não confere com o conteúdo — linha alterada")
            prev = r["rowHash"]
            at = parse_ts(r["recordedAt"])
            if r["op"] == "CUTOFF":
                last_cutoff_row = r
                late = r["afterCutoff"]
            else:
                late = final_cut is None or at >= final_cut
            if late or r["afterCutoff"]:
                oid = r.get("overrideId")
                if oid is None:
                    f.append(f"{tag}: {r['op']} de {r['pickKey']} (entrada {r.get('entryId')}) às {r['recordedAt']}, "
                             f"depois do prazo {p.get('cutoffAt')}, SEM override")
                elif oid not in overrides:
                    f.append(f"{tag}: override {oid} citado mas ausente da lista pública de overrides")
                elif oid not in ack:
                    o = overrides[oid]
                    f.append(f"{tag}: {r['op']} de {r['pickKey']} depois do prazo pelo override {oid} "
                             f"({o.get('reason')!r}, {o.get('createdAt')}) — não reconhecido (--acknowledge-override {oid})")
        if last_cutoff_row is not None and last_cutoff_row.get("newValue") != p.get("cutoffAt"):
            f.append(f"fase {name}: última mudança de prazo registrada ({last_cutoff_row.get('newValue')}) "
                     f"≠ prazo publicado ({p.get('cutoffAt')})")
        heads[name] = {"seq": rows[-1]["seq"], "rowHash": rows[-1]["rowHash"]} if rows else None

    if anchor:
        for name, h in anchor.items():
            if not h:
                continue
            rows = {r["seq"]: r for r in by_phase.get(name, [])}
            r = rows.get(h["seq"])
            if r is None:
                f.append(f"âncora {name}#{h['seq']}: linha sumiu da trilha")
            elif r["rowHash"] != h["rowHash"]:
                f.append(f"âncora {name}#{h['seq']}: hash diferente do verificado antes — trilha reescrita")

    if state is not None:
        if pool != "br2027":
            f.append(f"{pool}: comparação estado x trilha ainda não implementada (sem escritor de palpite); "
                     "não passe --state-file")
        elif "entry" not in phases or not phases["entry"].get("closed"):
            f.append("br2027: comparação estado x trilha exige o prazo de inscrição fechado")
        else:
            trail = {k: v for k, v in reconstruct(doc).items() if k[0] == "entry"}
            pub = _br2027_state_picks(state)
            for k in sorted(set(trail) | set(pub), key=str):
                if trail.get(k) != pub.get(k):
                    f.append(f"estado x trilha: entrada {k[1]} {k[2]}: publicado {pub.get(k)!r}, trilha {trail.get(k)!r}")

    summary = {"pool": pool, "generatedAt": doc.get("generatedAt"), "rows": rows_checked,
               "closedPhases": sorted(n for n, p in phases.items() if p.get("closed")),
               "overrides": sorted(overrides), "heads": heads}
    return f, summary


def audit_pool(pool, doc=None, acknowledged_overrides=(), anchor=None, state=None,
               require_all_closed=False, fetch=fetch_live):
    """Para o pré-envio: devolve o resumo ou levanta PickHistoryAuditError."""
    if pool not in POOLS_2027:
        raise PickHistoryAuditError([f"pool {pool!r} fora da lista 2027"])
    if doc is None:
        try:
            doc = fetch(pool)
        except Exception as ex:  # falha fechado: sem trilha legível, sem envio
            raise PickHistoryAuditError([f"{pool}: trilha pública ilegível: {type(ex).__name__}: {ex}"])
    findings, summary = audit(doc, pool, acknowledged_overrides, anchor, state, require_all_closed)
    if findings:
        raise PickHistoryAuditError(findings)
    return summary


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--pool", required=True, choices=POOLS_2027)
    ap.add_argument("--file", help="documento de pool_pick_audit salvo (senão, lê ao vivo)")
    ap.add_argument("--state-file", help="estado público do pool (br2027) para comparar com a trilha")
    ap.add_argument("--acknowledge-override", action="append", default=[], type=int, metavar="ID")
    ap.add_argument("--anchor", help="arquivo de âncora (lido se existir; reescrito se aprovado)")
    ap.add_argument("--require-all-closed", action="store_true", help="reprova se alguma fase com prazo ainda está aberta")
    a = ap.parse_args(argv)
    doc = json.loads(Path(a.file).read_text(encoding="utf-8")) if a.file else None
    state = json.loads(Path(a.state_file).read_text(encoding="utf-8")) if a.state_file else None
    anchor_path = Path(a.anchor) if a.anchor else None
    anchor = json.loads(anchor_path.read_text(encoding="utf-8")) if anchor_path and anchor_path.exists() else None
    try:
        s = audit_pool(a.pool, doc, a.acknowledge_override, anchor, state, a.require_all_closed)
    except PickHistoryAuditError as ex:
        print(f"✗ TRILHA DE PALPITES REPROVADA ({a.pool}):")
        for x in ex.findings:
            print(f"  ✗ {x}")
        return 1
    tail = ("nenhum palpite mudou depois do prazo" if not s["overrides"] else
            f"mudanças depois do prazo SÓ pelos overrides reconhecidos {s['overrides']}")
    print(f"✓ trilha de palpites {a.pool}: {s['rows']} linhas, fases fechadas {s['closedPhases'] or '—'}; {tail}")
    if anchor_path:
        anchor_path.write_text(json.dumps(s["heads"], indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
