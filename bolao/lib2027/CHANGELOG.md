# Bolão Libertadores - 2027 — CHANGELOG

## v0.2.0-preview — pronto para RECEBER vagas, sorteios e horários oficiais da CONMEBOL (2026-12-03)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair." Faltam as vagas abertas, os sorteios
(preliminares, grupos 17/03, oitavas 02/06/2027) e os horários. Classificação: `TOURNAMENT_SPECIFIC`
+ `DATA_ONLY` (nenhum outro app tocado; runtime inalterado — só um comentário em `js/data.js`).

- **Contrato de dados** `docs/DATA_INTAKE.md` (`lib2027.official.v1`): vagas, sorteio por fase,
  grupos + 96 jogos, oitavas + chave, horários por perna; sedes e clube novo à mão.
- **Importador** `scripts/import_official.mjs --source official|espn-file|espn-live`: valida com o
  PRÓPRIO motor (`registerDraw`/`registerGroupDraw`/`registerKnockoutDraw`, as funções do admin),
  mais vagas (catálogo por id ESPN, duas vagas, fase de entrada), forma das pernas (final só
  `single` — R1), kickoff com fuso, na temporada e na semana oficial da fase. Prazo só antecipa
  (R3): horário mais tarde preserva o prazo via `cutoffAt`; nos grupos, adiar é recusado. Grava
  as vagas em `js/data.js` e o JSON de cada sorteio em `data/official/<fase>.json` (o que o admin
  cola em "Registrar sorteio"). ESPN completa horários pelo par de ids. `--dry-run` padrão (R11),
  `--apply` idempotente com autoverificação.
- **Gate** `scripts/test_import_official.mjs` (23 casos; amostras sintéticas com ids reais do
  catálogo e no formato real da ESPN, mais fontes malformadas), em `verify.mjs`
  (`lib-import-official`), `npm test` e `gate_registry.json` (só acréscimos).
- `siteVersion` v0.2.0-preview; cache-bust regravado. Continua prévia local e inerte.

## v0.1.0-preview — prévia NÃO PUBLICADA da Libertadores inteira (2026-12-03)

Pedido do Eduardo (2026-12-03): "libertadores - toda, completa, para todas competições completas em
2027" e "mesmas regras de 2026 ... para todas competições". Mata-mata "estilo bracket" com o
componente compartilhado `bolao/shared/bracket/`.

**Status: prévia local, inerte.** Sem link no seletor de bolões, em `/bolao/`, no site ou no
sitemap; `noindex`; CSP `connect-src 'self'`, nenhum script de CDN (sem Supabase, sem EmailJS);
`database.enabled:false`, `emailjs.enabled:false`; nenhum workflow; nada em `supabase/`. Entradas,
sorteios e resultados ficam só no `localStorage` (`bolao_lib_2027_preview_state`).
`test_unpublished_guard.mjs` reprova se qualquer um desses pontos mudar.

### Escopo: a competição inteira

| Fase | Formato no bolão | Janela de palpite |
|---|---|---|
| Fases 1, 2, 3 (preliminares) | confrontos de ida e volta (3 + 8 + 4) | abre após o sorteio, quando os dois clubes de cada confronto são conhecidos; fecha 1h antes do 1º jogo da fase |
| Fase de grupos (8 × 4, 6 rodadas) | placar de cada um dos 96 jogos | as 6 rodadas abrem juntas no sorteio dos grupos (17/03/2027); cada rodada fecha 1h antes do seu 1º jogo |
| Oitavas → final | **chave** (bolao/shared/bracket, modo "winner") + placar de cada perna; final em **jogo único** | a chave inteira abre após o sorteio das oitavas (02/06/2027) e trava no prazo das oitavas |

### Regras (decisão do Eduardo — iguais ao mata-mata do CDB2026)

