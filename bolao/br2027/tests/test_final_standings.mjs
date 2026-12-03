/**
 * test_final_standings.mjs — cópia do teste do BR2026 (v1.140) apontada para o motor do BR2027.
 *
 * O BR2027 (v0.1, não publicado) nasceu como cópia do app do BR2026. Este teste roda as MESMAS
 * fixtures reais congeladas da 37ª rodada de 2026 contra as funções puras de bolao/br2027/js/app.js:
 * prova que a cópia preservou o desempate CBF, o fim de temporada e o rateio sem regressão. Os
 * clubes das fixtures são os de 2026 de propósito (o motor não depende da lista de clubes).
 *
 * Cobre, com as funções PURAS extraídas de bolao/br2027/js/app.js (sem browser, sem relógio):
 *
 *  1. Desempate oficial CBF (pontos → vitórias → saldo → gols pró → confronto direto entre DOIS
 *     clubes → ordem do provedor). Cenário real da 38ª rodada: Palmeiras 0×0 Coritiba e
 *     Vasco 0×1 Vitória → Vitória 12º (vitórias), não Coritiba (o critério antigo, pontos+saldo,
 *     punha o Coritiba — controle negativo incluído).
 *  2. Confronto direto (dois empatados) e fallback para a ordem do provedor (três empatados,
 *     confronto empatado).
 *  3. Snapshot de classificação atrasado (37 jogos) + resultados encerrados conhecidos → a tabela
 *     em uso aplica os resultados por cima; sem atraso → snapshot intacto, sem contagem dupla.
 *  4. Fim de temporada: 37 jogos → projeção; 38 jogos e nada restante → final; jogo ao vivo,
 *     jogo futuro ou calendário vazio → não final.
 *  5. Rateio 70/20/10 com empates (soma dos prêmios das posições ocupadas, dividida igualmente).
 *  6. Entradas não pagas fora da premiação.
 *  7. Cadeia CBF COMPLETA, um caso por nível: pontos, vitórias, saldo, gols pró, confronto direto,
 *     vermelhos, amarelos e sorteio (empate até nos cartões → "draw", nunca declarado); caso real
 *     Grêmio 1×0 Mirassol (empate até o confronto direto, decidido nos cartões); sorteio pendente
 *     que muda o bolão segura o pódio, e o que não muda não segura.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const AQUI = dirname(fileURLToPath(import.meta.url));
const ROOT = join(AQUI, "..");
const APP = readFileSync(join(ROOT, "js", "app.js"), "utf8");

// Recorte por balanceamento de chaves (mesma técnica de scripts/test_standings_reconcile.mjs).
function recortar(nome) {
  const i = APP.indexOf(`function ${nome}(`);
  if (i < 0) throw new Error(`função ${nome} não encontrada em app.js`);
  let par = 0, corpo = i;
  for (let j = APP.indexOf("(", i); j < APP.length; j++) {
    if (APP[j] === "(") par++;
    else if (APP[j] === ")") { par--; if (par === 0) { corpo = APP.indexOf("{", j); break; } }
  }
  let d = 0, fim = corpo;
  for (let j = corpo; j < APP.length; j++) {
    if (APP[j] === "{") d++;
    else if (APP[j] === "}") { d--; if (d === 0) { fim = j + 1; break; } }
  }
  return APP.slice(i, fim);
}

const window = {};
new Function("window", readFileSync(join(ROOT, "js", "config.js"), "utf8"))(window);
const C = window.BR2027_CONFIG;

const NOMES = [
  "headToHeadPoints", "sortStandingsCbf", "calculateLiveStandings", "zoneForPosition",
  "completedMatchesMissingFromBaseline", "headToHeadFrom", "resolveStandingsInUse",
  "isSeasonComplete", "prizeAllocation", "splitPrizeEligible", "rankEntries", "scoreEntry",
  "countSA6Hits", "countG4Exact", "countZ4Exact", "cardsFromDetails", "seasonCardsByTeam",
  "pendingDrawGroups", "drawAffectsRanking",
];
const fonte = [
  "const SEASON_GAMES_PER_CLUB = 38; const SEASON_CLUBS = 20;",
  ...NOMES.map(recortar),
  `return { ${NOMES.join(", ")} };`,
].join("\n");
// Predicados canônicos de estado (o app usa window.BOLAO_FOOTBALL_LIVE, nunca comparação local).
new Function("window", readFileSync(join(ROOT, "..", "shared", "js", "football_live_store.js"), "utf8"))(window);
const F = new Function("C", "window", fonte)(C, window);

let ok = 0;
function caso(nome, fn) {
  fn();
  ok++;
  console.log(`  ok  ${nome}`);
}

// ─── Dados reais congelados (fixtures/, 37ª rodada encerrada, 2026-12-02) ──────────────────────────────────────
const snap = JSON.parse(readFileSync(join(AQUI, "fixtures", "standings_r37.json"), "utf8"));
const standings = snap.matches.map(e => ({
  name: e.name, abbr: e.abbr || "", logo: "", rank: e.rank, points: e.points, played: e.played,
  wins: e.wins, draws: e.draws, losses: e.losses, gf: e.gf, ga: e.ga, gd: e.gd,
})).sort((a, b) => a.rank - b.rank);
const sched = JSON.parse(readFileSync(join(AQUI, "fixtures", "schedule_r37.json"), "utf8")).matches.map(m => ({
  id: m.id, dateISO: m.date, state: m.state,
  postponed: m.state === "post" && m.completed === false,
  homeTeam: m.homeTeam === "Athletico-PR" ? "Athletico Paranaense" : m.homeTeam,
  awayTeam: m.awayTeam === "Athletico-PR" ? "Athletico Paranaense" : m.awayTeam,
  homeScore: m.homeScore, awayScore: m.awayScore, cards: m.cards,
}));
const round38 = sched.filter(g => g.state === "pre");
const R38 = (home, away) => {
  const g = round38.find(x => x.homeTeam === home && x.awayTeam === away);
  if (!g) throw new Error(`jogo da 38ª não encontrado: ${home} x ${away}`);
  return g;
};

console.log("BR2027 (motor copiado do BR2026) — tabela final, desempate CBF, fim de temporada, premiação");

caso("snapshot do repo tem 37 jogos para os 20 clubes e 10 jogos 'pre' da 38ª", () => {
  assert.equal(standings.length, 20);
  assert.ok(standings.every(t => t.played === 37));
  assert.equal(round38.length, 10);
});

caso("dados atuais: tabela em uso = snapshot (nada a reconciliar), ordem do provedor preservada", () => {
  const r = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: sched, windowCompleted: [] });
  assert.equal(r.source, "snapshot");
  assert.deepEqual(r.rows.map(x => x.name), standings.map(x => x.name));
  // e o desempate CBF concorda com a ordem publicada pela ESPN na tabela atual
  const cbf = F.sortStandingsCbf(standings.map(t => ({ ...t, previousPosition: t.rank })), sched.filter(g => g.state === "post" && !g.postponed));
  assert.deepEqual(cbf.map(x => x.name), standings.map(x => x.name));
});

caso("38ª: Palmeiras 0×0 Coritiba + Vasco 0×1 Vitória → Vitória 12º, Coritiba 13º (vitórias)", () => {
  const live = [
    { ...R38("Palmeiras", "Coritiba"), state: "in", homeScore: 0, awayScore: 0 },
    { ...R38("Vasco da Gama", "Vitória"), state: "in", homeScore: 0, awayScore: 1 },
  ];
  const rows = F.calculateLiveStandings({ baselineStandings: standings, liveMatches: live, completedMatches: [], headToHeadMatches: F.headToHeadFrom(sched, live) });
  const vit = rows.find(r => r.teamName === "Vitória"), cor = rows.find(r => r.teamName === "Coritiba");
  assert.equal(vit.livePoints, 47); assert.equal(cor.livePoints, 47);
  assert.equal(vit.livePosition, 12, "Vitória deve ser 12ª");
  assert.equal(cor.livePosition, 13, "Coritiba deve ser 13º");
  // Controle negativo: o critério antigo (pontos, saldo) daria Coritiba à frente.
  const antigo = [vit, cor].sort((a, b) => b.livePoints - a.livePoints || b.goalDifference - a.goalDifference);
  assert.equal(antigo[0].teamName, "Coritiba", "o cenário precisa diferenciar os dois critérios");
});

const base = (name, rank, extra = {}) => ({ name, rank, points: 50, played: 37, wins: 14, draws: 8, losses: 15, gf: 40, ga: 40, gd: 0, ...extra });

caso("confronto direto decide entre DOIS empatados em pontos/vitórias/saldo/gols pró", () => {
  const rows = [base("A", 1), base("B", 2), base("Z", 3, { points: 10 })].map(t => ({ ...t, previousPosition: t.rank }));
  const h2h = [
    { id: "1", homeTeam: "A", awayTeam: "B", homeScore: 0, awayScore: 1, state: "post" },
    { id: "2", homeTeam: "B", awayTeam: "A", homeScore: 1, awayScore: 1, state: "post" },
  ];
  assert.deepEqual(F.sortStandingsCbf(rows, h2h).map(r => r.name), ["B", "A", "Z"]);
  // confronto empatado → ordem do provedor
  const h2hEmpate = [{ id: "1", homeTeam: "A", awayTeam: "B", homeScore: 2, awayScore: 2 }, { id: "2", homeTeam: "B", awayTeam: "A", homeScore: 0, awayScore: 0 }];
  assert.deepEqual(F.sortStandingsCbf(rows, h2hEmpate).map(r => r.name), ["A", "B", "Z"]);
  // adiado não conta; id duplicado não conta duas vezes
  assert.deepEqual(F.headToHeadPoints("A", "B", [{ id: "9", homeTeam: "A", awayTeam: "B", homeScore: 0, awayScore: 0, postponed: true }]), [0, 0]);
  assert.deepEqual(F.headToHeadPoints("A", "B", [h2h[0], h2h[0]]), [0, 3]);
});

caso("três empatados em tudo → confronto direto NÃO se aplica, vale a ordem do provedor", () => {
  const rows = [base("A", 1), base("B", 2), base("C", 3)].map(t => ({ ...t, previousPosition: t.rank }));
  const h2h = [{ id: "1", homeTeam: "C", awayTeam: "A", homeScore: 3, awayScore: 0 }, { id: "2", homeTeam: "C", awayTeam: "B", homeScore: 3, awayScore: 0 }];
  assert.deepEqual(F.sortStandingsCbf(rows, h2h).map(r => r.name), ["A", "B", "C"]);
});

caso("vitórias antes de saldo; saldo antes de gols pró; gols pró antes do confronto", () => {
  const rows = [
    base("A", 1, { wins: 13, gd: 10 }), base("B", 2, { wins: 14, gd: -5 }),
    base("C", 3, { wins: 12, gd: 3, gf: 30 }), base("D", 4, { wins: 12, gd: 3, gf: 31 }),
  ].map(t => ({ ...t, previousPosition: t.rank }));
  assert.deepEqual(F.sortStandingsCbf(rows, []).map(r => r.name), ["B", "A", "D", "C"]);
});

// Rodada 38 inteira encerrada (resultado sintético, só para o teste).
const placares38 = [[2, 0], [1, 1], [3, 1], [4, 0], [0, 0], [0, 0], [1, 2], [2, 2], [1, 0], [0, 1]];
const schedFinal = sched.map(g => {
  const i = round38.findIndex(x => x.id === g.id);
  return i < 0 ? g : { ...g, state: "post", homeScore: placares38[i][0], awayScore: placares38[i][1] };
});

caso("snapshot atrasado (37 jogos) + 38ª encerrada no calendário → tabela corrigida, 38 jogos", () => {
  const r = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: schedFinal, windowCompleted: [] });
  assert.equal(r.source, "patched");
  assert.equal(r.rows.length, 20);
  assert.ok(r.rows.every(x => x.played === 38), "todos com 38 jogos");
  const pal = r.rows.find(x => x.name === "Palmeiras"), cor = r.rows.find(x => x.name === "Coritiba");
  const jogo = round38.findIndex(x => x.homeTeam === "Palmeiras");
  assert.equal(pal.points, 74 + (placares38[jogo][0] > placares38[jogo][1] ? 3 : placares38[jogo][0] === placares38[jogo][1] ? 1 : 0));
  assert.equal(cor.played, 38);
  // ordem respeita a cadeia CBF
  for (let i = 1; i < r.rows.length; i++) {
    const a = r.rows[i - 1], b = r.rows[i];
    assert.ok(a.points > b.points || (a.points === b.points && (a.wins > b.wins || (a.wins === b.wins && a.gd >= b.gd))), `${a.name} antes de ${b.name}`);
  }
});

caso("snapshot JÁ com 38 jogos → nada é somado de novo (sem contagem dupla)", () => {
  const patched = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: schedFinal, windowCompleted: [] });
  const snap38 = patched.rows.map((x, i) => ({ ...x, rank: i + 1 }));
  const r = F.resolveStandingsInUse({ standings: snap38, baseline: null, liveMatches: [], schedule: schedFinal, windowCompleted: [] });
  assert.equal(r.source, "snapshot");
  assert.deepEqual(r.rows.map(x => [x.name, x.points, x.played]), patched.rows.map(x => [x.name, x.points, x.played]));
});

const NOW = Date.parse("2026-12-03T05:00:00Z");
caso("fim de temporada: 37 jogos → projeção (não final)", () => {
  const r = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: sched, windowCompleted: [] });
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: sched, liveMatches: [], now: NOW }), false);
});
caso("fim de temporada: 38 jogos e nada restante → final", () => {
  const r = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: schedFinal, windowCompleted: [] });
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: schedFinal, liveMatches: [], now: NOW }), true);
});
caso("fim de temporada: jogo ao vivo, jogo 'in', jogo futuro ou calendário vazio → NÃO final", () => {
  const r = F.resolveStandingsInUse({ standings, baseline: null, liveMatches: [], schedule: schedFinal, windowCompleted: [] });
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: schedFinal, liveMatches: [{ id: "x" }], now: NOW }), false);
  const comIn = schedFinal.map((g, i) => i === 0 ? { ...g, state: "in" } : g);
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: comIn, liveMatches: [], now: NOW }), false);
  const futuro = [...schedFinal, { id: "f", state: "pre", dateISO: "2026-12-10T00:00Z", homeTeam: "A", awayTeam: "B" }];
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: futuro, liveMatches: [], now: NOW }), false);
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: [], liveMatches: [], now: NOW }), false);
  assert.equal(F.isSeasonComplete({ rows: r.rows.slice(0, 19), schedule: schedFinal, liveMatches: [], now: NOW }), false);
  // adiado (postponed) não é partida restante
  const adiado = [...schedFinal, { id: "p", state: "pre", postponed: true, dateISO: "2026-12-10T00:00Z" }];
  assert.equal(F.isSeasonComplete({ rows: r.rows, schedule: adiado, liveMatches: [], now: NOW }), true);
});

// ─── Premiação ──────────────────────────────────────────────────────────────────────────────
const P = C.prizes;
const R = (id, rank) => ({ e: { id, entryName: id }, rank });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

caso("premiação sem empate: 70/20/10 do pote (11 pagas × US$5 = 55)", () => {
  const a = F.prizeAllocation([R("a", 1), R("b", 2), R("c", 3), R("d", 4)], 55, P);
  near(a.get("a").amount, 38.5); near(a.get("b").amount, 11); near(a.get("c").amount, 5.5); near(a.get("d").amount, 0);
});
caso("empate em 1º (dois) → cada um (70+20)/2; o seguinte é 3º com 10%", () => {
  const a = F.prizeAllocation([R("a", 1), R("b", 1), R("c", 3)], 55, P);
  near(a.get("a").amount, 55 * 0.45); near(a.get("b").amount, 55 * 0.45); near(a.get("c").amount, 5.5);
  assert.equal(a.get("a").tied, true);
});
caso("empate em 2º (três) → cada um (20+10)/3; empate em 3º (dois) → cada um 10%/2", () => {
  const a = F.prizeAllocation([R("a", 1), R("b", 2), R("c", 2), R("d", 2)], 100, P);
  near(a.get("b").amount, 10); near(a.get("d").amount, 10); near(a.get("a").amount, 70);
  const b = F.prizeAllocation([R("a", 1), R("b", 2), R("c", 3), R("d", 3)], 100, P);
  near(b.get("c").amount, 5); near(b.get("d").amount, 5);
  const total = [...b.values()].reduce((s, x) => s + x.amount, 0);
  near(total, 100);
});

caso("não pagas: fora da premiação; sem nenhum pagamento conhecido ninguém é excluído", () => {
  const entries = [
    { id: "u", entryName: "Unpaid", picks: { g4: ["Flamengo", "Palmeiras", "Cruzeiro", "Fluminense"], z4: [], sa6: [] } },
    { id: "p", entryName: "Paid", picks: { g4: ["Palmeiras", "Flamengo", "", ""], z4: [], sa6: [] } },
  ];
  const sp = F.splitPrizeEligible(entries, { p: true });
  assert.deepEqual(sp.eligible.map(e => e.id), ["p"]);
  assert.deepEqual(sp.unpaid.map(e => e.id), ["u"]);
  const g4 = ["Flamengo", "Palmeiras", "Cruzeiro", "Fluminense"];
  const ranked = F.rankEntries(sp.eligible, g4, [], []);
  assert.equal(ranked[0].e.id, "p"); assert.equal(ranked[0].rank, 1);
  const alloc = F.prizeAllocation(ranked, 5, P);
  near(alloc.get("p").amount, 3.5);
  assert.equal(alloc.has("u"), false);
  // controle negativo: sem o filtro, a não paga seria 1ª
  assert.equal(F.rankEntries(entries, g4, [], [])[0].e.id, "u");
  const semDado = F.splitPrizeEligible(entries, {});
  assert.equal(semDado.paymentsKnown, false);
  assert.equal(semDado.eligible.length, 2);
});

// ─── Cadeia CBF completa (pedido do Eduardo, 2026-12-02) ────────────────────────────────────
const mk = (name, rank, extra = {}) => ({ name, rank, previousPosition: rank, points: 50, played: 2, wins: 14, gd: 0, gf: 40, ...extra });
const jogo = (id, h, a, hs, as, hc, ac) => ({ id, homeTeam: h, awayTeam: a, homeScore: hs, awayScore: as, state: "post",
  cards: { home: { red: hc[0], yellow: hc[1] }, away: { red: ac[0], yellow: ac[1] } } });
const ordem = (rows, m) => F.sortStandingsCbf(rows, m).map(r => `${r.name}${r.tiebreak ? ":" + r.tiebreak : ""}`);
// A e B jogaram entre si 1×1 e 0×0 (confronto empatado); cada clube tem 2 jogos na lista.
const empateH2H = (ca, cb) => [jogo("1", "A", "B", 1, 1, ca[0], cb[0]), jogo("2", "B", "A", 0, 0, cb[1], ca[1])];

caso("nível 1 — pontos", () => assert.deepEqual(ordem([mk("A", 1), mk("B", 2, { points: 51 })], []), ["B", "A"]));
caso("nível 2 — vitórias", () => assert.deepEqual(ordem([mk("A", 1), mk("B", 2, { wins: 15 })], []), ["B", "A"]));
caso("nível 3 — saldo de gols", () => assert.deepEqual(ordem([mk("A", 1), mk("B", 2, { gd: 1 })], []), ["B", "A"]));
caso("nível 4 — gols pró", () => assert.deepEqual(ordem([mk("A", 1), mk("B", 2, { gf: 41 })], []), ["B", "A"]));
caso("nível 5 — confronto direto", () =>
  assert.deepEqual(ordem([mk("A", 1), mk("B", 2)], [jogo("1", "A", "B", 0, 2, [0, 0], [0, 0])]), ["B:h2h", "A:h2h"]));
caso("nível 6 — menos cartões vermelhos (par decidido nos cartões)", () =>
  assert.deepEqual(ordem([mk("A", 1), mk("B", 2)], empateH2H([[1, 2], [0, 0]], [[0, 5], [0, 5]])), ["B:cards", "A:cards"]));
caso("nível 7 — menos cartões amarelos", () =>
  assert.deepEqual(ordem([mk("A", 1), mk("B", 2)], empateH2H([[0, 3], [0, 3]], [[0, 2], [0, 3]])), ["B:cards", "A:cards"]));
caso("nível 8 — sorteio: empate até nos amarelos → 'draw', ordem do provedor, nunca declarado", () =>
  assert.deepEqual(ordem([mk("A", 1), mk("B", 2)], empateH2H([[0, 2], [0, 1]], [[0, 1], [0, 2]])), ["A:draw", "B:draw"]));
caso("cartões indisponíveis (partida sem lances) → ordem do provedor, marcado 'cards-unavailable'", () => {
  const m = empateH2H([[0, 2], [0, 1]], [[0, 1], [0, 2]]); m[1].cards = null;
  assert.deepEqual(ordem([mk("A", 1), mk("B", 2)], m), ["A:cards-unavailable", "B:cards-unavailable"]);
});
caso("três empatados: confronto direto pulado, cartões decidem; dois iguais nos cartões → sorteio entre eles", () => {
  const rows = [mk("A", 1, { played: 1 }), mk("B", 2, { played: 1 }), mk("C", 3, { played: 1 })];
  const m = [jogo("1", "A", "B", 1, 1, [0, 3], [0, 1]), jogo("2", "C", "X", 1, 1, [0, 3], [0, 0])];
  assert.deepEqual(ordem(rows, m), ["B:cards", "A:draw", "C:draw"]);
});
caso("cardsFromDetails: lê 'Yellow Card'/'Red Card' por team.id; sem details → null", () => {
  const c = F.cardsFromDetails([{ type: { text: "Yellow Card" }, team: { id: "1" } }, { type: { text: "Red Card" }, team: { id: "2" } }, { type: { text: "Goal" }, team: { id: "1" } }], "1", "2");
  assert.deepEqual(c, { home: { yellow: 1, red: 0 }, away: { yellow: 0, red: 1 } });
  assert.equal(F.cardsFromDetails(undefined, "1", "2"), null);
});
caso("caso real: Grêmio 1×0 Mirassol → empate até o confronto direto (3×3), decidido nos cartões", () => {
  const live = [{ ...R38("Grêmio", "Mirassol"), state: "in", homeScore: 1, awayScore: 0, cards: { home: { red: 0, yellow: 0 }, away: { red: 0, yellow: 0 } } }];
  const rows = F.calculateLiveStandings({ baselineStandings: standings, liveMatches: live, completedMatches: [], headToHeadMatches: F.headToHeadFrom(sched, live) });
  const gre = rows.find(r => r.teamName === "Grêmio"), mir = rows.find(r => r.teamName === "Mirassol");
  assert.deepEqual([gre.livePoints, gre.wins, gre.goalDifference, gre.goalsFor], [mir.livePoints, mir.wins, mir.goalDifference, mir.goalsFor]);
  assert.deepEqual(F.headToHeadPoints("Grêmio", "Mirassol", F.headToHeadFrom(sched, live)), [3, 3]);
  assert.equal(gre.tiebreak, "cards"); assert.equal(mir.tiebreak, "cards");
  // menos vermelhos na temporada (fixture: Grêmio 7, Mirassol 8) → Grêmio à frente
  assert.ok(gre.cards.red < mir.cards.red);
  assert.ok(gre.livePosition < mir.livePosition);
});

// Sorteio pendente e o bolão: só segura o pódio se mudar pontuação/posição de alguém.
const tabela = names => names.map((n, i) => ({ name: n, pos: i + 1, points: 100 - i, wins: 1, gd: 0, gf: 0, cards: null, tiebreak: null }));
const T = Array.from({ length: 20 }, (_, i) => `T${i + 1}`);
const comSorteio = (a, b) => tabela(T).map(r => (r.pos === a || r.pos === b) ? { ...r, points: 1, tiebreak: "draw", cards: { red: 0, yellow: 0 } } : r);
const ent = [
  { id: "e1", entryName: "E1", picks: { g4: ["T1", "T2", "T3", "T4"], z4: ["T17", "T18", "T19", "T20"], sa6: ["T7", "T8", "T9", "T10", "T11", "T12"] } },
  { id: "e2", entryName: "E2", picks: { g4: ["T2", "T1", "T3", "T4"], z4: [], sa6: ["T13"] } },
];
caso("sorteio pendente entre 12º e 13º (fronteira Sul-Americana) → muda o bolão → pódio pendente", () => {
  const rows = comSorteio(12, 13);
  assert.deepEqual(F.pendingDrawGroups(rows), [{ positions: [12, 13], names: ["T12", "T13"], kind: "draw" }]);
  assert.equal(F.drawAffectsRanking(rows, ent), true);
});
caso("sorteio pendente entre 9º e 10º (dentro da Sul-Americana) → não muda o bolão → final", () => {
  assert.equal(F.drawAffectsRanking(comSorteio(9, 10), ent), false);
});
// v1.140: ordem decidida SÓ nos cartões também fica pendente (as contagens da ESPN divergem entre
// boxscore, lances e details — caso real Grêmio × Mirassol), igual ao e-mail final.
const comCartoes = (a, b, tb = "cards") => tabela(T).map(r => (r.pos === a || r.pos === b)
  ? { ...r, points: 1, tiebreak: tb, cards: tb === "cards-unavailable" ? undefined : { red: r.pos === a ? 6 : 7, yellow: 90 } } : r);
caso("decidido nos cartões entre 16º e 17º (fronteira do Z4) → muda o bolão → pódio pendente (conferindo CBF)", () => {
  const rows = comCartoes(16, 17);
  assert.deepEqual(F.pendingDrawGroups(rows), [{ positions: [16, 17], names: ["T16", "T17"], kind: "cards" }]);
  assert.equal(F.drawAffectsRanking(rows, ent), true);
});
caso("cartões indisponíveis entre 12º e 13º → pendente", () => {
  assert.deepEqual(F.pendingDrawGroups(comCartoes(12, 13, "cards-unavailable")), [{ positions: [12, 13], names: ["T12", "T13"], kind: "cards" }]);
  assert.equal(F.drawAffectsRanking(comCartoes(12, 13, "cards-unavailable"), ent), true);
});
caso("decidido nos cartões entre 9º e 10º → não muda o bolão → final", () => {
  assert.equal(F.drawAffectsRanking(comCartoes(9, 10), ent), false);
});
caso("confronto direto NÃO fica pendente", () => {
  assert.deepEqual(F.pendingDrawGroups(comCartoes(16, 17, "h2h")), []);
});
caso("todas as chaves de texto do banner pendente existem no i18n", () => {
  const i18nSrc = readFileSync(new URL("../js/i18n.js", import.meta.url), "utf8");
  const appSrc = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const keys = [...appSrc.matchAll(/"(podiumPending[A-Za-z]*)"/g)].map(m => m[1]);
  assert.ok(keys.length >= 6);
  for (const k of keys) assert.ok(new RegExp(`\\b${k}:`).test(i18nSrc), `chave ausente: ${k}`);
});
caso("sem sorteio pendente → nada a segurar", () => assert.equal(F.drawAffectsRanking(tabela(T), ent), false));

console.log(`\n${ok} casos OK`);
