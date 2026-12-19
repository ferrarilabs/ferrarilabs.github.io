# Bolão Libertadores - 2027 — CHANGELOG

## v0.6.0-preview — revamp 2027 fase 2 (2026-12-18)

Decisões do organizador de 2026-12-18 (`docs/bolao/REVAMP.md`, "Fase 2"). Classificação: `PLATFORM_SHARED` restrito à temporada 2027 (`pool_ux.js`, `season2027.css`, `bracket_view.js`/`bracket.css`, carregados só pelos apps 2027).

- **D3 placar dos 90 minutos (decisão):** vale só o placar dos 90 minutos, inclusive na final única; prorrogação e pênaltis só decidem quem avança. `CONFIG.rules.singleMatchScoreBasis` passou de `PENDENTE` para `"90min"` (o `audit_scoring.py` agora exige `90min`). Regras e nota do mata-mata definitivas.
- **Leitor ESPN (`engine.js` `espnEventToLeg`) — CORRIGIDO:** o `score` da ESPN de jogo que foi à prorrogação inclui os gols da prorrogação; o leitor devolvia esse placar de 120 minutos. Agora, em jogo que passou dos 90 (status AET/PEN ou período > 2), usa a soma dos dois primeiros tempos (`linescores`) e, sem esse detalhe, devolve gols `null` (o operador grava à mão). Jogo decidido nos 90: inalterado. O leitor não está ligado a nenhum caminho de produção (só testes); `matchPoints`/`scoreEntry` não mudaram. Teste novo em `scripts/test_engine.mjs`.
- **D4 exemplos:** tabela nas Regras pontuada pelo próprio `E.matchPoints` + bônus de quem avança.
- **D1 caminho:** jogos e chave mostram "Quem passar entre X e Y" antes de o time existir.
- **G5:** depois de "Simular", faixa "Simulação" sobre os palpites até salvar.
- **C3:** mantém o assistente por código.
- **C1 reenvio do comprovante:** o formulário agora pede o reenvio ao servidor (RPC `request_receipt_resend`, migração `20261218120000`) — mas só liga com `database.enabled: true`; na prévia continua DESLIGADO, explicando por quê. A resposta na tela é sempre a mesma (não revela se o e-mail tem entrada) e o servidor envia só para o endereço já cadastrado. Nenhum texto de e-mail novo.
- **J3 como pagar:** "Copiar" em cada meio (handles do próprio `js/config.js`, nada inventado) e a linha do Pix. Não há chave Pix pública: o novo campo `PIX` fica vazio e a linha diz para pedir a chave ao organizador. Para publicar uma, só chave ALEATÓRIA fornecida pelo organizador. PIX entrou como opção de meio de pagamento (o servidor já aceitava `pix`).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=lib2027`.

## v0.5.0-preview — revamp 2027: visual e UX (2026-12-13)

Revamp visual e de UX da temporada 2027 (`docs/bolao/REVAMP.md`). Classificação: `PLATFORM_SHARED`
(novos `bolao/shared/css/season2027.css` e `bolao/shared/js/pool_ux.js`, carregados SÓ pelos quatro
apps 2027 e pelas páginas estáticas `/bolao/` e `/bolao/anteriores/`; os apps de 2026 não os
carregam). Só apresentação: nenhuma pontuação, regra, prazo, dado, banco ou e-mail mudou — os números
exibidos vêm do motor do app, e o "por que X pontos" só aparece quando a soma das parcelas bate com o
total do motor.

- Visual 2027 (`<html class="s27">`): preto/branco com acento verde, alvos de toque ≥ 44 px, campos com
  16 px (sem zoom no iPhone), contraste AA conferido pelo gate `revamp-2027-browser`.
- Selo de status (Em breve / Aberto / Fecha em breve / Fechado / Ao vivo / Encerrado + Prévia) e prazo
  ABSOLUTO em ET com o horário no fuso do aparelho, sempre visível no topo (A1/A2).
- "Como funciona" em 4 passos com o que se palpita e o valor (B1); reenvio do código do comprovante
  mostrado DESLIGADO, explicando que depende do servidor (C1 — fase 2).
- Erros de validação aparecem ao lado do campo, com rolagem até ele e `aria-invalid` (I1); aviso de
  e-mail que já tem entrada antes de criar outra (J2); "Salvo às HH:MM" no comprovante.
- Prêmio ao vivo (pote, 70/20/10 em US$) (F2) e nota de desempate por linha quando há empate (F1).
- "Por que X pontos" por jogo e bônus de quem avança (D2); campeão/vice com estado e máximo
  possível nos jogos já cadastrados (E1/E2); distribuição depois do prazo (H1); assistente "editar
  pelo código" (C3); frescor e aviso de versão nova (G1/G2); nota da regra de jogo único PENDENTE
  (D3).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=lib2027`.

