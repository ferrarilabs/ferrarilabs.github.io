/*
 * Libertadores - 2027 — bolão app (PRÉVIA NÃO PUBLICADA).
 *
 * Shell, seções, ranking, pódio e comprovante seguem o golden master bolao/copa2026. As regras e
 * o modelo de fases vêm do CDB2026, copiados para js/engine.js (motor puro, testado em Node e
 * transcrito em Python). O mata-mata (oitavas → final) é palpitado numa CHAVE com o componente
 * compartilhado bolao/shared/bracket/ (modo "winner": quem avança) + o placar de cada perna,
 * que este app guarda dentro do próprio palpite (`legs`).
 *
 * Persistência só LOCAL (localStorage CONFIG.storeKey). Nenhum cliente de banco, de e-mail ou
 * chamada de rede neste arquivo — ver o CSP do index.html (connect-src 'self').
 */
(function () {
  "use strict";
  const CONFIG = window.BOLAO_CONFIG;
  const DATA = window.BOLAO_DATA;
  const I18N = window.BOLAO_I18N;
  const E = window.Lib2027Engine;
  const Core = window.BolaoBracket;
  const View = window.BolaoBracketView;
  // Revamp 2027 (docs/bolao/REVAMP.md): selo/prazo, frescor, versão nova, por que X pontos,
  // desempate, prêmio, campeão/vice em jogo, distribuição, assistente de edição, aviso de
  // duplicada e erros por campo. Só apresentação: a pontuação continua toda em js/engine.js.
  const UX = window.BOLAO_UX;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const LANGS = ["pt-BR", "es", "en-US"];
  const DRAFT_KEY = "bolao_lib_2027_draft_v1";
  const ROUND_OF = { oitavas: "R16", quartas: "QF", semifinal: "SF", final: "F" };
  let lang = "pt-BR";

  /* ── utils ── */
  // Helpers de UI comuns aos apps 2027: bolao/shared/js/ui_util.js (window.BOLAO_UI).
  function escapeHtml(v) { return window.BOLAO_UI.escapeHtml(v); }
  function t(key, vars) {
    const dict = I18N[lang] || {}, base = I18N["pt-BR"] || {};
    const s = dict[key] != null ? dict[key] : base[key] != null ? base[key] : key;
    return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ""));
  }
  function usd(n) { return window.BOLAO_MONEY ? window.BOLAO_MONEY.usd(n) : "US$ " + Number(n).toFixed(2); }
  function clubName(id) {
    if (!id) return "";
    const c = DATA.clubs[id];
    if (c) return c.name;
    const x = (state().extraClubs || {})[id];
    return x || String(id);
  }
  function flag(id) { const c = DATA.clubs[id]; return c && DATA.countries[c.country] ? DATA.countries[c.country].flag : "🏳️"; }
  function clubLabel(id) { return id ? `${flag(id)} ${clubName(id)}` : ""; }
  function fmtDateTime(iso) {
    if (!iso) return t("dateTbd");
    try {
      return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso)) + " BRT";
    } catch (_e) { return iso; } // Intl unavailable: the raw ISO string is still correct
  }
  function fmtDay(ymd) { return window.BOLAO_UI.fmtDay(ymd, lang); }
  function generateId() { return "lib27-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
  function receiptCode(e) {
    let h = 0; const s = e.id + "|" + e.createdAt;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "LIB27-" + h.toString(16).toUpperCase().padStart(8, "0");
  }
  function showToast(msg, type = "info") { window.BOLAO_UI.showToast(msg, type, 4200); }
  function downloadBlob(filename, content, type) { window.BOLAO_UI.downloadBlob(filename, content, type); }
  const clone = o => JSON.parse(JSON.stringify(o));

  /* ── local state (no remote) ── */
  let _state = null;
  function state() {
    if (_state) return _state;
    try {
      const raw = localStorage.getItem(CONFIG.storeKey);
      _state = Object.assign(E.emptyState(), raw ? JSON.parse(raw) : {});
    } catch (_e) { _state = E.emptyState(); } // storage blocked/corrupt: run in memory only
    return _state;
  }
  function setState(next) { _state = Object.assign(E.emptyState(), next); saveState(); }
  function saveState() {
    try { localStorage.setItem(CONFIG.storeKey, JSON.stringify(state())); }
    catch (_e) { showToast(t("storageUnavailable"), "warn"); }
  }
  const now = () => Date.now();

  /* ── i18n ── */
  function applyLanguage() {
    document.documentElement.lang = lang;
    $$("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$("[data-lang]").forEach(b => b.setAttribute("aria-pressed", b.dataset.lang === lang ? "true" : "false"));
  }
  function setLang(code) {
    if (!LANGS.includes(code)) return;
    lang = code;
    try { localStorage.setItem(CONFIG.langKey, code); } catch (_e) { /* language choice is a convenience; fine to forget */ }
    renderAll();
  }

  /* ── navigation (copa2026 pattern) ── */
  function showSection(id) {
    $$(".page").forEach(p => p.classList.toggle("active", p.id === id));
    $$(".nav [data-section]").forEach(b => {
      const on = b.dataset.section === id;
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    if (id === "ranking") renderRanking();
    if (id === "games") renderGames();
    if (id === "admin") renderAdmin();
  }

  /* ── entry being edited ── */
  // `work` = palpites na tela (grupos). Os do mata-mata vivem no controlador da
  // chave (bracket.getPicks()) para que propagação/invalidação sejam as do componente.
  let editingId = "";            // "" = nova entrada
  let work = { ties: {}, groupMatches: {} };
  let bracket = null;
  function editingEntry() { return editingId ? E.liveEntries(state()).find(e => e.id === editingId) || null : null; }
  function koIds() { return ["oitavas", "quartas", "semifinal", "final"].flatMap(p => E.phaseDef(DATA, p).tieIds); }
  function currentPicks() {
    const p = clone(work);
    if (bracket) {
      const bp = bracket.getPicks();
      koIds().forEach(id => { if (bp[id]) p.ties[id] = clone(bp[id]); else delete p.ties[id]; });
    }
    return p;
  }

  /* ── lifecycle labels ── */
  function windowTitle(w) {
    if (w === E.KNOCKOUT_WINDOW) return t("windowKnockout");
    const p = E.phaseDef(DATA, w);
    if (p.stage === "groups") return t("windowGroupRound", { n: p.round });
    if (p.stage === "knockout") return t("phase." + p.id);
    return t("phase." + p.id);
  }
  function windowWeeks(w) {
    const ids = E.windowPhases(DATA, CONFIG, w);
    const weeks = ids.flatMap(id => E.phaseDef(DATA, id).weeks || []);
    if (!weeks.length) return "";
    return weeks.length === 1 ? t("weekOf", { d: fmtDay(weeks[0]) }) : t("weeksFromTo", { a: fmtDay(weeks[0]), b: fmtDay(weeks[weeks.length - 1]) });
  }
  function lifecycleText(lc) {
    const k = "lc." + lc.state;
    return lc.cutoffMs ? t(k, { when: fmtDateTime(new Date(lc.cutoffMs).toISOString()) }) : t(k);
  }

  /* ── entry form ── */
  function renderEntryHead() {
    const box = $("#entryHead");
    if (!box) return;
    const reg = E.registrationState(state(), DATA, CONFIG, now());
    const entries = E.liveEntries(state());
    const opts = [`<option value="">${escapeHtml(t("newEntryOption"))}</option>`]
      .concat(entries.map(e => `<option value="${escapeHtml(e.id)}"${e.id === editingId ? " selected" : ""}>${escapeHtml(e.entryName)} · ${escapeHtml(e.code)}</option>`)).join("");
    const ed = editingEntry();
    // Inscrição na fase de grupos (decisão 2026-12-03): "ainda não abriu" ≠ "encerrada".
    const regLine = reg.open
      ? (reg.closesAtMs ? t("registrationOpenUntil", { when: fmtDateTime(new Date(reg.closesAtMs).toISOString()) }) : t("registrationOpenNoDate"))
      : reg.notYetOpen ? t("registrationNotYetOpen") : t("registrationClosed");
    box.innerHTML = `
      <label class="entry-select"><span>${escapeHtml(t("entrySelectLabel"))}</span><select id="entrySelect">${opts}</select></label>
      <p class="muted" id="registrationLine">${escapeHtml(regLine)}</p>
      <div class="form-grid${ed || !reg.open ? " hidden" : ""}" id="identityFields">
        <label><span>${escapeHtml(t("entryName"))}</span><input id="entryName" type="text" autocomplete="off" placeholder="Eduardo #1" maxlength="80"></label>
        <label><span>${escapeHtml(t("payerName"))}</span><input id="payerName" type="text" autocomplete="name" placeholder="Eduardo" maxlength="80"></label>
        <label><span>${escapeHtml(t("emailLabel"))}</span><input id="participantEmail" type="email" autocomplete="email" placeholder="nome@example.com"></label>
        <label><span>${escapeHtml(t("paymentMethod"))}</span><select id="paymentMethod"><option value="">${escapeHtml(t("selectOption"))}</option>${Object.keys(CONFIG.paymentMethods).concat(["PIX"]).map(k => `<option>${escapeHtml(k)}</option>`).join("")}</select></label>
      </div>
      ${ed ? `<p class="editing-note">${escapeHtml(t("editingEntry", { name: ed.entryName }))}</p>` : ""}
      ${!ed && !reg.open && !reg.notYetOpen ? `<p class="preview-note" role="note">${escapeHtml(t("registrationClosedNote"))}</p>` : ""}
      <div class="payment-box">${UX.payHtml({ methods: CONFIG.paymentMethods, links: CONFIG.paymentLinks, pix: CONFIG.PIX, intro: t("paymentNotOpen") }, lang)}</div>`;
    UX.bindCopy(box, () => lang); // J3 (revamp fase 2): botão de copiar de cada meio de pagamento
    $("#entrySelect", box).addEventListener("change", ev => selectEntry(ev.target.value));
    const d = loadDraft();
    if (d && !ed) ["entryName", "payerName", "paymentMethod"].forEach(k => { const el = $("#" + k, box); if (el && d[k]) el.value = d[k]; });
    ["#entryName", "#payerName", "#paymentMethod"].forEach(s => $(s, box)?.addEventListener("input", saveDraft));
  }
  function selectEntry(id) {
    editingId = id || "";
    if (typeof renderWizard === "function") renderWizard(editingId ? 3 : 1);
    const ed = editingEntry();
    work = ed ? clone({ ties: ed.picks.ties || {}, groupMatches: ed.picks.groupMatches || {} }) : { ties: {}, groupMatches: {} };
    renderEntryHead();
    renderWindows();
  }

  /* ── windows ── */
  function renderWindows() {
    const box = $("#windowsList");
    if (!box) return;
    const s = state(), n = now();
    if (bracket) { work = currentPicks(); bracket.destroy(); bracket = null; }
    box.innerHTML = "";
    E.windowIds(DATA, CONFIG).forEach(w => {
      const lc = E.windowLifecycle(s, DATA, CONFIG, w, n);
      const card = document.createElement("section");
      card.className = "card window-card";
      card.dataset.window = w;
      card.dataset.state = lc.state;
      const head = `<div class="window-head"><h3>${escapeHtml(windowTitle(w))}</h3><span class="pill lc-pill lc-${escapeHtml(lc.state.toLowerCase())}">${escapeHtml(t("lcShort." + lc.state))}</span></div>
        <p class="muted window-meta">${escapeHtml(windowWeeks(w))} · ${escapeHtml(lifecycleText(lc))}</p>`;
      card.innerHTML = head;
      const body = document.createElement("div");
      body.className = "window-body";
      card.appendChild(body);
      box.appendChild(card);
      if (!lc.open) {
        if (lc.state === E.LIFECYCLE.PICKS_CLOSED) card.classList.add("is-closed");
        return;
      }
      if (w === E.KNOCKOUT_WINDOW) renderBracketWindow(body);
      else if (E.phaseDef(DATA, w).format === "GROUP_ROUND") renderGroupRound(body, w);
      else renderTies(body, w);
    });
    updateProgress();
  }

  function legLabel(leg) { return t("leg." + leg); }
  function tieCardHtml(tieId, format, teamA, teamB, legs, pick, homeOf) {
    const rows = E.legsFor(format).map(leg => {
      const pl = (pick && pick.legs && pick.legs[leg]) || {};
      const home = homeOf(leg);
      const nameA = clubLabel(teamA) + (home === "A" ? " 🏠" : ""), nameB = clubLabel(teamB) + (home === "B" ? " 🏠" : "");
      return `<div class="leg-row" data-leg="${leg}"><span class="leg-label">${escapeHtml(legLabel(leg))}${legs && legs[leg] && legs[leg].kickoff ? " · " + escapeHtml(fmtDateTime(legs[leg].kickoff)) : ""}</span>
        <span class="leg-team">${escapeHtml(nameA)}</span>
        <input type="number" inputmode="numeric" min="0" max="20" data-tie="${tieId}" data-leg="${leg}" data-side="A" value="${escapeHtml(pl.goalsA ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: clubName(teamA), leg: legLabel(leg), tie: tieId }))}">
        <span aria-hidden="true">×</span>
        <input type="number" inputmode="numeric" min="0" max="20" data-tie="${tieId}" data-leg="${leg}" data-side="B" value="${escapeHtml(pl.goalsB ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: clubName(teamB), leg: legLabel(leg), tie: tieId }))}">
        <span class="leg-team">${escapeHtml(nameB)}</span></div>`;
    }).join("");
    return `<div class="tie-card match-card" data-tie-card="${tieId}">
      <div class="tie-title"><span class="match-badge">${escapeHtml(tieId)}</span> ${escapeHtml(clubLabel(teamA))} × ${escapeHtml(clubLabel(teamB))}</div>
      ${rows}
      <div class="tie-advance" data-adv-box="${tieId}"></div></div>`;
  }
  function paintAdvance(tieId, format, teamA, teamB, pick, host) {
    const box = host || $(`[data-adv-box="${tieId}"]`);
    if (!box) return;
    const agg = E.aggregate(pick && pick.legs, format);
    if (!agg) { box.innerHTML = `<span class="muted">${escapeHtml(t("fillLegs"))}</span>`; return; }
    const aggTxt = format === "TWO_LEG" ? t("aggregateLine", { a: agg.a, b: agg.b }) + " · " : "";
    if (agg.a !== agg.b) {
      const w = agg.a > agg.b ? teamA : teamB;
      box.innerHTML = `<span class="ok">${escapeHtml(aggTxt + t("advancesByScore", { team: clubName(w) }))}</span>`;
      return;
    }
    box.innerHTML = `<span>${escapeHtml(aggTxt + t("penaltiesPick"))}</span>
      <button type="button" class="small-btn${pick.advanceSide === "A" ? "" : " secondary"}" data-adv="${tieId}" data-side="A" aria-pressed="${pick.advanceSide === "A"}">${escapeHtml(clubName(teamA))}</button>
      <button type="button" class="small-btn${pick.advanceSide === "B" ? "" : " secondary"}" data-adv="${tieId}" data-side="B" aria-pressed="${pick.advanceSide === "B"}">${escapeHtml(clubName(teamB))}</button>`;
  }

  // mata-mata no modo "ties" (knockout.drawFixesPath: false): placar por perna + quem avança
  function renderTies(body, phaseId) {
    const s = state(), p = E.phaseDef(DATA, phaseId);
    body.innerHTML = p.tieIds.map(id => {
      const tie = E.getTie(s, DATA, id), tm = E.officialTieTeams(s, DATA, id);
      return tieCardHtml(id, p.format, tm.teamA, tm.teamB, tie.legs, work.ties[id], leg => (tie.legs[leg] || {}).home || null);
    }).join("");
    p.tieIds.forEach(id => { const tm = E.officialTieTeams(s, DATA, id); paintAdvance(id, p.format, tm.teamA, tm.teamB, work.ties[id] || {}); });
    body.addEventListener("input", ev => {
      const inp = ev.target.closest("input[data-tie]");
      if (!inp) return;
      const id = inp.dataset.tie, tm = E.officialTieTeams(s, DATA, id);
      const pk = work.ties[id] = work.ties[id] || { legs: {} };
      pk.teamA = tm.teamA; pk.teamB = tm.teamB;
      pk.legs = pk.legs || {};
      const lg = pk.legs[inp.dataset.leg] = pk.legs[inp.dataset.leg] || {};
      lg["goals" + inp.dataset.side] = E.parseGoal(inp.value);
      const agg = E.aggregate(pk.legs, p.format);
      if (agg && agg.a !== agg.b) pk.advanceSide = agg.a > agg.b ? "A" : "B";
      paintAdvance(id, p.format, tm.teamA, tm.teamB, pk);
      updateProgress(); saveDraft();
    });
    body.addEventListener("click", ev => {
      const b = ev.target.closest("[data-adv]");
      if (!b) return;
      const id = b.dataset.adv, tm = E.officialTieTeams(s, DATA, id);
      work.ties[id] = Object.assign(work.ties[id] || { legs: {} }, { advanceSide: b.dataset.side, teamA: tm.teamA, teamB: tm.teamB });
      paintAdvance(id, p.format, tm.teamA, tm.teamB, work.ties[id]);
      updateProgress(); saveDraft();
    });
  }

  function renderGroupRound(body, phaseId) {
    const ms = Object.values(state().phases[phaseId].matches).sort((a, b) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id));
    body.innerHTML = `<div class="group-round">${ms.map(m => {
      const pk = work.groupMatches[m.id] || {};
      return `<div class="game-row group-pick-row" data-gm-row="${m.id}"><span class="pill">${escapeHtml(t("groupShort", { g: m.group }))}</span>
        <span class="leg-team">${escapeHtml(clubLabel(m.home))}</span>
        <input type="number" inputmode="numeric" min="0" max="20" data-gm="${m.id}" data-side="H" value="${escapeHtml(pk.goalsHome ?? "")}" aria-label="${escapeHtml(t("goalsOfGroup", { team: clubName(m.home), id: m.id }))}">
        <span aria-hidden="true">×</span>
        <input type="number" inputmode="numeric" min="0" max="20" data-gm="${m.id}" data-side="A" value="${escapeHtml(pk.goalsAway ?? "")}" aria-label="${escapeHtml(t("goalsOfGroup", { team: clubName(m.away), id: m.id }))}">
        <span class="leg-team">${escapeHtml(clubLabel(m.away))}</span>
        <span class="muted small">${escapeHtml(fmtDateTime(m.kickoff))}</span></div>`;
    }).join("")}</div>`;
    body.addEventListener("input", ev => {
      const inp = ev.target.closest("input[data-gm]");
      if (!inp) return;
      const pk = work.groupMatches[inp.dataset.gm] = work.groupMatches[inp.dataset.gm] || {};
      pk[inp.dataset.side === "H" ? "goalsHome" : "goalsAway"] = E.parseGoal(inp.value);
      updateProgress(); saveDraft();
    });
  }

  // D1 (revamp fase 2): lado de confronto futuro em linguagem natural — "Quem passar entre A e B" quando
  // o confronto de origem já tem os dois clubes; senão "Quem passar no confronto X (fase)".
  function pathLabel(ref) {
    if (!ref || !ref.tie) return "?";
    const win = ref.kind !== "loser", s = state(), tm = E.officialTieTeams(s, DATA, ref.tie) || {};
    if (tm.teamA && tm.teamB) return t(win ? "bkt.pathWinner" : "bkt.pathLoser", { a: clubName(tm.teamA), b: clubName(tm.teamB) });
    const ph = (DATA.phases || []).find(p => (p.tieIds || []).indexOf(ref.tie) >= 0);
    return t(win ? "bkt.pathWinnerRound" : "bkt.pathLoserRound", { title: ref.tie, round: ph ? t("phase." + ph.id) : "" });
  }
  // D4 (revamp fase 2): exemplos pontuados pelo PRÓPRIO motor (E.matchPoints + o bônus de quem
  // avança do config); placar dos 90 minutos (decisão de 2026-12-18). Mudou a regra, a tabela muda junto.
  function koExamplesCard() {
    const sc = CONFIG.scoring;
    const rows = UX.koExamples({ extraTime: true, combine: "exclusive",
      scoring: { exactScore: sc.match.exact, result: sc.match.result, oneTeamGoals: sc.match.side, advance: sc.tieBonus },
      score: (pick, real) => {
        const d = E.matchPoints(pick, real, sc.match);
        const pSide = pick.goalsA !== pick.goalsB ? (pick.goalsA > pick.goalsB ? "A" : "B") : pick.advanceSide;
        const advOk = pSide === real.advanceSide;
        return { pts: d.pts + (advOk ? sc.tieBonus : 0), exact: d.type === "exact", resultCorrect: d.type === "result",
          goalsACorrect: d.type === "side" && pick.goalsA === real.goalsA, goalsBCorrect: d.type === "side" && pick.goalsB === real.goalsB, advanceCorrect: advOk };
      } }, lang);
    return `<div class="card" id="rulesExamples">${UX.examplesHtml(rows, lang, { lead: UX.koNote("90", lang), inCard: true })}</div>`;
  }

  /* ── knockout bracket window ── */
  let DEF = null;
  function bracketLabels(k, v) { const key = "bkt." + k; const s = t(key, v); return s === key ? undefined : s; }
  function seedLabel(key) { return t("seedSlot", { tie: key.split("-")[0], side: key.split("-")[1] }); }
  function renderBracketWindow(body) {
    const s = state();
    DEF = Core.defineBracket(E.bracketSpec(s, DATA));
    const seeds = E.bracketSeeds(s, DATA);
    const initial = {};
    koIds().forEach(id => { if (work.ties[id]) initial[id] = clone(work.ties[id]); });
    body.innerHTML = `<p class="muted">${escapeHtml(t("bracketHelp"))}</p><div id="bracketMount" class="bracket-host" aria-label="${escapeHtml(t("windowKnockout"))}"></div>
      <h4 class="section-sub">${escapeHtml(t("legsTitle"))}</h4><div id="koLegs"></div>`;
    bracket = View.mount($("#bracketMount", body), {
      def: DEF, seeds, picks: initial, mode: "winner", readOnly: false,
      t: bracketLabels, flag, teamLabel: clubName, seedLabel,
      matchMeta: id => { const tie = E.getTie(s, DATA, id); const m = tie && (tie.legs.first || tie.legs.single); return m && m.kickoff ? fmtDateTime(m.kickoff) : ""; },
      idPrefix: "entry-bkt", showProgress: false,
      onChange: (picks, changes) => { reconcileLegsWithSide(); renderKoLegs(); updateProgress(); saveDraft(); },
    });
    renderKoLegs();
    const legsBox = $("#koLegs", body);
    legsBox.addEventListener("input", ev => {
      const inp = ev.target.closest("input[data-tie]");
      if (!inp) return;
      const id = inp.dataset.tie, fmt = E.phaseOfTie(DATA, id).format;
      const picks = bracket.getPicks();
      const pk = clone(picks[id] || {});
      pk.legs = pk.legs || {};
      const lg = pk.legs[inp.dataset.leg] = pk.legs[inp.dataset.leg] || {};
      lg["goals" + inp.dataset.side] = E.parseGoal(inp.value);
      const patch = { legs: pk.legs };
      const agg = E.aggregate(pk.legs, fmt);
      if (agg && agg.a !== agg.b) patch.advanceSide = agg.a > agg.b ? "A" : "B";
      const sig = teamsSignature();
      const r = Core.applyPick(DEF, seeds, picks, id, patch, { mode: "winner" });
      bracket.setPicks(r.picks);
      const cleared = r.changes.filter(c => c.type === "cleared").map(c => c.match);
      if (cleared.length) showToast(t("koCleared", { list: cleared.join(", ") }), "warn");
      if (cleared.length || sig !== teamsSignature()) {
        // a downstream pairing changed: rebuild the leg cards, keep the caret where it was
        const sel = `input[data-tie="${id}"][data-leg="${inp.dataset.leg}"][data-side="${inp.dataset.side}"]`;
        renderKoLegs();
        const again = $(sel, legsBox);
        if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch (_e) { /* number inputs have no caret API */ } }
      } else paintKoStatus();
      updateProgress(); saveDraft();
    });
  }
  function teamsSignature() {
    const res = bracket.resolve().matches;
    return Object.keys(res).map(id => id + ":" + res[id].teamA + "|" + res[id].teamB).join(",");
  }
  // Placar de pernas que contradiz o vencedor escolhido na chave é apagado (o clique manda).
  function reconcileLegsWithSide() {
    const picks = bracket.getPicks();
    let changed = false;
    Object.keys(picks).forEach(id => {
      const p = picks[id], fmt = E.phaseOfTie(DATA, id).format;
      if (p && p.legs && E.validateTiePick(p, fmt) === "inconsistentAdvance") {
        picks[id] = Object.assign({}, p); delete picks[id].legs; changed = true;
        showToast(t("koLegsCleared", { tie: id }), "warn");
      }
    });
    if (changed) bracket.setPicks(picks);
  }
  function renderKoLegs() {
    const box = $("#koLegs");
    if (!box || !bracket) return;
    const res = bracket.resolve().matches, picks = bracket.getPicks(), s = state();
    box.innerHTML = DEF.rounds.map(r => `<div class="ko-round"><h5>${escapeHtml(t("bkt.round." + r.id))}</h5>${r.matches.map(id => {
      const rm = res[id], fmt = E.phaseOfTie(DATA, id).format, tie = E.getTie(s, DATA, id);
      if (!rm.teamA || !rm.teamB) return `<div class="tie-card match-card is-waiting" data-tie-card="${id}"><span class="match-badge">${escapeHtml(id)}</span> <span class="muted">${escapeHtml(t("koWaiting"))}</span></div>`;
      return tieCardHtml(id, fmt, rm.teamA, rm.teamB, tie && tie.legs, picks[id], leg => (id.startsWith("O") && tie && tie.legs[leg] ? tie.legs[leg].home : null));
    }).join("")}</div>`).join("");
    paintKoStatus();
  }
  function paintKoStatus() {
    const res = bracket.resolve().matches, picks = bracket.getPicks();
    Object.keys(res).forEach(id => {
      const rm = res[id];
      if (rm.teamA && rm.teamB) {
        const box = $(`#koLegs [data-adv-box="${id}"]`);
        if (!box) return;
        const p = picks[id] || {}, fmt = E.phaseOfTie(DATA, id).format, agg = E.aggregate(p.legs, fmt);
        if (!agg) { box.innerHTML = `<span class="muted">${escapeHtml(p.advanceSide ? t("koPickedFillLegs", { team: clubName(p.advanceSide === "A" ? rm.teamA : rm.teamB) }) : t("fillLegs"))}</span>`; return; }
        const aggTxt = fmt === "TWO_LEG" ? t("aggregateLine", { a: agg.a, b: agg.b }) + " · " : "";
        if (agg.a !== agg.b) box.innerHTML = `<span class="ok">${escapeHtml(aggTxt + t("advancesByScore", { team: clubName(agg.a > agg.b ? rm.teamA : rm.teamB) }))}</span>`;
        else box.innerHTML = `<span>${escapeHtml(aggTxt + (p.advanceSide ? t("koPenaltiesChosen", { team: clubName(p.advanceSide === "A" ? rm.teamA : rm.teamB) }) : t("koPenaltiesInBracket")))}</span>`;
      }
    });
  }

  /* ── progress / simulators / draft ── */
  function updateProgress() {
    const picks = currentPicks();
    const open = E.openWindows(state(), DATA, CONFIG, now());
    const issues = E.validateOpenWindows(picks, state(), DATA, CONFIG, now());
    let total = 0;
    open.forEach(w => {
      if (w === E.KNOCKOUT_WINDOW) total += koIds().length;
      else { const p = E.phaseDef(DATA, w); total += p.format === "GROUP_ROUND" ? Object.keys(state().phases[w].matches).length : p.tieIds.length; }
    });
    const done = Math.max(0, total - issues.length);
    const pt = $("#progressText"), pb = $("#progressBar");
    if (pt) pt.textContent = open.length ? `${done}/${total}` : t("nothingOpen");
    if (pb) {
      const pct = total ? Math.round(done / total * 100) : 0;
      pb.style.width = pct + "%";
      pb.parentElement.setAttribute("aria-valuenow", String(pct));
    }
    const champ = $("#championPreview");
    if (champ) {
      const c = bracket ? bracket.resolve().podium.champion : null;
      champ.textContent = c ? t("championPreview", { team: clubLabel(c) }) : "";
    }
    const save = $("#saveEntry");
    if (save) save.disabled = !open.length;
  }
  function strength(id) { return (DATA.clubs[id] && DATA.clubs[id].strength) || 60; }
  function guessScore(a, b, crazy) {
    if (crazy) return [Math.floor(Math.random() * 4), Math.floor(Math.random() * 4)];
    const d = strength(a) - strength(b);
    return d > 8 ? [2, 0] : d > 2 ? [1, 0] : d < -8 ? [0, 2] : d < -2 ? [0, 1] : [1, 1];
  }
  function simulate(crazy) {
    const s = state(), open = E.openWindows(s, DATA, CONFIG, now());
    if (!open.length) { showToast(t("nothingOpen"), "warn"); return; }
    if (E.validateOpenWindows(currentPicks(), s, DATA, CONFIG, now()).length < countOpenItems() && !confirm(t("overwritePicks"))) return;
    open.forEach(w => {
      if (w === E.KNOCKOUT_WINDOW) return;
      const p = E.phaseDef(DATA, w);
      if (p.format === "GROUP_ROUND") {
        Object.values(s.phases[w].matches).forEach(m => { const g = guessScore(m.home, m.away, crazy); work.groupMatches[m.id] = { goalsHome: g[0], goalsAway: g[1] }; });
      } else {
        p.tieIds.forEach(id => {
          const tm = E.officialTieTeams(s, DATA, id), legs = {};
          E.legsFor(p.format).forEach(leg => { const g = guessScore(tm.teamA, tm.teamB, crazy); legs[leg] = { goalsA: g[0], goalsB: g[1] }; });
          const agg = E.aggregate(legs, p.format);
          work.ties[id] = { legs, teamA: tm.teamA, teamB: tm.teamB,
            advanceSide: agg.a !== agg.b ? (agg.a > agg.b ? "A" : "B") : (crazy ? (Math.random() < 0.5 ? "A" : "B") : (strength(tm.teamA) >= strength(tm.teamB) ? "A" : "B")) };
        });
      }
    });
    if (open.includes(E.KNOCKOUT_WINDOW) && bracket) {
      const seeds = E.bracketSeeds(s, DATA);
      let picks = {};
      DEF.order.forEach(id => {
        const rm = Core.resolve(DEF, seeds, picks, { mode: "winner" }).matches[id];
        const fmt = E.phaseOfTie(DATA, id).format, legs = {};
        E.legsFor(fmt).forEach(leg => { const g = guessScore(rm.teamA, rm.teamB, crazy); legs[leg] = { goalsA: g[0], goalsB: g[1] }; });
        const agg = E.aggregate(legs, fmt);
        const side = agg.a !== agg.b ? (agg.a > agg.b ? "A" : "B") : (crazy ? (Math.random() < 0.5 ? "A" : "B") : (strength(rm.teamA) >= strength(rm.teamB) ? "A" : "B"));
        picks = Core.applyPick(DEF, seeds, picks, id, { legs, advanceSide: side }, { mode: "winner" }).picks;
      });
      bracket.setPicks(picks);
    }
    renderWindows();
    saveDraft();
    simulated = true; UX.simNote($("#uxSim"), true, lang); // G5: marca até salvar
  }
  let simulated = false;
  function countOpenItems() {
    const s = state();
    return E.openWindows(s, DATA, CONFIG, now()).reduce((n, w) => n + (w === E.KNOCKOUT_WINDOW ? koIds().length
      : E.phaseDef(DATA, w).format === "GROUP_ROUND" ? Object.keys(s.phases[w].matches).length : E.phaseDef(DATA, w).tieIds.length), 0);
  }
  function saveDraft() {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        at: Date.now(), editingId, picks: currentPicks(),
        entryName: $("#entryName")?.value || "", payerName: $("#payerName")?.value || "",
        paymentMethod: $("#paymentMethod")?.value || "",
      }));
    } catch (_e) { /* draft is best-effort; the form still works without it */ }
  }
  function loadDraft() {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
      if (!d || Date.now() - d.at > 2 * 3600e3) return null;
      return d;
    } catch (_e) { return null; } // unreadable draft = no draft
  }

  /* ── save (LOCAL ONLY) ── */
  function validateIdentity() {
    const name = ($("#entryName")?.value || "").trim();
    const payer = ($("#payerName")?.value || "").trim();
    const email = ($("#participantEmail")?.value || "").trim();
    const pm = $("#paymentMethod")?.value || "";
    // I1: além da mensagem, o campo — o erro aparece ao lado dele, com rolagem até lá.
    if (!name) return { msg: t("requiredEntryName"), field: "#entryName" };
    if (!payer) return { msg: t("requiredPayerName"), field: "#payerName" };
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { msg: t("invalidEmail"), field: "#participantEmail" };
    if (!pm) return { msg: t("requiredPaymentMethod"), field: "#paymentMethod" };
    return null;
  }
  function saveEntry() {
    const s = state(), n = now();
    const picks = currentPicks();
    const issues = E.validateOpenWindows(picks, s, DATA, CONFIG, n);
    UX.clearFieldErrors();
    if (issues.length) {
      const first = issues[0];
      showToast(t("missingPick", { n: issues.length, id: first.id }), "error");
      const card = $(`[data-tie-card="${CSS.escape(first.id)}"] input, [data-gm-row="${CSS.escape(first.id)}"] input`);
      if (!card && bracket && first.window === E.KNOCKOUT_WINDOW) bracket.showRound(ROUND_OF[E.phaseOfTie(DATA, first.id).id]);
      UX.showFieldError(card, t("missingPick", { n: issues.length, id: first.id }), lang, $("#uxDup"));
      return;
    }
    let entry = editingEntry();
    if (!entry) {
      const reg = E.registrationState(s, DATA, CONFIG, n);
      if (!reg.open) { showToast(t(reg.notYetOpen ? "registrationNotYetOpen" : "registrationClosed"), "error"); return; }
      const err = validateIdentity();
      if (err) { showToast(err.msg, "error"); UX.showFieldError($(err.field), err.msg, lang); return; }
      // J2: o e-mail já tem entrada? Avisa ANTES de criar outra e oferece editar a existente.
      const mine = UX.sameEmail(E.liveEntries(s), ($("#participantEmail")?.value || "").trim());
      if (mine.length && !_dupConfirmed) {
        UX.askDuplicate($("#uxDup"), mine, { fee: CONFIG.entryFee, onEdit: x => loadForEdit(x),
          onNew: () => { _dupConfirmed = true; try { saveEntry(); } finally { _dupConfirmed = false; } } }, lang);
        return;
      }
      entry = {
        id: generateId(), entryName: $("#entryName").value.trim(), payerName: $("#payerName").value.trim(),
        participantEmail: ($("#participantEmail").value || "").trim(), paymentMethod: $("#paymentMethod").value,
        picks: { ties: {}, groupMatches: {} }, createdAt: new Date(n).toISOString(),
        diagnostics: { preview: true, siteVersion: CONFIG.siteVersion, ruleVersion: E.SCORING_RULE_VERSION },
      };
      entry.code = receiptCode(entry);
      s.entries.push(entry);
    }
    const merged = E.mergePicksForSave(entry.picks, picks, s, DATA, CONFIG, n);
    entry.picks = merged.picks;
    entry.updatedAt = new Date(n).toISOString();
    saveState();
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (_e) { /* nothing to clear */ }
    editingId = entry.id;
    renderEntryHead();
    renderLatestReceipt(entry);
    renderRanking();
    renderWizard(4);
    simulated = false; UX.simNote($("#uxSim"), false, lang);
    showToast(merged.ignored.length ? t("savedLocalIgnored", { n: merged.ignored.length }) : t("savedLocal"), "success");
  }

  let _dupConfirmed = false;

  /* ── receipt (download only — never e-mailed) ── */
  function picksSummaryRows(e) {
    const s = state(), rows = [];
    const pred = E.predictedBracket(s, DATA, e.picks.ties || {});
    DATA.phases.forEach(p => {
      if (p.format === "GROUP_ROUND") {
        const ms = (s.phases[p.id] && s.phases[p.id].matches) || {};
        Object.values(ms).sort((a, b) => a.id.localeCompare(b.id)).forEach(m => {
          const pk = (e.picks.groupMatches || {})[m.id];
          if (pk) rows.push([t("windowGroupRound", { n: p.round }), m.id, clubName(m.home), `${pk.goalsHome} × ${pk.goalsAway}`, clubName(m.away), ""]);
        });
        return;
      }
      p.tieIds.forEach(id => {
        const pk = (e.picks.ties || {})[id];
        if (!pk) return;
        const ko = p.stage === "knockout" && CONFIG.knockout.drawFixesPath;
        const tA = ko ? pred[id].teamA : pk.teamA, tB = ko ? pred[id].teamB : pk.teamB;
        const side = E.pickSide(pk, p.format);
        E.legsFor(p.format).forEach(leg => {
          const l = (pk.legs || {})[leg] || {};
          rows.push([t("phase." + p.id), `${id} · ${legLabel(leg)}`, clubName(tA), `${l.goalsA ?? ""} × ${l.goalsB ?? ""}`, clubName(tB),
            leg === E.legsFor(p.format).at(-1) && side ? clubName(side === "A" ? tA : tB) : ""]);
        });
      });
    });
    return rows;
  }
  function receiptHtml(e) {
    const pod = E.predictedPodium(e, state(), DATA, CONFIG);
    const rows = picksSummaryRows(e).map(r => `<tr>${r.map((c, i) => `<td${i === 3 ? ' style="text-align:center"' : ""}>${escapeHtml(c)}</td>`).join("")}</tr>`).join("");
    return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(t("receiptTitle"))}</title></head>
