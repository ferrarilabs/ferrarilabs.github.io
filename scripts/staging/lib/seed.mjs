/**
 * Cenários de dados do staging. Regra: NENHUM dado real. Os pools vêm das próprias migrações; o que
 * se acrescenta aqui é sintético (domínio reservado `example.com`, nomes "QA Staging NN") e passa
 * pelas MESMAS funções que a produção usaria (`submit_entry` como anon, `op_pool2027_*` como
 * service_role). A ativação do br2027 executa o TEXTO EXATO de docs/bolao/2027_DB_MIGRATIONS.md,
 * lido do arquivo — não uma cópia.
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { RAIZ } from "./db.mjs";

/** O bloco ```sql da seção "## Ativação do BR2027" do documento de migrações 2027. */
export function sqlDeAtivacao(md) {
  const sec = md.split(/^## /m).find((s) => /^Ativação do BR2027/.test(s));
  if (!sec) throw new Error('docs/bolao/2027_DB_MIGRATIONS.md sem a seção "## Ativação do BR2027"');
  const m = /```sql\n([\s\S]*?)```/.exec(sec);
  if (!m) throw new Error("seção de ativação sem bloco ```sql");
  const sql = m[1];
  if (!/submit_entry_allowed_pools/.test(sql) || !/'br2027'/.test(sql)) throw new Error("bloco de ativação não tem a forma esperada (allowlist br2027)");
  return sql;
}

/** Os 20 clubes do app br2027, lidos do próprio `js/data.js` (sandbox vm, sem DOM). */
export function clubesBr2027() {
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(RAIZ, "bolao/br2027/js/data.js"), "utf8"), ctx);
  const t = ctx.window.BR2027_DATA?.teams;
  if (!Array.isArray(t) || t.length < 14) throw new Error("bolao/br2027/js/data.js sem BR2027_DATA.teams");
  return [...t];
}

/** Embaralhamento determinístico (LCG) — o mesmo `i` gera os mesmos palpites. */
function palpites(clubes, i) {
  const a = [...clubes];
  let s = (i * 2654435761) >>> 0;
  for (let k = a.length - 1; k > 0; k--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (k + 1); [a[k], a[j]] = [a[j], a[k]]; }
  return { g4: a.slice(0, 4), sa6: a.slice(4, 10), z4: a.slice(10, 14) };
}

async function comoPapel(db, papel, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${papel}`);
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: papel })]);
    return fn(tx);
  });
}

const METODOS = ["CashApp", "Zelle", "Venmo"];

export const CENARIOS = {
  /** Texto exato da migração de ativação documentada (allowlist ['br2027'] + status open). */
  "ativa-br2027": async (db, _o, { root }) => {
    const doc = join(root, "docs/bolao/2027_DB_MIGRATIONS.md");
    if (!existsSync(doc)) throw new Error(`${doc} não existe nesta árvore de DDL (use --ref com a PR das migrações 2027)`);
    const sql = sqlDeAtivacao(readFileSync(doc, "utf8"));
    await db.exec(sql);
    const r = (await db.query(`select bolao.submit_entry_allowed_pools() as allow, status::text, entry_cutoff_at::text as cutoff
                                from bolao.pools where slug = 'br2027'`)).rows[0];
    return { aplicado: sql.trim(), depois: r };
  },
  /** Move o prazo do servidor (a forma de "passar o tempo" no SQL — now() não é trocável). */
  prazo: async (db, o) => {
    if (!o.pool) throw new Error("prazo: informe pool");
    const r = await db.query("update bolao.pools set entry_cutoff_at = $2::timestamptz where slug = $1 returning slug, entry_cutoff_at::text as cutoff", [o.pool, o.cutoff ?? null]);
    if (!r.rows.length) throw new Error(`pool ${o.pool} inexistente`);
    return r.rows[0];
  },
  status: async (db, o) => {
    const r = await db.query("update bolao.pools set status = $2::bolao.pool_status where slug = $1 returning slug, status::text", [o.pool, o.status]);
    if (!r.rows.length) throw new Error(`pool ${o.pool} inexistente`);
    return r.rows[0];
  },
  /** N inscrições sintéticas pela função real, como anon. Recusas do servidor voltam no resultado. */
  entradas: async (db, o) => {
    const pool = o.pool || "br2027", n = Math.min(Number(o.n || 5), 500), base = Number(o.inicio || 1);
    const clubes = clubesBr2027();
    const out = [];
    for (let i = base; i < base + n; i++) {
      const nn = String(i).padStart(2, "0");
      try {
        const r = await comoPapel(db, "anon", async (tx) => (await tx.query(
          "select public.submit_entry($1,$2,$3,$4::jsonb,$5,$6,$7) as r",
          [pool, `QA Staging ${nn}`, `qa${nn}@example.com`, JSON.stringify(palpites(clubes, i)), `Pagador QA ${nn}`, METODOS[i % 3], `staging-seed-${pool}-${i}`])).rows[0].r);
        out.push({ i, ...r });
      } catch (e) { out.push({ i, recusado: e.message, code: e.code }); }
    }
    return { pool, resultados: out };
  },
  pagamento: async (db, o) => comoPapel(db, "service_role", async (tx) =>
    (await tx.query("select public.op_pool2027_confirm_payment($1, $2::uuid, $3) as r", [o.pool, o.entryId, o.paid !== false])).rows[0].r),
  remove: async (db, o) => comoPapel(db, "service_role", async (tx) =>
    (await tx.query("select public.op_pool2027_remove_entry($1, $2::uuid) as r", [o.pool, o.entryId])).rows[0].r),
};

export async function aplicaCenario(db, o, ctx) {
  const f = CENARIOS[o.cenario];
  if (!f) throw new Error(`cenário desconhecido: ${o.cenario}`);
  return f(db, o, ctx);
}