## v0.4.0-preview — chave em árvore também no celular (2026-12-07)

Pedido do Eduardo: "sim, bracket no celular". Classificação: `PLATFORM_SHARED` (componente
`bolao/shared/bracket/` v1.1, carregado por copafem2027, cdb2027 e lib2027; nenhum app no ar o
carrega). Nada de pontuação, regra, dado ou texto de regra mudou.

- No celular (<= 900px) a chave agora é a ÁRVORE, como no desktop: 15 confrontos (oitavas → quartas → semis → final), com conectores, num
  rolador horizontal da própria chave (a página nunca rola para o lado), parando fase a fase
  (`scroll-snap`). Pílulas das fases em cima mostram onde você está (`aria-current`) e levam à fase
  (toque ou setas/Home/End); o nome da fase aparece também em cada cartão.
- Edita na própria árvore: botões de time e campos de placar com 44px, fonte 16px nos campos (sem
  zoom do iOS), nome do time quebra linha em vez de ser cortado.
- A lista por fase (a tela antiga, com abas e "Próxima fase →") continua como alternativa: botão
  "Ver em lista" / "Ver chave" (3 idiomas: `bkt.viewList`, `bkt.viewTree` em `js/i18n.js`).
- Desktop: sem mudança (capturas de 1280px antes/depois idênticas byte a byte).
- Testes: `scripts/test_bracket_browser.mjs`: "tablist visível, só oitavas" e "'Próxima fase' propaga" continuam, depois de "Ver em lista"; antes entra "árvore por padrão com as 4 fases" + pílulas por teclado. Novos em 320/375/430: fases alcançáveis pela pílula sem rolar a página, controles >= 44px, cliques na árvore propagando oitavas → final com o painel de pernas acompanhando, "Ver palpites" somente leitura em árvore (375), zero erro/zero requisição externa.

## Pré-envio dos vencedores: trilha de palpites + autoaudit (2026-12-06) — depende da PR do banco

Pedido do Eduardo depois da auditoria da final do CDB2026, que não conseguiu provar que nenhum
palpite mudou depois do prazo. Novo `scripts/winners_precheck.py`: antes de qualquer e-mail de
vencedores deste app, roda o autoaudit de pontuação (`scripts/audit_scoring.py`) e depois o
auditor público da trilha de palpites (`bolao/shared/scripts/pick_history_audit.py`, que lê
`public.pool_pick_audit('lib2027')`); qualquer falha RECUSA o envio (`SELF_AUDIT_FAILED` /
`PICK_HISTORY_FAILED`). Não envia nada, não lê PII; o app continua sem remetente. A trilha no
banco é a migração `20261206120000_pools_2027_pick_audit_trail` (merge só com o "pode" do
Eduardo). Classificação: `PLATFORM_SHARED` (mesmo pré-envio nos quatro apps 2027). Pontuação
inalterada.

## v0.3.1-preview — helpers de UI vêm do módulo compartilhado `ui_util.js` (2026-12-06)

Registro atrasado do PR #884 (a entrada esperou o #878, que tinha este arquivo aberto).
Refatoração sem mudança de comportamento: `escapeHtml`, `fmtDay`, `showToast` (4,2 s) e
`downloadBlob` passam a ser apelidos finos de `window.BOLAO_UI` (`bolao/shared/js/ui_util.js`),
carregado antes de `js/app.js`; os pontos de chamada não mudaram. `flag()` (por clube) e
`fmtDateTime` (recebe ISO) ficam locais. `?v=` reescrito (`cachebust.mjs write --app=lib2027`). Testes: `bolao/shared/scripts/test_ui_util.mjs` (saídas iguais
às das cópias antigas), guarda de "não publicado", `audit_scoring.py`. Pontuação inalterada.

