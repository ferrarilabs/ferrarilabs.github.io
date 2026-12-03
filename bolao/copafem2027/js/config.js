window.BOLAO_CONFIG = {
  siteVersion: "v0.1.0-preview",
  // NÃO PUBLICADO. `preview: true` mostra a faixa "Prévia — nada é registrado" e mantém o app
  // 100% local: sem banco, sem e-mail, sem link no seletor de bolões nem no site.
  preview: true,
  appName: "Bolão do Ferrari",
  subtitle: "Copa do Mundo Feminina - 2027",
  storeKey: "bolao_copafem_2027_preview_state",
  langKey: "bolao_lang",

  // ── REGRAS — PENDENTE DE APROVAÇÃO DO EDUARDO ──────────────────────────────────────────
  // Valores propostos IDÊNTICOS ao bolão da Copa do Mundo 2026 (bolao/copa2026/js/config.js):
  // US$ 5 por entrada, 70/20/10, placar exato 10, quem avança 5, gols de um time 1, bônus
  // campeã 25 / vice 15 / 3º 10 / 4º 5, desempate placares exatos -> acertos de pódio.
  // Nada aqui movimenta dinheiro enquanto `preview` for true.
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
  rules: {
    // "slot" = regra da Copa 2026: cada jogo do seu bracket é comparado com o jogo REAL daquele
    // número (lado A/B), e o time real "herda" a posição. "team" = só pontua se o time certo
    // avançar (opção para o modo groupPicks). Ver bolao/shared/bracket/README.md.
    advanceRule: "slot",
    pickMode: "score",
    // Empate no pódio. "copa2026" (proposta = Copa 2026): o grupo empatado divide só o prêmio da
    // posição que ocupa e a posição seguinte fica sem dono (1,1,3 -> o 2º prêmio não é pago).
    // "sumPositions" (decisão do Eduardo para o CDB2026 em 2026-12-02, que chamou a regra da Copa
    // de defeito): os empatados dividem a SOMA das posições que ocupam. DECISÃO PENDENTE.
    payoutTieRule: "copa2026"
  },
  bracket: {
    // "official": as 16 classificadas reais semeiam o bracket (como a Copa 2026, que abriu os
    //             palpites com os times reais do mata-mata). Padrão proposto.
    // "groupPicks": o participante escolhe 1º e 2º de cada grupo antes da Copa e o bracket sai
    //             dessas escolhas. Disponível, desligado — ver CHANGELOG (decisão do Eduardo).
    seedMode: "official"
  },
  // PENDENTE: horário do M49 (10/07/2027, Fortaleza) ainda não publicado pela FIFA. A Copa 2026
  // fechava 1h antes do primeiro jogo do mata-mata; ajustar quando a FIFA divulgar o horário.
  cutoffIso: "2027-07-10T12:00:00-03:00",
  cutoffLabel: "Oitavas — prazo provisório: 10 jul 2027 (antes do M49)",

  paymentMethods: {
    CashApp: "$EduardoFerrari",
    Zelle: "914-406-5027",
    Venmo: "Eduardo-Ferrari"
  },

  // Persistência DESLIGADA. O app não carrega o cliente Supabase nem o EmailJS (ver index.html
  // e o CSP), então nenhum destes flags pode ser ligado sem um PR que acrescente os scripts.
  emailjs: { enabled: false },
  database: { enabled: false, provider: "none" },

  transparency: {
    disclaimer: "Bolão informal entre amigos. Prévia não publicada: palpites ficam só neste navegador e não valem como inscrição."
  }
};
