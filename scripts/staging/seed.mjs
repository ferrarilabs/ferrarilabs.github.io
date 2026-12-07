#!/usr/bin/env node
/**
 * Aplica um cenário no banco do `up.mjs` em execução. Dados sempre SINTÉTICOS (example.com).
 *   node scripts/staging/seed.mjs ativa-br2027
 *   node scripts/staging/seed.mjs entradas pool=br2027 n=20
 *   node scripts/staging/seed.mjs prazo pool=br2027 cutoff=2026-12-01T00:00:00Z   (cutoff= vazio → NULL = fechado)
 *   node scripts/staging/seed.mjs status pool=br2027 status=frozen
 *   node scripts/staging/seed.mjs pagamento pool=br2027 entryId=<uuid> [paid=false]
 *   node scripts/staging/seed.mjs remove pool=br2027 entryId=<uuid>
 */
import { post } from "./lib/client.mjs";

const [cenario, ...kv] = process.argv.slice(2);
if (!cenario) { console.error("uso: node scripts/staging/seed.mjs <cenário> [chave=valor ...] (ver cabeçalho)"); process.exit(2); }
const o = { cenario };
for (const p of kv) {
  const i = p.indexOf("=");
  const k = p.slice(0, i), v = p.slice(i + 1);
  o[k] = v === "" ? null : v === "false" ? false : v;
}
try { console.log(JSON.stringify(await post("seed", o), null, 2)); }
catch (e) { console.error(e.message); process.exit(1); }
