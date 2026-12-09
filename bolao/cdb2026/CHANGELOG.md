# Bolão Copa do Brasil 2026 — CHANGELOG

## Botões de suporte do topo sem texto cortado (sem bump de siteVersion) — 2026-12-09

Correção no componente compartilhado (`bolao/shared/css/navigation.css` e `responsive.css`), feita
a pedido do organizador. Vale para os quatro apps que mostram "WhatsApp" + "Reportar problema" no
topo: br2026, cdb2026, br2027 e loterias.

O par era um flex com base fixa de 148px por botão e `min-width: 0`, e cada botão podia ficar menor
que o próprio texto. Em 320px os dois vazavam 1-2px em todos os apps. No desktop do bolão das
loterias, "Reportar problema" encostava na borda.

Agora o par é um grid com colunas `1fr`. Os dois botões continuam com a mesma largura, a do maior
deles (191px no desktop, igual nos quatro apps). Até 380px eles continuam lado a lado,
mas sem os ícones (o texto inteiro cabe). Empilhar deixaria o topo fixo mais alto, cobrindo a tabela do BR2026. Medido em 320, 390, 800, 901, 1024 e 1280px nos quatro apps: nenhum
texto vaza.

## v3.160 — guarda de temporada no sync da ESPN (CDB2026 nunca recebe jogo de outra edição) — 2026-12-03 (mesclado depois da v3.159)

Uma auditoria de separação achou que o sync pedia `bra.copa_do_brazil` SEM temporada e mesclava por
id tudo o que a ESPN devolvesse: a partir de fev/2027 os jogos da Copa do Brasil 2027 entrariam em
`data/espn-normalized.json` deste bolão. Princípio do Eduardo: cada bolão é completamente separado.

- `js/config.js` ganha `espn.season: 2026` (lido SÓ pelo `scripts/sync_espn.py`; o navegador não
  usa). Único arquivo do app servido ao navegador que mudou, daí o bump e o cache-bust (v3.160: a v3.158 foi a correção da final ao vivo, #849, e a v3.159 o aviso "Bolão encerrado", #880).
- `scripts/sync_espn.py` lê essa temporada, pede `season=2026` na URL e a passa ao provider, que
  descarta qualquer evento cuja `season.year` não seja 2026 ou cuja data caia fora de 2026
  (falha fechada: temporada desconhecida = descartado e logado). Ver "GUARDA DE TEMPORADA" em
  `bolao/shared/scripts/espn_provider.py`.
- Sem regressão: um sync a seco hoje deixa `data/espn-normalized.json` byte a byte igual, e a final
  (2026-12-06, `season.year` 2026) continua sincronizando ao vivo. Scoring, regras e dados
  inalterados; `audit_scoring.py` passa nos três apps.
- **Passo pós-final (não feito aqui):** depois do e-mail de vencedores do CDB2026, tirar o cdb2026 do
  cron de `bolao_provider_snapshot.yml` e da rotação de `live_cache_producer.yml` — ver
  `docs/bolao/CDB2026_OPERATIONS_RUNBOOK.md` ("Fim de temporada").
- Propagação: mesma guarda no BR2026 (standings + scoreboard). Copa2026 (arquivado, fora do cron,
  URL de intervalo já recusada pela ESPN desde #465) não declara `espn.season`, então o sync dele
  falha fechado (stale), o mesmo desfecho que já tinha.

## v3.159 — aviso "Bolão encerrado" e link para os bolões anteriores — 2026-12-06

Pedido do Eduardo (2026-12-06): "agora podemos arquivar os de 2026 e assim abrir os de 2027,
você poderia botar no site um link para bolões anteriores". Os três bolões de 2026 estão
encerrados, com e-mail final enviado e prêmios pagos. Mudanças:

- Aviso estático e discreto no topo do `<main>`: "🏁 Bolão encerrado — o resultado final está no
  Ranking", com links para `/bolao/anteriores/` (arquivo com campeão e pódio de cada bolão de 2026)
  e `/bolao/` (que deixou de ser um redirect para o Brasileirão e virou o hub dos bolões 2027).
  Componente `.season-closed-banner` idêntico nos três apps (copa2026 como golden master), só
  tokens compartilhados; textos em `i18n.js` (`seasonClosed*`, pt-BR — o único idioma do app).
- O seletor "Alternar bolão" não mudou.

Scoring, ranking, pódio, regras, dados e e-mails inalterados; `audit_scoring.py` passa nos três
apps. Propagação: aplicado igualmente aos três apps de 2026 no mesmo patch. Os apps de 2027
não foram tocados (prévias não publicadas).

## v3.158 — a final ao vivo aparece e o ranking ao vivo conta o palpite da final (2026-12-03)

Pedido do Eduardo (2026-12-03): "checagem frenética de bugs para tentar se antecipar ... os jogos
ao vivo precisam estar 100%". A caça a bugs antes da final de 06/12 (Grêmio × Palmeiras, 19:00Z,
Mané Garrincha) reproduziu, com o estado público de produção e um gateway simulado, dois defeitos
só do navegador:

- **F1 — final ao vivo invisível.** `fetchLiveTies()` varria só `espnSync.activePhaseId`, que em
  produção é `semifinal` (open-picks não roda na final). Durante o jogo o hero dizia "próxima
  partida ainda não disponível", sem placar, sem "Ranking ao vivo"; Jogos mostrava "Agendado".
  Agora, com a fase ativa na semifinal e a final materializada, a final também é varrida — a mesma
  regra de `_find_new_legs()` nos scripts (v3.155). Fases sem final materializada não mudam.
- **F2 — ranking ao vivo sem a final.** `liveScoreEntry()` lia o palpite só pelo id real
  (`espn-gremio_palmeiras`), mas todos os palpites da final estão no slot `final-1`. Agora lê pelo
  mesmo `pickByTieId()` + `legacyDerivedTieIds()` que `scoreEntry()` já usa no placar oficial: com
  o mesmo placar, total ao vivo = total oficial.

Não muda: pontuação oficial, pódio, prêmio, e-mail de resultado (`--auto` já varria a final),
palpites continuam fechados. `open-picks --phase final` NÃO foi rodado. Regressão:
`test_live_final_during_semifinal.mjs` (gate `cdb-live-final-during-semifinal`), que falha no
código anterior.

Fica para depois da final (cosmético): na disputa de pênaltis a lista de lances mostra as
cobranças como gols (91'+). A ESPN marca cada cobrança com `shootout: true`, mas a whitelist de
`details` do gateway (`normalize.js`) e do provider Python descarta o campo; corrigir exige mexer
na Edge Function, fora do escopo a três dias da final. Placar, pontuação e pódio não usam essa
lista.

## v3.157 — nome com o ano: "Copa do Brasil - 2026" — 2026-12-03

Pedido do Eduardo (2026-12-03): "renomeie as atuais para '- 2026' e as novas '- 2027'" — com os
bolões de 2027 a caminho, cada bolão passa a se identificar pelo ano. Mudou só o NOME exibido: o
seletor "Alternar bolão" (as três opções, em todos os apps), a marca no topo, o `<title>` e o
`heroEyebrow` em pt-BR. Comprovantes (`receiptTitle`) NÃO mudaram — já foram emitidos com o nome
antigo. Scoring, regras e dados inalterados; `audit_scoring.py` passa nos três apps.
Propagação: aplicado igualmente aos três apps no mesmo patch.

## v3.156 — a final (jogo único) gravada como "first" pontua em todo lugar; vigias e timeout da final (2026-12-02)

Defeito confirmado em produção, a 4 dias da final (Grêmio × Palmeiras, 2026-12-06 19:00Z / 16h de
Brasília, Mané Garrincha; ESPN 401913106). Eduardo autorizou: "faz o necessário e já corrige tudo
sem autorização... precisa estar tudo perfeito".

**O defeito.** A final foi criada por `operator_cli materialize-derived-phase` → mutação de servidor
`create-tie`, que SEMPRE cria duas mãos: o banco tem `matches = {first (Grêmio em casa), second
(Palmeiras em casa)}`, ambas com `kickoff: null`. O servidor (`save-leg`/`clear-leg`/
`backfill-kickoff`) só aceita `first`/`second`, e a vista pública devolve a perna 1 como `first`.
Todos os leitores de jogo único (site, `send_winners_email.py`, `send_result_email.py`) liam
`matches.single`. Consequências no domingo: o `--auto` gravaria a final com leg `single` e o
servidor recusaria (HTTP 400, nenhum e-mail); se gravada como `first`, nada a pontuaria (sem pódio no
site, sem pontos da final no ranking, e-mail de vencedores recusando com `STATE_FINAL_NO_SCORE`). E
a aba Jogos não mostrava a final (o card procurava `single`).

**A correção (só código, sem migração).** Regra canônica única nos dois lados — `singleMatchOf()`
(app.js) e `audit_scoring.single_match_of()` (Python): o jogo único é `single` se tiver placar,
senão `first` se tiver placar, senão o que existir; a `second` de um confronto de jogo único é
FANTASMA e é ignorada.
- Site: `canonicalizeSingleMatchTies()` normaliza na leitura (`state()`) e no merge
  (`mergeStates()`) — só em memória, o navegador não grava estado remoto. `scoreEntry()`,
  `finalDecided()`, `explainScore()`, "Ver palpites", comprovante e ordenação por kickoff usam
  `tieLegMatch()` diretamente, para o dinheiro não depender só da normalização. Resultado: a final
  aparece UMA vez em Jogos/admin/calendário/hero/ao vivo, sem "volta"; o pódio e os pontos saem do
  placar gravado em `first`.
- `send_result_email.py`: lê o estado canônico (`sb_fetch_canonical()`), raciocina em `single`
  (ledger `final:<tie>:single`) e traduz para a perna do servidor só na escrita
  (`single → first` em `sb_save_leg`/`sb_clear_leg`/`sb_backfill_schedule`). O mando de `first` no
  servidor é home=teamA (Grêmio)/away=teamB (Palmeiras), a mesma orientação do jogo único; o casamento
  com a ESPN continua por PAR de times e traduz o placar pelo nome. `--update` em fase de jogo único
  aceita `single`/`first` e recusa `second`.
- Pênaltis: o servidor não guarda placar de pênaltis; quem vence entra por `lock-tie`
  (`qualifiedTeamId`), que o `--auto` só grava com status final de pênaltis da ESPN em duas leituras
  (#598). Site, e-mail automático e e-mail de vencedores tiram o campeão de `qualifiedTeamId`.
- `send_winners_email.py` e `winners_independent_scoring.py` (as duas implementações) e
  `audit_integrity.py` leem o jogo único pela mesma regra.
- `should_kick_result_emails.py` e `detect_missed_result_emails.py` leem o estado canônico: a final
  aciona/é vigiada como `single` assim que tiver kickoff, e a entrega registrada como `single` não
  vira GAP de `first`. Sem kickoff nada aciona — o horário oficial precisa ser gravado pelo operador
  (plano `data/corrections/2026-12-06-final-kickoff.json`, `apply-correction`).
- Prazo da fase (`effectivePhaseCutoffMs`): o horário do jogo agora só ANTECIPA um `cutoffAt` manual,
  nunca o adia (salvo `cutoffOffsetMs` explícito, a reabertura autorizada de 2026-08-01). Sem isso,
  gravar o kickoff oficial da final (19:00Z) faria o prazo derivado (kickoff − 1h = 18:00Z de 06/12)
  passar por cima do prazo manual da final (2026-11-01T22:00Z) e o formulário mostraria o palpite da
  final ABERTO. Para todas as fases já passadas o resultado é o mesmo de antes (derivado ≤ manual).
- `cdb2026_result_emails.yml`: `timeout-minutes` 100 → 190. Era MENOR que o laço ao vivo (kickoff +
  130 min); o laço passou a `LIVE_WAIT_MINUTES = 160` porque a final empatada vai direto aos pênaltis.
  Teste garante timeout ≥ laço + 15.

**E-mail de vencedores — medalhas da tabela.** A tabela de classificação dava 🥇🥈🥉 pela posição no
ranking, inclusive a entrada não paga; agora a medalha e o destaque seguem o prêmio (só pagas), igual
aos cartões do pódio.

**Pontuação: regra inalterada.** A forma de produção pontua exatamente como a forma `single`
(provado em `test_email_scoring_parity.mjs` c7–c9 e `test_winners_email.py`). Repetidos os 9
cenários do auditor independente com o placar gravado em `first` (forma de produção): pódios e
rateio (US$60 → 42/12/6) idênticos aos resultados anteriores, no e-mail de vencedores, no pontuador
independente e no pódio do site.

**Perna fantasma.** Não há mutação de servidor que remova uma perna (`remove-tie` apaga o confronto
inteiro e `create-tie` recriaria as duas mãos); por isso ela fica no banco e o código a ignora.

**Testes novos (forma real de produção: first + second, kickoff nulo, palpites em `final-1.single`):**
`test_result_email_auto_flow.py` (servidor falso recusa `single` como produção; Grêmio 2-1,
Palmeiras 0-2, 0-0 Grêmio nos pênaltis, forma antiga, timeout × laço), `test_winners_email.py` (5),
`test_email_scoring_parity.mjs` (c7–c9 + equivalência de formas), `test_final_podium_after_materialization.mjs`
(Jogos/pódio/"Ver palpites" no navegador), `test_should_kick_result_emails.py` (5),
`test_result_email_ledger.py` (3).

## v3.155 — tela de resultado final, e-mail de vencedores verificado, e-mail automático da final sem prêmio (2026-12-02)

Auditoria antes da final (Grêmio × Palmeiras, jogo único, 2026-12-06 16h de Brasília, Mané
Garrincha; empate vai direto aos pênaltis, sem prorrogação). Eduardo autorizou: "faz o necessário e
já corrige tudo que precisar" e "email de vencedor copia o da copa do mundo e já faz essas
alterações para a copa do brasil também".

**Pontuação auditada, nada muda.** As 12 entradas foram repontuadas por uma implementação nova e
independente, com os resultados tirados da ESPN (não do banco), e conferidas contra `scoreEntry()`
de app.js (executado) e `audit_scoring.score_entry_site()`: 0 divergência hoje e 0 em 30 placares
simulados da final (0×0 a 4×4, com pênaltis para os dois lados). Placares de oitavas, quartas e
semifinal conferem com a ESPN por time; as semifinais conferem também com uma segunda fonte. A
semifinal Palmeiras × Vasco está gravada com o mando NOMINAL do bolão (Vasco "em casa" na ida),
invertido em relação ao real; os gols por time estão certos e a pontuação também, por isso nada foi
corrigido (é a convenção documentada em `espn_event_for_leg()`).

**Tela de resultado final (app.js, index.html, styles.css, i18n.js).** Não existia: depois da final
o Ranking ficaria igual a qualquer rodada. Agora `#podiumBanner`, copiado da Copa do Mundo, mostra o
placar da final, o campeão e os três prêmios do bolão — só quando a final está oficialmente decidida
no estado (confronto da final, placar do jogo único, status FINAL e campeão travado). Antes disso
nada é mostrado como final. A classificação é a mesma `rankEntriesBy()` do Ranking. Só entradas
pagas concorrem; empatados dividem igualmente a SOMA dos prêmios das posições que ocupam (a Copa dava
ao grupo empatado só o prêmio da primeira posição e deixava a seguinte sem dono — não copiado). A aba
Regras passou a dizer isso.

**E-mail de vencedores novo (`scripts/send_winners_email.py`, workflow
`cdb2026_winners_email.yml`).** Mesmo bloco de pódio do e-mail da Copa do Mundo, só em português.
Recusa, com código, se: a final não estiver decidida no estado; a ESPN não disser que o jogo acabou
(empate exige status de pênaltis, um vencedor e o placar dos pênaltis) ou discordar do placar/campeão;
a segunda fonte (não ESPN, informada no formulário com URL) discordar; as duas implementações de
pontuação divergirem em qualquer entrada; a auditoria estática falhar; o rateio não fechar com o
pote. Modos: `--dry-run` (sem gravação nem envio), `--preview-to-owner` (só o organizador) e
`--send` (todos; exige `BOLAO_ALLOW_REAL_SEND` e ledger legível sem nenhum registro deste e-mail —
aqui o ledger falha FECHADO). Workflow só `workflow_dispatch`. Testes:
`test_winners_email.py` (45, um por ramo de recusa).

**E-mail automático da final (`send_result_email.py --auto`).** Deixou de anexar pódio e prêmios:
aquele bloco saía de uma leitura da ESPN, com nomes sem escape, a regra de empate errada acima e
entradas não pagas concorrendo. O e-mail da partida continua saindo, com o assunto de campeão da
política (🏆) e um aviso de que o resultado oficial do bolão vem em seguida. Nomes de entrada passaram
a ser escapados no HTML. O `--auto` também varre a final quando ela já foi materializada mas a fase
ativa ainda é a semifinal (antes, esquecer o `open-picks` deixava o resultado da final sem gravação e
sem e-mail). Testes novos em `test_result_email_auto_flow.py`.

Nenhuma pontuação, palpite, pagamento ou dado de produção é alterado por esta versão. Propagação: a
Copa do Mundo está arquivada (o defeito de rateio de empate dela fica registrado, sem correção num
torneio já pago); o BR2026 é de outro time e não foi tocado.

## v3.154 — confronto empatado só trava quando a ESPN confirma os pênaltis (#598)

Causa raiz da semifinal de 2026-11-08: Vasco 2 × 1 Palmeiras na volta, agregado 2 × 2, Palmeiras
5 × 4 nos pênaltis. O `--auto` das 22:26Z gravou a volta, travou o **Vasco** e mandou o e-mail.
Com o agregado empatado, `_maybe_decide_tie()` confiava em `homeWinner`/`awayWinner` da PRIMEIRA
leitura da ESPN sem olhar o status, e a reconfirmação de 20 s só comparava o placar. Num jogo
encerrado cuja disputa de pênaltis ainda não está registrada, esse flag marca quem venceu a
PARTIDA. O teste de controle negativo reproduz, com o código antigo, exatamente o log daquela
execução ("Palmeiras 1–2 Vasco … Vasco avança").

**`send_result_email.py --auto`:** a perna que fecha um confronto com agregado empatado só é
gravada (e o e-mail só sai) quando AS DUAS leituras da ESPN trazem status final de pênaltis
(`FINAL_PEN`/`SHOOTOUT`/`PENALT`, nunca `PEN` solto, que casaria com `STATUS_SUSPENDED`), exatamente
um flag de vencedor ligado, e o MESMO vencedor. Senão a perna espera o próximo ciclo, como já
acontece com placar instável. `_maybe_decide_tie()` usa a mesma regra.

**`app.js` `autoSyncEspnResults()` (admin):** mesma regra via `espnPenaltyWinnerSide()`; o
candidato da ESPN ganha `penaltiesFinal`. Sem confirmação o confronto fica sem travar e o próximo
ciclo tenta de novo.

Agregado decidido no tempo normal não muda. Pontuação, palpites e regras não mudam. A regra de
quem avança é a mesma; muda apenas QUANDO o sistema aceita o sinal da ESPN. Autorizado pelo
Eduardo em 2026-11-08. Testes: `test_penalty_winner_guard.py` (9, `run_auto()` real) e
`test_penalty_winner_guard.mjs` (8), registrados no `verify.mjs`.

Propagação: o BR2026 não tem confronto eliminatório (pontos corridos) e a Copa do Mundo está
arquivada, então nenhum dos dois tem este caminho.

## E-mail de correção com identidade própria no ledger (sem bump de siteVersion) — 2026-11-08

O e-mail de 2026-11-08 (22:27Z) da volta de Vasco × Palmeiras disse que o Vasco avançava; quem
avançou foi o Palmeiras, nos pênaltis. Diferente de 01/11, o e-mail errado saiu para a MESMA perna
que precisa ser corrigida, então o `--send-leg --all` recusaria para sempre ("o ledger ja tem
entrega"), que é a guarda do incidente #221 funcionando como deve.

`--send-leg` ganha `--correction-id <id>` (e o input `correction_id` no
`cdb2026_result_correction.yml`): a correção é registrada no ledger como `<perna>~<id>`, uma
notificação própria. A guarda continua valendo para ela: a MESMA correção não sai duas vezes. Sem o
id, nada muda. O id só aceita minúsculas, dígitos e `-`, porque `:` quebraria a chave do ledger.
Aviso de correção em `data/corrections/2026-11-08-semifinal-volta-email.html`.

Nenhuma pontuação, nenhum placar e nenhum palpite mudam. Nada é enviado por este PR: o envio é um
`workflow_dispatch` manual, primeiro em TESTE.
## Correção de dado (sem bump de siteVersion) — 2026-11-08, semifinal: Palmeiras avança

Eduardo: "resultado do bolao saiu incorreto, Palmeiras avanca, corrija isso." A volta da semifinal
(ESPN 401913107, São Januário) terminou Vasco 2 x 1 Palmeiras, agregado 2 x 2, e o Palmeiras venceu
nos pênaltis por 5 x 4 (ESPN `STATUS_FINAL_PEN` com `awayWinner`=Palmeiras; Gazeta Esportiva e
O Povo confirmam). O `--auto` das 22:26Z gravou o placar certo, mas travou o confronto com
`qualifiedTeamId: "A"` (Vasco) e mandou o e-mail de resultado com Vasco classificado.

O servidor não troca o classificado de um confronto travado (lock-tie recusa lado diferente e
unlock-tie não limpa `qualifiedTeamId`). `apply_correction.py` ganhou a operação `requalify`:
retrata a perna decisiva (clear-leg, que limpa também a classificação), regrava o MESMO placar
(save-leg) e trava o lado certo (lock-tie). O plano `data/corrections/2026-11-08-semifinal-volta.json`
exige o banco exatamente como lido em produção e é idempotente. Os pênaltis (5 x 4) não são
gravados, porque o lock-tie do servidor não aceita esses campos; o site mostra agregado 2 x 2 e
"Avança: Palmeiras".

Placar, ida, palpites, horários e topologia não mudam. O +5 de classificado passa a ir para quem
apostou no Palmeiras, como manda a regra (nenhuma constante ou fórmula de pontuação mudou). Nenhum
e-mail é enviado por esta correção.

## Backend/pipeline fix (sem bump de siteVersion) — 2026-10-18, #465

Mesma correção aplicada em `bolao/br2026/CHANGELOG.md` (#465) — código compartilhado em
`bolao/shared/scripts/espn_provider.py`. A ESPN deixou de aceitar `dates=RANGE` no endpoint de
scoreboard; o snapshot (`espn-normalized.json`) estava congelado desde 2026-09-22. Trocado por
janela de consultas diárias de data única + merge por id com o snapshot anterior. Backfill único
rodado para a lacuna de 22/09 a hoje. `audit_scoring.py` roda limpo. Nenhuma mudança de scoring,
schema ou regra de torneio.

## v3.153 — campeão previsto preserva a identidade do TIME, não só o lado A/B (#440)

Eduardo encontrou um caso real: uma entrada escolheu **Internacional** nas quartas, depois lado A da
semifinal e lado A da final, portanto Internacional campeão. Depois que a semifinal real foi
materializada com **Grêmio** no lado A, "Ver palpites" passou a mostrar Grêmio campeão — sem que o
palpite salvo tivesse mudado.

**Causa raiz: SIDE vs TEAM.** `virtualDerivedTies("semifinal")` devolvia os confrontos REAIS assim
que eles existiam. Isso preservava o id real, mas descartava os times previstos pelo bracket da
própria entrada. O `"A"` histórico da semifinal era então reaplicado ao novo `teamA` real. É a
mesma classe de defeito já corrigida na Copa do Mundo: lado é estrutura do bracket; identidade do
time precisa ser resolvida percorrendo os palpites do participante.

**Correção estrutural:**
- semifinal prevista sempre resolve os TIMES por topologia + picks da própria entrada;
- quando há materialização, conserva-se só o **id real** do confronto para continuidade das chaves;
- `predictedPodium()` nunca mais usa os finalistas reais para calcular campeão/vice previstos;
- materializar até a final real não pode reescrever o pódio previsto;
- todas as linhas materializadas de fase derivada seguem o padrão visual da Copa:
  `Real (Palpite)`, por exemplo **Grêmio (Internacional) × Atlético-MG (Cruzeiro)**;
- `finalSideLabels()` separa as duas fontes: time previsto vem do bracket do participante; time
  factual vem do confronto real, sem contaminar o resumo de campeão/vice;
- o `+5 Classificado` em fase derivada agora compara **identidade do time**, nunca mera coincidência
  de lado A/B; Internacional previsto não ganha +5 se Grêmio real ocupa/v vence o lado A;
- o renderizador de comprovante aplica a mesma regra de identidade: pódio previsto é sempre
  derivado do snapshot dos palpites, mesmo se a final real já existir.

O gate existente `test_final_podium_after_materialization.mjs` era **falso-verde** para esta classe:
ele testava divergência no RESULTADO da semifinal, mas não divergência na IDENTIDADE de quem entrou
na semifinal. O fixture agora reproduz explicitamente: Internacional previsto, Grêmio real; exige
Internacional campeão antes/depois do resultado da semifinal e também depois da materialização da
final. Também rejeita bônus de campeão por mera coincidência de side A. `test_receipt.py` ganhou a
mesma regressão para o comprovante.

Nenhum pick, resultado, topologia, pagamento ou dado de produção é alterado por esta versão. A
mudança é de resolução/leitura e protege também o bônus futuro de campeão/vice, porque
`scoreEntry()` consome `predictedPodium()`.


## v3.152 — legenda "Final prevista" na linha de confronto previsto da final, em "Ver palpites"

Eduardo reportou um "ranking suspeito" com print de produção (2026-09-11). Investigação forense
read-only (sem tocar Supabase, sem rematerializar, sem mudar palpite nenhum) reconciliou CADA
célula do print, linha a linha, contra o v3.151 real e o dado real de produção: **tudo batia
exatamente** — nenhum dado corrompido, nenhuma pontuação errada, nenhum id de confronto trocado.
A confusão veio de uma linha específica: a linha de confronto previsto da final
(`finalSideLabels()`, v3.148+) combina o vencedor previsto de UMA semifinal com o vencedor
previsto da OUTRA — e, sem identificação própria, no mesmo formato Time/Placar/Time das linhas de
semifinal reais logo acima, parece à primeira vista mais uma linha de semifinal (times que na
semifinal real nunca se enfrentam).

**Correção — só apresentação.** Uma legenda nova (`Final prevista`), numa linha própria acima da
linha de confronto, identifica o que ela é. A linha de valor abaixo (Time A/Placar/Time B/Real/
Pts) continua com as MESMAS 5 células, mesmo conteúdo, byte a byte — nenhum dado, pontuação,
resolução de palpite ou mapeamento de confronto foi tocado.

`js/i18n.js`: chave nova `pickFinalPredictedLabel: "Final prevista"`. CDB2026 só tem bloco
`pt-BR` em `i18n.js` (sem `es`/`en-US` — divergência pré-existente da convenção de 3 idiomas,
fora do escopo desta mudança); nada a localizar nas outras duas línguas porque essa superfície
não existe nelas.

Teste de regressão (`test_legacy_derived_pick_continuity.mjs`, fixture que já materializa
semifinal decidida + linha da final com parêntese): 3 asserções novas — legenda presente, legenda
imediatamente acima da linha de confronto (não solta em outro lugar), e as 4 linhas de
placar/Classificado da semifinal preservadas byte a byte (`JSON.stringify` exato, não só
"presente"). 14/14 passou. `test_final_podium_after_materialization.mjs`: 9/9, inalterado.
`audit_golden_master.mjs`: hash do snapshot completo inalterado. `audit_scoring.py` (copa2026,
br2026, cdb2026): PASSOU nos três — nenhuma constante, fórmula ou função de pontuação mudou.

Não propagado para copa2026/br2026: `finalSideLabels()`/linha de confronto previsto da final é
mecanismo específico do CDB2026 (torneio derivado ainda não materializado por time) — a Copa está
concluída (todos os confrontos reais já existem, esse código nunca mais executa lá) e o BR2026 é
tabela de liga, sem bracket/final derivada. `INTENTIONALLY_DIFFERENT`, não aplicável aos outros
dois apps.

## v3.151 — a linha da final nunca aparecia para NINGUÉM: placar da final salvo com forma diferente (#428)

Eduardo, depois do v3.150: "Não esta igual ainda. Estamos esperando algo?"

**Sim — mas não só isso.** Fui conferir contra as 12 entradas REAIS de produção (não fixture) e
achei um bug real e distinto de tudo que já tinha corrigido nesta Issue: **a linha da final nunca
tinha aparecido para NENHUMA das 12 entradas reais**, desde que essa linha passou a existir
(v3.148). Não era só "esperando o resultado da semifinal" (isso também é verdade — nenhuma
semifinal está decidida ainda, games em 1º/8 de novembro) — era um bug de verdade na leitura do
placar.

**Causa raiz.** `entry.picks.matches[tieId]` é SEMPRE aninhado por PERNA
(`matches[tieId][leg] = {goalsHome, goalsAway}`) — nunca `{goalsHome, goalsAway}` direto sob o id
do confronto. Toda outra linha desta tabela já lia assim (`flatLegsChronological()` +
`pickMatches[leg]`). A linha nova da final (v3.148) lia
`entry.picks?.matches?.["final-1"]` direto, esperando `{goalsHome, goalsAway}` ali — mas o
palpite real está em `entry.picks.matches["final-1"].single` (a final é `SINGLE_MATCH`, perna
única `"single"`, ver `legsForFormat()`). Conferido contra o dado real: **11 das 12 entradas têm
o placar da final salvo, todas sob `.single`** — a linha simplesmente nunca encontrava nada e não
tinha o que mostrar. A 12ª entrada genuinamente nunca digitou um placar para a final (comportamento
correto: sem placar, sem linha, igual a qualquer outra linha desta tabela).

**Por que os testes não pegaram:** os dois fixtures desta Issue (`test_legacy_derived_pick_continuity.mjs`,
`test_final_podium_after_materialization.mjs`) usavam a MESMA forma achatada errada
(`{goalsHome,goalsAway}` direto) — o teste e o código erravam do mesmo jeito, então bateam entre
si sem nunca provar nada contra a forma real dos dados. Corrigidos os dois fixtures para
`{ single: {goalsHome, goalsAway} }`, igual à produção.

**Verificado contra as 12 entradas reais de produção depois da correção:** 0/12 → 11/12
mostrando a linha da final (a 12ª não tem placar, corretamente ausente). Cada entrada mostra os
dois times que ELA MESMA previu para a final (ex.: "Atlético-MG" ou "Grêmio" × "Palmeiras" ou
"Vasco", conforme o próprio palpite de semifinal de cada uma) — ainda sem parêntese em nenhuma,
porque nenhuma semifinal real está decidida ainda (esperado e correto).

`audit_scoring.py` (3 apps) e `audit_golden_master.mjs`: PASSARAM — nenhuma constante, fórmula ou
função de pontuação mudou; só a leitura do placar da final em "Ver palpites".

## v3.150 — Time A e Time B em colunas separadas em "Ver palpites", igual à Copa (#428)

Eduardo, depois do v3.149: "ainda nao esta como estava na copa do mundo." Perguntei o que
especificamente divergia (localização já tinha sido confirmada certa no v3.149) — resposta:
"O formato do texto entre parentesis."

**O que realmente estava diferente.** Conferi TODAS as 162 linhas com parêntese das 23 entradas
reais da Copa (não só uma amostra): o texto "Real (Escolhido)" por time batia exatamente. A
diferença real é estrutural — a Copa mostra Time A e Time B em **colunas separadas**
(`bolao/copa2026/js/app.js:2227`, `receiptTeamA`/`receiptTeamB`); o CDB2026 juntava os dois times
numa célula só ("Alfa × Theta (Epsilon)"). Isso deixa ambíguo, numa leitura rápida, qual dos dois
nomes o parêntese está modificando.

**Primeira tentativa de correção ficou visualmente quebrada.** Botar só a linha da final com 5
células contra um cabeçalho de 4 colunas fez a célula extra (Time B) cair embaixo do cabeçalho
"Resultado real" — captura de tela confirmou antes de eu sequer considerar isso pronto (regra
permanente: nenhuma tarefa visual se encerra só com `node --check`).

**Correção real: a tabela inteira ganhou uma coluna.** `renderPickDisplay()` ("Ver palpites")
agora tem 5 colunas -- Time A / Placar / Time B / Resultado real / Pts -- em vez de 4:

- Linhas de placar (quartas/semifinal, cada perna): Time A e Time B em células próprias, como já
  eram os dois nomes (só deixaram de ser concatenados com "×").
- Linha "Classificado": rótulo do confronto com `colspan="2"` (ocupa Time A + Placar), time
  escolhido na coluna Time B, resultado real e pontos nas colunas seguintes -- inalterado no
  conteúdo, só a grade de colunas por baixo.
- Linhas "🏆 Campeão"/"🥈 Vice": rótulo com `colspan="2"`, time previsto na coluna Time B --
  continuam SEM parêntese (ver v3.149: o resumo de pódio da Copa também nunca leva parêntese).
- Linha da final (nova, v3.148/v3.149): agora usa as 5 colunas nativamente -- Time A e Time B
  cada um na própria célula, com o parêntese aplicado por `finalSideLabels()` sem ambiguidade
  nenhuma sobre qual time ele descreve.

Novas chaves de i18n: `receiptColTeamA`/`receiptColTeamB` (só `pt-BR` -- `bolao/cdb2026/js/i18n.js`
hoje só tem esse idioma; achado incidental, fora do escopo desta correção, não mexido aqui).

**Verificação visual, não só funcional:** capturas de tela em desktop e em 320px (mobile) antes de
considerar isto pronto. Em 320px a tabela ultrapassa a largura da tela -- comportamento
PRÉ-EXISTENTE e intencional (`.picks-detail { overflow-x: auto }`, `bolao/cdb2026/css/styles.css`),
o mesmo padrão que a Copa já usa para sua própria tabela de 7 colunas; confirmado que não é
overflow de PÁGINA (`CDB_RESPONSIVE_LAYOUT_PRESERVED @320px` de `test_bracket_browser.mjs`
continua passando).

**Propagação avaliada, não aplicada:** BR2026 não tem um "Ver palpites" equivalente com
duas-equipes-por-confronto (o modelo lá é classificação G4/Z4, sem chaveamento) -- a mudança de
colunas não se aplica, registrado aqui em vez de silenciosamente ignorado.

Testes atualizados (`test_legacy_derived_pick_continuity.mjs`,
`test_final_podium_after_materialization.mjs`): asserts de linha de placar agora leem Time A/Time
B em células separadas (`r[0]`/`r[2]`), e o índice de pontos das linhas de placar mudou de `[3]`
para `[4]` (5 células, não mais 4).

`audit_scoring.py` (3 apps) e `audit_golden_master.mjs`: PASSARAM — nenhuma constante, fórmula ou
função de pontuação mudou; só a estrutura de colunas de "Ver palpites".

## v3.149 — v3.148 botava o parêntese no lugar errado, e vazou um `console.log` de debug (#428)

Eduardo, depois do v3.148 estar no ar: "A IMPLEMENTACAO DO TIME ESCOLHIDO ENTRE PARENTESIS AINDA
NAO ESTA BATENDO IGUAL A COPA DO MUNDO."

**Dois problemas reais, achados investigando esta mensagem:**

**1. Vazamento de debug em produção.** O v3.148 foi commitado e implantado com um
`console.log('DEBUG_PPD', ...)` esquecido dentro de `predictedPodiumDisplay()` — sobrou de uma
sessão de depuração anterior (investigando por que `qualifiedTeamId` não sobrevivia a um
`page.reload()` num teste) e o revert daquela sessão restaurou o backup errado. Regra permanente
do CLAUDE.md ("Deixar `console.log` esquecido em código de produção") violada na prática, não só
em tese — confirmado com `git show HEAD:bolao/cdb2026/js/app.js | grep DEBUG_PPD` batendo antes
desta correção. Removido.

**2. O parêntese estava na linha errada.** O v3.148 colocava `"<real> (<palpite>)"` direto nas
linhas "🏆 Campeão"/"🥈 Vice" de "Ver palpites". Verificação contra o CÓDIGO da Copa do Mundo
tinha sugerido isso, mas o código sozinho enganou: só ficou claro carregando o ESTADO REAL de
produção da Copa (23 entradas reais, torneio já concluído) num navegador de verdade e comparando
as DUAS seções que a Copa mostra.

- **Resumo de pódio da Copa** (`.picks-podium`, `finalPodiumForEntry()` →
  `resolvedTeamsForEntry()`, SEM parêntese): uma entrada real com M104 mostrou **"🥇 Argentina"**
  puro — mesmo tendo errado o caminho até ali (escolheu França na M101, quem passou foi a
  Espanha).
- **Linha de confronto M104 na tabela de partidas** (`resolvedTeamsForEntryDisplay()`,
  `bolao/copa2026/js/app.js:838`, COM parêntese): a MESMA entrada, na MESMA "Ver palpites",
  mostrou **"Spain (France)"** como cabeçalho do confronto.

São duas coisas diferentes na Copa: o resumo de pódio nunca leva parêntese; só a linha do
confronto leva. `finalPodiumForEntry()` usa deliberadamente a versão SEM parêntese
(`resolvedTeamsForEntry`), nunca a versão COM (`resolvedTeamsForEntryDisplay`).

**Correção:**

- `predictedPodiumDisplay()` removida. As linhas "🏆 Campeão"/"🥈 Vice" voltam a usar
  `predictedPodium()` puro (igual a `scoreEntry()`) — sempre o palpite exato, nunca recalculado,
  nunca com parêntese. Preserva o pedido anterior de Eduardo ("mesmo que incorreto, time não
  avançou") exatamente como já estava certo antes do v3.148.
- Nova `finalSideLabels(s, picks)`: para cada lado da final, resolve o time que o participante
  previu (pelo próprio palpite de quem vence a semifinal correspondente) e, quando essa semifinal
  já tem resultado real que diverge, troca para `"<real> (<previsto>)"` — a mesma técnica da Copa,
  agora no lugar certo.
- Nova LINHA de confronto em "Ver palpites" (`renderPickDisplay()`), equivalente à linha M104 da
  Copa: aparece quando a final ainda não foi materializada por time mas o participante já digitou
  um placar para ela (`picks.matches["final-1"]`), mostrando os dois lados via
  `finalSideLabels()` e o placar que a pessoa apostou. Depois que a final materializa de verdade,
  esta linha some sozinha — o loop principal já mostra a linha real (mesmo mecanismo de id legado
  do #428, que já cobre a fase `final` genericamente desde v3.147).

**Testes atualizados** (`test_legacy_derived_pick_continuity.mjs`,
`test_final_podium_after_materialization.mjs`): campeão/vice voltam a esperar o palpite puro; o
parêntese agora é conferido na linha de confronto da final, não no resumo de pódio.

`audit_scoring.py` (3 apps) e `audit_golden_master.mjs`: PASSARAM — nenhuma constante, fórmula ou
função de pontuação mudou; só onde/como "Ver palpites" rotula o confronto da final.

## v3.148 — time eliminado entre parênteses em "Ver palpites", igual à Copa do Mundo (#428)

Eduardo, logo depois do v3.147: "faz igual a copa do mundo, bota entre parentesis o time que foi
selecionado mas nao passou. Veja como está essa lógica lá".

**Onde já existia na Copa:** `resolvedTeamsForEntryDisplay()`
(`bolao/copa2026/js/app.js:838`) — uma vez que o time REAL de um slot do bracket já é conhecido, a
tela troca a exibição para o time real, com o palpite original (se errado) entre parênteses:
`${realA} (${predictedA})`. Só exibição, nunca pontuação — `matchPoints()`/`resolvedMatchResult()`
sempre comparam contra o resultado real diretamente.

**Aplicado ao CDB2026:** nova função `predictedPodiumDisplay(entry, s)` (`app.js`), usada só em
`renderPickDisplay()` ("Ver palpites"). Pega o campeão/vice PREVISTO (`predictedPodium()`, sem
nenhuma mudança) e, para cada um, procura a semifinal que o alimentaria; se essa semifinal já tem
resultado real (`qualifiedTeamId`) e o vencedor de verdade é outro time, troca a exibição para
`"<time real> (<time selecionado>)"`. `scoreEntry()`/`explainScore()` continuam usando
`predictedPodium()` puro — o bônus de campeão/vice segue avaliando o palpite exato que a pessoa
fez, sem parêntese nenhum, exatamente como antes.

**Não conflita com "mesmo que incorreto" (v3.146):** aquela regra diz que o palpite NUNCA é
recalculado a partir do resultado real (continua verdade — `predictedPodium()` não mudou). Esta
mudança é só sobre COMO o palpite original é rotulado na tela, depois que a eliminação já é fato
conhecido — nunca antes disso (sem resultado real, mostra só o palpite puro, sem parêntese).

**Achado ao verificar:** a suíte `test_final_podium_after_materialization.mjs` (v3.146) tinha uma
sub-suite que simulava "resultado real diverge do palpite" com `page.evaluate()` (muta o
localStorage) seguido de `page.reload()`. `page.addInitScript()` fica registrado na página e roda
de novo em TODA navegação — inclusive `reload()` — reescrevendo o localStorage com o estado
ORIGINAL (sem a mutação) ANTES do app carregar. A asserção "palpite errado continua exibido como
Delta" estava passando desde v3.146 pelo motivo ERRADO: a divergência simulada nunca chegava a
existir para o app, não porque o app resistisse a ela corretamente. Corrigido usando uma
segunda página/navegação com o estado já mutado desde o load inicial (sem reload) — agora a
suite realmente exercita a divergência, e a asserção foi atualizada para o novo comportamento
esperado (`"Alfa (Delta)"`, não mais `"Delta"` puro).

**Novo teste dedicado:** `test_legacy_derived_pick_continuity.mjs` ganhou uma asserção cobrindo o
mesmo mecanismo com palpite salvo sob id de slot legado (`sf-2`) — o vice previsto muda de
`"Epsilon"` para `"Theta (Epsilon)"` quando a semifinal correspondente já está decidida e diverge.

`audit_scoring.py` (3 apps) e `audit_golden_master.mjs`: PASSARAM — nenhuma constante, fórmula ou
função de pontuação mudou; só a exibição em "Ver palpites" ganhou o parêntese.

## v3.147 — "Ver palpites" ainda não mostrava a semifinal para NINGUÉM em produção, mesmo depois do v3.146 (#428)

Eduardo, depois do v3.146 estar no ar: "Na tv disse que já tem local e data. Ver palpites ainda não
mostrou até a final." O v3.146 tinha corrigido um bug real, mas a mesma verificação (síntese de
teste, não dado de produção) escondia um segundo bug maior.

**Verificação desta vez foi contra dado de produção de verdade, em navegador real** — servidor
estático local servindo os arquivos reais do app, com o estado público de produção
(`bolao_state_normalized_public`) injetado no `localStorage`, Supabase bloqueado na rota. Resultado:
**0 das 12 entradas reais** mostravam qualquer coisa da semifinal em "Ver palpites" — nem placar,
nem classificação, nem campeão/vice.

**Causa raiz — a mesma classe de bug do v3.146, um nível mais fundo.** O v3.146 (e a seção do
CDB2026_RULES_AND_MODEL.md que o acompanhou) afirmava que "a topologia só foi registrada em
2026-09-05, depois do prazo das quartas, então nenhum participante jamais teve a chance de
palpitar pelo id de slot". **Essa afirmação era falsa** — não verificada contra dado real, só
inferida. As 12 entradas reais mostram `picks.qualified` com as chaves `"sf-1"`/`"sf-2"` (id de
SLOT da topologia): o participante palpitou a semifinal quando ela só existia como topologia —
sem os times reais, salva sob o único id disponível então. Depois que `materialize-derived-phase`
grava os confrontos reais (`espn-<time>_<time>`), três funções passaram a procurar o palpite só
pelo id NOVO e não achavam nada no id antigo:

- `renderPickDisplay()` ("Ver palpites") — a semifinal inteira ficava fora da tabela;
- `scoreEntry()` — **as 12 entradas reais teriam pontuado ZERO nos jogos da semifinal e no bônus
  de classificação quando o resultado saísse**, silenciosamente, sem erro nenhum;
- `explainScore()` (auditoria) — o "esperado" da explicação divergiria do que `scoreEntry()`
  realmente usou.

**Correção:** duas funções novas em `bolao/cdb2026/js/app.js` — `legacyDerivedTieIds(s, phaseId)`
casa cada confronto REAL materializado com o slot de topologia que produz os MESMOS DOIS TIMES
hoje (por conjunto de times, nunca por posição — só existe enquanto os vencedores de quartas que
geraram aquele confronto continuarem os mesmos); `pickByTieId(picksObj, tieId, legacyMap)` lê o
palpite pelo id real primeiro, cai para o id de slot legado quando o real não tiver nada salvo.
Aplicado nos quatro lugares que liam palpite de fase derivada por id: `virtualDerivedTies()`
(ramo "final", usado por `predictedPodium()`), `scoreEntry()`, `explainScore()` e
`renderPickDisplay()` — e também no pré-preenchimento do formulário ao editar uma entrada existente
(`renderPickForm()`), para o admin não ver os campos da semifinal em branco e arriscar sobrescrever
um palpite real com nada. Nenhum dado gravado foi alterado — só a leitura passou a olhar nos dois
lugares certos.

**Verificado contra as 12 entradas reais de produção (leitura, nenhuma escrita):** depois da
correção, 12/12 mostram a linha da semifinal, 12/12 resolvem campeão, 12/12 resolvem vice.

**Novo teste dedicado:** `test_legacy_derived_pick_continuity.mjs` — cobre exatamente o caminho que
`test_final_podium_after_materialization.mjs` (v3.146) não cobria: palpite salvo SÓ sob id de slot
(nunca sob id real), tanto em "Ver palpites" quanto em `scoreEntry()` (placar exato pontuando,
bônus de classificação acertado E errado). 10/10 passando.

`docs/bolao/CDB2026_RULES_AND_MODEL.md`: a seção "o placar migra por vaga" corrigida — a afirmação
anterior ("o motor lê pelo MESMO slotId") estava errada; também corrigida a afirmação de que só o
placar migra e não a classificação — na prática dos dados reais, os dois são preenchidos no mesmo
momento e os dois precisam migrar juntos.

`audit_scoring.py`: PASSOU — nenhuma constante nem fórmula de scoring mudou, só a resolução do
palpite (matches/qualified) de fase derivada voltou a encontrar o dado certo, incluindo quando ele
está sob um id legado.

## v3.146 — campeão/vice previsto parava de resolver depois que a semifinal virava confronto real (#428)

Eduardo: "igual da copa do mundo, também precisa mostrar quem cada um marcou campeão e vice, mesmo
que incorreto (time não avançou)". Ao verificar isso contra um espelho dos dados reais de produção
(não uma fixture inventada), a seção de campeão/vice em "Ver palpites" apareceu **vazia** para uma
entrada de teste com palpite completo — um bug real, não uma feature faltando.

**Causa raiz.** `virtualDerivedTies(s, "final", picks)` monta o bracket da final a partir da
semifinal *virtual* (`virtualDerivedTies(s, "semifinal", ...)`), que sempre recalculava por
topologia — usando ids de **slot** (`sf-1`/`sf-2`). Isso era correto enquanto a semifinal nunca
tinha sido materializada por time. Mas desde que `materialize-derived-phase` (#410) grava os
confrontos **reais** (ids `espn-<time>_<time>`), `renderPickForm()` passa a salvar o palpite de
classificação sob o id **real** — nunca mais sob `sf-1`. Neste torneio a topologia só foi
registrada em 2026-09-05, **depois** do prazo original das quartas — então nenhum participante
jamais teve a chance de palpitar pelo id de slot; o único id possível, desde sempre, é o real.

**Efeito sem a correção:** `predictedPodium()` nunca encontrava o palpite de campeão/vice de
ninguém — silenciosamente, sem erro. Isso não afetava só a exibição: `scoreEntry()` usa a MESMA
função para o bônus real de campeão (30 pts) e vice (20 pts), então o bug teria zerado esse bônus
para todo mundo no dia da final, sem nenhum sinal de que algo estava errado.

**Correção:** `virtualDerivedTies()` agora prefere os confrontos REAIS da semifinal quando já
materializados (mesmos ids que o formulário de palpites usa), caindo no cálculo por topologia
só quando a fase ainda não foi materializada por time — comportamento antigo preservado
integralmente para esse caso (32/32 em `test_bracket_browser.mjs`, que cobre exatamente esse
cenário). A verificação `atualizaFasesDerivadas()` (invalidação ao vivo durante edição) também
tinha o mesmo prefixo fixo `"sf-"` hardcoded — corrigida para checar contra os ids reais também.

**Confirmação de que "mesmo que incorreto" funciona:** novo teste
(`test_final_podium_after_materialization.mjs`) simula um resultado real de semifinal que
DISCORDA do palpite do participante e confirma que "Ver palpites" continua mostrando o campeão
**palpitado**, nunca recalculado a partir do resultado real — exatamente o comportamento pedido.

`audit_scoring.py`: PASSOU — nenhuma constante nem fórmula de scoring mudou, só a resolução do
palpite de campeão/vice voltou a encontrar o dado certo.

## 2026-09-10 — semifinal aberta para palpites; topologia da final registrada (#428, sem bump de siteVersion — scripts/workflow só)

Eduardo, depois de confirmar as datas da semifinal: as quartas já estão 100% decididas (4/4
resultados), então avançar a fase é seguro. Três operações manuais executadas (mesmo padrão
`--dry-run` → conferir → `--apply` de sempre), nenhum código de app tocado:

- **`open-picks --phase semifinal`**: `espnSync.activePhaseId` avançou de `quartas` para
  `semifinal`. Antes disso, mesmo com data/cutoff já materializados (ver entrada anterior desta
  data), a aba "Palpites" inteira mostrava "PALPITES ENCERRADOS" e escondia o formulário — porque
  o banner de prazo lê `activePhaseId`, não o cutoff de cada fase individualmente. Confirmado por
  render real (servidor local + fixture com os dados reais de produção, sem tocar em entrada de
  participante): antes do `open-picks`, `#pickForm` existia no DOM com o conteúdo certo mas
  ficava sem `offsetParent` (invisível); depois, visível.
- **`bolao_provider_snapshot.yml --app cdb2026`**: o snapshot commitado da ESPN
  (`bolao/cdb2026/data/espn-normalized.json`) estava parado em 2026-09-05, antes da semifinal
  existir. Atualizado para incluir os jogos de 01/11 e 08/11.
- **`backfill-venue`**: preenche `venue`/`city` da semifinal a partir do snapshot agora
  atualizado. Não sobrescreve local já gravado, não toca kickoff/placar/status/classificação.

**Topologia da final registrada** (`register_final_topology.py`, novo comando
`register-final-topology` no `cdb2026_operator.yml`): Eduardo — "não haverá mais sorteio e tudo
está definido igual na Copa do Mundo". A partir da semifinal isso é literalmente verdade: com
exatamente duas semifinais, a final só pode ser entre as duas vencedoras — um fato estrutural do
formato eliminatório, não uma decisão de sorteio como foi o caminho quartas→semifinal (que por
isso exigiu duas fontes jornalísticas independentes, `register_semifinal_topology.py`). O novo
script valida isso explicitamente (recusa se `phases.semifinal.ties` não tiver exatamente 2
confrontos) e não inventa vencedor — quem de fato chega na final continua vindo de
`qualifiedTeamId`, via `materialize-derived-phase` (#410), separado e posterior. Com a topologia
registrada, "Ver palpites" já pode mostrar a vaga da final como confronto VIRTUAL previsível
(`virtualDerivedTies()`), igual ao mecanismo que a Copa do Mundo sempre usou — sem esperar a
semifinal ser jogada.

`audit_scoring.py`: PASSOU — nenhuma mudança de scoring, entradas ou pagamento nesta entrada.

## 2026-09-10 — vigia da tabela oficial generalizado para semifinal/final (#428, sem bump de siteVersion — scripts/workflow só)

CBF publicou a tabela da semifinal. `reconcile_official_schedule.py` (que já materializava
data/horário/prazo das quartas sozinho, via `.github/workflows/cdb2026_schedule_watch.yml`) agora
aceita `--phase quartas|semifinal|final`. Generalização MÍNIMA e deliberadamente conservadora:

- **O que muda:** o script materializa data/hora/prazo (`cutoffAt`) de uma fase já com confrontos
  materializados — nunca decide quem avança, nunca toca `qualifiedTeamId`, nunca toca
  scoring/entradas/pagamento. Fase derivada (semifinal/final) usa como portão a própria existência
  de `ties` (que só existe depois de `materialize-derived-phase`, #410, já ter exigido topologia
  autoritativa) em vez de `officialDraw.validatedAt`, que fase derivada nunca tem.
- **O que NÃO muda:** o cron agendado (`40 */2 * * *`) continua rodando SÓ para quartas, sem
  ganhar frequência nem escopo novo. Isso é deliberado, não uma limitação esquecida — a Issue #411
  decidiu, com evidência, NÃO automatizar a materialização de fase derivada (rara: no máximo 2x
  por torneio; custo de erro assimétrico), e essa mesma lógica de frequência/custo se aplica à
  automação da DATA. Semifinal/final rodam por `workflow_dispatch` manual (`phase=semifinal` ou
  `phase=final`), nunca sozinhas num cron.
- **Convite por e-mail:** roda só quando a fase resolvida é quartas. Semifinal/final não são
  inscrição nova — são o mesmo participante preenchendo mais uma vaga na mesma entrada, com o
  mesmo link de convite que já tem.
- **Esclarecimento de regra (sem mudança de código):** documentado em
  `docs/bolao/CDB2026_RULES_AND_MODEL.md` que o placar palpitado para uma vaga de semifinal/final
  migra pela VAGA do chaveamento, não pelo nome do time — se alguém apostou no Internacional e
  quem se classificou foi o Grêmio, o placar digitado continua valendo, agora contado contra o
  Grêmio. Comportamento já existente (`slotId` topológico em `virtualDerivedTies()`/`scoreEntry()`
  em `bolao/cdb2026/js/app.js`), só verificado e explicitado — nenhum código de scoring mudou.

`audit_scoring.py`: PASSOU, 6/6 — scoring completamente intocado.
`test_schedule_reconciler.py`: 15/15 (6 casos novos cobrindo o portão `fase_esta_pronta()`).

## v3.145 — "Onde assistir": dado sai do código, detector de lacunas automatizado (2026-09-07, #425)

Mesma mudança do BR2026 (`bolao/br2026/CHANGELOG.md` v1.136) — o CDB2026 carrega o mesmo módulo
compartilhado (`bolao/shared/js/where_to_watch.js`) e é afetado do mesmo jeito: os dados de
transmissão saem do array embutido e passam a viver em `bolao/shared/data/broadcasts.json`,
buscado com `{cache: "no-cache"}`. Nenhuma mudança de UI, local do jogo, countdown ou scoring
neste app — o detector de cobertura (`check_broadcast_coverage.mjs`) é específico do calendário do
BR2026 (CDB2026 é mata-mata sorteado fase a fase, sem um manifesto de temporada equivalente), mas
a validação do arquivo (`validate_broadcasts.mjs`) protege os dois apps igualmente. Ver Issue #425
e `docs/bolao/BROADCAST_OPERATIONS.md`.

## (sem release de site) — o local do jogo passa a ser corrigido no DADO, não só na leitura (2026-09-06, #393)

`TOURNAMENT_SPECIFIC` (metadado) — **nenhum byte muda no que o navegador baixa**: migração,
`operator_cli.py`, workflow de operador e gate. Sem bump de `siteVersion`.

**O que ficou pendente do #392.** Aquele PR corrigiu o local ausente no card inteiramente na
**leitura**, de propósito: a alternativa reparava dado de produção como efeito colateral de abrir a
tela de admin, e renderizar não pode ser o gatilho escondido que migra dado.

Isso deixou o dado armazenado errado, e a cobertura da leitura acompanha a janela do provedor —
some para jogos antigos. Medido no estado autoritativo em 2026-09-05: **12 pernas FINAL com
`kickoff` gravado e `venue`/`city` nulos** (as 8 das quartas e as 4 idas das oitavas). Qualquer
consumidor futuro de `matches[leg].venue` herda o nulo em silêncio.

**Por que um tipo de mutação novo.** Nenhum existente serve, e isso foi verificado antes de
escrever a migração: `backfill-kickoff` escreve só `kickoff` por desenho declarado; `save-leg`
escreve times/placar/status/resultSource e **não** escreve local. Usar `save-leg` para carregar um
local exigiria reenviar placar e status junto — passar resultado por um caminho cuja finalidade é
outra, exatamente o atalho que a disciplina de "um tipo estreito por fato" existe para impedir.

**`backfill-venue`, e o que ele não alcança.** Preenche `venue`/`city` **ausentes** de uma perna.
Não há caminho, neste ramo, para kickoff, placar, status, `qualifiedTeamId`, `resultSource`,
`lockedBy`, entradas, pagamentos, scoring ou ranking.

**Curadoria vence provedor.** Um local já gravado veio do sorteio, de correção manual ou de
observação anterior; sobrescrevê-lo com o provedor trocaria dado verificado por inferido, em
silêncio. O `case when ... is null` no SQL torna isso **estrutural**: a idempotência não depende de
o chamador lembrar de conferir antes.

**Casamento com mando no lado certo.** A ida e a volta de um mesmo confronto são estádios
diferentes; casar só pelo conjunto de times acharia a partida errada. Mando, times e data (folga de
12 h) precisam bater — provado por três mutações que casam de propósito o lado trocado, o time
errado e a data distante.

**Gate.** `test_backfill_venue.py` — 13 asserções. Mutação: 7/8 mortas individualmente; a guarda de
"sem data não recebe local" é **tripla** e o trio morre junto. Duas lições viraram teste: o fixture
precisou de um evento que **casasse** a semifinal para que a guarda de data fosse de fato exercida
(antes o teste passava pelo motivo errado), e o teste 9b simula um servidor que encosta em `status`
— sem ele, a verificação pós-escrita não era exercida por nenhum caso.

## v3.144 — a mesma correção, agora no estado em que o hero realmente estava (2026-09-05, #419)

`PLATFORM_SHARED` (texto do hero) — mesma classe da v3.143, que **não bastou**.

**O que a verificação de produção mostrou.** Depois de a v3.143 ir ao ar, o hero continuava assim:

```
Grêmio × Atlético-MG
Vasco × Palmeiras
Aguardando datas e horários
Dados ao vivo temporariamente indisponíveis     <- ainda aqui
```

Medido no navegador: `data-hero-presentation="SOURCE_UNAVAILABLE"`.

**A falha era minha, e é de raciocínio, não de código.** Eu deduzi que o hero sem partida datada
estaria em `SCHEDULE_UNKNOWN` e corrigi só esse estado. Pior: escrevi um teste que **afirmava a
expectativa errada** — exigia que `SOURCE_UNAVAILABLE` continuasse avisando mesmo com confronto
derivado na tela. O gate ficou verde protegendo o defeito.

Os dois estados sempre partilharam a mesma premissa, escrita no próprio arquivo: *"ali não há
conteúdo nenhum, e a queda da fonte é justamente a explicação de por que não há"*. O #395 tornou a
premissa falsa para **os dois**. Corrigir um só foi corrigir metade de uma condição.

**Correção.** `SOURCE_UNAVAILABLE` e `SCHEDULE_UNKNOWN` passam a compartilhar a mesma regra
condicional: vazios, avisam; com conteúdo autoritativo derivado, não avisam. Sem conteúdo, nada muda
— inclusive para o BR2026, que nunca passa o campo.

**Lição registrada.** Um teste escrito a partir de uma dedução sobre o estado do sistema protege a
dedução, não o produto. Aqui só a medição em produção desfez o engano; por isso as asserções novas
cobrem os dois estados em par, e a mutação inclui exatamente o bug que a v3.143 deixou passar.

**Provas.** 47 asserções no contrato (3 novas), mutação 3/3 mortas — incluindo a que restaura o
comportamento da v3.143.

## v3.143 — o aviso parou de desmentir a própria tela (2026-09-05, #419)

`PLATFORM_SHARED` (texto do hero) — não toca scoring, bracket, sorteio, prazo, ranking nem
persistência.

**O que se via em produção, na v3.142:**

```
PRÓXIMA PARTIDA
Grêmio × Atlético-MG
Vasco × Palmeiras
Semifinal
Aguardando datas e horários
Dados ao vivo temporariamente indisponíveis     <- este
```

As quatro primeiras linhas são autoritativas: saem de `topology` + `qualifiedTeamId` persistido, e
continuam corretas com o provedor inteiramente fora do ar. A última dizia ao participante que os
dados podem estar indisponíveis — lançando dúvida sobre a única coisa da tela que não tinha nenhuma.

**Causa.** O contrato do #246 decide o aviso por `freshnessAffectsDisplayed(heroState)`, e incluía
`SCHEDULE_UNKNOWN` na lista. O comentário do próprio arquivo dizia por quê:

> `SCHEDULE_UNKNOWN` … ali não há conteúdo nenhum, e a queda da fonte é justamente a explicação de
> por que não há.

A premissa era verdadeira quando foi escrita. **O #395 a tornou falsa** um release antes: aquele
estado passou a poder exibir o confronto derivado. O ramo final então emitia `liveDataUnavailable`
com a justificativa "sem conteudo por indisponibilidade da fonte" — enquanto havia conteúdo, e ele
não vinha da fonte.

O contrato já tinha o ramo certo, logo acima, com o raciocínio exato ("dizer 'dados ao vivo
indisponíveis' aqui seria verdadeiro sobre o sistema e enganoso sobre a tela"). O caso novo só não
chegava lá.

**A correção.** `SCHEDULE_UNKNOWN` passa a depender do frescor **condicionalmente**: vazio, o aviso
explica o vazio e permanece; com confronto derivado na tela, o conteúdo é autoritativo e o aviso
some. O estado degradado continua em `data-hero-degraded` para quem diagnostica — o participante
deixa de receber um alarme sem consequência.

O campo novo (`hasAuthoritativeContent`) tem default `false`: quem não informa nada — o BR2026, que
é pontos corridos e nunca tem fase derivada — mantém comportamento **byte-idêntico**.

**Um teste meu que estava medindo a coisa errada.** O gate do #395 assegurava a ordem do fallback
pela posição TEXTUAL da chamada no arquivo. Ao subir o cálculo para alimentar o contrato, o proxy
quebrou sem que o comportamento mudasse. Passou a asserir a **ordem dos `return`** — quem decide o
que o participante vê é o retorno que dispara primeiro, não onde a linha está escrita.

**Provas.** 5 asserções novas em `test_hero_copy_contract.mjs` (44 no total) e 2 em
`test_next_known_undated.mjs` (15). Mutação: 5/5 mortas, incluindo a que reintroduz exatamente o
defeito e a que faria conteúdo derivado silenciar um jogo ao vivo atrasado.

## v3.142 — data desconhecida não apaga confronto conhecido (2026-09-05, #395)

`TOURNAMENT_SPECIFIC` (apresentação) — não toca scoring, bracket, sorteio, prazo, ranking nem
persistência. Nenhuma gravação de estado é adicionada.

**A contradição.** As quartas acabaram e a CBF ainda não publicou a tabela da semifinal. A aba
**Jogos** mostrava `Vasco × Palmeiras`; o hero, na mesma página, dizia **"Próxima partida ainda não
disponível"**. Duas telas do mesmo produto discordando sobre um fato que o site sabe.

**Causa.** `findNextUpcomingMatch()` exige `m.kickoff` futuro:

```js
if (!m || !m.kickoff || m.status === "FINAL") return;
```

A semifinal falha por não ter data. Logo `null`, e o hero cai no rótulo de desconhecido — que é
falso. O confronto é conhecido; o que falta é a data. Jogos e palpites já resolviam isso porque
passam por `derivedPhaseView()`, que lê topologia, não calendário.

**A correção — um fallback EXPLÍCITO, nunca uma mistura.** "Próximo jogo" tem duas semânticas
possíveis: (A) a próxima partida *datada*, (B) o próximo confronto *conhecido*. Elas não podem se
confundir silenciosamente, senão um confronto sem data começaria a competir por posição com um
datado. Então (A) continua mandando, inteira e inalterada; só quando ela não devolve nada é que (B)
entra:

- `findNextKnownUndatedPhase(s)` — deriva de `topology` + `qualifiedTeamId` pelas MESMAS funções que
  a aba Jogos usa. Cede a vez se qualquer perna da fase já tiver data, e ignora fase já decidida.
- `undatedMatchupBlockHtml(info)` — desenha times e a frase canônica que já existia,
  `schedulePendingTitle` ("Aguardando datas e horários").

**O que ele se recusa a desenhar, e é aí que está o trabalho:**

| campo | por quê |
|---|---|
| contador | contagem para data desconhecida é contagem inventada |
| data/hora | a CBF não publicou |
| local | `resolveLocation()` casa por data — sem data casaria a partida errada |
| "Onde assistir" | idem, `whereToWatchHtml()` depende de data/evento |
| escudo em lado não resolvido | um escudo afirma um clube; "Vencedor de Grêmio × Internacional" não tem clube |

**Nenhuma persistência nova.** Não se materializa tie de semifinal para agradar o renderizador —
isso seria gravar estado de torneio a partir de uma decisão de apresentação. (A materialização real
existe, é decisão separada de operador, e veio pelo #410 por outro motivo: sem tie materializado o
`_find_new_legs()` não descobre o resultado da semifinal.)

**Gate.** `test_next_known_undated.mjs` — 13 asserções, herméticas, extraindo e executando as
funções reais do `app.js`. Mutação: 7/7 mortas; a guarda de escudo é provada em par com o ramo
não-resolvido de `resolveParticipant()`.

## (sem release de site) — materializar a fase derivada é um comando, não um efeito colateral (2026-09-05, #410)

`TOURNAMENT_SPECIFIC` (ferramenta de operador) — **nenhum byte muda no que o navegador baixa**: só
`bolao/cdb2026/scripts/operator_cli.py`, o gate novo e o registro dos gates. Por isso não há bump de
`siteVersion`: não há cache a estourar, e bumpar por mudança que não sai no cliente ensinaria a
tratar a versão como número de commit. Não toca scoring, ranking, entradas, pagamentos nem prazo.

**O buraco.** O #409 (detector do #406) acusou, corretamente: `quartas` inteiramente decidida,
`semifinal` com topologia oficial da CBF e **zero confrontos materializados**. A instrução era usar
"o caminho administrativo explícito de avanço de fase que já existe". Fui procurar e ele **não
existe**: `apply-draw` materializa a partir de um sorteio oficial (a semifinal não tem sorteio — o
chaveamento já estava definido desde as oitavas) e `open-picks` só move `espnSync.activePhaseId` —
apontar para uma fase vazia abriria os palpites numa tela sem jogo. Entre "sortear" e "abrir" faltava
o passo do meio: **derivar**.

**O comando.** `materialize-derived-phase --phase semifinal`. Ele não decide nada; ele *lê* duas
coisas que o estado já afirma e junta:

- a **topologia autoritativa** da fase alvo (`slots` com `winnerOf`, proveniência `CBF` + `validatedAt`);
- o **`qualifiedTeamId` persistido** de cada confronto da fase anterior.

Vencedor sai de `qualifiedTeamId`, nunca de placar — quem decidiu o classificado foi o app, no
momento em que o resultado entrou; reinferir aqui seria uma segunda autoridade sobre a mesma
pergunta, e duas autoridades divergem.

**O que ele se recusa a fazer.** Quase todo o arquivo é recusa, e é de propósito — um comando que
grava chaveamento erra caro:

| situação | resposta |
|---|---|
| fase anterior com confronto sem vencedor, ou perna sem placar | recusa |
| fase alvo sem topologia, ou sem proveniência CBF validada | recusa (exigir seria mandar inventar chaveamento) |
| topologia apontando predecessor que não existe na fase anterior | recusa |
| vaga de topologia incompleta | recusa a fase **inteira** — não materializa só a metade boa |
| fase alvo já tem confronto | no-op, sai 0 (idempotente) |
| fase não derivada (`quartas`) | recusa — não é criador genérico de confronto |
| servidor aplicou a escrita mas não registrou trilha | **aborta** |
| invocado sem `--dry-run` nem `--apply` | recusa no parser, antes de ler o estado |

**Não há default que escreve.** A guarda de exclusão mútua do `main()` listava só `apply-draw` e
`open-picks`; com o comando novo fora dela, rodar sem bandeira nenhuma cairia em `dry_run=False` e
gravaria em silêncio. O defeito não estava na função — estava no despacho, e um teste que chamasse
`cmd_materialize_derived_phase` direto passaria sem ver nada. O gate exercita `main()` por
subprocesso.

**`kickoff`, `venue` e `city` saem nulos, e isso é a feature.** A CBF ainda não publicou a tabela da
semifinal. Confronto conhecido sem data é o estado normal e saudável do produto — é exatamente o que
a #395 quer exibir. Fabricar um calendário para deixar o registro "completo" seria pior que não
materializar: apareceria como data real na tela do participante. O comando reconfere isso *depois*
de gravar, relendo o estado, e aborta se qualquer perna voltar com kickoff ou venue.

**Materializar não avança fase.** `espnSync.activePhaseId` fica intacto, e o comando verifica que
ficou. Abrir os palpites continua sendo `open-picks` — decisão separada, com autorização separada.

**A trilha é verificada, não presumida.** Desde que `grava_estado()` saiu, o documento lido nunca
volta ao servidor: um `auditLog.append` local morre na memória do processo e produz a *ilusão* de
auditoria. A trilha real é a que `cdb_apply_operator_mutation` grava a partir de
`p_actor`/`p_client_ref` — e o comando relê o estado e exige uma entrada por confronto, com o
`clientRef` que enviou. (`cmd_apply_draw` ainda faz o append morto; é defeito pré-existente,
reportado à parte, não corrigido em silêncio dentro deste diff.)

**Gate.** `test_materialize_derived_phase.py` — 17 asserções: 1 caminho feliz, 12 recusas, e os
efeitos colaterais checados por fingerprint (`entries`, `paid`, fase anterior, `final`,
`activePhaseId`). Mutação: 12 mutações mortas individualmente; `erros` e a contagem de vagas são par
redundante e morrem quando removidas juntas. O teste é hermético — sem rede, sem Supabase; `le_estado`
e `_rpc` são injetados.

**Propagação — não propagado, com motivo.** `copa2026` está concluída e arquivada (não há fase para
materializar, e ela só aceita patch pequeno e reversível). `br2026` é pontos corridos: não tem fase
derivada, não tem topologia de chaveamento, e o conceito não existe lá. A regra de derivação é
`TOURNAMENT_SPECIFIC` por natureza — generalizá-la entre apps seria exatamente o que a governança
proíbe (copiar lógica de torneio junto com a ferramenta).

## v3.141 — o local do jogo volta ao card de próxima partida (2026-09-03)

`TOURNAMENT_SPECIFIC` (dado + apresentação) — não toca scoring, bracket, sorteio, prazo nem ranking.

**O que se via.** Na volta das quartas — Grêmio × Internacional, 20h BRT — o card da próxima partida
trazia times, data e contador, mas nenhuma linha de local. E não trazia "Onde assistir" nenhum.

**Causa raiz do local — não era o renderizador, era o dado.** O card já imprimia o local quando
havia um. Estado de produção, lido na superfície normalizada:

    [quartas] espn-gremio_internacional  second
      kickoff 2026-09-03T23:00:00+00:00   venue null   city null   status SCHEDULED

As 8 pernas de `quartas` estavam com `venue`/`city` null; as de `oitavas`, não. A diferença é como o
confronto nasceu: oitavas veio da criação automática por ESPN, que grava local junto; quartas veio da
ingestão do sorteio oficial da CBF (`quartas-draw-2026.json`, que por desenho não tem estádio — a CBF
sorteia confronto, não local) e recebeu o kickoff depois.

E aí o **latch**: o backfill de agenda em `autoSyncEspn()` era guardado por `if (m.kickoff) return`.
Quem gravasse a data primeiro fixava o local no que soubesse naquele instante — para sempre. O
snapshot da ESPN carregava `"Arena do Grêmio"` / `"Porto Alegre"` desde 2026-08-22 (verificado na
história do arquivo commitado) e não tinha por onde entrar.

**Correção — inteiramente na LEITURA, sem gravar nada.**

Rascunhei primeiro a correção "óbvia": desfazer o latch no backfill. Funcionava, mas
`autoSyncEspn()` só roda dentro de `renderAdmin()` — abrir a tela de admin passaria a **reparar dado
de produção como efeito colateral**. Gatilho implícito, e quem renderiza não pode ser quem migra.
Descartada: os dois escritores de estado (`autoSyncEspn`, `autoSyncEspnResults`) continuam, em
código, **idênticos aos de `main`**. Este branch não acrescenta nenhum caminho de gravação.

O local passou a ser resolvido na leitura, em um ponto só:

- `providerScheduleFor(home, away, kickoff)` — acha a partida na observação que o app **já tem em
  memória** (`_liveStore`, alimentado pelo gateway ou pelo snapshot commitado). Sem rede própria,
  sem gravar. Casa pelos dois times **com o mando no lado certo**, então ida e volta de um Gre-Nal
  não se confundem, e por data com folga de 12 h.
- `resolveLocation(m, home, away)` — o local de uma perna. **O armazenado sempre vence**; o provedor
  só preenche o que está vazio.
- As **três** superfícies que mostram local consomem esse resolvedor: card primário, lista de
  "outros jogos de hoje" e o chip da aba **Jogos**. Sem isso, "Próxima partida" mostraria o estádio e
  a MESMA partida em "Jogos" apareceria sem — duas telas discordando sobre o mesmo fato.

Efeito medido na aba Jogos: **12 → 24** chips de local, sem nenhuma escrita.

Como o dado persistido continua null, isto é enriquecimento de **apresentação**, não migração. Se um
dia a persistência do local for mesmo necessária, terá de ser uma operação explícita e idempotente —
nunca um efeito de renderizar.

**"Onde assistir" (causa raiz separada).** A tabela curada tinha três jogos — Flamengo × Mirassol,
Santos × Palmeiras, Vitória × Vasco — todos de 02/09 e 03/09 00:30Z. O jogo do dia não casava com
nenhum, então a linha corretamente não aparecia. Grêmio × Internacional entrou como registro próprio
(Amazon Prime Video, exclusiva em streaming, três fontes independentes) e virou caso de aceitação
carregado no gate. Como bônus do item 2, o CDB2026 passou a casar por **id de evento** — a chave
forte que só o BR2026 tinha; minuto + os dois times continua como fallback.

**Local (📍) agora é uma implementação só.** O card primário e a lista de "outros jogos de hoje"
montavam a linha cada um por sua conta e divergiram: só a lista tinha o 📍. O 📍 é o padrão canônico
da Copa do Mundo 2026 (`hero-next-venue`) — os dois passaram por `venueLineHtml()`. Semântica:
venue+city ⇒ os dois; só venue ⇒ venue; só city ⇒ nenhuma linha; cidade repetida dentro do nome do
estádio não é impressa duas vezes. Mesma correção propagada ao BR2026 (v1.135).

**Verificado em navegador de participante limpo** (contexto novo, `sessionStorage` sem chave de
admin, nenhuma ação de admin), desktop 1440 e mobile 390/320, contra a base `a8a67da9` no mesmo
instante:

| | base `a8a67da9` | depois |
|---|---|---|
| card primário — local | — | `📍 Arena do Grêmio, Porto Alegre` |
| card primário — TV | — | `📺 Onde assistir: Amazon Prime Video` |
| aba Jogos — chips de local | 12 | 24 |
| aba Jogos — Gre-Nal (ida / volta) | null / null | `📍 Estadio Beira-Rio, Porto Alegre` / `📍 Arena do Grêmio, Porto Alegre` |

Sem overflow horizontal, sem duplicação, e o conjunto de `console.error` é **idêntico** ao da base
(CSP `frame-ancestors` em `<meta>` e o 503 do gateway, ambos pré-existentes).

**Gate novo:** `bolao/cdb2026/scripts/test_next_match_venue.mjs` (25 asserções) — trava que nenhum
escritor de estado consulta o enriquecimento de leitura, que o caminho de leitura não grava em lugar
nenhum, que o armazenado vence o provedor, que as três superfícies usam o mesmo resolvedor, e o 📍
único nos dois apps.

## v3.140 — placar quase em tempo real (2026-08-30, #381)

`PLATFORM_SHARED` — propagação do BR2026 v1.133. O produtor é compartilhado: o ciclo de observação
de 15 s dentro da execução vale para as duas competições, e o CDB2026 passa a ler na mesma cadência
(`LIVE_TIE_POLL_INTERVAL_MS` 60 s → 15 s) e a usar o mesmo teto de interpolação (90 s).

Fora da janela de jogo nada muda: o produtor encerra sem ciclar e o CDB2026 continua reportando
`SKIPPED_OUT_OF_WINDOW` enquanto não houver partida.

**Escopo preservado.** Scoring, bracket, sorteio, prazo e ranking intactos.

## v3.139 — o teto de interpolação segue a cadência do produtor (2026-08-30, #379)

`PLATFORM_SHARED` — propagação do BR2026 v1.132. `CDB_MAX_INTERPOLATION_MS` era
`3 * LIVE_TIE_POLL_INTERVAL_MS` = 180 s, a **mesma cópia do mesmo defeito**: teto medido contra o
poll do cliente, e não contra a cadência do produtor (cron de 5 em 5 min, #369). Em toda janela
normal de jogo o relógio congelaria e a tela diria "Atualização atrasada" com o pipeline saudável.

Agora usa `window.BOLAO_LIVE_CLOCK.MAX_INTERPOLATION_MS` (cadência 5 min + folga 1 min). O gate
`observation-cadence` verifica os DOIS apps e reprova se qualquer um voltar a derivar o teto
localmente a partir do poll.

**Não propagado:** a correção da lista "jogos de hoje" é do BR2026. O CDB2026 é mata-mata e não tem
`_ehPrimaria` nem lista equivalente — registrado em `docs/bolao/CONSISTENCY_MATRIX.md`.

**Escopo preservado.** Scoring, bracket, sorteio, prazo e ranking intactos.

## Título do incidente nomeia a perna (2026-08-29, #373)

`INFRA` — sem mudança em `bolao/cdb2026/`, sem bump de `siteVersion`. Só apresentação.

A Issue #377 (aberta pela primeira execução agendada pós-#376, com a lacuna conhecida
`quartas:espn-atletico-mg_cruzeiro:first`) renderizava como
`[Sentinel] cdb2026 result email gap: cdb2026 result email` — a mesma frase genérica para
qualquer perna. `humanReadableTitle()` usa `affected_components[0]`, e ali estava o rótulo de
categoria em vez do identificador.

Agora `affected_components[0]` é o `entityId`, que é **lossless**: o `findingId` é exatamente
`cdb2026:result-email-gap:` + `entityId`, prefixo constante cujo significado o próprio
`finding_type` do título já carrega. Título:
`[Sentinel] cdb2026 result email gap: quartas:espn-atletico-mg_cruzeiro:first`.

**Identidade intocada.** O fingerprint vem do `findingId` (`fingerprint.mjs`) e o `evidence_hash`
das `EVIDENCE_KEYS` — nenhum dos dois lê `affected_components`. Nada de detector, transição ou
dedupe mudou.

**#377 converge sozinha, sem ser recriada.** Título é exibição, não identidade, então melhorar a
renderização não pode exigir um incidente novo: o `upsertFinding` passou a reescrever o título de
uma Issue existente quando ele difere do desejado — **guardado** para só tocar em título ainda no
formato `[Sentinel] ` do próprio Sentinel, de modo que uma Issue renomeada por uma pessoa mantém a
palavra dela. #377 se corrige na próxima execução natural, mesmo fingerprint, mesmo
`evidence_hash`, `occurrence_count` seguindo em frente.

**Provas.** 16 asserts novos na seção 8 de `scripts/sentinel/test_result_email_gap_detector.mjs`
(70 no total): dois `findingId` diferentes produzem títulos distintos e informativos; o título é
lossless; o fingerprint de cada um continua o mesmo e continua distinto; um incidente legado
converge no lugar sem criar outro; e um título renomeado por humano não é sobrescrito.

## Falha de enriquecimento do Project não é falha de detector (2026-08-28, #373)

`INFRA` — sem mudança em `bolao/cdb2026/`, sem bump de `siteVersion`. Corrige um defeito
introduzido pelo PR #374, encontrado por análise antes da primeira execução agendada pós-merge.

**O defeito.** Um erro de Projects v2 escapava do `upsertFinding` e chegava ao chamador. O
`GITHUB_TOKEN` embutido **não pode** receber o escopo `project` (a própria `sentinel.yml` documenta
isso, e `SENTINEL_PROJECT_TOKEN` não existe neste repositório), então a primeira execução do vigia
que encontrasse a lacuna iria: classificar corretamente, gravar o incidente corretamente, e mesmo
assim **reprovar a run** — e continuar reprovando para sempre. O alarme crônico de volta, por um
motivo que nada tem a ver com o achado.

Isso contradizia o contrato já escrito: falha de campo do Project é caminho de reparo do
`reconcile.mjs`, **"not a crash"**.

**A correção (mínima).** A fronteira é o `updateIssueBody` do passo 6 do `upsertFinding`: acima
dele está o **estado do incidente** (a Issue e seu bloco embutido — fingerprint,
`occurrence_count`, `provenance`, `intended_canonical`); abaixo está **enriquecimento** de campos
do Project, que vive em outro sistema e exige outra credencial. Só o que está abaixo passou a ser
isolado. Mesma fronteira no `recordCleanCycleOrResolve`: definir o `Status` é enriquecimento,
**fechar a Issue é core** — um Project inalcançável não pode deixar um incidente recuperado aberto
para sempre.

Falha de enriquecimento agora é **registrada** (`project_enrichment_failed`), o
`canonical_last_written` **não** avança (o drift fica visível), o `intended_canonical` sobrevive
para o `reconcile.mjs` completar, e o veredito da transição não muda.

**O que NÃO foi isolado**, de propósito: nenhuma escrita core. Falha ao criar a Issue, relê-la ou
gravar o bloco de estado continua propagando e continua reprovando — é o próprio state store caindo.
`GAP_DETECTED` e `UNKNOWN` continuam reprovando.

**Gate corrigido, não silenciado.** O caso 5 do `test_acceptance.mjs` exigia `threw` — exigia que a
falha propagasse. Era a asserção que fixava o defeito, num caso cujo próprio nome é "is repaired by
reconcile()". A exigência agora é **mais forte**: não propaga **e** tem de estar registrada, e tudo
que o caso já verificava continua valendo.

**Provas.** `scripts/sentinel/test_project_enrichment_isolation.mjs` (35 asserts, registrado no
`verify.mjs` como `sentinel-project-enrichment-isolation` e na cadeia do `npm test`). Controle de
mutação **real**: restaurar o `writer.mjs` pré-correção reprova a suíte (exit 1); com a correção,
exit 0.

## Vigia do e-mail de resultado: incidente com transição, não alarme crônico (2026-08-28, #373)

`INFRA` — nenhuma mudança em `bolao/cdb2026/` (nem UI, nem scoring, nem regra de torneio), por isso
**sem bump de `siteVersion`**. A alteração é do sinal de monitoramento e vive em
`.github/workflows/cdb2026_result_email_watch.yml` + `scripts/sentinel/`.

**O defeito não era o detector.** A run 33207263422 devolveu exatamente o que devia:
`overall=GAP`, `HEALTHY=3`, `GAP=1`, `UNKNOWN=0`, `PRE_LEDGER=16`, com o achado conhecido
`quartas:espn-atletico-mg_cruzeiro:first`. O `detect_missed_result_emails.py` continua intocado e
somente-leitura.

**O que estava errado era o sinal.** O workflow traduzia qualquer GAP em `exit 1`. Uma lacuna
persistente e já conhecida reprovava então **toda** execução agendada — duas vezes por dia, com
e-mail de falha do GitHub a cada vez, sem nada ter mudado. Alarme crônico é alarme silenciado: é a
mesma classe de defeito que este vigia existe para evitar, produzida pelo próprio vigia.

**A correção.** A lacuna virou um incidente com identidade estável (fingerprint do `findingId`),
guardado no state store que o monitor Sentinel já usa — a Issue e seu bloco de estado embutido.
Nenhum segundo state store foi criado.

| transição | o que acontece |
|---|---|
| `GAP_DETECTED` | lacuna nova **ou** a mesma lacuna com evidência alterada → abre/atualiza UMA Issue e **reprova** a run |
| `GAP_STILL_OPEN` | mesma lacuna, evidência idêntica → incidente **continua** sendo atualizado (`occurrence_count`, `last_seen_at`); run **verde e silenciosa** |
| `RECOVERED` | só por confirmação **positiva** (o detector leu o ledger e afirmou o pool limpo) → fecha a Issue; ausência do relatório **nunca** fecha incidente |
| `UNKNOWN` | **sempre** reprova, nunca é deduplicado, nunca abre incidente de lacuna — "não consegui ler" jamais vira "está tudo bem" |

O que é deduplicado é a **notificação**, nunca a **detecção**: o incidente segue acumulando
ocorrência em toda execução, inclusive nas silenciosas.

**O que NÃO foi feito**, de propósito: nenhum e-mail enviado ou reenviado, nenhuma mutação do
ledger de notificações, nenhuma migração de reconciliação, nenhum gate enfraquecido e nenhuma
reinterpretação do GAP — ele continua aberto e continua sendo um defeito real a resolver.

**Provas.** `scripts/sentinel/test_result_email_gap_detector.mjs` (55 asserts, na cadeia do
`npm test` e no `verify.mjs` como `sentinel-result-email-gap-detector`) cobre o ciclo
abertura → silêncio inalterado → alteração → recuperação → recorrência, a conservação do
`UNKNOWN`, a recuperação apenas positiva, e um **controle de mutação**: três mutantes de dedupe
que parariam de acusar uma lacuna **nova** são todos mortos, e um GAP novo ao lado de um incidente
já aberto continua abrindo o próprio incidente e reprovando a run.

**Efeito colateral declarado** em `scripts/sentinel/writer.mjs`: o bloco de estado passa a gravar a
`provenance` da **última** observação, não a da primeira. Sem isso a comparação de evidência nunca
convergiria e um achado alterado reprovaria para sempre. Os demais campos do bloco já eram
atualizados por observação; `provenance` era o inconsistente. As nove suítes do Sentinel seguem
passando.

## v3.138 — o hero e o prazo dizem a verdade (2026-08-28, #246)

`PLATFORM_SHARED` (contrato de texto compartilhado com o BR2026) + `TOURNAMENT_SPECIFIC`
(a tabela-verdade de sorteio/prazo é da Copa do Brasil e continua neste app).

**O que estava errado em produção.** O invariante de EXISTÊNCIA do hero (#246) já estava verde, e
mesmo assim o Eduardo continuava vendo rótulo errado. Dois defeitos, os dois de TEXTO:

1. `"Dados ao vivo temporariamente indisponíveis"` impresso embaixo de uma **próxima partida
   autoritativa**. O aviso era verdadeiro sobre a fonte e irrelevante sobre a tela: o confronto e o
   horário vêm do estado local do torneio, não do provedor ao vivo, então a queda dele não torna
   aquele conteúdo incerto. Alarme sem consequência treina o participante a ignorar o alarme.
2. `"Encerra em"` impresso **acima** de `"Prazo encerrado"`. O ramo de palpites fechados reusava
   `countdownTitle` como rótulo — contagem regressiva sobre um prazo que já venceu, contradição na
   mesma caixa. Além disso, a escada de mensagens terminava num default `waitingDraw`
   estruturalmente alcançável com o bracket já **LOCKED**: o estado mais avançado recebendo a
   mensagem menos avançada.

**Causa raiz.** Três perguntas independentes decididas no meio do HTML, por renderizador:
estado da COMPETIÇÃO (sorteio/palpites), estado do CONTEÚDO (ao vivo/final/próxima) e FRESCOR do
dado. Coladas, o frescor virava dono do texto — e quase virou dono da existência.

**O que mudou.** `bolao/shared/js/hero_copy.js`: duas funções puras que recebem os três estados
separados e devolvem CHAVES de i18n. `selectHeroCopy` decide se a degradação é relevante para o
que está na tela; `selectPicksCountdownCopy` implementa a tabela-verdade de sorteio/prazo e **não
tem default de espera de sorteio**. `renderCountdown()` e `renderHeroSemAoVivo()` passaram a
consumir o resultado em vez de escolher frase.

- Novas chaves: `liveDataDelayed`, `picksClosedTitle`, `picksClosedBody`, `drawStatusTitle`.
- Partida ao vivo com fonte atrasada continua **no ar** e ganha aviso de ATRASO (antes o CDB não
  tinha aviso nenhum nesse caso — divergência com o BR2026, que já tinha `liveClockStaleAge`).
- `data-countdown-mode` / `data-countdown-reason` / `data-picks-state` / `data-draw-state` no DOM:
  "por que a caixa diz isso?" respondido sem reproduzir nada.

**Escopo preservado.** Nenhuma regra de torneio, scoring, bracket, cutoff ou ciclo de vida mudou —
`drawLifecycle()`, `phaseLifecycle()` e `effectivePhaseCutoffMs()` estão intactos; só o TEXTO
derivado deles mudou de dono. `sourceOk` e a retenção do hero também não foram tocados.

**Gate permanente.** `bolao/shared/scripts/test_hero_copy_contract.mjs` (39 asserções, grupo `app`
do `npm run check`): matriz de provedor para os dois apps, relevância do aviso, tabela-verdade
completa, varredura exaustiva provando que `LOCKED` nunca produz linguagem de espera, e quatro
controles negativos — reintroduzir `hidden`, o aviso cru de `degraded`, o default `waitingDraw` ou
o `countdownTitle` no prazo fechado faz o gate falhar.
## operacional — Cloudflare passa a ser somente o relógio do produtor (2026-08-28, Issue #246)

Sem bump de `siteVersion`: nenhum arquivo servido ao navegador mudou. O Worker
`ferrarilabs-live-producer` acorda a cada cinco minutos e dispara exclusivamente o workflow
`live_cache_producer.yml` em `main`. Ele não busca ESPN, não normaliza placar e não tem URL ou
credencial do Supabase.

O primeiro cron real da versão nova foi observado em `2026-08-28T11:30:57Z`: o dispatch foi
aceito, criou o run GitHub Actions `33167445536` e terminou verde. Como BR2026 e CDB2026 estavam
fora da janela derivada dos calendários, o produtor encerrou com `SKIPPED_OUT_OF_WINDOW` sem tocar
a fonte ou o cache — comportamento esperado, não falso frescor.

Rollback: a versão Cloudflare anterior continua disponível no histórico. Scoring, ranking,
palpites, pagamentos, e-mail e ledgers não foram tocados.

## operacional — reconciliação do ledger histórico (2026-08-26, Issue #352)

Sem bump de `siteVersion`: **nenhum arquivo servido ao navegador mudou**. Bumpar a versão de
cache-bust aqui anunciaria um deploy que não existe. O que entrou é ferramenta de operação mais uma
migração de avanço — e a migração **não foi aplicada** a produção nesta mudança.

Contexto. Em 2026-08-26 a recuperação autorizada **entregou os 12 e-mails** de resultado das
quartas (o provedor devolveu sucesso para os 12) e o **ledger registrou zero**: o adaptador da época
passava hash de conteúdo onde a RPC quer UUID, e a RPC canônica só atualiza linha em `processing`.
As 12 linhas ficaram em `pending`. O adaptador já foi corrigido no #354; as 12 linhas históricas,
não — e elas **não podem** ser corrigidas pelo caminho canônico, porque o `reserve()` antigo as criou
com `payload_snapshot = '{}'`: sem o array `recipients` que `settle_bolao_notif` conta, o settle
produziria `failed_retryable`, não `sent`.

Daí uma função dedicada, `reconcile_bolao_notif_historical_delivery`, executável **apenas** por
`service_role`. Ela faz **um** `update` — atômico por construção: ou as 12 mudam, ou nenhuma muda.
Doze escritas soltas admitiriam o desfecho que não pode existir (7 `sent` e 5 `pending` porque o
processo morreu no meio), e nenhuma ferramenta posterior saberia ler esse estado.

O que ela recusa: conjunto de tamanho diferente do declarado pelo operador, `entry_ref` duplicado,
linha em estado não previsto, reconciliação parcial, alvo sem linhas, evidência de provedor
insuficiente. Em qualquer um desses casos ela levanta e **não escreve nada**.

Honestidade do dado — as duas decisões que importam:

- `provider_message_id` fica **NULL**. O id por destinatário é **irrecuperável**: a execução
  autorizada registrou só `entry_ref`, de propósito, para não colocar endereço em log. Inventar um id
  seria fabricar evidência de provedor.
- `sent_at` recebe o **instante da execução autorizada**, passado explicitamente, e não `now()` —
  `now()` seria a hora da reconciliação apresentada como se fosse a hora da entrega.

A procedência fica em `payload_snapshot.reconciliation`, de modo que um `sent` reconciliado nunca
seja indistinguível de um `sent` de tempo real.

**Zero e-mail é enviado por esta mudança, por construção e não por convenção**: a ferramenta carrega
`send_result_email.py` só para LER estado (`sb_fetch`) e conferir o placar, e há gate dedicado que
varre o *código* dela — ignorando comentário e docstring — reprovando se qualquer identificador de
caminho de provedor aparecer, com controle negativo provando que a varredura morde.


## v3.137 — ações de suporte no cabeçalho (2026-08-26, Issue #321)

`Reportar problema` saiu do fim da página e passou a formar, ao lado de `Suporte WhatsApp`, um
grupo único de ações de suporte no cabeçalho. Os dois controles agora compartilham dimensões,
tipografia, espaçamento e comportamento responsivo; o reporte usa um `!` circular decorativo e
contido, sem aparência de ação destrutiva. Em 320 px eles ocupam duas metades equilibradas da
mesma linha, sem rolagem horizontal.

O acesso `Admin` continua sendo o mesmo botão `data-section="admin"`, com a mesma autorização e o
mesmo painel, mas foi retirado da navegação primária e colocado como utilitário discreto depois do
rodapé. Continua visível, focável por teclado e não depende de hover. A flag, o modal, o payload,
o Worker, scoring, ranking, pagamentos e controles de segurança não mudaram.

## v3.136 — canal de reporte ABERTO ao público (2026-08-25, Issue #321)

Com autorização explícita do dono, o canal de **"Reportar problema"** foi **aberto a participantes**.

As duas chaves foram viradas — e nessa ordem, que é a ordem que importa:

1. **servidor** primeiro (`REPORT_INTAKE_ENABLED=true` no Cloudflare Worker isolado), verificado
   antes de qualquer UI aparecer;
2. **cliente** depois (`reportProblem.enabled: true` neste app).

O estado de rollout agora é **declarado uma vez** em `bolao/shared/safety/report_rollout.json`
(`PUBLIC_ENABLED`), e os gates que antes exigiam literalmente "desligado" passaram a exigir
**coerência** com essa declaração. A proteção não diminuiu: ligar continua exigindo uma alteração
visível e revisável, e passou a ser impossível ligar **metade** do canal (servidor sim, cliente
não, ou um app fora de sincronia) sem reprovar.

**Rollback** continua começando pelo servidor: `REPORT_INTAKE_ENABLED=false` é o que para
requisição de verdade. Esconder o botão não é rollback — um navegador com a página em cache
continua conseguindo POSTar.

Nada de scoring, ranking, entradas ou pagamentos foi tocado.

## v3.135 — endereço do Worker e CSP (2026-08-25, Issue #321)

O endereço do Worker foi **decidido** e escrito neste app, e a CSP passou a permitir exatamente
essa origem:

```
https://ferrarilabs-support-intake.automotive-dashboard-private-status.workers.dev
```

`workers.dev` e não `report.ferrarilabs.com` porque a conta Cloudflare tem `zones = 0` — verificado
pela API, não suposto. Um subdomínio próprio exigiria mover o DNS de `ferrarilabs.com` inteiro,
arrastando site, GitHub Pages e e-mail para uma migração alheia a este canal. Domínio próprio fica
como endurecimento futuro; trocar depois é uma rota nova mais uma linha de CSP. Ver ADR-021,
"Endereço público".

**Isto não liga nada.** `reportProblem.enabled` continua `false`, então a UI não monta e não há
botão. E o servidor tem a chave que de fato importa: `REPORT_INTAKE_ENABLED != "true"` faz toda
requisição morrer em 503 antes de tocar Durable Object, rate limit, GitHub ou segredo. Preencher o
endpoint é a metade mais fraca das duas chaves — o rollback começa sempre pelo servidor, porque
apagar a URL daqui só esconde o botão e um navegador com a página em cache continua conseguindo
POSTar.

Hoje o endereço responde `404`: o recurso Worker existe na Cloudflare, mas o deploy está **bloqueado
de propósito** — `wrangler.jsonc` declara `secrets.required`, e o deploy recusa enquanto faltarem os
três segredos da GitHub App, que ainda não existe.

**Na CSP, origem exata e nunca curinga.** `*.workers.dev` é um domínio compartilhado por todas as
contas Cloudflare do mundo; um curinga autorizaria o Worker de qualquer estranho a receber POST
desta página. Há catraca proibindo isso.

---

## v3.134 — intake migrado para Cloudflare Worker (2026-08-24, Issue #321)

O canal de reporte mudou de runtime: deixou de ser uma Edge Function do projeto Supabase que
guarda participante, pagamento e scoring, e virou um **Cloudflare Worker isolado**
(`ferrarilabs-support-intake`). Motivo em `docs/bolao/adr/ADR-021-intake-em-cloudflare-worker.md`.

Em uma frase: no Supabase os segredos do projeto sao **injetados** em toda Edge Function; num Worker
os bindings sao **declarados**. O que nao esta no `wrangler.jsonc` nao existe no ambiente.

**O que muda neste app:** so o `endpoint` do `reportProblem`, que ficou **vazio**. Ele sera
preenchido no momento da ativacao, quando o endereco publico do Worker existir. Deixar a URL antiga
apontaria o cliente exatamente para o runtime que a migracao existe para abandonar.

**Nada aparece:** `reportProblem.enabled` continua `false`, e sem endpoint o componente nao monta.
As duas chaves de ativacao seguem desligadas.

**Scoring, ranking, entradas e pagamentos: intocados.**


## v3.133 — versao do aviso de privacidade no coletor (2026-08-24, Issue #321)

O coletor compartilhado (`bolao/shared/js/report_safe_context.js`) passa a enviar
`noticeVersion` — qual versao do aviso de privacidade a pessoa VIU ao enviar o relato.

O texto do aviso vai mudar. A partir dai, "o que foi comunicado a esta pessoa" viraria pergunta de
memoria, e essa e exatamente a pergunta que importa se alguem pedir remocao ou questionar o que foi
coletado.

**Nada aparece e nada e enviado:** `reportProblem.enabled` continua `false`, e o canal segue inerte
tambem no servidor.

**Scoring, ranking, entradas e pagamentos: intocados.**


## v3.132 — UI de reporte, montada e desligada (2026-08-24, Issue #321)

Entra o componente compartilhado do "Reportar problema" (`bolao/shared/js/report_ui.js` e
`report.css`): modal acessivel, quatro idiomas (pt-BR, en, es, ja), foco preso enquanto aberto,
`Escape` fecha, foco devolvido ao elemento de origem, e tela cheia a partir de 320px — porque
caixa flutuante em 320px vira janela de 280px com scroll duplo.

**Nada disso aparece.** `reportProblem.enabled` continua `false`, e com a flag desligada o
componente nao cria botao, nao registra listener e nao toca no DOM. O ponto de montagem no HTML
fica um `<div>` vazio. Um botao visivel sem backend aceito seria um botao morto — pior que a
ausencia dele, porque ensina o participante que reportar nao funciona.

O modal traz o aviso de privacidade em destaque (nao escondido atras de clique) e uma divulgacao
tecnica recolhida que mostra o objeto REAL que sairia do navegador, campo a campo — se algum campo
novo entrar no coletor, ele aparece la sozinho. E diz a verdade sobre expectativa: este canal nao e
suporte e nao garante resposta.

**Scoring, ranking, entradas e pagamentos: intocados.** Os tres `audit_scoring.py` continuam
passando.

Alem disso, a recusa do servidor no save passa a publicar um **codigo** de diagnostico para o canal
de reporte (classe de evento da #258). So o codigo, de uma lista fechada: `err.message` nunca entra
num reporte, porque carrega o motivo do servidor — que neste app ja e, por desenho, coisa que nao
se mostra ao participante. O save, a mensagem na tela e o console **nao mudam**.


## v3.131 — canal de reporte de problema, desligado (2026-08-24, Issue #321)

O app ganha a chave de configuracao `reportProblem`, **desligada** (`enabled: false`), e mais
nada: nenhuma UI, nenhuma requisicao, nenhuma mudanca de comportamento para o participante.

A Edge Function `user-report-intake` foi implementada no mesmo PR mas **nao esta implantada**, e
nenhum dos oito segredos exigidos existe. Enquanto isso for verdade, um botao visivel seria um
botao morto — pior que nao ter botao, porque ensina o participante que reportar nao funciona. Por
isso a UI fica para a fase 2, junto com a provisao de producao.

O canal foi desenhado como um intake de incidentes **externo e nao confiavel**: o relato bruto vai
para um repositorio **privado** e nunca cruza automaticamente a fronteira privado->publico. O
endpoint nao alcanca banco de participante, pagamento, scoring nem competicao.

**Scoring, ranking, entradas e pagamentos: intocados.** Os tres `audit_scoring.py` continuam
passando.

Detalhe completo — modelo de ameacas, dados coletados e excluidos, retencao, rollback e runbook de
triagem — em `docs/bolao/SECURE_USER_REPORTING.md`.


## v3.130 — a recusa do servidor no save virou diagnosticável (2026-08-20, Issue #258)

Um participante reportou "Erro ao salvar. Tente novamente.". A investigação conseguiu **excluir**
as causas prováveis com evidência de produção — a fase ativa fecha só em `2026-08-25T23:00Z`
(logo, nem `CUTOFF_PASSADO` nem `FASE_FECHADA`) e a versão no ar era a mesma do repositório
(v3.129, logo não era deploy velho) — e mesmo assim **não conseguiu identificar a causa real**.

O motivo é que ela nunca existiu em lugar nenhum: `cdbRpc()` descartava o corpo da resposta do
PostgREST e lançava apenas `RPC ... respondeu 400`. `cdb_save_my_picks` recusa por motivos muito
diferentes — `ACESSO_NEGADO` (token/entrada), `FASE_FECHADA`, `CUTOFF_PASSADO`, `CUTOFF_ILEGIVEL`,
payload inválido — e todos chegavam idênticos, na tela e no console.

`cdbRpc()` passa a ler `{message, code, details}` da resposta e a anexá-los ao erro lançado
(`err.serverReason`, `err.status`), que já era registrado por
`console.error("[CDB2026] gravacao segura recusada", err)`.

**A tela do participante não muda.** Continua o mesmo texto genérico — expor `ACESSO_NEGADO`
transformaria a mensagem num oráculo de enumeração, e a própria RPC devolve falha genérica de
propósito quando o token não resolve. Diagnóstico é para quem lê o console.

O gate novo (`cdb-save-error-diagnosable`, 6 checks) trava as duas metades juntas: o motivo chega
ao console **e** a mensagem visível continua idêntica, incluindo a garantia de que `ACESSO_NEGADO`,
`P0001` e `respondeu 400` nunca aparecem na tela. Provado por mutação: com o `cdbRpc()` antigo, as
três asserções de diagnóstico reprovam com exatamente o sintoma real
(`RPC cdb_save_my_picks respondeu 400`), enquanto as de interface continuam passando.

Nenhuma mudança em scoring, regra de torneio, cutoff, autorização ou no caminho de gravação em si.

**O bump de `siteVersion` voltou ao normal.** Ele chegou a ficar de fora porque colocava
`bolao/cdb2026/js/config.js` no diff e a checagem de obsolescência do D3 resolvia
`SCORING_CONSTANTS` por `fingerprint.files` — os três `config.js` — mesmo com `siteVersion`
explicitamente em `ignored_keys`. A Issue #261 corrigiu essa incoerência: o D3 agora pergunta
pela CHAVE observada, como o S1 sempre fez, e um bump de release deixou de mascarar declaração
obsoleta. Com #263 mergeado, o processo normal de release voltou a valer aqui.


## (infra, sem bump de siteVersion) — 2026-08-20 (lembrete das quartas)

Canal de notificação novo, autorizado explicitamente pelo Eduardo: um lembrete para as entradas
que ainda **não concluíram** os quatro confrontos das quartas. Na medição de 2026-08-20 eram
**5 de 12** (as outras 7 estão completas e não são incomodadas). Nenhuma mudança de scoring, de
regra de torneio, de palpite ou de identidade de entrada. Nenhuma RPC nova, nenhuma migração.

### Por que o lembrete precisa rotacionar a credencial

O token em claro do convite **não existe em lugar nenhum depois do envio** — `cdb_entry_access`
guarda só o SHA-256. Não há caminho que devolva o link já entregue, nem para o operador nem para
quem tenha cópia do banco. Então "reenviar o mesmo link" é impossível por construção, e um
lembrete *sem* link seria inútil: desde a migração `20260812080000` o navegador não enxerga
e-mail de ninguém, logo não existe "buscar minha entrada".

A rotação usa `INV.issue_token()` — a **mesma** função do convite, não uma cópia. Consequência
deliberada e reportada: **o link anterior dessas 5 entradas deixa de autenticar** no instante da
rotação. O link novo vai no próprio lembrete, no mesmo e-mail.

### O que a rotação não pode tocar — e como isso é *provado*, não afirmado

`cdb_entry_access` é outra tabela; escrever credencial não alcança `bolao_state`. Mas "não
alcança" é argumento. O sender **mede**: tira impressão digital do estado autoritativo inteiro
antes de qualquer escrita, relê depois da rotação, e **aborta o lote antes de qualquer chamada
ao provedor** se qualquer coisa divergir. A impressão é global de propósito — cobre `picks`,
`qualified`, `picks_version`, pagamentos, resultados e identidade de entrada de uma vez, então
não há campo protegido que escape dela.

### Duas fases, nesta ordem

**Fase A** rotaciona e confere os N links: cada token novo é resolvido por `cdb_my_entry` e tem
de devolver a **mesma** entrada (id *e* nome). Link cruzado, nome divergente, token repetido ou
link morto **abortam o lote inteiro** — o defeito que essa fase existe para impedir não é
"e-mail errado", é mandar a pessoa editar os palpites de outra pessoa. **Fase B** só começa se
as N conferências passarem: nenhum e-mail sai antes de todos os links estarem provados.

### Entrega exatamente-uma-vez

`reserve_delivery`/`settle_delivery`, os mesmos do comprovante — unicidade do banco
(`UNIQUE(app, business_key, recipient_hash, generation)`), não da memória do processo. Família
`cdb2026:qf-reminder`, chave `cdb2026:qf-reminder:<entryId>:v1`. Falha de transporte vira
`uncertain`, **nunca** liberação da reserva: o provedor pode ter aceitado e a resposta ter se
perdido. Sem `p_bypass_anomaly` — o disjuntor de envio rápido continua valendo.

Sem cron, de propósito: é campanha única com janela própria, não ciclo. Gate novo
`cdb-qf-reminder` (25 asserções, offline, zero rede) registrado em `verify.mjs`, no
`gate_registry` e no `package.json`; workflow declarado em `notification_workflows.json`.

## (infra, sem bump de siteVersion) — 2026-08-16 (auditoria de persistência ponta a ponta)

Auditoria independente dos 12 brackets salvos, do documento autoritativo até campeão e vice.
**Os dados estão íntegros:** nenhum palpite perdido, truncado ou corrompido; `picks_version`
confere nas 12 entradas contra a função SQL real; 48/48 resultados oficiais batem com a ESPN;
nenhum resultado futuro fabricado. Cinco participantes têm bracket completo até o campeão
(Eduardo, Bossle, Nathalia, Aline, Rodrigo Hajj) e sete estão nas oitavas, dentro do prazo.

Relatório completo e evidência:
`~/Documents/GitHub/ferrarilabs-work/audits/cdb-persistence-20260816/`.

### `receipt_render.ties_virtuais()` só sabia ler uma das duas formas de `topology`

Lia `phases.semifinal.topology` **como se fosse o mapa de vagas**. Todo estado persistido guarda
`topology = {"slots": …, "provenance": …}` — é o que `cdb_register_bracket_topology` grava e o
que `derivedPhaseView()` no `app.js` lê. Nada quebrava em produção porque
`receipt_catchup_tool.snapshot_de()` achata a estrutura antes de renderizar; o contrato existia,
funcionava e não estava escrito em lugar nenhum.

O que isso custava: `authoritative_pick_completeness()` — a função criada na entrada anterior
justamente para ser a leitura autoritativa de completude — devolvia "até as quartas" quando
recebia um estado CRU, que é exatamente a resposta errada que ela existe para substituir. E o
fixture de `test_receipt.py` fixava a forma achatada, ou seja, era verde sobre um formato que
`bolao_state` nunca conteve.

**Correção:** `slots_da_topologia()` aceita as duas formas, discriminando por `slots`/`provenance`
(um mapa de vagas nunca tem essas chaves no topo). O fixture passou a ser o documento real, e o
§12 do teste prova que crua e achatada produzem HTML **idêntico** — e que sem topologia nada é
derivado. Reintroduzir o defeito deixa 12 asserções vermelhas.

### `cdb_has_accepted_receipt` quebrava no ramo da atestação legada

`v_paths := v_paths || 'literal'` com `v_paths text[]`: o literal não tem tipo, o Postgres resolve
para `anyarray || anyarray` e tenta ler a string como literal de array — `malformed array literal`
em tempo de **execução**, só nesse ramo. As duas linhas equivalentes acima escapam porque
`(r.fam || '#accepted')` já é `text`.

A migração compilava e a conferência estrutural do teste passava (a palavra estava lá). A função
quebraria na primeira atestação legada registrada — que é justamente o que o §4 do documento de
incidente manda o operador registrar. Corrigido para `array_append`.

Achado rodando o corpo PL/pgSQL **de verdade**, num Postgres 17 descartável, com linhas reais nas
tabelas da migração. Isso fecha a limitação declarada no §8 de `test_receipt_catchup_dedupe.py`
("prova a decisão e o fluxo; não prova o corpo do PL/pgSQL"): 20 asserções sobre a função real,
incluindo as quatro famílias do incidente, `claimed`/`uncertain`, família não declarada, os dois
`CHECK` da atestação legada e a ausência de endereço na resposta.

### O payload do comprovante volta a carregar o `snapshot`

`20260813180000` (write cutover) reescreveu `cdb_save_my_picks` a partir do corpo de
`20260813030000`, que é anterior ao snapshot — e o snapshot caiu junto, em silêncio.
`send_entry_saved_confirmation.py` **exige** `payload.snapshot` e falha permanente sem ele
(`payload_sem_snapshot`), de propósito: reconstruir o recibo lendo a entrada no consumo produziria
um documento com a identidade da versão A e o conteúdo da versão B.

Hoje está mascarado porque o evento só é emitido para quem tem `cdb_confirmation_allowance`, o que
é quase ninguém. **Quebraria na próxima concessão de permissão.**

`20260816010000_cdb_confirmation_payload_carries_snapshot_again.sql` reaplica o corpo aplicado do
cutover — verbatim, incluindo `bolao.cdb_authoritative_document()`, o `for update`, o espelho
normalizado e a ausência deliberada de handler — e devolve as três linhas que faltavam. A
migração se autoverifica: lê o corpo gravado e recusa o commit se qualquer peça do cutover tiver
sumido, ou se um campo privado tiver aparecido. Rollback reaplica o corpo de `20260813180000`.

Provado ponta a ponta num Postgres local: save real → evento → `snapshot` →
`cdb_picks_version(snapshot.picks) == payload.picksVersion` → recibo com campeão, vice e os 29
placares, sem PII, idempotente. Aplicar o rollback deixa vermelho.

### A projeção pública passa a expor o palpite contra confronto virtual

`bolao_state_normalized_public` — o `readTable` do navegador — monta `picks.qualified` com
`JOIN bolao.ties`. Os slugs `sf-1`/`sf-2`/`final-1` não têm linha ali (são confrontos virtuais,
cuja composição muda por participante), então o palpite sumia da superfície pública: 5 das 12
entradas apareciam com 12 palpites em vez de 15, sem campeão e sem vice. Efeito hoje: ranking,
card de pódio, "Ver palpites" e CSV mostravam "—". Efeito na final: `predictedPodium()` devolveria
`null` e os 30 + 20 de bônus não entrariam.

O dado nunca esteve em risco — o navegador não grava mais o documento inteiro e o participante
edita a partir de `cdb_my_entry`, que lê o documento autoritativo. Sempre foi defeito de LEITURA.
O caminho de ESCRITA já resolvia o caso desde `20260813180000`
(`bolao.cdb_authoritative_document()` remescla o resíduo); faltava o mesmo na leitura.

`20260816020000` cria `bolao.cdb_public_document()` e aponta a linha do cdb2026 da view para ela.
A mescla é `legado || normalizado`, nesta ordem: **o normalizado vence toda chave em comum**, então
para confronto registrado a autoridade continua sendo o modelo normalizado, sem exceção. Só as
chaves que existem unicamente no legado atravessam. Toda chave do resultado vem de um documento
gravado — nenhuma é calculada.

Provado com os dois documentos reais congelados, contra a função de verdade: as 5 completas
passam a ter campeão idêntico ao autoritativo; as 7 legitimamente incompletas **continuam
incompletas** (nada é preenchido); `FABRICATED_PICKS = 0`; `ENTRY_SET_CHANGED = NO`; nenhum campo
privado atravessa; com valores diferentes nos dois lados o normalizado vence. E no app real: as 5
recuperam o campeão, nenhuma entrada ganha um que não tinha. O rollback deixa vermelho.

A migração se autoverifica antes de commitar — relê a saída real e recusa se o conjunto de
entradas mudou, se apareceu campo privado, se existe classificado sem origem no documento
autoritativo, ou se `final-1` continua sumindo.

Classificação corrigida: era **`SYNC_DEFECT`** estrutural, não só `WRONG_DIAGNOSTIC_SOURCE` — ver
§6.1 de `docs/bolao/CDB2026_RECEIPT_IDENTITY_INCIDENT_2026-08-16.md`.

### Os arquivos de rollback saíram de `supabase/migrations/`

O Supabase CLI trata todo `*.sql` daquele diretório como migração de avanço: `db push
--include-all --dry-run` oferecia empurrar os próprios rollbacks, e como rollback e avanço
compartilham o prefixo de versão (com o rollback ordenando antes), o ledger reportava aquelas
versões como parcialmente aplicadas — as linhas `remote: ""` do `migration list`.

Os 14 arquivos foram para `supabase/rollbacks/` com `git mv`, byte a byte, **nenhum executado**.
`supabase/rollbacks/README.md` explica a regra e a regra 5 de `supabase/migrations/README.md`
passou a proibir rollback naquele diretório. Efeito medido: o `dry-run` caiu de **17** para
**5** arquivos.

### As quatro migrações foram APLICADAS em produção

`R3_PRODUCTION_APPLIED = YES` · `TRUE_RED_1_PRODUCTION_APPLIED = YES` ·
`R4_PRODUCTION_APPLIED = YES` · `PARTICIPANT_PICKS_MUTATED = 0`.

Verificado nos objetos, não no histórico: `cdb_has_accepted_receipt` responde e falha fechada, e
sobre dados reais bloqueia listando **duas famílias** distintas — o dedupe cross-path funcionando;
a projeção pública devolve 12/12 palpites idênticos ao documento autoritativo, com as 5 completas
mostrando campeão e as 7 incompletas ainda incompletas, `FABRICATED_PICKS = 0` e nenhum campo
privado; `outbox_pending_count` responde a `service_role` e recusa `anon`;
`cdb_current_receipt_snapshot` continua ausente. `bolao_state.updated_at` idêntico antes e depois.

As duas migrações autoverificáveis **commitaram**, ou seja: seus blocos `do $verify$` rodaram
contra produção e passaram — a de `cdb_save_my_picks` releu `pg_get_functiondef` e confirmou as 10
peças do cutover mais o `snapshot`; a da projeção releu a saída real e confirmou conjunto de
entradas inalterado e 0 palpite sem origem no documento autoritativo.

### Reconciliação das duas migrações antigas pendentes

Depois da limpeza dos rollbacks ainda apareciam duas migrações antigas no `dry-run`. Foram
classificadas por **medição contra produção**, uma a uma, e resolvidas de formas **diferentes**.

**`20260813040000_outbox_pending_by_type.sql` → APLICADA.** Cria um objeto só,
`outbox_pending_count(text)`: ausente de produção, nenhuma migração posterior o define, e dois
scripts ainda o chamam (`send_entry_saved_confirmation.py --status` e
`forensics_entry_saved_confirmation.py`), sempre dentro de `try/except`, porque observabilidade
não pode derrubar entrega. Contagens só-leitura, `service_role` apenas
(`anon=f, authenticated=f, service_role=t`, conferido). Efeito genuinamente faltando e ainda
desejado — o único caso em que aplicar é o certo.

**`20260813050000_confirmation_payload_carries_snapshot.sql` → APOSENTADA**, movida byte a byte
para `supabase/retired/`, **nunca executada em lugar nenhum**. Toca dois objetos e nada além:

- `cdb_save_my_picks` — **superado**. O arquivo foi rebaseado depois do write cutover e sua
  definição **já lê** `bolao.cdb_authoritative_document()`. Comparado linha a linha com
  `20260816010000`, normalizando comentários e espaço, a diferença é a assinatura escrita em
  outro estilo, a tag do dollar-quote e a ordem de duas atribuições adjacentes sem dependência
  entre si: **semanticamente idênticos**. A posterior ainda traz o bloco de autoverificação.
  Aplicar seria redefinir a função para redefini-la de novo, no mesmo push, com corpo equivalente.
- `cdb_current_receipt_snapshot` — **indesejado**. Ausente de produção e sem nenhum chamador: o
  teste de template monta o snapshot em Python. Lê o documento **legado**, e
  `MIGRATION_LEDGER_PROVENANCE_AUDIT.md` (13/08) já o registrara como `LEGACY_RETIREMENT`
  pendente. Criar hoje uma função sem uso que lê o legado é dívida sem contrapartida.

Marcar `050000` como aplicada teria registrado no ledger uma função que produção não tem —
exatamente o defeito que o ledger existe para impedir. Ver `supabase/retired/README.md`.

**Correção de uma afirmação desta auditoria.** Esta entrada dizia, e o corpo do PR #128 repetiu,
que `050000` conteria um `cdb_save_my_picks` **anterior ao cutover** e que executá-la reverteria
a autoridade de escrita. Era verdade para a versão **original** do arquivo — e deixou de ser
depois do rebase. A afirmação foi herdada do registro de 13/08 sem reconferir o arquivo atual.
Medida e corrigida no mesmo dia. A ordem de fonte de verdade deste repositório (código > testes >
estado persistido > documentação recente > documentação histórica) já respondia a isso.

`REAL_EMAILS_SENT = 0` · `PARTICIPANT_PICKS_MUTATED = 0` · `SCORING_CHANGED = NO` ·
`audit_scoring.py` dos três apps: PASS.

## (infra, sem bump de siteVersion) — 2026-08-16 (endurecimento estrutural)

### A identidade do comprovante passa a ser ENTRADA + VERSÃO, independente de transporte

Segunda passada sobre o incidente do comprovante duplicado (entrada abaixo). A correção da manhã
— repor o recorte por dia — está certa e continua de pé, **mas o recorte por dia nunca foi o
controle de duplicata**. O que deixou Bossle e Rodrigo Hajj receberem de novo foi outra coisa,
e ela sobreviveu à primeira correção.

**Causa raiz real:** `reserve_delivery` garante unicidade por
`(app, business_key, recipient_hash, generation)`, e a `business_key` carregava o nome da
FAMÍLIA de cada remetente. Existiam quatro chaves para um fato de negócio só:

```
produção            cdb2026:entry-saved-confirmation:<versão>:v1
catch-up 12/08      cdb2026:entry-saved-confirmation-catchup-20260812:<entrada>:<versão>:v1
catch-up 16/08      cdb2026:entry-saved-confirmation-catchup-20260816:<entrada>:<versão>:v1
teste de template   cdb2026:entry-saved-confirmation-template-test:<versão>:v3
```

Cada caminho estava protegido contra si mesmo e nenhum estava protegido contra os outros. Bossle
tinha recibo pela família de produção, Rodrigo pela do catch-up de 12/08 — e o catch-up de 16/08
não consultava nenhuma das duas. Nome de transporte tinha virado identidade semântica.

**Correção, em duas camadas redundantes:**

- todo remetente automático passa a reservar com a chave e a família **de produção**
  (`receipt_identity.canonical_business_key()`) — um catch-up não é outro evento de negócio, é o
  mesmo recibo por outro transporte. `NORMAL→CATCHUP` e `CATCHUP→NORMAL` colidem no `UNIQUE` do
  banco, sem depender de código Python nenhum;
- `cdb_has_accepted_receipt(entrada, versão)` (RPC nova) alcança o que a chave não alcança: as
  famílias históricas com chave própria e a entrega legada pelo navegador. `accepted` bloqueia;
  `uncertain` e `claimed` também bloqueiam — "talvez tenha recebido" nunca autoriza um segundo
  e-mail. RPC ausente ou quebrada também bloqueia: sem a pergunta respondida não há elegibilidade,
  e nunca se cai para o critério antigo.

**Entrega legada** (`queueReceipt()`/EmailJS, que nunca escreveu em `notification_deliveries`):
`PROVEN` com versão exata conta como recibo; `UNCERTAIN` não carrega versão nenhuma e faz o
automático falhar fechado até revisão do operador. Não se fabrica hash histórico — o `CHECK` da
tabela recusa as duas formas de mentira.

**Escopo explícito:** `--target-date` é obrigatório para envio real
(`REAL_RUN_WITHOUT_EXPLICIT_SCOPE = REFUSED`). Nenhuma operação irreversível pode mudar de
significado conforme o dia em que alguém a reroda.

**Leitura autoritativa:** o diagnóstico que dizia "palpites só até as quartas" contava confrontos
REGISTRADOS (12: oitavas + quartas), que param onde a CBF ainda não materializou os confrontos.
Classificado como `WRONG_DIAGNOSTIC_SOURCE` — a projeção pública não muda; quem muda é a
ferramenta de operador, que passa a resolver os confrontos virtuais como o comprovante já fazia.

**One-offs desarmados:** `receipt_catchup.py` e `receipt_catchup_20260816.py` foram para
`scripts/archive/` com `raise SystemExit` no nível de módulo, preservados como evidência.
Substituto: `scripts/receipt_catchup_tool.py`. Workflow one-off removido.

**Arquivos:** `supabase/migrations/20260816000000_cdb_receipt_identity_is_cross_path.sql` (+
rollback), `scripts/receipt_identity.py`, `scripts/receipt_catchup_tool.py`,
`scripts/test_receipt_catchup_dedupe.py`, `scripts/archive/`,
`.github/workflows/cdb2026_receipt_catchup.yml`,
`docs/bolao/CDB2026_RECEIPT_IDENTITY_INCIDENT_2026-08-16.md`.

**Prova (offline, sem rede):** incidente reproduzido — Bossle 0, Rodrigo 0, Nathalia 1, Aline 1,
`providerCalls = 2`, segunda execução `0`. Matriz cross-path inteira em 0. Duas mutações
(remover o dedupe cross-path; voltar a decidir só por data) deixam a suíte **vermelha**, o que
prova que as verificações são load-bearing. `REAL_EMAILS_SENT = 0`.
`audit_scoring.py` dos três apps: PASS — scoring não foi tocado.

## (infra, sem bump de siteVersion) — 2026-08-16 (correção)

### Catch-up de comprovantes mandou para 2 pessoas que já tinham recebido

`receipt_catchup_20260816.py` (ver entrada abaixo) rodou com um filtro de elegibilidade grande
demais: alvo era "salvou pelo caminho seguro alguma vez e não tem recibo desta versão pelo
outbox", sem recorte de dia. Isso incluiu Bossle (salvou 13/08) e Rodrigo Hajj (salvou 14/08)
junto com os dois alvos reais, Nathalia e Aline (salvaram 15/08 à noite) — o relato original de
"não recebeu confirmação" era só sobre elas duas. Resultado: 4 e-mails saíram, 2 eram
desnecessários (Bossle, Rodrigo Hajj já tinham confirmação de quando palpitaram).

Não há como desfazer um e-mail já entregue. Nenhum reenvio de correção foi feito — mandar mais um
e-mail para "avisar do engano" teria o mesmo efeito que o problema original, ruído desnecessário
na caixa de quem já está em dia.

**Causa raiz:** ao generalizar `receipt_catchup.py` (12/08, que tinha `DIA_ALVO` fixo porque era
sobre um incidente de um dia específico) para um dia diferente, o recorte por dia foi removido
inteiro em vez de reescrito como "o dia em que este script roda" — ficou só
`lastClientRef presente`, que é verdadeiro para QUALQUER save antigo pelo caminho seguro, não só
os de hoje.

**Correção**: `DIA_ALVO` volta a existir em `receipt_catchup_20260816.py`, agora calculado em
tempo de execução (`datetime.now(...).astimezone(NY)`) em vez de fixo — elegibilidade exige
`lastClientRef presente` E `dia do save (NY) == dia em que o script roda`. Reconferido: com o
filtro corrigido, o manifesto teria apontado só Nathalia e Aline.

**Lição — já registrada para não se perder**: ao generalizar um script de catch-up escopado por
data, o recorte de tempo não é um detalhe do incidente original — é parte do que torna "não
duplique" verdadeiro. Removê-lo silenciosamente troca "quem precisa" por "quem qualquer dia já
passou pelo caminho seguro", que são conjuntos bem diferentes.

## (infra, sem bump de siteVersion) — 2026-08-16

### Kill switch de e-mail desligado; permissão de comprovante concedida ao roster inteiro

Nenhum arquivo servido ao navegador mudou (`app.js`/`config.js`/`css`/`i18n` intocados) — por
isso sem bump de versão. Duas ações, ambas autorizadas explicitamente pelo Eduardo em
2026-08-16 ("Sim para ambos agora já estabilizou o produto"):

1. **`bolao/cdb2026/EMAIL_KILL_SWITCH` removido.** Estava `ON` desde o incidente de 2026-08-12
   (4 e-mails em 45min, causados por scripts de verificação que usavam a entrada real do
   operador como cobaia — já corrigido). Bloqueava TODO transporte real de e-mail do CDB2026
   (convite, correção, reenvio, link novo, broadcast E o comprovante de entrada salva).

2. **`bolao/cdb2026/scripts/grant_receipt_allowance.py`** (novo) + workflow
   `cdb2026_grant_receipt_allowance.yml` (novo) — concedem, via a RPC já existente e já auditada
   `cdb_grant_confirmation_allowance` (20260813020000_cdb_confirmation_recipient_resolution.sql),
   permissão nominal de comprovante para as 12 entradas do roster congelado. Não envia e-mail;
   só abre a permissão que o consumidor de sempre (`send_entry_saved_confirmation.py`, cron de
   5 em 5 min) já checava antes de mandar qualquer coisa.

**Causa raiz do sintoma relatado** ("Nathalia e Aline não receberam comprovante"): as duas
salvaram via o caminho seguro (`cdb_save_my_picks`, RPC com token), que desde 2026-08-12 cria o
evento de comprovante no servidor em vez de mandar pelo navegador — mas só cria o evento se a
entrada JÁ tiver permissão no momento do save. A permissão nasceu vazia (liberava só uma
entrada, para uma validação única, e se autoconsumia na primeira entrega aceita); confirmado em
log do consumidor: `permissoes_abertas = 0`, `entregas = {total: 1, accepted: 1}`. Não era bug
de código nem falha do cron — as duas travas eram deliberadas, herdadas do incidente de 12/08, e
afetavam TODO o roster, não só as duas participantes que relataram.

**Limitação conhecida — comprovante retroativo:** conceder a permissão agora NÃO recria o
evento do save que a Nathalia e a Aline já fizeram (o evento só nasce dentro de
`cdb_save_my_picks`, no momento do save). Confirmação a partir de agora funciona; a das
quartas-de-final especificamente só sai se elas salvarem de novo (uma mudança real nos
palpites, não um clique idêntico — o RPC tem um curto-circuito de idempotência que não gera
evento para picks idênticos).

## v3.129 — 2026-08-13

### READ_CUTOVER — a leitura passa a vir do modelo normalizado (segunda execucao)

`readTable` sai de `bolao_state_public` e passa para `bolao_state_normalized_public`.

A primeira execucao (2026-08-13, v3.127) foi revertida em 24s porque o comparador do log de
auditoria estourava quando o documento remoto nao publica `auditLog` — defeito latente, exposto
pela rota nova, corrigido em v3.128 e verificado em navegador real na rota LEGADA antes desta
troca. Ver a entrada de v3.128.

Gates desta execucao: paridade folha a folha 0 BUG / 0 UNKNOWN nos tres produtos; selo de pago
identico; `deletedIds` identico como conjunto; as tres auditorias de scoring passam; PII publica 0;
`bolao_state` cru negado ao anon em leitura e escrita.

**A ESCRITA NAO MUDOU.** O documento legado continua sendo a autoridade. Reverter e trocar
`readTable` de volta — provado ao vivo em 24s.


## v3.128 — 2026-08-13

### O comparador do log de auditoria aceita as DUAS formas de registro que o banco grava

Um registro de auditoria carrega o instante do evento em `ts` OU em `at`, e as duas formas sao
legitimas e estao gravadas hoje:

| Forma | Quem grava | Campos |
|---|---|---|
| A | `appendAudit()` no navegador e `public._bolao_audit()` | `ts, action, admin, detail` |
| B | `public.cdb_apply_operator_mutation()` | `type, actor, at, clientRef, payload, source` |

Medido na producao em 2026-08-13: o cdb2026 tem 42 registros, 28 da forma A e 14 da forma B;
br2026 e copa2026 tem 7 e 19, so da forma A. Nenhum registro traz os dois campos.

O merge lia apenas `.ts`. Isso produzia DOIS defeitos com a mesma raiz:

1. **A chave do Map.** `auditMap.set(entry.ts, entry)` com `ts` indefinido faz TODOS os registros
   da forma B colapsarem numa unica entrada `undefined`. Na producao do cdb2026 isso reduzia 42
   registros a 29 — treze registros de auditoria desapareciam do log em toda carga.
2. **O sort.** `b.ts.localeCompare(a.ts)` estoura quando `b` nao tem `ts`. Nao estourava sempre:
   depende de ONDE o registro sem data cai no array que o V8 ordena. Varrendo todas as posicoes,
   estourava em n-1 de n — a unica posicao que sobrevivia era exatamente a que a producao tinha,
   que e por isso que a rota legada parecia sadia e o canary da rota normalizada nao.

Correcao: dois acessores minusculos, identicos nos tres apps para que nao voltem a divergir.
`auditStamp()` le `ts` ou `at` e devolve `""` quando nao ha instante — um registro sem data nunca
e o mais novo, e nenhum instante e inventado para ele. `auditKey()` deduplica por
`(instante, clientRef)`: o `at` do servidor tem resolucao de segundo inteiro e dez dos catorze
registros dividem apenas DOIS instantes, entao o instante sozinho nao identifica o evento. A forma
A nao tem `clientRef`, logo para ela a chave continua sendo exatamente o instante — comportamento
inalterado. Resultado medido contra a producao: cdb2026 passa de 29 para **42/42** registros
preservados; copa2026 e br2026 seguem em 19/19 e 7/7.

O painel de auditoria do admin lia `entry.action.replace(...)` sem guarda. Com o merge corrigido
os 14 registros da forma B passam a CHEGAR ate ele, e a forma B nao tem `action` — a correcao do
comparador teria trocado um estouro por outro. O renderizador agora aceita `action`/`type` e
`detail`/`payload`, e mostra "—" quando nao ha instante.


### O que NAO mudou

A rota de leitura continua `bolao_state_public`. Este release muda comportamento de comparador, e
nada mais — o merge de entradas (`updatedAt || createdAt`) esta byte a byte identico ao anterior e
foi reexercitado contra a matriz de estado velho/novo. Scoring intocado, as tres auditorias passam.


## v3.127 — 2026-08-13

### READ_CUTOVER — a leitura passa a vir do modelo normalizado

`readTable` sai de `bolao_state_public` e passa para `bolao_state_normalized_public`.

O documento antigo era sanitizado por SUBTRACAO: removia quatro campos de pagamento e deixava
passar todo o resto, entao tudo que foi acrescentado depois virou publico por padrao — inclusive
`auditLog` (ip, userAgent, platform, screen) e `entries[].diagnostics` (userAgent, timezone,
viewport). A superficie nova NOMEIA cada campo que emite, entao o padrao se inverte: campo novo e
privado ate alguem publica-lo de proposito. Esses dois saem do contrato publico.

Equivalencia verificada folha a folha contra a saida legada real: 0 BUG e 0 UNKNOWN nos tres
produtos. Selo de pago identico. `deletedIds` identico como conjunto.

**A ESCRITA NAO MUDOU.** O documento legado continua sendo a autoridade de escrita. O modelo
normalizado recebe espelhos atomicos na MESMA transacao — palpite salvo, cutoff de fase, kickoff e
topologia — provados contra re-drift executando as operacoes reais de sync e save num banco
descartavel. Reverter e trocar `readTable` de volta.

## v3.126 — 2026-08-13 — o comprovante identifica a VERSÃO gravada, não a entrada

A identidade era `entry-saved-confirmation:<entryId>:v1` — derivada só da entrada. Isso resolvia a
tempestade (salvar dez vezes = um aviso) e criava um problema pior do outro lado: o **primeiro**
comprovante aceito suprimia **todos** os futuros. O participante corrigiria um palpite dias depois,
salvaria, e nunca mais receberia recibo de nada.

Um comprovante confirma um **estado gravado**, não uma entrada e não um clique. A identidade passa
a ser `entrada + hash canônico do conteúdo efetivamente persistido`.

    A salvo → 1     A de novo → 0     recarregar+salvar A → 0     rerodar consumidor → 0
    B (materialmente diferente) → 1   B de novo → 0               C → 1

**A supressão existia em duas camadas, não uma.** A `business_key` de `notification_deliveries`
também era constante e teria feito exatamente a mesma coisa uma camada abaixo (`JA_ENTREGUE` para
sempre). Ela passa a carregar a versão.

**Isso sozinho quebraria o disjuntor de 45 minutos.** Ele compara `business_key <> p_business_key`
para pegar "mesma pessoa, notificações diferentes, minutos atrás". Com a chave variando por versão,
salvar A e depois B em dez minutos pareceria anomalia e **B seria bloqueado** — o disjuntor caçaria
justamente o comportamento que este patch veio permitir. Por isso a coluna `family`: o disjuntor
compara família. Convite + correção + reenvio continuam se acusando; duas versões do mesmo
comprovante, não. `p_family` tem default `p_business_key`, então Powerball e BR2026 seguem
idênticos — verificado, `DB_RECIPIENT_EVENT_UNIQUENESS = PASS`.

**Canonicalização por lista de PERMISSÃO** (`matches`, `qualified`), não de proibição: campo
transitório que apareça amanhã fica de fora por construção, e token/endereço/PII nunca entram
porque nunca são selecionados. O hash sai de `jsonb`, que já ordena chaves, descarta espaço em
branco e normaliza números — mesma previsão em outra ordem de propriedades dá o mesmo hash.

`cdb_picks_version()` é **uma definição só**, chamada pelo produtor e exercitada diretamente pelo
teste. Não é uma reimplementação que possa divergir — foi assim que dois gates deste projeto
passaram a concordar com o próprio erro.

**Sem evento para save que não gravou nada:** os ramos `identico`/`idempotente` retornam antes do
UPDATE e antes do insert. O e-mail confirma estado novo, não botão apertado.

    IDENTICAL_SAVE_EMAIL = 0        NEW_VERSION_EMAIL = 1
    DUPLICATE_VERSION_EMAIL = 0     CONCURRENT_VERSION_DUPLICATE = 0

39 verificações com transporte falso, nenhuma chamada real ao provedor. **O teste não faz saves
reais de propósito:** um save real cria evento de produção, que o consumidor agendado entregaria
de verdade mais tarde — o teste plantaria um e-mail com atraso.

## v3.125 — 2026-08-12 — o resultado da final rotula as DUAS posições

A tela derivava campeão e vice corretamente, mas só o vice tinha rótulo:

    Palmeiras — VICE-CAMPEÃO: Cruzeiro

O primeiro nome aparecia solto. A posição dele ficava implícita na ORDEM, e ordem não é rótulo:
quem lê não tem como saber se "Palmeiras" é o campeão ou apenas o time da esquerda. Agora:

    🏆 CAMPEÃO: Palmeiras · 🥈 VICE-CAMPEÃO: Cruzeiro

Mudança só de exibição — nenhuma derivação, scoring ou regra de torneio foi tocada. O cabeçalho
da seção deixou de ser "CAMPEÃO" e passou a "RESULTADO DA FINAL": com as duas posições rotuladas
na linha, repetir "CAMPEÃO" acima era eco e sugeria que a seção tratava só do campeão. Continua
sem terceiro e sem quarto lugar — a Copa do Brasil não tem disputa de 3º.

Os emojis são `aria-hidden`; o significado está no texto, para leitor de tela ouvir
"CAMPEÃO: Palmeiras". Cada posição é um `.podio-slot` `inline-flex`, então o wrap que já existia
em `.tie-locked-score` passa a quebrar ENTRE as duas posições em vez de entre rótulo e time.
Nenhuma media query nova; nenhum componente novo.

**O gate anterior não conseguia ver este defeito.** Ele afirmava `/CAMPEÃO/.test(texto)` — e
"VICE-CAMPEÃO" contém "CAMPEÃO", então a asserção ficava verde com apenas o vice rotulado. As
verificações agora leem o DOM por posição, com rótulo e clube separados:

    CHAMPION_LABEL_VISIBLE = PASS      CHAMPION_TEAM_CORRECT = PASS
    RUNNER_UP_LABEL_VISIBLE = PASS     RUNNER_UP_TEAM_CORRECT = PASS
    THIRD_PLACE_PRESENT = NO           PODIUM_SLOT_COUNT = 2

Provado por mutação: revertendo o rendering para o formato antigo, as seis falham. `test_bracket_
browser.mjs` 32/32, incluindo layout responsivo a 320/414/768px.

## v3.124 — 2026-08-12 — o comprovante de entrada salva sai do servidor, não do navegador

O comprovante saía de `queueReceipt()` -> `sendReceipt()` -> EmailJS, com
`to_email: entry.participantEmail`. Esse caminho dependia de o navegador conhecer o endereço do
participante, e ele não conhece mais: `cdb_my_entry` devolve `id`, `entryName`, `picks` e
`updatedAt`, e nada além disso. A omissão é a correção de PII deste incidente — reexpor o
endereço para o cliente poder endereçar o e-mail desfaria exatamente o que foi consertado.

Havia também um defeito meu: o ramo seguro de `saveEntry` retorna antes de `queueReceipt(entry)`,
então nenhum participante recebia comprovante desde que o caminho seguro entrou. A correção não é
reabrir o caminho antigo; é trocar o remetente de lado.

    save seguro -> evento durável (MESMA transação) -> consumidor confiável -> 1 chamada -> liquidação

- **O evento nasce dentro de `cdb_save_my_picks`**, depois do UPDATE. Outbox transacional de
  verdade: ou o palpite e a obrigação de avisar valem juntos, ou nenhum dos dois. Não existe a
  janela em que o palpite gravou e o aviso se perdeu. Save que falha não deixa evento nenhum.
- **A chave de idempotência deriva da ENTRADA**, não do relógio:
  `cdb2026:entry-saved-confirmation:<entryId>:v1`. Salvar dez vezes é um aviso. Chave com
  timestamp faria de cada retry uma notificação nova — foi assim que o operador recebeu quatro
  e-mails em 45 minutos em 2026-08-12.
- **O payload não carrega endereço**, só o `entryId`. Quem traduz é
  `cdb_confirmation_recipient()`, que só devolve endereço se existir permissão nominal para
  aquela entrada. O portão está no banco: o consumidor é estruturalmente incapaz de alcançar
  outro participante — não por disciplina, por ausência de caminho.
- **A permissão se consome** na primeira entrega aceita. Somada ao `UNIQUE(app, business_key,
  recipient_hash, generation)` de `notification_deliveries` e ao disjuntor de 45 minutos, o teto
  de e-mails que este caminho pode produzir é UM.

O `EMAIL_KILL_SWITCH` continua ATIVO e continua valendo para convite, correção, reenvio, link
novo e broadcast. O comprovante passa por exceção NOMINAL, não categórica: vale para uma entrada
nomeada, uma vez.

Prova com transporte falso (30 verificações, nenhuma chamada real ao provedor): caminho feliz com
exatamente 1 chamada; consumidor rerodado com 0; save repetido com 0; save que falha com 0;
entrada de outro participante com 0 e endereço não devolvido; sem permissão com 0. O teste roda
sob tipo de evento e chave de negócio de canário, para não consumir a única entrega real que
existe para validar.

**Nada de scoring, bracket ou regra de torneio foi tocado.** Auditorias das três aplicações
passam.

## v3.123 — 2026-08-10 — CDB2026 passa a usar de verdade o store ao vivo compartilhado

Mesmo defeito do BR2026: `football_live_store.js` era carregado, testado e nunca instanciado. O
CDB mantinha sua própria hierarquia de fontes (`fetchLiveFromGateway` + fallback de snapshot),
seu próprio carimbo `_liveObservedAt` e sua própria `_liveSource`.

Agora `initLiveStore()` instancia o store compartilhado, que resolve gateway → snapshot,
monotonicidade de observação e proteção de estado terminal. `fetchEspnCandidates()` lê a
observação do store em vez de buscar; `publishLiveHealth()` projeta o estado do store; o
`setInterval` local de 60s deu lugar à cadência adaptativa do store, que tem singleton de timer,
backoff limitado e guarda contra reagendamento depois de `stop()`.

**Estado de torneio não foi tocado.** Sorteio oficial, topologia do chaveamento, entradas,
palpites, pagamentos e estado de pago não passam pelo store — ele só conhece observação de
partida. O diff não altera nenhuma linha relacionada a esses campos.

`ACTIVE_APPS_USING_SHARED_LIVE_STORE = 2 de 2`.

## v3.122 — 2026-08-10 — Cache persistido passa a ser tratado como entrada não confiável

O cliente validava `schemaVersion === 1` e `matches !== null`, e aceitava qualquer coisa dentro
de `matches`. Esse número prova apenas que alguém escreveu 1 — e o conteúdo do cache do gateway
é dado persistido, potencialmente gravado por outro caminho e lido muito depois de escrito.

Medido no código anterior, com um payload envenenado de `schemaVersion: 1`, o store devolvia
estado `LIVE_CRITICAL_STALE` e expunha à tela um objeto arbitrário como partida ao vivo —
`completed: "talvez"`, `homeScore: -999`, `statusName` sendo um objeto. Agora o mesmo payload
produz `SOURCE_UNAVAILABLE` com `CACHE_INVALIDO:PARTIDA_INVALIDA[0]: completed nao booleano`.

`validateGatewayBody()` no módulo compartilhado valida versão de schema, competição, forma do
array, id presente e único, `state` dentro do contrato, tipos de `completed`/`postponed`/
`statusName`, faixa de placar e `observedAt` parseável. Cache inválido é rejeitado e provoca
fallback seguro — **nunca** é convertido numa lista vazia de partidas, porque lista vazia
significa "sabemos que não há jogo", afirmação forte e falsa nesse caso. `matches: null` segue
válido: é a fonte declarando que não sabe.

Gate novo `test_cache_poisoning.mjs` (CACHE_POISON_REJECTED): 28 asserções, 23 payloads
envenenados distintos, mais a verificação ponta a ponta pelo store.

Enquanto a escrita anônima em `live_sports_cache` não estiver negada no banco, esta validação é
a barreira no cliente.

## v3.121 — 2026-08-10 — Os arquivos compartilhados estavam fora do cache-bust

Os cinco arquivos locais de cada app (`css/styles.css`, `js/config.js`, `js/data.js`,
`js/i18n.js`, `js/app.js`) recebiam `?v=<hash>`. Os **onze compartilhados** — os três módulos JS
e os oito CSS em `../shared/` — não recebiam nada, e nem sequer entravam no cálculo do hash.

O efeito prático era sério: a correção do `football_live_store.js` publicada horas antes
(FINAL não regride para AO VIVO, `stop()` que realmente para) **não chegaria** a nenhum navegador
que já tivesse o arquivo em cache. Correção commitada, deployada, e invisível no cliente.

Agora os onze entram no hash e recebem tag. Uma mudança em qualquer módulo compartilhado muda o
tag dos três apps — que é a semântica correta, já que os três o consomem. O bot
`sync_version.yml` já chamava exatamente este módulo, então passa a cobrir os compartilhados sem
alteração no workflow.

Gates novos em `cachebust.integration.test.mjs`: `SHARED_ASSET_CHANGE_INVALIDATES_CACHE` (mexer
só num módulo compartilhado tem de mudar o tag e reescrever o HTML) e uma guarda contra
regressão por omissão, que varre os três `index.html` reais e falha se qualquer referência a
`../shared/` estiver sem `?v=`. Provado falhando contra o estado anterior.

## v3.120 — 2026-08-10 — FootballLiveStore: FINAL voltava a AO VIVO, e stop() não parava

Dois defeitos de corrida/ordem no módulo compartilhado, ambos reproduzidos antes da correção.

**FINAL regredia.** `ingest()` aceitava qualquer observação estritamente mais nova. O comentário
no código argumentava que a regra de timestamp bastava — mas ela só protege contra resposta
ATRASADA. O caso real é o oposto: o upstream declara FINAL às 22h05 e, numa observação mais NOVA
às 22h06, volta a declarar `in`. Medido no código antigo: FINAL → LIVE_CRITICAL_STALE, e
FINAL → PRE virava NO_LIVE_MATCH. O hero voltava a dizer AO VIVO num jogo encerrado.
Agora o ciclo de vida terminal por partida não regride, enquanto correção de placar pós-jogo
continua sendo aceita — o fato muda, o ciclo não.

**stop() não parava.** `start()` fazia `refresh().then(schedule)`. Um `stop()` durante o refresh
em voo era ignorado pelo `.then`, que agendava um timer novo depois. Medido: `timers=1` após
stop. Cada start/stop de rerender deixava um laço órfão polindo para sempre. Agora `schedule()` e
o tick verificam `started`, e `stop()` também zera os listeners.

Gate novo `bolao/shared/scripts/test_live_store_lifecycle.mjs` (STOP_DURING_INFLIGHT_REFRESH,
TERMINAL_STATE_NON_REGRESSION) — 8 asserções, provadas falhando 5/8 contra o código antigo.

## v3.119 — 2026-08-10 — Todo `<thead>` da plataforma estava corrompido

Auditoria independente apontou um `<th scope="col"ead>` no repositório. Eram **22**, nos três
apps — e não sobrou nenhum `<thead>` válido: a contagem de `</thead>` batia exatamente com a de
tags corrompidas em cada arquivo.

A causa foi um replace em massa de `<th` para `<th scope="col"`, feito para satisfazer o gate de
acessibilidade, que casou também dentro de `<thead>`. O gate de acessibilidade continuou verde
porque todo `<th>` de fato tinha `scope` — inclusive o que não era um `<th>`. Os validadores de
HTML estático também não viam nada, porque essas tabelas (recibos, ranking, palpites) são montadas
em template literals dentro de `js/app.js`.

Correção: as 22 ocorrências viraram `<thead>` de novo, restaurando o balanceamento exato com os
`</thead>` existentes. Novo gate `bolao/scripts/audit_html_table_structure.mjs` valida o HTML
**gerado**, não só os arquivos `.html`: detecta lixo colado após valor de atributo, exige
balanceamento de `<thead>`/`<tbody>`/`<table>`, mantém a exigência de `scope` em todo `<th>` e
falha se parar de encontrar tabelas (um gate que perde cobertura é falso-verde). Provado contra o
código antigo antes de entrar na suíte. Entrou em `npm run test:node`.

## v3.118 — 2026-08-09 — Gravação remota que não acontece deixa de parecer sucesso

O Eduardo registrou a data do sorteio da CBF pelo painel admin do CDB2026 e a tela confirmou.
Horas depois, o estado canônico no Supabase seguia com `officialDraw: null` — a alteração nunca
saiu do navegador dele, e **nada na interface disse isso**.

Duas falhas independentes, do mesmo formato — silêncio num caminho de gravação:

1. **Caso PULADO não era tratado.** `saveRemoteState()` devolve `{ok:false, skipped:true}` quando
   a gravação remota é bloqueada (isolamento de teste) ou desligada. Isso **resolve** a promessa;
   o chamador só tinha `.catch()`, então o caso passava direto e a tela mostrava "salvo".
2. **BR2026 estava pior:** `.catch(() => {})` engolia até erro real, e `saveRemoteState()` não
   checava `r.ok` — um 401/403 do RLS era tratado como sucesso. A correção equivalente existia no
   CDB2026 desde a auditoria de 2026-08 (AUDIT-04) e nunca foi propagada. É o app que movimenta
   pagamento.

Agora os dois casos são visíveis, com mensagens distintas: `syncBlocked` ("salvo neste dispositivo,
mas NÃO sincronizado — ninguém mais vai ver") e `syncFailed`.

**Bônus de diagnóstico:** o upsert passou a gravar `updated_at`. A coluna existia e o app nunca a
escrevia, então ficava congelada na criação da linha — durante este próprio incidente ela dizia
14/07 enquanto o conteúdo tinha dados de 01/08, e a única pergunta que importava ("quando o estado
canônico mudou pela última vez?") não tinha resposta confiável.

O portão de isolamento de produção continua fail-closed: a correção torna o bloqueio **visível**,
nunca mais permissivo.

**Gate permanente:** `bolao/scripts/audit_remote_write_visibility.mjs` (13 checagens), incluindo o
registro explícito de por que a Copa2026 (arquivada) fica de fora — e uma assertiva que falha se
ela deixar de estar arquivada, para a exceção não sobreviver ao motivo dela.

## v3.116 — 2026-08-09 — Relógio ao vivo: dado velho congela o minuto, nunca o apaga

Print de produção do Eduardo: card do Cruzeiro 1 × 1 Mirassol marcado **AO VIVO**, feed de lances
com 48', 27', 26' — e no centro, onde deveria estar o minuto, "Atualização pendente". A tela sabia
que o jogo estava ao vivo, sabia o placar, sabia os lances, e mesmo assim não dizia o minuto que
ela própria acabara de exibir no feed.

**Causa raiz:** uma correção anterior passando do ponto. O problema original era o relógio disparar
sozinho (interpolar minutos com o relógio local depois que a fonte parava de atualizar). A correção
capou a interpolação — certo — e, passado o teto, **substituiu o relógio inteiro** pela mensagem de
atraso — errado.

São três perguntas diferentes que o código tratava como uma:

- a partida está ao vivo? → a **fonte declara**; não expira com o tempo
- qual o último minuto confirmado? → **fato observado**; também não expira
- há quanto tempo não observamos a fonte? → só **isto** envelhece

"Não sei se ainda é 48'" nunca justificou apagar "a última confirmação foi 48'".

**Correção:** a decisão passou para `bolao/shared/js/live_clock.js` — uma semântica só para os três
apps, com estados explícitos (`LIVE_FRESH`, `LIVE_STALE`, `HALFTIME`, `PENALTIES`, `FINAL`,
`UNKNOWN`). Passado o teto, o minuto **congela no último confirmado** e continua visível; o atraso
vira uma linha secundária discreta abaixo. `UNKNOWN` — a mensagem genérica sozinha — ficou
reservado ao único caso em que ela é honesta: sem minuto confirmado E sem estado declarado.

O relógio local continua proibido de inventar minuto: 15 minutos locais depois de um 48' confirmado
seguem mostrando 48', nunca 63'.

**Gates permanentes (as duas metades, porque uma só não pega este bug):**
- `bolao/scripts/audit_live_clock_semantics.mjs` — 22 checagens: matriz de estados, fronteira exata
  do limiar (teto−1s / teto / teto+1s), intervalo e pênaltis sobrevivendo a dado velho, e a
  reprodução literal do print.
- `bolao/scripts/audit_live_card_dom.mjs` — 54 checagens em navegador real, com snapshot sintético
  interceptado (sem rede, sem gancho de teste em código de produção): o pipeline inteiro, de parse
  a render.

## v3.117 — 2026-08-09 — Separação estrutural entre nome do time e porcentagem

No mesmo print, o rótulo lia "Cru... 16%" com o número quase encostado nas reticências. A separação
vinha só de um espaço no TEXTO — e espaço em texto é a primeira coisa que some quando o nome é
truncado por `text-overflow: ellipsis`, porque as reticências substituem justamente os últimos
caracteres. A separação desaparecia exatamente nos segmentos estreitos, que são os que mais
precisam dela.

Agora quem separa é o `gap` do flex container: não pode ser truncado, não depende do conteúdo, vale
igual em todos os segmentos. O espaço no texto continua no markup apenas para o texto acessível.

Medido em navegador real em 320/375/390/430/899/900/901/1024px: separação ≥ 4px em todo segmento,
porcentagem nunca cortada, todas as barras com a mesma altura, zero overflow horizontal.

## v3.115 — 2026-08-09 — Contador regressivo: fim da célula órfã no mobile

No print do iPhone do Eduardo o contador do próximo jogo aparecia como "00 H" e "12 MIN" numa
linha e **"59 S" sozinho embaixo**, ocupando a região central do card onde deveria estar o placar.

**Causa raiz:** `.count-grid` tinha `grid-template-columns: repeat(2, 1fr)` no mobile — override
local que a Copa (referência visual canônica) nunca teve; ela mantém 4 colunas em qualquer largura.
Com 4 células (D/H/M/S) duas colunas dão 2×2 e parecem propositais. Mas a célula de DIAS some
quando falta menos de um dia: sobram 3, e 3 em duas colunas viram 2 + 1 órfã. **O layout quebrava
exatamente quando o contador mais importa — perto do jogo**, que é por que ninguém tinha visto
antes.

**Correção:** `grid-auto-flow: column` + `grid-auto-columns: 1fr` — o grid passa a ter exatamente
tantas colunas quantas células existirem, sempre numa linha só, com larguras iguais. Fica melhor
que os 4 fixos da Copa, que deixariam um slot vazio quando há 3 células. Medido em Chromium: 320,
390, 414, 768 e 1280px, uma linha em todos, sem estouro de texto.

**Gate permanente:** `bolao/scripts/audit_countdown_layout.mjs` mede quantas LINHAS as células
realmente ocupam, em vez de conferir o CSS — assim pega qualquer regressão futura,
independentemente de como venha escrita. Validado por mutação: reintroduzindo `repeat(2, 1fr)`,
falha com "contador quebrado em 2 linhas (3 células)".

## v3.114 — 2026-08-09 — Barra de probabilidade: espessura uniforme em toda a plataforma

O Eduardo mandou um print do iPhone com barras de altura visivelmente diferente **na mesma tela**.
Medido em Chromium a 390px: 30px, 31px, 44px e 56px — e o mesmo jogo (Bahia×Vasco) renderizava
44px numa seção e 56px em outra.

**Causa raiz:** o limiar que decide manter o nome do time é PERCENTUAL (`pct >= 12`), mas o que
decide se o rótulo CABE é PIXEL. Um segmento de 17% num viewport de 390px tem ~56px — não cabe
"Vasco da Gam… 17%". Com `white-space: normal` no mobile, o rótulo quebrava em três linhas e
esticava a linha inteira, porque `.prob-bars` estava em `height: auto`. Como a largura vem da
probabilidade, cada partida esticava um tanto diferente. A espessura desigual era **sintoma de um
limiar medido na unidade errada**, não um problema de altura.

**Correção:** nome e porcentagem viraram elementos separados (`.prob-bar__name` / `.prob-bar__pct`).
A porcentagem tem `flex: none` e nunca encolhe nem quebra; o nome tem `min-width: 0` e encolhe com
reticências até sumir. Com isso o rótulo não pode mais crescer em altura, e a altura voltou a ser
FIXA no mobile — resolvendo o dilema que a quebra de linha da Fase 7 tentava resolver, sem
reintroduzir o corte de texto que a motivou.

Nada de scoring, regra de torneio ou probabilidade foi tocado — só a montagem do rótulo e o CSS.

**Gate permanente:** `bolao/scripts/audit_prob_bar_geometry.mjs` mede os 3 apps em 3 viewports e
trava DUAS propriedades ao mesmo tempo — toda barra com a mesma altura E a porcentagem nunca
cortada. Travar só a altura deixaria passar a "correção" preguiçosa de esconder o rótulo de todo
mundo, que também igualaria as alturas e seria uma piora.

## v3.113 — 2026-08-09 — Relógio ao vivo fail-closed: número congelado deixa de parecer ao vivo

O teto de interpolação já impedia o relógio de disparar quando o dado ficava velho. Mas **capar não
é o mesmo que ser honesto**: passado o teto, a tela continuava exibindo um minuto congelado que
*parece* ao vivo — e era exatamente esse o sintoma relatado ("relógio parado").

Agora, quando a observação é velha demais para PROVAR o minuto atual, a tela diz
**"Atualização pendente"** em vez de um número inventado.

Intervalo, pênaltis e relógio pausado continuam sendo exibidos mesmo com dado velho: são estados
DECLARADOS pela fonte, não valores que o tempo invalida. A distinção importa — tratá-los como
"stale" esconderia informação verdadeira.

Matriz de testes determinística nos dois apps: 45' do 1º tempo · intervalo com dado velho · 2º
tempo · 90' com dado fresco · pausado congela sem virar stale · fail-closed acima do teto · logo
abaixo do teto ainda mostra o relógio (não é agressivo demais) · pênaltis preservados.

## v3.112 — 2026-08-08 — O relógio ao vivo congelava PORQUE o poll estava funcionando

Eduardo, com print: *"Relógio e placar ainda estáticos, isso estava funcionando 100% na cdb essa
semana porém quebrou novamente."*

O modelo de relógio foi escrito quando o navegador falava DIRETO com a ESPN. Ali "buscar" e
"observar" eram o mesmo instante, então ancorar a interpolação na hora do fetch estava certo. Depois
da migração o navegador passou a ler um snapshot que pode ter sido gerado minutos antes — e a
premissa deixou de valer sem que uma linha do relógio mudasse.

A consequência é contraintuitiva: buscando o MESMO snapshot duas vezes, `clockSeconds` não muda.
Com a âncora na hora do fetch, `detectClockPaused()` comparava 60 s de tempo real contra 0 s de
relógio e concluía — coerentemente — que o jogo estava PARADO. Aí `liveClockDisplay()` parava de
interpolar. **O relógio congelava exatamente porque o poll estava funcionando.**

Correção: ancorar em `observedAt`, que é o `generatedAt` do snapshot. Dois polls do mesmo snapshot
passam a dar o mesmo instante de observação — `realElapsed` é 0, nada é declarado pausado, e o
relógio corre continuamente a partir da observação real. O teto de interpolação continua impedindo
que um snapshot velho faça o relógio disparar.

`bolao/scripts/audit_live_clock.test.mjs` (10 checagens) cobre os dois apps e, principalmente,
garante que a correção NÃO cegou a detecção real de intervalo/paralisação.

## v3.111 — 2026-08-08 — Relógio, placar e lances ao vivo voltam a atualizar sozinhos

Eduardo, com jogo acontecendo: *"o hero ao vivo tá com o relógio parado e o placar não atualiza
automaticamente e nem os lances do jogo aparecem (gol cartão substituição), isso tudo existia e
funcionava"*.

**TRÊS sintomas, UMA causa.** Antes da migração da ESPN o navegador chamava a API da ESPN, que manda
`cache-control: max-age=1`. Depois da migração ele passou a ler um arquivo estático servido pelo
GitHub Pages com `cache-control: max-age=600`. O laço de poll continuou rodando a cada 60 s — e
relendo a MESMA cópia em cache por até dez minutos.

Por isso o relógio congelava, o placar ficava velho, e os lances não apareciam: eles estavam no
snapshot mais novo que o navegador simplesmente não buscava.

O dado sempre esteve correto — o normalizador preserva `details` (gol, cartão, jogador, minuto),
verificado no arquivo real. Faltava o navegador chegar até ele.

Os fetches de snapshot passam a usar `cache: "no-cache"` (revalidar), e não `no-store`: o arquivo
tem ~900 KB e só muda quando o cron commita, então revalidar devolve 304 barato na maioria dos
polls e 200 com dado novo quando há novidade.

`bolao/scripts/audit_live_freshness.test.mjs` (6 checagens) trava isso, com controle negativo: o
teste falha se alguém remover a revalidação. Existe porque o sintoma só aparece durante um jogo ao
vivo, em produção, depois de dez minutos — ninguém notaria a tempo de novo.

## v3.110 — 2026-08-08 — Campos de pênalti (trabalho aprovado que estava fora da main)

Encontrado pela reconstrução de requisitos do Batch 10, não por uma lista de tarefas: o commit
`b16d463` ("Implements Eduardo's explicit authorization") vivia só na branch
`football-operational-hardening`. Era **requisito aprovado, implementado, testado e nunca integrado**.

Importa agora: a Copa do Brasil é mata-mata, as quartas estão pendentes, e até este commit o admin
não tinha onde registrar o placar de pênaltis — só `qualifiedTeamId`. O código dizia literalmente
"CDB2026 has NO admin-enterable penalty-score field anywhere in its data model".

O desenho original foi preservado inteiro:

- `penaltiesHome`/`penaltiesAway`/`penaltiesWinnerTeamId` são **aditivos e opcionais**. Confronto
  travado antes desta versão resolve byte a byte igual (`penalties: null`).
- Sempre **chaveados por TIME** (teamA/teamB), nunca por mandante do jogo de volta — assim uma
  inversão de mando entre os jogos não pode trocar de quem é cada contagem. Mesma garantia de
  orientação que o agregado já tinha.
- Pênalti **NUNCA entra no agregado**. São campos irmãos, e há teste específico para o modo de falha
  que isso evita: mostrar "6×5" em vez de "agregado 1×1 + pênaltis 5×4".
- No admin, os campos só aparecem quando o agregado está empatado, e um placar de pênaltis que
  discorda do vencedor escolhido é **recusado**, não salvo em silêncio.

`test_penalty_fields.mjs` (10 checagens) entrou em `test:node` e no `verify`.

## v3.109 — 2026-08-08 — `<th scope="col">` em todas as tabelas renderizadas

Cabeçalho de tabela sem `scope` deixa o leitor de tela sem a associação entre célula e cabeçalho:
numa tabela de ranking ou classificação, a pessoa ouve os números sem saber de que coluna são.

Encontrado pela suíte de acessibilidade dos quatro apps — e vale registrar COMO: a tabela do
ranking ao vivo do BR2026 só existe no DOM quando há jogo ao vivo, e não havia jogo ao vivo em
lugar nenhum porque o snapshot da ESPN estava congelado. Assim que o snapshot voltou a ser
publicado, a tabela apareceu e o defeito com ela. Um bug estava escondendo o outro.

Todas as tabelas destes apps têm cabeçalho só na primeira linha (nenhuma tem cabeçalho de linha),
então `scope="col"` é o valor correto em todas.

## v3.108 — 2026-08-08 — Invariantes de estado: nenhum campo de topo se perde no merge

**Classe de defeito com histórico, não precaução teórica.** O mesmo erro apareceu QUATRO vezes no
CDB2026: o objeto devolvido por `mergeStates()` era montado ENUMERANDO campos, então um campo novo,
ausente da lista, era descartado em silêncio a cada merge — flags de `espnSync` (AUDIT-01),
`cutoffOffsetMs`, e `officialDraw` duas vezes. Nada falhava; o dado evaporava.

Copa2026 e BR2026 nunca tinham sido auditados para isso e tinham exatamente a mesma forma de código.
A base do retorno passa a ser um SPREAD das duas entradas. Todos os campos conhecidos continuam
resolvidos explicitamente e sobrescrevem o spread, então o comportamento de tudo que existe hoje é
IDÊNTICO — o spread só decide o destino de campo que ninguém enumerou.

`bolao/scripts/audit_state_invariants.mjs` (18 checagens, nos três apps) prova a PROPRIEDADE, não a
lista: inventa um campo de topo que o código não conhece e exige que ele sobreviva. Também executa a
matriz de autoridade que antes só existia como comentário — `paid` any-true-wins, `deletedIds` união
(exclusão nunca ressuscita), `cutoffAt` sempre o mais tarde, `officialDraw`/`topology`/
`cutoffOffsetMs` por fase, flags "roda uma vez" por OR — e tem um teste de contrato que falha se
algum `mergeStates()` voltar a enumerar campos à mão.

## v3.107 — 2026-08-08 — Batch 4: progressão determinística quartas → semifinal → final

Fecha o Batch 4. As primitivas do motor (`bf331a5`) estavam prontas mas não ligadas; agora existem o
caminho de registro, a persistência provada, a UI honesta e a matriz de testes.

**Topologia é DADO OFICIAL, nunca convenção.** A Copa do Brasil tem UM sorteio (a partir das
quartas): semifinal e final não têm sorteio próprio, seus participantes são DERIVADOS dos
vencedores. Mas o mapeamento vencedor-de-QF → vaga-de-SF é publicação oficial da CBF, que ainda não
saiu. Por isso `register-bracket-topology` **exige** `slots` explícito e nunca deriva `qf-1×qf-2` /
`qf-3×qf-4` nem qualquer outra convenção — supor isso seria fabricar chaveamento oficial, a mesma
classe de erro que inventar confronto.

- **`register-bracket-topology`** (semifinal/final apenas): valida contra os confrontos que
  REALMENTE existem na fase predecessora e recusa (nunca conserta) topologia malformada, predecessor
  desconhecido, predecessor duplicado, auto-referência/ciclo, predecessor de fase errada
  (`TOPOLOGY_WRONG_PHASE`, código próprio) e topologia incompleta. Grava proveniência completa
  (autoridade CBF, fonte, ingestedAt/validatedAt, `topologyFingerprint`).
- **Idempotência e correção controlada**, mesmo contrato do Batch 3: registro idêntico (inclusive em
  ordem diferente) é no-op; registro diferente sobre topologia validada é REJEITADO, salvo correção
  com motivo E autorizador — que fica registrada com o fingerprint anterior.
- **Identidade derivada, nunca copiada.** Uma correção autorizada de resultado de quartas muda
  sozinha o participante da semifinal, e da semifinal muda sozinha o da final. Nenhum nome de clube é
  guardado na fase seguinte, então não existe identidade duplicada velha para limpar.
- **UI honesta.** Vaga não resolvida mostra a dependência ("Vencedor de Santos × Grêmio") ou "A
  definir"; novas chaves `winnerOfPrefix`, `toBeDefined` e `topologyUnpublished`. **Sem topologia
  registrada nenhum card de confronto futuro é desenhado** — a fase diz que o chaveamento oficial
  ainda não foi publicado.

**DEFEITO REAL ENCONTRADO E CORRIGIDO no caminho de persistência:** `applyMutationOverRemote()`
ainda montava o objeto de fase ENUMERANDO campos (`{cutoffAt, cutoffOffsetMs, ties}`) — a mesma
classe de regressão que o Batch 4 já tinha fechado em `mergeStates()`. Como a base ali é o remoto e
`officialDraw` não estava na lista, **qualquer mutação administrativa** (marcar um pagamento, travar
um confronto, em qualquer fase) apagava a proveniência do sorteio oficial das quartas, fazendo um
bracket legítimo voltar a parecer não-oficial e liberando o sanitizador contra ele. Agora é spread,
igual ao merge: `officialDraw`, `topology` e qualquer campo de fase futuro são carregados adiante.

`bolao/cdb2026/scripts/audit_bracket_progression.mjs` — 36 checagens, em `npm run test:node`:
topologia (ausente/válida/malformada/desconhecida/duplicada/circular/fase errada/incompleta/
re-registro/correção), resolução (nenhum, um, vários e todos os resultados; um e os dois lados da
semifinal; final resolvida e concluída), resultado incompleto, jogo adiado, classificação por
pênaltis, correção autorizada propagando pela cadeia, persistência `save → remoto → merge → reload`,
rótulo sem chave crua de tradução, e as não-regressões que protegem dinheiro: entradas, palpites,
pagamentos e pontuação intocados, e nenhuma identidade de time fabricada em nenhum caminho de falha.

Produção não muda: sem sorteio publicado e sem topologia registrada, quartas/semifinal/final seguem
vazias e o torneio segue em WAITING. Nenhuma topologia sintética foi injetada.

## v3.106 — 2026-08-07 — Centavos só quando existem de verdade

Eduardo: "os centavos continuam aparecendo, só deve aparecer no prêmio final".

`usd()` passa a omitir `.00` em valor inteiro e manter 2 casas só quando há centavo quebrado:

    $0 · $5 · $60 · $115 · $1,250        (inteiros, sem centavos)
    $80.50 · $11.50 · $1,250.50          (centavos reais preservados)

O prêmio final é exatamente o valor que cai em centavo quebrado (70% do pote), então "sumir com o
`.00`" atende o pedido sem inventar um formatador por contexto — que teria voltado a espalhar regra de
formatação pelo código, o problema que o Batch 5 resolveu.

É também o comportamento que a Copa tinha originalmente (`toFixed(2).replace(/\.00$/, "")`), agora
promovido a regra canônica dos três runtimes e coberto pelo teste de interop.

## v3.105 — 2026-08-07 — Símbolo dos valores volta a `$` (decisão revisada)

Eduardo, depois de ver o `US$ ` em produção: "agora mostra US$ ao invés de $ em todos os sites".
Decisão revisada — os **valores formatados** voltam a `$`: `$5.00`, `$1,250.00`, `$856M`.

Toda a infraestrutura do Batch 5 continua valendo: um formatador canônico por runtime, paridade
navegador/Node/Python garantida pelo teste de interop, e arredondamento half-up explícito. Só o
prefixo mudou — em UM lugar por runtime, que era exatamente o objetivo de centralizar.

**Divergência DELIBERADA, registrada a pedido dele:** a prose do i18n ("Valor: US$ 5 por entrada",
presente desde 2026-07-11) continua com `US$` e **sem centavos** — escolha explícita do Eduardo
("prose sem centavos, valores com"). Então numa mesma tela a frase diz `US$ 5` e o valor calculado
diz `$60.00`. Isto é intencional; não "unificar" por conta própria numa próxima passada.

Também revertida a linha de taxa de entrada do CDB2026 para prose (`Entrada: US$ 5.`) em vez da saída
do formatador — ela é frase, não valor calculado.

E corrigida uma inconsistência de espaçamento que existia antes de tudo isto: o Powerball mostrava
`US$10 cada` (sem espaço) contra `US$ 5 por entrada` dos três bolões. Agora `US$ 10 cada`.

Verificado em browser nos quatro apps: valores `$0.00`/`$856M`/`$140.00`, prose `US$ 5`/`US$ 10`,
nenhum `US$` sem espaço restante.

## v3.104 — 2026-08-07 — BATCH 3: ingestão do sorteio oficial da CBF (auditável, fail-closed)

**Caracterização da fonte primeiro** (documentada em `docs/bolao/CDB2026_CBF_INGESTION.md`):
`cbf.com.br/futebol-brasileiro/tabelas/copa-do-brasil/2026` responde 200 mas é casca — 82 KB sem
nenhum dado estruturado, sem nome de time, sem a palavra "quartas" (renderizado no cliente). A CBF
tem CMS Strapi em `cms.cbf.com.br/api/` que responde de verdade (menus, logo), porém **nenhuma**
coleção de competição existe: `campeonatos`, `partidas`, `jogos`, `tabelas`, `confrontos`, `chaves`
todas 404. E o sorteio ainda não aconteceu, então não há exemplar real de resposta para parsear.

Logo: das três opções da ordem de preferência, (1) e (2) não existem hoje. Escrever scraper contra
superfície não observável seria fragilidade especulativa só para chamar o batch de "automatizado".
Optado por **(3) ingestão controlada com validação estrita e proveniência**.

**Seam deliberado:** `normalizeCbfDraw()` é PURO e não sabe da origem dos pares (aceita array de
arrays, array de objetos ou mapa). Quando uma superfície estruturada estável da CBF existir, o fetcher
automático entrega os pares para ESTA MESMA função e todo o contrato continua valendo. É por isso que
a validação não vive dentro de um parser.

Garantias:
- Os 8 classificados vêm do **resultado das oitavas** (`qualifiedTeamId`), nunca de lista digitada.
  Oitavas incompletas ⇒ ingestão impossível.
- Exatamente 4 confrontos; cada classificado aparece **uma única vez**.
- **Ordenação canônica** ⇒ ids determinísticos e `bracketHash` estável: o mesmo bracket em
  formatação/ordem/lados diferentes dá o **mesmo** hash (a identidade é o conjunto, não a formatação).
- Recusa com código estável, sem nunca "consertar": `DRAW_PARTIAL`, `DRAW_EXTRA_TIES`,
  `TEAM_DUPLICATE`, `TEAM_UNKNOWN`, `TIE_INCOMPLETE`, `TIE_SELF_PAIR`, `SOURCE_MALFORMED`,
  `QUALIFIED_SET_INVALID`, `DRAW_INCOMPLETE_COVERAGE`.
- Falha ⇒ **nenhuma** mutação; o torneio segue em `WAITING_FOR_QUARTERFINAL_DRAW`.
- Re-ingestão idêntica sobre bracket travado ⇒ no-op. Diferente ⇒ recusada
  (`BRACKET_LOCKED_DIFFERENT`), salvo correção com `reason` **e** `authorizedBy` — que fica registrada
  em `officialDraw.correction` com o `previousBracketHash`.
- A ingestão não toca entradas, palpites, pagamentos nem outras fases.
- `register-official-draw` agora valida SEMPRE pelo normalizador: ingestão não pode burlar validação.

Testes: `scripts/audit_cbf_ingestion.mjs`, 23 checks cobrindo os 12 cenários pedidos, incluindo
contrato de que nada deriva o bracket da ESPN, de aleatoriedade ou do emparelhamento programático dos
classificados. O fixture do Batch 2 foi corrigido de 2 para 4 confrontos — 2 era irreal e o validador
novo passa a recusá-lo corretamente.

## v3.103 — 2026-08-07 — BATCH 2: ciclo de vida explícito do sorteio + proveniência oficial

Antes disto o "estado" do sorteio das quartas só existia IMPLICITAMENTE, espalhado em condições de
UI (`ties` vazio? `cutoffAt` nulo? o countdown apareceu?). Frágil de duas formas: não dava para
testar o estado, e duas telas podiam discordar sobre em que ponto do torneio estamos.

Agora existe uma derivação única, PURA e testável — a UI consome, nunca decide:

    WAITING_FOR_QUARTERFINAL_DRAW            sem data oficial marcada
    QUARTERFINAL_DRAW_SCHEDULED              data marcada no futuro -> contagem regressiva
    QUARTERFINAL_DRAW_AWAITING_PUBLICATION   data passou, CBF ainda não publicou
    QUARTERFINAL_DRAW_INGESTED               chegou, proveniência não validada -> NÃO é oficial
    QUARTERFINAL_BRACKET_LOCKED              proveniência validada -> bracket autoritativo

**Proveniência mínima e auditável** (`phases.quartas.officialDraw`): `authority` (sempre "CBF"),
`source`, `sourceUrl`, `scheduledAt`, `publishedAt`, `ingestedAt`, `validatedAt`, `validatedBy` e
`bracketHash`. Só campos com valor probatório — nada decorativo. `bracketHash` é a impressão digital
do conjunto de confrontos no momento da validação, então uma alteração posterior do bracket sem
correção controlada é detectável. Proveniência incompleta ou com autoridade diferente de CBF é
tratada como NÃO validada (fail closed).

Duas mutações administrativas novas:
- `set-draw-schedule` — marca só a DATA. Não cria confronto e não torna oficial (é o estado
  SCHEDULED). Fabricar par a partir de uma data seria inventar sorteio.
- `register-official-draw` — ÚNICO caminho que torna o bracket autoritativo. Exige o conjunto de
  confrontos E proveniência completa; rejeita bracket vazio ou confronto incompleto.

Registro manual segue suportado (`source: "manual-admin"`).

**Duas perguntas distintas, ambas preservadas:** `phaseDrawIsOfficial()` continua PERMISSIVO (aceita
também `cutoffAt`) porque é o gate do sanitizador e protege o cadastro manual que o admin já fazia;
`drawBracketIsLocked()` é ESTRITO e exige proveniência. Confundir as duas apagaria trabalho legítimo.

### Dois defeitos reais encontrados pelos próprios testes

1. **`mergeStates()` descartava `officialDraw`.** `phases[id]` é reconstruído campo a campo, não por
   spread, então o campo novo era perdido a CADA merge — o bracket oficial perderia a proveniência no
   próximo sync e voltaria a parecer não-oficial, destravando o sanitizador contra confrontos
   legítimos. Mesmo bug do AUDIT-01 (flags de espnSync) e do `cutoffOffsetMs`. Corrigido com
   precedência remoto-no-load / local-fora-do-load.
2. **A contagem regressiva do sorteio nunca aparecia.** O ramo novo só cobria `cutoffAt === null`; com
   o cutoff da fase ativa JÁ VENCIDO (oitavas encerradas — exatamente a situação real de espera pelo
   sorteio) o código caía em `diff <= 0` e ESCONDIA a caixa inteira. Precedência agora é explícita:
   prazo de palpite ABERTO vence; caso contrário mostra o estado do sorteio. **Achado por verificação
   em browser, não pelos testes unitários** — eles exercitavam a derivação, não a renderização.

Testes: `scripts/audit_draw_provenance.mjs`, 17 checks cobrindo os 13 cenários pedidos (sem
agendamento; agendado no futuro; expirado sem publicação; proveniência malformada em 9 variações;
ingerido sem validação; validado; registro manual; rejeição de bracket inválido; agendar não fabrica;
reload; merge; estado contaminado; compatibilidade com cutoff; interação com o sanitizador; nenhum
confronto fabricado — incluindo a ausência de `Math.random` no app). Verificado também em browser
real nos três estados visíveis.

## v3.102 — 2026-08-07 — BATCH 5: formato USD canônico `US$ X.XX`

Decisão de produto do Eduardo: o formato humano canônico é **`US$ X.XX`** (`US$ 5.00`,
`US$ 1,250.00`), e a UI não pode usar um formato enquanto o email do participante usa outro.

A plataforma tinha **quatro** formatos em produção para o mesmo tipo de valor: `US$5` (UI do
Powerball), `$1,250.00` (email do Powerball), `$5` (Copa, com `.00` removido — e a mesma lambda
**triplicada** no arquivo) e `$65`/`$0` (potes do CDB2026/BR2026/Copa, interpolação direta).

Formatador canônico novo, uma implementação por runtime porque não há build step neste repo:
`bolao/shared/js/money.js` (navegador), `bolao/shared/scripts/money.mjs` (Node/email),
`bolao/shared/scripts/money.py` (Python/email). As três são comparadas por
`bolao/shared/scripts/test_money_interop.mjs` contra a mesma tabela de valores — divergir faz a
suíte falhar.

**Duas divergências reais de arredondamento foram encontradas pelo próprio teste de interop:**
`5.005` dava `US$ 5.01` no JS (`Intl`) e `US$ 5.00` no Python (half-even); `1250` compacto dava
`US$ 1.3K` no JS e `US$ 1.2K` no Python. Nenhum default de linguagem é "o certo" para dinheiro — o
que importa é a plataforma concordar. O arredondamento para centavos agora é **explícito e half-up**
nos três runtimes (`Math.round` no positivo; `math.floor(x + 0.5)` no Python).

Escopo deliberado: **só dinheiro**. Nenhum `toLocaleString` de DATA foi tocado.

## v3.101 — 2026-08-07 — HOTFIX: remoto autoritativo no load (resíduo local imortal)

Eduardo, com a produção JÁ comprovadamente limpa: o navegador dele mostrava
"Próxima partida Bahia × Santos / Oitavas de Final", entradas "Participante A"/"Participante D" e
pote de **$65** (13 × $5, quando a produção tem 12 entradas).

Leitura read-only da produção no mesmo momento: **12 entradas reais**, **nenhum** confronto
Bahia × Santos em fase alguma, nenhum marcador de fixture, `meta.updatedAt` inalterado. O dado errado
estava **só no navegador dele**.

Por que sobrevivia — quatro coisas somadas:

1. `ties` era **UNIÃO** nas duas direções e ties **não têm tombstone**: confronto que só existia
   local era imortal, e o reparo do banco nunca alcançava o cliente.
2. O invariante de sorteio (`enforceDrawLifecycle`, v3.99) cobre **quartas**. Este fantasma estava
   nas **oitavas**, uma fase já oficial — fora do alcance dele por construção. Era exatamente a
   dívida registrada em `CDB2026_DRAW_LIFECYCLE.md` ("um tie fantasma numa fase já oficial ainda não
   pode ser apagado pelo remoto").
3. Entradas eram unidas por id, então entrada sintética só-local também era imortal — e a chave de
   `paid` dela inflava o pote.
4. O caminho de **save** reenviaria tudo isso de volta para a produção.

### Correção

No **LOAD** (único ponto onde um estado remoto foi de fato lido do Supabase) o remoto é a verdade:

- **Ties:** se o remoto tem a fase, o CONJUNTO de confrontos dela é o do remoto. Confronto só-local
  não é legítimo — é resíduo. Fase que o remoto **não** possui é preservada (proteção contra remoto
  parcial).
- **Entradas:** com `entryRosterFrozen`, nenhuma entrada nova é legítima, então o conjunto de
  entradas é o do remoto. **Não** vale com roster aberto — aí entrada local significa "ainda não
  sincronizou" e descartá-la perderia trabalho real.
- **`paid`:** chave órfã (entrada que não existe mais) é removida depois do merge de entradas.

Fora do load segue **união**, de propósito: no save, confronto que o admin acabou de cadastrar e
entrada recém-salva ainda não estão no remoto e não podem ser descartados.

Falha de rede nunca chega a este caminho, então indisponibilidade do Supabase não apaga nada.

Testes: `scripts/audit_remote_authoritative.mjs`, 11 checks — fantasma nas oitavas eliminado;
entradas sintéticas eliminadas; `paid` órfã removida; dado remoto legítimo intacto; `updatedAt` local
mais novo não ressuscita resíduo; **save preserva** confronto novo do admin e entrada não
sincronizada; roster ABERTO não descarta entrada local mas mantém autoridade sobre ties; fase ausente
no remoto não é apagada; e verificação de que só `loadRemoteState()` pede autoridade remota.

Validado em browser real semeando o sintoma exato: "Participante A" desaparece, entradas voltam ao
conjunto real, `paid` fica só com a chave real, o confronto fantasma sai das oitavas e o card
"Próxima partida" fica oculto — sem apagar nada legítimo.

## v3.100 — 2026-08-07 — Snapshot ESPN server-side + barras de probabilidade no card ao vivo

**1. Fim da dependência de ESPN no navegador.** `C.espn.scoreboardUrl` passa a ser
`data/espn-normalized.json` — snapshot NORMALIZADO gerado server-side por
`bolao/shared/scripts/espn_provider.py`. Mesma origem da página, então CORS deixa de existir como
classe de problema. A ESPN já nos bloqueou duas vezes (403 por user-agent e, depois, TLS nos runners
do GitHub).

- Adaptador `snapshotEventsToEspnShape()`: o snapshot é achatado, mas `autoSyncEspn()`,
  `autoSyncEspnResults()`, o card ao vivo e `extractMatchPlays()` já esperavam a forma crua da ESPN.
  Reconstruir a forma aqui troca a FONTE sem tocar em scoring, resultado armazenado, congelamento de
  roster ou invariante de sorteio das quartas.
- `fetchEspnEventSummary()` virou no-op documentada. Era a única fonte de SUBSTITUIÇÕES (`comp.details`
  só traz gols e cartões) e era uma chamada de navegador para a ESPN — a dependência que esta migração
  remove, e que a produção já não completava. Consequência aceita e registrada: no feed ao vivo
  aparecem gols e cartões, não substituições. Restaurá-las exige o provider buscar o summary por
  evento (fan-out N+1, fora de escopo hoje).
- `index.html`: `site.api.espn.com` removido do `connect-src` do CSP — o CSP agora impede
  reintrodução acidental.
- Forma inesperada no snapshot devolve `null` (melhor nada que lixo). `stale: true` NÃO é erro: dado
  velho conhecido é melhor que nenhum, e só emite aviso.

**2. Barras de probabilidade no card ao vivo.** Eduardo, 2026-08-07: "quando tem jogo ao vivo ... não
mostra as probabilidades igual da copa do mundo mostrava". `tieProbBarsHtml()` já existia mas era
chamada SÓ em `renderProbsSection()`; `renderLiveTieCard()` nunca a chamava, ao contrário da Copa.
Agora chama a MESMA função — um único resolvedor, nenhum cálculo novo, nenhuma segunda fonte de
verdade. São barras de AVANÇO NO CONFRONTO (modelo deste torneio), então não dependem do placar ao
vivo e não piscam a cada tick do relógio.

**3. Fixture obsoleta corrigida.** `routeCdb2026Espn()` interceptava só `site.api.espn.com`, que o app
não chama mais — teria virado fixture morta (nada falharia, mas os estados ao vivo/adiado deixariam de
ser exercitados em silêncio). Agora intercepta o snapshot e converte o mock para a forma normalizada,
mantendo a rota da ESPN como rede de segurança contra requisição real escapar num teste.

Testes: nova suíte `scripts/test_live_prob_bars.mjs` (6 checks em browser real: card ao vivo vem do
snapshot com 0 requisições à ESPN; as barras aparecem; as porcentagens batem com a aba
Probabilidades; snapshot stale ainda renderiza; snapshot 404 falha seguro sem inventar dado e sem
perder entrada; invariante das quartas intacto). Gate completo: `audit_draw_lifecycle`,
`audit_entry_roster_freeze`, `audit_golden_master`, `audit_state_merge`, `test_aggregate_hero`,
`audit_scoring.py`, `audit_integrity.py`, isolamento P0, paridade estrutural, ARIA e visual
(DIVERGENT=0) — todos PASS.

## v3.99 — 2026-08-07 — HOTFIX: invariante de ciclo de vida do sorteio (quartas fantasma)

Eduardo, 2026-08-07: "próxima partida bahia X santos ainda aparece apesar das correcoes no banco".

**O banco estava certo.** Leitura read-only da produção confirmou o reparo íntegro: 12 entradas,
oitavas 8 ties, quartas 0 ties com `cutoffAt = null`, semifinal 0, final 0, nenhum id sintético.
E o par é IMPOSSÍVEL no bracket real — o Bahia foi eliminado na fase-5 (`Bahia × Remo`,
`qualified = B`) e não está entre os 16 times das oitavas. Confronto fabricado, portanto.

O que ele via vinha do **localStorage do próprio navegador**: `findAllUpcomingMatchesOnNextDay()`
lê só `state()`, nunca a ESPN nem o Supabase.

Por que o reparo do banco não alcançava o navegador — três causas somadas:

1. `mergeStates` faz **união** de ties nas duas direções (`{...localP.ties, ...remoteP.ties}`) e
   ties **não têm tombstone** (entradas têm, via `deletedIds`). O remoto nunca conseguia apagar um
   tie que existia só local.
2. `healPhantomTies()` é **one-shot** (`if (s.espnSync?.healedPhantomTies) return false`) — a flag
   já era `true` naquele navegador, então nunca rodava de novo.
3. Mesmo rodando, ele **pula quartas**: `const known = DATA.knownConfrontos?.[phaseId]; if (!known)
   return;` — não há lista curada para quartas porque o sorteio não aconteceu. A fase mais
   vulnerável a confronto fabricado era exatamente a que o healer se recusava a tocar.

E **não era cosmético**: o caminho de save também faz união, então qualquer save de admin naquele
navegador empurraria os ties sintéticos de volta para a produção.

### Correção

Invariante explícito: enquanto uma fase com sorteio (hoje só `quartas`) não tiver sorteio oficial,
`ties` **deve** estar vazio. Qualquer confronto ali é fantasma por definição — tradução direta da
regra "nunca fabricar confrontos".

- `enforceDrawLifecycle(s)` + `phaseDrawIsOfficial(phase)` + `DRAW_GATED_PHASES` (`js/app.js`).
- Aplicado nos **quatro** pontos de passagem, não só na UI: `state()` (leitura/render),
  `saveState()` (gravação local), `mergeStates()` (merge — onde a contaminação sobrevivia) e
  `saveRemoteState()` (payload remoto — pega `applyMutationOverRemote`, que não passa por merge).
- Sorteio é oficial por **proveniência** (`phase.officialDraw.validatedAt`, campo novo aditivo para
  a ingestão da CBF, Batch 2/3) **ou** por `cutoffAt !== null` (o fluxo manual que o admin já usa —
  sem isto o sanitizador apagaria o sorteio real assim que fosse cadastrado).
- `add-tie`/`espn-add-tie` numa fase com gate sem sorteio oficial agora **lança**
  `QF_DRAW_NOT_OFFICIAL`. Falha explícita de propósito: aceitar e deixar o sanitizador apagar
  depois faria o admin achar que salvou.
- Escopo cirúrgico: toca **exclusivamente** `phases[fase-com-gate].ties`. Entradas, `paid`,
  `deletedIds`, auditLog, espnSync e as outras fases (inclusive oitavas) ficam intactos — coberto
  por teste. Palpites moram em `entry.picks`, não em `phase.ties`, então nada de palpite se perde.
- Semifinal/Final **não** entram no gate: não têm sorteio, resolvem deterministicamente pelos
  vencedores (Batch 4). Gate próprio, trabalho separado.

**Não** há limpeza automática ampla de localStorage no startup — o sanitizador é estreito. Para
recuperação manual de emergência (ver `docs/bolao/CDB2026_DRAW_LIFECYCLE.md`):

```js
localStorage.removeItem("bolao_cdb2026_state"); location.reload();
```

### Testes

`scripts/audit_draw_lifecycle.mjs`, 13 checks — os 8 cenários pedidos (tie sintético saneado;
payload persistido limpo; oitavas/entries/paid intactos; sorteio oficial válido sobrevive por
proveniência E por cutoff; reload contaminado não renderiza nem persiste; save de admin comum não
re-contamina) mais contratos: semifinal/final fora do gate, `phaseDrawIsOfficial` recusa
null/vazio, o guard de `add-tie`, e verificação de que os quatro chokepoints realmente aplicam o
invariante (pega alguém removendo um deles no futuro).

Validado também em **browser real** com localStorage contaminado: após reload, nenhuma menção a
"Bahia" na página, `#nextTieCard` oculto, e o próprio localStorage saneado (0 ties em quartas) sem
apagar mais nada.

Scoring intocado; `audit_scoring.py` dos três apps segue passando.

## v3.98 — 2026-08-07 — Topbar: o container .nav-secondary vazio também fica oculto

Achado por `audit_visual_consistency.mjs` na primeira rodada confiável da suíte (ver
`fix(test-infra)` no mesmo dia: a suíte vinha medindo um checkout velho por causa de um
`http.server` esquecido, então este item estava mascarado).

Os dois botões Participantes/Pagamento já eram `style="display:none"` desde 2026-08-01 (pedido do
Eduardo: "Deixe aparecer somente os mesmos botões que estão disponíveis no br2026"). Mas só os
FILHOS estavam ocultos — o container `.nav-secondary` continuava com
`display:flex; width:100%; padding:2px 2px 0` DENTRO do `.topbar`, consumindo o `gap` da barra:
uma faixa invisível que deixava o topbar do CDB2026 10px mais alto que Copa/BR2026
(118.5px vs 108.5px). Copa/BR2026 não têm nem o container.

Correção: `style="display:none"` no container também. Medido por probe DOM ao vivo depois do
patch — os três apps agora em 108.5px, `.nav-secondary` fora do fluxo. Nenhuma funcionalidade
removida: as seções `#participants`/`#payment` continuam existindo e o listener genérico de
`init()` (`$$("[data-section]")`) segue intacto; para reexibir, remover os `style` do container e
dos filhos.

Também removida a entrada `topbar:height` de `ALLOWLIST.json`: ela existia para justificar
exatamente esta divergência (esperava `cdb2026: 144.5px`, de quando os botões ainda apareciam) e
agora não suprime nada — a própria justificativa dela previa este momento ("se este valor voltar a
mudar, a entrada fica obsoleta e a auditoria vai corretamente flagrar de novo para revisão").

Scoring intocado. `audit_scoring.py` dos três apps segue passando.

## v3.97 — 2026-08-07 — HOTFIX: origem de produção errada no guard de test isolation

O guard de test isolation entregue na versão anterior usava
`PRODUCTION_ORIGIN = "https://ferrarilabs.github.io"`. **Essa não é a origem de produção.** O
`CNAME` na raiz do repo aponta para `www.ferrarilabs.com`, e o github.io (e o apex) respondem
**301** para lá. Ou seja: nenhuma página de produção executa em `ferrarilabs.github.io`, e o guard
estava bloqueando **toda** gravação remota de **todos** os participantes reais, nos três apps.

Pior: em silêncio. O guard devolve `skipped` em vez de rejeitar, então `saveState()` não caía no
`.catch()` e nem o toast de `syncFailed` aparecia — o participante via "salvo" com o dado só no
navegador dele. Exatamente a classe de falha que a AUDIT-04 já tinha corrigido neste arquivo.

Detectado na **verificação ao vivo** pós-deploy (o `curl` na produção mostrou o 301 para
`www.ferrarilabs.com`), não pela suíte — a suíte comparava o guard com um literal transcrito, então
concordava com o erro. Janela de exposição: entre o deploy da versão anterior e este.

- `js/app.js`: `PRODUCTION_ORIGIN` (string) → `PRODUCTION_ORIGINS` (allowlist) contendo
  `www.ferrarilabs.com` (canônico, do CNAME), o apex e o github.io. Os dois últimos só
  redirecionam hoje, mas se o CNAME for removido a produção passa a servir do github.io e o guard
  não pode virar bloqueio total. Match por igualdade dentro da lista — nunca substring.
- `bolao/scripts/audit_test_isolation.mjs`: passa a **ler o `CNAME`** e falhar se o domínio real
  não estiver na allowlist. É o check que faltava; verificado por controle negativo — restaurar o
  valor errado faz a suíte falhar em 3 checks nos três apps. 36 checks.

Lição registrada: um guard de segurança que decide sobre a identidade do ambiente tem de derivar
essa identidade de uma fonte de verdade versionada (aqui, o `CNAME`), nunca de um literal — e
nenhuma verificação de deploy pode ser considerada completa sem checagem ao vivo.

## v3.96 — 2026-08-07 — TEST ISOLATION (P0): gravação remota fail closed fora da produção

Propagação da correção P0 aberta pelo incidente de produção do CDB2026 (ver
`docs/bolao/TEST_ISOLATION.md`). O incidente foi no CDB2026, mas a causa raiz é idêntica nos três
apps: `url`/`anonKey`/`stateId` de produção são hardcoded em `js/config.js`, então qualquer harness
que carregue a aplicação grava na tabela real. Não havia flag de teste — porque não existia nenhuma.

Regra: gravação remota é NEGADA por padrão quando `location.origin` não é
`https://ferrarilabs.github.io` OU `navigator.webdriver` é verdadeiro (Playwright/Puppeteer/
Selenium). Participantes reais nunca satisfazem nenhuma das duas.

- `js/app.js`: guard `productionWritesAllowed()` dentro de `saveRemoteState()`, **antes** de
  qualquer chamada remota — o único ponto por onde toda escrita remota passa. Não em cada
  chamador: um guard que depende do teste lembrar de chamá-lo é convenção, não fronteira, e foi
  uma convenção que falhou no incidente. A escrita local (`localStorage`) segue normal — nada é
  perdido, só não vaza.
- Escape hatch deliberado, para administrar produção de um preview local:
  `sessionStorage.setItem("cdb2026_allow_production_writes", "I UNDERSTAND")` — precisa ser digitado, valor exato,
  namespaced por app, morre ao fechar a aba, e avisa no console a cada gravação. `sessionStorage`
  lançando é tratado como override ausente (fail closed, nunca fail open).

Limitação registrada de propósito: é controle de camada de aplicação, não fronteira de banco. NÃO
impede um POST direto na REST API com a anon key (que é pública por construção). Enforcement real
via RLS por role/origem fica para a modernização do banco — segue como o risco de produção aberto
de maior severidade.

Testes: `bolao/scripts/audit_test_isolation.mjs`, 33 checks nos três apps (produção permitida;
localhost/127.0.0.1/`file://`/webdriver negados; override correto libera; override com valor errado
não libera; `sessionStorage` lançando não libera; chave namespaced; origem não casa por substring).
O check de chokepoint foi verificado com controle negativo — neutralizar o guard faz a suíte
falhar. Scoring intocado; `audit_scoring.py` dos três apps segue passando.

## v3.95 — 2026-08-07 — Fix: validação de identidade trancava o participante fora dos palpites

Defeito encontrado na revisão final do v3.94, **antes do merge** — não chegou a produção.

Com o roster congelado, a identidade da entrada é imutável e vem de `_editingEntry`, nunca dos
inputs (v3.94, correto). Mas as validações no topo de `saveEntry()` continuavam validando os
**inputs** — valores que o save descarta. E `renderNewEntryCard()` deixa esses campos `readOnly` e
o `#paymentMethod` `disabled`, preenchidos a partir da entrada armazenada.

Consequência: se o `paymentMethod` guardado não casar **exatamente** com uma das `<option>`
(`CashApp`/`Zelle`/`Venmo`) — ausente, ou qualquer deriva de grafia/caixa como `"Cash App"` —
`select.value` resolve para `""`, o `alert(t("requiredPaymentMethod"))` dispara e o participante
fica trancado fora dos palpites de quartas/semi/final **permanentemente**, sem nenhum campo
editável para consertar. Mesma classe de falha para `entryName`/`payerName`/`email` guardados
vazios. Como `#newEntryCard` é agora o único caminho restante até a Final, isto seria um bloqueio
de produção com dinheiro real em jogo.

Correção mínima: no self-service congelado, valida-se apenas o que o save realmente usa — os
palpites. Fora do congelamento (criação liberada) a validação de identidade segue idêntica.

- `app.js`: validações de identidade passam a rodar sob `if (!frozenSelfServiceEdit)`; a flag
  `frozenEdit` local foi unificada nessa mesma variável (era a mesma expressão duas vezes).
- `scripts/audit_entry_roster_freeze.mjs`: **T22** (save congelado conclui com `paymentMethod`
  armazenado que não resolve numa `<option>`, e não clobbera o valor guardado) e **T23** (a
  validação de identidade continua ativa quando a criação está liberada). T22 foi verificado
  falhando contra o código do 0333cde com exatamente `requiredPaymentMethod` — é regressão real,
  não tautologia. 28/28.

## v3.94 — 2026-08-07 — Congelamento permanente do roster de entradas (Batch 0)

Eduardo, 2026-08-07: as inscrições da Copa do Brasil estão encerradas EM DEFINITIVO — nenhuma
entrada nova até a Final — mas os palpites ainda reabrem três vezes (quartas, semifinal, final)
e os participantes existentes precisam continuar preenchendo cada nova fase.

A auditoria forense encontrou que essas duas coisas estavam **acopladas**, e o acoplamento
reabriria a inscrição sozinho na próxima fase. `entryCutoffMs()` deriva o fechamento das
inscrições do cutoff da FASE ATIVA (`espnSync.activePhaseId`). Quando o sorteio das quartas for
cadastrado, esse cutoff volta a ser um instante FUTURO, `isPastEntryCutoff()` vira `false` e o
formulário de nova entrada, o botão e a seção inicial de entrada voltam todos. Não era hipótese:
era o comportamento garantido da próxima fase.

Correção mínima, em três camadas (esconder o botão não é solução):

- `config.js`: nova flag `entryRosterFrozen: true` — fonte de verdade única, independente de
  `PICKS_OPEN`. Invariante: `PICKS_OPEN` pode alternar por fase, `ENTRY_CREATION_ALLOWED`
  permanece `false`.
- `app.js`: `isEntryCreationAllowed()` (não consulta cutoff/fase de propósito); guard em
  `saveEntry()` **antes** de ler o formulário ou alocar id; guard no ramo de APPEND da mutação
  `upsert-entry`, que lança `ENTRY_ROSTER_FROZEN` sem escrita parcial. O ramo de UPDATE (id já
  existente) continua liberado — o admin ainda corrige nome/pagamento de quem já está no roster,
  e é por ele que os palpites das novas fases são salvos.
- `index.html`: `#newEntryCard` ganha id e nasce com `hidden` (fail closed — se o JS não rodar,
  não aparece formulário de inscrição). `renderFindEntryCard()` passa a manter "editar entrada"
  sempre visível com o roster congelado: é o único caminho que resta para o participante
  existente chegar aos palpites.

Deliberadamente **não** alterado: `navEntryBtn.disabled`/`showSection` continuam governados por
`isPastEntryCutoff()`. A seção "Palpites" é a mesma usada por quem já tem entrada — travá-la
bloquearia justamente os participantes que precisam palpitar nas quartas.

### Correções da revisão independente (mesma versão, três blockers)

A revisão independente do primeiro corte encontrou três defeitos reais — todos corrigidos aqui,
no mesmo commit (não em cima dele):

1. **O formulário do participante existente ficava escondido.** `#newEntryCard` não é só "Nova
   entrada": ele contém `#paymentBox` e `#pickForm`, ou seja, é TAMBÉM o formulário por onde quem
   já está no roster manda os palpites de quartas/semi/final. Escondê-lo por "roster congelado"
   quebrava exatamente a continuidade que o congelamento deveria preservar. Nova regra:
   `showForm = isEntryCreationAllowed() || editingEntryIsValid()`. `editingEntryIsValid()` não
   confia em `_editingEntry` ser truthy — exige que o id ainda exista no roster e não esteja
   tombstoned. Com o roster congelado o card se retitula para `entryTitleEditing`
   ("Editar meus palpites") e os campos de identidade ficam `readOnly`/`disabled`.
2. **Edição obsoleta virava criação (fail open).** `saveEntry()` fazia
   `if (idx >= 0) update; else push` — um `_editingEntry` cujo id sumiu do roster (removido em
   outro dispositivo) criava uma entrada NOVA disfarçada de edição, furando o congelamento. Agora
   o update passa pela helper pura `updateExistingEntry()`, que lança `ENTRY_NOT_FOUND_OR_REMOVED`
   quando o id não existe ou está em `deletedIds`. Rejeição determinística, sem push, sem
   `saveState()`, sem mutação parcial; o participante recebe uma mensagem própria
   (`entryGoneOnSave`) e volta ao fluxo de busca.
3. **O self-service podia reescrever a identidade da entrada.** O save espalhava os inputs sobre a
   entrada armazenada, então trocar o nome no formulário trocava o `entryName` — e como
   `receiptCode()` é `hash(entryName + createdAt)`, isso DESTRUÍA o código de recuperação do
   participante, além de semanticamente transformar uma entrada em outra pessoa. Com o roster
   congelado, `id`, `createdAt`, `entryName`, `participantEmail`, `payerName` e `paymentMethod`
   passam a vir da entrada armazenada, nunca dos inputs; só `picks` e `updatedAt` mudam. Correção
   administrativa de identidade continua exclusivamente pelo admin (`applyAdminMutation`, ramo de
   update) — nenhum bypass público novo foi criado.

E uma correção de documentação, não de código: o comentário de `entryRosterFrozen` afirmava que
nenhuma entrada podia ser criada "por nenhum caminho". Isso é falso e perigoso de acreditar. A
flag é um controle de **camada de aplicação**; ela não impede um insert direto na tabela do
Supabase por fora do app. O comentário agora diz exatamente isso, e registra que enforcement no
banco (RLS/constraint) fica para a modernização, em trabalho separado.

Nova suíte `scripts/audit_entry_roster_freeze.mjs` (26 checks, T01–T21): roster preservado,
mutação direta rejeitada, sem escrita parcial, sem bypass de admin, batch aninhado não contrabandeia
criação, rejeições idempotentes, entrada existente ainda atualiza, picks históricos intactos, e o
teste central — abrir os palpites das quartas **não** reabre a inscrição. Extrai as funções do
`app.js` real em runtime (mesma técnica de `audit_state_merge.mjs`), então testa o código que
embarca, não uma cópia. T13–T21 vão além da mutação em memória e executam o `saveEntry()` REAL
num harness de DOM stub (o repo não tem node_modules/Playwright): formulário revelado na busca,
formulário oculto sem entrada carregada, edição obsoleta e tombstoned rejeitadas sem append,
identidade imutável mesmo com inputs adulterados, palpites de nova fase gravados, `receiptCode`
estável e conjunto de ids do roster inalterado. `emailjs.enabled: false` e `saveState` espionado
em memória no harness — a suíte não manda e-mail nem toca em banco.

`node --check`: OK. `audit_scoring.py` (3 apps), `audit_golden_master.mjs`,
`audit_state_merge.mjs`, `test_aggregate_hero.mjs`, `audit_integrity.py` (0 ERROR/CRITICAL),
`audit_pii_repo_wide.mjs` (432 arquivos, 0 findings) e `check_shared_visual_contract.mjs`
(0 violações) re-executados — scoring/merge intocados. Não propagado para Copa2026 (arquivada) nem BR2026 (inscrições
já encerradas em 2026-07-16, sem reabertura de palpites prevista) — nenhum dos dois está em risco;
registrar em `CONSISTENCY_MATRIX.md` se o padrão for adotado como plataforma.

## v3.93 — 2026-08-06 — Participantes/Pagamento visible again (framework-migration regression); dropped the always-on provisional-score note

Eduardo, screenshot: "Essa parte não é necessário: Resultado não travado — pontuação provisória.
E por que tem isso agora??" — the "por que tem isso agora" turned out to be a real regression,
not a new bug: "Participantes"/"Pagamento" showed up again in the nav-secondary strip, which had
been explicitly hidden (`style="display:none"`) since commit b8080aa (2026-08-01, "Deixe aparecer
somente os mesmos botões que estão disponíveis no br2026"). Traced it to `a22ee99
refactor(bolao): migrate CDB2026 to canonical framework` (2026-08-04) — that rewrite of
`index.html` recreated the `.nav-secondary` block without the `display:none`, silently reverting
a real, shipped product decision. Restored it (same two `style="display:none"` attributes,
nothing else in that block touched — `data-section`/listeners/the `#participants`/`#payment`
sections themselves were never affected either way).

Also removed the "Resultado não travado — pontuação provisória" note per Eduardo's explicit
request. It showed above the Ranking list whenever ANY tie in ANY phase across the whole
tournament wasn't decided yet — in practice, almost always, until the Final itself concludes
months from now — unlike BR2026's `.prov-note` (central to its live season-projection model,
`BR2026_PROJECTION_MODEL.md`) or Copa's (only shown during an actual live match). Removed the
now-dead `resultsProgress()` function (had no other caller), the `provisionalNote` i18n key, and
the `.prov-note` CSS rule along with it — BR2026/Copa's own versions of this pattern are
untouched (different context, `TOURNAMENT_SPECIFIC`).

Verified with Playwright against real production state: nav-secondary links confirmed
`display:none` again, `.prov-note` confirmed absent from the DOM, ranking otherwise unchanged
(Matheus's corrected 77 pts from the previous fix still showing). `node --check`: OK.
`audit_scoring.py` (3 apps), `audit_golden_master.mjs` (37/37), and `audit_state_merge.mjs`
(44/44) all re-run — scoring/merge untouched, this was markup/display only.

## v3.92 — 2026-08-05 — Live aggregate showed correct numbers on the wrong side

Eduardo, screenshot of the live Grêmio × Mirassol second leg: "o agregado está correto mas para
o lado errado." Confirmed against real production data — leg 1 was Mirassol 1×1 Grêmio; leg 2
(live) was Grêmio 1×0 Mirassol. True aggregate: Mirassol 1, Grêmio 2. The live-hero score row
shows `l.homeTeam` (left) / `l.awayTeam` (right), and leg 2 always swaps home to teamB (Grêmio)
per the tie's documented orientation convention — so with Grêmio on the left, the aggregate line
needed to print Grêmio's total first too. It didn't: `renderLiveTieCard()`'s `.game-card__aggregate`
line always printed the fixed `progress.aggregate.teamA – progress.aggregate.teamB` order
regardless of which team the current leg actually shows on the left, so it read "1 – 2" under a
Grêmio-left/Mirassol-right score row — Grêmio's own 2 landed on Mirassol's side. `tieProgressDisplay()`
itself (the resolver `test_aggregate_hero.mjs` covers) was never wrong — both numbers were always
correct, only the two lines that print them ever mislabeled which side is which.

Fixed both call sites that consume `progress.aggregate` for a leg-2 context — swapped to print
`teamB – teamA` (matching leg 2's home/away order), left everything else (the resolver, the
`resultLine`'s final-stage aggregate, which already matches its own teamA-first header) untouched:
- `renderLiveTieCard()`'s "Agregado ao vivo" line (the one in the screenshot).
- `renderGamesSection()`'s "Agregado após a ida" line on the second leg's scheduled-state card —
  same bug, same root cause, not reported but caught while fixing the first (identical mismatch:
  that card also shows home=teamB/away=teamA for leg 2).

Verified with Playwright against the real Grêmio × Mirassol state + a mocked live leg 2 matching
the screenshot exactly (Grêmio 1×0 Mirassol, 82nd minute): aggregate line now reads "Agregado ao
vivo: 2 – 1" under Grêmio(left)–Mirassol(right), correct on both axes. `test_aggregate_hero.mjs`
re-run (14/14) — it never covered this because it only asserts the resolver's `{teamA, teamB}`
object, not the HTML string order at each call site; noting this as a real gap, not expanding the
suite unprompted since this was scoped as a surgical fix. `node --check`: OK. `audit_scoring.py`
(3 apps, 5/5 or 6/6 each), `audit_golden_master.mjs` (37/37), `audit_state_merge.mjs` (44/44), and
`audit_integrity.py` (golden fixture clean) all re-run — scoring/merge logic untouched, this was
presentation-only.

## v3.91 — 2026-08-05 — Aggregate score in live-game hero (following Copa's tiebreak rule)

Explicitly authorized by Eduardo. Adds the two-leg tie's aggregate score to
`renderLiveTieCard()`'s live hero widget and to the second-leg scheduled card's extension slot
(`.game-card__aggregate`, shared token, secondary in visual weight to the primary score).

**Copa's actual tiebreak rule, found before writing any code** (not guessed — see the
premise-check reported earlier this session): Copa never computes or displays a numeric penalty
score. `bolao/copa2026/js/i18n.js` states explicitly to real participants: *"Placar válido: 90
minutos + prorrogação. Pênaltis não entram no placar."* When a knockout match is tied after
regulation+extra time, Copa's admin manually picks who advances via `advanceSide` — no penalty
score is ever stored or shown. CDB2026 already had the exact same mechanism
(`tie.qualifiedTeamId`, admin-picked) before this change. Grepped the entire CDB2026 codebase for
any penalty-score field (`penScore`, `shootout`, `pk*`) — none exists. So the aggregate feature
here shows the aggregate score and, once concluded, who advances (`qualifiedTeamId`) — it does
NOT show a penalty score, because building that would mean inventing a business rule Copa itself
doesn't have, not replicating one. If a real admin data-entry field for penalty scores is wanted
in the future, that's a separate, larger change (new data model field + admin UI) requiring its
own authorization — not fabricated here.

`tieProgressDisplay(tie, phaseFormat, liveLeg2Goals)` extracted as the single shared resolver for
this feature — reused by both the live hero and the confronto-card's static result line (no
duplicated calculation). Display states: first leg in progress → no aggregate (would duplicate
the live score); second leg scheduled → "Agregado após a ida: X–Y"; second leg live → "Agregado
ao vivo: X–Y" (updates with the live score); final → tie-group's existing result line ("Agregado:
X × Y — Classificado: Time"). Aggregate orientation follows the tie's canonical teamA/teamB order
even when leg 2's home/away is swapped (same convention `aggregateFromMatches()` already used).

Tests: `bolao/cdb2026/scripts/test_aggregate_hero.mjs` — 14/14 pass, extracting and executing the
real `tieProgressDisplay()`/`aggregateFromMatches()` source directly (not a reimplemented copy).
Covers: first leg no redundant aggregate, second leg scheduled, second leg live, live goal
updates the aggregate, final without penalties, final with a tied aggregate (penalties still
correctly absent — no data field exists), penalties never summed into the aggregate (structural
guarantee), classificado resolves from `qualifiedTeamId` independent of the aggregate, reversed
home/away in leg 2 doesn't flip team order, incomplete data produces no NaN/undefined, and a
regression check that `aggregateFromMatches()` itself (scoring/ranking/persistence-adjacent) is
unchanged. `audit_scoring.py`, `audit_golden_master.mjs`, `audit_state_merge.mjs`,
`audit_integrity.py` all re-run after this change, all pass — no scoring, ranking, or persisted
result logic touched, this is a display/computation-only addition reusing existing
`qualifiedTeamId`/`aggregateFromMatches()` logic.

## v3.90 — 2026-08-04 — Phase 7 of platform visual-framework migration: real visual validation + 2 bug fixes + fixture bug found/fixed

Phase 6 shipped without a real browser (none available). Phase 7 installed Playwright + a real
Chrome binary and re-verified everything with actual captures/computed styles — see
`docs/bolao/evidence/canonical-framework/README.md` for the full account, and
`docs/bolao/CONSISTENCY_MATRIX.md`'s phase 7 entry for the reclassification of every previously
"preserved" divergence.

**Test-fixture bug found and fixed (dev tooling, not production)**:
`bolao/cdb2026/scripts/visual/game_fixtures.mjs`'s `fx-t4`/`fx-t5` ties (used to exercise the
"postponed"/"live" game states in the visual capture harness) were dated `2026-08-05`/
`2026-08-04` — once this sandbox's simulated "today" reached `2026-08-04`,
`isPastEntryCutoff()`/`effectivePhaseCutoffMs()` (`js/app.js`, unmodified) picked that up as the
Oitavas phase's earliest known kickoff and closed the entry cutoff, silently defaulting the app
to Ranking instead of Palpites during capture. Confirmed via `routeCdb2026Espn()` in the same
file that the postponed/live mock resolution is keyed by team name only, never this date — so
moving both dates to 2031 (matching the rest of the fixture's already-future dates) fixes the
capture with zero effect on what's actually being tested. After the fix: all 7 previously-failed
CDB2026 "Palpites" captures now succeed.

**Two real, previously-unfixed CSS bugs found and fixed** (same as BR2026's phase 7 entry, see
that CHANGELOG for the full empirical reasoning):

- **`.prob-bar` `min-width`**: this app's `32px` override promoted to the shared canonical value
  (was `6px`, a real Copa-side legibility bug); local override removed.
- **`.sticky-submit` alignment**: `justify-content: center` override removed, now inherits the
  shared `flex-end`.

Computed-style audit: 0 unapproved divergences (was 8, all traced to the fixture bug above, now
fixed). 0 console errors, 0 horizontal overflow, 0 sticky-submit overlap (7 viewports × 5 scroll
positions). `check_cachebust.mjs --write` re-synced `?v=` after the CSS/fixture changes.

## (tooling, no siteVersion bump) — 2026-08-04 — Phase 6 of platform visual-framework migration: evidence + wrap-up

Final phase of the 6-phase migration. No CSS/JS changes to this app in this phase — see
`bolao/copa2026/CHANGELOG.md`'s same-dated entry and
`docs/bolao/evidence/canonical-framework/{README.md,COMPONENT_AUDIT.md}` for the full wrap-up
(component audit across all three apps, honest screenshot-tooling limitation, final full
test/audit re-run — all pass, including this app's `audit_golden_master.mjs`,
`audit_state_merge.mjs`, `audit_integrity.py`, and `check_cachebust.mjs`).

## v3.89 — 2026-08-04 — Phase 4 of platform visual-framework migration: adopt shared canonical framework

Copa (`bolao/copa2026/`) is the platform's canonical visual reference (`CLAUDE.md`, "Golden
master rule"). Phases 2-3 (previous commits) built `bolao/shared/css/` from Copa's real values
and migrated Copa and BR2026; this phase migrates CDB2026 — in production since 2026-07-19, so
kept deliberately small, surgical, and reversible. Copying Copa's visual tokens only, never its
tournament logic (CDB2026's own two-leg/single-match knockout scoring, phase model, and tiebreak
cascade are untouched).

- `index.html` now loads the 8 `bolao/shared/css/*.css` files before this app's own
  `css/styles.css`, same pattern as Copa/BR2026.
- Trimmed `css/styles.css` from 885 to 650 lines by removing rules now fully covered by the
  shared files (reset, tokens, body/button base, topbar/brand/nav base, `main`/`.card` base,
  `h1-h3`, `.page`/`.section-head`, `.form-grid`/inputs, `.admin-toolbar`, `.hidden`, `.muted`,
  focus-visible/h2:focus, toast, base `.rank-row`/`.points`, `@keyframes live-pulse`), replacing
  each with a pointer comment. Kept untouched: two-leg/single-tie pick UI, live tie/ranking hero,
  probability bars, admin phase/tie registration screens, and the iOS side-scroll containment
  this app alone carries (extra `overscroll-behavior-x`/`overflow-y` layering on top of the
  shared topbar/main rules).
- **Desktop nav tab count**: confirmed CDB2026 has exactly 6 always-visible `.nav` tabs (same as
  Copa's default) — `--nav-cols-desktop: 6` set explicitly in this app's own `:root` anyway, per
  the same pattern BR2026 uses for its 7-tab override, so a future 7th tab here doesn't silently
  inherit whatever the shared default happens to be.
- **Mobile nav orphan-button rule — real regression avoided**: CDB2026's mobile "lone last-row
  button spans full width" fix uses a different `:nth-child` formula than Copa/BR2026
  (`nth-child(3n+1)`, not `nth-child(3n)`) because CDB2026 keeps its hidden Participantes/
  Pagamento buttons in a separate `.nav-secondary` container outside `.nav` entirely, unlike
  Copa/BR2026 which keep them inside `.nav` and therefore need the offset formula. Naively
  relying on `shared/css/responsive.css`'s `nth-child(3n)` formula would have incorrectly
  spanned CDB2026's real 6th nav button (already a full row, no orphan) — added an explicit
  `.nav button:nth-child(3n):nth-last-child(1) { grid-column: auto; }` reset alongside the
  correct local `nth-child(3n+1)` rule.
- **Two-leg knockout card (game-card variant formalization)**: `.confronto-card` markup already
  applies `class="card confronto-card"` (verified in `js/app.js`'s render template), so
  background/border/box-shadow now come from the shared canonical `.card`; local
  `.confronto-card` only overrides padding/border-radius/margin to match Copa's `.game-card` box
  exactly (already true before this migration, now sourced from the shared token instead of a
  hardcoded copy). `.confronto-header`/`.confronto-legs`/`.leg`/`.leg-label`/`.leg-teams`/
  `.leg-info` keep their own class names — CDB2026's ida/volta two-row-per-tie structure has no
  Copa equivalent to converge onto (Copa's bracket is single-match), a genuine
  `TOURNAMENT_SPECIFIC` difference, not one this migration should generalize away.
- **`.game-status`**: kept its own class name rather than being renamed to Copa's `.status-chip`
  — generated by `js/app.js` render templates, same judgment call as BR2026's phase 3 migration
  (renaming means touching `.js` for no visual gain; values already mirror Copa's tokens 1:1).
- **Preserved intentional divergence, not silently fixed**: `.sticky-submit` keeps
  `justify-content: center` on top of the shared `flex-end` default — same pre-existing
  divergence from Copa already flagged during BR2026's phase 3 migration, still not resolved
  without Eduardo's authorization.
- Not touched: any `.js` file's logic, scoring, business rules, Supabase, EmailJS, the two-leg
  bracket/phase model. `python3 scripts/audit_scoring.py`, `node scripts/audit_golden_master.mjs`,
  `node scripts/audit_state_merge.mjs`, `python3 scripts/audit_integrity.py`, and
  `node scripts/check_cachebust.test.mjs` all re-run after this change, all pass.
  `node scripts/check_cachebust.mjs --write` re-synced the `?v=` cache-bust tag in `index.html`
  to match the changed `css/styles.css`/`js/config.js` content (required after any content
  change to those files, per that script's own purpose — not a manual override of the main
  site's separate `sync_version.yml`-managed tag).

## v3.88 — 2026-08-04 — Automatic kickoff/venue backfill no longer depends on the admin panel

Real production bug reported by Eduardo: games still showing "Data a definir" today despite ESPN
having already published the kickoff. Root cause: the `autoSyncEspn()` backfill added in v3.87
(second-leg kickoff/venue) is client-side JS that only runs when an admin has the admin panel
open in a browser — nothing was driving it automatically, so a leg whose schedule ESPN had
already published stayed unscheduled on the public site until someone happened to open the admin
panel after that.

Fixed by porting the same backfill logic (same `withinResultMatchWindow` safety anchor, same
schedule-only scope — never touches `goalsHome`/`goalsAway`/`status`/`qualifiedTeamId`) into
`send_result_email.py`'s `--auto` path, which already runs every 10 minutes via
`.github/workflows/cdb2026_result_emails.yml`. `fetch_espn_candidates()` now also returns
`venue`/`city` (previously score/date only). New `sb_backfill_schedule()` runs on every cron
tick, before the result-check logic, and re-fetches state if it patched anything so downstream
logic sees the corrected kickoff.

`audit_scoring.py` passes — schedule/timing only, scoring untouched.

Two real production bugs found while investigating Eduardo's report that the Athletico-PR ×
Vitória (Oitavas de Final, ida) result hadn't updated on the site and no email had gone out,
even though the match ended hours earlier.

**1. `send_result_email.py --auto`'s live-match monitoring deadline was measured from the
workflow run's own start time, not from the match's real kickoff.** The match kicked off
2026-08-04 00:00 UTC; the `*/10` cron's own run didn't start until 00:11:42 (ordinary cron
granularity, not itself a bug); the old `time.time() + 80*60` deadline then closed at 01:32:04 —
about 4 minutes before the match's real finish (~01:36 UTC, 90min regulation + halftime +
stoppage per ESPN's own clock/period data) — and the run gave up with nothing saved or emailed.
Manually re-triggered the workflow to process the result immediately (12/12 emails sent,
Supabase updated) while investigating. Fixed by anchoring the deadline to the live match's own
`dateISO` (kickoff) + 130min (90 regulation + ~15 halftime + ~10 stoppage + margin) instead of
`time.time()` at loop start, so cron-tick jitter can never eat into the real coverage window
again. Mirrored in `bolao/copa2026/scripts/send_result_email.py` (`EXATAMENTE igual Copa do
Mundo` per Eduardo, 2026-08-01) for cross-app consistency — dormant there, Copa's tournament is
concluded and can never have another live match.

**2. `autoSyncEspn()` never backfilled a tie's SECOND leg (volta) kickoff/venue once ESPN
published it.** Only the first leg (ida) gets `kickoff`/`venue` at tie-creation time; a leg's
schedule info was otherwise only ever touched once it had a final score
(`autoSyncEspnResults()`). Once every current Oitavas tie's ida finished (this same incident's
result being the last one), no leg anywhere had a `kickoff` at all — even though ESPN had
already published every volta's date — so `findNextUpcomingMatch()` found nothing and the
"Próximo jogo" card + countdown silently disappeared (Eduardo: "Próximo jogo e contador não
aparece mais"). This looks like a structural gap that's existed since the ida/volta format was
built, only now surfacing because the tournament just reached this point. Fixed by extending
`autoSyncEspn()` with a backfill pass over already-known ties: any leg with no `kickoff` and no
score gets matched against ESPN's own schedule (same `withinResultMatchWindow` safety anchor
`autoSyncEspnResults()` already uses) and its `kickoff`/`venue`/`city` filled in — never touches
`goalsHome`/`goalsAway`/`status`/`qualifiedTeamId`, so the worst case of a wrong match is a
cosmetically wrong date/venue on the "next game" card, not a result or a payout. Reuses the
already-registered `save-leg` mutation type in `applyAdminMutation()` for the Supabase batch
write (a new, unregistered mutation type would have thrown on any remote-conflict merge —
`applyMutationOverRemote()`'s switch has no default no-op, only `default: throw`).

`audit_scoring.py`: passed in all three apps (scoring untouched — both fixes are schedule/timing
only, never result or payout logic).

## (tooling, no siteVersion bump) — 2026-08 — PR120-final review item 6: admin components captured in isolation

**No app file touched** (`css/styles.css`, `js/config.js`, `js/data.js`, `js/i18n.js`, `js/app.js`
unchanged in all three apps) — this entry is only about `bolao/scripts/audit_visual_consistency.mjs`
(cross-app tooling), so no `siteVersion` bump/cache-bust re-write is needed, same as the item 5
entry below.

**What item 6 asked**: don't compare whole admin PAGES by total height — capture admin components
in isolation (toolbar, card/row, input, select, primary/secondary/destructive button, payment
badge, modal, toast, empty/filled state), same synthetic content and item count, and treat
functional differences as NOT_APPLICABLE/JUSTIFIED rather than a height comparison. The existing
script already avoided whole-page-height comparisons (components are read individually:
admin-toolbar, admin-card-row, button-small, button-danger, paid-badge, and the item-7 round
folded button-small/danger height differences into a JUSTIFIED entry precisely because they were
a functional/composition difference, not a token — see `ALLOWLIST.json`). This entry adds the
pieces that were still genuinely missing:

- **`button-secondary`** (new component): the plain full-size `.secondary` button (`#adminLogoutBtn`,
  "Sair") — distinct from `button-small` (`.secondary.small-btn`, a different size tier). Same id
  in all three apps, no new marker needed. Result: EQUAL on every property in all three apps.
- **`toast`** (new component): `showToast()` is declared inside each app's own top-level IIFE (per
  `CLAUDE.md`, `app.js` is "a single IIFE"), so it isn't reachable as `window.showToast` from the
  harness — confirmed this silently produced N/A on a first pass. Fixed by replicating
  `showToast()`'s own DOM construction verbatim in the harness (confirmed byte-identical in all
  three apps: `.bolao-toasts` container + `.bolao-toast <type>` child, plain textContent) — an
  honest copy of the real markup this component produces, not a new one invented for the audit.
  Result: EQUAL on every property in all three apps.
- **`modal`** (new component, explicit N/A): verified by reading all three apps' `app.js` and
  grepping all three `css/styles.css` for `.modal` (0 matches) — there is no custom modal/dialog
  component in any of the three apps. Every confirmation flow (draft restore, extreme-score
  warning, bulk result email, overwrite picks) uses the browser's native `window.confirm()`, which
  is OS/browser chrome, not a page-rendered element — nothing for `getComputedStyle()` to read,
  and it would be the identical native dialog regardless of which app triggered it. Listed with
  all three selectors `null` so it shows as an explicit N/A row in the report instead of being
  silently absent, per item 6's own instruction.
- **"input"/"select" in admin context**: NOT duplicated as separate components. `input, select {
  ... }` is a single global CSS rule with no section-specific override in any of the three apps
  (confirmed by reading each stylesheet directly — there is no `#adminArea input`/`#adminArea
  select` rule anywhere) — the existing `input-text`/`select` components (read from the Palpites
  section) already exercise the exact same rule an admin-context input/select would resolve to.
  Adding a second, redundant capture would not test anything the first doesn't already cover.
- **"estado vazio"/"estado preenchido"**: NOT added as separate components. The empty-entries
  message (`t("noEntries")`) renders as a plain `<p>` with no dedicated CSS class in any of the
  three apps (confirmed: 0 matches for `.empty-state`/`.no-data` in any stylesheet) — there is no
  distinct styled token to compare beyond generic paragraph/card text, already covered elsewhere.
  "Estado preenchido" (filled) is what `admin-card-row` already captures — the harness's fixture
  always seeds 2 entries, so every existing admin-scoped component in this script is already read
  in the filled state, same item count (2) in all three apps.

**Result**: `audit_visual_consistency.mjs` now compares 30 components (was 27); still 393 EQUAL /
13 JUSTIFIED / 0 DIVERGENT / 14 N/A (the 14 `modal` properties) — exit 0 preserved. `node --check`
clean. `audit_scoring.py` passes all three apps (scoring untouched).

## (tooling, no siteVersion bump) — 2026-08 — PR120-final review item 5: comparable Jogos fixtures

**No app file touched** (`css/styles.css`, `js/config.js`, `js/data.js`, `js/i18n.js`, `js/app.js`
unchanged in all three apps) — this entry is only about the shared visual test harness under
`bolao/cdb2026/scripts/visual/`, so no `siteVersion` bump and no cache-bust re-write are needed
(the hash the cache-bust tooling computes only covers those five per-app files).

**Problem found by independent PR120 review**: the "Jogos" screenshot in
`docs/bolao/evidence/visual/` was not a valid cross-app comparison — Copa showed `notApplicable`
(archived), BR2026 showed a bare "carregando" placeholder (its games come from a live ESPN fetch
this harness blocks/mocks empty), and only CDB2026 had any real fixture, and even that covered a
single state (one scheduled leg).

**Fix**: new `bolao/cdb2026/scripts/visual/game_fixtures.mjs`, shared by
`capture_evidence.mjs` (screenshot evidence) and (next commit) `audit_visual_consistency.mjs`
(computed-style comparison). Each app gets an equivalent synthetic data set — agendado, ao vivo,
finalizado, adiado, nome longo, placar, badge, data, horário, estádio; CDB2026 additionally
ida/volta/agregado (its own TWO_LEG tournament format, preserved, not generalized to the other
two apps) — using each app's OWN unmodified rendering mechanism, never a new test-only code path:

- **BR2026**: `renderGamesSection()` reads a module-level `_schedule` array populated from a
  versioned sessionStorage cache (`br2026_schedule_<siteVersion>`) when present, skipping the live
  ESPN fetch — seeding that cache with an already-parsed event array (same shape
  `fetchSchedule()` itself produces) gets every state (pre/in/post/postponed) for free, since
  they're plain fields on each event.
- **CDB2026**: agendado/finalizado/nome-longo/estádio/ida-volta-agregado come from the same
  state-seeding this harness already used (richer now: 5 ties instead of 1). "ao vivo" and
  "adiado" are NOT plain state fields here — CDB2026 resolves them at runtime by matching a live
  ESPN scoreboard response against tie team names (`fetchEspnCandidates()`/`fetchLiveTies()` in
  `bolao/cdb2026/js/app.js`). `routeCdb2026Espn()` installs a realistic (schema-accurate,
  fictional-content) scoreboard mock for exactly two ties, so the app's own unmodified matching
  logic — not a special test branch — resolves them to live/postponed, the same way a real ESPN
  response would.
- **Copa**: no fixture at all (archived, tournament concluded 2026-07-19, real results are already
  public) — `capture_evidence.mjs`'s `APPS.copa2026.harnessUnhide = { Jogos: "games" }` removes
  Jogos from the `notApplicable` list and, in the harness's own ephemeral browser context only,
  clears the `.hidden` class the archived-mode nav button carries before clicking it (same
  principle `audit_visual_consistency.mjs`'s `archivedAdminNeedsUnhide` already used for Admin —
  `applyArchiveMode()`/`CONFIG.archived` themselves are never touched, so a real visitor's
  archived experience is completely unaffected). The real, already-final 2026 World Cup results
  now render as genuine "cards reais" instead of `notApplicable`. Copa's Jogos view has no distinct
  "postponed" status at all (verified by reading `renderGames()`) and "ao vivo" can never recur
  for a concluded tournament — both are honestly N/A for Copa, not a gap in this fixture.

**Two real findings during construction, both fixed in the fixture (not production code)**:

1. A synthetic "finalizado" tie with PAST kickoff dates (representing an "already played" match)
   dragged CDB2026's whole-phase entry cutoff into the past (`effectivePhaseCutoffMs()` derives
   the cutoff from the EARLIEST known kickoff across every tie in the active phase, not per-tie),
   disabling the Palpites nav button as an unintended side effect — fixed by keeping every
   synthetic kickoff in this fixture in the future (2030), matching the convention the original
   minimal fixture already used.
2. Combining an already-wrapping long team name with an ALSO very long venue+city string on the
   same tie reproduced a Chromium fullPage-screenshot-capture-time rendering artifact:
   `.leg-teams`' CSS Grid `1fr` column rendered with its text stacked one character per line in the
   OUTPUT PNG only, at 768×1024 — confirmed NOT a real CSS bug because `getBoundingClientRect()`
   read immediately after the same screenshot reports a completely normal single/multi-line box.
   Realistic-length venue/city strings (comparable to the other ties' `"Estádio Teste F, Cidade
   Teste F"`-style values) avoid the artifact entirely while the team name alone still validates
   real "nome longo" word-wrapping.

Verification: `capture_evidence.mjs` → 112 entries, 0 failed (was already 0, unaffected).
`check_manifest.mjs` → 0 violations (was transiently 1 — the artifact above — while this fixture
was being built; fixed before this commit). `check_sticky_overlap.mjs` → 0 overlap, 7 viewports.
0 console errors across all 112 manifest entries. `audit_scoring.py` passes all three apps
(scoring untouched).

## v3.86 — 2026-08 — PR120-final review item 7: audit_visual_consistency.mjs reaches exit 0

**Starting point**: the prior (unversioned — see note at the bottom of this entry) commit had
brought `audit_visual_consistency.mjs`'s DIVERGENT count down from 21 to 8 via item 3's selector
markers (`data-visual-audit="card-base"/"rules-heading"/"button-primary"/"button-small"/
"button-danger"`) and item 4's real token alignment (`.form-grid` margin, `.rules-table`
font-size/line-height, `.game-card`/`.confronto-card` padding+border-radius+margin-bottom, all
brought to Copa's canonical values). The remaining 8 were explicitly left "not yet triaged" for
this round: form-grid height/gridTemplateColumns, button-small/danger height, game-card
gap/height, status-badge gap/minHeight.

**Investigation method**: a standalone Playwright probe (scratchpad, not committed — reads
`getBoundingClientRect`/`getComputedStyle`/parent-chain/child-list directly for each flagged
component in all three apps) was used to determine, for each of the 8, whether the divergence was
a real fixable bug or a genuine content/structure difference, before touching anything.

**1 real bug found and fixed** (form-grid `gridTemplateColumns`): CDB2026's Palpites section has
TWO `.form-grid` elements — the hidden `#findEntryCard` "editar entrada" form (`class="...
hidden"`, i.e. `display:none`) comes FIRST in DOM order, before the real "Nova entrada" form. The
generic `.form-grid` selector picked the hidden one. A `display:none` element never gets a layout
box, so `getComputedStyle` can't resolve `gridTemplateColumns` to real pixel tracks (returned the
unresolved `repeat(2, minmax(0px, 1fr))` string) and reported a bogus `height:auto` — a harness
selector bug, not a CSS divergence, same bug class item 3 already fixed for `.card`/`h3`/buttons.
**Fix**: new `data-visual-audit="form-grid"` marker on the real, visible "Nova entrada" form-grid
in all three apps (purely additive attribute — Copa/BR2026 only ever had one `.form-grid` each,
so this didn't change their behavior, only makes the selector strategy uniform/future-proof
across all three). Confirmed: `gridTemplateColumns` is now `527px 527px` in all three (EQUAL).

**7 confirmed content/structure-driven, not token bugs — documented in `ALLOWLIST.json`**:

- `form-grid:height` — Copa's entry form has 5 fields (includes a static 'Valor' field showing
  the fixed entry price; BR2026/CDB2026 don't have this field) = 3 grid rows vs 2 for the other
  two apps. `.form-grid`'s own CSS is now byte-identical in all three (verified).
- `button-small:height` / `button-danger:height` — `.small-btn`/`.danger`/`button` CSS is
  byte-identical in all three (verified by diffing the stylesheets). `.admin-toolbar`'s default
  `align-items:stretch` stretches every button on the same wrapped flex row to match its tallest
  sibling. Copa's 13-button toolbar wraps these buttons onto a row with no full-size sibling
  (34px, natural); BR2026/CDB2026's 5-button toolbar puts them on the SAME row as the full-size
  'Sair'/logout button (46.5px, stretched) — confirmed via the Playwright probe reading each
  button's `boundingClientRect.top` (same `top` = same row = stretched). Same root cause as the
  already-approved `admin-toolbar:height` entry, cascading to its individual buttons — exactly the
  failure mode item 6 names ("diferenças de funcionalidade devem ser NOT_APPLICABLE ou JUSTIFIED,
  não comparadas como altura total").
- `game-card:gap` — BR2026's `.game-card` is its own internal `display:flex; flex-direction:
  column; gap:4px` layout (2 real stacked children); Copa's `.game-card`/CDB2026's
  `.confronto-card` are block layouts (not flex containers), so `gap` computes to `normal` for
  both. Already flagged in `bolao/br2026/css/styles.css`'s own comment as out of item 4's
  authorized scope.
- `game-card:height` — content/structure-driven: Copa (3 children), BR2026 (2 children + internal
  gap), CDB2026's `.confronto-card` (a deliberately different ida+volta component per
  CONSISTENCY_MATRIX item 72, INTENTIONALLY_DIFFERENT) all render different DOM structures with
  padding/border-radius/margin already token-aligned — same exclusion class as `main`/`card-base`
  height above.
- `status-badge:gap` — only visible with 2+ flex children; confirmed via the probe that all three
  apps render the 'encerrado' badge as a single text-node `<span>` (`childElementCount:0`) — the
  `gap:4px` BR2026/CDB2026 set (kept for potential future icon use) is currently inert, zero
  rendered effect. All other properties of this badge are already EQUAL.
- `status-badge:minHeight` — a `getComputedStyle` artifact of each app's own (already
  intentionally different) DOM structure: `min-height:auto` reports as the unresolved keyword
  `auto` when the badge is a flex ITEM of its immediate parent (BR2026: direct child of
  `.game-meta`, `display:flex`), but resolves to a concrete `0px` when it isn't (CDB2026: inside
  `.leg-info`, `display:block`, part of its ida+volta leg layout). Zero effect on the badge's
  actual rendered size (padding/font-size/border-radius, all EQUAL, fully determine it).

**Result**: `node bolao/scripts/audit_visual_consistency.mjs` now exits 0 — 365 EQUAL, 13
JUSTIFIED (7 prior + 7 new), 0 DIVERGENT. `node --check` clean on every `.js` in all three apps.
`audit_scoring.py` passes all three apps (scoring untouched).

**Housekeeping also folded into this version bump**: the prior commit (item 3/4 partial) touched
`index.html`/`css/styles.css`/`js/app.js` in all three apps but didn't bump `siteVersion` or add a
changelog entry — noted here rather than rewriting that commit's history. `siteVersion` bumped in
all three apps (Copa v4.167→v4.168, BR2026 v1.86→v1.87, CDB2026 v3.85→v3.86) and
`node bolao/scripts/cachebust.mjs write --app=copa2026,br2026,cdb2026` re-run so the `?v=` tag in
each `index.html` matches the new file contents (all three were stale after the `index.html`/
`config.js` edits above) — verified with `cachebust.mjs check` immediately after.

## v3.85 — 2026-08 — PR120-final review item 2: unify cache-bust (content-hash, not commit-SHA)

**Bug found by independent PR120 review**: two incompatible sources of truth for the `?v=`
cache-bust tag. `bolao/cdb2026/scripts/check_cachebust.mjs` computed a SHA-256 content hash of
the five critical files (css/styles.css, js/config.js, js/data.js, js/i18n.js, js/app.js);
`.github/workflows/sync_version.yml` independently used `git rev-parse --short HEAD` — a value
that changes on every commit regardless of whether it touched any of those five files, and is
never equal to the content hash. A workflow-applied tag would immediately fail the local
checker's own definition of "up to date", and vice versa.

**Fix — single shared source of truth**: new `bolao/scripts/cachebust.mjs` (top-level, cross-app,
same convention as `bolao/scripts/audit_visual_consistency.mjs`) owns the tag computation
(`computeTagFromFiles`/`computeAppTag`) and the insert-or-replace `?v=` rewrite
(`tagRegex`/`currentTags`/`rewriteTags`), plus a `checkApp(app, {write})` entry point and a CLI
(`node bolao/scripts/cachebust.mjs check|write [--app=...] [--root=...]`).

- `bolao/cdb2026/scripts/check_cachebust.mjs` no longer defines its own copy of any of this — it
  is now a thin CDB2026-scoped CLI wrapper that imports every function from the shared module and
  calls `checkApp("cdb2026", {write})`. Kept as its own file (not deleted) because the review's
  acceptance criterion is the literal command `node bolao/cdb2026/scripts/check_cachebust.mjs`
  (no `--write`) passing, and because `check_cachebust.test.mjs` imports `tagRegex`/`currentTags`/
  `rewriteTags` from this exact path — both keep working unchanged.
- `.github/workflows/sync_version.yml` no longer computes a commit-SHA tag for copa2026/br2026/
  cdb2026 — it calls `node bolao/scripts/cachebust.mjs write --app=copa2026,br2026,cdb2026`, the
  exact same code path the local checker imports from, not a bash/sed re-implementation.
  Powerball (`bolao/loterias/powerball/`) is explicitly out of scope for this branch (separate,
  already-registered PII findings — see `docs/bolao/FASE2.2_CORRECAO_FINAL_REPORT.md`), so its
  cache-bust step is untouched (still commit-SHA + sed), kept as its own separate workflow step so
  this fix doesn't ripple into a directory this branch must not touch.
- New `bolao/scripts/cachebust.integration.test.mjs` (8 tests, all passing) proves the full chain
  end to end against a throwaway fixture directory: index with no `?v=` → `checkApp({write:true})`
  inserts it → `checkApp({write:false})` (the checker) passes against that same file → a second
  write is byte-for-byte idempotent → the real CLI subprocess (the same invocation
  `sync_version.yml` uses) produces output byte-identical to calling the function directly → the
  workflow file is grepped for the literal `cachebust.mjs write --app=copa2026,br2026,cdb2026`
  invocation and for the absence of a live (non-comment, non-Powerball) `git rev-parse --short
  HEAD`, so a future edit that quietly reintroduces a second implementation fails this test
  instead of silently drifting apart again.
- **The five critical assets are now up to date in this commit** (not left to depend solely on
  the next CI run, per the review's explicit requirement): ran
  `node bolao/scripts/cachebust.mjs write --app=copa2026,br2026,cdb2026` locally and committed the
  resulting `index.html` changes for all three apps (copa2026 `?v=9bf6932b24fb`, br2026
  `?v=5032d96b0455`, cdb2026 `?v=5665a312bc80` — hashes as of this commit; they will change again
  the next time any of the five files change, by design).
- `node bolao/cdb2026/scripts/check_cachebust.mjs` (no `--write`) now exits 0 — the required
  acceptance criterion for this item.

No scoring/ranking/entry logic touched. `siteVersion` bumped in all three apps
(`v4.166→v4.167` Copa, `v1.85→v1.86` BR2026, `v3.84→v3.85` CDB2026) because their `index.html`
files all changed (new `?v=` tags) — see `bolao/copa2026/CHANGELOG.md` and
`bolao/br2026/CHANGELOG.md` for the brief cross-reference entries (full detail kept here, same
convention as the v3.80/v7-item audits).

## v3.84 — 2026-08 — Fase 2.2-correção item 8: `main` padding + `.form-grid` aligned to Copa

**Explicitly authorized by Eduardo** (previously deliberately left unapplied pending exactly this
authorization — see v3.66/`docs/bolao/FASE2.2_CORRECAO_FINAL_REPORT.md`). Two numeric-only CSS
changes, no HTML/JS touched (`main`'s `overflow-x:hidden; overflow-y:visible;`, added 2026-08-02
for the permanent side-scroll fix, is untouched — only the `padding` value changed):

- `main` padding: `16px 14px` → `20px 18px`, matching Copa (`bolao/copa2026/css/styles.css`,
  the platform's canonical visual reference). Only visible above the existing
  `@media (max-width: 900px)` breakpoint — that breakpoint already forced all three apps to the
  same `12px 10px`, so phone/tablet rendering (≤900px) is unchanged.
- `.form-grid`: `repeat(auto-fill, minmax(220px, 1fr))` gap `14px` → `repeat(2, minmax(0, 1fr))`
  gap `12px`, matching Copa. Added `.form-grid { grid-template-columns: 1fr }` inside the
  existing `@media (max-width: 900px)` block (this app didn't have one before — Copa did). Both
  uses of `.form-grid` in this app (the 4-field "Nova entrada" form and the 2-field "Buscar minha
  entrada" form) are even-numbered, so a fixed 2-column grid fits cleanly — no cramped odd field.

**Real finding, not just cosmetic**: without the new breakpoint override, the entry form
rendered as **3 cramped columns at 768px** (tablet width) under the old `auto-fill` rule —
verified via `getComputedStyle` probe (`gridTemplateColumns` resolved to
`227.328px 227.328px 227.328px`) and a real screenshot crop. Copa, at the same 768px width,
already collapsed to 1 column. So this fix also closes a real tablet-width layout gap versus
Copa, not only the >900px desktop padding/column-count alignment named in the original ask.

**Verification before applying**: captured real Playwright screenshots of the Palpites/entry form
at 320×568, 768×1024, and 1440×900, before and after, for CDB2026, BR2026, and Copa (unaffected
control). Confirmed: no new horizontal overflow at any viewport
(`document.documentElement.scrollWidth <= clientWidth`); the entry form now wraps into a clean
2×2 grid at 1440px; `.sticky-submit` is a normal in-flow block (`display:flex`, not
`position:fixed/sticky` despite the class name), so it can never overlap a form field regardless
of grid layout; 320px/768px renders match pre-fix exactly once the new breakpoint override is in
place (both converge to the same values Copa already used at those widths).

Re-ran `bolao/scripts/audit_visual_consistency.mjs`: `main:padding`, `form-grid:gap`, and
`form-grid:gridTemplateColumns` all flipped from DIVERGENT to EQUAL across all three apps (342
EQUAL / 1 JUSTIFIED / 21 DIVERGENT, down from 339/1/24 before — exactly this fix's 3-property
delta, nothing else moved). Remaining DIVERGENT for this component (`.form-grid:margin`, `0px` in
Copa vs `0px 0px 16px` here) was **not** in this item's authorized scope (only
`padding`/`grid-template-columns`/`gap` were named) — left unauthorized-but-documented rather
than silently fixed; see `docs/bolao/CONSISTENCY_MATRIX.md` and
`docs/bolao/evidence/visual-comparison/`.

`node --check`: clean. `audit_scoring.py`: 5/5 (CSS-only change, scoring untouched).

## v3.83 — 2026-08 — Fase 2.2-correção coord.#3: Playwright test suite validating aria-current="page"

New `bolao/scripts/test_aria_current_nav.mjs` (top-level, cross-app). Validates the
`aria-current="page"` nav decision (cherry-picked from `main` earlier in this branch) actually
works end-to-end in a real browser, for both mouse and keyboard, in all three apps — not just
that the source line exists.

Verified against the real `showSection()` implementation (read in all three `app.js` files
first, identical shape) before writing any assertion: `aria-current="page"` is set on the
matching `[data-section]` button and removed from every other one on every navigation, no
`aria-selected` anywhere in any of the three codebases (confirmed by grep — no mixed tab-widget
semantics to worry about, these are plain `<button>` elements, not `role="tab"`).

Checks per app: exactly one `aria-current="page"` on load; no `aria-selected` anywhere; a real
mouse click moves `aria-current` to exactly the clicked section and off the previous one; the
same transition works via keyboard alone (Tab-focus + Enter, not just a mouse click); the
`.active` CSS class and the `aria-current` attribute always point at the same element (proves the
visual indicator and the accessibility attribute can't drift apart); no horizontal overflow is
introduced by any navigation click.

**One test-authoring bug found and fixed while writing this** (worth noting for the same reason
as the two selector bugs found in item 7): the first version asserted "aria-current moved off the
previous section" unconditionally, which failed for BR2026 — its default active section is
already `ranking` (Palpites is disabled since entries closed), so clicking "Ranking" first is a
legitimate no-op with nothing to move away from. Not an app bug; the test assertion was too
strict for that case. Fixed to only run that specific check when the click is an actual
transition.

Copa: only "Ranking" is reachable via nav in archived mode (matches the harness's existing
treatment elsewhere in this branch), so its keyboard-activation test is skipped with an explicit
reason logged, not silently omitted.

Result: **all checks pass** across all three apps (initial state, 4 click transitions each for
BR2026/CDB2026, 1 for Copa, plus a keyboard-only transition for BR2026/CDB2026).
`audit_scoring.py`: 6/6, 5/5, 5/5 (unaffected).

## v3.82 — 2026-08 — Fase 2.2-correção item 9/coord.#6: side-by-side comparison montages (Copa | BR2026 | CDB2026)

New `bolao/scripts/make_visual_comparison_montages.mjs` (top-level, cross-app). Pure composition
of screenshots already captured by `capture_evidence.mjs`/`capture_admin_auth_evidence.mjs` — no
new page capture. This machine has neither ImageMagick nor Python's PIL (both checked, both
absent), so compositing reuses the same tool already installed for everything else in this
folder: render a small HTML page with three `<img>` columns via Playwright, screenshot that page.

7 screens (tabs, formulário de palpites, ranking, jogos, regras, admin login, admin autenticado)
× 4 viewports (320x568, 390x844, 768x1024, 1440x900 — the set from this correction round, not
the full 7-viewport set the underlying harness uses) = 28 montages in
`docs/bolao/evidence/visual-comparison/montage_<screen>_<viewport>.png` +
`montage_manifest.json`.

- **"Tabs" reuses each app's Ranking screenshot**, cropped to just the top strip (topbar+nav) via
  a fixed-height overflow:hidden container — Ranking exists for all three apps at every viewport,
  including archived Copa, so it was the only screen guaranteed available everywhere to crop from.
- **Missing screenshots are rendered as a labeled N/A placeholder with the real documented
  reason** (Copa archived → Palpites/Jogos/Regras/Admin nav hidden; BR2026 entries closed →
  Palpites nav disabled) — never a blank gap or a silently dropped column.
- `capture_admin_auth_evidence.mjs`'s viewport list extended from 3 to 4 entries (added
  390x844) so the "admin autenticado" montage has real data at all 4 requested viewports — 16
  captures now (was 12), still 0 failed.

Spot-checked visually (not just "the manifest says 28, done"): `montage_tabs_1440x900.png`
confirms the item-3 nav-column fix rendering correctly side by side (Copa 1 visible tab/archived,
BR2026 7, CDB2026 6, no dead columns in either); `montage_form_768x1024.png` confirms the N/A
placeholders read correctly with real reasons next to CDB2026's full rendered form.

Cross-app change, only CDB2026's own files touched directly (the viewport-list edit) plus the
new top-level script — `siteVersion` bumped here only, matching this branch's established
pattern for changes that don't touch another app's own `js/`/`css/`. `audit_scoring.py`: 5/5
(unaffected).

## v3.81 — 2026-08 — Fase 2.2-correção item 7/coord.#2: cross-app computed-style consistency audit

New `bolao/scripts/audit_visual_consistency.mjs` — deliberately at the top-level `bolao/scripts/`,
not under any single app's own `scripts/`, since this compares all three apps equally. Loads
each app with a fictional data fixture + a synthetic admin session (reusing the
`capture_admin_auth_evidence.mjs` sessionStorage technique from the previous commit — real
password never used), then reads `getComputedStyle()` for 26 components (topbar, brand,
competition selector, language buttons, tabs nav + active/inactive tab, main, card, h2, h3,
inputs, select, form-grid, primary/small/danger buttons, ranking row, game card, status badge,
paid badge, admin toolbar, admin card/row, rules-table cell, WhatsApp button) across 13
properties each (fontFamily/fontSize/fontWeight/lineHeight/letterSpacing/padding/margin/gap/
borderRadius/backgroundColor/color/height/minHeight/gridTemplateColumns — exactly the list
requested), classifying every comparison as EQUAL / EQUIVALENT / JUSTIFIED (cited reason) /
DIVERGENT (unexplained, flagged for review) / N/A.

**Two real selector bugs found and fixed while building this** (both worth noting because they
show why "verify the diff, don't just trust the tool ran" matters even for your own new code):
the `select` component was comparing Copa's real `#paymentMethod` against BR2026/CDB2026's
generic `select` tag match, which actually picked up `#bolaoSelect` (the competition switcher
pill, unrelated component, earlier in the DOM) — fixed to `#paymentMethod` explicitly in all
three, after which the apparent "divergence" (different font-size/weight/padding/border-radius)
disappeared entirely: **it was never a real design gap, purely a selector bug.** Same story for
`button-primary` (`button[type=submit]` matches nothing in any of the three apps — all three use
`type="button"` + JS delegation with different ids, `#saveEntry` vs `#saveEntryBtn`), which was
silently returning `null` for BR2026/CDB2026 before the fix.

**Result after both fixes**: 339 EQUAL, 1 JUSTIFIED, 24 DIVERGENT, 0 N/A. Output:
`docs/bolao/evidence/visual-comparison/audit_visual_consistency.{json,md}`. The Markdown report
includes explicit methodology notes (documented, not hidden) for: `height`/`minHeight` on
content-driven `height:auto` containers (varies with fixture content volume, not a design token —
`main`/`.card`/`.topbar`/admin components), BR2026's `.game-card` not rendering in this harness
(gated behind `_schedule.length`, which stays 0 since this script fakes an empty ESPN response,
same network policy as every other script in this folder), and `.card` comparing each app's
FIRST `.card` in DOM order, which may not be the same semantic card. Real, previously
undocumented findings surfaced (not fixed — findings are presented first, per
`docs/bolao/ENGINEERING_STANDARD.md`'s audit-first workflow): `h3` font-size/line-height/margin
diverges in CDB2026 specifically (Copa and BR2026 already match each other); `.rules-table td`
font-size/line-height diverges (padding was already known-equal per CONSISTENCY_MATRIX.md item
65, but font-size wasn't previously checked); `main` padding and `.form-grid` diverge exactly as
already flagged in this branch's earlier item-8 note (independent confirmation via a different
method).

Cross-app change — `siteVersion` bumped in all three apps' `config.js` (Copa v4.166, BR2026
v1.84, CDB2026 v3.81), matching entries in each app's own CHANGELOG.md. `audit_scoring.py`: 6/6,
5/5, 5/5 (unaffected — no scoring/logic touched).

## v3.80 — 2026-08 — Fase 2.2-correção item 6/coord.#4: authenticated-admin evidence capture (new harness script)

New `bolao/cdb2026/scripts/visual/capture_admin_auth_evidence.mjs` — the existing harness
(`capture_evidence.mjs`) only ever captured the Admin section's LOGIN form, since no synthetic
session existed to bypass it. This adds a real authenticated capture using the exact
`sessionStorage` keys each app's own `isAdminActive()` checks (verified by reading `app.js`
directly before writing anything, not assumed from a secondhand description):
`adminOk`+`adminUntil` for Copa, `br2026_adminUntil` for BR2026, `cdb2026_adminUntil` for
CDB2026. The real admin password is never used anywhere in this file.

- **Copa excluded, marked `notApplicable` (not skipped silently)**: `CONFIG.archived` hides the
  Admin nav button (`.hidden` class), same product decision already respected for
  Palpites/Jogos/Regras in `capture_evidence.mjs` — not worked around here either.
- **BR2026 + CDB2026**: captured both a "filled" state (existing 2-entry fixture, one paid one
  not) and an "empty" state (zero entries) at 3 viewports (320/768/1440) — 12 real screenshots.
  Each capture clicks the real Admin nav button (proves the button itself works, not just that
  the DOM can be forced), then verifies `#adminLogin` is actually hidden and `#adminArea` is
  actually visible before treating the capture as successful.
- Since `renderAdmin()` stacks toolbar + phases/results + payments + entries + audit log all
  inside one `#adminArea` in both apps, a single fullPage screenshot per viewport already shows
  the toolbar (including the destructive "Limpar tudo" button, visible but never clicked),
  results, payments (with mark-paid/unpaid buttons), entries (with delete buttons, visible but
  never clicked), and the audit log together — verified by reading the actual screenshots, not
  just trusting the manifest's `captured:true`.
- Output: `docs/bolao/evidence/visual/admin_auth_manifest.json` (separate from the main
  `manifest.json` — different record shape) + 12 new PNGs in the existing `br2026/`/`cdb2026/`
  evidence folders. Result: 13 entries, 12 captured, 1 notApplicable, 0 failed.
- **Not covered by this capture** (documented, not overclaimed): individual export button
  clicks, actually triggering a destructive action, and per-subsection isolated screenshots
  (everything renders in one long page here, which is how the real app looks, not a limitation
  worth working around).

Cross-app change (touches BR2026 evidence too) but only `cdb2026/scripts/visual/` gained a new
file — BR2026's own source (`js/`, `css/`) wasn't modified, so only CDB2026's `siteVersion` is
bumped here, matching the precedent set by this branch's item-1 cache-bust commit.
`audit_scoring.py`: 6/6, 5/5, 5/5 (unaffected — no scoring/logic touched).

## v3.79 — 2026-08 — Fase 2.2-correção item 3: desktop nav column count fixed (repeat(8)→repeat(6))

CDB2026's base `.nav` rule was already correct (`repeat(6, ...)`, matching its 6 real visible
buttons — Participantes/Pagamento live in a separate `.nav-secondary` container, not inside
`.nav`), but the `min-width:901px` desktop override had drifted to `repeat(8, ...)` (apparently
copied from Copa's own — then also stale — desktop rule). Fixed to `repeat(6, ...)`. Verified
visually at 1024px (Claude Browser): 6 equal-width columns, no dead space.

Added the same defensive last-row-orphan rule as Copa/BR2026 for consistency
(`:nth-child(3n+1):nth-last-child(1)` — the un-offset formula, since CDB2026 has no hidden
siblings inside `.nav` to account for). Currently inert (6 buttons = 2 full rows, no orphan
today) but keeps the three files' patterns aligned and protects against a future 7th nav button
silently reintroducing the same bug fixed in BR2026 this round.

Propagated across all three apps in the same round — see `bolao/copa2026/CHANGELOG.md` and
`bolao/br2026/CHANGELOG.md` for the full cross-app rationale. `audit_scoring.py`: 5/5
(unaffected).

## v3.78 — 2026-08 — Fase 2.2-correção itens 1/2/5: overflow real corrigido, harness de evidência recapturado com 0 failed/0 overflow

Rodada de correção depois de efetivamente RODAR o harness Playwright existente
(`bolao/cdb2026/scripts/visual/capture_evidence.mjs` + `check_manifest.mjs`) — a rodada anterior
desta mesma branch tinha documentado (incorretamente) que esse harness "não existe nesta branch";
ele existe e já estava commitado (`f0ea5ab`), só não tinha sido executado. Rodar de verdade contra
o código atual confirmou exatamente os dois achados que o Eduardo apontou:

1. **Overflow real em `cdb2026 Jogos@320x568`** (`.leg-info`, item 2): `.leg-info` concatena o
   texto de data/local E o badge `.game-status` (`${scoreOrDate}${statusChip}`) num único
   `<span>` com `white-space: nowrap`. Em telas estreitas essa string combinada é mais larga que o
   card, e o badge "Agendado" ficava empurrado pra fora da área visível — mascarado por
   `html,body{overflow-x:clip}` (sem barra de rolagem visível), mas genuinamente não renderizado
   dentro da área visível. Corrigido SEM usar `overflow-x:hidden` como solução única: no breakpoint
   `max-width:600px` já existente, `.leg-info` ganhou `white-space: normal` (permite quebrar entre
   o texto e o badge — o badge continua `white-space:nowrap` internamente, então o texto do próprio
   badge nunca quebra no meio) e `.leg-teams`/`.leg-info` ganharam `min-width: 0` (itens de grid
   default pra `min-width:auto`, que sozinho já anula qualquer regra de quebra/`max-width` e estoura
   a largura do card — confirmado testando que o `white-space:normal` sozinho não bastava).
   Verificado via `check_manifest.mjs`: `horizontalOverflow` zerado nas 112 entradas do manifesto,
   nos três apps, não só no caso que motivou a correção.
2. **7 capturas "Pagamento" reclassificadas de `failed` para `notApplicable`** (item 1): o botão de
   nav do CDB2026 pra essa seção tem `style="display:none"` PERMANENTE desde o commit `b8080aa`
   ("Hide CDB2026 Participantes/Pagamento nav (match BR2026)") — decisão de produto já tomada, não
   um defeito de renderização. Nenhum JS em `app.js` reativa esse botão (grep confirmou), então
   nenhuma fixture poderia torná-lo clicável. `capture_evidence.mjs` ganhou `notApplicable:
   ["Pagamento"]` na config do CDB2026, mesmo padrão já usado pra casos equivalentes do BR2026.
3. **Artefato de topbar duplicado nas screenshots** (item adicional, achado ao inspecionar a
   evidência): `fullPage:true` em páginas altas renderizava `.topbar` DUAS VEZES (posição normal
   no topo + de novo mais abaixo, onde "grudou" durante a captura de página inteira — quirk
   conhecido do Chromium/Playwright com `position:sticky` em screenshots `fullPage`, não um bug do
   app: rolagem real de usuário funciona normalmente). Corrigido injetando
   `.topbar{position:static!important}` via `page.addStyleTag()` só no momento da captura — nunca
   toca o CSS real dos apps, comportamento sticky em produção continua intacto.

**Resultado após recaptura completa**: `capture_evidence.mjs` → 112 entradas, 70 captured, 42
notApplicable, **0 failed** (era 7). `check_manifest.mjs` → **0 violações** (era 1: overflow do
CDB2026 Jogos). Evidência (`docs/bolao/evidence/visual/`) recapturada e commitada nesta mesma
rodada, refletindo o código atual (commit no momento da captura, não mais de 2026-08-01).

`python3 bolao/{copa2026,br2026,cdb2026}/scripts/audit_scoring.py` — os três passaram 5/5/5 depois
da mudança. `node --check` limpo em todos os `.js` dos três apps.

## v3.77 — 2026-08 — Fase 2.2-correção item 1: cache-bust tooling agora insere `?v=` ausente (não só substitui)

Achado real em produção durante a rodada de correção da Fase 2.2: os três `index.html`
(Copa, BR2026, CDB2026) hoje referenciam os cinco assets críticos (`styles.css`, `config.js`,
`data.js`, `i18n.js`, `app.js`) **sem nenhum `?v=`** — nem uma query antiga nem a atual. Tanto
`bolao/cdb2026/scripts/check_cachebust.mjs` quanto o `sed` do workflow `sync_version.yml` só
sabiam SUBSTITUIR uma query já existente; nenhum dos dois conseguia INSERIR uma ausente, então
ambos ficavam silenciosamente sem efeito nesse estado — o cache-bust está de fato quebrado hoje
nos três apps (bug de infraestrutura, não de scoring/regra de negócio).

- `check_cachebust.mjs`: `tagRegex()` agora casa o caminho relativo completo do asset
  (`js/config.js`), ancorado nas aspas ao redor (lookbehind/lookahead), com uma query `?v=<hex>`
  OPCIONAL — cobre `"js/config.js"` (sem query) e `"js/config.js?v=abc"` (query antiga) com a
  mesma expressão, sempre produzindo `"js/config.js?v=<hash-atual>"`.
- `--write` só anuncia sucesso depois de: (1) escrever o arquivo; (2) reler do disco de forma
  independente; (3) rodar a mesma validação do modo de checagem; (4) confirmar que os cinco
  assets têm a tag esperada — antes só assumia que a escrita em memória tinha funcionado.
- Novo `check_cachebust.test.mjs` (Node `node:test`, sem dependência nova) cobre: query ausente,
  query antiga, query já correta (idempotência), múltiplos assets misturados, e duas execuções
  consecutivas de `rewriteTags()` produzindo o mesmo resultado.
- `sync_version.yml`: o `sed` global (`s/?v=[^"' >]*/.../g`, que também exigia uma query já
  existente) foi trocado por um laço por asset que casa o valor do atributo entre aspas
  (`(["'])REL(\?v=...)?`) e sempre reescreve para `REL?v=<sha>` — mesma correção
  inserir-ou-substituir aplicada ao script Node. Testado manualmente (fora do CI) simulando o novo
  `sed` sobre uma cópia de `bolao/cdb2026/index.html`: insere corretamente quando a query está
  ausente, substitui corretamente quando está desatualizada, e é idempotente numa segunda
  execução.

**Escopo desta mudança**: só a ferramenta (script + workflow). `index.html` dos três apps **não**
foi editado à mão nesta rodada — por instrução explícita de Eduardo (bot `sync_version.yml` é
quem deve tocar o `?v=`, edição manual já causou conflito de janela de deploy antes). O
`?v=` ausente nos três `index.html` continua ausente até o próximo push real em `main` que toque
JS/CSS de algum dos apps, quando o workflow corrigido vai preencher os cinco assets dos quatro
apps cobertos (Copa, BR2026, CDB2026, Powerball) de uma vez.

Categoria: `PLATFORM_SHARED` (tooling de infraestrutura, não específico de torneio). Afeta os
quatro apps que o workflow cobre; só o `check_cachebust.mjs` (específico do CDB2026) teve
`siteVersion` bumped aqui porque foi o único arquivo de app tocado nesta rodada — Copa e BR2026
não tiveram nenhum arquivo alterado, então não recebem bump de versão por esta mudança isolada de
workflow compartilhado.

`python3 bolao/cdb2026/scripts/audit_scoring.py` rodado após a mudança — scoring não tocado.

## v3.76 — 2026-08-02 — Fix: per-match result email breakdown table wasn't sorted by its own points

Eduardo pasted a sent email as evidence: the "Entrada | Palpite | Pts | Detalhes" table for a
single leg's result wasn't ordered by its own "Pts" column at all (10/5/5/10/10/5/5/5/5/5/5/5, no
visible pattern). Root cause: `build_html()`'s breakdown loop reused `scored`'s order, which is
the SEASON-TOTAL ranking (`score_entry_total()` across every match played so far) — a completely
different sort key from what a given entry earned on *this* leg. Copa's equivalent script already
avoids this (`breakdown_scored`, its own separate sort distinct from the season-ranking `scored`)
— CDB2026 was the one that had skipped that separation, not a platform-wide bug; BR2026 has no
equivalent per-match breakdown table to check.

Fixed: the breakdown is now built as its own list, sorted by (this leg's points, descending),
then (entry name, alphabetical) as Eduardo asked — computed after any tie-qualification bonus is
folded in, since that's part of "this game's" score too. Sort verified against the exact pasted
data (10-pt entries first, alphabetical among ties; then all 5-pt entries, alphabetical).
`audit_scoring.py`: 5/5 (score/ranking computation itself untouched — this only reordered how one
already-correct number is displayed).

## v3.75 — 2026-08-02 — Tab nav: `aria-current="page"` on the active section button

Propagated from Copa (v4.164) per the Fase 2.2 visual/accessibility audit
(`docs/bolao/VISUAL_PARITY_MATRIX.md`): `showSection()` now toggles `aria-current="page"` on the
active `.nav button[data-section]` (removed on the rest), same shape as Copa/BR2026. No visual
change, no scoring/logic touched. `audit_scoring.py`: 5/5.

## v3.74 — 2026-08-02 — Aba "Jogos" alinhada 100% ao look and feel/comportamento da Copa: chips de status, placar ao vivo, auto-scroll pro próximo jogo

Eduardo: "A tab jogos da cdb e brasileirão devem funcionar da mesma maneira que copa do mundo e
ter o mesmo look and feel. E por default deve ir automaticamente para o próximo jogo. verifique
isso 100% sem retirar informações ou funcionalidades." Auditoria confirmou: BR2026 já tinha esse
comportamento (código idêntico ao padrão da Copa) — só faltava no CDB2026. Três gaps reais
encontrados e corrigidos, nenhuma informação existente removida:

1. **Chip de status por perna** (`.game-status pre/live/post/postponed`) — CDB2026 só mostrava a
   data OU o placar cru, sem rótulo nenhum; Copa/BR2026 sempre mostram um chip colorido. Aplicado
   a toda perna, reaproveitando o CSS já portado (e nunca usado fora de "Adiado") desde a v3.26.
2. **Placar/relógio ao vivo dentro da aba Jogos** — uma perna em andamento continuava mostrando
   só a data antiga na lista de jogos, como se ainda não tivesse começado (só o card `#liveTieCard`
   isolado do topo mostrava o placar real). Agora consulta `_liveTies` e mostra placar + relógio
   ao vivo (já reconciliado pelo fix da v3.73) direto na perna, com borda vermelha igual ao
   `.game-card.is-live` da Copa.
3. **Auto-scroll pro próximo jogo ao abrir a aba** — não existia. Novo `nextUpcomingLegKey()`,
   que reusa `flatLegsChronological()` (ordem cronológica real por PERNA, não por confronto, já
   usado por "Ver palpites"/comprovante/CSV desde a v3.67) em vez do "primeiro `.pre` em ordem de
   DOM" que basta pra Copa/BR2026 — como o CDB2026 agrupa ida+volta no mesmo card por confronto, a
   volta (ainda sem data) de um confronto já iniciado apareceria ANTES da ida de outro confronto
   com data mais próxima se só a ordem de DOM fosse usada. Exclui pernas já ao vivo (mesmo
   critério de Copa/BR2026 — o jogo ao vivo já tem destaque próprio no topo).

**Estrutura de card por CONFRONTO (ida+volta agrupadas, com agregado/"quem avança") preservada
integralmente** — é `TOURNAMENT_SPECIFIC` (mata-mata de duas pernas, sem equivalente na Copa/
BR2026), não uma divergência a remover. Nenhuma informação existente foi tirada (venue, agregado,
classificado, rótulo ida/volta, chip de adiado — todos continuam, só ganharam o chip de status
novo ao lado).

Verificado com Playwright contra estado real de produção + partida ao vivo simulada (mesmo mock
Santos × Remo da v3.73): confronto-cards/agregados/"quem avança" idênticos a antes; chip de status
em toda perna confirmado; placar+relógio ao vivo com borda vermelha confirmado na perna ao vivo;
auto-scroll confirmado levando à perna correta (excluindo a que já está ao vivo). `node --check`:
OK. `audit_scoring.py` das 3 apps (5/5 cada), `audit_golden_master.mjs` (37/37) e
`audit_integrity.py` (0 erro) re-rodados — scoring não tocado, só exibição/navegação da aba Jogos.

## v3.73 — 2026-08-02 — Relógio ao vivo mostrava acréscimo menor do que um lance já listado abaixo dele

Eduardo, print do card ao vivo: "O cronometro esta errado, veja que mostra +1 mas logo abaixo
teve lances bem depois desse tempo." Confirmado: relógio mostrava "90:11 (+1)" com um lance já
listado logo abaixo em "90'+5'" — 5 minutos de acréscimo já confirmado, mas o relógio ainda dizia
só 1. Causa: o relógio usa `comp.status.clock` da ESPN (via `formatMatchClock()`), enquanto a
lista de lances usa `details[].clock.value`/`keyEvents[].clock.value` de cada evento
(`extractMatchPlays()`) — dois campos DIFERENTES da mesma resposta da ESPN, que às vezes vêm fora
de sincronia entre si (o campo do relógio geral atrasado em relação ao timestamp de um evento já
confirmado), principalmente perto do fim do tempo normal/acréscimos. Não é bug de polling nem de
interpolação local daqui — é a própria ESPN reportando os dois campos com valores diferentes na
mesma resposta.

Corrigido em `pollLiveTies()`: depois de calcular o relógio mesclado (`mergeLiveClock()`), compara
com o `clock.value` mais recente entre os lances já extraídos (`ev.plays`) e usa o maior dos dois
— o relógio exibido nunca mostra menos tempo decorrido do que um lance que já está listado abaixo
dele. Só ajusta o número usado no relógio; não mexe em `clockPaused`/`isHalftime`/`isPenalties`
nem na lógica de detecção de pausa (`detectClockPaused()`), que tem histórico próprio de ajuste
fino (ver v3.6x) e não fazia parte do problema reportado aqui.

Reproduzido com Playwright + mock de partida ao vivo (Santos × Remo, `status.clock` propositalmente
atrasado em relação ao `clock.value` dos 3 lances do print, mesmos textos/times/minutos):
relógio ia de "90:11 (+1)" pra "95:03 (+6)" depois da correção, batendo com o lance mais recente
("90'+5'") em vez de ficar atrás dele. `node --check`: OK. `audit_scoring.py` das 3 apps (5/5
cada), `audit_golden_master.mjs` (37/37, não testa este caminho — relógio ao vivo não afeta
`matchPoints()`/`scoreEntry()`) e `audit_integrity.py` (0 erro) re-rodados — scoring não tocado.

## v3.72 — 2026-08-02 — Side-scroll continuava permanente: contenção adicionada direto em .topbar e main

Eduardo, novo print (mesmo bug da v3.70/v3.71): "Still the same." Perguntei os detalhes que
faltavam pra não continuar chutando às cegas: confirmou que a rolagem horizontal é **permanente**
(a tela realmente fica mais larga, dá pra arrastar de um lado pro outro à vontade — não é um
solavanco que volta sozinho) e acontece **já ao carregar a página/trocar de aba**, não só ao
rolar. Isso descarta o diagnóstico de "bounce elástico" das duas versões anteriores — é overflow
REAL de algum elemento, e `overflow-x: clip`/`overscroll-behavior-x` em `html, body` não estavam
resolvendo porque não é (só) sobre o comportamento elástico do WebKit.

Não foi possível reproduzir no Chromium do sandbox mesmo simulando uma partida ao vivo real
(Santos × Remo com gol, cartão amarelo do Neymar e duas substituições, dados idênticos ao print)
contra o estado real de produção — `document.documentElement.scrollWidth` sempre igual a
`window.innerWidth`, nenhum elemento com `getBoundingClientRect()` ultrapassando a viewport.
Suspeita não confirmada (sem acesso a um dispositivo iOS real pra inspecionar): `.topbar` é o
único elemento `position: sticky` da página, e o comentário original da v3.36 já registrava que
`overflow-x: clip` em `html, body` pode não impedir um ancestral sticky de vazar overflow
horizontal em alguns motores.

Adicionada uma camada de contenção defensiva direto nos dois elementos mais próximos do
provável vazamento, já que não dá pra confirmar a causa exata sem o dispositivo real:
- `.topbar { width: 100%; overflow-x: hidden; overflow-y: visible; }`
- `main { overflow-x: hidden; overflow-y: visible; }` (o `overflow-y: visible` explícito é
  obrigatório nos dois — especificar só `overflow-x` faz o `overflow-y` computado virar `auto`
  pela regra do CSS2.1, o que transformaria esses elementos em scroll containers próprios e
  quebraria o `.sticky-submit` do formulário de palpites, corrigido na Fase 2.2).

Verificado com Playwright (estado real de produção + partida ao vivo simulada): página renderiza
igual, sem overflow detectável, `main`/`.topbar` mantêm o comportamento visual normal. **Ainda
não é uma confirmação de que isso resolve no dispositivo real do Eduardo** — sem um iPhone pra
testar, meu próximo passo se "still the same" persistir é pedir uma GRAVAÇÃO DE TELA (não só
print) pra ver o exato instante em que acontece.

`node --check`: OK (mudança só de CSS). `audit_scoring.py` das 3 apps (5/5 cada),
`audit_golden_master.mjs` (37/37) e `audit_integrity.py` (0 erro) re-rodados — scoring não
tocado.

## v3.71 — 2026-08-02 — Correção de diagnóstico: v3.70 dizia "Safari", era Chrome no iPhone

Eduardo: "This was on chrome not safari." A v3.70 (abaixo) atribuiu o side-scroll ao bounce
elástico do "iOS Safari" — impreciso. Confirmado com Eduardo: era Chrome no iPhone, não Safari.
**Isso não muda o motor real nem o fix**: a Apple obriga todo navegador no iOS (Chrome, Firefox,
etc.) a rodar sobre o WKWebView — o MESMO motor de renderização do Safari, com o mesmo bounce
elástico nativo. "Chrome no iOS" troca só a UI em volta da página (barra de endereço, abas), não
o motor que decide o bounce horizontal. O fix da v3.70 (`overscroll-behavior-x: none`/`contain`)
se aplica igual, independente de qual navegador iOS está sendo usado — nenhuma mudança de código
nesta versão, só correção da nota/comentário que dizia "Safari" especificamente (agora "iOS" /
"WKWebView", cobrindo qualquer navegador da plataforma). Comentário em
`bolao/cdb2026/css/styles.css` atualizado para registrar o histórico completo (diagnóstico
original + correção), em vez de reescrever silenciosamente.

`node --check`: OK (nenhum código tocado). `audit_scoring.py` das 3 apps: 5/5 cada, sem impacto.

## v3.70 — 2026-08-02 — Side-scroll horizontal (rubber-band do iOS Safari) voltou; reforçado com overscroll-behavior-x

Eduardo, print do Ranking: "O dimensionamento da tela voltou a ter esse problema de scroll
vertical" (visualmente é rolagem HORIZONTAL — texto alinhado à esquerda cortado, "Ranking"
aparecendo como "anking", "Pontuação" como "ontuação", conteúdo à direita como "POT $60" e a
tabela intactos). Mesma classe de bug já documentada e supostamente resolvida em v3.31/v3.36:
o `.topbar` (sticky + `backdrop-filter`, idêntico nos 3 apps) deixa o iOS Safari fazer um bounce
elástico horizontal na borda da página que `overflow-x: hidden`/`clip` sozinho não elimina 100%,
só reduz. A tabela "Ver palpites" ficou mais larga na v3.66 (4ª coluna, "Resultado real"), o que
deixa esse bounce mais perceptível ao arrastar dentro dela.

Reforçado com `overscroll-behavior-x` (mecanismo mais novo e mais direto — desliga o bounce
elástico do navegador em vez de só recortar seu efeito visual):
- `html, body { overscroll-behavior-x: none; }` (além do `overflow-x: clip` já existente).
- `.picks-detail { overscroll-behavior-x: contain; }` — impede que arrastar até a borda da
  tabela "encadeie" pro scroll da página inteira.

Não reproduzido no Chromium do sandbox (mesma limitação já registrada na v3.36 — esse bounce
elástico é específico do WebKit/iOS Safari, sem equivalente no Chromium). Copa e BR2026 têm o
mesmo `.topbar` e o mesmo `overflow-x: clip` sem `overscroll-behavior-x` — registrado em
`CONSISTENCY_MATRIX.md` como candidato ao mesmo reforço preventivo, não aplicado lá nesta tarefa
(não reportado nos outros dois apps; Copa é produção, só recebe patches avaliados
individualmente).

`node --check`: OK (mudança só de CSS). `audit_scoring.py` das 3 apps (5/5 cada),
`audit_golden_master.mjs` (37/37) e `audit_integrity.py` (0 erro) re-rodados — scoring não
tocado.

## v3.69 — 2026-08-02 — Card ao vivo (gols/cartões/substituições) puxava a rolagem pra cima sozinho a cada segundo

Eduardo: "Quando mexo no drop down onde mostra cartões substituição e gols ele fica voltando para
cima, rolo para baixo e fica puxando para cima. Isso foi corrigido na copa do mundo." A caixa
`.live-plays` (lista de gols/cartões/substituições do jogo ao vivo, `max-height:100px;
overflow-y:auto` — o "dropdown" rolável a que ele se refere) já tinha sido portada da Copa com a
CSS certa, mas SEM a parte de JS que preserva o `scrollTop` -- `renderLiveTieCard()` roda a cada
tick de 1s do relógio ao vivo (`setInterval` em `init()`) e reconstrói `card.innerHTML` inteiro
toda vez, recriando a caixa `.live-plays` do zero e zerando a rolagem dela. No meio de rolar pra
baixo pra ler cartões/substituições mais antigos, a caixa "puxa pra cima" sozinha a cada segundo.

Mesmo bug e mesmo fix já existente na Copa (`captureLivePlaysScroll`/`restoreLivePlaysScroll`,
`bolao/copa2026/js/app.js`) e no BR2026 (mesma lógica inline em `renderLiveTieCard()`,
`bolao/br2026/js/app.js` ~L1679-1687) — só faltava aqui. Portadas as duas funções e chamadas ao
redor do `card.innerHTML = ...` de `renderLiveTieCard()`: captura o `scrollTop` de cada caixa
`.live-plays[data-plays-match]` antes de reconstruir o HTML, restaura depois.

Sem jogo ao vivo no momento da mudança (Vasco × Fluminense já encerrado) para reproduzir com
Playwright contra um evento ao vivo real — verificado por leitura de código e comparação
funcional linha a linha contra a implementação já comprovada da Copa (mesmo padrão exato:
capturar antes do `innerHTML =`, restaurar depois, mesma chave `data-plays-match`). `node
--check`: OK. `audit_scoring.py` das 3 apps (5/5 cada), `audit_golden_master.mjs` (37/37) e
`audit_integrity.py` (0 erro) re-rodados — scoring não tocado, só rolagem de um widget de
exibição.

## v3.68 — 2026-08-02 — Removido rótulo "(Jogo de ida)"/"(Jogo de volta)" do Ver palpites e do comprovante

Eduardo: "Pode tirar jogo de ida e volta, as pessoas sabem disso pois a ordem do time está
correta." A ordem casa/fora dos nomes de time já identifica a perna (ex.: "Vasco × Fluminense"
é a ida, "Fluminense × Vasco" é a volta) — o sufixo era redundante nas duas telas
participante-facing que listam pernas: `renderPickDisplay()` (Ver palpites do Ranking) e
`receiptHtml()` (comprovante por e-mail). Removido dos dois.

`exportCsv()` (exportação do admin) **não** foi alterado — é ferramenta interna do Eduardo, não
"as pessoas" a quem a mensagem se refere, e o rótulo ajuda a escanear várias entradas numa linha
só sem precisar decorar a orientação casa/fora de cada confronto. `renderPickForm()`/
`renderGamesSection()` também não foram tocados — continuam com "(Jogo de ida)"/"(Jogo de volta)"
como cabeçalho de cada linha do cartão do confronto, onde o rótulo orienta qual perna aquele
campo/linha é (função diferente do "Ver palpites", que já lista os dois placares separados).

Reproduzido com estado real de produção (Playwright): confirmado que as linhas do Ver palpites
não têm mais o sufixo, mantendo a ordem cronológica da v3.67. `node --check`: OK.
`audit_scoring.py` das 3 apps (5/5 cada), `audit_golden_master.mjs` (37/37) e
`audit_integrity.py` (0 erro) re-rodados — scoring não tocado, só rótulo de exibição.

## v3.67 — 2026-08-02 — "Ver palpites" fora de ordem cronológica de novo: era ordenado por CONFRONTO, não por PERNA

Eduardo, print do Ranking → Ver palpites: "Mais um ajuste cirúrgico os jogos precisam ser em
ordem cronológica aqui." A v3.65 já tinha corrigido a ordenação de "crua/insersão" para
"cronológica", mas só no nível do CONFRONTO: `firstLegKickoffMs()` ordenava as TIES pela data da
ida e depois listava ida+volta daquele confronto sempre juntas, mesmo quando a volta ainda nem
tem data marcada (`null`) ou quando a volta de um confronto acontece antes da ida de outro. No
print, a volta (ainda sem data, `kickoff: null`) do Vasco × Fluminense aparecia logo depois da
ida do Vasco, na frente da ida do Atlético-MG × Juventude (que JÁ tem data e acontece antes) —
essa é a ordem "por confronto", não a ordem real dos jogos.

Corrigido com uma função nova, `flatLegsChronological(s, phase)`: em vez de ordenar confrontos e
listar as duas pernas de cada um juntas, agora monta uma lista achatada de TODAS as pernas de
todos os confrontos da fase e ordena essa lista pela data real de CADA perna individualmente
(pernas sem data ainda ficam no fim, na ordem em que já estavam — mesmo critério de antes).
Aplicada nas 3 telas que listam pernas numa tabela linear — as mesmas que ganharam o fix da v3.65
com o mesmo comentário de achado: `renderPickDisplay()` (Ver palpites do Ranking), `receiptHtml()`
(comprovante por e-mail) e `exportCsv()` (exportação do admin). A linha "Classificado" (aparece
quando o confronto já foi decidido) passou a ser emitida logo após a perna decisiva (a volta, ou
a única partida em fase de jogo único) em vez de sempre logo após a ida, acompanhando a nova
ordem. `renderPickForm()` (formulário de palpites) e `renderGamesSection()` (aba Jogos) **não**
foram alterados — cada um é propositalmente um cartão por confronto inteiro (ida e volta juntas),
não uma lista linear de jogos, então não tinham esse bug.

Reproduzido com estado real de produção (Playwright + Supabase): confirmado que as 8 idas
conhecidas agora aparecem em ordem real de horário (Vasco 01/08 17h30 → Atlético-MG 19h30 →
Santos 21h → Palmeiras 02/08 16h → Mirassol 18h → Chapecoense 18h30 → Internacional 19h30 →
Athletico-PR 03/08 21h), com as 8 voltas (ainda sem data) depois, em vez de intercaladas por
confronto. `node --check`: OK. `audit_scoring.py` das 3 apps (5/5 cada), `audit_golden_master.mjs`
(37/37) e `audit_integrity.py` (0 erro) re-rodados — scoring não tocado, só ordenação de exibição.

## v3.66 — 2026-08-01 — "Ver palpites" ganha coluna de resultado real (paridade estrutural com a Copa)

Eduardo, depois da v3.65: "The format needs to match 100% Copa do Mundo." Auditoria de estrutura
(não só peso de fonte desta vez): a tabela `picksTable()` da Copa sempre mostra o placar
palpitado **e** o resultado real lado a lado (colunas "Placar"/"Real"), pra quem está olhando
poder comparar os dois sem sair da tela. `renderPickDisplay()` do CDB2026 só mostrava o placar
palpitado — sem coluna nenhuma pro que realmente aconteceu em campo. Gap real, não só cosmético.

Adicionada coluna "Resultado real" (`receiptColReal`, novo em `i18n.js`) entre "Placar palpitado"
e "Pts", lendo `tie.matches[leg].goalsHome/goalsAway` (mesma orientação de casa/fora já usada por
`matchPoints()` — nenhum dado novo, só exposição do que já existe no estado). "—" quando o jogo
ainda não tem resultado, igual ao padrão da Copa (`hasRealScore ? ... : "—"`). Linha de
"Classificado" também ganhou a mesma coluna, mostrando quem realmente avançou (só depois de
`tie.qualifiedTeamId` setado). Linhas de campeão/vice previsto mostram "—" no lugar (não existe
"resultado real" pra bônus de pódio ainda não decidido).

Reproduzido visualmente com estado real de produção (Playwright + Supabase, uma entrada real):
confirmado que Vasco × Fluminense (jogo já disputado, 0×0) agora mostra "0 × 0"
na coluna Real ao lado do palpite "1 × 1", igual à Copa mostraria. `node --check`: OK.
`audit_scoring.py` das 3 apps (5/5 cada), `audit_golden_master.mjs` (37/37) e
`audit_integrity.py` (0 erro) re-rodados — scoring não tocado, só exibição.

## v3.65 — 2026-08-01 — Negrito inconsistente no "Ver palpites" do Ranking: alvo real era o destaque de linha por acerto/erro, não .tie-locked-score

Eduardo, depois da v3.64 (que só tocou `.tie-locked-score`, do formulário de palpites):
"Negrito e não negrito continua. Essa parte ai do ranking tem que ser exatamente com o mesmo
formato e ux da copa do mundo. Já discutimos isso. Verifique 100%!" — com print da tabela
"Confronto | Placar palpitado | Pts" do Ranking → "Ver palpites", que é `renderPickDisplay()`,
uma função **diferente** da que a v3.64 mexeu.

**Achado real (via reprodução visual com dados reais de produção, Playwright, não só leitura de
código):** comparação linha a linha entre `renderPickDisplay()` (CDB2026) e `picksTable()` (Copa,
referência visual canônica) mostrou que a estrutura de negrito já era idêntica nas duas (nome do
time em `<td>` simples, só o placar palpitado em `<b>`) — isso não era a causa. A causa real:
`renderPickDisplay()` também aplicava uma classe de linha (`pick-exact`/`pick-partial`/
`pick-miss`) que dá fundo verde/amarelo às linhas já pontuadas e `opacity: .7` às linhas erradas
— um padrão que existe no BR2026 (`.pick-group`) mas **não existe na Copa**, cujo `picksTable()`
nunca aplica classe nenhuma nas linhas (`<tr>` sempre plana, só a célula de Pts muda de cor).
Numa tela real (Playwright + estado real de produção via Supabase), linhas com `opacity: .7`
ficam visivelmente mais claras/fracas ao lado de linhas com fundo colorido e opacidade cheia —
o efeito lido como "não negrito" vs. "negrito" por quem está olhando o print, mesmo sem diferença
de `font-weight` nenhuma no código.

Corrigido — `renderPickDisplay()` não aplica mais classe de linha (`<tr>` sempre plana, igual à
Copa); a célula "Classificado" (nome do time avançando) e as linhas de bônus previsto de
campeão/vice também deixaram de usar `<b>` no nome do time — só o placar numérico fica em negrito
em toda a tabela, igual à Copa em 100%. Removidas as regras CSS `.picks-detail tr.pick-exact`/
`.pick-partial`/`.pick-miss` de `bolao/cdb2026/css/styles.css` (ficaram sem uso).
`.tie-locked-score` (v3.64, formulário de palpites — componente diferente) não foi revertido,
continua correto para o que resolvia.

**BR2026 tem o mesmo padrão de linha colorida** (`.pick-group`/`.pick-exact`/`.pick-miss` em
`bolao/br2026/js/app.js`/`css/styles.css`) — não alterado nesta tarefa (não pedido, BR2026 ainda
não publicado); registrar em `docs/bolao/CONSISTENCY_MATRIX.md` como divergência conhecida da
Copa a avaliar separadamente.

Reproduzido visualmente com o estado real de produção (Supabase, uma entrada real) via Playwright
antes e depois da correção — HTML da tabela confirmado sem nenhuma classe de
linha e sem `<b>` fora da coluna de placar. `node --check`: OK. `audit_scoring.py` das 3 apps
(5/5 cada), `audit_golden_master.mjs` (37/37) e `audit_integrity.py` (0 erro) re-rodados —
scoring não tocado, só marcação/CSS de exibição.

## v3.64 — 2026-08-01 — Nav Participantes/Pagamento escondidos (paridade com BR2026); nome de time em negrito consistente

Eduardo, mesma mensagem: confirmou a tabela de regras (já correta desde a v3.63, sem mudança de
código aqui — só confirmação) e pediu três ajustes de UI:

- **Nav Participantes/Pagamento escondidos**: "Deixe aparecer somente os mesmos botões que estão
  disponíveis no br2026 nesse momento agora que a competição começou." BR2026 e Copa já escondem
  esses dois botões (`style="display:none"`, ver `bolao/br2026/index.html` #106) — CDB2026 ainda
  os mostrava no nav secundário. Mesmo tratamento aplicado aqui: um `style="display:none"` por
  botão, nenhuma lógica JS tocada, as seções `#participants`/`#payment` continuam existindo e
  renderizando normalmente (só não têm mais botão de nav apontando pra elas) — mesmo padrão
  "dead nav" seguro já usado nos outros dois apps.
- **Nome de time em negrito inconsistente**: "Nos palpites alguns jogos estão em bold e outros
  não no display." Achado: `.tie-team-name` (linha de palpite ainda ABERTA, antes do cutoff da
  fase) tinha `font-weight: 700`, mas `.tie-locked-score` (linha já TRAVADA — confronto decidido
  ou fase com cutoff vencido) não tinha peso de fonte nenhum, então o mesmo tipo de informação
  (nome do time) mudava de peso visual só por causa do estado do cutoff. Corrigido —
  `.tie-locked-score` agora tem o mesmo `font-weight: 700`.
- **Regras confirmadas, sem mudança**: a tabela de pontuação e os 3 critérios de desempate já
  batiam com o que Eduardo colou (idêntico ao estado deixado pela v3.63) — nada a corrigir aqui,
  só confirmação de que está certo.

Sem e-mail enviado (Eduardo: "Esse é a regra correta, não precisa mandar novo email só ajusta
para o próximo e atualiza o ranking e o site" / "No need to send!!") — ranking e site já
refletem a fórmula certa automaticamente (`scoreEntry()` sempre calcula ao vivo a partir de
`config.js`, nunca há um total armazenado que precisasse ser recalculado à parte).

`audit_scoring.py` das 3 apps, `audit_state_merge.mjs`, `audit_golden_master.mjs`,
`audit_integrity.py --self-test`, `check_sticky_overlap.mjs` re-rodados — todos passando
(mudança só de nav/CSS, scoring não tocado).

## v3.63 — 2026-08-01 — REVERSÃO da v3.62: tier "resultado certo" restaurado (não era um bug); texto do e-mail mais claro; tiebreak Z→A removido (era só cosmético)

**A v3.62 (abaixo) estava errada.** Eduardo colou a tabela de regras completa do site e pediu
auditoria: "Sistema de pontuação ... Resultado certo (vitória/derrota/empate), placar não exato
5 ... Audite isso de acordo com o email enviado e o ranking atual." A remoção do tier `result`
na v3.62 partiu de uma comparação com a fórmula da Copa do Mundo (que só tem placar exato + gols
de um time) e concluiu, **incorretamente**, que isso era uma divergência a corrigir. Não é: o
CDB2026 sempre teve 3 tiers de pontuação por partida, documentados desde 2026-07-13 em
`CDB2026_RULES_AND_MODEL.md` §3.3 e nunca contestados por Eduardo até a v3.62 remover o tier —
"mesmos valores da Copa do Mundo" é sobre os VALORES em pontos (10/5/1), não sobre quais
categorias existem. CDB2026 e Copa do Mundo não precisam ter os mesmos tiers de pontuação.

**Revertido em todos os lugares que a v3.62 tinha alterado:**
- `js/config.js`, `js/app.js` (`matchPoints()`/`explainScore()`/`renderRules()`), `js/i18n.js` —
  restaurados a partir do commit anterior à v3.62 (`git show` do parent, não retype manual, pra
  eliminar risco de erro de transcrição).
- `scripts/audit_scoring.py`, `scripts/audit_integrity.py` — mesma restauração; ambos ganharam
  uma nota no docstring documentando os dois incidentes (a remoção errada e a reversão), sem
  reescrever silenciosamente.
- `scripts/audit_golden_master.mjs` — valores voltam a bater com o golden master original
  (`e-bravo`: 0→15 pts de novo) — mais o ajuste da remoção do tiebreak Z→A (ver abaixo).
- `docs/bolao/CDB2026_RULES_AND_MODEL.md` §3.3 — a nota de correção da v3.62 (que dizia o tier
  ter sido removido) foi por sua vez corrigida, explicando que a remoção foi revertida; a tabela
  original (nunca errada) permanece intacta.

**Texto do e-mail mais claro** (Eduardo: "Talvez precise ficar mais claro no email qual foi a
pontuação e por que pontuou"): a linha de detalhe do palpite agora diz explicitamente
"+5 resultado certo (vitória/empate/derrota) — placar não exato" em vez de só "+5 resultado
certo" — mesma mudança em `app.js`'s `explainScore()` e em `send_result_email.py`. Uma
**segunda correção foi enviada aos 12 participantes reais** deixando claro que a categoria
"resultado certo" É válida (a v3.62 tinha, por engano, dito o contrário no e-mail de correção
anterior) e mostrando a pontuação certa, mais clara, do mesmo jogo (Vasco 0–0 Fluminense).

**Tiebreak por nome (Z→A) removido — não é critério de desempate, era só cosmético** (Eduardo:
"O sort z-a não é critério de desempate favor remover, é só cosmético"): `rankEntriesBy()`
nunca usava o nome pra decidir o RANK (a chave de rank já só considera total/campeão/vice/
placares exatos) — só decidia qual entrada genuinamente empatada aparecia primeiro na lista.
Removido o comparador; `Array.sort` (estável) preserva a ordem original entre empatados agora.
Removida também a linha "4º desempate: nome da entrada Z→A" da página de Regras (`i18n.js`
`tbAlpha`, `app.js`'s `renderRules()`) — só ficam os 3 critérios reais.

`audit_scoring.py` das 3 apps, `audit_state_merge.mjs`, `audit_golden_master.mjs`,
`audit_integrity.py --self-test` re-rodados — todos passando (golden master atualizado de novo,
cada valor conferido contra o motor real via `--print` antes de editar).

## v3.62 — 2026-08-01 — Bug real de pontuação: tier "resultado certo" removido; e-mail sem versão em inglês; ordenação de "Ver palpites" corrigida

> **⚠️ REVERTIDO pela v3.63 (acima) no mesmo dia.** A remoção do tier "resultado certo" descrita
> abaixo estava errada — não era um bug, é uma regra real do CDB2026. Mantido aqui sem edição
> como registro histórico do que foi feito e por quê; ver v3.63 para a correção completa. As
> outras duas mudanças desta entrada (e-mail sem inglês, ordenação de "Ver palpites") **continuam
> válidas**, não foram revertidas.

Eduardo, ao ver o primeiro e-mail de resultado real (Vasco 0x0 Fluminense): "Isso está
incorreto!!! O resultado foi 0x0. Por que pontuou por placar exato? Verifique contra as regras
da copa do mundo. O resultado foi 0x0 verifique as regras novamente."

**Bug real confirmado — scoring, dinheiro real:** `matchPoints()` tinha um terceiro tier,
"resultado certo" (5 pts por acertar só o sinal vitória/empate/derrota, mesmo com placar
errado), que **nunca existiu** no `matchPoints()` real da Copa do Mundo (só tem placar exato +
gols de um time, dois tiers). Era uma divergência real do `CDB2026_RULES_AND_MODEL.md` (aprovado
2026-07-13) — o documento dizia "mesmos valores da Copa do Mundo" mas nunca foi checado contra o
código real da Copa. Efeito real: no primeiro jogo real (Vasco 0x0 Fluminense), 6 dos 12
participantes com palpite de empate (2x2, 1x1) receberam 5 pts cada por esse tier inexistente —
nenhum placar exato de verdade, nenhum gol de um time batendo.

**Corrigido em TODOS os lugares onde o tier existia (3 transcrições + UI):**
- `js/config.js`: `scoring.match.result` removido — só `exact: 10` e `side: 1`.
- `js/app.js`: `matchPoints()` — removido o branch de sinal (pickSign/realSign); `explainScore()`
  — removida a entrada `result` do dicionário de explicações; `renderRules()` — removida a linha
  da tabela de regras; `receiptHtml()`/`renderPickDisplay()`/`exportCsv()` — sem mudança de
  fórmula (só ordenação, ver abaixo), mas dependem do mesmo `matchPoints()` corrigido.
- `js/i18n.js`: removida a chave `rulesMatchResult`; `rulesScoreNote` atualizado.
- `scripts/audit_scoring.py`: `MATCH_SCORING` sem `result`; `match_points()` sem o branch de
  sinal; testes atualizados (`check_match_points_mutually_exclusive` agora prova que sinal-certo-
  placar-errado-sem-gol-batendo pontua 0, não 5 — o bug exato encontrado ao vivo).
- `scripts/audit_integrity.py`: mesma correção na sua própria transcrição independente — achado
  ao corrigir: o self-test deste arquivo **continuava passando com o valor antigo** porque o
  fixture golden_state.json não expunha a divergência da forma como o teste comparava (lição:
  "self-test passa" não é prova de que uma transcrição está sincronizada, só que o fixture atual
  não expõe uma divergência específica).
- `scripts/audit_golden_master.mjs`: valores esperados atualizados (`e-bravo`: 15→0 pts, muda de
  rank exclusivo 3 para empatado em rank 3 com `e-charlie`) — cada valor novo conferido contra o
  motor real extraído de `app.js` (`--print`) antes de atualizar, não "só para passar".
- `docs/bolao/CDB2026_RULES_AND_MODEL.md` §3.3: nota de correção datada adicionada, texto
  original mantido riscado como registro histórico (não reescrito).

**E-mail já enviado com o bug (Vasco 0x0 Fluminense, ida) foi corrigido** com um reenvio de
correção aos 12 participantes reais, mesmo padrão do `send_bracket_correction_email.py` da Copa.

**Não precisa versão em inglês** (Eduardo, mesma mensagem): `send_result_email.py` — removida a
metade em inglês de `build_html()` e `build_podium_html()`; e-mail agora só em português.

**Ordenação de "Ver palpites" corrigida** (Eduardo: "Ajuste a ordenação dos ver palpites, tem
que ser na ordem cronológica dos jogos. Esta em uma ordem estranha agora."):
`renderPickDisplay()` (o detalhe "Ver palpites" no Ranking), `receiptHtml()` (comprovante por
e-mail) e `exportCsv()` (exportação do admin) listavam os confrontos na ordem crua de inserção
(`Object.entries()`, ordem em que o admin/ESPN sync cadastrou cada um) em vez da ordem
cronológica de kickoff — `renderGamesSection()`/`renderPickForm()` já ordenavam corretamente por
`firstLegKickoffMs()`; as três telas que faltavam agora usam o mesmo critério.

`audit_scoring.py` das 3 apps, `audit_state_merge.mjs`, `audit_golden_master.mjs`,
`audit_integrity.py --self-test` re-rodados — todos passando (valores do golden master
atualizados deliberadamente, não "só para passar" — ver acima).

## v3.61 — 2026-08-01 — E-mail automático de resultado por partida (scripts/send_result_email.py)

Eduardo: "Cdb2026 está configurado para enviar email apos cada jogo assim como a copa? ... tem que
implementar isso! E logo já acabou o Primeiro jogo. Tem que ser EXATAMENTE igual copa do mundo!"

CDB2026 nunca teve esse recurso — só a Copa (`send_result_email.py` + workflow
`auto_results.yml`) e o BR2026 (`send_round_email.py` + `br2026_round_emails.yml`) tinham.
Implementado agora, mesma arquitetura da Copa (mesmo mecanismo EmailJS, mesmo layout bilíngue
PT/EN, mesmos gates de segurança — auto-audit antes de qualquer envio, dupla checagem de
estabilidade do resultado na ESPN com 20s de intervalo, validação de sanidade por partida antes
de confiar nela). Única diferença real é o MODELO DE DADOS: a Copa tem chaveamento fixo conhecido
de antemão; o CDB2026 é mata-mata de ida e volta com confrontos sorteados fase a fase — o script
lê os confrontos direto de `state.phases[fase].ties` e casa cada perna com a ESPN por NOME DE
TIME (mesmo mecanismo de `autoSyncEspnResults()` em `app.js`), não por bracket fixo.

- `scripts/send_result_email.py` (novo): `--auto` detecta pernas (ida/volta) da fase ativa ainda
  não salvas, salva no Supabase e envia e-mail a todos os participantes com a pontuação daquela
  perna; quando a 2ª perna de um confronto decide a classificação, o bônus de "quem avança" entra
  no mesmo e-mail (mesma técnica da Copa ao dobrar o bônus de pódio no e-mail de M103/M104).
  Quando a Final é decidida, inclui o bloco de pódio/premiação do bolão (1º/2º/3º lugar em
  dinheiro, 70/20/10% do pote) — sem 3º/4º lugar de time (a Copa do Brasil não tem disputa de 3º
  lugar). Reaproveita `audit_scoring.py` DIRETAMENTE (`match_points()`/`score_entry()`) em vez de
  reimplementar a fórmula uma segunda vez — elimina por construção o tipo de drift que o
  equivalente da Copa (uma reimplementação Python verdadeiramente independente) precisa se
  proteger contra.
- `scripts/audit_scoring.py`: adicionadas `check_match_is_real()`/`check_result_shape()`
  (mesmo par de funções da Copa), chamadas em runtime pelo `--auto` antes de confiar em cada
  resultado individual o bastante pra salvar + enviar.
- `.github/workflows/cdb2026_result_emails.yml` (novo): roda `--auto` a cada 10 min (mesma
  cadência da Copa), sem restrição de mês (a Copa do Brasil roda de agosto a novembro/dezembro,
  ao contrário da janela curta e fixa da Copa do Mundo).

**Primeiro envio real, testado e confirmado em produção no mesmo dia:** Vasco 0–0 Fluminense
(Oitavas, jogo de ida, 2026-08-01) — detectado, salvo e e-mail enviado aos 12 participantes reais
com sucesso (`--auto`, verificado leg a leg antes de rodar: detecção correta, sanidade OK,
preview do HTML renderizado e conferido antes do primeiro envio real).

`audit_scoring.py` das 3 apps, `audit_state_merge.mjs`, `audit_golden_master.mjs`,
`audit_integrity.py --self-test`, `check_cachebust.mjs` re-rodados — todos passando. Scoring,
ranking e critérios de desempate não foram tocados (o novo script só CONSOME `score_entry()`, não
o reimplementa).

## Incidente operacional — 2026-08-01 — Entrada de Matheus Ferrari salva com palpites vazios

A entrada "Matheus Ferrari" (criada 2026-08-01T20:46:17Z, `payerName: "Eduardo"`) foi salva com
`picks.matches`/`picks.qualified` vazios — nenhum palpite foi persistido, sem nenhum erro exibido
no momento do envio. Eduardo passou os 8 palpites das Oitavas manualmente por texto; salvos
diretamente no Supabase de produção nesta entrada (apenas nela — nenhum outro dado alterado).

**Nota de processo:** a primeira leitura desta mensagem por Claude tratou os dados como se fossem
os RESULTADOS OFICIAIS das Oitavas (não os palpites do Matheus) e chegou a travar as 8 fases com
`qualifiedTeamId` fictício em produção por alguns minutos — revertido integralmente antes de
qualquer outra escrita, usando uma cópia do estado lida momentos antes da escrita incorreta.
Nenhum resultado oficial de fato ficou incorreto em produção (a fase Oitavas nunca teve nenhum
resultado real travado neste dia). Registrado aqui porque é exatamente o tipo de erro que as
regras deste repositório (`CLAUDE.md`, seção de scoring) existem para prevenir — mesmo não tendo
sido um bug de código, foi um erro de leitura de instrução em uma escrita de produção de alto
risco.

**Causa raiz suspeita (não confirmada, não investigada a fundo ainda):** o horário de criação da
entrada (20:46:17Z) é ~31 min DEPOIS do cutoff calculado pra Oitavas nesse momento (kickoff
20:30Z − `cutoffOffsetMs` de 15 min = 20:15Z) — `saveEntry()` deveria ter bloqueado a criação da
entrada inteira (`isPastEntryCutoff()` checado antes de qualquer coisa), não só deixar os
palpites vazios. Hipótese mais provável: o navegador que enviou tinha uma visão local/desatualizada
do confronto (sem o kickoff ainda populado), fazendo `effectivePhaseCutoffMs()` cair pro fallback
`cutoffAt` manual (também nulo) e `isPastEntryCutoff()` retornar `false` mesmo com o prazo real já
vencido — o que também explicaria os blocos de palpite não terem renderizado campos pra
preencher (mesma falta de dado local), resultando num envio "vazio" que passa por
`validatePicks()` sem erro (que só valida blocos com classe `.tie-pick-block.open`, presentes só
quando o confronto é conhecido localmente). Não confirmado — requer investigação futura antes de
declarar corrigido.

## v3.60 — 2026-08-01 — Relógio ao vivo sem teto durante o tempo normal (period 1-3)

Achado ao vivo por Eduardo durante o intervalo real de Vasco×Fluminense (Oitavas, 2026-08-01): o
relógio do card "ao vivo" mostrou "58:11 (+14)" e continuava subindo minuto a minuto, mesmo com o
jogo genuinamente parado no intervalo.

`formatMatchClock()` já tinha um teto (`CDB_MAX_STOPPAGE_SECONDS`, 8 min) pra acréscimo — mas só
aplicado a `period === 4` (prorrogação), copiado de um bug real que a própria Copa já tinha
pegado ao vivo antes ("120:07 (+1)…" sem fim). Os períodos 1/2/3 (tempo normal) nunca tiveram
esse teto — se um poll de 60s não chegasse bem na hora em que o jogo entrava no intervalo (rede,
aba em segundo plano, ESPN engasgar), `isHalftime` ficava desatualizado e a interpolação local
somava o tempo real decorrido sem limite nenhum.

Dois fixes, ambos como defesa em profundidade (um não substitui o outro):
1. `formatMatchClock()`: teto de 8 min de acréscimo aplicado a QUALQUER período conhecido, não só
   o 4.
2. `liveClockDisplay()`: teto de 3× o intervalo de poll (180s) no tempo interpolado desde o
   último poll bem-sucedido — mesmo se o poll ficar preso por vários minutos, o relógio para de
   subir em vez de continuar somando indefinidamente.

Verificado (extração isolada de `formatMatchClock`): `formatMatchClock(58*60+11, 1, 0)` agora
retorna `"53:00 (+8)"` (teto aplicado) em vez de continuar mostrando o valor cru crescente;
comportamento do `period === 4` (já testado antes) inalterado.

**Propagado nos 3 apps** (mesmo bug, mesma correção — `bolao/copa2026/js/app.js`,
`bolao/br2026/js/app.js`, `bolao/cdb2026/js/app.js`) por exigência da regra de propagação da
plataforma. `audit_scoring.py` das 3 apps re-rodado, passando — escore/ranking/desempate não
tocados.

## v3.59 — 2026-08-01 — Fase 2.2: correção final do CTA "Salvar entrada" + evidência visual real

**Atualização:** Eduardo aprovou o deploy logo em seguida ("Approved to push") — este commit foi
para produção (`main`) no mesmo dia. O texto original desta entrada (abaixo) foi escrito antes
dessa aprovação e descrevia um estado "apenas local"; mantido como estava por ser o registro
histórico da fase, mas o status real é: **deployado**.

**Propagação (mesmo dia, após o deploy):** o mesmo defeito de overlap do CTA foi auditado nos
outros dois apps por exigência da regra de propagação da plataforma — confirmado presente em
**ambos**, incluindo na própria Copa do Mundo (`bolao/copa2026/`, referência visual canônica) e
no BR2026. Corrigido da mesma forma (fluxo normal do documento, sem `position: sticky`) em
`bolao/copa2026/css/styles.css` (v4.162) e `bolao/br2026/css/styles.css` (v1.80) — ver os
CHANGELOG de cada app para o detalhamento e a evidência (77 achados em Copa, 57 em BR2026, 0
achados após o fix em ambos).

Revisão independente da Fase 2.1 encontrou que o CTA "Salvar entrada" ainda cobria o título
`<h2>` "Nova entrada" em mobile (390×844) — o teste da Fase 2.1 só checava interseção contra
`#entry input, select, button`, nunca contra headings/texto/cards. Também confirmou que o
harness de evidência da Fase 2.1 podia salvar um screenshot com o nome da seção ERRADA quando o
clique na navegação falhava silenciosamente (exemplo real: `br2026_Palpites_390x844.png`
mostrava Ranking).

**Corrigido:**
- `.sticky-submit` (`css/styles.css`): removida toda a lógica de posicionamento flutuante
  (`position: sticky`, `pointer-events`, `text-align`, `env(safe-area-inset-bottom)`). O botão
  agora vive no fluxo normal do documento — estrutural e definitivamente impossível de sobrepor
  qualquer irmão na página, não apenas "testado e não encontrado overlap hoje".
- `scripts/visual/check_sticky_overlap.mjs`: reescrito para checar `h1-h4, p, label, small,
  span, input, select, textarea, button, a, .card, .form-group, .notice, .alert, .receipt` (não
  só controles focáveis) nos 7 viewports exigidos × 5 posições de scroll. Verificado nos dois
  sentidos: 0 achados com o fix; 60 achados (incluindo exatamente o `<h2>` "Nova entrada") ao
  reintroduzir `position: sticky` temporariamente para confirmar que o teste discrimina de verdade.
- `scripts/visual/capture_evidence.mjs`: reescrito. Nunca mais salva um screenshot sem antes
  confirmar a seção realmente ativa (`document.querySelector(".page.active")?.id`, o mesmo
  mecanismo de `showSection()`) — se não bate com a seção pedida, o registro vai para o manifest
  como `status: "failed"` e nenhum arquivo é gravado. Fixtures sintéticas (nomes fictícios, sem
  PII) aplicadas via `localStorage` + reload. Chamadas a Supabase/ESPN/EmailJS respondidas com
  `route.fulfill()` (JSON vazio válido) em vez de `.abort()` — o app já trata "sem dados" como
  caso normal, então não há mais erro de rede a filtrar por texto. Screenshots antigos (com nomes
  de seção incorretos, herdados da Fase 2.1) removidos antes de recapturar.
- `scripts/visual/playwright_loader.mjs` (novo): resolução portável do Playwright —
  `import("playwright")` primeiro, depois `PLAYWRIGHT_PATH`, com fallback documentado só para
  este sandbox.
- `scripts/visual/check_manifest.mjs` (novo): valida `docs/bolao/evidence/visual/manifest.json`
  — falha se `captured=true` com seção errada, screenshot ausente, erro de console/página não
  classificado, `horizontalOverflow=true`, ou `overlaps` não vazio.

**Bug real adicional encontrado e corrigido durante esta fase (fora do escopo original, mas não
poderia ser ignorado por instrução permanente do projeto):** `context.addInitScript()` — a forma
padrão de semear `localStorage` antes da navegação no Playwright — está silenciosamente quebrada
neste sandbox: um valor gravado por um init script nunca sobrevive à navegação (confirmado com um
repro isolado, chave trivial, página estática qualquer), provavelmente por incompatibilidade de
versão entre o driver Playwright (1.56.1) fixado no ambiente e o binário Chromium (141.0.7390.37)
também fixado nele. Como consequência, TODAS as fixtures sintéticas da Fase 2.1
(`check_sticky_overlap.mjs` e a primeira versão desta reescrita de `capture_evidence.mjs`) nunca
foram de fato aplicadas — as capturas rodavam sobre o estado vazio/default do app, não sobre a
fixture pretendida. Corrigido em ambos os scripts trocando `addInitScript()` por
`page.evaluate()` (grava o `localStorage` depois do primeiro load) seguido de `page.reload()` —
confirmado funcionando (Ranking do CDB2026 agora mostra as duas entradas fictícias e o pote
correto, `$5`, em vez de "Nenhuma entrada ainda"). Isso não afetou a validade do teste de overlap
em si (que não depende de conteúdo de `entries`, só da posição do CTA), mas SIGNIFICA que a
evidência visual da Fase 2.1 (84 screenshots) não era comparável/representativa como alegado —
capturava o app vazio, não o estado sintético descrito na documentação daquela fase.

**Limitação de evidência conhecida (não é bug do app):** screenshots `fullPage` de páginas com
`.topbar { position: sticky }` mostram uma faixa duplicada/fantasma do cabeçalho no topo — artefato
confirmado da técnica de montagem (stitching) de screenshots em página inteira do Playwright
quando há elementos sticky, não um problema de renderização real (a página ao vivo renderiza
corretamente; só a captura automatizada tem esse artefato). Registrado aqui para não ser
confundido com uma regressão visual real.

**Validado nesta fase (sem alteração):** `audit_scoring.py` das 3 apps, `audit_state_merge.mjs`,
`audit_golden_master.mjs`, `audit_integrity.py --self-test`, `check_cachebust.mjs` (regenerado
após a mudança de CSS) — todos passando. Escore, ranking, critérios de desempate, mutações
administrativas, confrontos, cutoffs e Supabase/ESPN/EmailJS não foram tocados nesta fase.

**Não aplicado nesta fase (trabalho restante, não bloqueante para o fix do CTA):** comparação
visual formal ponto-a-ponto contra a Copa (tipografia/cards/modais/toasts), validação completa de
navegação (foco/hover/teclado) nos 3 apps, atualização dos 4 documentos de plataforma
(MODERNIZATION_REPORT, TRACEABILITY_MATRIX, OPERATIONS_RUNBOOK, RISK_CONTROL_MATRIX) e empacotamento
final (ZIP/bundle/hashes). Ver mensagem de entrega ao Eduardo para o detalhamento completo.

Nenhum push, deploy, ou escrita em produção nesta fase — apenas commits locais, por instrução
explícita do Eduardo.

## v3.58 — 2026-08-01 — Merge da Fase 2.1 em produção + 2 bugs reais corrigidos ao vivo

Eduardo aprovou a Fase 2.1 (mutação administrativa dirigida, paridade visual, cache-bust,
fixtures, docs — ver `v3.57` abaixo) para produção durante o jogo real Vasco×Fluminense (Oitavas,
2026-08-01). Esta branch precisou primeiro incorporar o hotfix de emergência que já estava em
produção (`v3.55` abaixo, cutoff reaberto + fix do merge de `cutoffOffsetMs`) antes de poder ir
ao ar, para não regredir essa reabertura ao mesclar.

Dois bugs reais adicionais, encontrados pelo Eduardo olhando o jogo ao vivo:

**Jogo ao vivo com ranking parcial não aparecia.** A ESPN nomeia o time como "Vasco da Gama"; o
confronto curado em `data.js`/criado pela sincronização usa "Vasco". Todo casamento por nome
exato (`fetchLiveTies()`, `autoSyncEspn()`, `autoSyncEspnResults()`) falhava silenciosamente para
esse time — o card ao vivo nunca aparecia, e o resultado final também nunca teria sido travado
automaticamente. Verificado contra o endpoint real da ESPN: única divergência de nome entre os 8
confrontos das Oitavas. Corrigido com o mesmo padrão que o BR2026 já usa
(`ESPN_SCOREBOARD_NAME_ALIASES`/`normalizeEspnTeamName`) — `CDB_ESPN_NAME_ALIASES` aplicado onde
`fetchEspnCandidates()` monta `homeTeam`/`awayTeam`.

**Botão "Palpites" continuava habilitado depois do prazo passar de verdade.** O estado
`disabled` do botão só era avaliado uma vez, logo após o carregamento da página. Uma sessão
aberta desde antes do cutoff continuava mostrando o botão habilitado muito depois do prazo real
ter passado, até um F5. Corrigido: reavaliado a cada 1s, no mesmo timer que já atualiza o
countdown.

## v3.57 — 2026-08 — Fase 2.1: correções bloqueadoras e paridade visual profissional

Revisão independente da Fase 2 confirmou 6 bloqueadores reais. Relatório completo:
`docs/bolao/CDB2026_MODERNIZATION_REPORT_2026-08.md` (seção "Fase 2.1").

**Mutação administrativa dirigida (bloqueador #1/#2).** O read-merge-write da v3.55 protege
resultado oficial contra cache de participante, mas a mesma regra aplicada a uma ação do próprio
admin impedia `paid: true -> false`, destravar confronto, limpar placar, etc. Novo
`applyAdminMutation()`/`applyMutationOverRemote()`: toda ação administrativa (12 tipos — cutoff,
add/remove tie, save/clear leg, lock/unlock tie, pagamento, exclusão de entrada, fase ESPN ativa,
mais os equivalentes automáticos de sincronização ESPN) declara explicitamente qual mudança está
fazendo, aplicada sobre o remoto mais recente, preservando qualquer alteração remota não
relacionada. 15 call sites religados. 11 novos testes de mutação + preservação de alteração
remota independente + batch ESPN em `audit_state_merge.mjs`.

**Concorrência reclassificada em 3 categorias** (não 2): sequencial — mitigado; mutação explícita
— corrigida; gravação simultânea real — limitação arquitetural restante, documentada, não
resolvida (ver `docs/bolao/adr/ADR-002-state-merge-strategy.md`).

**Cache-bust (bloqueador #3).** `?v=58d393d` era anterior a toda a Fase 1/2/2.1. Tag agora é
derivada do conteúdo (SHA-256 dos 5 arquivos críticos), não escolhida à mão — impossível ficar
desatualizada sem que o hash também mude. Novo `scripts/check_cachebust.mjs` (`--write` para
regenerar) falha se a tag não bater com o conteúdo atual.

**Paridade visual (bloqueador #4, P1).** Topbar: 8 abas primárias → 6
(`Palpites/Ranking/Jogos/Probabilidades/Regras/Admin`), igual à densidade do BR2026;
`Participantes`/`Pagamento` continuam acessíveis por um link secundário compacto, nenhuma
funcionalidade removida. Botão sticky: adotado o padrão canônico exato da Copa
(`pointer-events`/`text-align`) + `env(safe-area-inset-bottom)` + reserva de espaço no fluxo —
zero overlap confirmado nos dois estados de repouso reais (carga inicial e fim de scroll) nas 4
larguras exigidas; overlap transitório durante o gesto de scroll ativo documentado como limitação
inerente ao padrão sticky (não bloqueia toque, `pointer-events: none` no wrapper), não escondida.

**Evidência visual durável (bloqueador #5).** Novo `scripts/visual/capture_evidence.mjs` — harness
Playwright real, rede externa bloqueada, sem dados reais. 84 screenshots (3 apps × 7 viewports),
manifesto JSON, relatório de overflow (0 achados) e de erros de console (0 achados reais) em
`docs/bolao/evidence/visual/`.

**Documentação (bloqueador #6).** `CONSISTENCY_MATRIX.md`: 3 afirmações erradas corrigidas
(`database.enabled`, estratégia de merge, "sem API externa"). PII removida de 5 arquivos (nome
real de participante → "Participante A/B/C"). 4 requisitos novos na matriz de rastreabilidade.

**Fixtures de integridade.** `golden_state.json` roda sem nenhum WARNING/ERROR/CRITICAL — o único
caso problemático (FINAL 0x0 com kickoff futuro) virou fixture negativa dedicada. 3 fixtures
negativas novas, cada uma provada a disparar o finding certo via `audit_integrity.py --self-test`.

**Regressão:** todos os suites anteriores continuam passando (`audit_scoring.py` ×3,
`audit_state_merge.mjs`, `audit_golden_master.mjs`, `audit_integrity.py --self-test`,
`check_sticky_overlap.mjs`, `check_cachebust.mjs`). Nenhuma área crítica (scoring, ranking,
desempate, resultados, pagamentos, dados históricos) alterada.

## v3.56 — 2026-08 — Fase 2: modernização controlada, limpeza técnica, preparação para auditoria

Continuação da auditoria de código (v3.55) pedida pelo Eduardo — desta vez modernização
controlada em cima de um golden master fixado antes de qualquer mudança (hash de comportamento
verificado **inalterado** do início ao fim). Relatório completo:
`docs/bolao/CDB2026_MODERNIZATION_REPORT_2026-08.md`. Novos documentos de plataforma:
`CDB2026_CODE_INVENTORY.md`, `CDB2026_DATA_DICTIONARY.md`,
`CDB2026_REQUIREMENTS_TRACEABILITY_MATRIX.md`, `CDB2026_DATA_LINEAGE.md`,
`CDB2026_RISK_CONTROL_MATRIX.md`, `CDB2026_DEPENDENCY_INVENTORY.md`,
`CDB2026_BACKUP_AND_RECOVERY.md`, `CDB2026_OPERATIONS_RUNBOOK.md`, `docs/bolao/adr/ADR-001..005`.

**Explicabilidade de pontuação (`explainScore()`).** Nova função que decompõe o total de uma
entrada item a item, derivada exclusivamente do `detail` que `scoreEntry()` já devolve — nunca
recalcula. Reconcilia exatamente com o total oficial nas 4 entradas de teste, inclusive uma
entrada sem nenhum palpite (zero linhas, sem fabricar dado). Exposta via
`window.__CDB2026_TESTHOOKS__`.

**Auditor de integridade somente-leitura (`audit_integrity.py`, novo).** Detecta IDs/entradas
duplicadas, entrada sem participante, pagamento sem entrada, resultado sem confronto, partida
FINAL sem placar, campeão incompatível com o placar da Final, timestamps inválidos, flags de
migração inválidas, eventos de audit log malformados, referências quebradas. Trabalha por padrão
só com a fixture anonimizada; nunca acessa produção. Self-teste próprio recomputa a pontuação da
fixture com a mesma fórmula transcrita em `audit_scoring.py` e se recusa a rodar se divergir do
golden master (achado durante a escrita: a primeira versão do recompute esquecia o bônus de
vice-campeão — pego pelo próprio self-teste antes de qualquer uso real, nunca chegou a produção).

**Consolidação de duplicidade (baixo risco, comportamento idêntico, verificado pelo golden
master antes/depois):** timestamp BRT (4 sites → `formatBrtTimestamp()`); cache de relógio ao
vivo (2 pares → `safeLocalStorageGetJson`/`safeLocalStorageSetJson`); scaffolding de
fetch+timeout duplicado em 2 chamadas ESPN (consolidado sobre `fetchJson()`, já existente);
markup do QR do Zelle (2 sites → `zelleQrHtml()`). Achados de maior risco (travessia de picks
triplicada em recibo/ranking/CSV; 4 sites de escrita direta de `localStorage` do estado
principal) foram deliberadamente **não** consolidados — a regra em cada site só é
*aparentemente* igual, não é seguro fundir sem uma reformulação maior.

**Código morto removido (evidência verificada individualmente, ver relatório):** variável
`_liveTiesLastPollAt` (nunca lida); 7 regras CSS sem nenhuma referência estática ou dinâmica
(`.cdb-results-grid`, `.pick-group-note`, `.pick-pos-label`, `.pick-select`, `.tie-advance`,
`.tie-vs`, `.tie-teams-pending`). Campos de config aparentemente não-lidos
(`provider`/`leagueSlug`/`localFallback`) **não** foram removidos — são um padrão compartilhado
com BR2026/Copa, fora do escopo de um patch de um app só.

**Timezone do audit log inconsistente (achado, não corrigido).** Recibo/rodapé/CSV/cutoff usam
BRT; o audit log admin usa ET, sem justificativa documentada — mudar isso muda o horário civil
mostrado, não é só formatação, então ficou registrado para decisão do Eduardo em vez de alterado
silenciosamente.

**Mensagem de confirmação de e-mail corrigida (era otimista demais).** "Verifique seu e-mail
para o comprovante" prometia entrega antes do envio de fato acontecer (a fila é em memória, sem
retry, sem persistência entre reloads). Agora aponta para o comprovante em-página, que É síncrono
e sempre disponível: "O comprovante também fica disponível aqui na página — o envio por e-mail
pode levar alguns instantes."

**Concorrência real (caracterizada, não implementada).** Novo teste em `audit_state_merge.mjs`
prova que o read-merge-write (v3.55/AUDIT-03) resolve staleness sequencial mas NÃO uma corrida
verdadeira entre duas escritas quase simultâneas — classificação formal e recomendação
arquitetural em `docs/bolao/adr/ADR-002-state-merge-strategy.md`. Nenhum backend novo
implementado (fora de escopo, mudança de arquitetura).

**`paid` any-true-wins (reavaliado).** Evita reversão acidental, mas também impede correção
legítima de um pagamento marcado errado — modelo futuro com `reason`/`updatedBy`/`operationId`
proposto em `CDB2026_MODERNIZATION_REPORT_2026-08.md` §5, não implementado (muda o formato do
dado, exige decisão do Eduardo).

**Regressão:** `python3 bolao/cdb2026/scripts/audit_scoring.py`, `python3
bolao/br2026/scripts/audit_scoring.py`, `python3 bolao/copa2026/scripts/audit_scoring.py`, `node
bolao/cdb2026/scripts/audit_state_merge.mjs`, `node
bolao/cdb2026/scripts/audit_golden_master.mjs`, `python3
bolao/cdb2026/scripts/audit_integrity.py` — todos passando. QA de navegador real (Playwright,
Supabase/ESPN/EmailJS/CDN bloqueados) nas 4 rotas do bolão, desktop e mobile — sem erro real de
console.

## v3.55 — 2026-08 — Auditoria de código: 1 P0 + 4 P1 + 3 P2 corrigidos

Auditoria técnica completa pedida pelo Eduardo (relatório integral em
`docs/bolao/CDB2026_CODE_AUDIT_2026-08.md`, com evidência e reprodução de cada item). Todos os
problemas foram **reproduzidos antes de corrigir**. A pontuação oficial estava **correta** e não
foi tocada — os achados se concentraram em persistência concorrente e nos documentos que provam
o que o participante apostou.

**P0 — perda de dados por gravação concorrente (AUDIT-03).** `saveRemoteState()` gravava a coluna
`state` inteira com o snapshot local de quem salvou (`Prefer: resolution=merge-duplicates` resolve
conflito de LINHA no upsert, não mescla o JSON), sem reler o remoto antes. Reproduzido contra a
função real: um participante com cache anterior salvando sua entrada **revertia** a marcação de
pagamento feita pelo admin e **apagava** a entrada de outro participante. Agora faz
read-merge-write via `mergeStates()`; se a pré-leitura falhar (offline), grava o snapshot local
mesmo assim (nunca perder a entrada) e registra o aviso.

**P1 — flags de migração descartadas (AUDIT-01).** `mergeStates()` reconstruía `espnSync` com
apenas 2 dos 5 flags; os outros 3 sumiam em todo sync remoto, fazendo rotinas "roda uma vez"
rodarem de novo a cada carga — inclusive `healPhantomTies()`, que **apaga** ties fora da lista
curada (um confronto criado à mão pelo admin, ainda sem palpites, era removido silenciosamente).
Agora há lista explícita `ESPN_SYNC_ONCE_FLAGS` com merge OR.

**P1 — `paid` sobrescrito por cache velho (AUDIT-02).** O merge usava spread (local sempre vence),
então um `false` local antigo apagava um `true` remoto do admin — apesar de o `PROJECT_MEMORY.md`
já descrever este merge como any-true-wins e a Copa já implementar assim. Corrigido para OR por
chave, com união das chaves dos dois lados.

**P1 — falha de gravação tratada como sucesso (AUDIT-04).** `await fetch()` não rejeita em 4xx/5xx
e não havia checagem de `response.ok`; o call site tinha `.catch(() => {})` vazio. Um 403 de RLS
resultava em toast de sucesso normal com o dado só no navegador. Agora lança em `!r.ok` e mostra
o novo toast `syncFailed`, que separa "salvo neste dispositivo" de "sincronizado".

**P1 — placar da VOLTA invertido no comprovante, no ranking e no CSV (AUDIT-05).** Essas três
superfícies imprimiam `teamA × teamB` fixo, enquanto `goalsHome/goalsAway` são relativos ao
mandante real da perna (na volta, `teamB`). Um palpite "Fluminense 3 × 0 Vasco" aparecia como
"Vasco 3 × 0 Fluminense". **Não afetava pontuação** (`matchPoints()` compara na mesma orientação),
mas invertia justamente os documentos que provam a aposta. Nova função única
`legTeams(tie, leg, match)` usada nas três.

**P1 (latente) — jogo adiado virando FINAL 0-0 (AUDIT-06).** O flag `postponed` era calculado mas
não consultado no caminho de ESCRITA: `homeScore`/`awayScore`/`homeWinner`/`awayWinner` só
checavam `state === "post"`, e a ESPN reporta jogo adiado como `post` **com `score:"0"`**. Gravaria
um FINAL 0-0 de jogo nunca disputado — e o placar falso **bloquearia para sempre** o resultado real
(`if (m.goalsHome != null) return`). Sem exposição hoje (0 jogos adiados na Copa do Brasil,
verificado na API real), mas corrigido com `&& !postponed`.

**P2 — comprovante prometido e não enviado (AUDIT-07).** `_lastEmailTs` é global, não por
participante: a 2ª entrada salva em menos de 30s (mesmo de outra pessoa) tinha o e-mail
**descartado em silêncio**, enquanto o toast dizia "Verifique seu e-mail". Agora há fila serial
(`queueReceipt()`) que **espera** a janela em vez de descartar — o rate limit continua existindo.

**P2 — ações de dinheiro sem audit log (AUDIT-08).** Marcação de pagamento e exclusão de entrada
não deixavam rastro. Agora registram antes/depois.

**P2 — fuso implícito no comprovante (AUDIT-09).** Único `toLocaleString("pt-BR")` sem `timeZone`;
agora `America/Sao_Paulo` + sufixo `(BRT)`, alinhado ao CSV. Nenhuma data histórica alterada.

**Novo:** `bolao/cdb2026/scripts/audit_state_merge.mjs` — 21 checagens de merge/persistência/
orientação, sem dependências, que **extraem as funções reais** de `app.js` (não uma transcrição à
mão). Validado que falha contra o código pré-correção e passa depois.

Não corrigidos de propósito (decisão do proprietário): privacidade da página de participantes e
política de exclusão de entrada. Limitação arquitetural registrada: autorização de admin real
exige backend.

`audit_scoring.py`: 5/5 no CDB2026, 5/5 no BR2026, 6/6 na Copa — nenhum tocado. Nenhum arquivo de
BR2026 ou Copa do Mundo modificado.

> **Nota sobre numeração de versão:** a entrada abaixo (também "v3.55") foi deployada direto em
> produção, num hotfix de emergência feito numa branch separada, antes desta branch (Fase 1/2/2.1)
> ser mesclada de volta em `main`. As duas linhas de desenvolvimento chegaram em v3.55
> independentemente. Mantidas as duas entradas, sem renumerar retroativamente — a ordem
> cronológica real de deploy em produção foi: v3.54 → v3.55 (hotfix, abaixo) → v3.56/v3.57/v3.58
> (esta branch, mesclada depois).

## v3.55 — 2026-08-01 — EMERGENCY_HOTFIX: reabrir entrada das Oitavas até 15min antes do 1º jogo

Eduardo, ~20 min antes do 1º jogo da Oitavas (Fluminense × Vasco, 17:30 BRT): "abra o site da
copa do brasil para entrar palpites por mais 15 minutos, deixe aberto até 15 minutos antes do
primeiro jogo comecar". O cutoff automático (1h antes do 1º kickoff conhecido da fase) já tinha
fechado a entrada ~7 minutos antes deste pedido.

Em vez de mexer na fórmula de `effectivePhaseCutoffMs()` para todo mundo (o comentário do
próprio código já registra que essa função foi causa raiz de pelo menos 3 incidentes de produção
em 2026-07-14 quando mexida sem cuidado — v3.18, também EMERGENCY_HOTFIX), a janela virou
configurável por fase (`s.phases[id].cutoffOffsetMs`, opcional), com default 3600000 (1h) —
**comportamento idêntico ao de sempre em toda fase que não define o campo**. Só
`s.phases.oitavas.cutoffOffsetMs = 900000` foi setado, direto no estado de produção (Supabase),
escopado exclusivamente à fase Oitavas de hoje — Quartas/Semifinal/Final continuam em 1h sem
nenhuma mudança de código adicional quando chegar a vez delas.

Autoexpira sozinho: não há necessidade de reverter nada às 20:15 UTC (15min antes do jogo) — a
mesma fórmula (`kickoff - offsetMs`) volta a bloquear entrada sozinha assim que o horário passar,
exatamente como pedido.

Verificado (extração da função real, não uma cópia): comportamento padrão inalterado quando o
campo está ausente; override produz exatamente `kickoff - 15min`; outras fases não afetadas pelo
override da Oitavas. `node --check` em todos os `.js` de `bolao/`, `audit_scoring.py` passando.

## v3.54 — 2026-07-26 — Postponed-leg detection never actually matched (same bug as BR2026)

Same root cause and fix as `bolao/br2026/CHANGELOG.md` v1.78, found auditing BR2026's live
standings after Eduardo reported table data looking wrong there. CDB2026's `postponed` flag
(added 2026-07-15, explicitly ported from BR2026's `fetchSchedule()`) compared ESPN's status
constant against `"POSTPONED"`/`"CANCELED"` — but the real value is `"STATUS_POSTPONED"`/
`"STATUS_CANCELED"`, so the comparison never matched and the flag was always `false`. Used by
`isLegPostponed()` to gate the "Adiado" chip and to exclude postponed legs from the live-tie
poll (`fetchLiveTies()`).

Fixed to `state === "post" && completed === false` — the reliable signal, matching BR2026's fix.

`audit_scoring.py` — 5/5, unaffected.

## v3.53 — 2026-07-25 — Live-tie poll not reliably re-triggered after backgrounding the tab

Same root cause and fix as `bolao/br2026/CHANGELOG.md` v1.74 (found auditing BR2026's identical
gap after Eduardo reported stale live scores/clock there). CDB2026's `pollLiveTies()` uses a
plain 60s `setInterval` rather than BR2026's self-rescheduling chain, but shared the same
underlying gap: `focus`/`pageshow`/`visibilitychange` only resynced Supabase (`debouncedReload()`),
never re-triggered `pollLiveTies()` on resume. No CDB2026 match is live today so this couldn't
have been directly observed yet, but it's the identical platform-wide pattern — Copa already
solves it via `startLiveScorePolling()` on the same three events.

**Fix**: added unconditional `focus`/`pageshow`/`visibilitychange` listeners that call
`pollLiveTies()` immediately (outside the `if (C.database.enabled)` block, since live ESPN
polling doesn't depend on Supabase). Verified locally: before the fix, a simulated bfcache-restore
`pageshow` event triggered zero new ESPN requests; after, it triggers one immediately.

`audit_scoring.py` — 5/5, unaffected (poll-scheduling/event-listener change only, no scoring
logic touched).



Platform-wide fix (see `bolao/copa2026/CHANGELOG.md` v4.161 for the full root-cause writeup —
found while answering Eduardo's "fixed for everything that exists now and the future?" after the
BR2026 round-email subject fix). Added `emailSubjectSafe()` next to `receiptCode()` in `app.js`
and applied it to `entry_name` in both the participant confirmation email and the admin "Nova
entrada" notification — CDB2026 never had a round-email feature, so this app's only exposure was
free-typed entry names. `audit_scoring.py` — 5/5, unaffected. `node --check` clean.

## v3.51 — 2026-07-19

### Changed — switcher's "Copa do Mundo" option now points at bolao/copa2026/

Copa 2026 moved from `bolao/` to `bolao/copa2026/` this same day — see `bolao/copa2026/CHANGELOG.md`
v4.159. Updated this app's own "Alternar bolão" switcher option value and the `allowed` array in
its change handler so selecting "Copa do Mundo" here lands on the new location instead of the
now-redirecting `/bolao/` (which would otherwise bounce back here — an infinite loop).

`audit_scoring.py`: PASSED, unchanged — one link value updated, no app logic touched.

## v3.50 — 2026-07-19

### Fixed — substituições nunca apareciam nos lances ao vivo (mesmo bug da Copa, propagado no mesmo dia)

Achado real na Copa durante a Final ao vivo (Eduardo: "As substituições sumiram do lugar onde tem
os lances cartões e gols") — o endpoint de scoreboard da ESPN (`comp.details`, usado por
`extractMatchPlays()`) nunca inclui eventos de substituição, só gols e cartões. O CDB2026 tinha
exatamente o mesmo padrão de código (porta direta da Copa/BR2026, `comp.details`-only,
`fetchEspnCandidates()`) — mesmo bug.

Correção idêntica à da Copa/BR2026: novo `fetchEspnEventSummary(eventId)` busca o endpoint de
summary por evento da ESPN (mesma liga `bra.copa_do_brazil` do scoreboard, URL derivada de
`C.espn.scoreboardUrl`), que tem um `keyEvents` mais completo incluindo substituições — só chamado
para confrontos ao vivo no momento. `extractMatchPlays(comp, keyEvents)` prefere essa fonte quando
disponível, com fallback para `comp.details` se a busca extra falhar. Verificado que o endpoint de
summary responde corretamente para a liga `bra.copa_do_brazil` com dado real da ESPN.

`audit_scoring.py`: PASSOU, sem alteração — mudança somente de apresentação, nenhuma
pontuação/regra tocada.

## 2026-07-19 — Publicado (sem bump de versão — mudança de documentação, não de código)

Eduardo pediu para convidar todos os participantes do bolão por e-mail, já que o BR2026 fechou
entradas em 16/07. Confirmado que o CDB2026 estava pronto para abrir de verdade: Supabase e
EmailJS habilitados, pagamento configurado, 3 entradas reais já existentes, fase 5 (oitavas de
final) já com resultados reais, próxima fase (Rodada de 16) com jogos reais agendados a partir de
01/08/2026. Removida a marcação "não publicado" de `CLAUDE.md` e da documentação da plataforma
(ver `docs/bolao/CONSISTENCY_MATRIX.md`, nota de 2026-07-19). Nenhum código do app mudou — o app
já estava tecnicamente acessível via `bolao-switcher`; "publicar" aqui é o anúncio oficial aos
participantes por e-mail, não uma alteração técnica. Sem link no site pessoal principal — só
divulgação por e-mail/grupo.

## v3.49 — 2026-07-17

### Changed — local do jogo removido do card ao vivo

Mesmo pedido da Copa/BR2026 (ver changelog de cada um) — Eduardo: "Não precisa mostrar a
localização no live mode." Removido o local (📍) de `renderLiveTieCard()`; a fase (ex. "Oitavas
de Final") continua. Local continua aparecendo normalmente no card "Próximos jogos" (pré-live).

`audit_scoring.py`: PASSOU. Presentation-only.

## v3.48 — 2026-07-17

### Changed — "Ranking ao vivo" agora aparece sempre que há confronto ao vivo

Mesmo achado/decisão do BR2026 (ver changelog dele) — removida a condição `hasMover` de
`renderLiveRankingHero()`, que escondia o hero inteiro sempre que ninguém ainda tinha subido ou
descido de posição. Propagado aqui mesmo sem tie ao vivo pra testar agora (Oitavas só começa
1º/ago) — mesmo padrão de código, mesma decisão de produto.

`audit_scoring.py`: PASSOU. Presentation-only.

## v3.47 — 2026-07-17

### Changed — horário do jogo agora mostra EST/EDT e BRT juntos (EST primeiro)

Mesmo achado da Copa/BR2026 (ver changelog de cada um) — `fmtDate()` (função central,
compartilhada entre a aba "Jogos" e o card "Próxima partida") agora prefixa o horário BRT com
`estTimeStr()` (mesmo helper do BR2026, `Intl`/`America/New_York`). Como `fmtDate()` é a única
função usada nos três lugares que mostram horário de confronto, a mudança propaga automaticamente
para todos eles sem precisar editar cada um. Formato: `"16:30 (EDT) · sáb., 01/08, 17:30 BRT"`.

`audit_scoring.py`: PASSOU. Presentation-only.

## v3.46 — 2026-07-17

### Fixed — faltava a fase (Oitavas/Quartas/...) no card de próximo confronto, e fase+venue no card ao vivo

Mesmo achado da Copa (ver changelog dela, "Falta a localização do jogo e qual rodada estamos") —
`renderNextTieCard()` já mostrava venue no card de 1 confronto só, mas nunca mostrava a FASE
(`DATA.phases[].name`, ex. "Oitavas de Final") em nenhum dos dois formatos (card rico ou lista
compacta), e a lista compacta também não mostrava venue. `renderLiveTieCard()` não mostrava nem
fase nem venue.

Corrigido: `findAllUpcomingMatchesOnNextDay()` agora carrega `phase.name` junto com cada jogo;
`renderNextTieCard()` mostra a fase (e venue, na lista compacta) em ambos os formatos.
`renderLiveTieCard()` ganhou um novo bloco `.live-match-meta` com fase (via `getPhaseDef()`) +
venue (lido de `l.tie.matches[l.leg]`).

CDB2026 não precisa mostrar setas de posição de time no card ao vivo (mata-mata, não tem
"posição na tabela" — só o ranking de participantes tem movimento, já implementado antes) —
mantido como está, `TOURNAMENT_SPECIFIC`.

Verificado com o estado real de produção (Supabase) — Oitavas de Final (Vasco × Fluminense,
Atlético-MG × Juventude, Santos × Remo) mostram fase + venue corretamente na lista de próximos
jogos.

`audit_scoring.py`: PASSOU. Presentation-only.

## v3.45 — 2026-07-17

### Changed — "Próximos jogos": contador em texto trocado pelo widget de dígitos da Copa

Mesmo achado do BR2026 (ver changelog dele) — trocado o resumo em texto por
`countdownTimerHtml()`, o mesmo widget de caixas em dígitos já usado no card de 1 partida só.

## v3.44 — 2026-07-17

### Fixed — "Próximos jogos"/"Próxima partida": rótulo cinza (devia ser verde) + centralização revertida

Mesmo achado do BR2026 (ver changelog dele pro detalhe completo) — rótulo corrigido pra verde
(`.hero-next-label` da Copa) e a lista de múltiplas partidas revertida de centralizada pra
alinhada à esquerda, igual ao card de referência real da Copa.

## v3.43 — 2026-07-17

### Fixed — "Próximos jogos" (múltiplas partidas no dia) sem contagem regressiva, alinhado à esquerda

Mesmo achado do BR2026 (ver changelog dele) — a lista compacta de múltiplas partidas no mesmo
dia não mostrava contagem regressiva nenhuma (só data/hora fixa), e ficava alinhada à esquerda.
Agora mostra "· em Xh Ym" / "· Xm Ys" igual ao BR2026, e está centralizada.

## v3.42 — 2026-07-17

### Fixed — vão em branco no final da página no iOS (hipótese: reflow de rolagem do WebKit)

Mesmo achado/mecanismo do BR2026 (ver changelog dele pro detalhe completo) — cards que
aparecem/somem dinamicamente a cada poll de 60s (ao vivo, ranking ao vivo, próxima partida,
contagem regressiva) podem encolher o conteúdo enquanto a página está rolada perto do final,
deixando um vão vazio no Safari do iOS. `nudgeScrollReflow()` aplicada depois de cada ciclo de
renderização (`pollLiveTies()` e `renderAll()`).

## v3.41 — 2026-07-17

### Fixed — caixa de foco feia ao redor do título ao trocar de aba

Mesmo achado do BR2026 (Eduardo, screenshot) — `showSection()` foca o `<h2>`/`<h3>` da seção a
cada troca de aba (pra leitor de tela), o anel de foco padrão do navegador ficava visível como
uma caixa. Escondido, mesmo ajuste na Copa e no BR2026.

### Fixed — caixa da contagem regressiva ficava vazia e visível depois do prazo da fase encerrar

Mesmo achado do BR2026 (Eduardo: "Pode esconder isso") — a caixa "Encerrado" continuava ocupando
o mesmo espaço grande da contagem regressiva. Corrigido pra esconder a caixa inteira quando o
prazo da fase ativa passa, mesmo padrão da Copa/BR2026 — reaparece sozinha quando o admin avança
pra uma fase com prazo futuro (não é "fim do torneio", é "fim do prazo da fase atual").

### Fixed — pontos do Ranking quebrando em duas linhas ("170" / "pts")

Mesmo achado do BR2026 (Eduardo: "Deixe tudo da entrada em uma linha e sem crlf") — removido o
sufixo " pts" do Ranking, mesmo padrão da Copa (número puro, sem rótulo, cabe na coluna de
largura fixa de 40px no mobile).

## v3.40 — 2026-07-16

### Fixed — card "ao vivo" trazido pro mesmo padrão da Copa/BR2026 (estava na pilha vertical antiga)

Eduardo, depois de ver o card "ao vivo" do BR2026 refeito: "aplicou as mesmas alteracoes na
CDB2026? PRECISAMOS SER CONSISTENTES!" Achado real de consistência (não só um pedido): o
`renderLiveTieCard()` daqui usava a MESMA pilha vertical que o BR2026 tinha antes de ser
corrigida (badge, times, placar, relógio cada um numa linha própria) — nunca tinha sido
atualizado pra estrutura horizontal real da Copa (`hero-live-card`). Refeito copiando a mesma
estrutura/tokens já portados pro BR2026 (`.live-top/.live-team/.live-score/.live-center`), com
múltiplos jogos ao vivo lado a lado (`.live-match-grid`) em vez de empilhados. Sem badge de
posição de tabela (Copa do Brasil é mata-mata, sem classificação de liga) e sem barras de
probabilidade ao vivo (sem modelo in-play aqui ainda — lacuna registrada, não decisão
definitiva, em `docs/bolao/CONSISTENCY_MATRIX.md`).

### Added — minuto a minuto de gols/cartões/substituições no card "ao vivo"

Mesma paridade — portado quase literalmente do BR2026 (`extractMatchPlays`/`livePlaysHtml`),
mesmo `comp.details` já buscado a cada poll do card ao vivo, sem chamada de rede extra.

### Added — Ranking reage ao placar ao vivo + hero "Ranking ao vivo"

Eduardo, sobre posição de time vs. participante: "CDB no need to show up and down for the teams
as it is knock out, but up and down for the user ranking, yes." Confirmado: sem classificação de
liga na Copa do Brasil, não faz sentido posição de TIME — mas o Ranking de PARTICIPANTES agora
reage ao placar ao vivo em tempo real. Nova `liveScoreEntry()` soma os pontos de partidas ao
vivo (`matchPoints()` sobre o placar em andamento, ainda sem `goalsHome`/`goalsAway` salvo em
`s.phases[...].matches[leg]`) por cima do total oficial — nunca tenta prever quem se classifica
ao vivo (depende do agregado das duas pernas + prorrogação/pênaltis, especulativo demais pra uma
perna em andamento). Setas de movimento (▲/▼) no Ranking exibido normalmente, mesmas classes/
textos do BR2026 (`rankMovementHtml`). Novo hero `#liveRankingHero` logo abaixo do card "ao
vivo", mesmo padrão do BR2026 v1.55: mostra TODO MUNDO ordenado por posição (não só quem se
move), com scroll e cabeçalho fixo, só aparece com tie(s) ao vivo E pelo menos alguém realmente
subindo/descendo.

`rankEntriesBy()` — única implementação do desempate, extraída de dentro de `renderRanking()` pra
ser reaproveitada por `calculateRankingMovement()` também, mesmo princípio "fonte única" do
BR2026 (nunca duas implementações do mesmo cálculo que podem silenciosamente divergir — classe de
bug do CHANGELOG v4.57 da Copa).

Achado testando (não em produção): a marcação de acessibilidade (`<span class="visually-hidden">`)
usada pelas setas de movimento não tinha a classe CSS correspondente definida neste app —
sem ela, o texto do título/tooltip aparecia como texto visível solto na tela em vez de ficar
escondido. Corrigido antes de publicar (mesma definição do BR2026).

### Fixed — "Próxima partida" mostra todos os jogos do dia seguinte, não só o primeiro

Mesmo achado do BR2026 (Eduardo: "proximo jogo mostra somente um, mas amanha tem mais, mostre
proximos jogos quando ha mais de um no mesmo dia"). `findNextUpcomingMatch()` continua existindo
(é só "a partida mais próxima"); nova `findAllUpcomingMatchesOnNextDay()` agrupa por dia em cima
dela — card mostra a lista quando há mais de uma partida no mesmo dia, mantém o layout rico
(contador regressivo) quando há só uma.

### Fixed — relógio ao vivo mudava de formato quando pausava

Mesmo bug do BR2026 (Eduardo, screenshot: "Um cronometro mostra só minutos e outro mostra
minutos e segundos. Fere inconsistência!") — código idêntico aqui, mesma correção: sempre passa
por `formatMatchClock()` quando `clockSeconds` existe, pausado só significa não somar o tempo
decorrido desde o último poll.

### Changed — número de posição do Ranking sem ponto sobrando ("2." → "2")

Mesmo ajuste da Copa e do BR2026 no mesmo patch (mesmo trecho de código nos três) — Eduardo:
"e tira o '.' se a posicao nao muda no ranking, parece sujeira".

`audit_scoring.py`: PASSOU — nenhuma fórmula de pontuação tocada, só apresentação do card ao
vivo, cálculo de PROJEÇÃO ao vivo (aditivo, nunca sobrescreve o oficial) e o card "próxima
partida".

## v3.39 — 2026-07-16

### Fixed — merge de entradas sempre preferia o cache local, escondendo edição de admin

Mesmo achado do BR2026 v1.52 (edição de admin direto no Supabase "não aparecia" em navegador
com cache antigo), propagado aqui por ter a mesma estrutura de merge. `mergeStates()` agora
prefere sempre o registro mais recente por entrada (`updatedAt`/`createdAt`), mesmo padrão já
usado pela Copa, em vez de "local sempre vence".

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.38 — 2026-07-16

### Security — senha do admin atualizada

Ver nota completa em `bolao/CHANGELOG.md` v4.140 — mesma troca, propagada aos três apps
(já compartilhavam o mesmo hash).

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.37 — 2026-07-16

### Fixed — badge "Pago"/"Pendente" vazando da própria caixa em telas estreitas

Mesmo achado do BR2026 v1.49 (Eduardo: "the pago is outside the box"), propagado aqui por ter a
mesma reutilização de `.rank-row`. Ver nota completa em `bolao/CHANGELOG.md` v4.139. Nova classe
`.rank-row.participant-row` com `grid-template-columns: 28px 1fr auto;` em `renderParticipants()`.

Confirmado com medição de DOM real: badge "Pendente" agora mede 79px e cabe com 13px de folga
(antes: forçado em 40px, coluna dimensionada só pro placar de 1-3 dígitos do ranking).

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.36 — 2026-07-16

### Fixed — entrada podia ser salva sem responsável pelo pagamento nem método de pagamento

Mesmo achado do BR2026 v1.48 (Matheus/Gustavo salvos com responsável/método vazio), propagado
aqui por ter o mesmo `saveEntry()` copiado sem a validação da Copa. Corrigido: `saveEntry()`
agora bloqueia o salvamento se `payerName` ou `paymentMethod` estiverem vazios, mesmo alerta e
mesma posição da checagem que a Copa (`bolao/js/app.js`).

### Fixed — endurecido `overflow-x: hidden` para `overflow-x: clip` (side-scroll voltou no BR2026)

Ver nota completa em `bolao/CHANGELOG.md` v4.138 (mesma correção, propagada aos três apps).
`overflow-x: hidden` sozinho não impede o "rubber-band" horizontal do iOS Safari quando um
ancestral usa `position: sticky` + `backdrop-filter` (o `.topbar`, idêntico nos três apps);
trocado para `overflow-x: clip` (com `hidden` como fallback). Não foi possível reproduzir com
Chromium no sandbox — correção especulativa e propagada por prudência.

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.35 — 2026-07-16

### Fixed — vão vazio grande no final de toda página (mobile e desktop)

Mesmo achado do BR2026 v1.47 (Eduardo: "There's a lot of empty space (non urgent) at the very
bottom of the page"), propagado aqui por ter a mesma estrutura de `main`/`.sticky-submit`. Root
cause: `main` tinha `padding-bottom: 80px` (base e mobile), bem maior que o padrão da Copa
(referência visual canônica) — `20px` desktop / `12px` mobile — apesar de ter a mesma estrutura
de botão sticky no final do formulário de palpites; a folga do sticky já vem do próprio
`position: sticky`, os 80px só sobravam como vão morto em toda aba.

- `main { padding: 16px 14px 80px; }` → `padding: 16px 14px;` (desktop)
- `main { padding: 12px 10px 80px; }` → `padding: 12px 10px;` (mobile, `@media max-width: 900px`)

Confirmado com Playwright (scroll até o fim, screenshot): `scrollHeight` mobile caiu de 4091px
para 4023px (-68px, os 80px→12px esperados); botão sticky continua funcionando normalmente.

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.34 — 2026-07-16

### Fixed — "Palpites" continuava clicável depois do prazo da fase ativa; propagado padrão da Copa

Mesmo achado do BR2026 v1.46 (Eduardo: "once it cuts disable the palpites button like copa and
default to ranking like copa"), propagado aqui por ter a mesma estrutura de `init()`. O "default
to ranking" já existia (`showSection(isPastEntryCutoff() ? "ranking" : "entry")`); faltava
desabilitar o botão de navegação "Palpites" em si depois do prazo da fase ativa — adicionado
`navEntryBtn.disabled = isPastEntryCutoff()`, mesmo padrão da Copa (`init()`,
`navEntryBtn.disabled = isPastCutoff()`).

Mesma limitação da Copa/BR2026, não nova: computado uma vez no `init()`, não reativamente — se o
prazo da fase ativa vence com a aba já aberta, ou se uma nova fase começa depois do `init()`, o
botão só reflete o estado correto no próximo carregamento.

`audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.33 — 2026-07-16

### Added — triple confirmation + journal de admin + backups automatizados para ações manuais destrutivas

Eduardo pediu para remover os controles manuais do admin (deletar confronto, entrar resultado
manual, marcar resultado real — automatizar tudo via ESPN), depois reverteu antes de qualquer
código ser tocado ("it doesn't hurt to have and don't want to waste tokens on this") — nada foi
removido. Em vez disso, pediu proteção contra mis-click mobile e um jeito de reverter: "make sure
there's triple confirmation if I click incorrectly it can be rolled back easily... what I want to
avoid is to fat finger something... we need to have a way to journal this so it can be rolled
back if needed... the same way copa has, this also needs to have backups done." Ver nota completa
em `docs/bolao/CONSISTENCY_MATRIX.md` (propagação do padrão já existente na Copa).

- **Triple confirmation**: remover confronto (`data-remove-tie`), lançar placar manual
  (`data-save-leg`), apagar placar para reeditar (`data-edit-leg`), travar/destravar resultado do
  confronto (`data-lock-tie`/`data-unlock-tie`) agora exigem dois `confirm()` + um `prompt()`
  digitando a palavra `CONFIRMAR` (`tripleConfirm()`) — o terceiro passo é o que resiste a
  toques acidentais em sequência, não só repetição de `confirm()`. Cadastrar confronto
  (`data-add-tie`) não foi alterado — é reversível (basta remover) e não sobrescreve nenhum
  resultado.
- **Journal**: novo `s.auditLog` (mesmo padrão da Copa — `appendAdminAuditLog()`, merge por
  timestamp entre dispositivos, cap de 200, exibido no admin em `renderAdminAuditLog()`)
  registrando cada uma das cinco ações acima com detalhe suficiente para reverter manualmente se
  necessário (times, placar, fase, confronto).
- **Backups**: `exportJsonBackup()` já existia (equivalente ao `backupJson()` da Copa). Novo:
  `bolao/scripts/backup.py` e `backup_daily.py` agora cobrem os três apps (`main`/`br2026`/
  `cdb2026`) na mesma execução — o cron diário existente (01:00 AM EDT) passa a fazer backup do
  CDB2026 também, sem precisar de entrada de cron nova.

Não altera scoring, bracket nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.32 — 2026-07-16

### Fixed — "Ver palpites" aparecia antes do prazo sem fazer nada útil; Pago/Pendente no ranking público

Eduardo, screenshot desta tela: "Ver palpites ainda aparece e so deve aparecer apos o cutoff
time. E tambem não precisa pago e pendente, só para o admin." Mesmo achado do BR2026 v1.43,
propagado aqui (estrutura idêntica):

- **"Ver palpites"**: botão sempre visível no ranking, mesmo antes do prazo da fase ativa — só
  levava a uma mensagem "escondido até o prazo" (`renderPickDisplay()` já protegia o dado, sem
  vazamento real, mas o botão era um toque morto). Corrigido: botão e painel de detalhe só
  renderizam quando `isPastEntryCutoff()` (prazo da fase ativa) já passou.
- **Pago/Pendente no ranking**: a Copa (referência visual canônica) nunca mostrou esse badge na
  linha do ranking — só existe na aba Participantes. Removido da linha do ranking, igualando à
  Copa; segue existindo em Participantes (transparência pública de quem já pagou, sem mudança
  aí).

Não altera scoring nem lógica de negócio. `audit_scoring.py` (Copa/BR2026/CDB2026): 5/5.

## v3.31 — 2026-07-16

### Fixed — badge "Pago" divergente da Copa (checkmark); página podia rolar para o lado no mobile

Mesmo achado do BR2026 v1.42, propagado aqui (mesmo bug, mesmo texto `paid: "✓ Pago"` copiado):

1. Badge "✓ Pago" com checkmark não existia na Copa (referência visual canônica, só "Pago") —
   glyph de fonte diferente inflava a altura da pílula no mobile. Corrigido: `paid: "Pago"`.
2. `html`/`body` sem `overflow-x: hidden` — nenhuma rede de segurança contra rolagem horizontal
   da página inteira. Adicionado, verificado que não quebra `.picks-detail`/scroll interno nem o
   header sticky.

Não altera scoring nem lógica de negócio. `audit_scoring.py`: 5/5.

## v3.30 — 2026-07-15

### Added — comprovante abrível/baixável (item 9 do CONSISTENCY_MATRIX.md); tabela de regras sem cabeçalho extra

`#receiptBox` já existia (código + texto), mas sem jeito de abrir/imprimir/baixar. Adicionados
`openReceipt()`/`downloadReceipt()` (Blob URL, nunca `document.write`, mesmo padrão da Copa) e os
botões correspondentes, reaproveitando o `receiptHtml()` já usado no e-mail.

Também removido o `<thead>` extra nas duas tabelas da aba Regras (pontuação e prêmios) — a Copa
usa `.rules-table` só com `<tbody>`.

`audit_scoring.py`: PASSOU (mudança é só de exibição, nunca grava resultado oficial).

## v3.29 — 2026-07-15

### Added — prévia de pagamento no formulário de entrada (paridade com a Copa)

Mesma correção do BR2026 nesta data. `renderPaymentBox()`/`#paymentBox` portados exatamente da
Copa — prévia do método de pagamento (handle/QR/link) assim que selecionado, disparado no
`change` do select e ao carregar uma entrada via "Buscar minha entrada".

`audit_scoring.py`: PASSOU.

## v3.28 — 2026-07-15

### Fixed — Pot no lugar errado; barra de estatísticas sem equivalente na Copa removida

Mesma correção do BR2026 nesta data (código idêntico entre os dois apps até aqui). Pot movido do
stats bar de Participantes (sem equivalente na Copa) para `.pot-box` no cabeçalho do Ranking
(`#potValue`), igual à Copa. Barra de estatísticas removida.

### Added — audit_scoring.py (item 1 do CONSISTENCY_MATRIX.md)

Novo `bolao/cdb2026/scripts/audit_scoring.py` — transcrição em Python da fórmula real de
`matchPoints()`/`scoreEntry()` (exato/resultado/lado mutuamente exclusivos, bônus de confronto,
bônus de pódio campeão/vice, cascata de desempate), com 5 checagens. Especialmente relevante
aqui: Oitavas com jogo real dia 1º de agosto, dinheiro real em jogo, sem proteção nenhuma até
agora. Mesma ressalva que o BR2026: não existe um script server-side rodando sem supervisão pra
auditar contra (diferente da Copa/`send_result_email.py`) — o valor é manter esta transcrição
sincronizada com `app.js` à mão sempre que scoring mudar.

`audit_scoring.py` da Copa: PASSOU. `audit_scoring.py` do CDB2026 (novo): PASSOU.

## v3.27 — 2026-07-15

### Fixed — tela "Participantes" com layout diferente da Copa

Mesma correção do BR2026 nesta data (código idêntico entre os dois apps até aqui): trocado
`.participant-row` (próprio, sem ícone, sem método de pagamento visível) por `.rank-row`
(ícone 👤 + nome/pagador/método numa linha só + chip de status), igual à Copa. `.unpaid-badge`
alinhado para cor neutra (era vermelho/alarme) — "ainda não pago" é estado normal durante
inscrição, mesmo tratamento que a Copa dá. CSS morta removida.

`audit_scoring.py`: PASSOU (mudança é só visual).

## v3.26 — 2026-07-15

### Added — status de confronto adiado/cancelado + timeout de rede no Supabase (itens 25/44/50)

Continuação da rodada de auditoria/correção pedida por Eduardo.

- **Detecção de jogo adiado/cancelado**: `fetchEspnCandidates()` agora também sinaliza
  `postponed` (mesma checagem do BR2026 — `type.name === "Postponed"/"Canceled"`).
  `fetchLiveTies()`/`pollLiveTies()` (recurso ao vivo do v3.25) reaproveitados para também casar
  pernas adiadas por identidade de mandante, não só as "in"; novo `isLegPostponed()` consultado
  na aba "Jogos" pra mostrar um chip "Adiado" no lugar da data.
- **Chip de status de jogo** (`.game-status` — `live`/`post`/`pre`/`postponed`): CDB2026 não
  tinha nenhum, só o `.paid-badge`/`.unpaid-badge` de pagamento. Portado do BR2026, mesmas
  classes/cores.
- **Timeout de rede (`AbortController`)** nas chamadas ao Supabase (`loadRemoteState()`/
  `saveRemoteState()`/`clearAllData()`), que usavam `fetch()` cru sem timeout — só
  `fetchEspnCandidates()` já tinha. Novo `fetchJson()` genérico (mesmo nome/padrão do BR2026).
  Também aplicado ao `checkVersion()` da IIFE de auto-reload (escopo isolado).

`audit_scoring.py`: PASSOU (mudança não toca scoring).

## v3.25 — 2026-07-15

### Added — jogo ao vivo (placar + relógio em tempo real), recurso que nunca existiu aqui

Eduardo pediu auditoria comparando o recurso de "jogo ao vivo" entre Copa/BR2026/CDB2026 (com o
BR2026 se aproximando) e depois pediu correção completa pra bater exatamente com a Copa. Achado
mais sério da auditoria: CDB2026 nunca teve NENHUMA experiência de jogo ao vivo pro participante
— só `autoSyncEspnFull()` (sincronização de resultado FINAL a cada 5 min, em segundo plano, nunca
mostra nada em tela). Como as Oitavas são mata-mata real (primeiro jogo dia 1º de agosto,
prorrogação/pênaltis genuinamente possíveis), era a maior divergência real da plataforma.

**Portado quase literalmente da Copa** (`bolao/js/app.js`), por pedido explícito ("tem que bater
exatamente com o da Copa"): `formatMatchClock()` (relógio consciente de period — 1/2 tempo normal,
3/4 prorrogação, 5 pênaltis — com acréscimo de até 8min e teto pra prorrogação, mesmo fix do bug
real "120:07 (+1)…" que a Copa pegou ao vivo em Austrália×Egito), `mergeLiveClock()` (monotônico,
nunca anda pra trás a não ser que a ESPN sinalize um reset de período legítimo),
`detectClockPaused()` (detecta intervalo/pausa real comparando dois polls crus, funciona mesmo
quando o texto de status da ESPN não bate com as regras de reconhecimento).

**Novo, específico do modelo de fases do CDB2026** (não existe equivalente na Copa, que usa
bracket fixo): `fetchEspnCandidates()` estendida com campos ao vivo
(`state`/`clockSec`/`period`/`isHalftime`/`isPenalties`/`clockStr`), sem tocar nos campos que
`autoSyncEspn()`/`autoSyncEspnResults()` já dependiam (nenhuma mudança na sincronização de
resultado existente). `fetchLiveTies()`/`pollLiveTies()` casam cada perna (ida/volta) de cada
confronto da fase ATIVA por identidade de mandante (mesmo padrão de `autoSyncEspnResults`, nunca
por ordem de data) contra os eventos "in" da ESPN. Novo card `#liveTieCard` (mesmas classes CSS
`.live-*` da Copa/BR2026), poll de 60s dedicado — separado do sync de resultado final de 5 min,
concerns diferentes: exibição em tempo real nunca grava nada no estado/Supabase, só o admin
travando resultado grava de verdade.

### Testado (simulação manual, sem acesso de rede a hosts externos neste ambiente)

Tracei à mão o ciclo de vida completo de uma partida de mata-mata contra a lógica implementada:
1º tempo → intervalo (relógio mostra "Intervalo" fixo, não soma segundos através da pausa) → 2º
tempo (retoma corretamente ao detectar mudança de period) → acréscimo → fim de regulação →
prorrogação (mesma transição, mesmo "serrote" de um ciclo de poll que a Copa também tem — ver
nota abaixo) → fim de prorrogação → "Pênaltis" (rótulo fixo, sem relógio). Nenhum caminho testado
grava placar/resultado oficial — só exibição.

`audit_scoring.py`: PASSOU (mudança é só de exibição ao vivo).

### Limitação conhecida, herdada de propósito da Copa

Uma transição de period (fim de 1º tempo → prorrogação, fim de prorrogação → 2º tempo de
prorrogação) pode fazer `detectClockPaused()` marcar `clockPaused: true` por UM ciclo de poll
(60s) só porque o relógio cru caiu de valor — mesmo sendo um reset de period legítimo, não uma
pausa real. Nesse ciclo o card mostra um relógio estático em vez de continuar contando, e se
autocorrige no poll seguinte. **Mesmo comportamento exato da Copa** (algoritmo idêntico,
copiado propositalmente) — o próprio Eduardo confirmou que o relógio da Copa "ainda não está
100%" e que isso fica pra depois ("até 2030 a gente arruma isso"). Não é uma regressão introduzida
aqui, é paridade fiel com o que já existia.

## v3.24 — 2026-07-14

### Fixed — caixa de placar ainda desproporcional depois da correção de hoje (revisão)

Eduardo mandou print de novo: mesmo depois da correção de padding/font-size mais cedo hoje
(be9e656), a caixa de placar continuava visivelmente grande/quadrada em relação ao dígito e ao
nome do time ao lado.

**Causa raiz real**: a correção de hoje cedo copiou o PADDING do placar da Copa (8px vertical)
sem copiar o LAYOUT que faz aquele padding funcionar lá. Na Copa, o placar vive num grid de 2
colunas largas (`.score-inputs`), então 10-8px de padding vertical não incomoda numa caixa larga.
No CDB2026, a caixa divide uma única linha com nome do time + escudo + "×" (`.tie-inputs` é
flex, não grid), então precisa ser estreita (~40-44px) — manter padding vertical grande numa
caixa estreita produz uma caixa quase quadrada e vazia, exatamente a queixa do Eduardo.

**Correção**: reduzido o padding vertical bem mais que o horizontal (`8px 4px` → `4px 3px`),
`width` ajustado de 44px para 40px. Resultado: caixa vira um retângulo curto (~40×31px),
proporcional a um número de 1-2 dígitos, mantendo alvo de toque acima do mínimo AA do WCAG
(24×24px). Aplicado nos dois lugares (formulário de palpite do participante e formulário de
resultado do admin), mesma consistência interna que a correção de hoje cedo já buscava.

Escopo confirmado como específico do CDB2026: BR2026 não tem nenhum input de placar por partida
(pool de classificação, não mata-mata); a Copa não tem esse problema estruturalmente (layout em
grid largo, não flex estreito). Nada a propagar.

`audit_scoring.py`: PASSOU (CSS-only, scoring não foi tocado).

## v3.23 — 2026-07-14

### Fixed — ordenação cronológica também no formulário de Palpites

Eduardo mandou um print mostrando o formulário de Palpites com Santos×Remo antes de
Mirassol×Grêmio, achando que a ordenação (v3.21) não tinha funcionado. Na verdade nunca foi
aplicada ali: v3.21 foi deliberadamente restrita à aba "Jogos" (`renderGamesSection()`), a
pedido explícito de "fix pequeno e pontual" — o formulário de Palpites (`renderPickForm()`)
continuava na ordem crua de inserção do objeto de estado.

Aplicada a mesma ordenação (`firstLegKickoffMs()`, já existente desde v3.21) também em
`renderPickForm()` — confrontos sem kickoff conhecido ainda ficam no fim, mesmo comportamento.
Nenhuma mudança em cutoff, validação ou pontuação.

`audit_scoring.py`: PASSOU (scoring não foi tocado).

## v3.22 — 2026-07-14

### Fixed — caixa de placar do formulário de palpites desproporcional ao dígito

Eduardo reportou (com print) que a caixa de placar no formulário de palpites (ida/volta) estava
visivelmente grande demais em relação ao número pequeno dentro dela.

Causa: `.tie-inputs input[type="number"]` (e o equivalente no admin, `.admin-leg-row
input[type="number"]`) só definiam `width: 48px`, herdando o `padding: 10px 12px` genérico de
`input, select` — 20px de padding vertical numa caixa com um dígito de 15px cria bastante espaço
morto. Corrigido reaproveitando o tratamento visual que a Copa já usa no próprio placar
(`.score-inputs input`, `bolao/css/styles.css`): dígito maior e mais grosso (`font-size:18px;
font-weight:900`) preenche a caixa em vez de esvaziá-la, com padding reduzido (`8px 4px`) e
largura levemente menor (`44px`, ainda confortável pra 2 dígitos no tamanho de fonte maior).
Aplicado nos dois lugares (formulário de palpite do participante e formulário de resultado do
admin) para consistência dentro do próprio app.

### Testado

- Regressão visual confirmada via screenshot Playwright antes/depois.
- Suíte de regressão (`test_admin_leg_save.js`, `test_round2_fixes.js`, `test_seed.js`) sem
  falhas.
- `node --check`; CSS brace balance; `audit_scoring.py` passou (mudança é só CSS).

## v3.21 — 2026-07-14

### Fixed — aba "Jogos" fora de ordem cronológica

Eduardo pediu um fix pequeno e pontual: ordenar os confrontos da aba "Jogos" por data. Cada
confronto dentro de uma fase renderizava na ordem de inserção do objeto de estado (ordem em que
foram cadastrados/sincronizados da ESPN), não pela data real do jogo. Corrigido em
`renderGamesSection()`: ordena pela data da perna de **ida** (`firstLegKickoffMs()`, sempre o
primeiro item de `legsForFormat(format)` — `"first"` em confrontos de ida+volta, `"single"` em
partida única; nunca a volta, como pedido explicitamente). Confrontos sem kickoff conhecido ainda
(aguardando sorteio/data) ficam no fim da lista, na ordem em que já estavam, em vez de embaralhar.
Escopo intencionalmente restrito à aba "Jogos" — não toca a ordem do formulário de palpites nem
nenhuma lógica de cutoff/pontuação.

**Checagem de propagação**: BR2026 já ordena sua lista de jogos por `dateISO`
(`renderGamesSection()`) — CDB2026 era a exceção. A Copa não tem esse problema estruturalmente
(`DATA.knockoutMatches` é um array estático já ordenado, não um objeto de ties dinâmico). Nada a
propagar; esta correção só alinha o CDB2026 ao padrão que o BR2026 já seguia.

`audit_scoring.py`: PASSOU (scoring não foi tocado).

## v3.20 — 2026-07-14 (EMERGENCY_HOTFIX, mesmo dia)

### Fixed — "editar entrada" liberado o tempo todo desde a v3.9; devia continuar fechado até a Oitavas terminar

Eduardo trouxe dois pontos no mesmo report: (1) "editar entrada" não precisa estar ativo agora,
só deve abrir depois que a Oitavas terminar, e deve continuar desabilitando novas entradas depois
dessa fase; (2) a página padrão deve ser Palpites, a não ser que esteja fechado para palpites (aí
sempre Ranking) — dizendo que isso tinha sido pedido hoje de manhã e "pelo jeito não foi
implementado corretamente".

**Ponto 2 (página padrão) — já estava correto, sintoma explicado pelo v3.19**:
`showSection(isPastEntryCutoff() ? "ranking" : "entry")` já é exatamente essa regra, idêntica nos
3 apps, e já tinha sido verificada com teste automatizado no v3.17 desta manhã. O motivo de
parecer errado era efeito colateral direto do bug de confrontos-fantasma corrigido em v3.19 (dos
112 "confrontos" da fase Oitavas, só 8 eram reais — os outros 104 tinham kickoff no passado e
arrastavam `isPastEntryCutoff()` para `true` incorretamente, fazendo a página abrir em Ranking).
Nenhuma mudança de código adicional necessária aqui — resolvido automaticamente pela cura
automática do v3.19 assim que rodar.

**Ponto 1 (editar entrada) — bug real, separado, não coberto pelo v3.19**: achado ao investigar
por que o gate de `fase1Complete()` nunca travava nada. Histórico: no modelo antigo (bracket fixo,
pré-rewrite v3.0), existia `oitavasComplete()` -- "editar minha entrada" só abria depois que os
confrontos das Oitavas (a primeira fase pickável naquele modelo) tivessem resultado. Na reescrita
de 2026-07-13 pro modelo real de 9 fases, essa função foi renomeada mecanicamente para
`fase1Complete()`, checando `fase-1` -- mas no modelo novo `fase-1` é uma fase HISTÓRICA (uma das
4 primeiras rodadas da Copa do Brasil real, já concluída antes deste bolão existir,
`DATA.phasesConcludedNoData`), não a Oitavas. Isso quebrou o gate de duas formas ao longo do dia:
primeiro (v3.8) o gate ficou travado PARA SEMPRE (fase-1 nunca teria confronto cadastrado no app,
`phaseFullyResolved()` nunca seria `true`); depois (v3.9) a correção para esse travamento
adicionou `DATA.phasesConcludedNoData.includes("fase-1") → true`, o que tecnicamente resolveu o
travamento mas fez a checagem virar um no-op permanente -- fase-1 é SEMPRE "concluída" por
definição, então "editar minha entrada" ficou **liberado o tempo todo desde a v3.9**, quando devia
continuar fechado até a Oitavas (a fase que o participante realmente palpita primeiro) terminar de
verdade.

**Correção**: `fase1Complete()` renomeada para `oitavasComplete(s)`, agora checando
`phaseFullyResolved(s, "oitavas")` -- a fase certa. Card "Buscar minha entrada" (`renderFindEntryCard()`)
e o handler de clique do botão (`findEntryBtn`) atualizados para usar a função corrigida. Mensagem
`findEntryLockedMsg` atualizada de "Disponível assim que os jogos da 1ª Fase terminarem." para
"Disponível assim que os jogos das Oitavas de Final terminarem." (o texto antigo já estava errado
pro modelo atual desde a reescrita de 13/07, ninguém tinha notado porque o gate nunca disparava).

**Nova criação de entrada** já estava correta e não foi tocada: `saveEntry()` já bloqueia entradas
novas depois do cutoff da fase ativa (`isPastEntryCutoff() && !_editingEntry`), independente desta
correção -- essa parte do pedido do Eduardo já funcionava.

**Não é um bypass de trava por fase**: mesmo com o card liberado cedo demais, cada confronto
individual dentro do formulário já ficava corretamente travado por `isPhaseLocked(s, phase.id)`
em `renderPickForm()` assim que o cutoff daquela fase específica passava -- isso roda
independente de `_editingEntry`, então ninguém conseguiria editar um palpite de uma fase já
fechada através deste bug. O problema real era só de UX/sequenciamento: o card "editar minha
entrada" ficava visível e utilizável na fase errada do fluxo (o tempo todo, em vez de só depois
da Oitavas), não uma falha de segurança em cima de picks já travados.

### Verificado

- `audit_scoring.py`: PASSOU (scoring não foi tocado).
- Balanceamento de chaves/parênteses do arquivo inteiro: 0 antes, 0 depois.
- **Sem `node`/Playwright neste ambiente** — mesma limitação do v3.19 desta sessão. Verificação
  manual: único chamador restante de `fase1Complete` é o comentário histórico explicando o bug;
  os dois pontos de uso real (`renderFindEntryCard`, handler do `findEntryBtn`) foram atualizados
  para `oitavasComplete`; `phaseFullyResolved` continua definida antes de qualquer render (hoisting
  de `function` declaration, mesmo padrão já usado no arquivo). Recomendado rodar a suíte completa
  na próxima sessão com Node disponível.

### Classificação

`EMERGENCY_HOTFIX` — regra de negócio explícita do Eduardo (quando o fluxo de auto-atendimento
deve ficar disponível) fora do ar desde a v3.9 (mesmo dia), sem trava de fase individual afetada
(ver nota acima). Reportado por Eduardo como pedido desta manhã não implementado corretamente.

## v3.19 — 2026-07-14 (EMERGENCY_HOTFIX, causa raiz mais profunda que v3.17/v3.18)

### Fixed — Eduardo reportou de novo: "100% incorreto", fechado, sem contador, sem jogos das Oitavas

Depois do v3.18 ir ao ar, Eduardo reportou que o CDB2026 continuava totalmente quebrado em
produção: fechado para palpites, sem contador regressivo, sem os jogos das Oitavas para apostar,
"mostra apenas informação incorreta". Investigação direta no estado de produção (linha
`id='cdb2026'` no Supabase, leitura via chave `anon` pública, sem alterar nada) confirmou um bug
ainda não coberto pelas correções anteriores.

**Causa raiz**: `autoSyncEspn()` criava um confronto novo na fase ativa para **qualquer** par de
nomes de time visto em `fetchEspnCandidates()`, que busca o **ano inteiro** de jogos da Copa do
Brasil (`dates=20260101-20261231`, ~500 eventos de todas as fases) — sem checar se aquele par é de
fato um dos confrontos reais sorteados para a fase atual. Como as fases 1–4 são rastreadas
deliberadamente sem dado nenhum (`DATA.phasesConcludedNoData`), qualquer confronto dessas fases
antigas (times pequenos como CRB, Sousa EC, Galvez, Anápolis) "parecia novo" e caía dentro da fase
Oitavas, que era a `activePhaseId`. Confirmado em produção: dos **112 confrontos gravados na fase
Oitavas, só 8 eram os reais** (`DATA.knownConfrontos.oitavas`); os outros 104 eram lixo de fases
já disputadas entre fevereiro e maio de 2026. **9 desses fantasmas chegaram a ser travados**
(`lockedBy: "espn-auto"`) com um kickoff antigo real anexado — e como `firstKnownKickoffMs()` usa
o kickoff **mais cedo** entre todos os confrontos da fase para calcular o cutoff automático, esses
kickoffs de abril arrastavam o cutoff para o passado, explicando exatamente os três sintomas
reportados de uma vez (fechado, sem contador, Oitavas "erradas"). A cura automática do v3.18
(`healFalseEspnAutoResults`) não pegava este caso porque sua prova de corrupção exige que
**nenhum** kickoff conhecido do tie já tenha passado — os fantasmas tinham kickoffs reais (de
partidas de fases anteriores), então passavam nessa checagem sem serem revertidos.

**Correção 1 — `autoSyncEspn()` restringido**: só cria um confronto novo se o par de times já é um
dos confrontos **realmente sorteados e conhecidos** para aquela fase
(`DATA.knownConfrontos[phaseId]`, curado manualmente — mesma fonte que já alimentava
`seedKnownConfrontos()`/`backfillOitavasKickoffs()`). Sem essa curadoria para uma fase (ex.:
Quartas antes do sorteio real), a função não cria nada — cadastro continua manual pelo admin,
como já era o modelo antes da automação de ESPN existir.

**Correção 2 — `healPhantomTies()`**: auto-cura de execução única (mesmo padrão de
`healFalseEspnAutoResults`), roda na inicialização depois do merge com o Supabase. Remove qualquer
confronto cujo par de times não esteja na lista curada de confrontos reais da sua fase — nunca
mexe em fase sem lista curada, e nunca remove um confronto que tenha pelo menos um palpite real de
participante referenciando-o (defesa extra; confirmado manualmente que a única entrada real hoje
em produção não tem nenhum palpite nos 104 confrontos fantasma).

### Verificado

- Estado de produção lido diretamente do Supabase (leitura, chave `anon` pública, sem escrita) e
  analisado com script Python ad-hoc: confirmado 112 ties na fase Oitavas contra 8 reais, 9
  travados incorretamente, 0 palpites de participantes reais afetados.
- `audit_scoring.py`: PASSOU (scoring não foi tocado — esta correção é só sobre quais confrontos
  existem/são criados, não sobre como pontos são calculados).
- **Sem acesso a `node`/Playwright neste ambiente** — não foi possível rodar a suíte automatizada
  de 89+ testes referenciada em v3.16–v3.18. Verificação manual: releitura completa do diff,
  checagem de balanceamento de chaves/parênteses do arquivo inteiro (0 antes, 0 depois da
  correção), e a lógica de `healPhantomTies()`/`autoSyncEspn()` segue exatamente o mesmo padrão já
  testado de `healFalseEspnAutoResults()`/`withinResultMatchWindow()` (v3.17/v3.18). Recomendado
  rodar a suíte Playwright completa na próxima sessão com acesso a Node antes de considerar este
  incidente 100% fechado.
- A correção do estado de produção acontece automaticamente no próximo carregamento do app por
  qualquer visitante (mesmo padrão de auto-cura do v3.18) — não foi necessária nem realizada
  nenhuma escrita manual direta no Supabase.

### Classificação

`EMERGENCY_HOTFIX` — bug em produção bloqueando entrada de palpites reais (dinheiro em jogo),
reportado por Eduardo como "100% incorreto". Continuação do mesmo incidente do dia (v3.16 → v3.17
→ v3.18 → v3.19), causa raiz mais profunda que as duas correções anteriores endereçavam.

## v3.18 — 2026-07-14 (EMERGENCY_HOTFIX, mesmo incidente do v3.17)

### Fixed — o v3.17 sozinho não bastou; Eduardo continuou sem conseguir cadastrar palpites

Minutos depois do v3.17 (guarda de janela de data no casamento de evento ESPN) estar pronto,
Eduardo reportou de novo, com prints de tela confirmando: banner "Encerrado" no topo mesmo com o
card "Próxima partida" mostrando corretamente 18 dias até Vasco × Fluminense (kickoff real
conhecido, no futuro) — E os jogos das Oitavas no admin "Resultados" também não deixavam entrar
placar. Pediu explicitamente: "esse negócio de resultado manual não funciona, implemente igual a
Copa do Mundo, urgente" e, quando sugeri destravar manualmente os confrontos afetados: "no manual
clean up, do it automatically."

**Causa raiz real, mais fundamental que o v3.17 sozinho resolvia**: `effectivePhaseCutoffMs()` dava
prioridade INCONDICIONAL a um `cutoffAt` manual sobre o valor automático, para sempre, sem
checagem de validade nenhuma — um valor manual esquecido de testes anteriores ao mecanismo de
auto-cálculo travava a fase inteira, mesmo com o kickoff real (Ago/2026) sendo conhecido e ainda no
futuro. Essa ambiguidade manual-vs-auto é algo que a Copa nunca teve (lá o cutoff é um valor único,
sem toggle nenhum) — daí o pedido explícito do Eduardo para reproduzir essa simplicidade aqui.

**Correção 1 — `effectivePhaseCutoffMs()` simplificado**: quando existe kickoff conhecido pra fase,
o auto-calculado (kickoff mais cedo − 1h) SEMPRE vence, sem exceção. `cutoffAt` manual passa a ser
só um fallback para quando NENHUM kickoff é conhecido ainda (seu propósito original, antes do
auto-cálculo existir). Isso elimina essa classe de bug de vez, não só nesta fase — não existe mais
nenhum caminho de código onde um valor manual esquecido consegue travar uma fase com kickoff real
conhecido no futuro.

**Correção 2 — auto-cura automática, sem limpeza manual** (`healFalseEspnAutoResults()`, roda uma
única vez na inicialização, depois do merge com o Supabase): reverte sozinho qualquer placar/
travamento que a v3.16 tenha gravado errado por casar um evento antigo/errado da ESPN (ver v3.17).
Prova usada para decidir o que reverter, sem ambiguidade: um resultado `espn-auto` numa fase cujo
kickoff conhecido ainda não passou é logicamente impossível (o jogo não pode ter terminado antes de
começar) — reverte só isso, nunca toca um confronto onde pelo menos um kickoff conhecido já passou
(pode ter sido jogado de verdade), e NUNCA toca um resultado com `resultSource: "admin"` (lançado à
mão pelo Eduardo), mesmo que a fase ainda não tenha kickoff passado.

**Diagnóstico do admin atualizado**: agora distingue com clareza "cutoff manual em vigor" (só
acontece sem kickoff conhecido) de "cutoff manual preenchido mas ignorado" (kickoff conhecido
manda, o campo manual só está lá sem efeito nenhum) — antes das duas apareciam como "manual" sem
diferenciação.

### Testado

- 9 testes novos (`test_heal_false_espn_results.js`): reprodução exata da corrupção reportada (3
  confrontos com combinações diferentes de corrupção parcial/total), confirmação de reversão
  automática sem intervenção manual, confirmação de que um resultado LEGÍTIMO lançado à mão pelo
  admin nunca é tocado (mesmo em fase sem kickoff passado), confirmação de que a cura roda uma
  única vez (não apaga um resultado real lançado depois).
- `test_auto_cutoff.js` atualizado: a asserção antiga ("manual vence") virou a asserção nova e
  correta ("manual desatualizado nunca mais trava a fase").
- Suíte completa (89 testes no total entre os arquivos de CDB2026) re-executada sem falhas reais.
- `audit_scoring.py` passou — scoring não foi tocado (esta correção é só sobre QUANDO uma fase
  fica travada para novos palpites/edição, não sobre COMO a pontuação é calculada).

### Classificação

`EMERGENCY_HOTFIX` — continuação direta do incidente do v3.17, mesmo dia, bloqueando entrada de
palpites reais em produção. Commit/push direto.

## v3.17 — 2026-07-14 (EMERGENCY_HOTFIX)

### Fixed — v3.16's automação de resultado podia casar evento errado (achado horas após o deploy)

Eduardo reportou de novo, horas depois do v3.16 ir ao ar: "CDB2026 continua dizendo fechado, sem
o contador regressivo, sem possibilidade de entrada para palpites das oitavas."

**Causa raiz**: `autoSyncEspnResults()` (v3.16) casava um evento da ESPN com uma perna de confronto
usando SÓ o par de nomes de time (`homeTeam`/`awayTeam`), sem checar proximidade de data —
`fetchEspnCandidates()` busca o ANO INTEIRO da competição (`dates=20260101-20261231`). Se o mesmo
par de nomes de time aparecesse em um evento de uma rodada anterior (ex.: fase-1 a fase-5, já
disputadas meses antes das Oitavas), a função podia preencher o placar de uma perna que nem
começou e travar o confronto errado — explicando os três sintomas de uma vez: `status: "FINAL"`
tira a perna de `findNextUpcomingMatch()` (sem contador regressivo), e `qualifiedTeamId` em todas
as pernas faz `phaseFullyResolved()` tirar a fase inteira do formulário de palpites (fechado, sem
possibilidade de entrada).

**Correção**: nova guarda `withinResultMatchWindow()` — só aceita um evento da ESPN como resultado
de uma perna se a data dele estiver dentro de ±21 dias do kickoff já conhecido daquela perna (ou,
se essa perna específica ainda não tem kickoff próprio — caso comum da volta antes da ida ser
jogada —, do kickoff conhecido de QUALQUER outra perna do mesmo confronto, já que ida e volta
sempre acontecem a poucos dias uma da outra). Sem nenhum kickoff conhecido ainda para o confronto,
mantém o comportamento permissivo anterior (nada para comparar, sem regressão nesse caso).
Aplicada tanto no preenchimento de placar por perna quanto na checagem de vencedor por pênaltis em
agregado empatado.

**Confirmado que não é um bug separado**: a página inicial (aba padrão ao carregar) já usa
exatamente a mesma lógica da Copa (`showSection(isPastEntryCutoff() ? "ranking" : "entry")`,
idêntica nos 3 apps) — verificado com teste automatizado que a aba padrão É "Palpites" com estado
limpo. O que parecia "abrir direto no ranking" era o mesmo bug de cutoff acima fazendo
`isPastEntryCutoff()` retornar `true` incorretamente, não uma lógica de aba padrão diferente.

### Testado

- 5 testes novos em `test_espn_auto_results.js` (total 18): reprodução exata do incidente (evento
  antigo com o mesmo par de nomes de time, 3+ meses antes do kickoff real, é rejeitado) + controle
  positivo (o evento real, perto do kickoff conhecido, continua sendo casado normalmente).
- Suíte completa re-executada sem regressões; `node --check`; `audit_scoring.py` passou.

### Classificação

`EMERGENCY_HOTFIX` — bug em produção bloqueando entrada de palpites reais (dinheiro em jogo).
Commit/push direto, fora do fluxo normal de PR com revisão prévia de findings, por afetar
disponibilidade do bolão em produção.

## v3.16 — 2026-07-14

### Changed — automação da captura de RESULTADO (não só emparelhamento) — autorizado por Eduardo

Eduardo pediu para "automatizar" a atualização de placar do admin. Eu apresentei o risco
documentado (travar um resultado decide pagamento; casar a perna errada num confronto de ida/volta
seria grave — ver `docs/bolao/CDB2026_RULES_AND_MODEL.md` §7) e perguntei explicitamente antes de
mexer. Eduardo escolheu automatizar mesmo assim. Implementado com o máximo de salvaguarda possível
sem inventar dado que a ESPN não fornece:

- **Nova `autoSyncEspnResults()`**, chamada no mesmo ciclo de 5 min que já sincronizava confrontos
  (`autoSyncEspn()`, agora envolvida por `autoSyncEspnFull()`). Preenche o placar de cada perna
  (ida/volta) automaticamente quando a ESPN reporta o jogo como encerrado, e trava o confronto
  (`qualifiedTeamId`) sozinha quando o resultado é inequívoco.
- **Como o risco de "casar a perna errada" foi mitigado**: a identificação de qual evento da ESPN é
  ida e qual é volta usa a identidade do time MANDANTE (o mesmo sinal que a UI manual já usa —
  `home = leg === "second" ? tie.teamB : tie.teamA`), nunca ordem de data. Ida e volta têm mandantes
  sempre invertidos entre si por definição de mata-mata — não há ambiguidade nesse sinal.
- **Como o risco de travar errado foi mitigado**: (1) nunca sobrescreve uma perna que já tem
  placar, seja lançada manualmente ou por um ciclo anterior desta mesma função; (2) nunca
  sobrescreve um confronto já travado (manual ou automático) — corrigir continua exigindo
  "Destravar" na UI, como sempre exigiu; (3) quando o agregado bate diferente, o vencedor é
  inequívoco pelo placar (mesma regra que o botão manual já usava, nenhuma regra nova); (4) quando o
  agregado empata (só decide nos pênaltis — Copa do Brasil não usa gols fora de casa como critério),
  só trava automaticamente se a ESPN reportar um vencedor explícito (campo `winner` da API, que já
  reflete o resultado da disputa de pênaltis). Sem esse dado, a função não adivinha — o confronto
  fica exatamente como ficava antes, esperando o admin escolher manualmente.
- Cada placar/travamento automático fica marcado (`resultSource`/`lockedBy: "espn-auto"`) e mostra
  uma etiqueta "(via ESPN)" na UI do admin, para o Eduardo distinguir de um lançamento manual dele
  a qualquer momento.
- Texto do painel "Sincronizar com a ESPN" atualizado para descrever o novo comportamento com
  precisão (antes dizia que resultado "continua exigindo confirmação manual", o que deixou de ser
  totalmente verdade).

### Não propagado

`TOURNAMENT_SPECIFIC` — Copa não tem sincronização com ESPN (bracket fixo desde o deploy); BR2026
não tem modelo de confrontos/resultado por partida (é projeção de classificação, não mata-mata).
Nada a propagar.

### Testado

- 13 testes Playwright novos (`test_espn_auto_results.js`), cobrindo: agregado não empatado (trava
  correta e inequívoca), agregado empatado com vencedor de pênaltis informado pela ESPN (trava
  correta), agregado empatado SEM informação de pênaltis (não trava, cai pro fluxo manual), perna
  lançada manualmente nunca é sobrescrita pela ESPN, confronto já travado nunca é re-travado/alterado
  mesmo que a ESPN mude o placar depois.
- Suíte de regressão completa re-executada sem regressões reais (uma falha isolada e não-reproduzível
  em `test_urgent_fixes.js`, de um teste do BR2026 não relacionado a esta mudança, confirmada como
  flakiness de timing ao rodar em lote — 13/13 passando ao rodar isolado).
- `node --check`; `python3 bolao/scripts/audit_scoring.py` — passou.

## v3.15 — 2026-07-14

### Fixed — bug em produção ("Oitavas encerrado" incorreto) + consistência com Copa/BR2026

Eduardo reportou (com print de tela) que o formulário de palpites das Oitavas de Final aparecia
100% travado ("Palpite não enviado — prazo desta fase encerrado") mesmo com a fase claramente
aberta. Depois de corrigido, reportou o mesmo bug de novo ("mostrando jogos que passaram e não
mostra mais os jogos atuais"), e também que "Ver palpites" estava inconsistente com a Copa.

- **[BUG EM PRODUÇÃO] `effectivePhaseCutoffMs()` dava prioridade incondicional e silenciosa a um
  `cutoffAt` manual desatualizado**, sem nenhuma indicação de qual fonte (manual vs. automática)
  estava valendo. Um valor manual definido durante testes anteriores, no passado, travava TODAS
  as chaves das Oitavas — o mesmo mecanismo explica os dois reports do Eduardo. Como travar/
  destravar prazo é uma decisão de admin (não dá para adivinhar o estado real do Supabase de
  produção), a correção implementada é um diagnóstico + correção de um clique: `renderAdminPhases()`
  agora mostra explicitamente "Cutoff manual (definido pelo admin): <data>" ou "Cutoff automático",
  com um botão "Usar cálculo automático" que limpa o override manual na hora.
- **[SEGURANÇA — achado real] "Ver palpites" não era protegido por prazo nenhum**, igual ao
  achado no BR2026 — corrigido com o mesmo padrão: `renderPickDisplay()` retorna aviso enquanto
  `!isPastEntryCutoff()`.
- **"Ver palpites" com estrutura visual inconsistente com a Copa** (e também diferente do
  BR2026): usava lista de cards em coluna flex. Reconstruído para `<table>`, mesma estrutura e
  classes CSS que Copa/BR2026 agora usam. CSS morto removido (`.picks-display.cdb-picks`,
  `.pick-item`, `.pick-pos-lbl`, `.pick-cell*`, `.pick-pts-badge`).
- **Email de comprovante inconsistente com Copa/BR2026**: nova `receiptHtml()` (mesmo layout HTML
  base + card de pódio campeão/vice) e formato de código padronizado (`CDB2026-XXXXXXXX-
  YYYYMMDD`). De passagem, corrigida a chamada do EmailJS que ainda usava a assinatura antiga
  (`emailjs.send(sid, tid, params, publicKey)` — 4º argumento como string solta) em vez da forma
  objeto (`{ publicKey }`) já usada em Copa e BR2026.

### Testado

- 13 testes Playwright novos (`test_urgent_fixes.js`), incluindo reprodução exata do bug
  reportado (cutoffAt manual no passado → 8 confrontos travados) e confirmação de que o botão de
  reset destrava.
- Suíte de regressão completa sem regressões; `node --check`; `python3
  bolao/scripts/audit_scoring.py` passou (scoring não foi tocado).

### Não implementado nesta versão

- Pergunta do Eduardo sobre remover a atualização manual de resultado do admin: a sincronização
  de confrontos já é automática (v3.3+), mas travar um RESULTADO (decide pagamento) é uma decisão
  de design deliberada e documentada em `docs/bolao/CDB2026_RULES_AND_MODEL.md` (seção 7) — nunca
  foi automatizada de propósito. Aguardando confirmação explícita do Eduardo antes de alterar,
  por ser regra de negócio que decide pagamento real.

## v3.14 — 2026-07-14

### Fixed — auditoria estilo Big Tech, rodada 2: itens que Eduardo autorizou explicitamente após ver o relatório

Depois do relatório completo da v3.13, Eduardo pediu explicitamente "corrija tudo e implemente".
Este app tinha a maior concentração de achados por ter o painel de admin mais complexo (fases
cadastradas incrementalmente) — implementado o que não mexe em scoring/regra de negócio:

- **🔴 Painel do admin ("Fases e confrontos" e "Resultados") sem proteção contra sync em segundo
  plano**: era o gap de maior severidade do relatório. `adminPhasesFormIsDirty()`/
  `adminResultsFormIsDirty()` novos, mesmo princípio do `pickFormIsDirty()` já usado no formulário
  de palpite. **Bug pego pelo próprio teste automatizado antes de chegar em produção**: a primeira
  versão da correção bloqueava a própria atualização depois de um SALVAMENTO bem-sucedido (o DOM
  antigo ainda mostrava o campo preenchido no instante em que a checagem de "sujo" rodava) —
  corrigido limpando os campos antes de `saveState()` nos handlers de `data-save-leg` e
  `data-add-tie`.
- **"Adicionar confronto" manual sem checagem de par duplicado**: só a sincronização automática
  com a ESPN usava `existingPairsAcrossPhases()`. Reaproveitada no cadastro manual.
- **Nome de time sem normalização**: "corinthians" e "Corinthians" eram tratados como times
  diferentes em tudo (escudo, força, checagem de duplicata). Normalizado contra a lista conhecida
  (`DATA.teamLogos`) antes de salvar.
- **Lançamento de placar real sem limite máximo nem confirmação**: `max="20"` do HTML não bloqueava
  envio via JS. Adicionado limite real (>20 rejeitado) e confirmação para placares fora do normal
  (>10 gols).
- **"Editar" (limpar placar já lançado) sem confirmação**: agora pede confirmação, igual a
  excluir/travar/destravar confronto.
- **Excluir confronto não resolvido deixava palpite órfão sem aviso**: o `confirm()` agora conta
  quantas entradas já têm palpite salvo pro confronto e avisa o admin.
- **Painel do admin não tratava fases sem confronto por design** (`DATA.phasesConcludedNoData`):
  mostrava o formulário completo de "Adicionar confronto" mesmo pra fase-1..4, que nunca deveriam
  ter confronto cadastrado. Agora mostra a mesma nota "já concluída" usada no formulário de
  palpite/aba Jogos.
- **Grade de probabilidade recalculada a cada resync mesmo fora de tela**: agora só roda quando a
  aba Probabilidades está ativa.
- **`aria-label` ausente nos campos de time/prazo do admin**: já corrigido na rodada 1 (v3.13).
- **Alvo de toque mínimo (WCAG) no nav mobile**: `min-height: 44px` — propagado dos 3 apps.

Não implementado nesta rodada (feature-sized, fora do escopo de "corrigir um achado"): colapsar
fases já resolvidas no painel do admin (produto, não correção).

15 testes automatizados novos cobrindo especificamente esta rodada (parte de `test_round2_fixes.js`,
compartilhado com os outros 2 apps), incluindo o bug do self-blocking pego e corrigido durante o
próprio desenvolvimento. `node --check`: OK. `audit_scoring.py`: 5/5 — nenhum valor de pontuação
tocado.

## v3.13 — 2026-07-14

### Fixed — auditoria estilo Big Tech: cutoff automático não travava palpite, ranking mostrava rank errado em empate

Eduardo pediu uma auditoria completa nível Big Tech nos 3 apps (arquitetura, bugs, UX, QA,
segurança, mobile, performance, acessibilidade, consistência, produto), com instrução explícita
de reportar achados primeiro e não alterar scoring/regra de negócio sem autorização. Relatório
completo entregue a Eduardo fora deste changelog; aqui só o que foi corrigido nesta rodada
(verificado lendo o código real antes de cada correção, não só confiando no relatório do agente):

- **🔴 `isPhaseLocked()` ignorava o cutoff automático da v3.12** (código desta mesma manhã): a
  função só olhava `phaseState.cutoffAt` MANUAL diretamente — como esse campo é opcional e o
  auto-cálculo (`entryCutoffMs()`/`firstKnownKickoffMs()`) existe justamente para não depender
  dele, um confronto continuava aparecendo como editável no formulário de palpites mesmo depois
  do cutoff automático (1h antes do kickoff real) já ter passado, até o admin clicar "salvar e
  travar resultado" naquele confronto específico. Corrigido: extraída `effectivePhaseCutoffMs(s,
  phaseId)` (mesmo cálculo manual-ou-automático, reaproveitado tanto por `entryCutoffMs()` quanto
  por `isPhaseLocked(s, phaseId)` agora) — os dois usos do cutoff nunca mais podem discordar sobre
  se uma fase específica já travou. Testado via Playwright: confronto com kickoff 2h no passado e
  nenhum `cutoffAt` manual definido agora aparece travado (sem inputs de placar) no formulário.
- **🔴 Rank/medalha exibidos errados em empate de pontos** (`renderRanking()`): mesmo bug e mesma
  correção do BR2026 (ver changelog daquele app) — o array já era ordenado corretamente pela
  cascata completa de desempate (total → campeão exato → vice exato → nº de placares exatos →
  nome), mas o rank exibido só avançava por `item.total`. Corrigido usando chave composta
  `${total}:${hitChampion}:${hitRunnerUp}:${countExactMatches}`, mesmo padrão já comprovado na
  Copa.
- **`checkVersion()` podia apagar um palpite não salvo:** mesmo bug e mesma correção do BR2026 —
  o poller de deploy não checava se o formulário tinha dado não salvo antes de forçar
  `location.reload()`. Adicionada a mesma checagem de `pickFormIsDirty()` (duplicada localmente,
  IIFE fora do escopo do módulo principal).
- **`aria-label` ausente nos campos de time/prazo do admin** ("Fases e confrontos"): os inputs de
  nome de time e o campo de prazo manual não tinham nome acessível (só `placeholder`, que leitor
  de tela não trata como label) — inconsistente com os campos de placar da linha logo abaixo, que
  já tinham. Adicionado, reaproveitando as mesmas chaves i18n já usadas no `placeholder`.

Achados de maior risco reportados a Eduardo mas não corrigidos automaticamente (fora do escopo de
"patch pequeno e reversível" desta rodada, ou dependem de decisão de produto): painel do admin
("Fases e confrontos"/"Resultados") sem a mesma proteção `pickFormIsDirty()` contra sync em
segundo plano durante digitação, "Adicionar confronto" manual sem checagem de par duplicado
(existe só para sincronização automática via ESPN), entrada de placar do admin sem limite máximo
nem confirmação (ao contrário de excluir/travar/destravar confronto, que já pedem confirmação).

`node --check`: OK. `audit_scoring.py`: 5/5 — scoring (valores de pontos) não tocado, só a
exibição do rank/medalha em caso de empate no total e o enforcement do cutoff já definido em
v3.12.

## v3.12 — 2026-07-14

### Fixed — cutoff automático (1h antes do primeiro jogo) + dados reais da Oitavas em produção

Eduardo, em produção: "ainda esta incorreto... the cutoff should be until 1 hour before the
first game". A v3.11 corrigiu o MECANISMO de leitura do cutoff mas ainda dependia do admin
calcular e digitar manualmente o horário em "Fases e confrontos" — passo que nunca tinha sido
feito, então o contador continuava preso em "aguardando sorteio" mesmo com o mecanismo certo.

Duas mudanças:

1. **`entryCutoffMs()` agora calcula automaticamente**: 1h antes do kickoff mais cedo já
   conhecido entre os confrontos da fase ativa (mesma regra da Copa/BR2026 — ver
   `rulesCutoffText`), sem precisar de nenhum cadastro manual. Um `cutoffAt` definido pelo admin
   continua tendo prioridade quando existir (ex.: se ele quiser fechar mais cedo por algum
   motivo) — nunca sobrescrito automaticamente.

2. **Dados reais da CBF para a Oitavas**: a CBF divulgou a tabela detalhada da Oitavas (ida
   1–3/ago, volta 4–6/ago) depois da Oitavas já ter sido semeada (v3.6) — como
   `seedKnownConfrontos()` só roda uma vez (já rodou em produção) e nunca cria/atualiza confronto
   que já existe, só atualizar `data.js` não bastava: nunca chegaria a quem já tem o app
   rodando. Nova função `backfillOitavasKickoffs()` (flag própria, roda uma única vez, nunca
   sobrescreve `kickoff` que já esteja preenchido — seja por sincronização com a ESPN ou por
   correção futura do admin) preenche `kickoff`/`venue`/`city` da ida em cada um dos 8 confrontos
   já semeados. Confiança por jogo documentada em `data.js` (3 confrontos cruzados em 2+ fontes,
   5 em 1 fonte — Lance!, "CBF divulga datas e horários das oitavas"). Só a ida foi preenchida —
   a volta ainda não tem horário por partida confirmado nas fontes, fica em aberto.

Com isso, tanto o contador do topo quanto o card "Próxima partida" mostram dado real em produção
sem nenhuma ação manual do admin — mesmo comportamento "só funciona" da Copa/BR2026.

19 testes automatizados novos, incluindo o cenário exato de produção (confronto já semeado antes
da tabela existir, sem `cutoffAt` manual, sem kickoff) e confirmando que uma correção manual
futura do admin nunca é sobrescrita pelo backfill. `node --check`: OK. `audit_scoring.py`: 5/5,
sem impacto.

## v3.11 — 2026-07-14

### Fixed — "Próxima partida" não tinha contador nenhum (mesmo achado no BR2026)

Eduardo reportou: "nem próximo jogo br nao mostra countdown do proximo jogo igual copa que
funciona bem. Isso tem que ser 100% consistente". Investigação mais funda desta vez: o card
"Próxima partida" (v3.9) tinha um texto de contador só para jogos em menos de 1h, e mesmo esse
texto não atualizava ao vivo — `renderNextTieCard()` só era chamada de dentro de `renderAll()`
(salvar entrada, resync a cada 30s), sem nenhum `setInterval` próprio, diferente do contador do
topo (`renderCountdown()`, que já tinha um tick de 1s). Corrigido: nova função
`countdownTimerHtml()`, mesmo algoritmo e mesma marcação (`.count-grid` + dias/horas/min/seg em
caixas, variante de 4 colunas quando há dias) do contador da Copa (`renderNextMatch()` em
`bolao/js/app.js`) — substituindo o texto inline. `renderNextTieCard()` entrou no mesmo
`setInterval` de 1s do `renderCountdown()`, então agora atualiza ao vivo.

### Verificado (não era bug) — contador do topo "não aparece"

Eduardo também reportou que o contador do topo (`#cutoffCountdown`) "não aparece ainda". Testado
de ponta a ponta com Playwright simulando o fluxo real do admin (abrir "Fases e confrontos",
digitar uma data, clicar "Salvar prazo"): o mecanismo corrigido na v3.10 (`entryCutoffMs()` lendo
o cutoff da fase ativa) funciona corretamente — assim que um prazo é salvo em Oitavas pelo admin,
o contador passa a mostrar dígitos reais. A causa mais provável do "não aparece" é que esse prazo
ainda não foi cadastrado em produção (Admin → Fases e confrontos → Oitavas de Final → Prazo).
Diferente da Copa/BR2026, que têm um `cutoffIso` único fixo em `config.js` desde o deploy, o
CDB2026 usa um prazo por fase, definido pelo admin (arquitetura deliberada — ver
`CDB2026_RULES_AND_MODEL.md` seção 3.4, cada fase abre/fecha em momentos diferentes conforme o
torneio avança). Isso significa que o contador só aparece depois desse cadastro manual — não é
automático como nos outros dois apps, e essa diferença de comportamento (não de código) segue sem
resolver nesta rodada.

14 testes automatizados novos, incluindo o fluxo completo via UI do admin (não só manipulação
direta de estado). `node --check`: OK. `audit_scoring.py`: 5/5, sem impacto.

## v3.10 — 2026-07-14

### Fixed — esquema de cor dourado (não verde) usado neste app inteiro (achado por Eduardo)

A auditoria "estilo big 4" da v3.9 comparou os TOKENS de cor entre os 3 apps (mesmos valores hex
nos três) mas não verificou se o MESMO token era usado no MESMO elemento — esse foi o buraco real
na auditoria. CDB2026 usava `var(--gold)` como cor primária (título/eyebrow do hero, cabeçalho de
cada fase no formulário de palpites, cabeçalhos de confronto em Jogos/Admin, gradiente de fundo do
hero) onde a Copa e o BR2026 usam `var(--green)` para os mesmos elementos — sem nenhum registro em
`DESIGN_SYSTEM.md` justificando isso como `TOURNAMENT_SPECIFIC`. Alinhado ao verde dos outros dois
apps: `.hero-eyebrow`, `.pick-group-header.champion-header`, `.games-round-header`/
`.admin-round-header`, `.confronto-header`, gradiente do `.hero`. Mantido dourado só em
`.pick-partial` (estado semântico de "parcial", equivalente ao amarelo usado pelo BR2026 para a
mesma ideia — não é cor de marca).

### Fixed — contador regressivo sumiu, virou "aguardando sorteio" para sempre (bug crítico)

Eduardo reportou: "Cdb nao tem contador regressivo antes tinha, sumiu, agora fala aguardando
sorteio". Causa raiz: `fase1CutoffMs()` (usada pelo contador do topo, pelo bloqueio de criação de
entrada nova e pela escolha de aba padrão) sempre lia `phases["fase-1"].cutoffAt` — e fase-1
NUNCA vai ter esse campo preenchido, porque desde a v3.6/v3.8 ela é histórica, sem confronto
cadastrado nenhum (`DATA.phasesConcludedNoData`). Mesmo o admin definindo um cutoff real na fase
que está de fato aberta para palpite (Oitavas), o contador continuava preso em "aguardando
sorteio" para sempre, porque olhava o campo errado.

Renomeada para `entryCutoffMs()`/`isPastEntryCutoff()`, agora lendo o cutoff da fase que está
`espnSync.activePhaseId` (hoje "oitavas") em vez de literalmente "fase-1" — acompanha
automaticamente qual fase está aberta para palpite conforme o torneio avança, sem precisar trocar
um nome de fase hardcoded pelo outro a cada rodada.

11 testes automatizados novos (troca de cor confirmada visualmente + Playwright, contador
funcionando com cutoff real definido em Oitavas, bloqueio de entrada nova respeitando o cutoff
certo). `node --check`: OK. `audit_scoring.py`: 5/5, sem impacto.

## v3.9 — 2026-07-14

### Fixed — palpites apagados ao interagir com o formulário (bug crítico)

Eduardo reportou: "quando estou entrando os palpites e clico no time que passa ele apaga tudo
que entrei". Reproduzido com Playwright: `renderAll()` reconstrói `#pickForm` inteiro toda vez
que roda — inclusive quando dispara sozinho de um resync em segundo plano (Supabase, a cada 30s
ou em todo `focus`/`visibilitychange`). Abrir o `<select>` "quem se classifica" causa um ciclo de
blur/focus da janela em vários navegadores/mobile (o seletor nativo tira e devolve o foco), o que
dispara esse resync no meio da digitação. A proteção existente (`_editingEntry`) só cobre quando
o participante carregou uma entrada JÁ salva para editar — uma entrada nova, nunca salva, fica
sem proteção nenhuma o tempo todo em que está sendo preenchida.

Corrigido: `renderAll()` não reconstrói mais o formulário de palpites enquanto ele tiver algo
digitado e ainda não salvo (`pickFormIsDirty()`), não importa o motivo do `renderAll()` ter
rodado. **Mesmo bug e mesma correção aplicados ao BR2026** (mesmo padrão de código) — ver
changelog do BR2026 v1.29. A Copa não tem esse bug: lá, construir o formulário
(`renderBracket()`) e atualizar o estado visual a partir dos valores já digitados
(`updateDynamic()`, chamada em todo `renderAll()`) já são funções separadas desde o início —
um resync nunca reconstrói os `<input>` que já existem na tela.

Confirmado com Playwright: disparar um evento de `focus` no meio do preenchimento apagava o
placar digitado ~1s depois (quando o fetch em segundo plano terminava); com a correção, o valor
sobrevive indefinidamente até o participante salvar.

### Fixed — "Buscar minha entrada" travado para sempre (regressão da v3.8)

A v3.8 (fase-1 sem confronto nenhum, de propósito) quebrou `fase1Complete()`: a função só
retornava `true` se a fase tivesse confronto cadastrado E todos resolvidos — como fase-1 nunca
tem confronto nenhum, isso nunca seria `true`, e o card "Buscar minha entrada" (usado para editar
uma entrada já salva) ficava escondido/travado permanentemente, mesmo a fase já tendo acabado de
verdade. Corrigido: `fase1Complete()` também retorna `true` quando a fase está em
`DATA.phasesConcludedNoData` (que é exatamente o caso da fase-1 desde a v3.8).

### Added — card "Próxima partida"

Achado durante a auditoria visual pedida por Eduardo ("próximo jogo mostra dia hora estádio mas
não está consistente nos 3"): CDB2026 era o único dos três apps sem nenhum card de "próximo
jogo" — não existia CSS, HTML nem função de render para isso. Adicionado `#nextTieCard`, mesmas
classes CSS do BR2026 (`.next-game-*`) e mesmo formato de data (`fmtDate()`, idêntico ao
`brtLongDate()` do BR2026) — mesma aparência exata nos dois apps. Também corrigido em conjunto:
a Copa não mostrava a data (só hora) no card "Próximo jogo" — agora mostra data + hora nos três
apps.

Depende de `matches[leg].kickoff` estar preenchido — hoje isso só acontece via sincronização com
a ESPN, que foi estendida para gravar `kickoff`/`venue`/`city` na primeira perna de um confronto
novo (antes só gravava placar de partida já finalizada). Ainda não existe um jeito do admin
cadastrar `kickoff` manualmente para um confronto — o card fica escondido normalmente até isso
acontecer, mesmo comportamento de "sem próximo jogo" que a Copa/BR2026 já têm quando não há dado.
Registrado como lacuna conhecida, não corrigida nesta rodada (ver PROJECT_MEMORY.md).

### Fixed — inconsistências visuais entre os três apps

Auditoria "estilo big 4" pedida por Eduardo, token a token nos 3 arquivos CSS:
- `--red`: CDB2026/BR2026 usavam `#f87171`, a Copa usa `#ff6b6b` para o mesmo tom semântico
  (badge "ao vivo", não pago, etc.) — alinhado à Copa (referência canônica).
- `.section-head`: CDB2026/BR2026 tinham `margin-bottom: 16px` + um `h2 { font-size: 22px }`
  que a Copa não tem (usa o `h2` genérico, 20px/1.25rem) — títulos de seção renderizavam
  visivelmente maiores nos dois apps. Removida a divergência.
- `input, select`: faltava `appearance: none` no seletor genérico (a Copa já tinha) — todo
  `<select>` sem essa regra própria (ex.: método de pagamento, palpite de time) mostrava a seta
  nativa do navegador em vez do visual limpo já usado em `.bolao-switcher select`/`.lang-links`.

Ver `docs/bolao/DESIGN_SYSTEM.md` para a auditoria completa (o que foi corrigido e o que ficou
documentado como `TOURNAMENT_SPECIFIC`/`INTENTIONALLY_DIFFERENT`).

19 testes automatizados novos cobrindo os itens acima, todos passando. `node --check`: OK.
`audit_scoring.py`: 5/5, sem impacto em pontuação.

## v3.8 — 2026-07-14

### Added — população da 5ª Fase (histórico, referência) + fases passadas fora dos palpites

Eduardo pediu para popular "os jogos anteriores" (só para referência) e tirar do formulário de
palpites as fases já decididas. O torneio tem 5 fases antes das Oitavas (126 times, 90+ partidas
nas 4 primeiras) — todas já concluídas antes deste bolão existir.

Escopo decidido por Eduardo depois de eu apresentar o trade-off risco/esforço: só a 5ª Fase (32
times, 16 confrontos, fontes de imprensa boas) foi populada em detalhe — `DATA.knownConfrontos["fase-5"]`
em `data.js`, com o placar real de ida e volta dos 16 confrontos. 1ª a 4ª fase (90+ partidas de
times estaduais/regionais menores, fontes bem mais esparsas) ficam marcadas como já concluídas
sem placar partida a partida (`DATA.phasesConcludedNoData`).

`seedKnownConfrontos()` generalizada para aceitar confronto já decidido (`winner` + `legs`), não
só confronto futuro (só `teamA`/`teamB`, como a Oitavas). Validação cruzada forte: os 16
vencedores da 5ª fase batem exatamente com os 16 times já cadastrados na Oitavas (v3.6) — nenhum
de menos, nenhum a mais, nenhum duplicado.

`renderPickForm()` agora pula qualquer fase 100% decidida ou sem dado — cobre 5ª fase e 1ª–4ª. A
aba "Jogos" mostra os cards reais da 5ª fase e uma nota de "já concluída" (em vez de "aguardando
sorteio", que seria enganoso) nas fases sem dado.

Sourcing e limitações documentados em `docs/bolao/CDB2026_RULES_AND_MODEL.md` seção 7.2 — mesmo
padrão de transparência da v3.6 (2+ fontes por confronto, dois erros de busca pegos e corrigidos
antes de entrar no código, sem verificação contra API oficial da CBF/ESPN neste ambiente).

19 testes novos (`test_fase5_seed.js`), todos passando. Sem mudança de scoring — fase nunca
esteve aberta a palpite. `audit_scoring.py` (Copa): 5/5.

## v3.7 — 2026-07-14

### Fixed — CSV/formula injection no export (segurança)

Mesma varredura/mesmo bug da Copa e do Brasileirão (ver changelogs respectivos). `exportCsv()`
só escapava aspas duplas, não os caracteres que disparam interpretação como fórmula no
Excel/Sheets (`=+-@`/tab/CR) em campos de texto livre (`entryName`, `payerName`). Adicionado
`csvEscape` (novo const, mesmo padrão dos outros dois apps) e trocado no `.map()` de
`exportCsv()`.

### Fixed — bloco `catch` vazio sem comentário

Um `catch (e) {}` (polling de versão) sem o comentário exigido pelo `CLAUDE.md`. Adicionado —
sem mudança de comportamento.

Sem mudança de scoring/regras. `audit_scoring.py` (Copa): 5/5.

## v3.6 — 2026-07-14

### Added — população inicial das Oitavas de Final já sorteadas

Eduardo pediu, pela terceira vez, para popular os confrontos já conhecidos — a ferramenta de
sincronização com a ESPN (v3.1/v3.3) por si só não resolvia porque depende do admin acessar o
painel e escolher a fase, e o ambiente de desenvolvimento não tem acesso de rede a
`site.api.espn.com`/`supabase.co` para verificar ou popular remotamente. Mudança de curso:
semear os 8 confrontos das Oitavas de Final diretamente, já que são fato conhecido (sorteio da
CBF em 26/05/2026), não invenção de chaveamento futuro.

- `DATA.knownConfrontos.oitavas` (novo, `js/data.js`): os 8 confrontos com mando de campo por
  perna (`teamA` manda a ida, `teamB` manda a volta/decisiva) — Vasco×Fluminense,
  Internacional×Corinthians, Mirassol×Grêmio, Athletico-PR×Vitória, Atlético-MG×Juventude,
  Santos×Remo, Chapecoense×Cruzeiro, Palmeiras×Fortaleza.
- `seedKnownConfrontos()` (novo, `js/app.js`): roda uma única vez por estado
  (`s.espnSync.seededKnownConfrontos`), depois do merge com o Supabase (nunca antes — não
  semeia por cima do que outro dispositivo já salvou). Depois da primeira vez, nunca reaplica —
  se o admin remover um confronto errado pela UI existente, ele não volta sozinho. Nenhum
  placar ou classificado é fabricado — só o par de times; datas de kickoff ficam em aberto
  ("Data a definir") até a CBF publicar a tabela detalhada e o admin preencher.
- `espnSync.activePhaseId` também é definido para `"oitavas"` como padrão, então a sincronização
  automática com a ESPN (v3.3) já fica ativa para pegar resultados/atualizações a partir de
  agora, sem passo manual adicional.

**Fonte e limitação de confiança, registradas com transparência**: dados de busca pública
(múltiplas matérias jornalísticas, incluindo o site oficial do Corinthians), cruzados entre 3+
fontes independentes para cada par — mas **não verificados contra uma chamada direta à API da
CBF/ESPN** (sem acesso de rede externo neste ambiente). Uma busca inicial trouxe um resultado
contraditório (Corinthians×Palmeiras, de uma notícia de outro ano misturada no resultado) —
descartado depois de uma busca mais específica confirmar Corinthians×Internacional em 5+ fontes,
incluindo `corinthians.com.br`. **Confira contra a tabela oficial da CBF antes do prazo de
palpites** — qualquer confronto errado pode ser removido e recriado corretamente pela tela
"Fases e confrontos" do admin, sem risco a resultados já lançados (nenhum existe ainda).

18 testes automatizados (Playwright): semeia exatamente 8 confrontos na primeira carga; todos os
8 pares corretos com mando de campo correto; nenhum placar/classificado fabricado; ids
determinísticos; reload não duplica; admin consegue remover um confronto semeado e ele não volta.

`node --check`: OK. `audit_scoring.py`: 5/5, sem impacto — nenhuma fórmula de pontuação alterada,
só a origem dos dados de confronto (população inicial em vez de cadastro manual).

## v3.5 — 2026-07-14

### Fixed — ordem dos botões do header/nav divergindo da Copa

Mesma correção aplicada ao BR2026 nesta versão — ver o CHANGELOG do BR2026 v1.27 para a
explicação completa. Resumo: header reordenado para WhatsApp → idioma → seletor de bolão (batia
com a Copa antes trocado); nav reordenado para Palpites → Ranking → Participantes → Pagamento →
Jogos → Probabilidades → Regras → Admin, igual à posição no DOM da Copa (Participantes/Pagamento
estavam depois de Probabilidades). Apenas `index.html`, sem mudança de `app.js`/CSS.

### Fixed — ícone do Zelle quebrado (asset ausente)

Mesmo bug do BR2026 nesta versão — ver o CHANGELOG do BR2026 v1.27. `assets/zelle.svg` nunca
existiu neste app; `PAY_ICON_SVG` em `js/app.js` já referenciava esse caminho, resultando em
ícone quebrado no card de pagamento Zelle. Corrigido copiando o SVG da Copa. Encontrado durante
auditoria cosmética completa (44 screenshots via Playwright) pedida por Eduardo — ver
`docs/bolao/DESIGN_SYSTEM.md` "Auditoria cosmética completa" para os demais achados (dois itens
de layout aguardando decisão, não implementados nesta rodada).

## v3.4 — 2026-07-13

### Fixed — resync forçado ao voltar de uma aba em segundo plano (bfcache)

Mesma correção aplicada ao BR2026 nesta versão — ver o CHANGELOG do BR2026 v1.26 para a
explicação completa (bug histórico, por que remover `localStorage` não seria a correção certa,
o que realmente faltava). Resumo: adicionado `debouncedReload()` cobrindo
visibilitychange + focus + `pageshow`/`event.persisted` (gap catalogado em
`CONSISTENCY_MATRIX.md` item 23), mesmo padrão que a Copa já tem desde a v4.111. A regra de
merge (`preferRemoteResults: true`) já estava correta neste app — o gap era só a confiabilidade
do gatilho de resync, não a lógica de merge.

Testado (Playwright): mesmos 4 casos do BR2026, todos passando.

`node --check`: OK. `audit_scoring.py`: 5/5, sem impacto.

## v3.3 — 2026-07-13

### Changed — sincronização com ESPN totalmente automática

Eduardo testou a v3.1 (clicar "Buscar", escolher fase, clicar "Adicionar" por confronto) e achou
o fluxo ruim. Removido o clique por confronto:

- Novo campo de estado `s.espnSync.activePhaseId` — a única decisão que continua manual: qual
  fase é "a atual" agora. Não dá para inferir isso com segurança a partir dos dados da ESPN sem
  verificação ao vivo (ver `docs/bolao/CDB2026_RULES_AND_MODEL.md`).
- Com a fase ativa escolhida, a sincronização roda sozinha: ao abrir o painel admin, a cada 5
  minutos se ele continuar aberto, e via um botão "🔄 Sincronizar agora" para forçar na hora.
  Confrontos novos (par de times ainda não cadastrado em nenhuma fase) são criados
  automaticamente — sem clique.
- **O que continua manual, de propósito:** travar um resultado. Isso decide o pagamento — a
  sincronização só preenche o placar de uma partida única já finalizada na ESPN (mesmo dado,
  sem precisar redigitar), mas quem confirma e trava o resultado continua sendo o fluxo já
  existente em "Resultados".
- IDs de confronto adicionados pela sincronização passaram a ser determinísticos
  (`espn-<time-a>_<time-b>`, normalizado e ordenado) em vez de aleatórios — se dois dispositivos
  rodarem a sincronização automática de forma independente antes de se encontrarem no Supabase,
  os dois geram o mesmo id para o mesmo confronto real, e o merge (por chave) colapsa em uma
  única entrada em vez de duplicar. Confrontos adicionados manualmente continuam com id
  aleatório (sem esse risco de corrida).

**Bug de ordenação encontrado e corrigido durante os testes**: o handler de troca de fase ativa
zerava o "guard" de intervalo *depois* de `saveState()`, mas `saveState()` já dispara uma
re-renderização síncrona — a re-renderização em cascata lia o valor antigo do guard e podia
pular a sincronização da fase recém-selecionada. Corrigido invertendo a ordem.

11 testes automatizados (Playwright, ESPN mockada): sem fase ativa não sincroniza; selecionar
fase dispara sincronização sem clique adicional; dois confrontos adicionados automaticamente;
TWO_LEG não fabrica placar; ids determinísticos; sincronização repetida não duplica; confronto
novo aparece automaticamente numa checagem seguinte; SINGLE_MATCH com resultado final da ESPN
preenche o placar mas nunca trava o confronto sozinho; Jogos reflete os confrontos automáticos.

`node --check`: OK (12 arquivos, 3 apps). `audit_scoring.py`: 5/5, sem impacto — nenhuma fórmula
de pontuação alterada, só a origem/automação do cadastro de confrontos.

## v3.2 — 2026-07-13

### Changed — Supabase habilitado (`database.enabled: true`)

Eduardo pediu para não deixar dados só em `localStorage` — especialmente relevante agora que este
app tem confrontos e picks reais em jogo (ESPN sync, v3.1). `database.enabled` ligado
(`js/config.js`), mesmo projeto/tabela Supabase que a Copa já usa (`bolao_state`, linha própria
via `stateId: "cdb2026"`). `localFallback: true` mantido — local-first com espelho remoto, não
substituído por dependência exclusiva do Supabase.

**Ação pendente do lado do Supabase (fora do alcance desta sessão):** as policies de RLS só
liberavam `id='main'` — SQL para estender aos três apps em
`docs/bolao/DATABASE_SETUP_SUPABASE.md` "Múltiplos apps na mesma tabela", precisa ser rodado uma
vez no painel do Supabase por Eduardo. Até lá, o app continua funcionando normalmente em modo
local (testado com a resposta do Supabase mockada como 403 — nenhum erro não tratado, nenhuma
perda de dado local).

`node --check`: OK. `audit_scoring.py`: 5/5, sem impacto (mudança de infraestrutura, não de
scoring).

## v3.1 — 2026-07-13

### Added — sincronização com a ESPN no admin ("Buscar da ESPN")

Eduardo reportou que os confrontos "desapareceram" depois da reformulação v3.0 — comportamento
esperado do novo modelo (fases começam vazias, `data.js` não tem mais bracket fixo, ver v3.0
abaixo), mas frustrante de popular manualmente jogo a jogo. Pediu para buscar os dados reais e
também automatizar a atualização após cada sorteio.

**Nova ferramenta no admin** ("Fases e confrontos" → "Sincronizar com a ESPN"): busca sob
demanda no scoreboard da ESPN (`site.api.espn.com`, liga `bra.copa_do_brazil`), lista os jogos
encontrados (times, data, placar se já finalizado) e deixa o admin escolher a fase e confirmar
cada confronto individualmente antes de qualquer gravação — **nada é salvo automaticamente**.
Jogos cujo par de times já existe em alguma fase aparecem marcados "já cadastrado" e não são
oferecidos de novo. Partida única já finalizada na ESPN tem o placar pré-preenchido no mesmo
formato usado pelo lançamento manual de resultado (evita redigitar).

Desenho deliberadamente diferente do polling automático em segundo plano do BR2026: a Copa do
Brasil é mata-mata sem "ao vivo" contínuo a manter sincronizado, e cada confronto aqui decide
dinheiro real — um clique explícito do admin por confronto é mais seguro que qualquer gravação
silenciosa. Ver `docs/bolao/CDB2026_RULES_AND_MODEL.md` "Sincronização com ESPN".

**Limitação registrada:** o ambiente onde este recurso foi desenvolvido não tem acesso de rede a
hosts externos (`site.api.espn.com` bloqueado pela política de proxy do sandbox), então o slug
`bra.copa_do_brazil` foi confirmado apenas via busca pública (não testado com uma chamada real) —
**testar no primeiro uso real, no navegador do Eduardo.** Também corrigido, no mesmo commit, um
bug real e independente: a CSP do `index.html` do CDB2026 não incluía `site.api.espn.com` em
`connect-src` — sem essa correção, o fetch teria sido bloqueado pelo próprio navegador mesmo em
produção, com ou sem sandbox.

Testado via mock do endpoint da ESPN (Playwright): busca lista candidatos corretamente, ordena
por data, times já cadastrados não se repetem, criação de confronto TWO_LEG não inventa placar
para jogo ainda não realizado, confronto SINGLE_MATCH com placar final da ESPN pré-preenche o
resultado, e o confronto aparece na aba Jogos assim que adicionado — 8/8 testes passando.

`node --check`: OK (12 arquivos, 3 apps). `audit_scoring.py`: 5/5, sem impacto — nenhuma fórmula
de pontuação ou critério oficial foi alterado, só a origem dos dados de confronto (ESPN em vez de
digitação manual, sempre confirmada pelo admin).

## v3.0 — 2026-07-13

### Reformulação completa do modelo — bracket fixo estava errado para a Copa do Brasil real

Eduardo apontou (com o regulamento oficial da Copa do Brasil 2026 em mãos) que o modelo usado
desde a v2.0 estava incorreto: copiava a estrutura de mata-mata fixo da Copa do Mundo (16
times, 15 confrontos definidos no código desde o início, ida+volta em tudo exceto a final) em
vez de modelar a competição real — **126 clubes, 9 fases, 1ª–4ª e a Final em partida única, só
5ª–8ª (incluindo a Semifinal) em ida e volta, com sorteios progressivos a cada fase**, não um
chaveamento pré-conhecido. Auditoria completa, relatório e proposta de modelo em
`docs/bolao/CDB2026_RULES_AND_MODEL.md` (fonte oficial do modelo a partir de agora) — 4
perguntas de confirmação respondidas por Eduardo antes de qualquer código ser escrito.

**Reescrita completa do app** (`js/data.js`, `js/app.js`, `js/i18n.js`, `js/config.js`,
`css/styles.css`, `index.html`):

- **Fases dinâmicas, não bracket fixo.** `data.js` agora só declara as 9 fases (nome, formato,
  ordem) — isso é regulamento, não muda durante o torneio. Confrontos e partidas **não** ficam
  mais em `data.js`: vivem no estado (`s.phases[faseId].ties`), cadastrados pelo admin conforme
  cada sorteio real acontece. Nenhuma fase vem pré-populada — todas nascem "Aguardando sorteio
  oficial", inclusive a 1ª Fase.
- **Palpite por partida, nunca agregado digitado direto.** Antes, o participante digitava um
  "placar agregado" como se fosse uma partida só, mesmo em confrontos de ida+volta. Agora cada
  jogo (ida, volta, ou partida única) tem seu próprio placar palpitado, e o agregado é sempre
  **calculado ao vivo** conforme os dois campos são preenchidos — nunca digitado.
- **Pontuação por partida** (mutuamente exclusiva: placar exato **10** substitui resultado certo
  **5**, que substitui gols de um time certos **1** por lado — nunca soma) **+ bônus de 5 pts
  por confronto** por acertar quem se classifica (separado do placar) **+ campeão 30 / vice 20**
  (mantidos no valor atual, Eduardo optou por não mudar para 25/15 como o regulamento sugeria
  inicialmente). Sem bônus de 3º/4º lugar — nunca existiu na Copa do Brasil.
- **Cutoff por fase**, não mais um valor único global — cada fase tem seu próprio prazo,
  definido pelo admin ao cadastrar os confrontos daquela fase.
- **Admin ganhou uma tela nova** ("Fases e confrontos"): cadastrar confronto (2 times, formato
  herdado da fase), definir prazo por fase, remover confronto antes de ter resultado. Entrada de
  resultado (Jogo 1/Jogo 2 ou partida única) generalizada para funcionar com confrontos
  dinâmicos — mesmo padrão de UI da v2.9, só que os confrontos agora nascem do cadastro do
  admin, não de `data.js`.
- **Regras reescrita** com os dois exemplos concretos do pedido original (ida+volta decidida nos
  pênaltis mantendo o agregado 2×2; partida única decidida nos pênaltis mantendo 1×1),
  explicando partida vs. confronto, ausência de gol fora, cutoff por fase.
- **Probabilidades adaptada** para iterar os confrontos dinâmicos já sorteados (em vez de um
  bracket fixo), cobrindo os dois formatos (partida única e ida+volta); time cadastrado pelo
  admin sem rating conhecido usa um valor neutro em vez de quebrar a estimativa.
- **Ranking**: detalhamento por partida (ida/volta separados) + bônus de classificado + campeão/
  vice, cada linha com o placar palpitado e os pontos ganhos.

**Não migrado / reescrito do zero:** confirmado com Eduardo que não existem entradas reais
(`database.enabled` continua `false`, app nunca publicado) — sem necessidade de conversão de
dado antigo ou versionamento de regras retroativo.

**Fora de escopo desta rodada** (registrado como dívida técnica, não esquecido):
jogo adiado/cancelado/remarcado não tem tratamento dedicado (fica como partida sem placar até o
admin decidir manualmente); nenhum log de auditoria de alterações administrativas; nenhuma
integração esportiva externa (a Copa do Brasil não tem uma, dado real diverso de 126 clubes).

**QA:** `node --check` limpo em todos os `.js`. `audit_scoring.py`: 5/5, sem impacto (mudança
isolada ao CDB2026). Testado via Playwright: cadastro de confronto (partida única e ida+volta),
placar salvo por jogo, agregado calculado corretamente ao vivo (formulário de palpite E painel
admin), confronto empatado exige escolha manual de classificado (testado nos dois formatos, com
os valores exatos do exemplo do pedido — Flamengo × Palmeiras 2×2 nos pênaltis, Corinthians ×
Grêmio 1×1 nos pênaltis), confronto não-empatado trava automaticamente, pontuação testada em
todos os níveis (exato/resultado/lado/bônus de classificado/campeão/vice) com total calculado à
mão batendo exatamente (86 pontos num cenário misto), fase com cutoff no passado bloqueia
palpite, export CSV/JSON não quebram, nenhum erro de JS em nenhum fluxo, zero overflow
horizontal (320–1440px) na nova tela de admin.

Não altera `bolao/` (Copa do Mundo) nem `bolao/br2026/` (Brasileirão) — confirmado por escopo de
arquivo (só `bolao/cdb2026/*` e `docs/bolao/CDB2026_RULES_AND_MODEL.md` tocados).

## v2.9 — 2026-07-13

### Fixed — admin só deixava lançar o resultado do jogo de ida, não da volta

Reportado por Eduardo. Causa: `renderAdminResults()` tinha só UM par de campos de placar por
confronto, sem noção de "ida"/"volta" — era pensado como entrada direta do AGREGADO. Na
prática isso obriga o admin a esperar os dois jogos acontecerem e somar o placar de cabeça
antes de conseguir digitar qualquer coisa, e o campo único "parece" ser só do jogo de ida
porque não há onde lançar o segundo placar.

Fix: cada confronto agora tem duas linhas de entrada independentes — **Jogo 1 (ida)** e
**Jogo 2 (volta)** — cada uma salva seu placar assim que aquele jogo termina
(`s.results.legs[tieId].leg1`/`.leg2`, campo novo no estado). Assim que as duas pernas têm
placar salvo, o agregado é calculado automaticamente e aparece um resumo com quem avança
(ou, se o agregado empatar, um seletor manual — mesma regra da CBF sem gol fora de casa já
usada no formulário de palpite: agregado empatado = pênaltis, imprevisível, o admin escolhe).
Só o clique explícito em "Salvar e travar resultado" grava o resultado oficial, que continua
sendo escrito em `s.results.ties[tieId]` **no mesmo formato de sempre** (`goalsA`, `goalsB`,
`advance`, `lockedAt`) — nada mudou na leitura desse dado por `resolveOfficial()`, ranking,
CSV ou qualquer outro consumidor. Destravar o resultado oficial não apaga mais o placar de
cada perna (fica salvo para reaproveitar/corrigir), só o agregado travado.

Também corrigido `mergeStates()`/`state()`/`emptyState()`, que descartavam silenciosamente
`results.legs` num sync remoto (só carregavam `results.ties`) — não afetava nada hoje porque
`database.enabled` ainda é `false` neste app, mas teria apagado o placar por perna assim que
o Supabase fosse ativado.

**Não toca em scoring/pontuação/ranking** — só na forma como o admin chega ao mesmo objeto de
resultado que já existia. `node --check`: OK. `audit_scoring.py`: 5/5, sem impacto. Testado
via Playwright: salvar Jogo 1, salvar Jogo 2, agregado calculado corretamente (inclusive caso
empatado, exigindo escolha manual de quem avança), travar, destravar (pernas sobrevivem),
sem erro de JS em nenhum passo; regressão em Ranking/Jogos/Probabilidades/Palpites limpa.

## v2.8 — 2026-07-13

### Fixed — escudo do time "nas pontas" em vez de flanquear o centro

Mesmo achado do Brasileirão (v1.22): o padrão canônico da Copa (`renderNextMatch()`, nome
fora / escudo dentro, `Time A 🏳 × 🏳 Time B`) não estava sendo seguido em `pick-pos-lbl`
(resumo de palpite no ranking), `leg-teams` (linhas Jogo 1/Jogo 2) e `confronto-header`
(título do confronto) — os três tinham escudo fora / nome dentro. Interessante: o formulário
de palpite (`tie-inputs`/`tie-locked-score`) já usava o padrão certo — a inconsistência era
só nas telas de leitura. Invertido nos três lugares para bater com a Copa.

### Added — aba "Probabilidades"

Faltava esta aba em comparação com o Brasileirão. Diferença de formato: aqui o confronto é
mata-mata ida+volta com placar agregado (não partida única/tabela), então a Copa/Brasileirão
não tinham simulador equivalente pronto para reaproveitar — matemática nova, mesma base
(Poisson bivariado + correção Dixon-Coles, igual aos outros dois apps):

- `bolao/cdb2026/js/data.js`: novo campo `strength` (força aproximada 0-100 de cada um dos
  16 clubes) — **valor inicial estimado, não uma fonte oficial; Eduardo deve revisar antes de
  publicar.** Não alimenta scoring/resultado real.
- Cada perna (ida/volta) tem seus gols esperados calculados a partir da força dos dois times
  + vantagem de mandante (+65 pontos numa escala tipo Elo, valor comum em modelos públicos de
  futebol de clubes — a Copa não usa isso, por ser seleção em sede neutra).
- O placar das duas pernas é combinado (convolução da distribuição completa de placar de cada
  uma) para chegar no agregado, aplicando a regra real da CBF já implementada no site (sem
  gol fora de casa — agregado empatado = pênaltis, tratado como 50/50 por não ser previsível
  por modelo de gols).
- Barra de probabilidade de 2 vias (sem empate — o confronto sempre resolve em alguém
  avançando), mesmo componente visual `.prob-bars`/`.prob-bar` dos outros dois apps.
- Nova seção `#probs` + botão de navegação, ordem igual ao Brasileirão (depois de "Jogos").
- Confrontos já decididos (resultado oficial lançado) mostram quem avançou em vez de uma
  probabilidade — não faz sentido estimar o que já é fato.

Não toca scoring/resultado oficial em nenhum momento — é só uma exibição informativa
calculada em cima da mesma força de time estática, sem gravar nada em `localStorage`/Supabase.

`node --check`: OK. `audit_scoring.py`: 5/5, sem impacto de scoring. Testado via Playwright
(mock de dado local, sem rede) — aba renderiza sem erro JS, percentuais somam 100%.

## v2.7 — 2026-07-13

### Fixed — topbar quebrava horizontalmente no mobile

Reportado com screenshots: página cortada/deslocada horizontalmente no celular. Mesma causa raiz e mesmo fix do bolão da Copa e do Brasileirão (`bolao/css/styles.css`, `bolao/br2026/css/styles.css`): o seletor de bolão competia por espaço com marca+WhatsApp numa única linha que não cabe em nenhum celular, e `grid-template-columns` sem `minmax(0, 1fr)` não deixava os itens encolherem de verdade. Seletor agora tem linha própria no mobile; grid do topbar/navegação usa `minmax(0, 1fr)`; subtítulo da marca escondido no mobile; `.pick-pts-hint` (dica de pontuação) não força mais `nowrap`.

Não encontrei escudo de time dentro das barras de probabilidade neste bolão (diferente do Brasileirão) — nada a corrigir nessa frente aqui.

QA: 9 larguras testadas (320-1440px), zero overflow horizontal. `python3 bolao/scripts/audit_scoring.py` (bolão da Copa): sem impacto, mudança isolada à Copa do Brasil.

---

## v2.6 — 2026-07-13

### Fixed — fechamento da tarefa "Copa como referência canônica"

- `.admin-toolbar` gap/margin alinhados com a Copa (`8px`/`14px`, era `6px`/`8px`).
- `.admin-row` **mantido** como lista densa — mesma decisão do BR2026, ver
  `docs/bolao/CONSISTENCY_MATRIX.md` item 78.

Ver `docs/bolao/DESIGN_SYSTEM.md` para a tabela de mapeamento completa e a tabela de
validação (sem captura visual real — sem navegador disponível, tudo verificado por CSS).

`audit_scoring.py`: 5/5 — só CSS.

## v2.5 — 2026-07-12

### Fixed — bugs reais reportados testando o site ao vivo

- **Mandante/visitante trocados no jogo de volta**: a linha "Jogo 2" da aba Jogos sempre
  mostrava a mesma ordem do "Jogo 1", mas no jogo de volta o mandante é o outro time (ex.:
  Vasco manda a ida, Fluminense manda a volta). `legHtml()` usava os campos estáticos de
  `tie.leg2` (que só existem pras oitavas) em vez dos nomes já resolvidos do bracket; agora
  inverte `home`/`away` explicitamente pro leg2, funciona em qualquer fase.
- **Escudo só aparecia no cabeçalho do confronto**: as linhas "Jogo 1"/"Jogo 2" individuais
  não tinham escudo, só o cabeçalho do card. Adicionado nas duas.
- **Card "Já enviei meus palpites" não escondia por completo**: o fix anterior só escondia os
  campos, mas o título e o texto explicativo continuavam visíveis mesmo com o card bloqueado
  — mostrava duas mensagens conflitantes na tela. Agora o card inteiro (`#findEntryCard`) fica
  escondido até as oitavas terminarem, com `class="hidden"` já no HTML estático (sem flash
  antes do JS carregar).
- **Palpite por confronto reorganizado numa linha só**: time + escudo + placar × placar +
  escudo + time, em vez de nome dos times numa linha e placar numa linha separada abaixo.
  "Quem avança" continua abaixo, numa linha própria.
- **"Quem avança" agora segue a regra real da CBF**: sem critério de gols fora de casa — se o
  agregado tem lado claramente maior, quem avança é automático e o campo fica travado (sem
  edição manual, não faz sentido escolher o que a regra já decide). Se o agregado empata, vai
  pra pênaltis (imprevisível) — o campo destrava e o participante escolhe manualmente. Alternar
  entre os dois estados nunca deixa uma seleção antiga (automática ou manual) inválida sobrar;
  ao editar uma entrada já salva, a escolha manual de um agregado empatado é preservada, só uma
  edição ativa do placar limpa o valor.
- **Alinhamento dos 4 selects de pódio (campeão/vice/semis)**: sem largura fixa, a borda
  direita de cada `<select>` ficava numa posição horizontal diferente dependendo do tamanho do
  nome do time selecionado ("Remo" vs "Athletico-PR"). `width:100%` explícito nos quatro.
- **Botão WhatsApp**: texto visível era só "WhatsApp"; Copa usa "Suporte WhatsApp". Alinhado.
- **Card de pagamento sem ícone**: mesmo fix do BR2026 (ver `bolao/br2026/CHANGELOG.md`
  v1.19) — `cashapp.svg`/`venmo.svg` copiados, `payIcon()` portado, `.pay-grid`/`.pay-card`
  migrados pro layout da Copa.
- **Spinner nativo removido** dos inputs numéricos (mesmo fix nos três apps).

`audit_scoring.py`: 5/5 — a mudança na regra de "quem avança" é só na UI (trava/destrava e
auto-preenche o campo); a lógica de pontuação (`scoreEntry`) já comparava `pick.advance` contra
`res.advance` sem nenhuma suposição sobre como o campo foi preenchido, nada mudou lá.

## v2.4 — 2026-07-12 (WIP — commit parcial)

### Fixed — Copa como referência visual canônica (início; tarefa incompleta)

Início da padronização com a Copa (`bolao/`) como referência visual canônica — ver
`bolao/br2026/CHANGELOG.md` v1.18 para o racional completo (mesma mudança aplicada aos dois
apps). Commit parcial por limitação de créditos da sessão — auditoria completa ainda pendente.

- **`main` max-width**: `860px` → `1140px`, igual à Copa. `.confronto-card` já usava a classe
  `.card` compartilhada, nenhuma mudança necessária lá.

`audit_scoring.py`: 5/5 — só CSS.

## v2.3 — 2026-07-12

### Added — sistema de toast + badge/status unificado + ranking reestruturado (findings Critical/High autorizados)

Mesma rodada aplicada ao BR2026 nesta versão — ver `bolao/br2026/CHANGELOG.md` v1.17 e
`docs/bolao/CONSISTENCY_MATRIX.md` itens 67-69 para o racional completo.

- **Badge/status unificado**: `.paid-badge`/`.unpaid-badge` ganharam `border-radius:999px`/
  `padding:4px 10px`/`font-weight:900` (eram `6px`/`3px 8px`/`700`), mesmo tratamento do
  `.status-chip` da Copa. CDB2026 não tem chip de status de jogo (não tem API ao vivo) —
  gap já catalogado, não resolvido nesta rodada (é feature nova, não harmonização).
- **Sistema de toast portado da Copa**: `showToast()` + CSS `.bolao-toasts`/`.bolao-toast`.
  Convertidos os `alert()`s de confirmação/erro (salvar entrada, "buscar minha entrada",
  admin login/lockout, sync, resultados) — validação de campo obrigatório continua `alert()`.
  O comprovante deixou de duplicar o código no `alert()` de sucesso — `renderReceiptBox()` já
  mostra o código de forma persistente na tela, o toast só confirma o salvamento.
- **Ranking reestruturado**: `.rank-card` empilhado substituído pelo `.rank-row` denso de 1
  linha da Copa + `.picks-detail` expansível por clique (mesmo padrão de `bolao/js/app.js`).
- Nova chave i18n: `viewPicks`.

`audit_scoring.py`: 5/5 — mudança é de apresentação/interação, nenhuma fórmula de scoring ou
critério de desempate foi tocado.

## v2.2 — 2026-07-12

### Fixed — patches mínimos de design system (auditoria de UX cross-app)

Parte dos findings de baixo risco do `docs/bolao/DESIGN_SYSTEM.md`, CSS-only:

- **`h1,h2,h3` normalizado globalmente** — mesma regra da Copa portada (idêntica ao fix
  aplicado no BR2026 na mesma versão desta rodada, ver `bolao/br2026/CHANGELOG.md` v1.16).
- **Botão sticky (`.sticky-submit button`)**: sombra `rgba(0,0,0,.5)` → `rgba(47,229,110,.35)`
  (verde, igual à Copa) — `min-width:200px` já existia.
- Input/select/label e `.rules-table` padding já batiam com a Copa antes desta rodada.

Findings maiores (badge/status, ranking, toast) não implementados nesta rodada — ver
`bolao/CHANGELOG.md` v4.126 para o racional completo.

`audit_scoring.py`: 5/5 (só CSS).

## v2.1 — 2026-07-12

### Fixed — símbolo de time trocado por escudo real; edição só após oitavas

Reportado por Eduardo testando o site ao vivo, logo após o v2.0:

- **Escudo real em vez de bolinha com iniciais**: o badge colorido com abreviação (`teamBadge`)
  foi substituído por `teamLogoImg()` — mesmo nome de função, mesmas classes CSS
  (`.team-logo` 14px / `.match-logo` 22px) e mesmas medidas do `bolao/br2026/js/app.js`. As
  URLs são as mesmas que o BR2026 busca ao vivo do endpoint de standings da ESPN
  (`site.api.espn.com/.../soccer/bra.1/teams` para 14 dos 16 times; Fortaleza e Juventude
  estão na Série B nesta temporada — `bra.2` — verificado time a time, não assumido). Como o
  CDB2026 não tem nenhuma chamada de API ao vivo, as URLs ficam fixas em `DATA.teamLogos`
  (`js/data.js`) em vez de buscadas dinamicamente — mesmo resultado visual do BR2026, sem
  adicionar uma dependência de API nova a um app que hoje é 100% estático. CSP (`img-src`)
  atualizado para permitir `a.espncdn.com`, igual ao BR2026.
- **Edição própria só abre depois das Oitavas**: o card "Buscar minha entrada" ficava sempre
  visível, mesmo antes de qualquer confronto ser resolvido — nesse ponto não há nada de novo
  pra editar (Quartas em diante ainda não têm times definidos), então só confundia quem estava
  enviando a entrada pela primeira vez. Agora o card mostra uma mensagem explicativa e só
  libera o formulário depois que os 8 confrontos das Oitavas tiverem resultado lançado pelo
  admin (`oitavasComplete()`), com a mesma checagem repetida no clique do botão como segunda
  camada.

Aplicada a regra de comparação de componente visual (nova em `CLAUDE.md`): o mesmo bug de
`<img>` sem `width`/`height` explícito existia potencialmente no BR2026 também — ver o
changelog daquele app nesta mesma data.

`audit_scoring.py`: 5/5 (Copa não tocada).

## v2.0 — 2026-07-12

### Novo — palpites por confronto (placar agregado ida+volta), símbolos de time, comprovante

Reformulação pedida por Eduardo: regras similares à Copa do Mundo (placar por jogo, 10/5/1
pts), com a diferença de que os times de Quartas/Semifinal/Final só se definem — e só ficam
liberados para palpite — conforme a fase anterior termina.

- **Palpites por confronto**: além dos 4 palpites de pódio (campeão/vice/2 semifinalistas —
  mantidos travados desde antes do cutoff global, igual à Copa: se o time cai, o bônus é
  perdido, sem chance de trocar depois), agora existe um palpite de **placar agregado**
  (ida+volta) para cada um dos 15 confrontos do bracket (8 oitavas + 4 quartas + 2 semifinal +
  1 final). Pontuação por confronto: 10 pts placar exato / 5 pts quem avança certo / 1 pt um
  dos dois lados do agregado certo — mesmos valores da Copa do Mundo (`bolao/js/config.js`),
  aplicados ao agregado.
- **`js/data.js`**: bracket completo (`DATA.ties`), com Quartas/Semifinal/Final como slots
  `home:null/away:null` que resolvem dinamicamente a partir do resultado do confronto anterior
  (`fromHome`/`fromAway`) — mesmo padrão de resolução de bracket da Copa do Mundo. Datas e
  emparelhamento de Quartas em diante são placeholder até a CBF confirmar o chaveamento real.
- **Reabertura de palpites fase a fase**: cada confronto tem seu próprio `cutoffIso` (1h antes
  do jogo de ida); um confronto só aparece pra palpitar quando os dois times já estão
  resolvidos E o cutoff dele ainda não passou. Participante edita a própria entrada
  (auto-atendimento, ver abaixo) para preencher os confrontos liberados conforme cada fase
  termina.
- **Símbolo do time**: badge circular colorido com abreviação de 3 letras (`teamBadge()`),
  cor determinística por nome de time (sem depender de API externa/logo real, já que o
  CDB2026 não tem integração ao vivo). Aplicado nos jogos, no formulário de palpites e no
  ranking — não só numa barra de probabilidade (a Copa do Brasil nem tem barra de
  probabilidade; ver também o fix equivalente no Brasileirão nesta mesma sessão).
- **Comprovante (novo — antes o app não tinha nenhum)**: código no formato
  `CDB2026-XXXXXXXX-YYYYMMDD`, mesmo algoritmo FNV-32 (`hashString`) da Copa do Mundo. Exibido
  na tela após salvar e incluído no e-mail de confirmação.
- **Editar minha entrada (auto-atendimento)**: campo "e-mail + código do comprovante" na aba
  Palpites — e-mail sozinho não é considerado segredo suficiente (é visível para o admin e
  seria fácil de adivinhar/coletar), então a edição exige os dois.
- **Botão WhatsApp** no topbar, reaproveitando o mesmo grupo/QR/ícone da Copa do Mundo
  (`assets/whatsapp.svg`, `assets/whatsapp-group-qr.png`) — resolve a divergência `MISSING`
  catalogada em `docs/bolao/CONSISTENCY_MATRIX.md` item 34.
- **QR code Zelle** no card de pagamento (`assets/zelle-qr.png`, reaproveitado da Copa) —
  resolve item 36 da matriz.
- **Admin**: export JSON de backup (`💾 JSON`) e botão "Limpar tudo" (`🗑️`) — resolvem itens 16
  e 7 da matriz. Resultado de cada confronto agora é lançado individualmente pelo admin
  (placar agregado + quem avança), não mais como um único "resultado final" travado de uma vez.
- **CSV**: agora usa `\r\n` (CRLF) em vez de `\n` — resolve item 14 da matriz (regressão do bug
  já corrigido na Copa em v3.0); inclui uma coluna por confronto.

### Ainda não implementado (dívida técnica registrada)

- Sem `audit_scoring.py` equivalente para o CDB2026 (item 1 da matriz) — o novo modelo de
  scoring por confronto + bônus de pódio ainda não tem uma suíte de auto-teste dedicada.
- Sem `AbortController`/timeout nas chamadas Supabase (item 50 da matriz).
- Sem badge de status "ao vivo"/"finalizado" nos jogos (item 44 da matriz) — o CDB2026 não tem
  API externa, então o status vem só de o resultado ter sido lançado ou não pelo admin.

## v1.6 — 2026-07-12

### Novo — seção Jogos (Oitavas de Final) + times reais populados

- **Jogos**: nova aba no nav com os 8 confrontos das Oitavas de Final (ida e volta)
  - Exibe stadium, data e horário em BRT para cada jogo
  - Dados estáticos em `js/data.js` (não depende de API externa)
- **Times**: `js/data.js` atualizado com os 16 times reais das Oitavas:
  Athletico-PR, Atlético-MG, Chapecoense, Corinthians, Cruzeiro, Fluminense,
  Fortaleza, Grêmio, Internacional, Juventude, Mirassol, Palmeiras, Remo, Santos, Vasco, Vitória
- **CSS nav**: `repeat(6, 1fr)` → `repeat(7, 1fr)` para acomodar novo botão
- `audit_scoring.py`: 5/5.

---

## v1.5 — 2026-07-12

### Novo — botões de idioma no topbar (padronização com Copa)

- Adicionado `lang-links` ao topbar: PT-BR ativo, ES-MX e EN-US desabilitados
- CSS `.lang-links button` adicionado (pill style, igual Copa e BR2026)
- Desktop: grid `1fr auto auto` → brand | lang | switcher
- Mobile: brand | switcher (row 1) → lang (row 2) → nav (row 3)
- `audit_scoring.py`: 5/5.

---

## v1.4 — 2026-07-12

### Fixed — alinhamento topbar

- `align-items: center` no grid do topbar (desktop e mobile)
- `audit_scoring.py`: 5/5.

---

## v1.3 — 2026-07-12

### Fixed — segurança + CSS (Big Tech QA audit)

- **SEC LOW-1**: whitelist antes de `location.href` no switcher de bolão
- **CSS MOB-3**: `-webkit-backdrop-filter` adicionado (blur do topbar no iOS Safari ≤ 15)
- `audit_scoring.py`: 5/5.

---

## v1.2 — 2026-07-12

### Design — padronização 100% com a Copa do Mundo (auditoria sistemática)

Mesmas 11 correções do BR2026 v1.9, adaptadas para 6 botões no nav (`repeat(6, 1fr)`). `audit_scoring.py`: 5/5.

---

## v1.1 — 2026-07-11

### Fixed
- **Bug crítico de pontuação**: `scoreEntry()` usava `semiSet = new Set(results.semis)` para checar semifinalistas, ignorando campeão e vice-campeão que também chegaram ao Final Four. Corrigido para usar `semifinalistSet` (que inclui todos os 4 finalistas). Palpite no semifinalista que acerta o campeão agora recebe os 10 pts corretos.
- **Email throttle**: `_lastEmailTs` agora é marcado somente *após* o `await emailjs.send()` ter sucesso (com try/catch). Antes, uma falha de rede consumia o throttle de 30s e o usuário não conseguia retentar.
- **iOS Safari — switcher**: `appearance: none; -webkit-appearance: none` adicionados ao `.bolao-switcher select`. No iOS Safari o seletor agora respeita `border-radius: 999px` e a cor de fundo customizada.

## v1.0 — 2026-07-11

### Initial release
- **Palpites**: campeão, vice-campeão e 2 semifinalistas (4 dropdowns com mutual-exclusion)
- **Pontuação**: campeão exato = 30pts · vice exato = 20pts · semifinalista no Final Four = 10pts cada · máx. 70pts
- **Tiebreaker**: campeão acertado → vice acertado → nome Z→A
- **Ranking**: pontuação final quando admin trava resultado; sem ranking provisório (bolão de cup, não de liga)
- **Admin**: lock/unlock de resultados, marcar pagamentos, editar/apagar entradas, CSV export, Sync Supabase
- **EmailJS**: comprovante ao participante + notificação ao admin (mesmos templates dos outros bolões)
- **Supabase**: pronto para habilitar (`database.enabled: true` após criar row `id='cdb2026'`)
- **Bolão switcher**: dropdown no header para navegar entre Copa do Mundo, Brasileirão e Copa do Brasil
- **Melhorias incluídas desde o início**:
  - `preferRemoteResults` no merge de estado (equivalente ao Copa v4.108)
  - `document.hidden` guard no countdown (sem CPU em background)
  - Seção padrão = Ranking quando prazo passou (equivalente ao Copa v4.104)
  - Tiebreaker Z→A (equivalente ao Copa v4.105)
  - Auto-sync 30s quando Supabase habilitado (equivalente ao Copa v4.108)
- **Times**: placeholder com 8 clubes — Eduardo deve atualizar `js/data.js` com os quarterfinalsitas reais após o sorteio
- Não publicado ainda (sem link a partir do site principal)
