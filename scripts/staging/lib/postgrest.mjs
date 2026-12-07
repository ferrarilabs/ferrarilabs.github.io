/**
 * Shim HTTP compatível com o PostgREST — SÓ as rotas que os apps usam hoje (levantamento com grep
 * em `bolao/*\/js/*.js`, `bolao/shared/**` e `bolao/loterias/**`, registrado no README):
 *
 *   POST /rest/v1/rpc/<fn>                     br2026/br2027 `submit_entry`; cdb2026 `cdb_my_entry`,
 *                                              `cdb_save_my_picks`; powerball `lottery_public_open_draws`
 *   GET  /rest/v1/<relação>?id=eq.X&select=... br2026/br2027/cdb2026 (`select=state`); copa2026 via
 *                                              supabase-js (`select=state,updated_at&id=eq.main`)
 *        + `in.(...)`, `order`, `limit`, `offset` (usados nas verificações de docs/bolao/2027_DB_MIGRATIONS.md)
 *
 * Tudo o que NÃO está acima é RECUSADO com 400/405/501 e `code: "STAGING_UNSUPPORTED"` — nunca
 * fingido. A execução é SQL de verdade no PGlite, dentro de uma transação com `set local role`
 * (anon ou service_role, conforme a chave) e `request.jwt.claims`, como o PostgREST faz.
 *
 * As funções puras (parse de filtro, mapa SQLSTATE→HTTP, resolução de sobrecarga) são exportadas e
 * testadas sem banco em `scripts/staging/test_staging_shim.mjs`.
 */

export const UNSUPPORTED = "STAGING_UNSUPPORTED";

/**
 * SQLSTATE → status HTTP, pela tabela publicada do PostgREST ("Errors" / "SQLSTATE codes").
 * 42501 depende de autenticação: 401 para anon, 403 para papel autenticado (service_role).
 */
export function statusDoSqlstate(code, autenticado) {
  if (!code) return 500;
  if (code === "42501") return autenticado ? 403 : 401;
  const exatos = { "23503": 409, "23505": 409, "25006": 405, "P0001": 400, "42883": 404, "42P01": 404, "42P17": 500 };
  if (exatos[code]) return exatos[code];
  const p2 = code.slice(0, 2);
  const prefixos = { "08": 503, "09": 500, "0L": 403, "0P": 403, "25": 500, "28": 403, "2D": 500, "38": 500, "39": 500,
    "3B": 500, "40": 500, "53": 503, "54": 500, "55": 500, "57": 500, "58": 500, "F0": 500, "HV": 500, "P0": 500, "XX": 500 };
  return prefixos[p2] ?? 400;
}

/** Corpo de erro no formato do PostgREST. */
export function corpoErro(code, message, details = null, hint = null) {
  return { code, details: details ?? null, hint: hint ?? null, message };
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Lista de valores de `in.(a,b,"c,d")` — aspas duplas protegem vírgula, `\"` escapa aspas. */
export function parseLista(txt) {
  if (!txt.startsWith("(") || !txt.endsWith(")")) throw new Error("in. exige (…)");
  const corpo = txt.slice(1, -1);
  const out = [];
  let i = 0, atual = "", aspas = false, teveAspas = false;
  while (i < corpo.length) {
    const c = corpo[i];
    if (aspas) {
      if (c === "\\" && i + 1 < corpo.length) { atual += corpo[i + 1]; i += 2; continue; }
      if (c === '"') { aspas = false; i++; continue; }
      atual += c; i++; continue;
    }
    if (c === '"') { aspas = true; teveAspas = true; i++; continue; }
    if (c === ",") { out.push(teveAspas ? atual : atual.trim()); atual = ""; teveAspas = false; i++; continue; }
    atual += c; i++;
  }
  if (aspas) throw new Error("aspas não fechadas em in.(…)");
  if (corpo.length) out.push(teveAspas ? atual : atual.trim());
  return out;
}

const OPS = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };

/**
 * Converte a query string de um GET de relação em {select, filtros, order, limit, offset}.
 * Lança Error com `.unsupported = true` para qualquer recurso que o shim não emula.
 */
