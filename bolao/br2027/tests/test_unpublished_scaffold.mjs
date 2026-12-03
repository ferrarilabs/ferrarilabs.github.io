/**
 * test_unpublished_scaffold.mjs — BR2027 v0.x: o esboço continua NÃO PUBLICADO e inerte.
 *
 * O BR2027 nasceu (2026-12-02) como cópia do BR2026 para "deixar engatilhado" o bolão de 2027.
 * Enquanto o Eduardo não aprovar regras e publicação (docs/bolao/2027_PLAN.md), nada neste app pode
 * falar com produção nem chegar a participante. Este gate prova isso pelo conteúdo dos arquivos:
 *
 *  1. robots noindex; nenhum outro app, nem o redirect de /bolao/, linka /bolao/br2027/;
 *  2. banco, e-mail (EmailJS), gateway ao vivo e "Reportar problema" DESLIGADOS no config;
 *  3. nenhum workflow do GitHub Actions menciona br2027 (sem cron, sem e-mail, sem snapshot);
 *  4. chaves de armazenamento do navegador não colidem com as do BR2026 (mesma origem);
 *  5. regras de dinheiro (taxa, prêmio, pontuação) idênticas às do BR2026 até a aprovação — uma
 *     mudança de regra para 2027 tem de vir com aprovação e com este teste atualizado junto;
 *  6. 20 clubes distintos em data.js;
 *  7. (2026-12-03) o pool `br2027` existe no banco (migração autorizada), mas `submit_entry` NÃO o
 *     aceita enquanto o app estiver despublicado: allowlist sem br2027 ⇔ database.enabled:false.
 *
 * Ao publicar (PR próprio, aprovado), este teste deve ser SUBSTITUÍDO pelas asserções do estado
 * publicado — nunca apagado em silêncio (ver CLAUDE.md, "Nunca enfraqueça um gate").
 *
 * Uso: node bolao/br2027/tests/test_unpublished_scaffold.mjs
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import { allowedPools, writerPools } from "../../../scripts/db/submit_entry_allowlist_state.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(AQUI, "..");
const REPO = join(APP_ROOT, "..", "..");
const ler = p => readFileSync(p, "utf8");

function carregar(arquivo, global) {
  const window = {};
  new Function("window", ler(arquivo))(window);
  return window[global];
}

let ok = 0;
function caso(nome, fn) {
  fn();
  ok++;
  console.log(`  ok  ${nome}`);
}

console.log("BR2027 — esboço não publicado e inerte");

const C27 = carregar(join(APP_ROOT, "js", "config.js"), "BR2027_CONFIG");
const C26 = carregar(join(REPO, "bolao", "br2026", "js", "config.js"), "BR2026_CONFIG");
const D27 = carregar(join(APP_ROOT, "js", "data.js"), "BR2027_DATA");
const HTML = ler(join(APP_ROOT, "index.html"));
const APP = ler(join(APP_ROOT, "js", "app.js"));

caso("index.html tem robots noindex,nofollow", () => {
  assert.match(HTML, /<meta name="robots" content="noindex,nofollow">/);
});

caso("nenhum outro app nem o redirect /bolao/ linka /bolao/br2027/", () => {
  const paginas = [
    "bolao/index.html", "bolao/br2026/index.html", "bolao/cdb2026/index.html",
    "bolao/copa2026/index.html", "index.html",
  ].map(p => join(REPO, p)).filter(existsSync);
  assert.ok(paginas.length >= 4, "páginas de referência não encontradas");
  for (const p of paginas) {
    assert.ok(!ler(p).includes("br2027"), `${p} menciona br2027 — esboço não publicado não pode ter link`);
  }
});

caso("siteVersion é v0.x (esboço)", () => {
  assert.match(C27.siteVersion, /^v0\.\d+$/);
});

caso("banco, e-mail, gateway ao vivo e Reportar problema DESLIGADOS", () => {
  assert.equal(C27.database.enabled, false, "database.enabled");
  assert.equal(C27.database.stateId, "br2027", "stateId não pode apontar para a linha do BR2026");
  assert.equal(C27.emailjs.enabled, false, "emailjs.enabled");
  assert.equal(C27.liveGateway.enabled, false, "liveGateway.enabled");
  assert.equal(C27.liveGateway.competition, "br2027");
  assert.equal(C27.reportProblem.enabled, false, "reportProblem.enabled");
  assert.equal(C27.espn.season, 2027);
});

caso("submit_entry não aceita br2027 enquanto o app estiver despublicado", () => {
  // O caminho de inscrição existe (20261203120300) e só ele escreve o br2027 — mas a allowlist
  // continua sem br2027. Ativar é migração própria, NA MESMA PR que liga database.enabled.
  assert.ok(writerPools().includes("br2027"), "o escritor normalizado do br2027 sumiu do submit_entry");
  assert.equal(C27.database.enabled, false);
  assert.ok(!allowedPools().includes("br2027"),
    "br2027 entrou na allowlist do submit_entry com o app ainda despublicado (database.enabled:false)");
});

caso("nenhum workflow do GitHub Actions menciona br2027", () => {
  const dir = join(REPO, ".github", "workflows");
  for (const f of readdirSync(dir)) {
    assert.ok(!/br2027/i.test(ler(join(dir, f))), `.github/workflows/${f} menciona br2027`);
  }
});

caso("chaves de armazenamento do navegador não colidem com as do BR2026", () => {
  assert.equal(C27.storeKey, "bolao_br2027_state");
  // Sem comentários: o texto histórico pode citar o BR2026; o código não pode usar as chaves dele.
  const codigo = APP.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/["'`](bolao_)?br2026_/.test(codigo), "app.js ainda usa uma chave br2026_*");
  assert.ok(!/\bBR2026_(CONFIG|DATA|I18N)\b/.test(codigo), "app.js ainda lê um global do BR2026");
});

caso("regras de dinheiro idênticas às do BR2026 até a aprovação do Eduardo", () => {
  assert.equal(C27.entryFee, C26.entryFee);
  assert.deepEqual(C27.prizes, C26.prizes);
  assert.deepEqual(C27.scoring, C26.scoring);
});

caso("20 clubes distintos em data.js", () => {
  assert.equal(D27.teams.length, 20);
  assert.equal(new Set(D27.teams).size, 20);
});

console.log(`\n${ok} casos OK`);
