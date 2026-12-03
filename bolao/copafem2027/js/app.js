/*
 * Copa do Mundo Feminina - 2027 — bolão app (PRÉVIA NÃO PUBLICADA).
 *
 * Shell, sections, ranking rows, podium and receipt follow the golden master bolao/copa2026.
 * The knockout picks use the shared bracket component (bolao/shared/bracket/): bracket_core.js
 * owns state/propagation/invalidation/scoring, bracket_view.js renders the tree.
 *
 * Persistence is LOCAL ONLY (localStorage key CONFIG.storeKey). There is no database client,
 * no e-mail client and no network call in this file — see index.html's CSP (connect-src 'self').
 */
(function () {
  "use strict";
  const CONFIG = window.BOLAO_CONFIG;
  const DATA = window.BOLAO_DATA;
  const I18N = window.BOLAO_I18N;
  const Core = window.BolaoBracket;
  const View = window.BolaoBracketView;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const LANGS = ["pt-BR", "es", "en-US"];
  const DRAFT_KEY = "bolao_copafem_2027_draft_v1";
  let lang = "pt-BR";

  const DEF = Core.defineBracket({
    rounds: DATA.knockoutRounds,
    matches: DATA.knockoutMatches,
    final: DATA.finalMatch,
    thirdPlace: DATA.thirdPlaceMatch,
  });
  const RULES = {
    scoring: CONFIG.scoring,
    bonus: CONFIG.bonus,
    advanceRule: (CONFIG.rules && CONFIG.rules.advanceRule) || "slot",
    pickMode: (CONFIG.rules && CONFIG.rules.pickMode) || "score",
  };
  const KO_BY_ID = Object.fromEntries(DATA.knockoutMatches.map(m => [m.id, m]));
  const GROUPS = Object.keys(DATA.groups);

  /* ── utils ── */
  function escapeHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function t(key, vars) {
    const dict = I18N[lang] || {}, base = I18N["pt-BR"] || {};
    const s = dict[key] != null ? dict[key] : base[key] != null ? base[key] : key;
    return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ""));
  }
  function flag(name) { return (DATA.flags && DATA.flags[name]) || "🏳️"; }
  function usd(n) { return window.BOLAO_MONEY ? window.BOLAO_MONEY.usd(n) : "US$ " + Number(n).toFixed(2); }
  function formatDate(iso) {
    try {
      return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(iso + "T12:00:00Z"));
    } catch (_e) { return iso; } // Intl unavailable: the raw ISO date is still correct, just less pretty
  }
  function venueCity(code) { const v = DATA.venues[code] || ""; return v.split(", ").pop() || t("venueTbd"); }
  function generateId() { return "fem27-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
  function receiptCode(e) {
    let h = 0; const s = e.id + "|" + e.createdAt;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "FEM27-" + h.toString(16).toUpperCase().padStart(8, "0");
  }
  function showToast(msg, type = "info") {
    let box = $(".bolao-toasts");
    if (!box) { box = document.createElement("div"); box.className = "bolao-toasts"; box.setAttribute("aria-live", "polite"); document.body.appendChild(box); }
    const el = document.createElement("div");
    el.className = `bolao-toast ${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }
  function downloadBlob(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ── local state (no remote) ── */
  function emptyState() { return { entries: [], deletedIds: [], paid: {}, results: {}, officialSeeds: {}, exampleMode: false }; }
  let _state = null;
  function state() {
    if (_state) return _state;
    try {
      const raw = localStorage.getItem(CONFIG.storeKey);
      _state = Object.assign(emptyState(), raw ? JSON.parse(raw) : {});
    } catch (_e) { _state = emptyState(); } // storage blocked/corrupt: run in memory only
    return _state;
  }
  function saveState() {
    try { localStorage.setItem(CONFIG.storeKey, JSON.stringify(state())); }
    catch (_e) { showToast(t("storageUnavailable"), "warn"); }
  }
  function liveEntries() {
    const s = state(), del = new Set(s.deletedIds || []);
    return (s.entries || []).filter(e => !del.has(e.id));
  }

  /* ── seeds ── */
  function officialSeeds() {
    const s = state();
    if (Object.keys(s.officialSeeds || {}).length) return s.officialSeeds;
    if (Object.keys(DATA.officialSeeds || {}).length) return DATA.officialSeeds;
    return s.exampleMode ? DATA.exampleSeeds : {};
  }
  function usingExample() {
    const s = state();
    return !Object.keys(s.officialSeeds || {}).length && !Object.keys(DATA.officialSeeds || {}).length && !!s.exampleMode;
  }
  function seedMode() { return (CONFIG.bracket && CONFIG.bracket.seedMode) || "official"; }
  let groupPicks = {};
  function entrySeeds() { return seedMode() === "groupPicks" ? Core.seedsFromGroupPicks(groupPicks) : officialSeeds(); }
  function seedsComplete(seeds) { return DEF.seedKeys.every(k => !!seeds[k]); }
  function seedLabel(key) {
    const m = /^([12])([A-H])$/.exec(key);
    return m ? t(m[1] === "1" ? "seedFirst" : "seedSecond", { group: m[2] }) : key;
  }
  function groupTeams(g) {
    return (DATA.groups[g] || []).map((team, i) => team || null).filter(Boolean);
  }

  /* ── cutoff ── */
  function isPastCutoff() { return Date.now() >= new Date(CONFIG.cutoffIso).getTime(); }
  function updateCountdown() {
    const el = $("#countdown"), lbl = $("#cutoffLabel");
    if (lbl) lbl.textContent = t("cutoffLabel");
    if (!el) return;
    const ms = new Date(CONFIG.cutoffIso).getTime() - Date.now();
    if (ms <= 0) { el.textContent = t("closed"); return; }
    const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
    el.textContent = t("countdownFmt", { d, h, m });
  }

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
    applyLanguage();
    if (bracket) bracket.relabel();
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

  /* ── entry: seeds source + bracket ── */
  let bracket = null;
  function bracketLabels(k, v) {
    const key = "bkt." + k;
    const s = t(key, v);
    return s === key ? undefined : s;
  }
  function mountBracket(picks) {
    const host = $("#bracketMount");
    if (!host) return;
    bracket = View.mount(host, {
      def: DEF,
      seeds: entrySeeds(),
      picks: picks || {},
      mode: RULES.pickMode,
      readOnly: isPastCutoff(),
      t: bracketLabels,
      flag,
      seedLabel,
      matchMeta: id => { const m = KO_BY_ID[id]; return m ? `${formatDate(m.date)} · ${venueCity(m.venue)}` : ""; },
      stackWith: { "3P": "F" },
      idPrefix: "entry-bkt",
      showProgress: false,
      onChange: () => { updateProgress(); saveDraft(); },
    });
    updateProgress();
  }
  function updateProgress() {
    if (!bracket) return;
    const r = bracket.resolve();
    const pt = $("#progressText"), pb = $("#progressBar");
    if (pt) pt.textContent = `${r.progress.done}/${r.progress.total}`;
    if (pb) {
      const pct = r.progress.total ? Math.round(r.progress.done / r.progress.total * 100) : 0;
      pb.style.width = pct + "%";
      pb.parentElement.setAttribute("aria-valuenow", String(pct));
    }
    const champ = $("#championPreview");
    if (champ) {
      const c = r.podium.champion;
      champ.textContent = c ? t("championPreview", { team: `${flag(c)} ${c}` }) : "";
    }
  }

  function renderSeedSource() {
    const box = $("#seedSourceCard");
    if (!box) return;
    if (seedMode() === "groupPicks") { renderGroupPicker(box); return; }
    const seeds = officialSeeds();
    let html = `<h3>${escapeHtml(t("seedOfficialTitle"))}</h3>`;
    if (usingExample()) {
      html += `<p class="preview-note">${escapeHtml(t("seedExampleOn"))}</p>
        <button type="button" class="secondary small-btn" id="exampleOff">${escapeHtml(t("seedExampleOff"))}</button>`;
    } else if (seedsComplete(seeds)) {
      html += `<p class="muted">${escapeHtml(t("seedOfficialReady"))}</p>`;
    } else {
      html += `<p class="muted">${escapeHtml(t("seedOfficialPending"))}</p>
        <button type="button" class="small-btn" id="exampleOn">${escapeHtml(t("seedExampleBtn"))}</button>`;
    }
    box.innerHTML = html;
    $("#exampleOn", box)?.addEventListener("click", () => { state().exampleMode = true; saveState(); onSeedsChanged(); });
    $("#exampleOff", box)?.addEventListener("click", () => { state().exampleMode = false; saveState(); onSeedsChanged(); });
  }

  // Pre-tournament mode (seedMode "groupPicks"): pick 1st/2nd of each group; the bracket is
  // seeded from those picks and reconciles live when a group pick changes.
  function renderGroupPicker(box) {
    const rows = GROUPS.map(g => {
      const teams = groupTeams(g);
      const opts = (sel) => [`<option value="">${escapeHtml(t("selectOption"))}</option>`]
        .concat(teams.map(tm => `<option value="${escapeHtml(tm)}"${sel === tm ? " selected" : ""}>${escapeHtml(flag(tm) + " " + tm)}</option>`)).join("");
      const gp = groupPicks[g] || {};
      const disabled = teams.length < 2 ? " disabled" : "";
      return `<div class="group-pick" data-group="${g}">
        <strong>${escapeHtml(t("groupLabel"))} ${g}</strong>
        <label><span>${escapeHtml(t("groupFirst"))}</span><select data-gp="first"${disabled}>${opts(gp.first)}</select></label>
        <label><span>${escapeHtml(t("groupSecond"))}</span><select data-gp="second"${disabled}>${opts(gp.second)}</select></label>
      </div>`;
    }).join("");
    box.innerHTML = `<h3>${escapeHtml(t("groupPickTitle"))}</h3><p class="muted">${escapeHtml(t("groupPickHelp"))}</p><div class="group-pick-grid">${rows}</div>`;
    $$("select[data-gp]", box).forEach(sel => sel.addEventListener("change", () => {
      const g = sel.closest("[data-group]").dataset.group;
      groupPicks[g] = Object.assign({}, groupPicks[g], { [sel.dataset.gp]: sel.value || null });
      if (groupPicks[g].first && groupPicks[g].first === groupPicks[g].second) {
        groupPicks[g][sel.dataset.gp === "first" ? "second" : "first"] = null;
        renderGroupPicker(box);
      }
      onSeedsChanged();
    }));
  }

  function onSeedsChanged() {
    renderSeedSource();
    if (bracket) bracket.setSeeds(entrySeeds());
    updateProgress();
    saveDraft();
    renderGames();
  }

  /* ── simulators (informative helpers, like copa2026) ── */
  function strength(team) { return (DATA.strength && DATA.strength[team]) || 60; }
  function simulate(crazy) {
    if (!bracket) return;
    const seeds = entrySeeds();
    if (!seedsComplete(seeds)) { showToast(t("seedsMissing"), "warn"); return; }
    const done = bracket.resolve().progress.done;
    if (done && !confirm(t("overwritePicks"))) return;
    let picks = {};
    for (const id of DEF.order) {
      const rm = Core.resolve(DEF, seeds, picks).matches[id];
      const sa = strength(rm.teamA), sb = strength(rm.teamB);
      let ga, gb;
      if (crazy) { ga = Math.floor(Math.random() * 5); gb = Math.floor(Math.random() * 5); }
      else {
        const diff = sa - sb;
        ga = diff > 6 ? 2 : diff > 0 ? 1 : diff > -6 ? 1 : 0;
        gb = diff < -6 ? 2 : diff < 0 ? 1 : diff < 6 ? (diff === 0 ? 1 : 0) : 0;
      }
      const patch = { goalsA: ga, goalsB: gb };
      if (ga === gb) patch.advanceSide = (crazy ? Math.random() < 0.5 : sa >= sb) ? "A" : "B";
      picks = Core.applyPick(DEF, seeds, picks, id, patch).picks;
    }
    bracket.setPicks(picks);
    updateProgress();
    saveDraft();
  }

  /* ── draft (sessionStorage, 2h — copa2026 pattern) ── */
  function saveDraft() {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        at: Date.now(), picks: bracket ? bracket.getPicks() : {}, groupPicks,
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

  /* ── save entry (LOCAL ONLY) ── */
  function validateForm() {
    const name = ($("#entryName")?.value || "").trim();
    const payer = ($("#payerName")?.value || "").trim();
    const email = ($("#participantEmail")?.value || "").trim();
    const pm = $("#paymentMethod")?.value || "";
    if (!name) return t("requiredEntryName");
    if (!payer) return t("requiredPayerName");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return t("invalidEmail");
    if (!pm) return t("requiredPaymentMethod");
    return null;
  }
  function saveEntry() {
    if (isPastCutoff()) { showToast(t("cutoffClosed"), "error"); return; }
    const err = validateForm();
    if (err) { showToast(err, "error"); return; }
    const seeds = entrySeeds();
    if (!seedsComplete(seeds)) { showToast(t("seedsMissing"), "error"); return; }
    const picks = bracket.getPicks();
    const pending = Core.pendingMatches(DEF, seeds, picks, { mode: RULES.pickMode });
    if (pending.length) {
      const id = pending[0];
      showToast(t("missingPick", { match: id, n: pending.length }), "error");
      bracket.showRound(DEF.matches[id].round === "3P" ? "F" : DEF.matches[id].round);
      $(`[data-match="${id}"] input, [data-match="${id}"] button`)?.focus();
      return;
    }
    const entry = {
      id: generateId(),
      entryName: $("#entryName").value.trim(),
      payerName: $("#payerName").value.trim(),
      participantEmail: ($("#participantEmail").value || "").trim(),
      paymentMethod: $("#paymentMethod").value,
      seeds: Object.assign({}, seeds),
      groupPicks: seedMode() === "groupPicks" ? JSON.parse(JSON.stringify(groupPicks)) : undefined,
      picks,
      createdAt: new Date().toISOString(),
      diagnostics: { preview: true, example: usingExample(), siteVersion: CONFIG.siteVersion },
    };
    entry.code = receiptCode(entry);
    state().entries.push(entry);
    saveState();
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (_e) { /* nothing to clear */ }
    renderLatestReceipt(entry);
    renderRanking();
    showToast(t("savedLocal"), "success");
  }

  /* ── receipt (download only — never e-mailed) ── */
  function receiptHtml(e) {
    const r = Core.resolve(DEF, e.seeds, e.picks);
    const rows = DEF.order.map(id => {
      const m = r.matches[id], p = e.picks[id] || {};
      const adv = m.side === "A" ? m.teamA : m.side === "B" ? m.teamB : "";
      return `<tr><td>M${escapeHtml(id)}</td><td>${escapeHtml(m.teamA || "")}</td><td style="text-align:center">${escapeHtml(p.goalsA ?? "")} × ${escapeHtml(p.goalsB ?? "")}</td><td>${escapeHtml(m.teamB || "")}</td><td>${escapeHtml(adv)}</td></tr>`;
    }).join("");
    const pod = r.podium;
    return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(t("receiptTitle"))}</title></head>
<body style="font-family:system-ui,Arial,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111">
<h1 style="font-size:20px">${escapeHtml(t("receiptTitle"))}</h1>
<p style="background:#fff4d6;padding:8px 12px;border-radius:8px">${escapeHtml(t("receiptPreviewNote"))}</p>
<p><b>${escapeHtml(t("receiptCode"))}:</b> ${escapeHtml(e.code)}<br><b>${escapeHtml(t("receiptEntry"))}:</b> ${escapeHtml(e.entryName)}<br>
<b>${escapeHtml(t("receiptResponsible"))}:</b> ${escapeHtml(e.payerName)}<br><b>${escapeHtml(t("receiptPayment"))}:</b> ${escapeHtml(e.paymentMethod)}<br>
<b>${escapeHtml(t("receiptSentAt"))}:</b> ${escapeHtml(new Date(e.createdAt).toLocaleString(lang))}</p>
<h2 style="font-size:16px">${escapeHtml(t("receiptFinalPick"))}</h2>
<p>🥇 ${escapeHtml(pod.champion || "")} · 🥈 ${escapeHtml(pod.runnerUp || "")} · 🥉 ${escapeHtml(pod.third || "")} · 4º ${escapeHtml(pod.fourth || "")}</p>
<table style="border-collapse:collapse;width:100%;font-size:13px" border="1" cellpadding="6">
<thead><tr><th>${escapeHtml(t("receiptGame"))}</th><th>${escapeHtml(t("receiptTeamA"))}</th><th>${escapeHtml(t("receiptScore"))}</th><th>${escapeHtml(t("receiptTeamB"))}</th><th>${escapeHtml(t("receiptWinner"))}</th></tr></thead>
<tbody>${rows}</tbody></table></body></html>`;
  }
  function renderLatestReceipt(e) {
    const box = $("#latestReceiptBox");
    if (!box) return;
    box.innerHTML = `<h3>${escapeHtml(t("savedTitle"))}</h3><p>${escapeHtml(t("savedText"))}</p>
      <p><b>${escapeHtml(t("receiptCode"))}:</b> <code>${escapeHtml(e.code)}</code></p>
      <div class="button-row"><button type="button" id="dlReceipt">${escapeHtml(t("downloadHtml"))}</button></div>`;
    box.classList.remove("hidden");
    $("#dlReceipt", box).addEventListener("click", () => downloadBlob(`comprovante-${e.code}.html`, receiptHtml(e), "text/html"));
  }

  /* ── ranking (copa2026 cascade, via the shared core) ── */
  const _openDetails = new Set();
  const detailViews = {};
  function rankingCtx() { return { officialSeeds: officialSeeds() }; }
  function renderRanking() {
    const s = state(), box = $("#rankingList");
    if (!box) return;
    const entries = liveEntries();
    const paidCount = entries.filter(e => s.paid[e.id]).length;
    const pot = paidCount * (CONFIG.entryFee || 5);
    const potEl = $("#potValue");
    if (potEl) potEl.textContent = usd(pot);
    renderPodium(entries, pot);
    if (!entries.length) { box.innerHTML = `<div class="card"><p>${escapeHtml(t("noEntries"))}</p></div>`; return; }
    const ranked = Core.rankEntries(DEF, entries, s.results, RULES, rankingCtx());
    box.innerHTML = "";
    ranked.forEach(it => {
      const e = it.entry, sc = it.score;
      const medal = ["🥇", "🥈", "🥉"][it.rank - 1] || String(it.rank);
      const row = document.createElement("div");
      row.className = "rank-row ranking-row";
      const bonus = sc.bonus.total ? `<br><span class="muted">${escapeHtml(t("bonusLabel"))} +${sc.bonus.total}</span>` : "";
      const champ = sc.predictedPodium.champion ? `<span class="muted">🏆 ${escapeHtml(flag(sc.predictedPodium.champion) + " " + sc.predictedPodium.champion)}</span>` : "";
      row.innerHTML = `
<div class="rank-pos ranking-row__position">${escapeHtml(medal)}</div>
<div class="ranking-row__participant"><span class="ranking-row__name"><b>${escapeHtml(e.entryName)}</b></span><span class="ranking-row__metadata">${champ}${bonus}</span></div>
<div class="points ranking-row__score">${escapeHtml(sc.total)}</div>
<button type="button" class="secondary small-btn ranking-row__actions" data-rank-toggle="${escapeHtml(e.id)}" aria-expanded="${_openDetails.has(e.id)}" aria-label="${escapeHtml(t("viewPicks"))} — ${escapeHtml(e.entryName)}">${escapeHtml(t("viewPicks"))}</button>`;
      box.appendChild(row);
      const detail = document.createElement("div");
      detail.className = "card picks-detail" + (_openDetails.has(e.id) ? "" : " hidden");
      detail.dataset.rankDetail = e.id;
      box.appendChild(detail);
      if (_openDetails.has(e.id)) mountDetail(detail, e, sc);
    });
  }
  function mountDetail(host, e, sc) {
    detailViews[e.id] = View.mount(host, {
      def: DEF, seeds: e.seeds, picks: e.picks, mode: RULES.pickMode, readOnly: true,
      t: bracketLabels, flag, seedLabel, stackWith: { "3P": "F" }, idPrefix: "rk-" + e.id, showProgress: false,
      matchMeta: id => { const m = KO_BY_ID[id]; return m ? formatDate(m.date) : ""; },
      annotate: id => {
        const mp = sc.perMatch[id];
        if (!mp) return state().results[id] ? t("pointsZero") : "";
        return t("pointsLine", { pts: mp.pts }) + (mp.exact ? " · " + t("exactShort") : "");
      },
    });
  }
  function renderPodium(entries, pot) {
    const el = $("#podiumBanner");
    if (!el) return;
    const s = state();
    if (!(s.results[DATA.thirdPlaceMatch]?.advanceSide && s.results[DATA.finalMatch]?.advanceSide) || !entries.length || !pot) {
      el.classList.add("hidden"); el.innerHTML = ""; return;
    }
    const ranked = Core.rankEntries(DEF, entries, s.results, RULES, rankingCtx());
    const pays = Core.payouts(ranked, pot, CONFIG.prizes, { tieRule: CONFIG.rules.payoutTieRule });
    const meta = { 1: ["🥇", "podiumChampion"], 2: ["🥈", "podiumRunnerUp"], 3: ["🥉", "podiumThird"] };
    el.innerHTML = `<div class="podium-title">${escapeHtml(t("podiumTitle"))}</div><div class="podium-grid">${pays.map(p => `
      <div class="podium-card"><div class="podium-medal">${meta[p.rank][0]}</div><div class="podium-place">${escapeHtml(t(meta[p.rank][1]))}</div>
      <div class="podium-name">${escapeHtml(p.entryName)}</div><div class="podium-amount">${escapeHtml(usd(p.amount))}</div>
      ${p.tied ? `<div class="podium-tied-note">${escapeHtml(t("podiumTiedNote"))}</div>` : ""}</div>`).join("")}</div>`;
    el.classList.remove("hidden");
  }

  /* ── games ── */
  function renderGames() {
    const box = $("#gamesList");
    if (!box) return;
    const lbl = $("#gamesUpdatedLabel");
    if (lbl) lbl.textContent = DATA.updatedLabel;
    const pos = (slot) => {
      const g = slot[0], i = Number(slot[1]) - 1;
      const tm = (DATA.groups[g] || [])[i];
      return tm ? `${flag(tm)} ${tm}` : t("groupSlot", { group: g, n: slot[1] });
    };
    const groupsHtml = GROUPS.map(g => {
      const ms = DATA.groupMatches.filter(m => m.group === g);
      return `<div class="card group-card"><h3>${escapeHtml(t("groupLabel"))} ${escapeHtml(g)}</h3>
        <ul class="group-teams">${DATA.groups[g].map((tm, i) => `<li>${escapeHtml(tm ? flag(tm) + " " + tm : t("groupSlot", { group: g, n: i + 1 }))}</li>`).join("")}</ul>
        ${ms.map(m => `<div class="game-row"><span class="pill">${escapeHtml(formatDate(m.date))}</span> ${escapeHtml(pos(m.a))} × ${escapeHtml(pos(m.b))} <span class="muted">· ${escapeHtml(venueCity(m.venue))}${m.pairingTbc ? " · " + escapeHtml(t("pairingTbc")) : ""}</span></div>`).join("")}
      </div>`;
    }).join("");
    const res = Core.resolve(DEF, officialSeeds(), state().results, { mode: "winner" });
    const koHtml = DEF.rounds.map(r => `<div class="card"><h3>${escapeHtml(t("bkt.round." + r.id))}</h3>${r.matches.map(id => {
      const m = KO_BY_ID[id], rm = res.matches[id], rr = state().results[id];
      const side = (tm, sl) => tm ? `${flag(tm)} ${tm}` : placeholderFor(DEF.matches[id][sl]);
      const score = rr && rr.goalsA != null ? ` <b>${escapeHtml(rr.goalsA)} × ${escapeHtml(rr.goalsB)}</b> ` : " × ";
      return `<div class="game-row"><span class="match-badge">M${escapeHtml(id)}</span> <span class="pill">${escapeHtml(formatDate(m.date))}${m.timeBRT ? " · " + escapeHtml(m.timeBRT) + " BRT" : ""}</span> ${escapeHtml(side(rm.teamA, "slotA"))}${score}${escapeHtml(side(rm.teamB, "slotB"))} <span class="muted">· ${escapeHtml(DATA.venues[m.venue] || "")}</span></div>`;
    }).join("")}</div>`).join("");
    box.innerHTML = `<h3 class="section-sub">${escapeHtml(t("phaseGroup"))}</h3><div class="group-grid">${groupsHtml}</div>
      <h3 class="section-sub">${escapeHtml(t("knockoutTitle"))}</h3>${koHtml}`;
  }
  function placeholderFor(sl) {
    if (sl.kind === "winner") return t("bkt.slotWinner", { match: sl.match });
    if (sl.kind === "loser") return t("bkt.slotLoser", { match: sl.match });
    return seedLabel(sl.key);
  }

  /* ── rules ── */
  function renderRules() {
    const box = $("#rulesContent");
    if (!box) return;
    const sc = CONFIG.scoring, b = CONFIG.bonus, pz = CONFIG.prizes;
    const pct = (x) => Math.round(x * 100) + "%";
    box.innerHTML = `
      <div class="card pending-approval" role="note"><strong>${escapeHtml(t("rulesPendingTitle"))}</strong><p>${escapeHtml(t("rulesPendingText"))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesScoringTitle"))}</h3><table class="rules-table"><tbody>
        <tr><td>${escapeHtml(t("scoreExact"))}</td><td>${sc.exactScore}</td></tr>
        <tr><td>${escapeHtml(t("scoreAdvance"))}</td><td>${sc.advance}</td></tr>
        <tr><td>${escapeHtml(t("scoreOneTeamGoals"))}</td><td>${sc.oneTeamGoals}</td></tr>
        <tr><td>${escapeHtml(t("scoreChampion"))}</td><td>+${b.champion}</td></tr>
        <tr><td>${escapeHtml(t("scoreRunnerUp"))}</td><td>+${b.runnerUp}</td></tr>
        <tr><td>${escapeHtml(t("scoreThird"))}</td><td>+${b.third}</td></tr>
        <tr><td>${escapeHtml(t("scoreFourth"))}</td><td>+${b.fourth}</td></tr>
      </tbody></table><p class="footer-note">${escapeHtml(t("rulesGoalsNote"))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesMainTitle"))}</h3><ul class="rules-list">
        <li>${escapeHtml(t("rulesEntryFee", { fee: CONFIG.entryFee }))}</li>
        <li>${escapeHtml(t("rulesPrize", { a: pct(pz.first), b: pct(pz.second), c: pct(pz.third) }))}</li>
        <li>${escapeHtml(t("rulesFormat"))}</li>
        <li>${escapeHtml(t("rulesBracketPick"))}</li>
        <li>${escapeHtml(t("rulesConsistency"))}</li>
        <li>${escapeHtml(t("rulesValidScore"))}</li>
        <li>${escapeHtml(t("rulesTie"))}</li>
        <li>${escapeHtml(t("rulesBracket"))}</li>
        <li>${escapeHtml(t("rulesStandingsTie"))}</li>
        <li>${escapeHtml(t("rulesCutoff"))}</li>
        <li>${escapeHtml(t("rulesInformal"))}</li>
      </ul><p class="footer-note">${escapeHtml(CONFIG.transparency.disclaimer)}</p></div>`;
  }

  /* ── payment box ── */
  function renderPaymentBox() {
    const box = $("#paymentBox");
    if (!box) return;
    box.innerHTML = `<p class="muted">${escapeHtml(t("paymentNotOpen"))}</p>` +
      Object.entries(CONFIG.paymentMethods).map(([k, v]) => `<span class="pill">${escapeHtml(k)}: ${escapeHtml(v)}</span>`).join(" ");
  }

  /* ── admin (LOCAL PREVIEW: nothing leaves this browser) ── */
  function allTeams() { return Object.keys(DATA.flags).sort(); }
  function renderAdmin() {
    const box = $("#adminArea");
    if (!box) return;
    const s = state(), seeds = s.officialSeeds || {};
    const teamOpts = (sel) => `<option value="">—</option>` + allTeams().map(tm => `<option value="${escapeHtml(tm)}"${sel === tm ? " selected" : ""}>${escapeHtml(flag(tm) + " " + tm)}</option>`).join("");
    const seedRows = DEF.seedKeys.slice().sort((a, b) => a.slice(1).localeCompare(b.slice(1)) || a.localeCompare(b))
      .map(k => `<label><span>${escapeHtml(seedLabel(k))}</span><select data-seed="${escapeHtml(k)}">${teamOpts(seeds[k])}</select></label>`).join("");
    const res = Core.resolve(DEF, officialSeeds(), s.results, { mode: "winner" });
    const resRows = DEF.order.map(id => {
      const rm = res.matches[id], r = s.results[id] || {};
      const known = rm.teamA && rm.teamB;
      const dis = known ? "" : " disabled";
      return `<div class="admin-result" data-result="${escapeHtml(id)}"><span class="match-badge">M${escapeHtml(id)}</span>
        <span>${escapeHtml(rm.teamA || placeholderFor(DEF.matches[id].slotA))} × ${escapeHtml(rm.teamB || placeholderFor(DEF.matches[id].slotB))}</span>
        <input type="number" min="0" max="20" data-r="goalsA" value="${escapeHtml(r.goalsA ?? "")}" aria-label="${escapeHtml(t("goalsTeamA"))} M${escapeHtml(id)}"${dis}>
        <input type="number" min="0" max="20" data-r="goalsB" value="${escapeHtml(r.goalsB ?? "")}" aria-label="${escapeHtml(t("goalsTeamB"))} M${escapeHtml(id)}"${dis}>
        <select data-r="advanceSide" aria-label="${escapeHtml(t("winnerLabelAdv"))} M${escapeHtml(id)}"${dis}><option value="">—</option><option value="A"${r.advanceSide === "A" ? " selected" : ""}>${escapeHtml(rm.teamA || "A")}</option><option value="B"${r.advanceSide === "B" ? " selected" : ""}>${escapeHtml(rm.teamB || "B")}</option></select>
        <button type="button" class="small-btn" data-save-result${dis}>${escapeHtml(t("save"))}</button></div>`;
    }).join("");
    const entries = liveEntries();
    const entryRows = entries.map(e => `<div class="admin-entry"><b>${escapeHtml(e.entryName)}</b> <span class="muted">${escapeHtml(e.code)}</span>
      <label class="inline"><input type="checkbox" data-paid="${escapeHtml(e.id)}"${s.paid[e.id] ? " checked" : ""}> ${escapeHtml(t("paymentPaid"))}</label>
      <button type="button" class="danger small-btn" data-del="${escapeHtml(e.id)}">${escapeHtml(t("deleteEntry"))}</button></div>`).join("") || `<p class="muted">${escapeHtml(t("noEntries"))}</p>`;
    box.innerHTML = `
      <div class="card preview-note" role="note">${escapeHtml(t("adminLocalNote"))}</div>
      <div class="card"><h3>${escapeHtml(t("adminQualifiers"))}</h3><p class="muted">${escapeHtml(t("adminQualifiersHelp"))}</p>
        <div class="form-grid admin-seeds">${seedRows}</div>
        <div class="button-row"><button type="button" id="saveSeeds">${escapeHtml(t("save"))}</button>
        <button type="button" class="secondary" id="clearSeeds">${escapeHtml(t("clear"))}</button></div></div>
      <div class="card"><h3>${escapeHtml(t("adminResults"))}</h3>${resRows}</div>
      <div class="card"><h3>${escapeHtml(t("adminReceipts"))}</h3>${entryRows}</div>
      <div class="card admin-toolbar"><button type="button" class="secondary small-btn" id="exportJson">${escapeHtml(t("adminJsonBackup"))}</button>
        <button type="button" class="danger small-btn" id="clearAll">${escapeHtml(t("adminClearLocal"))}</button></div>`;
    $("#saveSeeds", box).addEventListener("click", () => {
      const next = {};
      $$("select[data-seed]", box).forEach(sel => { if (sel.value) next[sel.dataset.seed] = sel.value; });
      const vals = Object.values(next);
      if (new Set(vals).size !== vals.length) { showToast(t("adminDupTeam"), "error"); return; }
      s.officialSeeds = next; saveState(); onSeedsChanged(); renderAdmin(); renderRanking(); showToast(t("savedLocal"), "success");
    });
    $("#clearSeeds", box).addEventListener("click", () => { s.officialSeeds = {}; saveState(); onSeedsChanged(); renderAdmin(); });
    $$("[data-save-result]", box).forEach(btn => btn.addEventListener("click", () => {
      const row = btn.closest("[data-result]"), id = row.dataset.result;
      const ga = Core.parseScore($('[data-r="goalsA"]', row).value), gb = Core.parseScore($('[data-r="goalsB"]', row).value);
      let side = $('[data-r="advanceSide"]', row).value;
      if (ga === null || gb === null) { showToast(t("invalidScore") + " M" + id, "error"); return; }
      if (ga !== gb) side = ga > gb ? "A" : "B";
      if (!side) { showToast(t("tieNeedsAdvance") + " M" + id, "error"); return; }
      s.results[id] = { goalsA: ga, goalsB: gb, advanceSide: side };
      saveState(); renderAdmin(); renderRanking(); renderGames();
    }));
    $$("[data-paid]", box).forEach(cb => cb.addEventListener("change", () => { s.paid[cb.dataset.paid] = cb.checked; saveState(); renderRanking(); }));
    $$("[data-del]", box).forEach(b => b.addEventListener("click", () => {
      if (!confirm(t("deleteConfirm"))) return;
      s.deletedIds.push(b.dataset.del); saveState(); renderAdmin(); renderRanking();
    }));
    $("#exportJson", box).addEventListener("click", () => downloadBlob(`bolao-copafem2027-preview-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(s, null, 2), "application/json"));
    $("#clearAll", box).addEventListener("click", () => {
      if (!confirm(t("clearDataConfirm"))) return;
      _state = emptyState(); saveState(); onSeedsChanged(); renderAdmin(); renderRanking();
    });
  }

  /* ── wiring ── */
  function renderAll() {
    applyLanguage();
    updateCountdown();
    renderSeedSource();
    renderPaymentBox();
    renderRanking();
    renderGames();
    renderRules();
    if ($("#admin.page.active")) renderAdmin();
    const save = $("#saveEntry");
    if (save) save.disabled = isPastCutoff();
  }
  function initEvents() {
    $$(".nav [data-section]").forEach(b => b.addEventListener("click", () => showSection(b.dataset.section)));
    $$("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));
    $("#saveEntry")?.addEventListener("click", saveEntry);
    $("#smartPick")?.addEventListener("click", () => simulate(false));
    $("#randomPick")?.addEventListener("click", () => simulate(true));
    ["#entryName", "#payerName", "#paymentMethod"].forEach(s => $(s)?.addEventListener("input", saveDraft));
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
        const e = liveEntries().find(x => x.id === id);
        if (e) mountDetail(detail, e, Core.scoreEntry(DEF, e, state().results, RULES, rankingCtx()));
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
      groupPicks = draft.groupPicks || {};
      if ($("#entryName")) $("#entryName").value = draft.entryName || "";
      if ($("#payerName")) $("#payerName").value = draft.payerName || "";
      if ($("#paymentMethod")) $("#paymentMethod").value = draft.paymentMethod || "";
    }
    initEvents();
    renderAll();
    mountBracket(draft ? draft.picks : {});
    setInterval(updateCountdown, 30000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
