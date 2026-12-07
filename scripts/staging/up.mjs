#!/usr/bin/env node
/**
 * Sobe o AMBIENTE DE HOMOLOGAÇÃO LOCAL (dev-only; nada disto é servido pelo site):
 * banco PGlite efêmero com a cadeia real de DDL + shim PostgREST + estático do repositório, numa
 * origem só (http://127.0.0.1:<porta>). Uso e limites: scripts/staging/README.md.
 *
 *   PGLITE_DIR=<node_modules com @electric-sql/pglite> node scripts/staging/up.mjs \
 *     [--port=8471] [--ref=origin/feat/db-2027-pools] [--enable-db=br2027] [--enable-email=br2027] \
 *     [--allow-writes] [--seed=ativa-br2027]
 */
import { sobe } from "./lib/server.mjs";

const DEFAULT_PORT = 8471;
const args = process.argv.slice(2);
const arg = (n) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`));
const val = (n, d) => { const a = arg(n); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : (a ? true : d); };
const lista = (n) => { const v = val(n, ""); return v === true ? [] : String(v).split(",").map((s) => s.trim()).filter(Boolean); };

const habilitar = {};
for (const app of lista("enable-db")) (habilitar[app] ||= []).push("database");
for (const app of lista("enable-email")) (habilitar[app] ||= []).push("emailjs");

const port = Number(val("port", process.env.STAGING_PORT || DEFAULT_PORT));
const ref = val("ref", process.env.STAGING_REF || undefined);
let s;
try {
  s = await sobe({ port, ref: ref === true ? undefined : ref, habilitar, permitirEscrita: !!arg("allow-writes") });
} catch (e) { console.error(`staging: ${e.message}`); process.exit(1); }

const seed = val("seed", null);
if (seed && seed !== true) {
  const r = await fetch(`${s.base}/__staging/seed`, { method: "POST", body: JSON.stringify({ cenario: seed }) });
  console.log(`seed ${seed}: HTTP ${r.status} ${JSON.stringify(await r.json()).slice(0, 300)}`);
}
const pools = (await s.db.query("select slug, status::text, entry_cutoff_at::text c from bolao.pools order by 1")).rows;
const falhas = s.relatorio.falhas.map((f) => `\n                   - ${f.file}: ${f.erro.slice(0, 140)}`).join("");
console.log(`
Staging no ar (Ctrl+C para encerrar)
  base           ${s.base}
  apps           ${s.base}/bolao/br2027/   ${s.base}/bolao/copafem2027/   (…/bolao/<app>/)
  relógio        ${s.base}/bolao/br2027/?staging_now=2027-01-27T14:30:00Z   |  POST ${s.base}/__staging/clock {"now":ISO|null}
  shim REST      ${s.base}/rest/v1/   (anon: qualquer sb_publishable_* ou ${s.chaves.anon})
  service_role   staging-out/keys.json (só vale neste processo)
  admin          ${s.base}/__staging/status | calls | emails | clock    POST reset | seed | sql
  DDL            ${s.relatorio.arvore}: ${s.relatorio.arquivos.length} arquivos, ${s.relatorio.falhas.length} falha(s) no PGlite${falhas}
  pools          ${pools.length ? pools.map((p) => `${p.slug}=${p.status}${p.c ? "@" + p.c : ""}`).join("  ") : "NENHUM: esta árvore não tem as migrações 2027 (PR #847) — use --ref=origin/feat/db-2027-pools"}
  ligado         ${Object.entries(habilitar).map(([a, b]) => `${a}: ${b.join("+")}`).join("; ") || "nada (configs servidos com os enabled:false originais)"}${arg("allow-writes") ? "\n  escrita        override de escrita do app gravado pelo boot.js (o config servido aponta para ESTE shim)" : ""}
`);
const fim = async () => { await s.fecha(); process.exit(0); };
process.on("SIGINT", fim);
process.on("SIGTERM", fim);
