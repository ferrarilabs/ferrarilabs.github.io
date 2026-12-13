// payload.mjs — pure functions: snapshot + estimates in, payload object out.
// No I/O, no sending, no recipient decisions beyond what's passed in.
//
// Round-2 fix: every payload now carries totalShares/drawDateLabel/jackpot in
// the SAME field names so validate.mjs::validateCrossTemplateConsistency can
// compare confirmation/publication/correction payloads for the same draw and
// catch the exact "7.14% vs 100%" class of bug found in round 1.

import crypto from "node:crypto";
import { computeTicketDiff } from "./diff.mjs";

export function sha256Hex(str) {
  return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

/** Deterministic JSON stringify (sorted keys) so the hash is stable. */
export function stableStringify(obj) {
  return JSON.stringify(sortKeys(obj));
}
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.keys(v).sort().reduce((acc, k) => { acc[k] = sortKeys(v[k]); return acc; }, {});
  }
  return v;
}
function shortHash(h) {
  return h ? h.slice(0, 12) + "…" + h.slice(-8) : null;
}

export function buildParticipantConfirmationPayload({ participant, draw, estimates, siteUrl }) {
  const totalShares = draw.participants.reduce((s, p) => s + (p.cotas || 0), 0);
  const participantShares = participant.cotas || 0;
  const participantPercentage = totalShares > 0 ? (participantShares / totalShares) * 100 : 0;
  return {
    templateId: "participant-added",
    templateVersion: 2,
    poolId: draw.gameType,
    drawId: draw.id,
    participantId: participant.name,
    recipient: participant.email,
    participantName: participant.name,
    entryDate: participant.data,
    entryTime: participant.hora,
    drawDateLabel: draw.drawing.drawDateLabel,
    drawDateIso: draw.drawing.drawDateIso,
    participantShares,
    totalShares,
    valor: participant.valor,
    paymentMethod: participant.metodo,
    paymentStatus: participant.status,
    participantPercentage: Number(participantPercentage.toFixed(4)),
    state: participant.state,
    jackpot: draw.drawing.jackpot,
    cashValue: draw.drawing.cashValue != null ? draw.drawing.cashValue : Math.round(draw.drawing.jackpot * 0.505),
    estimates,
    // Origem CANÔNICA de produção (CNAME). `ferrarilabs.github.io` responde 301 para cá, então o
    // link antigo funcionava — mas era o domínio errado num email que vai para participante, e
    // comparar/usar `github.io` como se fosse produção já causou incidente neste repositório.
    // (Os headers Origin/Referer do send.mjs seguem em github.io de propósito: são a allowlist do
    // EmailJS, não link visível.)
    siteUrl: siteUrl || "https://www.ferrarilabs.com/bolao/loterias/",
    generatedAtUtc: new Date().toISOString(),
  };
}

/**
 * Builds the shared publication payload (financial summary + full ticket list +
 * manifest + reconciliation block) and one per-recipient payload sharing that
 * same frozen data, so a multi-cota participant still gets exactly one job.
 *
 * `previousTickets` (when given) drives a REAL diff via computeTicketDiff —
 * correctionReason is only ever shown alongside that computed diff, never as
 * a standalone typed description (round-1 bug 3).
 */
/** Texto de `sharedTickets.observacao`, aparado; null quando ausente, vazio ou nao-string. */
export function observacaoDoSorteio(draw) {
  const o = draw && draw.sharedTickets ? draw.sharedTickets.observacao : null;
  return typeof o === "string" && o.trim() ? o.trim() : null;
}

