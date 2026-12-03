#!/usr/bin/env node
/**
 * cdb2027 — the JS engine (js/engine.js fed by the app's REAL js/config.js + js/data.js) must
 * reproduce scoring_fixtures.json exactly. audit_scoring.py checks the same fixture with an
 * independent Python engine: two engines, one expected answer (July 2026 lesson).
 *
 * Run: node bolao/cdb2027/scripts/test_scoring_parity.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { E, CONFIG, DATA } from "./scenario.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FX = JSON.parse(readFileSync(join(AQUI, "scoring_fixtures.json"), "utf8"));

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log(`  ✓ ${n}`); pass++; }
                         catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

console.log("\ncdb2027 — JS engine vs scoring_fixtures.json\n");

test("readLegs: every fixture shape (incl. CDB2026 production first + ghost second)", () => {
  FX.readLegs.forEach(c => {
    eq(E.readLegs(c.tie).map(r => [r.leg, r.match ? r.match.goalsHome ?? null : null, r.match ? r.match.goalsAway ?? null : null]), c.expect, JSON.stringify(c.tie));
  });
});

test("matchPoints: 10/5/1 table", () => {
  FX.matchPoints.forEach(([ph, pa, rh, ra, pts, type]) => {
    eq(E.matchPoints({ goalsHome: ph, goalsAway: pa }, { goalsHome: rh, goalsAway: ra }, CONFIG.scoring.match), { pts, type }, `${ph}x${pa} vs ${rh}x${ra}`);
  });
});

FX.cases.forEach(c => {
  test(`${c.name}: totals, exact, ranks`, () => {
    const ranked = E.rankEntries(c.state, DATA, CONFIG, c.state.entries);
    ranked.forEach(it => {
      eq(it.score.total, c.expected.totals[it.entry.id], `total ${it.entry.id}`);
      eq(it.score.exact, c.expected.exact[it.entry.id], `exact ${it.entry.id}`);
      eq(it.rank, c.expected.ranks[it.entry.id], `rank ${it.entry.id}`);
    });
  });
  test(`${c.name}: payouts (paid only, sumPositions) + podium`, () => {
    const po = E.payouts(c.state, DATA, CONFIG);
    eq(po.pot, c.expected.pot, "pot");
    eq(po.payouts.map(p => ({ id: p.id, place: p.place, amount: p.amount, tied: p.tied })), c.expected.payouts, "payouts");
    eq({ champion: po.champion, runnerUp: po.runnerUp }, c.expected.podium, "podium");
  });
});

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
