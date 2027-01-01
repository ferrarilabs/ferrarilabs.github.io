#!/usr/bin/env node
/**
 * PÁGINA ÚNICA DAS LOTERIAS — QA de navegador (2026-12-09).
 *
 * A página saiu de /bolao/loterias/powerball/ para /bolao/loterias/ e foi redesenhada para o
 * celular. Este portão mede o PRODUTO em cada estado do ciclo de um sorteio, em 320, 390 e 1280px:
 *
 *   ABERTO (sem bilhete) · COMPRADO (antes do sorteio) · REALIZADO (sem resultado) ·
 *   LIQUIDADO com prêmio · LIQUIDADO sem prêmio
 *
 * e, em cada um: a frase do topo diz o estado certo; nada vaza para fora da tela; nenhum erro de
 * console; no máximo UM saldo corrente; participantes e jogos batem com os dados; os jogos
 * premiados são exatamente os que a tabela oficial de prêmios premia (conta feita aqui, não pela
 * página); com resultado, o Resultado sobe para logo depois do topo.
 *
 * Também: o status "em atualização" nunca mostra número de jackpot; o histórico tem todos os
 * sorteios e abre o sorteio tocado; o endereço antigo redireciona preservando ?draw=; nome vindo
 * do banco é escapado.
 *
 * MUTAÇÕES (seção final): cada uma é aplicada ao app.js REAL e precisa deixar o portão vermelho —
 * prova de que ele enxerga o defeito no produto, não só que o código tem uma certa forma.
 *
 * Hermético: data.ny.gov e o Supabase são bloqueados; os estados são montados acrescentando um
 * trecho ao data.js real (o mesmo arquivo que a página carrega), e o status é um JSON de fixture.
 */
import { startStaticServer } from "../../scripts/static_server.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PORT = 8232;
const PAGINA = "/bolao/loterias/";
const DATA_ROTA = "/bolao/loterias/js/data.js";
const APP_ROTA = "/bolao/loterias/js/app.js";
const STATUS_ROTA = "/bolao/loterias/config/lottery_status.json";

const DATA_JS_REAL = readFileSync(join(ROOT, "bolao/loterias/js/data.js"), "utf8");
const APP_JS_REAL = readFileSync(join(ROOT, "bolao/loterias/js/app.js"), "utf8");
const STATUS_REAL = JSON.parse(readFileSync(join(ROOT, "bolao/loterias/config/lottery_status.json"), "utf8"));

