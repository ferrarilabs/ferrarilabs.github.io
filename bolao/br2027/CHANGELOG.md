# Bolão Brasileirão - 2027 — CHANGELOG

## v0.11 — tabela básica da CBF carregada, horário a definir (2026-12-21)

Pedido do organizador (2026-12-21): "pode carregar os jogos com horário a definir". A CBF publicou em
19/12/2026 a **Tabela Básica** da Série A 2027 (PDF oficial, emissão 19/12): 38 rodadas × 10 jogos,
com a janela de datas de cada rodada ("27/01 ou 28/01") e **sem** horário, estádio ou TV.
Classificação: `DATA_ONLY` + `TOURNAMENT_SPECIFIC` (exibição do calendário do br2027).

- **Dados:** os 380 jogos em `data/espn-normalized.json` via `import_official.py --source official`
  (`provider: cbf`, ids `cbf-2027-001..380`), todos `timeTbd: true`, `date` = 1º dia da janela e
  `dateWindow` = a janela da CBF. Conferido: cada rodada com 10 jogos e cada clube uma vez; cada
  confronto mandante×visitante uma vez (19 mandos por clube); 1º dia de cada rodada igual ao
  calendário da ESPN. **Erro no PDF:** o jogo 330 (Vila Nova x Novorizontino) está impresso como 34ª
  rodada, mas é da 33ª (numeração 321–330; com ele a 33ª tem 10 jogos e a 34ª não repete clube) —
  importado na 33ª, anotado em `source.note`.
- **Importador:** campo opcional `dateWindow` (só com horário a definir; formato
  "DD/MM, DD/MM ou DD/MM"; tem de começar em `date`) passa para o snapshot. Recusas novas com teste;
  os cenários do teste partem de um snapshot vazio fixo (`fixtures/intake/empty_snapshot.json`), não
  mais do arquivo real do app.
- **App — defeito corrigido antes de carregar:** jogo sem horário vinha com `date` só com o dia e o app
  fazia `new Date("2027-01-27")` = meia-noite UTC = **26/01 às 21h** em Brasília: o jogo aparecia no
  dia anterior com horário inventado e `freezeSeasonCutoff()` congelaria o prazo em 26/01 às 20h.
  Agora: jogo sem horário aparece agrupado pela rodada ("1ª rodada · 27/01 ou 28/01 · Horário a
  definir"), com "A definir" no lugar do horário e sem contador regressivo (hero, próximos jogos,
  lista); o prazo só congela a partir de horário oficial e não congela enquanto houver jogo sem
  horário até o dia do próximo jogo. Gate novo `tests/test_time_tbd_schedule.mjs`
  (`br2027-time-tbd`), demonstrado falhando contra o `app.js` anterior.
- **Prazo:** inalterado, `cutoffIso` 27/01/2027 12:00 de Brasília (o importador só antecipa).
- Pontuação e regras: **intocadas**. `audit_scoring.py` passa.

## v0.10 — revamp 2027 fase 2 (2026-12-18)

Decisões do organizador de 2026-12-18 (`docs/bolao/REVAMP.md`, "Fase 2"). Classificação: `PLATFORM_SHARED` restrito à temporada 2027 (`pool_ux.js`, `season2027.css`, `bracket_view.js`/`bracket.css`, carregados só pelos apps 2027).

