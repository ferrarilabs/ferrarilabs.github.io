// validate.mjs — decisions only, no I/O, no sending.

function isValidEmail(v) {
  return typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v !== "—";
}

/**
 * Flow A gate. Returns { ok: true } or { ok: false, errors: [...] }.
 * Blocks (does not guess) when the participant's state is missing/unsupported
 * by the real calculation function (stateKnown === false).
 */
export function validateParticipantConfirmation({ participant, draw, estimates }) {
  const errors = [];
  if (!participant) errors.push("PARTICIPANT_NOT_FOUND");
  if (!draw) errors.push("DRAW_NOT_FOUND");
  if (participant && !isValidEmail(participant.email)) errors.push("PARTICIPANT_EMAIL_INVALID");
  if (participant && (participant.cotas === null || participant.cotas === undefined)) errors.push("PARTICIPANT_COTAS_MISSING");
  if (!estimates) {
    errors.push("ESTIMATES_UNAVAILABLE");
  } else if (estimates.stateKnown === false) {
    errors.push("PARTICIPANT_STATE_UNSUPPORTED");
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

/**
 * Flow B gate — mirrors the "publish" button disable conditions from the spec.
 * `draw.result` presence with concluded flag is treated as "already concluded".
 */
export function validateTicketPublication({ draw, participants, tickets, nowIso }) {
  const errors = [];
  if (!draw) { errors.push("DRAW_NOT_FOUND"); return { ok: false, errors }; }
  if (!draw.drawing || !draw.drawing.drawDateIso) errors.push("MISSING_DRAW_DATE");
  if (!tickets || tickets.length === 0) errors.push("NO_TICKETS");
  const sena = draw.gameType === "megasena";
  // Mega-Sena: 6 a 20 números distintos de 1 a 60 e NENHUMA bola especial. Jogos americanos:
  // 5 números + bola especial, como sempre.
  const ticketInvalido = sena
    ? (t) => !t.numbers || t.numbers.length < 6 || t.numbers.length > 20 || t.special != null
      || new Set(t.numbers).size !== t.numbers.length || t.numbers.some((n) => !Number.isInteger(n) || n < 1 || n > 60)
    : (t) => !t.numbers || t.numbers.length !== 5 || t.special == null;
  if (tickets && tickets.some(ticketInvalido)) {
    errors.push("INVALID_TICKET");
  }
  if (!participants || participants.length === 0) errors.push("NO_PARTICIPANTS");
  const invalidRecipients = (participants || []).filter((p) => !isValidEmail(p.email));
  if (invalidRecipients.length > 0) errors.push("PARTICIPANT_EMAIL_INVALID");
  const now = nowIso ? new Date(nowIso) : new Date();
  if (draw.drawing && draw.drawing.drawDateIso && new Date(draw.drawing.drawDateIso) <= now && draw.result && draw.result.numbers) {
    errors.push("DRAW_ALREADY_CONCLUDED");
  }
  if (draw.__stale === true) errors.push("TICKET_DATA_STALE");
  if (draw.finance) {
    const recon = validateFinancialReconciliation(draw.finance);
    if (!recon.ok) errors.push(...recon.errors);
  }
  // js/data.js names this field valorPorTicket, not costPerTicket (see the matching
  // fix + comment in payload.mjs) — this check was silently never running against
  // real draws before, since the field it looked for never existed under that name.
  const sharedCostPerTicket = draw.sharedTickets ? (draw.sharedTickets.valorPorTicket ?? draw.sharedTickets.costPerTicket ?? null) : null;
  if (sena) {
    // Bilhete e compra em REAIS: o custo confere contra `financeBRL`, nunca contra o dólar.
    const brl = validateMegaSenaReais({ draw, tickets: tickets || [] });
    if (!brl.ok) errors.push(...brl.errors);
  } else if (tickets && draw.sharedTickets && sharedCostPerTicket != null && draw.finance) {
    const costCheck = validateTicketCostTotal({ ticketCount: tickets.length, costPerTicket: sharedCostPerTicket, ticketCostTotal: draw.finance.valorUtilizado });
    if (!costCheck.ok) errors.push(...costCheck.errors);
  }
  return {
    ok: errors.length === 0,
    errors,
    invalidRecipients: invalidRecipients.map((p) => p.name),
  };
}

/**
 * Mega da Virada: a compra em reais tem de fechar ao centavo.
 *   soma de C(n,6) × aposta simples  ==  financeBRL.valorApostas  (== soma de series[].valorTotal)
 *   financeBRL.reaisDisponiveis − valorApostas  ==  financeBRL.sobra
 * Sem `financeBRL` a publicação é bloqueada: o e-mail afirmaria uma compra sem o dinheiro dela.
 */
export function validateMegaSenaReais({ draw, tickets }) {
  const errors = [];
  const cents = (v) => Math.round(Number(v) * 100);
  const preco = draw.sharedTickets ? draw.sharedTickets.valorPorTicket : null;
  const fb = draw.financeBRL;
  if (preco == null) errors.push("MEGASENA_PRICE_MISSING: sharedTickets.valorPorTicket (aposta simples em reais)");
  if (!fb) errors.push("FINANCE_BRL_MISSING: financeBRL (reaisDisponiveis, valorApostas, sobra) entra com a compra");
  if (errors.length) return { ok: false, errors };
  const comb = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
  const custo = tickets.reduce((s, t) => s + comb(t.numbers.length, 6) * cents(preco), 0);
  if (custo !== cents(fb.valorApostas)) {
    errors.push(`MEGASENA_COST_MISMATCH: apostas custam R$ ${(custo / 100).toFixed(2)} (C(n,6) × R$ ${Number(preco).toFixed(2)}), financeBRL.valorApostas = R$ ${Number(fb.valorApostas).toFixed(2)}`);
  }
  const series = (draw.sharedTickets.series || []);
  if (series.length && series.every((s) => s.valorTotal != null)) {
    const soma = series.reduce((s, x) => s + cents(x.valorTotal), 0);
    if (soma !== custo) errors.push(`MEGASENA_SERIES_TOTAL_MISMATCH: soma de series[].valorTotal R$ ${(soma / 100).toFixed(2)} != R$ ${(custo / 100).toFixed(2)}`);
  }
  if (series.some((s) => Number(s.qtd) !== (s.numeros || []).length)) {
    errors.push("MEGASENA_SERIES_QTD_MISMATCH: qtd de um serial diferente das apostas cadastradas");
  }
  if (cents(fb.reaisDisponiveis) - cents(fb.valorApostas) !== cents(fb.sobra)) {
    errors.push(`FINANCE_BRL_NOT_RECONCILED: reaisDisponiveis ${fb.reaisDisponiveis} − valorApostas ${fb.valorApostas} != sobra ${fb.sobra}`);
  }
  return { ok: errors.length === 0, errors };
}

/** Eligibility filter for Flow B recipients: active, cotas>0, valid email, not cancelled. */
export function eligibleRecipients(participants) {
  return (participants || []).filter(
    (p) => isValidEmail(p.email) && Number(p.cotas) > 0 && p.status !== "cancelado"
  );
}

/**
 * Hard reconciliation gate (round-1 bug 2): publication must be BLOCKED
 * whenever totalArrecadado + creditoSorteioAnterior != valorUtilizado +
 * saldoReservado + reembolso + outrasDestinacoes. Never fabricates a
 * balancing number.
 *
 * creditoSorteioAnterior (Eduardo, 2026-08): a draw can be funded partly by
 * money carried forward from a PRIOR draw — leftover unspent balance plus
 * any CONFIRMED prize won there (never an unconfirmed one; see js/data.js's
 * own comment on that field for the audit trail). That's a second funding
 * source alongside totalArrecadado, not part of it — folding it into
 * totalArrecadado would misstate "contribution collected for this draw" on
 * the public page, which reads that field directly. Added on the "funds
 * available" side of the equation instead. Absent/0 (every draw before
 * 2026-08-08, and any future draw funded solely by its own collection)
 * behaves identically to before this field existed — the two regression
 * tests in audit_email_tests_round2.mjs (arrecadado=138/utilizado=153/
 * saldo=1, and arrecadado=100/utilizado=50/saldo=40, neither carrying this
 * field) still correctly fail.
 */
export function validateFinancialReconciliation(finance) {
  const f = finance || {};
  const available = (f.totalArrecadado || 0) + (f.creditoSorteioAnterior || 0);
  const reconciled = (f.valorUtilizado || 0) + (f.valorGuardadoProximoSorteio || 0) + (f.reembolso || 0) + (f.outrasDestinacoes || 0);
  const diff = Number((available - reconciled).toFixed(2));
  if (diff !== 0) {
    return { ok: false, errors: [`FINANCE_NOT_RECONCILED: totalArrecadado+creditoSorteioAnterior(${available}) != valorUtilizado+saldo+reembolso+outras(${reconciled}), diff=${diff}`], diff };
  }
  return { ok: true, errors: [], diff: 0 };
}

/** ticketCostTotal must equal ticketCount × costPerTicket, exactly. */
export function validateTicketCostTotal({ ticketCount, costPerTicket, ticketCostTotal }) {
  const expected = ticketCount * costPerTicket;
  if (expected !== ticketCostTotal) {
    return { ok: false, errors: [`TICKET_COST_MISMATCH: expected ${ticketCount}×${costPerTicket}=${expected}, got ${ticketCostTotal}`] };
  }
  return { ok: true, errors: [] };
}

/**
 * Cross-template consistency (round-1 bug 1): the three payloads built for
 * confirmation / publication / correction of the SAME poolId+drawId must
 * agree on totalShares, drawDateLabel, and jackpot. Called before any of the
 * three is allowed to send.
 */
export function validateCrossTemplateConsistency(payloads) {
  const errors = [];
  const present = payloads.filter(Boolean);
  if (present.length < 2) return { ok: true, errors: [] };
  const drawIds = new Set(present.map((p) => p.drawId));
  if (drawIds.size > 1) errors.push(`DRAW_ID_DIVERGES: ${[...drawIds].join(", ")}`);
  const totalShares = new Set(present.map((p) => p.totalShares).filter((v) => v !== undefined));
  if (totalShares.size > 1) errors.push(`TOTAL_SHARES_DIVERGES: ${[...totalShares].join(", ")}`);
  const dateLabels = new Set(present.map((p) => p.drawDateLabel).filter(Boolean));
  if (dateLabels.size > 1) errors.push(`DRAW_DATE_DIVERGES: ${[...dateLabels].join(", ")}`);
  const jackpots = new Set(present.map((p) => p.jackpot).filter((v) => v !== undefined));
  if (jackpots.size > 1) errors.push(`JACKPOT_DIVERGES: ${[...jackpots].join(", ")}`);
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Production attachment/link gate (Eduardo, round 4). Applies to REAL
// (non-test) publication sends only — the fixture used for admin test sends
// deliberately uses example.invalid as a documented, self-evidently-fake
// placeholder domain (see fixtures/powerball-email-test-fixture.json's
// _comment), which this gate would otherwise correctly reject. Callers must
// invoke this before a real send and treat any failure as a hard block —
// never a silent skip.
// ---------------------------------------------------------------------------
const RESERVED_HOSTS = /(localhost|127\.0\.0\.1|0\.0\.0\.0|::1)$/i;
const RESERVED_TLDS = /\.(invalid|example|test|local)$/i;

function isRealReachableUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (RESERVED_HOSTS.test(u.hostname)) return false;
    if (RESERVED_TLDS.test(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates that everything a real publication email will reference is
 * actually real: comprovante URL must be a live, non-placeholder URL; PDF/
 * CSV/JSON must either be attached (attachments array of {filename, exists})
 * or referenced by a real URL. `existsFn` defaults to Node's fs.existsSync
 * for local paths but can be overridden for testing.
 *
 * operatorAttestation (Eduardo, 2026-08-08): this bolão's actual proof never
 * takes URL form — Eduardo pastes the lottery/bank receipt directly into the
 * conversation and it's transcribed into js/data.js there, cross-checked
 * against the pasted numbers; there both is and never will be a hosted link
 * or PDF to point at unless he manually prints an email. Requiring proofUrl
 * unconditionally would permanently block every real send this app will
 * ever make. Kept the SAME two-real-outcomes shape as proofUrl (reject empty
 * or vague) instead of just accepting any truthy string: a written
 * attestation is only meaningful proof if it says what was verified.
 */
export function validateAttachmentsAndLinks({ proofUrl, operatorAttestation, attachments = [] }, existsFn) {
  const errors = [];
  if (proofUrl) {
    if (!isRealReachableUrl(proofUrl)) {
      errors.push(`PROOF_URL_NOT_REAL: ${proofUrl} (must not be empty, localhost, or a reserved/placeholder domain like .invalid/.example/.test/.local)`);
    }
  } else if (operatorAttestation) {
    if (typeof operatorAttestation !== "string" || operatorAttestation.trim().length < 20) {
      errors.push("OPERATOR_ATTESTATION_TOO_VAGUE: must be a specific, non-empty description of how the operator verified the proof (min 20 chars) — e.g. what receipt was checked, against what, by whom, when");
    }
  } else {
    errors.push("PROOF_MISSING: must provide either proofUrl (a real reachable URL) or operatorAttestation (a specific written verification note)");
  }

  const required = ["pdf", "csv", "json"];
  required.forEach((kind) => {
    const att = attachments.find((a) => a.kind === kind);
    if (!att) {
      errors.push(`ATTACHMENT_MISSING: ${kind} (must be attached directly or referenced by a real URL)`);
      return;
    }
    if (att.url) {
      if (!isRealReachableUrl(att.url)) errors.push(`ATTACHMENT_URL_NOT_REAL: ${kind} -> ${att.url}`);
    } else if (att.filePath) {
      const exists = existsFn ? existsFn(att.filePath) : false;
      if (!exists) errors.push(`ATTACHMENT_FILE_NOT_FOUND: ${kind} -> ${att.filePath}`);
    } else {
      errors.push(`ATTACHMENT_UNRESOLVABLE: ${kind} (neither a URL nor a file path was provided)`);
    }
  });

  return { ok: errors.length === 0, errors };
}

export { isValidEmail, isRealReachableUrl };
