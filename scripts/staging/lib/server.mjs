/**
 * Processo único do staging: estático do repositório + shim PostgREST + endpoints `/__staging/*`.
 *
 * Uma origem só (`http://127.0.0.1:<porta>`) de propósito: os apps declaram
 * `connect-src 'self' …` no CSP, então o shim na MESMA origem funciona sem alterar o CSP — o que
 * mantém o CSP servido idêntico ao de produção. Escuta só em 127.0.0.1.
 */

import { createServer } from "node:http";
import { createConnection } from "node:net";
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs";
import { join, normalize, extname, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { RAIZ, OUT, constroi } from "./db.mjs";
import { criaShim } from "./postgrest.mjs";
import { reescreveConfig, reescreveHtml, chaveDeOverride } from "./rewrite.mjs";
import { aplicaCenario, CENARIOS } from "./seed.mjs";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".xml": "application/xml" };

/** Caminhos nunca servidos (estado local/segredos de ferramenta). */
const BLOQUEADOS = [/^\/\.git(\/|$)/, /^\/staging-out(\/|$)/, /^\/node_modules(\/|$)/, /^\/supabase\/\.temp(\/|$)/, /^\/\.claude(\/|$)/];

function portaOcupada(port) {
  return new Promise((resolve) => {
    const s = createConnection({ host: "127.0.0.1", port });
    const fim = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(500); s.once("connect", () => fim(true)); s.once("timeout", () => fim(false)); s.once("error", () => fim(false));
  });
}

/**
 * @param {object} o
 * @param {number} o.port
 * @param {string} [o.ref]          ref git de onde ler a DDL (default: árvore de trabalho)
 * @param {Object<string,string[]>} [o.habilitar]  { br2027: ["database"], ... } — ver reescreveConfig
 * @param {boolean} [o.permitirEscrita]  boot.js grava o override de escrita do app (sessionStorage)
 */
