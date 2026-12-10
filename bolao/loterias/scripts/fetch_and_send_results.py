#!/usr/bin/env python3
"""
fetch_and_send_results.py — Powerball automatic result fetcher and email sender
Fetches official results from NY Open Data API, updates data.js, and sends emails.

Usage:
  python3 fetch_and_send_results.py                    # check all draws, send if new result
  python3 fetch_and_send_results.py --dry-run          # preview without sending email
  python3 fetch_and_send_results.py --force-resend     # resend last email even if already sent
"""

import json, sys, time, urllib.request, urllib.parse, re, os
from datetime import datetime, timedelta
from pathlib import Path   # usado por _PonteM8M9._ponte(); ver o comentario la
import subprocess

# CAMINHOS ANCORADOS NA RAIZ DO REPO, não no diretório de trabalho.
#
# O workflow roda com `working-directory: bolao/loterias/scripts`, mas o script abria
# "bolao/loterias/js/data.js" — caminho relativo à RAIZ. Da pasta scripts isso é
# FileNotFoundError. O bug estava mascarado: a execução morria antes, no encoding da URL, e nunca
# chegava aqui. Consertado o primeiro, este seria o próximo a aparecer.
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
DATA_JS_PATH = os.path.join(REPO_ROOT, "bolao", "loterias", "js", "data.js")
DATA_JS_REL = "bolao/loterias/js/data.js"
SEND_EMAIL_SCRIPT = os.path.join(REPO_ROOT, "bolao", "loterias", "scripts", "send_result_email.py")

POWERBALL_API = "https://data.ny.gov/resource/d6yy-54nr.json"
MEGAMILLIONS_API = "https://data.ny.gov/resource/5xaw-6ayf.json"

# Maps gameType to its API URL and parsing function
GAME_TYPES = {
    "powerball": {
        "api": POWERBALL_API,
        "parse": lambda row: {
            "numbers": sorted(list(map(int, row["winning_numbers"].strip().split()[:5]))),
            "special": int(row["winning_numbers"].strip().split()[5]),
            "multiplier": int(row.get("multiplier", 1))
        }
    },
    "megamillions": {
        "api": MEGAMILLIONS_API,
        "parse": lambda row: {
            "numbers": sorted(list(map(int, row["winning_numbers"].strip().split()[:5]))),
            # Sem default: bola ausente reprova o parse em vez de virar "1", um numero inventado.
            "special": int(row["mega_ball"]),
            "multiplier": int(row.get("multiplier", 1))
        }
    }
}

# ─── P0, 2026-08-10: NUNCA CONFIAR NO "MAIS RECENTE" ────────────────────────────────────────
#
# O codigo anterior pedia `$order=draw_date DESC&$limit=1`, jogava fora o `draw_date` no parse, e
# aplicava o que voltasse ao ultimo sorteio incompleto. O comentario no lugar da checagem dizia,
# literalmente: "For now, assume the latest API result is for the incomplete draw".
#
# Reproduzido em 2026-08-10 as 15:11 ET: a API devolvia o resultado de 08/08
# ([5,9,35,54,63] PB 7) e havia DOIS sorteios incompletos -- 08/08 e 08/10. Como
# `get_last_incomplete_draw` itera em `reversed(draws)`, o alvo seria o 08/10, e o resultado do
# dia 8 seria gravado no sorteio do dia 10 -- com premio calculado contra os bilhetes errados,
# e-mail anunciando numeros que nao sao daquele sorteio, e o 08/08 ficando sem resultado para
# sempre.
#
# A identidade do sorteio e o `draw_date` da propria fonte, comparado com o `drawDateIso`
# canonico do data.js. Nao por ordenacao, nao por dia da semana, nao por numeros.
DRAW_PUBLICATION_GRACE_MINUTES = 10   # tempo para a fonte oficial publicar apos o sorteio


def _draw_date_key(iso_or_date):
    """Normaliza para YYYY-MM-DD. A fonte devolve '2026-08-08T00:00:00.000' (meia-noite, sem
    fuso); o canonico e '2026-08-10T22:59:00-04:00'. Comparar strings inteiras nunca casaria."""
    return str(iso_or_date)[:10]


# ─── 2026-11-11: MEGA MILLIONS LE PRIMEIRO A FONTE OFICIAL DO JOGO ──────────────────────────
#
# O data.ny.gov e um conjunto de AUDITORIA: publica o Mega Millions na manha SEGUINTE (o 11/10 entrou
# as 08:34 UTC, 4h30 depois do sorteio), depois de todas as janelas noturnas. O 06/11 saiu 7h30
# atrasado e o 10/11 so saiu por reenvio manual. megamillions.com publica minutos depois do sorteio e
# ja e a PRIMARIA do coletor (lottery_sources.py, `megamillions_official`). Aqui ela vem primeiro e o
# data.ny.gov fica de fallback. A validacao e a da propria lottery_sources.valida: a data da fonte tem
# de ser a do sorteio ESPERADO (megamillions.com so mostra o ultimo; o anterior e recusado como
# RESULTADO_DESATUALIZADO), 5 brancas distintas na faixa e Mega Ball 1..24.
OFFICIAL_FIRST = {"megamillions": "megamillions_official"}


def _fetch_official_primary(game_type, alvo):
    """(resultado|None, motivo). Fonte oficial do jogo, validada para o sorteio `alvo`."""
    fonte = OFFICIAL_FIRST.get(game_type)
    if not fonte:
        return None, "SEM_PRIMARIA"
    try:
        sys.path.insert(0, os.path.join(REPO_ROOT, "bolao", "loterias", "scripts"))
        import lottery_sources as LS
        # Menos tentativas que o coletor: o data.ny.gov ainda vem depois, e o job tem 10 min.
        fetcher = (lambda _f, _j, _d: LS._megamillions_oficial(LS._mm_api(tentativas=2, timeout=20))) \
            if fonte == "megamillions_official" else None
        r = LS.busca(game_type, alvo, fonte, fetcher=fetcher)
    except Exception as e:  # noqa: BLE001 — qualquer recusa cai no fallback, com motivo no log
        return None, f"{type(e).__name__}: {e}"
    # Mesmo formato do parse do data.ny.gov. No Mega Millions o multiplicador e da APOSTA
    # (`multiplierOnTicket`); o do sorteio fica 1, igual ao que a linha do data.ny.gov produz.
    return {"numbers": sorted(int(n) for n in r["numbers"]), "special": int(r["special"]),
            "multiplier": int(r["multiplier"] or 1), "drawDate": r["drawDate"],
            "source": fonte}, "OK"


def fetch_official_result(game_type, expected_draw_date):
    """Resultado oficial DAQUELE sorteio, ou None.

    Devolve tambem `drawDate` para que o chamador possa reconferir -- um resultado sem identidade
    e exatamente o que causou este incidente.
    """
    if game_type not in GAME_TYPES:
        print(f"❌ Unknown game type: {game_type}")
        return None, "TIPO_DESCONHECIDO"

    config = GAME_TYPES[game_type]
    alvo = _draw_date_key(expected_draw_date)
    if game_type in OFFICIAL_FIRST:
        primario, motivo = _fetch_official_primary(game_type, alvo)
        if primario is not None:
            print(f"   fonte: {primario['source']}")
            return primario, "OK"
        print(f"   {OFFICIAL_FIRST[game_type]} sem resultado de {alvo} ({motivo[:160]}); tentando data.ny.gov")
    try:
        # Filtro por data EXATA na propria fonte. Se a API mudar a ordenacao, ou passar a incluir
        # sorteios futuros, ou devolver a lista noutra ordem, nada disso muda o resultado aqui.
        #
        # A query da Socrata precisa ser CODIFICADA. Sem isto o espaco vai cru na URL e o urllib
        # recusa antes de qualquer rede -- o erro virava print e o script seguia com exit 0, entao
        # o workflow ficava VERDE tendo falhado. Foi assim que o sorteio de 08/08 nunca foi gravado.
        url = f"{config['api']}?" + urllib.parse.urlencode({
            "$where": f"draw_date between '{alvo}T00:00:00' and '{alvo}T23:59:59'",
            "$limit": 10,
        })
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as r:
            data = json.loads(r.read())
    except Exception as e:
        print(f"❌ API error: {e}")
        return None, "FONTE_INDISPONIVEL"

    exatos = [row for row in data if _draw_date_key(row.get("draw_date")) == alvo]
    if not exatos:
        return None, "NOT_READY"
    if len(exatos) > 1:
        # Dois registros para a mesma data e ambiguidade da fonte, nao um detalhe a resolver
        # escolhendo um. Falha fechada.
        print(f"❌ AMBIGUOUS_UPSTREAM_RESULT: {len(exatos)} registros para {alvo}")
        return None, "AMBIGUOUS_UPSTREAM_RESULT"

    row = exatos[0]
    if not row.get("draw_date"):
        return None, "SEM_DATA_NA_FONTE"
    try:
        parsed = config["parse"](row)
    except Exception as e:
        print(f"❌ resultado malformado na fonte: {e}")
        return None, "RESULTADO_MALFORMADO"
    parsed["drawDate"] = _draw_date_key(row["draw_date"])
    parsed["source"] = "ny_open_data"
    return parsed, "OK"


