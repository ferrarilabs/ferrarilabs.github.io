/*
 * Copa do Mundo Feminina - 2027 (FIFA Women's World Cup Brazil 2027) — tournament data.
 *
 * STATUS (2026-12-13): final draw DONE (11 Dec 2026, MAM Rio). `groups`, every group pairing and
 * every kickoff time (BRT) come from FIFA's official calendar (api.fifa.com, idSeason 289120),
 * imported with import_official.mjs. Still open: the 3 inter-confederation play-off winners
 * (Feb–Mar 2027, "Play-off 1..3") and the 16 real qualifiers (8 Jul 2027).
 *
 * HOW TO FILL AFTER THE DRAW (11 Dec 2026)
 *   AUTOMATED: `node bolao/copafem2027/scripts/import_official.mjs --source official <fifa.json>`
 *   (or --source espn-file/espn-live) validates and writes steps 1-5 below — contract and runbook in
 *   bolao/copafem2027/docs/DATA_INTAKE.md. The manual steps stay valid as a fallback.
 *   1. `groups`: replace each null with the team drawn into that position (A1..H4). Brazil is
 *      fixed at A1 by FIFA. Play-off winners are unknown until Feb/Mar 2027 — keep their
 *      placeholder string (e.g. "Play-off 1") until then.
 *   2. `groupMatches`: FIFA's post-draw schedule assigns the real pairing per venue. Fix any
 *      `a`/`b` position where `pairingTbc: true`, set `timeBRT`, then delete `pairingTbc`.
 *   3. `knockoutMatches`: fill `timeBRT` (kickoff times are published after the draw).
 *   4. After the group stage (8 Jul 2027): the admin sets the 16 real qualifiers (1A..2H) — or fill
 *      `officialSeeds` here. They define the REAL knockout (results, podium) and the R16-qualifiers
 *      tiebreak; they never seed a participant's bracket (v0.4: each bracket is seeded by that
 *      entry's own group picks).
 *   5. Kickoff of the opening match (`groupMatches` A-1, 24 Jun 2027, Maracanã) is DESCONHECIDO
 *      until FIFA publishes the times: then set config.js `stages.groupCutoffIso` (1h before the
 *      kickoff, the copa2026 pattern) — the SINGLE deadline for everything.
 *
 * The pool is COMPLETE with TOTAL picks (Eduardo, 2026-12-03): one entry, before the opening
 * match, scores every match in `groupMatches` AND fills the whole `knockoutMatches` bracket.
 * Group-match ids ("A-1".."H-6") and draw positions ("A1".."H4") are the pick keys — never renumber
 * them once entries exist.
 *
 * Sources (accessed 2026-12-02; official ones re-checked 2026-12-07):
 *   - FIFA, official match schedule PDF (version of 19 Nov 2026) — every date/venue below
 *     https://digitalhub.fifa.com/asset/6b91dd74-c399-46fe-a471-1334da9fc802/fwwc2027_MatchScheduleEN.pdf
 *   - FIFA, "Women's World Cup 2027: who has qualified" (5 Dec 2026)
 *     https://www.fifa.com/en/tournaments/womens/womensworldcup/brazil-2027/articles/womens-world-cup-2027-who-has-qualified
 *   - FIFA, Final Draw procedures (pots, A1 = Brazil, confederation rules)
 *     https://digitalhub.fifa.com/asset/4fb32762-7cb6-408e-8a62-a434220a8548/DRAW-PROCEDURES-for-the-fifa-women-s-world-cup-2027.pdf
 *   - FIFA, "Women's World Cup 2027 Brazil: Maracanã match schedule unveiled" (2026-08-20)
 *     https://inside.fifa.com/media-releases/womens-world-cup-2027-brazil-maracana-match-schedule-unveiled
 *   - FIFA, "Final Draw at the Museum of Modern Art in Rio de Janeiro"
 *     https://inside.fifa.com/organisation/media-releases/womens-world-cup-2027-final-draw-museum-modern-art-rio-janeiro
 *   - Wikipedia, "2027 FIFA Women's World Cup" (format, venues, match numbers 49–64, group dates)
 *     https://en.wikipedia.org/wiki/2027_FIFA_Women%27s_World_Cup
 *   - ESPN, "2027 Women's World Cup: Format, who has qualified?" (2026-11-30)
 *     https://global.espn.com/football/story/_/id/48983407/everything-need-know-2027-womens-world-cup-format-qualified-more
 */
