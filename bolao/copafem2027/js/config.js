window.BOLAO_CONFIG = {
  siteVersion: "v0.11.0-preview",
  // NÃO PUBLICADO. `preview: true` mostra a faixa "Prévia — nada é registrado" e mantém o app
  // 100% local: sem banco, sem e-mail, sem link no seletor de bolões nem no site.
  preview: true,
  appName: "Bolão do Ferrari",
  subtitle: "Copa do Mundo Feminina - 2027",
  storeKey: "bolao_copafem_2027_preview_state",
  langKey: "bolao_lang",

  // ── REGRAS — DECIDIDAS (Eduardo, 2026-12-03: "mesmas regras de 2026 ... para todas
  // competições"; "competições completas") ────────────────────────────────────────────────
  // Bolão COMPLETO: fase de grupos (placar de cada um dos 48 jogos) + mata-mata em bracket.
  // Valores = bolão da Copa do Mundo 2026 (bolao/copa2026/js/config.js): US$ 5 por entrada,
  // 70/20/10, placar exato 10, quem avança 5, gols de um time 1, bônus campeã 25 / vice 15 /
  // 3º 10 / 4º 5. UMA entrada e UMA taxa. Nada aqui movimenta dinheiro enquanto `preview` for true.
  //
  // Formato de palpite e desempate — decisão do Eduardo (2026-12-03, literal): "Copa Feminina:
  // igual copa do mundo 2026, entra só na fase de grupos, depois não entra mais. Palpites totais,
  // sem abrir dessa vez. Para desempate usa criterio similar ao BR2026."
  //   - TUDO de uma vez na inscrição: os 48 jogos de grupos E o bracket inteiro (M49–M64),
  //     semeado pela classificação que os PRÓPRIOS placares do participante produzem;
  //   - um único prazo (antes da abertura); nenhuma janela depois e nenhuma inscrição nova depois.
  entryFee: 5,
  prizes: { first: 0.70, second: 0.20, third: 0.10 },
  scoring: {
    exactScore: 10,
    advance: 5,
    oneTeamGoals: 1
  },
  bonus: {
    champion: 25,
    runnerUp: 15,
    third: 10,
    fourth: 5
  },
  // Fase de grupos — SEM PRECEDENTE DIRETO em 2026 (a Copa 2026 só teve palpites de mata-mata).
  // CONFIRMADO pelo Eduardo em 2026-12-07 ("a pontuacao segue a mesma formula da copa do mundo mas
  // essa sugestao pode ser"): a mesma fórmula da Copa 2026 (matchPoints), com
  // "acertar quem avança" lido como "acertar o resultado" (vitória/empate/derrota). Placar exato 10
  // OU 1 por time com gols exatos, MAIS 5 pelo resultado — máximo 15 por jogo, igual ao mata-mata.
  // Valores iguais aos do mata-mata de propósito: audit_scoring.py trava result == scoring.advance.
  groupScoring: {
    exactScore: 10,
    result: 5,
    oneTeamGoals: 1
  },
  rules: {
    // "teamAdvance" (decisão do Eduardo, 2026-12-06, a mesma dos bolões 2027 de mata-mata): cada jogo do
    // seu bracket é comparado com o jogo REAL daquele número. O PLACAR vale pela VAGA (lado A/B do
    // slot), mesmo que as seleções que você pôs ali estejam erradas. Os 5 pontos de quem avança
    // valem pela SELEÇÃO: só ganha quem escolheu exatamente a seleção que avançou (resolvida do SEU
    // bracket). Na final, isso quer dizer +5 para quem acertou a campeã, somado aos bônus de
    // campeã e vice. Os bônus de pódio comparam SELEÇÕES, como em 2026. Até 2026-12-06 era "slot"
    // (os 5 pontos iam pelo lado). Motor: bolao/shared/bracket/bracket_core.js scoreMatch().
    advanceRule: "teamAdvance",
    pickMode: "score",
    // Placar que vale no mata-mata — DECIDIDO pelo Eduardo em 2026-12-18: SÓ os 90 minutos (tempo
    // normal com acréscimos); prorrogação e pênaltis não entram no placar, só decidem quem passa
    // (`advanceSide`). Até aqui o texto das regras dizia "90 minutos + prorrogação" (herança da
    // Copa 2026); o motor é neutro e pontua o placar gravado — o operador grava o dos 90.
    knockoutScoreBasis: "90min",
    // Como combinar exato/resultado/gols na fase de grupos: "copa2026" (somado, ver acima) —
    // bolao/shared/bracket/fixture_core.js. "exclusive" seria a regra do CDB2026; não se aplica.
    groupCombine: "copa2026",
    // Empate no pódio (decidido pelo Eduardo em dez/2026 para todos os bolões 2027): os empatados
    // dividem a SOMA dos prêmios das posições que ocupam (1,1,3 -> 1º+2º divididos; 3º pago).
    payoutTieRule: "sumPositions",
    // Desempate entre participantes (Eduardo, 2026-12-03: "criterio similar ao BR2026" — BR2026
    // rankEntries: total -> acertos secundários em ordem fixa -> posição compartilhada). Depois do
    // total, nesta ordem (todos "mais é melhor"): placares exatos (grupos + mata-mata), seleções
    // classificadas às oitavas acertadas (das 16 do seu bracket, quantas chegaram de fato às
    // oitavas, em qualquer posição), acerto da campeã, acerto da vice. Persistindo: posição
    // compartilhada e prêmio pela regra payoutTieRule. A posição avança sempre que QUALQUER nível
    // muda (chave composta, padrão BR2026). audit_scoring.py trava esta lista.
    tiebreak: ["exactScores", "r16Qualifiers", "champion", "runnerUp"],
    // Sorteio (decisão do Eduardo, 2026-12-03): se a FIFA decidir uma posição por sorteio, o bolão
    // segue a classificação oficial da FIFA — mesma regra do BR2027, CDB2027 e Libertadores - 2027.
    drawDecidesPosition: "officialClassification"
  },
  bracket: {
    // "groupPicks" (decisão do Eduardo, 2026-12-03 — "palpites totais, sem abrir dessa vez"): o
    // bracket de cada participante é semeado pelos 1º/2º da classificação que os PRÓPRIOS placares
    // de grupos dele produzem, e é preenchido na mesma inscrição. Substitui "official" (v0.2.0,
    // bracket aberto só depois dos grupos), que deixa de existir. `audit_scoring.py` exige
    // "groupPicks".
    seedMode: "groupPicks",
    // Classificação prevista: critérios FIFA calculáveis pelo placar, pelo REGULAMENTO DA COPA
    // FEMININA 2027 (FIFA, versão de março/2026, art. 13.1): empatadas em pontos -> pontos, saldo e
    // gols pró nos jogos ENTRE elas (reaplicado só às que seguem empatadas); se isso não decide,
    // saldo e gols pró em todos os jogos do grupo. Até a v0.5 eram os critérios de 2023 (saldo geral
    // antes do confronto direto), provisórios enquanto o regulamento 2027 não saía. Fair play e
    // ranking FIFA não saem do placar: um empate que ainda decide 1º/2º é resolvido pela ESCOLHA do
    // participante na tela (nada de sorteio inventado). Formato 2027: 8 grupos × 4, 1º e 2º às
    // oitavas, nenhum 3º colocado avança — então não há tabela de melhores terceiros.
    standingsCriteria: "fifaWwc2027",
    qualifyPerGroup: 2,
    points: { win: 3, draw: 1 }
  },
  stages: {
    // ÚNICO prazo: tudo (48 jogos de grupos + bracket inteiro) fecha antes da abertura (Brasil × A2,
    // Maracanã, 24/06/2027). Horário DESCONHECIDO (a FIFA publica os horários depois do sorteio de
    // 11/12/2026): valor PROVISÓRIO; preencher com 1h antes do pontapé inicial. Reescrito por
    // scripts/import_official.mjs quando a FIFA publicar o horário — SÓ para antecipar
    // (docs/DATA_INTAKE.md). Não existe segunda janela (o antigo `knockoutCutoffIso` saiu).
    groupCutoffIso: "2027-06-24T12:00:00-03:00",
    // Nenhuma inscrição depois do prazo (decisão de 2026-12-03: "entra só na fase de grupos,
    // depois não entra mais"). `audit_scoring.py` exige false.
    lateKnockoutEntries: false
  },

  // Mesmos meios de pagamento e mesmo grupo de WhatsApp do bolão 2026 (decisão do Eduardo).
  paymentMethods: {
    CashApp: "$EduardoFerrari",
    Zelle: "914-406-5027",
    Venmo: "Eduardo-Ferrari"
  },
  // PIX (decisão do organizador, 2026-12-18: meios = Zelle, Venmo, CashApp e Pix). NÃO existe chave
  // Pix pública: a chave das loterias é um CPF guardado como segredo e NUNCA entra neste repositório.
  // Vazio = a linha do Pix em "Como pagar" diz para pedir a chave ao organizador. Para publicar uma
  // chave, use só uma chave ALEATÓRIA (EVP) fornecida pelo organizador — nunca CPF/telefone/e-mail.
  PIX: "",
  whatsappGroupName: "Bolão do Ferrari",

  // Persistência DESLIGADA (prévia). Desde a v0.6 o app TEM o caminho do servidor — o mesmo do
  // br2027: inscrição pela RPC `submit_entry` (migração 20261207120000, allowlist VAZIA), leitura
  // pela projeção pública, comprovante por EmailJS —, mas nada roda enquanto estes `enabled` forem
  // false. E mesmo ligados por engano, o CSP do index.html (`connect-src 'self'`, sem script do
  // EmailJS) impede qualquer conexão: abrir isso é o PR de publicação (docs/bolao/2027_DB_MIGRATIONS.md,
  // "Ativação do COPAFEM2027"). Valores = os do br2027 (mesmo projeto, mesma chave PÚBLICA
  // `sb_publishable_`, mesmos modelos de e-mail); `test_unpublished_guard.mjs` exige essa igualdade.
  adminEmail: "emferrari@gmail.com",
  emailjs: {
    enabled: false,
    publicKey: "GBZFujsJBET6modve",
    serviceId: "service_o4hyzxr",
    participantTemplateId: "template_xq7yzzb",
    adminTemplateId: "template_4sgp5r9",
    limitRateMs: 30000
  },
  database: {
    enabled: false,
    provider: "supabase",
    url: "https://cmhqkkfczotdnssupkni.supabase.co",
    anonKey: "sb_publishable_9eJsJzMcROuj9SFOMVUTvA_mWVz0fG5",
    // Leitura: projeção pública (sem e-mail/pagador/meio). Escrita: só a RPC submit_entry.
    readTable: "bolao_state_normalized_public",
    stateId: "copafem2027"
  },

  transparency: {
    disclaimer: "Bolão informal entre amigos. Prévia não publicada: palpites ficam só neste navegador e não valem como inscrição."
  }
};