<body style="font-family:system-ui,Arial,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#111">
<h1 style="font-size:20px">${escapeHtml(t("receiptTitle"))}</h1>
<p style="background:#fff4d6;padding:8px 12px;border-radius:8px">${escapeHtml(t("receiptPreviewNote"))}</p>
<p><b>${escapeHtml(t("receiptCode"))}:</b> ${escapeHtml(e.code)}<br><b>${escapeHtml(t("receiptEntry"))}:</b> ${escapeHtml(e.entryName)}<br>
<b>${escapeHtml(t("receiptResponsible"))}:</b> ${escapeHtml(e.payerName)}<br><b>${escapeHtml(t("receiptPayment"))}:</b> ${escapeHtml(e.paymentMethod)}<br>
<b>${escapeHtml(t("receiptSentAt"))}:</b> ${escapeHtml(new Date(e.updatedAt || e.createdAt).toLocaleString(lang))}</p>
${pod.champion ? `<p>🏆 ${escapeHtml(clubName(pod.champion))} · 🥈 ${escapeHtml(clubName(pod.runnerUp))}</p>` : ""}
<table style="border-collapse:collapse;width:100%;font-size:13px" border="1" cellpadding="6">
<thead><tr><th>${escapeHtml(t("receiptPhase"))}</th><th>${escapeHtml(t("receiptGame"))}</th><th>${escapeHtml(t("receiptTeamA"))}</th><th>${escapeHtml(t("receiptScore"))}</th><th>${escapeHtml(t("receiptTeamB"))}</th><th>${escapeHtml(t("receiptWinner"))}</th></tr></thead>
<tbody>${rows}</tbody></table></body></html>`;
  }
  function renderLatestReceipt(e) {
    const box = $("#latestReceiptBox");
    if (!box) return;
    box.innerHTML = `<h3>${escapeHtml(t("savedTitle"))}</h3><p>${escapeHtml(t("savedText"))} <b>${escapeHtml(UX.savedAt(Date.parse(e.updatedAt || e.createdAt) || Date.now(), lang))}</b></p>
      <p><b>${escapeHtml(t("receiptCode"))}:</b> <code>${escapeHtml(e.code)}</code></p>
      <div class="button-row"><button type="button" id="dlReceipt">${escapeHtml(t("downloadHtml"))}</button></div>`;
    box.classList.remove("hidden");
    $("#dlReceipt", box).addEventListener("click", () => downloadBlob(`comprovante-${e.code}.html`, receiptHtml(e), "text/html"));
  }

  /* ── ranking ── */
  const _openDetails = new Set();
  function renderRanking() {
    const s = state(), box = $("#rankingList");
    if (!box) return;
    const entries = E.liveEntries(s);
    const paidCount = entries.filter(e => s.paid[e.id]).length;
    const pot = paidCount * (CONFIG.entryFee || 5);
    const potEl = $("#potValue");
    if (potEl) potEl.textContent = usd(pot);
    const prizeEl = $("#uxPrize");
    if (prizeEl) prizeEl.innerHTML = UX.prizeHtml({ pot, paidCount, entryCount: entries.length, fee: CONFIG.entryFee, prizes: CONFIG.prizes }, lang);
    renderPodium();
    if (!entries.length) { box.innerHTML = `<div class="card"><p>${escapeHtml(t("noEntries"))}</p></div>`; return; }
    const ranked = E.rankEntries(entries, s, DATA, CONFIG);
    // F1: mesma cascata do motor (total -> campeão -> vice -> placares exatos).
    const tbNotes = UX.tiebreakNotes(ranked.map(it => ({ entry: it.entry, score: { total: it.total, detail: it.detail } })), [
      { label: UX.t(lang, "tbl_champion"), get: sc => E.hitChampion(sc.detail) },
      { label: UX.t(lang, "tbl_runnerUp"), get: sc => E.hitRunnerUp(sc.detail) },
      { label: UX.t(lang, "tbl_exact"), get: sc => E.countExact(sc.detail) },
    ], lang);
    const real = realOutcome();
    box.innerHTML = "";
    ranked.forEach(it => {
      const e = it.entry;
      const pod = E.predictedPodium(e, s, DATA, CONFIG);
      // E1/E2: campeão e vice do palpite com o estado de cada um, e o máximo ainda possível.
      const picksHtml = `<span class="ux-picks">${UX.pickHtml(UX.t(lang, "ps_champ"), pod.champion && clubName(pod.champion), UX.pickState(pod.champion, "champion", real), lang)} ${UX.pickHtml(UX.t(lang, "ps_vice"), pod.runnerUp && clubName(pod.runnerUp), UX.pickState(pod.runnerUp, "runnerUp", real), lang)}</span>` +
        UX.maxHtml(it.total, inPlay(e, pod, real), lang) + (tbNotes[e.id] ? `<span class="ux-tb" data-ux-tb>${escapeHtml(tbNotes[e.id])}</span>` : "");
      const medal = ["🥇", "🥈", "🥉"][it.rank - 1] || String(it.rank);
      const row = document.createElement("div");
      row.className = "rank-row ranking-row";
      row.innerHTML = `