## Regras: as quatro decisões do Eduardo escritas por extenso (2026-12-06) — só texto

Depois da final do CDB2026 (2026-12-06) o Eduardo teve de decidir ao vivo pontos que o texto das
regras deixava abertos; as decisões valem para todos os bolões. Esta entrada só ESCREVE o que o
código já faz — a pontuação (`js/engine.js`, `scripts/audit_scoring.py`, `js/config.js`) não mudou.
Classificação: `TOURNAMENT_SPECIFIC` (texto). Item `rulesSlot` de `js/i18n.js` (pt-BR, es, en-US):

1. semifinal e final: o placar vale pela VAGA, mesmo com os times do palpite errados;
2. os 5 pontos de classificado/quem avança valem pelo TIME (só quem escolheu exatamente o time
   que avançou);
3. na final, quem acertou o campeão ganha também os 5 de classificado, somados aos bônus de
   campeão e de vice;
4. vice = o time previsto perdendo a final, pelo time;

com um exemplo curto. Conferido contra o motor (`js/engine.js`) e o autoaudit Python: os dois já
implementam exatamente essas quatro regras. Propagação: cdb2027 e lib2027 (mesma regra, mesmo
código); copafem2027 NÃO (o motor de lá conta o classificado pelo LADO — divergência reportada ao
Eduardo, texto em PR separada, não mesclada); br2027 não tem mata-mata.

## v0.3.0-preview — o bolão começa na FASE DE GRUPOS; preliminares fora (2026-12-03)

Decisão do Eduardo (2026-12-03, literal): "Libertadores: mesma regra da copa do mundo/copa do
brasil. Inscrições na fase de grupos, a gente começa na fase de grupos e não pré libertadores."
Substitui o escopo "fases preliminares, grupos e mata-mata" da v0.1.0 (registrado em
`docs/bolao/2027_PLAN.md` §0, item 6). Classificação: `TOURNAMENT_SPECIFIC` (regra de negócio
autorizada pelo Eduardo). Nenhum outro app tocado; `bolao/shared/` não foi alterado.

**O que mudou na regra**

- **Preliminares fora do bolão.** As fases 1, 2 e 3 da pré-Libertadores saíram de `data.phases`
  (e `prelimThirdStage`/`draws.prelim` saíram de `js/data.js`): sem palpite, sem pontuação, sem
  janela, sem tela, sem sorteio no admin. `registerDraw("fase-1")` é recusado; palpite de
  preliminar é ignorado no salvamento e não pontua. As vagas (`qualified[].entry`) continuam como
  FATO DO TORNEIO, com o rótulo "pré-Libertadores (fora do bolão)".
- **Inscrição na fase de grupos.** Novo `registration.opensWithPhase: "grupos-1"`: a inscrição só
  abre quando a rodada 1 dos grupos abre para palpites (sorteio oficial dos grupos + horário
  oficial, R2) e fecha no prazo dela (`closesWithPhase: "grupos-1"`: 1º kickoff − 1h; prazo manual
  mais cedo prevalece; o kickoff só antecipa — `picks.cutoffOffsetMs`/`requireKickoffToOpen`
  inalterados). Antes disso a tela diz "Inscrições ainda não abertas". **Sem entrada tardia**
  (`lateEntry: { allowed: false }`); a abertura do mata-mata nunca reabre a inscrição; quem não
  palpitar uma fase faz 0 nela.
- **Pontuação: inalterada** — já era a da Copa do Mundo 2026 / Copa do Brasil 2026 (10/5/1, quem
  avança 5, campeão 30, vice 20), travada por `audit_scoring.py` (RULES_MATCH_CDB2026). Bônus de
  classificados do grupo continua DESLIGADO; desempate de participantes = CDB2026.
  `SCORING_RULE_VERSION` → `rules-2026-07-13+lib2027-groupstart` (o que pontua mudou: sem
  preliminares); `ENGINE_VERSION` → `lib2027-engine-2`.
