// Copa do Brasil - 2027 — ESTRUTURA da competição (PRÉVIA NÃO PUBLICADA).
//
// Mesmo princípio do CDB2026 (bolao/cdb2026/js/data.js): aqui só fica o que o REGULAMENTO define
// antes de a bola rolar — fases, formato de cada uma, ordem, datas do calendário oficial e quais
// fases têm o caminho fixado por um mesmo sorteio. QUEM joga contra QUEM nunca fica aqui: os
// confrontos vivem no estado (`state.ties`), cadastrados pelo operador depois de cada sorteio
// oficial da CBF (`registerDraw` em js/engine.js). Nenhum confronto é inventado no código.
//
// Legenda (regra do repo): FATO = a fonte diz; INFERÊNCIA = leitura razoável, não confirmada;
// DESCONHECIDO = ainda não publicado. Fontes no fim do arquivo (`sources`).
//
// ONDE PREENCHER quando a CBF publicar o Regulamento Específico 2027 (REC 2027):
//   1. `phases[].expectedTies` e `phases[].drawRule` (hoje = REC 2026, INFERÊNCIA para 2027);
//   2. `blocks[]` (quais fases um mesmo sorteio fixa — hoje = REC 2026 Art. 14–16 e 20);
//   3. `phases[].dates` se a CBF mudar o calendário (hoje = calendário 2027, FATO);
//   4. `finalRule` em js/config.js (prorrogação × pênaltis na final única — PENDENTE).
//
// SORTEIOS E HORÁRIOS de cada fase (quando a CBF publicar): `scripts/import_official.mjs --phase <fase>`
// lê a página da CBF salva ou o contrato oficial, valida com o motor e grava data/official/<fase>.json
// para o admin cadastrar — contrato e runbook em docs/DATA_INTAKE.md.
window.CDB2027_DATA = {
  competition: "Copa do Brasil - 2027",
  // INFERÊNCIA/CONFLITO: o REC 2026 tem 126 clubes; o plano 2027 (docs/bolao/2027_PLAN.md §1.2)
  // cita 128 clubes pela notícia do calendário 2027 da CBF [CBF-CAL]. Nada no app depende deste
  // número — os confrontos são cadastrados pelo operador. Conferir no REC 2027.
  clubsExpected: { value: 126, status: "INFERÊNCIA", note: "REC 2026 = 126; CBF-CAL 2027 cita 128 — conferir no REC 2027" },

  // 9 fases. `shape` é a forma de CADA confronto da fase e é a ÚNICA fonte do formato:
  //   "single"  -> um jogo, perna "single" (lição R1: jogo único é forma de primeira classe);
  //   "two_leg" -> ida ("first", mando do lado A) e volta ("second", mando do lado B).
  // O operador NUNCA escolhe a forma ao cadastrar um confronto: ela sai daqui (engine.registerDraw).
  //
  // drawRule = o que decide um confronto empatado (REC 2026 Art. 22, FATO para 2026):
  //   "penalties" -> 1ª–4ª fase e final: empate no jogo único vai direto aos pênaltis (sem
  //                  prorrogação); 5ª fase–semifinal: agregado (sem gol fora), depois pênaltis.
  //   "advantage" -> o lado `advantageSide` do confronto avança com empate (regra antiga das fases
  //                  iniciais, ANTERIOR a 2026; NÃO vale no REC 2026). Mantida só como opção de
  //                  dado caso o REC 2027 a traga de volta — o motor e a auditoria já a entendem.
  // Para 2027 todas são INFERÊNCIA (REC 2027 não publicado).
  phases: [
    { id: "fase-1",    order: 1, name: "1ª Fase",          shape: "single",  block: "inicial",
      dates: ["2027-01-06"], expectedTies: 20, drawRule: "penalties",
      status: "datas FATO [CBF-PDF]; 40 clubes / 20 confrontos em jogo único FATO [CBF-CDB27] (sorteio eletrônico regionalizado de 10/12/2026; REC 2026 previa 14)" },
    { id: "fase-2",    order: 2, name: "2ª Fase",          shape: "single",  block: "inicial",
      dates: ["2027-01-27"], expectedTies: 44, drawRule: "penalties", status: "datas FATO [CBF-PDF]; formato INFERÊNCIA (REC 2026 Art. 12)" },
    { id: "fase-3",    order: 3, name: "3ª Fase",          shape: "single",  block: "inicial",
      dates: ["2027-02-03"], expectedTies: 24, drawRule: "penalties", status: "datas FATO [CBF-PDF]; formato INFERÊNCIA (REC 2026 Art. 12)" },
    { id: "fase-4",    order: 4, name: "4ª Fase",          shape: "single",  block: "inicial",
      dates: ["2027-02-10"], expectedTies: 12, drawRule: "penalties", status: "datas FATO [CBF-PDF]; formato INFERÊNCIA (REC 2026 Art. 12)" },
    { id: "fase-5",    order: 5, name: "5ª Fase",          shape: "two_leg", block: "fase-5",
      dates: ["2027-02-24", "2027-03-03", "2027-03-17", "2027-04-21"], expectedTies: 16, drawRule: "penalties",
      windows: [["2027-02-24", "2027-03-03"], ["2027-03-17", "2027-04-21"]],
      status: "datas e ida/volta FATO [CBF-PDF]; janela 2 = clubes na Recopa/Libertadores fase 2 (nota 9)" },
    { id: "oitavas",   order: 6, name: "Oitavas de Final", shape: "two_leg", block: "oitavas",
      dates: ["2027-05-12", "2027-06-02", "2027-06-20", "2027-06-23"], expectedTies: 8, drawRule: "penalties",
      windows: [["2027-05-12", "2027-06-02"], ["2027-06-20", "2027-06-23"]],
      status: "datas e ida/volta FATO [CBF-PDF]; janela 1 = clubes com estádio cedido à Copa Feminina (nota 10)" },
    { id: "quartas",   order: 7, name: "Quartas de Final", shape: "two_leg", block: "caminho-final",
      dates: ["2027-08-22", "2027-08-29"], expectedTies: 4, drawRule: "penalties", status: "FATO [CBF-PDF]" },
    { id: "semifinal", order: 8, name: "Semifinal",        shape: "two_leg", block: "caminho-final",
      dates: ["2027-10-31", "2027-11-07"], expectedTies: 2, drawRule: "penalties", status: "FATO [CBF-PDF]" },
    { id: "final",     order: 9, name: "Final",            shape: "single",  block: "caminho-final",
      dates: ["2027-12-05"], expectedTies: 1, drawRule: "penalties",
      status: "data e jogo único FATO [CBF-PDF] (\"Final Única\"); sede DESCONHECIDA; prorrogação × pênaltis PENDENTE (ver finalRule em config.js)" },
  ],

  // Blocos de chave: fases cujo caminho um MESMO sorteio fixa. Quando o sorteio que abre um bloco é
  // cadastrado (com os lados das fases seguintes como "vencedor do confronto X"), a chave daquele
  // bloco inteiro abre de uma vez na UI (Opção A do docs/bolao/2027_PLAN.md §3.3). Cada FASE
  // continua fechando no seu próprio prazo.
  //
  // INFERÊNCIA para 2027, a partir do REC 2026:
  //   inicial       — Art. 13: a 1ª fase é pareada pelo RNC; Art. 14–16 e Anexo B: o sorteio da
  //                   2ª fase fixa o chaveamento e os mandos da 3ª e da 4ª; em 2026 esse sorteio
  //                   (28/01/2026) foi antes da 1ª fase (18–19/02), com as vagas "Venc. 1ª fase"
  //                   nos potes da 2ª.
  //   fase-5        — Art. 17: sorteio público próprio (Série A entra aqui).
  //   oitavas       — Art. 18: sorteio próprio, os 16 podem se enfrentar.
  //   caminho-final — Art. 19–20: o sorteio da 7ª fase (quartas) fixa o chaveamento da 8ª e 9ª.
  // Se o REC 2027 sortear uma fase separadamente, o operador cadastra os lados dela como CLUBES
  // (não como "vencedor de"), e a chave daquela fase simplesmente não herda palpites anteriores —
  // nada no código muda.
  blocks: [
    { id: "inicial",       phases: ["fase-1", "fase-2", "fase-3", "fase-4"], source: "REC 2026 Art. 13–16, Anexo B" },
    { id: "fase-5",        phases: ["fase-5"],                                source: "REC 2026 Art. 17" },
    { id: "oitavas",       phases: ["oitavas"],                               source: "REC 2026 Art. 18" },
    { id: "caminho-final", phases: ["quartas", "semifinal", "final"],         source: "REC 2026 Art. 19–20" },
  ],

  // Datas dos sorteios 2027: DESCONHECIDO (nenhuma publicada em 2026-12-03). Preencher aqui só
  // para exibição; a abertura dos palpites NÃO depende deste campo (depende do sorteio cadastrado).
  drawDates: {},

  // Escudos: vazio de propósito. O app mostra o nome do clube; 126 clubes cadastrados pelo operador.
  teamLogos: {},

  sources: {
    "CBF-PDF": "https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/Calendario_do_Futebol_do_Brasil_2027_Masculino_Profissional_72d490f3c6.pdf",
    "CBF-CAL": "https://www.cbf.com.br/futebol-brasileiro/noticias/campeonato-brasileiro/a/cbf-oficializa-calendario-do-futebol-profissional-masculino-de-2027",
    "CBF-CDB27": "https://www.cbf.com.br/futebol-brasileiro/tabelas/copa-do-brasil/profissional/2027",
    "REC-2026": "https://stcbfsiteprdimgbrs.blob.core.windows.net/img-site/cdn/REC_Copa_do_Brasil_2026_66989a5426.pdf",
    "PLANO-2027": "docs/bolao/2027_PLAN.md §1.2 (branch feat/2027-scaffold-research, PR #839)",
  },
  updatedLabel: "Estrutura conferida em 2026-12-03 (REC 2026 + calendário CBF 2027). REC 2027: DESCONHECIDO.",
};
