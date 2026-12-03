window.BOLAO_CONFIG = {
  siteVersion: "v0.3.0-preview",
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
  // 3º 10 / 4º 5, desempate placares exatos -> acertos de pódio. UMA entrada e UMA taxa cobrem as
  // duas fases. Nada aqui movimenta dinheiro enquanto `preview` for true.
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
  // Análogo mais próximo, sinalizado no PR: a mesma fórmula da Copa 2026 (matchPoints), com
  // "acertar quem avança" lido como "acertar o resultado" (vitória/empate/derrota). Placar exato 10
  // OU 1 por time com gols exatos, MAIS 5 pelo resultado — máximo 15 por jogo, igual ao mata-mata.
  // Valores iguais aos do mata-mata de propósito: audit_scoring.py trava result == scoring.advance.
  groupScoring: {
    exactScore: 10,
    result: 5,
    oneTeamGoals: 1
  },
  rules: {
    // "slot" = regra da Copa 2026: cada jogo do seu bracket é comparado com o jogo REAL daquele
    // número (lado A/B), e o time real "herda" a posição. Com as classificadas oficiais semeando o
    // bracket (seedMode "official"), todo mundo parte das mesmas 16 seleções.
    advanceRule: "slot",
    pickMode: "score",
    // Como combinar exato/resultado/gols na fase de grupos: "copa2026" (somado, ver acima) —
    // bolao/shared/bracket/fixture_core.js. "exclusive" seria a regra do CDB2026; não se aplica.
    groupCombine: "copa2026",
    // Empate no pódio (decidido pelo Eduardo em dez/2026 para todos os bolões 2027): os empatados
    // dividem a SOMA dos prêmios das posições que ocupam (1,1,3 -> 1º+2º divididos; 3º pago).
    payoutTieRule: "sumPositions",
    // Sorteio (decisão do Eduardo, 2026-12-03): se a FIFA decidir uma posição por sorteio, o bolão
    // segue a classificação oficial da FIFA — mesma regra do BR2027, CDB2027 e Libertadores - 2027.
    drawDecidesPosition: "officialClassification"
  },
  bracket: {
    // "official" (ESCOLHIDO): o bracket abre DEPOIS da fase de grupos, semeado pelas 16
    // classificadas reais (como a Copa 2026, que abriu o mata-mata com os times reais), e a
    // pontuação do mata-mata fica idêntica à de 2026. A alternativa "groupPicks" (bracket montado
    // antes da Copa a partir dos palpites de grupo) foi avaliada e descartada — ver CHANGELOG
    // v0.2.0 e o PR. `audit_scoring.py` exige "official".
    seedMode: "official"
  },
  stages: {
    // 1ª fase — palpites dos 48 jogos de grupos; inscrição e taxa. Fecha antes da abertura
    // (Brasil × A2, Maracanã, 24/06/2027). Horário DESCONHECIDO (a FIFA publica os horários depois
    // do sorteio de 11/12/2026): valor PROVISÓRIO; preencher com 1h antes do pontapé inicial.
    groupCutoffIso: "2027-06-24T12:00:00-03:00",
    // 2ª fase — bracket do mata-mata, aberto quando as 16 classificadas oficiais estiverem
    // lançadas (fim dos grupos, 08/07/2027). Fecha antes do M49 (10/07/2027, Fortaleza).
    // Horário DESCONHECIDO: valor PROVISÓRIO; preencher com 1h antes do M49 (padrão Copa 2026).
    knockoutCutoffIso: "2027-07-10T12:00:00-03:00",
    // Os dois prazos acima são reescritos por scripts/import_official.mjs quando a FIFA publicar os
    // horários — SÓ para antecipar (docs/DATA_INTAKE.md).
    // Entrada NOVA na janela do mata-mata (sem palpites de grupos): precedente Copa 2026, que
    // aceitou entradas novas na janela das oitavas com os jogos já fechados valendo 0. Mesma taxa.
    // Sinalizado no PR como pergunta ao Eduardo; `false` fecha inscrições na abertura da Copa.
    lateKnockoutEntries: true
  },

  // Mesmos meios de pagamento e mesmo grupo de WhatsApp do bolão 2026 (decisão do Eduardo).
  paymentMethods: {
    CashApp: "$EduardoFerrari",
    Zelle: "914-406-5027",
    Venmo: "Eduardo-Ferrari"
  },
  whatsappGroupName: "Bolão do Ferrari",

  // Persistência DESLIGADA. O app não carrega o cliente Supabase nem o EmailJS (ver index.html
  // e o CSP), então nenhum destes flags pode ser ligado sem um PR que acrescente os scripts.
  emailjs: { enabled: false },
  database: { enabled: false, provider: "none" },

  transparency: {
    disclaimer: "Bolão informal entre amigos. Prévia não publicada: palpites ficam só neste navegador e não valem como inscrição."
  }
};
