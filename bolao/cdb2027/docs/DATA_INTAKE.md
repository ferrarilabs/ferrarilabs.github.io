# Copa do Brasil - 2027 — entrada dos dados oficiais (contrato + runbook)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair."

Em 03/12/2026 a página `https://www.cbf.com.br/futebol-brasileiro/tabelas/copa-do-brasil/profissional/2027`
existe sem competição (`competitionId` indefinido, `phasesList` vazio). Faltam: o Regulamento
Específico 2027 (REC), os **sorteios de cada fase** (datas DESCONHECIDAS) e a **tabela com horários**
(1ª fase em 06/01/2027 … final única em 05/12/2027).

**Status 2026-12-29:** a CBF publicou a competição (`competitionId` 1260656) e a tabela da 1ª fase, com 20 confrontos, 40 clubes e jogos de 05 a 07/01/2027. Ela foi importada em `data/official/fase-1.json`, e `expectedTies` da 1ª fase passou para 20 (FATO 2027). As demais fases continuam como inferência do REC 2026. A semifinal de 2027 terá sorteio próprio, segundo o noticiário; conferir no REC 2027 antes de mexer em `blocks`.

Importador: `bolao/cdb2027/scripts/import_official.mjs` (Node, sem dependências; valida com o
próprio motor `js/engine.js`). Gate: `bolao/cdb2027/scripts/test_import_official.mjs`.

## 1. Conjuntos de dados e onde ficam

| Conjunto | Onde fica | Quem preenche |
|---|---|---|
| **Sorteio de uma fase** (confrontos, lado A = mandante da ida/jogo único) | `data/official/<fase>.json` (`ties[].sideA/sideB`, clube ou `W:<confronto>`) | importador; depois o admin cadastra (`registerDraw`) |
| **Horários** (kickoff por perna) | `ties[].kickoffs.single` ou `.first`/`.second` | importador |
| **Sedes** | `ties[].venues` (texto da CBF, por perna; informativo) | importador |
| **Classificados / clubes** | não há catálogo no CDB: o clube é o nome da CBF no sorteio; o motor recusa clube repetido na fase | — |
| **Formato da fase** (`single`/`two_leg`), `expectedTies`, blocos | `js/data.js` `phases[]`/`blocks[]` (REC 2026, INFERÊNCIA) | à mão quando o REC 2027 sair |
| **Prazo da fase** | derivado do 1º kickoff − 1h no motor; `cutoffAt` no arquivo só para **manter** um prazo (R3) | importador |

Quem joga contra quem nunca entra em `js/data.js` (modelo do CDB2026): o sorteio é REGISTRADO pelo
operador, com proveniência. O importador entrega o cadastro pronto, versionado e validado pelas mesmas
funções do admin, e imprime as linhas `id;lado A;lado B;kickoff1;kickoff2` que o admin aceita.

## 2. Fontes

### 2.1 Página da CBF salva (`--source cbf-html`) ou a lista em JSON (`--source cbf-json`)

Formato **real**, visto na página da CDB 2026 em 03/12/2026: Next.js, dados no JSON dos blocos
`self.__next_f.push`; a fase exibida traz `"data":[{ "id_jogo", "num_jogo", "rodada", "grupo",
"mandante": {"nome"}, "visitante": {"nome"}, "local": "Estádio - Cidade - UF", "data": " DD/MM/AAAA",
"hora": "HH:MM" }]`. O importador agrupa por `grupo` ("GRUPO 125" -> confronto `g125`); `rodada` 1
= ida (ou jogo único), 2 = volta. **DESCONHECIDO:** se a página de 2027 vai trazer todas as fases ou
só a atual — por isso sempre `--phase`. Sem blocos `__next_f` ou sem lista de jogos = código 3.

### 2.2 Contrato `cdb2027.official.v1` (`--source official`)

```json
{
  "contract": "cdb2027.official.v1",
  "source": { "url": "https://www.cbf.com.br/...", "retrievedAt": "2026-12-20T18:00:00Z" },
  "draws": {
    "fase-2": { "ties": [
      { "id": "f2-1", "sideA": "W:g101", "sideB": "Botafogo-PB", "kickoffs": { "single": "2027-01-27T19:00:00-03:00" } }
    ] }
  }
}
```

Use quando o sorteio sair antes da tabela da CBF (ex.: sorteio que fixa a 2ª–4ª fase com "vencedor
de"), transcrevendo o documento oficial.

## 3. Validação (antes de gravar qualquer coisa)

| Regra | Detalhe |
|---|---|
| Fase | `--phase` existe em `data.js` |
| Forma (R1) | `single` = só a perna `single` (um jogo por confronto na fonte CBF); `two_leg` = `first` + `second`, e a volta inverte o mando da ida. Perna fora da forma = recusado. A **final única** nunca aceita ida/volta |
| Número de confrontos | = `expectedTies` (REC 2026). Se o REC 2027 mudar: `--allow-count-change` + atualizar `data.js` |
| Clubes / referências | motor: clube não repete na fase; `W:<id>` só de confronto já importado de fase ANTERIOR do MESMO bloco, consumido uma vez |
| Kickoff | ISO com fuso; temporada 01/01–12/12/2027; a ±7 dias de uma data oficial da fase (`phases[].dates`). Sem horário = aviso (a fase só abre com kickoff — R2) |
| Prazo (R3) | reimportar com horário **mais cedo** antecipa; **mais tarde** mantém o prazo anterior gravando `cutoffAt`; um `cutoffAt` anterior nunca some |

`--dry-run` (padrão) não escreve nada; `--apply` grava `data/official/<fase>.json` e é idempotente.
Saída `0` ok · `2` inválido · `3` formato não reconhecido ("publicado mas formato mudou") · `4`
recusado. Em 2/3/4 nada é gravado.

## 4. Runbook — quando a CBF publicar

O vigia local do organizador (fora do repo) avisa por e-mail quando a página da CBF 2027 ganha a
competição, uma fase nova ou jogos com times/horários, ou quando a ESPN passa a ter a CDB 2027.

1. Worktree própria a partir de `origin/main`.
2. Salvar a página da tabela da CBF (Ctrl+S) — ou transcrever o sorteio para o contrato da §2.2.
3. Conferir: `node bolao/cdb2027/scripts/import_official.mjs --phase fase-1 --source cbf-html pagina.html`.
   Ler: confrontos, avisos (sem horário), prazo, linhas do admin.
4. Recusou? Corrigir a fonte; nunca afrouxar o importador. Código 3: adaptar o leitor num PR próprio,
   com teste. Fase com número de confrontos diferente: confirmar no REC 2027 antes de
   `--allow-count-change`.
5. `--apply`; rodar de novo e ver "sem mudança".
6. Cadastrar no admin (linhas impressas) — na publicação, o mesmo JSON vai para o operador do banco.
7. Release: CHANGELOG, `siteVersion`, `node bolao/scripts/cachebust.mjs write --app=cdb2027` (se
   `data.js` mudou), `audit_scoring.py` dos apps, `npm run check`, PR.
   PENDENTE do Eduardo (inalterado): prorrogação × pênaltis na final única (`finalRule`).
