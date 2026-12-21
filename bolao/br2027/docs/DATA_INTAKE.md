# BR2027 — entrada dos dados oficiais (contrato + runbook)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair."

**Estado em 21/12/2026:** a CBF publicou em 19/12/2026 a **Tabela Básica** (PDF, só janelas de data,
sem horário/estádio); os 380 jogos estão carregados com horário a definir (`dateWindow`, v0.11). Quando
sair a tabela detalhada de uma rodada, reimportar com `kickoff` preenchido nos jogos dela: o importador
mostra cada mudança (`~`) e o prazo só antecipa.

Em 03/12/2026 a CBF ainda **não publicou a tabela detalhada** da Série A 2027 (rodadas com datas e
horários). A página `https://www.cbf.com.br/futebol-brasileiro/tabelas/campeonato-brasileiro/serie-a/2027`
existe, mas sem competição (`competitionId` indefinido, `phasesList` vazio). Este documento diz
o que o app espera receber e como receber.

Importador: `bolao/br2027/scripts/import_official.py` (Python, só biblioteca padrão).
Gate: `bolao/br2027/tests/test_import_official.py`.

## 1. Conjuntos de dados

| Conjunto | Existe no BR2027? | Onde fica | Quem preenche |
|---|---|---|---|
| **Tabela (fixtures)**: 38 rodadas × 10 jogos, data/horário, mando | sim | `data/espn-normalized.json` (`matches[]`) | `import_official.py fixtures` |
| **Estádios (venues)** | sim, por jogo | `venue` / `city` de cada jogo | idem (vem na tabela) |
| **Prazo de inscrição** | sim | `js/config.js` → `cutoffIso` | idem, **só antecipa** (R3) |
| **Classificados / vagas (os 20 clubes)** | sim, já fixados | `js/data.js` → `teams` | à mão (fonte: `docs/bolao/2027_PLAN.md` §1.1); o importador **valida** todo clube da fonte contra esta lista |
| **Sorteios** | **não** — pontos corridos, sem sorteio de chave | — | — |
| **Ida e volta** | **não** — todo jogo é `single` (R1); `two_leg` é recusado | — | — |

## 2. Contrato `br2027.fixtures.v1` (arquivo oficial transcrito)

Use quando a fonte for a CBF (PDF "Tabela Detalhada" ou a página da tabela salva à mão). Um
arquivo JSON:

```json
{
  "contract": "br2027.fixtures.v1",
  "season": 2027,
  "source": {
    "kind": "cbf-tabela-detalhada",
    "url": "https://www.cbf.com.br/...",
    "retrievedAt": "2027-01-08T15:00:00Z",
    "note": "opcional"
  },
  "matches": [
    { "round": 1, "matchNumber": 1, "kickoff": "2027-01-27T19:00:00-03:00",
      "home": "Flamengo", "away": "Santos", "venue": "Maracanã", "city": "Rio de Janeiro",
      "shape": "single" },
    { "round": 1, "matchNumber": 10, "kickoff": null, "date": "2027-01-28",
      "home": "...", "away": "...", "venue": "...", "city": "..." }
  ]
}
```

| Campo | Regra |
|---|---|
| `contract`, `season` | exatamente `br2027.fixtures.v1` e `2027` |
| `source.url`, `source.retrievedAt` | obrigatórios (proveniência); `retrievedAt` vira `generatedAt` do snapshot |
| `round` | inteiro 1..38; cada rodada presente tem **10 jogos** e cada clube **uma vez** |
| `matchNumber` | número do jogo da CBF; único; vira o id `cbf-2027-NNN` |
| `kickoff` | ISO 8601 **com fuso** (`-03:00`); sem fuso é recusado. `null` + `date` = horário a definir |
| `date` | só quando `kickoff` é `null` (`AAAA-MM-DD`); o jogo entra com `timeTbd: true` e não conta para o prazo |
| `home`, `away` | nome **exatamente** como em `js/data.js` (ou mapeado com `--alias`) |
| `venue`, `city` | texto livre |
| `dateWindow` | opcional, só com `kickoff` null: a janela da Tabela Básica da CBF (`"27/01 ou 28/01"`, `"13/03, 14/03 ou 15/03"`); tem de começar em `date`. O app mostra o jogo agrupado pela rodada com essa janela e "Horário a definir" |
| `shape` / `legs` | omitido ou `"single"` / `1`. Qualquer outra coisa é recusada (R1) |

Datas aceitas: 27/01/2027 a 01/12/2027 (1ª e 38ª rodadas do calendário oficial; datas-reserva
18/11 e 24/11 estão dentro). Tabela parcial (só algumas rodadas) é aceita com aviso; rodada pela
metade não.

## 3. Fonte CBF direta (página salva)

