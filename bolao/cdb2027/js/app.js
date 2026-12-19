/*
 * Copa do Brasil - 2027 — bolão app (PRÉVIA NÃO PUBLICADA, INERTE).
 *
 * Shell, seções, ranking, pódio e comprovante seguem o golden master (bolao/copa2026) pelo mesmo
 * caminho do app da Copa Feminina 2027. Regras e motor: js/engine.js (transcrição do CDB2026). Palpites do
 * mata-mata em CHAVE (bolao/shared/bracket/, modo "winner") — a chave decide quem avança e
 * propaga; os placares de cada perna ficam no painel de placares logo abaixo, porque um confronto
 * da Copa do Brasil pode ter uma ou duas pernas (o componente guarda um placar só por jogo).
 *
 * Persistência SÓ LOCAL (localStorage CONFIG.storeKey). Nenhum cliente de banco ou e-mail, nenhuma
 * chamada de rede neste arquivo — ver o CSP do index.html (connect-src 'self').
 */
(function () {
  "use strict";
  const CONFIG = window.CDB2027_CONFIG;
  const DATA = window.CDB2027_DATA;
  const I18N = window.CDB2027_I18N;
  const Core = window.BolaoBracket;
  const View = window.BolaoBracketView;
  const E = window.CDB2027Engine;
  // Revamp 2027 (docs/bolao/REVAMP.md): selo/prazo, frescor, versão nova, por que X pontos,
  // desempate, prêmio, campeão/vice em jogo, distribuição, assistente de edição, aviso de
  // duplicada e erros por campo. Só apresentação: a pontuação continua toda em js/engine.js.
  const UX = window.BOLAO_UX;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const LANGS = ["pt-BR", "es", "en-US"];
  const DRAFT_KEY = "bolao_cdb2027_draft_v1";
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
  function fmtDateTime(ms) {
    if (ms == null) return t("tbd");
    try {
      return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(ms)) + " BRT";
    } catch (_e) { return new Date(ms).toISOString(); } // Intl unavailable: ISO is still correct
  }
  function fmtDay(iso) { return window.BOLAO_UI.fmtDay(iso, lang); }
  function phaseName(id) { return t("phase." + id); }
  function generateId() { return "cdb27-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
  function receiptCode(e) {
    let h = 0; const s = e.id + "|" + e.createdAt;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "CDB27-" + h.toString(16).toUpperCase().padStart(8, "0");
  }
  function showToast(msg, type = "info") { window.BOLAO_UI.showToast(msg, type, 3800); }
  function downloadBlob(filename, content, type) { window.BOLAO_UI.downloadBlob(filename, content, type); }
  function errText(e) { return e && e.code ? t("err." + e.code) + (e.message.includes(": ") ? " — " + e.message.split(": ").slice(1).join(": ") : "") : String(e && e.message || e); }

  /* ── estado local ── */
  let _state = null;
  function state() {
    if (_state) return _state;
    try {
      const raw = localStorage.getItem(CONFIG.storeKey);
      _state = Object.assign(E.emptyState(), raw ? JSON.parse(raw) : {});
    } catch (_e) { _state = E.emptyState(); } // storage blocked/corrupt: run in memory only
    return _state;
  }
  function setState(next) {
    _state = next;
    try { localStorage.setItem(CONFIG.storeKey, JSON.stringify(next)); }
    catch (_e) { showToast(t("storageUnavailable"), "warn"); }
  }
  function now() { return Date.now(); }

  /* ── i18n / nav ── */
  function applyLanguage() {
    document.documentElement.lang = lang;
    $$("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$("[data-lang]").forEach(b => b.setAttribute("aria-pressed", b.dataset.lang === lang ? "true" : "false"));
  }
  function setLang(code) {
    if (!LANGS.includes(code)) return;
    lang = code;
    try { localStorage.setItem(CONFIG.langKey, code); } catch (_e) { /* language choice is a convenience */ }
    renderAll();
    mountBlocks(currentPicks());
  }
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

  /* ── fases ── */
  function phaseStatusHtml() {
    const s = state();
    const rows = DATA.phases.map(p => {
      const lc = E.phaseLifecycle(s, DATA, CONFIG, p.id, now());
      const when = lc.cutoffMs != null ? fmtDateTime(lc.cutoffMs) : "";
      return `<li class="phase-row" data-phase="${escapeHtml(p.id)}" data-state="${escapeHtml(lc.state)}">
        <span class="phase-row__name">${escapeHtml(phaseName(p.id))}</span>
        <span class="pill phase-pill phase-pill--${escapeHtml(lc.state.toLowerCase())}">${escapeHtml(t("lc." + lc.state))}</span>
        <span class="muted phase-row__meta">${escapeHtml(t("shape." + p.shape))} · ${escapeHtml(p.dates.map(fmtDay).join(", "))}${when ? " · " + escapeHtml(t("cutoffAt", { when })) : ""}</span></li>`;
    }).join("");
    return `<h3>${escapeHtml(t("phasesTitle"))}</h3><ul class="phase-list">${rows}</ul>`;
  }

  /* ── entrada: chave por bloco + painel de placares ── */
  let editing = null;            // entrada local sendo editada (null = nova)
  let ctrls = {};                // blockId -> {ctl, def, seeds, tieIds}
  function bracketLabels(k, v) {
    if (k === "matchTitle") return tieLabel(v.match);
    if (k.indexOf("round.") === 0) return phaseName(k.slice(6));
    const key = "bkt." + k, s = t(key, v);
    return s === key ? undefined : s;
  }
  function tieLabel(id) { return t("tieLabel", { id }); }
  function tieMeta(id) {
    const tie = state().ties[id];
    if (!tie) return "";
    const ks = E.readLegs(tie).map(rl => rl.match && rl.match.kickoff ? new Date(rl.match.kickoff).getTime() : null).filter(x => x != null);
    return ks.length ? fmtDateTime(Math.min.apply(null, ks)) : t("tbd");
  }
  function currentPicks() {
    const out = Object.assign({}, editing ? editing.picks : {});
    Object.values(ctrls).forEach(c => Object.assign(out, c.ctl.getPicks()));
    return out;
  }
  function mountBlocks(picks) {
    const host = $("#blocksMount");
    if (!host) return;
    host.textContent = "";
    ctrls = {};
    const s = state();
    DATA.blocks.forEach(b => {
      const eb = E.editableBracket(s, DATA, CONFIG, b.id, picks || {}, now());
      if (!eb) return;
      const card = document.createElement("section");
      card.className = "card block-card";
      card.dataset.block = b.id;
      const h = document.createElement("h3");
      h.textContent = t("block." + b.id);
      const help = document.createElement("p");
      help.className = "muted";
      help.textContent = t("blockHelp");
      const mount = document.createElement("div");
      mount.className = "bracket-host";
      const panel = document.createElement("div");
      panel.className = "score-panel";
      panel.dataset.panel = b.id;
      card.append(h, help, mount, panel);
      host.appendChild(card);
      const subset = {};
      eb.tieIds.forEach(id => { if (picks && picks[id]) subset[id] = picks[id]; });
      let ctl = null;
      ctl = View.mount(mount, {
        def: eb.def, seeds: eb.seeds, picks: subset, mode: "winner", readOnly: false,
        t: bracketLabels, idPrefix: "bkt-" + b.id, showProgress: true,
        matchMeta: tieMeta,
        annotate: id => legsSummary(ctl ? ctl.getPicks()[id] : subset[id], id),
        onChange: (p, changes) => { reconcileScores(b.id, changes); },
      });
      ctrls[b.id] = { ctl, def: eb.def, seeds: eb.seeds, tieIds: eb.tieIds, panel };
      renderPanel(b.id);
    });
    const none = !Object.keys(ctrls).length;
    $("#noOpenPhase")?.classList.toggle("hidden", !none);
    $("#saveEntry") && ($("#saveEntry").disabled = none);
    updateProgress();
  }
  function legsSummary(pick, id) {
    const tie = state().ties[id];
    if (!tie || !pick || !pick.legs) return "";
    return E.legsOf(tie.shape).map(leg => {
      const pl = pick.legs[leg];
      return pl && pl.goalsHome != null && pl.goalsAway != null ? `${t("leg." + leg)} ${pl.goalsHome}×${pl.goalsAway}` : "";
    }).filter(Boolean).join(" · ");
  }
  // Clicar no time que o placar contradiz apaga o placar (mesmo comportamento do componente no
  // modo "score"): o placar nunca pode dizer uma coisa e a chave outra.
  function reconcileScores(blockId) {
    const c = ctrls[blockId];
    const picks = c.ctl.getPicks();
    let changed = false;
    Object.keys(picks).forEach(id => {
      const tie = state().ties[id], p = picks[id];
      const agg = tie ? E.pickAggregate(tie.shape, p) : null;
      if (agg && agg.A !== agg.B && p.advanceSide && p.advanceSide !== (agg.A > agg.B ? "A" : "B")) {
        picks[id] = Object.assign({}, p, { legs: {} });
        changed = true;
        announce(t("scoreClearedFor", { tie: tieLabel(id) }));
      }
    });
    if (changed) c.ctl.setPicks(picks);
    renderPanel(blockId);
    updateProgress();
    saveDraft();
  }
  function announce(msg) { const el = $("#entryStatus"); if (el) el.textContent = msg; }
  function teamsOf(blockId, id) {
    const r = ctrls[blockId].ctl.resolve().matches[id];
    return { A: r.teamA, B: r.teamB };
  }
  function renderPanel(blockId) {
    const c = ctrls[blockId], s = state();
    const picks = c.ctl.getPicks();
    const rows = c.def.order.map(id => {
      const tie = s.ties[id], teams = teamsOf(blockId, id), known = !!(teams.A && teams.B);
      const p = picks[id] || {};
      const legs = E.legsOf(tie.shape).map(leg => {
        const home = E.LEG_HOME[leg] === "A" ? teams.A : teams.B, away = E.LEG_HOME[leg] === "A" ? teams.B : teams.A;
        const pl = (p.legs && p.legs[leg]) || {};
        const dis = known ? "" : " disabled";
        const nm = (x) => escapeHtml(x || t("tbd"));
        return `<div class="leg-row" data-leg="${leg}"><span class="leg-name">${escapeHtml(t("leg." + leg))}</span>
          <label class="leg-team">${nm(home)} <input type="number" min="0" max="20" inputmode="numeric" data-g="goalsHome" value="${escapeHtml(pl.goalsHome ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: home || "?", leg: t("leg." + leg), tie: tieLabel(id) }))}"${dis}></label>
          <span aria-hidden="true">×</span>
          <label class="leg-team"><input type="number" min="0" max="20" inputmode="numeric" data-g="goalsAway" value="${escapeHtml(pl.goalsAway ?? "")}" aria-label="${escapeHtml(t("goalsOf", { team: away || "?", leg: t("leg." + leg), tie: tieLabel(id) }))}"${dis}> ${nm(away)}</label></div>`;
      }).join("");
      return `<div class="score-row" data-tie="${escapeHtml(id)}"><div class="score-row__head"><span class="match-badge">${escapeHtml(tieLabel(id))}</span>
        <span class="muted">${escapeHtml(phaseName(tie.phaseId))} · ${escapeHtml(t("shape." + tie.shape))}</span></div>${legs}
        <p class="auto-note score-note">${escapeHtml(pickNote(tie, p, teams, known))}</p></div>`;
    }).join("");
    c.panel.innerHTML = `<h4>${escapeHtml(t("scoresTitle"))}</h4>${rows}`;
    $$("input[data-g]", c.panel).forEach(inp => inp.addEventListener("input", () => onScore(blockId, inp)));
  }
  function pickNote(tie, p, teams, known) {
    if (!known) return t("waitingTeams");
    const agg = E.pickAggregate(tie.shape, p);
    if (!agg) return p.advanceSide ? t("needScores") : t("needScoresAndWinner");
    if (agg.A !== agg.B) return t("advByScore", { team: agg.A > agg.B ? teams.A : teams.B, a: agg.A, b: agg.B });
    return p.advanceSide ? t("advByPens", { team: p.advanceSide === "A" ? teams.A : teams.B }) : t("drawPickPens");
  }
  function onScore(blockId, inp) {
    const c = ctrls[blockId];
    const row = inp.closest("[data-tie]"), id = row.dataset.tie;
    const tie = state().ties[id];
    const legs = {};
    E.legsOf(tie.shape).forEach(leg => {
      const lr = $(`[data-leg="${leg}"]`, row);
      const v = (k) => { const x = $(`input[data-g="${k}"]`, lr).value; return x === "" ? null : Number(x); };
      legs[leg] = { goalsHome: v("goalsHome"), goalsAway: v("goalsAway") };
    });
    const prev = c.ctl.getPicks()[id] || {};
    const patch = { legs };
    const agg = E.pickAggregate(tie.shape, { legs });
    if (agg && agg.A !== agg.B) patch.advanceSide = agg.A > agg.B ? "A" : "B";
    else patch.advanceSide = prev.advanceSide || null;
    const r = Core.applyPick(c.def, c.seeds, c.ctl.getPicks(), id, patch, { mode: "winner" });
    c.ctl.setPicks(r.picks);
    const cleared = r.changes.filter(x => x.type === "cleared").map(x => tieLabel(x.match));
    if (cleared.length) announce(t("clearedDownstream", { list: cleared.join(", ") }));
    // Re-render do painel (times a jusante podem ter mudado) devolvendo o foco ao mesmo campo.
    const lr = inp.closest("[data-leg]");
    renderPanel(blockId);
    $(`[data-tie="${CSS.escape(id)}"] [data-leg="${lr.dataset.leg}"] input[data-g="${inp.dataset.g}"]`, c.panel)?.focus();
    updateProgress();
    saveDraft();
  }
  function pendingTies() {
    const out = [];
    Object.keys(ctrls).forEach(b => {
      const c = ctrls[b], picks = c.ctl.getPicks(), res = c.ctl.resolve().matches;
      c.def.order.forEach(id => {
        if (!(res[id].teamA && res[id].teamB)) return;   // lado desconhecido (fase anterior fechada sem palpite)
        const tie = state().ties[id];
        if (E.validateTiePick(tie, DATA, E.normalizePick(tie, DATA, picks[id] || {}))) out.push({ block: b, id });
      });
    });
    return out;
  }
  function updateProgress() {
    let total = 0;
    Object.values(ctrls).forEach(c => { total += c.def.order.length; });
    const pend = pendingTies().length, done = Math.max(0, total - pend);
    const pt = $("#progressText"), pb = $("#progressBar");
    if (pt) pt.textContent = `${done}/${total}`;
    if (pb) {
      const pct = total ? Math.round(done / total * 100) : 0;
      pb.style.width = pct + "%";
      pb.parentElement.setAttribute("aria-valuenow", String(pct));
    }
  }

  /* ── rascunho ── */
  function saveDraft() {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), picks: currentPicks(), editingId: editing ? editing.id : null,
        entryName: $("#entryName")?.value || "", payerName: $("#payerName")?.value || "", paymentMethod: $("#paymentMethod")?.value || "" }));
    } catch (_e) { /* draft is best-effort */ }
  }
  function loadDraft() {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
      return d && Date.now() - d.at < 2 * 3600e3 ? d : null;
    } catch (_e) { return null; } // unreadable draft = no draft
  }

  /* ── salvar (LOCAL) ── */
  function validateForm() {
    if (editing) return null;
    const name = ($("#entryName")?.value || "").trim(), payer = ($("#payerName")?.value || "").trim();
    const email = ($("#participantEmail")?.value || "").trim(), pm = $("#paymentMethod")?.value || "";
    // I1: além da mensagem, o campo — o erro aparece ao lado dele, com rolagem até lá.
    if (!name) return { msg: t("requiredEntryName"), field: "#entryName" };
    if (!payer) return { msg: t("requiredPayerName"), field: "#payerName" };
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { msg: t("invalidEmail"), field: "#participantEmail" };
    if (!pm) return { msg: t("requiredPaymentMethod"), field: "#paymentMethod" };
    return null;
  }
  function saveEntry() {
    UX.clearFieldErrors();
    const err = validateForm();
    if (err) { showToast(err.msg, "error"); UX.showFieldError($(err.field), err.msg, lang); return; }
    const pend = pendingTies();
    if (pend.length) {
      ctrls[pend[0].block].ctl.showRound(state().ties[pend[0].id].phaseId);
      const inp = $(`[data-panel="${CSS.escape(pend[0].block)}"] [data-tie="${CSS.escape(pend[0].id)}"] input`);
      showToast(t("missingPick", { n: pend.length, tie: tieLabel(pend[0].id) }), "error");
      UX.showFieldError(inp, t("missingPick", { n: pend.length, tie: tieLabel(pend[0].id) }), lang, $("#uxDup"));
      return;
    }
    // J2: o e-mail já tem entrada? Avisa ANTES de criar outra e oferece editar a existente.
    if (!editing && !_dupConfirmed) {
      const mine = UX.sameEmail(E.liveEntries(state()), ($("#participantEmail")?.value || "").trim());
      if (mine.length) {
        UX.askDuplicate($("#uxDup"), mine, { fee: CONFIG.entryFee, onEdit: loadForEdit,
          onNew: () => { _dupConfirmed = true; try { saveEntry(); } finally { _dupConfirmed = false; } } }, lang);
        return;
      }
    }
    const picks = {};
    Object.values(ctrls).forEach(c => {
      const ps = c.ctl.getPicks();
      c.def.order.forEach(id => { if (ps[id]) picks[id] = ps[id]; });
    });
    const entry = editing ? { id: editing.id } : {
      id: generateId(), entryName: $("#entryName").value.trim(), payerName: $("#payerName").value.trim(),
      participantEmail: ($("#participantEmail").value || "").trim(), paymentMethod: $("#paymentMethod").value,
      createdAt: new Date().toISOString(), diagnostics: { preview: true, siteVersion: CONFIG.siteVersion },
    };
    if (!editing) entry.code = receiptCode(entry);
    try {
      setState(E.savePicks(state(), DATA, CONFIG, entry, picks, now()));
    } catch (e) { showToast(errText(e), "error"); UX.showFieldError(null, errText(e), lang, $("#uxDup")); return; }
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (_e) { /* nothing to clear */ }
    const saved = state().entries.find(x => x.id === entry.id);
    editing = saved;
    renderEntryHeader();
    renderLatestReceipt(saved);
    renderRanking();
    renderWizard(4);
    showToast(t("savedLocal"), "success");
  }
  let _dupConfirmed = false;

  /* ── comprovante (só download) ── */
  function receiptHtml(e) {
    const s = state();
    const rows = DATA.phases.flatMap(p => E.tiesOfPhase(s, p.id)).filter(tie => e.picks[tie.id]).map(tie => {
      const p = e.picks[tie.id];
      const adv = p.advanceSide === "A" ? p.teamA : p.teamB;
      return `<tr><td>${escapeHtml(phaseName(tie.phaseId))}</td><td>${escapeHtml(tieLabel(tie.id))}</td><td>${escapeHtml(p.teamA || "")} × ${escapeHtml(p.teamB || "")}</td><td>${escapeHtml(legsSummary(p, tie.id))}</td><td>${escapeHtml(adv || "")}</td></tr>`;
    }).join("");
    return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(t("receiptTitle"))}</title></head>