def validate_result(game_type, result):
    """(ok, motivo). Rejeita payload malformado ANTES de qualquer persistencia."""
    faixa = {"powerball": (69, 26), "megamillions": (70, 24)}[game_type]
    nums = result.get("numbers")
    if not isinstance(nums, list) or len(nums) != 5:
        return False, "esperados 5 numeros brancos"
    if not all(isinstance(n, int) for n in nums):
        return False, "numeros brancos precisam ser inteiros"
    if len(set(nums)) != 5:
        return False, "numeros brancos repetidos"
    if not all(1 <= n <= faixa[0] for n in nums):
        return False, f"numero branco fora da faixa 1..{faixa[0]}"
    esp = result.get("special")
    if not isinstance(esp, int) or not (1 <= esp <= faixa[1]):
        return False, f"bola especial fora da faixa 1..{faixa[1]}"
    mult = result.get("multiplier", 1)
    if not isinstance(mult, int) or not (1 <= mult <= 10):
        return False, "multiplicador fora da faixa 1..10"
    if sorted(nums) != nums:
        return False, "numeros brancos nao estao normalizados"
    return True, None


def draw_has_occurred(draw, now=None):
    """(ocorreu, detalhe). Portao TEMPORAL, independente do portao de identidade.

    Ambos sao obrigatorios: a fonte poderia publicar cedo por engano, e a identidade poderia
    casar num sorteio que ainda nao aconteceu.
    """
    from datetime import datetime, timezone, timedelta
    # `drawDateIso` vive dentro de `drawing` no data.js. Aceita os dois niveis para nao depender
    # da forma exata do documento -- mas EXIGE que exista: sem instante canonico nao ha portao
    # temporal, e sem portao temporal um resultado publicado cedo por engano entraria.
    iso = (draw.get("drawing") or {}).get("drawDateIso") or draw.get("drawDateIso")
    if not iso:
        return False, "sorteio sem drawDateIso canonico (nem em draw.drawing)"
    try:
        quando = datetime.fromisoformat(iso)
    except ValueError:
        return False, f"drawDateIso ilegivel: {iso}"
    agora = now or datetime.now(timezone.utc)
    if quando.tzinfo is None:
        quando = quando.replace(tzinfo=timezone.utc)
    liberado = quando + timedelta(minutes=DRAW_PUBLICATION_GRACE_MINUTES)
    if agora < liberado:
        return False, (f"sorteio em {iso}; liberado a partir de {liberado.isoformat()} "
                       f"(+{DRAW_PUBLICATION_GRACE_MINUTES}min); agora {agora.isoformat()}")
    return True, None


def load_data_js():
    """Load data.js content."""
    with open(DATA_JS_PATH, "r", encoding="utf-8") as f:
        return f.read()

def parse_draws(content):
    """Lê POWERBALL_DRAWS do data.js usando o NODE, não json.loads.

    Por que: `data.js` é JavaScript de verdade — chaves sem aspas (`id: "..."`), comentários,
    vírgulas finais. `json.loads` NUNCA conseguiu ler isso; a função devolvia None em toda
    execução, o chamador imprimia "❌ Could not parse" e o script terminava com exit 0. Somado ao
    bug de encoding da URL, é por isso que o resultado do sorteio de 08/08 não foi gravado nem
    enviado — e o workflow ficou VERDE o tempo todo.

    O Node já é dependência do repositório e sabe ler JS por construção. Isto aqui é SÓ LEITURA:
    a escrita de volta é cirúrgica (ver write_result_into_data_js).
    """
    import tempfile, os
    reader = (
        "const fs=require('fs');const vm=require('vm');"
        "const src=fs.readFileSync(process.argv[1],'utf8');"
        "const sandbox={window:{}};vm.createContext(sandbox);"
        "vm.runInContext(src,sandbox);"
        "process.stdout.write(JSON.stringify(sandbox.window.POWERBALL_DRAWS||null));"
    )
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    try:
        out = subprocess.run(["node", "-e", reader, tmp_path],
                             capture_output=True, text=True, timeout=20)
        if out.returncode != 0:
            print(f"❌ Node não conseguiu ler data.js: {out.stderr.strip()[:200]}")
            return None
        return json.loads(out.stdout) if out.stdout.strip() else None
    except Exception as e:
        print(f"❌ Falha ao ler data.js: {e}")
        return None
    finally:
        os.unlink(tmp_path)


def write_result_into_data_js(content, draw_id, result_obj):
    """Escreve o resultado de UM sorteio, preservando o arquivo byte a byte no resto.

    A versão anterior reescrevia o ARRAY INTEIRO com `json.dumps`. Isso apagaria os 57 comentários
    do arquivo (vários explicando decisões de dinheiro: cotas, ajustes pendentes, crédito do sorteio
    anterior) e toda a formatação — num arquivo que guarda bilhete e pagamento reais. Nunca chegou a
    rodar por causa dos outros dois bugs; se tivesse rodado, teria destruído esse contexto.

    Aqui só o `result: null` do sorteio alvo vira o objeto de resultado. Se a âncora não for única e
    inequívoca, NÃO escreve — recusar é melhor que reescrever um arquivo de dinheiro no escuro.
    """
    anchor = f'id: "{draw_id}"'
    idx = content.find(anchor)
    if idx == -1:
        return None, f'sorteio {draw_id} não encontrado no data.js'
    # Começa DEPOIS do próprio id âncora — senão ele mesmo dispara o guard abaixo.
    block = content[idx + len(anchor):]
    rel = block.find("result: null")
    if rel == -1:
        return None, f'sorteio {draw_id} não tem `result: null` para preencher'
    # A âncora precisa pertencer a ESTE sorteio: nenhum id de OUTRO sorteio pode aparecer entre os
    # dois. Id de sorteio é propriedade de nível superior do array (indentação de 4 espaços) — um
    # `id:` aninhado em ticket/participante não conta.
    if re.search(r'\n    id: "', block[:rel]):
        return None, 'a âncora `result: null` pertence a outro sorteio — recusando escrever'
    abs_at = idx + len(anchor) + rel   # `block` começa depois do id âncora — o offset precisa somar isso
    literal = (
        "result: {\n"
        f'      numbers: {json.dumps(result_obj["numbers"])},\n'
        f'      special: {result_obj["special"]},\n'
        f'      multiplier: {result_obj["multiplier"]},\n'
        f'      checkedAt: {json.dumps(result_obj["checkedAt"])},\n'
        f'      premiosGanhos: {result_obj["premiosGanhos"]},\n'
        f'      jackpotHit: {json.dumps(result_obj["jackpotHit"])},\n'
        f'      breakdown: {json.dumps(result_obj["breakdown"], ensure_ascii=False)}\n'
        "    }"
    )
    return content[:abs_at] + literal + content[abs_at + len("result: null"):], None

def get_last_incomplete_draw(draws, force_resend=False):
    """Último sorteio em que participamos e que ainda precisa de resultado.

    Com `force_resend`, devolve o último sorteio em que participamos MESMO que já tenha resultado.
    Sem isso o `--force-resend` era inalcançável: a seleção descartava todo sorteio já resolvido,
    então a função devolvia None e o fluxo terminava em "No incomplete draw found" antes de chegar
    à checagem de reenvio. Ou seja, a opção existia na linha de comando e no workflow e não tinha
    como funcionar.
    """
    for draw in reversed(draws):
        has_tickets = draw.get("sharedTickets") or draw.get("participants")
        if not has_tickets:
            continue
        resolved = draw.get("result") is not None and draw["result"].get("numbers") is not None
        if force_resend:
            return draw          # reenvio: o alvo é o último sorteio nosso, resolvido ou não
        if not resolved:
            return draw
    return None


def compute_prize_via_node(draw_id, official):
    """Calcula o prêmio usando a prizeTable do PRÓPRIO data.js, via Node.

    Reusar a tabela em vez de reimplementá-la em Python é deliberado: regra de prêmio duplicada em
    dois runtimes é a mesma classe de divergência que já mordeu este repositório (o
    `send_result_email.py` do futebol tinha se afastado em silêncio da lógica do site — ver
    CHANGELOG v4.57 da Copa).
    """
    script = """
const fs=require('fs'),vm=require('vm');const sb={window:{}};vm.createContext(sb);
vm.runInContext(fs.readFileSync(process.argv[3],'utf8'),sb);
const [drawId, officialJson] = process.argv.slice(1);
const off = JSON.parse(officialJson);
const draw = sb.window.POWERBALL_DRAWS.find(d => d.id === drawId);
if (!draw) { console.error('draw not found'); process.exit(1); }
const gt = sb.window.LOTTERY_GAME_TYPES[draw.gameType];
let total = 0, jackpotHit = false; const counts = {};
(draw.sharedTickets && draw.sharedTickets.series || []).forEach(s => (s.numeros||[]).forEach(str => {
  const t = sb.window.LOTTERY_TICKETS.parse(str);
  if (!t) { console.error('aposta ilegivel: ' + str); process.exit(1); }
  const main = t.numbers.filter(n => off.numbers.indexOf(n) !== -1).length;
  const sp = t.special === off.special;
  if (main === 5 && sp) jackpotHit = true;
  const r = gt.prizeTable(main, sp, sb.window.LOTTERY_TICKETS.multiplier(gt, t, off));
  if (r && r.amount) { total += r.amount; counts[r.label] = (counts[r.label]||0) + 1; }
}));
const breakdown = Object.entries(counts).map(([k,v]) => v + 'x ' + k);
process.stdout.write(JSON.stringify({ total, jackpotHit, breakdown }));
"""
    try:
        out = subprocess.run(["node", "-e", script, draw_id, json.dumps(official), DATA_JS_PATH],
                             capture_output=True, text=True, timeout=20)
        if out.returncode != 0:
            print(f"❌ Node falhou ao calcular prêmio: {out.stderr.strip()[:200]}")
            return None
        return json.loads(out.stdout)
    except Exception as e:
        print(f"❌ Erro ao calcular prêmio: {e}")
        return None


