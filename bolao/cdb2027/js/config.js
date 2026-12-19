// Copa do Brasil - 2027 — configuração (PRÉVIA NÃO PUBLICADA, INERTE).
//
// Decisão do Eduardo (2026-12-03): "mesmas regras de 2026 ... para todas competições". Todo valor
// de pontuação, taxa e prêmio abaixo é a TRANSCRIÇÃO do CDB2026 (bolao/cdb2026/js/config.js,
// regra "rules-2026-07-13") — audit_scoring.py reprova se qualquer um divergir.
//
// INERTE: sem banco, sem e-mail, sem cliente Supabase/EmailJS na página (CSP connect-src 'self'),
// sem link no seletor de bolões. Os palpites ficam só no localStorage deste navegador.
window.CDB2027_CONFIG = {
  siteVersion: "v0.5.0-preview",
  preview: true,
  appName: "Bolão do Ferrari",
  subtitle: "Copa do Brasil - 2027",
  storeKey: "bolao_cdb2027_preview_state",
  langKey: "bolao_lang",

  entryFee: 5,
  prizes: { first: 0.70, second: 0.20, third: 0.10 },
  scoring: {
    // Por PARTIDA (cada perna), mutuamente exclusivo — igual ao CDB2026.
    match: {
      exact: 10,   // placar exato
      result: 5,   // resultado certo (vitória/empate/derrota), placar não exato
      side: 1,     // gols de um dos lados exatos, quando nem placar nem resultado bateram
    },
    // Por CONFRONTO: acertar o TIME que se classifica (CDB2026 #440: time, não letra do lado).
    tieBonus: 5,
    // Pódio final — não existe 3º lugar na Copa do Brasil.
    bonus: { champion: 30, runnerUp: 20 },
  },
  rules: {
    scoringRuleVersion: "rules-2026-07-13",
    // Empate no prêmio: os empatados dividem a SOMA das posições que ocupam (dez/2026).
    payoutTieRule: "sumPositions",
    // Prazo de cada fase = 1º jogo da fase − 1h (CDB2026). Um prazo manual MAIS CEDO prevalece;
    // o horário do jogo só antecipa, nunca adia (CDB2026 v3.156, lição R3).
    cutoffOffsetMs: 3600000,
    // INSCRIÇÃO TARDIA — espelho do CDB2026 (ver CHANGELOG v0.1.0, "Inscrição tardia"):
    //   - uma entrada nova pode ser criada enquanto houver fase com palpites ABERTOS;
    //   - ela só palpita fases ainda abertas; fases já fechadas valem 0 para ela (sem pontos
    //     retroativos, sem proporcional, mesma taxa);
    //   - o roster congela quando o sorteio das QUARTAS é cadastrado — o mesmo ponto em que o
    //     CDB2026 congelou as inscrições (entryRosterFrozen, 2026-08-07). PENDENTE de confirmação.
    entryRosterFreezeAtPhase: "quartas",
  },
  // Final única: prorrogação × pênaltis. REC 2026 Art. 22 I: empate na 9ª fase vai direto aos
  // pênaltis (sem prorrogação). REC 2027 não publicado -> PENDENTE (decisão do Eduardo). O motor
  // pontua o placar GRAVADO pelo operador (pênaltis nunca entram); se o REC 2027 trouxer
  // prorrogação, falta decidir se o placar do bolão é o de 90 ou de 120 minutos.
  // DECIDIDO pelo Eduardo em 2026-12-18 (todos os bolões 2027 de mata-mata): vale SÓ o placar dos 90
  // minutos (tempo normal com acréscimos); prorrogação e pênaltis não entram no placar, só decidem
  // quem passa. `extraTime` continua PENDENTE porque descreve o REGULAMENTO (se a final terá
  // prorrogação), não o bolão. O motor é neutro: pontua o placar gravado — o operador grava o dos 90.
  finalRule: { extraTime: "PENDENTE", scoreBasis: "90min", penaltiesAfterDraw: true, source: "REC 2026 Art. 22 I (2027 DESCONHECIDO)" },
  // Quando um SORTEIO decidir uma posição, o bolão segue a classificação OFICIAL do organizador
  // (CBF). Decisão do Eduardo, 2026-12-03 (docs/bolao/2027_PLAN.md §0, PR #844).
  drawDecidedPositionRule: "OFFICIAL_CLASSIFICATION",

  // Mesmos meios de pagamento e grupo de 2026 ("grupo e pagamento mesmo").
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

  emailjs: { enabled: false },
  database: { enabled: false, provider: "none" },

  transparency: {
    disclaimer: "Bolão informal entre amigos. Prévia não publicada: palpites ficam só neste navegador e não valem como inscrição."
  }
};
