# Bolão Copa do Mundo Feminina - 2027 — CHANGELOG

## v0.11.0-preview — revamp 2027 fase 2 (2026-12-18)

Decisões do organizador de 2026-12-18 (`docs/bolao/REVAMP.md`, "Fase 2"). Classificação: `PLATFORM_SHARED` restrito à temporada 2027 (`pool_ux.js`, `season2027.css`, `bracket_view.js`/`bracket.css`, carregados só pelos apps 2027).

- **D3 placar dos 90 minutos (decisão) — TEXTO DE REGRA CORRIGIDO:** as Regras diziam "Placar válido: 90 minutos + prorrogação" (herança da Copa 2026). Agora: só os 90 minutos (tempo normal com acréscimos); prorrogação e pênaltis só decidem quem passa. Novo `CONFIG.rules.knockoutScoreBasis: "90min"`, travado pelo `audit_scoring.py`. **Motor inalterado** (`bracket_core.scoreMatch` pontua o placar gravado); nenhum fixture/paridade mudou de expectativa. Notas de empate do bracket: "passa na prorrogação ou nos pênaltis".
- **D4 exemplos:** tabela nas Regras pontuada pelo próprio `Core.scoreMatch` com as regras do app (`teamAdvance`), incluindo "1×1 nos 90, 2×1 na prorrogação" (vale 1×1).
- **D1 caminho:** "Quem passar entre 1º A e 2º B", "Quem perder o jogo M61 (Semifinais)" no lugar de "Vencedora M49" (bracket e lista de jogos).
- **G5:** faixa "Simulação" depois dos simuladores de grupos e do mata-mata, até salvar.
- **C3 edição:** só o organizador corrige entrada salva; nota curta no formulário.
- **C1 reenvio do comprovante:** o formulário agora pede o reenvio ao servidor (RPC `request_receipt_resend`, migração `20261218120000`) — mas só liga com `database.enabled: true`; na prévia continua DESLIGADO, explicando por quê. A resposta na tela é sempre a mesma (não revela se o e-mail tem entrada) e o servidor envia só para o endereço já cadastrado. Nenhum texto de e-mail novo.
- **J3 como pagar:** "Copiar" em cada meio (handles do próprio `js/config.js`, nada inventado) e a linha do Pix. Não há chave Pix pública: o novo campo `PIX` fica vazio e a linha diz para pedir a chave ao organizador. Para publicar uma, só chave ALEATÓRIA fornecida pelo organizador. PIX entrou como opção de meio de pagamento (o servidor já aceitava `pix`).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=copafem2027`.

## v0.10.0-preview — revamp 2027: visual e UX (2026-12-13)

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
- "Por que X pontos" por jogo de grupo e do mata-mata (D2); campeão/vice com estado e máximo possível
  (E1/E2); distribuição dos palpites por jogo depois do prazo (H1); frescor e aviso de versão nova
  (G1/G2); nota da prorrogação PENDENTE (D3). Edição pelo participante: o app não tem fluxo de
  edição (C3 não se aplica nesta prévia).
- Cache-bust: `node bolao/scripts/cachebust.mjs write --app=copafem2027`.

## v0.9.0-preview — sorteio e horários oficiais da FIFA (2026-12-13)

O sorteio foi em 11/12/2026 e a FIFA publicou o calendário completo (api.fifa.com, idSeason 289120;
grupos A, D, G e H conferidos também na imprensa). Importado com `import_official.mjs` (contrato
`copafem2027.official.v1`; segunda rodada "sem mudança"). Classificação: `TOURNAMENT_SPECIFIC` +
`SUPABASE_MIGRATIONS`. Continua prévia: `preview: true`, banco e e-mail desligados, allowlist VAZIA.

- **Grupos:** A Brasil, Nova Zelândia, Coreia do Norte, Play-off 1 · B Inglaterra, Marrocos,
  Colômbia, Dinamarca · C Espanha, Austrália, Malawi, Argentina · D Canadá, China, Itália, Play-off 2 ·
  E Alemanha, Play-off 3, Coreia do Sul, Noruega · F França, Islândia, Camarões, Jamaica ·
  G Japão, México, Holanda, Argélia · H Estados Unidos, Filipinas, Irlanda, Suécia.
  Repescagem (fev–mar/2027): Play-off 1 = Áustria/El Salvador, 2 = Venezuela/África do Sul,
  3 = Haiti/Gana.
- **Confrontos:** 24 jogos de grupo (B–G) trocam de par na mesma data+sede (o placeholder usava a
  ordem padrão); `pairingTbc` sai de todos. Nenhuma entrada existe, então nenhum palpite muda de
  sentido. Migração `20261213120000_copafem2027_draw_pairings` (+ rollback) alinha os 24 jogos no
  banco; recusa se houver entrada ou palpite. Gate W2 aplica as correções de pareamento; PGlite C16.
- **Horários (Brasília)** dos 64 jogos. Abertura A-1 Brasil x Nova Zelândia, 24/06/2027 16:00,
  Maracanã; final 25/07 16:00, Maracanã.
- **Prazo único NÃO mudou:** continua 24/06/2027 12:00 (Brasília). Pela regra copa2026 (abertura − 1h)
  seria 15:00; adiar exige decisão do Eduardo (R3: o importador só antecipa).
- Fixture sintética de pontuação: `groupResults` re-chaveados para os jogos novos mantendo cada
  resultado no seu confronto (paridade JS == Python == banco sem mudar nenhum valor esperado).

## v0.8.1-preview — textos da inscrição e do comprovante aprovados (2026-12-07)

Decisão do Eduardo (2026-12-07, literal): "aprovo todos os textos". Valem como aprovados os textos
novos da v0.6–v0.8 (toasts e recusas do servidor `srv*` nos 3 idiomas, nota do comprovante e o
assunto do e-mail "Copa do Mundo Feminina 2027 — <entrada>"). Só comentários mudam ("RASCUNHO" →
aprovado); nenhum texto exibido muda. Classificação: `DATA_ONLY`.

## v0.8.0-preview — caminho de inscrição pelo servidor, construído e DESLIGADO (2026-12-07)

Pedido do Eduardo: construir o caminho de inscrição da Copa Feminina seguindo o br2027, testado de
ponta a ponta na homologação local, sem publicar nada. Classificação: `TOURNAMENT_SPECIFIC` (app) +
`SUPABASE_MIGRATIONS` (migração nova `20261207120000_copafem2027_entry_writer`, **NÃO MESCLAR sem
autorização do Eduardo** — merge em `supabase/` implanta em produção). **Nada muda para quem abre a
prévia publicada:** `preview: true`, `database.enabled: false`, `emailjs.enabled: false`, CSP
`connect-src 'self'`, nenhum script externo.

- **O servidor recalcula a classificação** (Eduardo, 2026-12-07: "pode aplicar a migração da 912,
  faz o servidor recalcular"): `bolao.copafem2027_group_standings` implementa em SQL o regulamento
  FIFA 2027 art. 13.1 (o mesmo `fifaWwc2027` da v0.6.0) e o `submit_entry` só aceita se todo empate
  que decide 1º/2º estiver escolhido e se toda posição citada nas escolhas estiver num empate
  escolhido. Conferido contra o que o app envia: ele guarda só as escolhas em vigor (as que ficaram
  para trás são descartadas no salvar) e pode enviar escolhas de empate de 3º/4º (o simulador as
  pré-ordena) — essas são ACEITAS; posição citada fora de empate escolhido é RECUSADA (o app nunca
  a envia). Novas mensagens nos 3 idiomas (`srvTieRequired`, `srvTieExtra`). Paridade SQL == JS ==
  Python provada em mais de 12 mil grupos gerados.
- **Banco (PR, não aplicado):** fases `grupos`/`mata-mata` e os 64 jogos da edição 2027 da Copa
  Feminina (`provider_match_ref` prefixado `copafem2027:`), escritor do copafem2027 no
  `submit_entry` (allowlist continua VAZIA) que revalida TUDO no servidor — 48 placares 0–20,
  desempates só com posições do próprio grupo e sem repetição, 16 jogos com `advanceSide`
  obrigatório e coerente — e projeção pública com `groupScores`/`groupTiebreaks`/`picks`.
  Seleções e sementes não são gravadas: o bracket é derivado dos próprios palpites na pontuação.
  Detalhe: `docs/DATABASE_PLAN.md` e `docs/bolao/2027_DB_MIGRATIONS.md`.
- **App (atrás de `database.enabled`):** inscrição pela RPC `submit_entry` (fetch REST, clientRef de
  idempotência), leitura da projeção pública, comprovante por EmailJS (participante + cópia do
  admin, mesmo portão `emailSendAllowed()` → `productionWritesAllowed()` do br2027, inventariado no
  gate `email-send-safety`). Com o banco desligado, o salvar continua local exatamente como antes.
- **Prazo como o servidor** (achado do br2027, onde o app aceita no instante exato e o servidor
  recusa): o app fecha quando `floor(agora ao segundo) >= prazo`, igual ao
  `date_trunc('second', now()) >= entry_cutoff_at` do servidor; com o banco ligado o prazo é o do
  servidor (`cutoffAt` da projeção) e prazo ausente = fechado. Na prévia (banco desligado) a única
  diferença é imperceptível (frações de segundo antes do prazo de config).
- **Sementes sempre derivadas** (`entrySeeds(e)` = `predict(groupScores, groupTiebreaks)`) no
  ranking, no detalhe, no comprovante e na pontuação — entradas do servidor não trazem `seeds`. Para
  as entradas locais da prévia o resultado é o mesmo (as `seeds` salvas vinham do mesmo `predict`).
  Pontuação inalterada: `test_scoring_parity.mjs` e `audit_scoring.py` verdes.
- **Mensagens de recusa do servidor** nos 3 idiomas (prazo, inscrições fechadas, nome, e-mail, meio,
  pagador, formato, placar de grupo, desempate, mata-mata) e e-mail obrigatório quando o banco está
  ligado (o servidor exige). **Textos novos = RASCUNHO** (toasts, nota do comprovante, assunto do
  e-mail "Copa do Mundo Feminina 2027 — <entrada>"): o Eduardo aprova antes da publicação.
- `config.js` passa a ter os identificadores PÚBLICOS do br2027 (url do projeto, chave
  `sb_publishable_`, ids do EmailJS, `adminEmail`), desligados. **Guarda "não publicado"
  estreitada** (mesma forma da #847): config só com esses valores, conferidos por igualdade com o
  br2027; o único `fetch(` do app fica em `fetchJson`, chamado só pelos dois caminhos que retornam
  primeiro quando o banco está desligado. CSP, noindex, links, workflows e allowlist: inalterados.
- Testes: `scripts/db/test_copafem2027_entry_writer.mjs` (CI), `scripts/db/test_copafem2027_entry_pglite.mjs`
  (PGlite, local), `scripts/staging/e2e_copafem2027.mjs` (Playwright no staging, local).
- Não propagado: nenhum outro app muda (cdb2027/lib2027 ganham escritor em PRs próprios).

## v0.7.0-preview — chave em árvore também no celular (2026-12-07)

Pedido do Eduardo: "sim, bracket no celular". Classificação: `PLATFORM_SHARED` (componente
`bolao/shared/bracket/` v1.1, carregado por copafem2027, cdb2027 e lib2027; nenhum app no ar o
carrega). Nada de pontuação, regra, dado ou texto de regra mudou.

- No celular (<= 900px) a chave agora é a ÁRVORE, como no desktop: 16 jogos (oitavas → quartas → semis → final, 3º lugar empilhado sob a final), com conectores, num
  rolador horizontal da própria chave (a página nunca rola para o lado), parando fase a fase
  (`scroll-snap`). Pílulas das fases em cima mostram onde você está (`aria-current`) e levam à fase
  (toque ou setas/Home/End); o nome da fase aparece também em cada cartão.
- Edita na própria árvore: botões de time e campos de placar com 44px, fonte 16px nos campos (sem
  zoom do iOS), nome do time quebra linha em vez de ser cortado.
- A lista por fase (a tela antiga, com abas e "Próxima fase →") continua como alternativa: botão
  "Ver em lista" / "Ver chave" (3 idiomas: `bkt.viewList`, `bkt.viewTree` em `js/i18n.js`).
- Desktop: sem mudança (capturas de 1280px antes/depois idênticas byte a byte).
- Testes: `scripts/test_bracket_browser.mjs`: as asserções de abas (tablist visível, só um painel, setas, 'Próxima fase') continuam, agora depois de tocar em "Ver em lista"; a asserção "tablist visível por padrão" virou a equivalente mais forte "árvore por padrão com as 4 fases e os 16 jogos". Novos: árvore em 320/375/430 (todas as fases alcançáveis pela pílula, rolagem só dentro do componente, 1º jogo de cada fase na tela, controles >= 44px, inputs >= 16px, placar + cliques propagando oitavas → final, empate pede pênaltis), pílulas por teclado e seguindo a rolagem, "Ver chave" volta na fase da lista, chave somente leitura do ranking em árvore (375), zero erro de console e zero requisição externa.

## v0.6.1-preview — pontuação da fase de grupos confirmada (2026-12-07)

Decisão do Eduardo (2026-12-07, literal): "a pontuacao segue a mesma forumla da copa do mundo mas
essa sugestao pode ser". A fórmula proposta desde a v0.2 fica confirmada: placar exato 10 OU 1 por
time com gols exatos, MAIS 5 pelo resultado (máximo 15 por jogo). Nenhum valor muda; sai o item
"Pontuação da fase de grupos" do quadro "Itens a confirmar" nos 3 idiomas (fica só o horário da
abertura, que depende da FIFA). Classificação: `DATA_ONLY` (texto e comentários).

## v0.6.0-preview — classificação dos grupos pelo regulamento FIFA 2027 (2026-12-07)

O regulamento oficial da Copa do Mundo Feminina 2027 (FIFA, versão de março/2026, art. 13.1) já
existia; o app usava, como provisório, os critérios de 2023 ("PENDENTE" desde a v0.4). Na
conferência com as fontes oficiais de 07/12 a ordem se mostrou DIFERENTE: em 2027 o confronto
direto vem ANTES do saldo geral. Classificação: `TOURNAMENT_SPECIFIC` (regra de classificação
prevista, que semeia o bracket de cada participante) + extensão aditiva de
`bolao/shared/bracket/fixture_core.js` (v1.3). Nenhum valor de pontuação muda.

- **Ordem nova** (empatadas em pontos em todos os jogos do grupo): pontos, saldo e gols pró nos
  jogos ENTRE elas; continuando empatadas, os mesmos três critérios só entre as que restaram
  (repetido enquanto separa alguém); se isso não decide, saldo e depois gols pró em todos os jogos,
  em ordem, sem voltar ao confronto direto. Fair play e ranking FIFA não saem do placar: o empate
  que ainda decide 1º/2º continua sendo escolha do participante.
- Exemplo que muda: A1 e A3 com 6 pontos, A1 com saldo geral melhor, mas A3 venceu A1. Antes A1
  era 1º; agora A3 é 1º (e o bracket do participante é semeado assim).
- `fixture_core.js` v1.3: `opts.criteria: "fifaWwc2027"` em `groupStandings`/`groupSeeds`; sem a
  opção o comportamento de 2023 continua byte a byte (único consumidor é este app).
- `js/config.js`: `bracket.standingsCriteria: "fifaWwc2027"`; `js/app.js` repassa ao `groupSeeds`.
- `scripts/audit_scoring.py`: implementação independente da mesma regra; exige `"fifaWwc2027"`.
- `scripts/scoring_fixtures.json`: os dois casos que codificavam a ordem de 2023 foram trocados por
  casos de 2027 (confronto direto antes do saldo geral; confronto empatado -> saldo geral) e
  entraram dois novos (reaplicação do passo 2 só entre as que restaram; d) e depois e) sem
  reiniciar). Mínimo de casos 8 -> 11.
- `js/i18n.js`: texto da regra nos 3 idiomas; saiu o item "PENDENTE: regulamento 2027".

Fonte: https://digitalhub.fifa.com/asset/1b63b1c0-3612-40ed-8ef2-ab281e6f8f41/Regulations-for-the-FIFA-Women-s-World-Cup-2027_EN.pdf (art. 13.1).
## Pré-envio dos vencedores: trilha de palpites + autoaudit (2026-12-06) — depende da PR do banco

Pedido do Eduardo depois da auditoria da final do CDB2026, que não conseguiu provar que nenhum
palpite mudou depois do prazo. Novo `scripts/winners_precheck.py`: antes de qualquer e-mail de
vencedores deste app, roda o autoaudit de pontuação (`scripts/audit_scoring.py`) e depois o
auditor público da trilha de palpites (`bolao/shared/scripts/pick_history_audit.py`, que lê
`public.pool_pick_audit('copafem2027')`); qualquer falha RECUSA o envio (`SELF_AUDIT_FAILED` /
`PICK_HISTORY_FAILED`). Não envia nada, não lê PII; o app continua sem remetente. A trilha no
banco é a migração `20261206120000_pools_2027_pick_audit_trail` (merge só com o "pode" do
Eduardo). Classificação: `PLATFORM_SHARED` (mesmo pré-envio nos quatro apps 2027). Pontuação
inalterada.
## v0.5.1-preview — dados conferidos com as fontes oficiais da FIFA (2026-12-07)

Classificação: `DATA_ONLY` (+ um apelido no importador). Conferência item a item contra o PDF
oficial do calendário (versão de 19/11/2026), a página de classificadas (05/12/2026) e os
procedimentos do sorteio. Nenhuma regra ou pontuação muda.

- **Classificadas: 22 → 29.** As 7 da repescagem da UEFA (England, Iceland, Italy, Netherlands,
  Norway, Republic of Ireland, Sweden), importadas pelo próprio `import_official.mjs`.
  `pendingSlots` = `{UEFA: 0, interconfederationPlayoff: 3}`: as 3 vagas da repescagem
  intercontinental (fev–mar/2027) entram no sorteio como "Play-off 1..3".
- **E-4 (2/7, Grupo E) é em Salvador**, não em Recife (jogo 26 do PDF oficial).
- **Final sem horário.** O "16:00" não tinha fonte oficial; a FIFA publica os horários depois do
  sorteio. Nenhum horário é oficial ainda.
- **Importador:** a grafia oficial "DPR Korea" (como a FIFA escreve) era RECUSADA — só existia
  "Korea DPR". Entrou o apelido e um teste com as cinco grafias oficiais (China PR, DPR Korea,
  Korea Republic, USA, Ireland). Sem isso o sorteio de 11/12 não entraria.
- Fixture fictícia do sorteio (`fixtures/intake/official_draw_2026-12-11.json`): Portugal, que não
  se classificou, trocada pela Irlanda.
- Comentários de fonte do `data.js` apontam para os documentos oficiais.

## v0.5.0-preview — os 5 pontos de quem avança passam a ir pela SELEÇÃO (2026-12-06)

Decisão do Eduardo (2026-12-06, depois da final do CDB2026, para todos os bolões): "o placar vale
[pela vaga], só ganha extra se acertou exatamente quem se classificou". Classificação:
`TOURNAMENT_SPECIFIC` (regra de pontuação autorizada pelo dono) + extensão aditiva do componente
compartilhado `bolao/shared/bracket/bracket_core.js`. Os VALORES não mudaram (10/5/1, bônus
25/15/10/5, grupos 10/5/1, 70/20/10, US$ 5); muda a quem vão os 5 pontos de quem avança.

1. **Placar pela VAGA** (já era assim): cada jogo do seu bracket é comparado com o jogo real do
   mesmo número, lado A com lado A, mesmo que as seleções que você pôs ali estejam erradas
   (semifinal e final inclusive).
2. **Os 5 pontos de quem avança pela SELEÇÃO** (novo): só ganha quem mandou adiante exatamente a
   seleção que avançou, resolvida do SEU próprio bracket. Antes ia pelo LADO A/B do slot.
3. **Final** (novo): os 5 vão para quem acertou a campeã, somados ao bônus de campeã (e ao de vice,
   se acertou também a vice). Quem errou as finalistas fica só com o placar da vaga.
4. **Vice** = a seleção prevista perdendo a final (já era assim).

Código:
- `bolao/shared/bracket/bracket_core.js`: modo novo `advanceRule: "teamAdvance"` em `scoreMatch()`
  (placar como `"slot"`, ponto de avanço como `"team"`; o `"team"` antigo zera os gols quando o par
  previsto difere, por isso não servia). `"slot"`, o padrão, não mudou: nenhum outro app muda.
- `js/config.js`: `rules.advanceRule: "teamAdvance"`.
- `scripts/audit_scoring.py`: a mesma regra (`match_points` recebe as seleções previstas e reais);
  casos novos: lado certo com seleção errada, finalistas erradas, +5 da final para a campeã.
- `scripts/scoring_fixtures.json`: totais do mata-mata de fx-alpha/fx-pens/fx-allA/fx-allB/fx-tieA
  recalculados (ex.: fx-alpha 235 → 160, pois nenhuma vaga dele tem a seleção certa); ranking,
  ordem e prêmios do fixture não mudaram. Os dois motores (Python e JS) reproduzem o mesmo fixture.
- `js/i18n.js`: `rulesBracket` (pt-BR, es, en-US) com os quatro pontos e um exemplo (texto da
  antiga PR #879, agora igual ao código).
- `?v=` reescrito em copafem2027, cdb2027 e lib2027 (os três carregam `bracket_core.js`; cdb2027 e
  lib2027 pontuam com o próprio `js/engine.js` e não mudam de comportamento).
## v0.4.1-preview — helpers de UI vêm do módulo compartilhado `ui_util.js` (2026-12-06)

Classificação: `PLATFORM_SHARED` (refatoração sem mudança de comportamento). Nenhum app de 2026
tocado; nada visual, nenhum texto, nenhuma regra de pontuação.

- `escapeHtml`, `showToast` (3,8 s), `downloadBlob` e `formatDate` viraram aliases finos de
  `window.BOLAO_UI` (`bolao/shared/js/ui_util.js`, carregado antes de `js/app.js`). Os corpos eram
  cópias idênticas das de outros apps 2027; o teste `bolao/shared/scripts/test_ui_util.mjs` prova
  que a saída é a mesma do corpo antigo.
- `flag()` fica local de propósito (aqui é por nome de seleção; em outro app é por id de clube).
- `siteVersion` v0.4.1-preview; cache-bust regravado (`cachebust.mjs write --app=copafem2027`).

## v0.4.0-preview — palpites TOTAIS numa janela só; desempate no padrão BR2026 (2026-12-03)

Decisão do Eduardo (2026-12-03, literal): "Copa Feminina: igual copa do mundo 2026, entra só na fase
de grupos, depois não entra mais. Palpites totais, sem abrir dessa vez. Para desempate usa criterio
similar ao BR2026." Classificação: `TOURNAMENT_SPECIFIC` (regra de negócio autorizada pelo dono) +
extensão aditiva do componente compartilhado `bolao/shared/bracket/fixture_core.js`. Nenhum app no
ar tocado; continua prévia local e inerte (`preview: true`, sem banco, sem e-mail). Os VALORES de
pontuação não mudaram (10/5/1, bônus 25/15/10/5, grupos 10/5/1 `copa2026`, 70/20/10, US$ 5).

### O que mudou

- **Uma janela só.** Na inscrição o participante preenche os 48 placares de grupos E o bracket
  inteiro (M49–M64, com 3º lugar); tudo trava no prazo único (`stages.groupCutoffIso`, antes da
  abertura). Saíram a 2ª fase, o `stages.knockoutCutoffIso`, o cartão "Completar minha entrada
  (código do comprovante)" e a entrada tardia (`stages.lateKnockoutEntries: false`). Depois do prazo
  nada é editável e nenhuma entrada nova é aceita. Admin da prévia: fase "Automático / Aberto /
  Encerrado".
- **Bracket semeado pelos palpites de grupos do próprio participante** (`bracket.seedMode:
  "groupPicks"`, antes `"official"`). Cada grupo completo mostra a **classificação prevista**
  (Pts/SG/GP) e semeia o 1º/2º. Critérios = os calculáveis pelo placar no regulamento da Copa
  Feminina **2023** — pontos, saldo, gols pró em todos os jogos; persistindo, pontos, saldo e gols
  pró nos jogos entre as empatadas (uma passada). **PENDENTE:** regulamento FIFA 2027 (listado em
  "Itens a confirmar"). Fair play e sorteio não saem do placar: um empate que ainda decide 1º/2º é
  resolvido pela **escolha do participante** na tela (seletores por posição; nada de sorteio); a
  posição que não depende do empate já semeia. Formato 2027 confirmado nos dados: 8 grupos × 4,
  1º e 2º às oitavas, nenhum 3º avança — sem tabela de melhores terceiros.
- Mudar um placar de grupo ou a ordem de um empate re-semeia o bracket; os palpites que dependiam
  da seleção que saiu são apagados, destacados e anunciados (reconcile do componente compartilhado).
- **Identidade = posição do sorteio** (`A1`..`H4`) nos palpites (`seeds`, snapshots do bracket,
  `groupTiebreaks`): a vencedora da repescagem herda a posição do marcador "Play-off N", então um
  palpite feito antes da repescagem não muda de sentido. Nomes só na exibição e na pontuação.
- **Mata-mata:** mesma regra `slot` da Copa 2026 — cada jogo do bracket do participante é comparado
  com o jogo REAL do mesmo número; se as seleções forem outras, valem o lado que avança e os gols de
  cada lado. Bônus de campeã/vice/3º/4º comparam seleções.
- **Desempate entre participantes** (`rules.tiebreak`, padrão BR2026 `rankEntries`): total →
  placares exatos (grupos + mata-mata) → classificadas às oitavas acertadas (das 16 do seu bracket,
  quantas chegaram de fato às oitavas) → acertou a campeã → acertou a vice → posição compartilhada
  (prêmio `sumPositions`, inalterado). A posição avança sempre que qualquer nível muda (chave
  composta). Bloco "Critério de desempate" nas Regras, nos 3 idiomas; o ranking mostra
  "exatos · oitavas x/16". O desempate anterior (exatos → acertos de pódio) saiu.
- `data.js`: saiu `exampleSeeds` (só servia ao botão "times de exemplo", removido).
- Comprovante: 48 placares + 1º/2º previstos por grupo + bracket.

### Componente compartilhado (`fixture_core.js` v1.2 — só acréscimos)

`groupStandings(teams, fixtures, picks, opts)`, `groupSeeds(groups, fixtures, picks, opts)` e
`rankTotals(items, {tiebreak})`. Sem `opts`, `rankTotals` é idêntico ao v1.0 (teste novo prova).
`bracket_core.js`, `bracket_view.js` e `bracket.css` não mudaram. Só o copafem2027 carrega
`fixture_core.js`; cdb2027/lib2027/copa2026 não são afetados (suítes verdes).

### Gates

- `audit_scoring.py` (Python independente): 14 checks (eram 12) — exige `seedMode "groupPicks"`, top 2 com
  3/1 pontos, a ordem do desempate, `lateKnockoutEntries: false` e AUSÊNCIA de `knockoutCutoffIso`;
  motor próprio de classificação (casos de pontos, saldo, gols, confronto direto, empate de 2/3/4
  sem solução, escolha do participante, empate só de 3º/4º); cascata de desempate (`rankCases`);
  paridade do fixture com seeds derivadas dos palpites de cada entrada.
- `scoring_fixtures.json` refeito: sorteio sintético; entradas com bracket de seleções diferentes
  das reais (regra `slot` sem bônus), mesmo total decidido pelas oitavas, empate total, empate no
  prêmio; os resultados reais de grupo reconstroem as 16 classificadas oficiais.
- `test_scoring_parity.mjs` (27), `test_bracket_core.mjs` (36), `test_bracket_browser.mjs` (27:
  janela única, tabela prevista, escolha de empate, re-semeadura por placar de grupo, um save com
  tudo, janela encerrada recusa até clique forçado, regras nos 3 idiomas, mobile sem rolagem
  lateral), `test_import_official.mjs` (o importador não cria mais prazo do mata-mata).
- `import_official.mjs`, `docs/DATA_INTAKE.md`, `docs/DATABASE_PLAN.md`: prazo único.
- `siteVersion` v0.4.0-preview; cache-bust regravado (`cachebust.mjs write --app=copafem2027`).

## v0.3.0-preview — pronto para RECEBER sorteio, horários e classificadas oficiais (2026-12-03)

Pedido do Eduardo (2026-12-03): "Como temos tempo ainda é possível sim que as tabelas não existam
mas já deixe o framework pronto para receber quando sair." Faltam o sorteio final (11/12/2026), os
horários, as vagas da repescagem e, na Copa, as 16 classificadas. Classificação:
`TOURNAMENT_SPECIFIC` + `DATA_ONLY` (nenhum outro app tocado; runtime do app inalterado — só
comentários de "onde preencher" em `js/data.js`/`js/config.js`).

- **Contrato de dados** `docs/DATA_INTAKE.md` (`copafem2027.official.v1`): sorteio, classificadas e
  vagas pendentes, calendário de grupos (confronto por sede + horário), horários do mata-mata (chave
  FIFA fixa), sedes, 16 classificadas e prazos.
- **Importador** `scripts/import_official.mjs --source official|espn-file|espn-live`: valida
  seleção (DATA.flags ou marcador "Play-off N"), sem repetição, Brasil em A1, posições do próprio
  grupo, cada rodada com as 4 posições, mata-mata só jogo único (R1), datas dentro da Copa, horário
  HH:MM de Brasília, classificadas coerentes com o sorteio; prazos = kickoff − 1h e **só antecipam**
  (R3); mudança de confronto é aviso na prévia e recusada depois de publicado. `--dry-run` padrão
  sem escrita (R11), `--apply` idempotente, grava só as linhas que mudaram e se autoverifica
  (relê o data.js; se não bater, desfaz). ESPN `fifa.wwc` casada por data + cidade-sede.
- **Gate** `scripts/test_import_official.mjs` (28 casos; amostras sintéticas no contrato e no
  formato real da ESPN, mais fontes malformadas), em `verify.mjs` (`copafem-import-official`),
  `npm test` e `gate_registry.json` (só acréscimos).
- `siteVersion` v0.3.0-preview; cache-bust regravado (`cachebust.mjs write --app=copafem2027`).
  Continua prévia local e inerte.

## v0.2.1-preview — sorteio segue a classificação oficial da FIFA (2026-12-03)

Decisão do Eduardo (2026-12-03): "sorteio da cbf segue a classificação oficial da cbf", estendida a
todos os bolões 2027 (plano 2027 §0). O item "PENDENTE: sorteio" saiu de "Itens a confirmar" e
virou regra (`rules.drawDecidesPosition: "officialClassification"`, mesmo valor da Libertadores -
2027; texto em pt-BR/es/en). Achado da auditoria de separação: era o único app 2027 com a regra
ainda pendente. Continua não publicado.

## v0.2.0-preview — bolão COMPLETO: fase de grupos + mata-mata em bracket (2026-12-03)

Decisões do Eduardo (2026-12-03): "mesmas regras de 2026 ... para todas competições" e
"competições completas em 2027" — a Copa Feminina cobre **fase de grupos + mata-mata**; US$ 5 por
entrada, uma entrada e uma taxa para as duas fases; 70/20/10 **só entre entradas pagas**; empate
no prêmio = soma das posições ocupadas; mesmo grupo de WhatsApp e mesmos meios de pagamento.

**Continua prévia local e inerte** (noindex, CSP `connect-src 'self'`, sem banco, sem e-mail, sem
link de nenhum app no ar; `test_unpublished_guard.mjs` verde).

### Como funciona

| Fase | O quê | Abre | Fecha (PROVISÓRIO — horários FIFA DESCONHECIDOS) |
|---|---|---|---|
| 1ª — grupos | placar dos 48 jogos (A-1..H-6); inscrição + taxa; gera o código do comprovante | já | antes da abertura (A-1, Maracanã, 24/06/2027) — `stages.groupCutoffIso` |
| 2ª — mata-mata | bracket M49–M64 com o componente compartilhado | quando as 16 classificadas OFICIAIS forem lançadas (fim dos grupos, 08/07) | antes do M49 (10/07/2027) — `stages.knockoutCutoffIso` |

Na 2ª fase o participante digita o **código do comprovante** e completa a MESMA entrada
(padrão "editar por código" da Copa 2026, janela das oitavas): os palpites de grupos ficam
travados, o bracket é gravado na entrada e o código não muda.

### Regras (decididas) e o que NÃO tem precedente em 2026

- Mata-mata: idêntico à Copa 2026 (10 / 5 / 1, bônus 25/15/10/5, regra `slot`). Marcador
  "PENDENTE DE APROVAÇÃO" removido de config, regras e audit.
- Empate no prêmio: `payoutTieRule: "sumPositions"` (decidido). Prêmio só entre pagos (regra do
  CDB2026, que é como o Eduardo descreveu os 2027).
- **SEM PRECEDENTE — fase de grupos:** a Copa 2026 não teve palpites de grupos. Análogo mais
  próximo: a MESMA fórmula `matchPoints()` da Copa 2026 com "quem avança" lido como "resultado"
  (vitória/empate/derrota): placar exato 10 OU 1 por time com gols exatos, MAIS 5 pelo resultado
  (máximo 15 por jogo, igual ao mata-mata). Em `config.groupScoring` + `rules.groupCombine:
  "copa2026"`; `audit_scoring.py` trava `result == scoring.advance`. A alternativa seria a regra
  "exclusiva" do CDB2026 (10 OU 5 OU 1); está implementada no core (`combine: "exclusive"`) e não é
  usada aqui.
- **SEM PRECEDENTE DIRETO — desempate:** "placares exatos" soma grupos + mata-mata; acertos de pódio
  só do bracket (como 2026).
- **Precedente Copa 2026, sinalizado — entrada nova na janela do mata-mata:** permitida
  (`stages.lateKnockoutEntries: true`), mesma taxa, 0 ponto na fase de grupos. `false` fecha as
  inscrições na abertura.
- **PENDENTE (não inventado):** regra do bolão se a FIFA decidir uma posição de grupo por sorteio.
  Hoje não afeta pontuação — nenhum palpite é sobre classificação de grupo e o bracket usa as
  classificadas oficiais —, mas fica listado em "Itens a confirmar".

### Bracket: classificadas oficiais (escolhido) × semeado pelos palpites de grupos (descartado)

Escolha: **`seedMode: "official"`** — o bracket abre depois dos grupos com as 16 reais.

- Mantém a pontuação do mata-mata IDÊNTICA à de 2026: todo mundo parte das mesmas 16 seleções, e a
  regra `slot` (time real herda a posição) continua justa.
- O modo `groupPicks` (bracket montado antes da Copa a partir dos palpites de grupo) exigiria
  trocar a regra para `team` (só pontua se a seleção certa avançar) — o que muda a pontuação de
  2026 — ou aceitar que alguém que errou as classificadas pontue "por posição". Também
  multiplica o peso dos grupos: um erro no grupo derruba o bracket inteiro duas vezes.
- Custo aceito: janela curta (08/07 → 10/07) para preencher o bracket. Mitigação: código do
  comprovante, simulador e aviso na 1ª fase.
- O seletor manual "1º/2º de cada grupo" da v0.1 saiu do app (num bolão completo seria um terceiro
  palpite sobre a mesma fase). `seedsFromGroupPicks` continua no core para outros apps.

### UI

- Etapas no topo ("1ª fase aberta / 2ª fase abre depois dos grupos"), 48 jogos em cartões por
  grupo (posição do sorteio "A2" até o sorteio de 11/12/2026), progresso x/48, simuladores por fase.
- Cartão "Completar minha entrada (código do comprovante)" na 2ª fase; botão de salvar muda de
  rótulo por fase; fases encerradas travam tudo.
- Ranking: total = grupos + mata-mata + bônus, com a divisão na linha, selo "não pago" e detalhe
  com os 48 palpites (pontos por jogo) + bracket somente leitura. Pódio só entre pagos.
- Comprovante: tabela dos 48 jogos + bracket (ou "abre depois da fase de grupos").
- Admin local: resultados dos 48 jogos de grupos, classificadas, resultados do mata-mata, e
  **"Fase simulada"** (só na prévia) para testar as duas janelas sem esperar as datas.

### Componente compartilhado — API (só acréscimos, retrocompatível)

- NOVO `bolao/shared/bracket/fixture_core.js` (`window.BolaoFixtures`): `parseScore`, `outcome`,
  `validateScorePick`, `pendingFixtures`, `scoreFixture`, `scoreFixtures`, `combine`, `rankTotals`.
  `combine: "copa2026"` (padrão) = `matchPoints()` da Copa 2026; `"exclusive"` = `matchPoints()`
  do CDB2026. `bracket_core.js`, `bracket_view.js` e `bracket.css` **não mudaram**.
- `test_bracket_core.mjs`: +5 testes (fixtures, as duas combinações, soma, `combine`,
  `rankTotals` = `rankEntries`). README §5.
- `bolao/scripts/cachebust.mjs`: `fixture_core.js` acrescentado a `APP_SHARED_FILES.copafem2027`
  (append-only; nenhum app no ar afetado).

### Gates

- `audit_scoring.py`: 12 checks (eram 8) — constantes = Copa 2026 + análogo de grupos,
  `sumPositions`/`official`/`groupCombine`, calendário de grupos (8 turnos, abertura A-1 no
  Maracanã), janelas das fases, tabela de pontos de grupo, pool perfeito 48×15 + 16×15 + 55,
  empate `sumPositions`, fixture compartilhado.
- `scoring_fixtures.json`: 48 resultados de grupo; 7 entradas (inclui empate total, entrada tardia
  e entrada NÃO paga no topo do ranking); prêmios só entre pagos com empate `sumPositions`.
- `test_scoring_parity.mjs`: 14 testes; `test_bracket_browser.mjs`: 26 (desktop + mobile, as duas
  fases, código do comprovante, entrada tardia, fase encerrada); `test_unpublished_guard.mjs`:
  também varre `fixture_core.js` por API de rede.

## v0.1.0-preview — prévia NÃO PUBLICADA com bracket de mata-mata (2026-12-02)

Pedido do Eduardo: "já vai preparando o próximo (Copa Feminina)... Vamos tentar fazer estilo
bracket para entrar os palpites dessa vez nas fases de mata a mata."

**Status: prévia local.** Sem link no seletor de bolões, em `/bolao/`, no site ou no sitemap;
`noindex`; CSP `connect-src 'self'` e nenhum script de CDN (sem Supabase, sem EmailJS); entradas,
resultados e "admin" ficam só no `localStorage` do navegador (`bolao_copafem_2027_preview_state`).
`test_unpublished_guard.mjs` reprova se qualquer um desses pontos mudar.

### ⚠️ PENDENTE DE APROVAÇÃO DO EDUARDO — regras propostas

Idênticas à Copa do Mundo 2026 (`bolao/copa2026/js/config.js`), adaptadas ao bracket:

| Item | Proposta (= Copa 2026) |
|---|---|
| Entrada | US$ 5 por entrada, entradas ilimitadas |
| Prêmio | 70% / 20% / 10% do pote |
| Placar exato | 10 pts |
| Acertar quem avança | 5 pts |
| Gols exatos de um time | 1 pt por time (só quando o placar não é exato) |
| Bônus | campeã +25, vice +15, 3º +10, 4º +5 (pelo pódio do PRÓPRIO bracket) |
| Desempate | pontos → placares exatos → acertos de campeã/vice/3º → posição e prêmio divididos |
| Empate no prêmio | `payoutTieRule: "copa2026"` — o grupo divide o prêmio da posição que ocupa e a seguinte fica sem dono (1,1,3: o 2º prêmio não é pago). **Atenção:** em 2026-12-02 o Eduardo decidiu para o CDB2026 que os empatados dividem a SOMA das posições ocupadas e o CONSISTENCY_MATRIX chama a regra da Copa de defeito; `"sumPositions"` está implementado e testado, falta só a escolha |
| Placar válido | 90 min + prorrogação; pênaltis só decidem quem avança |
| Regra de avanço | `slot`: cada jogo do bracket é comparado com o jogo real de mesmo número (o time real "herda a posição"), como na Copa 2026 |
| Prazo | antes do M49 (10/07/2027, Fortaleza) — horário a confirmar pela FIFA; provisório `2027-07-10T12:00-03:00` |

`audit_scoring.py` trava esses valores contra o config da Copa 2026 (`PROPOSAL_MATCHES_COPA2026`):
se o Eduardo aprovar valores diferentes, a mudança é deliberada e vai no mesmo PR que o config.

### Bracket (decisão de produto — explicada)

- **Semeadura padrão: classificadas OFICIAIS** (`bracket.seedMode: "official"`). Os palpites abrem
  depois da fase de grupos (termina 08/07) e fecham antes do M49 (10/07) — o mesmo modelo da Copa
  2026, que abriu os palpites com os times reais do mata-mata e pontuava só o mata-mata. Mantém a
  pontuação idêntica e justa: todo mundo parte das mesmas 16 seleções.
- **Alternativa pronta, desligada: `seedMode: "groupPicks"`** — o participante escolhe 1º e 2º de
  cada grupo antes da Copa e o bracket sai dessas escolhas (reconcilia ao vivo quando um grupo
  muda). Exige decidir a pontuação: com `advanceRule: "slot"` alguém que errou as classificadas
  ainda pontuaria "por posição"; o recomendado nesse modo é `advanceRule: "team"` (já implementado
  e testado no componente). Janela curta (2 dias) do modo oficial é o principal argumento a favor.
- O participante preenche o bracket visual: toca em quem avança (preenchimento "vencedor primeiro")
  e informa o placar. Vencedores sobem sozinhos; perdedores das semis vão ao 3º lugar.
- **Consistência ao vivo:** mudar um jogo anterior apaga (e destaca, com aviso falado) os palpites
  seguintes que dependiam da seleção eliminada; se só a adversária mudou, o palpite fica marcado
  "confira o placar"; palpites cuja seleção ainda pode chegar ficam "adormecidos" e voltam se o
  caminho for refeito.
- Desktop: árvore com conectores (3º lugar empilhado sob a final). Mobile: abas por fase (ARIA
  tablist, setas), botões "Próxima fase", swipe.

### Componente compartilhado

`bolao/shared/bracket/` (core puro + view + CSS + testes, API em `README.md`), pensado para
CDB2027/Libertadores 2027. Nenhum dos três apps no ar o carrega.

### Dados do torneio (pesquisa 2026-12-02, fontes em `js/data.js`)

32 seleções, 8 grupos de 4, 1º e 2º às oitavas (nenhum 3º avança), 64 jogos, 24/06–25/07/2027,
8 sedes; mata-mata M49–M64 com datas/sedes; sorteio 11/12/2026 13h30 (MAM Rio), Brasil = A1.
22 de 32 classificadas. **Placeholders:** grupos B–H, confrontos por sede fora do Grupo A
(`pairingTbc`), horários. Instruções de preenchimento no topo de `js/data.js`.

### Diferenças em relação à Copa 2026 (golden master)

- `INTENTIONALLY_DIFFERENT`: `js/app.js` é novo e enxuto (sem ESPN/ao vivo, Polymarket, Monte Carlo,
  EmailJS, Supabase, operador) — prévia local; o shell, seções, ranking, pódio, comprovante e CSS
  (`css/styles.css` copiado literalmente + bloco próprio no fim) seguem a Copa.
- Admin sem senha: não existe nada remoto a proteger; o painel avisa que tudo é local. Antes de
  publicar, volta o padrão de admin da plataforma (hash + lockout) ou o caminho de operador.
- Sem seletor "Alternar bolão" (não publicado).
- Comprovante só para download (nenhum envio).

### Infra

- `bolao/scripts/cachebust.mjs`: `APP_SHARED_FILES.copafem2027` (os 3 arquivos do bracket). O app
  NÃO entra em `APPS` — o default e o `sync_version.yml` continuam cobrindo só os três apps no ar;
  tags dos três inalteradas.
- Gates novos registrados em `package.json`, `scripts/verify.mjs` e `gate_registry.json`:
  `bracket-core`, `scoring-copafem`, `copafem-scoring-parity`, `copafem-unpublished-guard`,
  `copafem-bracket-browser`.
- Persistência futura: plano em `docs/DATABASE_PLAN.md` (nada aplicado, nada em `supabase/`).
