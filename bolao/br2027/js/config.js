// ─── BR2027 — ESBOÇO NÃO PUBLICADO (v0.1, 2026-12-02) ─────────────────────────────────────
// Cópia do BR2026 v1.140 adaptada para 2027. NÃO PUBLICADO: sem link no seletor dos outros apps,
// robots noindex, banco/e-mail/gateway ao vivo/reportar problema DESLIGADOS, sem workflow/cron.
// Regras (pontuação, prêmio, taxa, prazo) = as do BR2026, PENDENTES DE APROVAÇÃO DO EDUARDO.
// Plano completo: docs/bolao/2027_PLAN.md. Ligar qualquer chave abaixo exige PR próprio aprovado.
window.BR2027_CONFIG = {
  siteVersion: "v0.11",

  /**
   * Reportar problema (Issue #321). DESLIGADO ate a provisao de producao estar completa.
   *
   * A UI so aparece quando isto e `true`. Enquanto o endpoint nao estiver implantado e com todos os
   * segredos no lugar, um botao visivel seria um botao morto -- pior que nao ter botao, porque
   * ensina o participante que reportar nao funciona.
   *
   * Ligar exige commit revisado, depois que os criterios de aceitacao da #321 estiverem verdes.
   */
  reportProblem: {
    // DESLIGADO no BR2027 (não publicado). No BR2026 foi ligado em 2026-08-25 (#321); ligar aqui
    // exige registrar o app em bolao/shared/safety/report_rollout.json e no Worker de intake.
    enabled: false,
    // Endereco do Cloudflare Worker isolado (`ferrarilabs-support-intake`, ADR-021).
    //
    // A decisao de endereco foi tomada em 2026-08-25: `workers.dev`, porque a conta Cloudflare tem
    // `zones = 0` e um subdominio proprio exigiria mover o DNS de `ferrarilabs.com` inteiro. Ver
    // ADR-021 ("Endereco publico").
    //
    // PREENCHER AQUI NAO LIGA NADA. Sao duas chaves independentes, e esta e a mais fraca:
    //   - `enabled: false` (abaixo) -> a UI nao monta, nao ha botao;
    //   - `REPORT_INTAKE_ENABLED != "true"` no Worker -> toda requisicao morre em 503 antes de
    //     tocar qualquer dependencia.
    // O rollback comeca SEMPRE pelo servidor: apagar esta URL so esconde o botao, e um navegador
    // com a pagina em cache continua conseguindo POSTar.
    endpoint: "https://ferrarilabs-support-intake.automotive-dashboard-private-status.workers.dev/",
  },
  appName: "Bolão Brasileirão - 2027",
  storeKey: "bolao_br2027_state",
  entryFee: 5,
  // SHA-256 hash of admin password. Never store plaintext here.
  adminPasswordHash: "2132e264513230629493ac29b4192dbf5c99a203bcbb2b7a01020666fa32156c",
  adminMaxAttempts: 5,
  adminLockMinutes: 15,
  adminSessionMinutes: 30,
  // Cutoff: como no BR2026, freezeSeasonCutoff() congela 1h antes do primeiro jogo real do
  // calendário quando ele carregar; este valor é só o fallback. A 1ª rodada de 2027 é na quarta
  // 27/01/2027 (calendário oficial CBF 2027); os HORÁRIOS ainda são PENDENTES (tabela detalhada
  // não publicada), por isso o fallback é conservador: meio-dia de Brasília do dia da 1ª rodada.
  // Trocar pelo kickoff oficial − 1h quando a CBF publicar. Proposta: palpites fecham antes da 1ª
  // rodada, temporada inteira (ver docs/bolao/2027_PLAN.md) — PENDENTE DE APROVAÇÃO DO EDUARDO.
  // Quando a CBF publicar: `scripts/import_official.py` reescreve SÓ esta linha, e só para antecipar.
  cutoffIso: "2027-01-27T12:00:00-03:00",
  adminEmail: "emferrari@gmail.com",
  paymentMethods: {
    CashApp: "$EduardoFerrari",
    Zelle: "914-406-5027",
    Venmo: "Eduardo-Ferrari"
  },
  paymentLinks: {
    CashApp: "https://cash.app/$EduardoFerrari",
    Zelle: "",
    Venmo: "https://venmo.com/u/Eduardo-Ferrari"
  },
  // PIX (decisão do organizador, 2026-12-18: meios = Zelle, Venmo, CashApp e Pix). NÃO existe chave
  // Pix pública: a chave das loterias é um CPF guardado como segredo e NUNCA entra neste repositório.
  // Vazio = a linha do Pix em "Como pagar" diz para pedir a chave ao organizador. Para publicar uma
  // chave, use só uma chave ALEATÓRIA (EVP) fornecida pelo organizador — nunca CPF/telefone/e-mail.
  PIX: "",
  // Mesmo grupo da Copa do Mundo (bolao/js/config.js) — reaproveitado, não é um grupo novo.
  whatsappGroup: {
    name: "Bolão do Ferrari",
    link: "https://chat.whatsapp.com/JF7lLG6HNjLIvC8p3Z8EVi?mode=gi_t",
    qrImage: "assets/whatsapp-group-qr.png"
  },
  zelle: {
    qrImage: "assets/zelle-qr.png"
  },
  prizes: { first: 0.70, second: 0.20, third: 0.10 },
  scoring: {
    // G4 exact position points (index 0-3 = 1st to 4th)
    g4Exact: [30, 20, 15, 15],
    // Points for being in G4 but wrong position
    g4Group: 10,
    // Z4 exact position points (same for all 4)
    z4Exact: 12,
    // Points for being in Z4 but wrong position
    z4Group: 8,
    // Sul-Americana: points for any pick that lands in positions 7-12
    sa6Hit: 8,
  },
  emailjs: {
    // DESLIGADO até a publicação aprovada (nenhum comprovante sai deste esboço).
    enabled: false,
    publicKey: "GBZFujsJBET6modve",
    serviceId: "service_o4hyzxr",
    participantTemplateId: "template_xq7yzzb",
    adminTemplateId: "template_4sgp5r9",
    limitRateMs: 30000
  },
  database: {
    // REQUIRES the RLS policies on bolao_state to allow id='br2026' (they only allowed
    // id='main' until 2026-07-13) — see docs/bolao/DATABASE_SETUP_SUPABASE.md "Múltiplos apps
    // na mesma tabela". Until that SQL is run in Supabase, every read/write here silently no-ops
    // (RLS rejects it, the local-first fallback swallows the error) — enabled:true alone is not
    // enough to actually sync.
    // BR2027: DESLIGADO. A linha `br2027` não existe no banco; criá-la é passo de publicação,
    // aprovado à parte (docs/bolao/2027_PLAN.md, "Banco/estado"). Nenhuma migração neste PR.
    enabled: false,
    provider: "supabase",
    url: "https://cmhqkkfczotdnssupkni.supabase.co",
    anonKey: "sb_publishable_9eJsJzMcROuj9SFOMVUTvA_mWVz0fG5",
    // LEITURA: projecao publica, SEM participantEmail/payerName/paymentMethod/paymentTo.
    // O navegador deixou de receber PII (F10, 2026-08-10). A tabela crua `bolao_state` continua
    // existindo, mas este app nao a le mais.
    // READ_CUTOVER (2026-08-13). A leitura sai de `bolao_state_public` (projecao por SUBTRACAO
    // sobre o documento legado) e passa para `bolao_state_normalized_public`, montada a partir de
    // bolao.* campo a campo. O documento e equivalente folha a folha — 0 BUG, 0 UNKNOWN nos tres
    // produtos — e a superficie nova NAO publica `auditLog` nem `entries[].diagnostics`, que hoje
    // vazam ip/userAgent para qualquer um com a anon key.
    //
    // A ESCRITA NAO MUDOU. `table` continua sendo o documento legado e continua sendo a
    // autoridade; o modelo normalizado recebe espelhos atomicos na mesma transacao. Reverter e
    // trocar esta linha de volta.
    readTable: "bolao_state_normalized_public",
    // ESCRITA: nao existe mais tabela de escrita. Toda mutacao passa por RPC estreita (N22).
    // `submit_entry` e a unica chamavel pelo navegador; as de operador vivem em script.
    table: "bolao_state_public",
    stateId: "br2027",
    localFallback: true
  },
  // ─── LIVE DATA PLANE V2 ─────────────────────────────────────────────────────────────────
  // Gateway próprio do Ferrari Labs. O navegador fala SÓ com ele — nunca com a ESPN.
  // `enabled:false` derruba para o snapshot commitado sem tocar em código (rollback de 1 linha).
  liveGateway: {
    // BR2027: DESLIGADO — o gateway ainda não conhece a competição `br2027`.
    enabled: false,
    url: "https://cmhqkkfczotdnssupkni.supabase.co/functions/v1/live-football",
    competition: "br2027",
  },

  espn: {
    leagueSlug: "bra.1",
    season: 2027,
    // Snapshots NORMALIZADOS gerados server-side (bolao/shared/scripts/espn_provider.py +
    // scripts/sync_espn.py) e versionados no repo. Mesma origem da página: o navegador nunca chama
    // a ESPN direto — era este `standingsUrl` que a produção não conseguia buscar por CORS, e por
    // isso as barras de probabilidade desapareciam. As URLs reais da ESPN vivem agora só no
    // sync_espn.py deste app.
    //
    // scoreboardUrl e scheduleUrl apontam para o MESMO arquivo de propósito: o snapshot já cobre a
    // temporada inteira, que é o que a antiga scheduleUrl (dates=...&limit=500) buscava.
    standingsUrl: "data/espn-standings-normalized.json",
    scoreboardUrl: "data/espn-normalized.json",
    scheduleUrl: "data/espn-normalized.json",
    // Issue #381: 60s fazia o gol esperar mais um minuto DEPOIS de já estar no cache. Com o
    // produtor observando a cada 15s, ler a cada 15s é o que transforma escrita rápida em tela
    // rápida. O gateway serve do cache (TTL de 15s), então ler mais não bate mais na ESPN.
    pollIntervalMs: 15000,
  },
  transparency: {
    disclaimer: "Bolão informal entre amigos. Comprovantes individuais e backups servem como evidência. Sem responsabilidade por dados externos, APIs ou falhas de terceiros."
  }
};