<body style="font-family:system-ui,Arial,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111">
<h1 style="font-size:20px">${escapeHtml(t("receiptTitle"))}</h1>
<p style="background:#fff4d6;padding:8px 12px;border-radius:8px">${escapeHtml(t("receiptPreviewNote"))}</p>
<p><b>${escapeHtml(t("receiptCode"))}:</b> ${escapeHtml(e.code)}<br><b>${escapeHtml(t("receiptEntry"))}:</b> ${escapeHtml(e.entryName)}<br>
<b>${escapeHtml(t("receiptSentAt"))}:</b> ${escapeHtml(new Date(e.updatedAt || e.createdAt).toLocaleString(lang))}</p>
<table style="border-collapse:collapse;width:100%;font-size:13px" border="1" cellpadding="6">
<thead><tr><th>${escapeHtml(t("receiptPhase"))}</th><th>${escapeHtml(t("receiptTie"))}</th><th>${escapeHtml(t("receiptTeams"))}</th><th>${escapeHtml(t("receiptScore"))}</th><th>${escapeHtml(t("receiptWinner"))}</th></tr></thead>
<tbody>${rows}</tbody></table></body></html>`;
  }
  function renderLatestReceipt(e) {
    const box = $("#latestReceiptBox");
    if (!box || !e) return;
    box.innerHTML = `<h3>${escapeHtml(t("savedTitle"))}</h3><p>${escapeHtml(t("savedText"))} <b>${escapeHtml(UX.savedAt(Date.parse(e.updatedAt || e.createdAt) || Date.now(), lang))}</b></p>
      <p><b>${escapeHtml(t("receiptCode"))}:</b> <code>${escapeHtml(e.code)}</code></p>
      <div class="button-row"><button type="button" id="dlReceipt">${escapeHtml(t("downloadHtml"))}</button></div>`;
    box.classList.remove("hidden");
    $("#dlReceipt", box).addEventListener("click", () => downloadBlob(`comprovante-${e.code}.html`, receiptHtml(e), "text/html"));
  }

  /* ── cabeçalho da entrada (nova × editar) ── */
  function renderEntryHeader() {
    const s = state(), cs = E.entryCreationStatus(s, DATA, CONFIG, now());
    const sel = $("#entrySelect");
    if (sel) {
      const mine = E.liveEntries(s);
      sel.innerHTML = `<option value="">${escapeHtml(t("newEntryOption"))}</option>` +
        mine.map(e => `<option value="${escapeHtml(e.id)}"${editing && editing.id === e.id ? " selected" : ""}>${escapeHtml(e.entryName + " · " + e.code)}</option>`).join("");
    }
    $("#entryFields")?.classList.toggle("hidden", !!editing);
    const note = $("#entryCreationNote");
    if (note) {
      note.textContent = editing ? t("editingNote") : (cs.allowed ? t("lateEntryNote") : t("creation." + cs.reason));
      note.classList.toggle("warn-note", !editing && !cs.allowed);
    }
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
    box.innerHTML = "";
    const ranked = E.rankEntries(s, DATA, CONFIG, entries);
    // F1: mesma cascata do motor (rankKey): campeão -> vice -> placares exatos.
    const tbNotes = UX.tiebreakNotes(ranked, [
      { label: UX.t(lang, "tbl_champion"), get: sc => sc.detail.champion && sc.detail.champion.type === "exact" ? 1 : 0 },
      { label: UX.t(lang, "tbl_runnerUp"), get: sc => sc.detail.runnerUp && sc.detail.runnerUp.type === "exact" ? 1 : 0 },
      { label: UX.t(lang, "tbl_exact"), get: sc => sc.exact },
    ], lang);
    const real = realOutcome();
    ranked.forEach(it => {
      const e = it.entry, sc = it.score;
      const medal = ["🥇", "🥈", "🥉"][it.rank - 1] || String(it.rank);
      const pod = E.predictedPodium(s, DATA, e);
      // E1/E2: campeão e vice do palpite com o estado de cada um, e o máximo ainda possível.
      const picksHtml = `<span class="ux-picks">${UX.pickHtml(UX.t(lang, "ps_champ"), pod.champion, UX.pickState(pod.champion, "champion", real), lang)} ${UX.pickHtml(UX.t(lang, "ps_vice"), pod.runnerUp, UX.pickState(pod.runnerUp, "runnerUp", real), lang)}</span>` +
        UX.maxHtml(sc.total, inPlay(e, pod, real), lang) + (tbNotes[e.id] ? `<span class="ux-tb" data-ux-tb>${escapeHtml(tbNotes[e.id])}</span>` : "");
      const row = document.createElement("div");
      row.className = "rank-row ranking-row";
      row.innerHTML = `
