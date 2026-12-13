#!/usr/bin/env node
// test_virada_ticket_email.mjs — publicação dos bilhetes da Mega da Virada (e-mail, PDF, CSV,
// manifesto). A Mega-Sena tem 6 a 20 números de 1 a 60 e NENHUMA bola especial, e a compra é em
// reais; os jogos americanos (5 + bola especial, em dólar) não podem mudar.
//
// Hermético: sorteio sintético, participantes sintéticos em domínio reservado (.invalid), sem
// provedor (dry-run + testMode). Uso: node bolao/loterias/scripts/test_virada_ticket_email.mjs

import { buildTicketPublicationPayload, manifestToCsv, parseTicketNumeros, custoApostaMegaSenaCents } from "./email/payload.mjs";
import { validateTicketPublication, validateMegaSenaReais } from "./email/validate.mjs";
import { renderTicketPublicationHtml, renderTicketPublicationText, renderTicketPublicationSubject } from "./email/render.mjs";
import { buildTextPdf, ticketPublicationPdfBlocks } from "./email/pdf.mjs";
import { runPublishTickets, ticketsFromDraw } from "./email/publish_tickets.mjs";

process.env.BOLAO_TEST_RUN = "1";
const falhas = [];
function checa(nome, cond, detalhe = "") {
  console.log(`  [${cond ? "PASS" : "FALHA"}] ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  if (!cond) falhas.push(nome);
}

const VINTE = Array.from({ length: 20 }, (_, i) => String(i * 3 + 1).padStart(2, "0")).join("-");
function virada() {
  return {
    id: "2027-01-01", gameType: "megasena", previousDrawId: null,
    drawing: { name: "Mega da Virada", jackpot: 1000000000, jackpotMinimo: true, cashValue: null,
      drawDateIso: "2027-01-01T11:00:00-03:00", drawDateLabel: "01/01/2027 11:00 Brasília" },
    participants: [
      { name: "Participante Sintetico A", email: "a@example.invalid", cotas: 2, valor: 20, status: "verificado" },
      { name: "Participante Sintetico B", email: "b@example.invalid", cotas: 1, valor: 10, status: "verificado" },
    ],
    sharedTickets: { compradoPor: "Organizador", dataComprovante: "30/12/2026", valorPorTicket: 6,
      series: [{ serial: "SYNTH-VIRADA-1", qtd: 3, valorTotal: 232608, numeros: ["04-15-23-38-41-59", "01-02-03-04-05-06-07", VINTE] }] },
    financeBRL: { reaisDisponiveis: 232610.5, cotacaoUsada: 5.4321, valorApostas: 232608, sobra: 2.5, irRetido: null },
    finance: { totalArrecadado: 30, creditoSorteioAnterior: 0, valorUtilizado: 30, valorGuardadoProximoSorteio: 0 },
    result: null,
  };
}

console.log("\nAPOSTAS");
const t20 = parseTicketNumeros(VINTE);
checa("aposta de 20 números é lida, sem bola especial", t20 && t20.numbers.length === 20 && t20.special === null);
checa("aposta de 6 números é lida", parseTicketNumeros("04-15-23-38-41-59").numbers.length === 6);
checa("formato americano continua igual", JSON.stringify(parseTicketNumeros("01-14-27-63-64 — MB 25 — 3X")) ===
  JSON.stringify({ numbers: [1, 14, 27, 63, 64], special: 25, multiplier: 3 }));
checa("custo: C(20,6) × R$ 6,00 = R$ 232.560,00", custoApostaMegaSenaCents(20, 6) === 23256000);

const D = virada();
const tickets = ticketsFromDraw(D);
const v = validateTicketPublication({ draw: D, participants: D.participants, tickets, nowIso: "2026-12-30T12:00:00Z" });
checa("publicação válida (6, 7 e 20 números; compra em reais fecha)", v.ok, v.errors.join("; "));
const comEspecial = tickets.map((t, i) => (i === 0 ? { ...t, special: 7 } : t));
checa("aposta com bola especial é inválida na Mega-Sena",
  validateTicketPublication({ draw: D, participants: D.participants, tickets: comEspecial }).errors.includes("INVALID_TICKET"));
checa("número repetido é inválido", validateTicketPublication({ draw: D, participants: D.participants,
  tickets: [{ numbers: [1, 1, 2, 3, 4, 5], special: null }] }).errors.includes("INVALID_TICKET"));
checa("número 61 é inválido", validateTicketPublication({ draw: D, participants: D.participants,
  tickets: [{ numbers: [1, 2, 3, 4, 5, 61], special: null }] }).errors.includes("INVALID_TICKET"));
const semBRL = virada(); delete semBRL.financeBRL;
checa("sem financeBRL a publicação é bloqueada",
  validateMegaSenaReais({ draw: semBRL, tickets }).errors.some((e) => e.startsWith("FINANCE_BRL_MISSING")));
const custoErrado = virada(); custoErrado.financeBRL.valorApostas = 232602; custoErrado.financeBRL.sobra = 8.5;
checa("valor das apostas diferente de C(n,6) × R$ 6,00 é bloqueado",
  validateMegaSenaReais({ draw: custoErrado, tickets }).errors.some((e) => e.startsWith("MEGASENA_COST_MISMATCH")));
const sobraErrada = virada(); sobraErrada.financeBRL.sobra = 2.49;
checa("sobra que não fecha ao centavo é bloqueada",
  validateMegaSenaReais({ draw: sobraErrada, tickets }).errors.some((e) => e.startsWith("FINANCE_BRL_NOT_RECONCILED")));

console.log("\nMANIFESTO, CSV, PDF");
const { shared, perRecipient } = buildTicketPublicationPayload({ draw: D, participants: D.participants, tickets,
  publicationVersion: 1, publishedAtUtc: "2026-12-30T12:00:00.000Z" });
checa("manifesto sem `special` e com moeda BRL", shared.manifest.currency === "BRL"
  && shared.manifest.tickets.every((t) => !("special" in t)));
checa("custo total dos jogos em reais = soma C(n,6) × R$ 6", shared.financialSummary.ticketCostTotal === 232608);
const csv = manifestToCsv(shared.manifest, 6);
checa("CSV com tamanho e custo de cada aposta", csv.startsWith("poolId,drawId,publicationVersion,ticketIndex,numbers,betSize,costBRL,serial")
  && csv.includes(",20,232560.00,") && csv.includes(",7,42.00,"), csv.split("\n")[3]);
const pdf = buildTextPdf(ticketPublicationPdfBlocks({ gameType: "megasena", drawId: D.id, publicationVersion: 1,
  isCorrection: false, drawDateLabel: D.drawing.drawDateLabel, manifestHash: shared.manifestHash,
  financialSummary: shared.financialSummary, tickets: shared.tickets, generatedAtUtc: shared.generatedAtUtc }), { title: "Mega da Virada tickets" });
const pdfTxt = pdf.toString("latin1");
checa("PDF: título da Virada, compra em reais, sem PB", pdfTxt.includes("Mega da Virada") && pdfTxt.includes("Compra em reais")
  && !/\bPB\b/.test(pdfTxt) && pdfTxt.includes("(20 n"));

const pb = { ...virada(), gameType: "powerball", sharedTickets: { valorPorTicket: 3, series: [{ serial: "S", qtd: 1, numeros: ["01-02-03-04-05 — PB 06"] }] } };
const pbShared = buildTicketPublicationPayload({ draw: pb, participants: pb.participants, tickets: ticketsFromDraw(pb),
  publicationVersion: 1, publishedAtUtc: "2026-12-30T12:00:00.000Z" }).shared;
checa("Powerball: manifesto igual ao formato de antes (com special, sem currency)",
  JSON.stringify(pbShared.manifest.tickets[0]) === JSON.stringify({ numbers: [1, 2, 3, 4, 5], special: 6, serial: "S" })
  && !("currency" in pbShared.manifest) && !("reais" in pbShared.financialSummary));
checa("Powerball: CSV com coluna special", manifestToCsv(pbShared.manifest).startsWith("poolId,drawId,publicationVersion,ticketIndex,numbers,special,serial"));

console.log("\nE-MAIL");
const p0 = perRecipient[0];
const html = renderTicketPublicationHtml(p0, false);
const txt = renderTicketPublicationText(p0, false);
const assunto = renderTicketPublicationSubject(p0, false);
checa("assunto: Mega da Virada, data sem '/'", assunto.includes("Mega da Virada") && !assunto.includes("/"), assunto);
checa("HTML: nada de Powerball, Mega Ball ou Power Play", !/Powerball|Mega Ball|Power Play/.test(html));
checa("HTML: prêmio estimado 'mais de R$ 1 bilhão' (não em dólar)", html.includes("mais de R$ 1 bilhão") && !html.includes("$1,000,000,000"));
checa("HTML: compra em reais (disponível, apostas, sobra, cotação)", html.includes("R$ 232.610,50") && html.includes("R$ 232.608,00")
  && html.includes("R$ 2,50") && html.includes("5,4321"));
checa("HTML: cota continua em dólar", html.includes("$10") && html.includes("Total arrecadado (em dólar)"));
checa("HTML: aposta de 20 números em linhas de no máximo 6 bolas", html.includes("Aposta de <strong>20 números</strong>")
  && (html.match(/<tr><td style="width:28px/g) || []).length === 1 + 2 + 4, String((html.match(/<tr><td style="width:28px/g) || []).length));
checa("HTML: diz que nada vira dólar sem decisão do grupo", html.includes("Nada é convertido para dólar sem decisão do grupo"));
checa("texto: sem bola especial, com tamanho da aposta", txt.includes("| 20 números") && !/Powerball|Mega Ball/.test(txt)
  && txt.includes("Sobra em reais: R$ 2,50"));
checa("e-mail não traz endereço de participante", !html.includes("@example.invalid") && !txt.includes("@example.invalid"));

console.log("\nFLUXO (runPublishTickets, dry-run de teste: nenhum provedor)");
const draw = virada(); draw.__tickets = tickets;
const r = await runPublishTickets({ drawId: draw.id, publicationVersion: 1, testMode: true, dryRun: true, syntheticDraw: draw,
  outboxFile: `${process.env.TMPDIR || "/tmp"}/virada-ticket-test-outbox-${process.pid}.json`, publishedAtUtc: "2026-12-30T12:00:00.000Z" });
checa("dry-run: ok, um job por participante, nenhum envio", r.ok && r.results.length >= 1 && r.results.every((x) => x.dryRun), JSON.stringify(r.errors || ""));
checa("PDF e CSV do fluxo são os da Virada", r.csv.includes("betSize") && r.pdf.toString("latin1").includes("Mega da Virada"));
const quebrado = virada(); quebrado.financeBRL.sobra = 3; quebrado.__tickets = tickets;
const r2 = await runPublishTickets({ drawId: quebrado.id, publicationVersion: 1, testMode: true, dryRun: true, syntheticDraw: quebrado,
  outboxFile: `${process.env.TMPDIR || "/tmp"}/virada-ticket-test-outbox2-${process.pid}.json` });
checa("compra em reais que não fecha bloqueia o fluxo antes de montar e-mail", !r2.ok && r2.errors.some((e) => e.startsWith("FINANCE_BRL_NOT_RECONCILED")));

console.log("\n" + "=".repeat(78));
if (falhas.length) {
  console.log(`VIRADA_TICKET_EMAIL = FALHOU (${falhas.length})`);
  falhas.forEach((f) => console.log(`    - ${f}`));
  process.exitCode = 1;
} else {
  console.log("VIRADA_TICKET_EMAIL = PASS");
}
