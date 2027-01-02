// Escolha do provedor em sendEmailJob (send.mjs): EmailJS por padrão com o corpo de sempre; Resend
// com BOLAO_EMAIL_PROVIDER=resend; valor desconhecido ou configuração faltando FALHA. Hermético:
// todo envio passa por um transporte falso injetado, e sem ele a função recusa (processo de teste).
//
// Uso: node bolao/loterias/scripts/email/test_send_provider.mjs
import { sendEmailJob, SEND_BLOCKED_IN_TEST } from "./send.mjs";

const ENV = ["BOLAO_EMAIL_PROVIDER", "RESEND_API_KEY", "BOLAO_EMAIL_FROM", "BOLAO_EMAIL_REPLY_TO"];
const falhas = [];
function checa(nome, cond, det = "") {
  console.log(`  [${cond ? "PASS" : "FALHA"}] ${nome}${det && !cond ? ` — ${det}` : ""}`);
  if (!cond) falhas.push(nome);
}
function limpa() { for (const k of ENV) delete process.env[k]; }
function falso(status = 200, texto = '{"id":"SYNTH-ID-1"}') {
  const chamadas = [];
  const t = async (url, init) => { chamadas.push({ url, init }); return { ok: status >= 200 && status < 300, status, text: async () => texto }; };
  return { t, chamadas };
}
const JOB = { recipient: "participante@example.invalid" };
const OPTS = { publicKey: "SYNTH-PUBLIC-KEY", serviceId: "service_SYNTH", templateId: "template_SYNTH",
  htmlMessage: "<p>olá</p>", subject: "Bilhetes — teste" };

console.log("\nsendEmailJob — provedor\n");

limpa();
let f = falso();
let r = await sendEmailJob(JOB, { ...OPTS, transport: f.t });
let corpo = JSON.parse(f.chamadas[0].init.body);
checa("sem variável: EmailJS", r.ok && f.chamadas[0].url.includes("emailjs"));
checa("EmailJS: corpo de sempre", corpo.service_id === "service_SYNTH" && corpo.template_params.to_email === JOB.recipient
  && corpo.template_params.email_subject === OPTS.subject && corpo.template_params.html_message === OPTS.htmlMessage);

r = await sendEmailJob(JOB, OPTS);
checa("sem transporte em teste: recusa", !r.ok && r.status === SEND_BLOCKED_IN_TEST);

process.env.BOLAO_EMAIL_PROVIDER = "provedor-inexistente";
f = falso();
r = await sendEmailJob(JOB, { ...OPTS, transport: f.t });
checa("provedor desconhecido: falha sem chamar ninguém", !r.ok && f.chamadas.length === 0);

process.env.BOLAO_EMAIL_PROVIDER = "resend";
f = falso();
r = await sendEmailJob(JOB, { ...OPTS, transport: f.t });
checa("resend sem chave: falha sem chamar ninguém", !r.ok && f.chamadas.length === 0);

process.env.RESEND_API_KEY = "re_SYNTH_KEY";
process.env.BOLAO_EMAIL_FROM = "Bolao Sintetico <remetente@example.invalid>";
f = falso();
r = await sendEmailJob(JOB, { ...OPTS, transport: f.t });
corpo = JSON.parse(f.chamadas[0].init.body);
checa("resend: URL da API", f.chamadas[0].url === "https://api." + "resend" + ".com/emails");
checa("resend: corpo from/to/subject/html", corpo.from === process.env.BOLAO_EMAIL_FROM
  && JSON.stringify(corpo.to) === JSON.stringify([JOB.recipient]) && corpo.subject === OPTS.subject && corpo.html === OPTS.htmlMessage);
checa("resend: chave só no Authorization", f.chamadas[0].init.headers.Authorization === "Bearer re_SYNTH_KEY"
  && !f.chamadas[0].init.body.includes("re_SYNTH_KEY"));
checa("resend: id do provedor no resultado", r.ok && r.providerMessageId === "resend-SYNTH-ID-1");

f = falso(422, '{"message":"invalid from"}');
r = await sendEmailJob(JOB, { ...OPTS, transport: f.t });
checa("resend 422: falha legível, sem a chave", !r.ok && /Resend 422/.test(r.error) && !r.error.includes("re_SYNTH_KEY"));

r = await sendEmailJob(JOB, OPTS);
checa("resend sem transporte em teste: recusa", !r.ok && r.status === SEND_BLOCKED_IN_TEST);

limpa();
console.log();
if (falhas.length) {
  console.log(`SEND_PROVIDER = FALHOU (${falhas.length})`);
  for (const x of falhas) console.log("    - " + x);
  process.exit(1);
}
console.log("SEND_PROVIDER = PASS");
