# Copa do Mundo Feminina - 2027 — entrada dos dados oficiais (contrato + runbook)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair."

Em 03/12/2026 faltam: o **sorteio final** (11/12/2026, 13:30 de Brasília, MAM Rio), os **horários**
de todos os jogos (a FIFA publica depois do sorteio), as **7 vagas da UEFA** (repescagem até
05/12/2026) e as **3 da repescagem intercontinental** (fev–mar/2027), e — já durante a Copa — as
**16 classificadas** do mata-mata (fim dos grupos, 08/07/2027) — que definem o mata-mata REAL
(resultados, pódio, desempate de oitavas); o bracket de cada participante sai dos palpites dele.

Importador: `bolao/copafem2027/scripts/import_official.mjs` (Node, sem dependências).
Gate: `bolao/copafem2027/scripts/test_import_official.mjs`.

## 1. Conjuntos de dados

| Conjunto | Onde fica (`js/data.js`) | Quando sai |
|---|---|---|
| **Sorteio** (posições A1..H4) | `groups` | 11/12/2026 |
| **Classificadas / vagas** | `qualified`, `pendingSlots` | UEFA até 05/12/2026; repescagem fev–mar/2027 |
| **Calendário de grupos** (confronto por sede, horário) | `groupMatches[].a/.b/.timeBRT`, remove `pairingTbc` | depois do sorteio |
| **Mata-mata** (horários; chave M49–M64 é FIXA) | `knockoutMatches[].timeBRT` | depois do sorteio |
| **Estádios** | `venues` (8 sedes, fixas) + `venue` por jogo | já publicado; o importador só aceita código existente |
| **16 classificadas** (1A..2H) | `officialSeeds` | 08/07/2027 (ou o admin lança no painel) |
| **Prazo único** | `js/config.js` → `stages.groupCutoffIso` (abertura A-1 − 1h). Desde a v0.4 não existe prazo do mata-mata (palpites totais numa janela só, decisão de 2026-12-03): o horário do M49 é só exibição | junto com os horários; **só antecipa** (R3) |

Os ids `A-1`..`H-6` e `49`..`64` são as CHAVES dos palpites e nunca mudam. Todo jogo da Copa é
jogo único (`single`); `two_leg` é recusado (R1).

## 2. Contrato `copafem2027.official.v1`

Um arquivo JSON transcrito da FIFA; todo conjunto é opcional (mande só o que saiu):

```json
{
  "contract": "copafem2027.official.v1",
  "source": { "kind": "fifa-final-draw", "url": "https://inside.fifa.com/...", "retrievedAt": "2026-12-11T20:00:00Z" },
  "qualified": [ { "team": "Brazil", "conf": "CONMEBOL" }, "... a lista COMPLETA, não só as novas" ],
  "pendingSlots": { "UEFA": 0, "interconfederationPlayoff": 3 },
  "draw": { "groups": { "A": ["Brazil", "Norway", "Argentina", "Jamaica"], "E": ["France", "China", "Colombia", "Play-off 1"] } },
  "schedule": {
    "groupMatches":    [ { "id": "B-1", "a": "B1", "b": "B2", "timeBRT": "16:00", "confirmed": true } ],
    "knockoutMatches": [ { "id": "49", "timeBRT": "20:00", "shape": "single" } ]
  },
  "officialSeeds": { "1A": "Brazil", "2A": "Norway", "...": "..." }
}
```

| Regra | Detalhe |
|---|---|
| Seleções | nome **exatamente** como em `DATA.flags` (inglês). Nome da fonte diferente -> `--alias "Korea Republic=South Korea"` (aliases comuns já embutidos). Seleção nova sem bandeira: cadastrar em `flags` à mão primeiro |
| Repescagem | vaga ainda aberta fica como `"Play-off 1"`..`"Play-off 3"`; quando sair, reimporte `draw` com o nome |
| `draw.groups` | 8 grupos × 4 posições; ninguém duas vezes; **Brazil em A1**; toda sorteada está em `qualified` |
| `qualified` + `pendingSlots` | soma = 32; a lista nova não pode perder ninguém da anterior |
| `groupMatches` | `a`/`b` = duas posições do PRÓPRIO grupo; em cada rodada as 4 posições jogam uma vez; 6 confrontos distintos; `confirmed: true` (ou `a`/`b`) remove `pairingTbc`; data 24/06–08/07/2027 |
| `knockoutMatches` | `a`/`b`, se vierem, têm de ser os da chave FIFA; data 10/07–25/07/2027 |
| `timeBRT` | `HH:MM`, horário de **Brasília** |
| `officialSeeds` | exatamente `1A..2H`, cada seleção do seu grupo, sem repetição |
| Mudar confronto/mando | aviso enquanto `preview: true`; **recusado** depois de publicado (mudaria o sentido de palpites já feitos) |

## 3. Fonte ESPN (somente leitura)

`--source espn-file A.json …` (payloads salvos de
`https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.wwc/scoreboard?dates=AAAAMMDD`) ou
`--source espn-live [--dates …]` (uma consulta por dia, 1 s de pausa, recuo exponencial, UA do curl).
Cada evento é casado com o jogo do calendário FIFA por **data (Brasília) + cidade-sede**; dá o
horário e, para grupos, o confronto pelos nomes — por isso **o sorteio tem de ser importado antes**.
Só jogos não iniciados entram.

## 4. Garantias

`--dry-run` (padrão) não escreve nada; `--apply` grava `js/data.js` (só as linhas que mudaram, os
comentários ficam) e `js/config.js` (só a linha do prazo único, e só para antecipar), relê o data.js e
desfaz tudo se ele não carregar exatamente o objeto pretendido. Mesma fonte de novo = "sem mudança".
Saída: `0` ok · `2` fonte inválida · `3` formato não reconhecido ("publicado mas formato mudou") ·
`4` recusado. Em 2/3/4 nada é gravado.

## 5. Runbook — quando a FIFA publicar

O vigia local do organizador (fora do repo) avisa por e-mail quando a FIFA/ESPN publica.

1. Worktree própria a partir de `origin/main`.
2. Transcrever o que saiu para o contrato da §2 (rascunho fora do repo) — ou usar a ESPN.
3. Conferir: `node bolao/copafem2027/scripts/import_official.mjs --source official fifa.json`.
   Ler o diff: grupos, confrontos (avisos de "MUDA o significado"), horários, prazos.
4. Recusou? Corrigir a transcrição ou usar `--alias`; nunca afrouxar o importador. Código 3 = a
   fonte mudou de formato: ajustar o adaptador num PR próprio, com teste.
5. `--apply`; rodar de novo e ver "sem mudança".
6. À mão: atualizar `updatedLabel` em `data.js`; CHANGELOG; `siteVersion`;
   `node bolao/scripts/cachebust.mjs write --app=copafem2027`; `audit_scoring.py` dos apps;
   `npm run check`; PR. Horário que deixaria um prazo MAIS TARDE não move o prazo: adiar exige
   decisão do Eduardo e edição manual registrada.

Ordem típica: (a) 05/12 — `qualified` + `pendingSlots` com as 7 da UEFA; (b) 11/12 — `draw` +
`schedule`; (c) fev–mar/2027 — `qualified` + `draw` com as 3 da repescagem; (d) 08/07/2027 —
`officialSeeds`.