# ─── 2026-11-11: RESULTADO ATRASADO NAO E MAIS VERDE MUDO ────────────────────────────────────
#
# "Ainda nao publicado" sai 0 por desenho (ver ESTADOS_OK). Mas em 06/11 e 10/11 o resultado do Mega
# Millions ficou horas sem sair e todas as execucoes ficaram verdes: ninguem soube. Passadas 2h do
# sorteio sem resultado, isso deixa de ser normal.
#
#   >= 2h               `::warning::` + resumo do job, em QUALQUER execucao (visivel no Actions).
#   >= ATRASO_VERMELHO  exit 1 (vermelho: o GitHub avisa o dono por e-mail), so em execucao
#                       AGENDADA. Os disparos do live_cache_producer (workflow_dispatch) ficam no
#                       aviso -- eles podem rodar de 15 em 15 min e virariam uma rajada de e-mails.
#
# O limiar vermelho depende de o jogo ter fonte rapida. Mega Millions tem a oficial (minutos), entao
# 2h sem resultado significa as DUAS fontes falhando. Powerball ainda le so o data.ny.gov, que publica
# na manha seguinte (~4h30-9h depois): 12h, para nao pintar de vermelho toda madrugada normal.
ATRASO_AVISO = timedelta(hours=2)
ATRASO_VERMELHO = {"megamillions": timedelta(hours=2), "powerball": timedelta(hours=12)}
_ATRASO = {}


def avisa_resultado_atrasado(draw, game_type, status, now=None, evento=None):
    """Registra em `_ATRASO` e anuncia se o sorteio passou de 2h sem resultado. Devolve o registro."""
    from datetime import timezone
    _ATRASO.clear()
    iso = (draw.get("drawing") or {}).get("drawDateIso") or draw.get("drawDateIso")
    try:
        quando = datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return {}
    if quando.tzinfo is None:
        quando = quando.replace(tzinfo=timezone.utc)
    atraso = (now or datetime.now(timezone.utc)) - quando
    if atraso < ATRASO_AVISO:
        return {}
    evento = evento if evento is not None else os.environ.get("GITHUB_EVENT_NAME", "")
    vermelho = evento == "schedule" and atraso >= ATRASO_VERMELHO.get(game_type, ATRASO_AVISO)
    horas = atraso.total_seconds() / 3600
    msg = (f"Resultado de {game_type} {draw.get('id')} ainda sem fonte {horas:.1f}h depois do sorteio "
           f"({status}). E-mail do resultado NAO saiu.")
    print(f"::warning title=Resultado atrasado::{msg}")
    resumo = os.environ.get("GITHUB_STEP_SUMMARY")
    if resumo:
        try:
            with open(resumo, "a", encoding="utf-8") as f:
                f.write(f"### ⚠️ Resultado atrasado\n\n{msg}\n")
        except OSError:
            pass
    _ATRASO.update({"draw": draw.get("id"), "game": game_type, "status": status,
                    "horas": round(horas, 1), "vermelho": vermelho})
    return dict(_ATRASO)


def check_and_update_results(game_type, dry_run=False, force_resend=False):
    """Check API for new results and update data.js if found."""
    _ATRASO.clear()
    print(f"\n🔍 Checking {game_type.upper()} for new results...\n")

    # ─── ORDEM CORRIGIDA (P0, 2026-08-10) ────────────────────────────────────────────────────
    #
    # Antes: buscava o resultado MAIS RECENTE e so depois procurava o alvo. Agora identifica o
    # ALVO primeiro e pede a fonte por aquele sorteio especifico. A pergunta deixou de ser "qual
    # o ultimo resultado?" e passou a ser "existe resultado PARA ESTE sorteio?".
    content = load_data_js()
    draws = parse_draws(content)
    if not draws:
        print("❌ Could not parse POWERBALL_DRAWS from data.js")
        return False

    target_draw = get_last_incomplete_draw(draws, force_resend=force_resend)
    if not target_draw:
        print("ℹ️  No incomplete draw found OR not participating in any incomplete draw")
        return False

    has_tickets = target_draw.get("sharedTickets") or target_draw.get("participants")
    if not has_tickets:
        print(f"ℹ️  Draw {target_draw['id']} has no tickets/participation — skipping")
        return False

    _lbl = (target_draw.get("drawing") or {}).get("drawDateLabel") or target_draw.get("drawDateLabel", "?")
    print(f"📋 Sorteio alvo: {target_draw['id']}  ({_lbl})")
    # O jogo e o DO SORTEIO. Perguntar a fonte da Powerball por um sorteio de Mega Millions daria
    # NOT_READY para sempre, com o workflow verde e ninguem recebendo o resultado.
    game_type = target_draw.get("gameType") or game_type

    # PORTAO 0 — JOGO COM FONTE AUTOMATICA. A Mega da Virada (megasena) nao tem fonte acessivel
    # daqui: a API da Caixa responde 403 fora do Brasil. O resultado oficial entra pelo organizador.
    # Sem este portao o workflow perguntaria a uma fonte americana por um sorteio brasileiro e
    # sairia em erro (e-mail de falha) a cada execucao depois de 01/01.
    if game_type not in GAME_TYPES:
        print(f"ℹ️  RESULT_STATUS = MANUAL_RESULT — {game_type} nao tem fonte automatica; "
              f"o resultado de {target_draw['id']} entra pelo organizador.")
        print("   DATA_MUTATIONS = 0 | EMAILS_SENT = 0")
        return False

    # PORTAO 1 — TEMPORAL. Antes da hora oficial + carencia, nao existe resultado legitimo.
    ocorreu, porque = draw_has_occurred(target_draw)
    if not ocorreu:
        print(f"⏳ RESULT_STATUS = DRAW_NOT_OCCURRED_OR_NOT_READY\n   {porque}")
        print("   DATA_MUTATIONS = 0 | EMAILS_SENT = 0")
        return False

    # PORTAO 2 — IDENTIDADE. So o resultado DAQUELE sorteio serve.
    official, status = fetch_official_result(game_type, target_draw["id"])
    if official is None:
        print(f"⏳ RESULT_STATUS = {status}")
        print("   DATA_MUTATIONS = 0 | EMAILS_SENT = 0")
        avisa_resultado_atrasado(target_draw, game_type, status)
        return False

    if _draw_date_key(official["drawDate"]) != _draw_date_key(target_draw["id"]):
        # Cinto e suspensorio: a consulta ja filtra por data, mas confiar num filtro remoto sem
        # reconferir localmente foi exatamente a classe de erro deste incidente.
        print(f"❌ DRAW_DATE_MISMATCH: fonte={official['drawDate']} alvo={target_draw['id']}")
        return False

    valido, motivo = validate_result(game_type, official)
    if not valido:
        print(f"❌ RESULTADO_INVALIDO: {motivo}")
        return False

    print(f"✓ Resultado oficial DE {official['drawDate']}: {official['numbers']} | "
          f"Special {official['special']} (Multiplier {official['multiplier']}x)")

    # IMUTABILIDADE: resultado ja gravado nao e sobrescrito automaticamente.
    existing_result = target_draw.get("result") if target_draw.get("result") and target_draw["result"].get("numbers") else None
    if existing_result:
        mesmo = (sorted(existing_result.get("numbers") or []) == sorted(official["numbers"])
                 and existing_result.get("special") == official["special"])
        if mesmo:
            print(f"✓ IDEMPOTENTE: {target_draw['id']} ja tem exatamente este resultado. Nada a fazer.")
            return False
        print(f"❌ RESULT_CONFLICT: {target_draw['id']} ja tem resultado DIFERENTE do que a fonte "
              f"devolve agora. NAO sera sobrescrito automaticamente — use o caminho de correcao "
              f"do operador.")
        return False

    print(f"\n✏️  Updating draw {target_draw['id']} with official result...")

    # PRÊMIO CALCULADO AQUI, não deixado como placeholder.
    #
    # A versão anterior gravava `premiosGanhos: 0` com o comentário "will be calculated by email
    # script". Só que o site LÊ esse valor e o exibe como afirmação: com 0 ele escreve "Nenhum
    # prêmio nesse sorteio". Ou seja, o placeholder não é neutro — ele vira uma declaração FALSA
    # sobre dinheiro assim que o resultado é gravado. No sorteio de 08/08 dois bilhetes acertaram o
    # Powerball ($4 x3 de Power Play = $12 cada); o site teria dito "nenhum prêmio" com $24 ganhos.
    #
    # O cálculo reusa a MESMA `prizeTable` do data.js (via Node), em vez de reimplementar a tabela
    # de prêmios em Python — duas cópias da regra de prêmio é exatamente o tipo de divergência que
    # este repositório já pagou caro para descobrir noutro lugar.
    prize = compute_prize_via_node(target_draw["id"], official)
    if prize is None:
        print("❌ Não consegui calcular o prêmio — recusando gravar um resultado incompleto")
        return False
    print(f"💰 Prêmios: ${prize['total']} ({', '.join(prize['breakdown']) or 'nenhum'})")

    target_draw["result"] = {
        "numbers": official["numbers"],
        "special": official["special"],
        "multiplier": official["multiplier"],
        "checkedAt": datetime.now().strftime("%d/%m/%Y %H:%M ET"),
        "premiosGanhos": prize["total"],
        "jackpotHit": prize["jackpotHit"],
        "breakdown": prize["breakdown"],
    }

    if dry_run:
        print("🏜️  DRY RUN — Not saving changes")
        return True

    # REENVIO com o resultado JÁ GRAVADO e correto: não há o que escrever — o `result: null` não
    # existe mais, e o guard de escrita (corretamente) recusaria. Segue direto para o email.
    # Sem isto, `--force-resend` chegava até aqui e morria no guard, sem enviar nada.
    if existing_result and existing_result.get("numbers") == official["numbers"] \
            and existing_result.get("special") == official["special"]:
        print("↩️  Resultado já gravado e idêntico ao oficial — nada a escrever, seguindo para o email")
        return True

    # Escrita CIRÚRGICA — ver write_result_into_data_js sobre por que não se reescreve o array.
    updated_content, err = write_result_into_data_js(content, target_draw["id"], target_draw["result"])
    if err:
        print(f"❌ Não escrevi o data.js: {err}")
        return False

    with open(DATA_JS_PATH, "w", encoding="utf-8") as f:
        f.write(updated_content)

    print(f"✓ Updated data.js with new result")

    # Commit LOCAL, sem push. O ruleset do main exige PR e `npm run check`, entao o push direto era
    # recusado (GH013) e o resultado nunca chegava ao site (2026-10-28 e 2026-10-31). O workflow
    # publica este commit por PR (scripts/ci/publish_data_via_pr.sh) num passo proprio, depois do
    # e-mail -- o e-mail continua nao dependendo do site.
    try:
        subprocess.run(["git", "-C", REPO_ROOT, "add", DATA_JS_REL], check=True)
        subprocess.run([
            "git", "-C", REPO_ROOT, "commit", "-m",
            f"{'Mega Millions' if game_type == 'megamillions' else 'Powerball'}: resultado do sorteio de {target_draw['id']} "
            f"({official['numbers']} | {'MB' if game_type == 'megamillions' else 'PB'}{official['special']}) (automatico)"
        ], check=True)
        print(f"✓ Commit local do data.js (publicado por PR pelo workflow)")
    except subprocess.CalledProcessError as e:
        print(f"⚠️  Git operation failed: {e}")
        # Continue anyway — send email even if commit failed

    return True

