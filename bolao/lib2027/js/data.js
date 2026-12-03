/*
 * Libertadores - 2027 (CONMEBOL Libertadores 2027) — dados do torneio.
 *
 * STATUS (pesquisa 2026-12-03). Legenda: FATO = a fonte diz; INFERÊNCIA = leitura razoável, não
 * confirmada; DESCONHECIDO = ainda não anunciado. Nada aqui inventa confronto: os confrontos de
 * cada fase são REGISTRADOS PELO OPERADOR depois de cada sorteio oficial (admin → "Registrar
 * sorteio"), como no CDB2026. Este arquivo traz só o que é estrutural e o que já é público.
 *
 * COMO PREENCHER (fill-in path, na ordem do calendário)
 *   AUTOMATIZADO: `node bolao/lib2027/scripts/import_official.mjs --source official <conmebol.json>`
 *   valida (com este motor) e grava as vagas aqui e o JSON de cada sorteio em data/official/ —
 *   contrato e runbook em bolao/lib2027/docs/DATA_INTAKE.md. Os passos abaixo continuam valendo.
 *   1. Sorteio das fases preliminares (DESCONHECIDO; em 2026 foi 18/12/2025, um sorteio só para as
 *      fases 1, 2 e 3): registrar `fase-1` (3 confrontos E1–E3) e `fase-2` (8 confrontos C1–C8,
 *      com os vencedores da fase 1 como "W:E1"…) pelo admin, com kickoff de cada perna. A fase 3
 *      não tem sorteio em 2026 (C1×C8, C2×C7, C3×C6, C4×C5) — `prelimThirdStage` abaixo
 *      (INFERÊNCIA para 2027 até o regulamento sair).
 *   2. Preencher `qualified[].club` dos `null` quando as ligas nacionais terminarem (ver `status`).
 *   3. Sorteio dos grupos (FATO: 17/03/2027): registrar os 8 grupos e os 96 jogos (6 rodadas) com
 *      kickoff oficial. As rodadas são as fases `grupos-1`…`grupos-6`.
 *   4. Sorteio das oitavas (FATO: 02/06/2027): registrar O1–O8 e a chave (`knockoutTopology`, se o
 *      sorteio fixar outro desenho) — a chave inteira até a final abre de uma vez (INFERÊNCIA:
 *      em 2026 "the bracket was decided based on the round of 16 draw"; confirmar no regulamento).
 *   5. Final (FATO: sáb 27/11/2027, jogo ÚNICO; sede DESCONHECIDA): kickoff quando publicado.
 *
 * CLUBES: casados SEMPRE pelo id do provedor (ESPN), nunca pelo nome (há dois "Nacional" e duas
 * "Universidad Católica" na América do Sul). `clubs[id].name` é o nome de exibição em pt-BR.
 * Ids conferidos em 2026-12-03 contra a API pública da ESPN (somente leitura):
 *   https://site.api.espn.com/apis/site/v2/sports/soccer/conmebol.libertadores/teams  (slug FATO)
 *   e /arg.1, /bra.1, /chi.1, /col.1, /ecu.1, /par.1, /per.1, /uru.1, /ven.1, /bol.1 /teams.
 *
 * Fontes (acessadas em 2026-12-03):
 *   [CONMEBOL-CAL] CONMEBOL, "Calendario de la CONMEBOL Libertadores, CONMEBOL Sudamericana y
 *     CONMEBOL Recopa 2027" (25/08/2026; tabela oficial em imagem, aprovada pelo Conselho):
 *     https://www.conmebol.com/noticias/calendario-de-la-conmebol-libertadores-conmebol-sudamericana-y-conmebol-recopa-2027/
 *   [CONMEBOL-27] CONMEBOL, "Teams qualified for the CONMEBOL Libertadores 2027" (22/11/2026):
 *     https://gol.conmebol.com/libertadores/en/news/equipos-clasificados-la-conmebol-libertadores-2027
 *   [WIKI-27] https://en.wikipedia.org/wiki/2027_Copa_Libertadores (vagas por fase de entrada)
 *   [WIKI-26] https://en.wikipedia.org/wiki/2026_Copa_Libertadores (formato/regulamento de 2026)
 *   [DIARIODECUYO] https://www.diariodecuyo.com.ar/pasion-deportiva/conmebol-confirmo-el-calendario-2027-todas-las-fechas-la-libertadores-sudamericana-y-recopa-n6581322
 *   [617] https://617.news/copa-libertadores-2027-calendario-fechas-conmebol/
 */
