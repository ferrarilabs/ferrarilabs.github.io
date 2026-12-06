window.CDB2026_I18N = {
  "pt-BR": {
    savedSuccessPostCommitWarning: "Palpite salvo. A tela pode não ter atualizado — recarregue para conferir.",
    newVersionAvailable: "Nova versão disponível — recarregue ao terminar",
    liveDataUnavailable: "Dados ao vivo temporariamente indisponíveis",
    // Partida NO AR com observação atrasada. Diferente de `liveDataUnavailable`: ali não há
    // conteúdo, aqui há placar na tela — dizer "indisponível" com um placar visível seria falso.
    liveDataDelayed: "Atualização ao vivo atrasada — o placar pode estar alguns minutos atrás",
    nextMatchLabel: "Próxima partida",
    nextMatchUnknown: "Próxima partida ainda não disponível",
    // Nav
    skipToContent: "Pular para o conteúdo",
    navPicks: "Palpites",
    navRanking: "Ranking",
    navParticipants: "Participantes",
    navPayment: "Pagamento",
    navRules: "Regras",
    navAdmin: "Admin",
    navGames: "Jogos",
    navProbs: "Probabilidades",
    // Hero
    heroEyebrow: "Bolão Copa do Brasil - 2026",
    heroTitle: "Quem vai levantar a Copa do Brasil?",
    heroText: "Valor: US$ 5 por entrada. Acompanhe cada fase e garanta seus palpites antes do prazo.",
    countdownTitle: "Encerra em",
    countdownDays: "dias",
    countdownHours: "h",
    countdownMin: "min",
    countdownSec: "s",
    matchStarted: "Em andamento",
    waitingDraw: "Aguardando sorteio oficial",
    // Batch 2 — estados explícitos do ciclo de vida do sorteio das quartas.
    drawCountdownTitle: "Sorteio das Quartas de Final em",
    drawStatusTitle: "Sorteio das quartas de final",
    drawWaiting: "Aguardando a definição da data do sorteio das quartas pela CBF.",
    drawAwaitingPublication: "O sorteio já ocorreu — aguardando a publicação oficial da CBF para liberar os confrontos.",
    drawIngestedPending: "Sorteio recebido, aguardando validação da fonte oficial.",
    // 2026-08-11 — sorteio oficial APLICADO, tabela detalhada da CBF ainda não publicada.
    //
    // Sem estas três chaves a tela caía em "Aguardando sorteio oficial" com os quatro confrontos
    // já em produção e o formulário aberto logo abaixo: a página contradizia a si mesma e o
    // participante concluía que não havia o que fazer ali.
    //
    // A regra do prazo é conhecida e definitiva; só a HORA depende da CBF. Então a mensagem
    // afirma a regra e diz de onde virá a hora — nunca inventa um horário.
    // OVERRIDE de negocio (2026-08-11): palpite NAO abre sem data E horario oficiais. Enquanto a
    // CBF nao publica a tabela detalhada, a tela mostra os confrontos sorteados e diz exatamente
    // o que falta -- sem prometer prazo, sem inventar horario, e sem anunciar abertura.
    schedulePendingTitle: "Aguardando datas e horários",
    schedulePendingRule: "Sorteio das quartas concluído — os confrontos já estão definidos.",
    schedulePendingNote: "Os palpites abrem assim que a CBF divulgar as datas e os horários oficiais. O prazo será 1 hora antes do primeiro jogo.",
    picksOpenTitle: "Palpites abertos",
    // Batch 4 — vaga de fase derivada (semifinal/final) ainda não resolvida. Mostra a DEPENDÊNCIA,
    // nunca um clube: "Vencedor de Santos × Grêmio" enquanto o confronto não tem classificado.
    winnerOfPrefix: "Vencedor de",
    toBeDefined: "A definir",
    // Topologia oficial (mapeamento vencedor-de-quartas → vaga de semifinal) ainda não publicada
    // pela CBF. Não é o mesmo que "aguardando sorteio": aqui o confronto não existe porque o dado
    // oficial não existe — e inventá-lo seria fabricar chaveamento.
    topologyUnpublished: "A CBF ainda não publicou o chaveamento desta fase — os confrontos só aparecem quando o mapeamento oficial for divulgado.",
    phaseAlreadyConcluded: "Fase já concluída antes do início deste bolão — não fez parte do período de palpites.",
    // Form
    entryTitle: "Nova entrada",
    // Título do mesmo card com o roster congelado: ele deixa de ser criação e passa a ser
    // edição dos próprios palpites (ver renderNewEntryCard em js/app.js).
    entryTitleEditing: "Editar meus palpites",
    entryGoneOnSave: "Esta entrada não existe mais. Nada foi salvo — busque sua entrada novamente.",
    entryName: "Nome da entrada",
    payerName: "Responsável pelo pagamento",
    emailLabel: "E-mail para comprovante",
    paymentMethod: "Método de pagamento",
    selectOption: "Selecione",
    // Picks
    pickNotSubmitted:  "Palpite não enviado — prazo desta fase encerrado",
    pickAggScoreA:     "Placar",
    pickAggScoreB:     "Placar",
    pickAdvanceLabel:  "Quem se classifica",
    pickSelectAdvance: "— Quem se classifica —",
    pickQualifiedLabel: "Classificado",
    // Rótulo só-apresentação da linha de confronto previsto da final em "Ver palpites", antes da
    // final ser materializada por time (finalSideLabels() em app.js) -- achado real (2026-09-11,
    // incidente de "ranking suspeito"): essa linha combina o vencedor previsto de UMA semifinal
    // com o vencedor previsto da OUTRA, então visualmente parece um confronto de semifinal errado
    // se não tiver identificação própria. Sem impacto em dado, pontuação ou pick -- só rótulo.
    pickFinalPredictedLabel: "Final prevista",
    // "Categorias da partida não acumulam" e explicito de proposito: a lista separada por pontos
    // parecia soma, e o motor NUNCA somou -- so a categoria mais alta conta por partida.
    pickHintTie:       "Partida: 10 pts placar exato · 5 pts resultado certo · 1 pt por lado com gols exatos. Categorias da partida não acumulam. +5 pts pelo classificado correto.",
    // Na FINAL ninguem "se classifica" -- acaba ali. O bonus e de pódio, nao de classificacao.
    pickHintFinal:     "Partida: 10 pts placar exato · 5 pts resultado certo · 1 pt por lado com gols exatos. Categorias da partida não acumulam. 🏆 Campeão +30 · 🥈 Vice +20.",
    pickChampionLabel: "Quem é o campeão?",
    pickSelectChampion: "— Quem é o campeão? —",
    pickNoOpenTies:    "Nenhum confronto liberado para palpite no momento.",
    gamesTbd:          "Data a definir",
    gameFinal:         "Encerrado",
    gameLive:          "Ao vivo",
    gamePostponed:     "Adiado",
    gamePending:       "Agendado",
    nextGameLabel:     "Próxima partida",
    nextGamesLabel:    "Próximos jogos",
    liveNow: "AO VIVO",
    // Fonte de dado velha demais para provar o minuto atual da partida. Mostrar um número
    // congelado ali seria pior: pareceria ao vivo e estaria errado.
    liveClockStale: "Atualização pendente",
    liveHalftime: "Intervalo",
    livePenalties: "Pênaltis",
    // Ranking — movimento do participante (mesmas chaves/textos do BR2026, ver
    // rankMovementHtml() em app.js) -- CDB2026 não tem movimento de posição de time (mata-mata,
    // sem classificação de liga), só o do participante.
    rankMovementUp: "Subiu {n} posições no ranking",
    rankMovementDown: "Caiu {n} posições no ranking",
    rankMovementSame: "Permaneceu na mesma posição do ranking",
    rankMovementUnavailable: "Movimento no ranking indisponível até a base de comparação ser carregada",
    liveRankingHeroTitle: "Ranking ao vivo",
    liveRankingHeroNote: "Projeção com base nos jogos em andamento — pode mudar até o fim das partidas.",
    liveRankingHeroPosCol: "Pos.",
    liveRankingHeroEntryCol: "Participante",
    liveRankingHeroPtsCol: "Pts",
    gamesAggregate:    "Agregado",
    gamesPenalties:    "Pênaltis",
    gamesAdvances:     "Classificado",
    gamesLeg1: "Jogo de ida",
    gamesLeg2: "Jogo de volta",
    aggregatePreview: "Agregado previsto",
    // Buttons
    saveEntry: "Salvar entrada",
    saving: "Salvando…",
    exportJsonBtn: "💾 JSON",
    clearDataBtn: "🗑️ Limpar tudo",
    clearDataConfirm: "⚠️ Limpar TODOS os dados (local + remoto)? Esta ação não pode ser desfeita.",
    supportWhatsApp: "Suporte WhatsApp",
    // Find my entry (self-service edit)
    findEntryTitle: "Já enviei meus palpites — editar entrada",
    findEntryHint: "Conforme cada fase termina, novos confrontos ficam liberados para palpite. Informe o e-mail e o código do comprovante para editar.",
    findEntryLabel: "E-mail da entrada",
    findEntryCodeLabel: "Código do comprovante",
    findEntryBtn: "Buscar minha entrada",
    findEntryMissing: "Informe e-mail e código do comprovante.",
    findEntryNotFound: "Nenhuma entrada encontrada com esse e-mail e código.",
    findEntryLoaded: "Entrada carregada — role para baixo para editar os palpites liberados.",
    findEntryLockedMsg: "Disponível assim que os jogos das Oitavas de Final terminarem.",
    // Receipt
    receiptTitle: "Comprovante — Bolão Copa do Brasil 2026",
    receiptCodeLabel: "Código do comprovante",
    receiptSaveHint: "Guarde este código — ele também foi enviado por e-mail. Você vai precisar dele (junto com seu e-mail) para editar seus palpites conforme novas fases abrirem.",
    openReceipt: "Abrir comprovante / salvar PDF",
    downloadHtml: "Baixar HTML",
    receiptPopupBlocked: "O navegador bloqueou o popup. Permita pop-ups ou use Baixar HTML.",
    // E-mail de comprovante — mesma estrutura/CSS visual da Copa e do BR2026 (achado em
    // auditoria, 2026-07-14: "o email de comprovante do BR2026 é diferente do da CDB2026...
    // tem que ser igual"). Conteúdo adaptado ao formato deste torneio (campeão/vice + placares
    // por confronto, não bracket de 32 jogos).
    receiptIntro: "Este comprovante registra exatamente os palpites enviados.",
    receiptEntry: "Entrada",
    receiptResponsible: "Responsável",
    receiptEmail: "E-mail",
    receiptPayment: "Pagamento",
    receiptSentAt: "Enviado em",
    receiptColMatch: "Confronto",
    receiptColTeamA: "Time A",
    receiptColTeamB: "Time B",
    receiptColScore: "Placar palpitado",
    receiptColReal: "Resultado real",
    receiptFooterNote: "Bolão informal entre amigos. A pontuação final só é calculada após o encerramento da Copa do Brasil.",
    // Validation
    errorEntryName: "Informe o nome da entrada.",
    requiredPayerName: "Digite o responsável pelo pagamento.",
    errorEmail: "Informe um e-mail válido.",
    requiredPaymentMethod: "Selecione o método de pagamento.",
    errorPicksIncomplete: "Preencha todos os palpites obrigatórios.",
    errorAdvanceRequired: "Selecione quem se classifica em cada confronto com placar previsto empatado.",
    errorTieTeams: "Informe os dois times (diferentes um do outro).",
    errorTieDuplicate: "Esse confronto já está cadastrado (nesta ou em outra fase).",
    errorLegScoreRange: "Placar deve ser entre 0 e 20 gols.",
    confirmSaveLeg: "Salvar o placar {a} × {b} como resultado oficial desta partida?",
    confirmEditLeg: "Apagar este placar já salvo? A partida volta a ficar em aberto.",
    tripleConfirmDetail: "Essa ação é rara e mexe em dinheiro real. Confira os dados uma última vez antes de confirmar.",
    tripleConfirmType: 'Para confirmar de verdade, digite {word} (tudo maiúsculo) e clique OK:',
    auditLogTitle: "Journal de ações do admin",
    auditLogEmpty: "Nenhuma ação registrada ainda.",
    auditAction_remove_tie: "Confronto removido",
    auditAction_save_leg: "Placar de partida lançado manualmente",
    auditAction_edit_leg: "Placar de partida apagado para reedição",
    auditAction_lock_tie: "Resultado do confronto travado",
    auditAction_unlock_tie: "Resultado do confronto destravado",
    auditAction_toggle_paid: "Status de pagamento alterado",
    auditAction_delete_entry: "Entrada excluída",
    // Save feedback
    savedSuccess: "Palpite salvo! O comprovante também fica disponível aqui na página — o envio por e-mail pode levar alguns instantes.",
    saveError: "Erro ao salvar. Tente novamente.",
    syncFailed: "Salvo neste dispositivo, mas a sincronização com o servidor falhou. Seus dados não estão perdidos — mantenha esta aba aberta e avise o organizador.",
    closed: "Prazo encerrado. Não é mais possível enviar palpites.",
    // Apresentação DEDICADA de prazo vencido. Antes a caixa usava `countdownTitle`
    // ("Encerra em") como rótulo com `closed` embaixo — contagem regressiva sobre prazo já
    // vencido, contradição na mesma caixa.
    picksClosedTitle: "Palpites encerrados",
    picksClosedBody: "O prazo desta fase terminou. Não é mais possível enviar ou alterar palpites.",
    // Ranking
    rankingTitle: "Ranking",
    rankingSubtitle: "Pontuação baseada nos resultados da Copa do Brasil 2026.",
    noEntries: "Nenhuma entrada ainda.",
    // Achado real (2026-07-14, Eduardo) -- ver renderPickDisplay() em app.js.
    picksHiddenUntilCutoff: "Os palpites ficam ocultos até o prazo da fase ativa encerrar — evita que participantes copiem uns dos outros.",
    cutoffSourceAuto: "Cutoff automático (1h antes do primeiro jogo)",
    cutoffSourceManual: "Cutoff manual (definido pelo admin)",
    cutoffSourceManualIgnored: "há um cutoff manual preenchido, mas ele é ignorado enquanto houver kickoff conhecido",
    cutoffSourceNone: "Sem cutoff calculável ainda (falta kickoff conhecido nesta fase)",
    adminUseAutoCutoff: "Usar cálculo automático",
    viewPicks: "Ver palpites",
    paid: "Pago",
    unpaid: "Pendente",
    // Pick labels in ranking
    pickLabelChampion: "Campeão",
    pickLabelRunnerUp: "Vice",
    // Participants
    participantsTitle: "Participantes",
    // Payment
    paymentTitle: "Pagamento",
    paymentSubtitle: "Valor da aposta: US$ 5 por entrada.",
    paymentOpenLink: "Abrir link de pagamento",
    // Rules
    rulesTitle: "Regras",
    rulesScoring: "Sistema de pontuação",
    rulesMatchExact: "Placar exato da partida",
    rulesMatchResult: "Resultado certo (vitória/derrota/empate), placar não exato",
    rulesMatchSide: "Gols de um dos dois times exatos",
    rulesTieBonus: "Acertar quem se classifica no confronto (não vale na final: lá contam só Campeão e Vice)",
    rulesScoreNote: "A pontuação de cada partida nunca soma — vale só a categoria mais alta que você acertou (placar exato substitui resultado certo, que substitui gols de um time certos).",
    rulesFormat: "Formato da competição",
    rulesFormatText: "1ª a 4ª fase e a Final são disputadas em partida única. Da 5ª fase até a Semifinal (incluindo Oitavas e Quartas de Final), os confrontos são em ida e volta, com placar agregado.",
    rulesPenaltyText: "Em caso de empate — no tempo normal de uma partida única, ou no agregado de ida e volta — quem se classifica é decidido nos pênaltis. Os pênaltis nunca entram no placar considerado para pontuação.",
    rulesNoAwayGoalsText: "Não existe critério de gol marcado fora de casa — o agregado empatado vai direto para os pênaltis.",
    rulesExampleTwoLegTitle: "Exemplo — confronto de ida e volta",
    rulesExampleTwoLegText: "Ida: Flamengo 2 × 1 Palmeiras. Volta: Palmeiras 1 × 0 Flamengo. Agregado: 2 × 2. Classificado: Palmeiras, nos pênaltis. Os pênaltis não alteram o agregado 2×2 considerado para a pontuação.",
    rulesExampleSingleTitle: "Exemplo — partida única",
    rulesExampleSingleText: "Corinthians 1 × 1 Grêmio. Classificado: Corinthians, nos pênaltis. O placar considerado continua 1 × 1.",
    rulesPrizes: "Premiação",
    rulesCutoff: "Prazo de palpites",
    rulesCutoffText: "Cada fase tem seu próprio prazo, definido pelo admin ao cadastrar os confrontos daquela fase — normalmente 1h antes do primeiro jogo. Depois do prazo de uma fase, não é mais possível criar ou alterar palpites dela. As fases seguintes ficam fechadas até o sorteio real acontecer e o admin cadastrar os novos confrontos.",
    rulesTransparency: "Transparência",
    tbTitle: "Critério de desempate",
    tbChampion: "1º desempate: acertou campeão",
    tbRunnerUp: "2º desempate: acertou vice-campeão",
    tbExactTies: "3º desempate: mais placares exatos",
    // Jogos
    gamesTitle: "Jogos",
    gamesSubtitle: "Confrontos da Copa do Brasil 2026, fase a fase (horários em Brasília)",
    // Probabilidades
    probsTitle: "Probabilidades",
    probsSubtitle: "Estimativa de quem se classifica em cada confronto já sorteado, com base na força dos times. Não usa dado real de resultado — é só uma referência.",
    probBarsLabel: "Probabilidade de classificar",
    // Admin
    adminTitle: "Admin",
    adminPassword: "Senha do admin",
    adminEnter: "Entrar no admin",
    adminWrongPassword: "Senha incorreta. {n} tentativa(s) restante(s).",
    adminLocked: "Admin bloqueado por {min} minuto(s) após muitas tentativas erradas.",
    adminLockedNow: "Muitas tentativas. Admin bloqueado por {min} minutos.",
    logout: "Sair",
    adminPayments: "Pagamentos",
    adminResults: "Resultados",
    adminEntries: "Entradas",
    markPaid: "Marcar pago",
    markUnpaid: "Marcar pendente",
    saveResults: "Salvar e travar resultado",
    unlockResults: "Desbloquear resultado",
    confirmLockResults: "Travar o resultado oficial? Isso vai calcular a pontuação final.",
    confirmUnlockResults: "Desbloquear o resultado? A pontuação voltará a ser provisória.",
    resultsSaved: "Resultado oficial salvo e travado!",
    saveLegResult: "Salvar placar",
    legResultSaved: "Placar salvo!",
    errorLegIncomplete: "Preencha os dois placares antes de salvar.",
    errorAdminAdvanceRequired: "Agregado empatado — escolha manualmente quem se classificou nos pênaltis antes de travar.",
    confirmDelete: "Apagar esta entrada permanentemente?",
    edit: "Editar",
    delete: "Apagar",
    forceSyncBtn: "☁️ Sync remoto",
    exportCsvBtn: "📊 CSV",
    syncDone: "Sincronizado!",
    // Admin — fases e confrontos
    adminPhasesTitle: "Fases e confrontos",
    formatTwoLeg: "Ida e volta",
    formatSingleMatch: "Partida única",
    adminTiesCount: "confronto(s)",
    adminPhaseCutoff: "Prazo desta fase",
    adminSaveCutoff: "Salvar prazo",
    adminTeamA: "Time A",
    adminTeamB: "Time B",
    adminAddTie: "Adicionar confronto",
    adminCutoffSaved: "Prazo salvo!",
    adminTieAdded: "Confronto adicionado!",
    adminTieHasResults: "já tem resultado lançado",
    confirmRemoveTie: "Remover este confronto? Só é possível antes de qualquer resultado lançado.",
    confirmRemoveTieWithPicks: "Remover este confronto? {n} entrada(s) já têm palpite salvo para ele — os palpites ficam órfãos, sem aviso ao participante.",
    // Admin — sincronização com ESPN (automática desde v3.3)
    espnSyncTitle: "Sincronizar com a ESPN",
    espnSyncAutoDisclaimer: "Automático: confrontos novos da fase ativa são adicionados sozinhos, e o resultado é travado sozinho quando a ESPN confirma o placar — sem precisar clicar. Só cai para confirmação manual em \"Resultados\" quando o agregado empata e a ESPN não informa quem venceu nos pênaltis.",
    espnSyncActivePhase: "Fase atual para sincronização automática",
    espnSyncPickPhase: "— Escolha a fase —",
    espnSyncNeedsPhase: "Escolha a fase atual acima para ligar a sincronização automática.",
    espnSyncRefresh: "🔄 Sincronizar agora",
    espnSyncFetching: "Buscando…",
    espnSyncChecking: "Verificando jogos novos…",
    espnSyncError: "Não foi possível buscar da ESPN agora — tentará de novo automaticamente.",
    espnSyncAddedCount: "confronto(s) adicionado(s) automaticamente",
    espnSyncNothingNew: "Nenhum confronto novo encontrado",
    espnSyncAddedToast: "Confrontos adicionados automaticamente da ESPN!",
    // Automação de resultado (v3.16) — autorizado por Eduardo em 2026-07-14
    espnSyncLockedCount: "confronto(s) travado(s) automaticamente",
    espnSyncLockedToast: "Resultado travado automaticamente pela ESPN!",
    // Copa do Brasil NAO tem disputa de 3o lugar: a final resolve exatamente dois lugares.
    // O CABECALHO da secao deixou de ser "CAMPEÃO": com as duas posicoes rotuladas na linha,
    // repetir "CAMPEÃO" em cima virava eco e sugeria que a secao era so sobre o campeao.
    // "RESULTADO DA FINAL" tambem nao insinua terceiro lugar -- que nesta competicao nao existe.
    finalOutcomeHeader: "RESULTADO DA FINAL",
    predictedChampion: "CAMPEÃO",
    predictedRunnerUp: "VICE-CAMPEÃO",
    podiumPending: "Complete a final para ver campeão e vice.",
    // Pódio do BOLÃO depois da final (v3.155) — mesmos textos da Copa do Mundo, adaptados.
    podiumTitle: "🏆 Resultado Final do Bolão!",
    podiumChampion: "Campeão",
    podiumRunnerUp: "Vice-campeão",
    podiumThird: "3º lugar",
    podiumTiedNote: "Empate — valor dividido entre os empatados",
    podiumThanks: "Obrigado a todos que participaram! Foi um prazer acompanhar a Copa do Brasil com vocês.",
    podiumFinalLabel: "Final",
    podiumOnPenalties: "nos pênaltis",
    podiumPotLabel: "Pote total",
    tbPrizeSplit: "Persistindo o empate, os empatados dividem igualmente a soma dos prêmios das posições que ocupam juntos. Só entradas pagas concorrem a prêmio.",
    espnAutoTag: "(via ESPN)",
    syncBlocked: "Salvo neste dispositivo, mas NÃO sincronizado com o servidor. Ninguém mais vai ver esta alteração — avise o organizador antes de considerá-la feita.",
  },
};
