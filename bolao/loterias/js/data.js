// ─────────────────────────────────────────────────────────────────────────────────────────────
// AUTORIDADE DESTE ARQUIVO — Issues #130/#298, cutover concluido em 2026-08-22
//
// O SISTEMA DE REGISTRO de participante, participacao e transacao de pagamento do Powerball E o
// banco PostgreSQL/Supabase. ESTE ARQUIVO E PROJECAO -- nao e autoridade financeira.
//
// O backfill historico completou em 2026-08-22: as 75 contribuicoes da historia estao no banco,
// total 888.00, e a reconciliacao fecha com ZERO importaveis, ZERO conflitos e ZERO ambiguidades.
//
// NAO EDITE valor, cota ou contagem de participante aqui. Uma alteracao feita neste arquivo NAO
// muda a verdade financeira -- ela apenas faz a projecao divergir do banco, e
// `audit_data_js_authority.mjs` reprova. A escrita autoritativa acontece pelo caminho de operador
// (`.github/workflows/powerball_record_payment.yml`).
//
// GERADO A PARTIR DO BANCO (Issue #303-A, 2026-08-22). Os campos financeiros -- `name`, `cotas`,
// `valor` e `metodo` -- sao DERIVADOS de `lottery_*` e conferidos a cada CI contra
// `data/public_projection.generated.json`. Editar qualquer um deles a mao REPROVA o CI: o artefato
// derivado do banco nao vai concordar. Para mudar valor, use o caminho de operador
// (`.github/workflows/powerball_record_payment.yml`) e regenere com
// `node scripts/generate_public_projection.mjs --write`.
//
// `data`, `hora`, `status` e `state` NAO sao derivados: o banco nao os possui hoje.
// `lottery_participants.state` vale "active" nas 18 linhas (e ciclo de vida do registro, nao a UF);
// 22 das 77 transacoes tem `paid_at` nulo; e "organizador" e rotulo de exibicao, nao consequencia
// do razao. Ver CAMPOS_APRESENTACAO em `scripts/public_projection.mjs`.
// ─────────────────────────────────────────────────────────────────────────────────────────────

window.LOTTERY_GAME_TYPES = {
  powerball: {
    label: "Powerball",
    icon: "🔴",
    specialBallLabel: "Powerball",
    multiplierLabel: "Power Play",
    accent: "#CE1141",
    accent2: "#003DA5",
    previousResultsUrl: "https://www.powerball.com/previous-results",
    // NY Open Data (Socrata, CORS liberado) — fonte oficial dos sorteios.
    resultsApi: "https://data.ny.gov/resource/d6yy-54nr.json",
    // winning_numbers vem como "n1 n2 n3 n4 n5 PB" (a Powerball é o último número).
    parseResult: function (row) {
      var parts = row.winning_numbers.trim().split(/\s+/).map(Number);
      return { numbers: parts.slice(0, 5), special: parts[5], multiplier: Number(row.multiplier) || 1 };
    },
    // Tabela oficial de prêmios (Power Play sempre SIM nos nossos tickets).
    // Multiplicador não se aplica ao jackpot; no acerto de 5 sem PB o prêmio via
    // Power Play é sempre fixo em $2M, não escala com o multiplicador sorteado.
    prizeTable: function (mainMatches, specialMatch, multiplier) {
      if (mainMatches === 5 && specialMatch) return { label: "JACKPOT", amount: null };
      if (mainMatches === 5) return { label: "5 acertos", amount: 2000000 };
      if (mainMatches === 4 && specialMatch) return { label: "4 + Powerball", amount: 50000 * multiplier };
      if (mainMatches === 4) return { label: "4 acertos", amount: 100 * multiplier };
      if (mainMatches === 3 && specialMatch) return { label: "3 + Powerball", amount: 100 * multiplier };
      if (mainMatches === 3) return { label: "3 acertos", amount: 7 * multiplier };
      if (mainMatches === 2 && specialMatch) return { label: "2 + Powerball", amount: 7 * multiplier };
      if (mainMatches === 1 && specialMatch) return { label: "1 + Powerball", amount: 4 * multiplier };
      if (mainMatches === 0 && specialMatch) return { label: "Powerball", amount: 4 * multiplier };
      return null;
    }
  },
  megamillions: {
    label: "Mega Millions",
    icon: "🟡",
    specialBallLabel: "Mega Ball",
    accent: "#1c75bc",
    accent2: "#ffc72c",
    previousResultsUrl: "https://www.megamillions.com/Winning-Numbers.aspx",
    resultsApi: "https://data.ny.gov/resource/5xaw-6ayf.json",
    parseResult: function (row) {
      var parts = row.winning_numbers.trim().split(/\s+/).map(Number);
      return { numbers: parts.slice(0, 5), special: Number(row.mega_ball), multiplier: Number(row.multiplier) || 1 };
    },
    // Sem Megaplier desde abril/2025: o multiplicador (2X/3X/4X/5X/10X) vem impresso em CADA aposta
    // ("01-14-27-63-64 — MB 25 — 3X"), a fonte oficial nao publica multiplicador do sorteio e a
    // aposta custa US$5.
    multiplierOnTicket: true,
    // Matriz oficial, identica a config/lottery_policy.json (MatrixID 4, conferida por
    // verify_mm_matrix.py). NAO e base x fator: 4 acertos paga 599 na base e 1000 no 2X. Tem de ser
    // a tabela. Multiplicador fora dela lanca: nao se inventa valor de premio.
    prizeTable: function (mainMatches, specialMatch, multiplier) {
      if (mainMatches === 5 && specialMatch) return { label: "JACKPOT", amount: null };
      var faixa = null;
      if (mainMatches === 5) faixa = ["5 acertos", 1000000, 2000000, 3000000, 4000000, 5000000, 10000000];
      else if (mainMatches === 4 && specialMatch) faixa = ["4 + Mega Ball", 10000, 20000, 30000, 40000, 50000, 100000];
      else if (mainMatches === 4) faixa = ["4 acertos", 599, 1000, 1500, 2000, 2500, 5000];
      else if (mainMatches === 3 && specialMatch) faixa = ["3 + Mega Ball", 200, 400, 600, 800, 1000, 2000];
      else if (mainMatches === 3) faixa = ["3 acertos", 10, 20, 30, 40, 50, 100];
      else if (mainMatches === 2 && specialMatch) faixa = ["2 + Mega Ball", 10, 20, 30, 40, 50, 100];
      else if (mainMatches === 1 && specialMatch) faixa = ["1 + Mega Ball", 4, 14, 21, 28, 35, 70];
      else if (mainMatches === 0 && specialMatch) faixa = ["Mega Ball", 2, 10, 15, 20, 25, 50];
      if (!faixa) return null;
      var coluna = [1, 2, 3, 4, 5, 10].indexOf(multiplier);
      if (coluna === -1) throw new Error("MULTIPLICADOR_FORA_DA_MATRIZ: Mega Millions " + multiplier);
      return { label: faixa[0], amount: faixa[coluna + 1] };
    }
  },
  // MEGA DA VIRADA (Mega-Sena, Caixa) — evento especial, aberto por decisao do organizador e nao
  // pelo limiar de US$500M. Jogo de RATEIO: o premio de cada faixa e o que a Caixa divulga POR
  // GANHADOR depois do sorteio (result.rateio, em reais), nunca uma tabela fixa. Aposta de 6 a 20
  // números de 1 a 60, sem bola especial nem multiplicador. A conta e a mesma do motor Python
  // (lottery_core.premio_parimutuel), com prova por forca bruta em test_megasena_prize.py.
  megasena: {
    label: "Mega da Virada",
    icon: "🍀",
    specialBallLabel: null,
    currency: "BRL",
    pick: 6,
    mainRange: [1, 60],
    betSizeRange: [6, 20],
    accent: "#209869",
    accent2: "#0b5d3b",
    // A Caixa responde 403 para quem está nos EUA (a maior parte do grupo): o link de resultados é
    // o do g1, que publica cada concurso com o rateio.
    previousResultsUrl: "https://g1.globo.com/loterias/mega-sena/",
    // Sem fonte oficial acessível dos EUA (a Caixa bloqueia): o resultado é conferido em fontes
    // públicas independentes antes de valer. A nota padrão ("automaticamente... sem digitação")
    // seria falsa aqui.
    resultNote: "O resultado é conferido em fontes públicas independentes antes de valer; o prêmio segue o rateio oficial da Caixa.",
    tiers: [
      { hits: 6, label: "Sena", plural: "Senas", jackpot: true },
      { hits: 5, label: "Quina", plural: "Quinas" },
      { hits: 4, label: "Quadra", plural: "Quadras" }
    ],
    // ticket: {numbers:[6..20]}; official: {numbers:[6], rateio:{"6":reais,"5":reais,"4":reais}}.
    // Devolve {label, amount (reais), jackpot} ou null. Faixa premiada sem rateio LEVANTA.
    prizeForTicket: function (ticket, official) {
      var self = window.LOTTERY_GAME_TYPES.megasena;
      function comb(n, k) {
        if (k < 0 || k > n) return 0;
        var r = 1;
        for (var i = 1; i <= k; i++) r = r * (n - k + i) / i;
        return Math.round(r);
      }
      var n = ticket.numbers.length;
      var k = ticket.numbers.filter(function (x) { return official.numbers.indexOf(x) !== -1; }).length;
      var partes = [], total = 0, jackpot = false;
      self.tiers.forEach(function (f) {
        var qtd = comb(k, f.hits) * comb(n - k, self.pick - f.hits);
        if (!qtd) return;
        var valor = official.rateio ? official.rateio[String(f.hits)] : undefined;
        if (typeof valor !== "number") throw new Error("RATEIO_AUSENTE: Mega-Sena " + f.label);
        total += qtd * valor;
        if (f.jackpot) jackpot = true;
        partes.push(qtd + " " + (qtd === 1 ? f.label : f.plural));
      });
      if (!partes.length) return null;
      return { label: partes.join(" + "), amount: Math.round(total * 100) / 100, jackpot: jackpot };
    }
  }
};

// O formato da aposta no data.js, num lugar so: "01-14-27-63-64 — PB 25" ou, na Mega Millions,
// "01-14-27-63-64 — MB 25 — 3X". Quem confere premio usa isto em vez de ter a propria regex.
window.LOTTERY_TICKETS = {
  parse: function (str) {
    // Mega-Sena: so os numeros, de 6 a 20, sem bola especial ("04-15-23-38-41-59").
    var plain = String(str).match(/^\s*(\d{1,2}(?:[\s-]+\d{1,2}){5,19})\s*$/);
    if (plain) {
      return { numbers: plain[1].trim().split(/[\s-]+/).map(Number), code: null, special: null, multiplier: null };
    }
    var m = String(str).match(/^([\d\s-]+?)\s*—\s*(PB|MB)\s*(\d+)(?:\s*—\s*(\d+)X)?$/);
    if (!m) return null;
    return {
      numbers: m[1].trim().split(/[\s-]+/).map(Number),
      code: m[2],
      special: Number(m[3]),
      multiplier: m[4] ? Number(m[4]) : null
    };
  },
  // Power Play e do sorteio; na Mega Millions o multiplicador e da aposta. Aposta de Mega Millions
  // sem multiplicador devolve null, e a prizeTable recusa em vez de pagar o valor base.
  multiplier: function (gt, ticket, official) {
    return gt.multiplierOnTicket ? ticket.multiplier : (official.multiplier || 1);
  }
};

