#!/usr/bin/env node
/**
 * lib2027 — "NOT PUBLISHED / NOT LIVE-WRITABLE" guard.
 *
 * The Libertadores - 2027 app is a preview. Until Eduardo approves the rules and a
 * separate PR wires persistence, this gate fails if any of these drift:
 *   - the page is indexable (robots noindex missing);
 *   - the page can talk to anything but itself (CSP connect-src other than 'self', any CDN
 *     script, the Supabase or EmailJS clients);
 *   - config turns database/e-mail on, or drops `preview: true`;
 *   - something links to it: the bolão switchers, bolao/index.html, the main site, sitemap;
 *   - a GitHub workflow mentions it, a supabase/ file OUTSIDE migrations/rollbacks mentions it, or
 *     the submit_entry allowlist accepts `lib2027` (merging supabase/ deploys to production).
 *
 * Run: node bolao/lib2027/scripts/test_unpublished_guard.mjs
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unpublishedSupabaseProblems } from "../../../scripts/db/submit_entry_allowlist_state.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..", "..");
const APP = "bolao/lib2027";

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const read = (p) => readFileSync(join(RAIZ, p), "utf8");
const tracked = execFileSync("git", ["ls-files"], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);

const html = read(`${APP}/index.html`);
const config = read(`${APP}/js/config.js`);

console.log("\nlib2027 — unpublished / local-only guard\n");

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

test("config: preview true, database and e-mail disabled, no credentials", () => {
  assert(/preview:\s*true/.test(config), "preview: true missing");
  assert(/database:\s*\{\s*enabled:\s*false/.test(config), "database must be disabled");
  assert(/emailjs:\s*\{\s*enabled:\s*false/.test(config), "emailjs must be disabled");
  assert(!/anonKey|supabase\.co|publicKey|serviceId|adminPasswordHash/.test(config), "credential-like key in config");
});

test("app and engine code never open a network connection", () => {
  for (const f of ["js/app.js", "js/engine.js"]) {
    const src = read(`${APP}/${f}`);
    assert(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon|createClient\s*\(|EventSource/.test(src), `network API in ${f}`);
  }
});

test("the persistence plan is a document only (DATABASE_PLAN.md exists, nothing under supabase/)", () => {
  assert(tracked.includes(`${APP}/docs/DATABASE_PLAN.md`), "docs/DATABASE_PLAN.md missing");
  assert(!tracked.some(f => f.startsWith("supabase/") && /lib2027/i.test(f)), "a supabase/ path is named after the app");
});

test("nothing links to the app (switchers, /bolao/, main site, sitemap)", () => {
  const linkers = tracked.filter(f => /\.(html|xml|js)$/.test(f) && !f.startsWith(`${APP}/`)
    && !f.startsWith("bolao/shared/bracket/") && !/(^|\/)(scripts|tests?)\//.test(f));
  const hits = linkers.filter(f => /lib2027/.test(read(f)));
  assert(hits.length === 0, `lib2027 referenced from: ${hits.join(", ")}`);
});

test("no workflow mentions the app", () => {
  const hits = tracked.filter(f => f.startsWith(".github/workflows/")).filter(f => /lib2027/i.test(read(f)));
  assert(hits.length === 0, `found in: ${hits.join(", ")}`);
});

// ESTREITADO em 2026-12-03 (migração dos pools 2027, autorizada pelo Eduardo). Antes: nenhum
// arquivo de supabase/ podia mencionar o app. A linha do pool `lib2027` (estado, edição, taxa,
// projeção pública) agora existe por migração — separada e sem entrada. O que continua proibido é
// o que este guarda protege: o app RECEBER ENTRADA sem estar publicado (allowlist do submit_entry)
// e qualquer menção fora de migração/rollback (Edge Function/config é PR próprio).
test("supabase/: only migrations/rollbacks mention the app, and submit_entry does not accept it", () => {
  const problems = unpublishedSupabaseProblems(tracked, read, "lib2027", /lib2027/i);
  assert(problems.length === 0, problems.join(" | "));
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