# ─── ORQUESTRACAO (P0, 2026-08-10) ───────────────────────────────────────────────────────────
#
# O `main()` anterior era:
#
#     if check_and_update_results(...):      # gravou o resultado?
#         subprocess.run([... send_result_email ...])   # entao manda o e-mail
#
# Isso e, literalmente, `result exists == notification completed`. Duas execucoes que gravassem
# o resultado -- ou uma que gravasse e outra que lesse o estado antes do push -- mandariam o
# e-mail duas vezes para 15 pessoas. E se o provedor aceitasse e o processo morresse antes do
# commit, nada no sistema saberia que ja tinha enviado.
#
# Agora sao DOIS fatos independentes e duraveis:
#
#     reconciliacao do RESULTADO  -- grava no data.js, idempotente
#     ciclo da NOTIFICACAO        -- job no ledger, com claim atomico e disposicao por
#                                    destinatario
#
# Resultado valido pode ficar gravado com a notificacao pendente (destinatarios incompletos, por
# exemplo). Falha de notificacao NUNCA reverte um resultado oficial.
#
# `deps` existe para o teste exercitar ESTA funcao -- a mesma que o workflow chama -- sem tocar
# em rede, banco ou provedor. Um teste que reimplementasse a orquestracao provaria o teste, nao
# o produto.
class _PonteM8M9:
    """Ponte para audit_events/outbox_events. FALHA FECHADO em producao.

    O no-op so acontece sob declaracao EXPLICITA de teste -- a mesma convencao que
    `real_send_allowed()` ja usa para o transporte (`BOLAO_TEST_RUN` / `PYTEST_CURRENT_TEST`).
    Nao e fallback silencioso: em producao, sem `SUPABASE_SERVICE_ROLE_KEY`, cada metodo levanta.

    A distincao importa. Um caminho de auditoria que engole erro e pior que nao ter auditoria:
    passa a impressao de registro onde nao ha. Entao ou registra, ou grita.
    """

    @staticmethod
    def _modo_teste():
        return bool(os.environ.get("PYTEST_CURRENT_TEST") or os.environ.get("BOLAO_TEST_RUN"))

    def _ponte(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "shared" / "scripts"))
        import m8m9
        return m8m9

    def emit_audit(self, *a, **kw):
        if self._modo_teste():
            return None
        return self._ponte().emit_audit(*a, **kw)

    def emit_outbox(self, *a, **kw):
        if self._modo_teste():
            return ("test-noop", False)
        return self._ponte().emit_outbox(*a, **kw)

    def settle(self, *a, **kw):
        if self._modo_teste():
            return "test-noop"
        return self._ponte().settle(*a, **kw)

    def claim(self, *a, **kw):
        if self._modo_teste():
            return {"outbox_event_id": "test-noop"}
        return self._ponte().claim(*a, **kw)

    def claim_outbox(self, evento_id, lease_seconds=900):
        """
        Reivindica ESTE evento e confirma que foi ele mesmo.

        `claim_outbox_event` reivindica o mais antigo PENDENTE do tipo. Isso serve aqui porque a
        chave de idempotência é derivada do sorteio (um evento por sorteio), mas confirmar o id
        importa: se outro sorteio tiver deixado obrigação pendente, quem seria reivindicado é
        aquele, e liquidá-lo como se fosse este trocaria o desfecho de dois sorteios.
        """
        if self._modo_teste():
            return {"outbox_event_id": evento_id}
        worker = f"gha-{os.environ.get('GITHUB_RUN_ID', 'local')}"
        r = self._ponte().claim(worker, event_type="powerball.draw_result",
                                lease_seconds=lease_seconds)
        if not r:
            return None
        if str(r.get("outbox_event_id")) != str(evento_id):
            raise RuntimeError(
                f"OUTBOX_CLAIM_DIVERGENTE: reivindicou {r.get('outbox_event_id')}, "
                f"esperava {evento_id} — há obrigação pendente de outro sorteio")
        return r

    def claim_outbox_por_chave(self, chave_negocio, lease_seconds=900):
        """
        Reivindica a obrigacao DESTA chave de negocio, e confirma que foi ela.

        `claim_outbox_event` pega o pendente mais antigo do tipo — que pode ser de OUTRO sorteio.
        Reivindicar um e liquidar como se fosse o outro trocaria o desfecho de dois sorteios, e o
        rastro ficaria coerente demais para alguem desconfiar. Entao a identidade e reconferida
        contra o estado da chave depois da reivindicacao.
        """
        if self._modo_teste():
            return {"outbox_event_id": f"test-{chave_negocio}"}
        antes = self._ponte().status(chave_negocio)
        if not antes or str(antes.get("status")) != "pending":
            return None
        worker = f"gha-{os.environ.get('GITHUB_RUN_ID', 'local')}-reconcile"
        r = self._ponte().claim(worker, event_type="powerball.draw_result",
                                lease_seconds=lease_seconds)
        if not r:
            return None
        depois = self._ponte().status(chave_negocio)
        if not depois or str(depois.get("status")) != "in_flight":
            raise RuntimeError(
                f"OUTBOX_CLAIM_DIVERGENTE: reivindicou {r.get('outbox_event_id')}, mas a chave "
                f"{chave_negocio} continua em {(depois or {}).get('status')} — o que foi "
                f"reivindicado era obrigacao de outro sorteio")
        return r

    def status_outbox(self, chave_negocio):
        """Estado da obrigacao, sem payload. Devolve {'status', 'attempt_count', 'dead_at'}."""
        if self._modo_teste():
            return None
        return self._ponte().status(chave_negocio)

    def recupera_leases(self):
        """Devolve ao pool obrigacoes cujo dono morreu. Sem isto elas ficam presas para sempre."""
        if self._modo_teste():
            return None
        return self._ponte().recover_expired_leases()

    def new_correlation_id(self):
        if self._modo_teste():
            return "test-corr"
        return self._ponte().new_correlation_id()

    def key_draw_result(self, draw_id):
        if self._modo_teste():
            return f"powerball:draw-result:{draw_id}:v1"
        return self._ponte().key_powerball_result(draw_id)


