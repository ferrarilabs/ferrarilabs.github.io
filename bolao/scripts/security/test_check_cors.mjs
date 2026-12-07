#!/usr/bin/env node
/**
 * test_check_cors.mjs — prova que check_cors.mjs distingue allowlist exata de match por substring.
 *
 * Por que existe (2026-12-07, C4 / Issue #219): o gate ficou fora da suíte desde 2026-08-02 porque
 * acusava `PRODUCTION_ORIGINS.includes(location.origin)` — pertinência EXATA num array, a própria
 * allowlist que a política pede. Ao ligar o gate, os dois lados precisam estar provados: o padrão
 * inseguro continua sendo pego (controle positivo) e a allowlist não (controle negativo).
 *
 * Este arquivo vive no mesmo diretório do checker, que o varredor pula de propósito: os exemplos
 * inseguros abaixo não podem reprovar o repositório.
 *
 * Run: node bolao/scripts/security/test_check_cors.mjs
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { insecureOriginMatches } from "./check_cors.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✓ ${name}`); pass++; }
  catch (e) { console.log(`  ✗ ${name}\n      ${e.message}`); fail++; }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const flagged = (code) => insecureOriginMatches(code).length > 0;

console.log("\ncheck_cors.mjs — allowlist exata x substring\n");

// Controle POSITIVO: tudo isto aceita uma origem atacante (evilferrarilabs.com,
// ferrarilabs.com.evil.tld) e TEM de ser pego.
const INSEGUROS = [
  'if (origin.endsWith(".ferrarilabs.com")) allow();',
  'if (req.headers.origin.includes("ferrarilabs")) allow();',
  "if (request.headers.origin.startsWith('https://www.ferrarilabs.com')) allow();",
  'const ok = location.origin.indexOf("ferrarilabs") >= 0;',
  'if (allowedOrigin.endsWith(suffix)) allow();',
  'if (ALLOWED_ORIGINS.includes(".ferrarilabs.com")) allow();',
  "if (origins.some(o => o)) {} else if (origin . includes ( `ferrarilabs` )) allow();",
];
for (const code of INSEGUROS) {
  test(`pega: ${code.slice(0, 70)}`, () => assert(flagged(code), "não foi acusado"));
}

// Controle NEGATIVO: pertinência exata num array de origens é a allowlist correta.
const SEGUROS = [
  'if (typeof location !== "undefined" && !PRODUCTION_ORIGINS.includes(location.origin)) return;',
  "if (ALLOWED_ORIGINS.includes(origin)) allow();",
  "const ok = allowedOrigins.includes(req.headers.origin);",
  "assert(g.PRODUCTION_ORIGINS.includes(PROD), 'prod na allowlist');",
  'const name = "origin"; const s = text.includes(name);',
];
for (const code of SEGUROS) {
  test(`não acusa: ${code.slice(0, 70)}`, () => assert(!flagged(code), `falso positivo: ${JSON.stringify(insecureOriginMatches(code))}`));
}

test("linha do achado é a linha real", () => {
  const hits = insecureOriginMatches('const a = 1;\nconst b = 2;\nif (origin.endsWith(".x.com")) {}');
  assert(hits.length === 1 && hits[0].line === 3, `got ${JSON.stringify(hits)}`);
});

test("o repositório real passa (os 5 achados antigos eram allowlists exatas)", () => {
  const r = spawnSync("node", [join(AQUI, "check_cors.mjs")], { encoding: "utf8" });
  assert(r.status === 0, `check_cors.mjs saiu ${r.status}: ${(r.stdout || "").slice(-400)}`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