window.POWERBALL_DRAWS = [
  {
    id: "2026-08-03",
    gameType: "powerball",
    drawing: {
      name: "Powerball Jackpot",
      jackpot: 707000000,
      drawDateIso: "2026-08-01T22:59:00-04:00",
      drawDateLabel: "01/08/2026 22:59 ET"
    },

    // 14 participantes, 1 cota = US$20 cada. Eduardo é o organizador: fundo já
    // disponível na conta dele, sem depósito necessário (não há recibo de transferência).
    // Os tickets são comprados de uma vez só com o fundo do bolão e são coletivos —
    // todos os participantes concorrem aos mesmos números (ver `sharedTickets` abaixo).
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 20, metodo: "Fundo próprio (organizador)", data: "31/07/2026", hora: "3:59:00 PM", status: "organizador", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "4:52:51 PM", status: "verificado", state: "NC" },
      { name: "Tatiana Bossle", cotas: 1, valor: 20, metodo: "Zelle (depósito de Gustavo Bossle)", data: "01/08/2026", hora: "11:57:41 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "4:39:47 PM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "4:43:30 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 20, metodo: "Cash App", data: "31/07/2026", hora: "4:45:18 PM", status: "verificado", state: "FL" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "4:48:11 PM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 20, metodo: "Venmo", data: "31/07/2026", hora: "4:54:29 PM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "9:12:05 PM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 20, metodo: "Zelle", data: "31/07/2026", hora: "11:41:45 PM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 20, metodo: "Zelle", data: "01/08/2026", hora: "7:12:54 AM", status: "verificado", state: "NC" },
      { name: "Amanda Quaresma", cotas: 1, valor: 20, metodo: "Venmo", data: "01/08/2026", hora: "9:02:20 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 20, metodo: "Zelle", data: "01/08/2026", hora: "12:29:15 PM", status: "verificado", state: "NC" },
      { name: "Nathalia Galeazzi Nedel", cotas: 1, valor: 20, metodo: "Zelle", data: "01/08/2026", hora: "12:36:16 PM", status: "verificado", state: "NC" }
    ],

    // Tickets comprados com o fundo do bolão (compra única por serial, valem para todos
    // os participantes). Números no formato "bolas — Powerball", todos Power Play SIM.
    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "01/08/2026 10:59 PM ET",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "274CD4C12C6766A4C", qtd: 20, jogos: "01–20",
          numeros: [
            "01-14-27-63-64 — PB 25", "01-18-37-40-48 — PB 08", "01-22-47-53-66 — PB 17",
            "02-06-17-43-60 — PB 20", "02-10-55-57-58 — PB 12", "02-13-24-34-39 — PB 26",
            "02-23-25-61-66 — PB 25", "03-04-38-65-68 — PB 26", "03-24-29-57-66 — PB 04",
            "04-08-48-51-55 — PB 16", "04-09-11-43-56 — PB 01", "04-26-47-61-62 — PB 17",
            "05-08-12-35-45 — PB 08", "05-14-30-41-46 — PB 18", "06-12-41-50-69 — PB 11",
            "06-15-26-34-37 — PB 05", "06-20-35-49-58 — PB 03", "07-12-22-51-52 — PB 07",
            "07-20-30-36-39 — PB 24", "07-31-42-63-68 — PB 09"
          ]
        },
        {
          serial: "2B30C09BAC09CBD11", qtd: 10, jogos: "21–30",
          numeros: [
            "08-38-47-59-69 — PB 12", "08-43-49-52-57 — PB 07", "09-13-33-36-58 — PB 13",
            "09-19-34-40-45 — PB 22", "10-15-30-50-59 — PB 23", "10-16-21-51-63 — PB 02",
            "10-33-40-42-67 — PB 02", "11-21-29-38-46 — PB 23", "14-19-51-54-57 — PB 19",
            "14-25-31-38-49 — PB 15"
          ]
        },
        {
          serial: "2D8EA8E168063B40F", qtd: 8, jogos: "31–38",
          numeros: [
            "15-28-48-62-65 — PB 11", "16-25-39-55-56 — PB 06", "17-20-31-44-54 — PB 03",
            "17-29-42-50-62 — PB 21", "18-22-23-60-67 — PB 13", "19-35-44-46-56 — PB 10",
            "20-27-32-59-68 — PB 14", "24-28-45-53-54 — PB 05"
          ]
        },
        {
          serial: "2C98E48806903E477", qtd: 8, jogos: "jogados separadamente",
          compradoEm: "31/07/2026 15:59 ET", valorTotal: 24,
          numeros: [
            "21-28-36-61-64 — PB 14", "23-32-33-63-69 — PB 04", "03-18-52-56-59 — PB 01",
            "16-27-44-53-62 — PB 21", "11-23-36-54-64 — PB 09", "13-26-46-49-65 — PB 16",
            "32-41-47-58-67 — PB 24", "05-28-37-60-69 — PB 20"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 280,
      valorUtilizado: 138,   // 46 tickets x US$3 (Power Play)
      valorGuardadoProximoSorteio: 142
    },

    // Preenchido manualmente após o sorteio de 01/08/2026.
    result: {
      numbers: [8, 30, 41, 48, 54],
      special: 4,
      multiplier: 2,
      checkedAt: "04/08/2026 07:25 ET",
      premiosGanhos: 16,
      jackpotHit: false,
      breakdown: ["Powerball (US$ 8.00)", "Powerball (US$ 8.00)"]
    },

    // Preenchido manualmente após conferir os tickets contra o resultado.
    // profit = prêmios ganhos - valorUtilizado (não conta o valor guardado, que é reciclado).
    // Os US$16 ganhos foram usados no sorteio seguinte (05/08) para cobrir parte da
    // compra de tickets — ver comentário em finance do draw 2026-08-05.
    profit: {
      premiosGanhos: 16,
      lucro: -122
    }
  },
  {
    id: "2026-08-05",
    gameType: "powerball",
    drawing: {
      name: "Powerball Jackpot",
      jackpot: 786000000,
      // Valor de lump sum ("Cash Value") divulgado oficialmente pela NC Lottery
      // (nclottery.com/Home, verificado 05/08/2026) — mais preciso que a estimativa
      // genérica de 50,5% do jackpot, que a loteria não usa de forma fixa (varia com
      // taxas de juros dos títulos do Tesouro no momento do sorteio).
      cashValue: 341600000,
      drawDateIso: "2026-08-05T22:59:00-04:00",
      drawDateLabel: "05/08/2026 22:59 ET"
    },

    // 15 participantes com cotas de US$10 cada (sorteio secundário)
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 8, metodo: "Saldo anterior (cobriu -US$ 2.00 do sorteio 08-03)", data: "04/08/2026", hora: "8:32 AM", status: "organizador", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:33:07 AM", status: "verificado", state: "NC" },
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:35:41 AM", status: "verificado", state: "FL" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:37:12 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "04/08/2026", hora: "8:38:45 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:40:09 AM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:40:10 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "8:45 AM", status: "verificado", state: "NC" },
      { name: "Amanda Quaresma", cotas: 1, valor: 10, metodo: "Venmo", data: "04/08/2026", hora: "8:57:41 AM", status: "verificado", state: "NC" },
      { name: "Nathalia Galeazzi Nedel", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "9:09 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "9:20 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "10:51 AM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "04/08/2026", hora: "1:15:33 PM", status: "verificado", state: "FL" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "04/08/2026", hora: "10:47 PM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "05/08/2026", hora: "11:19:57 AM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "05/08/2026 22:59 ET",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "25FCD6C065ACBBF0D", qtd: 1, jogos: "1",
          numeros: ["24-31-47-52-68 — PB 17"]
        },
        {
          serial: "2D6F455C923756663", qtd: 5, jogos: "1–5",
          numeros: [
            "35-48-49-52-56 — PB 21", "01-26-58-60-61 — PB 23", "02-23-30-43-64 — PB 22",
            "07-16-33-50-55 — PB 19", "18-21-25-42-67 — PB 11"
          ]
        },
        {
          serial: "25AE2E9403C675208", qtd: 5, jogos: "1–5",
          numeros: [
            "20-25-34-51-60 — PB 04", "20-28-31-33-58 — PB 15", "21-30-38-46-47 — PB 03",
            "22-27-29-40-62 — PB 06", "24-36-43-53-59 — PB 10"
          ]
        },
        {
          serial: "2529427987A488194", qtd: 20, jogos: "1–20",
          numeros: [
            "07-12-39-48-63 — PB 07", "07-15-18-46-49 — PB 13", "08-09-33-46-62 — PB 16",
            "08-10-23-32-55 — PB 16", "08-11-21-34-56 — PB 02", "09-12-22-45-60 — PB 22",
            "09-27-48-54-57 — PB 07", "10-16-29-42-61 — PB 12", "11-16-41-51-58 — PB 09",
            "11-26-53-63-64 — PB 14", "12-14-31-38-61 — PB 11", "13-22-41-65-68 — PB 13",
            "14-15-52-54-59 — PB 01", "15-24-33-35-66 — PB 18", "15-29-32-37-50 — PB 12",
            "16-40-45-64-67 — PB 25", "17-20-38-59-67 — PB 18", "18-23-41-53-56 — PB 26",
            "19-32-36-40-69 — PB 03", "19-42-50-51-63 — PB 01"
          ]
        },
        {
          serial: "2CD0E132C5697EA89", qtd: 20, jogos: "1–20",
          numeros: [
            "01-18-28-55-57 — PB 24", "01-25-44-64-66 — PB 24", "01-32-39-52-65 — PB 20",
            "02-07-25-61-62 — PB 14", "02-27-37-66-69 — PB 25", "02-31-36-46-57 — PB 05",
            "03-10-35-40-53 — PB 21", "03-17-30-51-68 — PB 10", "03-21-28-50-60 — PB 19",
            "04-06-26-39-57 — PB 17", "04-12-13-43-49 — PB 08", "04-19-30-65-67 — PB 08",
            "04-24-44-45-69 — PB 05", "05-08-47-58-63 — PB 23", "05-13-34-55-66 — PB 02",
            "05-17-26-54-69 — PB 15", "05-36-39-42-68 — PB 06", "06-09-23-44-65 — PB 20",
            "06-10-45-47-54 — PB 09", "06-14-22-37-43 — PB 04"
          ]
        },
        {
          serial: "22CC7A56751B4416E", qtd: 3, jogos: "1–3",
          numeros: [
            "03-14-27-34-41 — PB 26", "11-13-29-38-44 — PB 04", "17-28-37-48-62 — PB 07"
          ]
        }
      ]
    },

    // 54 tickets x US$3 (Power Play) = US$162 (51 originais + 3 do serial
    // 22CC7A56751B4416E). Arrecadado US$148 + crédito de US$16 do sorteio anterior
    // (2026-08-03) = US$164 disponível; sobra US$2 (164 - 162) guardado p/ próximo sorteio.
    finance: {
      totalArrecadado: 148,
      creditoSorteioAnterior: 16, // prêmio ganho em 2026-08-03, usado para cobrir o déficit de tickets
      valorUtilizado: 162,
      valorGuardadoProximoSorteio: 2 // 148 + 16 - 162
    },

    // Preenchido manualmente após o sorteio de 05/08/2026 (site oficial powerball.com;
    // fonte NY Open Data ainda não havia publicado no momento). Conferidos os 54 tickets
    // contra o resultado: 2 acertos de "Powerball" (sem números principais), $8 cada
    // (Power Play 2x) = $16. Sem jackpot.
    result: {
      numbers: [14, 20, 59, 60, 61],
      special: 25,
      multiplier: 2,
      checkedAt: "05/08/2026 23:13 ET",
      premiosGanhos: 16,
      jackpotHit: false,
      breakdown: ["Powerball (US$ 8.00)", "Powerball (US$ 8.00)"]
    },
    profit: {
      premiosGanhos: 16,
      lucro: -146 // 16 - 162 (valorUtilizado)
    }
  },

  // Próximo sorteio oficial após 05/08/2026 (quarta-feira): Powerball sorteia
  // segunda/quarta/sábado às 22:59 ET — o próximo dia da semana nessa lista
  // após uma quarta é sábado, 08/08/2026. Data e valores (jackpot $856M,
  // cash value $372.0M) confirmados diretamente em powerball.com em
  // 06/08/2026. Em planejamento: nenhum participante/ticket ainda —
  // participants não são uma estrutura permanente do pool (cada sorteio
  // anterior já teve uma lista diferente de participantes), então não são
  // copiados do sorteio anterior.
  {
    id: "2026-08-08",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-08-06T13:00:00-04:00",
    previousDrawId: "2026-08-05",
    drawing: {
      name: "Powerball Jackpot",
      jackpot: 856000000,
      cashValue: 372000000,
      drawDateIso: "2026-08-08T22:59:00-04:00",
      drawDateLabel: "08/08/2026 22:59 ET"
    },

    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "06/08/2026", hora: "8:58 AM", status: "organizador", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "2:10 PM", status: "verificado", state: "NC" },
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "8:59:45 AM", status: "verificado", state: "FL" },
      // Camila pagou $12 no total no mesmo Zelle; $10 é a cota deste sorteio (valor
      // abaixo). Os outros $2 são de outra coisa, não relacionada ao bolão -- confirmado
      // pelo Eduardo em 11/08/2026 (não é ajuste pendente do bolão).
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:09:06 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "06/08/2026", hora: "9:10:00 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:16:06 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:23:28 AM", status: "verificado", state: "NC" },
      { name: "Amanda Quaresma", cotas: 1, valor: 10, metodo: "Venmo", data: "06/08/2026", hora: "9:36:44 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:11:28 AM", status: "verificado", state: "FL" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:26 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "9:30 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "10:21 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "06/08/2026", hora: "6:49 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "07/08/2026", hora: "9:06:41 AM", status: "verificado", state: "FL" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "08/08/2026", hora: "12:12:45 AM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "08/08/2026 22:59 ET",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "2F9A732E08768E8FF", qtd: 1, jogos: "1",
          numeros: ["29-32-40-47-59 — PB 20"]
        },
        {
          serial: "2389B6EFC635C761F", qtd: 5, jogos: "1–5",
          numeros: [
            "20-38-39-46-57 — PB 23", "25-26-46-59-65 — PB 22", "26-27-38-45-47 — PB 25",
            "27-30-34-54-57 — PB 03", "28-41-42-49-51 — PB 17"
          ]
        },
        {
          serial: "23E483B8A39B5342C", qtd: 50, jogos: "1–50",
          numeros: [
            "01-10-20-51-64 — PB 12", "01-12-13-43-56 — PB 24", "01-15-39-54-66 — PB 18",
            "01-28-35-38-40 — PB 06", "02-11-47-50-55 — PB 26", "02-16-32-35-51 — PB 14",
            "02-24-31-53-67 — PB 07", "02-27-56-65-68 — PB 10", "03-14-28-43-45 — PB 19",
            "03-23-27-48-49 — PB 11", "03-33-36-62-69 — PB 03", "03-50-52-53-63 — PB 05",
            "04-05-14-39-63 — PB 17", "04-07-24-32-49 — PB 02", "04-23-45-46-58 — PB 10",
            "04-30-31-55-64 — PB 14", "05-07-10-57-68 — PB 20", "05-13-24-64-65 — PB 01",
            "05-17-40-44-58 — PB 04", "06-08-13-37-69 — PB 25", "06-15-22-48-61 — PB 17",
            "06-19-31-49-56 — PB 09", "06-25-55-57-62 — PB 13", "07-11-36-42-54 — PB 25",
            "07-12-29-34-66 — PB 05", "08-10-25-35-39 — PB 24", "08-12-17-50-51 — PB 15",
            "08-15-16-33-60 — PB 18", "09-12-46-55-67 — PB 13", "09-21-48-58-68 — PB 08",
            "09-23-36-38-50 — PB 21", "09-37-53-56-60 — PB 23", "10-22-37-41-43 — PB 22",
            "11-24-48-52-59 — PB 06", "11-26-44-61-62 — PB 07", "13-17-47-52-54 — PB 01",
            "13-20-29-33-44 — PB 21", "14-26-35-36-41 — PB 08", "14-31-44-60-69 — PB 16",
            "15-21-41-52-64 — PB 09", "16-22-30-53-65 — PB 19", "16-34-43-62-63 — PB 15",
            "17-21-30-33-42 — PB 03", "18-19-22-50-69 — PB 04", "18-21-23-34-67 — PB 26",
            "18-29-42-58-61 — PB 08", "18-40-49-60-63 — PB 12", "19-25-28-61-68 — PB 16",
            "19-37-42-59-66 — PB 11", "20-32-45-66-67 — PB 02"
          ]
        }
      ]
    },

    // 56 tickets (1 + 5 + 50) x US$3 (Power Play) = US$168. carryForward = saldo
    // remanescente do sorteio anterior (valorGuardadoProximoSorteio, $2) + prêmios
    // CONFIRMADOS do sorteio anterior (premiosGanhos oficial, $16) = $18. Nunca conta
    // um prêmio não confirmado — o sorteio 2026-08-05 já tem resultado oficial e
    // premiosGanhos confirmado, então esse valor é seguro de usar aqui.
    finance: {
      totalArrecadado: 150, // 15 participantes x $10 (contribuição alocada a este sorteio); Rodrigo Hajj entrou em 08/08/2026
      creditoSorteioAnterior: 18, // 2 (saldo) + 16 (prêmios confirmados) - 0 (nada usado ainda)
      valorUtilizado: 168, // 56 tickets x $3 (Power Play)
      valorGuardadoProximoSorteio: 0, // 150 + 18 - 168 = 0
      // Camila Ribeiro pagou $12 no mesmo Zelle; $2 são de outra coisa, não relacionada
      // ao bolão -- confirmado pelo Eduardo em 11/08/2026. Não é pendência do bolão.
      ajustesPendentes: 0
    },

    result: {
      numbers: [5, 9, 35, 54, 63],
      special: 7,
      multiplier: 3,
      checkedAt: "09/08/2026 07:45 ET",
      premiosGanhos: 24,
      jackpotHit: false,
      breakdown: ["2x Powerball"]
    },
    profit: null
  },

  // ── Próximo sorteio: segunda-feira, 10/08/2026 ──────────────────────────────────────────
  // Powerball sorteia segunda/quarta/sábado às 22:59 ET; o próximo dia dessa lista após o
  // sábado 08/08 é segunda 10/08. Data, jackpot ($905M) e cash value ($391.9M) confirmados
  // diretamente em powerball.com em 09/08/2026 — a mesma página que confirma o resultado de
  // 08/08 (5 9 35 54 63 | PB 7, Power Play 3x) que já está gravado acima.
  //
  // creditoSorteioAnterior = valorGuardadoProximoSorteio do 08/08 ($0) + prêmios CONFIRMADOS do
  // 08/08 ($24, resultado oficial já gravado) - nada distribuído ($0) = $24.
  //
  // O Eduardo entrou neste sorteio em 09/08/2026 08:40 AM (America/New_York), inicialmente sem
  // valor/método definidos (ficaram nulos até ele decidir quanto ia contribuir). Mais tarde no
  // mesmo dia ele confirmou $10 — mesmo valor por cota dos demais participantes — via fundo
  // próprio (sem transferência bancária, por isso sem txId no sidecar privado).
  {
    id: "2026-08-10",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-08-09T08:40:00-04:00",
    previousDrawId: "2026-08-08",
    drawing: {
      name: "Powerball Jackpot",
      jackpot: 905000000,
      cashValue: 391900000,
      drawDateIso: "2026-08-10T22:59:00-04:00",
      drawDateLabel: "10/08/2026 22:59 ET"
    },

    participants: [
      {
        name: "Eduardo Ferrari",
        cotas: 1,
        valor: 10,
        metodo: "Fundo próprio (organizador)",
        data: "09/08/2026",
        hora: "8:40 AM",
        status: "organizador",
        state: "NC"
      },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "9:00:45 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "09/08/2026", hora: "9:42:55 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "9:46:39 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "9:54:35 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "10:03:04 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "11:04:07 AM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "09/08/2026", hora: "11:23:59 AM", status: "verificado", state: "FL" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "11:49 AM", status: "verificado", state: "FL" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "12:10 PM", status: "verificado", state: "NC" },
      // Zelle veio da conta empresarial "PS Place LLC" (memo "JORGE FL") — confirmado
      // pelo Eduardo que é o Jorge, mesma pessoa dos sorteios anteriores.
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "12:13 PM", status: "verificado", state: "FL" },
      { name: "Amanda Quaresma", cotas: 1, valor: 10, metodo: "Venmo", data: "09/08/2026", hora: "12:14:40 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "09/08/2026", hora: "12:45 PM", status: "verificado", state: "NC" },
      // Samuel pagou os $10 deste sorteio junto com os $10 do 2026-08-12 num unico Zelle de
      // $20, recebido em 12/08/2026 -- corrigido de "cash" para Zelle. A referencia da
      // transacao fica SO no segredo privado: este arquivo e servido publicamente.
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "12/08/2026", hora: "7:18 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "10/08/2026", hora: "3:03:24 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "10/08/2026 22:59 ET",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "207F604D666D98DE7", qtd: 8, jogos: "1–8",
          numeros: [
            "22-26-47-61-67 — PB 02", "23-26-27-34-69 — PB 18", "24-25-46-49-58 — PB 09",
            "27-38-39-46-65 — PB 04", "28-31-45-54-56 — PB 05", "33-41-42-47-64 — PB 06",
            "34-35-42-63-65 — PB 16", "40-41-51-53-60 — PB 26"
          ]
        },
        {
          serial: "2F4D8C413A888EA86", qtd: 50, jogos: "1–50",
          numeros: [
            "01-06-16-57-62 — PB 03", "01-10-24-41-63 — PB 01", "01-22-59-64-69 — PB 11",
            "01-28-50-53-55 — PB 05", "02-07-31-46-68 — PB 13", "02-13-35-59-66 — PB 09",
            "02-16-28-33-51 — PB 20", "02-26-49-55-64 — PB 07", "03-05-35-52-58 — PB 22",
            "03-10-18-38-51 — PB 06", "03-20-23-36-56 — PB 16", "03-22-28-39-68 — PB 12",
            "04-09-36-43-67 — PB 19", "04-17-27-55-58 — PB 15", "04-23-29-47-54 — PB 15",
            "04-25-31-32-37 — PB 11", "05-06-11-44-59 — PB 16", "05-07-30-32-50 — PB 24",
            "05-12-19-38-66 — PB 05", "06-14-39-49-63 — PB 18", "06-17-19-36-41 — PB 23",
            "07-15-16-40-64 — PB 13", "07-45-62-65-66 — PB 08", "08-15-56-60-69 — PB 17",
            "08-17-21-43-52 — PB 24", "08-35-40-44-67 — PB 13", "08-48-49-54-59 — PB 21",
            "09-11-24-39-54 — PB 10", "09-12-16-42-55 — PB 25", "09-18-27-45-48 — PB 02",
            "10-21-34-47-56 — PB 26", "10-29-48-57-68 — PB 17", "10-31-40-61-62 — PB 23",
            "11-12-32-47-62 — PB 07", "11-14-29-34-51 — PB 21", "11-40-52-65-68 — PB 03",
            "12-43-53-58-63 — PB 19", "13-18-24-60-61 — PB 08", "13-23-32-45-52 — PB 20",
            "13-42-44-50-69 — PB 14", "14-20-25-43-61 — PB 22", "14-36-37-53-57 — PB 01",
            "15-21-22-35-50 — PB 25", "15-25-30-36-45 — PB 12", "17-34-44-57-60 — PB 04",
            "18-26-29-37-58 — PB 07", "19-20-37-52-62 — PB 23", "19-21-33-46-48 — PB 14",
            "20-30-33-38-67 — PB 06", "21-27-30-49-66 — PB 10"
          ]
        }
      ]
    },

    // 58 tickets (8 + 50) x US$3 (Power Play) = US$174. Arrecadado US$150 + crédito de
    // US$24 do sorteio anterior (2026-08-08) = US$174 disponível — bate exato, nada sobra.
    // Comprovante NC Education Lottery, pedido #2CBCCF0B2A2761EDD.
    finance: {
      totalArrecadado: 150,
      creditoSorteioAnterior: 24,
      valorUtilizado: 174,
      valorGuardadoProximoSorteio: 0,
      ajustesPendentes: 0
    },

    result: {
      numbers: [6, 37, 54, 55, 64],
      special: 10,
      multiplier: 3,
      checkedAt: "11/08/2026 11:07 ET",
      premiosGanhos: 24,
      jackpotHit: false,
      breakdown: ["1x 1 + Powerball", "1x Powerball"]
    },
    profit: null
  },

  {
    id: "2026-08-12",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-08-11T10:26:07-04:00",
    previousDrawId: "2026-08-10",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 1000000000,
      cashValue: 433100000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-08-11T19:30:37Z",
      jackpotDrawId: "2026-08-12",
      drawDateIso: "2026-08-12T22:59:00-04:00",
      drawDateLabel: "12/08/2026 22:59 ET"
    },

    // BOLAO ABERTO. Participantes entram progressivamente conforme os pagamentos sao
    // confirmados (reconciliacao via Gmail — ver auditoria de pagamentos de 11/08/2026).
    // Eduardo Ferrari (organizador) usa sempre a data/hora do primeiro pagamento recebido
    // no sorteio, por padrao explicito do Eduardo.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "11/08/2026", hora: "9:17:36 AM", status: "organizador", state: "NC" },
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "9:17:36 AM", status: "verificado", state: "FL" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "9:45:58 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "9:46:43 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "11/08/2026", hora: "10:00:30 AM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "10:03:42 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "10:25:42 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "12:29 PM", status: "verificado", state: "TX" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "12:34 PM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "4:11 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "11/08/2026", hora: "4:56:24 PM", status: "verificado", state: "FL" },
      { name: "Amanda Quaresma", cotas: 1, valor: 10, metodo: "Venmo", data: "11/08/2026", hora: "5:09:10 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "8:54 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "11/08/2026", hora: "8:55 PM", status: "verificado", state: "FL" },
      // Os outros $10 deste mesmo Zelle de $20 cobrem o sorteio 2026-08-10 -- ver correcao la.
      // Referencia da transacao: apenas no segredo privado, nunca aqui.
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "12/08/2026", hora: "7:18 AM", status: "verificado", state: "NC" },
      { name: "Nathalia Galeazzi Nedel", cotas: 1, valor: 10, metodo: "Zelle", data: "12/08/2026", hora: "9:37 AM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "12/08/2026 1:32 PM ET",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "229FA152FDBC296D5", qtd: 1, jogos: "1",
          numeros: [
            "30-38-46-47-59 — PB 06"
          ]
        },
        {
          serial: "2C7E74FE1ED4B124A", qtd: 10, jogos: "1–10",
          numeros: [
            "16-33-48-53-61 — PB 26", "17-22-40-46-49 — PB 01", "17-26-41-47-50 — PB 20",
            "19-23-32-57-58 — PB 23", "20-21-45-52-58 — PB 18", "20-33-39-43-46 — PB 16",
            "23-30-42-63-67 — PB 02", "23-34-39-50-65 — PB 21", "26-29-31-46-69 — PB 07",
            "26-45-55-59-62 — PB 21"
          ]
        },
        {
          serial: "2F182CC787CA16571", qtd: 50, jogos: "1–50",
          numeros: [
            "01-03-14-32-66 — PB 03", "01-06-30-37-52 — PB 01", "01-08-28-62-69 — PB 16",
            "01-18-20-35-56 — PB 24", "01-36-38-39-48 — PB 04", "02-08-29-52-65 — PB 26",
            "02-09-17-32-48 — PB 18", "02-21-25-56-66 — PB 02", "02-24-33-40-55 — PB 05",
            "02-27-42-57-60 — PB 13", "03-09-30-56-58 — PB 23", "03-22-41-52-53 — PB 15",
            "03-25-26-36-63 — PB 15", "03-27-28-54-65 — PB 12", "04-05-21-34-60 — PB 25",
            "04-12-51-53-57 — PB 09", "04-13-28-42-49 — PB 03", "04-44-48-67-69 — PB 08",
            "05-10-37-58-61 — PB 05", "05-16-23-43-64 — PB 04", "05-18-39-41-54 — PB 21",
            "05-19-29-40-56 — PB 12", "06-13-23-48-60 — PB 22", "06-14-19-47-69 — PB 22",
            "06-32-43-55-68 — PB 08", "06-33-35-42-45 — PB 17", "07-12-15-36-58 — PB 19",
            "07-18-25-34-37 — PB 03", "07-29-33-60-64 — PB 12", "07-31-54-59-66 — PB 13",
            "08-16-31-45-68 — PB 11", "08-22-27-64-67 — PB 14", "08-35-43-44-59 — PB 16",
            "09-28-44-53-60 — PB 02", "09-29-47-54-62 — PB 24", "10-12-41-59-69 — PB 24",
            "10-21-27-46-55 — PB 19", "10-31-38-50-67 — PB 18", "11-15-20-44-51 — PB 11",
            "11-17-36-57-62 — PB 10", "11-24-25-49-54 — PB 06", "11-30-31-40-61 — PB 25",
            "11-37-50-63-66 — PB 09", "12-22-37-45-65 — PB 07", "13-19-36-50-68 — PB 08",
            "13-24-51-56-63 — PB 09", "14-16-18-51-67 — PB 10", "14-25-27-41-68 — PB 17",
            "15-24-35-53-64 — PB 20", "15-34-38-49-61 — PB 14"
          ]
        }
      ]
    },

    // 61 tickets (1 + 10 + 50) x US$3 (Power Play) = US$183. Arrecadado US$160 + credito de
    // US$24 do sorteio anterior (2026-08-10) = US$184 disponivel — sobra US$1. Deposito no
    // saldo da NC Education Lottery (cartao) + saldo ja existente cobriram a compra; referencia
    // de transacao fica so no comprovante privado, nunca aqui.
    finance: {
      totalArrecadado: 160,
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 24,
      valorUtilizado: 183,
      valorGuardadoProximoSorteio: 1,
      ajustesPendentes: 0
    },

    result: {
      numbers: [4, 26, 66, 67, 69],
      special: 9,
      multiplier: 2,
      checkedAt: "13/08/2026 07:46 ET",
      premiosGanhos: 38,
      jackpotHit: false,
      breakdown: ["2x 1 + Powerball", "1x 3 acertos", "1x Powerball"]
    },
    profit: null
  },

  {
    id: "2026-10-28",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-10-27T15:10:40-04:00",
    previousDrawId: "2026-08-12",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 716000000,
      cashValue: 307200000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-10-27T19:13:22Z",
      jackpotDrawId: "2026-10-28",
      drawDateIso: "2026-10-28T22:59:00-04:00",
      drawDateLabel: "28/10/2026 22:59 ET"
    },

    // BOLAO ABERTO. Pagamentos de 27/10/2026 reconciliados via Gmail (Zelle/Venmo/Cash App);
    // referencias de transacao apenas no registro privado, nunca aqui.
    participants: [
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:01:51 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:20:47 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:22:21 PM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:22:23 PM", status: "verificado", state: "TX" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "27/10/2026", hora: "1:32:08 PM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:34:14 PM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:35:02 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "1:37:18 PM", status: "verificado", state: "FL" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "27/10/2026", hora: "2:51:16 PM", status: "verificado", state: "FL" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "2:55:24 PM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "6:16:27 PM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "27/10/2026", hora: "6:26:30 PM", status: "verificado", state: "NC" },
      { name: "Amanda Quaresma", cotas: 1, valor: 10, metodo: "Venmo", data: "27/10/2026", hora: "6:29:17 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "28/10/2026", hora: "1:51:40 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "28/10/2026 1:44 PM ET (+ compra complementar no mesmo dia)",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "24FDE3900D43FAD2F", qtd: 1, jogos: "1",
          numeros: [
            "39-42-44-56-61 — PB 26"
          ]
        },
        {
          serial: "214F3A88C84CC678B", qtd: 5, jogos: "1–5",
          numeros: [
            "24-37-38-57-65 — PB 13", "26-29-32-33-63 — PB 16", "26-45-46-61-66 — PB 14",
            "28-36-47-49-66 — PB 15", "32-34-45-55-69 — PB 04"
          ]
        },
        {
          serial: "2A62882BEAAB59CAF", qtd: 50, jogos: "1–50",
          numeros: [
            "01-02-40-49-64 — PB 11", "01-10-21-42-55 — PB 17", "01-19-24-45-60 — PB 09",
            "01-41-58-66-67 — PB 15", "02-04-17-62-69 — PB 08", "02-05-27-32-54 — PB 11",
            "02-08-31-38-55 — PB 08", "02-13-26-41-42 — PB 25", "03-06-11-39-48 — PB 26",
            "03-15-32-38-41 — PB 22", "03-22-47-58-61 — PB 24", "03-24-35-50-56 — PB 10",
            "04-13-19-39-40 — PB 16", "04-53-56-57-64 — PB 01", "05-10-16-39-41 — PB 02",
            "05-14-18-35-66 — PB 22", "05-37-40-50-61 — PB 06", "06-10-25-34-47 — PB 24",
            "06-16-23-43-66 — PB 19", "06-21-49-52-53 — PB 01", "06-30-31-46-59 — PB 13",
            "07-11-28-35-64 — PB 14", "07-17-30-33-68 — PB 10", "07-38-42-63-67 — PB 23",
            "08-25-37-41-46 — PB 04", "08-29-48-51-57 — PB 06", "09-16-25-54-64 — PB 21",
            "09-22-23-46-48 — PB 16", "09-26-27-36-43 — PB 07", "11-12-18-33-42 — PB 25",
            "11-25-32-56-58 — PB 18", "11-27-38-51-52 — PB 21", "12-15-23-44-51 — PB 12",
            "12-17-29-60-67 — PB 05", "12-21-26-57-62 — PB 18", "13-16-20-57-60 — PB 03",
            "13-22-31-56-65 — PB 22", "14-28-51-54-61 — PB 19", "14-36-52-63-69 — PB 05",
            "14-47-48-55-60 — PB 03", "15-27-60-62-64 — PB 15", "15-50-54-58-59 — PB 20",
            "18-34-49-65-68 — PB 23", "19-20-35-51-58 — PB 17", "20-23-36-39-53 — PB 11",
            "20-24-29-55-59 — PB 02", "21-30-43-54-67 — PB 12", "21-33-36-44-50 — PB 09",
            "22-25-43-52-59 — PB 20", "22-29-35-68-69 — PB 07"
          ]
        },
        {
          serial: "24FB3868DF05CEC00", qtd: 3, jogos: "1–3",
          numeros: [
            "08-09-19-50-65 — PB 05", "23-37-45-62-68 — PB 23", "24-28-43-46-63 — PB 19"
          ]
        }
      ]
    },

    // 59 tickets (1 + 5 + 50 + 3) x US$3 (Power Play) = US$177. Arrecadado US$140 + credito de
    // US$39 do sorteio anterior (2026-08-12) = US$179 disponivel — sobra US$2. A serie de 3
    // tickets e uma compra complementar, depois do pagamento de 28/10 13:51. Deposito no
    // saldo da NC Education Lottery (cartao) + saldo ja existente cobriram a compra; referencia
    // de transacao fica so no comprovante privado, nunca aqui.
    finance: {
      totalArrecadado: 140, // 14 participantes x $10 (pagamentos de 27 e 28/10/2026)
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 39,
      valorUtilizado: 177,
      valorGuardadoProximoSorteio: 2,
      ajustesPendentes: 0
    },

    result: {
      numbers: [11, 13, 16, 47, 60],
      special: 13,
      multiplier: 2,
      checkedAt: "29/10/2026 06:59 ET",
      premiosGanhos: 30,
      jackpotHit: false,
      breakdown: ["2x Powerball", "1x 3 acertos"]
    },
    profit: null
  },
  {
    id: "2026-10-31",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-10-29T07:16:00-04:00",
    previousDrawId: "2026-10-28",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 760000000,
      cashValue: 326000000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-10-29T11:10:00Z",
      jackpotDrawId: "2026-10-31",
      drawDateIso: "2026-10-31T22:59:00-04:00",
      drawDateLabel: "31/10/2026 22:59 ET"
    },

    // BOLAO ABERTO. Pagamentos de 29/10/2026 reconciliados via Gmail (Zelle) + cota do
    // organizador; referencias de transacao apenas no registro privado, nunca aqui.
    participants: [
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "7:03:23 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "7:04:07 AM", status: "verificado", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "29/10/2026", hora: "7:15:08 AM", status: "organizador", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "7:45:40 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "7:56:16 AM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "29/10/2026", hora: "8:05:22 AM", status: "verificado", state: "FL" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "29/10/2026", hora: "9:48:22 AM", status: "verificado", state: "NC" },
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "10:38:37 AM", status: "verificado", state: "FL" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "10:49:33 AM", status: "verificado", state: "TX" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "10:59:09 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "12:55:43 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "2:03:11 PM", status: "verificado", state: "FL" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "7:14:47 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "29/10/2026", hora: "8:00:41 PM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "31/10/2026", hora: "11:18:45 AM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "31/10/2026",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "24574BF67FEC6E21A", qtd: 10, jogos: "1–10",
          numeros: [
            "19-37-50-59-64 — PB 22", "20-24-31-39-55 — PB 20", "21-22-36-57-61 — PB 05",
            "21-26-30-41-48 — PB 13", "22-26-64-67-69 — PB 12", "23-25-32-44-68 — PB 19",
            "23-36-48-53-56 — PB 17", "25-27-36-42-66 — PB 14", "26-35-47-60-68 — PB 19",
            "29-30-43-46-55 — PB 02"
          ]
        },
        {
          serial: "27323FD3B649CE903", qtd: 50, jogos: "1–50",
          numeros: [
            "01-02-46-49-67 — PB 15", "01-04-22-38-51 — PB 12", "01-16-37-48-61 — PB 13",
            "01-43-45-52-58 — PB 03", "02-04-45-63-64 — PB 26", "02-07-09-42-68 — PB 14",
            "02-17-31-52-53 — PB 06", "03-04-16-55-65 — PB 26", "03-05-13-40-64 — PB 21",
            "03-08-30-33-56 — PB 06", "03-26-27-59-62 — PB 24", "03-28-34-45-67 — PB 23",
            "04-12-13-57-60 — PB 20", "04-23-33-42-49 — PB 09", "05-09-49-52-56 — PB 07",
            "05-16-29-36-44 — PB 05", "05-20-41-54-61 — PB 04", "05-30-38-59-65 — PB 20",
            "06-13-50-51-66 — PB 11", "06-14-35-39-54 — PB 25", "06-15-17-49-62 — PB 04",
            "06-28-37-47-57 — PB 15", "07-10-24-35-63 — PB 07", "07-23-61-64-66 — PB 08",
            "07-40-45-53-62 — PB 13", "08-15-19-53-66 — PB 02", "08-17-46-50-57 — PB 18",
            "08-20-37-43-51 — PB 01", "08-22-25-34-49 — PB 16", "09-11-14-33-58 — PB 01",
            "09-18-48-62-69 — PB 18", "09-22-24-47-50 — PB 10", "10-17-20-60-65 — PB 10",
            "10-21-29-37-54 — PB 16", "10-38-47-52-55 — PB 25", "11-12-25-46-69 — PB 07",
            "11-21-39-40-42 — PB 04", "11-29-31-38-48 — PB 22", "11-32-34-43-56 — PB 08",
            "12-18-32-47-51 — PB 12", "12-23-28-40-59 — PB 09", "13-27-34-63-68 — PB 24",
            "14-15-31-44-59 — PB 23", "14-24-27-32-57 — PB 18", "15-28-41-58-69 — PB 21",
            "16-19-39-43-68 — PB 03", "18-33-44-54-67 — PB 03", "18-35-41-45-66 — PB 17",
            "19-21-28-60-63 — PB 05", "19-25-40-58-65 — PB 11"
          ]
        }
      ]
    },

    // 60 tickets (10 + 50) x US$3 (Power Play) = US$180. Arrecadado US$150 + credito de US$32
    // do sorteio anterior (2026-10-28) = US$182 disponivel — sobra US$2. Referencia de
    // transacao fica so no comprovante privado, nunca aqui.
    finance: {
      totalArrecadado: 150, // 15 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior (US$30) + o que ficou guardado (US$2). Derivado do que esta
      // gravado, nao arbitrado aqui.
      creditoSorteioAnterior: 32,
      valorUtilizado: 180,
      valorGuardadoProximoSorteio: 2,
      ajustesPendentes: 0
    },

    result: {
      numbers: [2, 4, 18, 50, 56],
      special: 20,
      multiplier: 3,
      checkedAt: "01/11/2026 07:05 ET",
      premiosGanhos: 36,
      jackpotHit: false,
      breakdown: ["2x Powerball", "1x 1 + Powerball"]
    },
    profit: null
  },
  {
    id: "2026-11-02",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-11-01T07:19:40-05:00",
    previousDrawId: "2026-10-31",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 793000000,
      cashValue: 339900000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-11-01T12:19:00Z",
      jackpotDrawId: "2026-11-02",
      drawDateIso: "2026-11-02T22:59:00-05:00",
      drawDateLabel: "02/11/2026 22:59 ET"
    },

    // BOLAO ABERTO. Cota do organizador; os pagamentos entram conforme chegam (Zelle/Venmo/
    // Cash App), referencias de transacao apenas no registro privado, nunca aqui.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "01/11/2026", hora: "7:19:40 AM", status: "organizador", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "01/11/2026", hora: "8:54:35 AM", status: "verificado", state: "FL" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "11:31:39 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "11:33:17 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "12:34:06 PM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "12:38:35 PM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "1:21:51 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "2:05:08 PM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "2:39:17 PM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "3:04:09 PM", status: "verificado", state: "TX" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "01/11/2026", hora: "3:07:26 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "01/11/2026", hora: "3:37:53 PM", status: "verificado", state: "FL" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "02/11/2026", hora: "1:18:08 PM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "02/11/2026", hora: "1:50:44 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "02/11/2026",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "29A4C06AFA902E02A", qtd: 50, jogos: "1–50",
          numeros: [
            "01-12-19-62-68 — PB 03", "01-15-44-58-69 — PB 11", "01-21-28-46-59 — PB 06",
            "01-33-52-53-60 — PB 22", "02-09-41-44-54 — PB 12", "02-18-29-55-59 — PB 24",
            "02-31-36-43-60 — PB 03", "03-13-20-32-63 — PB 18", "03-17-31-50-52 — PB 26",
            "03-23-26-34-54 — PB 01", "03-29-40-56-60 — PB 12", "04-10-47-49-56 — PB 09",
            "04-11-35-54-64 — PB 24", "04-24-31-38-63 — PB 09", "05-07-33-34-68 — PB 23",
            "05-10-36-61-69 — PB 26", "05-25-38-53-66 — PB 08", "05-39-58-60-62 — PB 15",
            "06-12-45-47-54 — PB 05", "06-15-25-41-46 — PB 16", "06-22-23-35-62 — PB 19",
            "07-18-42-51-63 — PB 11", "07-20-48-59-62 — PB 25", "07-23-24-45-52 — PB 20",
            "08-11-31-32-39 — PB 10", "08-12-44-53-67 — PB 15", "08-13-46-48-49 — PB 19",
            "08-16-37-57-63 — PB 21", "09-14-39-40-61 — PB 13", "09-22-48-50-57 — PB 10",
            "09-30-33-55-58 — PB 22", "10-17-55-66-67 — PB 21", "11-13-24-37-50 — PB 14",
            "12-20-30-37-65 — PB 04", "13-16-39-52-56 — PB 08", "14-21-27-44-51 — PB 04",
            "14-30-43-47-68 — PB 16", "14-42-45-65-67 — PB 01", "15-19-29-34-42 — PB 07",
            "15-26-30-48-67 — PB 13", "16-21-25-36-47 — PB 14", "16-26-28-41-49 — PB 17",
            "17-26-43-64-65 — PB 25", "18-21-45-53-56 — PB 07", "18-23-57-58-61 — PB 20",
            "19-24-28-66-69 — PB 02", "19-27-32-46-65 — PB 06", "20-38-41-43-57 — PB 23",
            "22-27-59-61-64 — PB 05", "25-28-33-50-51 — PB 18"
          ]
        },
        {
          serial: "266E9C1CF29A371B1", qtd: 2, jogos: "51–52",
          numeros: [
            "32-37-40-68-69 — PB 02", "35-36-42-49-55 — PB 17"
          ]
        },
        {
          serial: "29322C5292E65CDCE", qtd: 4, jogos: "53–56",
          numeros: [
            "02-10-27-35-40 — PB 18", "04-06-51-55-65 — PB 01", "07-29-58-64-66 — PB 10",
            "11-17-22-34-38 — PB 06"
          ]
        },
        {
          serial: "2E1A0A927A7B91003", qtd: 3, jogos: "57–59",
          numeros: [
            "01-32-42-61-66 — PB 02", "03-30-38-59-69 — PB 24", "21-22-40-49-54 — PB 07"
          ]
        }
      ]
    },

    // 59 tickets (50 + 2 + 4 + 3) x US$3 (Power Play) = US$177. Arrecadado US$140 + credito de US$38
    // do sorteio anterior (2026-10-31) = US$178 disponivel — sobra US$1. Referencia de
    // transacao fica so no comprovante privado, nunca aqui.
    finance: {
      totalArrecadado: 140, // 14 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior (US$36) + o que ficou guardado (US$2). Derivado do que esta
      // gravado, nao arbitrado aqui.
      creditoSorteioAnterior: 38,
      valorUtilizado: 177,
      valorGuardadoProximoSorteio: 1,
      ajustesPendentes: 0
    },

    result: {
      numbers: [7, 23, 29, 64, 66],
      special: 23,
      multiplier: 4,
      checkedAt: "03/11/2026 12:00 ET",
      premiosGanhos: 432,
      jackpotHit: false,
      breakdown: ["1x 1 + Powerball", "1x Powerball", "1x 4 acertos"]
    },
    profit: null
  },

  {
    id: "2026-11-04",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-11-03T08:20:48-05:00",
    previousDrawId: "2026-11-02",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 835000000,
      cashValue: 357900000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-11-03T13:19:49Z",
      jackpotDrawId: "2026-11-04",
      drawDateIso: "2026-11-04T22:59:00-05:00",
      drawDateLabel: "04/11/2026 22:59 ET"
    },

    // BOLAO ABERTO. As 14 cotas dos ganhadores de 02/11 sao pagas pela reserva deles
    // (config/lottery_reserves.json); quem entra depois paga a propria cota (Zelle/Venmo/Cash App).
    participants: [
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "FL" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "03/11/2026", hora: "8:20:48 AM", status: "verificado", state: "TX" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "03/11/2026", hora: "10:45:59 AM", status: "verificado", state: "ON" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "04/11/2026",
      valorPorTicket: 3, // Power Play
      series: [
        {
          serial: "27614C449EAFB386B", qtd: 50, jogos: "1–50",
          numeros: [
            "01-13-14-32-58 — PB 23", "01-20-28-41-64 — PB 24", "01-22-25-44-55 — PB 10",
            "02-06-09-43-46 — PB 15", "02-22-35-62-67 — PB 03", "02-23-27-59-64 — PB 06",
            "02-28-37-51-61 — PB 03", "03-12-40-43-45 — PB 15", "03-19-57-62-66 — PB 09",
            "03-32-47-50-69 — PB 18", "04-09-25-45-68 — PB 16", "04-10-36-57-67 — PB 05",
            "04-32-37-53-66 — PB 14", "04-33-43-56-61 — PB 04", "05-06-08-38-69 — PB 04",
            "05-10-21-41-52 — PB 11", "05-17-43-54-66 — PB 17", "05-31-36-49-60 — PB 06",
            "06-17-26-39-52 — PB 21", "07-08-26-46-59 — PB 08", "07-10-14-37-64 — PB 09",
            "07-16-40-56-65 — PB 25", "07-35-42-57-58 — PB 24", "08-24-25-47-58 — PB 26",
            "09-12-59-60-66 — PB 20", "09-18-31-48-63 — PB 23", "10-11-18-40-53 — PB 20",
            "11-16-42-46-51 — PB 07", "11-24-31-45-62 — PB 12", "12-20-39-54-65 — PB 14",
            "12-23-36-50-63 — PB 13", "13-20-48-52-61 — PB 26", "13-22-28-49-59 — PB 02",
            "13-27-33-44-68 — PB 12", "14-15-30-48-67 — PB 08", "14-21-35-38-49 — PB 16",
            "15-19-44-51-58 — PB 01", "15-24-33-38-63 — PB 11", "16-17-34-55-60 — PB 01",
            "16-30-41-53-54 — PB 07", "17-29-30-37-68 — PB 22", "18-24-34-57-61 — PB 18",
            "18-29-36-62-65 — PB 22", "19-25-34-54-69 — PB 21", "21-23-34-44-48 — PB 19",
            "21-29-55-56-64 — PB 13", "22-27-29-42-63 — PB 02", "23-38-46-47-53 — PB 10",
            "26-30-31-40-51 — PB 25", "28-35-39-50-68 — PB 19"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 150, // 15 participante(s), soma das contribuicoes no banco
      // ZERO por decisao do organizador (2026-11-03): o premio de 02/11 + o guardado (US$433) e so
      // dos 14 daquele sorteio. Ele paga as 14 cotas deles aqui (contam em totalArrecadado) e o
      // resto (US$293) fica na reserva dos ganhadores, fora do caixa deste sorteio.
      creditoSorteioAnterior: 0,
      valorUtilizado: 150, // 50 x US$3 (Power Play)
      valorGuardadoProximoSorteio: 0,
      ajustesPendentes: 0
    },

    result: {
      numbers: [15, 34, 41, 53, 56],
      special: 21,
      multiplier: 2,
      checkedAt: "05/11/2026 12:36 ET",
      premiosGanhos: 16,
      jackpotHit: false,
      breakdown: ["1x Powerball", "1x 1 + Powerball"]
    },
    profit: null
  },

  {
    id: "2026-11-06",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-05T09:12:33-05:00",
    previousDrawId: "2026-11-04",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 505000000,
      cashValue: 213300000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-05T14:12:33Z",
      jackpotDrawId: "2026-11-06",
      drawDateIso: "2026-11-06T23:00:00-05:00",
      drawDateLabel: "06/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "05/11/2026", hora: "9:12:33 AM", status: "organizador", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "FL" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "05/11/2026", hora: "10:00:33 AM", status: "verificado", state: "TX" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "05/11/2026", hora: "12:55:02 PM", status: "verificado", state: "ON" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "06/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "218E12E79107B982B", qtd: 33, jogos: "1–33",
          numeros: [
            "01-08-14-40-45 — MB 02 — 5X", "01-21-28-47-58 — MB 13 — 3X", "02-05-44-45-47 — MB 18 — 3X",
            "02-18-52-57-65 — MB 02 — 2X", "03-05-46-53-66 — MB 11 — 2X", "03-12-31-42-55 — MB 01 — 3X",
            "04-13-49-58-70 — MB 19 — 3X", "04-14-15-41-66 — MB 24 — 3X", "05-07-31-34-38 — MB 04 — 4X",
            "06-16-19-33-67 — MB 16 — 2X", "06-36-41-60-63 — MB 10 — 2X", "07-42-43-51-64 — MB 03 — 2X",
            "07-44-54-61-70 — MB 15 — 2X", "08-10-23-48-67 — MB 09 — 4X", "09-12-29-48-59 — MB 08 — 3X",
            "09-23-47-50-68 — MB 21 — 3X", "10-20-32-43-45 — MB 17 — 4X", "10-21-37-44-55 — MB 11 — 5X",
            "11-17-19-34-36 — MB 09 — 4X", "11-22-25-38-57 — MB 14 — 2X", "13-24-34-51-53 — MB 22 — 3X",
            "15-24-29-50-63 — MB 13 — 10X", "16-20-27-35-60 — MB 07 — 3X", "16-37-39-62-65 — MB 06 — 2X",
            "17-25-26-33-52 — MB 12 — 4X", "18-26-41-59-68 — MB 20 — 5X", "21-40-54-62-69 — MB 14 — 10X",
            "22-26-32-49-53 — MB 23 — 4X", "27-39-54-56-64 — MB 21 — 3X", "28-30-33-56-61 — MB 05 — 2X",
            "30-35-46-50-69 — MB 20 — 2X", "29-42-46-60-61 — MB 22 — 2X", "18-19-25-66-69 — MB 05 — 2X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 150, // 15 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 16,
      valorUtilizado: 165, // 33 x US$5
      valorGuardadoProximoSorteio: 1, // 150 + 16 - 165
      ajustesPendentes: 0
    },

    result: {
      numbers: [27, 34, 44, 53, 64],
      special: 1,
      multiplier: 1,
      checkedAt: "07/11/2026 11:38 ET",
      premiosGanhos: 15,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-11-10",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-07T09:27:24-05:00",
    previousDrawId: "2026-11-06",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 529000000,
      cashValue: 224200000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-07T14:43:41Z",
      jackpotDrawId: "2026-11-10",
      drawDateIso: "2026-11-10T23:00:00-05:00",
      drawDateLabel: "10/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "FL" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "07/11/2026", hora: "8:43:46 AM", status: "organizador", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "09/11/2026", hora: "9:41:07 AM", status: "verificado", state: "ON" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Reserva dos ganhadores de 02/11", data: "07/11/2026", hora: "8:43:46 AM", status: "verificado", state: "TX" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "09/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "290C0E9F5E06FC8BE", qtd: 20, jogos: "1–20",
          numeros: [
            "01-19-32-36-56 — MB 12 — 5X", "01-44-45-51-54 — MB 19 — 3X", "02-05-28-36-49 — MB 17 — 2X",
            "02-14-23-38-43 — MB 08 — 3X", "03-04-11-50-66 — MB 04 — 2X", "03-21-40-41-68 — MB 09 — 4X",
            "04-09-24-55-63 — MB 13 — 2X", "04-21-30-45-69 — MB 14 — 2X", "05-16-37-61-66 — MB 19 — 5X",
            "06-11-21-42-58 — MB 01 — 4X", "06-13-47-50-65 — MB 03 — 2X", "07-12-18-33-49 — MB 12 — 3X",
            "07-31-34-37-64 — MB 11 — 2X", "08-13-20-59-70 — MB 17 — 3X", "08-25-28-32-39 — MB 24 — 2X",
            "09-19-50-61-64 — MB 05 — 2X", "09-27-52-65-68 — MB 10 — 2X", "10-17-38-47-55 — MB 08 — 2X",
            "10-27-48-58-59 — MB 06 — 2X", "11-12-26-35-65 — MB 15 — 3X"
          ]
        },
        {
          serial: "266FD95C74409EC75", qtd: 10, jogos: "21–30",
          numeros: [
            "12-19-28-44-53 — MB 01 — 4X", "13-39-43-54-56 — MB 23 — 3X", "14-17-40-53-58 — MB 07 — 2X",
            "15-16-32-57-69 — MB 02 — 2X", "15-20-26-60-67 — MB 20 — 2X", "17-22-33-41-46 — MB 18 — 3X",
            "18-25-42-61-63 — MB 21 — 2X", "20-22-29-35-54 — MB 22 — 5X", "23-25-30-56-70 — MB 02 — 3X",
            "24-29-46-57-62 — MB 14 — 2X"
          ]
        },
        {
          serial: "2BDD462518D5D65C7", qtd: 3, jogos: "31–33",
          numeros: [
            "31-38-51-52-60 — MB 20 — 4X", "31-39-48-55-62 — MB 16 — 2X", "34-47-49-52-67 — MB 24 — 2X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 150, // 15 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 16,
      valorUtilizado: 165, // 33 x US$5
      valorGuardadoProximoSorteio: 1, // 150 + 16 - 165
      ajustesPendentes: 0
    },

    result: {
      numbers: [2, 18, 25, 30, 65],
      special: 22,
      multiplier: 1,
      checkedAt: "11/11/2026 12:09 ET",
      premiosGanhos: 25,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-11-13",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-11T20:37:21-05:00",
    previousDrawId: "2026-11-10",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 555000000,
      cashValue: 235200000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-12T01:54:42Z",
      jackpotDrawId: "2026-11-13",
      drawDateIso: "2026-11-13T23:00:00-05:00",
      drawDateLabel: "13/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "7:35:55 AM", status: "verificado", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "11/11/2026", hora: "7:36:56 AM", status: "organizador", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "PayPal", data: "11/11/2026", hora: "7:47:38 AM", status: "verificado", state: "ON" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "8:51:31 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "8:58:18 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "8:59:15 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "9:59:09 AM", status: "verificado", state: "TX" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "11/11/2026", hora: "10:07:30 AM", status: "verificado", state: "FL" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "11:59:35 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "12:03:45 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "4:16:57 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "4:19:28 PM", status: "verificado", state: "FL" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "11/11/2026", hora: "6:25:51 PM", status: "verificado", state: "NC" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "12/11/2026", hora: "12:11:32 PM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "12/11/2026", hora: "12:13:33 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "13/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "22ADC218466914B16", qtd: 35, jogos: "1–35",
          numeros: [
            "01-04-31-42-49 — MB 08 — 4X", "01-14-17-43-54 — MB 04 — 4X", "01-34-55-60-67 — MB 24 — 2X",
            "02-06-26-47-63 — MB 24 — 3X", "02-23-32-39-56 — MB 23 — 3X", "02-25-31-64-65 — MB 19 — 2X",
            "03-09-32-47-64 — MB 18 — 4X", "03-11-40-54-62 — MB 22 — 2X", "03-46-55-59-70 — MB 12 — 3X",
            "04-28-40-43-67 — MB 11 — 3X", "05-20-32-51-66 — MB 14 — 4X", "05-22-33-37-68 — MB 02 — 2X",
            "05-39-42-50-67 — MB 07 — 3X", "06-07-23-48-64 — MB 20 — 3X", "07-18-41-46-61 — MB 15 — 3X",
            "08-17-36-50-61 — MB 12 — 2X", "08-22-30-49-69 — MB 14 — 4X", "09-15-45-58-66 — MB 06 — 2X",
            "09-17-25-38-56 — MB 21 — 5X", "10-11-24-37-61 — MB 23 — 3X", "10-19-50-55-58 — MB 05 — 2X",
            "12-21-26-43-44 — MB 17 — 3X", "12-49-52-56-57 — MB 16 — 4X", "13-26-31-38-60 — MB 09 — 2X",
            "13-35-48-52-62 — MB 10 — 2X", "14-15-34-36-59 — MB 13 — 3X", "14-28-29-38-65 — MB 02 — 3X",
            "15-16-42-46-63 — MB 03 — 3X", "16-19-27-44-51 — MB 08 — 4X", "16-20-57-59-62 — MB 17 — 2X",
            "18-21-39-40-53 — MB 13 — 2X", "18-24-36-45-69 — MB 04 — 3X", "21-27-29-60-68 — MB 01 — 2X",
            "25-30-33-41-70 — MB 10 — 3X", "34-35-44-53-58 — MB 07 — 2X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 150, // 15 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 26,
      valorUtilizado: 175, // 35 x US$5
      valorGuardadoProximoSorteio: 1, // 150 + 26 - 175
      ajustesPendentes: 0
    },

    result: {
      numbers: [10, 22, 33, 49, 57],
      special: 18,
      multiplier: 1,
      checkedAt: "14/11/2026 04:11 ET",
      premiosGanhos: 20,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-11-17",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-14T09:05:18-05:00",
    previousDrawId: "2026-11-13",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 600000000,
      cashValue: 246900000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-14T14:43:00Z",
      jackpotDrawId: "2026-11-17",
      drawDateIso: "2026-11-17T23:00:00-05:00",
      drawDateLabel: "17/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "14/11/2026", hora: "8:47:17 AM", status: "organizador", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "14/11/2026", hora: "8:59:25 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "14/11/2026", hora: "9:37:45 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "14/11/2026", hora: "9:54:30 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "14/11/2026", hora: "10:04:10 AM", status: "verificado", state: "TX" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "14/11/2026", hora: "10:18:56 AM", status: "verificado", state: "FL" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "14/11/2026", hora: "12:42:13 PM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "9:56:46 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "10:28:00 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "10:44:31 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "16/11/2026", hora: "1:16:08 PM", status: "verificado", state: "ON" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "4:50:46 PM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "9:43:54 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "17/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "2552ACE9E82008F42", qtd: 30, jogos: "1–30",
          numeros: [
            "01-15-56-62-63 — MB 19 — 10X", "01-36-50-65-69 — MB 14 — 3X", "02-04-19-45-51 — MB 03 — 3X",
            "02-14-20-37-61 — MB 21 — 3X", "03-10-28-57-70 — MB 17 — 5X", "03-21-32-36-64 — MB 22 — 5X",
            "04-37-41-53-68 — MB 12 — 3X", "05-06-43-51-54 — MB 08 — 2X", "05-11-39-50-58 — MB 11 — 2X",
            "05-18-33-35-48 — MB 12 — 2X", "06-23-28-60-67 — MB 20 — 2X", "07-09-27-38-50 — MB 01 — 2X",
            "07-18-29-39-42 — MB 06 — 2X", "08-16-19-46-59 — MB 09 — 5X", "08-31-34-49-58 — MB 15 — 3X",
            "09-17-30-33-34 — MB 24 — 2X", "10-25-27-45-66 — MB 07 — 2X", "11-15-44-47-54 — MB 23 — 2X",
            "11-24-41-51-52 — MB 04 — 3X", "12-24-31-63-70 — MB 21 — 3X", "12-38-53-57-62 — MB 14 — 2X",
            "12-40-43-67-68 — MB 18 — 2X", "13-17-22-61-64 — MB 05 — 2X", "13-26-29-34-66 — MB 16 — 3X",
            "14-32-39-44-69 — MB 17 — 4X", "16-21-35-49-60 — MB 10 — 3X", "20-23-47-48-64 — MB 11 — 3X",
            "22-26-42-55-59 — MB 02 — 2X", "25-40-46-55-65 — MB 13 — 3X", "30-49-52-55-56 — MB 18 — 3X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 130, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 21,
      valorUtilizado: 150, // 30 x US$5
      valorGuardadoProximoSorteio: 1, // 130 + 21 - 150
      ajustesPendentes: 0
    },

    result: {
      numbers: [3, 10, 19, 28, 33],
      special: 21,
      multiplier: 1,
      checkedAt: "18/11/2026 04:11 ET",
      premiosGanhos: 80,
      jackpotHit: false,
      breakdown: ["2x Mega Ball", "1x 3 acertos"]
    },
    profit: null
  },

  {
    id: "2026-11-20",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-18T07:07:57-05:00",
    previousDrawId: "2026-11-17",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 629000000,
      cashValue: 258800000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-18T12:25:49Z",
      jackpotDrawId: "2026-11-20",
      drawDateIso: "2026-11-20T23:00:00-05:00",
      drawDateLabel: "20/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "3:17:38 PM", status: "verificado", state: "TX" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "16/11/2026", hora: "5:19:43 PM", status: "verificado", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "18/11/2026", hora: "6:49:06 AM", status: "organizador", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "18/11/2026", hora: "8:09:32 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "18/11/2026", hora: "8:57:47 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "18/11/2026", hora: "10:01:20 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "18/11/2026", hora: "10:05:52 AM", status: "verificado", state: "ON" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "18/11/2026", hora: "12:03:43 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "18/11/2026", hora: "12:22:32 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "19/11/2026", hora: "4:09:02 PM", status: "verificado", state: "FL" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "19/11/2026", hora: "7:00:06 PM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "19/11/2026", hora: "7:07:40 PM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "19/11/2026", hora: "11:06:29 PM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "19/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "273BA3751D2A68390", qtd: 34, jogos: "1–34",
          numeros: [
            "01-10-23-48-58 — MB 18 — 2X", "01-29-36-45-56 — MB 12 — 2X", "02-07-13-33-52 — MB 19 — 2X",
            "02-14-19-34-61 — MB 01 — 2X", "02-17-23-44-66 — MB 23 — 2X", "03-04-18-47-64 — MB 06 — 2X",
            "03-19-40-57-58 — MB 09 — 2X", "03-32-37-56-62 — MB 10 — 3X", "04-17-20-58-63 — MB 24 — 3X",
            "05-12-35-46-64 — MB 22 — 2X", "05-31-50-57-66 — MB 09 — 2X", "06-07-32-41-70 — MB 19 — 3X",
            "06-15-31-42-68 — MB 13 — 10X", "07-10-24-40-59 — MB 06 — 2X", "08-14-23-59-69 — MB 08 — 2X",
            "08-27-40-41-51 — MB 14 — 2X", "09-30-43-55-62 — MB 16 — 2X", "09-31-49-56-70 — MB 01 — 3X",
            "11-18-34-48-53 — MB 20 — 5X", "11-28-47-65-68 — MB 02 — 3X", "11-42-44-45-60 — MB 02 — 2X",
            "12-20-21-38-65 — MB 17 — 2X", "12-41-45-53-62 — MB 15 — 3X", "13-24-35-43-54 — MB 08 — 10X",
            "14-16-21-37-39 — MB 20 — 2X", "15-28-48-51-67 — MB 14 — 3X", "16-24-49-60-67 — MB 04 — 2X",
            "18-25-38-54-55 — MB 21 — 2X", "20-25-39-46-50 — MB 11 — 3X", "22-29-38-43-64 — MB 05 — 2X",
            "22-34-39-57-68 — MB 13 — 3X", "26-33-44-54-63 — MB 12 — 3X", "26-46-52-59-61 — MB 03 — 2X",
            "27-30-32-36-69 — MB 07 — 2X"
          ]
        },
        {
          serial: "22DD491BAD57615B8", qtd: 2, jogos: "35–36",
          numeros: [
            "13-22-47-51-70 — MB 10 — 4X", "28-33-37-50-69 — MB 22 — 3X"
          ]
        },
        {
          serial: "28D1AA5A0E558656A", qtd: 6, jogos: "37–42",
          numeros: [
            "01-17-52-55-67 — MB 11 — 3X", "04-08-15-60-61 — MB 18 — 3X",
            "05-21-25-36-42 — MB 17 — 3X", "06-19-30-35-53 — MB 15 — 3X",
            "09-16-29-63-66 — MB 16 — 2X", "10-26-27-49-65 — MB 07 — 2X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 130, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 81,
      valorUtilizado: 210, // 42 x US$5 (34 + 2 pela cota do Alan Rech + 6 pelas 3 cotas da janela ate 20/11 9h ET)
      valorGuardadoProximoSorteio: 1, // 130 + 81 - 210
      ajustesPendentes: 0
    },

    result: {
      numbers: [32, 35, 48, 58, 61],
      special: 21,
      multiplier: 1,
      checkedAt: "21/11/2026 04:10 ET",
      premiosGanhos: 10,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-11-24",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-21T11:49:30-05:00",
    previousDrawId: "2026-11-20",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 645000000,
      cashValue: 270800000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-21T17:07:14Z",
      jackpotDrawId: "2026-11-24",
      drawDateIso: "2026-11-24T23:00:00-05:00",
      drawDateLabel: "24/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "21/11/2026", hora: "11:11:10 AM", status: "organizador", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "21/11/2026", hora: "6:58:30 PM", status: "verificado", state: "TX" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "21/11/2026", hora: "7:00:48 PM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "21/11/2026", hora: "7:13:06 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "21/11/2026", hora: "8:09:46 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "22/11/2026", hora: "11:23:45 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "22/11/2026", hora: "12:59:14 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "22/11/2026", hora: "2:04:06 PM", status: "verificado", state: "FL" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "22/11/2026", hora: "2:34:44 PM", status: "verificado", state: "FL" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "23/11/2026", hora: "9:53:04 AM", status: "verificado", state: "ON" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "23/11/2026", hora: "9:56:58 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "23/11/2026", hora: "11:40:20 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "23/11/2026", hora: "11:55:07 AM", status: "verificado", state: "NC" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "23/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "2F973B72DB70E99B6", qtd: 20, jogos: "1–20",
          numeros: [
            "01-10-46-49-64 — MB 23 — 2X", "02-03-24-63-67 — MB 02 — 2X", "02-20-23-37-53 — MB 24 — 2X",
            "03-06-14-52-59 — MB 13 — 3X", "04-24-29-33-60 — MB 10 — 2X", "05-11-14-44-65 — MB 09 — 2X",
            "05-18-22-49-68 — MB 18 — 2X", "07-33-61-62-64 — MB 05 — 2X", "08-19-35-56-70 — MB 12 — 3X",
            "08-21-30-57-62 — MB 08 — 3X", "09-22-26-39-45 — MB 15 — 3X", "09-27-28-47-66 — MB 06 — 3X",
            "10-34-50-57-63 — MB 16 — 3X", "12-15-17-40-59 — MB 19 — 3X", "13-16-42-50-51 — MB 17 — 4X",
            "15-32-48-56-67 — MB 04 — 3X", "16-20-45-46-61 — MB 11 — 2X", "17-36-55-66-70 — MB 14 — 3X",
            "19-28-31-36-68 — MB 21 — 2X", "21-32-41-54-69 — MB 01 — 3X"
          ]
        },
        {
          serial: "2469D62D29BD23C3D", qtd: 4, jogos: "21–24",
          numeros: [
            "25-27-38-43-60 — MB 22 — 2X", "26-34-41-55-58 — MB 20 — 2X", "30-38-47-48-51 — MB 07 — 2X",
            "31-35-40-42-52 — MB 03 — 3X"
          ]
        },
        {
          serial: "250908598E712FF8F", qtd: 2, jogos: "25–26",
          numeros: [
            "04-23-31-43-65 — MB 13 — 3X", "13-18-29-37-39 — MB 11 — 2X"
          ]
        },
        {
          serial: "242E64C2CA993A253", qtd: 2, jogos: "27–28",
          numeros: [
            "06-12-37-44-54 — MB 19 — 2X", "11-36-49-53-69 — MB 09 — 5X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 130, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 11,
      valorUtilizado: 140, // 28 x US$5
      valorGuardadoProximoSorteio: 1, // 130 + 11 - 140
      ajustesPendentes: 0
    },

    result: {
      numbers: [38, 42, 44, 45, 62],
      special: 16,
      multiplier: 1,
      checkedAt: "25/11/2026 04:11 ET",
      premiosGanhos: 15,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-11-27",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-25T07:43:03-05:00",
    previousDrawId: "2026-11-24",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 673000000,
      cashValue: 282600000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-25T13:00:44Z",
      jackpotDrawId: "2026-11-27",
      drawDateIso: "2026-11-27T23:00:00-05:00",
      drawDateLabel: "27/11/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "25/11/2026", hora: "7:10:58 AM", status: "organizador", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "7:15:40 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "7:32:15 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "7:46:40 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "8:50:08 AM", status: "verificado", state: "TX" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "9:19:53 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "25/11/2026", hora: "9:59:02 AM", status: "verificado", state: "ON" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "10:55:11 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "11:41:37 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "26/11/2026", hora: "10:13:22 AM", status: "verificado", state: "FL" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "26/11/2026", hora: "11:09:34 AM", status: "verificado", state: "NC" },
      { name: "Jorge Augusto Junqueira Ferreira", cotas: 1, valor: 10, metodo: "Zelle", data: "26/11/2026", hora: "11:33:41 AM", status: "verificado", state: "FL" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "26-27/11/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "2DD8B896B5EF03A3F", qtd: 20, jogos: "1–20",
          numeros: [
            "01-10-45-52-69 — MB 14 — 2X", "01-12-46-51-61 — MB 04 — 2X", "02-13-14-33-67 — MB 08 — 3X",
            "03-04-34-36-53 — MB 12 — 2X", "03-09-48-49-60 — MB 24 — 2X", "04-22-55-57-64 — MB 10 — 2X",
            "05-06-43-50-65 — MB 18 — 2X", "07-18-44-49-59 — MB 19 — 2X", "07-20-25-55-56 — MB 11 — 2X",
            "08-16-25-38-67 — MB 09 — 4X", "09-16-39-44-50 — MB 13 — 2X", "10-31-43-66-68 — MB 20 — 4X",
            "11-12-24-35-62 — MB 15 — 3X", "11-26-32-51-65 — MB 16 — 3X", "13-27-30-42-46 — MB 03 — 2X",
            "14-34-37-59-61 — MB 05 — 3X", "15-21-54-64-68 — MB 22 — 5X", "15-23-28-52-60 — MB 23 — 5X",
            "17-19-26-36-48 — MB 07 — 4X", "17-23-29-66-70 — MB 02 — 2X"
          ]
        },
        {
          serial: "2AF0D6A994B6FA18A", qtd: 5, jogos: "21–25",
          numeros: [
            "18-19-37-42-57 — MB 21 — 10X", "20-28-45-47-58 — MB 17 — 3X", "21-40-41-62-69 — MB 06 — 3X",
            "29-32-38-40-63 — MB 01 — 3X", "30-31-35-63-70 — MB 11 — 2X"
          ]
        },
        {
          serial: "2093F9DCBFF7C4E2C", qtd: 2, jogos: "26–27",
          numeros: [
            "08-33-39-41-42 — MB 08 — 3X", "24-27-54-58-61 — MB 10 — 3X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 120, // 12 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 16,
      valorUtilizado: 135, // 27 x US$5
      valorGuardadoProximoSorteio: 1, // 120 + 16 - 135
      ajustesPendentes: 0
    },

    result: {
      numbers: [8, 16, 18, 33, 48],
      special: 19,
      multiplier: 1,
      checkedAt: "28/11/2026 04:30 ET",
      premiosGanhos: 14,
      jackpotHit: false,
      breakdown: ["1x 1 + Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-12-01",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-11-28T07:37:28-05:00",
    previousDrawId: "2026-11-27",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 700000000,
      cashValue: 296800000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-11-28T12:55:25Z",
      jackpotDrawId: "2026-12-01",
      drawDateIso: "2026-12-01T23:00:00-05:00",
      drawDateLabel: "01/12/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "25/11/2026", hora: "10:45:52 AM", status: "verificado", state: "TX" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "28/11/2026", hora: "7:11:16 AM", status: "organizador", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "8:03:01 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "9:05:32 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "9:19:49 AM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "12:29:27 PM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "1:03:24 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "28/11/2026", hora: "1:11:59 PM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "29/11/2026", hora: "1:43:56 PM", status: "verificado", state: "FL" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "30/11/2026", hora: "6:39:19 AM", status: "verificado", state: "ON" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "30/11/2026", hora: "10:13:17 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "30/11/2026", hora: "11:07:36 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "30/11/2026", hora: "8:01:35 PM", status: "verificado", state: "FL" }
    ],

    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "01/12/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "2E68F2BDFD0505408", qtd: 20, jogos: "1–20",
          numeros: [
            "02-08-09-22-29 — MB 03 — 2X", "02-11-28-41-53 — MB 15 — 3X", "02-19-23-26-47 — MB 18 — 5X",
            "02-19-26-28-53 — MB 23 — 2X", "03-35-43-55-57 — MB 21 — 3X", "05-13-17-46-59 — MB 05 — 2X",
            "06-07-41-50-58 — MB 10 — 3X", "06-08-30-50-59 — MB 19 — 10X", "06-19-33-41-57 — MB 01 — 4X",
            "08-14-32-39-69 — MB 12 — 5X", "08-28-31-38-61 — MB 24 — 3X", "08-28-32-34-57 — MB 17 — 5X",
            "10-11-36-66-67 — MB 07 — 3X", "10-12-22-36-69 — MB 15 — 4X", "11-26-28-50-57 — MB 04 — 2X",
            "12-18-45-50-54 — MB 01 — 2X", "13-15-36-56-60 — MB 14 — 3X", "13-35-37-65-69 — MB 18 — 2X",
            "14-26-44-49-59 — MB 09 — 2X", "16-47-48-57-63 — MB 06 — 2X"
          ]
        },
        {
          serial: "22765FAB8EC114638", qtd: 9, jogos: "21–29",
          numeros: [
            "17-20-28-43-68 — MB 11 — 3X", "20-21-33-44-58 — MB 18 — 2X", "20-42-52-66-67 — MB 01 — 4X",
            "23-33-47-50-53 — MB 08 — 2X", "24-39-46-64-65 — MB 18 — 2X", "30-36-46-56-60 — MB 23 — 4X",
            "31-43-48-50-64 — MB 13 — 3X", "36-44-59-60-63 — MB 04 — 3X", "54-55-66-68-69 — MB 18 — 5X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 130, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 15,
      valorUtilizado: 145, // 29 x US$5
      valorGuardadoProximoSorteio: 0, // 130 + 15 - 145
      ajustesPendentes: 0
    },

    result: {
      numbers: [11, 26, 29, 31, 52],
      special: 10,
      multiplier: 1,
      checkedAt: "02/12/2026 04:10 ET",
      premiosGanhos: 15,
      jackpotHit: false,
      breakdown: ["1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-12-04",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-12-02T07:07:32-05:00",
    previousDrawId: "2026-12-01",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 734000000,
      cashValue: 311200000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-12-02T12:45:54Z",
      jackpotDrawId: "2026-12-04",
      drawDateIso: "2026-12-04T23:00:00-05:00",
      drawDateLabel: "04/12/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "02/12/2026", hora: "6:37:42 AM", status: "organizador", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "7:42:19 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "7:49:47 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "8:33:23 AM", status: "verificado", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "8:45:29 AM", status: "verificado", state: "TX" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "02/12/2026", hora: "9:56:19 AM", status: "verificado", state: "ON" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "10:34:04 AM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "02/12/2026", hora: "10:47:20 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "03/12/2026", hora: "8:39:51 PM", status: "verificado", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "04/12/2026", hora: "7:34:58 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "04/12/2026", hora: "7:50:25 AM", status: "verificado", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Zelle", data: "04/12/2026", hora: "8:13:34 AM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "04/12/2026", hora: "3:40:00 PM", status: "verificado", state: "FL" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "04/12/2026", hora: "4:56:38 PM", status: "verificado", state: "NC" }
    ],

    // Sem bilhetes ainda. Os numeros entram depois da compra -- abrir o bolao nunca dependeu
    // de ja existirem jogos.
    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "04/12/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "284C94FB4B2BE3B2B", qtd: 20, jogos: "1–20",
          numeros: [
            "01-09-14-44-67 — MB 23 — 2X", "02-15-38-55-63 — MB 16 — 2X", "02-23-30-36-43 — MB 12 — 2X",
            "03-05-25-32-70 — MB 20 — 2X", "03-13-20-48-66 — MB 11 — 3X", "04-09-33-64-66 — MB 15 — 2X",
            "04-31-32-34-69 — MB 14 — 2X", "05-16-37-55-56 — MB 02 — 2X", "06-15-24-41-60 — MB 08 — 3X",
            "06-23-49-57-58 — MB 24 — 2X", "07-08-11-40-70 — MB 17 — 3X", "07-29-30-38-68 — MB 04 — 3X",
            "08-17-47-60-68 — MB 21 — 2X", "10-17-35-46-53 — MB 07 — 3X", "10-18-27-51-57 — MB 13 — 2X",
            "11-20-46-47-52 — MB 22 — 2X", "12-19-21-42-48 — MB 17 — 4X", "12-29-44-64-65 — MB 01 — 2X",
            "13-22-25-34-58 — MB 19 — 2X", "14-16-33-52-61 — MB 06 — 10X"
          ]
        },
        {
          serial: "2ADF9AE60DE7A5B62", qtd: 7, jogos: "21–27",
          numeros: [
            "18-21-36-39-54 — MB 18 — 2X", "22-28-40-49-61 — MB 03 — 2X", "24-27-31-45-62 — MB 05 — 5X",
            "26-41-54-59-67 — MB 09 — 2X", "26-45-51-56-65 — MB 10 — 2X", "28-35-50-59-69 — MB 20 — 4X",
            "42-43-50-53-62 — MB 13 — 3X"
          ]
        },
        {
          serial: "22F61AF16A2C35195", qtd: 4, jogos: "28–31",
          numeros: [
            "01-04-19-60-63 — MB 23 — 2X", "02-37-39-41-48 — MB 19 — 2X", "16-21-35-40-45 — MB 02 — 2X",
            "25-26-38-49-64 — MB 18 — 3X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 140, // 14 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 15,
      valorUtilizado: 155, // 31 x US$5 (27 + 4 pelas cotas do Alan Rech e do Samuel Huller)
      valorGuardadoProximoSorteio: 0, // 140 + 15 - 155
      ajustesPendentes: 0
    },

    result: {
      numbers: [10, 17, 23, 33, 49],
      special: 13,
      multiplier: 1,
      checkedAt: "05/12/2026 04:11 ET",
      premiosGanhos: 29,
      jackpotHit: false,
      breakdown: ["1x 1 + Mega Ball", "1x Mega Ball"]
    },
    profit: null
  },

  {
    id: "2026-12-05",
    gameType: "powerball",
    status: "planejamento",
    createdAt: "2026-12-04T23:30:50-05:00",
    previousDrawId: "2026-12-04",

    drawing: {
      name: "Powerball Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 95000000,
      cashValue: 40000000,
      jackpotSource: "powerball_official",
      jackpotFetchedAt: "2026-12-05T04:30:51Z",
      jackpotDrawId: "2026-12-05",
      drawDateIso: "2026-12-05T22:59:00-05:00",
      drawDateLabel: "05/12/2026 22:59 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 25, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "ON" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "FL" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Rodrigo Hajj", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "NC" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "04/12/2026", hora: "10:07:00 AM", status: "organizador", state: "TX" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "04/12/2026", hora: "4:56:38 PM", status: "verificado", state: "NC" }
    ],

    // Sorteio ESPECIAL: os jogos 1-45 foram comprados em 04/12/2026 pelo organizador com o proprio
    // dinheiro (US$135) e dados aos participantes do Mega Millions de 04/12, que nao pagaram nada por
    // eles; a cota de US$10 do Samuel Huller pagou os jogos 46-48 (US$9). Qualquer premio e dividido
    // igualmente entre as 13 cotas. Seriais de bilhete apenas; referencias de transacao ficam so no
    // registro privado.
    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      // Frase aprovada pelo organizador (05/12/2026), exibida so no site (cabecalho dos tickets; o
      // e-mail e o PDF nao leem este campo). Os pagamentos no banco continuam como fundo proprio.
      dataComprovante: "04/12/2026 (jogos 1–20 10:07 AM ET, 21–45 10:09 AM ET; 46–48 depois do Zelle do Samuel Huller). Já reembolsaram o organizador: Marcus Steffenon, Ewerton Gruba Silva, Marcelo Moreira, Marcelo Barsotti, Marcelo Minghetti Pereira, Camila Ribeiro, Thiago Locatelli e Rodrigo Hajj.",
      valorPorTicket: 3, // Power Play
      observacao: "Sorteio especial: os jogos 1–45 foram comprados pelo organizador com o próprio dinheiro e dados de presente aos participantes do Mega Millions de 04/12. Samuel Huller também entrou, com US$10, que pagaram os jogos 46–48. Qualquer prêmio será dividido igualmente entre as 13 cotas.",
      series: [
        {
          serial: "2AAB3A00E54839D17", qtd: 20, jogos: "1–20",
          numeros: [
            "01-02-42-45-56 — PB 16", "01-03-10-43-54 — PB 04", "01-17-30-60-69 — PB 15",
            "02-13-21-55-68 — PB 14", "02-27-59-63-64 — PB 10", "02-34-38-57-69 — PB 25",
            "03-17-22-55-64 — PB 11", "03-21-26-37-50 — PB 20", "04-07-33-49-66 — PB 07",
            "04-15-32-37-60 — PB 12", "04-16-23-52-61 — PB 21", "05-14-20-49-57 — PB 13",
            "05-23-39-58-66 — PB 21", "05-27-41-44-46 — PB 22", "06-19-36-66-67 — PB 04",
            "06-22-31-34-43 — PB 18", "06-37-40-41-49 — PB 03", "07-22-28-57-60 — PB 16",
            "07-24-42-51-65 — PB 14", "08-12-19-41-68 — PB 08"
          ]
        },
        {
          serial: "25955BE6057D357AF", qtd: 25, jogos: "21–45",
          numeros: [
            "08-17-18-33-44 — PB 22", "08-26-29-36-47 — PB 17", "08-46-52-53-65 — PB 24",
            "09-10-24-45-58 — PB 07", "09-16-20-47-51 — PB 02", "09-25-31-38-60 — PB 26",
            "10-12-32-53-59 — PB 26", "11-12-14-36-51 — PB 01", "11-24-40-46-61 — PB 11",
            "11-25-48-50-58 — PB 19", "11-26-38-52-63 — PB 12", "12-18-29-63-67 — PB 05",
            "13-14-30-48-61 — PB 19", "13-20-50-53-67 — PB 06", "13-28-35-56-64 — PB 15",
            "15-18-35-36-59 — PB 20", "15-44-47-66-68 — PB 01", "16-34-45-53-62 — PB 08",
            "19-21-30-44-56 — PB 06", "23-43-48-55-62 — PB 24", "25-35-39-40-62 — PB 03",
            "26-31-32-56-69 — PB 05", "27-33-38-40-54 — PB 09", "28-39-42-43-67 — PB 23",
            "29-30-54-62-65 — PB 10"
          ]
        },
        {
          serial: "2DCED56B02B0919AF", qtd: 3, jogos: "46–48",
          numeros: [
            "05-06-10-61-69 — PB 25", "18-20-37-39-64 — PB 02", "23-28-45-50-54 — PB 18"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 145, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 29,
      valorUtilizado: 144, // 48 x US$3 (Power Play): 45 do organizador + 3 do Samuel Huller
      valorGuardadoProximoSorteio: 30, // 145 + 29 - 144: o premio de 04/12 (US$29) passa intacto + US$1 que sobrou no saldo da NC
      ajustesPendentes: 0
    },

    result: {
      numbers: [3, 8, 36, 38, 44],
      special: 7,
      multiplier: 2,
      checkedAt: "06/12/2026 08:56 ET",
      premiosGanhos: 16,
      jackpotHit: false,
      breakdown: ["2x Powerball"]
    },
    profit: null
  },

  {
    id: "2026-12-08",
    gameType: "megamillions",
    status: "planejamento",
    createdAt: "2026-12-06T18:41:17-05:00",
    previousDrawId: "2026-12-05",

    drawing: {
      name: "Mega Millions Jackpot",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 781000000,
      cashValue: 328000000,
      jackpotSource: "megamillions_official",
      jackpotFetchedAt: "2026-12-06T23:56:11Z",
      jackpotDrawId: "2026-12-08",
      drawDateIso: "2026-12-08T23:00:00-05:00",
      drawDateLabel: "08/12/2026 23:00 ET"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "05/12/2026", hora: "12:43:53 PM", status: "verificado", state: "TX" },
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "06/12/2026", hora: "2:40:36 PM", status: "organizador", state: "NC" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "07/12/2026", hora: "9:55:17 AM", status: "verificado", state: "ON" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "07/12/2026", hora: "9:59:22 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "07/12/2026", hora: "10:02:17 AM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Cash App", data: "07/12/2026", hora: "10:06:23 AM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "07/12/2026", hora: "10:07:43 AM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "07/12/2026", hora: "10:13:31 AM", status: "verificado", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Cash App", data: "07/12/2026", hora: "12:38:40 PM", status: "verificado", state: "FL" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "08/12/2026", hora: "12:43:35 PM", status: "verificado", state: "FL" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "08/12/2026", hora: "12:54:39 PM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "08/12/2026", hora: "1:23:29 PM", status: "verificado", state: "NC" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "08/12/2026", hora: "1:29:06 PM", status: "verificado", state: "NC" }
    ],

    // Sem bilhetes ainda. Os numeros entram depois da compra -- abrir o bolao nunca dependeu
    // de ja existirem jogos.
    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "08/12/2026",
      valorPorTicket: 5, // multiplicador embutido em cada aposta
      series: [
        {
          serial: "2F3D46EA7B6000239", qtd: 20, jogos: "1–20",
          numeros: [
            "01-16-36-56-67 — MB 14 — 3X", "02-21-27-46-50 — MB 10 — 2X", "03-10-51-55-66 — MB 16 — 3X",
            "03-19-30-49-54 — MB 19 — 2X", "04-09-32-39-52 — MB 05 — 2X", "04-17-24-38-47 — MB 11 — 4X",
            "05-14-17-48-61 — MB 21 — 3X", "05-29-45-64-68 — MB 07 — 5X", "06-07-40-45-60 — MB 15 — 3X",
            "06-11-16-51-53 — MB 23 — 3X", "07-08-23-38-57 — MB 24 — 2X", "08-18-37-54-59 — MB 20 — 3X",
            "09-23-34-42-69 — MB 01 — 2X", "10-15-18-33-47 — MB 22 — 2X", "11-36-37-49-70 — MB 18 — 2X",
            "12-14-34-35-55 — MB 09 — 2X", "12-29-33-48-65 — MB 12 — 2X", "13-19-22-46-60 — MB 06 — 2X",
            "13-25-26-64-69 — MB 13 — 2X", "15-35-40-52-66 — MB 03 — 2X"
          ]
        },
        {
          serial: "2D4980524AF04394C", qtd: 7, jogos: "21–27",
          numeros: [
            "20-27-39-41-42 — MB 17 — 3X", "21-22-43-56-58 — MB 20 — 10X", "24-26-59-62-63 — MB 08 — 2X",
            "25-28-43-44-68 — MB 24 — 5X", "28-31-50-61-67 — MB 02 — 3X", "30-41-44-57-58 — MB 04 — 2X",
            "31-32-53-62-65 — MB 08 — 3X"
          ]
        },
        {
          serial: "2F28C5EE2B2702151", qtd: 8, jogos: "28–35",
          numeros: [
            "01-14-27-68-70 — MB 02 — 3X", "02-04-34-57-65 — MB 15 — 2X", "02-10-31-39-58 — MB 16 — 2X",
            "06-18-61-66-69 — MB 12 — 2X", "08-11-26-45-55 — MB 05 — 2X", "17-19-41-50-70 — MB 22 — 5X",
            "20-23-44-48-53 — MB 01 — 5X", "21-28-35-63-64 — MB 19 — 2X"
          ]
        }
      ]
    },

    finance: {
      totalArrecadado: 130, // 13 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 46,
      valorUtilizado: 175, // 35 x US$5 (27 + 8 pelas cotas de Marcelo G de Jesus, Gustavo Bossle, Samuel Huller e Camila Ribeiro)
      valorGuardadoProximoSorteio: 1, // 130 + 46 - 175
      ajustesPendentes: 0
    },

    result: {
      numbers: [29, 32, 42, 45, 57],
      special: 15,
      multiplier: 1,
      checkedAt: "09/12/2026 04:11 ET",
      premiosGanhos: 35,
      jackpotHit: false,
      breakdown: ["2x 1 + Mega Ball"]
    },
    profit: null
  }
,

  {
    id: "2027-01-01",
    gameType: "megasena",
    status: "planejamento",
    createdAt: "2026-12-09T17:28:44-05:00",
    previousDrawId: null,

    drawing: {
      name: "Mega da Virada",
      // jackpot/cashValue sao publicados pela loteria; ficam null ate serem informados.
      jackpot: 1000000000,
      jackpotMinimo: true, // a loteria divulgou só um piso ("mais de")
      jackpotSource: "caixa_noticias_2026-11-03",
      jackpotFetchedAt: "2026-11-03T00:00:00-03:00",
      jackpotDrawId: "2027-01-01",
      cashValue: null,
      drawDateIso: "2027-01-01T11:00:00-03:00",
      drawDateLabel: "01/01/2027 11:00 Brasília",
      // Prazo de pagamento decidido pelo organizador; depois dele não entra ninguém.
      paymentDeadlineIso: "2026-12-29T23:59:00-05:00",
      paymentDeadlineLabel: "terça-feira, 29/12/2026, às 23h59 (horário de Nova York)"
    },

    // BOLAO ABERTO, ainda sem ninguem. Estado valido: participantes entram progressivamente.
    participants: [
      { name: "Eduardo Ferrari", cotas: 1, valor: 10, metodo: "Fundo próprio (organizador)", data: "09/12/2026", hora: "12:10:10 PM", status: "organizador", state: "NC" },
      { name: "Alan Rech", cotas: 1, valor: 10, metodo: "Pix", data: "10/12/2026", hora: "6:20:00 AM", status: "verificado", state: "FL" },
      { name: "Marcelo Barsotti", cotas: 1, valor: 10, metodo: "Pix", data: "10/12/2026", hora: "10:28:25 AM", status: "verificado", state: "ON" },
      { name: "Thiago Locatelli", cotas: 1, valor: 10, metodo: "Zelle", data: "10/12/2026", hora: "12:05:24 PM", status: "verificado", state: "TX" },
      { name: "Camila Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "10/12/2026", hora: "1:56:33 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Minghetti Pereira", cotas: 1, valor: 10, metodo: "Zelle", data: "10/12/2026", hora: "4:27:05 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Ribeiro", cotas: 1, valor: 10, metodo: "Zelle", data: "16/12/2026", hora: "6:01:33 PM", status: "verificado", state: "NC" },
      { name: "Amanda Quaresma", cotas: 3, valor: 30, metodo: "Venmo", data: "19/12/2026", hora: "2:39:38 PM", status: "verificado", state: "NC" },
      { name: "Gustavo Bossle", cotas: 1, valor: 10, metodo: "Zelle", data: "19/12/2026", hora: "4:18:32 PM", status: "verificado", state: "NC" },
      { name: "Ewerton Gruba Silva", cotas: 1, valor: 10, metodo: "Zelle", data: "19/12/2026", hora: "4:39:46 PM", status: "verificado", state: "NC" },
      { name: "Marcelo Moreira", cotas: 1, valor: 10, metodo: "Zelle", data: "19/12/2026", hora: "5:55:09 PM", status: "verificado", state: "NC" },
      { name: "Marcus Steffenon", cotas: 1, valor: 10, metodo: "Zelle", data: "20/12/2026", hora: "11:55:24 AM", status: "verificado", state: "NC" },
      { name: "Marcelo G de Jesus", cotas: 1, valor: 10, metodo: "Zelle", data: "25/12/2026", hora: "9:04:09 AM", status: "verificado", state: "FL" },
      { name: "Simone Hirle da Costa", cotas: 1, valor: 10, metodo: "Venmo", data: "29/12/2026", hora: "7:18:06 AM", status: "verificado", state: "NC" },
      { name: "Leandro Augustineli", cotas: 1, valor: 10, metodo: "Zelle", data: "29/12/2026", hora: "8:46:25 AM", status: "verificado", state: "NC" },
      { name: "Samuel Huller", cotas: 1, valor: 10, metodo: "Zelle", data: "29/12/2026", hora: "9:36:35 AM", status: "verificado", state: "NC" },
      { name: "Gustavo Ferrari", cotas: 1, valor: 10, metodo: "Pix", data: "30/12/2026", hora: "7:10:49 PM", status: "verificado", state: null },
      { name: "Rejane Gorete Borca de Oliveira", cotas: 1, valor: 10, metodo: "Pix", data: "30/12/2026", hora: "8:46:29 PM", status: "verificado", state: null },
      { name: "Luis Marcelo Oliveira", cotas: 1, valor: 10, metodo: "Pix", data: "31/12/2026", hora: "8:21:39 AM", status: "verificado", state: null }
    ],

    // Apostas simples (6 numeros, R$ 6,00) compradas pelo app da Caixa com o fundo do bolao, em
    // reais. Uma serie por compra; os numeros sao os do detalhamento da compra, na ordem exibida.
    sharedTickets: {
      compradoPor: "Eduardo Ferrari (organizador)",
      dataComprovante: "30/12/2026 17:46 e 31/12/2026 11:01 Brasília",
      valorPorTicket: 6,
      // Texto aprovado pelo organizador em 31/12/2026 ("deixa tudo bem claro"), no topo do e-mail.
      observacao: "Como fechou a conta: 21 cotas × US$ 10 = US$ 210. Todo o dinheiro foi convertido para reais pela mesma cotação (5,6844, a da transferência de 30/12), inclusive as cotas pagas por Pix: R$ 1.193,72. Foram 200 apostas simples de 6 números, a R$ 6,00 cada, em duas compras no app da Caixa: 157 jogos em 30/12 (R$ 942,00) e 43 jogos em 31/12 (R$ 258,00), total de R$ 1.200,00. A diferença de R$ 6,28 foi paga pelo organizador do próprio bolso: ninguém deve nada a mais, e ela não muda a divisão. Qualquer prêmio é dividido pelas 21 cotas, na proporção que aparece abaixo. Não sobrou dinheiro (sobra R$ 0,00). Os 200 jogos foram conferidos um a um contra os comprovantes da Caixa das duas compras (link \"Ver comprovantes de compra\" abaixo); a lista completa está no PDF e no CSV abaixo.",
      // Detalhamento das duas compras na Caixa, sem dado pessoal (publicação aprovada pelo organizador em 31/12/2026).
      proofUrl: "https://www.ferrarilabs.com/bolao/loterias/tickets/2027-01-01-v2/comprovantes-caixa.pdf",
      series: [
        {
          serial: "Compra 1 (30/12/2026)", qtd: 157, jogos: "001–157", valorTotal: 942,
          numeros: [
            "15-21-22-34-45-51", "10-28-31-37-48-58", "04-13-24-31-37-55", "03-13-18-25-39-47",
            "09-18-21-34-39-58", "18-22-27-36-48-59", "13-14-24-35-41-50", "09-14-16-23-45-49",
            "05-17-21-24-33-51", "04-06-09-38-50-60", "11-26-40-50-54-55", "08-36-37-46-51-57",
            "06-23-24-41-47-56", "14-19-44-51-57-58", "02-07-19-31-33-45", "10-18-23-28-44-46",
            "04-20-22-23-32-50", "07-08-10-30-34-52", "10-13-29-45-56-59", "10-14-34-36-47-60",
            "15-18-28-30-32-35", "20-35-38-43-45-48", "05-07-28-46-47-58", "14-31-38-39-51-54",
            "11-22-24-43-46-58", "16-17-31-47-53-60", "03-08-21-29-43-44", "13-14-19-32-42-56",
            "09-10-16-20-46-57", "01-06-13-34-43-51", "02-09-11-27-43-56", "16-18-19-43-57-59",
            "14-15-17-22-37-39", "35-36-39-41-43-53", "12-23-33-35-55-59", "29-31-35-40-46-59",
            "01-19-21-25-36-55", "04-23-39-48-56-57", "12-14-25-28-34-40", "07-11-34-39-42-57",
            "03-11-23-38-49-52", "03-16-28-33-38-41", "04-08-17-44-57-59", "02-08-17-25-42-46",
            "19-27-38-46-52-55", "07-20-25-40-51-56", "05-30-47-50-51-59", "13-15-34-38-40-59",
            "01-03-11-35-50-56", "07-13-15-21-49-58", "12-15-30-46-56-60", "05-09-15-31-32-43",
            "02-04-11-30-49-59", "04-05-13-32-41-46", "18-26-29-37-51-60", "07-16-21-42-48-50",
            "05-25-26-30-38-44", "06-08-11-32-45-58", "04-12-25-27-45-53", "07-12-15-38-53-55",
            "04-41-48-51-52-54", "05-09-12-33-42-58", "21-23-28-43-52-60", "02-19-29-30-42-51",
            "20-29-33-48-49-60", "02-20-34-44-47-54", "17-25-32-35-57-60", "08-15-24-52-59-60",
            "10-24-26-48-53-57", "09-28-42-47-48-59", "03-17-26-31-34-56", "06-10-11-21-35-38",
            "01-08-14-26-46-48", "08-18-22-24-38-47", "01-02-26-28-41-45", "03-10-12-27-47-55",
            "08-31-38-41-56-57", "12-31-44-48-50-52", "09-13-25-30-43-48", "12-22-28-29-49-57",
            "12-17-20-23-36-51", "03-20-26-27-35-52", "01-05-08-20-56-60", "14-16-17-30-41-55",
            "05-11-17-18-40-48", "10-11-19-25-41-59", "10-17-32-40-49-50", "08-16-37-40-42-45",
            "08-27-28-39-50-55", "10-19-22-33-53-54", "12-21-27-32-41-48", "02-04-18-31-53-58",
            "07-09-18-20-41-52", "01-07-09-29-36-50", "05-09-23-24-34-53", "11-13-16-44-51-53",
            "06-13-20-28-36-53", "05-25-37-39-49-54", "08-19-23-30-40-53", "01-20-30-33-34-46",
            "09-25-31-36-45-54", "09-17-28-52-54-56", "03-20-42-53-58-59", "06-16-22-25-33-59",
            "06-07-17-27-40-43", "12-16-24-29-54-56", "04-10-15-42-43-55", "05-16-19-24-36-40",
            "06-22-23-31-39-46", "10-26-43-49-51-58", "08-09-22-26-35-40", "01-10-13-22-42-52",
            "12-16-19-26-52-58", "17-20-24-42-45-54", "02-21-40-47-52-57", "21-30-35-37-55-57",
            "02-23-27-29-33-38", "18-27-35-42-49-51", "02-14-15-36-50-58", "07-23-26-32-54-59",
            "03-09-15-19-37-48", "06-15-20-39-41-44", "11-28-29-32-34-37", "22-27-37-40-41-44",
            "05-22-49-53-55-56", "14-22-29-30-43-47", "04-07-16-34-35-54", "23-25-34-41-55-58",
            "13-27-30-54-58-60", "04-17-19-35-45-47", "03-21-45-46-50-53", "06-07-12-26-37-47",
            "03-06-18-30-54-57", "01-14-18-32-33-53", "13-26-31-33-50-57", "01-04-33-40-44-47",
            "01-05-15-27-54-57", "03-04-29-36-42-46", "02-03-24-28-51-55", "04-21-26-36-38-56",
            "06-31-41-42-49-60", "01-11-12-19-39-60", "06-19-24-34-49-50", "02-05-10-35-39-44",
            "02-06-33-37-52-56", "03-32-39-40-45-60", "27-32-36-38-42-44", "01-02-16-23-37-43",
            "13-18-44-45-55-60", "12-18-37-43-50-54", "02-03-07-22-48-60", "05-06-14-29-45-52",
            "01-21-24-31-44-49", "07-11-14-25-44-46", "08-32-33-47-49-55", "11-15-26-28-33-36",
            "01-17-29-38-39-58"
          ]
        },
        {
          serial: "Compra 2 (31/12/2026)", qtd: 43, jogos: "158–200", valorTotal: 258,
          numeros: [
            "14-20-21-27-37-59", "15-16-25-29-49-53", "24-30-32-36-39-52", "01-18-22-31-34-55",
            "02-10-12-13-38-57", "03-04-09-30-40-51", "05-11-20-29-41-50", "06-08-23-36-48-54",
            "07-14-24-27-33-60", "15-19-26-44-46-49", "16-21-32-47-56-58", "17-28-39-43-45-59",
            "25-35-37-42-52-53", "01-10-24-25-32-51", "02-09-41-46-53-60", "03-05-07-37-38-59",
            "04-12-14-20-43-49", "06-29-40-55-57-58", "08-19-21-28-35-54", "11-15-23-31-42-47",
            "13-17-18-33-36-52", "16-26-27-34-39-48", "01-12-45-46-52-59", "02-06-14-32-54-55",
            "03-17-36-41-49-58", "04-10-16-33-39-50", "05-21-22-26-42-60", "07-28-30-31-44-53",
            "08-09-15-27-47-51", "11-13-20-23-35-37", "18-19-29-34-48-56", "24-25-38-40-43-57",
            "01-04-19-28-37-38", "02-26-39-40-53-59", "03-05-08-13-48-55", "06-09-21-30-33-49",
            "07-12-22-35-36-56", "10-15-23-29-41-54", "11-14-18-24-42-52", "16-27-31-32-46-51",
            "17-34-43-44-50-60", "22-30-44-45-50-56", "20-25-45-47-57-58"
          ]
        }
      ]
    },

    // Compra em REAIS (livro separado; nada aqui vira dolar). Cotacao da transferencia Nubank US
    // -> BR de 30/12/2026, que o organizador decidiu usar para todas as cotas (inclusive as pagas
    // por Pix em reais). reaisDisponiveis = cotas x US$10 x cotacao (21 x 10 x 5,6844 = R$ 1.193,72)
    // + R$ 6,28 do fundo proprio do organizador, que ele decidiu em 31/12/2026 cobrir para fechar
    // o 200o jogo (2 compras: 157 + 43 jogos = R$ 1.200,00).
    financeBRL: {
      reaisDisponiveis: 1200.00,
      cotacaoUsada: 5.6844,
      valorApostas: 1200.00,
      sobra: 0.00,
      irRetido: null
    },

    finance: {
      totalArrecadado: 210, // 19 participante(s), soma das contribuicoes no banco
      // Premio do sorteio anterior + o que ficou guardado. Derivado do que esta gravado, nao
      // arbitrado aqui.
      creditoSorteioAnterior: 0,
      // O dolar inteiro foi convertido em reais para a compra (ver financeBRL).
      valorUtilizado: 210,
      valorGuardadoProximoSorteio: 0,
      ajustesPendentes: 0
    },

    result: {
      numbers: [5, 15, 35, 49, 54, 59],
      special: null,
      multiplier: null,
      concurso: 3100,
      rateio: {"6": 129299651.0, "5": 20358.9, "4": 408.78},
      ganhadores: {"6": 7, "5": 1927, "4": 137101},
      checkedAt: "01/01/2027 10:49 ET",
      premiosGanhos: 0.0,
      jackpotHit: false,
      breakdown: [],
      verificacao: "COLADO_PELO_ORGANIZADOR",
      fontes: ["loteriascaixa-api", "colado-pelo-organizador"],
      resultHash: "bf574803c89f3309"
    },
    profit: null
  }
];

// Sorteio ativo/mais recente — é o que a página principal exibe.
window.POWERBALL_DATA = window.POWERBALL_DRAWS[window.POWERBALL_DRAWS.length - 1];