class Deps:
    """Fronteiras externas injetaveis. O padrao e a producao."""
    def __init__(self, ledger=None, send_email=None, resolve_recipients=None, bridge=None,
                 liquida_caixa=None):
        producao = ledger is None
        if ledger is None:
            import powerball_notification as _pn
            ledger = _pn
        self.ledger = ledger
        # Escreve no livro e faz commit: so a producao liquida por padrao. Um teste que injeta o
        # ledger nunca toca no livro real sem pedir.
        self.liquida_caixa = liquida_caixa or (
            liquida_caixa_antes_do_email if producao else (lambda draw_id: "NAO_EXECUTADO"))
        self.send_email = send_email or _default_send_email
        self.resolve_recipients = resolve_recipients or _default_resolve_recipients
        self.bridge = bridge or _PonteM8M9()


def _default_send_email(game_type, entry_refs):
    """Transporte de producao.

    ─── O DEFEITO QUE ISTO FECHA (2026-08-10) ──────────────────────────────────────────────────

    A versao anterior recebia `entry_refs` e IGNORAVA: chamava `send_result_email.py --send-all`,
    que difunde para TODOS os participantes do sorteio ativo. Todo o alvejamento por destinatario
    do ledger -- o mecanismo que existe para que os 14 que ja receberam o resultado de 08/08 nunca
    recebam de novo -- era descartado exatamente na fronteira onde importa.

    Na validacao controlada com o workflow armado, o ciclo calculou `alvos = ['Rodrigo Hajj']`,
    reportou `providerCalls: 1`, e chamou um transporte que teria mirado os 15.

    Nem a matriz de crash nem o gate de consumidor pegaram isso: os dois injetam um `send_email`
    falso. Provaram que o ledger e consumido; nunca provaram que o TRANSPORTE obedece a lista.

    ─── POR QUE FALHA FECHADA ──────────────────────────────────────────────────────────────────

    O sender so sabe difundir. Enquanto ele nao souber enviar para um subconjunto, entregar a ele
    uma lista parcial e mentir sobre o que vai acontecer. Entao: se o alvo nao for exatamente o
    conjunto completo, o transporte RECUSA em vez de difundir.
    """
    esperados = _default_resolve_recipients(_ultimo_sorteio_com_resultado() or {})
    alvo = set(entry_refs or [])
    if not alvo:
        return {"accepted": [], "failed": [], "uncertain": [],
                "stdout": "TRANSPORTE_RECUSADO: lista de alvos vazia", "providerInvoked": False}
    if not esperados:
        # FALHA FECHADA. A versao anterior era `if esperados and ...`: com o conjunto esperado
        # desconhecido, o guard simplesmente nao rodava e a difusao acontecia. Nao saber quem
        # deveria receber e a razao MAIS forte para nao difundir, nao a mais fraca.
        return {"accepted": [], "failed": list(alvo), "uncertain": [],
                "stdout": ("TRANSPORTE_RECUSADO: nao foi possivel determinar o conjunto esperado "
                           "de destinatarios; difundir as cegas reenviaria para quem ja recebeu"),
                "providerInvoked": False}
    if alvo != set(esperados):
        # Envio parcial pedido a um transporte que so difunde.
        return {"accepted": [], "failed": list(alvo), "uncertain": [],
                "stdout": (f"TRANSPORTE_INCAPAZ_DE_ALVEJAR: pedido para {len(alvo)} de "
                           f"{len(esperados)} destinatarios, mas --send-all difunde para todos. "
                           f"Recusado para nao reenviar a quem ja recebeu."),
                "providerInvoked": False}

    proc = subprocess.run(["python3", SEND_EMAIL_SCRIPT, "--send-all", game_type],
                          capture_output=True, text=True)
    # A saida do sender e ECOADA. Antes ficava capturada e invisivel, entao um envio real nao
    # deixava rastro nenhum no log do workflow -- impossivel auditar depois se saiu e-mail.
    if proc.stdout:
        print("--- saida do sender ---")
        print(proc.stdout[-3000:])
    if proc.stderr:
        print("--- erros do sender ---")
        print(proc.stderr[-1500:])
    # PROVIDER_INVOKED — EFEITO, nao intencao (2026-08-11).
    #
    # Esta chave era `True` fixo, para qualquer desfecho do sender. Mas o sender tem portoes
    # PROPRIOS, em `build_send_plan`, que retornam ANTES de qualquer chamada ao provedor:
    # conjunto de destinatarios incompleto, sorteio nao final, conteudo divergente, configuracao
    # invalida. No ciclo de recuperacao do sorteio de 08/10 o sender parou em
    # RECIPIENT_SET_INCOMPLETE, nenhum e-mail saiu, e o registro do ciclo afirmou
    # "chamadas ao provedor TENTADAS = 15".
    #
    # E a MESMA classe de defeito que o comentario acima ja documenta para `providerCalls`: um
    # contador de efeito colateral que conta a intencao mente exatamente quando se precisa dele,
    # que e depois de uma falha. Aqui o desfecho e lido do STATUS que o proprio sender imprime.
    PRE_PROVEDOR = {"RECIPIENT_SET_INCOMPLETE", "DRAW_NOT_FINAL", "SOURCE_INVALID",
                    "CONTENT_VALIDATION_FAILED", "CONFIGURATION_INVALID",
                    "SEND_DISABLED", "DRY_RUN_OK", "SUCCESS_NO_ACTION"}
    status_sender = ""
    for linha in (proc.stdout or "").splitlines():
        if linha.startswith("STATUS: "):
            status_sender = linha[len("STATUS: "):].strip()
    tocou_provedor = status_sender not in PRE_PROVEDOR

    aceitos = [] if proc.returncode != 0 else list(entry_refs)
    return {"accepted": aceitos, "failed": [] if proc.returncode == 0 else list(entry_refs),
            "uncertain": [], "stdout": proc.stdout[-400:], "returncode": proc.returncode,
            "senderStatus": status_sender, "providerInvoked": tocou_provedor}


def _ultimo_sorteio_com_resultado():
    for d in reversed(parse_draws(load_data_js()) or []):
        if (d.get("participants") or d.get("sharedTickets")) and (d.get("result") or {}).get("numbers"):
            return d
    return None


def _default_resolve_recipients(draw):
    """Referencias OPACAS dos participantes. Endereco nunca passa por aqui."""
    return [str(p.get("nome") or p.get("name") or "").strip()
            for p in (draw.get("participants") or [])
            if (p.get("nome") or p.get("name"))]


def _obs(rel, **campos):
    """Acumula o registro de observabilidade do ciclo.

    Existe para que a pergunta "o que aconteceu naquela noite?" seja respondivel SO pelo log do
    GitHub Actions, sem acesso ao banco e sem reproduzir nada. Cada campo responde uma pergunta
    concreta que ja precisei responder e nao consegui.

    Nunca recebe endereco de e-mail, segredo, token ou payload privado -- so contagens,
    referencias opacas e estados.
    """
    rel.setdefault("obs", {}).update(campos)


def _imprime_obs(rel):
    o = rel.get("obs", {})
    print("\n" + "=" * 60)
    print("  REGISTRO DO CICLO (sem PII, sem segredo)")
    print("=" * 60)
    for chave, rotulo in [
            ("drawEvaluated",        "sorteio avaliado"),
            ("drawTimePassed",       "hora do sorteio ja passou"),
            ("drawTimeReason",       "  detalhe do portao temporal"),
            ("upstreamResultExists", "resultado existia na fonte"),
            ("upstreamResultDate",   "  data devolvida pela fonte"),
            ("upstreamStatus",       "  status da consulta"),
            ("resultReconciled",     "resultado reconciliado agora"),
            ("idempotencyKey",       "chave de idempotencia"),
            ("jobStatusBefore",      "estado do job ao entrar"),
            ("expectedRecipients",   "destinatarios esperados"),
            ("resolvedRecipients",   "destinatarios resolvidos"),
            ("claimedRecipients",    "destinatarios reivindicados"),
            ("providerCallsAttempted", "chamadas ao provedor TENTADAS"),
            ("providerRefused",      "  transporte recusou"),
            ("acceptedCount",        "aceitos"),
            ("failedCount",          "falhados"),
            ("uncertainCount",       "incertos"),
            ("finalState",           "estado final do ciclo"),
            ("exitReason",           "motivo da saida")]:
        if chave in o:
            print(f"    {rotulo:<34} {o[chave]}")
    print("=" * 60)


# Contador de EFEITO, não de intenção. Incrementado no ponto exato em que o provedor é tocado,
# para que qualquer relato de falha possa dizer a verdade sobre quantos e-mails já saíram.
_PROVIDER_CALLS_REAIS = {"n": 0}