window.BOLAO_DATA = {
  updatedLabel: "Dados de 03/12/2026 — sorteio das fases preliminares ainda não anunciado.",

  provider: {
    // FATO: a API pública da ESPN responde neste slug (temporada 2026, 44 clubes, final
    // Palmeiras × Estudiantes em 28/11/2026). Conferido somente leitura em 2026-12-03.
    espnLeague: "conmebol.libertadores",
    matchBy: "espnTeamId",
  },

  format: {
    // FATO [WIKI-27]/[CONMEBOL-27]: 47 clubes; 28 direto nos grupos, 13 na fase 2, 6 na fase 1;
    // 4 vencedores da fase 3 completam os 32 dos grupos.
    clubs: 47, groups: 8, perGroup: 4, groupRounds: 6,
    // FATO [WIKI-26] (regulamento 2026; 2027 = INFERÊNCIA até o regulamento sair): preliminares,
    // oitavas, quartas e semi em ida e volta; empate no agregado vai DIRETO aos pênaltis.
    twoLegTiebreak: "penalties",
    // FATO [WIKI-26] para 2026: final empatada tinha prorrogação e depois pênaltis.
    // PENDENTE para 2027 (regulamento não publicado) — ver CONFIG.rules.singleMatchScoreBasis.
    finalTiebreak2026: "extraTimeThenPenalties",
  },

  // Fases do bolão, na ordem do calendário. `format`: TWO_LEG | SINGLE_MATCH | GROUP_ROUND.
  // `expected`: número de confrontos (ou jogos, na rodada de grupos) que o sorteio tem de registrar.
  // `weeks`: semanas oficiais [CONMEBOL-CAL] (a tabela traz a quarta-feira de cada semana; o dia
  // exato de cada jogo sai com a tabela detalhada — kickoff é registrado pelo operador).
  phases: [
    { id: "fase-1", stage: "prelim", format: "TWO_LEG", expected: 3, tieIds: ["E1", "E2", "E3"],
      weeks: ["2027-02-03", "2027-02-10"], status: "FATO" },
    { id: "fase-2", stage: "prelim", format: "TWO_LEG", expected: 8, tieIds: ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"],
      weeks: ["2027-02-17", "2027-02-24"], status: "FATO" },
    { id: "fase-3", stage: "prelim", format: "TWO_LEG", expected: 4, tieIds: ["T1", "T2", "T3", "T4"],
      weeks: ["2027-03-03", "2027-03-10"], status: "FATO" },
    { id: "grupos-1", stage: "groups", format: "GROUP_ROUND", round: 1, expected: 16, weeks: ["2027-04-07"], status: "FATO" },
    { id: "grupos-2", stage: "groups", format: "GROUP_ROUND", round: 2, expected: 16, weeks: ["2027-04-14"], status: "FATO" },
    { id: "grupos-3", stage: "groups", format: "GROUP_ROUND", round: 3, expected: 16, weeks: ["2027-04-28"], status: "FATO" },
    { id: "grupos-4", stage: "groups", format: "GROUP_ROUND", round: 4, expected: 16, weeks: ["2027-05-05"], status: "FATO" },
    { id: "grupos-5", stage: "groups", format: "GROUP_ROUND", round: 5, expected: 16, weeks: ["2027-05-19"], status: "FATO" },
    { id: "grupos-6", stage: "groups", format: "GROUP_ROUND", round: 6, expected: 16, weeks: ["2027-05-26"], status: "FATO" },
    { id: "oitavas", stage: "knockout", format: "TWO_LEG", bracketRound: "R16", expected: 8,
      tieIds: ["O1", "O2", "O3", "O4", "O5", "O6", "O7", "O8"], weeks: ["2027-08-11", "2027-08-18"], status: "FATO" },
    { id: "quartas", stage: "knockout", format: "TWO_LEG", bracketRound: "QF", expected: 4,
      tieIds: ["Q1", "Q2", "Q3", "Q4"], weeks: ["2027-09-08", "2027-09-15"], status: "FATO" },
    { id: "semifinal", stage: "knockout", format: "TWO_LEG", bracketRound: "SF", expected: 2,
      tieIds: ["S1", "S2"], weeks: ["2027-10-13", "2027-10-20"], status: "FATO" },
    // R1 (lição da final do CDB2026): a final é JOGO ÚNICO de ponta a ponta — o confronto só
    // tem `legs.single`. Criar com "first"/"second" é recusado pelo motor (createTie/saveLegResult).
    { id: "final", stage: "knockout", format: "SINGLE_MATCH", bracketRound: "F", expected: 1,
      tieIds: ["F"], weeks: ["2027-11-27"], status: "FATO" },
  ],

  draws: {
    prelim:  { date: null, status: "DESCONHECIDO", note: "Em 2026: 18/12/2025, sede da CONMEBOL (Luque), um sorteio para as fases 1–3 [WIKI-26]." },
    groups:  { date: "2027-03-17", status: "FATO", source: "CONMEBOL-CAL" },
    knockout:{ date: "2027-06-02", status: "FATO", source: "CONMEBOL-CAL" },
  },
  finalVenue: { status: "DESCONHECIDO", note: "Candidatas na imprensa: Barranquilla, Brasília, La Plata, Assunção." },

  // Fase 3 sem sorteio (FATO para 2026 [WIKI-26]: C1×C8, C2×C7, C3×C6, C4×C5; o melhor ranqueado
  // manda a volta). INFERÊNCIA para 2027.
  prelimThirdStage: {
    status: "INFERÊNCIA",
    ties: { T1: ["W:C1", "W:C8"], T2: ["W:C2", "W:C7"], T3: ["W:C3", "W:C6"], T4: ["W:C4", "W:C5"] },
  },

  // Chave do mata-mata depois do sorteio das oitavas. O DESENHO real sai do sorteio de 02/06/2027
  // (INFERÊNCIA: como em 2026, o sorteio das oitavas fixa o caminho até a final). Este é o desenho
  // PADRÃO até o operador registrar o oficial (admin → sorteio das oitavas → `topology`).
  knockoutTopology: {
    status: "INFERÊNCIA",
    Q1: ["W:O1", "W:O2"], Q2: ["W:O3", "W:O4"], Q3: ["W:O5", "W:O6"], Q4: ["W:O7", "W:O8"],
    S1: ["W:Q1", "W:Q2"], S2: ["W:Q3", "W:Q4"],
    F:  ["W:S1", "W:S2"],
  },

  countries: {
    ARG: { name: "Argentina", flag: "🇦🇷" }, BOL: { name: "Bolívia", flag: "🇧🇴" },
    BRA: { name: "Brasil", flag: "🇧🇷" }, CHI: { name: "Chile", flag: "🇨🇱" },
    COL: { name: "Colômbia", flag: "🇨🇴" }, ECU: { name: "Equador", flag: "🇪🇨" },
    PAR: { name: "Paraguai", flag: "🇵🇾" }, PER: { name: "Peru", flag: "🇵🇪" },
    URU: { name: "Uruguai", flag: "🇺🇾" }, VEN: { name: "Venezuela", flag: "🇻🇪" },
  },

  // Catálogo de clubes: chave = id ESPN. Inclui os classificados confirmados e os candidatos das
  // vagas ainda abertas (as ligas nacionais terminam em dezembro). `name` = exibição pt-BR;
  // `espnName` = displayName da ESPN (só referência — o casamento é pelo id).
  clubs: {
    // Brasil
    "2029": { name: "Palmeiras", country: "BRA", espnName: "Palmeiras", strength: 88 },
    "819":  { name: "Flamengo", country: "BRA", espnName: "Flamengo", strength: 89 },
    "2022": { name: "Cruzeiro", country: "BRA", espnName: "Cruzeiro", strength: 82 },
    "3445": { name: "Fluminense", country: "BRA", espnName: "Fluminense", strength: 80 },
    "9967": { name: "Bahia", country: "BRA", espnName: "Bahia", strength: 77 },
    "6273": { name: "Grêmio", country: "BRA", espnName: "Grêmio", strength: 76 },
    "3458": { name: "Athletico-PR", country: "BRA", espnName: "Athletico-PR", strength: 76 },
    "2674": { name: "Santos", country: "BRA", espnName: "Santos", strength: 75 },
    // Argentina
    "5":    { name: "Boca Juniors", country: "ARG", espnName: "Boca Juniors", strength: 84 },
    "4":    { name: "Belgrano", country: "ARG", espnName: "Belgrano (Córdoba)", strength: 72 },
    "3":    { name: "Argentinos Juniors", country: "ARG", espnName: "Argentinos Juniors", strength: 74 },
    "17":   { name: "Rosario Central", country: "ARG", espnName: "Rosario Central", strength: 75 },
    "9744": { name: "Independiente Rivadavia", country: "ARG", espnName: "Independiente Rivadavia", strength: 70 },
    "7764": { name: "Platense", country: "ARG", espnName: "Platense", strength: 70 },
    // Bolívia
    "2681": { name: "Bolívar", country: "BOL", espnName: "Bolívar", strength: 68 },
    "19425":{ name: "Always Ready", country: "BOL", espnName: "Always Ready", strength: 64 },
    "2687": { name: "The Strongest", country: "BOL", espnName: "The Strongest", strength: 63 },
    // Chile
    "2688": { name: "Colo-Colo", country: "CHI", espnName: "Colo Colo", strength: 72 },
    "4139": { name: "Universidad de Chile", country: "CHI", espnName: "Universidad de Chile", strength: 71 },
    "8186": { name: "Coquimbo Unido", country: "CHI", espnName: "Coquimbo Unido", strength: 66 },
    // Colômbia
    "4815": { name: "Junior Barranquilla", country: "COL", espnName: "Atlético Junior", strength: 70 },
    "5264": { name: "Atlético Nacional", country: "COL", espnName: "Atlético Nacional", strength: 72 },
    // Equador
    "17086":{ name: "Independiente del Valle", country: "ECU", espnName: "Independiente del Valle", strength: 76 },
    "18439":{ name: "Macará", country: "ECU", espnName: "Macará", strength: 63 },
    "9283": { name: "Universidad Católica (EQU)", country: "ECU", espnName: "Universidad Católica (Quito)", strength: 64 },
    // Paraguai
    "2675": { name: "Olimpia", country: "PAR", espnName: "Club Olimpia", strength: 70 },
    "5584": { name: "Nacional (PAR)", country: "PAR", espnName: "Nacional Asunción", strength: 63 },
    "2670": { name: "Libertad", country: "PAR", espnName: "Libertad", strength: 70 },
    "22517":{ name: "Recoleta", country: "PAR", espnName: "Deportivo Recoleta", strength: 58 },
    // Peru
    "2680": { name: "Alianza Lima", country: "PER", espnName: "Alianza Lima", strength: 67 },
    "2685": { name: "Universitario", country: "PER", espnName: "Universitario", strength: 67 },
    "7312": { name: "Melgar", country: "PER", espnName: "Melgar", strength: 62 },
    "10318":{ name: "Sport Huancayo", country: "PER", espnName: "Sport Huancayo", strength: 58 },
    // Uruguai
    "2683": { name: "Peñarol", country: "URU", espnName: "Peñarol", strength: 74 },
    "5492": { name: "Liverpool (URU)", country: "URU", espnName: "Liverpool", strength: 64 },
    "19002":{ name: "Montevideo City Torque", country: "URU", espnName: "Montevideo City Torque", strength: 60 },
    // Venezuela
    "6037": { name: "Carabobo", country: "VEN", espnName: "Carabobo", strength: 60 },
    "13481":{ name: "Metropolitanos", country: "VEN", espnName: "Metropolitanos", strength: 57 },
    "4818": { name: "Deportivo Táchira", country: "VEN", espnName: "Deportivo Táchira", strength: 60 },
    "17090":{ name: "Deportivo La Guaira", country: "VEN", espnName: "Deportivo La Guaira", strength: 57 },
  },

  // Vagas por associação. `club: null` = vaga aberta (fill-in quando a liga terminar).
  // `status` vale para o CLUBE na vaga; a FASE de entrada vem de [WIKI-27] e é INFERÊNCIA até a
  // CONMEBOL publicar a lista oficial por fase (a lista oficial de 22/11 só nomeia os clubes).
  qualified: [
    { slot: "BRA-TH", club: "2029", entry: "grupos", status: "FATO", how: "Campeão da Libertadores 2026" },
    { slot: "BRA-1",  club: "819",  entry: "grupos", status: "FATO", how: "Campeão brasileiro 2026" },
    { slot: "BRA-2",  club: "2022", entry: "grupos", status: "FATO", how: "3º no Brasileirão 2026" },
    { slot: "BRA-3",  club: "3445", entry: "grupos", status: "FATO", how: "4º no Brasileirão 2026" },
    { slot: "BRA-4",  club: "9967", entry: "grupos", status: "INFERÊNCIA", how: "5º no Brasileirão 2026 (fontes divergiam grupos × pré)" },
    { slot: "BRA-5",  club: "6273", entry: "grupos", status: "INFERÊNCIA", how: "Finalista da Copa do Brasil 2026 (vaga do campeão/vice; final em 06/12/2026)" },
    { slot: "BRA-6",  club: "3458", entry: "fase-2", status: "INFERÊNCIA", how: "6º no Brasileirão 2026" },
    { slot: "BRA-7",  club: "2674", entry: "fase-2", status: "INFERÊNCIA", how: "7º no Brasileirão 2026" },
    { slot: "ARG-SUL", club: "5",   entry: "grupos", status: "FATO", how: "Campeão da Sul-Americana 2026" },
    { slot: "ARG-1",  club: "4",    entry: "grupos", status: "FATO", how: "Campeão do Apertura 2026" },
    { slot: "ARG-3",  club: "7764", entry: "grupos", status: "FATO", how: "Copa Argentina 2026" },
    { slot: "ARG-2",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["17", "3", "9744"], how: "Clausura 2026 / tabela anual" },
    { slot: "ARG-4",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["17", "3", "9744"], how: "Tabela anual" },
    { slot: "ARG-5",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["17", "3", "9744"], how: "Tabela anual" },
    { slot: "ARG-6",  club: null,   entry: "fase-2", status: "DESCONHECIDO", candidates: ["17", "3", "9744"], how: "Tabela anual" },
    { slot: "BOL-1",  club: "2681", entry: "grupos", status: "INFERÊNCIA", how: "1º/2º Bolívia 2026 (CONMEBOL lista Bolívar e Always Ready)" },
    { slot: "BOL-2",  club: "19425", entry: "grupos", status: "INFERÊNCIA", how: "1º/2º Bolívia 2026" },
    { slot: "BOL-3",  club: null,   entry: "fase-2", status: "DESCONHECIDO", candidates: ["2687"], how: "Liga boliviana" },
    { slot: "BOL-4",  club: null,   entry: "fase-1", status: "DESCONHECIDO", how: "Liga boliviana" },
    { slot: "CHI-1",  club: "2688", entry: "grupos", status: "FATO", how: "Campeão chileno 2026" },
    { slot: "CHI-2",  club: "4139", entry: "grupos", status: "INFERÊNCIA", how: "Vice chileno 2026 [WIKI-27]; ausente da lista CONMEBOL de 22/11" },
    { slot: "CHI-3",  club: "8186", entry: "fase-2", status: "INFERÊNCIA", how: "Copa de la Liga 2026" },
    { slot: "CHI-4",  club: null,   entry: "fase-2", status: "DESCONHECIDO", how: "Play-off chileno" },
    { slot: "COL-1",  club: "4815", entry: "grupos", status: "FATO", how: "Campeão do Apertura 2026" },
    { slot: "COL-2",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["5264"], how: "Finalización 2026" },
    { slot: "COL-3",  club: null,   entry: "fase-2", status: "DESCONHECIDO", candidates: ["5264"], how: "Tabela agregada" },
    { slot: "COL-4",  club: null,   entry: "fase-2", status: "DESCONHECIDO", how: "Tabela agregada" },
    { slot: "ECU-1",  club: "17086", entry: "grupos", status: "FATO", how: "Campeão equatoriano 2026" },
    { slot: "ECU-2",  club: "18439", entry: "grupos", status: "FATO", how: "Vice equatoriano 2026" },
    { slot: "ECU-3",  club: null,   entry: "fase-2", status: "DESCONHECIDO", how: "3º equatoriano 2026" },
    { slot: "ECU-4",  club: "9283", entry: "fase-1", status: "INFERÊNCIA", how: "Finalista da Copa Ecuador 2026" },
    { slot: "PAR-1",  club: "2675", entry: "grupos", status: "FATO", how: "Campeão do Apertura 2026" },
    { slot: "PAR-2",  club: "5584", entry: "grupos", status: "INFERÊNCIA", how: "2º na tabela geral 2026" },
    { slot: "PAR-3",  club: "2670", entry: "fase-2", status: "INFERÊNCIA", how: "Tabela geral 2026 [WIKI-27]; ausente da lista CONMEBOL de 22/11" },
    { slot: "PAR-4",  club: "22517", entry: "fase-1", status: "INFERÊNCIA", how: "Finalista da Copa Paraguay 2026" },
    { slot: "PER-1",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["2680", "2685", "10318"], how: "Liga 1 2026" },
    { slot: "PER-2",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["2680", "2685", "10318"], how: "Liga 1 2026" },
    { slot: "PER-3",  club: null,   entry: "fase-2", status: "DESCONHECIDO", candidates: ["2685", "10318"], how: "Liga 1 2026" },
    { slot: "PER-4",  club: "7312", entry: "fase-1", status: "INFERÊNCIA", how: "Tabela agregada 2026" },
    { slot: "URU-1",  club: "2683", entry: "grupos", status: "INFERÊNCIA", how: "Campeão/vice uruguaio 2026" },
    { slot: "URU-2",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["5492"], how: "Campeão/vice uruguaio 2026" },
    { slot: "URU-3",  club: "19002", entry: "fase-2", status: "INFERÊNCIA", how: "Tabela anual 2026" },
    { slot: "URU-4",  club: null,   entry: "fase-1", status: "DESCONHECIDO", how: "Copa Uruguay 2026" },
    { slot: "VEN-1",  club: null,   entry: "grupos", status: "DESCONHECIDO", candidates: ["6037", "4818"], how: "Campeão venezuelano 2026" },
    { slot: "VEN-2",  club: "13481", entry: "grupos", status: "INFERÊNCIA", how: "Tabela agregada 2026" },
    { slot: "VEN-3",  club: null,   entry: "fase-2", status: "DESCONHECIDO", candidates: ["6037", "4818"], how: "Vice venezuelano 2026" },
    { slot: "VEN-4",  club: "17090", entry: "fase-1", status: "INFERÊNCIA", how: "Tabela agregada 2026" },
  ],
};
