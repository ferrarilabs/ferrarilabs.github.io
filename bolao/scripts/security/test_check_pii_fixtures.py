#!/usr/bin/env python3
"""
test_check_pii_fixtures.py -- proves check_pii_fixtures.py is a real gate (2026-12-07, C4).

Until 2026-12-07 the checker always exited 0. Turning it on is only worth anything if both
directions are proven:
  - POSITIVE control: a real-looking email or a txId outside the accepted SR-14 file -> exit 1;
  - NEGATIVE control: reserved-domain fixtures (.invalid, .test, example.com, ...) and the known
    admin address -> exit 0, so the gate doesn't push people into silencing it.

The real-looking values are ASSEMBLED AT RUNTIME (never written as a literal in this file), per the
repo's fixture rule (scripts/test_fixture_privacy.mjs, zero exceptions). Each case writes into its
own temporary directory, scanned with --root; nothing in the repo is read or written.

Run: python3 bolao/scripts/security/test_check_pii_fixtures.py
"""
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKER = os.path.join(HERE, "check_pii_fixtures.py")

passed = failed = 0


def run_on(files):
    with tempfile.TemporaryDirectory() as d:
        for rel, content in files.items():
            p = os.path.join(d, rel)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(content)
        r = subprocess.run([sys.executable, "-I", CHECKER, "--root", d], capture_output=True, text=True)
        return r.returncode


def case(name, files, want):
    global passed, failed
    got = run_on(files)
    if got == want:
        print(f"  ✓ {name}")
        passed += 1
    else:
        print(f"  ✗ {name}\n      exit {got}, esperado {want}")
        failed += 1


# Montados em tempo de execucao: nenhum destes valores existe como literal no arquivo.
AT = "@"
REAL_LOOKING_EMAIL = "maria.souza" + AT + "g" + "mail" + ".com"
REAL_LOOKING_TX = "".join(["Q", "7", "K", "2", "P", "9", "X", "4", "M", "1"])
ADMIN = "emferrari" + AT + "gmail.com"
TXKEY = "tx" + "Id"  # o nome do campo tambem e montado: o proprio checker varre este arquivo

print("\ncheck_pii_fixtures.py -- gate nos dois sentidos\n")

# Controle POSITIVO
case("e-mail com cara de real em .js -> FALHA",
     {"app/js/data.js": f'const e = "{REAL_LOOKING_EMAIL}";\n'}, 1)
case("e-mail com cara de real em .py -> FALHA",
     {"app/scripts/x.py": f'E = "{REAL_LOOKING_EMAIL}"\n'}, 1)
case("txId fora do arquivo aceito (SR-14) -> FALHA",
     {"app/js/data.js": f'const p = {{ {TXKEY}: "{REAL_LOOKING_TX}" }};\n'}, 1)
case("um real-looking no meio de fixtures reservados ainda FALHA",
     {"app/js/a.js": 'const a = "ana' + AT + 'example.invalid";\n',
      "app/js/b.js": f'const b = "{REAL_LOOKING_EMAIL}";\n'}, 1)

# Controle NEGATIVO
case("dominios reservados (RFC 2606/6761) passam",
     {"app/js/fx.js": "\n".join(f'const x{i} = "p{i}{AT}{dom}";' for i, dom in enumerate(
         ["example.invalid", "exemplo.invalid", "example.test", "x.test", "example.com",
          "sub.example.org", "example.net", "host.localhost", "a.example"])) + "\n"}, 0)
case("o e-mail de admin ja documentado passa", {"app/js/config.js": f'adminEmail: "{ADMIN}",\n'}, 0)
case("txId no arquivo aceito (loterias/powerball/js/data.js, SR-14) passa",
     {"loterias/powerball/js/data.js": f'const p = {{ {TXKEY}: "{REAL_LOOKING_TX}" }};\n'}, 0)
case("diretorio sem nada passa", {"app/js/empty.js": "// nada\n"}, 0)

# O repositorio real tem de passar (os 131 achados antigos eram todos fixtures reservados).
r = subprocess.run([sys.executable, "-I", CHECKER], capture_output=True, text=True)
if r.returncode == 0:
    print("  ✓ o repositorio real passa")
    passed += 1
else:
    print(f"  ✗ o repositorio real passa\n      exit {r.returncode}: {r.stderr.strip()[-300:]}")
    failed += 1

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