- **C3 edição:** só o organizador corrige entrada salva; o formulário mostra uma nota curta dizendo isso (sem fluxo de edição pelo participante).
- **C1 reenvio do comprovante:** o formulário agora pede o reenvio ao servidor (RPC `request_receipt_resend`, migração `20261218120000`) — mas só liga com `database.enabled: true`; na prévia continua DESLIGADO, explicando por quê. A resposta na tela é sempre a mesma (não revela se o e-mail tem entrada) e o servidor envia só para o endereço já cadastrado. Nenhum texto de e-mail novo.
- **J3 como pagar:** "Copiar" em cada meio (handles do próprio `js/config.js`, nada inventado) e a linha do Pix. Não há chave Pix pública: o novo campo `PIX` fica vazio e a linha diz para pedir a chave ao organizador. Para publicar uma, só chave ALEATÓRIA fornecida pelo organizador. PIX entrou como opção de meio de pagamento (o servidor já aceitava `pix`).
- Pontuação, regras e prazos: **intocados** (o br2027 não tem mata-mata). `audit_scoring.py` passa.
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=br2027`.

## v0.9 — revamp 2027: visual e UX (2026-12-13)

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
- G1: "Atualizado há X min" da classificação em uso. A detecção de versão nova continua a do app
  (#246, recarrega sozinho com formulário limpo) — o `watchVersion` do pool_ux NÃO foi ligado aqui.
- Desempate exibido = cascata de `rankEntries()` (total → acertos SA6 → G4 exato → Z4 exato). O
  `alert()` de validação virou erro junto do campo + toast.
- Não se aplica: chave/"por que X pontos" por jogo (o BR é palpite de classificação), edição pelo
  participante (é operação do organizador).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=br2027`.

## v0.8 — prazo comparado como o servidor (2026-12-13)

Achado da auditoria de 2026-12-07. Classificação: `TOURNAMENT_SPECIFIC` (só este app; nenhuma regra,
pontuação, texto ou visual novo). `isPastCutoff()` era `Date.now() > prazo`; o servidor
(`public.submit_entry`) recusa quando `date_trunc('second', now()) >= entry_cutoff_at`. No instante
exato do prazo o app ainda mostrava o formulário aberto, e com prazo inválido (`NaN`) ficava aberto
para sempre (`x > NaN` é falso), enquanto o servidor trata prazo ausente como FECHADO.

- Nova `openAt(nowMs, cut)` (a mesma do copafem2027): aberto só enquanto o SEGUNDO INTEIRO atual é
  anterior ao prazo; prazo não finito = fechado. `isPastCutoff = () => !openAt(Date.now(), prazo)`.
  Afeta formulário, botão "Palpites", "Ver palpites" e seção inicial — todos já liam `isPastCutoff()`.
- `renderCountdown()` esconde o contador pela mesma regra (antes, com prazo `NaN`, mostrava `NaN`).
- Gate novo `bolao/br2027/tests/test_cutoff_server_parity.mjs` (equivalente ao W7 do copafem2027):
  executa as linhas reais do app com relógio fixo nas bordas (−1001 ms … +999 ms, prazo fora do
  segundo inteiro, sem prazo) e compara com a regra do servidor. Falha contra o app v0.7.
- Propagação: copafem2027 já tinha a regra (W7); cdb2027/lib2027 não têm prazo de servidor ainda;
  os apps 2026 estão arquivados e não foram tocados.
- `siteVersion` v0.8; cache-bust regravado (`cachebust.mjs write --app=br2027`).

## Pré-envio dos vencedores: trilha de palpites + autoaudit (2026-12-06) — depende da PR do banco

Pedido do Eduardo depois da auditoria da final do CDB2026, que não conseguiu provar que nenhum
palpite mudou depois do prazo. Novo `scripts/winners_precheck.py`: antes de qualquer e-mail de
vencedores deste app, roda o autoaudit de pontuação (`scripts/audit_scoring.py`) e depois o
auditor público da trilha de palpites (`bolao/shared/scripts/pick_history_audit.py`, que lê
`public.pool_pick_audit('br2027')`); qualquer falha RECUSA o envio (`SELF_AUDIT_FAILED` /
`PICK_HISTORY_FAILED`). Não envia nada, não lê PII; o app continua sem remetente. A trilha no
banco é a migração `20261206120000_pools_2027_pick_audit_trail` (merge só com o "pode" do
Eduardo). Classificação: `PLATFORM_SHARED` (mesmo pré-envio nos quatro apps 2027). Pontuação
inalterada.

## v0.7 — RPC com corpo ilegível falha fechada; falha do service worker não some em silêncio (2026-12-06)

Classificação: `TOURNAMENT_SPECIFIC` (higiene de erro, só neste app; nada visual, nenhum texto novo,
nenhuma regra de pontuação). O BR2026 tem o mesmo código, mas está arquivado e não foi tocado.