// ── MEGA DA VIRADA (Mega-Sena) ─────────────────────────────────────────────────────────────────
// Aposta de 6 a 20 números de 1 a 60, SEM bola especial; custa C(n,6) × o preço da aposta simples
// (R$ 6,00, lottery_policy.json -> specialGames.megasena). Os bilhetes e a compra são em REAIS; as
// cotas continuam em dólar. As duas moedas nunca se somam: o resumo em reais vem de `financeBRL`,
// gravado pelo organizador com a compra (reais disponíveis, valor das apostas, sobra, cotação).
export function isMegaSena(draw) {
  return !!draw && draw.gameType === "megasena";
}
export function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}
/** Custo em CENTAVOS de reais de uma aposta de n números (C(n,6) × preço da simples). */
export function custoApostaMegaSenaCents(n, precoSimplesReais) {
  return comb(n, 6) * Math.round(Number(precoSimplesReais) * 100);
}
export function resumoReais(draw, tickets) {
  const preco = draw.sharedTickets ? (draw.sharedTickets.valorPorTicket ?? null) : null;
  const custoCents = preco == null ? null : tickets.reduce((s, t) => s + custoApostaMegaSenaCents(t.numbers.length, preco), 0);
  const fb = draw.financeBRL || null;
  return {
    precoApostaSimples: preco,
    custoApostas: custoCents == null ? null : custoCents / 100,
    reaisDisponiveis: fb ? fb.reaisDisponiveis : null,
    valorApostas: fb ? fb.valorApostas : null,
    sobra: fb ? fb.sobra : null,
    cotacaoUsada: fb ? (fb.cotacaoUsada ?? null) : null,
    apostasPorTamanho: tickets.reduce((acc, t) => { acc[t.numbers.length] = (acc[t.numbers.length] || 0) + 1; return acc; }, {}),
  };
}