- **Mata-mata mantido em `knockout.drawFixesPath: true`.** A CONMEBOL sorteia as oitavas depois dos
  grupos, então a chave não pode ser palpitada na inscrição: ela abre inteira (oitavas → final) só
  depois do sorteio oficial, para quem JÁ está inscrito, e trava no prazo das oitavas (como a Copa
  2026). O código não deu motivo para mudar: com `true` não existe janela intermediária entre
  oitavas e final para reabrir, e o modo `false` (fase a fase, CDB2026) continua implementado e
  testado. PENDENTE: confirmar no regulamento 2027 que o sorteio das oitavas fixa o caminho.

**Código**

- `js/engine.js`: `registrationState()` ganha `opensWithPhase` e devolve `notYetOpen`;
  `buildExampleState()` sem preliminares (exemplos `groups` | `knockout` | `done`; 32 clubes
  mais fortes do catálogo, sem ids sintéticos).
- `js/app.js`: sem bloco "Fases preliminares" em Jogos; admin só registra `grupos`/`mata-mata`;
  linha de inscrição distingue "ainda não abertas" de "encerradas"; regra nova "O bolão começa na
  fase de grupos" na aba Regras.
- `js/i18n.js` (pt-BR, es, en-US): hero, inscrição e regras dizem que o bolão começa na fase de
  grupos e que a inscrição fecha 1h antes da rodada 1; chaves `phase.fase-*`, `drawTarget.fase-*`,
  `stagePrelim`, `example.prelim` removidas; `rulesStart` e `registrationNotYetOpen` novas.
- `scripts/import_official.mjs`: sorteios `fase-1`/`fase-2`/`fase-3`/`preliminares` são LIDOS e
  IGNORADOS com aviso (nunca viram `data/official/fase-*.json`); nos grupos exige exatamente 4
  clubes vindos da pré-Libertadores. **Correção encontrada no caminho:** o casamento ESPN dos jogos
  de grupo usava o par de clubes SEM ordem — turno e returno têm o mesmo par, então um evento
  gravava o horário nos dois jogos. Agora o par é ordenado (mandante ESPN = `home` do jogo), com
  teste.
- `docs/DATA_INTAKE.md`, `docs/DATABASE_PLAN.md`, `docs/bolao/2027_PLAN.md` atualizados.

**Testes**

- `audit_scoring.py`: modelo de fases = só grupos + mata-mata (sem estágio `prelim`); flags de
  inscrição (`grupos-1`, sem entrada tardia); entrada perfeita = 125×10 + 15×5 + 30 + 20 = 1375.
- `scoring_fixtures.json`: derivado do anterior removendo as fases 1–3 e os palpites delas
  (grupos, chave, resultados e demais palpites intactos); `expected` recalculado pelo motor JS e
  reproduzido de forma independente pelo Python.
- `test_engine.mjs` (19): nenhuma preliminar existe/abre/pontua; antes do sorteio dos grupos a
  inscrição não abre; sorteio dos grupos sem horário não abre (R2); inscrição fecha exatamente no
  prazo da rodada 1, prazo manual mais cedo vence (R3), sem entrada tardia, nunca reabre; a chave
  só abre depois do sorteio das oitavas e só para quem já está inscrito; fluxo completo em ordem de
  calendário a partir do sorteio dos grupos.
- `test_import_official.mjs` (25): amostra nova do sorteio dos grupos (96 jogos) com um sorteio da
  fase 1 embutido que tem de ser ignorado; arquivo só com preliminares não grava nada; returno não
  herda o horário do turno; R3 nos grupos (recusa) e na chave (`cutoffAt`).
- `test_bracket_browser.mjs` (18): sem janela de preliminar; inscrição "ainda não abertas" antes do
  sorteio; grupos abertos sem chave; simulador + salvar 96 palpites; chave depois do sorteio só
  para a entrada existente.
- `siteVersion` v0.3.0-preview; cache-bust regravado. Continua prévia local e inerte (sem banco,
  sem e-mail).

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