- `callNarrowRpc()`: um 2xx cujo corpo não é JSON agora **lança** (com `httpStatus` e
  `parseError: true`), igual ao ramo `!r.ok`. Antes devolvia `{ ok: true, data: null }`, e o único
  chamador (`submit_entry`) só testa `skipped`: o participante veria "salvo" sem `entryId`. Agora
  cai no `catch` existente (toast `syncFailed`, botão liberado); o reenvio é idempotente pelo
  `clientRef`, que só é zerado depois de sucesso.
- `serviceWorker.register(...).catch(() => {})` virou `console.warn` — o app segue funcionando sem
  service worker, mas a falha fica visível para depuração.
- `siteVersion` v0.7; cache-bust regravado (`cachebust.mjs write --app=br2027`).

## v0.6 — hero sem flash de "Próxima partida ainda não disponível" no primeiro load (2026-12-06)

Classificação: `TOURNAMENT_SPECIFIC` (só o BR2027; apresentação, nenhuma regra/scoring/dado).

**Causa raiz:** o ticker de 1 s chama `renderLiveCard()` antes de `fetchSchedule()` ou da primeira
observação ao vivo responderem. Com `_schedule` ainda `[]`, `nextUpcomingGame()` é `null`, a
política compartilhada do hero (`shared/js/football_hero_state.js`) devolve `SCHEDULE_UNKNOWN` — ela
não tem como distinguir "carregando" de "desconhecido" — e o hero afirmava "Próxima partida ainda
não disponível" por ~1 s, mesmo com a próxima partida a caminho.

