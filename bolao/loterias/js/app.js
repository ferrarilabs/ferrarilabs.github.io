(function () {
  "use strict";
  var DRAWS = window.POWERBALL_DRAWS;
  var GAME_TYPES = window.LOTTERY_GAME_TYPES;
  var LOCAL_KEY = "powerball_local_results_v1";
  var currentIdx = DRAWS.length - 1;
  var countdownTimer = null;

  // Escape de HTML. Não existia neste arquivo; necessário porque buildDrawCombo() monta as opções
  // via innerHTML. Os labels vêm de data.js (conteúdo nosso), mas escapar é a regra da casa —
  // ver docs/bolao/SECURITY.md "XSS prevention" — e não depende de a origem ser confiável hoje.
  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // BATCH 5 (2026-08-07): formato USD canônico `US$ X.XX`, decidido pelo Eduardo. Antes daqui era
  // `"US$" + toLocaleString` — sem casas decimais e sem espaço (`US$5`), enquanto o EMAIL deste mesmo
  // bolão mandava `$5.00`. Mesmo valor, dois formatos, dependendo de onde o participante olhasse.
  // A regra agora vive em bolao/shared/js/money.js (uma implementação por runtime, mantidas em
  // sincronia por test_money_interop.mjs).
  function fmtUsd(n) {
    return window.BOLAO_MONEY.usd(n);
  }

  // Valores grandes (prêmios) em formato compacto: K/M/B, arredondado a 1 casa
  // decimal (sem casas quando o resultado é inteiro). Valores pequenos (< $1.000,
  // ex.: contribuição de cada participante) ficam por extenso, sem abreviar.
  function fmtUsdCompact(n) {
    return window.BOLAO_MONEY.usdCompact(n);
  }

  // Jogos brasileiros (Mega da Virada) têm bilhete e prêmio em REAIS; as cotas continuam em dólar.
  // Os dois nunca se somam nesta página: não existe conversão aqui, só a que o organizador fez de
  // verdade e registrou na compra.
  function fmtMoney(n, currency) {
    if (currency !== "BRL") return fmtUsd(n);
    var temCentavos = Math.round(n * 100) % 100 !== 0;
    return "R$ " + Number(n).toLocaleString("pt-BR", {
      minimumFractionDigits: temCentavos ? 2 : 0, maximumFractionDigits: 2 });
  }
  function fmtMoneyCompact(n, currency) {
    if (currency !== "BRL") return fmtUsdCompact(n);
    if (n >= 1e9) return "R$ " + (Math.round(n / 1e8) / 10).toLocaleString("pt-BR") + " bi";
    if (n >= 1e6) return "R$ " + (Math.round(n / 1e5) / 10).toLocaleString("pt-BR") + " mi";
    return fmtMoney(n, currency);
  }
  // Coluna "Prêmio" do histórico: cabe em 320px. Em reais, milhares viram "R$ 25,2 mil" (o valor
  // exato fica no próprio sorteio, ao abrir a linha).
  function fmtPremioHistorico(n, currency) {
    if (currency === "BRL" && n >= 1e3 && n < 1e6)
      return "R$ " + (Math.round(n / 100) / 10).toLocaleString("pt-BR") + " mil";
    return currency === "BRL" ? fmtMoneyCompact(n, currency) : fmtMoney(n, currency);
  }
  function moedaDoSorteio(draw) {
    var gt = GAME_TYPES[draw.gameType];
    return (gt && gt.currency) || "USD";
  }

  // JACKPOT AINDA NAO ANUNCIADO (2026-08-11).
  //
  // Um sorteio recem-aberto existe ANTES de a loteria anunciar o premio: o bolao abre, as
  // pessoas entram, os bilhetes vem depois. O jackpot e dado publicado por terceiro -- inventar
  // um numero aqui seria afirmar valor de dinheiro que ninguem divulgou.
  //
  // Sem isto, `fmtUsdCompact(null)` e `null * 0.505` renderizavam "$NaN" na tela inicial.
  // "a anunciar" descrevia o sorteio como indefinido. Mas o sorteio E definido -- data, hora e
  // bolao aberto sao conhecidos; o que falta e uma leitura do premio, que o refresh_jackpot.py
  // busca da fonte oficial de forma automatica. O texto certo fala do DADO, nao do evento.
  var JACKPOT_ATUALIZANDO = "Atualizando jackpot…";
  function temJackpot(draw) {
    return typeof draw.drawing.jackpot === "number" && isFinite(draw.drawing.jackpot);
  }
  function fmtJackpot(draw) {
    if (!temJackpot(draw)) return JACKPOT_ATUALIZANDO;
    // Piso divulgado pela loteria ("mais de R$ 1 bilhão"): mostra como piso, nunca como valor exato.
    return (draw.drawing.jackpotMinimo ? "Mais de " : "") + fmtMoneyCompact(draw.drawing.jackpot, moedaDoSorteio(draw));
  }

  function loadLocalOverrides() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}");
    } catch (e) {
      return {};
    }
  }

  function saveLocalOverride(drawId, data) {
    var all = loadLocalOverrides();
    all[drawId] = data;
    localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
  }

  function getEffectiveDraw(draw) {
    var overrides = loadLocalOverrides()[draw.id];
    if (!overrides) return draw;
    var merged = JSON.parse(JSON.stringify(draw));
    if (overrides.result) merged.result = overrides.result;
    if (overrides.profit) merged.profit = overrides.profit;
    return merged;
  }

  // Dropdown label per draw: planning draws (no result yet, status
  // "planejamento") get "Próximo sorteio — <data> — Em planejamento";
  // completed draws get "<data> — Resultado: N N N N N | PB N". Each draw's
  // own `id` is the option's value, so there is never a duplicate/ambiguous
  // selection even if two draws share a display date format.
  // Rótulo COMPACTO do seletor — restaurado ao desenho original (2026-08-09).
  //
  // Era assim antes do dropdown customizado: `icone + label + " — " + data`. Depois o rótulo
  // passou a embutir o resultado inteiro ("— Resultado: 5 9 35 54 63 | PB 7"), o que transformou
  // cada opção num cartão de resultado de várias linhas. O Eduardo pediu o compacto de volta: o
  // seletor serve para ESCOLHER o sorteio, não para exibi-lo — o resultado já tem seção própria
  // logo abaixo.
  //
  // Sem marcador de seleção no texto: o antigo `"✓ "` indicava "tem resultado", não seleção, e
  // confundia com a marca de escolha. Seleção agora é só estilo (fundo + peso + aria-selected).
  function drawSelectorLabel(d, effectiveDraw) {
    var gt = GAME_TYPES[d.gameType] || GAME_TYPES.powerball;
    // Só a DATA: o horário é o mesmo (22:59 ET) em todo sorteio do Powerball, então repetir isso
    // em cada linha ocupa espaço sem distinguir nada.
    var date = String(d.drawing.drawDateLabel || "").split(" ")[0];
    var label = gt.icon + " " + gt.label + " — " + date;
    // Distinção sutil e única: qual ainda não foi sorteado. Sem isso não dá para saber, olhando a
    // lista, qual é o próximo — e essa é a informação operacional que importa aqui.
    var hasResult = effectiveDraw.result && effectiveDraw.result.numbers;
    return hasResult ? label : label + " · próximo";
  }

  // ─── BATCH 6: dropdown customizado de sorteio ───────────────────────────────
  // Pedido do Eduardo (repetido 3x, nunca implementado até 2026-08-07). O <select> nativo foi
  // REMOVIDO do index.html, não escondido: manter o nativo por baixo criaria duas fontes de
  // verdade para a seleção, que é justamente o modo de falha vetado no pedido.
  //
  // Fonte de verdade única: `currentIdx`. O componente nunca guarda seleção própria — ele
  // desenha `currentIdx` e chama `renderDraw(idx)`, exatamente como o listener de `change` fazia.
  //
  // Padrão ARIA combobox + listbox: o botão é `role="combobox"` com `aria-expanded` e
  // `aria-controls`; a lista é `role="listbox"` com `role="option"` e `aria-selected`. Enquanto
  // aberto, o foco PERMANECE no botão e a opção corrente é apontada por `aria-activedescendant`
  // (padrão APG) — é o que faz leitor de tela anunciar a navegação sem mover foco de verdade.
  var comboOpen = false;
  var comboActiveIdx = 0;
  var docClickWired = false;

  function comboEls() {
    return {
      root: document.getElementById("pbDrawCombo"),
      button: document.getElementById("pbDrawButton"),
      label: document.getElementById("pbDrawLabel"),
      listbox: document.getElementById("pbDrawListbox")
    };
  }

  function buildDrawCombo() {
    var root = document.getElementById("pbDrawCombo");
    if (!root) return;
    var options = DRAWS.map(function (d, i) {
      var label = drawSelectorLabel(d, getEffectiveDraw(d));
      return '<li role="option" id="pbDrawOpt-' + i + '" class="pb-select__option" data-idx="' + i + '"' +
        ' aria-selected="' + (i === currentIdx ? "true" : "false") + '">' + esc(label) + "</li>";
    }).join("");
    root.innerHTML =
      '<button type="button" class="pb-select__button" id="pbDrawButton" role="combobox"' +
      ' aria-haspopup="listbox" aria-expanded="false" aria-controls="pbDrawListbox"' +
      ' aria-label="Escolher sorteio">' +
        '<span class="pb-select__value" id="pbDrawLabel"></span>' +
        '<span class="pb-select__chevron" aria-hidden="true"></span>' +
      "</button>" +
      '<ul class="pb-select__listbox" id="pbDrawListbox" role="listbox" aria-label="Sorteios" hidden>' +
        options +
      "</ul>";
    syncDrawCombo();
    wireDrawCombo();
  }

  // Reconstrói apenas os RÓTULOS (texto) das opções + do botão, sem recriar nós: usado depois de
  // um render, quando um resultado novo pode ter mudado o texto de uma opção.
  function syncDrawComboLabels() {
    var e = comboEls();
    if (!e.listbox) return;
    var opts = e.listbox.querySelectorAll('[role="option"]');
    for (var i = 0; i < opts.length; i++) {
      var idx = Number(opts[i].getAttribute("data-idx"));
      var d = DRAWS[idx];
      if (d) opts[i].textContent = drawSelectorLabel(d, getEffectiveDraw(d));
    }
    syncDrawCombo();
  }

  // Reflete `currentIdx` na UI. Chamado no build e sempre que o sorteio muda.
  function syncDrawCombo() {
    var e = comboEls();
    if (!e.root || !e.label) return;
    var d = DRAWS[currentIdx];
    if (d) e.label.textContent = drawSelectorLabel(d, getEffectiveDraw(d));
    var opts = e.listbox ? e.listbox.querySelectorAll('[role="option"]') : [];
    for (var i = 0; i < opts.length; i++) {
      var selected = Number(opts[i].getAttribute("data-idx")) === currentIdx;
      opts[i].setAttribute("aria-selected", selected ? "true" : "false");
      opts[i].classList.toggle("is-selected", selected);
    }
  }

  function setComboActive(idx) {
    var e = comboEls();
    if (!e.listbox) return;
    var opts = e.listbox.querySelectorAll('[role="option"]');
    if (!opts.length) return;
    comboActiveIdx = Math.max(0, Math.min(idx, opts.length - 1));
    for (var i = 0; i < opts.length; i++) opts[i].classList.toggle("is-active", i === comboActiveIdx);
    var active = opts[comboActiveIdx];
    // O foco NÃO se move para a opção — o botão continua focado e aponta a opção ativa.
    if (e.button) e.button.setAttribute("aria-activedescendant", active.id);
    if (active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
  }

  function openCombo() {
    var e = comboEls();
    if (!e.listbox || comboOpen) return;
    comboOpen = true;
    e.listbox.hidden = false;
    e.root.classList.add("is-open");
    e.button.setAttribute("aria-expanded", "true");
    setComboActive(currentIdx); // abre já sobre a opção selecionada
  }

  function closeCombo(refocus) {
    var e = comboEls();
    if (!e.listbox) return;
    comboOpen = false;
    e.listbox.hidden = true;
    e.root.classList.remove("is-open");
    e.button.setAttribute("aria-expanded", "false");
    e.button.removeAttribute("aria-activedescendant");
    if (refocus && e.button) e.button.focus();
  }

  // Seleciona e fecha. Único caminho de mudança de sorteio — mesma chamada que o `change` fazia.
  function chooseDraw(idx) {
    closeCombo(false);                                  // fecha sem focar ainda
    if (idx !== currentIdx) renderDraw(idx); else syncDrawCombo();
    var btn = document.getElementById("pbDrawButton");  // foco DEPOIS do render
    if (btn) btn.focus();
  }

  function wireDrawCombo() {
    var e = comboEls();
    if (!e.button || !e.listbox) return;

    e.button.addEventListener("click", function () {
      if (comboOpen) closeCombo(true); else openCombo();
    });

    // Clique numa opção (também cobre toque no mobile).
    e.listbox.addEventListener("click", function (ev) {
      var li = ev.target.closest ? ev.target.closest('[role="option"]') : null;
      if (li) chooseDraw(Number(li.getAttribute("data-idx")));
    });
    // Hover não seleciona — só move a opção ativa, como um <select> nativo.
    e.listbox.addEventListener("mousemove", function (ev) {
      var li = ev.target.closest ? ev.target.closest('[role="option"]') : null;
      if (li) setComboActive(Number(li.getAttribute("data-idx")));
    });

    e.button.addEventListener("keydown", function (ev) {
      var k = ev.key;
      if (!comboOpen) {
        // Fechado: setas/Enter/Espaço/Home/End abrem. Alt+Down também (convenção de combobox).
        if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " " || k === "Home" || k === "End") {
          ev.preventDefault(); openCombo();
          if (k === "Home") setComboActive(0);
          else if (k === "End") setComboActive(DRAWS.length - 1);
          return;
        }
        return;
      }
      // Aberto:
      if (k === "ArrowDown")      { ev.preventDefault(); setComboActive(comboActiveIdx + 1); }
      else if (k === "ArrowUp")   { ev.preventDefault(); setComboActive(comboActiveIdx - 1); }
      else if (k === "Home")      { ev.preventDefault(); setComboActive(0); }
      else if (k === "End")       { ev.preventDefault(); setComboActive(DRAWS.length - 1); }
      else if (k === "Enter" || k === " ") { ev.preventDefault(); chooseDraw(comboActiveIdx); }
      else if (k === "Escape")    { ev.preventDefault(); closeCombo(true); }   // fecha SEM mudar
      else if (k === "Tab")       { closeCombo(false); }                        // deixa o Tab seguir
    });

    // Clique fora fecha. Registrado UMA vez (guarda abaixo) — buildDrawCombo() pode, em teoria,
    // ser chamado de novo no futuro, e um listener de `document` por chamada seria vazamento.
    if (docClickWired) return;
    docClickWired = true;
    document.addEventListener("click", function (ev) {
      if (!comboOpen) return;
      var root = document.getElementById("pbDrawCombo");
      if (root && !root.contains(ev.target)) closeCombo(false);
    });
  }

  // Mantido com o nome antigo: é o que o bootstrap já chamava.
  function renderDrawSelector() {
    buildDrawCombo();
  }

  function applyTheme(gameType) {
    var gt = GAME_TYPES[gameType] || GAME_TYPES.powerball;
    document.documentElement.style.setProperty("--lot-accent", gt.accent);
    document.documentElement.style.setProperty("--lot-accent2", gt.accent2);
    // A cor da bola especial segue o jogo (vermelha no Powerball, dourada na Mega Millions).
    document.documentElement.setAttribute("data-game", gameType in GAME_TYPES ? gameType : "powerball");
    document.getElementById("pbLogo").textContent = gt.icon;
    document.getElementById("pbPreviousResultsLink").href = gt.previousResultsUrl;
    // Padrão dos outros três bolões: "Bolão do Ferrari — <competição>". Antes daqui esta linha
    // era "Bolão " + gt.label + " — Ferrari", que sobrescrevia EM RUNTIME o <title> corrigido no
    // index.html -- a correção estática sozinha não aparecia no navegador.
    document.title = "Bolão do Ferrari — " + gt.label;
    return gt;
  }

  // ══ UMA SÓ VERDADE DE DINHEIRO CORRENTE ═══════════════════════════════════════════════════
  //
  // Depois que o sorteio liquida, o `finance` do data.js congela num retrato ANTERIOR ao
  // resultado. Para o sorteio de 12/08 ele diz "guardado p/ próximo sorteio: $1" — que era
  // verdade antes de os prêmios entrarem, e deixou de ser no instante em que os $38 foram
  // creditados. O saldo corrente passou a ser $39.
  //
  // Os dois números estavam certos e apareciam lado a lado dizendo a mesma coisa ("quanto
  // temos"), com valores diferentes. Não é um erro de cálculo: é ambiguidade, e ambiguidade
  // sobre dinheiro de dezesseis pessoas custa uma pergunta que ninguém deveria precisar fazer.
  //
  // A regra: valores PRÉ-RESULTADO continuam visíveis, porque explicam como o dinheiro foi
  // parar onde está, mas passam a ser rotulados como histórico. O saldo CORRENTE vem só do
  // livro-razão, e exatamente um elemento na tela carrega `data-current-balance`.
  function sorteioLiquidado(draw) {
    // Mesma regra que `estado_do_sorteio` usa para SETTLED no lottery_status.py: o que define é
    // o resultado oficial estar gravado, não um campo `status` escrito à mão — que no 12/08
    // ainda dizia "planejamento" depois de sorteado, pago e liquidado.
    return !!(draw && draw.result && draw.result.numbers && draw.result.numbers.length);
  }

  function renderSummary(draw) {
    var totalCotas = draw.participants.reduce(function (s, p) { return s + p.cotas; }, 0);
    var el = document.getElementById("pbSummary");
    var liquidado = sorteioLiquidado(draw);
    var rows = [
      [fmtUsd(draw.finance.totalArrecadado), "Total arrecadado"],
      // Prose, não valor calculado: segue o padrão do i18n dos outros apps ("US$ N", sem centavos).
      // Antes era "US$10" sem espaço — inconsistente com "US$ 5 por entrada" dos três bolões.
      [totalCotas, "Cotas (US$ 10 cada)"],
      [draw.participants.length, "Participantes"]
    ];
    if (draw.finance.creditoSorteioAnterior) {
      rows.push([fmtUsd(draw.finance.creditoSorteioAnterior), "Crédito do sorteio anterior"]);
      // 2026-08-09, pedido do Eduardo: "tem que considerar os $24 que ganhamos do sorteio
      // anterior para jogar no próximo". O crédito já estava GRAVADO e exibido, mas só como
      // linha solta — nada dizia que ele podia ser gasto em ticket, e "Total arrecadado $0"
      // ao lado dava a impressão de que não havia com que comprar nada.
      //
      // Esta linha é DERIVADA na hora de exibir; não altera nenhum valor guardado. Os montantes
      // canônicos (arrecadado, crédito, utilizado) continuam sendo os únicos que existem no
      // data.js — o que muda é a soma ficar visível em vez de ter que ser feita de cabeça.
    }
    // O "quanto temos" existe COM OU SEM crédito (2026-12-09). Antes ele morava dentro do `if`
    // do crédito, e um sorteio aberto sem crédito — a Mega da Virada, por decisão do organizador
    // — ficava sem nenhum saldo corrente na tela.
    var disponivel = draw.finance.totalArrecadado +
                     (draw.finance.creditoSorteioAnterior || 0) -
                     draw.finance.valorUtilizado;
    // Antes do resultado, ESTE é o saldo corrente: o que sobrou para comprar bilhete neste
    // sorteio. Depois do resultado vira histórico — o dinheiro corrente passou para o
    // livro-razão, que já contabilizou os prêmios.
    rows.push(liquidado
        ? [fmtUsd(disponivel), "Sobra antes do sorteio (histórico)", false]
        : [fmtUsd(disponivel), "Disponível para tickets", true]);
    rows.push(
      [fmtUsd(draw.finance.valorUtilizado), "Valor utilizado (tickets)", false],
      // "Guardado p/ próximo sorteio" AFIRMA ser dinheiro que já está guardado, agora. Nos dois
      // estados isso engana, por motivos diferentes:
      //
      //   depois do resultado  são os $1 de ANTES dos prêmios — o guardado real virou $39
      //   antes do resultado   é uma PROJEÇÃO: os prêmios ainda não existem, então quanto vai
      //                        sobrar é estimativa, e ao lado de "Disponível para tickets"
      //                        (mesmo valor, ambos soando como "o que temos") vira o segundo
      //                        "quanto temos" da tela
      //
      // O rótulo passa a dizer de que MOMENTO o número é, em cada caso.
      liquidado
        ? [fmtUsd(draw.finance.valorGuardadoProximoSorteio), "Saldo antes dos prêmios (histórico)", false]
        : [fmtUsd(draw.finance.valorGuardadoProximoSorteio), "Previsto p/ próximo sorteio (projeção)", false]
      // O jackpot saiu daqui em 2026-12-09: o topo da página já o mostra, em destaque.
    );
    el.innerHTML = rows.map(function (row) {
      // `data-current-balance` marca O saldo corrente. Exatamente um elemento na página pode
      // carregá-lo — é o invariante que o teste mede, e é o que impede que um rótulo novo
      // reintroduza um segundo "quanto temos" sem ninguém perceber.
      var marca = row[2] ? ' data-current-balance="pre-settlement"' : "";
      return '<div class="pb-summary-item"' + marca + '><div class="v">' + row[0] +
             '</div><div class="l">' + row[1] + "</div></div>";
    }).join("");
  }

  // "31/07/2026" + "4:52:51 PM" -> timestamp, para ordenar a tabela por entrada
  // (quem pagou primeiro aparece no topo). Hora "—" (não registrada) usa 23:59:59,
  // não 00:00:00 — meia-noite faria alguém sem hora registrada parecer o PRIMEIRO
  // do dia, na frente de quem tem hora real e pagou de manhã, o que é o oposto do
  // que sabemos (a hora só não foi registrada, o pagamento não foi à meia-noite).
  // Fim do dia é a suposição mais segura: só ultrapassa quem pagou depois nesse
  // mesmo dia, nunca quem pagou antes com hora conhecida.
  function parseEntryTimestamp(p) {
    var dm = p.data.split("/"); // DD/MM/YYYY
    var iso = dm[2] + "-" + dm[1] + "-" + dm[0];
    var hora = p.hora === "—" ? "23:59:59" : p.hora;
    var t = new Date(iso + " " + hora).getTime();
    return isNaN(t) ? 0 : t;
  }

  // Imposto estadual sobre prêmios de loteria, por estado (taxa fixa sobre o valor
  // bruto). null = estado não cadastrado ainda (ver PARTICIPANT_FRAMEWORK.md).
  // Fontes: NC Dept. of Revenue (3,99% flat); FL não tributa renda pessoa física.
  var STATE_TAX_RATES = {
    FL: 0,      // Florida — sem imposto de renda estadual
    NC: 0.0399, // North Carolina — 3,99% flat sobre a renda (inclui prêmios de loteria)
    TX: 0,      // Texas — sem imposto de renda estadual
    ON: 0.0399  // Ontário (Canadá) — não é estado americano: paga a NC, onde o bilhete foi
                // comprado (a loteria da NC retém 3,99% de qualquer ganhador)
  };
  var FEDERAL_TAX_RATE = 0.37; // Faixa federal mais alta, aplicável a prêmios deste porte
  // Quem não é residente nos EUA não entra na tabela progressiva: o IRS retém 30% fixos na
  // fonte (IRC 871/1441, Form 1042-S). O tratado EUA–Canadá não reduz isso para loteria, e o
  // Canadá não tributa prêmio de loteria — por isso não há terceira camada para ON.
  var FEDERAL_TAX_RATE_NONRESIDENT = { ON: 0.30 };

  // Duas opções de recebimento, INDEPENDENTES entre si — o ganhador escolhe UMA delas,
  // nunca as duas:
  //   1) LUMP SUM (à vista): recebe o Cash Value de uma vez, com imposto retido sobre
  //      esse valor à vista.
  //   2) ANUIDADE (parcelado): recebe o valor CHEIO do jackpot (não o Cash Value) em
  //      30 parcelas anuais crescentes ao longo de 29 anos, com imposto retido sobre
  //      cada parcela conforme ela é paga.
  // As duas partem de bases diferentes (Cash Value vs. jackpot total) e não devem ser
  // combinadas ou confundidas — por isso os campos abaixo são mantidos e exibidos
  // separadamente.
  function calculatePrizePerParticipant(draw, participant) {
    var totalCotas = draw.participants.reduce(function (s, p) { return s + p.cotas; }, 0);
    var stateRate = STATE_TAX_RATES.hasOwnProperty(participant.state) ? STATE_TAX_RATES[participant.state] : null;
    var federalRate = FEDERAL_TAX_RATE_NONRESIDENT.hasOwnProperty(participant.state)
      ? FEDERAL_TAX_RATE_NONRESIDENT[participant.state] : FEDERAL_TAX_RATE;

    // --- Opção 1: LUMP SUM (à vista) — base: Cash Value oficial (ou estimativa de
    // 50,5% do jackpot só quando o Cash Value oficial ainda não foi divulgado). ---
    var lumpSumPool = draw.drawing.cashValue != null ? draw.drawing.cashValue : draw.drawing.jackpot * 0.505;
    var lumpSumBruto = (lumpSumPool / totalCotas) * participant.cotas;

    if (stateRate === null) {
      // Estado não cadastrado: não estimamos impostos para não mostrar número errado.
      return {
        lumpSumBruto: lumpSumBruto, lumpSumTax: null, lumpSumNet: null,
        annuityTotalBruto: null, annuityTotalNet: null, annuityMonthlyNet: null,
        stateKnown: false
      };
    }
    var lumpSumTax = lumpSumBruto * (federalRate + stateRate);
    var lumpSumNet = lumpSumBruto - lumpSumTax;

    // --- Opção 2: ANUIDADE (parcelado, 30 anos) — base: valor CHEIO do jackpot,
    // nunca o Cash Value do lump sum. 30 pagamentos anuais crescentes (~5%/ano); aqui
    // mostramos a MÉDIA (total ÷ 30 anos), não o valor real da primeira parcela
    // (que é menor que a média por ser a primeira de uma série crescente). Mensal é
    // só uma divisão didática da média anual por 12 — o Powerball paga anualmente,
    // não mensalmente. ---
    var annuityTotalBruto = (draw.drawing.jackpot / totalCotas) * participant.cotas;
    var annuityTotalNet = annuityTotalBruto * (1 - federalRate - stateRate);
    var annuityMonthlyNet = annuityTotalNet / 30 / 12;

    return {
      lumpSumBruto: lumpSumBruto,
      lumpSumTax: lumpSumTax,
      lumpSumNet: lumpSumNet,
      annuityTotalBruto: annuityTotalBruto,
      annuityTotalNet: annuityTotalNet,
      annuityMonthlyNet: annuityMonthlyNet,
      stateKnown: true
    };
  }

  // Exposto para reuso fora do IIFE (ex.: fluxo de e-mail de confirmação de
  // participante em scripts/email/). Mesma função usada pela tabela pública —
  // nunca reimplementar lump sum/anuidade/imposto em outro lugar.
  window.POWERBALL_PRIZE_CALC = { calculatePrizePerParticipant: calculatePrizePerParticipant };

  function renderTable(draw) {
    var lista = document.getElementById("pbParticipantsBody");
    var sim = document.getElementById("lotSimBody");
    var sorted = draw.participants.slice().sort(function (a, b) {
      return parseEntryTimestamp(a) - parseEntryTimestamp(b);
    });
    var cotas = sorted.reduce(function (s, p) { return s + (p.cotas || 0); }, 0);
    var conta = document.getElementById("lotParticipantesCount");
    if (conta) conta.textContent = sorted.length ? "· " + sorted.length + " · " + cotas + " cota" + (cotas === 1 ? "" : "s") : "";

    if (!sorted.length) {
      lista.innerHTML = '<li class="lot-person lot-person--empty pb-pending">Ninguém entrou neste sorteio ainda.</li>';
      if (sim) sim.innerHTML = "";
      var semNinguem = document.getElementById("lotSimulacao");
      if (semNinguem) semNinguem.hidden = true;   // simular jackpot para ninguém não diz nada
      renderSimulacaoBRL(draw, sorted, 0);
      return;
    }

    // Escapado: desde 2026-11-18 estas linhas podem vir do banco em tempo real
    // (live_participants.js), nao so do data.js revisado em PR.
    lista.innerHTML = sorted.map(function (p) {
      // "pendente" é um status próprio: participação registrada, pagamento ainda não confirmado.
      // Sem ele, qualquer participante novo cairia em "✓ Verificado" — afirmação falsa sobre dinheiro.
      var statusClass = p.status === "organizador" ? "organizador"
        : p.status === "pendente" ? "pendente" : "verificado";
      var statusLabel = p.status === "organizador" ? "Organizador"
        : p.status === "pendente" ? "Pagamento pendente" : "✓ Verificado";
      var stateLabel = p.state ? ' <span class="lot-person__state">' + esc(p.state) + "</span>" : "";
      // Participação registrada COM PAGAMENTO PENDENTE: `valor`/`metodo` nulos são um estado
      // legítimo. Renderizar "—/Pendente" é honesto; "$NaN" ou "undefined" não.
      var valor = p.valor == null ? "—" : fmtUsd(p.valor);
      var metodo = p.metodo == null ? "Pendente" : esc(p.metodo);
      var quando = esc(p.data) + (p.hora !== "—" ? " " + esc(p.hora) : "");
      return '<li class="lot-person">' +
        '<div class="lot-person__main"><span class="lot-person__name">' + esc(p.name) + "</span>" + stateLabel + "</div>" +
        '<div class="lot-person__money"><strong>' + valor + "</strong>" +
          (p.cotas > 1 ? ' <span class="lot-person__cotas">' + p.cotas + " cotas</span>" : "") + "</div>" +
        '<div class="lot-person__meta">' + metodo + " · " + quando + "</div>" +
        '<span class="pb-status-pill ' + statusClass + '">' + statusLabel + "</span>" +
        "</li>";
    }).join("");

    // Simulação de jackpot: as mesmas contas de sempre (calculatePrizePerParticipant), recolhidas.
    // Sem jackpot publicado não há base para simular — a tabela fica vazia e a seção diz por quê.
    renderSimulacaoBRL(draw, sorted, cotas);
    if (!sim) return;
    var simBox = document.getElementById("lotSimulacao");
    // A simulação usa impostos e opções de recebimento dos EUA; não vale para a Mega-Sena.
    if (!temJackpot(draw) || moedaDoSorteio(draw) === "BRL") {
      if (simBox) simBox.hidden = true;
      sim.innerHTML = "";
      return;
    }
    if (simBox) simBox.hidden = false;
    sim.innerHTML = sorted.map(function (p) {
      var prize = calculatePrizePerParticipant(draw, p);
      return "<tr>" +
        '<th scope="row" data-label="Nome">' + esc(p.name) + (p.state ? " (" + esc(p.state) + ")" : "") + "</th>" +
        '<td data-label="Lump Sum Bruto">' + fmtUsdCompact(prize.lumpSumBruto) + "</td>" +
        '<td data-label="Lump Sum Impostos">' + (prize.stateKnown ? fmtUsdCompact(prize.lumpSumTax) : "—") + "</td>" +
        '<td data-label="Lump Sum Líquido"><strong>' + (prize.stateKnown ? fmtUsdCompact(prize.lumpSumNet) : "—") + "</strong></td>" +
        '<td data-label="Anuidade Total Bruto">' + (prize.stateKnown ? fmtUsdCompact(prize.annuityTotalBruto) : "—") + "</td>" +
        '<td data-label="Anuidade Total Líquido"><strong>' + (prize.stateKnown ? fmtUsdCompact(prize.annuityTotalNet) : "—") + "</strong></td>" +
        '<td data-label="Anuidade Média Mensal Líquida">' + (prize.stateKnown ? fmtUsdCompact(prize.annuityMonthlyNet) : "—") + "</td>" +
        "</tr>";
    }).join("");
  }

  // Mega-Sena (em reais): prêmio estimado da sena ÷ cotas × cotas da pessoa, SEM impostos
  // (pedido do Eduardo em 31/12/2026: "o estimado do prêmio de cada um sem incluir impostos",
  // "igual nos outros"). Só antes do resultado: depois dele, o que vale é o rateio oficial.
  // "R$ 47.619.047,62" → centavos num span próprio, que o CSS esconde só em telas ≤ 360px.
  function valorComCentavos(txt) {
    var m = /^(.*)(,\d{2})$/.exec(txt);
    return m ? esc(m[1]) + '<span class="lot-sim-brl__centavos">' + esc(m[2]) + "</span>" : esc(txt);
  }
  function renderSimulacaoBRL(draw, sorted, cotas) {
    var box = document.getElementById("lotSimulacaoBRL");
    var body = document.getElementById("lotSimBRLBody");
    if (!box || !body) return;
    var mostra = moedaDoSorteio(draw) === "BRL" && temJackpot(draw) && cotas > 0 && !sorteioLiquidado(draw);
    box.hidden = !mostra;
    if (!mostra) { body.innerHTML = ""; return; }
    var base = document.getElementById("lotSimBRLBase");
    if (base) base.textContent = fmtJackpot(draw).replace(/^Mais de /, "mais de ");
    var nCotas = document.getElementById("lotSimBRLCotas");
    if (nCotas) nCotas.textContent = cotas === 1 ? "pela 1 cota" : "pelas " + cotas + " cotas";
    var porCota = draw.drawing.jackpot / cotas;
    body.innerHTML = sorted.map(function (p) {
      var c = p.cotas || 0;
      var parte = (c / cotas * 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
      return "<tr>" +
        '<th scope="row" data-label="Nome">' + esc(p.name) + "</th>" +
        '<td data-label="Cotas">' + c + "</td>" +
        '<td class="lot-sim-brl__parte" data-label="Parte do bolão">' + parte + "</td>" +
        '<td data-label="Prêmio estimado (bruto)"><strong>' + valorComCentavos(fmtMoney(Math.round(porCota * c * 100) / 100, "BRL")) + "</strong></td>" +
        "</tr>";
    }).join("");
  }

  // Destaque de acerto no bilhete. Pedido do Eduardo (2026-08-09, depois do sorteio de 08/08):
  // "não marcou os bilhetes venceram em negrito". Antes disto os números do bilhete eram texto
  // corrido — não havia nenhuma marcação de acerto, nem sequer CSS para isso.
  //
  // Só destaca quando o sorteio JÁ TEM resultado oficial gravado. Sem resultado não há acerto a
  // mostrar, e inventar destaque antes do sorteio seria pior que não ter.
  function highlightTicketNumbers(numeroStr, result, gt) {
    // Destaque de acerto no bilhete. Pedido do Eduardo (2026-08-09, depois do sorteio de 08/08):
    // "não marcou os bilhetes venceram em negrito". Só destaca quando o sorteio JÁ TEM resultado
    // oficial gravado: sem resultado não há acerto a mostrar, e inventar destaque seria pior.
    var parsed = parseTicketNumeros(numeroStr);
    if (!parsed) return { html: '<span class="lot-ticket__raw">' + esc(numeroStr) + "</span>", prize: null };
    var mult = parsed.multiplier ? '<span class="lot-mult">' + parsed.multiplier + "X</span>" : "";
    var temEspecial = parsed.special != null;   // Mega-Sena não tem bola especial
    if (!result || !result.numbers || !result.numbers.length) {
      return {
        html: parsed.numbers.map(function (n) { return bola(n, false, false); }).join("") +
          (temEspecial ? bola(parsed.special, true, false) : "") + mult,
        prize: null
      };
    }
    var pbHit = temEspecial && parsed.special === result.special;
    var html = parsed.numbers.map(function (n) {
      return bola(n, false, result.numbers.indexOf(n) !== -1);
    }).join("") + (temEspecial ? bola(parsed.special, true, pbHit) : "") + mult;
    var mainHits = parsed.numbers.filter(function (n) { return result.numbers.indexOf(n) !== -1; }).length;
    var prize;
    if (gt && gt.prizeForTicket) {
      // Rateio: sem o valor oficial por faixa ainda não há prêmio a mostrar (nunca uma estimativa).
      prize = result.rateio ? gt.prizeForTicket(parsed, result) : null;
    } else {
      prize = gt && gt.prizeTable ? gt.prizeTable(mainHits, pbHit, window.LOTTERY_TICKETS.multiplier(gt, parsed, result)) : null;
    }
    return { html: html, prize: prize && (prize.amount || prize.amount === null) ? prize : null };
  }

  function renderSharedTickets(draw, gt) {
    var t = draw.sharedTickets;
    // Sorteio sem bilhete comprado ainda: mensagem clara em vez de "Comprado por null · null".
    if (!t || !t.series || t.series.length === 0) {
      document.getElementById("pbTicketsMeta").textContent = "Nenhum bilhete comprado ainda para este sorteio.";
      document.getElementById("pbTicketsBody").innerHTML = '<div class="pb-pending">Os bilhetes aparecem aqui assim que forem comprados.</div>';
      return;
    }
    var total = 0;
    t.series.forEach(function (s) { total += s.qtd; });
    document.getElementById("pbTicketsMeta").textContent =
      total + " jogos · comprados por " + t.compradoPor + " em " + t.dataComprovante + " · " +
      (gt.currency === "BRL"
        ? "aposta simples (6 números) " + fmtMoney(t.valorPorTicket, "BRL")
        : "US$" + t.valorPorTicket + " por jogo") + (gt.multiplierLabel ? " (" + gt.multiplierLabel + ")" : "") +
      ". Compra única com o dinheiro do bolão: todos concorrem a todos os jogos.";

    var n = 0;
    var premiados = 0;
    var blocos = t.series.map(function (s) {
      var linhas = (s.numeros || []).map(function (str) {
        n++;
        var r = highlightTicketNumbers(str, draw.result, gt);
        if (r.prize) premiados++;
        var tag = r.prize
          ? '<span class="pb-ticket-prize">' + esc(r.prize.label) + (r.prize.amount === null ? "" : " · " + fmtMoney(r.prize.amount, gt.currency)) + "</span>"
          : "";
        return '<li class="lot-ticket' + (r.prize ? " pb-ticket-won" : "") + '">' +
          '<span class="lot-ticket__n">' + (n < 10 ? "0" : "") + n + "</span>" +
          '<span class="lot-balls">' + r.html + "</span>" + tamanhoDaAposta(str) + tag + "</li>";
      }).join("");
      var faltam = s.qtd > (s.numeros || []).length
        ? '<li class="pb-pending">+ ' + (s.qtd - (s.numeros || []).length) + " jogo(s) desse serial ainda não cadastrado(s)</li>" : "";
      var valorTotal = s.valorTotal || (s.qtd * t.valorPorTicket);
      // Na Mega-Sena as apostas de um serial podem ter tamanhos (e preços) diferentes: mostra o total
      // do serial, não uma média por jogo que não é o preço de nenhum deles.
      var custo = gt.currency === "BRL"
        ? s.qtd + (s.qtd === 1 ? " aposta" : " apostas") + " · " + fmtMoney(valorTotal, gt.currency)
        : s.qtd + " × " + fmtMoney(valorTotal / s.qtd, gt.currency);
      return '<div class="pb-ticket-block">' +
        '<div class="serial">Serial ' + esc(s.serial) + (s.jogos ? " · jogos " + esc(s.jogos) : "") +
          (s.compradoEm ? " · " + esc(s.compradoEm) : "") + " · " + custo + "</div>" +
        '<ul class="lot-tickets">' + linhas + faltam + "</ul></div>";
    }).join("");
    // Com resultado, os jogos premiados aparecem logo (é o que se procura); a lista completa fica
    // num bloco recolhido — 35 linhas abertas eram metade da página no celular. Sem resultado, os
    // jogos ficam abertos: antes do sorteio é a lista que o participante quer conferir.
    var temResultado = !!(draw.result && draw.result.numbers && draw.result.numbers.length);
    if (!temResultado) {
      document.getElementById("pbTicketsBody").innerHTML = blocos;
      return;
    }
    var ganhos = document.createElement("div");
    ganhos.innerHTML = blocos;
    var vencedores = Array.prototype.map.call(ganhos.querySelectorAll(".pb-ticket-won"), function (li) {
      return li.outerHTML;
    }).join("");
    var resumo = '<p class="lot-tickets-sum">' + (premiados
      ? premiados + " de " + n + " jogos premiados:"
      : "Nenhum dos " + n + " jogos foi premiado.") + "</p>" +
      (premiados ? '<ul class="lot-tickets lot-tickets--won">' + vencedores + "</ul>" : "");
    document.getElementById("pbTicketsBody").innerHTML = resumo +
      '<details class="lot-details"><summary>Ver os ' + n + " jogos</summary>" + blocos + "</details>";
  }

  function parseTicketNumeros(str) {
    return window.LOTTERY_TICKETS.parse(str);
  }

  // Mega-Sena: aposta com mais de 6 números ganha um rótulo ("15 números"); as simples, nada.
  function tamanhoDaAposta(str) {
    var t = parseTicketNumeros(str);
    return t && t.special == null && t.numbers.length > 6
      ? '<span class="lot-ticket__size">' + t.numbers.length + " números</span>" : "";
  }

  function allTickets(draw) {
    var out = [];
    draw.sharedTickets.series.forEach(function (s) {
      s.numeros.forEach(function (n) {
        var parsed = parseTicketNumeros(n);
        if (parsed) out.push(parsed);
      });
    });
    return out;
  }

  function computePrize(draw, gt, official) {
    var tickets = allTickets(draw);
    var total = 0;
    var jackpotHit = false;
    var breakdown = [];

    tickets.forEach(function (t) {
      var prize;
      if (gt.prizeForTicket) {
        prize = gt.prizeForTicket(t, official);
        if (prize && prize.jackpot) jackpotHit = true;   // rateio: a sena tem valor conhecido
      } else {
        var mainMatches = t.numbers.filter(function (n) { return official.numbers.indexOf(n) !== -1; }).length;
        var specialMatch = t.special === official.special;
        prize = gt.prizeTable(mainMatches, specialMatch, window.LOTTERY_TICKETS.multiplier(gt, t, official));
      }
      if (!prize) return;
      if (prize.amount === null) { jackpotHit = true; return; }
      if (prize.amount > 0) {
        total += prize.amount;
        breakdown.push(prize.label + " (" + fmtMoney(prize.amount, gt.currency) + ")");
      }
    });

    return { total: total, jackpotHit: jackpotHit, breakdown: breakdown, ticketsChecked: tickets.length };
  }


  // ── "Números que mais acertamos" (sugestão do Alan Rech, aprovada) ─────────────────────────
  // Informativo. NÃO toca prêmio, investimento, lucro, participação nem email.
  //
  // Reusa `allTickets()` e o mesmo resultado canônico que o destaque de acerto e o cálculo de
  // prêmio já consomem — nenhuma segunda lógica de conferência. Duas implementações da mesma
  // pergunta divergiriam, e este repositório já pagou caro por isso mais de uma vez.
  //
  // Denominador = bilhetes VÁLIDOS deste sorteio (não participantes, não histórico). Se alguém tem
  // vários bilhetes, cada bilhete conta separado — a pergunta é sobre bilhetes, não sobre pessoas.
  function computeHitStats(draw, gt) {
    var r = draw && draw.result;
    if (!r || !r.numbers || !r.numbers.length) return null;
    var tickets = allTickets(draw);
    if (!tickets.length) return { total: 0, whites: [], special: null };

    var whites = r.numbers.map(function (n) {
      var count = tickets.filter(function (t) { return t.numbers.indexOf(n) !== -1; }).length;
      return { n: n, count: count, pct: (count / tickets.length) * 100 };
    });
    // Ordem: mais acertados primeiro; empate pelo próprio número, para ser determinístico.
    whites.sort(function (a, b) { return (b.count - a.count) || (a.n - b.n); });

    if (r.special == null) return { total: tickets.length, whites: whites, special: null };
    var spCount = tickets.filter(function (t) { return t.special === r.special; }).length;
    return {
      total: tickets.length,
      whites: whites,
      special: { n: r.special, count: spCount, pct: (spCount / tickets.length) * 100 }
    };
  }

  // Sem casas decimais quando o número é redondo — "50%" e não "50.0%".
  function fmtPct(v) {
    var r = Math.round(v * 10) / 10;
    return (r % 1 === 0 ? r.toFixed(0) : r.toFixed(1)) + "%";
  }

  function renderHitStats(draw, gt) {
    var box = document.getElementById("pbHitStats");
    var body = document.getElementById("pbHitStatsBody");
    if (!box || !body) return;
    var stats = computeHitStats(draw, gt);
    // Sorteio sem resultado ou sem bilhete: esconde. Mostrar "0 de 0 · 0%" seria estatística
    // fabricada sobre um sorteio que ainda não aconteceu.
    if (!stats || !stats.total) { box.style.display = "none"; body.innerHTML = ""; return; }
    box.style.display = "";

    var rows = stats.whites.map(function (w) {
      return '<tr><td data-label="Número"><span class="pb-hit-ball">' + w.n + "</span></td>" +
        '<td data-label="Bilhetes">' + w.count + " de " + stats.total + "</td>" +
        '<td data-label="Frequência">' + fmtPct(w.pct) + "</td></tr>";
    }).join("");
    // O Powerball é campo DIFERENTE das cinco brancas — não entra na mesma ordenação, e usa a
    // linguagem visual própria dele.
    var sp = stats.special;
    if (sp) rows += '<tr class="pb-hit-stats__special"><td data-label="Número">' +
      '<span class="pb-hit-ball pb-hit-ball--special">' + sp.n + "</span> " +
      (gt && gt.specialBallLabel ? gt.specialBallLabel : "Powerball") + "</td>" +
      '<td data-label="Bilhetes">' + sp.count + " de " + stats.total + "</td>" +
      '<td data-label="Frequência">' + fmtPct(sp.pct) + "</td></tr>";
    body.innerHTML = rows;
  }

  function fetchOfficialResult(draw, gt) {
    var dateStr = draw.drawing.drawDateIso.slice(0, 10); // YYYY-MM-DD
    var url = gt.resultsApi + "?$order=draw_date DESC&$limit=20";
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    }).then(function (rows) {
      var row = rows.find(function (r) { return (r.draw_date || "").slice(0, 10) === dateStr; });
      if (!row) throw new Error("Sorteio de " + dateStr + " ainda não publicado");
      return gt.parseResult(row);
    });
  }

  function renderResultPending(state, message) {
    document.getElementById("pbResultDisplay").style.display = "none";
    var hs = document.getElementById("pbHitStats");
    if (hs) hs.style.display = "none";   // sem resultado não há estatística honesta a mostrar
    var pending = document.getElementById("pbResultPending");
    pending.style.display = "";
    document.getElementById("pbResultPendingMsg").textContent = message;
    document.getElementById("pbResultRetryBtn").style.display = state === "error" ? "" : "none";
  }

  var NOTA_RESULTADO_PADRAO = null;

  function renderResult(draw, gt) {
    var nota = document.getElementById("lotResultNote");
    if (nota) {
      if (NOTA_RESULTADO_PADRAO === null) NOTA_RESULTADO_PADRAO = nota.textContent;
      nota.textContent = gt.resultNote || NOTA_RESULTADO_PADRAO;
    }
    var display = document.getElementById("pbResultDisplay");
    var pending = document.getElementById("pbResultPending");
    var r = draw.result;

    if (r && r.numbers && r.numbers.length) {
      pending.style.display = "none";
      display.style.display = "";
      var sortedNums = r.numbers.slice().sort(function (a, b) { return a - b; });
      var box = document.getElementById("pbResultNumbers");
      box.innerHTML = sortedNums.map(function (n) { return bola(n, false, false); }).join("") +
        (r.special != null ? bola(r.special, true, false) : "") +
        (r.multiplier && gt.multiplierLabel ? '<span class="lot-mult">' + esc(gt.multiplierLabel) + " " + r.multiplier + "x</span>" : "");
      box.setAttribute("aria-label", "Números sorteados: " + sortedNums.join(", ") +
        (r.special != null ? "; " + gt.specialBallLabel + " " + r.special : ""));
      // Mega da Virada: não há conferência automática (a Caixa bloqueia os EUA). O resultado entra
      // com duas fontes públicas concordando ou colado pelo organizador, e a página diz qual.
      document.getElementById("pbResultChecked").textContent = gt.resultsApi
        ? "Conferido automaticamente em " + r.checkedAt
        : "Registrado em " + r.checkedAt + (r.verificacao === "DUAS_FONTES"
          ? " · conferido em duas fontes públicas independentes"
          : r.verificacao === "COLADO_PELO_ORGANIZADOR" ? " · informado pelo organizador a partir da divulgação da Caixa" : "");

      renderHitStats(draw, gt);

      var profitEl = document.getElementById("pbResultProfit");
      if (r.jackpotHit) {
        profitEl.innerHTML = "🎉 <strong>JACKPOT!</strong> Ligue para o organizador imediatamente.";
      } else if (gt.currency === "BRL") {
        // Prêmio em reais e custo em dólar: "lucro" exigiria uma conversão que ninguém fez ainda.
        // Mostra o prêmio na moeda dele; a conversão entra quando o organizador a registrar.
        profitEl.innerHTML = r.premiosGanhos > 0
          ? "Prêmios ganhos: <strong>" + fmtMoney(r.premiosGanhos, "BRL") + "</strong>" +
            (r.breakdown && r.breakdown.length ? " (" + esc(r.breakdown.join(", ")) + ")" : "")
          : "Nenhum prêmio nesse sorteio.";
        // Decisão do organizador (2026-12-09): sem simulação de imposto. A Caixa retém o IR na
        // fonte ao pagar; o que chegar líquido é dividido por cota, e cada um cuida do seu lado.
        if (r.premiosGanhos > 0) profitEl.innerHTML += '<br><small class="lot-muted">Valores do rateio oficial, ' +
          "antes do imposto de renda que a Caixa retém na fonte. O que recebermos líquido é dividido por cota.</small>";
      } else if (r.premiosGanhos > 0) {
        profitEl.innerHTML = "Prêmios ganhos: <strong>" + fmtUsd(r.premiosGanhos) + "</strong>" +
          (r.breakdown && r.breakdown.length ? " (" + esc(r.breakdown.join(", ")) + ")" : "") +
          " · Lucro: <strong>" + fmtUsd(r.premiosGanhos - draw.finance.valorUtilizado) + "</strong>";
      } else {
        profitEl.innerHTML = "Nenhum prêmio nesse sorteio · Lucro: <strong>" + fmtUsd(-draw.finance.valorUtilizado) + "</strong>";
      }
      return;
    }

    // Sem resultado salvo ainda: se o sorteio já passou, busca automaticamente.
    var drawPassed = new Date(draw.drawing.drawDateIso).getTime() <= Date.now();
    if (!gt.resultsApi) {
      // Mega-Sena: a API da Caixa não responde fora do Brasil; o resultado oficial entra pelo
      // organizador (com o rateio) e aparece aqui quando for gravado.
      renderResultPending("waiting", drawPassed
        ? "Sorteio realizado. O resultado oficial da Caixa aparece aqui assim que for registrado."
        : "O resultado oficial da Caixa aparece aqui depois do sorteio.");
      return;
    }
    if (!drawPassed) {
      renderResultPending("waiting", "O resultado é conferido automaticamente na fonte oficial assim que o sorteio acontecer.");
      return;
    }

    renderResultPending("loading", "Buscando resultado oficial…");
    fetchOfficialResult(draw, gt).then(function (official) {
      var computed = computePrize(draw, gt, official);
      var override = {
        result: {
          numbers: official.numbers,
          special: official.special,
          multiplier: official.multiplier,
          checkedAt: new Date().toLocaleString("pt-BR"),
          premiosGanhos: computed.total,
          jackpotHit: computed.jackpotHit,
          breakdown: computed.breakdown
        }
      };
      saveLocalOverride(draw.id, override);
      if (DRAWS[currentIdx].id === draw.id) renderDraw(currentIdx);
    }).catch(function (err) {
      renderResultPending("error", "Não foi possível confirmar o resultado ainda (" + err.message + "). Ele é publicado pela loteria após o sorteio — tente novamente em instantes.");
    });
  }

  function wireResultRetry() {
    document.getElementById("pbResultRetryBtn").onclick = function () {
      renderDraw(currentIdx);
    };
  }

  function tick(draw, gt) {
    clearInterval(countdownTimer);
    function step() {
      var target = new Date(draw.drawing.drawDateIso).getTime();
      var diff = target - Date.now();
      var box = document.getElementById("pbCountdownNums");
      var statusBadge = document.getElementById("pbStatusBadge");

      var caixa = box.parentNode;
      if (diff <= 0) {
        // Depois do sorteio a frase do topo já diz em que pé está; o relógio zerado só ocupava espaço.
        box.innerHTML = "";
        if (caixa) caixa.hidden = true;
        statusBadge.textContent = gt.icon + " " + gt.label.toUpperCase() + " — SORTEIO ENCERRADO";
        clearInterval(countdownTimer);
        return;
      }

      if (caixa) caixa.hidden = false;
      var d = Math.floor(diff / 86400000);
      var h = Math.floor((diff % 86400000) / 3600000);
      var m = Math.floor((diff % 3600000) / 60000);
      var s = Math.floor((diff % 60000) / 1000);

      box.innerHTML =
        '<div><div class="n">' + d + '</div><div class="u">dias</div></div>' +
        '<div><div class="n">' + h + '</div><div class="u">horas</div></div>' +
        '<div><div class="n">' + m + '</div><div class="u">min</div></div>' +
        '<div><div class="n">' + s + '</div><div class="u">seg</div></div>';

      var etaText = d > 0 ? (d + "d " + h + "h " + m + "min") : (h + "h " + m + "min");
      statusBadge.textContent = gt.icon + " " + gt.label.toUpperCase() + " · ATIVO — Sorteio em " + etaText;
    }
    step();
    countdownTimer = setInterval(step, 1000);
  }

  function shareText(draw, gt) {
    return "🎟️ Bolão " + gt.label + " — Jackpot " + fmtJackpot(draw) +
      "\nSorteio: " + draw.drawing.drawDateLabel +
      "\nParticipantes: " + draw.participants.length +
      "\nTotal arrecadado: " + fmtUsd(draw.finance.totalArrecadado) +
      "\nGuardado p/ próximo sorteio: " + fmtUsd(draw.finance.valorGuardadoProximoSorteio) +
      "\n\nBoa sorte a todos! 🍀";
  }

  function wireShareButtons(draw, gt) {
    var url = "https://wa.me/?text=" + encodeURIComponent(shareText(draw, gt));
    document.querySelectorAll(".js-share-whatsapp").forEach(function (btn) {
      btn.href = url;
    });
  }

  function bola(n, special, hit) {
    var txt = (n < 10 ? "0" : "") + n;
    var cls = "lot-ball" + (special ? " lot-ball--special" : "") + (hit ? " pb-hit" + (special ? " pb-hit--special" : "") : "");
    return '<span class="' + cls + '">' + txt + "</span>";
  }

  function renderHeadline(draw) {
    var el = document.getElementById("lotHeadline");
    if (!el) return;
    var r = draw.result;
    var nJogos = 0;
    ((draw.sharedTickets && draw.sharedTickets.series) || []).forEach(function (s) { nJogos += s.qtd; });
    var passou = new Date(draw.drawing.drawDateIso).getTime() <= Date.now();
    var txt, cls;
    if (r && r.numbers && r.numbers.length) {
      if (r.jackpotHit) { txt = "🎉 Acertamos o JACKPOT!"; cls = "win"; }
      else if (r.premiosGanhos > 0) { txt = "Ganhamos " + fmtMoney(r.premiosGanhos, moedaDoSorteio(draw)) + " neste sorteio"; cls = "win"; }
      else { txt = "Nenhum prêmio neste sorteio"; cls = "done"; }
    } else if (passou) {
      txt = "Sorteio realizado — conferindo o resultado"; cls = "wait";
    } else if (nJogos) {
      txt = nJogos + " jogos comprados — boa sorte!"; cls = "open";
    } else {
      txt = "Bolão aberto — os bilhetes ainda não foram comprados"; cls = "open";
    }
    el.textContent = txt;
    el.className = "lot-headline lot-headline--" + cls;
  }

  // Quem está dentro vem ANTES dos jogos (pedido do Eduardo em 31/12/2026: "bota os participantes
  // antes dos jogos para ficar mais fácil de visualizar, é assim a skin dos outros").
  function ordenaSecoes(draw) {
    var temResultado = !!(draw.result && draw.result.numbers && draw.result.numbers.length);
    var ordem = temResultado
      ? ["lotSecResultado", "lotSecResumo", "lotSecParticipantes", "lotSecBilhetes"]
      : ["lotSecResumo", "lotSecParticipantes", "lotSecBilhetes", "lotSecResultado"];
    ordem.forEach(function (id, i) {
      var el = document.getElementById(id);
      if (el) el.style.order = String(i + 1);
    });
  }

  var HISTORICO_INICIAL = 8;
  var historicoTodo = false;
  function renderHistory() {
    var body = document.getElementById("lotHistoryBody");
    if (!body) return;
    var linhas = [];
    for (var i = DRAWS.length - 1; i >= 0; i--) {
      var d = getEffectiveDraw(DRAWS[i]);
      var gt = GAME_TYPES[d.gameType] || GAME_TYPES.powerball;
      var cotas = d.participants.reduce(function (s, p) { return s + (p.cotas || 0); }, 0);
      var jogos = 0;
      ((d.sharedTickets && d.sharedTickets.series) || []).forEach(function (s) { jogos += s.qtd; });
      var r = d.result;
      var premio = r && r.numbers && r.numbers.length
        ? (r.jackpotHit ? "JACKPOT" : fmtPremioHistorico(r.premiosGanhos || 0, moedaDoSorteio(d)))
        : '<span class="lot-muted">a sortear</span>';
      var data = String(d.drawing.drawDateLabel || "").split(" ")[0];
      var atual = i === currentIdx;
      var escondida = !historicoTodo && linhas.length >= HISTORICO_INICIAL && !atual;
      linhas.push('<tr' + (atual ? ' class="is-current"' : "") + (escondida ? " hidden" : "") + ">" +
        '<th scope="row"><button type="button" class="lot-history__open" data-idx="' + i + '"' +
          (atual ? ' aria-current="true"' : "") + ">" + esc(data) +
          '<span class="lot-history__game">' + gt.icon + " " + esc(gt.label) + "</span></button></th>" +
        "<td>" + cotas + "</td><td>" + (jogos || "—") + "</td>" +
        "<td>" + premio + "</td></tr>");
    }
    body.innerHTML = linhas.join("");
    var mais = document.getElementById("lotHistoryMore");
    if (mais) {
      var ocultas = body.querySelectorAll("tr[hidden]").length;
      mais.hidden = !ocultas;
      mais.textContent = "Ver todos os " + DRAWS.length + " sorteios";
    }
  }

  function wireHistory() {
    var body = document.getElementById("lotHistoryBody");
    if (!body) return;
    var mais = document.getElementById("lotHistoryMore");
    if (mais) mais.addEventListener("click", function () {
      historicoTodo = true;
      renderHistory();
      // O foco ia para um botão que sumiu; vai para a primeira linha que acabou de aparecer.
      var alvo = body.querySelectorAll(".lot-history__open")[HISTORICO_INICIAL];
      if (alvo) alvo.focus();
    });
    body.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest(".lot-history__open") : null;
      if (!b) return;
      var idx = Number(b.getAttribute("data-idx"));
      if (idx !== currentIdx) renderDraw(idx);
      var topo = document.getElementById("conteudo");
      if (topo && topo.scrollIntoView) topo.scrollIntoView({ block: "start" });
      var btn = document.getElementById("pbDrawButton");
      if (btn) btn.focus();
    });
  }

  function lotDataEt(iso) {
    return /^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? iso.split("-").reverse().join("/") : (iso || "—");
  }

  function lotQuandoEt(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || "—");
    try {
      return d.toLocaleString("pt-BR", { timeZone: "America/New_York", day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit" }).replace(", ", " às ") + " ET";
    } catch (e) {
      // Navegador sem fuso IANA: mostra o instante em UTC, dizendo que é UTC.
      return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
    }
  }

  function renderDraw(idx) {
    currentIdx = idx;
    syncDrawCombo(); // o botão do combo mostra o sorteio corrente -- fonte de verdade é currentIdx
    var draw = getEffectiveDraw(DRAWS[idx]);
    var gt = applyTheme(draw.gameType);

    document.getElementById("pbJackpot").textContent = fmtJackpot(draw);
    document.getElementById("pbDrawDate").textContent = draw.drawing.drawDateLabel;
    // Prazo para entrar: a pergunta mais óbvia de quem chega pelo convite. Só aparece enquanto o
    // prazo não passou e não há bilhete comprado.
    var prazo = document.getElementById("lotPrazo");
    if (prazo) {
      var temPrazo = draw.drawing.paymentDeadlineIso && draw.drawing.paymentDeadlineLabel &&
        Date.now() <= new Date(draw.drawing.paymentDeadlineIso).getTime() &&
        !((draw.sharedTickets && draw.sharedTickets.series) || []).length;
      prazo.hidden = !temPrazo;
      prazo.textContent = temPrazo ? "Prazo para entrar: " + draw.drawing.paymentDeadlineLabel + ". Sem exceções." : "";
    }

    if (temJackpot(draw) && gt.currency === "BRL") {
      // Mega-Sena paga de uma vez, sem anuidade nem cash value.
      document.getElementById("pbJackpotOptions").textContent = "Prêmio estimado pela Caixa, pago de uma vez.";
    } else if (!temJackpot(draw)) {
      // Anuidade e lump sum sao DERIVADOS do jackpot. Sem ele nao ha o que comparar, e mostrar
      // "$NaN" ou "$0" seria pior que nao mostrar.
      document.getElementById("pbJackpotOptions").textContent =
        "Buscando o prêmio oficial da loteria…";
    } else {
      var cashValueLabel = draw.drawing.cashValue != null
        ? fmtUsdCompact(draw.drawing.cashValue)
        : fmtUsdCompact(draw.drawing.jackpot * 0.505) + " (estimado)";
      document.getElementById("pbJackpotOptions").innerHTML =
        '<span class="pb-jackpot-opt"><strong>Anuidade</strong> (30 anos): ' + fmtUsdCompact(draw.drawing.jackpot) + "</span>" +
        '<span class="pb-jackpot-opt"><strong>À vista</strong>: ' + cashValueLabel + "</span>";
    }

    renderHeadline(draw);
    renderSummary(draw);
    renderTable(draw);
    renderSharedTickets(draw, gt);
    renderResult(draw, gt);
    wireResultRetry();
    ordenaSecoes(draw);
    renderHistory();
    tick(draw, gt);
    // NÃO reconstruir o combo aqui. buildDrawCombo() faz innerHTML, o que (a) destrói o botão que
    // acabou de receber o foco depois de Enter/clique e (b) re-registra os listeners a cada render,
    // inclusive o de `document` (vazamento). Refrescar os rótulos é suficiente.
    syncDrawComboLabels();
    wireShareButtons(draw, gt);
  }

  function indexForDrawId(id) {
    for (var i = 0; i < DRAWS.length; i++) if (DRAWS[i].id === id) return i;
    return -1;
  }

  // Deep-link: ?draw=<id> (or #<id>) selects that draw on load, falling back
  // to the default (last/most relevant draw) when absent or unrecognized.
  function deepLinkedIndex() {
    var params = new URLSearchParams(window.location.search);
    var fromQuery = params.get("draw");
    var fromHash = window.location.hash ? window.location.hash.slice(1) : null;
    var id = fromQuery || fromHash;
    if (!id) return -1;
    return indexForDrawId(id);
  }

  // ══ ESTADO DAS LOTERIAS ═══════════════════════════════════════════════════════════════════
  //
  // A página LÊ a decisão; não a toma. `lottery_status.json` é gerado por
  // bolao/loterias/scripts/lottery_status.py a partir da política em lottery_policy.json e das
  // fontes oficiais. Se esta função recalculasse elegibilidade em JavaScript, existiriam duas
  // implementações da regra de US$500M — e a divergência entre elas apareceria como o site
  // dizendo uma coisa e o e-mail dizendo outra, que é exatamente o defeito que a matriz da Mega
  // Millions ensinou a não repetir.
  var LOT_STATUS_URL = "config/lottery_status.json";

  function lotDinheiro(cents) {
    return cents == null ? "—" : fmtUsdCompact(cents / 100);
  }

  function lotCartaoJogo(g) {
    var cls = g.game === "powerball" ? "powerball" : "megamillions";
    var badge, texto, meta;
    // NÃO MEDIDO ≠ NÃO QUALIFICA. E logo depois de um sorteio a fonte ainda anuncia o jackpot de
    // ANTES dele (08/12/2026: US$820M exibidos quando o oficial já era US$50M) — o status grava
    // JACKPOT_EM_ATUALIZACAO e a página diz "atualizando", nunca um número.
    if (g.error) {
      var atualizando = /JACKPOT_EM_ATUALIZACAO/.test(g.error);
      badge = "unknown";
      texto = atualizando ? "atualizando" : "não medido";
      meta = atualizando
        ? "A loteria ainda está atualizando o prêmio depois do último sorteio."
        : "Fonte oficial indisponível nesta leitura.";
    } else {
      badge = g.eligible ? "eligible" : "below";
      texto = g.eligible ? "acima do limiar" : "abaixo do limiar";
      meta = "À vista " + esc(lotDinheiro(g.cashValueCents)) +
        "<br>Sorteio " + esc(lotDataEt(g.nextDrawDate)) +
        (g.fetchedAt ? "<br>Medido " + esc(lotQuandoEt(g.fetchedAt)) : "");
    }
    return '<div class="lot-game lot-game--' + cls + '">'
      + '<div class="lot-game__name"><span class="lot-dot lot-dot--' + cls + '"></span>'
      + esc(g.label) + '</div>'
      + '<div class="lot-game__jackpot">' + (g.error ? "—" : esc(lotDinheiro(g.advertisedAnnuityCents))) + '</div>'
      + '<div class="lot-game__meta">' + meta + '</div>'
      + '<span class="lot-badge lot-badge--' + badge + '">' + esc(texto) + '</span>'
      + '</div>';
  }

  function renderLotteryStatus(doc) {
    var sec = document.getElementById("lotStatus");
    if (!sec || !doc || !doc.games) return;

    // Com um sorteio em andamento a seção não pode abrir com "novo bolão somente quando...":
    // lido de cima, isso diz que ainda não há bolão — exatamente o contrário do estado real. A
    // regra continua visível, mas como explicação de por que este bolão foi aberto.
    var atual = doc.currentDraw || {};
    var emAndamento = ["OPEN", "LOCKED", "AWAITING_RESULT"].indexOf(atual.lifecycleState) !== -1;
    var dataAtual = /^\d{4}-\d{2}-\d{2}$/.test(atual.id || "")
      ? atual.id.split("-").reverse().join("/") : (atual.id || "");
    document.getElementById("lotTitle").textContent = emAndamento ? "Bolão aberto" : "Próximo bolão";
    // A Mega da Virada NÃO foi aberta pelo limiar: é evento especial, por decisão do organizador.
    // Dizer "aberto porque o jackpot passou de US$ 500 milhões" sobre ela seria afirmar algo falso.
    var drawAtual = DRAWS.filter(function (d) { return d.id === atual.id; })[0];
    var especial = !!(drawAtual && GAME_TYPES[drawAtual.gameType] && GAME_TYPES[drawAtual.gameType].currency === "BRL");
    document.getElementById("lotRule").textContent = !emAndamento ? doc.threshold.label
      : especial
        ? "O bolão da " + GAME_TYPES[drawAtual.gameType].label + " (" + dataAtual + ") está em andamento. "
          + "É um evento especial, aberto por decisão do organizador. Os bolões americanos continuam "
          + "abrindo só quando o jackpot anunciado passa de US$ 500 milhões."
        : "O bolão do sorteio de " + dataAtual + " está em andamento. Ele foi aberto porque o jackpot "
          + "anunciado passou de US$ 500 milhões — a mesma regra vale para os próximos.";

    var ordem = ["powerball", "megamillions"];
    var cartoes = [];
    for (var i = 0; i < ordem.length; i++) {
      if (doc.games[ordem[i]]) cartoes.push(lotCartaoJogo(doc.games[ordem[i]]));
    }
    document.getElementById("lotGames").innerHTML = cartoes.join("");

    var next = document.getElementById("lotNext");
    if (doc.nextPool) {
      next.className = "lot-next";
      next.innerHTML = '<div class="lot-next__label">'
        + (emAndamento && doc.nextPool.drawDate === atual.id ? "Bolão em andamento" : "Próximo bolão")
        + '</div>'
        + '<div class="lot-next__value">' + esc(doc.nextPool.label) + ' — '
        + esc(lotDinheiro(doc.nextPool.jackpotCents))
        + ' <small>(sorteio ' + esc(lotDataEt(doc.nextPool.drawDate)) + ')</small></div>';
    } else {
      next.className = "lot-next lot-next--none";
      next.innerHTML = '<div class="lot-next__label">Próximo bolão</div>'
        + '<div class="lot-next__value">NENHUM — nenhum jackpot ultrapassa o limiar.'
        + ' O saldo fica guardado até que um deles passe.</div>';
    }

    // Markup IDÊNTICO ao de renderSummary(): `.pb-summary-item > .v + .l`. A primeira versão
    // desta linha inventou `.pb-summary-label`/`.pb-summary-value`, que não existem no CSS — os
    // dois blocos de dinheiro da mesma página teriam saído com aparências diferentes. Reusar o
    // componente é reusar o MARKUP dele, não só o nome da grade.
    var f = doc.funds || {};
    var liquidado = (doc.currentDraw || {}).lifecycleState === "SETTLED";
    var itens = [[esc(lotDinheiro(f.lastDrawWinningsCents)), "Ganhos do último sorteio", false]];

    // O SALDO CORRENTE SÓ APARECE AQUI DEPOIS DA LIQUIDAÇÃO.
    //
    // Antes dela, quem responde "quanto temos" é o Resumo financeiro ("Disponível para
    // tickets"): o dinheiro está comprometido com o sorteio em andamento e o livro-razão ainda
    // não sabe dos prêmios. Mostrar os dois ao mesmo tempo devolveria exatamente a ambiguidade
    // que este bloco existe para remover — dois números, mesmos dizeres, valores diferentes.
    //
    // A elegibilidade do próximo bolão consome o saldo do livro-razão em qualquer estado (ele
    // está no JSON); o que depende do estado é apenas QUEM exibe o saldo corrente na tela.
    if (liquidado) {
      itens.push([esc(lotDinheiro(f.carryoverAvailableCents)),
                  "Saldo disponível para o próximo bolão", true]);
    }
    // Reserva de ganhadores: dinheiro com dono (decisão do organizador em 2026-11-03 — o prêmio
    // de 02/11 é só dos 14 daquele sorteio). Sai do saldo do bolão e aparece em linha própria,
    // sem a marca de saldo corrente: não é o que paga a cota de quem entra.
    (f.reserves || []).forEach(function (r) {
      if (!r.cents) return;
      itens.push([esc(lotDinheiro(r.cents)),
                  esc(r.label) + " (" + r.beneficiaryCount + " participantes)", false]);
    });
    document.getElementById("lotFunds").innerHTML = itens.map(function (row) {
      var marca = row[2] ? ' data-current-balance="ledger"' : "";
      return '<div class="pb-summary-item"' + marca + '><div class="v">' + row[0]
        + '</div><div class="l">' + row[1] + "</div></div>";
    }).join("");

    document.getElementById("lotFoot").textContent =
      "Jackpots lidos das fontes oficiais " + (doc.generatedAt ? lotQuandoEt(doc.generatedAt) : "—")
      + ". A compra de bilhete continua sendo decisão do organizador — nada é comprado "
      + "automaticamente.";
    sec.hidden = false;
  }

  function carregaLotteryStatus() {
    // Falha de rede deixa a seção OCULTA em vez de mostrar zeros. Um painel de dinheiro exibindo
    // US$ 0,00 porque o fetch caiu é pior que painel nenhum: afirma um saldo.
    fetch(LOT_STATUS_URL, {cache: "no-store"})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (doc) { if (doc) renderLotteryStatus(doc); })
      .catch(function () { /* seção permanece oculta; nada a afirmar sem o documento */ });
  }

  // Participantes do sorteio aberto direto do banco (js/live_participants.js). A pagina ja foi
  // desenhada com o data.js; se o banco responder, so o sorteio que mudou e redesenhado. Qualquer
  // falha (rede, CSP, timeout, forma inesperada) deixa a pagina exatamente como o data.js a fez.
  function carregaParticipantesAoVivo() {
    var live = window.POWERBALL_LIVE;
    var cfg = window.POWERBALL_CONFIG && window.POWERBALL_CONFIG.liveDb;
    if (!live || !cfg || !cfg.enabled) return;
    live.buscar(cfg).then(function (linhas) {
      if (!linhas) return;
      var r = live.mesclar(DRAWS, linhas);
      if (r.ok && r.alterados.indexOf(DRAWS[currentIdx].id) !== -1) renderDraw(currentIdx);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    var deepLinked = deepLinkedIndex();
    if (deepLinked !== -1) currentIdx = deepLinked;
    renderDrawSelector();
    wireHistory();
    renderDraw(currentIdx);
    carregaLotteryStatus();
    carregaParticipantesAoVivo();

    // O <select> nativo não existe mais (Batch 6). O combo customizado registra os próprios
    // handlers em wireDrawCombo(), chamado uma única vez por buildDrawCombo().
  });
})();