export function parseLeitura(searchParams) {
  const nao = (m) => Object.assign(new Error(m), { unsupported: true });
  const r = { select: null, filtros: [], order: [], limit: null, offset: null };
  for (const [k, v] of searchParams) {
    if (k === "select") {
      if (v === "*" || v === "") { r.select = null; continue; }
      const cols = v.split(",").map((s) => s.trim());
      for (const c of cols) if (!IDENT.test(c)) throw nao(`select com recurso não emulado: "${c}" (alias, cast, embed ou caminho JSON)`);
      r.select = cols;
    } else if (k === "order") {
      for (const parte of v.split(",")) {
        const [col, ...mods] = parte.split(".");
        if (!IDENT.test(col)) throw nao(`order com recurso não emulado: "${parte}"`);
        let dir = "asc", nulls = null;
        for (const m of mods) {
          if (m === "asc" || m === "desc") dir = m;
          else if (m === "nullsfirst" || m === "nullslast") nulls = m === "nullsfirst" ? "first" : "last";
          else throw nao(`modificador de order desconhecido: "${m}"`);
        }
        r.order.push({ col, dir, nulls });
      }
    } else if (k === "limit" || k === "offset") {
      if (!/^\d+$/.test(v)) throw nao(`${k} precisa ser inteiro ≥ 0`);
      r[k] = Number(v);
    } else if (["and", "or", "not", "on_conflict", "columns"].includes(k)) {
      throw nao(`parâmetro "${k}" não emulado`);
    } else {
      if (!IDENT.test(k)) throw nao(`filtro em coluna com recurso não emulado: "${k}"`);
      const ponto = v.indexOf(".");
      const op = ponto < 0 ? v : v.slice(0, ponto);
      const val = ponto < 0 ? "" : v.slice(ponto + 1);
      if (OPS[op]) r.filtros.push({ col: k, op, valores: [val] });
      else if (op === "in") r.filtros.push({ col: k, op, valores: parseLista(val) });
      else if (op === "is") {
        if (!["null", "true", "false"].includes(val.toLowerCase())) throw nao(`is.${val} não emulado (só null/true/false)`);
        r.filtros.push({ col: k, op, valores: [val.toLowerCase()] });
      } else throw nao(`operador "${op}" não emulado (só eq, neq, gt, gte, lt, lte, in, is)`);
    }
  }
  return r;
}

const q = (id) => `"${id.replace(/"/g, '""')}"`;

/** Monta o SQL parametrizado da leitura (colunas já validadas contra o catálogo pelo chamador). */
export function sqlLeitura(rel, p) {
  const params = [];
  const ph = (v) => { params.push(v); return `$${params.length}`; };
  const cols = p.select ? p.select.map(q).join(", ") : "*";
  const where = p.filtros.map((f) => {
    if (f.op === "in") return f.valores.length ? `${q(f.col)} in (${f.valores.map(ph).join(", ")})` : "false";
    if (f.op === "is") return `${q(f.col)} is ${f.valores[0] === "null" ? "null" : f.valores[0]}`;
    return `${q(f.col)} ${OPS[f.op]} ${ph(f.valores[0])}`;
  });
  let sql = `select ${cols} from public.${q(rel)}`;
  if (where.length) sql += ` where ${where.join(" and ")}`;
  if (p.order.length) sql += " order by " + p.order.map((o) => `${q(o.col)} ${o.dir}${o.nulls ? ` nulls ${o.nulls}` : ""}`).join(", ");
  if (p.limit !== null) sql += ` limit ${p.limit}`;
  if (p.offset !== null) sql += ` offset ${p.offset}`;
  return { sql: `select coalesce(json_agg(_t), '[]')::text as body, count(*)::int as n from (${sql}) _t`, params };
}

/**
 * Escolhe a sobrecarga como o PostgREST: as chaves do corpo têm de ser parâmetros nomeados da
 * função, e todo parâmetro sem DEFAULT tem de estar presente. 0 → PGRST202; >1 → PGRST203.
 * `candidatas`: [{oid, args:[{nome,tipo}], nDefaults, retset, rettipo, composto}]
 */
export function escolheSobrecarga(candidatas, chaves) {
  const ok = candidatas.filter((c) => {
    const nomes = c.args.map((a) => a.nome);
    if (nomes.some((n) => !n)) return false;
    const obrigatorios = nomes.slice(0, nomes.length - c.nDefaults);
    return chaves.every((k) => nomes.includes(k)) && obrigatorios.every((n) => chaves.includes(n));
  });
  return ok;
}

/** SQL da chamada: argumentos nomeados extraídos do JSON com json_to_record, como o PostgREST. */
export function sqlChamada(fn, cand, chaves) {
  const usados = cand.args.filter((a) => chaves.includes(a.nome));
  const rec = usados.length ? usados.map((a) => `${q(a.nome)} ${a.tipo}`).join(", ") : null;
  const chamada = `public.${q(fn)}(${usados.map((a) => `${q(a.nome)} := _a.${q(a.nome)}`).join(", ")})`;
  const de = rec ? ` from json_to_record($1::json) as _a(${rec})` : "";
  if (cand.retset || cand.composto) {
    const fonte = rec ? `json_to_record($1::json) as _a(${rec}), lateral ${chamada} _r` : `${chamada} _r`;
    return { sql: `select coalesce(json_agg(_r), '[]')::text as body from ${fonte}`, usaParam: !!rec, forma: "linhas" };
  }
  return { sql: `select to_json(${chamada})::text as body${de}`, usaParam: !!rec, forma: cand.rettipo === "void" ? "void" : "escalar" };
}

