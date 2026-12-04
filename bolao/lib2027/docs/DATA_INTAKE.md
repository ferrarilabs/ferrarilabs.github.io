# Libertadores - 2027 — entrada dos dados oficiais (contrato + runbook)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair."

**O bolão começa na fase de grupos** (decisão do Eduardo, 2026-12-03: "Libertadores: mesma regra da
copa do mundo/copa do brasil. Inscrições na fase de grupos, a gente começa na fase de grupos e não
pré libertadores."). As fases 1, 2 e 3 da pré-Libertadores **não entram no bolão**: o importador
pode LER um sorteio delas (`fase-1`, `fase-2`, `fase-3`, `preliminares`) num arquivo da CONMEBOL,
mas o **ignora com aviso** — nunca grava `data/official/fase-*.json` e nunca cria fase palpitável.
Das preliminares só importa o resultado: quais 4 clubes completam os 32 dos grupos.

Em 03/12/2026 faltam: as **vagas** ainda abertas (`qualified[].club: null`, ligas nacionais terminam
em dezembro), o **sorteio dos grupos** (17/03/2027) com os 96 jogos — é ele que abre a inscrição —,
o **sorteio das oitavas** (02/06/2027) com a chave até a final, e os **horários** de cada perna e da
final (sáb 27/11/2027, jogo único).

Importador: `bolao/lib2027/scripts/import_official.mjs` (Node, sem dependências; valida com o
próprio motor `js/engine.js`). Gate: `bolao/lib2027/scripts/test_import_official.mjs`.

## 1. Conjuntos de dados e onde ficam

| Conjunto | Onde fica | Como chega ao app |
|---|---|---|
| **Vagas (classificados/berths)** | `js/data.js` → `qualified[].club` (id ESPN), `entry`, `status: "FATO"` | o importador grava direto |
| **Clube novo** (fora do catálogo) | `js/data.js` → `clubs[idEspn]` | **à mão** (id ESPN + nome pt-BR + país); o importador recusa clube desconhecido |
| **Sorteio das fases 1, 2, 3 (pré-Libertadores)** | **em lugar nenhum** — fora do bolão | lido e ignorado com aviso |
| **Sorteio dos grupos + 96 jogos** | `data/official/grupos.json` | admin → "Registrar sorteio" → `grupos` (`registerGroupDraw`). Abre as 6 rodadas e a **inscrição**, que fecha 1h antes do 1º jogo da rodada 1 |
| **Sorteio das oitavas + chave** | `data/official/mata-mata.json` | admin → `mata-mata` (`registerKnockoutDraw`; `topology` se o sorteio fixar outro desenho; `kickoffs` de quartas/semi/final) |
| **Horários (kickoffs)** | dentro de cada arquivo acima, por perna | idem; ESPN pode completar depois |
| **Sedes** | não modeladas no motor (mando = `home: "A"|"B"` por perna); a sede da final é DESCONHECIDA e fica em `finalVenue` à mão | — |

Por que arquivos e não o estado: o app é de operador (como o CDB2026) — o sorteio é REGISTRADO, com
proveniência (`source`, `at`). O importador entrega o JSON exatamente como o admin aceita, versionado
no repo, já validado pelas mesmas funções do motor.

## 2. Contrato `lib2027.official.v1`

```json
{
  "contract": "lib2027.official.v1",
  "source": { "url": "https://www.conmebol.com/...", "retrievedAt": "2027-03-17T23:00:00Z" },
  "qualified": [ { "slot": "ARG-2", "club": "17", "entry": "grupos" } ],
  "draws": {
    "fase-1": { "ties": [ "... lido e IGNORADO (pré-Libertadores, fora do bolão) ..." ] },
    "grupos": { "groups": { "A": ["2029", "...", "...", "..."] },
                "matches": [ { "id": "A1-1", "group": "A", "round": 1, "home": "2029", "away": "...", "kickoff": "2027-04-07T21:30:00-03:00" } ] },
    "mata-mata": { "ties": [ { "id": "O1", "teamA": "...", "teamB": "...", "legs": { } } ],
                   "topology": { "Q1": ["W:O1", "W:O8"] },
                   "kickoffs": { "F": { "single": { "kickoff": "2027-11-27T17:00:00-03:00" } } } }
  }
}
```

Regras (todas checadas antes de gravar):

| Regra | Detalhe |
|---|---|
| Clubes | **sempre o id ESPN** (há dois "Nacional" e duas "Universidad Católica"); tem de existir em `clubs` |
| Vagas | `slot` existe; um clube não ocupa duas vagas; `entry` ∈ `grupos`/`fase-2`/`fase-1` (fato do torneio, não fase do bolão); todo clube sorteado tem vaga; nos grupos, exatamente **4** clubes com entrada na pré-Libertadores (os vencedores da fase 3 — FATO 2026/[WIKI-27], INFERÊNCIA para o regulamento 2027) |
| Preliminares | `fase-1`/`fase-2`/`fase-3`/`preliminares` em `draws`: lidos, contados no aviso e **ignorados**; nada é gravado |
| Confrontos | o motor confere: 8 grupos × 4, 16 jogos por rodada, 6 jogos por clube, todos do próprio grupo; no mata-mata, número esperado por fase, ids da fase, clube repetido, `W:<id>` só de fase anterior |
| Forma (R1) | ida e volta = pernas `first`/`second`; a **final** é `SINGLE_MATCH` = só `single`. Qualquer outra perna é recusada |
| Kickoff | ISO **com fuso**; dentro da temporada (15/01–30/11/2027) e a ±6 dias de uma semana oficial da fase (`phases[].weeks`) |
| Prazo (R3) | prazo da fase = 1º kickoff − 1h. Reimportar com horário **mais cedo** antecipa; **mais tarde** na chave mantém o prazo anterior gravando `cutoffAt` (o motor usa o mais cedo). Nos grupos adiar é **recusado** — decisão do Eduardo (o prazo da rodada 1 é também o fim da inscrição) |

## 3. Fonte ESPN (somente leitura)

`--source espn-file A.json …` ou `--source espn-live --dates 20270406,20270407` (uma consulta por
dia, 1 s de pausa, recuo exponencial, UA do curl) em
`https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/scoreboard`.
Só completa **horários** de confrontos/jogos já importados do arquivo oficial, casando pelo **par
de ids ESPN** (nunca por nome); o mandante ESPN define a perna (`teamA` em casa = ida). Nos grupos o
par é **ordenado** (mandante ESPN = `home` do jogo): turno e returno têm o mesmo par de clubes e um
evento nunca grava horário nos dois jogos. Evento sem par vira aviso — inclusive jogo da
pré-Libertadores, que não casa com nada; evento já iniciado é recusado; sem nenhum sorteio
importado = código 4.

## 4. Garantias

`--dry-run` (padrão) não escreve nada; `--apply` grava só o que mudou e é idempotente ("sem
mudança" na 2ª vez); depois de gravar, relê `data.js` e desfaz se as vagas não baterem.
Saída `0` ok · `2` inválido · `3` formato não reconhecido ("publicado mas formato mudou") · `4`
recusado. Em 2/3/4 nada é gravado.

## 5. Runbook — quando a CONMEBOL publicar

O vigia local do organizador (fora do repo) avisa por e-mail quando o artigo de vagas da CONMEBOL
muda ou a ESPN passa a ter jogos da Libertadores 2027.

1. Worktree própria a partir de `origin/main`.
2. Transcrever o que saiu para o contrato da §2 (rascunho fora do repo). Clube novo: cadastrar em
   `clubs` primeiro (id em `https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/teams`).
3. Conferir: `node bolao/lib2027/scripts/import_official.mjs --source official conmebol.json`.
4. Recusou? Corrigir a transcrição; nunca afrouxar o importador. Código 3: adaptar o adaptador num
   PR próprio, com teste.
5. `--apply`; rodar de novo e ver "sem mudança".
6. Registrar no admin: colar `data/official/<fase>.json` em "Registrar sorteio" com a fase certa
   (`grupos` ou `mata-mata` — não há sorteio de preliminar no bolão). Na publicação (banco ligado), o mesmo JSON vai para o
   operador do banco.
7. Release: CHANGELOG, `siteVersion`, `node bolao/scripts/cachebust.mjs write --app=lib2027` (se
   `data.js` mudou), `audit_scoring.py` dos apps, `npm run check`, PR. PENDENTE que continua do
   Eduardo: prorrogação × pênaltis na final única (`rules.singleMatchScoreBasis`).