export function buildTicketPublicationPayload({ draw, participants, tickets, publicationVersion, proofUrl, operatorAttestation, correctionReason, previousHash, previousTickets, ticketsPdfUrl, ticketsCsvUrl, ticketsManifestUrl, publishedAtUtc, siteUrl }) {
  const totalShares = participants.reduce((s, p) => s + (p.cotas || 0), 0);
  const sena = isMegaSena(draw);
  const f = draw.finance;
  const totalArrecadado = f.totalArrecadado;
  const creditoSorteioAnterior = f.creditoSorteioAnterior || 0;
  const valorUsado = f.valorUtilizado;
  const saldoReservado = f.valorGuardadoProximoSorteio;
  const reembolso = f.reembolso || 0;
  const outrasDestinacoes = f.outrasDestinacoes || 0;
  // Same fix as validateFinancialReconciliation() in validate.mjs (Eduardo, 2026-08-08):
  // this display computation had the identical bug — didn't add creditoSorteioAnterior
  // (funds carried forward from a prior draw) into the "available" side, so a fully
  // reconciled draw (150 + 18 = 168 = 168 + 0) showed a fabricated "-$18 não conciliado"
  // in the sent email. Eduardo caught this by reading the actual delivered email.
  const diferencaNaoConciliada = Number(((totalArrecadado + creditoSorteioAnterior) - (valorUsado + saldoReservado + reembolso + outrasDestinacoes)).toFixed(2));
  const valorPorCota = totalShares > 0 ? Number((totalArrecadado / totalShares).toFixed(2)) : 0;
  // js/data.js has always named this field valorPorTicket (never costPerTicket) —
  // confirmed found this the hard way: reading the wrong name here made
  // powerPlay (derived from this being truthy, see render.mjs) silently render
  // as "Não" for every real ticket, when every one of this bolão's tickets is
  // actually always bought WITH Power Play. costPerTicket kept as a fallback
  // in case some future draw source ever does use that name.
  const costPerTicket = draw.sharedTickets ? (draw.sharedTickets.valorPorTicket ?? draw.sharedTickets.costPerTicket ?? null) : null;
  const reais = sena ? resumoReais(draw, tickets) : null;
  const ticketCostTotal = sena ? reais.custoApostas : (costPerTicket != null ? costPerTicket * tickets.length : valorUsado);

  const manifest = {
    poolId: draw.gameType,
    drawId: draw.id,
    publicationVersion,
    // Callers that need the SAME manifest (and therefore the same hash) written to disk
    // BEFORE the email is built — e.g. to host the files this send links to — must pass
    // the same publishedAtUtc into both calls. Otherwise two calls a few ms apart each get
    // their own `new Date().toISOString()`, producing two different hashes for identical
    // ticket data — the exact bug found 2026-08-10 (public file hash didn't match the hash
    // quoted in the sent email).
    publishedAtUtc: publishedAtUtc || new Date().toISOString(),
    // Mega-Sena: sem `special` (não existe bola especial) e com a moeda da aposta. Os jogos
    // americanos continuam com exatamente o mesmo formato (e o mesmo hash) de antes.
    ...(sena ? { currency: "BRL" } : {}),
    tickets: tickets.map((t) => sena
      ? { numbers: t.numbers.slice().sort((a, b) => a - b), serial: t.serial || null }
      : { numbers: t.numbers.slice().sort((a, b) => a - b), special: t.special, ...(t.multiplier ? { multiplier: t.multiplier } : {}), serial: t.serial || null }),
  };
  const manifestHash = sha256Hex(stableStringify(manifest));
  manifest.sha256 = manifestHash;

  let diff = null;
  if (previousTickets) {
    diff = computeTicketDiff(previousTickets, tickets);
  }

  const isCorrection = !!correctionReason;

  const financialSummary = {
    participantCount: participants.length,
    totalShares,
    valorPorCota,
    totalArrecadado,
    creditoSorteioAnterior,
    valorUsado,
    saldoReservado,
    reembolso,
    outrasDestinacoes,
    diferencaNaoConciliada,
    ticketCount: tickets.length,
    costPerTicket,
    ticketCostTotal,
    // Só na Mega-Sena: o lado em reais (bilhetes, compra e sobra). Os campos acima continuam em dólar.
    ...(sena ? { reais } : {}),
  };

  const base = {
    templateId: isCorrection ? "tickets-corrected" : "tickets-published",
    templateVersion: 2,
    poolId: draw.gameType,
    drawId: draw.id,
    drawDateLabel: draw.drawing.drawDateLabel,
    drawDateIso: draw.drawing.drawDateIso,
    jackpot: draw.drawing.jackpot,
    ...(sena ? { jackpotMinimo: !!draw.drawing.jackpotMinimo, currency: "BRL" } : {}),
    // Missing from this template until 2026-08-10 (Eduardo, reviewing the actual email as a
    // participant: "não mostra o jackpot... não tem link pro site") — both fields already
    // existed on the OTHER two templates (confirmation, draw-result), just never threaded
    // through this one.
    siteUrl: siteUrl || "https://www.ferrarilabs.com/bolao/loterias/",
    totalShares,
    publicationVersion,
    manifest,
    manifestHash,
    manifestHashShort: shortHash(manifestHash),
    financialSummary,
    tickets: manifest.tickets,
    proofUrl: proofUrl || (draw.sharedTickets ? draw.sharedTickets.proofUrl : null),
    // Real download links for the full ticket list. EmailJS's REST API has no attachment
    // mechanism (confirmed: send.mjs's request body has no `attachments` field, only
    // template_params) — a 2026-08-10 real send went out claiming the PDF/CSV were
    // "anexados" when nothing was actually attached, caught by Eduardo reading the
    // delivered email. Fixed by hosting the files as static assets under this app's own
    // GitHub Pages path (see send_ticket_publication_real.mjs) and linking to them here
    // instead of claiming an attachment that can't exist over this transport.
    ticketsPdfUrl: ticketsPdfUrl || null,
    ticketsCsvUrl: ticketsCsvUrl || null,
    ticketsManifestUrl: ticketsManifestUrl || null,
    // Reaches the actual email content (render.mjs) — previously this only reached
    // the send-time validation gate (validateAttachmentsAndLinks in publish_tickets.mjs)
    // and never the payload, so the delivered email always said "comprovante não
    // informado" even when a real attestation + real receipt backed the send.
    operatorAttestation: operatorAttestation || null,
    // Observacao opcional do sorteio (`sharedTickets.observacao` no data.js), aprovada pelo
    // organizador, exibida no topo do e-mail (ex.: sorteio de 2026-12-05, pago por ele). So entra
    // no payload quando existe: sem ela o payload e o e-mail ficam identicos aos de antes.
    ...(observacaoDoSorteio(draw) ? { observacao: observacaoDoSorteio(draw) } : {}),
    correctionReason: correctionReason || null,
    previousHash: previousHash || null,
    previousHashShort: shortHash(previousHash),
    diff,
    generatedAtUtc: manifest.publishedAtUtc,
  };

  return {
    shared: base,
    perRecipient: participants.map((p) => {
      const shares = p.cotas || 0;
      return {
        ...base,
        recipient: p.email,
        participantId: p.name,
        participantName: p.name,
        individualParticipation: {
          shares,
          valor: p.valor,
          status: p.status,
          percentage: Number(((totalShares > 0 ? shares / totalShares : 0) * 100).toFixed(4)),
        },
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Draw-result email (2026-08-06, real-send). Reuses the REAL prize table
// (gt.prizeTable from js/data.js, passed in — never reimplemented here) to
// compute hits/prizes per ticket, exactly the same logic js/app.js's own
// computePrize() uses for the public page. Financial figures are read
// directly from draw.finance/draw.result/draw.profit — never invented.
// ---------------------------------------------------------------------------

export function parseTicketNumeros(str) {
  // Mesmo formato de LOTTERY_TICKETS.parse (js/data.js). Mega Millions traz o multiplicador da aposta.
  // Mega-Sena: só os números, de 6 a 20, sem bola especial ("04-15-23-38-41-59").
  const plain = String(str).match(/^\s*(\d{1,2}(?:[\s-]+\d{1,2}){5,19})\s*$/);
  if (plain) return { numbers: plain[1].trim().split(/[\s-]+/).map(Number), special: null };
  const m = str.match(/^([\d\s-]+?)\s*—\s*(?:PB|MB)\s*(\d+)(?:\s*—\s*(\d+)X)?$/);
  if (!m) return null;
  const t = { numbers: m[1].split("-").map(Number), special: Number(m[2]) };
  if (m[3]) t.multiplier = Number(m[3]);
  return t;
}

/** All shared tickets for a draw, flattened, with serial retained. */
export function allTicketsForDraw(draw) {
  const out = [];
  (draw.sharedTickets ? draw.sharedTickets.series : []).forEach((s) => {
    (s.numeros || []).forEach((str) => {
      const parsed = parseTicketNumeros(str);
      if (parsed) out.push({ ...parsed, serial: s.serial });
    });
  });
  return out;
}

/**
 * Computes hits/prize per ticket using the REAL prizeTable function (from
 * js/data.js's LOTTERY_GAME_TYPES.powerball.prizeTable, loaded via
 * prize-calc-bridge.mjs) — identical logic to js/app.js's own computePrize().
 */
export function computeTicketResults(tickets, official, prizeTableFn) {
  return tickets.map((t) => {
    const mainMatches = t.numbers.filter((n) => official.numbers.includes(n)).length;
    const specialMatch = t.special === official.special;
    const prize = prizeTableFn(mainMatches, specialMatch, t.multiplier ?? official.multiplier);
    return {
      ...t,
      mainMatches,
      specialMatch,
      prizeLabel: prize ? prize.label : null,
      prizeAmount: prize ? prize.amount : 0,
      jackpotHit: !!(prize && prize.amount === null),
    };
  });
}

export function buildDrawResultPayload({ draw, participants, official, prizeTableFn, siteUrl }) {
  const totalShares = participants.reduce((s, p) => s + (p.cotas || 0), 0);
  const tickets = allTicketsForDraw(draw);
  const ticketResults = computeTicketResults(tickets, official, prizeTableFn);
  const winningTickets = ticketResults.filter((t) => t.prizeAmount);

  const f = draw.finance;
  const totalWon = draw.result ? draw.result.premiosGanhos : null;
  const totalSpent = f.valorUtilizado;
  const remainingBalance = f.valorGuardadoProximoSorteio;
  // Estimated funds carried into the next draw = balance already reserved +
  // whatever was won this draw (losses are historically covered by the
  // organizer separately, per PARTICIPANT_FRAMEWORK.md convention already
  // visible in this draw's own "Saldo anterior (cobriu -$2...)" entries) —
  // explicitly labeled as an estimate, not asserted as an official carried
  // balance until the next draw entry actually exists in js/data.js.
  const estimatedNextDrawCredit = totalWon != null ? Number((remainingBalance + totalWon).toFixed(2)) : null;

  const base = {
    templateId: "draw-result",
    templateVersion: 1,
    poolId: draw.gameType,
    drawId: draw.id,
    drawDateLabel: draw.drawing.drawDateLabel,
    drawDateIso: draw.drawing.drawDateIso,
    jackpot: draw.drawing.jackpot,
    totalShares,
    official,
    checkedAt: draw.result ? draw.result.checkedAt : null,
    jackpotHit: draw.result ? draw.result.jackpotHit : null,
    tickets: ticketResults,
    winningTickets,
    ticketCount: ticketResults.length,
    financialSummary: {
      participantCount: participants.length,
      totalShares,
      totalArrecadado: f.totalArrecadado,
      totalSpent,
      remainingBalance,
      totalWon,
      lucro: draw.profit ? draw.profit.lucro : (totalWon != null ? Number((totalWon - totalSpent).toFixed(2)) : null),
      estimatedNextDrawCredit,
    },
    proofUrl: draw.sharedTickets ? draw.sharedTickets.proofUrl : null,
    siteUrl: siteUrl || "https://www.ferrarilabs.com/bolao/loterias/",
    generatedAtUtc: new Date().toISOString(),
  };

  return {
    shared: base,
    perRecipient: participants.map((p) => {
      const shares = p.cotas || 0;
      return {
        ...base,
        recipient: p.email,
        participantId: p.name,
        participantName: p.name,
        individualParticipation: {
          shares,
          valor: p.valor,
          status: p.status,
          percentage: Number(((totalShares > 0 ? shares / totalShares : 0) * 100).toFixed(4)),
        },
      };
    }),
  };
}

export function manifestToCsv(manifest, precoSimplesReais = 6) {
  if (manifest.poolId === "megasena") {
    // Sem bola especial; cada aposta com o tamanho e o custo em reais (C(n,6) × aposta simples).
    const rows = [["poolId", "drawId", "publicationVersion", "ticketIndex", "numbers", "betSize", "costBRL", "serial"]];
    manifest.tickets.forEach((t, i) => {
      rows.push([manifest.poolId, manifest.drawId, manifest.publicationVersion, i + 1,
        t.numbers.map((n) => String(n).padStart(2, "0")).join("-"), t.numbers.length,
        (custoApostaMegaSenaCents(t.numbers.length, precoSimplesReais) / 100).toFixed(2), t.serial || ""]);
    });
    rows.push(["sha256", manifest.sha256, "", "", "", "", "", ""]);
    return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
  }
  const comMult = manifest.tickets.some((t) => t.multiplier);
  const rows = [["poolId", "drawId", "publicationVersion", "ticketIndex", "numbers", "special", ...(comMult ? ["multiplier"] : []), "serial"]];
  manifest.tickets.forEach((t, i) => {
    rows.push([manifest.poolId, manifest.drawId, manifest.publicationVersion, i + 1, t.numbers.join("-"), t.special, ...(comMult ? [t.multiplier ? `${t.multiplier}X` : ""] : []), t.serial || ""]);
  });
  rows.push(["sha256", manifest.sha256, "", "", "", "", ...(comMult ? [""] : []), ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
function csvCell(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