const falhas = [];
function checa(nome, cond, detalhe = "") {
  console.log(`  [${cond ? "PASS" : "FALHA"}] ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  if (!cond) falhas.push(nome);
}

// ── Estados: trechos executados no navegador DEPOIS do data.js real. Mexem só no último sorteio.
// As datas são relativas ao relógio do navegador, para o estado não "vencer" com o tempo.
// O cenário parte de um sorteio FIXO (Mega Millions de 08/12/2026) e descarta os posteriores:
// "o último da lista" muda a cada sorteio aberto (desde 2026-12-09 é a Mega da Virada), e um teste
// que mudasse de sentido sozinho não prova nada.
const ULTIMO = "var DS = window.POWERBALL_DRAWS; var D = DS.filter(function (d) { return d.id === '2026-12-08'; })[0];" +
  " DS.splice(DS.indexOf(D) + 1);";
const NOME_XSS = '<img src=x data-xss=1>Fulano';
const ESTADOS = {
  aberto: `${ULTIMO}
    D.drawing.drawDateIso = new Date(Date.now() + 2 * 864e5).toISOString();
    D.sharedTickets = { compradoPor: null, dataComprovante: null, valorPorTicket: 5, series: [] };
    D.result = null;
    D.participants.push({ name: ${JSON.stringify(NOME_XSS)}, cotas: 1, valor: 10, metodo: "Zelle",
      data: "01/01/2026", hora: "1:00:00 PM", status: "verificado", state: "NC" });`,
  comprado: `${ULTIMO}
    D.drawing.drawDateIso = new Date(Date.now() + 5 * 36e5).toISOString();
    D.result = null;`,
  realizado: `${ULTIMO}
    D.drawing.drawDateIso = new Date(Date.now() - 2 * 36e5).toISOString();
    D.result = null;`,
  liquidado: `${ULTIMO}`,  // o sorteio real de 08/12/2026, liquidado, com US$35 de prêmio
  // Mega da Virada liquidada: jogo de rateio, sem bola especial, prêmio em REAIS. Resultado e rateio
  // reais do concurso 2955 (Virada 2025); os bilhetes são sintéticos, escolhidos para premiar:
  // 1 aposta de 7 números com 5 acertos (2 quinas + 5 quadras) e 1 simples com 4 (1 quadra).
  virada: `${ULTIMO}
    D.gameType = "megasena";
    D.drawing.jackpot = 1000000000; D.drawing.cashValue = null;
    D.sharedTickets = { compradoPor: "Organizador", dataComprovante: "31/12/2026", valorPorTicket: 6,
      series: [{ serial: "SYNTH-VIRADA-1", qtd: 3, jogos: "1–3", valorTotal: 54, numeros: [
        "09-13-21-32-33-01-02", "09-13-21-32-40-41", "01-02-03-04-05-06"] }] };
    D.result = { numbers: [9, 13, 21, 32, 33, 59], special: null, multiplier: null, checkedAt: "x",
      rateio: { "6": 181892881.09, "5": 11931.42, "4": 216.76 },
      premiosGanhos: 2 * 11931.42 + 5 * 216.76 + 216.76, jackpotHit: false, breakdown: [],
      concurso: 3100, verificacao: "DUAS_FONTES", fontes: ["loteriascaixa-api", "g1"] };`,
  // Mega da Virada COMPRADA, antes do sorteio: apostas de 6, 7, 15 e 20 números (sintéticas), como a
  // parte 3 publica. 20 bolas têm de quebrar linha em 320px sem vazar, e nenhuma é "especial".
  viradaComprada: `var DS = window.POWERBALL_DRAWS;
    var D = DS.filter(function (d) { return d.id === "2027-01-01"; })[0];
    DS.splice(DS.indexOf(D) + 1);
    D.drawing.drawDateIso = new Date(Date.now() + 2 * 864e5).toISOString();
    D.drawing.paymentDeadlineIso = new Date(Date.now() - 864e5).toISOString();
    D.participants = [{ name: "Participante Sintetico", cotas: 1, valor: 10, metodo: "Zelle",
      data: "20/12/2026", hora: "1:00:00 PM", status: "verificado", state: "NC" }];
    D.finance.totalArrecadado = 10;
    D.sharedTickets = { compradoPor: "Organizador", dataComprovante: "30/12/2026", valorPorTicket: 6,
      series: [{ serial: "SYNTH-VIRADA-2", qtd: 4, jogos: "1–4", valorTotal: 6 + 42 + 30030 + 232560, numeros: [
        "04-15-23-38-41-59", "01-02-03-04-05-06-07", "01-05-09-13-17-21-25-29-33-37-41-45-49-53-57",
        "02-05-08-11-14-17-20-23-26-29-32-35-38-41-44-47-50-53-56-59"] }] };
    D.result = null;`,
  // A Mega da Virada aberta EXATAMENTE como está no data.js (crédito 0, sem bilhete), com a cota
  // do organizador já sincronizada pelo workflow.
  viradaAberta: `var DS = window.POWERBALL_DRAWS;
    var D = DS.filter(function (d) { return d.id === "2027-01-01"; })[0];
    if (!D) {
      // Antes do workflow publicar o bloco, monta a Virada como open_next_draw.py a grava.
      D = { id: "2027-01-01", gameType: "megasena", status: "planejamento", previousDrawId: null,
        drawing: { name: "Mega da Virada", jackpot: 1000000000, jackpotMinimo: true, cashValue: null,
          jackpotSource: "caixa_noticias_2026-11-03", jackpotFetchedAt: "2026-11-03T00:00:00-03:00",
          jackpotDrawId: "2027-01-01", drawDateIso: "2027-01-01T11:00:00-03:00",
          drawDateLabel: "01/01/2027 11:00 Brasília", paymentDeadlineIso: "2026-12-29T23:59:00-05:00",
          paymentDeadlineLabel: "terça-feira, 29/12/2026, às 23h59 (horário de Nova York)" },
        participants: [], sharedTickets: { compradoPor: null, dataComprovante: null, valorPorTicket: 6, series: [] },
        finance: { totalArrecadado: 0, creditoSorteioAnterior: 0, valorUtilizado: 0, valorGuardadoProximoSorteio: 0,
          ajustesPendentes: 0 }, result: null, profit: null };
      DS.push(D);
    }
    DS.splice(DS.indexOf(D) + 1);
    // Datas relativas ao relógio: o cenário é "aberta, antes do prazo", em qualquer dia que o teste rodar.
    D.drawing.drawDateIso = new Date(Date.now() + 10 * 864e5).toISOString();
    D.drawing.paymentDeadlineIso = new Date(Date.now() + 5 * 864e5).toISOString();
    D.participants = [{ name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)",
      data: "09/12/2026", hora: "12:10:00 PM", status: "organizador", state: "NC" }];
    // "Aberta" = antes da compra: sem os bilhetes e o financeBRL que o data.js real ganha na compra.
    D.sharedTickets = { compradoPor: null, dataComprovante: null, valorPorTicket: 6, series: [] };
    delete D.financeBRL;
    D.finance.totalArrecadado = 10;
    D.finance.valorUtilizado = 0;
    // "Aberta" = antes do sorteio: sem o resultado que o data.js real ganha em 01/01/2027.
    D.result = null;`,
  semPremio: `${ULTIMO}
    D.result = { numbers: [70, 69, 68, 67, 66], special: 1, multiplier: 1, checkedAt: "x",
      premiosGanhos: 0, jackpotHit: false, breakdown: [] };`,
};

// Status de fixture: Mega Millions EM ATUALIZAÇÃO (o caso de 08/12), Powerball medido.
const STATUS_FIX = JSON.parse(JSON.stringify(STATUS_REAL));
STATUS_FIX.games.megamillions = {
  game: "megamillions", label: "Mega Millions", advertisedAnnuityCents: null, cashValueCents: null,
  nextDrawDate: null, eligible: false, state: "UNKNOWN",
  error: "ResultadoInvalido: JACKPOT_EM_ATUALIZACAO: sorteio de 2026-12-09T04:00:00+00:00 há menos de 6h",
};

const pw = await import("playwright");
const server = await startStaticServer(PORT, ROOT);
const browser = await pw.chromium.launch();

// O status tem de ser COERENTE com o estado do sorteio, como em produção: antes do resultado o
// lottery_status.py diz OPEN/LOCKED/AWAITING_RESULT, e o saldo do livro-razão não é o corrente.
const CICLO = { viradaComprada: "LOCKED", viradaAberta: "OPEN", virada: "SETTLED", aberto: "OPEN", comprado: "LOCKED", realizado: "AWAITING_RESULT", liquidado: "SETTLED", semPremio: "SETTLED" };
function statusPara(estado) {
  const st = JSON.parse(JSON.stringify(STATUS_FIX));
  st.currentDraw = { ...(st.currentDraw || {}), lifecycleState: CICLO[estado] };
  // Em produção o currentDraw é o ÚLTIMO sorteio do data.js (lottery_status.monta).
  if (estado === "viradaAberta" || estado === "viradaComprada") st.currentDraw.id = "2027-01-01";
  return JSON.stringify(st);
}

async function abrir({ estado, largura, app = APP_JS_REAL, url = PAGINA }) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: largura, height: 900 } });
  const page = await ctx.newPage();
  const erros = [];
  page.on("console", (m) => { if (m.type() === "error") erros.push(m.text()); });
  page.on("pageerror", (e) => erros.push(String(e)));
  await page.route(/data\.ny\.gov|supabase\.co|workers\.dev/, (r) => r.abort());
  const rotas = {
    [DATA_ROTA]: DATA_JS_REAL + "\n;(function(){" + (ESTADOS[estado] || "") + "})();\n",
    [APP_ROTA]: app,
    [STATUS_ROTA]: statusPara(estado),
  };
  for (const [caminho, corpo] of Object.entries(rotas)) {
    await page.route((u) => u.pathname === caminho, (r) => r.fulfill({
      status: 200, body: corpo,
      contentType: caminho.endsWith(".json") ? "application/json" : "text/javascript",
    }));
  }
  await page.goto(`http://localhost:${PORT}${url}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  return { ctx, page, erros };
}