<div class="rank-pos ranking-row__position">${escapeHtml(medal)}</div>
<div class="ranking-row__participant"><span class="ranking-row__name"><b>${escapeHtml(e.entryName)}</b></span><span class="ranking-row__metadata">${picksHtml} <span class="muted">${escapeHtml(t("exactCount", { n: sc.exact }))}</span></span></div>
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
    host.textContent = "";
    const s = state();
    DATA.blocks.forEach(b => {
      const sb = E.snapshotBracket(s, DATA, b.id, e.picks);
      if (!sb) return;
      const h = document.createElement("h4");
      h.textContent = t("block." + b.id);
      const m = document.createElement("div");
      host.append(h, m);
      const picks = {};
      Object.keys(e.picks).forEach(id => { if (sb.def.matches[id]) picks[id] = e.picks[id]; });
      View.mount(m, {
        def: sb.def, seeds: sb.seeds, picks, mode: "winner", readOnly: true, t: bracketLabels,
        idPrefix: "rk-" + e.id + "-" + b.id, showProgress: false, matchMeta: tieMeta,
        annotate: id => {
          const parts = [legsSummary(e.picks[id], id)];
          const tie = s.ties[id];
          let pts = 0, any = false;
          E.readLegs(tie).forEach(rl => { const d = sc.detail.legs[id + ":" + rl.leg]; if (d) { pts += d.pts; any = true; } });
          if (sc.detail.ties[id]) { pts += sc.detail.ties[id].pts; any = true; }
          if (any) parts.push(t("pointsLine", { pts }));
          // D2: o motivo de cada perna e do classificado, em linguagem simples.
          const why = whyTie(e, id, sc);
          if (why.length) parts.push(why.join(" · "));
          return parts.filter(Boolean).join(" · ");
        },
      });
    });
    if (!host.childNodes.length) host.textContent = t("noPicksYet");
  }
  function renderPodium() {
    const el = $("#podiumBanner");
    if (!el) return;
    const po = E.payouts(state(), DATA, CONFIG);
    if (!po) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    const meta = { 1: ["🥇", "podiumChampion"], 2: ["🥈", "podiumRunnerUp"], 3: ["🥉", "podiumThird"] };
    el.innerHTML = `<div class="podium-title">${escapeHtml(t("podiumTitle"))}</div>
      <p class="podium-sub">🏆 ${escapeHtml(po.champion)} · 🥈 ${escapeHtml(po.runnerUp)}</p><div class="podium-grid">${po.payouts.map(p => `
      <div class="podium-card"><div class="podium-medal">${meta[p.place][0]}</div><div class="podium-place">${escapeHtml(t(meta[p.place][1]))}</div>
      <div class="podium-name">${escapeHtml(p.entryName)}</div><div class="podium-amount">${escapeHtml(usd(p.amount))}</div>
      ${p.tied ? `<div class="podium-tied-note">${escapeHtml(t("podiumTiedNote"))}</div>` : ""}</div>`).join("")}</div>`;
    el.classList.remove("hidden");
  }

  /* ── jogos ── */
  function sideLabel(tie, side) {
    const s = state(), team = E.realTeam(s, tie, side);
    if (team) return team;
    const raw = side === "A" ? tie.sideA : tie.sideB;
    return E.isRef(raw) ? pathLabel(raw.winnerOf) : t("tbd");
  }
  // D1 (revamp fase 2): "Quem passar entre A e B" quando o confronto de origem já tem os dois times;
  // senão "Quem passar no confronto X (fase)". Nunca o id cru.
  function pathLabel(tieId) {
    const s = state(), src = s.ties && s.ties[tieId];
    const a = src && E.realTeam(s, src, "A"), b = src && E.realTeam(s, src, "B");
    if (a && b) return t("bkt.pathWinner", { a, b });
    return t("bkt.pathWinnerRound", { title: tieLabel(tieId), round: src ? phaseName(src.phaseId) : "" });
  }
  function renderGames() {
    const box = $("#gamesList"), s = state();
    if (!box) return;
    const lbl = $("#gamesUpdatedLabel");
    if (lbl) lbl.textContent = DATA.updatedLabel;
    box.innerHTML = DATA.phases.map(p => {
      const ties = E.tiesOfPhase(s, p.id);
      const body = ties.length ? ties.map(tie => {
        const legs = E.readLegs(tie).map(rl => {
          const m = rl.match || {};
          const home = sideLabel(tie, rl.homeSide), away = sideLabel(tie, rl.homeSide === "A" ? "B" : "A");
          const score = m.goalsHome != null && m.goalsAway != null ? `<b>${escapeHtml(m.goalsHome)} × ${escapeHtml(m.goalsAway)}</b>` : "×";
          return `<div class="game-row" data-leg="${rl.leg}"><span class="pill">${escapeHtml(t("leg." + rl.leg))}</span> <span class="pill">${escapeHtml(m.kickoff ? fmtDateTime(new Date(m.kickoff).getTime()) : t("tbd"))}</span> ${escapeHtml(home)} ${score} ${escapeHtml(away)}${distFor(tie, rl, home, away)}</div>`;
        }).join("");
        const q = tie.qualifiedSide ? `<div class="qualified">✓ ${escapeHtml(t("qualified", { team: E.realTeam(s, tie, tie.qualifiedSide) }))}${tie.penalties ? " " + escapeHtml(t("onPens", { a: tie.penalties.A, b: tie.penalties.B })) : ""}</div>` : "";
        return `<div class="game-tie" data-tie="${escapeHtml(tie.id)}"><span class="match-badge">${escapeHtml(tieLabel(tie.id))}</span>${legs}${q}</div>`;
      }).join("") : `<p class="muted">${escapeHtml(t("awaitingDraw"))}</p>`;
      return `<div class="card" data-games-phase="${escapeHtml(p.id)}"><h3>${escapeHtml(phaseName(p.id))} <span class="muted">· ${escapeHtml(t("shape." + p.shape))} · ${escapeHtml(p.dates.map(fmtDay).join(", "))}</span></h3>${body}</div>`;
    }).join("");
  }

  /* ── regras ── */
  function renderRules() {
    const box = $("#rulesContent");
    if (!box) return;
    const m = CONFIG.scoring.match, pz = CONFIG.prizes, pct = (x) => Math.round(x * 100) + "%";
    const phaseRows = DATA.phases.map(p => `<tr><td>${escapeHtml(phaseName(p.id))}</td><td>${escapeHtml(t("shape." + p.shape))}</td><td>${escapeHtml(p.dates.map(fmtDay).join(", "))}</td><td>${escapeHtml(t("block." + p.block))}</td></tr>`).join("");
    box.innerHTML = `
      <div class="card pending-approval" role="note"><strong>${escapeHtml(t("rulesPendingTitle"))}</strong><p>${escapeHtml(t("rulesPendingText"))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesScoringTitle"))}</h3><table class="rules-table"><tbody>
        <tr><td>${escapeHtml(t("scoreExact"))}</td><td>${m.exact}</td></tr>
        <tr><td>${escapeHtml(t("scoreResult"))}</td><td>${m.result}</td></tr>
        <tr><td>${escapeHtml(t("scoreSide"))}</td><td>${m.side}</td></tr>
        <tr><td>${escapeHtml(t("scoreTie"))}</td><td>${CONFIG.scoring.tieBonus}</td></tr>
        <tr><td>${escapeHtml(t("scoreChampion"))}</td><td>+${CONFIG.scoring.bonus.champion}</td></tr>
        <tr><td>${escapeHtml(t("scoreRunnerUp"))}</td><td>+${CONFIG.scoring.bonus.runnerUp}</td></tr>
      </tbody></table></div>
      ${koExamplesCard()}
      <div class="card"><h3>${escapeHtml(t("rulesMainTitle"))}</h3><ul class="rules-list">
        <li>${escapeHtml(t("rulesEntryFee", { fee: CONFIG.entryFee }))}</li>
        <li>${escapeHtml(t("rulesPrize", { a: pct(pz.first), b: pct(pz.second), c: pct(pz.third) }))}</li>
        <li>${escapeHtml(t("rulesPrizeTie"))}</li>
        <li>${escapeHtml(t("rulesStandingsTie"))}</li>
        <li>${escapeHtml(t("rulesPhaseByPhase"))}</li>
        <li>${escapeHtml(t("rulesCutoff"))}</li>
        <li>${escapeHtml(t("rulesSlot"))}</li>
        <li>${escapeHtml(t("rulesPens"))}</li>
        <li>${escapeHtml(t("rulesLate"))}</li>
        <li>${escapeHtml(t("rulesScoreBasis"))}</li>
        <li>${escapeHtml(t("rulesDrawPending"))}</li>
        <li>${escapeHtml(t("rulesInformal"))}</li>
      </ul><p class="footer-note">${escapeHtml(CONFIG.transparency.disclaimer)}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesCalendarTitle"))}</h3><table class="rules-table"><thead><tr><th>${escapeHtml(t("receiptPhase"))}</th><th>${escapeHtml(t("formatCol"))}</th><th>${escapeHtml(t("datesCol"))}</th><th>${escapeHtml(t("blockCol"))}</th></tr></thead><tbody>${phaseRows}</tbody></table>
      <p class="footer-note">${escapeHtml(DATA.updatedLabel)}</p></div>`;
  }

  // D4 (revamp fase 2): exemplos pontuados pelo PRÓPRIO motor (E.matchPoints + o bônus de quem
  // avança do config); placar dos 90 minutos (decisão de 2026-12-18). Mudou a regra, a tabela muda
  // junto. Sem prorrogação nos exemplos: no regulamento 2026 o empate ia direto aos pênaltis.
  function koExamplesCard() {
    const m = CONFIG.scoring.match, bonus = CONFIG.scoring.tieBonus;
    const rows = UX.koExamples({ extraTime: false, combine: "exclusive",
      scoring: { exactScore: m.exact, result: m.result, oneTeamGoals: m.side, advance: bonus },
      score: (pick, real) => {
        const d = E.matchPoints({ goalsHome: pick.goalsA, goalsAway: pick.goalsB }, { goalsHome: real.goalsA, goalsAway: real.goalsB }, m);
        const pSide = pick.goalsA !== pick.goalsB ? (pick.goalsA > pick.goalsB ? "A" : "B") : pick.advanceSide;
        const advOk = pSide === real.advanceSide;
        return { pts: d.pts + (advOk ? bonus : 0), exact: d.type === "exact", resultCorrect: d.type === "result",
          goalsACorrect: d.type === "side" && pick.goalsA === real.goalsA, goalsBCorrect: d.type === "side" && pick.goalsB === real.goalsB, advanceCorrect: advOk };
      } }, lang);
    return `<div class="card" id="rulesExamples">${UX.examplesHtml(rows, lang, { lead: UX.koNote("90", lang), inCard: true })}</div>`;
  }

  function renderPaymentBox() {
    const box = $("#paymentBox");
    if (!box) return;
    // J3 (revamp fase 2): como pagar com botão de copiar; Pix sem chave pública = "peça ao organizador".
    box.innerHTML = UX.payHtml({ methods: CONFIG.paymentMethods, links: CONFIG.paymentLinks, pix: CONFIG.PIX, intro: t("paymentNotOpen") }, lang);
    UX.bindCopy(box, () => lang);
  }

  /* ── exemplo (prévia): confrontos SINTÉTICOS relativos a agora ── */
  function loadExample() {
    const base = now(), d = (days) => new Date(base + days * 864e5).toISOString();
    let s = E.emptyState();
    s.exampleMode = true;
    const at = new Date(base).toISOString();
    s = E.registerDraw(s, DATA, "fase-1", [1, 2, 3, 4].map(i => ({ id: "f1-" + i, sideA: `Exemplo ${2 * i - 1}`, sideB: `Exemplo ${2 * i}`, kickoffs: { single: d(10) } })), { at, source: "example" });
    s = E.registerDraw(s, DATA, "fase-2", [
      { id: "f2-1", sideA: { winnerOf: "f1-1" }, sideB: { winnerOf: "f1-2" }, kickoffs: { single: d(20) } },
      { id: "f2-2", sideA: { winnerOf: "f1-3" }, sideB: { winnerOf: "f1-4" }, kickoffs: { single: d(20) } },
    ], { at, source: "example" });
    s = E.registerDraw(s, DATA, "fase-3", [{ id: "f3-1", sideA: { winnerOf: "f2-1" }, sideB: { winnerOf: "f2-2" }, kickoffs: { single: d(27) } }], { at, source: "example" });
    s = E.registerDraw(s, DATA, "fase-5", [
      { id: "f5-1", sideA: "Exemplo 9", sideB: "Exemplo 10", kickoffs: { first: d(40), second: d(47) } },
      { id: "f5-2", sideA: "Exemplo 11", sideB: "Exemplo 12", kickoffs: { first: d(40), second: d(47) } },
    ], { at, source: "example" });
    s.exampleMode = true;
    setState(s);
    editing = null;
    renderAll();
    mountBlocks({});
  }

  /* ── admin (PRÉVIA LOCAL) ── */
  function parseDrawLines(text) {
    return text.split("\n").map(l => l.trim()).filter(Boolean).map(l => {
      const [id, a, b, k1, k2] = l.split(";").map(x => (x || "").trim());
      const side = (x) => /^W:/i.test(x) ? { winnerOf: x.slice(2).trim() } : x;
      const kickoffs = {};
      if (k1) kickoffs.single = kickoffs.first = k1;
      if (k2) kickoffs.second = k2;
      return { id, sideA: side(a), sideB: side(b), kickoffs };
    });
  }
  function renderAdmin() {
    const box = $("#adminArea"), s = state();
    if (!box) return;
    const phaseCards = DATA.phases.map(p => {
      const ties = E.tiesOfPhase(s, p.id), ph = s.phases[p.id] || {};
      const tieRows = ties.map(tie => {
        const legs = E.readLegs(tie).map(rl => {
          const m = rl.match || {};
          return `<div class="admin-result" data-tie="${escapeHtml(tie.id)}" data-leg="${rl.leg}"><span class="pill">${escapeHtml(t("leg." + rl.leg))}</span>
            <span>${escapeHtml(sideLabel(tie, rl.homeSide))} × ${escapeHtml(sideLabel(tie, rl.homeSide === "A" ? "B" : "A"))}</span>
            <input type="number" min="0" max="30" data-r="goalsHome" value="${escapeHtml(m.goalsHome ?? "")}" aria-label="${escapeHtml(t("adminGoalsHome"))} ${escapeHtml(tie.id)} ${rl.leg}">
            <input type="number" min="0" max="30" data-r="goalsAway" value="${escapeHtml(m.goalsAway ?? "")}" aria-label="${escapeHtml(t("adminGoalsAway"))} ${escapeHtml(tie.id)} ${rl.leg}">
            <input type="text" data-r="kickoff" value="${escapeHtml(m.kickoff || "")}" placeholder="2027-01-06T22:00:00Z" aria-label="kickoff ${escapeHtml(tie.id)} ${rl.leg}">
            <label class="inline"><input type="checkbox" data-r="final"${String(m.status).toUpperCase() === "FINAL" ? " checked" : ""}> FINAL</label>
            <button type="button" class="small-btn" data-save-leg>${escapeHtml(t("save"))}</button></div>`;
        }).join("");
        const lock = tie.qualifiedSide ? `<span class="qualified">✓ ${escapeHtml(E.realTeam(s, tie, tie.qualifiedSide) || tie.qualifiedSide)}</span>` :
          `<div class="admin-lock" data-tie="${escapeHtml(tie.id)}"><select data-r="side" aria-label="${escapeHtml(t("winnerLabelAdv"))} ${escapeHtml(tie.id)}"><option value="">—</option><option value="A">${escapeHtml(sideLabel(tie, "A"))}</option><option value="B">${escapeHtml(sideLabel(tie, "B"))}</option></select>
           <input type="number" min="0" max="50" data-r="penA" placeholder="pen A" aria-label="pen A ${escapeHtml(tie.id)}"><input type="number" min="0" max="50" data-r="penB" placeholder="pen B" aria-label="pen B ${escapeHtml(tie.id)}">
           <button type="button" class="small-btn" data-lock>${escapeHtml(t("adminLock"))}</button></div>`;
        return `<div class="admin-tie"><b>${escapeHtml(tieLabel(tie.id))}</b>${legs}${lock}</div>`;
      }).join("");
      return `<div class="card" data-admin-phase="${escapeHtml(p.id)}"><h3>${escapeHtml(phaseName(p.id))} <span class="muted">· ${escapeHtml(t("shape." + p.shape))}</span></h3>
        ${ties.length ? tieRows : `<label><span>${escapeHtml(t("adminDrawHelp"))}</span><textarea data-draw rows="3" placeholder="f1-1; Clube A; Clube B; 2027-01-06T22:00:00Z"></textarea></label>
        <button type="button" class="small-btn" data-register>${escapeHtml(t("adminRegisterDraw"))}</button>`}
        <div class="admin-cutoff"><label><span>${escapeHtml(t("adminCutoff"))}</span><input type="text" data-cutoff value="${escapeHtml(ph.cutoffAt || "")}" placeholder="2027-10-31T18:00:00Z"></label>
        <button type="button" class="secondary small-btn" data-save-cutoff>${escapeHtml(t("save"))}</button></div></div>`;
    }).join("");
    const entries = E.liveEntries(s);
    const entryRows = entries.map(e => `<div class="admin-entry"><b>${escapeHtml(e.entryName)}</b> <span class="muted">${escapeHtml(e.code)}</span>
      <label class="inline"><input type="checkbox" data-paid="${escapeHtml(e.id)}"${s.paid[e.id] ? " checked" : ""}> ${escapeHtml(t("paymentPaid"))}</label>
      <button type="button" class="danger small-btn" data-del="${escapeHtml(e.id)}">${escapeHtml(t("deleteEntry"))}</button></div>`).join("") || `<p class="muted">${escapeHtml(t("noEntries"))}</p>`;
    const plan = E.planResultEmails(s, DATA, CONFIG, now());
    box.innerHTML = `
      <div class="card preview-note" role="note">${escapeHtml(t("adminLocalNote"))}</div>
      ${phaseCards}
      <div class="card"><h3>${escapeHtml(t("adminEntries"))}</h3>${entryRows}</div>
      <div class="card"><h3>${escapeHtml(t("adminEmailPlan"))}</h3><p class="muted">${escapeHtml(t("adminEmailPlanHelp"))}</p>
        <p>${escapeHtml(t("adminEmailPlanCounts", { n: plan.items.length, w: plan.warnings.length }))}</p>
        <ul class="muted">${plan.warnings.slice(0, 20).map(w => `<li>${escapeHtml(w.code + " " + w.ledgerKey)}</li>`).join("")}</ul></div>
      <div class="card admin-toolbar"><button type="button" class="secondary small-btn" id="exportJson">${escapeHtml(t("adminJsonBackup"))}</button>
        <button type="button" class="danger small-btn" id="clearAll">${escapeHtml(t("adminClearLocal"))}</button></div>`;
    const act = (fn) => { try { setState(fn(state())); renderAll(); mountBlocks(currentPicks()); renderAdmin(); } catch (e) { showToast(errText(e), "error"); } };
    $$("[data-register]", box).forEach(b => b.addEventListener("click", () => {
      const card = b.closest("[data-admin-phase]"), pid = card.dataset.adminPhase;
      act(st => E.registerDraw(st, DATA, pid, parseDrawLines($("[data-draw]", card).value), { source: "admin-local" }));
    }));
    $$("[data-save-cutoff]", box).forEach(b => b.addEventListener("click", () => {
      const card = b.closest("[data-admin-phase]");
      act(st => E.setPhaseCutoff(st, card.dataset.adminPhase, $("[data-cutoff]", card).value.trim() || null));
    }));
    $$("[data-save-leg]", box).forEach(b => b.addEventListener("click", () => {
      const row = b.closest("[data-leg]");
      const num = (k) => { const v = $(`[data-r="${k}"]`, row).value; return v === "" ? null : Number(v); };
      const patch = { goalsHome: num("goalsHome"), goalsAway: num("goalsAway"), kickoff: $('[data-r="kickoff"]', row).value.trim() || null };
      if ($('[data-r="final"]', row).checked) patch.status = "FINAL";
      act(st => E.saveLeg(st, row.dataset.tie, row.dataset.leg, patch));
    }));
    $$("[data-lock]", box).forEach(b => b.addEventListener("click", () => {
      const row = b.closest("[data-tie]");
      const pa = $('[data-r="penA"]', row).value, pb = $('[data-r="penB"]', row).value;
      const pens = pa !== "" && pb !== "" ? { A: Number(pa), B: Number(pb) } : undefined;
      act(st => E.lockTie(st, DATA, row.dataset.tie, $('[data-r="side"]', row).value, { penalties: pens }));
    }));
    $$("[data-paid]", box).forEach(cb => cb.addEventListener("change", () => {
      const st = JSON.parse(JSON.stringify(state())); st.paid[cb.dataset.paid] = cb.checked; setState(st); renderRanking();
    }));
    $$("[data-del]", box).forEach(b => b.addEventListener("click", () => {
      if (!confirm(t("deleteConfirm"))) return;
      const st = JSON.parse(JSON.stringify(state())); st.deletedIds.push(b.dataset.del); setState(st);
      if (editing && editing.id === b.dataset.del) editing = null;
      renderAll(); renderAdmin();
    }));
    $("#exportJson", box).addEventListener("click", () => downloadBlob(`bolao-cdb2027-preview-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state(), null, 2), "application/json"));
    $("#clearAll", box).addEventListener("click", () => {
      if (!confirm(t("clearDataConfirm"))) return;
      editing = null; setState(E.emptyState()); renderAll(); mountBlocks({}); renderAdmin();
    });
  }

  /* ── revamp 2027: componentes de bolao/shared/js/pool_ux.js (só apresentação) ── */
  // Times fora da briga (perderam um confronto já decidido) e o pódio oficial, quando houver.
  function realOutcome() {
    const s = state(), eliminated = new Set();
    Object.values(s.ties || {}).forEach(tie => {
      if (tie.qualifiedSide !== "A" && tie.qualifiedSide !== "B") return;
      const loser = E.realTeam(s, tie, tie.qualifiedSide === "A" ? "B" : "A");
      if (loser) eliminated.add(loser);
    });
    const pod = E.officialPodium(s);
    return { eliminated, champion: pod.champion, runnerUp: pod.runnerUp };
  }
  // E2: teto nos confrontos JÁ SORTEADOS (pernas sem placar no máximo, classificados em aberto) +
  // bônus de campeão/vice ainda vivos. Fases não sorteadas ainda não entram: o rótulo diz isso.
  function inPlay(e, pod, real) {
    const s = state(), sc = CONFIG.scoring;
    let left = 0;
    Object.values(s.ties || {}).forEach(tie => {
      if (!(e.picks || {})[tie.id]) return;
      E.readLegs(tie).forEach(rl => { const m = rl.match; if (!m || m.goalsHome == null || m.goalsAway == null) left += sc.match.exact; });
      if (tie.qualifiedSide !== "A" && tie.qualifiedSide !== "B") left += sc.tieBonus;
    });
    if (!real.champion) {
      if (UX.pickState(pod.champion, "champion", real) === "alive") left += sc.bonus.champion;
      if (UX.pickState(pod.runnerUp, "runnerUp", real) === "alive") left += sc.bonus.runnerUp;
    }
    return left;
  }
  // D2: linhas "por que X pontos" de um confronto (cada perna + classificado), a partir do detalhe
  // que o motor já calculou. Os gols de cada lado são relidos do palpite e do placar real.
  function whyTie(e, id, sc) {
    const s = state(), tie = s.ties[id], pk = (e.picks || {})[id];
    if (!tie || !pk) return [];
    const out = [];
    E.readLegs(tie).forEach(rl => {
      const d = sc.detail.legs[id + ":" + rl.leg];
      if (!d) return;
      const pl = (pk.legs || {})[rl.leg] || {}, m = rl.match || {};
      const home = E.realTeam(s, tie, rl.homeSide) || "", away = E.realTeam(s, tie, rl.homeSide === "A" ? "B" : "A") || "";
      const mp = { pts: d.pts, exact: d.type === "exact", resultCorrect: d.type === "result",
        goalsACorrect: d.type === "side" && pl.goalsHome === m.goalsHome, goalsBCorrect: d.type === "side" && pl.goalsAway === m.goalsAway };
      const w = UX.pointsWhy(mp, { scoring: { exactScore: CONFIG.scoring.match.exact, result: CONFIG.scoring.match.result, oneTeamGoals: CONFIG.scoring.match.side },
        combine: "exclusive", teamA: home, teamB: away }, lang);
      out.push(t("leg." + rl.leg) + ": " + w.lines.join(", "));
    });
    const td = sc.detail.ties[id];
    if (td && td.pts) out.push(UX.pointsWhy({ pts: td.pts, advanceCorrect: true }, { scoring: { advance: CONFIG.scoring.tieBonus }, advanceTeam: E.realTeam(s, tie, tie.qualifiedSide) }, lang).lines[0]);
    return out;
  }
  // H1: distribuição dos palpites de uma perna, só depois do prazo da fase.
  function distFor(tie, rl, home, away) {
    const lc = E.phaseLifecycle(state(), DATA, CONFIG, tie.phaseId, now());
    if (lc.state !== "PICKS_CLOSED") return "";
    const picks = E.liveEntries(state()).map(e => {
      const pl = (((e.picks || {})[tie.id] || {}).legs || {})[rl.leg] || {};
      return { name: e.entryName, goalsA: pl.goalsHome, goalsB: pl.goalsAway };
    });
    const d = UX.distribution(picks);
    if (!d.n) return "";
    return `<details class="ux-dist-wrap"><summary>${escapeHtml(UX.t(lang, "dist_btn", { n: d.n }))}</summary>${UX.distHtml(d, home, away, lang)}</details>`;
  }
  // C3: editar por código (a prévia procura nas entradas deste navegador; com servidor, no banco).
  function loadForEdit(entry) {
    editing = entry;
    const sel = $("#entrySelect"); if (sel) sel.value = entry.id;
    renderEntryHeader();
    mountBlocks(entry.picks || {});
    renderWizard(3);
    $("#blocksMount")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  function renderWizard(step) {
    UX.mountEditWizard($("#uxWizard"), { lang, step: step || (editing ? 3 : 1),
      find: code => E.liveEntries(state()).find(e => String(e.code || "").toUpperCase() === code) || null, onLoad: loadForEdit });
  }
  // Próximo prazo em vigor (a fase aberta que fecha primeiro) e o estado geral do bolão.
  function poolStatus() {
    const s = state(), n = now();
    const lcs = DATA.phases.map(p => Object.assign({ id: p.id }, E.phaseLifecycle(s, DATA, CONFIG, p.id, n)));
    const open = lcs.filter(l => l.open).sort((a, b) => a.cutoffMs - b.cutoffMs)[0];
    const closed = lcs.filter(l => l.state === "PICKS_CLOSED").sort((a, b) => b.cutoffMs - a.cutoffMs);
    return { open, anyClosed: closed.length > 0, lastCutoffMs: closed.length ? closed[0].cutoffMs : NaN, finished: !!E.officialPodium(s).champion };
  }
  function renderUx() {
    const how = $("#uxHowTo");
    if (how) how.innerHTML = UX.howToHtml({ what: t("uxWhat"), fee: CONFIG.entryFee }, lang);
    const ko = $("#uxKoNote");
    if (ko) ko.textContent = UX.koNote("90", lang);
    // C1 (fase 2): o pedido de reenvio só liga com o banco ligado (prévia: desligado, explicando por quê).
    const DBC = CONFIG.database || {}, rsOn = DBC.enabled === true && DBC.provider === "supabase" && !!DBC.url && !!DBC.anonKey;
    UX.mountResend($("#uxResend"), { lang, backendReady: rsOn,
      onResend: rsOn ? UX.resendViaRpc({ url: DBC.url, anonKey: DBC.anonKey, poolId: "cdb2027", lang: () => lang }) : null });
    renderWizard();
    UX.mountStatus($("#uxStatus"), () => {
      const ps = poolStatus();
      return { lang, preview: !!CONFIG.preview, finished: ps.finished, started: ps.anyClosed,
        cutoffMs: ps.open ? ps.open.cutoffMs : ps.lastCutoffMs,
        event: ps.open ? UX.t(lang, "ev_first") + " · " + phaseName(ps.open.id) : "" };
    });
    const freshCfg = () => {
      const log = (state().auditLog || []).filter(a => /leg|lock|result/i.test(a.action || ""));
      const at = log.length ? Date.parse(log[log.length - 1].at) : NaN;
      return { lang, updatedMs: Number.isFinite(at) ? at : undefined };
    };
    UX.mountFreshness($("#uxRankFresh"), freshCfg);
    UX.mountFreshness($("#uxGamesFresh"), freshCfg);
  }

  /* ── wiring ── */
  function renderAll() {
    applyLanguage();
    const ps = $("#phaseStatus");
    if (ps) ps.innerHTML = phaseStatusHtml();
    const ex = $("#exampleCard");
    if (ex) {
      const s = state();
      const drawn = Object.keys(s.ties || {}).length > 0;
      ex.classList.toggle("hidden", drawn && !s.exampleMode);
      $("#exampleOn") && ($("#exampleOn").hidden = drawn);
      $("#exampleOnNote") && ($("#exampleOnNote").hidden = !s.exampleMode);
    }
    renderEntryHeader();
    renderPaymentBox();
    renderRanking();
    renderGames();
    renderRules();
    renderUx();
  }
  function initEvents() {
    $$(".nav [data-section]").forEach(b => b.addEventListener("click", () => showSection(b.dataset.section)));
    $$("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));
    $("#saveEntry")?.addEventListener("click", saveEntry);
    $("#exampleOn")?.addEventListener("click", loadExample);
    $("#entrySelect")?.addEventListener("change", ev => {
      const id = ev.target.value;
      editing = id ? E.liveEntries(state()).find(e => e.id === id) || null : null;
      renderEntryHeader();
      mountBlocks(editing ? editing.picks : {});
      renderWizard(editing ? 3 : 1);
    });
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
        const e = E.liveEntries(state()).find(x => x.id === id);
        if (e) mountDetail(detail, e, E.scoreEntry(state(), DATA, CONFIG, e));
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
      if (draft.editingId) editing = E.liveEntries(state()).find(e => e.id === draft.editingId) || null;
      if ($("#entryName")) $("#entryName").value = draft.entryName || "";
      if ($("#payerName")) $("#payerName").value = draft.payerName || "";
      if ($("#paymentMethod")) $("#paymentMethod").value = draft.paymentMethod || "";
    }
    initEvents();
    renderAll();
    mountBlocks(draft ? draft.picks : (editing ? editing.picks : {}));
    UX.watchVersion({ lang: () => lang }); // G2: aviso de versão nova
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