window.BOLAO_DATA = {
  updatedLabel: "Dados de 13/12/2026 — grupos do sorteio (11/12) e horários oficiais da FIFA; 3 vagas da repescagem definidas em fev–mar/2027.",

  format: {
    teams: 32, groups: 8, perGroup: 4,
    advance: "top2",           // 1º e 2º de cada grupo; nenhum 3º colocado avança
    knockoutStart: "R16",
    totalMatches: 64,
    dates: { start: "2027-06-24", groupEnd: "2027-07-08", final: "2027-07-25" },
    drawIso: "2026-12-11T13:30:00-03:00",
    drawPlace: "Museu de Arte Moderna (MAM Rio), Rio de Janeiro",
  },

  venues: {
    RIO: "Estádio do Maracanã, Rio de Janeiro",
    SAO: "Neo Química Arena, São Paulo",
    BSB: "Estádio Nacional Mané Garrincha, Brasília",
    BHZ: "Estádio Mineirão, Belo Horizonte",
    FOR: "Arena Castelão, Fortaleza",
    POA: "Estádio Beira-Rio, Porto Alegre",
    SSA: "Arena Fonte Nova, Salvador",
    REC: "Arena Pernambuco, Recife",
  },

  // Draw positions — FIFA Final Draw, 11 Dec 2026 (official calendar). "Play-off N" = winner of
  // inter-confederation play-off path N (1 AUT/SLV, 2 VEN/RSA, 3 HAI/GHA), known Feb–Mar 2027.
  groups: {
    A: ["Brazil", "New Zealand", "North Korea", "Play-off 1"],
    B: ["England", "Morocco", "Colombia", "Denmark"],
    C: ["Spain", "Australia", "Malawi", "Argentina"],
    D: ["Canada", "China", "Italy", "Play-off 2"],
    E: ["Germany", "Play-off 3", "South Korea", "Norway"],
    F: ["France", "Iceland", "Cameroon", "Jamaica"],
    G: ["Japan", "Mexico", "Netherlands", "Algeria"],
    H: ["United States", "Philippines", "Republic of Ireland", "Sweden"],
  },

  // Qualified: 29 of 32 (FIFA, 5 Dec 2026, after the UEFA play-offs). The 3 inter-confederation
  // play-off spots stay open until Feb–Mar 2027 (Austria, El Salvador, Haiti, Ghana, South Africa,
  // Venezuela; path draw 10 Dec 2026) — they enter the draw as "Play-off 1..3".
  qualified: [
    { team: "Brazil", conf: "CONMEBOL" },
    { team: "Argentina", conf: "CONMEBOL" },
    { team: "Colombia", conf: "CONMEBOL" },
    { team: "Denmark", conf: "UEFA" },
    { team: "France", conf: "UEFA" },
    { team: "Germany", conf: "UEFA" },
    { team: "Spain", conf: "UEFA" },
    { team: "England", conf: "UEFA" },
    { team: "Iceland", conf: "UEFA" },
    { team: "Italy", conf: "UEFA" },
    { team: "Netherlands", conf: "UEFA" },
    { team: "Norway", conf: "UEFA" },
    { team: "Republic of Ireland", conf: "UEFA" },
    { team: "Sweden", conf: "UEFA" },
    { team: "Canada", conf: "CONCACAF" },
    { team: "Jamaica", conf: "CONCACAF" },
    { team: "Mexico", conf: "CONCACAF" },
    { team: "United States", conf: "CONCACAF" },
    { team: "Australia", conf: "AFC" },
    { team: "China", conf: "AFC" },
    { team: "Japan", conf: "AFC" },
    { team: "North Korea", conf: "AFC" },
    { team: "South Korea", conf: "AFC" },
    { team: "Philippines", conf: "AFC" },
    { team: "Algeria", conf: "CAF" },
    { team: "Cameroon", conf: "CAF" },
    { team: "Malawi", conf: "CAF" },
    { team: "Morocco", conf: "CAF" },
    { team: "New Zealand", conf: "OFC" },
  ],
  pendingSlots: { UEFA: 0, interconfederationPlayoff: 3 },

  flags: {
    "Brazil": "🇧🇷", "Argentina": "🇦🇷", "Colombia": "🇨🇴", "Ecuador": "🇪🇨", "Venezuela": "🇻🇪",
    "Denmark": "🇩🇰", "France": "🇫🇷", "Germany": "🇩🇪", "Spain": "🇪🇸",
    "England": "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "Italy": "🇮🇹", "Netherlands": "🇳🇱", "Norway": "🇳🇴", "Sweden": "🇸🇪",
    "Portugal": "🇵🇹", "Iceland": "🇮🇸", "Switzerland": "🇨🇭", "Austria": "🇦🇹", "Scotland": "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
    "Wales": "🏴󠁧󠁢󠁷󠁬󠁳󠁿", "Finland": "🇫🇮", "Ukraine": "🇺🇦", "Poland": "🇵🇱", "Republic of Ireland": "🇮🇪",
    "Slovenia": "🇸🇮",
    "Canada": "🇨🇦", "Jamaica": "🇯🇲", "Mexico": "🇲🇽", "United States": "🇺🇸",
    "Costa Rica": "🇨🇷", "El Salvador": "🇸🇻", "Panama": "🇵🇦", "Haiti": "🇭🇹",
    "Australia": "🇦🇺", "China": "🇨🇳", "Japan": "🇯🇵", "North Korea": "🇰🇵", "South Korea": "🇰🇷",
    "Philippines": "🇵🇭", "Chinese Taipei": "🇹🇼", "Uzbekistan": "🇺🇿",
    "Algeria": "🇩🇿", "Cameroon": "🇨🇲", "Malawi": "🇲🇼", "Morocco": "🇲🇦", "Ghana": "🇬🇭", "South Africa": "🇿🇦",
    "New Zealand": "🇳🇿", "Papua New Guinea": "🇵🇬",
  },

  // Informative strength ratings for the "⚡ Simular automático" helper only (never scoring).
  strength: {
    "Spain": 95, "United States": 94, "England": 92, "Germany": 91, "France": 90, "Brazil": 90,
    "Sweden": 88, "Japan": 88, "Canada": 86, "Netherlands": 85, "North Korea": 84, "Norway": 83,
    "Italy": 82, "Australia": 82, "Denmark": 81, "China": 80, "Iceland": 79, "Switzerland": 78,
    "Austria": 78, "Colombia": 78, "South Korea": 77, "Portugal": 77, "Scotland": 76, "Republic of Ireland": 76,
    "Mexico": 75, "Finland": 74, "Wales": 74, "Poland": 74, "Argentina": 73, "Ukraine": 71, "Slovenia": 70,
    "New Zealand": 72, "Morocco": 70, "Philippines": 68, "Jamaica": 68, "Cameroon": 66, "Costa Rica": 66,
    "Chinese Taipei": 64, "Ecuador": 63, "Venezuela": 64, "South Africa": 66, "Ghana": 63,
    "Algeria": 60, "Uzbekistan": 58, "Panama": 60, "Haiti": 60, "El Salvador": 55,
    "Malawi": 55, "Papua New Guinea": 50,
  },

  // Group stage: dates and venues per FIFA's official match schedule PDF (version of 19 Nov 2026);
  // pairing (a/b, home first) and timeBRT per FIFA's post-draw calendar (2026-12-13). In 24 matches
  // (groups B–G) the pairing at each date+venue differs from the standard order the placeholder
  // used; supabase/migrations/20261213120000_copafem2027_draw_pairings.sql aligns the database.
  groupMatches: [
    { id: "A-1", group: "A", md: 1, date: "2027-06-24", venue: "RIO", a: "A1", b: "A2", timeBRT: "16:00" },
    { id: "A-2", group: "A", md: 1, date: "2027-06-25", venue: "SSA", a: "A3", b: "A4", timeBRT: "20:00" },
    { id: "A-3", group: "A", md: 2, date: "2027-06-29", venue: "SAO", a: "A1", b: "A3", timeBRT: "20:00" },
    { id: "A-4", group: "A", md: 2, date: "2027-06-29", venue: "REC", a: "A4", b: "A2", timeBRT: "13:00" },
    { id: "A-5", group: "A", md: 3, date: "2027-07-04", venue: "BSB", a: "A4", b: "A1", timeBRT: "19:00" },
    { id: "A-6", group: "A", md: 3, date: "2027-07-04", venue: "SSA", a: "A2", b: "A3", timeBRT: "19:00" },

    { id: "B-1", group: "B", md: 1, date: "2027-06-25", venue: "BSB", a: "B3", b: "B4", timeBRT: "13:00" },
    { id: "B-2", group: "B", md: 1, date: "2027-06-25", venue: "SAO", a: "B1", b: "B2", timeBRT: "16:00" },
    { id: "B-3", group: "B", md: 2, date: "2027-06-30", venue: "BHZ", a: "B1", b: "B3", timeBRT: "18:00" },
    { id: "B-4", group: "B", md: 2, date: "2027-06-30", venue: "POA", a: "B4", b: "B2", timeBRT: "15:00" },
    { id: "B-5", group: "B", md: 3, date: "2027-07-05", venue: "REC", a: "B2", b: "B3", timeBRT: "16:00" },
    { id: "B-6", group: "B", md: 3, date: "2027-07-05", venue: "RIO", a: "B4", b: "B1", timeBRT: "16:00" },

    { id: "C-1", group: "C", md: 1, date: "2027-06-26", venue: "BHZ", a: "C1", b: "C2", timeBRT: "15:00" },
    { id: "C-2", group: "C", md: 1, date: "2027-06-26", venue: "POA", a: "C3", b: "C4", timeBRT: "18:00" },
    { id: "C-3", group: "C", md: 2, date: "2027-06-30", venue: "RIO", a: "C4", b: "C2", timeBRT: "21:00" },
    { id: "C-4", group: "C", md: 2, date: "2027-07-01", venue: "BSB", a: "C1", b: "C3", timeBRT: "14:00" },
    { id: "C-5", group: "C", md: 3, date: "2027-07-05", venue: "BHZ", a: "C4", b: "C1", timeBRT: "19:00" },
    { id: "C-6", group: "C", md: 3, date: "2027-07-05", venue: "POA", a: "C2", b: "C3", timeBRT: "19:00" },

    { id: "D-1", group: "D", md: 1, date: "2027-06-26", venue: "FOR", a: "D3", b: "D4", timeBRT: "12:30" },
    { id: "D-2", group: "D", md: 1, date: "2027-06-26", venue: "RIO", a: "D1", b: "D2", timeBRT: "21:00" },
    { id: "D-3", group: "D", md: 2, date: "2027-07-01", venue: "REC", a: "D4", b: "D2", timeBRT: "20:00" },
    { id: "D-4", group: "D", md: 2, date: "2027-07-01", venue: "SAO", a: "D1", b: "D3", timeBRT: "17:00" },
    { id: "D-5", group: "D", md: 3, date: "2027-07-06", venue: "FOR", a: "D4", b: "D1", timeBRT: "20:00" },
    { id: "D-6", group: "D", md: 3, date: "2027-07-06", venue: "BSB", a: "D2", b: "D3", timeBRT: "20:00" },

    { id: "E-1", group: "E", md: 1, date: "2027-06-27", venue: "REC", a: "E1", b: "E2", timeBRT: "12:30" },
    { id: "E-2", group: "E", md: 1, date: "2027-06-27", venue: "BSB", a: "E3", b: "E4", timeBRT: "21:00" },
    { id: "E-3", group: "E", md: 2, date: "2027-07-02", venue: "FOR", a: "E1", b: "E3", timeBRT: "16:00" },
    { id: "E-4", group: "E", md: 2, date: "2027-07-02", venue: "SSA", a: "E4", b: "E2", timeBRT: "19:00" },
    { id: "E-5", group: "E", md: 3, date: "2027-07-07", venue: "REC", a: "E2", b: "E3", timeBRT: "14:00" },
    { id: "E-6", group: "E", md: 3, date: "2027-07-07", venue: "BHZ", a: "E4", b: "E1", timeBRT: "14:00" },

    { id: "F-1", group: "F", md: 1, date: "2027-06-27", venue: "SSA", a: "F1", b: "F2", timeBRT: "15:30" },
    { id: "F-2", group: "F", md: 1, date: "2027-06-27", venue: "SAO", a: "F3", b: "F4", timeBRT: "18:00" },
    { id: "F-3", group: "F", md: 2, date: "2027-07-02", venue: "BHZ", a: "F4", b: "F2", timeBRT: "13:00" },
    { id: "F-4", group: "F", md: 2, date: "2027-07-03", venue: "POA", a: "F1", b: "F3", timeBRT: "16:00" },
    { id: "F-5", group: "F", md: 3, date: "2027-07-07", venue: "SSA", a: "F2", b: "F3", timeBRT: "17:00" },
    { id: "F-6", group: "F", md: 3, date: "2027-07-07", venue: "RIO", a: "F4", b: "F1", timeBRT: "17:00" },

    { id: "G-1", group: "G", md: 1, date: "2027-06-28", venue: "FOR", a: "G3", b: "G4", timeBRT: "15:00" },
    { id: "G-2", group: "G", md: 1, date: "2027-06-28", venue: "BHZ", a: "G1", b: "G2", timeBRT: "18:00" },
    { id: "G-3", group: "G", md: 2, date: "2027-07-03", venue: "REC", a: "G4", b: "G2", timeBRT: "13:00" },
    { id: "G-4", group: "G", md: 2, date: "2027-07-03", venue: "RIO", a: "G1", b: "G3", timeBRT: "20:00" },
    { id: "G-5", group: "G", md: 3, date: "2027-07-08", venue: "FOR", a: "G2", b: "G3", timeBRT: "16:00" },
    { id: "G-6", group: "G", md: 3, date: "2027-07-08", venue: "SAO", a: "G4", b: "G1", timeBRT: "16:00" },

    { id: "H-1", group: "H", md: 1, date: "2027-06-28", venue: "POA", a: "H1", b: "H2", timeBRT: "21:00" },
    { id: "H-2", group: "H", md: 1, date: "2027-06-29", venue: "SSA", a: "H3", b: "H4", timeBRT: "16:00" },
    { id: "H-3", group: "H", md: 2, date: "2027-07-04", venue: "FOR", a: "H4", b: "H2", timeBRT: "13:00" },
    { id: "H-4", group: "H", md: 2, date: "2027-07-04", venue: "SAO", a: "H1", b: "H3", timeBRT: "16:00" },
    { id: "H-5", group: "H", md: 3, date: "2027-07-08", venue: "BSB", a: "H4", b: "H1", timeBRT: "21:00" },
    { id: "H-6", group: "H", md: 3, date: "2027-07-08", venue: "POA", a: "H2", b: "H3", timeBRT: "21:00" },
  ],

  // Knockout: FIFA match numbers 49–64. Pairings, dates and venues per the published schedule;
  // kickoff times (timeBRT) are published after the draw — none is official yet, the Final's
  // included (FIFA 11/11/2026: "kick-off times will be confirmed in due course after the draw").
  knockoutRounds: [
    { id: "R16", label: "Oitavas" }, { id: "QF", label: "Quartas" }, { id: "SF", label: "Semifinais" },
    { id: "3P", label: "3º lugar" }, { id: "F", label: "Final" },
  ],
  knockoutMatches: [
    { id: "49", round: "R16", a: "1A", b: "2B", date: "2027-07-10", venue: "FOR", timeBRT: "20:00" },
    { id: "50", round: "R16", a: "1C", b: "2D", date: "2027-07-10", venue: "REC", timeBRT: "16:00" },
    { id: "51", round: "R16", a: "1B", b: "2A", date: "2027-07-11", venue: "BHZ", timeBRT: "13:00" },
    { id: "52", round: "R16", a: "1D", b: "2C", date: "2027-07-11", venue: "SAO", timeBRT: "17:00" },
    { id: "53", round: "R16", a: "1E", b: "2F", date: "2027-07-12", venue: "POA", timeBRT: "16:00" },
    { id: "54", round: "R16", a: "1G", b: "2H", date: "2027-07-12", venue: "SSA", timeBRT: "20:00" },
    { id: "55", round: "R16", a: "1F", b: "2E", date: "2027-07-13", venue: "FOR", timeBRT: "14:00" },
    { id: "56", round: "R16", a: "1H", b: "2G", date: "2027-07-13", venue: "BSB", timeBRT: "18:00" },
    { id: "57", round: "QF", a: "Winner Match 49", b: "Winner Match 50", date: "2027-07-16", venue: "BHZ", timeBRT: "20:00" },
    { id: "58", round: "QF", a: "Winner Match 53", b: "Winner Match 54", date: "2027-07-16", venue: "RIO", timeBRT: "16:00" },
    { id: "59", round: "QF", a: "Winner Match 51", b: "Winner Match 52", date: "2027-07-17", venue: "FOR", timeBRT: "17:00" },
    { id: "60", round: "QF", a: "Winner Match 55", b: "Winner Match 56", date: "2027-07-17", venue: "SAO", timeBRT: "13:00" },
    { id: "61", round: "SF", a: "Winner Match 57", b: "Winner Match 58", date: "2027-07-20", venue: "SAO", timeBRT: "16:00" },
    { id: "62", round: "SF", a: "Winner Match 59", b: "Winner Match 60", date: "2027-07-21", venue: "RIO", timeBRT: "16:00" },
    { id: "63", round: "3P", a: "Loser Match 61", b: "Loser Match 62", date: "2027-07-24", venue: "SAO", timeBRT: "16:00" },
    { id: "64", round: "F", a: "Winner Match 61", b: "Winner Match 62", date: "2027-07-25", venue: "RIO", timeBRT: "16:00" },
  ],
  openingMatch: "A-1",
  finalMatch: "64",
  thirdPlaceMatch: "63",

  // Official R16 qualifiers ("1A".."2H"). Empty until the group stage ends (8 Jul 2027); the
  // admin can also set them locally in the preview admin panel.
  officialSeeds: {},
};