// Tudo o que o portão precisa, lido da página como ela ficou.
async function medir(page) {
  return page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const D = window.POWERBALL_DRAWS;
    const draw = D[D.length - 1];
    const gt = window.LOTTERY_GAME_TYPES[draw.gameType];
    // Prêmios esperados, contados AQUI a partir da tabela oficial de prêmios do jogo.
    let esperados = 0, jogos = 0;
    const r = draw.result;
    (draw.sharedTickets.series || []).forEach((s) => (s.numeros || []).forEach((str) => {
      jogos++;
      if (!r || !r.numbers || !r.numbers.length) return;
      const t = window.LOTTERY_TICKETS.parse(str);
      if (!gt.prizeTable) {
        // Rateio (Mega-Sena): premiado = alguma combinação de 6 dentro da aposta com 4+ acertos.
        // Força bruta aqui, sem usar a fórmula da página.
        const nums = t.numbers, combo = [];
        let premiado = false;
        (function rec(i) {
          if (premiado) return;
          if (combo.length === 6) {
            if (combo.filter((n) => r.numbers.includes(n)).length >= 4) premiado = true;
            return;
          }
          for (let j = i; j < nums.length; j++) { combo.push(nums[j]); rec(j + 1); combo.pop(); }
        })(0);
        if (premiado) esperados++;
        return;
      }
      const main = t.numbers.filter((n) => r.numbers.includes(n)).length;
      const p = gt.prizeTable(main, t.special === r.special, window.LOTTERY_TICKETS.multiplier(gt, t, r));
      if (p && (p.amount === null || p.amount > 0)) esperados++;
    }));
    const ordem = (id) => Number(getComputedStyle(document.getElementById(id)).order);
    const doc = document.scrollingElement;
    // Elementos cuja borda direita passa da viewport (o vazamento que o celular mostra).
    const vazam = [...document.querySelectorAll("body *")].filter((el) => {
      if (!vis(el)) return false;
      if (el.closest(".pb-table-wrap")) return false; // rolagem horizontal DENTRO do bloco é intencional
      const b = el.getBoundingClientRect();
      return b.right > window.innerWidth + 1;
    }).map((el) => el.tagName + "." + el.className).slice(0, 5);
    return {
      headline: document.getElementById("lotHeadline").textContent.trim(),
      overflowDoc: doc.scrollWidth > window.innerWidth + 1,
      vazam,
      correntes: [...document.querySelectorAll("[data-current-balance]")].filter(vis).length,
      pessoasLi: document.querySelectorAll("#pbParticipantsBody > li.lot-person:not(.lot-person--empty)").length,
      pessoasDados: draw.participants.length,
      jogosDados: jogos,
      jogosLi: document.querySelectorAll("#pbTicketsBody .pb-ticket-block .lot-ticket").length,
      jogosVisiveis: [...document.querySelectorAll("#pbTicketsBody .lot-ticket")].filter(vis).length,
      premiadosNaTela: document.querySelectorAll("#pbTicketsBody .pb-ticket-block .pb-ticket-won").length,
      premiadosEsperados: esperados,
      ordemResultado: ordem("lotSecResultado"),
      ordemResumo: ordem("lotSecResumo"),
      ordemParticipantes: ordem("lotSecParticipantes"),
      ordemBilhetes: ordem("lotSecBilhetes"),
      relogio: vis(document.querySelector(".pb-countdown")),
      historico: document.querySelectorAll("#lotHistoryBody tr").length,
      totalSorteios: D.length,
      xss: document.querySelectorAll("#pbParticipantsBody img, [data-xss]").length,
      nomeXssTexto: [...document.querySelectorAll(".lot-person__name")].some((e) => e.textContent.includes("<img")),
      mmCard: (document.querySelector(".lot-game--megamillions") || {}).textContent || "",
      // O histórico cabe no próprio bloco (a rolagem interna existe, mas cortar a coluna Prêmio no
      // celular é defeito: 2026-12-09, "aguardando" da Virada empurrou $35 para fora em 375px).
      historicoCabe: (() => { const t = document.querySelector(".lot-history"); return !t || !vis(t) ||
        t.getBoundingClientRect().width <= t.parentElement.clientWidth + 1; })(),
      notaResultado: (document.getElementById("lotResultNote") || {}).textContent || "",
    };
  });
}

