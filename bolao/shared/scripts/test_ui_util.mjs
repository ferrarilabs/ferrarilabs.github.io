#!/usr/bin/env node
/**
 * test_ui_util.mjs — bolao/shared/js/ui_util.js (helpers de UI comuns aos apps 2027).
 *
 * O módulo substituiu cópias que estavam coladas em cada app. A refatoração só vale se o resultado
 * for O MESMO das cópias antigas, então este teste carrega os corpos antigos LITERAIS (abaixo, como
 * referência congelada) e compara saída por saída num corpus com os casos-limite de escape de HTML.
 *
 * Também prova:
 *   - que cada app 2027 carrega ui_util.js ANTES de js/app.js e o declara no cache-bust;
 *   - que os aliases dos apps chamam o módulo (e que a cópia antiga sumiu);
 *   - showToast/downloadBlob num DOM mínimo falso (contêiner único com aria-live, duração por app,
 *     revogação da Blob URL).
 *
 * Uso: node bolao/shared/scripts/test_ui_util.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SRC = readFileSync(join(ROOT, "bolao/shared/js/ui_util.js"), "utf8");

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(a === b, `${m}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);

// Carrega o módulo num contexto isolado com os globais que o teste quiser injetar.
function load(globals = {}) {
  const ctx = vm.createContext({ Intl, Date, String, ...globals });
  vm.runInContext(SRC, ctx);
  return ctx.BOLAO_UI;
}

// ── Referências congeladas: os corpos ANTIGOS, copiados literalmente dos apps antes da troca ──────
// (escapeHtml dos três apps de bracket; `esc` do app de pontos corridos; fmtDay/formatDate).
const OLD_escapeHtml = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const OLD_esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const OLD_fmtDay = (iso, lang) => {
  try { return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z")); }
  catch (_e) { return iso; }
};

console.log("\nui_util.js — helpers de UI compartilhados (apps 2027)\n");

const UI = load();

const CORPUS = [
  "", "texto simples", "<script>alert(1)</script>", `"aspas" e 'apóstrofo'`, "a & b && c",
  "&amp; já escapado", "<<>>", "Grêmio × Palmeiras — 2×0", "emoji 🏳️ ⚽", "\u0000nul", "linha\nnova",
  "`crase` ${x}", "=1+1", 0, 42, -1.5, NaN, true, false, null, undefined, [1, "<b>"], { a: 1 },
];

test("escapeHtml: mesma saída do corpo antigo em todo o corpus", () => {
  for (const v of CORPUS) eq(UI.escapeHtml(v), OLD_escapeHtml(v), `escapeHtml(${String(v)})`);
});
test("escapeHtml: mesma saída do antigo `esc` (?? em vez de == null) em todo o corpus", () => {
  for (const v of CORPUS) eq(UI.escapeHtml(v), OLD_esc(v), `esc(${String(v)})`);
});
test("escapeHtml: casos-limite explícitos", () => {
  eq(UI.escapeHtml(null), "", "null");
  eq(UI.escapeHtml(undefined), "", "undefined");
  eq(UI.escapeHtml(0), "0", "zero não vira vazio");
  eq(UI.escapeHtml(`<a href="x" onclick='y'>&</a>`), "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;", "atributo");
  eq(UI.escapeHtml("&amp;"), "&amp;amp;", "escapa de novo (não é idempotente, igual ao antigo)");
  const out = UI.escapeHtml(`<>"'&`.repeat(50));
  assert(!/[<>"']/.test(out), "nenhum caractere perigoso sobrevive");
});

test("fmtDay: mesma saída do corpo antigo (pt-BR, es, en-US; datas reais e inválidas)", () => {
  for (const lang of ["pt-BR", "es", "en-US"]) {
    for (const d of ["2027-03-17", "2027-01-01", "2027-12-31", "2027-06-24", "nao-e-data", "", undefined]) {
      eq(UI.fmtDay(d, lang), OLD_fmtDay(d, lang), `fmtDay(${d}, ${lang})`);
    }
  }
});
test("fmtDay: meio-dia UTC não desloca o dia (17/03 continua 17)", () => {
  assert(/17/.test(UI.fmtDay("2027-03-17", "pt-BR")), UI.fmtDay("2027-03-17", "pt-BR"));
});
test("fmtDay: sem Intl devolve a data ISO (fallback do corpo antigo)", () => {
  const UI2 = load({ Intl: { DateTimeFormat() { throw new Error("sem Intl"); } } });
  eq(UI2.fmtDay("2027-03-17", "pt-BR"), "2027-03-17", "fallback");
});

// ── DOM mínimo falso para os helpers que tocam a página ──────────────────────────────────────────
function fakeDom() {
  const timers = [];
  const mk = (tag) => {
    const el = { tag, children: [], attrs: {}, className: "", textContent: "", removed: false, clicked: false,
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(c) { this.children.push(c); c.parent = this; return c; },
      remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); },
      click() { this.clicked = true; } };
    return el;
  };
  const body = mk("body");
  const document = {
    body,
    createElement: mk,
    querySelector(sel) { return sel === ".bolao-toasts" ? body.children.find(c => c.className === "bolao-toasts") || null : null; },
  };
  const revoked = [];
  const URL = { createObjectURL: (b) => { URL.last = b; return "blob:fake/1"; }, revokeObjectURL: (u) => revoked.push(u) };
  class Blob { constructor(parts, opts) { this.parts = parts; this.type = opts.type; } }
  const setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  return { document, body, URL, Blob, setTimeout, timers, revoked };
}

test("showToast: um contêiner só, aria-live=polite, classe por tipo, texto (não HTML)", () => {
  const d = fakeDom();
  const U = load({ document: d.document, setTimeout: d.setTimeout });
  U.showToast("<b>salvo</b>", "success", 3800);
  U.showToast("segundo", undefined, 4200);
  const boxes = d.body.children.filter(c => c.className === "bolao-toasts");
  eq(boxes.length, 1, "contêineres");
  eq(boxes[0].attrs["aria-live"], "polite", "aria-live");
  eq(boxes[0].children[0].className, "bolao-toast success", "classe");
  eq(boxes[0].children[0].textContent, "<b>salvo</b>", "textContent literal");
  eq(boxes[0].children[1].className, "bolao-toast info", "tipo padrão");
});
test("showToast: duração por app (3800 / 4200) e padrão 3800; o toast some no fim", () => {
  const d = fakeDom();
  const U = load({ document: d.document, setTimeout: d.setTimeout });
  U.showToast("a", "info", 3800); U.showToast("b", "info", 4200); U.showToast("c");
  eq(d.timers.map(t => t.ms).join(","), "3800,4200,3800", "durações");
  const box = d.body.children[0];
  d.timers[0].fn();
  eq(box.children.length, 2, "primeiro toast removido");
});
test("downloadBlob: Blob com o tipo exato, nome do arquivo, clique, âncora removida, URL revogada em 1 s", () => {
  const d = fakeDom();
  const U = load({ document: d.document, setTimeout: d.setTimeout, URL: d.URL, Blob: d.Blob });
  U.downloadBlob("palpites.csv", "a,b\n1,2", "text/csv");
  eq(d.URL.last.type, "text/csv", "tipo");
  eq(d.URL.last.parts[0], "a,b\n1,2", "conteúdo");
  eq(d.body.children.length, 0, "âncora removida depois do clique");
  eq(d.timers[0].ms, 1000, "revogação em 1 s");
  d.timers[0].fn();
  eq(d.revoked[0], "blob:fake/1", "URL revogada");
});

// ── Os apps 2027 consomem o módulo ───────────────────────────────────────────────────────────────
const APPS = {
  br2027: { aliases: [/const esc\s*=\s*s => window\.BOLAO_UI\.escapeHtml\(s\)/] },
  cdb2027: { aliases: [/function escapeHtml\(v\) \{ return window\.BOLAO_UI\.escapeHtml\(v\); \}/, /window\.BOLAO_UI\.showToast\(msg, type, 3800\)/, /window\.BOLAO_UI\.downloadBlob\(/, /window\.BOLAO_UI\.fmtDay\(iso, lang\)/] },
  lib2027: { aliases: [/function escapeHtml\(v\) \{ return window\.BOLAO_UI\.escapeHtml\(v\); \}/, /window\.BOLAO_UI\.showToast\(msg, type, 4200\)/, /window\.BOLAO_UI\.downloadBlob\(/, /window\.BOLAO_UI\.fmtDay\(ymd, lang\)/] },
  copafem2027: { aliases: [/function escapeHtml\(v\) \{ return window\.BOLAO_UI\.escapeHtml\(v\); \}/, /window\.BOLAO_UI\.showToast\(msg, type, 3800\)/, /window\.BOLAO_UI\.downloadBlob\(/, /window\.BOLAO_UI\.fmtDay\(iso, lang\)/] },
};
const cachebust = readFileSync(join(ROOT, "bolao/scripts/cachebust.mjs"), "utf8");
for (const [app, { aliases }] of Object.entries(APPS)) {
  const html = readFileSync(join(ROOT, `bolao/${app}/index.html`), "utf8");
  const js = readFileSync(join(ROOT, `bolao/${app}/js/app.js`), "utf8");
  test(`${app}: carrega ui_util.js (com ?v=) antes de js/app.js`, () => {
    const iu = html.search(/<script src="\.\.\/shared\/js\/ui_util\.js\?v=[0-9a-f]+"><\/script>/);
    const ia = html.search(/<script defer src="js\/app\.js/);
    assert(iu >= 0, "ui_util.js ausente ou sem ?v=");
    assert(ia > iu, "ui_util.js precisa vir antes de js/app.js");
  });
  test(`${app}: aliases apontam para window.BOLAO_UI e a cópia antiga do escape sumiu`, () => {
    for (const re of aliases) assert(re.test(js), `alias ausente: ${re}`);
    assert(!/\{ "&": "&amp;", "<": "&lt;"/.test(js), "tabela de escape antiga ainda está no app");
  });
  test(`${app}: ui_util.js está em APP_SHARED_FILES (o ?v= muda quando o módulo muda)`, () => {
    const block = new RegExp(`\\n  ${app}: \\[[^\\]]*"\\.\\./shared/js/ui_util\\.js"`);
    assert(block.test(cachebust), `APP_SHARED_FILES.${app} sem ui_util.js`);
  });
}
test("os apps de 2026 (arquivo) não carregam ui_util.js e ele não entrou em SHARED_FILES", () => {
  for (const app of ["copa2026", "br2026", "cdb2026"]) {
    assert(!/ui_util\.js/.test(readFileSync(join(ROOT, `bolao/${app}/index.html`), "utf8")), `${app} carrega ui_util.js`);
  }
  const shared = /const SHARED_FILES = \[([\s\S]*?)\];/.exec(cachebust)[1];
  assert(!/ui_util/.test(shared), "ui_util.js em SHARED_FILES mudaria a tag dos apps de 2026");
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
