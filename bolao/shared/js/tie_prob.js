/**
 * tie_prob.js — probabilidade de classificação num confronto de mata-mata (jogo único ou ida e
 * volta), pré-jogo E ao vivo. Módulo PURO: sem DOM, sem relógio, sem rede.
 *
 * ─── POR QUE EXISTE (2026-12-06) ─────────────────────────────────────────────────────────────
 *
 * Na final da Copa do Brasil 2026 o card ao vivo do cdb2026 mostrou o Grêmio com ~60% de chance
 * PERDENDO por 0–2 para o Palmeiras. Três defeitos somados no modelo de `bolao/cdb2026/js/app.js`
 * (`legLambdas`/`tieAdvanceProb`):
 *
 *   1. O card ao vivo usava o modelo PRÉ-JOGO: o placar corrente não entrava na conta.
 *   2. Mando de campo fixo (+65 Elo) para o mandante nominal, mesmo em campo NEUTRO (a final foi
 *      no Mané Garrincha). Era isso que dava ao lado mais fraco a maior fatia.
 *   3. Empate contado duas vezes: a expectativa Elo já vale vitória + ½ empate, mas era ajustada
 *      como vitória PURA, inflando a força do mandante antes de o ½ empate dos pênaltis entrar.
 *
 * Este módulo é o modelo CORRIGIDO para os apps de 2027. O cdb2026 é arquivo congelado e mantém
 * o modelo antigo de propósito (sem partidas ao vivo depois da final). Nenhum app carrega este
 * arquivo ainda; quem passar a carregar deve acrescentá-lo a `APP_SHARED_FILES` em
 * `bolao/scripts/cachebust.mjs`.
 *
 * ─── CONVENÇÕES ──────────────────────────────────────────────────────────────────────────────
 *
 * - Forças na escala 0–100 de `DATA.strength` (70 ≈ Elo 1500, 10 pontos de Elo por ponto).
 * - Toda saída de confronto vem na ORDEM DO CONFRONTO: `{ pA, pB }` = teamA, teamB — nunca na
 *   ordem mandante/visitante da perna. Na volta o mandante é o teamB; o mapeamento é feito aqui,
 *   não no chamador (era a origem do bug latente da barra invertida na volta).
 * - Empate no tempo normal (jogo único) ou no agregado (ida e volta) vai para os pênaltis, 50/50:
 *   regra da CBF/CONMEBOL atual, sem gol fora de casa e sem prorrogação.
 *
 * Uso: navegador (`window.BOLAO_TIE_PROB`) ou Node (`globalThis.BOLAO_TIE_PROB` após importar).
 */