`--source cbf-html PAGINA.html` lê a página da tabela da CBF **salva à mão** (Ctrl+S). As páginas de
tabela da CBF são Next.js: os dados vêm no JSON dos blocos `self.__next_f.push`, e os jogos, quando
a página os traz, numa lista `"data":[{"id_jogo", "num_jogo", "rodada", "mandante":{"nome"},
"visitante":{"nome"}, "local":"Estádio - Cidade - UF", "data":" DD/MM/AAAA", "hora":"HH:MM"}]` —
formato **real** visto na página da Copa do Brasil 2026 em 03/12/2026 (a da Série A 2026, depois da
última rodada, só trazia a classificação). `--source cbf-json` aceita essa mesma lista em JSON.
Nomes da CBF que diferem do app ("Atlético Mineiro", "Santos FC", "Vasco da Gama Saf", "Coritiba
SAF") já vêm mapeados; `hora` vazia = horário a definir. **DESCONHECIDO:** se a página da Série A
2027 vai trazer a tabela inteira ou só a rodada atual — por isso o contrato da §2 continua sendo o
caminho garantido. Sem blocos `__next_f` ou sem lista de jogos = código 3 ("publicado mas formato
mudou").

## 4. Fonte ESPN (somente leitura)

- `--source espn-file A.json [B.json ...]`: payloads salvos de
  `https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1/scoreboard?dates=AAAAMMDD`.
- `--source espn-live [--dates 20270127,20270128]`: o próprio importador lê a ESPN, **uma consulta
  por dia** (a ESPN recusa intervalo, Issue #465), 1 s entre consultas, recuo exponencial em erro,
  UA do curl (a ESPN dá 403 para UA de navegador falsificado). Sem `--dates` usa o `calendar` da
  liga.
- Só jogos `state: "pre"` entram. A ESPN não informa a rodada (`round: null`), então a checagem por
  rodada vale só para o arquivo oficial; duplicata e excesso de jogos por clube valem sempre.
- Nomes: o alias do BR2026 (`Athletico-PR` → `Athletico Paranaense`) já vem embutido. Nome novo
  da ESPN para os promovidos (ex.: "Vila Nova FC") → `--alias "Vila Nova FC=Vila Nova"`. O
  importador recusa e mostra a sugestão em vez de adivinhar.

## 5. O que o importador grava

`data/espn-normalized.json`, no MESMO formato do snapshot que o app já lê (`schemaVersion 1`,
`matches[]` com `state: "pre"`, `homeTeam`/`awayTeam`, `venue`/`city`), mais `round` e `timeTbd`
por jogo e `provider` = `cbf` ou `espn`. E, só se antecipar, a linha `cutoffIso` do `js/config.js`
= 1º kickoff − 1h em horário de Brasília. O app continua congelando o prazo no próprio navegador
(`freezeSeasonCutoff`) quando o calendário carrega.

Proteções: não sobrescreve snapshot com jogo iniciado/encerrado (código 4); nunca adia o prazo;
dry-run não escreve nada; rodar de novo com a mesma fonte não muda nenhum byte.

Códigos de saída: `0` ok · `2` fonte inválida · `3` formato não reconhecido ("publicado mas
formato mudou") · `4` recusado por proteção. Em `2`/`3`/`4` nada é gravado.

## 6. Runbook — quando a CBF publicar

O vigia local do organizador (fora do repo) avisa por e-mail quando a página da CBF ganha a
competição 2027 ou a ESPN passa a ter jogos de `bra.1` em 2027.

1. Worktree própria a partir de `origin/main` (nunca a árvore principal).
2. Obter a tabela:
   - CBF: salvar a página e tentar `--source cbf-html`; se não trouxer a tabela inteira, transcrever
     o PDF "Tabela Detalhada" para o contrato da §2 (fora do repo enquanto rascunho);
   - ou ESPN: `--source espn-live` (ou salvar os payloads e usar `espn-file`).
3. Conferir sem gravar (padrão):
   `python3 bolao/br2027/scripts/import_official.py fixtures --source official tabela.json`
   Ler o diff inteiro: jogos `+`, prazo ANTECIPADO/mantido, avisos de horário a definir.
4. Se recusar: corrigir a transcrição ou acrescentar `--alias`; **nunca** editar o importador
   para aceitar. Código 3 = a fonte mudou de formato: adaptar o adaptador num PR próprio, com teste.
5. Gravar: o mesmo comando com `--apply`. Rodar de novo: tem de dizer "sem mudança".
6. Release: entrada no `CHANGELOG.md`, `siteVersion` +1, `node bolao/scripts/cachebust.mjs write --app=br2027`,
   `npm run test:scoring` (o `audit_scoring.py` dos sete apps), `npm run check`, PR. Mudança de **horário mais tarde** que o prazo
   atual não move o prazo: adiar exige decisão do Eduardo e edição manual registrada no CHANGELOG.
