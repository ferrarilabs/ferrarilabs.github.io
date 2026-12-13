// render.mjs — subject/HTML/text renderers. Powerball visual identity preserved
// exactly: red #CE1141 / blue #003DA5 (from js/data.js LOTTERY_GAME_TYPES.powerball),
// inline CSS only, no JS in emails.
//
// Round-3 fixes (found via real Gmail cross-check of delivered test emails,
// not just providerStatus:200 — see docs/bolao/loterias/POWERBALL_EMAIL_ARCHITECTURE.md):
//   - Ticket numbers rendered as separate <span>s with only CSS margin for
//     spacing collapsed into "243147526317" wherever a client stripped inline
//     styles. Fixed: every number is now its own <td> in a real table row,
//     AND a literal " - " text separator sits between cells, so the numbers
//     stay legible even with zero CSS applied.
//   - Annuity section previously offered a "média mensal estimada" framed as
//     didactic — reworded per Eduardo's request to an annual illustrative
//     average with an explicit "payments are not necessarily equal" caveat,
//     no invented monthly installment.
//   - State codes now expand to full PT-BR names, payment status to friendly
//     text, currency canônica "US$ X.XX" (ver shared/scripts/money.mjs), dates friendly-first with the
//     compact/technical form secondary.

const RED = "#CE1141";
const BLUE = "#003DA5";

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
// BATCH 5 (2026-08-07): passa a usar o formatador USD canônico (`US$ X.XX`). Este arquivo dizia no
// cabeçalho "currency unified to $X.XX" — era uma unificação SÓ do email, e deixava o participante
// vendo `$5.00` aqui e `US$5` na interface. O Eduardo decidiu o padrão único: `US$ X.XX`.
import { usd as canonicalUsd } from "../../../shared/scripts/money.mjs";
// Política ÚNICA de ícone/identidade de jogo no assunto — espelho de subject_policy.py,
// mantidos em sincronia por test_subject_policy_interop.mjs (mesmo padrão do money.py/.mjs).
import * as policy from "../../../shared/scripts/subject_policy.mjs";

function usd(n) {
  return canonicalUsd(n);
}
// Reais (Mega da Virada): "R$ 1.234,56", sempre com centavos — bilhete e compra em reais nunca
// passam pelo formatador de dólar.
function brl(n) {
  if (n === null || n === undefined || n === "" || !isFinite(Number(n))) return "—";
  return "R$ " + Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function brlJackpot(n, minimo) {
  if (n === null || n === undefined) return "—";
  const v = Number(n);
  const txt = v >= 1e9 ? `${(Math.round(v / 1e8) / 10).toLocaleString("pt-BR")} ${v >= 2e9 ? "bilhões" : "bilhão"}`
    : v >= 1e6 ? `${(Math.round(v / 1e5) / 10).toLocaleString("pt-BR")} milhões` : brl(v).slice(3);
  return `${minimo ? "mais de " : ""}R$ ${txt}`;
}
function jackpotTexto(payload) {
  return payload.currency === "BRL" ? brlJackpot(payload.jackpot, payload.jackpotMinimo) : usd(payload.jackpot);
}
function pct(n) {
  if (n === null || n === undefined) return "—";
  return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + "%";
}

// EmailJS HTML-escapes subject template variables server-side (confirmed by
// cross-checking an actual delivered test email: "05/08/2026" arrived as the
// literal text "05&#x2F;08&#x2F;2026" in the inbox). send_result_email.py's
// working precedent avoids this by using "." instead of "/" in subject dates
// ("Subject uses '.' instead of '/' to avoid HTML escaping in EmailJS
// template" — see its own comment). Subject lines must use this helper for
// any date; body HTML is unaffected (it goes through {{{html_message}}},
// triple-brace/unescaped, per CLAUDE.md's documented template convention).
function subjectSafeDate(label) {
  return String(label || "").replace(/\//g, ".");
}

const STATE_NAMES = { NC: "Carolina do Norte", FL: "Flórida" };
function stateName(code) {
  return STATE_NAMES[code] || code || "—";
}

const PAYMENT_STATUS_LABELS = {
  verificado: "Pagamento confirmado",
  organizador: "Organizador (fundo próprio)",
  recorrente: "Recorrente (aguardando confirmação)",
  cancelado: "Cancelado",
};
function paymentStatusLabel(status) {
  return PAYMENT_STATUS_LABELS[status] || status || "—";
}

// Never render a localhost/dev/placeholder URL as if it were a live,
// clickable link (found: a dev preview session used
// http://localhost:8099/... while iterating on these templates — must never
// leak into an actually-sent email). RFC 2606 reserved TLDs (.invalid,
// .example, .test) and .local are also treated as non-functional, since
// they are guaranteed-unreachable by design, same as this fixture's own
// proofUrl.
function isRealUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") return false;
    if (/\.(invalid|example|test|local)$/.test(host)) return false;
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    return true;
  } catch {
    return false;
  }
}

function friendlyDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  const datePart = d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/New_York" });
  const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
  return `${datePart} às ${timePart} ET`;
}

// participant.data is "DD/MM/YYYY" (pt-BR, no timezone) + a separate free-text
// hora string like "9:00 AM" — friendly-first display, compact form secondary.
const PT_MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
function friendlyEntryDate(dataStr, horaStr) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dataStr || "");
  if (!m) return { friendly: dataStr || "—", compact: `${dataStr || "—"} ${horaStr || ""}`.trim() };
  const day = Number(m[1]);
  const month = PT_MONTHS[Number(m[2]) - 1] || m[2];
  const year = m[3];
  const friendly = `${day} de ${month} de ${year}${horaStr && horaStr !== "—" ? " às " + horaStr : ""}`;
  return { friendly, compact: `${dataStr} ${horaStr || ""}`.trim() };
}

// Nome e bola do jogo do payload. Sem `poolId` (fixtures antigas) e Powerball, o unico jogo de entao.
// Mega da Virada (megasena): sem bola especial, cores do jogo (verde), bilhetes em reais.
function gameOf(payload) {
  if (payload && payload.poolId === "megasena") {
    return { mega: false, sena: true, label: "Mega da Virada", icon: "🍀", bola: null, c1: "#209869", c2: "#0b5d3b" };
  }
  return payload && payload.poolId === "megamillions"
    ? { mega: true, label: "Mega Millions", icon: "🟡", bola: "Mega Ball", ballBg: "#FFC72C", ballColor: "#1a1a1a", c1: RED, c2: BLUE }
    : { mega: false, label: "Powerball", icon: "🔴", bola: "Powerball", ballBg: RED, ballColor: "#ffffff", c1: RED, c2: BLUE };
}

