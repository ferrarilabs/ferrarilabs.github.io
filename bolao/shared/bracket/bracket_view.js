/*
 * bracket_view.js — accessible, responsive renderer for bracket_core.js.
 *
 * Depends on window.BolaoBracket (bracket_core.js, load it first). Exposes window.BolaoBracketView.
 * Builds the DOM ONCE with DOM APIs (no innerHTML: every team name is set via textContent) and
 * patches it in place on every change, so focus and caret position survive typing.
 *
 * Layout
 *   desktop (> breakpoint): a left-to-right tree, one column per round, sibling matches joined by
 *     connector lines; optional rounds stacked under another round (e.g. 3rd place under Final).
 *   mobile (<= breakpoint), default "tree" view (v1.1): the SAME tree with its connectors, in a
 *     horizontal scroller owned by the component (never the page), scroll-snapped one round per
 *     stop; a toolbar of round "pills" (aria-current = the round in view; arrow keys / Home / End;
 *     tapping one scrolls to that round) and a "Ver em lista" switch. Fully editable.
 *   mobile, "list" view (opt-in, accessible alternative): one round at a time behind an ARIA
 *     tablist (arrow keys / Home / End), plus previous/next buttons and horizontal swipe — the
 *     v1.0 mobile layout, unchanged.
 *
 * Consistency: every edit goes through BolaoBracket.applyPick(), which reconciles downstream
 * picks. Cleared picks are highlighted and announced in an aria-live region; picks whose
 * opponent changed stay, flagged "review" with an OK button.
 *
 * API documentation: bolao/shared/bracket/README.md
 */