**Correção:** sinal `_heroBootResolved`, ligado quando `fetchSchedule()` termina por qualquer
caminho (dado novo, cache de sessão/memória, resposta inválida ou erro: `try/finally` num envelope
em volta da busca, renomeada `fetchScheduleFromSource()`), quando a primeira observação ao vivo é
aplicada, ou pelo teto de segurança de 8 s em `init()`. Até lá o hero continua MONTADO (invariante
do #246) e diz "Carregando…" (`heroLoading`) com `aria-busy="true"`; `data-hero-boot` no card
expõe o estado para diagnóstico. Depois, comportamento idêntico ao anterior.

- Gate novo `tests/test_hero_boot_loading.mjs` (`br2027-hero-boot-loading` no `verify.mjs`, fim
  do `test:browser`, `gate_registry.json`): relógio fixo, calendário pendurado/vazio/com jogo;
  demonstrado falhando (3 casos) contra o `app.js` anterior.
- **Não propagado** ao BR2026/CDB2026: arquivados (#880/#881), sem jogos futuros; o mesmo código
  existe no BR2026 (`app.js`, mesmas linhas) e uma versão mais curta do flash no CDB2026.

## v0.5 — escape de HTML vem do módulo compartilhado `ui_util.js` (2026-12-06)

Classificação: `PLATFORM_SHARED` (refatoração sem mudança de comportamento). Nenhum app de 2026
tocado; nada visual, nenhum texto, nenhuma regra de pontuação.

- `esc()` virou um alias de `window.BOLAO_UI.escapeHtml` (`bolao/shared/js/ui_util.js`, carregado
  antes de `js/app.js`). Mesmo resultado para toda entrada (provado em
  `bolao/shared/scripts/test_ui_util.mjs` contra o corpo antigo).
- `showToast` e `downloadBlob` deste app **ficam locais de propósito**: o toast tem fade-out e
  duração por chamada, e o download grava `charset=utf-8` e revoga a URL em 5 s — comportamentos
  diferentes das cópias dos outros apps 2027.
- `siteVersion` v0.5; cache-bust regravado (`cachebust.mjs write --app=br2027`, que agora inclui
  `ui_util.js` em `APP_SHARED_FILES.br2027`).

## v0.4 — pronto para RECEBER a tabela oficial 2027 quando a CBF/ESPN publicar (2026-12-03)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair." A tabela detalhada da Série A 2027
(rodadas com datas e horários) ainda não saiu; a página da CBF 2027 existe sem competição.
Classificação: `TOURNAMENT_SPECIFIC` + `DATA_ONLY` (nenhum outro app tocado; nada em runtime muda —
o app continua lendo o mesmo `data/espn-normalized.json`, hoje vazio).

- **Contrato de dados** `docs/DATA_INTAKE.md`: tabela (`br2027.fixtures.v1`), estádios, prazo e os
  20 clubes; sorteio e ida e volta não existem no BR (documentado).
- **Importador** `scripts/import_official.py fixtures --source official|cbf-html|cbf-json|espn-file|espn-live`
  (`cbf-html` lê a página da CBF salva, no formato real `id_jogo` dos blocos `__next_f`):
  valida (clube existe em `data.js`, sem duplicata, rodada completa, jogo único — R1, data dentro
  da temporada 27/01–01/12/2027, horário com fuso, só jogos não iniciados), `--dry-run` padrão sem
  escrita (R11), `--apply` idempotente, diff impresso, e o `cutoffIso` só ANTECIPA (R3). Leitura da
  ESPN educada (uma consulta por dia, pausa, recuo). Sem e-mail, sem banco, sem workflow.
- **Gate** `tests/test_import_official.py` (24 casos; amostras sintéticas no formato real da ESPN e
  no contrato, mais fontes malformadas), registrado em `verify.mjs` (`br2027-import-official`),
  `npm test` e `gate_registry.json` (só acréscimos).
- Comentários de "onde preencher" em `js/data.js` e `js/config.js` apontam para o runbook.
- `siteVersion` v0.4 (a v0.3 é a da #846, separação do e-mail ao admin); cache-bust regravado (`cachebust.mjs write --app=br2027`).

## v0.3 — separação dos bolões (2026-12-03)

Pedido do Eduardo (2026-12-03): "tudo deve ser separado". Dois achados da auditoria de separação:
- a cópia do e-mail de nova entrada para o admin passa a ter o nome do bolão no assunto
  ("Nova entrada (Brasileirão - 2027) — …"), para não confundir com BR2026/CDB2026 quando houver
  vários bolões abertos;
- `cachebust.mjs` `APP_SHARED_FILES` ganha `br2027` (carrega `../shared/js/where_to_watch.js`); sem
  isso a tag `?v=` do br2027 não mudaria com o arquivo compartilhado. br2027 continua fora de `APPS`.
Continua não publicado e inerte (EmailJS desligado).

## v0.2 — sorteio da CBF segue a classificação oficial (2026-12-03)

Decisão do Eduardo (2026-12-03): "sorteio da cbf segue a classificação oficial da cbf". Quando o
último critério de desempate da CBF (sorteio) decidir uma posição que muda o bolão, vale a
classificação oficial publicada pela CBF. O site continua mostrando "a definir (sorteio)" até a CBF
publicar; o texto da regra agora diz isso. Requisito para o e-mail final do BR2027 (ainda não
copiado): com a tabela oficial da CBF confirmada (`--confirm-table-sha`), posição decidida no
sorteio segue a ordem confirmada, como já acontece com os cartões (BR2026 v1.140), em vez de
recusar com `TIEBREAK_REQUIRES_DRAW`. Ainda não publicado e inerte.

## v0.1 — esboço NÃO publicado, copiado do BR2026 v1.140 (2026-12-02)

Pedido do Eduardo (2026-12-02): "já deixa engatilhado para o BR2027 e CDB2027 e Libertadores 2027
também". Este é só o esboço de baixo risco do BR2027; o plano completo dos três apps de 2027, com a
pesquisa de calendário/formatos e as regras pendentes de aprovação, está em
`docs/bolao/2027_PLAN.md`.

**O que é.** Cópia do app do BR2026 na versão v1.140 (a última da temporada 2026, com o desempate
CBF completo, a tabela que não regride, a classificação final com pódio e o rateio com empate),
adaptada para 2027. Classificação: `TOURNAMENT_SPECIFIC` (app novo, isolado; nenhum arquivo do
BR2026, CDB2026 ou Copa 2026 mudou).

**Não publicado e inerte** (provado por `tests/test_unpublished_scaffold.mjs`):
- `robots noindex,nofollow`; nenhum link a partir dos outros apps nem do redirect `/bolao/`
  (o seletor "Alternar bolão" dos apps de 2026 não ganhou a opção 2027);
- `database.enabled: false` (`stateId: "br2027"` — a linha não existe no banco; nenhuma migração);
- `emailjs.enabled: false` (nenhum comprovante), `reportProblem.enabled: false`,
  `liveGateway.enabled: false` (o gateway não conhece `br2027`);
- nenhum workflow/cron/e-mail: `scripts/` só tem `audit_scoring.py`; os scripts operacionais do
  BR2026 (e-mail de rodada, e-mail final, sync da ESPN, CLI de operador) NÃO foram copiados;
- snapshots `data/espn-*.json` vazios e marcados `stale` ("temporada 2027 pendente").

**Adaptações para 2027:**
- nomes de exibição com o ano após hífen (instrução do Eduardo): "Brasileirão - 2027" no título,
  marca, eyebrow e seletor; textos corridos dizem "Brasileirão 2027";
- globais `BR2027_CONFIG/DATA/I18N` e TODAS as chaves de `localStorage`/`sessionStorage`
  renomeadas para `br2027_*` — mesma origem do BR2026, então reaproveitar as chaves misturaria
  estado e sessão de admin entre os dois apps;
- `data.js`: 16 clubes que ficaram + 4 promovidos da Série B 2026 (Novorizontino, Juventude, Vila
  Nova, Fortaleza). PENDENTE: conferir o displayName exato dos promovidos na ESPN bra.1 2027;
- `espn.season: 2027`; `cutoffIso` fallback 2027-01-27 12:00 de Brasília (1ª rodada em 27/01/2027
  pelo calendário oficial da CBF; horários pendentes — o app continua congelando o prazo em
  kickoff − 1h quando o calendário real carregar).

**Regras: IGUAIS às do BR2026, PENDENTES DE APROVAÇÃO DO EDUARDO.** Taxa US$5, prêmio 70/20/10,
pontuação G4 30/20/15/15 (+10 no G4 fora de posição), Z4 12 (+8), Sul-Americana 8. O teste do
esboço exige igualdade com o BR2026 até a aprovação; o `audit_scoring.py` do BR2027 ganhou um check
que lê `js/config.js` e reprova se o valor divergir da transcrição (mutação conferida).

**Testes (registrados em `scripts/verify.mjs`, `bolao/scripts/gate_registry.json` e no `npm test`):**
`scripts/audit_scoring.py` (6 checks), `tests/test_final_standings.mjs` (35 casos — as fixtures
reais da 37ª rodada de 2026 contra o motor copiado: prova que a cópia não regrediu) e
`tests/test_unpublished_scaffold.mjs` (8 casos). Cache-bust gravado com
`node bolao/scripts/cachebust.mjs write --app=br2027`; o app NÃO entra em `APPS` do cachebust nem no
`sync_version.yml` antes da publicação (passo listado no plano).

**Gates que descobrem apps sozinhos (ajustados, nenhum afrouxado):**
- `scripts/audit_email_send_safety.mjs` reprovou o `emailjs.send` do BR2027 fora do inventário —
  correto. O arquivo entra em `BROWSER_SENDERS` (declarado em `CHANGE_INTENT.json`,
  `REAL_SEND_GUARDS`) e passa pelos MESMOS testes de portão dos outros apps.
- `bolao/shared/scripts/test_pipeline_health.mjs` exigia exatamente 3 snapshots, enquanto o
  `pipeline_health.mjs` descobre de propósito todo `bolao/<app>/data/`. O teste agora calcula o
  esperado de forma independente (os 3 conhecidos sempre + cada app descoberto, sem duplicata) —
  mais estrito que o número fixo, e não quebra a cada pool novo.

**Propagação:** nenhuma. Os apps de 2026 não mudam de comportamento.