def _liquida_outbox(deps, rel, desfecho, corr, draw_id, esperados, aceitos, falhos, incertos):
    """Liquida a obrigacao e registra o que aconteceu. Sem evento, nao ha o que liquidar."""
    eid = rel.get("outboxEventId")
    if not eid:
        return
    try:
        estado = deps.bridge.settle(eid, desfecho,
                                    provider_message_id=f"powerball-{draw_id}",
                                    failure_category=None if desfecho == "success" else "delivery")
    except Exception as exc:
        # NAO engole: o estado do outbox passa a divergir do ledger, e isso tem de aparecer.
        rel["outboxSettleError"] = str(exc)[:200]
        raise
    rel["outboxState"] = estado

    # ── A AUDITORIA VEM DEPOIS DE TUDO QUE E DURAVEL, E NAO PODE DESFAZER NADA ──────────────
    #
    # Neste ponto os e-mails ja sairam, o ledger por destinatario ja registrou os aceites e a
    # obrigacao ja esta liquidada. Se o registro de auditoria falhar agora, NADA disso deixou de
    # ser verdade — e em producao ele falha de verdade: o log da run 31679185588 mostra
    # "Audit log failed (continuing): HTTP Error 404" em toda linha.
    #
    # Deixar a excecao subir daqui transformava uma execucao COMPLETAMENTE bem-sucedida em saida
    # 2 sem classificacao. Isso e o pior dos dois mundos: nao desfaz nada (o efeito ja aconteceu)
    # e ainda pinta o painel de vermelho por um motivo que nao pede acao sobre a entrega. Ruido
    # constante e como uma falha DE VERDADE passa despercebida — este repositorio ja escreveu
    # isso em `ESTADOS_OK` e vale igual aqui.
    #
    # Engolir tambem esta fora de questao: um caminho de auditoria que engole erro passa a
    # impressao de registro onde nao ha. Entao o erro e REGISTRADO no relatorio e vira um estado
    # de ATENCAO proprio — alguem olha, e ninguem reenvia e-mail por causa disso.
    try:
        deps.bridge.emit_audit("draw.result_notified", "draw", draw_id,
                               metadata={"expected": len(esperados), "accepted": aceitos,
                                         "failed": falhos, "uncertain": incertos,
                                         "providerCalls": rel.get("providerCalls", 0),
                                         "outboxState": estado},
                               correlation_id=corr)
    except Exception as exc:  # noqa: BLE001
        rel["auditError"] = str(exc)[:200]


def _reconcilia_outbox_orfao(deps, rel, corr, draw_id):
    """
    Fecha uma obrigacao que sobreviveu a entrega. NUNCA chama o provedor.

    E a recuperacao da run 31679185588: 16 e-mails aceitos, ledger em `sent`, obrigacao presa.
    Quem prova que a entrega aconteceu e o ledger POR DESTINATARIO — o outbox nao reenvia nada,
    ele so registra que a obrigacao existiu e terminou. Entao aqui a liquidacao e derivada de um
    fato ja durave1, e o contador de chamadas ao provedor permanece intocado de proposito: se
    algum dia esta funcao precisar enviar alguma coisa, o teste que conta chamadas fica vermelho.
    """
    chave = deps.bridge.key_draw_result(draw_id)
    try:
        st = deps.bridge.status_outbox(chave)
    except Exception as exc:  # noqa: BLE001
        rel["outboxReconcileError"] = str(exc)[:200]
        return
    if not st:
        return
    estado_atual = str(st.get("status") or "")
    rel["outboxStatusAntes"] = estado_atual
    if estado_atual not in ("pending", "in_flight"):
        return   # ja liquidada; nada a fazer

    # `settle_outbox_event` so aceita `in_flight`. Uma obrigacao em `pending` precisa ser
    # reivindicada antes — foi a etapa que faltava e derrubou a run inteira.
    evento_id = None
    if estado_atual == "pending":
        try:
            r = deps.bridge.claim_outbox_por_chave(chave)
            evento_id = (r or {}).get("outbox_event_id")
        except Exception as exc:  # noqa: BLE001
            rel["outboxReconcileError"] = f"claim: {str(exc)[:180]}"
            return
    else:
        # `in_flight` com dono morto: o lease precisa expirar e voltar ao pool antes de alguem
        # poder reivindicar. Pedir a recuperacao e barato e idempotente.
        try:
            deps.bridge.recupera_leases()
            r = deps.bridge.claim_outbox_por_chave(chave)
            evento_id = (r or {}).get("outbox_event_id")
        except Exception as exc:  # noqa: BLE001
            rel["outboxReconcileError"] = f"recover+claim: {str(exc)[:180]}"
            return
    if not evento_id:
        rel["outboxReconcile"] = "NAO_REIVINDICAVEL_AGORA"
        return

    try:
        novo = deps.bridge.settle(evento_id, "success",
                                  provider_message_id=f"powerball-{draw_id}",
                                  failure_category=None)
    except Exception as exc:  # noqa: BLE001
        rel["outboxReconcileError"] = f"settle: {str(exc)[:180]}"
        return
    rel["outboxReconcile"] = "LIQUIDADA_SEM_ENVIO"
    rel["outboxState"] = novo
    deps.bridge.emit_audit("draw.outbox_reconciled", "draw", draw_id,
                           metadata={"de": estado_atual, "para": novo, "providerCalls": 0,
                                     "motivo": "ledger ja marcava entrega concluida"},
                           correlation_id=corr)


LEDGER_REL = "bolao/loterias/config/lottery_ledger.jsonl"
STATUS_REL = "bolao/loterias/config/lottery_status.json"
LOTERIAS_SCRIPTS = os.path.join(REPO_ROOT, "bolao", "loterias", "scripts")


def liquida_caixa_antes_do_email(draw_id, run=subprocess.run):
    """Fecha o livro-razão deste sorteio e regenera `lottery_status.json` ANTES do e-mail.

    Em 2026-11-02 o e-mail de resultado mostrou o caixa de 31/10 ("Prêmio deste sorteio $36",
    saldo $38) com US$432 ganhos: a liquidação (`settle_draw.py`) era manual e o status era de
    antes do sorteio. Os dois passos são idempotentes e não tocam no provedor. Só roda quando o
    livro ainda não tem nenhum lançamento deste sorteio, então execuções seguintes não geram
    commit novo. Falha não impede o e-mail: o bloco do caixa sabe que não está fechado e diz isso.
    """
    ledger = os.path.join(REPO_ROOT, LEDGER_REL)
    try:
        with open(ledger, encoding="utf-8") as f:
            if any(json.loads(l).get("poolId") == draw_id for l in f if l.strip()):
                return "JA_LIQUIDADO"
    except FileNotFoundError:
        pass
    try:
        run(["python3", os.path.join(LOTERIAS_SCRIPTS, "settle_draw.py"), "--draw", draw_id],
            check=True, cwd=LOTERIAS_SCRIPTS)
        run(["python3", os.path.join(LOTERIAS_SCRIPTS, "lottery_status.py"),
             "--out", os.path.join(REPO_ROOT, STATUS_REL)], check=True, cwd=LOTERIAS_SCRIPTS)
        run(["git", "-C", REPO_ROOT, "add", LEDGER_REL, STATUS_REL], check=True)
        run(["git", "-C", REPO_ROOT, "commit", "-m",
             f"Powerball: livro-razao e caixa do sorteio de {draw_id} (automatico)"], check=True)
    except (subprocess.CalledProcessError, OSError) as e:
        print(f"⚠️  Liquidação do caixa de {draw_id} falhou ({e}); o e-mail sai sem o caixa")
        return "FALHOU"
    print(f"✓ Livro-razão e caixa de {draw_id} fechados antes do e-mail")
    return "LIQUIDADO"


