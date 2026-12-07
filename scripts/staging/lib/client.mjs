/** Cliente mínimo dos endpoints /__staging/* de um `up.mjs` já rodando. */
export const BASE = process.env.STAGING_BASE || `http://127.0.0.1:${process.env.STAGING_PORT || 8471}`;

export async function post(rota, corpo) {
  let r;
  try { r = await fetch(`${BASE}/__staging/${rota}`, { method: "POST", body: JSON.stringify(corpo ?? {}) }); }
  catch (e) { throw new Error(`staging não responde em ${BASE} (rodou node scripts/staging/up.mjs?): ${e.message}`); }
  const j = await r.json();
  if (!r.ok) throw new Error(`${rota}: HTTP ${r.status} ${JSON.stringify(j)}`);
  return j;
}