Por partida, mutuamente exclusivo: placar exato 10 / resultado certo 5 / gols de um lado 1 (por
lado). Quem avança 5 (pelo TIME previsto, #440). Campeão 30, vice 20. US$ 5 por entrada, 70/20/10
entre pagas, empate no prêmio = soma das posições ocupadas (`payoutTieRule: "sumPositions"`).
Desempate: total → campeão → vice → placares exatos. Pênaltis nunca entram no placar.
`audit_scoring.py` trava os valores contra `bolao/cdb2026/js/config.js` (`RULES_MATCH_CDB2026`).

Motor (`js/engine.js`) COPIADO do CDB2026 (fases dinâmicas, prazo por fase, confrontos
registrados pelo operador), não compartilhado. Diferença deliberada de modelo: placar sempre na
orientação A/B do confronto (o mandante de cada perna é só exibição) — elimina a classe AUDIT-05 e
é necessária porque o mandante da volta nas quartas/semi só é conhecido depois.

### Escolhas SEM precedente em 2026 (flag para o Eduardo)

1. **Bônus de classificados do grupo** — proposto em `config.scoring.groupQualifier`
   (5 por classificado + 3 se na posição certa; análogo de 2026: "quem avança" = 5), **DESLIGADO**.
   Sem UI; ligar exige aprovação e um PR com o formulário.
2. **Pontuação de grupos por partida** com os valores do mata-mata (decisão do Eduardo: "pontuação
   por partida em qualquer fase") — não havia fase de grupos em 2026 no CDB.
3. **Seis rodadas de grupos = seis janelas** com prazo próprio (todas abertas desde o sorteio).
   Alternativa: uma janela única fechando antes da rodada 1.
4. **Chave inteira trava no prazo das oitavas** (como a Copa 2026, que palpitava o mata-mata
   inteiro antes do 1º jogo). Com `knockout.drawFixesPath: false` o mata-mata vira fases de
   confrontos abertas sorteio a sorteio (modelo do CDB2026) — implementado e testado.
5. **Placar das pernas pela VAGA** (CDB2026/Copa 2026: o clube real herda a posição) também na
   chave; quem avança e campeão/vice pelo TIME.

### Sorteio decide posição (decisão do Eduardo, 2026-12-03)

Quando um sorteio decide uma posição, o bolão segue a **classificação oficial do organizador**
(CONMEBOL): `rules.drawDecidesPosition: "officialClassification"` (registrado em
`docs/bolao/2027_PLAN.md` §0, PR #844). No motor, isso já é o comportamento: classificados e
resultados vêm só do que o operador registra a partir da fonte oficial.

### Pendente (não inventado)

- Placar que vale na **final única** (90 min × prorrogação): `rules.singleMatchScoreBasis:
  "PENDENTE"` — regulamento 2027 não publicado (2026: prorrogação e pênaltis).
- **INFERÊNCIA a confirmar no regulamento 2027:** o sorteio das oitavas fixa o caminho até a final
  (FATO em 2026); fase 3 sem sorteio (C1×C8 …, FATO em 2026).
- Sorteio das preliminares: **DESCONHECIDO** (2026: 18/12/2025).

### Entrada tardia (espelha o CDB2026 `entryRosterFrozen`)

Uma entrada / uma taxa para o bolão inteiro. A inscrição fecha no prazo da **Fase 1**
(`registration.closesWithPhase`); reabrir palpites de fases seguintes NUNCA reabre inscrição.
Quem não palpitar uma fase faz 0 nela e continua no bolão; palpites de janelas fechadas nunca
mudam (`mergePicksForSave`). Alternativa proposta e desligada: `registration.lateEntry`
(até o prazo de `grupos-1`).

### Dados (pesquisa 2026-12-03, fontes no topo de `js/data.js`)

Calendário oficial da CONMEBOL (Conselho de 25/08/2026): fase 1 3/10 fev, fase 2 17/24 fev, fase 3
3/10 mar, sorteio dos grupos 17/03, grupos 7/4–26/5, sorteio das oitavas 02/06, oitavas 11/18 ago,
quartas 8/15 set, semi 13/20 out, **final sáb 27/11/2027 (jogo único)**, sede DESCONHECIDA. 47
vagas (28 grupos, 13 fase 2, 6 fase 1), 40 clubes no catálogo com **id ESPN** e nome pt-BR; vagas
abertas marcadas DESCONHECIDO. Slug ESPN `conmebol.libertadores` **confirmado** (API pública, só
leitura). Casamento com o provedor por id (`espnEventToLeg`), testado contra o evento REAL da final
de 2026 (a ESPN marca o Palmeiras como "home" em campo neutro).

### Lição R1 (final do CDB2026) — jogo único de ponta a ponta

`createTie("SINGLE_MATCH")` cria só `legs.single`; `saveLegResult`/`setKickoff` recusam
"first"/"second" na final (e "single" em ida e volta); leitura defensiva `singleMatchOf()` igual em
JS e Python; `test_engine.mjs` roda o **fluxo completo** em ordem de calendário pelas funções de
operador até o pódio e o prêmio; o fixture de pontuação cobre a competição inteira e uma variante
com a final gravada do jeito legado (`{first}` + `{second}` fantasma) que pontua idêntico.

### Gates novos (registrados em `package.json`, `scripts/verify.mjs`, `gate_registry.json`)

`scoring-lib` (audit_scoring.py, 10 checks), `lib-scoring-parity` (8), `lib-engine` (15),
`lib-unpublished-guard` (8), `lib-bracket-browser` (18, desktop + mobile, shard A).

### Infra

- `bolao/scripts/cachebust.mjs`: `APP_SHARED_FILES.lib2027` (3 arquivos do bracket + `js/engine.js`).
  Fora de `APPS`: tags dos três apps no ar inalteradas.
- `bolao/shared/bracket/` **não foi alterado**.
- Persistência futura: `docs/DATABASE_PLAN.md` (nada aplicado).

### Diferenças em relação ao golden master (Copa 2026)

`INTENTIONALLY_DIFFERENT` até a publicação: app novo e enxuto (sem ao vivo, sem e-mail, sem banco);
admin local sem senha (nada remoto a proteger); sem seletor "Alternar bolão"; comprovante só para
download. Shell, ranking, pódio e CSS (copiado da prévia da Copa Feminina, que copia a Copa 2026)
seguem o golden master.