(function (root) {
  "use strict";

  var MAX_GOALS = 8;
  var RHO = -0.13;            // correção Dixon-Coles para placares baixos
  var TOTAL_GOALS = 2.5;      // gols esperados por jogo (soma dos dois lados)
  var HOME_ADV_ELO = 65;      // mando de campo, em pontos de Elo — ZERO em campo neutro
  var PREMATCH_LABEL = "pré-jogo";

  function poisson(lambda, k) {
    var p = Math.exp(-lambda);
    for (var i = 1; i <= k; i++) p *= lambda / i;
    return p;
  }

  function tauDC(x, y, lA, lB, rho) {
    if (x === 0 && y === 0) return 1 - lA * lB * rho;
    if (x === 0 && y === 1) return 1 + lA * rho;
    if (x === 1 && y === 0) return 1 + lB * rho;
    if (x === 1 && y === 1) return 1 - rho;
    return 1;
  }

  // Grade normalizada de placares (mandante i × visitante j) com correção Dixon-Coles.
  function matchProb(lambdaHome, lambdaAway) {
    var grid = [], pH = 0, pD = 0, pA = 0, sum = 0, i, j;
    for (i = 0; i <= MAX_GOALS; i++) {
      grid[i] = [];
      for (j = 0; j <= MAX_GOALS; j++) {
        var p = poisson(lambdaHome, i) * poisson(lambdaAway, j) * tauDC(i, j, lambdaHome, lambdaAway, RHO);
        grid[i][j] = p;
        sum += p;
      }
    }
    sum = sum || 1;
    for (i = 0; i <= MAX_GOALS; i++) for (j = 0; j <= MAX_GOALS; j++) {
      grid[i][j] /= sum;
      if (i > j) pH += grid[i][j]; else if (i === j) pD += grid[i][j]; else pA += grid[i][j];
    }
    return { pH: pH, pD: pD, pA: pA, grid: grid };
  }

  function eloFromStrength(strength) {
    return 1500 + ((strength == null ? 65 : strength) - 70) * 10;
  }

  // Expectativa Elo do mandante: P(vitória) + ½·P(empate). Exportada para o teste provar o ajuste.
  function eloExpectation(strengthHome, strengthAway, opts) {
    var adv = opts && opts.neutralVenue ? 0 : HOME_ADV_ELO;
    var eH = eloFromStrength(strengthHome) + adv, eA = eloFromStrength(strengthAway);
    return 1 / (1 + Math.pow(10, (eA - eH) / 400));
  }

  // Gols esperados de cada lado numa perna. Busca binária em lambdaHome (total fixo) até a grade
  // reproduzir a expectativa Elo como VITÓRIA + ½ EMPATE — a mesma definição do Elo. Ajustar à
  // vitória pura (modelo antigo) contava o empate duas vezes.
  function legLambdas(strengthHome, strengthAway, opts) {
    var target = eloExpectation(strengthHome, strengthAway, opts);
    var lo = 0.05, hi = TOTAL_GOALS - 0.05;
    for (var it = 0; it < 50; it++) {
      var mid = (lo + hi) / 2;
      var m = matchProb(mid, TOTAL_GOALS - mid);
      if (m.pH + 0.5 * m.pD < target) lo = mid; else hi = mid;
    }
    var lambdaHome = (lo + hi) / 2;
    return { lambdaHome: lambdaHome, lambdaAway: TOTAL_GOALS - lambdaHome };
  }

  // Distribuição da diferença de gols (A − B) de uma perna INTEIRA ainda por jogar.
  function legDiffDist(strengthA, strengthB, homeIsA, opts) {
    var sH = homeIsA ? strengthA : strengthB, sV = homeIsA ? strengthB : strengthA;
    var l = legLambdas(sH, sV, opts);
    var g = matchProb(l.lambdaHome, l.lambdaAway).grid;
    var dist = {};
    for (var i = 0; i <= MAX_GOALS; i++) for (var j = 0; j <= MAX_GOALS; j++) {
      var d = homeIsA ? i - j : j - i;
      dist[d] = (dist[d] || 0) + g[i][j];
    }
    return dist;
  }

  // Diferença final (A − B) de uma perna EM ANDAMENTO: placar atual + gols do tempo restante.
  // Poisson simples no restante (como `inPlayProb` do br2026/br2027); com 0 minutos restantes a
  // distribuição colapsa no placar atual.
  function liveLegDiffDist(strengthA, strengthB, live, opts) {
    var homeIsA = !!live.homeTeamIsA;
    var sH = homeIsA ? strengthA : strengthB, sV = homeIsA ? strengthB : strengthA;
    var l = legLambdas(sH, sV, opts);
    var minute = Math.max(0, Number(live.minute) || 0);
    var frac = Math.max(0, 90 - minute) / 90;
    var lH = l.lambdaHome * frac, lV = l.lambdaAway * frac;
    var cur = homeIsA ? (live.homeGoals - live.awayGoals) : (live.awayGoals - live.homeGoals);
    var dist = {}, sum = 0, i, j;
    for (i = 0; i <= MAX_GOALS; i++) for (j = 0; j <= MAX_GOALS; j++) {
      var p = poisson(lH, i) * poisson(lV, j);
      var d = cur + (homeIsA ? i - j : j - i);
      dist[d] = (dist[d] || 0) + p;
      sum += p;
    }
    for (var k in dist) dist[k] /= sum || 1;
    return dist;
  }

  function combine(d1, d2) {
    var out = {};
    for (var a in d1) for (var b in d2) {
      var d = Number(a) + Number(b);
      out[d] = (out[d] || 0) + d1[a] * d2[b];
    }
    return out;
  }

  // Diferença final (A − B) → { pA, pB }, com empate decidido nos pênaltis (50/50).
  function resolve(dist, offset) {
    var pA = 0, pD = 0, pB = 0;
    for (var k in dist) {
      var d = Number(k) + (offset || 0);
      if (d > 0) pA += dist[k]; else if (d === 0) pD += dist[k]; else pB += dist[k];
    }
    var t = pA + pD + pB || 1;
    return { pA: (pA + pD * 0.5) / t, pB: (pB + pD * 0.5) / t };
  }

  /**
   * Pré-jogo. Jogo único: teamA é o mandante nominal (sem mando se `neutralVenue`). Ida e volta:
   * ida no campo do teamA, volta no do teamB.
   */
  function tieAdvanceProb(strengthA, strengthB, format, opts) {
    var d = legDiffDist(strengthA, strengthB, true, opts);
    if (format === "TWO_LEG") d = combine(d, legDiffDist(strengthA, strengthB, false, opts));
    return resolve(d, 0);
  }

  /**
   * Ao vivo. `live` = { homeTeamIsA, homeGoals, awayGoals, minute } da perna em andamento.
   * `leg1` = { goalsA, goalsB } quando a perna em andamento é a VOLTA de um TWO_LEG; quando é a
   * IDA (`leg1` nulo num TWO_LEG), a volta inteira ainda é somada à distribuição.
   */
  function liveTieAdvanceProb(p) {
    var opts = { neutralVenue: !!p.neutralVenue };
    var d = liveLegDiffDist(p.strengthA, p.strengthB, p.live, opts);
    var offset = 0;
    if (p.format === "TWO_LEG") {
      if (p.leg1) offset = (p.leg1.goalsA || 0) - (p.leg1.goalsB || 0);
      // Ida em andamento: a volta é no campo do lado que hoje é visitante.
      else d = combine(d, legDiffDist(p.strengthA, p.strengthB, !p.live.homeTeamIsA, opts));
    }
    return resolve(d, offset);
  }

  function isUsableLive(live) {
    return !!live && typeof live.homeTeamIsA === "boolean" &&
      Number.isFinite(live.homeGoals) && Number.isFinite(live.awayGoals) && Number.isFinite(live.minute);
  }

  /**
   * Qual barra mostrar. Partida não iniciada → "prematch" (barra normal). Partida AO VIVO com
   * placar/minuto utilizáveis → "live" (use `liveTieAdvanceProb`). Partida ao vivo SEM estado
   * utilizável → "prematch-labelled": o chamador mostra o modelo pré-jogo com o rótulo
   * `PREMATCH_LABEL` visível — nunca um número pré-jogo apresentado como se fosse ao vivo.
   */
  function probBarsMode(matchIsLive, live) {
    if (!matchIsLive) return "prematch";
    return isUsableLive(live) ? "live" : "prematch-labelled";
  }

  root.BOLAO_TIE_PROB = {
    HOME_ADV_ELO: HOME_ADV_ELO,
    PREMATCH_LABEL: PREMATCH_LABEL,
    matchProb: matchProb,
    eloExpectation: eloExpectation,
    legLambdas: legLambdas,
    tieAdvanceProb: tieAdvanceProb,
    liveTieAdvanceProb: liveTieAdvanceProb,
    probBarsMode: probBarsMode,
  };
})(typeof window !== "undefined" ? window : globalThis);
