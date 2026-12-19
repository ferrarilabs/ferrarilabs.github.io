/*
 * Copa do Mundo Feminina - 2027 — bolão app (PRÉVIA NÃO PUBLICADA).
 *
 * Bolão COMPLETO, palpites TOTAIS (Eduardo, 2026-12-03: "entra só na fase de grupos, depois não
 * entra mais. Palpites totais, sem abrir dessa vez"): uma entrada / uma taxa / UM prazo. Na
 * inscrição o participante preenche
 *   - o placar de cada um dos 48 jogos da fase de grupos, e
 *   - o bracket inteiro do mata-mata (M49–M64), semeado pelos 1º/2º da classificação que os
 *     PRÓPRIOS placares dele produzem (BolaoFixtures.groupSeeds; empate que o placar não resolve =
 *     escolha do participante).
 * Tudo trava no prazo único (antes da abertura). Não há segunda janela nem inscrição nova depois.
 *
 * Identidade das seleções no palpite = POSIÇÃO DO SORTEIO ("A1".."H4"): a FIFA fixa a posição no
 * sorteio e a vencedora da repescagem herda a do marcador "Play-off N", então um palpite feito
 * antes da repescagem continua válido. O nome só entra na exibição (teamLabel) e na pontuação
 * (bônus de pódio e desempate de oitavas comparam SELEÇÕES: teamSeeds()).
 *
 * Shell, sections, ranking rows, podium and receipt follow the golden master bolao/copa2026.
 * Group stage scoring: bolao/shared/bracket/fixture_core.js (window.BolaoFixtures).
 * Knockout: bolao/shared/bracket/bracket_core.js + bracket_view.js.
 *
 * Persistence: LOCAL ONLY while `database.enabled` is false (the state of the published preview
 * today — localStorage key CONFIG.storeKey). The server path (v0.6) follows br2027: inscrição pela
 * RPC estreita `submit_entry` (fetch REST, `callNarrowRpc`), leitura pela projeção pública
 * (`loadRemoteState`), comprovante por EmailJS (`sendReceipt`), as two gates fail closed
 * (`productionWritesAllowed` / `emailSendAllowed`). Nothing in it runs until the publication PR
 * turns `database.enabled`/`emailjs.enabled` on AND opens the CSP (index.html is still
 * `connect-src 'self'`, no EmailJS script). The server stores only scores, tie choices and the
 * advancing side; every bracket (teams, seeds) is DERIVED from the entry's own group picks
 * (`entrySeeds`), never trusted from storage.
 */