def run_lifecycle(game_type="powerball", dry_run=False, force_resend=False, deps=None):
    """Ciclo completo: reconcilia resultado, depois trata a notificacao. Devolve o relatorio.

    E ESTA a funcao que o workflow chama. Qualquer caminho de envio passa por aqui.
    """
    deps = deps or Deps()
    corr = deps.bridge.new_correlation_id()
    rel = {"resultReconciled": False, "notificationState": None, "providerCalls": 0,
           "wouldSend": False, "reason": None}

    # ── FATO 1: RESULTADO ──────────────────────────────────────────────────────────────────
    reconciliou = check_and_update_results(game_type, dry_run=dry_run, force_resend=force_resend)
    rel["resultReconciled"] = bool(reconciliou)
    if _ATRASO:
        rel["resultOverdue"] = dict(_ATRASO)

    # O sorteio alvo e seu resultado, LIDOS do estado canonico -- nao do retorno acima. Um
    # resultado reconciliado numa execucao ANTERIOR tem de continuar o ciclo de notificacao;
    # parar aqui porque "nada mudou agora" foi o defeito que deixou notificacao pendente para
    # sempre.
    draws = parse_draws(load_data_js()) or []
    alvo = None
    for d in reversed(draws):
        if not (d.get("participants") or d.get("sharedTickets")):
            continue
        if (d.get("result") or {}).get("numbers"):
            alvo = d
            break
    if not alvo:
        rel["reason"] = "NENHUM_SORTEIO_COM_RESULTADO"
        return rel

    result = alvo["result"]
    draw_id = alvo["id"]
    game_type = alvo.get("gameType") or game_type
    ocorreu, porque_tempo = draw_has_occurred(alvo)
    _obs(rel, drawEvaluated=draw_id, drawTimePassed=ocorreu, drawTimeReason=porque_tempo,
         upstreamResultExists=bool((result or {}).get("numbers")),
         upstreamResultDate=(result or {}).get("drawDate", draw_id),
         resultReconciled=rel["resultReconciled"],
         idempotencyKey=deps.ledger.draw_key(draw_id) if hasattr(deps.ledger, "draw_key") else None)

    # O caixa do e-mail tem de ser o deste sorteio (ver liquida_caixa_antes_do_email).
    if not dry_run:
        rel["caixa"] = getattr(deps, "liquida_caixa", lambda _id: "NAO_EXECUTADO")(draw_id)

    # ── FATO 2: NOTIFICACAO ────────────────────────────────────────────────────────────────
    disponivel, porque = deps.ledger.ledger_available()
    if not disponivel:
        # Sem ledger nao ha idempotencia duravel. Enviar as cegas e o defeito original.
        rel["notificationState"] = "LEDGER_INDISPONIVEL"
        rel["reason"] = porque
        return rel

    ja = deps.ledger.get_job(draw_id)

    # AÇÃO MANUAL PENDENTE — o ciclo automatico nao toca.
    #
    # O job de 2026-08-08 e uma entrega parcial historica: 14 receberam, o Rodrigo nao. Reenviar
    # sozinho e errado por dois motivos. Primeiro, o transporte atual so difunde, entao "reenviar
    # para um" nao existe -- ou manda para os 15 de novo, ou nao manda. Segundo, e uma decisao de
    # negocio do Eduardo, nao um retry.
    #
    # Sem esta guarda, cada execucao agendada -- de 10 em 10 minutos, a noite toda -- alvejaria o
    # 08/08 (o ultimo sorteio COM resultado ate o de hoje sair), tentaria o catch-up, seria
    # corretamente recusada pelo transporte, e sairia com codigo 1. Falha vermelha a cada 10
    # minutos esconde a falha de verdade quando ela vier.
    _obs(rel, jobStatusBefore=(ja or {}).get("status", "NENHUM"))

    if deps.ledger.requires_manual_action(draw_id):
        rel["notificationState"] = "AGUARDA_ACAO_MANUAL"
        rel["reason"] = ("entrega parcial historica: exige decisao explicita, "
                         "nao retry automatico")
        return rel

    if ja and ja["status"] == deps.ledger.SENT:
        # ENTREGA CONCLUIDA, OBRIGACAO TALVEZ NAO.
        #
        # Este retorno antecipado e o que impede reenvio, e tem de continuar impedindo. Mas ate
        # 2026-08-13 ele saia SEM olhar para o outbox — e foi assim que o sorteio de 12/08 ficou
        # com os 16 e-mails entregues, o ledger em `sent`, e a obrigacao presa em `pending` para
        # sempre: nenhuma execucao seguinte chegava perto dela outra vez.
        #
        # Fechar a obrigacao aqui NAO toca no provedor. A entrega ja aconteceu e o ledger por
        # destinatario e a prova; o outbox so precisa parar de afirmar que ha algo pendente.
        rel["notificationState"] = "ALREADY_COMPLETED"
        rel["reason"] = "notificacao ja concluida para este sorteio"
        _reconcilia_outbox_orfao(deps, rel, corr, draw_id)
        return rel

    esperados = deps.resolve_recipients(alvo)
    resolvidos = deps.resolve_recipients(alvo)   # resolucao real de contato acontece no sender
    completo = len(esperados) == len(resolvidos) and len(esperados) > 0

    _obs(rel, expectedRecipients=len(esperados), resolvedRecipients=len(resolvidos))

    ok_conteudo, motivo = deps.ledger.check_content_immutability(
        draw_id, result, esperados, alvo.get("finance"))
    if not ok_conteudo:
        rel["notificationState"] = "CONTENT_CONFLICT"
        rel["reason"] = motivo
        return rel

    deps.ledger.ensure_job(draw_id, result, esperados, alvo.get("finance"))

    if not completo:
        rel["notificationState"] = "RECIPIENT_SET_INCOMPLETE"
        rel["reason"] = f"esperados={len(esperados)} resolvidos={len(resolvidos)}"
        return rel

    rel["wouldSend"] = True
    if dry_run:
        rel["notificationState"] = "READY_DRY_RUN"
        return rel

    # ── A OBRIGACAO VIRA LINHA (M9) ────────────────────────────────────────────────────────
    #
    # Chave derivada do SORTEIO, nao do relogio: se o processo morrer entre aqui e o envio, a
    # execucao seguinte recomputa a mesma chave e reencontra a obrigacao em vez de criar outra.
    #
    # O ledger POR DESTINATARIO continua sendo a autoridade de transporte -- `retryable_recipients`
    # decide quem recebe. O outbox envolve o envio; nunca escolhe destinatario. Se escolhesse,
    # existiriam dois caminhos para o mesmo e-mail.
    chave_negocio = deps.bridge.key_draw_result(draw_id)
    evento_id, criado_agora = deps.bridge.emit_outbox(
        chave_negocio, "powerball.draw_result",
        payload={"drawId": draw_id, "expectedRecipients": len(esperados)},
        correlation_id=corr)
    rel["outboxEventId"] = evento_id
    rel["outboxCreated"] = criado_agora

    # REIVINDICAR ANTES DE LIQUIDAR. `emit_outbox_event` cria a linha em `pending`; o banco só
    # aceita liquidar o que está `in_flight`. Faltava este passo, então `settle_outbox_event`
    # levantava TRANSICAO_ILEGAL SEMPRE — inclusive na execução 31679185588, depois de os 16
    # e-mails já terem saído. A obrigação ficava eternamente pendente e o workflow terminava
    # vermelho por um motivo que não tinha nada a ver com a entrega.
    #
    # Reivindicar não é cerimônia: é o que faz o lease existir. Sem ele, dois workers processam
    # a mesma obrigação e nenhum dos dois consegue encerrá-la.
    # A REIVINDICAÇÃO É UM PORTÃO, NÃO UM REGISTRO.
    #
    # A primeira versão desta correção reivindicava e, se falhasse, ANOTAVA o erro e seguia em
    # frente. Isso reproduz a run 31679185588 inteira: os 16 e-mails saem, `settle` levanta
    # TRANSICAO_ILEGAL porque o evento nunca saiu de `pending`, e o processo morre depois de já
    # ter notificado gente real. O sintoma tinha sido tratado; a ORDEM, não.
    #
    # Se a obrigação não está reivindicada, não existe lease. Sem lease, dois workers podem estar
    # aqui ao mesmo tempo e nenhum consegue fechar. Então: sem reivindicação, o provedor não é
    # tocado. Falhar antes de enviar custa um ciclo; falhar depois custa e-mail duplicado.
    if evento_id:
        try:
            reivindicacao = deps.bridge.claim_outbox(evento_id)
        except Exception as exc:  # noqa: BLE001
            rel["outboxClaimError"] = str(exc)[:200]
            rel["outboxClaimed"] = False
            rel["notificationState"] = "OUTBOX_CLAIM_FALHOU"
            rel["reason"] = (f"não foi possível reivindicar a obrigação {evento_id}: "
                             f"{str(exc)[:120]} — NENHUM e-mail enviado, de propósito")
            rel["providerCalls"] = 0
            return rel
        rel["outboxClaimed"] = bool(reivindicacao)
        if not reivindicacao:
            # `claim_outbox_event` devolve vazio quando não há PENDENTE elegível: ou outro worker
            # está com o lease, ou um worker morto ainda o segura. Nos dois casos a resposta certa
            # é esperar (o lease expira e `recover_expired_outbox_leases` devolve a linha), não
            # enviar sem poder liquidar depois.
            rel["notificationState"] = "ALREADY_CLAIMED"
            rel["reason"] = (f"obrigação {evento_id} não está pendente para reivindicar — outro "
                             f"worker a detém ou o lease ainda não expirou")
            rel["providerCalls"] = 0
            return rel

    worker = f"gha-{os.environ.get('GITHUB_RUN_ID', 'local')}"
    reivindicado = deps.ledger.claim(draw_id, worker)
    if not reivindicado:
        # Outra execucao esta com o lease. NOOP, nao erro.
        rel["notificationState"] = "ALREADY_CLAIMED"
        return rel

    # Um dono anterior pode ter morrido no meio do transporte. Antes de decidir para quem
    # enviar, resolve os orfaos: SENDING vira UNCERTAIN, que nao e reenviado automaticamente.
    if hasattr(deps.ledger, "reconcile_orphaned_sending"):
        deps.ledger.reconcile_orphaned_sending(draw_id)

    alvos = deps.ledger.retryable_recipients(draw_id)

    # SEM FALLBACK. Ate 2026-08-10 esta linha era `retryable_recipients(...) or esperados`, e a
    # lista VAZIA -- que significa "todos ja foram aceitos" -- e falsa em Python, entao o `or`
    # caia para TODOS os destinatarios. Um crash depois do aceite e antes do settle reenviava o
    # mesmo e-mail para as 15 pessoas. Era a catastrofe de 08/08 codificada na orquestracao.
    # Nada a reenviar significa nada a reenviar: fecha o job a partir do estado por destinatario.
    if not alvos:
        final = deps.ledger.settle(draw_id)
        rel["notificationState"] = final["status"]
        rel["reason"] = final.get("reason") or "nada pendente: conclusao reconstruida do estado"
        rel["providerCalls"] = 0
        # Nada pendente = obrigacao cumprida. Liquidar como sucesso SEM tocar no provedor e o
        # caminho certo: o ledger ja sabe que todos foram aceitos.
        _liquida_outbox(deps, rel, "success", corr, draw_id, esperados, 0, 0, 0)
        return rel

    _obs(rel, claimedRecipients=len(alvos))
    for ref in alvos:
        deps.ledger.record_recipient(draw_id, ref, deps.ledger.R_SENDING)
    saida = deps.send_email(game_type, alvos)

    # CHAMADAS REAIS, nao pretendidas. Ate 2026-08-10 esta linha era `len(alvos)`, atribuida
    # antes de olhar o desfecho -- entao o relatorio afirmava `providerCalls: 1` mesmo quando o
    # transporte tinha RECUSADO e nenhum provedor fora tocado. Foi por isso que eu li a validacao
    # controlada como "o provedor foi chamado" e passei horas tratando entrega que nunca houve.
    # Um contador de efeito colateral tem de contar o efeito, nunca a intencao.
    tocou = saida.get("providerInvoked")
    if tocou is None:
        # Sem declaracao explicita, deduz do desfecho: recusa nao produz aceito nem falha vinda
        # do provedor. Transportes que recusam devolvem `failed` com stdout de recusa.
        recusou = str(saida.get("stdout", "")).startswith("TRANSPORTE_")
        tocou = not recusou
    rel["providerCalls"] = len(alvos) if tocou else 0
    rel["providerRefused"] = not tocou
    _PROVIDER_CALLS_REAIS["n"] += rel["providerCalls"]
    for ref in saida.get("accepted", []):
        deps.ledger.record_recipient(draw_id, ref, deps.ledger.R_ACCEPTED)
    for ref in saida.get("failed", []):
        deps.ledger.record_recipient(draw_id, ref, deps.ledger.R_FAILED)
    for ref in saida.get("uncertain", []):
        deps.ledger.record_recipient(draw_id, ref, deps.ledger.R_UNCERTAIN)

    final = deps.ledger.settle(draw_id)
    rel["notificationState"] = final["status"]
    rel["reason"] = final.get("reason")

    # O desfecho do outbox ESPELHA o do ledger; nao e recalculado. Duas fontes de verdade sobre a
    # mesma entrega e como se cria divergencia entre "foi enviado" e "consta como enviado".
    n_aceitos = len(saida.get("accepted", []))
    n_falhos = len(saida.get("failed", []))
    n_incertos = len(saida.get("uncertain", []))
    if not tocou:
        # NENHUM PROVEDOR FOI CHAMADO. Isto e verificado ANTES do status do ledger, de proposito.
        #
        # "O transporte nao foi tocado" e um fato direto e local; o status agregado do ledger e
        # uma conclusao derivada de varios estados por destinatario. Quando os dois discordam, o
        # fato ganha -- marcar `success` para um envio que nunca aconteceu e a forma mais cara de
        # errar aqui, porque fecha a obrigacao e ninguem recebeu nada.
        #
        # Na pratica os dois nao discordam: recusa faz o ledger registrar FAILED. Mas a ordem
        # certa nao custa nada e remove a possibilidade.
        desfecho = "transient_failure"
    elif final["status"] == deps.ledger.SENT:
        desfecho = "success"
    elif n_incertos:
        # INCERTO nunca e reenviado as cegas. Vai para dead: exige decisao humana, que e
        # exatamente a semantica que o 08/08 ensinou.
        desfecho = "permanent_failure"
    else:
        desfecho = "transient_failure"
    _liquida_outbox(deps, rel, desfecho, corr, draw_id, esperados,
                    n_aceitos, n_falhos, n_incertos)

    _obs(rel, providerCallsAttempted=rel["providerCalls"],
         providerRefused=rel.get("providerRefused", False),
         acceptedCount=len(saida.get("accepted", [])),
         failedCount=len(saida.get("failed", [])),
         uncertainCount=len(saida.get("uncertain", [])),
         finalState=final["status"], exitReason=final.get("reason"))
    return rel