<div class="rank-pos ranking-row__position">${escapeHtml(medal)}</div>
<div class="ranking-row__participant"><span class="ranking-row__name"><b>${escapeHtml(e.entryName)}</b></span><span class="ranking-row__metadata">${picksHtml}<span class="muted"> · ${escapeHtml(t("exactCount", { n: E.countExact(it.detail) }))}</span></span></div>
<div class="points ranking-row__score">${escapeHtml(it.total)}</div>
<button type="button" class="secondary small-btn ranking-row__actions" data-rank-toggle="${escapeHtml(e.id)}" aria-expanded="${_openDetails.has(e.id)}" aria-label="${escapeHtml(t("viewPicks"))} — ${escapeHtml(e.entryName)}">${escapeHtml(t("viewPicks"))}</button>`;
      box.appendChild(row);
      const detail = document.createElement("div");
      detail.className = "card picks-detail" + (_openDetails.has(e.id) ? "" : " hidden");
      detail.dataset.rankDetail = e.id;
      box.appendChild(detail);
      if (_openDetails.has(e.id)) mountDetail(detail, e, it.detail);
    });
  }
  function mountDetail(host, e, detail) {
    const s = state();
    const rows = picksSummaryRows(e).map(r => `<tr>${r.map(c => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("");
    host.innerHTML = `<table class="rules-table picks-table"><thead><tr><th>${escapeHtml(t("receiptPhase"))}</th><th>${escapeHtml(t("receiptGame"))}</th><th>${escapeHtml(t("receiptTeamA"))}</th><th>${escapeHtml(t("receiptScore"))}</th><th>${escapeHtml(t("receiptTeamB"))}</th><th>${escapeHtml(t("receiptWinner"))}</th></tr></thead><tbody>${rows || `<tr><td colspan="6">${escapeHtml(t("noPicksYet"))}</td></tr>`}</tbody></table>
      ${whyHtml(e, detail)}
      <div class="detail-bracket"></div>`;
    if (CONFIG.knockout.drawFixesPath && E.phaseDrawLocked(s, DATA, "oitavas")) {
      const def = Core.defineBracket(E.bracketSpec(s, DATA));
      const picks = {};
      koIds().forEach(id => { if (e.picks.ties[id]) picks[id] = e.picks.ties[id]; });
      View.mount($(".detail-bracket", host), {
        def, seeds: E.bracketSeeds(s, DATA), picks, mode: "winner", readOnly: true,
        t: bracketLabels, flag, teamLabel: clubName, seedLabel, idPrefix: "rk-" + e.id, showProgress: false,
        annotate: id => {
          const pts = ["first", "second", "single"].reduce((n, leg) => n + ((detail.matches[id + ":" + leg] || {}).pts || 0), 0) + ((detail.ties[id] || {}).pts || 0);
          return E.getTie(s, DATA, id) && E.getTie(s, DATA, id).advanceSide ? t("pointsLine", { pts }) : "";
        },
      });
    }
  }
  function renderPodium() {
    const el = $("#podiumBanner");
    if (!el) return;
    const st = E.finalStandings(state(), DATA, CONFIG);
    if (!st) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    const meta = { 1: ["🥇", "podiumChampion"], 2: ["🥈", "podiumRunnerUp"], 3: ["🥉", "podiumThird"] };
    el.innerHTML = `<div class="podium-title">${escapeHtml(t("podiumTitle"))}</div>
      <p class="muted">🏆 ${escapeHtml(clubLabel(st.champion))} · 🥈 ${escapeHtml(clubLabel(st.runnerUp))}</p>
      <div class="podium-grid">${st.payouts.map(p => `
      <div class="podium-card"><div class="podium-medal">${meta[p.place][0]}</div><div class="podium-place">${escapeHtml(t(meta[p.place][1]))}</div>
      <div class="podium-name">${escapeHtml(p.entryName)}</div><div class="podium-amount">${escapeHtml(usd(p.amount))}</div>
      ${p.tied ? `<div class="podium-tied-note">${escapeHtml(t("podiumTiedNote"))}</div>` : ""}</div>`).join("")}</div>`;
    el.classList.remove("hidden");
  }

  /* ── games ── */
  function groupTable(g) {
    const s = state(), rows = {};
    (s.groups[g] || []).forEach(c => { rows[c] = { c, p: 0, j: 0, sg: 0, gp: 0 }; });
    for (let r = 1; r <= 6; r++) Object.values((s.phases["grupos-" + r] || {}).matches || {}).forEach(m => {
      if (m.group !== g || m.goalsHome == null || m.goalsAway == null || !rows[m.home] || !rows[m.away]) return;
      const h = rows[m.home], a = rows[m.away];
      h.j++; a.j++; h.gp += m.goalsHome; a.gp += m.goalsAway; h.sg += m.goalsHome - m.goalsAway; a.sg += m.goalsAway - m.goalsHome;
      if (m.goalsHome > m.goalsAway) h.p += 3; else if (m.goalsHome < m.goalsAway) a.p += 3; else { h.p++; a.p++; }
    });
    return Object.values(rows).sort((x, y) => y.p - x.p || y.sg - x.sg || y.gp - x.gp);
  }
  function legScore(m) { return m && m.goalsA != null ? `<b>${escapeHtml(m.goalsA)} × ${escapeHtml(m.goalsB)}</b>` : "×"; }
  function renderGames() {
    const box = $("#gamesList");
    if (!box) return;
    const s = state();
    const lbl = $("#gamesUpdatedLabel");
    if (lbl) lbl.textContent = (s.example ? t("exampleBadge") + " · " : "") + DATA.updatedLabel;
    let html = "";
    DATA.phases.forEach(p => {
      const ph = s.phases[p.id];
      if (p.format === "GROUP_ROUND") return;
      html += `<div class="card games-phase" data-games-phase="${p.id}"><h3>${escapeHtml(t("phase." + p.id))} <span class="muted small">${escapeHtml((p.weeks || []).map(fmtDay).join(" / "))}</span></h3>`;
      if (!ph) { html += `<p class="muted">${escapeHtml(t("lc.WAITING_FOR_OFFICIAL_DRAW"))}</p></div>`; return; }
      html += p.tieIds.map(id => {
        const tie = ph.ties[id], tm = E.officialTieTeams(s, DATA, id);
        const side = (team, ref) => team ? clubLabel(team) : ref ? pathLabel(E.parseRef(ref)) : "?";
        const legs = E.legsFor(p.format).map(leg => {
          const m = E.tieLeg(tie, leg);
          return `<span class="pill">${escapeHtml(legLabel(leg))} · ${escapeHtml(fmtDateTime(m && m.kickoff))}</span> ${legScore(m)}`;
        }).join(" ");
        const q = E.officialQualified(s, DATA, id);
        return `<div class="game-row"><span class="match-badge">${escapeHtml(id)}</span> ${escapeHtml(side(tm.teamA, tie.sideA))} × ${escapeHtml(side(tm.teamB, tie.sideB))} ${legs}${q ? ` <span class="ok">→ ${escapeHtml(clubName(q))}</span>` : ""}${distForTie(p, id, tm)}</div>`;
      }).join("") + "</div>";
    });
    const letters = Object.keys(s.groups || {}).sort();
    const groupsHtml = letters.length ? `<div class="group-grid">${letters.map(g => `<div class="card group-card"><h3>${escapeHtml(t("groupShort", { g }))}</h3>
      <table class="rules-table"><thead><tr><th>${escapeHtml(t("tblClub"))}</th><th>${escapeHtml(t("tblPts"))}</th><th>${escapeHtml(t("tblGames"))}</th><th>${escapeHtml(t("tblGd"))}</th></tr></thead><tbody>
      ${groupTable(g).map(r => `<tr><td>${escapeHtml(clubLabel(r.c))}</td><td>${r.p}</td><td>${r.j}</td><td>${r.sg}</td></tr>`).join("")}</tbody></table></div>`).join("")}</div>`
      : `<div class="card"><p class="muted">${escapeHtml(t("groupsNotDrawn", { d: fmtDay(DATA.draws.groups.date) }))}</p></div>`;
    // O bolão começa na fase de grupos (2026-12-03): `html` só tem as fases do mata-mata.
    box.innerHTML = `<h3 class="section-sub">${escapeHtml(t("stageGroups"))}</h3>${groupsHtml}${groupDistHtml()}
      <h3 class="section-sub">${escapeHtml(t("stageKnockout"))}</h3>${html}
      <div class="card"><h3>${escapeHtml(t("qualifiedTitle"))}</h3><p class="muted">${escapeHtml(t("qualifiedHelp"))}</p><ul class="qualified-list">${DATA.qualified.map(q =>
        `<li><span class="pill">${escapeHtml(q.slot)}</span> ${q.club ? escapeHtml(clubLabel(q.club)) : `<i>${escapeHtml(t("berthOpen"))}</i>`} <span class="muted small">· ${escapeHtml(t("entryAt." + q.entry))} · ${escapeHtml(q.status)}</span></li>`).join("")}</ul></div>`;
  }

  /* ── rules ── */
  function renderRules() {
    const box = $("#rulesContent");
    if (!box) return;
    const sc = CONFIG.scoring, pz = CONFIG.prizes;
    const pct = x => Math.round(x * 100) + "%";
    box.innerHTML = `
      <div class="card pending-approval" role="note"><strong>${escapeHtml(t("rulesStatusTitle"))}</strong><p>${escapeHtml(t("rulesStatusText"))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesScoringTitle"))}</h3><table class="rules-table"><tbody>
        <tr><td>${escapeHtml(t("scoreExact"))}</td><td>${sc.match.exact}</td></tr>
        <tr><td>${escapeHtml(t("scoreResult"))}</td><td>${sc.match.result}</td></tr>
        <tr><td>${escapeHtml(t("scoreSide"))}</td><td>${sc.match.side}</td></tr>
        <tr><td>${escapeHtml(t("scoreAdvance"))}</td><td>${sc.tieBonus}</td></tr>
        <tr><td>${escapeHtml(t("scoreChampion"))}</td><td>+${sc.bonus.champion}</td></tr>
        <tr><td>${escapeHtml(t("scoreRunnerUp"))}</td><td>+${sc.bonus.runnerUp}</td></tr>
      </tbody></table><p class="footer-note">${escapeHtml(t("rulesExclusiveNote"))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesMainTitle"))}</h3><ul class="rules-list">
        <li>${escapeHtml(t("rulesEntryFee", { fee: CONFIG.entryFee }))}</li>
        <li>${escapeHtml(t("rulesPrize", { a: pct(pz.first), b: pct(pz.second), c: pct(pz.third) }))}</li>
        <li>${escapeHtml(t("rulesPrizeTie"))}</li>
        <li>${escapeHtml(t("rulesStart"))}</li>
        <li>${escapeHtml(t("rulesFormat"))}</li>
        <li>${escapeHtml(t("rulesWindows"))}</li>
        <li>${escapeHtml(t("rulesBracket"))}</li>
        <li>${escapeHtml(t("rulesSlot"))}</li>
        <li>${escapeHtml(t("rulesScoreBasis"))}</li>
        <li>${escapeHtml(t("rulesPenalties"))}</li>
        <li>${escapeHtml(t("rulesStandingsTie"))}</li>
        <li>${escapeHtml(t("rulesDrawRule"))}</li>
        <li>${escapeHtml(t("rulesRegistration"))}</li>
        <li>${escapeHtml(t("rulesInformal"))}</li>
      </ul></div>
      ${koExamplesCard()}
      <div class="card pending-approval" role="note"><h3>${escapeHtml(t("rulesOpenTitle"))}</h3><ul class="rules-list">
        <li>${escapeHtml(t("rulesOpenBracketPath"))}</li><li>${escapeHtml(t("rulesOpenGroupBonus"))}</li>
      </ul><p class="footer-note">${escapeHtml(CONFIG.transparency.disclaimer)}</p></div>`;
  }

  /* ── admin (LOCAL PREVIEW: nothing leaves this browser) ── */
  function renderAdmin() {
    const box = $("#adminArea");
    if (!box) return;
    const s = state();
    const resultRows = [];
    DATA.phases.forEach(p => {
      if (p.format === "GROUP_ROUND" || !s.phases[p.id]) return;
      p.tieIds.forEach(id => {
        const tie = s.phases[p.id].ties[id], tm = E.officialTieTeams(s, DATA, id);
        const known = tm.teamA && tm.teamB;
        E.legsFor(p.format).forEach(leg => {
          const m = tie.legs[leg] || {};
          resultRows.push(`<div class="admin-result" data-result="${id}" data-leg="${leg}"><span class="match-badge">${escapeHtml(id)}</span>
            <span>${escapeHtml(legLabel(leg))}: ${escapeHtml(clubName(tm.teamA) || "?")} × ${escapeHtml(clubName(tm.teamB) || "?")}</span>
            <input type="number" min="0" max="20" data-r="goalsA" value="${escapeHtml(m.goalsA ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: clubName(tm.teamA) || "A", leg: legLabel(leg), tie: id }))}"${known ? "" : " disabled"}>
            <input type="number" min="0" max="20" data-r="goalsB" value="${escapeHtml(m.goalsB ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: clubName(tm.teamB) || "B", leg: legLabel(leg), tie: id }))}"${known ? "" : " disabled"}>
            <select data-r="advanceSide" aria-label="${escapeHtml(t("penaltiesWinner"))} ${escapeHtml(id)}"${known ? "" : " disabled"}><option value="">${escapeHtml(t("penaltiesWinner"))}</option><option value="A"${tie.advanceSide === "A" ? " selected" : ""}>${escapeHtml(clubName(tm.teamA) || "A")}</option><option value="B"${tie.advanceSide === "B" ? " selected" : ""}>${escapeHtml(clubName(tm.teamB) || "B")}</option></select>
            <button type="button" class="small-btn" data-save-result${known ? "" : " disabled"}>${escapeHtml(t("save"))}</button></div>`);
        });
      });
    });
    const entries = E.liveEntries(s);
    const entryRows = entries.map(e => `<div class="admin-entry"><b>${escapeHtml(e.entryName)}</b> <span class="muted">${escapeHtml(e.code)}</span>
      <label class="inline"><input type="checkbox" data-paid="${escapeHtml(e.id)}"${s.paid[e.id] ? " checked" : ""}> ${escapeHtml(t("paymentPaid"))}</label>
      <button type="button" class="danger small-btn" data-del="${escapeHtml(e.id)}">${escapeHtml(t("deleteEntry"))}</button></div>`).join("") || `<p class="muted">${escapeHtml(t("noEntries"))}</p>`;
    const phaseOpts = ["grupos", "mata-mata"].map(k => `<option value="${k}">${escapeHtml(t("drawTarget." + k))}</option>`).join("");
    box.innerHTML = `
      <div class="card preview-note" role="note">${escapeHtml(t("adminLocalNote"))}</div>
      <div class="card"><h3>${escapeHtml(t("adminExampleTitle"))}</h3><p class="muted">${escapeHtml(t("adminExampleHelp"))}</p>
        <div class="button-row">${["groups", "knockout", "done"].map(k => `<button type="button" class="secondary small-btn" data-example="${k}">${escapeHtml(t("example." + k))}</button>`).join("")}</div></div>
      <div class="card"><h3>${escapeHtml(t("adminDrawTitle"))}</h3><p class="muted">${escapeHtml(t("adminDrawHelp"))}</p>
        <label><span>${escapeHtml(t("adminDrawPhase"))}</span><select id="drawPhase">${phaseOpts}</select></label>
        <label><span>${escapeHtml(t("adminDrawJson"))}</span><textarea id="drawJson" rows="6" spellcheck="false"></textarea></label>
        <div class="button-row"><button type="button" id="registerDraw">${escapeHtml(t("adminRegister"))}</button></div></div>
      <div class="card"><h3>${escapeHtml(t("adminResults"))}</h3>${resultRows.join("") || `<p class="muted">${escapeHtml(t("adminNoTies"))}</p>`}</div>
      <div class="card"><h3>${escapeHtml(t("adminReceipts"))}</h3>${entryRows}</div>
      <div class="card admin-toolbar"><button type="button" class="secondary small-btn" id="exportJson">${escapeHtml(t("adminJsonBackup"))}</button>
        <button type="button" class="danger small-btn" id="clearAll">${escapeHtml(t("adminClearLocal"))}</button></div>`;
    $$("[data-example]", box).forEach(b => b.addEventListener("click", () => {
      const keep = { entries: s.entries, deletedIds: s.deletedIds, paid: s.paid };
      setState(Object.assign(E.buildExampleState(DATA, CONFIG, now(), b.dataset.example), keep, { resultsAt: new Date(now()).toISOString() }));
      afterOperatorChange(); showToast(t("exampleLoaded"), "success");
    }));
    $("#registerDraw", box).addEventListener("click", () => {
      try {
        const draw = JSON.parse($("#drawJson", box).value);
        const target = $("#drawPhase", box).value;
        let ns;
        // Só grupos e mata-mata: as preliminares não são fases do bolão (decisão 2026-12-03).
        if (target === "grupos") ns = E.registerGroupDraw(state(), DATA, draw);
        else if (target === "mata-mata") ns = E.registerKnockoutDraw(state(), DATA, draw);
        else throw new Error(target);
        setState(ns); afterOperatorChange(); showToast(t("savedLocal"), "success");
      } catch (err) { showToast(t("adminDrawError", { msg: err.message }), "error"); }
    });
    $$("[data-save-result]", box).forEach(btn => btn.addEventListener("click", () => {
      const row = btn.closest("[data-result]");
      try {
        setState(E.saveLegResult(state(), DATA, row.dataset.result, row.dataset.leg, {
          goalsA: $('[data-r="goalsA"]', row).value, goalsB: $('[data-r="goalsB"]', row).value,
          advanceSide: $('[data-r="advanceSide"]', row).value || null, status: "FINAL" }));
        state().resultsAt = new Date(now()).toISOString(); saveState(); // G1: "Atualizado há X min" (só exibição)
        afterOperatorChange();
      } catch (err) { showToast(err.message, "error"); }
    }));
    $$("[data-paid]", box).forEach(cb => cb.addEventListener("change", () => { s.paid[cb.dataset.paid] = cb.checked; saveState(); renderRanking(); }));
    $$("[data-del]", box).forEach(b => b.addEventListener("click", () => {
      if (!confirm(t("deleteConfirm"))) return;
      s.deletedIds.push(b.dataset.del); saveState(); renderAdmin(); renderRanking(); renderEntryHead();
    }));
    $("#exportJson", box).addEventListener("click", () => downloadBlob(`bolao-lib2027-preview-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state(), null, 2), "application/json"));
    $("#clearAll", box).addEventListener("click", () => {
      if (!confirm(t("clearDataConfirm"))) return;
      setState(E.emptyState()); editingId = ""; work = { ties: {}, groupMatches: {} }; afterOperatorChange();
    });
  }
  function afterOperatorChange() { renderAdmin(); renderEntryHead(); renderWindows(); renderRanking(); renderGames(); updateCountdown(); renderUx(); }

  /* ── countdown: next cutoff of any open window ── */
  function updateCountdown() {
    const el = $("#countdown"), lbl = $("#cutoffLabel");
    const s = state(), n = now();
    const cuts = E.openWindows(s, DATA, CONFIG, n).map(w => ({ w, c: E.windowLifecycle(s, DATA, CONFIG, w, n).cutoffMs })).sort((a, b) => a.c - b.c);
    if (!el || !lbl) return;
    if (!cuts.length) { el.textContent = "—"; lbl.textContent = t("nothingOpen"); return; }
    const ms = cuts[0].c - n, d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
    el.textContent = t("countdownFmt", { d, h, m });
    lbl.textContent = t("nextCutoff", { what: windowTitle(cuts[0].w) });
  }

  /* ── revamp 2027: componentes de bolao/shared/js/pool_ux.js (só apresentação) ── */
  // Clubes fora da briga (perderam um confronto do mata-mata já decidido) e o pódio oficial.
  function realOutcome() {
    const s = state(), eliminated = new Set();
    DATA.phases.forEach(p => {
      if (p.format === "GROUP_ROUND" || !s.phases[p.id]) return;
      p.tieIds.forEach(id => {
        const q = E.officialQualified(s, DATA, id);
        if (!q) return;
        const tm = E.officialTieTeams(s, DATA, id), loser = q === tm.teamA ? tm.teamB : tm.teamA;
        if (loser) eliminated.add(loser);
      });
    });
    const fin = E.finalDecided(s, DATA);
    return { eliminated, champion: fin ? fin.champion : null, runnerUp: fin ? fin.runnerUp : null };
  }
  // E2: teto nos jogos JÁ CADASTRADOS (sem placar = máximo) + classificados em aberto + bônus vivos.
  function inPlay(e, pod, real) {
    const s = state(), sc = CONFIG.scoring;
    let left = 0;
    DATA.phases.forEach(p => {
      const ph = s.phases[p.id];
      if (!ph) return;
      if (p.format === "GROUP_ROUND") {
        Object.keys(ph.matches || {}).forEach(mid => { const m = ph.matches[mid]; if (m.goalsHome == null || m.goalsAway == null) left += sc.match.exact; });
        return;
      }
      p.tieIds.forEach(id => {
        if (!ph.ties || !ph.ties[id]) return;
        E.legsFor(p.format).forEach(leg => { if (!E.hasScore(E.tieLeg(ph.ties[id], leg))) left += sc.match.exact; });
        if (!E.officialQualified(s, DATA, id)) left += sc.tieBonus;
      });
    });
    if (!real.champion) {
      if (UX.pickState(pod.champion, "champion", real) === "alive") left += sc.bonus.champion;
      if (UX.pickState(pod.runnerUp, "runnerUp", real) === "alive") left += sc.bonus.runnerUp;
    }
    return left;
  }
  // D2: "por que X pontos" de cada jogo que já pontuou, a partir do detalhe do motor.
  function whyHtml(e, detail) {
    const s = state(), sc = CONFIG.scoring, rows = [];
    const cfg = (a, b) => ({ scoring: { exactScore: sc.match.exact, result: sc.match.result, oneTeamGoals: sc.match.side }, combine: "exclusive", teamA: a, teamB: b });
    Object.keys(detail.matches || {}).sort().forEach(key => {
      const d = detail.matches[key], parts = key.split(":");
      let a = "", b = "", pk = {}, real = {};
      if (parts.length === 1) {
        const pid = E.phaseOfGroupMatch(s, key), m = pid && s.phases[pid].matches[key];
        if (!m) return;
        a = clubName(m.home); b = clubName(m.away);
        const g = (e.picks.groupMatches || {})[key] || {};
        pk = { goalsA: g.goalsHome, goalsB: g.goalsAway }; real = { goalsA: m.goalsHome, goalsB: m.goalsAway };
      } else {
        const tm = E.officialTieTeams(s, DATA, parts[0]), tie = E.getTie(s, DATA, parts[0]);
        a = clubName(tm.teamA); b = clubName(tm.teamB);
        const tp = (e.picks.ties || {})[parts[0]] || {};
        pk = parts[1] === "single" ? (E.singleMatchOf(tp.legs) || {}) : ((tp.legs || {})[parts[1]] || {});
        real = E.tieLeg(tie, parts[1]) || {};
      }
      const mp = { pts: d.pts, exact: d.type === "exact", resultCorrect: d.type === "result",
        goalsACorrect: d.type === "side" && pk.goalsA === real.goalsA, goalsBCorrect: d.type === "side" && pk.goalsB === real.goalsB };
      rows.push(`<li><b>${escapeHtml(parts[0])}${parts[1] ? " · " + escapeHtml(legLabel(parts[1])) : ""}</b> ${escapeHtml(a)} × ${escapeHtml(b)}${UX.whyHtml(mp, cfg(a, b), lang)}</li>`);
    });
    Object.keys(detail.ties || {}).sort().forEach(id => {
      const d = detail.ties[id];
      if (!d.pts) return;
      const line = UX.pointsWhy({ pts: d.pts, advanceCorrect: true }, { scoring: { advance: sc.tieBonus }, advanceTeam: clubName(E.officialQualified(s, DATA, id)) }, lang).lines[0];
      rows.push(`<li><b>${escapeHtml(id)}</b> ${escapeHtml(line)}</li>`);
    });
    if (!rows.length) return "";
    return `<div class="ux-panel" data-ux-why-list><h4>${escapeHtml(UX.t(lang, "why_title"))}</h4><ul class="ux-why">${rows.join("")}</ul></div>`;
  }
  // H1: distribuição dos palpites, só com a janela do jogo fechada.
  function closedPhase(phaseId) { return E.phaseLifecycle(state(), DATA, CONFIG, phaseId, now()).state === E.LIFECYCLE.PICKS_CLOSED; }
  function distBlock(picks, a, b) {
    const d = UX.distribution(picks);
    if (!d.n) return "";
    return `<details class="ux-dist-wrap"><summary>${escapeHtml(UX.t(lang, "dist_btn", { n: d.n }))}</summary>${UX.distHtml(d, a, b, lang)}</details>`;
  }
  function distForTie(p, id, tm) {
    if (!closedPhase(p.id)) return "";
    const leg = E.legsFor(p.format)[0];
    const picks = E.liveEntries(state()).map(e => {
      const tp = (e.picks.ties || {})[id] || {};
      const l = leg === "single" ? (E.singleMatchOf(tp.legs) || {}) : ((tp.legs || {})[leg] || {});
      return { name: e.entryName, goalsA: l.goalsA, goalsB: l.goalsB };
    });
    return distBlock(picks, clubName(tm.teamA), clubName(tm.teamB));
  }
  function groupDistHtml() {
    const s = state(), rows = [];
    DATA.phases.filter(p => p.format === "GROUP_ROUND" && s.phases[p.id] && closedPhase(p.id)).forEach(p => {
      Object.values(s.phases[p.id].matches || {}).sort((a, b) => a.id.localeCompare(b.id)).forEach(m => {
        const picks = E.liveEntries(s).map(e => { const g = (e.picks.groupMatches || {})[m.id] || {}; return { name: e.entryName, goalsA: g.goalsHome, goalsB: g.goalsAway }; });
        const blk = distBlock(picks, clubName(m.home), clubName(m.away));
        if (blk) rows.push(`<div class="game-row"><span class="match-badge">${escapeHtml(m.id)}</span> ${escapeHtml(clubLabel(m.home))} × ${escapeHtml(clubLabel(m.away))}${blk}</div>`);
      });
    });
    return rows.length ? `<div class="card" data-ux-group-dist><h3>${escapeHtml(UX.t(lang, "dist_title"))}</h3>${rows.join("")}</div>` : "";
  }
  // C3: editar por código (a prévia procura nas entradas deste navegador).
  function loadForEdit(entry) {
    selectEntry(entry.id);
    renderWizard(3);
    $("#windowsList")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function renderWizard(step) {
    UX.mountEditWizard($("#uxWizard"), { lang, step: step || (editingId ? 3 : 1),
      find: code => E.liveEntries(state()).find(e => String(e.code || "").toUpperCase() === code) || null, onLoad: loadForEdit });
  }
  function renderUx() {
    const how = $("#uxHowTo");
    if (how) how.innerHTML = UX.howToHtml({ what: t("uxWhat"), fee: CONFIG.entryFee }, lang);
    const ko = $("#uxKoNote");
    if (ko) ko.textContent = UX.koNote("90", lang);
    // C1 (fase 2): o pedido de reenvio só liga com o banco ligado (prévia: desligado, explicando por quê).
    const DBC = CONFIG.database || {}, rsOn = DBC.enabled === true && DBC.provider === "supabase" && !!DBC.url && !!DBC.anonKey;
    UX.mountResend($("#uxResend"), { lang, backendReady: rsOn,
      onResend: rsOn ? UX.resendViaRpc({ url: DBC.url, anonKey: DBC.anonKey, poolId: "lib2027", lang: () => lang }) : null });
    UX.simNote($("#uxSim"), simulated, lang);
    renderWizard();
    UX.mountStatus($("#uxStatus"), () => {
      const st = state(), now_ = now(), reg = E.registrationState(st, DATA, CONFIG, now_);
      const open = E.openWindows(st, DATA, CONFIG, now_).map(w => E.windowLifecycle(st, DATA, CONFIG, w, now_).cutoffMs).sort((a, b) => a - b)[0];
      const started = !reg.open && !reg.notYetOpen;
      return { lang, preview: !!CONFIG.preview, finished: !!E.finalDecided(st, DATA), started,
        cutoffMs: reg.open ? reg.closesAtMs : (started ? (open != null ? open : reg.closesAtMs) : NaN),
        event: reg.open ? UX.t(lang, "ev_first") : "" };
    });
    const freshCfg = () => { const at = Date.parse(state().resultsAt || ""); return { lang, updatedMs: Number.isFinite(at) ? at : undefined }; };
    UX.mountFreshness($("#uxRankFresh"), freshCfg);
    UX.mountFreshness($("#uxGamesFresh"), freshCfg);
  }

  /* ── wiring ── */
  function renderAll() {
    applyLanguage();
    updateCountdown();
    renderEntryHead();
    renderWindows();
    renderRanking();
    renderGames();
    renderRules();
    if ($("#admin.page.active")) renderAdmin();
    const banner = $("#exampleBanner");
    if (banner) banner.classList.toggle("hidden", !state().example);
    renderUx();
  }
  function initEvents() {
    $$(".nav [data-section]").forEach(b => b.addEventListener("click", () => showSection(b.dataset.section)));
    $$("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));
    $("#saveEntry")?.addEventListener("click", saveEntry);
    $("#smartPick")?.addEventListener("click", () => simulate(false));
    $("#randomPick")?.addEventListener("click", () => simulate(true));
    $("#rankingList")?.addEventListener("click", ev => {
      const btn = ev.target.closest("[data-rank-toggle]");
      if (!btn) return;
      const id = btn.dataset.rankToggle;
      const detail = $(`[data-rank-detail="${CSS.escape(id)}"]`);
      if (!detail) return;
      const open = detail.classList.toggle("hidden") === false;
      btn.setAttribute("aria-expanded", String(open));
      if (open) {
        _openDetails.add(id);
        const e = E.liveEntries(state()).find(x => x.id === id);
        if (e) mountDetail(detail, e, E.scoreEntry(e, state(), DATA, CONFIG).detail);
      } else _openDetails.delete(id);
    });
    $("#heroToggle")?.addEventListener("click", () => {
      const body = $("#heroBody"), btn = $("#heroToggle");
      const hidden = body.classList.toggle("hidden");
      btn.setAttribute("aria-expanded", String(!hidden));
      btn.textContent = hidden ? "▲" : "▼";
    });
  }

  function init() {
    try { const saved = localStorage.getItem(CONFIG.langKey); if (LANGS.includes(saved)) lang = saved; }
    catch (_e) { /* default language */ }
    const draft = loadDraft();
    if (draft) {
      editingId = draft.editingId && E.liveEntries(state()).some(e => e.id === draft.editingId) ? draft.editingId : "";
      work = { ties: Object.assign({}, (draft.picks || {}).ties), groupMatches: Object.assign({}, (draft.picks || {}).groupMatches) };
    }
    initEvents();
    renderAll();
    setInterval(updateCountdown, 30000);
    UX.watchVersion({ lang: () => lang }); // G2: aviso de versão nova
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