(function (root) {
  "use strict";
  var Core = root.BolaoBracket;

  var DEFAULT_LABELS = {
    "round.R16": "Oitavas", "round.QF": "Quartas", "round.SF": "Semifinais",
    "round.3P": "3º lugar", "round.F": "Final",
    slotWinner: "Vencedor M{match}", slotLoser: "Perdedor M{match}", slotSeed: "{key}",
    pathWinner: "Quem passar entre {a} e {b}", pathLoser: "Quem perder entre {a} e {b}",
    pathWinnerRound: "Quem passar no jogo {title} ({round})", pathLoserRound: "Quem perder o jogo {title} ({round})",
    matchTitle: "Jogo {match}",
    goalsFor: "Gols de {team} (jogo {match})",
    pickAdvance: "{team} avança (jogo {match})",
    autoAdvance: "{team} avança pelo placar.",
    penAdvance: "Empate: {team} avança nos pênaltis.",
    tieNote: "Empate: toque em quem avança nos pênaltis.",
    needScore: "Falta o placar.",
    needAdvance: "Escolha quem avança.",
    waiting: "Aguardando jogos anteriores.",
    dormant: "Seu palpite volta a valer quando os jogos anteriores forem preenchidos.",
    cleared: "Palpite removido: {team} não está mais neste jogo.",
    review: "Adversário mudou ({from} → {to}). Confira o placar.",
    reviewGeneric: "Adversário mudou. Confira o placar.",
    reviewOk: "OK, conferido",
    scoreCleared: "Placar apagado: ele indicava o outro time. Informe o novo placar.",
    announceCleared: "{n} palpite(s) seguinte(s) removido(s): {list}.",
    announceReview: "{n} palpite(s) com adversário novo: {list}.",
    prevRound: "← Fase anterior", nextRound: "Próxima fase →",
    roundsNav: "Fases do mata-mata",
    viewList: "Ver em lista", viewTree: "Ver chave",
    champion: "Campeã", progress: "{done}/{total} jogos completos",
  };

  function fmt(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (_, k) { return vars && vars[k] != null ? vars[k] : ""; });
  }
  // Last mobile view chosen with the "Ver em lista" / "Ver chave" switch. Module-level on purpose:
  // the apps remount brackets (new seeds, ranking details) and a new mount must not silently flip
  // back to the default within the same page session; each mount keeps its own `view` afterwards.
  // Never persisted (no storage here).
  var mobileView = "tree";
  function reducedMotion() {
    return !!(typeof self !== "undefined" && self.matchMedia && self.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function el(tag, cls, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  /**
   * mount(container, options) -> controller
   * options: {
   *   def,                 // BolaoBracket.defineBracket(...) result (required)
   *   seeds,               // {seedKey: team}
   *   picks,               // {matchId: pick}
   *   mode,                // "score" (default) | "winner"
   *   readOnly,            // boolean
   *   t,                   // (key, vars) -> string | undefined  (falls back to DEFAULT_LABELS)
   *   teamLabel,           // (team) -> display name (default: identity)
   *   flag,                // (team) -> emoji/text prefix (default: "")
   *   seedLabel,           // (seedKey) -> placeholder text for an unknown seeded side
   *   seedShort,           // (seedKey) -> short seed text used inside path labels ("1º A")
   *   matchMeta,           // (matchId) -> short meta line ("10 jul · Fortaleza")
   *   annotate,            // (matchId, resolvedMatch) -> extra line (e.g. points), read-only views
   *   stackWith,           // {roundId: hostRoundId}  e.g. {"3P": "F"}
   *   breakpoint,          // px, default 900
   *   showProgress,        // render the "{done}/{total}" line (default true)
   *   idPrefix,            // unique DOM id prefix (default "bkt")
   *   onChange,            // (picks, changes) -> void
   * }
   */
  function mount(container, options) {
    if (!Core) throw new Error("bracket_view: load bracket_core.js first");
    var o = Object.assign({ mode: "score", readOnly: false, breakpoint: 900, idPrefix: "bkt", stackWith: {}, showProgress: true }, options || {});
    var def = o.def, seeds = o.seeds || {}, picks = Object.assign({}, o.picks || {});
    var flash = {}; // matchId -> {type, text}
    var activeRound = 0;
    var view = mobileView;   // "tree" | "list" (mobile only); new mounts start from the last choice
    var L = function (k, v) {
      var s = o.t ? o.t(k, v) : undefined;
      return fmt(s != null && s !== k ? s : (DEFAULT_LABELS[k] != null ? DEFAULT_LABELS[k] : k), v);
    };
    var teamName = function (t) { return o.teamLabel ? o.teamLabel(t) : t; };
    var flagOf = function (t) { return o.flag ? (o.flag(t) || "") : ""; };

    // first pass: reconcile what we were given (legacy picks / changed seeds)
    picks = Core.reconcile(def, seeds, picks, { mode: o.mode }).picks;

    var rootEl = el("div", "bkt", { "data-mode": o.mode });
    if (o.readOnly) rootEl.classList.add("is-readonly");
    var status = el("div", "bkt-status", { role: "status", "aria-live": "polite" });
    var progress = el("div", "bkt-progress muted");
    if (!o.showProgress) progress.hidden = true;
    var tabs = el("div", "bkt-tabs", { role: "tablist", "aria-label": L("roundsNav") });
    var tree = el("div", "bkt-tree", { id: o.idPrefix + "-tree" });
    // mobile bar: round pills (tablist in the list view, toolbar in the tree view) + view switch
    var mnav = el("div", "bkt-mnav");
    var viewBtn = el("button", "secondary bkt-viewtoggle", { type: "button", "aria-controls": o.idPrefix + "-tree" });
    viewBtn.addEventListener("click", function () {
      view = mobileView = view === "list" ? "tree" : "list";
      setActive(activeRound, false);
      if (view === "tree") scrollToColumn(activeRound, false);
    });
    mnav.appendChild(tabs); mnav.appendChild(viewBtn);
    rootEl.appendChild(status); rootEl.appendChild(progress); rootEl.appendChild(mnav); rootEl.appendChild(tree);

    // columns: rounds that are not stacked into another
    var columns = def.rounds.filter(function (r) { return !o.stackWith[r.id]; });
    var cards = {};
    var panels = [], tabBtns = [];

    columns.forEach(function (r, ci) {
      var pid = o.idPrefix + "-panel-" + r.id, tid = o.idPrefix + "-tab-" + r.id;
      var tab = el("button", "bkt-tab", { type: "button", role: "tab", id: tid, "aria-controls": pid, tabindex: ci === 0 ? "0" : "-1" });
      tab.textContent = L("round." + r.id) || r.label;
      tab.addEventListener("click", function () {
        if (isTreeMobile()) { setActive(ci, false); scrollToColumn(ci, true); } else setActive(ci, true);
      });
      tab.addEventListener("keydown", onTabKey);
      tabs.appendChild(tab); tabBtns.push(tab);

      var col = el("section", "bkt-col", { role: "tabpanel", id: pid, "aria-labelledby": tid, "data-round": r.id });
      var h = el("h3", "bkt-col__title"); h.textContent = L("round." + r.id) || r.label;
      col.appendChild(h);
      var body = el("div", "bkt-col__body");
      col.appendChild(body);
      // group consecutive matches that feed the same next match into a connector pair
      var ids = r.matches, i = 0;
      while (i < ids.length) {
        var nxt = feedTarget(ids[i]);
        if (i + 1 < ids.length && nxt && nxt === feedTarget(ids[i + 1]) && ci < columns.length - 1) {
          var pair = el("div", "bkt-pair");
          pair.appendChild(slot(ids[i])); pair.appendChild(slot(ids[i + 1]));
          body.appendChild(pair); i += 2;
        } else { body.appendChild(slot(ids[i])); i += 1; }
      }
      def.rounds.filter(function (x) { return o.stackWith[x.id] === r.id; }).forEach(function (x) {
        var sh = el("h3", "bkt-col__title bkt-col__title--stacked"); sh.textContent = L("round." + x.id) || x.label;
        body.appendChild(sh);
        x.matches.forEach(function (id) { body.appendChild(slot(id, true)); });
      });
      if (ci > 0) col.classList.add("has-inbound");
      var nav = el("div", "bkt-col__nav");
      if (ci > 0) nav.appendChild(navBtn(L("prevRound"), ci - 1));
      if (ci < columns.length - 1) nav.appendChild(navBtn(L("nextRound"), ci + 1));
      col.appendChild(nav);
      tree.appendChild(col); panels.push(col);
    });

    function roundName(rid) {
      var r = def.rounds.filter(function (x) { return x.id === rid; })[0];
      return L("round." + rid) || (r && r.label) || rid;
    }
    function navBtn(text, target) {
      var b = el("button", "secondary small-btn bkt-nav", { type: "button" });
      b.textContent = text;
      b.addEventListener("click", function () { setActive(target, true); tabBtns[target].focus(); });
      return b;
    }
    function feedTarget(id) {
      var f = (def.feeds[id] || []).filter(function (x) { return x.kind === "winner"; })[0];
      return f ? f.match : null;
    }

    function slot(id, stacked) {
      var wrap = el("div", "bkt-slot" + (stacked ? " bkt-slot--stacked" : ""));
      var card = buildCard(id);
      wrap.appendChild(card.root);
      cards[id] = card;
      return wrap;
    }

    function buildCard(id) {
      var titleId = o.idPrefix + "-m" + id + "-title";
      var art = el("article", "bkt-match match-card", { "data-match": id, "aria-labelledby": titleId });
      var head = el("div", "bkt-match__head match-head");
      var badge = el("span", "match-badge", { id: titleId }); badge.textContent = L("matchTitle", { match: id });
      // Round name repeated on the card: shown only in the mobile tree, where a tall tree scrolls the
      // column title out of view. aria-hidden: the column (section) already names the round.
      var rnd = el("span", "bkt-match__round", { "aria-hidden": "true" }); rnd.textContent = roundName(def.matches[id].round);
      var meta = el("span", "bkt-match__meta phase"); meta.textContent = o.matchMeta ? (o.matchMeta(id) || "") : "";
      head.appendChild(badge); head.appendChild(rnd); head.appendChild(meta); art.appendChild(head);
      var sides = {};
      ["A", "B"].forEach(function (side) {
        var row = el("div", "bkt-team", { "data-side": side });
        var btn = el("button", "bkt-pick", { type: "button", "aria-pressed": "false", "data-side": side });
        var fl = el("span", "bkt-pick__flag", { "aria-hidden": "true" });
        var nm = el("span", "bkt-pick__name");
        btn.appendChild(fl); btn.appendChild(nm);
        btn.addEventListener("click", function () { onPickSide(id, side); });
        row.appendChild(btn);
        var inp = null;
        if (o.mode === "score") {
          inp = el("input", "bkt-goals", { type: "number", min: "0", max: "20", step: "1", inputmode: "numeric", autocomplete: "off", "data-side": side });
          inp.addEventListener("input", function () { onGoals(id, side, inp.value); });
          row.appendChild(inp);
        }
        art.appendChild(row);
        sides[side] = { row: row, btn: btn, flag: fl, name: nm, input: inp };
      });
      var note = el("p", "bkt-note auto-note");
      art.appendChild(note);
      var extra = el("p", "bkt-annot muted");
      art.appendChild(extra);
      var ok = el("button", "secondary small-btn bkt-review-ok hidden", { type: "button" });
      ok.textContent = L("reviewOk");
      ok.addEventListener("click", function () {
        picks = Core.acknowledge(picks, id);
        delete flash[id];
        emit([]); update();
      });
      art.appendChild(ok);
      return { root: art, sides: sides, note: note, extra: extra, ok: ok };
    }

    /* ── edits ── */
    function commit(id, patch, extraNote) {
      var r = Core.applyPick(def, seeds, picks, id, patch, { mode: o.mode });
      picks = r.picks;
      delete flash[id];
      if (extraNote) flash[id] = { type: "info", text: extraNote };
      var cleared = [], reviewed = [];
      r.changes.forEach(function (c) {
        if (c.type === "cleared") {
          cleared.push(c.match);
          flash[c.match] = { type: "cleared", text: L("cleared", { team: c.team ? teamName(c.team) : "?" }) };
        } else {
          reviewed.push(c.match);
          flash[c.match] = { type: "review", text: L("review", { from: teamName(c.from), to: teamName(c.to) }) };
        }
      });
      var msg = [];
      if (cleared.length) msg.push(L("announceCleared", { n: cleared.length, list: cleared.map(function (m) { return "M" + m; }).join(", ") }));
      if (reviewed.length) msg.push(L("announceReview", { n: reviewed.length, list: reviewed.map(function (m) { return "M" + m; }).join(", ") }));
      status.textContent = msg.join(" ");
      update();
      emit(r.changes);
    }
    function onPickSide(id, side) {
      if (o.readOnly) return;
      var p = picks[id] || {};
      var a = Core.parseScore(p.goalsA), b = Core.parseScore(p.goalsB);
      if (a !== null && b !== null && a !== b && (a > b ? "A" : "B") !== side) {
        // The score says the other team advances: drop the score rather than contradict it.
        commit(id, { advanceSide: side, goalsA: null, goalsB: null }, L("scoreCleared"));
        return;
      }
      commit(id, { advanceSide: side });
    }
    function onGoals(id, side, value) {
      if (o.readOnly) return;
      var patch = {};
      patch["goals" + side] = value === "" ? null : value;
      var p = Object.assign({}, picks[id] || {}, patch);
      var a = Core.parseScore(p.goalsA), b = Core.parseScore(p.goalsB);
      // A draw keeps a previously chosen side (penalties); a decisive score is applied by applyPick.
      if (a !== null && b !== null && a === b) patch.advanceSide = p.advanceSide || null;
      commit(id, patch);
    }
    function emit(changes) { if (o.onChange) o.onChange(Object.assign({}, picks), changes); }

    /* ── render ── */
    function update() {
      var res = Core.resolve(def, seeds, picks, { mode: o.mode });
      lastRes = res;
      progress.textContent = L("progress", { done: res.progress.done, total: res.progress.total });
      Object.keys(cards).forEach(function (id) { paintCard(id, res.matches[id]); });
    }
    // D1 (revamp fase 2): antes de o time existir, o lado mostra o CAMINHO em linguagem natural —
    // "Quem passar entre Brasil e Japão" (times do jogo de origem já conhecidos neste bracket),
    // "Quem passar entre 1º A e 2º B" (jogo de origem entre sementes) ou, mais
    // fundo, "Quem passar no jogo M57 (Quartas)". Nunca "Vencedor M49" cru.
    var lastRes = null;
    function seedText(sl) { return o.seedLabel ? o.seedLabel(sl.key) : L("slotSeed", { key: sl.key }); }
    function placeholder(sl) {
      if (sl.kind !== "winner" && sl.kind !== "loser") return seedText(sl);
      var win = sl.kind === "winner", src = def.matches[sl.match];
      var rs = lastRes && lastRes.matches ? lastRes.matches[sl.match] : null;
      var side = function (k) {
        var team = rs && rs["team" + k];
        if (team) return teamName(team);
        var ss = src && src["slot" + k];
        return ss && ss.kind === "seed" ? (o.seedShort ? o.seedShort(ss.key) : seedText(ss)) : null;
      };
      var a = side("A"), b = side("B");
      if (a && b) return L(win ? "pathWinner" : "pathLoser", { a: a, b: b, match: sl.match });
      return L(win ? "pathWinnerRound" : "pathLoserRound", {
        title: L("matchTitle", { match: sl.match }), round: src ? L("round." + src.round) : "", match: sl.match });
    }
    function paintCard(id, rm) {
      var c = cards[id], m = def.matches[id], p = picks[id] || null;
      var known = !!(rm.teamA && rm.teamB);
      var decisive = false;
      if (p) { var a = Core.parseScore(p.goalsA), b = Core.parseScore(p.goalsB); decisive = a !== null && b !== null && a !== b; }
      ["A", "B"].forEach(function (side) {
        var s = c.sides[side], team = rm["team" + side];
        s.flag.textContent = team ? flagOf(team) : "";
        s.name.textContent = team ? teamName(team) : placeholder(m["slot" + side]);
        s.row.classList.toggle("is-tbd", !team);
        if (team) s.name.removeAttribute("title"); else s.name.setAttribute("title", s.name.textContent);
        var chosen = !!(rm.side === side);
        s.btn.setAttribute("aria-pressed", chosen ? "true" : "false");
        s.row.classList.toggle("is-winner", chosen);
        s.row.classList.toggle("is-loser", !!rm.side && !chosen);
        s.btn.disabled = o.readOnly || !known;
        s.btn.setAttribute("aria-label", team ? L("pickAdvance", { team: teamName(team), match: id }) : s.name.textContent);
        if (s.input) {
          var v = p && p["goals" + side] != null ? String(p["goals" + side]) : "";
          if (document.activeElement !== s.input || s.input.value === "" && v !== "") s.input.value = v;
          s.input.disabled = o.readOnly || !known;
          s.input.setAttribute("aria-label", L("goalsFor", { team: team ? teamName(team) : s.name.textContent, match: id }));
        }
      });
      var f = flash[id];
      var cls = "bkt-match match-card";
      if (!known) cls += " is-waiting";
      if (rm.complete) cls += " is-complete";
      if (f) cls += " is-" + f.type;
      if (p && p.review) cls += " is-review";
      c.root.className = cls;
      var note = "";
      if (f) note = f.text;
      else if (p && p.review) note = L("reviewGeneric");
      else if (!known) note = p ? L("dormant") : L("waiting");
      else if (!o.readOnly) {
        var code = Core.validatePick(p, o.mode);
        var adv = teamName(rm.side === "A" ? rm.teamA : rm.teamB);
        if (code === null) note = decisive ? L("autoAdvance", { team: adv }) : (o.mode === "score" ? L("penAdvance", { team: adv }) : "");
        else if (code === "tieNeedsAdvance") note = L("tieNote");
        else if (code === "missingScore" && p && p.advanceSide) note = L("needScore");
        else if (code === "missingWinner") note = L("needAdvance");
      }
      c.note.textContent = note;
      c.ok.classList.toggle("hidden", !(p && p.review) || o.readOnly);
      c.extra.textContent = o.annotate ? (o.annotate(id, rm) || "") : "";
    }

    /* ── responsive: mobile tree (default) or one round at a time (list view) ── */
    var mq = root.matchMedia ? root.matchMedia("(max-width: " + o.breakpoint + "px)") : null;
    function isMobile() { return !!(mq && mq.matches); }
    // A one-column bracket has nothing to navigate: it is always shown whole, without the bar.
    function isListMobile() { return isMobile() && view === "list" && columns.length > 1; }
    function isTreeMobile() { return isMobile() && !isListMobile(); }
    function setActive(i, user) {
      activeRound = Math.max(0, Math.min(columns.length - 1, i));
      var mobile = isMobile(), list = isListMobile(), mtree = mobile && !list;
      tabBtns.forEach(function (b, k) {
        var on = k === activeRound;
        b.tabIndex = on ? 0 : -1;
        if (mtree) {
          // tree view: every round is on screen, so these are not tabs but a toolbar of jump
          // buttons; aria-current marks the round in view.
          b.removeAttribute("role"); b.removeAttribute("aria-selected");
          if (on) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
        } else {
          b.setAttribute("role", "tab"); b.removeAttribute("aria-current");
          b.setAttribute("aria-selected", on ? "true" : "false");
        }
      });
      rootEl.classList.toggle("is-mobile", mobile);
      rootEl.classList.toggle("is-list", list);
      rootEl.classList.toggle("is-mtree", mtree);
      tabs.setAttribute("role", mtree ? "toolbar" : "tablist");
      tabs.hidden = !mobile;
      mnav.hidden = !mobile || columns.length < 2;
      viewBtn.textContent = list ? L("viewTree") : L("viewList");
      panels.forEach(function (pnl, k) {
        pnl.hidden = list && k !== activeRound;
        if (list) pnl.setAttribute("role", "tabpanel"); else pnl.removeAttribute("role");
      });
      if (user && list && rootEl.scrollIntoView) tabs.scrollIntoView({ block: "nearest" });
    }
    // Tree view: bring column i into the component's own scroller (never the page sideways).
    function scrollToColumn(i, user) {
      var col = panels[i];
      if (!col || !isTreeMobile()) return;
      var behavior = user && !reducedMotion() ? "smooth" : "auto";
      var left = col.getBoundingClientRect().left - tree.getBoundingClientRect().left + tree.scrollLeft;
      if (tree.scrollTo) tree.scrollTo({ left: left, behavior: behavior }); else tree.scrollLeft = left;
      if (!user) return;
      // Later rounds sit centred between their feeders, far below the column title. If the round's
      // first match is not fully on screen, bring it up to where the bar was: the bar was just
      // tapped, so that spot is on screen and below any sticky app header.
      var first = col.querySelector(".bkt-match");
      if (first && root.innerHeight && root.scrollBy) {
        var r = first.getBoundingClientRect(), anchor = mnav.getBoundingClientRect().top;
        if (r.bottom > root.innerHeight || r.top < anchor) root.scrollBy({ top: r.top - anchor, behavior: behavior });
      }
    }
    // Tree view: the pill follows the round the participant scrolled to.
    var scrollRaf = 0;
    function syncFromScroll() {
      scrollRaf = 0;
      if (!isTreeMobile()) return;
      var max = tree.scrollWidth - tree.clientWidth;
      if (max <= 2) return;
      var base = tree.getBoundingClientRect().left, x = tree.scrollLeft, best = 0, bestD = Infinity;
      if (x >= max - 2) best = columns.length - 1;
      else panels.forEach(function (pnl, k) {
        var d = Math.abs(pnl.getBoundingClientRect().left - base);
        if (d < bestD) { bestD = d; best = k; }
      });
      if (best !== activeRound) setActive(best, false);
    }
    tree.addEventListener("scroll", function () {
      if (!scrollRaf) scrollRaf = (root.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(syncFromScroll);
    }, { passive: true });
    function onTabKey(e) {
      var k = e.key, i = activeRound;
      if (k === "ArrowRight") i++; else if (k === "ArrowLeft") i--;
      else if (k === "Home") i = 0; else if (k === "End") i = columns.length - 1;
      else return;
      e.preventDefault();
      if (isTreeMobile()) { setActive(i, false); scrollToColumn(activeRound, true); } else setActive(i, true);
      tabBtns[activeRound].focus();
    }
    if (mq) {
      var onMq = function () { setActive(activeRound, false); if (isTreeMobile()) scrollToColumn(activeRound, false); };
      if (mq.addEventListener) mq.addEventListener("change", onMq); else if (mq.addListener) mq.addListener(onMq);
    }
    var touchX = null, touchY = null;
    tree.addEventListener("touchstart", function (e) {
      if (!isListMobile() || e.touches.length !== 1) return;
      touchX = e.touches[0].clientX; touchY = e.touches[0].clientY;
    }, { passive: true });
    tree.addEventListener("touchend", function (e) {
      if (touchX === null || !e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
      touchX = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) setActive(activeRound + (dx < 0 ? 1 : -1), true);
    }, { passive: true });

    container.textContent = "";
    container.appendChild(rootEl);
    setActive(0, false);
    update();

    return {
      getPicks: function () { return Object.assign({}, picks); },
      setPicks: function (next) { picks = Core.reconcile(def, seeds, next || {}, { mode: o.mode }).picks; flash = {}; status.textContent = ""; update(); },
      setSeeds: function (next) {
        seeds = next || {};
        var r = Core.reconcile(def, seeds, picks, { mode: o.mode });
        picks = r.picks;
        r.changes.forEach(function (c) {
          flash[c.match] = c.type === "cleared"
            ? { type: "cleared", text: L("cleared", { team: c.team ? teamName(c.team) : "?" }) }
            : { type: "review", text: L("review", { from: teamName(c.from), to: teamName(c.to) }) };
        });
        var n = r.changes.filter(function (c) { return c.type === "cleared"; }).map(function (c) { return "M" + c.match; });
        status.textContent = n.length ? L("announceCleared", { n: n.length, list: n.join(", ") }) : "";
        update();
        if (r.changes.length) emit(r.changes);
        return r.changes;
      },
      setReadOnly: function (v) { o.readOnly = !!v; rootEl.classList.toggle("is-readonly", o.readOnly); update(); },
      relabel: function () {
        tabBtns.forEach(function (b, i) { b.textContent = L("round." + columns[i].id) || columns[i].label; });
        panels.forEach(function (pnl, i) { pnl.querySelector(".bkt-col__title").textContent = L("round." + columns[i].id) || columns[i].label; });
        tabs.setAttribute("aria-label", L("roundsNav"));
        viewBtn.textContent = isListMobile() ? L("viewTree") : L("viewList");
        Object.keys(cards).forEach(function (id) {
          cards[id].root.querySelector(".match-badge").textContent = L("matchTitle", { match: id });
          cards[id].root.querySelector(".bkt-match__round").textContent = roundName(def.matches[id].round);
          cards[id].ok.textContent = L("reviewOk");
          cards[id].root.querySelector(".bkt-match__meta").textContent = o.matchMeta ? (o.matchMeta(id) || "") : "";
        });
        update();
      },
      showRound: function (roundId) {
        var i = columns.findIndex(function (c) { return c.id === roundId; });
        if (i < 0) return;
        if (isTreeMobile()) { setActive(i, false); scrollToColumn(i, true); } else setActive(i, true);
      },
      resolve: function () { return Core.resolve(def, seeds, picks, { mode: o.mode }); },
      element: rootEl,
      destroy: function () { container.textContent = ""; },
    };
  }

  root.BolaoBracketView = { mount: mount, DEFAULT_LABELS: DEFAULT_LABELS, VERSION: "1.1.0" };
})(typeof self !== "undefined" ? self : this);
