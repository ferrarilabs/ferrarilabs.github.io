#!/usr/bin/env node
/**
 * copafem2027 — "NOT PUBLISHED / NOT LIVE-WRITABLE" guard.
 *
 * The Copa do Mundo Feminina - 2027 app is a preview. Until Eduardo approves the rules and a
 * separate PR wires persistence, this gate fails if any of these drift:
 *   - the page is indexable (robots noindex missing);
 *   - the page can talk to anything but itself (CSP connect-src other than 'self', any CDN
 *     script, the Supabase or EmailJS clients);
 *   - config turns database/e-mail on, drops `preview: true`, or carries any identifier that is not
 *     the br2027's PUBLIC one (narrowed 2026-12-07, see the comment above the config test);
 *   - app.js gains a network path other than the single gated `fetchJson` (same date);
 *   - something links to it: the bolão switchers, bolao/index.html, the main site, sitemap;
 *   - a GitHub workflow mentions it, a supabase/ file OUTSIDE migrations/rollbacks mentions it, or
 *     the submit_entry allowlist accepts `copafem2027` (merging supabase/ deploys to production).
 *
 * Run: node bolao/copafem2027/scripts/test_unpublished_guard.mjs
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { unpublishedSupabaseProblems } from "../../../scripts/db/submit_entry_allowlist_state.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const APP = "bolao/copafem2027";

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const read = (p) => readFileSync(join(RAIZ, p), "utf8");
const tracked = execFileSync("git", ["ls-files"], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);

const html = read(`${APP}/index.html`);
const config = read(`${APP}/js/config.js`);

console.log("\ncopafem2027 — unpublished / local-only guard\n");

test("index.html is noindex,nofollow", () => {
  assert(/<meta name="robots" content="noindex,nofollow[^"]*">/.test(html), "robots noindex,nofollow missing");
});

test("CSP: connect-src 'self' only, script-src 'self' only", () => {
  const csp = (/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html) || [])[1] || "";
  assert(/connect-src 'self';/.test(csp), `connect-src must be exactly 'self': ${csp.replace(/\s+/g, " ")}`);
  assert(/script-src 'self';/.test(csp), "script-src must be exactly 'self'");
});

test("no external script, no Supabase/EmailJS client on the page", () => {
  assert(!/<script[^>]+src="https?:/i.test(html), "external <script src> found");
  assert(!/supabase|emailjs/i.test(html.replace(/<!--[\s\S]*?-->/g, "")), "supabase/emailjs referenced in markup");
});

// ESTREITADO em 2026-12-07 (caminho de inscrição do copafem2027, migração 20261207120000 — mesmo
// motivo e mesma forma do estreitamento da #847 abaixo). Antes: o config.js não podia ter NENHUM
// identificador do Supabase/EmailJS e o app.js não podia conter `fetch(`. Agora o app tem o caminho
// do servidor do br2027 (RPC submit_entry, projeção pública, EmailJS), DESLIGADO. O que o guarda
// protege continua igual e é verificado aqui: (1) o CSP acima (`connect-src 'self'`, sem script
// externo) impede fisicamente qualquer conexão da página publicada; (2) database/emailjs
// `enabled: false` e `preview: true`; (3) nenhuma credencial NOVA: só os identificadores PÚBLICOS
// que o br2027 já publica (url do projeto, chave `sb_publishable_`, ids do EmailJS), conferidos por
// IGUALDADE com o config do br2027 — nada de chave de serviço, JWT ou hash de senha; (4) o único
// `fetch(` do app está no invólucro `fetchJson`, chamado só por `callNarrowRpc`/`loadRemoteState`,
// e os dois retornam antes de qualquer rede quando `database.enabled` é false.
function loadConfig(path, global) {
  const ctx = { window: {} };
  vm.runInNewContext(read(path), ctx, { filename: path });
  return ctx.window[global];
}

test("config: preview true, database and e-mail disabled, no new credential", () => {
  assert(/preview:\s*true/.test(config), "preview: true missing");
  assert(/database:\s*\{\s*enabled:\s*false/.test(config), "database must be disabled");
  assert(/emailjs:\s*\{\s*enabled:\s*false/.test(config), "emailjs must be disabled");
  assert(!/adminPasswordHash|sb_secret_|service_role|eyJ[A-Za-z0-9_-]{10,}/.test(config), "secret-like value in config");
  const fem = loadConfig(`${APP}/js/config.js`, "BOLAO_CONFIG");
  const br = loadConfig("bolao/br2027/js/config.js", "BR2027_CONFIG");
  assert(fem.preview === true && fem.database.enabled === false && fem.emailjs.enabled === false, "flags (evaluated) not preview/off");
  assert(fem.database.url === br.database.url, "database.url differs from the br2027 project");
  assert(fem.database.anonKey === br.database.anonKey && /^sb_publishable_/.test(fem.database.anonKey), "anonKey is not the br2027 publishable key");
  for (const k of ["publicKey", "serviceId", "participantTemplateId", "adminTemplateId"]) {
    assert(fem.emailjs[k] === br.emailjs[k], `emailjs.${k} differs from br2027`);
  }
  assert(fem.database.stateId === "copafem2027", "stateId is not copafem2027");
});

test("network: one fetch( in app.js, reachable only through the two gated, database-off-first callers; shared modules none", () => {
  const app = read(`${APP}/js/app.js`).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert(!/XMLHttpRequest|WebSocket|navigator\.sendBeacon|createClient\s*\(/.test(app), "network API other than fetch in app.js");
  const fetches = [...app.matchAll(/\bfetch\s*\(/g)];
  assert(fetches.length === 1, `expected exactly 1 fetch( in app.js, found ${fetches.length}`);
  const body = (name) => {
    const i = app.search(new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`));
    assert(i >= 0, `${name}() not found`);
    let d = 0, j = app.indexOf("{", app.indexOf(")", i));
    for (let k = j; k < app.length; k++) { if (app[k] === "{") d++; else if (app[k] === "}" && --d === 0) return app.slice(j, k + 1); }
    throw new Error(`${name}() unbalanced`);
  };
  assert(/\bfetch\s*\(/.test(body("fetchJson")), "the fetch( is not inside fetchJson()");
  const callers = [...app.matchAll(/\bfetchJson\s*\(/g)].length - 1; // minus the declaration
  const inRpc = (body("callNarrowRpc").match(/\bfetchJson\s*\(/g) || []).length;
  const inLoad = (body("loadRemoteState").match(/\bfetchJson\s*\(/g) || []).length;
  assert(callers === inRpc + inLoad && inRpc === 1 && inLoad === 1, `fetchJson called outside callNarrowRpc/loadRemoteState (${callers} calls)`);
  for (const f of ["callNarrowRpc", "loadRemoteState"]) {
    assert(/^\{\s*if \(!dbOn\(\)\) return\b/.test(body(f)), `${f}() does not return first when database is off`);
  }
  const rpc = body("callNarrowRpc");
  assert(rpc.indexOf("productionWritesAllowed()") > 0 && rpc.indexOf("productionWritesAllowed()") < rpc.indexOf("fetchJson("), "write gate not before the RPC");
  assert(/^\{\s*return DB\.enabled === true;\s*\}$/.test(body("dbOn")), "dbOn() is not exactly database.enabled === true");
  for (const f of ["bolao/shared/bracket/bracket_core.js", "bolao/shared/bracket/bracket_view.js", "bolao/shared/bracket/fixture_core.js"]) {
    assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon|createClient\s*\(/.test(read(f)), `network API in ${f}`);
  }
});

test("nothing links to the app (switchers, /bolao/, main site, sitemap)", () => {
  const linkers = tracked.filter(f => /\.(html|xml|js)$/.test(f) && !f.startsWith(`${APP}/`)
    && !f.startsWith("bolao/shared/bracket/") && !/(^|\/)(scripts|tests?)\//.test(f));
  const hits = linkers.filter(f => /copafem2027/.test(read(f)));
  assert(hits.length === 0, `copafem2027 referenced from: ${hits.join(", ")}`);
});

test("no workflow mentions the app", () => {
  const hits = tracked.filter(f => f.startsWith(".github/workflows/")).filter(f => /copafem/i.test(read(f)));
  assert(hits.length === 0, `found in: ${hits.join(", ")}`);
});

// ESTREITADO em 2026-12-03 (migração dos pools 2027, autorizada pelo Eduardo). Antes: nenhum
// arquivo de supabase/ podia mencionar o app. A linha do pool `copafem2027` (estado, edição, taxa,
// projeção pública) agora existe por migração — separada e sem entrada. O que continua proibido é
// o que este guarda protege: o app RECEBER ENTRADA sem estar publicado (allowlist do submit_entry)
// e qualquer menção fora de migração/rollback (Edge Function/config é PR próprio).
test("supabase/: only migrations/rollbacks mention the app, and submit_entry does not accept it", () => {
  const problems = unpublishedSupabaseProblems(tracked, read, "copafem2027", /copafem/i);
  assert(problems.length === 0, problems.join(" | "));
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