export async function sobe({ port, ref, habilitar = {}, permitirEscrita = false, log = console.log } = {}) {
  if (await portaOcupada(port)) {
    throw new Error(`porta ${port} JÁ ESTÁ EM USO — recusando (o navegador falaria com outro servidor). lsof -nP -iTCP:${port} -sTCP:LISTEN`);
  }
  mkdirSync(join(OUT, "emails"), { recursive: true });
  const chaves = { anon: "staging-anon-" + randomBytes(12).toString("hex"), service: "staging-service-" + randomBytes(24).toString("hex") };
  writeFileSync(join(OUT, "keys.json"), JSON.stringify({ ...chaves, nota: "chaves LOCAIS do staging; só valem neste processo" }, null, 2));

  let estado = await constroi({ ref, log });
  let relogio = { offsetMs: null };            // null = relógio real
  const chamadas = [];                         // log das rotas do shim (sem corpo)
  const emails = [];
  const getDb = () => estado.db;
  const shim = criaShim({ getDb, chaves, registra: (r) => chamadas.push({ em: new Date().toISOString(), ...r }) });

  const json = (res, status, obj) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj, null, 2)); };

  async function funcoesComRelogioDoServidor() {
    return (await estado.db.query(`
      select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public','bolao') and p.prokind = 'f'
         and p.prosrc ~* '(now\\(\\)|current_timestamp|clock_timestamp|statement_timestamp|transaction_timestamp|localtimestamp)'
         and p.prosrc ~* '(cutoff|prazo|deadline)'
       order by 1`)).rows.map((r) => r.fn);
  }

  function bootJs(pathname) {
    const app = /^\/bolao\/([a-z0-9]+)\//.exec(pathname)?.[1] ?? null;
    let chave = null;
    if (app && permitirEscrita && existsSync(join(RAIZ, "bolao", app, "js/app.js"))) chave = chaveDeOverride(readFileSync(join(RAIZ, "bolao", app, "js/app.js"), "utf8"));
    return `/* staging: boot (relógio controlável + override de escrita). NÃO existe em produção. */
(function () {
  var RealDate = Date, offset = ${JSON.stringify(relogio.offsetMs)};
  try {
    var q = new URLSearchParams(location.search).get("staging_now");
    if (q) { var t = RealDate.parse(q); if (!isNaN(t)) offset = t - RealDate.now(); else console.warn("[staging] staging_now inválido:", q); }
  } catch (e) { console.warn("[staging] staging_now ilegível", e); }
  if (offset !== null) {
    var agora = function () { return RealDate.now() + offset; };
    var D = function () {
      if (!new.target) return new RealDate(agora()).toString();
      return arguments.length ? Reflect.construct(RealDate, arguments) : new RealDate(agora());
    };
    D.prototype = RealDate.prototype; D.now = agora; D.parse = RealDate.parse; D.UTC = RealDate.UTC;
    window.Date = D;
    window.__STAGING_CLOCK__ = { offsetMs: offset, agora: function () { return new RealDate(agora()).toISOString(); } };
    console.info("[staging] relógio deslocado: agora =", new RealDate(agora()).toISOString());
  }
  ${chave ? `try { sessionStorage.setItem(${JSON.stringify(chave)}, "I UNDERSTAND"); console.warn("[staging] override de escrita ${chave} ativo — o config.js servido aponta para o shim local"); } catch (e) { console.warn("[staging] sessionStorage indisponível", e); }` : ""}
})();
`;
  }

  const EMAILJS_STUB = `/* staging: substitui @emailjs/browser. NÃO envia nada: grava o pedido em staging-out/emails/. */
(function () {
  function grava(tipo, a) {
    return fetch("/__staging/emails", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ origem: "emailjs-browser-stub", tipo: tipo, serviceId: a[0], templateId: a[1], params: a[2],
        temPublicKey: !!(a[3] && (a[3].publicKey || typeof a[3] === "string")), pagina: location.pathname }) })
      .then(function () { return { status: 200, text: "OK (staging: capturado, não enviado)" }; });
  }
  window.emailjs = { init: function () {}, send: function () { return grava("send", arguments); },
    sendForm: function () { return Promise.reject(new Error("staging: emailjs.sendForm não emulado")); } };
})();
`;

  function lerCorpo(req) {
    return new Promise((resolve, reject) => {
      const partes = []; let tam = 0;
      req.on("data", (c) => { tam += c.length; if (tam > 2_000_000) { reject(new Error("corpo grande demais")); req.destroy(); } else partes.push(c); });
      req.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
      req.on("error", reject);
    });
  }

  function gravaEmail(obj) {
    const n = String(emails.length + 1).padStart(4, "0");
    const arq = join(OUT, "emails", `${new Date().toISOString().replace(/[:.]/g, "-")}-${n}.json`);
    writeFileSync(arq, JSON.stringify({ capturadoEm: new Date().toISOString(), ...obj }, null, 2));
    emails.push(arq);
    return arq;
  }

  async function admin(req, res, url, corpo) {
    const rota = url.pathname.slice("/__staging/".length);
    if (rota === "boot.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }); res.end(bootJs(url.searchParams.get("p") || new URL(req.headers.referer || "http://x/").pathname)); return; }
    if (rota === "emailjs-stub.js") { res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" }); res.end(EMAILJS_STUB); return; }
    if (rota === "status") {
      return json(res, 200, { ddl: { arvore: estado.relatorio.arvore, arquivos: estado.relatorio.arquivos.length,
        falhas: estado.relatorio.falhas, toleradosAdotados: estado.relatorio.toleradosAdotados },
        relogio, habilitar, permitirEscrita, emailsCapturados: emails.length, chamadasShim: chamadas.length });
    }
    if (rota === "keys") return json(res, 200, chaves);
    if (rota === "calls") return json(res, 200, chamadas);
    if (rota === "emails") {
      if (req.method === "POST") { let o; try { o = JSON.parse(corpo); } catch { return json(res, 400, { erro: "JSON inválido" }); } return json(res, 200, { gravado: gravaEmail(o) }); }
      return json(res, 200, emails.map((f) => JSON.parse(readFileSync(f, "utf8"))));
    }
    if (rota === "clock") {
      if (req.method === "POST") {
        let o; try { o = corpo.trim() ? JSON.parse(corpo) : {}; } catch { return json(res, 400, { erro: "JSON inválido" }); }
        if (o.now === null || o.now === "real") relogio = { offsetMs: null };
        else { const t = Date.parse(o.now); if (Number.isNaN(t)) return json(res, 400, { erro: "now precisa ser ISO-8601 ou null" }); relogio = { offsetMs: t - Date.now(), definidoPara: o.now }; }
      }
      return json(res, 200, {
        navegador: relogio.offsetMs === null ? "relógio real" : new Date(Date.now() + relogio.offsetMs).toISOString(),
        sql: (await estado.db.query("select now()::text as t")).rows[0].t + " (relógio REAL — now() do PostgreSQL não é trocável)",
        aviso: "O relógio falso vale só no navegador (boot.js, a partir da próxima carga de página). Prazos checados no SERVIDOR usam now(): para simular a passagem do tempo lá, mova entry_cutoff_at com o cenário 'prazo' do seed.",
        funcoesQueCitamPrazoENow_heuristica: await funcoesComRelogioDoServidor(),
      });
    }
    if (rota === "reset" && req.method === "POST") {
      const velho = estado.db;
      estado = await constroi({ ref, log });
      await velho.close().catch(() => {});
      chamadas.length = 0;
      return json(res, 200, { ok: true, ddl: estado.relatorio.arvore, falhas: estado.relatorio.falhas.length });
    }
    if (rota === "seed" && req.method === "POST") {
      let o; try { o = JSON.parse(corpo || "{}"); } catch { return json(res, 400, { erro: "JSON inválido" }); }
      try { return json(res, 200, await aplicaCenario(estado.db, o, { root: estado.relatorio.root })); }
      catch (e) { return json(res, 400, { erro: e.message, code: e.code ?? null, cenarios: Object.keys(CENARIOS) }); }
    }
    if (rota === "sql" && req.method === "POST") {
      // Leitura/escrita direta como superusuário DO BANCO EFÊMERO, para conferência no QA.
      let o; try { o = JSON.parse(corpo); } catch { return json(res, 400, { erro: "JSON inválido" }); }
      try { const r = await estado.db.query(o.sql, o.params || []); return json(res, 200, { rows: r.rows }); }
      catch (e) { return json(res, 400, { erro: e.message, code: e.code ?? null }); }
    }
    return json(res, 404, { erro: `rota /__staging/${rota} inexistente`, rotas: ["status", "keys", "calls", "emails", "clock", "reset", "seed", "sql", "boot.js", "emailjs-stub.js"] });
  }

  function estatico(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    if (BLOQUEADOS.some((re) => re.test(p))) { res.writeHead(403); res.end("bloqueado no staging"); return; }
    let arq = normalize(join(RAIZ, p));
    if (arq !== RAIZ && !arq.startsWith(RAIZ + sep)) { res.writeHead(403); res.end("fora do repositório"); return; }
    if (existsSync(arq) && statSync(arq).isDirectory()) {
      if (!p.endsWith("/")) { res.writeHead(301, { Location: p + "/" + url.search }); res.end(); return; }
      arq = join(arq, "index.html");
    }
    if (!existsSync(arq) || !statSync(arq).isFile()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); res.end("404"); return; }
    let corpo = readFileSync(arq);
    const ext = extname(arq).toLowerCase();
    const trocas = [];
    const origem = `http://${req.headers.host}`;
    try {
      if (ext === ".html") {
        const r = reescreveHtml(corpo.toString("utf8"));
        corpo = r.texto.replace('/__staging/boot.js"', `/__staging/boot.js?p=${encodeURIComponent(p)}"`);
        trocas.push(...r.trocas);
      }
      if (/\/js\/config\.js$/.test(arq)) {
        const app = /bolao\/(?:loterias\/)?([a-z0-9]+)\/js\/config\.js$/.exec(arq)?.[1];
        const r = reescreveConfig(corpo.toString("utf8"), origem, habilitar[app] || []);
        corpo = r.texto; trocas.push(...r.trocas);
      }
    } catch (e) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }); res.end(`staging recusou servir ${p}: ${e.message}`); log(`ERRO ${p}: ${e.message}`); return;
    }
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-store",
      ...(trocas.length ? { "X-Staging-Rewritten": trocas.join(",") } : {}) });
    res.end(req.method === "HEAD" ? undefined : corpo);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
    try {
      const corpo = req.method === "POST" ? await lerCorpo(req) : "";
      if (url.pathname.startsWith("/__staging/")) return await admin(req, res, url, corpo);
      if (await shim(req, res, url, corpo)) return;
      if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); res.end(); return; }
      estatico(req, res, url);
    } catch (e) {
      log(`ERRO ${req.method} ${url.pathname}: ${e.stack || e.message}`);
      if (!res.headersSent) json(res, 500, { erro: e.message });
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${port}`;
  return {
    base, chaves, server,
    get db() { return estado.db; },
    get relatorio() { return estado.relatorio; },
    emails: () => readdirSync(join(OUT, "emails")),
    fecha: async () => { await new Promise((r) => server.close(r)); await estado.db.close().catch(() => {}); },
  };
}
