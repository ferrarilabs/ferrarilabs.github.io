window.BOLAO_CONFIG = {
  siteVersion: "v0.6.0-preview",
  // NÃO PUBLICADO. `preview: true` mostra a faixa "Prévia — nada é registrado" e mantém o app
  // 100% local: sem banco, sem e-mail, sem link no seletor de bolões nem no site.
  preview: true,
  appName: "Bolão do Ferrari",
  subtitle: "Libertadores - 2027",
  storeKey: "bolao_lib_2027_preview_state",
  langKey: "bolao_lang",

  // ── REGRAS (decisão do Eduardo, 2026-12-03: "mesmas regras de 2026 ... para todas competições")
  // INÍCIO DO BOLÃO (decisão do Eduardo, 2026-12-03): "Libertadores: mesma regra da copa do
  // mundo/copa do brasil. Inscrições na fase de grupos, a gente começa na fase de grupos e não pré
  // libertadores." O bolão começa na FASE DE GRUPOS: as fases preliminares (fases 1, 2 e 3 da
  // pré-Libertadores) NÃO fazem parte do bolão — sem palpite, sem pontuação, sem tela.
  // Valores IDÊNTICOS ao mata-mata da Copa do Brasil 2026 (bolao/cdb2026/js/config.js),
  // travados por scripts/audit_scoring.py (check RULES_MATCH_CDB2026). Pontuação COPIADA para
  // js/engine.js — não compartilhada com o CDB2026 (governança: scoring é por app).
  entryFee: 5,
  prizes: { first: 0.70, second: 0.20, third: 0.10 },
  scoring: {
    // Por partida, mutuamente exclusivo (vale para grupos e mata-mata).
    match: {
      exact: 10,   // placar exato
      result: 5,   // resultado certo (vitória/empate/derrota), placar não exato
      side: 1,     // gols de um dos lados exatos (máx. 1 por lado), resultado errado
    },
    // Quem avança no confronto (mata-mata) — pelo TIME previsto, não pela letra A/B.
    tieBonus: 5,
    bonus: { champion: 30, runnerUp: 20 },
    // SEM PRECEDENTE EM 2026 — PROPOSTA, DESLIGADA. Bônus por acertar os classificados de cada
    // grupo (1º/2º). Análogo mais próximo de 2026: "quem avança" (5) do mata-mata. Ligar exige
    // aprovação do Eduardo E um PR que acrescente o formulário (hoje não há UI para este palpite).
    groupQualifier: { enabled: false, perQualifier: 5, exactPosition: 3 },
  },
  rules: {
    // Empate no prêmio: empatados dividem a SOMA das posições que ocupam (dez/2026; mesmo nome
    // da opção no componente compartilhado `bolao/shared/bracket/`).
    payoutTieRule: "sumPositions",
    // Desempate entre participantes = CDB2026 (rankEntriesBy): total → acertou campeão → acertou
    // vice → nº de placares exatos. Persistindo, a posição é dividida.
    rankTiebreak: ["total", "champion", "runnerUp", "exactCount"],
    // Placar que vale na FINAL (jogo único) — DECIDIDO pelo Eduardo em 2026-12-18 (todos os bolões
    // 2027 de mata-mata): SÓ os 90 minutos (tempo normal com acréscimos). Prorrogação e pênaltis não
    // entram no placar; só decidem `advanceSide`. Em 2026 a final teve prorrogação e depois pênaltis.
    // O motor é neutro: o operador grava o placar dos 90 minutos (o leitor ESPN, espnEventToLeg,
    // não devolve placar de jogo que foi à prorrogação sem o detalhe por tempo — ver engine.js).
    singleMatchScoreBasis: "90min",
    // Pênaltis NUNCA entram no placar (regra de 2026): só decidem `advanceSide` quando o agregado
    // (ou o jogo único) empata.
    penaltiesInScore: false,
    // Decisão do Eduardo (2026-12-03, docs/bolao/2027_PLAN.md §0, PR #844): quando um SORTEIO
    // decide uma posição, o bolão segue a classificação OFICIAL do organizador (aqui, a CONMEBOL).
    drawDecidesPosition: "officialClassification",
  },

  // Janelas de palpite (motor em js/engine.js → phaseLifecycle()).
  picks: {
    // Prazo de cada fase = 1º kickoff conhecido da fase − 1h (CDB2026). Um prazo manual MAIS CEDO
    // prevalece; o kickoff só antecipa, nunca adia (lição R3).
    cutoffOffsetMs: 3600000,
    // Sem kickoff oficial a fase NÃO abre (lição R2 / CDB2026 v3.x "palpite não abre sem data").
    requireKickoffToOpen: true,
  },
  knockout: {
    // INFERÊNCIA (regulamento 2026): o sorteio das oitavas fixa o caminho até a final. Com `true`,
    // a chave inteira (oitavas → final) abre de uma vez depois do sorteio e trava no prazo das
    // oitavas (como a Copa 2026). Com `false`, cada fase do mata-mata vira uma fase de confrontos
    // comum, aberta a cada sorteio (modelo do CDB2026). Confirmar no regulamento 2027.
    // A chave NUNCA pode ser palpitada na inscrição: o sorteio das oitavas (CONMEBOL, depois dos
    // grupos) é que define os confrontos. Ela abre só depois do sorteio oficial, para quem JÁ está
    // inscrito (a inscrição fechou antes da rodada 1 dos grupos).
    drawFixesPath: true,
  },

  // Uma entrada / uma taxa para o bolão inteiro (decisão 2026-12-03).
  // Inscrição NA FASE DE GRUPOS (decisão do Eduardo, 2026-12-03 — mesma regra da Copa do Mundo
  // 2026 / Copa do Brasil 2026): abre quando a 1ª rodada dos grupos abre para palpites (sorteio
  // oficial dos grupos registrado + horário oficial) e fecha no prazo dela (1º kickoff da rodada 1
  // − 1h; um prazo manual mais cedo prevalece; o kickoff só antecipa, nunca adia).
  // Espelha o CDB2026 (`entryRosterFrozen`): reabrir palpites de fases seguintes (mata-mata) NUNCA
  // reabre inscrição; quem não palpitar uma fase dentro do prazo faz 0 nela e continua no bolão.
  registration: {
    opensWithPhase: "grupos-1",
    closesWithPhase: "grupos-1",
    closesAt: null,              // prazo manual (opcional) — o mais cedo prevalece
    // Sem entrada tardia: a inscrição fecha antes da rodada 1 dos grupos e não reabre.
    lateEntry: { allowed: false },
  },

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

  // Persistência DESLIGADA. O app não carrega o cliente Supabase nem o EmailJS (ver index.html
  // e o CSP), então nenhum destes flags pode ser ligado sem um PR que acrescente os scripts.
  emailjs: { enabled: false },
  database: { enabled: false, provider: "none" },

  transparency: {
    disclaimer: "Bolão informal entre amigos. Prévia não publicada: palpites ficam só neste navegador e não valem como inscrição."
  }
};
