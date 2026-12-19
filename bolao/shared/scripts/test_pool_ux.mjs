#!/usr/bin/env node
/**
 * test_pool_ux.mjs — bolao/shared/js/pool_ux.js (componentes de UX do revamp 2027).
 *
 * Prova, sem navegador, as partes que decidem o que o participante lê:
 *   A1  selo de status (precedência, "fecha em" nas últimas 48 h, sem prazo = "Em breve");
 *   A2  prazo absoluto em ET e no fuso do aparelho, com o evento que o define;
 *   G1  "Atualizado há X min" e o estado vazio honesto (sem dado = não finge frescor);
 *   G2  tag `?v=` lida da página, aviso só quando ela muda, falha de rede silenciosa;
 *   D2  "por que X pontos": linhas por categoria com os valores do config e soma conferida com
 *       o `pts` do motor — se não bater, mostra só o total (nunca inventa motivo);
 *   F1  critério que separou cada empate em pontos;
 *   F2  70/20/10 do pote;
 *   H1  distribuição dos palpites (vitória/empate/derrota e placares mais comuns);
 *   E1  campeão/vice vivo/eliminado/garantido;
 *   J2  entradas do mesmo e-mail (sem diferenciar maiúsculas/espaços);
 *   D3  nota de placar do mata-mata honesta enquanto o regulamento 2027 não sai;
 *   i18n: toda chave existe nos três idiomas.
 * E a fiação: cada app 2027 carrega pool_ux.js e season2027.css e os declara no cache-bust; os
 * apps de 2026 não carregam nenhum dos dois.
 *
 * Uso: node bolao/shared/scripts/test_pool_ux.mjs
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SRC = readFileSync(join(ROOT, "bolao/shared/js/pool_ux.js"), "utf8");

let pass = 0, fail = 0;
const test = async (n, f) => { try { await f(); console.log(`  ✓ ${n}`); pass++; }
                               catch (e) { console.log(`  ✗ ${n}\n      ${e.message}`); fail++; } };
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);

function load(globals = {}) {
  const ctx = vm.createContext({ Intl, Date, String, Math, Number, JSON, Object, Array, Promise, Set,
    setInterval: () => 0, clearInterval: () => {}, ...globals });
  vm.runInContext(SRC, ctx);
  return ctx.BOLAO_UX;
}
const UX = load();
const H = 3600e3;

console.log("A1 — selo de status");
await test("sem prazo = Em breve; antes de abrir = Em breve", () => {
  eq(UX.status({ cutoffMs: NaN }), "soon", "NaN");
  eq(UX.status({}), "soon", "vazio");
  eq(UX.status({ nowMs: 0, opensMs: 10, cutoffMs: 100 * H }), "soon", "antes de abrir");
});
await test("aberto, fecha em (≤48 h), fechado, em andamento, encerrado", () => {
  eq(UX.status({ nowMs: 0, cutoffMs: 72 * H }), "open", "72 h antes");
  eq(UX.status({ nowMs: 0, cutoffMs: 48 * H }), "closing", "48 h antes");
  eq(UX.status({ nowMs: 0, cutoffMs: 1 }), "closing", "1 ms antes");
  eq(UX.status({ nowMs: 5, cutoffMs: 5 }), "closed", "no instante do prazo já fechou (mesma regra do servidor)");
  eq(UX.status({ nowMs: 6, cutoffMs: 5, started: true }), "live", "passou o prazo e começou");
  eq(UX.status({ nowMs: 0, cutoffMs: 72 * H, live: true }), "live", "live tem precedência");
  eq(UX.status({ nowMs: 0, cutoffMs: 72 * H, live: true, finished: true }), "final", "encerrado tem precedência");
});
await test("rótulos nos três idiomas, com a contagem no 'fecha em'", () => {
  eq(UX.statusLabel("closing", "pt-BR", { leftMs: 5 * H + 20 * 60e3 }), "Fecha em 5h 20min", "pt");
  eq(UX.statusLabel("open", "es"), "Inscripciones abiertas", "es");
  eq(UX.statusLabel("final", "en-US"), "Finished", "en");
  eq(UX.countdown(2 * 24 * H + 3 * H + 5 * 60e3, "pt-BR"), "2d 03h 05min", "dias");
  eq(UX.countdown(30e3, "pt-BR"), "menos de 1 min", "<1 min");
});

console.log("A2 — prazo absoluto");
// sáb 04/07/2026 16:00 UTC = 12:00 ET (EDT) = 13:00 em São Paulo.
const CUT = Date.UTC(2026, 6, 4, 16, 0);
await test("ET + evento + fuso do aparelho diferente", () => {
  const d = UX.deadline(CUT, "pt-BR", { nowMs: CUT - H, event: "1h antes de CAN×MAR", deviceTz: "America/Sao_Paulo" });
  eq(d.main, "Fecha sáb 04/07 12:00 ET (1h antes de CAN×MAR)", "linha ET");
  eq(d.local, "No seu fuso (Sao Paulo): sáb 04/07 13:00", "linha local");
});
await test("aparelho já em ET: sem linha local; depois do prazo diz 'Fechou'", () => {
  const d = UX.deadline(CUT, "pt-BR", { nowMs: CUT + 1, deviceTz: "America/New_York" });
  eq(d.main, "Fechou sáb 04/07 12:00 ET", "fechou");
  eq(d.local, "", "sem local");
});
await test("en-US usa mês/dia; sem prazo = texto honesto", () => {
  assert(/07\/04 12:00 ET/.test(UX.deadline(CUT, "en-US", { nowMs: 0, deviceTz: "" }).main), "en mês/dia");
  eq(UX.deadline(NaN, "pt-BR").main, "Prazo a definir: ele sai com o calendário oficial.", "sem prazo");
});

console.log("G1 — frescor");
await test("há X min, próxima atualização, estado vazio", () => {
  const now = Date.UTC(2026, 6, 4, 16, 0);
  const f = UX.fresh({ updatedMs: now - 5 * 60e3, nowMs: now, maxAgeMs: 15 * 60e3 }, "pt-BR");
  eq(f.text, "Atualizado há 5 min", "5 min"); eq(f.stale, false, "não velho");
  eq(UX.fresh({ updatedMs: now - 3 * H, nowMs: now, maxAgeMs: 15 * 60e3 }, "pt-BR").stale, true, "velho");
  const e = UX.fresh({}, "pt-BR");
  eq(e.empty, true, "vazio"); assert(/não começou/.test(e.text), "vazio honesto");
});

console.log("G2 — versão nova");
await test("lê o ?v= do app.js da página", () => {
  eq(UX.versionTag('<script defer src="js/app.js?v=abc123"></script>'), "abc123", "tag");
  eq(UX.versionTag("<html></html>"), null, "sem tag");
});
await test("aviso só quando a tag muda; erro de rede não avisa", async () => {
  let shown = 0;
  const mk = (html, fail) => {
    const doc = { querySelector: (s) => s === ".ux-update" ? (shown ? {} : null) : null, addEventListener() {},
      createElement: () => ({ setAttribute() {}, querySelector: () => ({ addEventListener() {} }), set innerHTML(_v) {} }),
      body: { appendChild: () => { shown++; } } };
    const U = load({ document: doc, location: { pathname: "/x/", reload() {} },
      fetch: () => fail ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: true, text: () => Promise.resolve(html) }) });
    return U.watchVersion({ current: "v1", lang: "pt-BR" });
  };
  eq(await mk('src="js/app.js?v=v1"')(), false, "mesma tag"); eq(shown, 0, "sem aviso");
  eq(await mk("", true)(), false, "offline"); eq(shown, 0, "sem aviso offline");
  eq(await mk('src="js/app.js?v=v2"')(), true, "tag nova"); eq(shown, 1, "um aviso");
});

console.log("D2 — por que X pontos");
const EXCL = { scoring: { exactScore: 10, result: 5, oneTeamGoals: 1, advance: 5 }, combine: "exclusive", teamA: "Grêmio", teamB: "Palmeiras", advanceTeam: "Palmeiras" };
await test("exclusivo: 3×1 vs 3×0 = 5 de resultado, categorias não somam", () => {
  const w = UX.pointsWhy({ pts: 5, exact: false, resultCorrect: true, goalsACorrect: false, goalsBCorrect: false }, EXCL, "pt-BR");
  eq(w.lines, ["5: resultado certo (placar não exato)"], "linhas"); eq(w.note, "As categorias de placar não somam.", "nota"); eq(w.ok, true, "ok");
});
await test("exclusivo: só os gols de um time; zero pontos", () => {
  eq(UX.pointsWhy({ pts: 1, goalsACorrect: true }, EXCL, "pt-BR").lines, ["1: acertou os gols de Grêmio"], "gols");
  eq(UX.pointsWhy({ pts: 0 }, EXCL, "pt-BR").lines, ["0: errou o resultado e os gols"], "zero");
});
await test("mata-mata: placar + classificado em linha separada", () => {
  const w = UX.pointsWhy({ pts: 15, exact: true, advanceCorrect: true }, Object.assign({}, EXCL, { combine: "slot" }), "pt-BR");
  eq(w.lines, ["10: placar exato", "+5: acertou que Palmeiras se classificou"], "linhas"); eq(w.note, "", "sem nota");
});
await test("fórmula copa2026: gols de um lado + resultado somam", () => {
  const w = UX.pointsWhy({ pts: 6, resultCorrect: true, goalsACorrect: true }, Object.assign({}, EXCL, { combine: "copa2026" }), "pt-BR");
  eq(w.lines, ["1: acertou os gols de Grêmio", "+5: resultado certo"], "linhas");
});
await test("soma que não bate com o motor => só o total (nunca inventa)", () => {
  const w = UX.pointsWhy({ pts: 7, exact: true }, EXCL, "pt-BR");
  eq(w.ok, false, "não ok"); eq(w.lines, ["7 pontos neste jogo"], "total");
});

console.log("F1 — desempate");
await test("primeiro critério que difere; empate total divide", () => {
  const r = [
    { entry: { id: "a", entryName: "Ana" }, score: { total: 50, exact: 3, r16: 9 } },
    { entry: { id: "b", entryName: "Bia" }, score: { total: 50, exact: 2, r16: 9 } },
    { entry: { id: "c", entryName: "Cid" }, score: { total: 40, exact: 2, r16: 9 } },
    { entry: { id: "d", entryName: "Duda" }, score: { total: 40, exact: 2, r16: 9 } },
  ];
  const n = UX.tiebreakNotes(r, [{ label: "placares exatos", get: s => s.exact }, { label: "classificadas", get: s => s.r16 }], "pt-BR");
  eq(n.b, "Desempatado de Ana por placares exatos (3 × 2)", "b");
  assert(/todos os critérios/.test(n.d), "d empate total"); eq(n.a, undefined, "a sem nota"); eq(n.c, undefined, "c sem nota");
});

console.log("F2 — prêmio");
await test("70/20/10 em centavos", () => {
  eq(UX.prizeSplit(65, { first: 0.7, second: 0.2, third: 0.1 }).map(p => p.amount), [45.5, 13, 6.5], "65");
  assert(/data-ux-prize="empty"/.test(UX.prizeHtml({ pot: 0, prizes: { first: .7, second: .2, third: .1 } }, "pt-BR")), "vazio honesto");
});

console.log("H1 — distribuição");
await test("contagens e placares mais comuns com nomes", () => {
  const d = UX.distribution([{ name: "A", goalsA: 2, goalsB: 1 }, { name: "B", goalsA: "2", goalsB: "1" }, { name: "C", goalsA: 0, goalsB: 0 }, { name: "D", goalsA: 0, goalsB: 1 }, { name: "E", goalsA: "", goalsB: 1 }]);
  eq([d.n, d.a, d.d, d.b], [4, 2, 1, 1], "contagens"); eq(d.top[0], { score: "2×1", n: 2, names: ["A", "B"] }, "top");
});

console.log("E1 — campeão/vice em jogo");
await test("vivo / eliminado / garantido", () => {
  eq(UX.pickState("Grêmio", "champion", { eliminated: ["Inter"] }), "alive", "vivo");
  eq(UX.pickState("Inter", "champion", { eliminated: new Set(["Inter"]) }), "out", "eliminado");
  eq(UX.pickState("Grêmio", "champion", { champion: "Palmeiras" }), "out", "perdeu a final");
  eq(UX.pickState("Grêmio", "runnerUp", { runnerUp: "Grêmio" }), "won", "vice garantido");
});

console.log("J2 — entrada duplicada");
await test("mesmo e-mail sem diferenciar maiúsculas e espaços", () => {
  const es = [{ participantEmail: "Ana@Example.invalid " }, { participantEmail: "bia@example.invalid" }, {}];
  eq(UX.sameEmail(es, " ana@example.invalid").length, 1, "1"); eq(UX.sameEmail(es, "").length, 0, "vazio");
});

console.log("D3 — nota do mata-mata");
await test("pendente não afirma que a prorrogação conta", () => {
  const s = UX.koNote("pending", "pt-BR");
  assert(/regulamento 2027/.test(s) && /Pênaltis nunca/.test(s), s);
  assert(/prorrogação/.test(UX.koNote("et", "pt-BR")), "et");
});

await test("2027 decidido (2026-12-18): só os 90 minutos; prorrogação e pênaltis fora do placar", () => {
  ["pt-BR", "es", "en-US"].forEach(l => assert(/90/.test(UX.koNote("90", l)), l));
  const s = UX.koNote("90", "pt-BR");
  assert(/90 minutos/.test(s) && /Prorrogação e pênaltis não entram no placar/.test(s) && !/depende do regulamento/.test(s), s);
});

console.log("D4 — exemplos de pontuação (fase 2)");
await test("a pontuação vem do motor; se as linhas não somam, só o total (não inventa)", () => {
  const seen = [];
  const rows = UX.koExamples({ extraTime: true, combine: "exclusive", scoring: { exactScore: 10, result: 5, oneTeamGoals: 1, advance: 5 },
    score: (p, r) => { seen.push([p, r]); return { pts: 99, exact: p.goalsA === r.goalsA && p.goalsB === r.goalsB }; } }, "pt-BR");
  eq(rows.length, UX.KO_CASES.length, "uma linha por caso");
  eq(seen.length, UX.KO_CASES.length, "o motor foi chamado para cada caso");
  // caso 3: 1×1 nos 90 e 2×1 na prorrogação — o "real" que o motor recebe é 1×1
  eq([seen[2][1].goalsA, seen[2][1].goalsB, seen[2][1].advanceSide], [1, 1, "A"], "placar dos 90");
  assert(/2×1 na prorrogação/.test(rows[2].after), rows[2].after);
  const html = UX.examplesHtml(rows, "pt-BR");
  assert(/99 pontos neste jogo/.test(html) && !/10: placar exato/.test(html), "soma divergente => só o total");
  const ok = UX.examplesHtml([{ pick: "2×1", real: "2×1", mp: { pts: 15, exact: true, advanceCorrect: true },
    c: { scoring: { exactScore: 10, advance: 5 }, combine: "exclusive", advanceTeam: "Time A" } }], "pt-BR");
  assert(/10: placar exato/.test(ok) && /\+5: acertou que Time A se classificou/.test(ok) && /data-ux-ex-pts="15"/.test(ok), ok);
  const noEt = UX.koExamples({ extraTime: false, score: () => ({ pts: 0 }) }, "pt-BR");
  assert(!/prorrogação/.test(noEt[2].after) && /pênaltis/.test(noEt[2].after), "sem prorrogação no torneio: pênaltis");
});

console.log("J3 — como pagar (fase 2)");
await test("copiar cada handle do config; Pix vazio diz para pedir ao organizador", () => {
  const h = UX.payHtml({ methods: { CashApp: "$fixture", Zelle: "000-000-0000", Venmo: "" }, links: { CashApp: "https://example.invalid/x" }, pix: "" }, "pt-BR");
  assert(/data-ux-copy="\$fixture"/.test(h) && /data-ux-copy="000-000-0000"/.test(h), "copiar");
  assert(!/data-ux-pay="Venmo"/.test(h), "handle vazio não vira linha");
  assert(/data-ux-pay="Pix"/.test(h) && /peça ao organizador/.test(h) && (h.match(/data-ux-copy=/g) || []).length === 2, "Pix sem chave");
  const k = UX.payHtml({ methods: {}, pix: "00000000-0000-4000-8000-000000000000" }, "pt-BR");
  assert(/data-ux-copy="00000000-0000-4000-8000-000000000000"/.test(k), "Pix com chave aleatória");
});

console.log("C1 — pedido de reenvio (fase 2)");
await test("mesma mensagem com ou sem entrada; e-mail inválido não chama o servidor; falha honesta", async () => {
  const calls = [];
  const st = { textContent: "" };
  const mk = (resp) => UX.resendViaRpc({ url: "https://example.invalid/", anonKey: "k", poolId: "copafem2027", lang: "pt-BR",
    fetch: (u, o) => { calls.push([u, JSON.parse(o.body)]); return resp instanceof Error ? Promise.reject(resp) : Promise.resolve(resp); } });
  await mk({ ok: true })("Ana@Example.invalid ", st);
  const msgA = st.textContent;
  await mk({ ok: true })("ninguem@example.invalid", st);
  eq(st.textContent, msgA, "resposta idêntica");
  assert(/Se este e-mail tiver entrada/.test(msgA), msgA);
  eq(calls[0], ["https://example.invalid/rest/v1/rpc/request_receipt_resend", { p_pool_id: "copafem2027", p_email: "Ana@Example.invalid" }], "contrato");
  const n = calls.length;
  await mk({ ok: true })("sem-arroba", st);
  eq(calls.length, n, "inválido não chama"); assert(/e-mail válido/.test(st.textContent), st.textContent);
  await mk({ ok: false })("a@example.invalid", st); assert(/Não deu/.test(st.textContent), "http != 2xx");
  await mk(new Error("rede"))("a@example.invalid", st); assert(/Não deu/.test(st.textContent), "rede");
});

console.log("i18n");
await test("toda chave nos três idiomas", () => {
  const S = UX.STRINGS, base = Object.keys(S["pt-BR"]);
  ["es", "en-US"].forEach(l => {
    const miss = base.filter(k => !(k in S[l])), extra = Object.keys(S[l]).filter(k => !(k in S["pt-BR"]));
    eq([miss, extra], [[], []], l);
  });
});

console.log("fiação nos apps");
const APPS27 = ["br2027", "cdb2027", "lib2027", "copafem2027"], APPS26 = ["copa2026", "br2026", "cdb2026"];
const cachebust = readFileSync(join(ROOT, "bolao/scripts/cachebust.mjs"), "utf8");
await test("cada app 2027 carrega season2027.css depois do styles.css e pool_ux.js antes do app.js", () => {
  APPS27.forEach(a => {
    const h = readFileSync(join(ROOT, `bolao/${a}/index.html`), "utf8");
    const css = h.indexOf("../shared/css/season2027.css?v="), st = h.indexOf("css/styles.css?v=");
    const ux = h.indexOf("../shared/js/pool_ux.js?v="), app = h.indexOf("js/app.js?v=");
    assert(css > st && st > 0, `${a}: season2027.css depois de styles.css`);
    assert(ux > 0 && ux < app, `${a}: pool_ux.js antes de app.js`);
    assert(/<html[^>]*class="[^"]*\bs27\b/.test(h), `${a}: <html class="s27">`);
  });
});
await test("cada app 2027 declara os dois arquivos no cache-bust", () => {
  APPS27.forEach(a => {
    const m = new RegExp(`\\n  ${a}: \\[([\\s\\S]*?)\\n  \\],`).exec(cachebust);
    assert(m, `${a}: bloco no APP_SHARED_FILES`);
    assert(m[1].includes("../shared/js/pool_ux.js") && m[1].includes("../shared/css/season2027.css"), `${a}: declara os dois`);
  });
});
await test("os apps de 2026 não carregam nada do revamp", () => {
  APPS26.forEach(a => {
    const h = readFileSync(join(ROOT, `bolao/${a}/index.html`), "utf8");
    assert(!h.includes("pool_ux.js") && !h.includes("season2027.css"), a);
  });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