function shell({ title, bodyHtml, testMode, game = gameOf() }) {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">
${testMode ? `<div style="background:#fff3cd;color:#7a5b00;text-align:center;padding:8px;font-size:13px;font-weight:bold;">TESTE ADMINISTRATIVO — Esta mensagem não representa uma publicação ou envio de produção.</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 0;">
<tr><td align="center">
<table role="presentation" width="100%" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e5ea;" cellpadding="0" cellspacing="0">
<tr><td style="background:linear-gradient(135deg, ${game.c1 || RED}, ${game.c2 || BLUE});padding:20px 24px;">
  <span style="color:#fff;font-size:20px;font-weight:bold;">${game.icon} Bolão ${game.label}</span>
</td></tr>
<tr><td style="padding:24px;">
${bodyHtml}
</td></tr>
<tr><td style="background:#fafafa;padding:16px 24px;font-size:12px;color:#777;border-top:1px solid #eee;">
  Ferrari Labs — Bolão ${game.label} · Este e-mail é informativo, não constitui aconselhamento fiscal ou financeiro.
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

// Canonical plain-text ticket line — the exact format Eduardo specified,
// survives any client/font/stripped styling because it is 100% literal text,
// no reliance on color or position to convey which number is the Powerball:
//   "24 · 31 · 47 · 52 · 64 | Powerball: 17 | Power Play: Sim"
function ticketPlainLine(ticket, powerPlay, game = gameOf()) {
  const nums = ticket.numbers.slice().sort((a, b) => a - b).join(" · ");
  if (game.sena) return ticket.numbers.length > 6 ? `${nums} | ${ticket.numbers.length} números` : nums;
  if (game.mega) {
    return `${nums} | Mega Ball: ${ticket.special}${ticket.multiplier ? ` | Multiplicador: ${ticket.multiplier}X` : ""}`;
  }
  return `${nums} | Powerball: ${ticket.special} | Power Play: ${powerPlay ? "Sim" : "Não"}`;
}

// HTML ball row — Powerball-style circles, restored per Eduardo's request.
// Searched git history (this branch's earlier commits, and the separate
// powerball-professionalization-audit branch's "email outbox/pipeline/
// worker" reference implementation and its docs/bolao/loterias/evidence/
// email-previews/*.html) for a prior, richer ball-circle implementation to
// reuse — none was found (that branch's preview HTML has no ball rendering
// at all, just a plain-text summary). This is a fresh implementation, not a
// restore of literal prior code, built to the exact spec given this round.
//
// Design:
//  - Every ball is a FIXED width==height table cell (not padding-driven, so
//    circles stay circular regardless of digit count) with border-radius:50%
//    on both the <td> and an inner <div>, for maximum client compatibility
//    (some clients honor border-radius on td, others only on a nested div —
//    setting it on both costs nothing and covers either case).
//  - Five white balls: light gray fill, subtle border, dark bold text.
//  - Powerball: larger cell, solid red fill, white bold text — visually the
//    most prominent circle in the row, always in the same row as the five
//    white balls, never trailing loose text.
//  - No text label is layered on the numbers themselves (the spec asked for
//    the visual design to be primary, not accompanied by a redundant label);
//    "Power Play" gets its own small line below the circle row instead.
//  - No duplicate plain-text fallback line under the circles anymore (moved
//    to text/plain only, per this round's point 1) — the table-cell
//    structure IS the fallback: if a client strips every style (border,
//    radius, background, color), what's left is six plain table cells
//    reading left to right in order — five numbers, then the Powerball
//    number — still legible, still in the right sequence, never garbled.
const BALL_SIZE = 32;
const PB_BALL_SIZE = 36;
function ballCellHtml(value, { size, background, color, border }) {
  const radius = "50%";
  return `<td style="width:${size}px;height:${size}px;min-width:${size}px;border-radius:${radius};background:${background};text-align:center;vertical-align:middle;padding:0;">` +
    `<div style="width:${size}px;height:${size}px;line-height:${size}px;border-radius:${radius};background:${background};` +
    `${border ? `border:1px solid ${border};` : ""}color:${color};font-size:13px;font-weight:bold;text-align:center;font-family:Arial,Helvetica,sans-serif;">${value}</div>` +
    `</td>`;
}
function ballsRowHtml(ticket, powerPlay, game = gameOf()) {
  const nums = ticket.numbers.slice().sort((a, b) => a - b);
  if (game.sena) {
    // Sem bola especial. Até 20 números: linhas de no máximo 6 bolas (6 × 31px ≈ 186px), para
    // caber ao lado do rótulo "Jogo NN" num celular de 320px sem depender de CSS que o cliente de
    // e-mail possa ignorar. Uma aposta simples é exatamente uma linha.
    const linhas = [];
    for (let i = 0; i < nums.length; i += 6) linhas.push(nums.slice(i, i + 6));
    const rows = linhas.map((l) => `<tr>${l.map((n) => ballCellHtml(String(n).padStart(2, "0"), { size: 28, background: "#f2f2f2", color: "#1a1a1a", border: "#cccccc" }) + `<td style="width:3px;min-width:3px;">&nbsp;</td>`).join("")}</tr>`).join("");
    const tabela = `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">${rows}</table>`;
    return tabela + (nums.length > 6 ? `<div style="font-size:11px;color:#666;margin-top:4px;">Aposta de <strong>${nums.length} números</strong></div>` : "");
  }
  const spacerCell = `<td style="width:6px;min-width:6px;">&nbsp;</td>`;
  const numCells = nums.map((n) => ballCellHtml(n, { size: BALL_SIZE, background: "#f2f2f2", color: "#1a1a1a", border: "#cccccc" }) + spacerCell).join("");
  const pbCell = ballCellHtml(ticket.special, { size: PB_BALL_SIZE, background: game.ballBg, color: game.ballColor });
  const circleRow = `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr>${numCells}${pbCell}</tr></table>`;
  const powerPlayLine = `<div style="font-size:11px;color:#666;margin-top:4px;">Power Play: <strong>${powerPlay ? "Sim" : "Não"}</strong></div>`;
  if (game.mega) {
    return circleRow + (ticket.multiplier ? `<div style="font-size:11px;color:#666;margin-top:4px;">Multiplicador: <strong>${ticket.multiplier}X</strong></div>` : "");
  }
  return circleRow + powerPlayLine;
}

// ---------- participant-added ----------

export function renderParticipantConfirmationSubject(payload, testMode) {
  const prefix = testMode ? "[TESTE ADMIN] " : "";
  return `${prefix}✅ Participação confirmada — Bolão ${gameOf(payload).label} — Sorteio de ${subjectSafeDate(payload.drawDateLabel)}`;
}

export function renderParticipantConfirmationHtml(payload, testMode) {
  const e = payload.estimates || {};
  const entry = friendlyEntryDate(payload.entryDate, payload.entryTime);
  const body = `
<h2 style="color:${RED};margin:0 0 12px;">Olá, ${esc(payload.participantName)}!</h2>
<p style="font-size:14px;line-height:1.5;">Sua participação no Bolão ${gameOf(payload).label} foi registrada com sucesso. Confira abaixo os dados considerados para este sorteio.</p>
<h3 style="color:${BLUE};margin:20px 0 8px;">Sua participação</h3>
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;">
<tr><td style="color:#666;">Sorteio</td><td>${friendlyDate(payload.drawDateIso)}<br><span style="font-size:11px;color:#999;">${esc(payload.drawDateLabel)}</span></td></tr>
<tr><td style="color:#666;">Data/horário da entrada</td><td>${esc(entry.friendly)}<br><span style="font-size:11px;color:#999;">${esc(entry.compact)}</span></td></tr>
<tr><td style="color:#666;">Cotas</td><td>${esc(payload.participantShares)} cota${payload.participantShares === 1 ? "" : "s"} de ${esc(payload.totalShares)} cotas</td></tr>
<tr><td style="color:#666;">Valor registrado</td><td>${usd(payload.valor)}</td></tr>
<tr><td style="color:#666;">Participação no bolão</td><td><strong>${pct(payload.participantPercentage)}</strong></td></tr>
<tr><td style="color:#666;">Pagamento</td><td>${esc(paymentStatusLabel(payload.paymentStatus))}</td></tr>
<tr><td style="color:#666;">Estado considerado</td><td>${esc(stateName(payload.state))}</td></tr>
</table>
<h3 style="color:${BLUE};margin:20px 0 8px;">Estimativas do prêmio</h3>
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;background:#f8f9fc;border-radius:8px;">
<tr><td style="color:#666;">Jackpot anunciado</td><td>${usd(payload.jackpot)}</td></tr>
<tr><td style="color:#666;">Cash option (total)</td><td>${usd(payload.cashValue)}</td></tr>
</table>
<p style="font-size:13px;color:#444;margin:12px 0 4px;font-weight:bold;">Estimativa correspondente à sua participação</p>
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;background:#f8f9fc;border-radius:8px;">
${e.stateKnown === false ? `<tr><td colspan="2" style="color:#a00;">Estado não suportado pelo cálculo — estimativa indisponível.</td></tr>` : `
<tr><td style="color:#666;">Lump Sum bruto (sua participação)</td><td>${usd(e.lumpSumBruto)}</td></tr>
<tr><td style="color:#666;">Lump Sum líquido (sua participação)</td><td><strong>${usd(e.lumpSumNet)}</strong></td></tr>
<tr><td style="color:#666;">Anuidade total bruta estimada ao longo de 30 anos (sua participação)</td><td>${usd(e.annuityTotalBruto)}</td></tr>
<tr><td style="color:#666;">Anuidade total líquida estimada ao longo de 30 anos (sua participação)</td><td><strong>${usd(e.annuityTotalNet)}</strong></td></tr>
<tr><td style="color:#666;">Média anual líquida (meramente ilustrativa)</td><td>${usd(e.annuityTotalNet != null ? e.annuityTotalNet / 30 : null)}</td></tr>
`}
</table>
${e.stateKnown === false ? "" : `<p style="font-size:11px;color:#999;margin-top:4px;">Os pagamentos anuais oficiais não são necessariamente iguais entre si (a anuidade real cresce ano a ano). A média anual acima é apenas ilustrativa, não uma previsão de parcela.</p>`}
<p style="font-size:12px;color:#999;margin-top:12px;">Estimativas calculadas considerando o estado declarado: ${esc(stateName(payload.state))}. Os valores são estimativas e podem mudar. O pagamento final depende das regras oficiais, opção escolhida, residência e obrigações fiscais.</p>
<p style="font-size:14px;margin-top:16px;">${isRealUrl(payload.siteUrl) ? `<a href="${esc(payload.siteUrl)}" style="color:${BLUE};">Ver o bolão</a>` : `Site: <em>${esc(payload.siteUrl)}</em> (endereço não é um link real neste teste)`}</p>`;
  return shell({ title: `Participação confirmada — Bolão ${gameOf(payload).label}`, bodyHtml: body, testMode, game: gameOf(payload) });
}

export function renderParticipantConfirmationText(payload, testMode) {
  const e = payload.estimates || {};
  const entry = friendlyEntryDate(payload.entryDate, payload.entryTime);
  const lines = [
    testMode ? "TESTE ADMINISTRATIVO — Esta mensagem não representa uma publicação ou envio de produção." : null,
    `Olá, ${payload.participantName}!`,
    `Sua participação no Bolão ${gameOf(payload).label} foi registrada com sucesso.`,
    "",
    "Sua participação:",
    `  Sorteio: ${friendlyDate(payload.drawDateIso)} (${payload.drawDateLabel})`,
    `  Data/horário da entrada: ${entry.friendly} (${entry.compact})`,
    `  Cotas: ${payload.participantShares} cota(s) de ${payload.totalShares} cotas`,
    `  Valor registrado: ${usd(payload.valor)}`,
    `  Participação no bolão: ${pct(payload.participantPercentage)}`,
    `  Pagamento: ${paymentStatusLabel(payload.paymentStatus)}`,
    `  Estado considerado: ${stateName(payload.state)}`,
    "",
    "Estimativas do prêmio:",
    `  Jackpot anunciado: ${usd(payload.jackpot)}`,
    `  Cash option (total): ${usd(payload.cashValue)}`,
    "  Estimativa correspondente à sua participação:",
    e.stateKnown === false
      ? "    Estado não suportado pelo cálculo — estimativa indisponível."
      : [
          `    Lump Sum líquido: ${usd(e.lumpSumNet)}`,
          `    Anuidade total líquida estimada ao longo de 30 anos: ${usd(e.annuityTotalNet)}`,
          `    Média anual líquida (meramente ilustrativa): ${usd(e.annuityTotalNet != null ? e.annuityTotalNet / 30 : null)}`,
          "    (Os pagamentos anuais oficiais não são necessariamente iguais entre si; a média acima é apenas ilustrativa.)",
        ].join("\n"),
    "",
    `Site: ${payload.siteUrl}`,
  ].filter((l) => l !== null);
  return lines.join("\n");
}

// ---------- tickets-published / tickets-corrected ----------

export function renderTicketPublicationSubject(payload, testMode) {
  const prefix = testMode ? "[TESTE ADMIN] " : "";
  const dateLabel = subjectSafeDate(payload.drawDateLabel);
  if (payload.templateId === "tickets-corrected") {
    return `${prefix}⚠️ Correção dos bilhetes — ${gameOf(payload).label} de ${dateLabel} — Versão ${payload.publicationVersion}`;
  }
  return `${prefix}🎟️ Bilhetes publicados — ${gameOf(payload).label} de ${dateLabel} — ${payload.tickets.length} jogos`;
}

// Single financial table — was two ("Resumo geral do bolão" + "Reconciliação") that repeated
// the same 3 numbers (total arrecadado, valor usado/custo total, saldo reservado) under
// slightly different labels. Eduardo, reviewing as a participant: "duas tabelas de dinheiro
// dizendo a mesma coisa... dá impressão de bagunça, não de transparência." One table now.
// `diferencaNaoConciliada` only renders a row when it's actually nonzero — showing "$0" every
// time is noise; the row's ABSENCE is itself the "everything reconciles" signal.
function financialTableHtml(f, game = gameOf()) {
  if (game.sena && f.reais) {
    // Duas moedas, dois blocos, nenhuma soma entre eles: cotas em dólar, compra em reais.
    const r = f.reais;
    const tamanhos = Object.entries(r.apostasPorTamanho || {}).sort((a, b) => a[0] - b[0])
      .map(([n, q]) => `${q} de ${n} números`).join(", ");
    return `
<h3 style="color:${game.c2};margin:16px 0 8px;">Resumo financeiro</h3>
<table role="presentation" width="100%" cellpadding="5" style="font-size:13px;border-collapse:collapse;">
<tr><td style="color:#666;">Participantes ativos</td><td>${f.participantCount}</td></tr>
<tr><td style="color:#666;">Total de cotas</td><td>${f.totalShares}</td></tr>
<tr><td style="color:#666;">Valor por cota</td><td>${usd(f.valorPorCota)}</td></tr>
<tr><td style="color:#666;">Total arrecadado (em dólar)</td><td>${usd(f.totalArrecadado)}</td></tr>
<tr><td colspan="2" style="color:#666;font-size:12px;padding-top:10px;">Compra em reais${r.cotacaoUsada ? ` (cotação usada na transferência: ${esc(String(r.cotacaoUsada).replace(".", ","))})` : ""}</td></tr>
<tr><td style="color:#666;">Reais disponíveis para a compra</td><td>${brl(r.reaisDisponiveis)}</td></tr>
<tr><td style="color:#666;">Jogos</td><td>${f.ticketCount}${tamanhos ? ` (${esc(tamanhos)})` : ""}</td></tr>
<tr><td style="color:#666;">Aposta simples (6 números)</td><td>${brl(r.precoApostaSimples)}</td></tr>
<tr><td style="color:#666;">Valor das apostas</td><td>${brl(r.valorApostas)}</td></tr>
<tr><td style="color:#666;">Sobra em reais</td><td>${brl(r.sobra)}</td></tr>
</table>
<p style="font-size:11px;color:#999;margin-top:4px;">O dinheiro do bolão fica em reais. Nada é convertido para dólar sem decisão do grupo.</p>`;
  }
  return `
<h3 style="color:${BLUE};margin:16px 0 8px;">Resumo financeiro</h3>
<table role="presentation" width="100%" cellpadding="5" style="font-size:13px;border-collapse:collapse;">
<tr><td style="color:#666;">Participantes ativos</td><td>${f.participantCount}</td></tr>
<tr><td style="color:#666;">Total de cotas</td><td>${f.totalShares}</td></tr>
<tr><td style="color:#666;">Valor por cota</td><td>${usd(f.valorPorCota)}</td></tr>
<tr><td style="color:#666;">Total arrecadado</td><td>${usd(f.totalArrecadado)}</td></tr>
${f.creditoSorteioAnterior ? `<tr><td style="color:#666;">Crédito do sorteio anterior</td><td>${usd(f.creditoSorteioAnterior)}</td></tr>` : ""}
<tr><td style="color:#666;">Valor usado</td><td>${usd(f.valorUsado)}</td></tr>
<tr><td style="color:#666;">Saldo reservado</td><td>${usd(f.saldoReservado)}</td></tr>
${f.reembolso ? `<tr><td style="color:#666;">Reembolso</td><td>${usd(f.reembolso)}</td></tr>` : ""}
${f.outrasDestinacoes ? `<tr><td style="color:#666;">Outras destinações</td><td>${usd(f.outrasDestinacoes)}</td></tr>` : ""}
<tr><td style="color:#666;">Quantidade de jogos</td><td>${f.ticketCount}</td></tr>
<tr><td style="color:#666;">Custo por jogo</td><td>${usd(f.costPerTicket)}</td></tr>
${f.diferencaNaoConciliada !== 0 ? `<tr><td style="font-weight:bold;">Diferença não conciliada</td><td style="font-weight:bold;color:#a00;">${usd(f.diferencaNaoConciliada)}</td></tr>` : ""}
</table>`;
}

// EmailJS hard-rejects (HTTP 413 "Variables size limit") any template_params
// payload over 50KB. Below this count, every ticket rendered as an inline
// ball-circle row still fits comfortably; above it (this bolão bought 56 for
// 2026-08-08, pushing a full render to ~160KB) it doesn't, so the full listing
// gets replaced by a summary + pointer to the attached PDF/CSV instead —
// Eduardo's explicit call (2026-08-08), the same simplification already
// applied to the result email's full-ticket-list section. Was 25 until 2026-11-26:
// the Mega Millions draw of 2026-11-27 bought exactly 25 and every send failed
// with 413 (each Mega Millions row costs ~2.8KB: 14 -> 43.8KB, 15 -> 46.6KB,
// 16 -> 49.4KB, 25 -> 74.4KB of HTML alone). 14 leaves room for the rest of
// template_params.
const INLINE_TICKET_LIST_MAX = 14;

export function renderTicketPublicationHtml(payload, testMode) {
  const f = payload.financialSummary;
  const isCorrection = payload.templateId === "tickets-corrected";
  const powerPlay = !!f.costPerTicket;
  const game = gameOf(payload);
  const showInlineTickets = payload.tickets.length <= INLINE_TICKET_LIST_MAX;
  const ticketsHtml = showInlineTickets ? payload.tickets.map((t, i) =>
    `<tr><td style="padding:8px 8px;color:#666;font-size:12px;width:60px;vertical-align:middle;">Jogo ${String(i + 1).padStart(2, "0")}</td><td style="padding:8px 8px;">${ballsRowHtml(t, powerPlay, game)}</td></tr>`
  ).join("") : "";

  let diffHtml = "";
  if (isCorrection && payload.diff) {
    diffHtml = `
<h3 style="color:${RED};margin:16px 0 8px;">O que foi alterado</h3>
${payload.diff.changed.map((c) => {
  const powerPlayFlag = !!f.costPerTicket;
  return `
  <div style="background:#fff3cd;border-radius:8px;padding:10px 14px;margin-bottom:8px;font-size:13px;">
    <strong>Jogo ${String(c.index + 1).padStart(2, "0")}</strong>
    <div style="margin-top:6px;color:#666;font-size:11px;">Antes:</div>
    ${c.before ? ballsRowHtml(c.before, powerPlayFlag, game) : `<em>(não existia)</em>`}
    <div style="margin-top:8px;color:#666;font-size:11px;">Depois:</div>
    ${c.after ? ballsRowHtml(c.after, powerPlayFlag, game) : `<em>(removido)</em>`}
    ${payload.correctionReason ? `<div style="margin-top:8px;">Motivo: ${esc(payload.correctionReason)}</div>` : ""}
  </div>`;
}).join("")}
<p style="font-size:12px;color:#666;">Hash da versão anterior: <code>${esc(payload.previousHashShort)}</code> · Hash da nova versão: <code>${esc(payload.manifestHashShort)}</code></p>`;
  }

  const friendlyDrawDate = payload.drawDateIso ? friendlyDate(payload.drawDateIso) : payload.drawDateLabel;
  // Observacao opcional do sorteio (sharedTickets.observacao), no topo. Sem ela, nada muda.
  const observacaoHtml = payload.observacao
    ? `\n<p style="font-size:14px;background:#fff3cd;border-radius:8px;padding:10px 14px;margin:0 0 12px;">${esc(payload.observacao)}</p>`
    : "";
  const body = `
<h2 style="color:${game.c1 || RED};margin:0 0 12px;">${isCorrection ? `Correção dos bilhetes — Versão ${esc(payload.publicationVersion)}` : "Bilhetes publicados"}</h2>${observacaoHtml}
<p style="font-size:14px;">${isCorrection
    ? `Uma correção foi identificada nos bilhetes ${game.sena ? "da" : "do"} ${game.label} de ${esc(friendlyDrawDate)}.`
    : `Os bilhetes ${game.sena ? "da" : "do"} ${game.label} de ${esc(friendlyDrawDate)} foram registrados e publicados. Confira abaixo todas as informações usadas nesta publicação.`}</p>
${payload.jackpot ? `<p style="font-size:15px;margin:0 0 12px;">${game.sena ? "Prêmio estimado" : "Jackpot deste sorteio"}: <strong style="color:${game.c1 || RED};">${jackpotTexto(payload)}</strong></p>` : ""}
${diffHtml}
<h3 style="color:${game.c2 || BLUE};margin:16px 0 8px;">Sua participação</h3>
<table role="presentation" width="100%" cellpadding="5" style="font-size:13px;border-collapse:collapse;">
<tr><td style="color:#666;">Sorteio</td><td>${esc(friendlyDrawDate)}<br><span style="font-size:11px;color:#999;">${esc(payload.drawDateLabel)}</span></td></tr>
<tr><td style="color:#666;">Nome</td><td>${esc(payload.participantName)}</td></tr>
<tr><td style="color:#666;">Cotas</td><td>${esc(payload.individualParticipation.shares)} de ${esc(payload.totalShares)}</td></tr>
<tr><td style="color:#666;">Valor contribuído</td><td>${usd(payload.individualParticipation.valor)}</td></tr>
<tr><td style="color:#666;">Participação</td><td>${pct(payload.individualParticipation.percentage)}</td></tr>
<tr><td style="color:#666;">Pagamento</td><td>${esc(paymentStatusLabel(payload.individualParticipation.status))}</td></tr>
</table>
${financialTableHtml(f, game)}
${showInlineTickets
  ? `<h3 style="color:${game.c2 || BLUE};margin:16px 0 8px;">Conjunto completo ${isCorrection ? "revisado" : "de jogos"}</h3>
<table role="presentation" width="100%" cellpadding="0" style="font-size:13px;border-collapse:collapse;">${ticketsHtml}</table>`
  : `<h3 style="color:${game.c2 || BLUE};margin:16px 0 8px;">Conjunto completo ${isCorrection ? "revisado" : "de jogos"}</h3>
<p style="font-size:13px;line-height:1.6;">Este sorteio teve <strong>${payload.tickets.length} jogos</strong> — a lista completa não cabe no corpo deste e-mail (limite do provedor); confira todos os números ${
    isRealUrl(payload.ticketsPdfUrl) || isRealUrl(payload.ticketsCsvUrl)
      ? `no ${[
          isRealUrl(payload.ticketsPdfUrl) ? `<a href="${esc(payload.ticketsPdfUrl)}" style="color:${game.c2 || BLUE};">PDF</a>` : null,
          isRealUrl(payload.ticketsCsvUrl) ? `<a href="${esc(payload.ticketsCsvUrl)}" style="color:${game.c2 || BLUE};">CSV</a>` : null,
        ].filter(Boolean).join(" ou ")}`
      : "no <strong>PDF ou CSV</strong> desta publicação"
  }, ambos gerados junto com este envio e assinados pelo mesmo código de conferência abaixo.</p>`}
<h3 style="color:${game.c2 || BLUE};margin:16px 0 8px;">Comprovantes e auditoria</h3>
<p style="font-size:13px;line-height:1.8;">
${payload.proofUrl && isRealUrl(payload.proofUrl)
    ? `<a href="${esc(payload.proofUrl)}" style="color:${game.c2 || BLUE};">Ver comprovantes de compra</a><br>`
    : payload.proofUrl
    ? `Comprovante de compra: <em>${esc(payload.proofUrl)}</em> (endereço de exemplo, não é um link real neste teste)<br>`
    : payload.operatorAttestation
    ? `${esc(payload.operatorAttestation)}<br>`
    : "Comprovante de compra: não informado nesta publicação.<br>"}
${isRealUrl(payload.ticketsPdfUrl) || isRealUrl(payload.ticketsCsvUrl) || isRealUrl(payload.ticketsManifestUrl)
    ? `Arquivos desta publicação: ${[
        isRealUrl(payload.ticketsPdfUrl) ? `<a href="${esc(payload.ticketsPdfUrl)}" style="color:${game.c2 || BLUE};">PDF</a>` : null,
        isRealUrl(payload.ticketsCsvUrl) ? `<a href="${esc(payload.ticketsCsvUrl)}" style="color:${game.c2 || BLUE};">CSV</a>` : null,
        isRealUrl(payload.ticketsManifestUrl) ? `<a href="${esc(payload.ticketsManifestUrl)}" style="color:${game.c2 || BLUE};">manifesto JSON</a>` : null,
      ].filter(Boolean).join(" · ")} — cada um assinado pelo mesmo código de conferência abaixo.`
    : "PDF, CSV e manifesto JSON desta publicação foram gerados junto com este envio e conferidos antes de enviar — nenhum link de download foi gerado para esta publicação."}
</p>
${!isCorrection ? `<p style="font-size:13px;line-height:1.5;">Próximo passo: você recebe outro e-mail assim que o sorteio de ${esc(friendlyDrawDate)} sair, com o resultado oficial e o desempenho de cada bilhete.</p>` : ""}
<p style="font-size:14px;margin-top:16px;">${isRealUrl(payload.siteUrl) ? `<a href="${esc(payload.siteUrl)}" style="color:${game.c2 || BLUE};">Ver o bolão</a>` : `Site: <em>${esc(payload.siteUrl)}</em>`}</p>
<p style="font-size:11px;color:#999;margin-top:20px;">Publicado em ${friendlyDate(payload.generatedAtUtc)} · código de verificação (identifica esta versão exata dos bilhetes — muda se qualquer número mudar): <code style="background:#f5f5f5;padding:1px 3px;border-radius:3px;">${esc(payload.manifestHashShort)}</code></p>`;
  return shell({ title: `${isCorrection ? "Correção dos bilhetes" : "Bilhetes publicados"} — ${game.label}`, bodyHtml: body, testMode, game });
}

export function renderTicketPublicationText(payload, testMode) {
  const f = payload.financialSummary;
  const isCorrection = payload.templateId === "tickets-corrected";
  const powerPlay = !!f.costPerTicket;
  const game = gameOf(payload);
  const showInlineTickets = payload.tickets.length <= INLINE_TICKET_LIST_MAX;
  const lines = [
    testMode ? "TESTE ADMINISTRATIVO — Esta mensagem não representa uma publicação ou envio de produção." : null,
    isCorrection ? `Correção dos bilhetes — Versão ${payload.publicationVersion}` : `Bilhetes publicados — ${game.label} ${payload.drawDateLabel} — ${payload.tickets.length} jogos`,
    ...(payload.observacao ? ["", payload.observacao] : []),
    payload.jackpot ? `${game.sena ? "Prêmio estimado" : "Jackpot deste sorteio"}: ${jackpotTexto(payload)}` : null,
    "",
  ];
  if (isCorrection && payload.diff) {
    lines.push("O que foi alterado:");
    payload.diff.changed.forEach((c) => {
      lines.push(`  Jogo ${String(c.index + 1).padStart(2, "0")}`);
      lines.push(`    Antes: ${c.beforeText || "(não existia)"}`);
      lines.push(`    Depois: ${c.afterText || "(removido)"}`);
      if (payload.correctionReason) lines.push(`    Motivo: ${payload.correctionReason}`);
    });
    lines.push(`  Hash anterior: ${payload.previousHashShort} · Hash novo: ${payload.manifestHashShort}`);
    lines.push("");
  }
  lines.push(
    "Sua participação:",
    `  ${payload.individualParticipation.shares} de ${payload.totalShares} cotas, ${usd(payload.individualParticipation.valor)}, ${pct(payload.individualParticipation.percentage)}, ${paymentStatusLabel(payload.individualParticipation.status)}`,
    "",
    ...(game.sena && f.reais ? [
      "Resumo financeiro:",
      `  Participantes: ${f.participantCount}`,
      `  Total de cotas: ${f.totalShares}`,
      `  Valor por cota: ${usd(f.valorPorCota)}`,
      `  Total arrecadado (em dólar): ${usd(f.totalArrecadado)}`,
      `  Compra em reais${f.reais.cotacaoUsada ? ` (cotação usada: ${String(f.reais.cotacaoUsada).replace(".", ",")})` : ""}:`,
      `    Reais disponíveis: ${brl(f.reais.reaisDisponiveis)}`,
      `    Jogos: ${f.ticketCount}`,
      `    Aposta simples (6 números): ${brl(f.reais.precoApostaSimples)}`,
      `    Valor das apostas: ${brl(f.reais.valorApostas)}`,
      `    Sobra em reais: ${brl(f.reais.sobra)}`,
      "  Nada é convertido para dólar sem decisão do grupo.",
      "",
    ] : [
    "Resumo financeiro:",
    `  Participantes: ${f.participantCount}`,
    `  Total de cotas: ${f.totalShares}`,
    `  Valor por cota: ${usd(f.valorPorCota)}`,
    `  Total arrecadado: ${usd(f.totalArrecadado)}`,
    ...(f.creditoSorteioAnterior ? [`  Crédito do sorteio anterior: ${usd(f.creditoSorteioAnterior)}`] : []),
    `  Valor usado: ${usd(f.valorUsado)}`,
    `  Saldo reservado: ${usd(f.saldoReservado)}`,
    ...(f.reembolso ? [`  Reembolso: ${usd(f.reembolso)}`] : []),
    ...(f.outrasDestinacoes ? [`  Outras destinações: ${usd(f.outrasDestinacoes)}`] : []),
    `  Quantidade de jogos: ${f.ticketCount}`,
    `  Custo por jogo: ${usd(f.costPerTicket)}`,
    ...(f.diferencaNaoConciliada !== 0 ? [`  Diferença não conciliada: ${usd(f.diferencaNaoConciliada)}`] : []),
    "",
    ]),
    ...(showInlineTickets
      ? ["Jogos:", ...payload.tickets.map((t, i) => `  Jogo ${String(i + 1).padStart(2, "0")}: ${ticketPlainLine(t, powerPlay, game)}`)]
      : [`Este sorteio teve ${payload.tickets.length} jogos — a lista completa não cabe no corpo deste e-mail (limite do provedor).`,
         isRealUrl(payload.ticketsPdfUrl) || isRealUrl(payload.ticketsCsvUrl)
           ? `Confira todos os números: ${[
               isRealUrl(payload.ticketsPdfUrl) ? `PDF ${payload.ticketsPdfUrl}` : null,
               isRealUrl(payload.ticketsCsvUrl) ? `CSV ${payload.ticketsCsvUrl}` : null,
             ].filter(Boolean).join(" | ")}`
           : "Confira todos os números no PDF ou CSV desta publicação, assinados pelo mesmo código de conferência abaixo."]),
    "",
    payload.proofUrl ? `Comprovante: ${payload.proofUrl}` : payload.operatorAttestation ? `Comprovante: ${payload.operatorAttestation}` : "Comprovante de compra: não informado nesta publicação.",
    ...(isRealUrl(payload.ticketsPdfUrl) || isRealUrl(payload.ticketsCsvUrl) || isRealUrl(payload.ticketsManifestUrl)
      ? [`Arquivos: ${[
          isRealUrl(payload.ticketsPdfUrl) ? `PDF ${payload.ticketsPdfUrl}` : null,
          isRealUrl(payload.ticketsCsvUrl) ? `CSV ${payload.ticketsCsvUrl}` : null,
          isRealUrl(payload.ticketsManifestUrl) ? `Manifesto JSON ${payload.ticketsManifestUrl}` : null,
        ].filter(Boolean).join(" | ")}`]
      : []),
    "",
    ...(!isCorrection ? [`Próximo passo: você recebe outro e-mail assim que o sorteio de ${payload.drawDateLabel} sair, com o resultado oficial e o desempenho de cada bilhete.`, ""] : []),
    isRealUrl(payload.siteUrl) ? `Ver o bolão: ${payload.siteUrl}` : payload.siteUrl ? `Site: ${payload.siteUrl}` : null,
    "",
    `Publicado em ${friendlyDate(payload.generatedAtUtc)} · código de verificação (versão exata dos bilhetes): ${payload.manifestHashShort}`,
  );
  return lines.filter((l) => l !== null).join("\n");
}

// ---------- draw-result (2026-08-06 real send) ----------
// Reuses ballsRowHtml/shell/usd/friendlyDate/isRealUrl/subjectSafeDate as-is
// — the approved visual design (ball circles, colors, layout) is NOT
// modified here, only composed into a new template.

export function renderDrawResultSubject(payload, testMode) {
  // ÍCONE E JOGO VÊM DA POLÍTICA, NÃO DO TEMPLATE.
  //
  // Esta linha era `` `${prefix}🔴 Resultado Powerball — ... PB ${special}` ``: ícone, nome do
  // jogo e rótulo da bola chumbados. Dois defeitos num só lugar.
  //
  // 1. Trocar aquele 🔴 por ⚽ deixava OITO portões de e-mail verdes (medido em 2026-08-13).
  //    A política de assunto existe exatamente para impedir esse desvio, e não enxergava este
  //    arquivo — ela varria uma lista fixa de remetentes .py.
  // 2. `payload.poolId` diz o jogo, e o template ignorava. Um sorteio de Mega Millions sairia
  //    como "🔴 Resultado Powerball — ... PB 17": ícone, jogo e bola errados num e-mail sobre
  //    dinheiro real.
  const prefix = testMode ? "[TESTE ADMIN] " : "";
  const g = policy.jogo(payload.poolId);
  const nums = payload.official.numbers.slice().sort((a, b) => a - b).join("-");
  return prefix + policy.assunto(
    g.propositoResultado,
    `Resultado ${g.label} — ${subjectSafeDate(payload.drawDateLabel)} — ${nums} ${g.bola} ${payload.official.special}`);
}

// Round-2 simplification (2026-08-06, per Eduardo's feedback on the email
// that already went out): removed the full ticket-by-ticket listing (a
// "Todos os N jogos" monospace block of every non-winning ticket) — long,
// ugly in Gmail, and redundant since every ticket is on the site. FUTURE
// result emails only show: draw header, official numbers (ball circles),
// Power Play, a compact summary, winning tickets as cards (with hits/tier/
// prize), a clear zero-winners message, a button to the site, and next
// steps. No non-winning ticket appears in the email body at all.
export function renderDrawResultHtml(payload, testMode) {
  const f = payload.financialSummary;
  const officialTicket = { numbers: payload.official.numbers, special: payload.official.special };
  const powerPlay = payload.official.multiplier > 1;
  const game = gameOf(payload);
  const won = f.totalWon != null;
  const winners = payload.tickets.filter((t) => t.prizeAmount || t.jackpotHit);
  const siteLink = isRealUrl(payload.siteUrl) ? payload.siteUrl : null;

  const winnerCards = winners.map((t) => {
    const idx = payload.tickets.indexOf(t) + 1;
    return `<div style="background:#e8f9ee;border:1px solid #2a7;border-radius:10px;padding:12px 14px;margin-bottom:10px;">
      <div style="font-size:12px;color:#666;margin-bottom:6px;">Jogo ${String(idx).padStart(2, "0")}</div>
      ${ballsRowHtml(t, powerPlay, game)}
      <div style="font-size:12px;color:#444;margin-top:8px;">Acertos: ${t.mainMatches} número${t.mainMatches === 1 ? "" : "s"}${t.specialMatch ? ` + ${game.bola}` : ""}</div>
      <div style="font-size:14px;margin-top:4px;color:#1a7a3d;font-weight:bold;">
        ${t.jackpotHit ? "🎉 JACKPOT!" : `${esc(t.prizeLabel)} — ${usd(t.prizeAmount)}`}
      </div>
    </div>`;
  }).join("");

  const winnersSection = winners.length
    ? `<h3 style="color:${BLUE};margin:20px 0 8px;">Jogos premiados</h3>${winnerCards}`
    : `<div style="background:#f8f9fc;border-radius:10px;padding:14px;margin:16px 0;text-align:center;">
        <p style="font-size:14px;margin:0;color:#444;">Nenhum dos nossos ${payload.ticketCount} jogos teve prêmio nesta rodada.</p>
      </div>`;

  const ctaButton = siteLink
    ? `<a href="${esc(siteLink)}" style="display:inline-block;background:${BLUE};color:#fff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:8px;margin-top:8px;">Ver todos os jogos e detalhes no site</a>`
    : `<p style="font-size:13px;color:#999;">Site: <em>${esc(payload.siteUrl)}</em></p>`;

  const body = `
<h2 style="color:${RED};margin:0 0 12px;">Resultado do sorteio — ${esc(payload.drawDateLabel)}</h2>
<p style="font-size:14px;line-height:1.5;">O sorteio de ${esc(friendlyDate(payload.drawDateIso))} foi conferido${payload.checkedAt ? ` em ${esc(payload.checkedAt)}` : ""}.</p>
<h3 style="color:${BLUE};margin:20px 0 8px;">Números sorteados</h3>
${ballsRowHtml(officialTicket, powerPlay, game)}
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;margin-top:8px;">
<tr><td style="color:#666;">Jackpot anunciado</td><td>${usd(payload.jackpot)}</td></tr>
${game.mega ? "" : `<tr><td style="color:#666;">Power Play</td><td>${payload.official.multiplier}x</td></tr>
`}<tr><td style="color:#666;">Jackpot premiado nesta rodada?</td><td>${payload.jackpotHit ? "🎉 SIM" : "Não"}</td></tr>
</table>
<h3 style="color:${BLUE};margin:20px 0 8px;">Resumo</h3>
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;background:#f8f9fc;border-radius:8px;">
<tr><td style="color:#666;">Total de jogos</td><td>${payload.ticketCount}</td></tr>
<tr><td style="color:#666;">Jogos premiados</td><td>${winners.length}</td></tr>
<tr><td style="color:#666;">Total ganho</td><td>${won ? `<strong>${usd(f.totalWon)}</strong>` : "aguardando valor oficial"}</td></tr>
<tr><td style="color:#666;">Saldo anterior</td><td>${usd(f.remainingBalance)}</td></tr>
<tr><td style="color:#666;">Saldo após prêmios</td><td>${f.estimatedNextDrawCredit != null ? `<strong>${usd(f.estimatedNextDrawCredit)}</strong>` : "aguardando valor oficial"}</td></tr>
</table>
<h3 style="color:${BLUE};margin:20px 0 8px;">Sua participação</h3>
<table role="presentation" width="100%" cellpadding="6" style="font-size:14px;border-collapse:collapse;">
<tr><td style="color:#666;">Cotas</td><td>${esc(payload.individualParticipation.shares)} de ${esc(payload.totalShares)}</td></tr>
<tr><td style="color:#666;">Participação</td><td>${pct(payload.individualParticipation.percentage)}</td></tr>
<tr><td style="color:#666;">Pagamento</td><td>${esc(paymentStatusLabel(payload.individualParticipation.status))}</td></tr>
</table>
${winnersSection}
<div style="text-align:center;margin:20px 0;">${ctaButton}</div>
<h3 style="color:${BLUE};margin:20px 0 8px;">Próximos passos</h3>
<p style="font-size:14px;line-height:1.5;">${payload.jackpotHit
    ? "🎉 Ligue para o organizador imediatamente para os próximos passos de resgate do prêmio."
    : (won ? "Os prêmios ganhos entram no saldo do bolão para o próximo sorteio." : "Boa sorte no próximo sorteio!")}</p>`;
  return shell({ title: `Resultado ${game.label} — ${payload.drawDateLabel}`, bodyHtml: body, testMode, game });
}

export function renderDrawResultText(payload, testMode) {
  const f = payload.financialSummary;
  const game = gameOf(payload);
  const won = f.totalWon != null;
  const nums = payload.official.numbers.slice().sort((a, b) => a - b).join(" · ");
  const winners = payload.tickets.filter((t) => t.prizeAmount || t.jackpotHit);
  const lines = [
    testMode ? "TESTE ADMINISTRATIVO — Esta mensagem não representa uma publicação ou envio de produção." : null,
    `Resultado do sorteio — ${payload.drawDateLabel}`,
    `O sorteio de ${friendlyDate(payload.drawDateIso)} foi conferido${payload.checkedAt ? ` em ${payload.checkedAt}` : ""}.`,
    "",
    game.mega ? `Números sorteados: ${nums} | Mega Ball: ${payload.official.special}`
      : `Números sorteados: ${nums} | Powerball: ${payload.official.special} | Power Play: ${payload.official.multiplier}x`,
    `Jackpot anunciado: ${usd(payload.jackpot)}`,
    `Jackpot premiado nesta rodada?: ${payload.jackpotHit ? "SIM" : "Não"}`,
    "",
    "Resumo:",
    `  Total de jogos: ${payload.ticketCount}`,
    `  Jogos premiados: ${winners.length}`,
    `  Total ganho: ${won ? usd(f.totalWon) : "aguardando valor oficial"}`,
    `  Saldo anterior: ${usd(f.remainingBalance)}`,
    `  Saldo após prêmios: ${f.estimatedNextDrawCredit != null ? usd(f.estimatedNextDrawCredit) : "aguardando valor oficial"}`,
    "",
    "Sua participação:",
    `  ${payload.individualParticipation.shares} de ${payload.totalShares} cotas, ${pct(payload.individualParticipation.percentage)}, ${paymentStatusLabel(payload.individualParticipation.status)}`,
    "",
    winners.length ? "Jogos premiados:" : `Nenhum dos nossos ${payload.ticketCount} jogos teve prêmio nesta rodada.`,
    ...winners.map((t) => {
      const idx = payload.tickets.indexOf(t) + 1;
      return `  Jogo ${String(idx).padStart(2, "0")}: ${ticketPlainLine(t, payload.official.multiplier > 1, game)} -> Acertos: ${t.mainMatches}${t.specialMatch ? (game.mega ? "+MB" : "+PB") : ""} -> ${t.jackpotHit ? "JACKPOT!" : `${t.prizeLabel} (${usd(t.prizeAmount)})`}`;
    }),
    "",
    "Ver todos os jogos e detalhes no site:",
    `  ${payload.siteUrl}`,
  ];
  return lines.filter((l) => l !== null).join("\n");
}