const RX = {
  aberto: /^Bolão aberto/,
  comprado: /^\d+ jogos comprados/,
  realizado: /^Sorteio realizado — conferindo/,
  liquidado: /^Ganhamos \$35 neste sorteio$/,
  viradaAberta: /^Bolão aberto/,
  viradaComprada: /^4 jogos comprados/,
  virada: /^Ganhamos R\$ 25\.163,4 neste sorteio$|^Ganhamos R\$ 25\.163,40 neste sorteio$/,
  semPremio: /^Nenhum prêmio neste sorteio$/,
};

try {
  console.log("\nPÁGINA DAS LOTERIAS — estados × larguras\n");
  for (const estado of Object.keys(ESTADOS)) {
    for (const largura of [320, 390, 1280]) {
      const { ctx, page, erros } = await abrir({ estado, largura });
      const m = await medir(page);
      const tag = `[${estado} @ ${largura}px]`;
      checa(`${tag} frase do topo`, RX[estado].test(m.headline), m.headline);
      checa(`${tag} nada vaza para fora da tela`, !m.overflowDoc && !m.vazam.length, m.vazam.join(", "));
      // Único erro esperado: no estado "realizado" a página busca o resultado no NY Open Data, que
      // este teste bloqueia de propósito (hermético) — a falha de rede aparece no console.
      const esperado = (e) => /frame-ancestors/.test(e) || (estado === "realizado" && /net::ERR_FAILED/.test(e));
      checa(`${tag} sem erro de console`, erros.filter((e) => !esperado(e)).length === 0,
        erros.slice(0, 2).join(" | "));
      checa(`${tag} exatamente um saldo corrente`, m.correntes === 1, String(m.correntes));
      checa(`${tag} participantes = dados`, m.pessoasLi === m.pessoasDados, `${m.pessoasLi}/${m.pessoasDados}`);
      checa(`${tag} jogos = dados`, m.jogosLi === m.jogosDados, `${m.jogosLi}/${m.jogosDados}`);
      checa(`${tag} premiados = tabela oficial`, m.premiadosNaTela === m.premiadosEsperados,
        `${m.premiadosNaTela}/${m.premiadosEsperados}`);
      checa(`${tag} histórico cabe no bloco (coluna Prêmio inteira)`, m.historicoCabe);
      checa(`${tag} histórico tem todos os sorteios`, m.historico === m.totalSorteios, `${m.historico}/${m.totalSorteios}`);
      const comResultado = estado === "liquidado" || estado === "semPremio" || estado === "virada";
      checa(`${tag} resultado ${comResultado ? "antes" : "depois"} do resumo`,
        comResultado ? m.ordemResultado < m.ordemResumo : m.ordemResultado > m.ordemResumo,
        `resultado=${m.ordemResultado} resumo=${m.ordemResumo}`);
      checa(`${tag} participantes antes dos jogos`, m.ordemParticipantes < m.ordemBilhetes,
        `participantes=${m.ordemParticipantes} bilhetes=${m.ordemBilhetes}`);
      checa(`${tag} relógio só antes do sorteio`,
        m.relogio === (estado === "aberto" || estado === "comprado" || estado === "viradaAberta" || estado === "viradaComprada"), String(m.relogio));
      if (estado === "viradaAberta") {
        const v = await page.evaluate(() => ({
          jackpot: document.getElementById("pbJackpot").textContent,
          data: document.getElementById("pbDrawDate").textContent,
          sim: !document.getElementById("lotSimulacao").hidden,
          simBRL: !document.getElementById("lotSimulacaoBRL").hidden,
          simBRLLinhas: document.querySelectorAll("#lotSimBRLBody tr").length,
          simBRLValores: [...document.querySelectorAll("#lotSimBRLBody tr td:last-child")].map((e) => e.textContent),
          simBRLCotas: [...document.querySelectorAll("#lotSimBRLBody tr td:nth-child(2)")].map((e) => Number(e.textContent)),
          simBRLAviso: document.querySelector("#lotSimulacaoBRL .pb-disclaimer").textContent,
          simBRLCabe: (() => { const d = document.getElementById("lotSimulacaoBRL"); d.open = true;
            const w = d.querySelector(".pb-table-wrap"); return w.scrollWidth <= w.clientWidth; })(),
          regra: document.getElementById("lotRule").textContent,
          corrente: [...document.querySelectorAll("[data-current-balance]")].map((e) => e.textContent.replace(/\s+/g, " ").trim()),
          prazo: document.getElementById("lotPrazo").hidden ? null : document.getElementById("lotPrazo").textContent,
          link: document.getElementById("pbPreviousResultsLink").href,
        }));
        checa(`${tag} prazo para entrar visível no topo`, /29\/12\/2026, às 23h59/.test(v.prazo || ""), String(v.prazo));
        checa(`${tag} link de resultados acessível dos EUA (não a Caixa)`, !/caixa\.gov\.br/.test(v.link), v.link);
        checa(`${tag} jackpot da Virada como piso em reais`, v.jackpot === "Mais de R$ 1 bi", v.jackpot);
        checa(`${tag} horário de Brasília`, /01\/01\/2027 11:00 Brasília/.test(v.data), v.data);
        checa(`${tag} sem simulação de imposto dos EUA`, !v.sim);
        // Prêmio estimado em reais, sem impostos: jackpot ÷ cotas × cotas da pessoa, uma linha por pessoa.
        const totCotas = v.simBRLCotas.reduce((a, b) => a + b, 0);
        const reais = (t) => Number(t.replace(/[^\d,]/g, "").replace(",", "."));
        const esperadoBRL = v.simBRLCotas.map((c) => Math.round(1e9 / totCotas * c * 100) / 100);
        checa(`${tag} estimativa em reais sem impostos visível`, v.simBRL);
        checa(`${tag} estimativa em reais: uma linha por pessoa`, v.simBRLLinhas === m.pessoasDados, `${v.simBRLLinhas}/${m.pessoasDados}`);
        checa(`${tag} estimativa em reais = jackpot ÷ cotas × cotas`,
          v.simBRLValores.every((t, i) => /^R\$ /.test(t) && Math.abs(reais(t) - esperadoBRL[i]) < 0.005), v.simBRLValores.slice(0, 2).join(" | "));
        checa(`${tag} estimativa em reais cabe sem rolar para o lado`, v.simBRLCabe);
        checa(`${tag} aviso diz sem impostos, piso e cotas`,
          /Sem impostos/.test(v.simBRLAviso) && /mais de R\$ 1 bi/.test(v.simBRLAviso) && new RegExp(totCotas === 1 ? "pela 1 cota do bolão" : `pelas ${totCotas} cotas do bolão`).test(v.simBRLAviso), v.simBRLAviso.slice(0, 160));
        checa(`${tag} não diz que o resultado da Virada vem automático da fonte oficial`,
          !/sem digitação manual/.test(m.notaResultado) && /fontes públicas independentes/.test(m.notaResultado),
          m.notaResultado);
        checa(`${tag} nunca diz que a Virada abriu pelo limiar de US$ 500 milhões`,
          !/aberto porque o jackpot/.test(v.regra) && /evento especial/.test(v.regra), v.regra);
        checa(`${tag} o saldo corrente é a cota (crédito 0)`, v.corrente.length === 1 && /\$10/.test(v.corrente[0]), v.corrente.join(" | "));
      }
      if (estado === "viradaComprada") {
        const v = await page.evaluate(() => ({
          especiais: document.querySelectorAll("#pbTicketsBody .lot-ball--special").length,
          bolas: [...document.querySelectorAll("#pbTicketsBody .lot-ticket")].map((li) => li.querySelectorAll(".lot-ball").length),
          tamanhos: [...document.querySelectorAll("#pbTicketsBody .lot-ticket__size")].map((e) => e.textContent),
          serial: (document.querySelector("#pbTicketsBody .serial") || {}).textContent || "",
          meta: document.getElementById("pbTicketsMeta").textContent,
          dolar: /\$\d/.test(document.getElementById("pbTicketsBody").textContent.replace(/R\$/g, "")),
        }));
        checa(`${tag} apostas de 6, 7, 15 e 20 números com todas as bolas`, v.bolas.join(",") === "6,7,15,20", v.bolas.join(","));
        checa(`${tag} nenhuma bola especial`, v.especiais === 0, String(v.especiais));
        checa(`${tag} rótulo de tamanho só nas apostas com mais de 6`, v.tamanhos.join("|") === "7 números|15 números|20 números", v.tamanhos.join("|"));
        checa(`${tag} serial com total em reais, não média por jogo`, /4 apostas · R\$ 262\.638/.test(v.serial), v.serial);
        checa(`${tag} preço da aposta simples em reais`, /aposta simples \(6 números\) R\$ 6/.test(v.meta), v.meta);
        checa(`${tag} bilhetes sem valor em dólar`, !v.dolar);
        checa(`${tag} antes do sorteio a lista de jogos fica aberta`, m.jogosVisiveis === m.jogosDados, `${m.jogosVisiveis}/${m.jogosDados}`);
      }
      if (estado === "comprado" || estado === "aberto") {
        checa(`${tag} antes do sorteio a lista de jogos fica aberta`, m.jogosVisiveis === m.jogosDados,
          `${m.jogosVisiveis}/${m.jogosDados}`);
      }
      if (estado === "virada") {
        const v = await page.evaluate(() => ({
          especiais: document.querySelectorAll("#pbTicketsBody .lot-ball--special, #pbResultNumbers .lot-ball--special").length,
          lucro: /Lucro/.test(document.getElementById("pbResultProfit").textContent),
          premioTexto: document.getElementById("pbResultProfit").textContent,
          sim: !document.getElementById("lotSimulacao").hidden,
          simBRL: !document.getElementById("lotSimulacaoBRL").hidden,
          dolarNoBilhete: /\$\d/.test(document.getElementById("pbTicketsBody").textContent.replace(/R\$/g, "")),
          conferido: document.getElementById("pbResultChecked").textContent,
        }));
        checa(`${tag} resultado da Virada não se diz 'automático' e mostra as duas fontes`,
          !/automaticamente/.test(v.conferido) && /duas fontes públicas/.test(v.conferido), v.conferido);
        checa(`${tag} sem bola especial em bilhete nem resultado`, v.especiais === 0, String(v.especiais));
        checa(`${tag} prêmio em reais, sem 'lucro' misturando moedas`, !v.lucro && /R\$/.test(v.premioTexto), v.premioTexto);
        checa(`${tag} simulação de impostos dos EUA escondida`, !v.sim);
        checa(`${tag} depois do resultado a estimativa em reais some (vale o rateio oficial)`, !v.simBRL);
        checa(`${tag} bilhetes sem valor em dólar`, !v.dolarNoBilhete);
      }
      if (estado === "aberto" || estado === "comprado") {
        const brl = await page.evaluate(() => !document.getElementById("lotSimulacaoBRL").hidden);
        checa(`${tag} sorteio americano não mostra a estimativa em reais`, !brl);
      }
      if (estado === "aberto") {
        checa(`${tag} nome vindo do banco é escapado`, m.xss === 0 && m.nomeXssTexto, `img=${m.xss}`);
      }
      checa(`${tag} jackpot em atualização não mostra número`,
        /atualizando/i.test(m.mmCard) && !/\$\d/.test(m.mmCard), m.mmCard.replace(/\s+/g, " ").slice(0, 90));
      await ctx.close();
    }
  }

  console.log("\nHistórico e endereço antigo\n");
  {
    const { ctx, page } = await abrir({ estado: "liquidado", largura: 390 });
    const antes = await page.$$eval("#lotHistoryBody tr:not([hidden])", (l) => l.length);
    checa("o histórico começa curto no celular", antes < (await page.$$eval("#lotHistoryBody tr", (l) => l.length)), String(antes));
    await page.click("#lotHistoryMore");
    const depois = await page.$$eval("#lotHistoryBody tr:not([hidden])", (l) => l.length);
    checa("'Ver todos' mostra todos", depois === (await page.$$eval("#lotHistoryBody tr", (l) => l.length)), String(depois));
    const alvo = await page.$eval("#lotHistoryBody tr:nth-child(3) .lot-history__open",
      (b) => ({ idx: Number(b.dataset.idx), data: b.firstChild.textContent }));
    await page.click("#lotHistoryBody tr:nth-child(3) .lot-history__open");
    const label = await page.textContent("#pbDrawLabel");
    checa("tocar no histórico abre aquele sorteio", label.includes(alvo.data), `${label} / ${alvo.data}`);
    const atual = await page.$eval('.lot-history__open[aria-current="true"]', (b) => Number(b.dataset.idx));
    checa("o histórico marca o sorteio aberto", atual === alvo.idx, `${atual}/${alvo.idx}`);
    await ctx.close();
  }
  {
    const { ctx, page } = await abrir({ estado: "liquidado", largura: 390,
      url: "/bolao/loterias/powerball/?draw=2026-12-05" });
    await page.waitForURL(/\/bolao\/loterias\/\?draw=2026-12-05$/, { timeout: 5000 }).catch(() => {});
    checa("endereço antigo redireciona preservando ?draw=",
      new URL(page.url()).pathname === "/bolao/loterias/" && /draw=2026-12-05/.test(page.url()), page.url());
    const label = await page.textContent("#pbDrawLabel");
    checa("e abre o sorteio pedido", /05\/12\/2026/.test(label), label);
    await ctx.close();
  }

  // ═══ MUTAÇÕES — cada uma DEVE deixar o portão vermelho ═══════════════════════════════════
  console.log("\nMutações (cada uma DEVE ficar VERMELHA)\n");
  const muta = (de, para, nome) => {
    const m = APP_JS_REAL.replace(de, para);
    if (m === APP_JS_REAL) throw new Error(`mutação '${nome}' não casou — o alvo mudou de forma`);
    return m;
  };
  {
    const app = muta('<span class="lot-person__name">\' + esc(p.name) + "</span>"',
      '<span class="lot-person__name">\' + p.name + "</span>"', "sem escape");
    const { ctx, page } = await abrir({ estado: "aberto", largura: 390, app });
    const m = await medir(page);
    checa("MUTAÇÃO nome sem escape => RED", m.xss > 0, `img=${m.xss}`);
    await ctx.close();
  }
  {
    const app = muta("if (el) el.style.order = String(i + 1);", "if (el) el.style.order = \"\";", "sem ordem");
    const { ctx, page } = await abrir({ estado: "liquidado", largura: 390, app });
    const m = await medir(page);
    checa("MUTAÇÃO resultado não sobe => RED", !(m.ordemResultado < m.ordemResumo),
      `resultado=${m.ordemResultado} resumo=${m.ordemResumo}`);
    await ctx.close();
  }
  {
    const app = muta("var pbHit = temEspecial && parsed.special === result.special;", "var pbHit = true;", "especial sempre");
    const { ctx, page } = await abrir({ estado: "liquidado", largura: 390, app });
    const m = await medir(page);
    checa("MUTAÇÃO acerto de bola especial inventado => RED", m.premiadosNaTela !== m.premiadosEsperados,
      `${m.premiadosNaTela}/${m.premiadosEsperados}`);
    await ctx.close();
  }
  {
    const app = muta("if (g.error) {", "if (false) {", "status sem erro");
    const { ctx, page } = await abrir({ estado: "liquidado", largura: 390, app });
    const m = await medir(page);
    checa("MUTAÇÃO 'em atualização' vira número => RED", !/atualizando/i.test(m.mmCard),
      m.mmCard.replace(/\s+/g, " ").slice(0, 90));
    await ctx.close();
  }

  console.log("\n" + "=".repeat(78));
  if (falhas.length) {
    console.log(`LOTERIAS_PAGE = FALHOU (${falhas.length})`);
    falhas.forEach((f) => console.log(`    - ${f}`));
    process.exitCode = 1;
  } else {
    console.log("LOTERIAS_PAGE = PASS");
  }
} finally {
  await browser.close();
  server.stop();
}
