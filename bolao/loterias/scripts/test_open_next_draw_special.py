#!/usr/bin/env python3
"""
open_next_draw.py com evento especial (Mega da Virada) no meio dos sorteios americanos.

Decisão do organizador (2026-12-09): "nao use o credito de $36". Prende:
  1. a Mega da Virada abre com crédito 0;
  2. o próximo bolão AMERICANO depois dela tira o crédito — e o previousDrawId, que é a origem do
     CARRYOVER no settle_draw — do último sorteio americano, não da Virada. Sem isso os US$36
     guardados sumiriam do livro.

Roda o script de verdade (subprocesso, --dry-run) contra uma cópia do data.js com a Virada já
liquidada.

Uso: python3 bolao/loterias/scripts/test_open_next_draw_special.py
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

AQUI = Path(__file__).resolve().parent
falhas = []


def checa(nome, cond, detalhe=""):
    print(f"  [{'PASS' if cond else 'FALHA'}] {nome}" + (f" — {detalhe}" if detalhe else ""))
    if not cond:
        falhas.append(nome)


with tempfile.TemporaryDirectory() as tmp:
    # Mesma profundidade do repositório: lottery_core acha a raiz subindo três pastas.
    raiz = Path(tmp) / "bolao" / "loterias"
    (raiz / "js").mkdir(parents=True)
    (raiz / "scripts").mkdir()
    fonte = (AQUI.parent / "js" / "data.js").read_text(encoding="utf-8")
    for f in AQUI.glob("*.py"):
        shutil.copy(f, raiz / "scripts" / f.name)
    (raiz / "config").mkdir()
    for f in (AQUI.parent / "config").glob("*"):
        shutil.copy(f, raiz / "config" / f.name)

    def roda(dados, *args):
        (raiz / "js" / "data.js").write_text(dados, encoding="utf-8")
        r = subprocess.run([sys.executable, str(raiz / "scripts" / "open_next_draw.py"), "--dry-run", *args],
                           capture_output=True, text=True, timeout=60)
        return r.returncode, r.stdout + r.stderr

    print("\nopen_next_draw com a Mega da Virada\n")
    # 1. Virada já aberta no data.js real: reabrir é idempotente; o bloco dela tem crédito 0.
    bloco = fonte[fonte.index('id: "2027-01-01"'):]
    checa("a Virada no data.js tem crédito 0", re.search(r"creditoSorteioAnterior:\s*0\b", bloco) is not None)

    # 2. Com a Virada LIQUIDADA, o próximo Mega Millions puxa o crédito do último americano.
    liquidada = fonte.replace(
        bloco.split("result: null", 1)[0] + "result: null",
        bloco.split("result: null", 1)[0] + 'result: { numbers: [1, 2, 3, 4, 5, 6], special: null, '
        'premiosGanhos: 999, checkedAt: "x" }', 1)
    assert liquidada != fonte
    rc, out = roda(liquidada, "--game", "megamillions", "--draw", "2027-01-05")
    checa("dry-run do Mega Millions depois da Virada", rc == 0, out[-300:])
    m = re.search(r"creditoSorteioAnterior:\s*(\d+)", out)
    checa("crédito vem do último americano (08/12: 35 + 1 = 36), não da Virada (999)",
          m is not None and m.group(1) == "36", m.group(1) if m else out[-300:])
    checa("previousDrawId é o último americano (origem do CARRYOVER)",
          'previousDrawId: "2026-12-08"' in out)

    # 3. Uma segunda Virada (sorteio especial) também abriria com crédito 0.
    rc, out = roda(liquidada, "--game", "megasena", "--draw", "2027-12-31")
    m = re.search(r"creditoSorteioAnterior:\s*(\d+)", out)
    checa("evento especial abre com crédito 0", rc == 0 and m is not None and m.group(1) == "0",
          (m.group(1) if m else out[-300:]))

print("\n" + "=" * 78)
if falhas:
    print(f"OPEN_NEXT_DRAW_SPECIAL = FALHOU ({len(falhas)})")
    for f in falhas:
        print(f"    - {f}")
    sys.exit(1)
print("OPEN_NEXT_DRAW_SPECIAL = PASS")