/** Papel a partir da chave. Só existem dois: anon e service_role. */
export function papelDaChave(chave, chaves) {
  if (!chave) return { erro: corpoErro("PGRST301", "No API key found in request", null, "No `apikey` request header or url param was found.") };
  if (chave === chaves.service) return { papel: "service_role" };
  if (chave === chaves.anon || /^sb_publishable_[A-Za-z0-9_-]+$/.test(chave)) return { papel: "anon" };
  return { erro: corpoErro("PGRST301", "Invalid API key", null, "Double check your Supabase `anon` or `service_role` API key.") };
}

/**
 * Cria o handler. `getDb()` devolve o PGlite atual (o reset troca a instância).
 * Retorna `async (req, res, url, corpoTexto) => boolean` (true se tratou).
 */
export function criaShim({ getDb, chaves, registra = () => {} }) {
  const envia = (res, status, obj, extra = {}) => {
    const body = obj === undefined ? "" : (typeof obj === "string" ? obj : JSON.stringify(obj));
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", ...extra });
    res.end(body);
  };

  async function comPapel(papel, fn) {
    const db = getDb();
    return db.transaction(async (tx) => {
      await tx.exec(`set local role ${papel}`);
      await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.method', $2, true)",
        [JSON.stringify({ role: papel }), "POST"]);
      return fn(tx);
    });
  }

  function erroSql(res, e, papel) {
    const code = e.code || "XX000";
    envia(res, statusDoSqlstate(code, papel !== "anon"), corpoErro(code, e.message, e.detail, e.hint));
  }

  return async function trata(req, res, url, corpoTexto) {
    if (url.pathname.startsWith("/functions/v1/")) {
      envia(res, 501, corpoErro(UNSUPPORTED, `Edge Function ${url.pathname} não é emulada no staging`, null,
        "O app deve cair no snapshot commitado (liveGateway). Ver scripts/staging/README.md."));
      return true;
    }
    if (!url.pathname.startsWith("/rest/v1/")) return false;
    if (req.method === "OPTIONS") {
      res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, authorization, content-type, accept, prefer, accept-profile, content-profile, x-client-info",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS" });
      res.end();
      return true;
    }
    const auth = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const k = papelDaChave(req.headers.apikey || url.searchParams.get("apikey") || auth, chaves);
    if (k.erro) { envia(res, 401, k.erro); registra({ rota: url.pathname, status: 401 }); return true; }
    const papel = k.papel;
    for (const h of ["accept-profile", "content-profile"]) {
      if (req.headers[h] && req.headers[h] !== "public") {
        envia(res, 406, corpoErro(UNSUPPORTED, `perfil de schema "${req.headers[h]}" não emulado (só public)`)); return true;
      }
    }
    const resto = url.pathname.slice("/rest/v1/".length);

    // ── RPC ────────────────────────────────────────────────────────────────────────────────
    if (resto.startsWith("rpc/")) {
      const fn = decodeURIComponent(resto.slice(4));
      if (req.method !== "POST") {
        envia(res, 405, corpoErro(UNSUPPORTED, `RPC via ${req.method} não emulada (os apps só usam POST)`)); return true;
      }
      if (!IDENT.test(fn)) { envia(res, 404, corpoErro("PGRST202", `Could not find the function public.${fn} in the schema cache`)); return true; }
      let corpo;
      try { corpo = corpoTexto.trim() ? JSON.parse(corpoTexto) : {}; }
      catch { envia(res, 400, corpoErro("PGRST102", "Empty or invalid json")); return true; }
      if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) {
        envia(res, 400, corpoErro(UNSUPPORTED, "corpo de RPC precisa ser objeto JSON (array/escalar não emulado)")); return true;
      }
      const chavesCorpo = Object.keys(corpo);
      const cands = (await getDb().query(`
        select p.oid::int as oid, p.proretset as retset, p.pronargdefaults as ndef,
               coalesce(p.proargnames, '{}') as nomes, p.proargmodes::text[] as modos,
               (select array_agg(format_type(t, null) order by i) from unnest(p.proargtypes) with ordinality u(t, i)) as tipos,
               format_type(p.prorettype, null) as rettipo, ty.typtype in ('c') or p.prorettype = 'record'::regtype as composto
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type ty on ty.oid = p.prorettype
         where n.nspname = 'public' and p.proname = $1 and p.prokind = 'f'`, [fn])).rows.map((r) => {
        const modos = r.modos || [];
        const nomesIn = r.nomes.filter((_, i) => !modos.length || ["i", "b", "v"].includes(modos[i]));
        return { oid: r.oid, retset: r.retset, composto: r.composto, rettipo: r.rettipo, nDefaults: r.ndef,
          args: (r.tipos || []).map((t, i) => ({ nome: nomesIn[i], tipo: t })) };
      });
      const ok = escolheSobrecarga(cands, chavesCorpo);
      if (ok.length === 0) {
        envia(res, 404, corpoErro("PGRST202", `Could not find the function public.${fn}(${chavesCorpo.join(", ")}) in the schema cache`,
          `Searched for the function public.${fn} with parameters ${chavesCorpo.join(", ") || "(none)"} or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.`, null));
        registra({ rota: `rpc/${fn}`, papel, status: 404 }); return true;
      }
      if (ok.length > 1) { envia(res, 300, corpoErro("PGRST203", `Could not choose the best candidate function between overloads of public.${fn}`)); return true; }
      const { sql, usaParam, forma } = sqlChamada(fn, ok[0], chavesCorpo);
      try {
        const body = await comPapel(papel, async (tx) => (await tx.query(sql, usaParam ? [JSON.stringify(corpo)] : [])).rows[0]?.body);
        registra({ rota: `rpc/${fn}`, papel, status: forma === "void" ? 204 : 200 });
        if (forma === "void") { res.writeHead(204, { "Access-Control-Allow-Origin": "*" }); res.end(); }
        else envia(res, 200, body ?? "null");
      } catch (e) {
        registra({ rota: `rpc/${fn}`, papel, status: statusDoSqlstate(e.code, papel !== "anon"), erro: e.message });
        erroSql(res, e, papel);
      }
      return true;
    }

    // ── LEITURA DE RELAÇÃO ─────────────────────────────────────────────────────────────────
    const rel = decodeURIComponent(resto);
    if (req.method !== "GET" && req.method !== "HEAD") {
      envia(res, 405, corpoErro(UNSUPPORTED, `${req.method} em /rest/v1/${rel} não emulado: nenhum app grava em tabela (N22 — só RPC)`)); return true;
    }
    if (!IDENT.test(rel)) { envia(res, 404, corpoErro("PGRST205", `Could not find the table 'public.${rel}' in the schema cache`)); return true; }
    let p;
    try { p = parseLeitura(url.searchParams); }
    catch (e) { envia(res, 400, corpoErro(e.unsupported ? UNSUPPORTED : "PGRST100", e.message)); return true; }
    const colsRel = (await getDb().query(`
      select a.attname as c from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname = $1 and c.relkind in ('r','v','m','f','p') and a.attnum > 0 and not a.attisdropped`, [rel])).rows.map((r) => r.c);
    if (colsRel.length === 0) {
      envia(res, 404, corpoErro("PGRST205", `Could not find the table 'public.${rel}' in the schema cache`)); registra({ rota: rel, papel, status: 404 }); return true;
    }
    const usadas = [...(p.select || []), ...p.filtros.map((f) => f.col), ...p.order.map((o) => o.col)];
    const falta = usadas.find((c) => !colsRel.includes(c));
    if (falta) { envia(res, 400, corpoErro("42703", `column ${rel}.${falta} does not exist`)); return true; }
    const { sql, params } = sqlLeitura(rel, p);
    try {
      const row = await comPapel(papel, async (tx) => (await tx.query(sql, params)).rows[0]);
      const objeto = /application\/vnd\.pgrst\.object\+json/.test(req.headers.accept || "");
      registra({ rota: rel, papel, status: 200, linhas: row.n });
      if (objeto) {
        if (row.n !== 1) { envia(res, 406, corpoErro("PGRST116", "JSON object requested, multiple (or no) rows returned", `The result contains ${row.n} rows`)); return true; }
        envia(res, 200, JSON.stringify(JSON.parse(row.body)[0]));
        return true;
      }
      const range = row.n ? `${p.offset ?? 0}-${(p.offset ?? 0) + row.n - 1}/*` : "*/*";
      envia(res, 200, req.method === "HEAD" ? undefined : row.body, { "Content-Range": range });
    } catch (e) {
      registra({ rota: rel, papel, status: statusDoSqlstate(e.code, papel !== "anon"), erro: e.message });
      erroSql(res, e, papel);
    }
    return true;
  };
}