# ── SEMANTICA DE SAIDA ─────────────────────────────────────────────────────────────────────────
#
# "Ainda nao ha resultado" e um ESTADO DE NEGOCIO NORMAL, nao uma falha de infraestrutura. O cron
# roda de 10 em 10 minutos por varias horas em cada noite de sorteio; a esmagadora maioria dessas
# execucoes acontece antes do sorteio. Se cada uma delas aparecesse vermelha no GitHub Actions, o
# painel viraria ruido -- e ruido constante e como uma falha DE VERDADE passa despercebida.
#
# O criterio nao e "deu tudo certo?", e "alguem precisa agir?".
ESTADOS_OK = {
    None,                      # nada a fazer ainda
    "READY_DRY_RUN",           # dry-run chegou ate onde podia
    "ALREADY_COMPLETED",       # ja notificado; nova execucao e no-op por desenho
    "ALREADY_CLAIMED",         # outra execucao esta com o lease; nao e conflito
    "sent",                    # concluido
    "NENHUM_SORTEIO_COM_RESULTADO",
    "AGUARDA_ACAO_MANUAL",     # decisao de negocio pendente nao e falha de infraestrutura
}
ESTADOS_ATENCAO = {
    "RECIPIENT_SET_INCOMPLETE",   # falta contato -- alguem tem de arrumar antes do sorteio
    "CONTENT_CONFLICT",           # conteudo divergente de um job ativo
    "LEDGER_INDISPONIVEL",        # sem idempotencia duravel nao se envia
    "OUTBOX_CLAIM_FALHOU",        # nao deu para reivindicar: nada foi enviado, mas alguem olha
    "failed_retryable",
    "failed_permanent",           # UNCERTAIN: exige revisao humana
}


def main():
    dry_run = "--dry-run" in sys.argv
    force_resend = "--force-resend" in sys.argv
    try:
        rel = run_lifecycle("powerball", dry_run=dry_run, force_resend=force_resend)
    except Exception as e:
        # Excecao inesperada NUNCA vira verde. Foi assim que tres execucoes falharam em
        # 2026-08-10: o ledger tentou usar a CLI do Supabase, que so existe na maquina de
        # desenvolvimento, e o RuntimeError subiu ate aqui sem tratamento nenhum.
        print(f"\n🛑 FALHA INESPERADA: {type(e).__name__}: {e}")
        # NUNCA DEDUZIR CHAMADA AO PROVEDOR DO TEXTO DO ERRO.
        #
        # Esta linha dizia `PROVIDER_CALLS = 0` quando a mensagem não continha "send". Em
        # 2026-08-13 a exceção foi `settle_outbox_event falhou: ... TRANSICAO_ILEGAL` — sem a
        # palavra "send" — e o relatório afirmou zero envios DEPOIS de 16 e-mails reais terem
        # sido aceitos pelo provedor. Uma afirmação sobre notificação de gente real derivada de
        # busca de substring em mensagem de erro.
        #
        # O contador é global e é incrementado no ponto do efeito. Se ele não foi tocado, é
        # porque a exceção veio antes; se foi, o número é o que aconteceu, não o que se supõe.
        n = _PROVIDER_CALLS_REAIS["n"]
        print(f"   PROVIDER_CALLS = {n} (contador de efeito, não inferência do texto do erro)")
        if n:
            print(f"   ATENÇÃO: {n} chamada(s) ao provedor JÁ ocorreram antes desta falha. "
                  f"NÃO rerodar cegamente — reconciliar o estado por destinatário primeiro.")
        return 2

    _obs(rel, finalState=rel.get("notificationState"), exitReason=rel.get("reason"))
    _imprime_obs(rel)
    print("\n" + "=" * 60)
    for k in ("resultReconciled", "notificationState", "providerCalls", "wouldSend", "reason"):
        print(f"  {k}: {rel.get(k)}")

    estado = rel.get("notificationState")

    # Auditoria que falhou DEPOIS de tudo dar certo: pede olhada, nao pede reenvio. Sai 1
    # (atencao) em vez de 2 (nao classificado), e o motivo aparece por escrito — o que aconteceu
    # com a entrega ja esta dito nas linhas acima.
    if rel.get("auditError"):
        print(f"  ATENCAO: a entrega foi concluida e o REGISTRO DE AUDITORIA falhou depois: "
              f"{rel['auditError']}")
        print(f"           providerCalls={rel.get('providerCalls')} — nada a reenviar.")
        if estado in ESTADOS_OK:
            print("  EXIT: 1 — auditoria pendente sobre uma entrega ja concluida")
            print("=" * 60)
            return 1

    if estado in ESTADOS_ATENCAO:
        print(f"  EXIT: 1 — '{estado}' exige atencao operacional")
        print("=" * 60)
        return 1
    if estado not in ESTADOS_OK:
        # Estado novo que ninguem classificou. Nao se assume que e benigno.
        print(f"  EXIT: 2 — estado NAO CLASSIFICADO: '{estado}'")
        print("=" * 60)
        return 2
    atraso = rel.get("resultOverdue") or {}
    if atraso.get("vermelho"):
        print(f"  EXIT: 1 — resultado de {atraso['draw']} atrasado {atraso['horas']}h "
              f"({atraso['status']}); o e-mail do resultado nao saiu")
        print("=" * 60)
        return 1
    print(f"  EXIT: 0 — '{estado}' e um estado normal, nada a fazer")
    print("=" * 60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
