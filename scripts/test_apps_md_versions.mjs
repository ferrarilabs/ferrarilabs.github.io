#!/usr/bin/env node
/**
 * docs/bolao/APPS.md × siteVersion — a tabela de versões não pode divergir do código.
 *
 * A fonte da versão é `siteVersion` em `bolao/<app>/js/config.js`; APPS.md é o retrato que humanos
 * e agentes leem para saber "que versão está no ar". Ele ficou desatualizado mais de uma vez (C4,
 * 2026-12-07), e uma versão errada ali leva a conferir deploy contra o número errado.
 *
 * Reprova quando: um app com `siteVersion` não tem linha na tabela; uma linha aponta para pasta sem
 * config; a versão da linha difere do `siteVersion`. Autoteste: as mesmas regras rodam sobre
 * tabelas adulteradas e TÊM de reprovar (o gate prova que morde).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APPS_MD = join(ROOT, "docs", "bolao", "APPS.md");

export function siteVersions(root = ROOT) {
  const out = {};
  for (const app of readdirSync(join(root, "bolao")).sort()) {
    const cfg = join(root, "bolao", app, "js", "config.js");
    if (!existsSync(cfg)) continue;
    const m = readFileSync(cfg, "utf8").match(/siteVersion:\s*"([^"]+)"/);
    if (m) out[app] = m[1];
  }
  return out;
}

// Linhas da tabela principal: | Nome | `bolao/<app>/` | <versão> | ...
export function tableVersions(md) {
  const out = {};
  for (const line of md.split("\n")) {
    const m = line.match(/^\|[^|]*\|\s*`bolao\/([a-z0-9]+)\/`\s*\|\s*([^|]+?)\s*\|/);
    if (!m) continue;
    if (out[m[1]] !== undefined) out[m[1]] = { duplicate: true };
    else out[m[1]] = m[2];
  }
  return out;
}

export function problems(md, versions) {
  const rows = tableVersions(md), errs = [];
  for (const [app, v] of Object.entries(versions)) {
    if (!(app in rows)) errs.push(`bolao/${app}: siteVersion ${v} sem linha em APPS.md`);
    else if (typeof rows[app] === "object") errs.push(`bolao/${app}: linha duplicada em APPS.md`);
    else if (rows[app] !== v) errs.push(`bolao/${app}: APPS.md diz ${rows[app]}, js/config.js diz ${v}`);
  }
  for (const app of Object.keys(rows)) if (!(app in versions)) errs.push(`APPS.md lista bolao/${app}/, que não tem siteVersion`);
  return errs;
}

let fail = 0;
const ok = (c, m) => { console.log(`  ${c ? "✓" : "✗"} ${m}`); if (!c) fail++; };
console.log("APPS.md × siteVersion");

const md = readFileSync(APPS_MD, "utf8");
const versions = siteVersions();
ok(Object.keys(versions).length >= 7, `${Object.keys(versions).length} apps com siteVersion encontrados`);
const real = problems(md, versions);
ok(real.length === 0, real.length ? `divergências:\n      ${real.join("\n      ")}` : "cada app tem sua linha e a versão bate");

// Autoteste: adulterações que o gate tem de pegar.
const [first, v0] = Object.entries(versions)[0];
const bump = md.replace(new RegExp("(`bolao/" + first + "/`\\s*\\|\\s*)" + v0.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "$1v0.0-errada");
ok(bump !== md && problems(bump, versions).length === 1, "autoteste: versão divergente reprova");
const dropped = md.split("\n").filter(l => !l.includes("`bolao/" + first + "/`")).join("\n");
ok(problems(dropped, versions).some(e => e.includes("sem linha")), "autoteste: app sem linha reprova");
ok(problems(md, { ...versions, fantasma2099: "v1" }).some(e => e.includes("fantasma2099")), "autoteste: app novo sem linha reprova");
ok(problems(md + "\n| X | `bolao/naoexiste/` | v1 | - | - |\n", versions).some(e => e.includes("naoexiste")), "autoteste: linha órfã reprova");

console.log(fail ? `\n✗ ${fail} falha(s)` : "\n✓ APPS.md em dia com o código");
process.exit(fail ? 1 : 0);