(function () {
  "use strict";
  const CONFIG = window.BOLAO_CONFIG;
  const DATA = window.BOLAO_DATA;
  const I18N = window.BOLAO_I18N;
  const Core = window.BolaoBracket;
  const Fx = window.BolaoFixtures;
  const View = window.BolaoBracketView;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const LANGS = ["pt-BR", "es", "en-US"];
  const DRAFT_KEY = "bolao_copafem_2027_draft_v3";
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
  const GROUP_RULES = { scoring: CONFIG.groupScoring, combine: (CONFIG.rules && CONFIG.rules.groupCombine) || "copa2026" };
  const BRACKET_CFG = CONFIG.bracket || {};
  // Desempate entre participantes (config.rules.tiebreak, decisão 2026-12-03 "similar ao BR2026").
  const TIEBREAK_FIELDS = { exactScores: "exact", r16Qualifiers: "r16Hits", champion: "championHit", runnerUp: "runnerUpHit" };
  const TIEBREAK = ((CONFIG.rules && CONFIG.rules.tiebreak) || []).map(k => {
    if (!TIEBREAK_FIELDS[k]) throw new Error("copafem2027: unknown tiebreak level " + k);
    return TIEBREAK_FIELDS[k];
  });
  const KO_BY_ID = Object.fromEntries(DATA.knockoutMatches.map(m => [m.id, m]));
  const GM_BY_ID = Object.fromEntries(DATA.groupMatches.map(m => [m.id, m]));
  const GROUP_IDS = DATA.groupMatches.map(m => m.id);
  const GROUPS = Object.keys(DATA.groups);
  // Draw positions per group ("A1".."A4"): the team ids of every prediction (see header).
  const GROUP_SLOTS = Object.fromEntries(GROUPS.map(g => [g, DATA.groups[g].map((_, i) => g + (i + 1))]));
  const STAGES = CONFIG.stages || {};
  // Revamp 2027 (docs/bolao/REVAMP.md): selo/prazo, frescor, versão nova, por que X pontos,
  // desempate, prêmio, distribuição, aviso de duplicada e erros por campo. Só apresentação.
  const UX = window.BOLAO_UX;

  /* ── utils ── */
  // Helpers de UI comuns aos apps 2027: bolao/shared/js/ui_util.js (window.BOLAO_UI).
  function escapeHtml(v) { return window.BOLAO_UI.escapeHtml(v); }
  function t(key, vars) {
    const dict = I18N[lang] || {}, base = I18N["pt-BR"] || {};
    const s = dict[key] != null ? dict[key] : base[key] != null ? base[key] : key;
    return String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ""));
  }
  function flag(name) { return (DATA.flags && DATA.flags[name]) || "🏳️"; }
  function usd(n) { return window.BOLAO_MONEY ? window.BOLAO_MONEY.usd(n) : "US$ " + Number(n).toFixed(2); }
  function formatDate(iso) { return window.BOLAO_UI.fmtDay(iso, lang); }
  function venueCity(code) { const v = DATA.venues[code] || ""; return v.split(", ").pop() || t("venueTbd"); }
  function generateId() { return "fem27-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }
  function receiptCode(e) {
    let h = 0; const s = e.id + "|" + e.createdAt;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return "FEM27-" + h.toString(16).toUpperCase().padStart(8, "0");
  }
  function showToast(msg, type = "info") { window.BOLAO_UI.showToast(msg, type, 3800); }
  function downloadBlob(filename, content, type) { window.BOLAO_UI.downloadBlob(filename, content, type); }

  /* ── local state (no remote) ── */
  function emptyState() {
    return { entries: [], deletedIds: [], paid: {}, results: {}, groupResults: {}, officialSeeds: {}, previewPhase: "auto" };
  }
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

  /* ── server path (br2027 pattern; inert while database.enabled is false) ── */
  const DB = CONFIG.database || {};
  const MAIL = CONFIG.emailjs || {};
  function dbOn() { return DB.enabled === true; }
  // TEST ISOLATION (P0, 2026-08-07 — propagated from cdb2026/br2027, docs/bolao/TEST_ISOLATION.md):
  // the production url/key live in config.js, so any harness loading this page would write to the
  // real database. Fail closed: only the production origins (the CNAME's www.ferrarilabs.com, plus
  // the two hosts that 301 to it) and never under automation, unless the deliberate override below.
  // Override: sessionStorage.setItem("copafem2027_allow_production_writes", "I UNDERSTAND")
  const PRODUCTION_ORIGINS = [
    "https://www.ferrarilabs.com",
    "https://ferrarilabs.com",
    "https://ferrarilabs.github.io",
  ];
  const ALLOW_PROD_WRITES_KEY = "copafem2027_allow_production_writes";
  function productionWriteBlockReason() {
    if (typeof location !== "undefined" && !PRODUCTION_ORIGINS.includes(location.origin)) {
      return "origem não-produção (" + location.origin + ")";
    }
    if (typeof navigator !== "undefined" && navigator.webdriver) {
      return "navegador sob automação (navigator.webdriver)";
    }
    return null;
  }
  function productionWritesAllowed() {
    const reason = productionWriteBlockReason();
    if (!reason) return { allowed: true };
    let override = null;
    // sessionStorage can throw (restricted mode/file://): treating it as absent is the safe side.
    try { override = sessionStorage.getItem(ALLOW_PROD_WRITES_KEY); } catch (_e) { override = null; }
    if (override === "I UNDERSTAND") return { allowed: true, overridden: true, reason };
    return { allowed: false, reason };
  }
  // AUD-01: the e-mail gate is never more permissive than the write gate — it delegates to it.
  function emailSendAllowed() {
    const gate = productionWritesAllowed();
    return gate.allowed ? { allowed: true, overridden: !!gate.overridden } : { allowed: false, reason: gate.reason };
  }
  async function fetchJson(url, opts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeoutMs) || 10000);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal })); }
    finally { clearTimeout(timer); }
  }
  // The ONLY mutation the browser makes (br2027 N22): a narrow RPC. Fails closed — a non-2xx or an
  // unreadable body throws; it never falls back to a local "saved".
  async function callNarrowRpc(fnName, args) {
    if (!dbOn()) return { ok: false, skipped: true, reason: "database.enabled=false" };
    const gate = productionWritesAllowed();
    if (!gate.allowed) {
      console.warn("[COPAFEM2027] TEST ISOLATION: mutação remota BLOQUEADA — " + gate.reason);
      return { ok: false, skipped: true, reason: gate.reason };
    }
    if (gate.overridden) console.warn("[COPAFEM2027] TEST ISOLATION: override ATIVO — " + gate.reason);
    const r = await fetchJson(DB.url + "/rest/v1/rpc/" + fnName, {
      method: "POST",
      headers: { apikey: DB.anonKey, Authorization: "Bearer " + DB.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => "");
      const err = new Error("RPC " + fnName + " respondeu " + r.status + (body ? ": " + body.slice(0, 300) : ""));
      err.httpStatus = r.status;
      try { err.serverMessage = JSON.parse(body).message || ""; } catch (_e) { err.serverMessage = ""; } // non-JSON error body: no server message
      throw err;
    }
    let data;
    try { data = await r.json(); }
    catch (parseErr) {
      const err = new Error("RPC " + fnName + " respondeu " + r.status + " com corpo que não é JSON: " + parseErr.message);
      err.httpStatus = r.status;
      throw err;
    }
    return { ok: true, data };
  }
  // Reads the PUBLIC projection (no e-mail/payer/payment method). The server document is the
  // authority for entries, paid, deletedIds and the cutoff; results stay local until a server
  // results path exists (operator-only, a later PR).
  let _remoteLoaded = false;
  let _clientRef = null;   // idempotência de submissão (br2027 N22): reenvio devolve a MESMA entrada
  let _submitting = false;
  async function loadRemoteState() {
    if (!dbOn()) return false;
    try {
      const r = await fetchJson(DB.url + "/rest/v1/" + DB.readTable + "?id=eq." + encodeURIComponent(DB.stateId) + "&select=state", {
        headers: { apikey: DB.anonKey, Authorization: "Bearer " + DB.anonKey },
      });
      if (!r.ok) return false;
      const rows = await r.json();
      const doc = rows && rows[0] && rows[0].state;
      if (!doc) return false;
      const s = state();
      // Receipt code from the server's own id + createdAt, so every viewer derives the same one.
      s.entries = (Array.isArray(doc.entries) ? doc.entries : []).map(e => Object.assign({}, e, { code: receiptCode(e) }));
      s.paid = doc.paid || {};
      s.deletedIds = Array.isArray(doc.deletedIds) ? doc.deletedIds : [];
      s.cutoffAt = doc.cutoffAt || null;
      _remoteLoaded = true;
      saveState();
      return true;
    } catch (err) {
      console.warn("[COPAFEM2027] leitura do servidor falhou", err);
      return false;
    }
  }

  /* ── seeds ── */
  // Official qualifiers (team NAMES, "1A".."2H"): set after the group stage. They define the REAL
  // knockout (results, podium) and the R16-qualifiers tiebreak; they never seed anyone's bracket.
  function officialSeeds() {
    const s = state();
    if (Object.keys(s.officialSeeds || {}).length) return s.officialSeeds;
    return DATA.officialSeeds || {};
  }
  function seedsComplete(seeds) { return DEF.seedKeys.every(k => !!seeds[k]); }
  function seedLabel(key) {
    const m = /^([12])([A-H])$/.exec(key);
    return m ? t(m[1] === "1" ? "seedFirst" : "seedSecond", { group: m[2] }) : key;
  }
  // D1: forma curta da semente dentro do caminho ("Quem passar entre 1º A e 2º B").
  function seedShort(key) {
    const m = /^([12])([A-H])$/.exec(key);
    return m ? t(m[1] === "1" ? "seedFirstShort" : "seedSecondShort") + " " + m[2] : key;
  }
  function slotTeam(slot) {
    const g = slot[0], i = Number(slot[1]) - 1;
    return (DATA.groups[g] || [])[i] || null;
  }
  function slotLabel(slot) {
    const tm = slotTeam(slot);
    return tm ? tm : t("groupSlot", { group: slot[0], n: slot[1] });
  }
  const isSlot = (v) => /^[A-H][1-4]$/.test(String(v || ""));
  // Display name for a prediction team id (draw position) — the bracket view's teamLabel.
  function teamLabel(id) {
    if (!isSlot(id)) return id;
    return slotTeam(id) || t("posShort", { slot: id });
  }
  function teamFlag(id) { return isSlot(id) ? (slotTeam(id) ? flag(slotTeam(id)) : "🏳️") : flag(id); }
  // Participant seeds (draw positions) -> team names, for scoring against the official results.
  function teamSeeds(seeds) {
    const out = {};
    Object.keys(seeds || {}).forEach(k => { out[k] = isSlot(seeds[k]) ? (slotTeam(seeds[k]) || seeds[k]) : seeds[k]; });
    return out;
  }
  // Predicted standings + bracket seeds from a set of group picks (+ the participant's tie choices).
  function predict(scores, tiebreaks) {
    return Fx.groupSeeds(GROUP_SLOTS, DATA.groupMatches, scores || {}, {
      qualify: BRACKET_CFG.qualifyPerGroup || 2, points: BRACKET_CFG.points, manualOrder: tiebreaks || {},
      criteria: BRACKET_CFG.standingsCriteria,
    });
  }
  // An entry's bracket seeds are ALWAYS derived from its own group scores + tie choices (the server
  // stores neither teams nor seeds — migration 20261207120000). Same result as the `seeds` a local
  // preview entry saved, since those came from this same predict().
  function entrySeeds(e) { return predict(e.groupScores || {}, e.groupTiebreaks || {}).seeds; }

  /* ── stages / cutoffs ── */
  function ms(iso) { return new Date(iso).getTime(); }
  // The deadline in force. With the database on and its document loaded, it is the SERVER's
  // (`cutoffAt` of the public projection = bolao.pools.entry_cutoff_at), and NULL there means closed
  // — exactly what submit_entry enforces. Otherwise the configured one.
  function cutoffMs() {
    if (dbOn() && _remoteLoaded) { const c = state().cutoffAt; return c ? ms(c) : NaN; }
    return ms(STAGES.groupCutoffIso);
  }
  // Same comparison as the server: submit_entry refuses when date_trunc('second', now()) >= cutoff,
  // so the window is open only while the current WHOLE second is before the cutoff (at the exact
  // cutoff instant it is closed; an unknown cutoff is closed).
  function openAt(nowMs, cut) { return Number.isFinite(cut) && Math.floor(nowMs / 1000) * 1000 < cut; }
  // ONE window (decisão 2026-12-03): "open" until the group-stage cutoff, then "closed" for good.
  // In the PREVIEW the local admin can force either one.
  function phase() {
    const s = state();
    if (CONFIG.preview && !dbOn() && (s.previewPhase === "open" || s.previewPhase === "closed")) return s.previewPhase;
    return openAt(Date.now(), cutoffMs()) ? "open" : "closed";
  }
  function updateCountdown() {
    const el = $("#countdown"), lbl = $("#cutoffLabel");
    if (lbl) lbl.textContent = t("cutoffLabel");
    if (!el) return;
    const left = cutoffMs() - Date.now();
    if (phase() === "closed" || left <= 0) { el.textContent = t("closed"); return; }
    const d = Math.floor(left / 864e5), h = Math.floor(left / 36e5) % 24, m = Math.floor(left / 6e4) % 60;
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

  /* ── entry form state ── */
  let groupScores = {};      // {"A-1": {goalsA, goalsB}} being edited
  let groupTiebreaks = {};   // {"A": ["A3","A2"]} — participant's order for ties the score can't break

  function editable() { return phase() === "open"; }
  function renderStageNav() {
    const box = $("#stageNav");
    if (!box) return;
    const st = editable() ? "open" : "closed";
    const item = (n, key) => `<li class="stage-step is-${st}"><span class="stage-step__n">${n}</span>
      <span><strong>${escapeHtml(t(key))}</strong><br><span class="muted">${escapeHtml(t("stage_" + st))}</span></span></li>`;
    box.innerHTML = `<ol class="stage-steps">${item(1, "stageGroupsTitle")}${item(2, "stageKnockoutTitle")}</ol>
      <p class="muted">${escapeHtml(t("stageOneEntry", { fee: CONFIG.entryFee }))}</p>`;
  }

  /* ── group-stage score picks + predicted standings ── */
  function renderGroupStage() {
    const box = $("#groupStageList");
    if (!box) return;
    const ro = !editable();
    box.innerHTML = GROUPS.map(g => {
      const rows = DATA.groupMatches.filter(m => m.group === g).map(m => {
        const p = groupScores[m.id] || {};
        const side = (slot, s) => {
          // Unknown team (before the draw): show the draw position ("A2") — the group header gives context.
          const nm = slotLabel(slot), tm = slotTeam(slot);
          return `<div class="gm-team gm-team--${s.toLowerCase()}"><span class="gm-team__name"${tm ? "" : ` title="${escapeHtml(nm)}"`}>${tm ? escapeHtml(flag(tm) + " " + tm) : escapeHtml(slot)}</span>
            <input class="gm-goals" type="number" min="0" max="20" step="1" inputmode="numeric" autocomplete="off" data-gm-side="${s}"
              value="${escapeHtml(p["goals" + s] ?? "")}" aria-label="${escapeHtml(t("gmGoalsFor", { team: nm, match: m.id }))}"${ro ? " disabled" : ""}></div>`;
        };
        return `<div class="gm-row" data-gm="${escapeHtml(m.id)}">
          <div class="gm-meta"><span class="match-badge">${escapeHtml(m.id)}</span> <span class="muted">${escapeHtml(formatDate(m.date))} · ${escapeHtml(venueCity(m.venue))}${m.pairingTbc ? " · " + escapeHtml(t("pairingTbc")) : ""}</span></div>
          <div class="gm-score">${side(m.a, "A")}<span class="gm-x" aria-hidden="true">×</span>${side(m.b, "B")}</div></div>`;
      }).join("");
      return `<div class="card group-card" data-group-card="${g}"><h3>${escapeHtml(t("groupLabel"))} ${escapeHtml(g)}</h3>${rows}
        <div class="gm-standings" data-standings="${g}" aria-live="polite"></div></div>`;
    }).join("");
    const note = $("#groupStageNote");
    if (note) note.textContent = editable() ? t("groupsOpenNote") : t("groupsClosedNote");
    $$("#groupSmartPick, #groupRandomPick").forEach(b => { b.disabled = ro; });
    updateGroupProgress();
    renderStandings();
  }
  // Predicted table per group + the tie chooser. Re-rendered only inside [data-standings] so typing
  // a score never loses focus.
  function renderStandings(onlyGroup) {
    const pr = predict(groupScores, groupTiebreaks);
    GROUPS.filter(g => !onlyGroup || g === onlyGroup).forEach(g => {
      const host = $(`#groupStageList [data-standings="${g}"]`);
      if (!host) return;
      const st = pr.standings[g];
      if (!st.complete) { host.innerHTML = `<p class="muted gm-standings__hint">${escapeHtml(t("standingsIncomplete"))}</p>`; return; }
      const q = BRACKET_CFG.qualifyPerGroup || 2;
      const chosen = new Set(st.ties.filter(x => x.resolvedBy === "choice").flatMap(x => x.teams));
      const rows = st.table.map(r => `<tr class="${r.pos <= q ? "is-qualified" : ""}"><td>${r.pos}º</td>
        <td>${escapeHtml(teamFlag(r.team) + " " + teamLabel(r.team))}${chosen.has(r.team) ? ` <span class="muted" title="${escapeHtml(t("tieChosenNote"))}">✋</span>` : ""}</td>
        <td>${r.pts}</td><td>${r.gd > 0 ? "+" + r.gd : r.gd}</td><td>${r.gf}</td></tr>`).join("");
      // A tie that touches a qualifying position (1st/2nd) and that the score can't break: the
      // participant orders it (a chosen order stays editable while the window is open).
      const toChoose = st.ties.filter(x => x.from <= q);
      const chooser = toChoose.map(x => {
        const sel = (pos, cur) => `<label class="tie-choice"><span>${escapeHtml(t("tieChoosePos", { pos }))}</span>
          <select data-tie-group="${g}" data-tie-pos="${pos - x.from}" data-tie-teams="${escapeHtml(x.teams.join(","))}"${editable() ? "" : " disabled"}>
            <option value="">—</option>${x.teams.map(tm => `<option value="${escapeHtml(tm)}"${x.resolvedBy && cur === tm ? " selected" : ""}>${escapeHtml(teamLabel(tm))}</option>`).join("")}
          </select></label>`;
        return `<div class="tie-chooser${x.resolvedBy ? "" : " is-pending"}" role="group" aria-label="${escapeHtml(t("tieChooseTitle", { teams: x.teams.map(teamLabel).join(", ") }))}">
          <p>${escapeHtml(t("tieChooseTitle", { teams: x.teams.map(teamLabel).join(", ") }))}</p>
          ${x.teams.map((_, i) => sel(x.from + i, st.order[x.from - 1 + i])).join("")}</div>`;
      }).join("");
      host.innerHTML = `<h4>${escapeHtml(t("standingsTitle"))}</h4>
        <table class="mini-standings"><thead><tr><th>#</th><th>${escapeHtml(t("groupLabel"))} ${escapeHtml(g)}</th>
        <th>${escapeHtml(t("stPts"))}</th><th>${escapeHtml(t("stGd"))}</th><th>${escapeHtml(t("stGf"))}</th></tr></thead><tbody>${rows}</tbody></table>${chooser}`;
    });
    return pr;
  }
  function onTieChoice(ev) {
    const sel = ev.target.closest("select[data-tie-group]");
    if (!sel || !editable()) return;
    const g = sel.dataset.tieGroup, teams = sel.dataset.tieTeams.split(",");
    const host = sel.closest("[data-standings]");
    const sels = $$(`select[data-tie-teams="${CSS.escape(sel.dataset.tieTeams)}"]`, host);
    // Picking a team for one position frees it from any other position of the same tie.
    if (sel.value) sels.forEach(o => { if (o !== sel && o.value === sel.value) o.value = ""; });
    const picked = sels.map(o => o.value);
    let order = (groupTiebreaks[g] || []).filter(tm => !teams.includes(tm));
    if (picked.every(Boolean) && new Set(picked).size === teams.length) order = order.concat(picked);
    else if (picked.filter(Boolean).length === teams.length - 1) {
      // Only one position left: it can only be the remaining team — complete it for the participant.
      const rest = teams.filter(tm => !picked.includes(tm));
      order = order.concat(picked.map(v => v || rest[0]));
    } else {
      groupTiebreaks[g] = order; saveDraft(); return; // partial choice: wait for the rest
    }
    groupTiebreaks[g] = order;
    renderStandings(g);
    syncBracketSeeds();
    saveDraft();
  }
  function onGroupInput(ev) {
    const inp = ev.target.closest("input[data-gm-side]");
    if (!inp || !editable()) return;
    const id = inp.closest("[data-gm]").dataset.gm;
    const v = inp.value === "" ? null : inp.value;
    groupScores[id] = Object.assign({}, groupScores[id], { ["goals" + inp.dataset.gmSide]: v });
    const row = inp.closest(".gm-row");
    row.classList.toggle("is-complete", Fx.validateScorePick(groupScores[id]) === null);
    row.classList.toggle("is-invalid", Fx.validateScorePick(groupScores[id]) === "invalidScore");
    updateGroupProgress();
    renderStandings(GM_BY_ID[id].group);
    syncBracketSeeds();
    saveDraft();
  }
  function updateGroupProgress() {
    const done = GROUP_IDS.length - Fx.pendingFixtures(GROUP_IDS, groupScores).length;
    const pt = $("#groupProgressText"), pb = $("#groupProgressBar");
    if (pt) pt.textContent = `${done}/${GROUP_IDS.length}`;
    if (pb) {
      const pct = Math.round(done / GROUP_IDS.length * 100);
      pb.style.width = pct + "%";
      pb.parentElement.setAttribute("aria-valuenow", String(pct));
    }
    $$("#groupStageList .gm-row").forEach(r => {
      const code = Fx.validateScorePick(groupScores[r.dataset.gm]);
      r.classList.toggle("is-complete", code === null);
      r.classList.toggle("is-invalid", code === "invalidScore");
    });
  }

  /* ── knockout bracket, seeded by the participant's own group picks ── */
  let bracket = null;
  function bracketLabels(k, v) {
    const key = "bkt." + k;
    const s = t(key, v);
    return s === key ? undefined : s;
  }
  function currentSeeds() { return predict(groupScores, groupTiebreaks).seeds; }
  function mountBracket(picks) {
    const host = $("#bracketMount");
    if (!host) return;
    bracket = View.mount(host, {
      def: DEF,
      seeds: currentSeeds(),
      picks: picks || {},
      mode: RULES.pickMode,
      readOnly: !editable(),
      t: bracketLabels,
      flag: teamFlag,
      teamLabel,
      seedLabel,
      seedShort,
      matchMeta: id => { const m = KO_BY_ID[id]; return m ? `${formatDate(m.date)} · ${venueCity(m.venue)}` : ""; },
      stackWith: { "3P": "F" },
      idPrefix: "entry-bkt",
      showProgress: false,
      onChange: () => { updateProgress(); saveDraft(); },
    });
    updateProgress();
  }
  // A group score or tie choice changed: re-seed the bracket. The shared view reconciles the picks
  // (clears what depended on a team that is no longer there, announces it) — same as v0.1's
  // group-pick seeding.
  function syncBracketSeeds() {
    if (!bracket) return;
    bracket.setSeeds(currentSeeds());
    updateProgress();
    renderSeedSource();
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
      champ.textContent = c ? t("championPreview", { team: `${teamFlag(c)} ${teamLabel(c)}` }) : "";
    }
  }
  function renderSeedSource() {
    const box = $("#seedSourceCard");
    if (!box) return;
    const pr = predict(groupScores, groupTiebreaks);
    const missing = GROUPS.filter(g => pr.incomplete.includes(g) || pr.unresolved[g]);
    box.innerHTML = `<h3>${escapeHtml(t("seedFromGroupsTitle"))}</h3><p class="muted">${escapeHtml(t("seedFromGroupsNote"))}</p>` +
      (missing.length ? `<p class="muted seed-pending">${escapeHtml(t("seedFromGroupsPending", { groups: missing.join(", ") }))}</p>` : "");
    $$("#smartPick, #randomPick").forEach(b => { b.disabled = !editable(); });
  }

  /* ── simulators (informative helpers, like copa2026) ── */
  function strength(id) { const tm = isSlot(id) ? slotTeam(id) : id; return (DATA.strength && DATA.strength[tm]) || 60; }
  function simScore(sa, sb, crazy) {
    if (crazy) return [Math.floor(Math.random() * 5), Math.floor(Math.random() * 5)];
    const diff = sa - sb;
    const ga = diff > 6 ? 2 : diff > 0 ? 1 : diff > -6 ? 1 : 0;
    const gb = diff < -6 ? 2 : diff < 0 ? 1 : diff < 6 ? (diff === 0 ? 1 : 0) : 0;
    return [ga, gb];
  }
  // G5: marca "Simulação" sobre placares preenchidos pelo simulador, até salvar ou recomeçar.
  const simOn = { groups: false, ko: false };
  function paintSim() {
    UX.simNote($("#uxSimGroups"), simOn.groups, lang);
    UX.simNote($("#uxSimKo"), simOn.ko, lang);
  }
  function simulateGroups(crazy) {
    if (!editable()) return;
    const done = GROUP_IDS.length - Fx.pendingFixtures(GROUP_IDS, groupScores).length;
    if (done && !confirm(t("overwritePicks"))) return;
    groupScores = {};
    DATA.groupMatches.forEach(m => {
      const [ga, gb] = simScore(strength(m.a), strength(m.b), crazy);
      groupScores[m.id] = { goalsA: ga, goalsB: gb };
    });
    // A helper, not a rule: ties the score can't break are pre-ordered by estimated strength, then
    // draw position — shown with ✋ and editable like any choice of the participant.
    groupTiebreaks = {};
    const pr = predict(groupScores, {});
    GROUPS.forEach(g => {
      const ties = pr.standings[g].ties;
      if (ties.length) groupTiebreaks[g] = ties.flatMap(x => x.teams.slice().sort((a, b) => strength(b) - strength(a) || a.localeCompare(b)));
    });
    renderGroupStage();
    syncBracketSeeds();
    saveDraft();
    simOn.groups = true; paintSim();
  }
  function simulate(crazy) {
    if (!bracket || !editable()) return;
    const seeds = currentSeeds();
    if (!seedsComplete(seeds)) { showToast(t("seedsMissing"), "warn"); return; }
    const done = bracket.resolve().progress.done;
    if (done && !confirm(t("overwritePicks"))) return;
    let picks = {};
    for (const id of DEF.order) {
      const rm = Core.resolve(DEF, seeds, picks).matches[id];
      const sa = strength(rm.teamA), sb = strength(rm.teamB);
      const [ga, gb] = simScore(sa, sb, crazy);
      const patch = { goalsA: ga, goalsB: gb };
      if (ga === gb) patch.advanceSide = (crazy ? Math.random() < 0.5 : sa >= sb) ? "A" : "B";
      picks = Core.applyPick(DEF, seeds, picks, id, patch).picks;
    }
    bracket.setPicks(picks);
    updateProgress();
    saveDraft();
    simOn.ko = true; paintSim();
  }

  /* ── draft (sessionStorage, 2h — copa2026 pattern) ── */
  function saveDraft() {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        at: Date.now(), groupScores, groupTiebreaks, picks: bracket ? bracket.getPicks() : {},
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
  function validateForm() {
    const name = ($("#entryName")?.value || "").trim();
    const payer = ($("#payerName")?.value || "").trim();
    const email = ($("#participantEmail")?.value || "").trim();
    const pm = $("#paymentMethod")?.value || "";
    // I1: além da mensagem, o campo — o erro aparece ao lado dele, com rolagem até lá.
    if (!name) return { msg: t("requiredEntryName"), field: "#entryName" };
    if (!payer) return { msg: t("requiredPayerName"), field: "#payerName" };
    // The server requires the e-mail (submit_entry); the local-only preview never did.
    if (!email && dbOn()) return { msg: t("requiredEmail"), field: "#participantEmail" };
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { msg: t("invalidEmail"), field: "#participantEmail" };
    if (!pm) return { msg: t("requiredPaymentMethod"), field: "#paymentMethod" };
    return null;
  }
  function updateSaveButton() {
    const btn = $("#saveEntry");
    if (!btn) return;
    btn.disabled = !editable() || _submitting;
    btn.textContent = t(_submitting ? "saving" : "saveEntry");
  }
  function bracketPending(seeds, picks) {
    const pending = Core.pendingMatches(DEF, seeds, picks, { mode: RULES.pickMode });
    if (!pending.length) return false;
    const id = pending[0];
    bracket.showRound(DEF.matches[id].round === "3P" ? "F" : DEF.matches[id].round);
    const field = $(`#bracketMount [data-match="${id}"] input, #bracketMount [data-match="${id}"] button`);
    showToast(t("missingPick", { match: "M" + id, n: pending.length }), "error");
    UX.showFieldError(field, t("missingPick", { match: "M" + id, n: pending.length }), lang, $("#uxDup"));
    return true;
  }
  let _dupConfirmed = false;
  function newEntry(fields) {
    const entry = Object.assign({
      id: generateId(),
      entryName: $("#entryName").value.trim(),
      payerName: $("#payerName").value.trim(),
      participantEmail: ($("#participantEmail").value || "").trim(),
      paymentMethod: $("#paymentMethod").value,
      groupScores: {}, groupTiebreaks: {}, seeds: {}, picks: {},
      createdAt: new Date().toISOString(),
      diagnostics: { preview: true, siteVersion: CONFIG.siteVersion },
    }, fields);
    entry.code = receiptCode(entry);
    return entry;
  }
  // ONE save, everything at once: form, 48 group scores, the ties that decide 1st/2nd, and the whole
  // bracket seeded by those picks. Refused after the single cutoff — there is no later window and no
  // late entry (decisão 2026-12-03).
  function saveEntry() {
    if (!editable()) { showToast(t("cutoffClosed"), "error"); return; }
    UX.clearFieldErrors();
    const err = validateForm();
    if (err) { showToast(err.msg, "error"); UX.showFieldError($(err.field), err.msg, lang); return; }
    const pending = Fx.pendingFixtures(GROUP_IDS, groupScores);
    if (pending.length) {
      const inp = $(`#groupStageList [data-gm="${pending[0]}"] input`);
      showToast(t("missingPick", { match: pending[0], n: pending.length }), "error");
      UX.showFieldError(inp, t("missingPick", { match: pending[0], n: pending.length }), lang, $("#uxDup"));
      return;
    }
    const pr = predict(groupScores, groupTiebreaks);
    const tieGroup = GROUPS.find(g => pr.unresolved[g]);
    if (tieGroup) {
      showToast(t("tieRequired", { group: tieGroup }), "error");
      UX.showFieldError($(`#groupStageList [data-standings="${tieGroup}"] select`), t("tieRequired", { group: tieGroup }), lang, $("#uxDup"));
      return;
    }
    // J2: o e-mail já tem entrada? Avisa ANTES de criar outra (aqui não há edição: só criar ou cancelar).
    const email = ($("#participantEmail")?.value || "").trim();
    const mineByEmail = UX.sameEmail(liveEntries(), email);
    if (mineByEmail.length && !_dupConfirmed) {
      UX.askDuplicate($("#uxDup"), mineByEmail, { fee: CONFIG.entryFee, onNew: () => { _dupConfirmed = true; try { saveEntry(); } finally { _dupConfirmed = false; } } }, lang);
      return;
    }
    const seeds = pr.seeds;
    const picks = bracket.getPicks();
    if (bracketPending(seeds, picks)) return;
    const gs = {};
    GROUP_IDS.forEach(id => { gs[id] = { goalsA: Fx.parseScore(groupScores[id].goalsA), goalsB: Fx.parseScore(groupScores[id].goalsB) }; });
    // Keep only the tie choices that are actually in force (a stale choice is not part of the entry).
    const tb = {};
    GROUPS.forEach(g => {
      const used = pr.standings[g].ties.filter(x => x.resolvedBy === "choice").flatMap(x => x.teams);
      if (used.length) tb[g] = (groupTiebreaks[g] || []).filter(tm => used.includes(tm));
    });
    if (dbOn()) { submitRemote(gs, tb, picks); return; }
    const entry = newEntry({ groupScores: gs, groupTiebreaks: tb, seeds: Object.assign({}, seeds), picks });
    state().entries.push(entry);
    saveState();
    resetFormAfterSave(entry, "savedTextAll", t("savedLocal"));
  }
  function resetFormAfterSave(entry, textKey, toast) {
    groupScores = {}; groupTiebreaks = {};
    simOn.groups = simOn.ko = false; paintSim();
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (_e) { /* nothing to clear */ }
    renderGroupStage();
    bracket.setSeeds({});
    bracket.setPicks({});
    renderSeedSource();
    updateProgress();
    renderLatestReceipt(entry, textKey);
    renderRanking();
    updateSaveButton();
    if (toast) showToast(toast, "success");
  }

  // What the server keeps for the bracket: score + the side that advances, per match — never the
  // teams (`teamA`/`teamB` snapshots of the bracket view stay in the browser).
  function knockoutPayload(picks) {
    const out = {};
    DEF.order.forEach(id => {
      const p = picks[id] || {};
      out[id] = { goalsA: Core.parseScore(p.goalsA), goalsB: Core.parseScore(p.goalsB), advanceSide: Core.outcomeSide(p) };
    });
    return out;
  }
  // Server refusal (HTTP 400, message from submit_entry) -> a specific message in the page language.
  function serverErrorText(msg) {
    const m = String(msg || "");
    let x;
    if (/competicao invalida|competicao fechada|sem escritor normalizado|estado inexistente/.test(m)) return t("srvClosed");
    if (/prazo encerrado|PICK_CUTOFF_CLOSED/.test(m)) return t("cutoffClosed");
    if (/exatamente groupScores|precisam ser objetos|picks precisa ser objeto|excede o tamanho/.test(m)) return t("srvPicksShape");
    if (/entryName/.test(m)) return t("srvEntryName");
    if (/e-mail/.test(m)) return t("invalidEmail");
    if (/paymentMethod/.test(m)) return t("srvPayment");
    if (/payerName/.test(m)) return t("srvPayer");
    // Server-side standings (FIFA 2027 art. 13.1): a tie deciding 1st/2nd without a choice, or a
    // choice naming positions that are not in a tie to choose. The teams come as draw positions.
    const names = (list) => list.split(/[\/,\s]+/).filter(Boolean).map(teamLabel).join(", ");
    if ((x = /groupTiebreaks\[([A-H])\]: empate que decide 1o\/2o sem escolha \(([^)]*)\)/.exec(m))) return t("srvTieRequired", { group: x[1], teams: names(x[2]) });
    if ((x = /groupTiebreaks\[([A-H])\]: posicao fora de empate escolhido \(([^)]*)\)/.exec(m))) return t("srvTieExtra", { group: x[1], teams: names(x[2]) });
    if ((x = /groupTiebreaks\[?([A-H])?/.exec(m))) return t("srvTiebreaks", { group: x[1] || "?" });
    if ((x = /placar invalido no jogo ([A-H]-[1-6])/.exec(m)) || /groupScores/.test(m)) return t("srvGroupScores", { match: x ? x[1] : "" });
    if ((x = /no jogo (\d+)/.exec(m)) || /16 jogos do mata-mata/.test(m)) return t("srvKnockout", { match: x ? "M" + x[1] : "" });
    return t("srvGeneric", { msg: m.replace(/^submit_entry:\s*/, "") });
  }
  async function submitRemote(gs, tb, picks) {
    if (_submitting) return;
    _submitting = true;
    const btn = $("#saveEntry");
    if (btn) { btn.disabled = true; btn.textContent = t("saving"); }
    const form = {
      entryName: $("#entryName").value.trim(), payerName: $("#payerName").value.trim(),
      participantEmail: ($("#participantEmail").value || "").trim(), paymentMethod: $("#paymentMethod").value,
    };
    try {
      const clientRef = _clientRef || (_clientRef = "fem27-" + (crypto.randomUUID ? crypto.randomUUID() : generateId()));
      let rpc;
      try {
        rpc = await callNarrowRpc("submit_entry", {
          p_pool_id: DB.stateId,
          p_entry_name: form.entryName,
          p_participant_email: form.participantEmail,
          p_picks: { groupScores: gs, groupTiebreaks: tb, picks: knockoutPayload(picks) },
          p_payer_name: form.payerName || null,
          p_payment_method: form.paymentMethod || null,
          p_client_ref: clientRef,
        });
      } catch (err) {
        // A server REFUSAL (400; or the pick-trail deadline guard, 42501 -> 401/403) is the form's
        // problem and must reach whoever filled it; anything else is infrastructure.
        console.warn("[COPAFEM2027] submit_entry falhou", err);
        const refused = err.httpStatus === 400 || /PICK_CUTOFF_CLOSED/.test(err.serverMessage || "");
        const why = refused ? serverErrorText(err.serverMessage) : t("syncFailed");
        showToast(why, "error");
        UX.showFieldError(null, why, lang, $("#uxDup"));
        return;
      }
      if (rpc.skipped) { showToast(t("syncBlocked"), "warn"); return; }
      const created = !!(rpc.data && rpc.data.created !== false);
      const id = rpc.data && rpc.data.entryId;
      _clientRef = null;
      // The canonical state lives on the server: reload it instead of assuming what was written.
      await loadRemoteState();
      const saved = liveEntries().find(e => e.id === id);
      const entry = Object.assign({ id, entryName: form.entryName, groupScores: gs, groupTiebreaks: tb, picks, createdAt: new Date().toISOString() },
        saved || {}, { payerName: form.payerName, participantEmail: form.participantEmail, paymentMethod: form.paymentMethod });
      entry.code = receiptCode(entry);
      try { sessionStorage.removeItem(DRAFT_KEY); } catch (_e) { /* nothing to clear */ }
      ["#entryName", "#payerName", "#participantEmail"].forEach(s => { if ($(s)) $(s).value = ""; });
      if ($("#paymentMethod")) $("#paymentMethod").value = "";
      resetFormAfterSave(entry, created ? "savedServerText" : "entryAlreadyRegistered", created ? t("savedServer") : null);
      if (!created) showToast(t("entryAlreadyRegistered"), "info");
      if (created) sendReceipt(entry).catch(err => console.warn("[COPAFEM2027] comprovante por e-mail falhou", err));
    } finally {
      _submitting = false;
      updateSaveButton();
    }
  }

  // Receipt e-mail — same mechanism as br2027 (EmailJS, participant + admin copy, 30 s throttle),
  // behind emailSendAllowed() BEFORE any provider call. Inert unless emailjs.enabled AND the
  // EmailJS library is on the page (index.html does not load it before the publication PR).
  // The text is the receipt page (receiptHtml) — aprovado pelo Eduardo em 2026-12-07.
  function emailSubjectSafe(s) { return String(s == null ? "" : s).replace(/\//g, "-"); }
  async function sendReceipt(entry) {
    if (!MAIL.enabled || !window.emailjs) return;
    const mail = emailSendAllowed();
    if (!mail.allowed) {
      console.warn("[COPAFEM2027] EMAIL_SEND_BLOCKED — " + mail.reason + ". Nenhuma mensagem enviada.");
      return { status: "EMAIL_SEND_BLOCKED", reason: mail.reason };
    }
    let last = 0;
    try { last = Number(sessionStorage.getItem("copafem2027_emailTs") || 0); } catch (_e) { last = 0; } // no storage: no throttle memory
    if (Date.now() - last < (MAIL.limitRateMs || 30000)) return;
    const html = receiptHtml(entry);
    try {
      await window.emailjs.send(MAIL.serviceId, MAIL.participantTemplateId, {
        to_email: entry.participantEmail,
        entry_name: "Copa do Mundo Feminina 2027 — " + emailSubjectSafe(entry.entryName),
        receipt_code: entry.code,
        html_message: html,
      }, { publicKey: MAIL.publicKey });
      try { sessionStorage.setItem("copafem2027_emailTs", String(Date.now())); } catch (_e) { /* throttle is best-effort */ }
      if (CONFIG.adminEmail) {
        await window.emailjs.send(MAIL.serviceId, MAIL.adminTemplateId, {
          to_email: CONFIG.adminEmail,
          entry_name: "Nova entrada (Copa do Mundo Feminina - 2027) — " + emailSubjectSafe(entry.entryName),
          receipt_code: entry.code,
          html_message: html,
        }, { publicKey: MAIL.publicKey });
      }
    } catch (err) {
      console.error("[COPAFEM2027] sendReceipt falhou:", err);
    }
  }

  /* ── receipt (download only — never e-mailed) ── */
  function receiptHtml(e) {
    const gRows = DATA.groupMatches.map(m => {
      const p = (e.groupScores || {})[m.id];
      return `<tr><td>${escapeHtml(m.id)}</td><td>${escapeHtml(slotLabel(m.a))}</td><td style="text-align:center">${p ? escapeHtml(p.goalsA) + " × " + escapeHtml(p.goalsB) : "—"}</td><td>${escapeHtml(slotLabel(m.b))}</td></tr>`;
    }).join("");
    const seeds = entrySeeds(e);
    const r = Core.resolve(DEF, seeds, e.picks || {});
    const nm = (id) => id ? teamLabel(id) : "";
    const kRows = DEF.order.map(id => {
      const m = r.matches[id], p = (e.picks || {})[id] || {};
      const adv = m.side === "A" ? m.teamA : m.side === "B" ? m.teamB : "";
      return `<tr><td>M${escapeHtml(id)}</td><td>${escapeHtml(nm(m.teamA))}</td><td style="text-align:center">${escapeHtml(p.goalsA ?? "")} × ${escapeHtml(p.goalsB ?? "")}</td><td>${escapeHtml(nm(m.teamB))}</td><td>${escapeHtml(nm(adv))}</td></tr>`;
    }).join("");
    const sRows = GROUPS.map(g => `<tr><td>${escapeHtml(g)}</td><td>${escapeHtml(nm(seeds["1" + g]))}</td><td>${escapeHtml(nm(seeds["2" + g]))}</td></tr>`).join("");
    const pod = r.podium;
    const th = (k) => `<th>${escapeHtml(t(k))}</th>`;
    const table = (head, body) => `<table style="border-collapse:collapse;width:100%;font-size:13px" border="1" cellpadding="6"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    return `<!doctype html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>${escapeHtml(t("receiptTitle"))}</title></head>
<body style="font-family:system-ui,Arial,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111">
<h1 style="font-size:20px">${escapeHtml(t("receiptTitle"))}</h1>
<p style="background:#fff4d6;padding:8px 12px;border-radius:8px">${escapeHtml(t(dbOn() ? "receiptServerNote" : "receiptPreviewNote"))}</p>
<p><b>${escapeHtml(t("receiptCode"))}:</b> ${escapeHtml(e.code)}<br><b>${escapeHtml(t("receiptEntry"))}:</b> ${escapeHtml(e.entryName)}<br>
<b>${escapeHtml(t("receiptResponsible"))}:</b> ${escapeHtml(e.payerName)}<br><b>${escapeHtml(t("receiptPayment"))}:</b> ${escapeHtml(e.paymentMethod)}<br>
<b>${escapeHtml(t("receiptSentAt"))}:</b> ${escapeHtml(new Date(e.createdAt).toLocaleString(lang))}</p>
<p>${escapeHtml(t("receiptKeepCode"))}</p>
<h2 style="font-size:16px">${escapeHtml(t("stageGroupsTitle"))}</h2>
${table(th("receiptGame") + th("receiptTeamA") + th("receiptScore") + th("receiptTeamB"), gRows)}
<h2 style="font-size:16px">${escapeHtml(t("receiptStandings"))}</h2>
${table(th("groupLabel") + th("seedFirstShort") + th("seedSecondShort"), sRows)}
<h2 style="font-size:16px">${escapeHtml(t("stageKnockoutTitle"))}</h2>
<p>🥇 ${escapeHtml(nm(pod.champion))} · 🥈 ${escapeHtml(nm(pod.runnerUp))} · 🥉 ${escapeHtml(nm(pod.third))} · 4º ${escapeHtml(nm(pod.fourth))}</p>
${table(th("receiptGame") + th("receiptTeamA") + th("receiptScore") + th("receiptTeamB") + th("receiptWinner"), kRows)}
</body></html>`;
  }
  function renderLatestReceipt(e, textKey) {
    const box = $("#latestReceiptBox");
    if (!box) return;
    box.innerHTML = `<h3>${escapeHtml(t("savedTitle"))}</h3><p>${escapeHtml(t(textKey || "savedText"))} <b>${escapeHtml(UX.savedAt(Date.parse(e.updatedAt || e.createdAt) || Date.now(), lang))}</b></p>
      <p><b>${escapeHtml(t("receiptCode"))}:</b> <code>${escapeHtml(e.code)}</code></p>
      <div class="button-row"><button type="button" id="dlReceipt">${escapeHtml(t("downloadHtml"))}</button></div>`;
    box.classList.remove("hidden");
    $("#dlReceipt", box).addEventListener("click", () => downloadBlob(`comprovante-${e.code}.html`, receiptHtml(e), "text/html"));
  }

  /* ── scoring of one entry (groups + bracket) ── */
  // Slot rule (copa2026): each match of the participant's bracket is scored against the REAL match
  // in that slot, even when the participant's teams there are others. Podium bonus and the tiebreak
  // levels compare TEAMS (participant's draw positions -> names via teamSeeds()).
  function rankingCtx() { return { officialSeeds: officialSeeds() }; }
  function scoreFull(e) {
    const s = state();
    const fx = Fx.scoreFixtures(GROUP_IDS, e.groupScores || {}, s.groupResults || {}, GROUP_RULES);
    const mine = teamSeeds(entrySeeds(e));
    const bk = Core.scoreEntry(DEF, { picks: e.picks || {}, seeds: mine }, s.results || {}, RULES, rankingCtx());
    const sc = Fx.combine(fx, bk);
    const real = new Set(Object.values(officialSeeds()));
    sc.r16Hits = new Set(Object.values(mine).filter(tm => real.has(tm))).size;
    sc.championHit = bk.bonus.champion > 0 ? 1 : 0;
    sc.runnerUpHit = bk.bonus.runnerUp > 0 ? 1 : 0;
    return sc;
  }
  function rankAll(entries) { return Fx.rankTotals(entries.map(e => ({ entry: e, score: scoreFull(e) })), { tiebreak: TIEBREAK }); }

  /* ── ranking (cascade: config.rules.tiebreak) ── */
  const _openDetails = new Set();
  function renderRanking() {
    const s = state(), box = $("#rankingList");
    if (!box) return;
    const entries = liveEntries();
    const paidCount = entries.filter(e => s.paid[e.id]).length;
    const pot = paidCount * (CONFIG.entryFee || 5);
    const potEl = $("#potValue");
    if (potEl) potEl.textContent = usd(pot);
    const prizeEl = $("#uxPrize");
    if (prizeEl) prizeEl.innerHTML = UX.prizeHtml({ pot, paidCount, entryCount: entries.length, fee: CONFIG.entryFee, prizes: CONFIG.prizes }, lang);
    renderPodium(entries, pot);
    if (!entries.length) { box.innerHTML = `<div class="card"><p>${escapeHtml(t("noEntries"))}</p></div>`; return; }
    const ranked = rankAll(entries);
    const tbNotes = UX.tiebreakNotes(ranked, TIEBREAK.map(f => ({ label: UX.t(lang, TB_LABEL[f]), get: sc => sc[f] })), lang);
    const real = realOutcome();
    box.innerHTML = "";
    ranked.forEach(it => {
      const e = it.entry, sc = it.score;
      const medal = ["🥇", "🥈", "🥉"][it.rank - 1] || String(it.rank);
      const row = document.createElement("div");
      row.className = "rank-row ranking-row";
      const parts = `<span class="muted rank-parts">${escapeHtml(t("rankParts", { g: sc.fixtureTotal, k: sc.bracketTotal - sc.bonus.total }))}${sc.bonus.total ? " · " + escapeHtml(t("bonusLabel")) + " +" + sc.bonus.total : ""}</span>`;
      // E1/E2: campeã e vice do palpite com o estado de cada uma, e o máximo que a entrada ainda alcança.
      const pp = Core.resolve(DEF, entrySeeds(e), e.picks || {}).podium;
      const champ = `<span class="ux-picks">${UX.pickHtml(UX.t(lang, "ps_champ"), pp.champion && teamLabel(pp.champion), UX.pickState(nameOf(pp.champion), "champion", real), lang)}` +
        ` ${UX.pickHtml(UX.t(lang, "ps_vice"), pp.runnerUp && teamLabel(pp.runnerUp), UX.pickState(nameOf(pp.runnerUp), "runnerUp", real), lang)}</span>` +
        UX.maxHtml(sc.total, inPlay(pp, real), lang);
      const tb = `<span class="muted rank-tb">${escapeHtml(t("rankTbParts", { e: sc.exact, r: sc.r16Hits }))}</span>` +
        (tbNotes[e.id] ? `<span class="ux-tb" data-ux-tb>${escapeHtml(tbNotes[e.id])}</span>` : "");
      const unpaid = s.paid[e.id] ? "" : ` <span class="pill pill--muted">${escapeHtml(t("unpaidTag"))}</span>`;
      row.innerHTML = `
<div class="rank-pos ranking-row__position">${escapeHtml(medal)}</div>
<div class="ranking-row__participant"><span class="ranking-row__name"><b>${escapeHtml(e.entryName)}</b>${unpaid}</span><span class="ranking-row__metadata">${champ} ${parts} ${tb}</span></div>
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
    host.innerHTML = "";
    const s = state();
    const seeds = entrySeeds(e);
    const gWrap = document.createElement("div");
    gWrap.className = "detail-groups";
    const gp = e.groupScores || {};
    gWrap.innerHTML = `<h4>${escapeHtml(t("stageGroupsTitle"))} — ${escapeHtml(t("pointsLine", { pts: sc.fixtureTotal }))}</h4>` +
      (`<div class="detail-gm-grid">${DATA.groupMatches.map(m => {
        const p = gp[m.id], mp = sc.fixture && sc.fixture.perMatch[m.id], r = (s.groupResults || {})[m.id];
        const pts = mp ? t("pointsLine", { pts: mp.pts }) + (mp.exact ? " · " + t("exactShort") : "") : r ? t("pointsZero") : "";
        return `<div class="detail-gm${mp && mp.exact ? " is-exact" : ""}"><span class="match-badge">${escapeHtml(m.id)}</span>
          <span>${escapeHtml(slotTeam(m.a) || m.a)} <b>${p ? escapeHtml(p.goalsA) + " × " + escapeHtml(p.goalsB) : "—"}</b> ${escapeHtml(slotTeam(m.b) || m.b)}</span>
          ${r ? `<span class="muted">(${escapeHtml(t("realShort"))} ${escapeHtml(r.goalsA)} × ${escapeHtml(r.goalsB)})</span>` : ""} <span class="muted">${escapeHtml(pts)}</span>
          ${mp ? UX.whyHtml(mp, { scoring: CONFIG.groupScoring, combine: GROUP_RULES.combine, teamA: slotTeam(m.a) || m.a, teamB: slotTeam(m.b) || m.b }, lang) : ""}</div>`;
      }).join("")}</div>`) +
      `<p class="muted">${escapeHtml(t("detailSeeds"))} ${GROUPS.map(g => `${g}: ${teamLabel(seeds["1" + g] || "?")} / ${teamLabel(seeds["2" + g] || "?")}`).map(escapeHtml).join(" · ")}</p>`;
    host.appendChild(gWrap);
    const h = document.createElement("h4");
    h.textContent = `${t("stageKnockoutTitle")} — ${t("pointsLine", { pts: sc.bracketTotal })}`;
    host.appendChild(h);
    const mount = document.createElement("div");
    host.appendChild(mount);
    const mine = Core.resolve(DEF, seeds, e.picks || {}, { mode: RULES.pickMode });
    View.mount(mount, {
      def: DEF, seeds, picks: e.picks, mode: RULES.pickMode, readOnly: true,
      t: bracketLabels, flag: teamFlag, teamLabel, seedLabel, seedShort, stackWith: { "3P": "F" }, idPrefix: "rk-" + e.id, showProgress: false,
      matchMeta: id => { const m = KO_BY_ID[id]; return m ? formatDate(m.date) : ""; },
      annotate: id => {
        const mp = sc.bracket && sc.bracket.perMatch[id];
        if (!mp) return s.results[id] ? t("pointsZero") : "";
        // D2: o motivo em linguagem simples (placar pela vaga; classificada pelo time).
        const m = mine.matches[id] || {};
        const adv = m.side === "A" ? m.teamA : m.side === "B" ? m.teamB : null;
        const why = UX.pointsWhy(mp, { scoring: CONFIG.scoring, combine: "slot", teamA: teamLabel(m.teamA), teamB: teamLabel(m.teamB), advanceTeam: adv && teamLabel(adv) }, lang);
        return why.lines.join(" · ");
      },
    });
  }
  // Prize: 70/20/10 among PAID entries only (cdb2026 rule, owner's 2027 decision); ties split
  // the SUM of the positions they occupy (payoutTieRule "sumPositions").
  function renderPodium(entries, pot) {
    const el = $("#podiumBanner");
    if (!el) return;
    const s = state();
    const paid = entries.filter(e => s.paid[e.id]);
    if (!(s.results[DATA.thirdPlaceMatch]?.advanceSide && s.results[DATA.finalMatch]?.advanceSide) || !paid.length || !pot) {
      el.classList.add("hidden"); el.innerHTML = ""; return;
    }
    const pays = Core.payouts(rankAll(paid), pot, CONFIG.prizes, { tieRule: CONFIG.rules.payoutTieRule });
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
    const gr = state().groupResults || {};
    const pos = (slot) => { const tm = slotTeam(slot); return tm ? `${flag(tm)} ${tm}` : t("groupSlot", { group: slot[0], n: slot[1] }); };
    const groupsHtml = GROUPS.map(g => {
      const list = DATA.groupMatches.filter(m => m.group === g);
      return `<div class="card group-card"><h3>${escapeHtml(t("groupLabel"))} ${escapeHtml(g)}</h3>
        <ul class="group-teams">${DATA.groups[g].map((tm, i) => `<li>${escapeHtml(tm ? flag(tm) + " " + tm : t("groupSlot", { group: g, n: i + 1 }))}</li>`).join("")}</ul>
        ${list.map(m => { const r = gr[m.id]; return `<div class="game-row"><span class="match-badge">${escapeHtml(m.id)}</span> <span class="pill">${escapeHtml(formatDate(m.date))}</span> ${escapeHtml(pos(m.a))} ${r ? `<b>${escapeHtml(r.goalsA)} × ${escapeHtml(r.goalsB)}</b>` : "×"} ${escapeHtml(pos(m.b))} <span class="muted">· ${escapeHtml(venueCity(m.venue))}${m.pairingTbc ? " · " + escapeHtml(t("pairingTbc")) : ""}</span>${distFor(m)}</div>`; }).join("")}
      </div>`;
    }).join("");
    const res = Core.resolve(DEF, officialSeeds(), state().results, { mode: "winner" });
    const koHtml = DEF.rounds.map(r => `<div class="card"><h3>${escapeHtml(t("bkt.round." + r.id))}</h3>${r.matches.map(id => {
      const m = KO_BY_ID[id], rm = res.matches[id], rr = state().results[id];
      const side = (tm, sl) => tm ? `${flag(tm)} ${tm}` : placeholderFor(DEF.matches[id][sl], res);
      const score = rr && rr.goalsA != null ? ` <b>${escapeHtml(rr.goalsA)} × ${escapeHtml(rr.goalsB)}</b> ` : " × ";
      return `<div class="game-row"><span class="match-badge">M${escapeHtml(id)}</span> <span class="pill">${escapeHtml(formatDate(m.date))}${m.timeBRT ? " · " + escapeHtml(m.timeBRT) + " BRT" : ""}</span> ${escapeHtml(side(rm.teamA, "slotA"))}${score}${escapeHtml(side(rm.teamB, "slotB"))} <span class="muted">· ${escapeHtml(DATA.venues[m.venue] || "")}</span></div>`;
    }).join("")}</div>`).join("");
    const distNote = editable() ? `<p class="ux-muted ux-small" data-ux-dist-note>${escapeHtml(UX.t(lang, "dist_closed_only"))}</p>` : "";
    box.innerHTML = `${distNote}<h3 class="section-sub">${escapeHtml(t("phaseGroup"))}</h3><div class="group-grid">${groupsHtml}</div>
      <h3 class="section-sub">${escapeHtml(t("knockoutTitle"))}</h3><p class="ux-ko-note" data-ux-ko-note>${escapeHtml(UX.koNote("90", lang))}</p>${koHtml}`;
  }
  // D1: mesmo caminho em linguagem natural do bracket (bracket_view.js placeholder()).
  function placeholderFor(sl, res) {
    if (sl.kind !== "winner" && sl.kind !== "loser") return seedLabel(sl.key);
    const win = sl.kind === "winner", src = DEF.matches[sl.match], rs = res && res.matches[sl.match];
    const nm = (k) => rs && rs["team" + k] ? rs["team" + k] : (src["slot" + k].kind === "seed" ? seedShort(src["slot" + k].key) : null);
    const a = nm("A"), b = nm("B");
    if (a && b) return t(win ? "bkt.pathWinner" : "bkt.pathLoser", { a, b });
    return t(win ? "bkt.pathWinnerRound" : "bkt.pathLoserRound", { title: t("bkt.matchTitle", { match: sl.match }), round: t("bkt.round." + src.round) });
  }

  /* ── rules ── */
  // D4 (revamp fase 2): exemplos do mata-mata pontuados pelo PRÓPRIO motor (Core.scoreMatch com as
  // regras do app); placar dos 90 minutos (decisão de 2026-12-18). Mudou a regra, a tabela muda junto.
  function koExamplesCard() {
    const ctx = { pickTeams: { teamA: "A", teamB: "B" }, realTeams: { teamA: "A", teamB: "B" } };
    const rows = UX.koExamples({ extraTime: true, scoring: CONFIG.scoring, combine: "slot",
      score: (pick, real) => Core.scoreMatch(pick, real, RULES, ctx) }, lang);
    return `<div class="card" id="rulesExamples">${UX.examplesHtml(rows, lang, { lead: UX.koNote("90", lang), inCard: true })}</div>`;
  }
  function renderRules() {
    const box = $("#rulesContent");
    if (!box) return;
    const sc = CONFIG.scoring, gs = CONFIG.groupScoring, b = CONFIG.bonus, pz = CONFIG.prizes;
    const pct = (x) => Math.round(x * 100) + "%";
    box.innerHTML = `
      <div class="card"><h3>${escapeHtml(t("rulesGroupScoringTitle"))}</h3><table class="rules-table"><tbody>
        <tr><td>${escapeHtml(t("scoreExact"))}</td><td>${gs.exactScore}</td></tr>
        <tr><td>${escapeHtml(t("scoreResult"))}</td><td>${gs.result}</td></tr>
        <tr><td>${escapeHtml(t("scoreOneTeamGoals"))}</td><td>${gs.oneTeamGoals}</td></tr>
      </tbody></table><p class="footer-note">${escapeHtml(t("rulesGroupNote", { max: gs.exactScore + gs.result }))}</p></div>
      <div class="card"><h3>${escapeHtml(t("rulesScoringTitle"))}</h3><table class="rules-table"><tbody>
        <tr><td>${escapeHtml(t("scoreExact"))}</td><td>${sc.exactScore}</td></tr>
        <tr><td>${escapeHtml(t("scoreAdvance"))}</td><td>${sc.advance}</td></tr>
        <tr><td>${escapeHtml(t("scoreOneTeamGoals"))}</td><td>${sc.oneTeamGoals}</td></tr>
        <tr><td>${escapeHtml(t("scoreChampion"))}</td><td>+${b.champion}</td></tr>
        <tr><td>${escapeHtml(t("scoreRunnerUp"))}</td><td>+${b.runnerUp}</td></tr>
        <tr><td>${escapeHtml(t("scoreThird"))}</td><td>+${b.third}</td></tr>
        <tr><td>${escapeHtml(t("scoreFourth"))}</td><td>+${b.fourth}</td></tr>
      </tbody></table><p class="footer-note">${escapeHtml(t("rulesGoalsNote"))}</p></div>
      ${koExamplesCard()}
      <div class="card"><h3>${escapeHtml(t("rulesMainTitle"))}</h3><ul class="rules-list">
        <li>${escapeHtml(t("rulesEntryFee", { fee: CONFIG.entryFee }))}</li>
        <li>${escapeHtml(t("rulesPrize", { a: pct(pz.first), b: pct(pz.second), c: pct(pz.third) }))}</li>
        <li>${escapeHtml(t("rulesFormat"))}</li>
        <li>${escapeHtml(t("rulesStages"))}</li>
        <li>${escapeHtml(t("rulesSingleWindow"))}</li>
        <li>${escapeHtml(t("rulesGroupPick"))}</li>
        <li>${escapeHtml(t("rulesGroupStandings"))}</li>
        <li>${escapeHtml(t("rulesBracketPick"))}</li>
        <li>${escapeHtml(t("rulesConsistency"))}</li>
        <li>${escapeHtml(t("rulesValidScore"))}</li>
        <li>${escapeHtml(t("rulesTie"))}</li>
        <li>${escapeHtml(t("rulesBracket"))}</li>
        <li>${escapeHtml(t("rulesPrizeTie"))}</li>
        <li>${escapeHtml(t("rulesCutoff"))}</li>
        <li>${escapeHtml(t("rulesDrawOfficial"))}</li>
        <li>${escapeHtml(t("rulesInformal"))}</li>
      </ul><p class="footer-note">${escapeHtml(CONFIG.transparency.disclaimer)}</p></div>
      <div class="card" id="rulesTiebreak"><h3>${escapeHtml(t("tbTitle"))}</h3><ol class="rules-list tb-list">
        <li>${escapeHtml(t("tbTotal"))}</li>
        ${(CONFIG.rules.tiebreak || []).map(k => `<li>${escapeHtml(t("tb_" + k))}</li>`).join("")}
        <li>${escapeHtml(t("tbShared"))}</li>
      </ol></div>
      <div class="card pending-approval" role="note"><strong>${escapeHtml(t("rulesOpenTitle"))}</strong><ul class="rules-list">
        <li>${escapeHtml(t("rulesOpenTimes"))}</li>
      </ul></div>`;
  }

  /* ── payment box ── */
  function renderPaymentBox() {
    const box = $("#paymentBox");
    if (!box) return;
    // J3 (revamp fase 2): como pagar com botão de copiar. Handles = CONFIG.paymentMethods; Pix sem
    // chave pública (CONFIG.PIX vazio) mostra "peça ao organizador".
    box.innerHTML = UX.payHtml({ methods: CONFIG.paymentMethods, links: CONFIG.paymentLinks, pix: CONFIG.PIX, intro: t("paymentNotOpen") }, lang) +
      `<p class="muted">${escapeHtml(t("whatsappSame", { name: CONFIG.whatsappGroupName || "" }))}</p>`;
    UX.bindCopy(box, () => lang);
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
    const gr = s.groupResults || {};
    const gRows = DATA.groupMatches.map(m => {
      const r = gr[m.id] || {};
      return `<div class="admin-result" data-gresult="${escapeHtml(m.id)}"><span class="match-badge">${escapeHtml(m.id)}</span>
        <span>${escapeHtml(slotLabel(m.a))} × ${escapeHtml(slotLabel(m.b))}</span>
        <input type="number" min="0" max="20" data-r="goalsA" value="${escapeHtml(r.goalsA ?? "")}" aria-label="${escapeHtml(t("goalsTeamA"))} ${escapeHtml(m.id)}">
        <input type="number" min="0" max="20" data-r="goalsB" value="${escapeHtml(r.goalsB ?? "")}" aria-label="${escapeHtml(t("goalsTeamB"))} ${escapeHtml(m.id)}">
        <button type="button" class="small-btn" data-save-gresult>${escapeHtml(t("save"))}</button>
        <button type="button" class="secondary small-btn" data-clear-gresult>${escapeHtml(t("clear"))}</button></div>`;
    }).join("");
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
    const phaseOpts = ["auto", "open", "closed"]
      .map(p => `<option value="${p}"${(s.previewPhase || "auto") === p ? " selected" : ""}>${escapeHtml(t("phase_" + p))}</option>`).join("");
    box.innerHTML = `
      <div class="card preview-note" role="note">${escapeHtml(t("adminLocalNote"))}</div>
      ${CONFIG.preview ? `<div class="card"><h3>${escapeHtml(t("adminPhaseTitle"))}</h3><p class="muted">${escapeHtml(t("adminPhaseHelp"))}</p>
        <label><span>${escapeHtml(t("adminPhaseLabel"))}</span><select id="previewPhase">${phaseOpts}</select></label>
        <p class="muted">${escapeHtml(t("adminPhaseNow", { phase: t("phase_" + phase()) }))}</p></div>` : ""}
      <div class="card"><h3>${escapeHtml(t("adminGroupResults"))}</h3><p class="muted">${escapeHtml(t("adminGroupResultsHelp"))}</p>${gRows}</div>
      <div class="card"><h3>${escapeHtml(t("adminQualifiers"))}</h3><p class="muted">${escapeHtml(t("adminQualifiersHelp"))}</p>
        <div class="form-grid admin-seeds">${seedRows}</div>
        <div class="button-row"><button type="button" id="saveSeeds">${escapeHtml(t("save"))}</button>
        <button type="button" class="secondary" id="clearSeeds">${escapeHtml(t("clear"))}</button></div></div>
      <div class="card"><h3>${escapeHtml(t("adminResults"))}</h3>${resRows}</div>
      <div class="card"><h3>${escapeHtml(t("adminReceipts"))}</h3>${entryRows}</div>
      <div class="card admin-toolbar"><button type="button" class="secondary small-btn" id="exportJson">${escapeHtml(t("adminJsonBackup"))}</button>
        <button type="button" class="danger small-btn" id="clearAll">${escapeHtml(t("adminClearLocal"))}</button></div>`;
    $("#previewPhase", box)?.addEventListener("change", ev => {
      s.previewPhase = ev.target.value; saveState(); onPhaseChanged(); renderAdmin();
    });
    $$("[data-save-gresult]", box).forEach(btn => btn.addEventListener("click", () => {
      const row = btn.closest("[data-gresult]"), id = row.dataset.gresult;
      const ga = Fx.parseScore($('[data-r="goalsA"]', row).value), gb = Fx.parseScore($('[data-r="goalsB"]', row).value);
      if (ga === null || gb === null) { showToast(t("invalidScore") + " " + id, "error"); return; }
      s.groupResults = Object.assign({}, s.groupResults, { [id]: { goalsA: ga, goalsB: gb } });
      s.resultsAt = new Date().toISOString(); // G1: "Atualizado há X min" (só exibição)
      saveState(); renderAdmin(); renderRanking(); renderGames();
    }));
    $$("[data-clear-gresult]", box).forEach(btn => btn.addEventListener("click", () => {
      const id = btn.closest("[data-gresult]").dataset.gresult;
      const next = Object.assign({}, s.groupResults); delete next[id]; s.groupResults = next;
      saveState(); renderAdmin(); renderRanking(); renderGames();
    }));
    $("#saveSeeds", box).addEventListener("click", () => {
      const next = {};
      $$("select[data-seed]", box).forEach(sel => { if (sel.value) next[sel.dataset.seed] = sel.value; });
      const vals = Object.values(next);
      if (new Set(vals).size !== vals.length) { showToast(t("adminDupTeam"), "error"); return; }
      s.officialSeeds = next; saveState(); renderAdmin(); renderRanking(); renderGames(); showToast(t("savedLocal"), "success");
    });
    $("#clearSeeds", box).addEventListener("click", () => { s.officialSeeds = {}; saveState(); renderAdmin(); renderRanking(); renderGames(); });
    $$("[data-save-result]", box).forEach(btn => btn.addEventListener("click", () => {
      const row = btn.closest("[data-result]"), id = row.dataset.result;
      const ga = Core.parseScore($('[data-r="goalsA"]', row).value), gb = Core.parseScore($('[data-r="goalsB"]', row).value);
      let side = $('[data-r="advanceSide"]', row).value;
      if (ga === null || gb === null) { showToast(t("invalidScore") + " M" + id, "error"); return; }
      if (ga !== gb) side = ga > gb ? "A" : "B";
      if (!side) { showToast(t("tieNeedsAdvance") + " M" + id, "error"); return; }
      s.results[id] = { goalsA: ga, goalsB: gb, advanceSide: side };
      s.resultsAt = new Date().toISOString(); // G1: "Atualizado há X min" (só exibição)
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
      _state = emptyState(); saveState(); onPhaseChanged(); renderAdmin();
    });
  }

  /* ── revamp 2027: componentes de bolao/shared/js/pool_ux.js (só apresentação) ── */
  const TB_LABEL = { exact: "tbl_exact", r16Hits: "tbl_r16", championHit: "tbl_champion", runnerUpHit: "tbl_runnerUp" };
  // Nome real de um id de palpite (posição do sorteio -> seleção); null se ainda desconhecido.
  function nameOf(id) { return id ? (isSlot(id) ? slotTeam(id) : id) : null; }
  // Quem já está fora da briga pelo título (perdeu um jogo do mata-mata real, ou não passou dos
  // grupos quando as 16 classificadas já são oficiais) e o pódio real, quando houver.
  function realOutcome() {
    const s = state(), off = officialSeeds();
    const res = Core.resolve(DEF, off, s.results || {}, { mode: "winner" });
    const eliminated = new Set();
    DEF.order.forEach(id => {
      const m = res.matches[id];
      if (!m || !m.side || String(id) === String(DATA.thirdPlaceMatch)) return;
      const loser = m.side === "A" ? m.teamB : m.teamA;
      if (loser) eliminated.add(loser);
    });
    if (seedsComplete(off)) {
      const q = new Set(Object.values(off));
      Object.keys(DATA.flags || {}).forEach(tm => { if (!q.has(tm)) eliminated.add(tm); });
    }
    const pod = res.podium || {};
    return { eliminated, champion: pod.champion || null, runnerUp: pod.runnerUp || null };
  }
  // E2: teto honesto do que ainda está em jogo para a entrada (limite superior: cada jogo sem
  // resultado no máximo possível + bônus de pódio ainda vivos). Não é projeção.
  function inPlay(pp, real) {
    const s = state(), gs = CONFIG.groupScoring, sc = CONFIG.scoring, b = CONFIG.bonus;
    const gLeft = GROUP_IDS.filter(id => !(s.groupResults || {})[id]).length * (gs.exactScore + gs.result);
    const kLeft = DEF.order.filter(id => !((s.results || {})[id] && s.results[id].advanceSide)).length * (sc.exactScore + sc.advance);
    let bonus = 0;
    if (!real.champion) {
      if (UX.pickState(nameOf(pp.champion), "champion", real) === "alive") bonus += b.champion;
      if (UX.pickState(nameOf(pp.runnerUp), "runnerUp", real) === "alive") bonus += b.runnerUp;
    }
    if (!((s.results || {})[DATA.thirdPlaceMatch] || {}).advanceSide) bonus += b.third + b.fourth;
    return gLeft + kLeft + bonus;
  }
  // H1: distribuição dos palpites de um jogo de grupo, só depois do fechamento.
  function distFor(m) {
    if (editable()) return "";
    const picks = liveEntries().map(e => Object.assign({ name: e.entryName }, (e.groupScores || {})[m.id] || {}));
    const d = UX.distribution(picks);
    if (!d.n) return "";
    return `<details class="ux-dist-wrap"><summary>${escapeHtml(UX.t(lang, "dist_btn", { n: d.n }))}</summary>${UX.distHtml(d, slotTeam(m.a) || m.a, slotTeam(m.b) || m.b, lang)}</details>`;
  }
  function renderUx() {
    const box = $("#uxHowTo");
    if (box) box.innerHTML = UX.howToHtml({ what: t("uxWhat"), fee: CONFIG.entryFee }, lang);
    // C1 (fase 2): ligado só com o banco ligado (prévia: desligado, explicando por quê). O servidor
    // reenvia só para o e-mail já cadastrado e responde igual exista ou não a entrada.
    const rsOn = dbOn() && !!DB.url && !!DB.anonKey;
    UX.mountResend($("#uxResend"), { lang, backendReady: rsOn,
      onResend: rsOn ? UX.resendViaRpc({ url: DB.url, anonKey: DB.anonKey, poolId: DB.stateId || "copafem2027", lang: () => lang }) : null });
    // C3 (decisão de 2026-12-18): no copafem2027 só o organizador corrige entrada salva.
    const c3 = $("#uxC3Note");
    if (c3) c3.innerHTML = UX.ownerEditHtml(lang);
    paintSim();
    UX.mountStatus($("#uxStatus"), () => {
      const s = state();
      return { lang, cutoffMs: cutoffMs(), preview: !!CONFIG.preview, forceClosed: !editable(),
        started: Object.keys(s.groupResults || {}).length > 0,
        finished: !!((s.results || {})[DATA.finalMatch] || {}).advanceSide, event: UX.t(lang, "ev_opening") };
    });
    const freshCfg = () => { const at = Date.parse(state().resultsAt || ""); return { lang, updatedMs: Number.isFinite(at) ? at : undefined }; };
    UX.mountFreshness($("#uxRankFresh"), freshCfg);
    UX.mountFreshness($("#uxGamesFresh"), freshCfg);
  }


  /* ── wiring ── */
  function onPhaseChanged() {
    if (bracket) bracket.setReadOnly(!editable());
    renderAll();
    updateProgress();
  }
  function renderAll() {
    applyLanguage();
    updateCountdown();
    renderStageNav();
    renderGroupStage();
    renderSeedSource();
    renderPaymentBox();
    renderRanking();
    renderGames();
    renderRules();
    if ($("#admin.page.active")) renderAdmin();
    updateSaveButton();
    renderUx();
  }
  function initEvents() {
    $$(".nav [data-section]").forEach(b => b.addEventListener("click", () => showSection(b.dataset.section)));
    $$("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));
    $("#saveEntry")?.addEventListener("click", saveEntry);
    $("#smartPick")?.addEventListener("click", () => simulate(false));
    $("#randomPick")?.addEventListener("click", () => simulate(true));
    $("#groupSmartPick")?.addEventListener("click", () => simulateGroups(false));
    $("#groupRandomPick")?.addEventListener("click", () => simulateGroups(true));
    $("#groupStageList")?.addEventListener("input", onGroupInput);
    $("#groupStageList")?.addEventListener("change", onTieChoice);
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
        if (e) mountDetail(detail, e, scoreFull(e));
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
      groupScores = draft.groupScores || {};
      groupTiebreaks = draft.groupTiebreaks || {};
      if ($("#entryName")) $("#entryName").value = draft.entryName || "";
      if ($("#payerName")) $("#payerName").value = draft.payerName || "";
      if ($("#paymentMethod")) $("#paymentMethod").value = draft.paymentMethod || "";
    }
    initEvents();
    mountBracket(draft ? draft.picks : {});
    renderAll();
    setInterval(() => { updateCountdown(); }, 30000);
    UX.watchVersion({ lang: () => lang }); // G2: aviso de versão nova
    // Server mode only (database.enabled): the public projection replaces the local entries and
    // brings the server's deadline. In the preview this is a no-op (no request is made).
    if (dbOn()) loadRemoteState().then(ok => { if (ok) { onPhaseChanged(); } });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
