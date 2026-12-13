#!/usr/bin/env node
/**
 * test_cutoff_server_parity.mjs — BR2027: o prazo do app é comparado COMO O SERVIDOR.
 *
 * Achado da auditoria de 2026-12-07: `isPastCutoff = () => Date.now() > cutoffDate().getTime()`.
 * O servidor (`public.submit_entry`, 20261203120300 e a definição vigente em 20261207120000) recusa
 * quando `date_trunc('second', now()) >= entry_cutoff_at`:
 *   · no INSTANTE EXATO do prazo o servidor já está FECHADO e o app ainda mostrava o formulário;
 *   · prazo desconhecido/inválido (NaN) é FECHADO no servidor (NULL = fechado) e o app ficava ABERTO
 *     (`x > NaN` é sempre false).
 * O copafem2027 já resolvia isso (W7 em scripts/db/test_copafem2027_entry_writer.mjs). Este é o
 * gate equivalente para o br2027:
 *
 *   C1  openAt(now, cut) == regra do servidor em todas as bordas (−1001 ms, −1 ms, 0, +1 ms,
 *       +999 ms, prazo fora do segundo inteiro, prazo NaN);
 *   C2  isPastCutoff() == !servidor, executando as linhas REAIS do app (cutoffDate + openAt +
 *       isPastCutoff) com relógio fixo, com o prazo congelado (state().cutoffAt), com o fallback
 *       do config (C.cutoffIso) e com prazo inválido;
 *   C3  nenhuma comparação de prazo "à moda antiga" (`Date.now() > cutoffDate()`) sobrou no app,
 *       e o contador do hero esconde pela MESMA regra (isPastCutoff()).
 *
 * Uso: node bolao/br2027/tests/test_cutoff_server_parity.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const AQUI = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(AQUI, "..", "js", "app.js"), "utf8");

let pass = 0, fail = 0;
const test = (n, f) => {
  try { f(); console.log(`  ✓ ${n}`); pass++; } catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

/** A linha do app que começa com `prefixo` (uma declaração de uma linha só). */
function linha(prefixo) {
  const l = app.split("\n").filter((x) => x.startsWith(prefixo));
  assert(l.length === 1, `esperava exatamente 1 linha começando com "${prefixo}", achei ${l.length}`);
  return l[0];
}

// date_trunc('second', now()) < entry_cutoff_at  (NULL/desconhecido = fechado)
const servidorAberto = (now, cut) => Number.isFinite(cut) && Math.floor(now / 1000) * 1000 < cut;

console.log("\nBR2027 — prazo do app × servidor\n");

const SRC = [linha("const cutoffDate = "), linha("function openAt("), linha("const isPastCutoff = ")].join("\n");

/** Executa as linhas reais do app num sandbox com relógio, estado e config controlados. */
function app_(nowMs, cutoffAt, cutoffIso) {
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [nowMs])); }
    static now() { return nowMs; }
  }
  const ctx = { Date: FakeDate, Number, Math, state: () => ({ cutoffAt }), C: { cutoffIso } };
  vm.runInNewContext(`${SRC}\nthis.r = { openAt, isPastCutoff };`, ctx);
  return ctx.r;
}

const c = Date.parse("2027-01-27T15:00:00Z");
const CASOS = [[c - 1001, c], [c - 1000, c], [c - 1, c], [c, c], [c + 1, c], [c + 999, c],
  [c + 1500, c + 500], [c + 400, c + 500], [c - 600, c + 500], [c, NaN], [c, Infinity]];

test("C1 openAt == servidor em todas as bordas (no instante exato e sem prazo = FECHADO)", () => {
  const { openAt } = app_(0, null, "2027-01-27T12:00:00-03:00");
  for (const [n, cut] of CASOS) assert(openAt(n, cut) === servidorAberto(n, cut), `openAt(${n - c}ms, ${cut - c}) ≠ servidor`);
  assert(openAt(c - 1, c) === true && openAt(c, c) === false && openAt(c, NaN) === false, "semântica de borda errada");
});

test("C2 isPastCutoff() == !servidor, com prazo congelado, com fallback do config e com prazo inválido", () => {
  const iso = new Date(c).toISOString();
  for (const [n] of CASOS) {
    // prazo congelado no estado compartilhado (s.cutoffAt) prevalece sobre o config
    assert(app_(n, iso, "2030-01-01T00:00:00Z").isPastCutoff() === !servidorAberto(n, c), `congelado: ${n - c}ms`);
    // sem congelamento: fallback C.cutoffIso
    assert(app_(n, null, iso).isPastCutoff() === !servidorAberto(n, c), `fallback: ${n - c}ms`);
  }
  assert(app_(c, null, "2027-01-27T12:00:00-03:00").isPastCutoff() === true, "C.cutoffIso real do config: no instante exato não fechou");
  assert(app_(c - 1, iso, null).isPastCutoff() === false, "1 ms antes deveria estar aberto");
  assert(app_(c, iso, null).isPastCutoff() === true, "no instante exato deveria estar FECHADO (servidor: >=)");
  assert(app_(c - 1e9, "não-é-data", null).isPastCutoff() === true, "prazo inválido deveria ser FECHADO");
  assert(app_(c - 1e9, null, undefined).isPastCutoff() === true, "sem prazo nenhum deveria ser FECHADO");
});

test("C3 nenhuma comparação de prazo à moda antiga; contador do hero usa a mesma regra", () => {
  assert(!/Date\.now\(\)\s*>\s*cutoffDate\(\)/.test(app), "sobrou `Date.now() > cutoffDate()`");
  assert(!/cutoffDate\(\)(?:\.getTime\(\))?\s*<\s*Date\.now\(\)/.test(app), "sobrou `cutoffDate() < Date.now()`");
  assert(/const isPastCutoff = \(\) => !openAt\(Date\.now\(\), cutoffDate\(\)\.getTime\(\)\);/.test(app), "isPastCutoff não usa openAt");
  const cd = app.slice(app.indexOf("function renderCountdown()"), app.indexOf("function renderCountdown()") + 1200);
  assert(/if \(isPastCutoff\(\) \|\| !\(diff > 0\)\) \{ card\?\.classList\.add\("hidden"\); return; \}/.test(cd),
    "renderCountdown não esconde pela regra do servidor (instante exato / prazo inválido)");
});

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
