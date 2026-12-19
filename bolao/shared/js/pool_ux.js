/**
 * pool_ux.js — componentes de UX comuns aos apps 2027 (revamp de 2026-12, docs/bolao/REVAMP.md).
 *
 * Responde na tela as dúvidas que o grupo fazia ao organizador (catálogo A–K do revamp): status e
 * prazo absoluto, frescor dos dados e versão nova, por que X pontos, desempate, prêmio ao vivo,
 * distribuição dos palpites, aviso de entrada duplicada, erro de gravação apontando o campo,
 * assistente de edição e o reenvio do comprovante.
 *
 * Regras deste módulo:
 *   - NÃO pontua nem ordena nada. Recebe o que o motor de cada app já calculou (perMatch, ranking,
 *     pote) e só explica/mostra. "Por que X pontos" confere a soma das linhas com o `pts` do motor
 *     e, se não bater, mostra só o total: nunca inventa um motivo.
 *   - Textos próprios em pt-BR, es e en-US (mesmo fallback dos apps: pt-BR).
 *   - Sem rede, exceto `watchVersion`, que relê a PRÓPRIA página (mesma origem: cabe no
 *     `connect-src 'self'` dos apps).
 *   - Script clássico, sem build, exposto em `window.BOLAO_UX` (e em `globalThis` no Node, para
 *     bolao/shared/scripts/test_pool_ux.mjs). Os apps de 2026 NÃO carregam este arquivo.
 */
(function (root) {
  "use strict";

  var STR = {
    "pt-BR": {
      tbl_sa6: "acertos no SA6", tbl_g4: "G4 na posição exata", tbl_z4: "Z4 na posição exata", tbl_exact: "placares exatos", tbl_r16: "classificadas às oitavas", tbl_champion: "acerto do campeão", tbl_runnerUp: "acerto do vice",
      dist_btn: "Palpites do grupo ({n})", ev_opening: "antes do jogo de abertura", ev_first: "1h antes do 1º jogo da fase",
      st_soon: "Em breve", st_open: "Inscrições abertas", st_closing: "Fecha em {left}", st_closed: "Fechado",
      st_live: "Em andamento", st_final: "Encerrado", st_preview: "Prévia",
      dl_closes: "Fecha {when} ET", dl_closed: "Fechou {when} ET", dl_event: "({event})",
      dl_local: "No seu fuso ({tz}): {when}", dl_none: "Prazo a definir: ele sai com o calendário oficial.",
      cd_days: "{d}d {h}h {m}min", cd_hours: "{h}h {m}min", cd_min: "{m} min", cd_lt1: "menos de 1 min",
      fr_ago: "Atualizado há {ago}", fr_now: "Atualizado agora", fr_next: "próxima atualização ~{at}",
      fr_none: "Sem resultados ainda: a competição não começou.", fr_source: "fonte: {src}",
      ago_min: "{n} min", ago_h: "{n} h", ago_d: "{n} d",
      upd_text: "Nova versão disponível.", upd_btn: "Toque para atualizar",
      why_exact: "{p}: placar exato", why_result: "{p}: resultado certo (placar não exato)",
      why_result_add: "+{p}: resultado certo", why_goals: "+{p}: acertou os gols de {team}",
      why_goals_first: "{p}: acertou os gols de {team}",
      why_adv: "+{p}: acertou que {team} se classificou", why_adv_first: "{p}: acertou que {team} se classificou",
      why_zero: "0: errou o resultado e os gols", why_excl: "As categorias de placar não somam.",
      why_total: "{p} pontos neste jogo", why_title: "Por que estes pontos, jogo a jogo",
      tb_by: "Desempatado de {other} por {crit} ({a} × {b})",
      tb_all: "Empatado com {other} em todos os critérios: dividem o prêmio das posições",
      pz_title: "Prêmio ao vivo", pz_total: "Total arrecadado", pz_entries: "{paid} de {n} entradas pagas · US$ {fee} cada",
      pz_place: "{n}º lugar · {pct}", pz_rule: "Regra {a}/{b}/{c} do total pago. Empatados dividem a soma das posições.",
      pz_empty: "Ainda sem entradas pagas: o prêmio aparece aqui quando a primeira for confirmada.",
      dist_title: "Palpites do grupo", dist_a: "{team} vence: {n}", dist_d: "Empate: {n}", dist_b: "{team} vence: {n}",
      dist_top: "Mais comuns: {list}", dist_closed_only: "A distribuição aparece quando os palpites fecham.",
      dist_none: "Nenhum palpite para este jogo.",
      ps_alive: "vivo", ps_out: "eliminado", ps_won: "garantido",
      ps_champ: "Seu campeão", ps_vice: "Seu vice", max_line: "Máximo possível: {max} · em jogo: {left}",
      dup_text: "Este e-mail já tem {n} entrada(s): {list}. Quer editar uma delas ou criar mais uma (mais US$ {fee})?",
      dup_edit: "Editar a existente", dup_new: "Criar mais uma", dup_cancel: "Cancelar",
      err_title: "Não deu para salvar", err_field: "Confira o campo destacado.",
      wz_1: "Código", wz_2: "Carregar", wz_3: "Revisar e editar", wz_4: "Salvar",
      wz_code: "Código do comprovante", wz_load: "Carregar", wz_locked: "Para editar, digite o código e toque em Carregar. O formulário fica bloqueado até lá.",
      wz_notfound: "Nenhuma entrada com o código {code}. Confira no e-mail do comprovante.",
      wz_loaded: "Entrada {name} carregada. Revise, edite e salve.", wz_saved: "Salvo às {time}.",
      wz_title: "Editar uma entrada existente",
      rs_title: "Perdeu o código do comprovante?", rs_email: "Seu e-mail", rs_btn: "Reenviar meu comprovante",
      rs_text: "O site reenvia os códigos só para o e-mail já cadastrado e nunca mostra o código na tela.",
      rs_off: "Ainda não disponível: o reenvio automático depende do servidor do bolão, que entra na publicação. Enquanto isso, procure por “Comprovante” no seu e-mail.",
      how_title: "O que você vai palpitar", how_multi: "Quantas entradas quiser, US$ {fee} cada.",
      how_prize: "Prêmio 70/20/10 do total pago.",
      ko_note: "Placar = {basis}. Pênaltis nunca entram no placar: só decidem quem passa.",
      ko_basis_pending: "90 min (se a prorrogação conta ainda depende do regulamento 2027)",
      ko_basis_et: "90 min + prorrogação", ko_basis_90: "90 min",
      ko_note_90: "Vale o placar dos 90 minutos (tempo normal com acréscimos). Prorrogação e pênaltis não entram no placar: só decidem quem passa.",
      ex_title: "Exemplos de pontuação no mata-mata", ex_pick: "Seu palpite", ex_real: "Placar em 90 min", ex_pts: "Pontos",
      ex_why: "Por quê", ex_after: "{a}×{b} na prorrogação", ex_pens: "{team} nos pênaltis", ex_adv: "{team} passa",
      ex_note: "Os pontos de cada linha saem do mesmo cálculo que pontua o ranking.",
      ex_ta: "Time A", ex_tb: "Time B", ex_pen: "{a}×{b}, {team} nos pênaltis",
      pay_title: "Como pagar", pay_copy: "Copiar", pay_copied: "Copiado: {v}", pay_copy_fail: "Não deu para copiar. Selecione e copie: {v}",
      pay_open: "Abrir {m}", pay_pix_none: "Chave Pix: peça ao organizador (ela não fica publicada no site).",
      c3_owner: "Precisa corrigir um palpite já salvo? Fale com o organizador: neste bolão, as correções são feitas só por ele.",
      sim_note: "Placares preenchidos pela simulação. Confira e ajuste antes de salvar: eles só valem depois que você salva.",
      rs_ok: "Pedido recebido. Se este e-mail tiver entrada neste bolão, o comprovante vai para o endereço cadastrado. Confira a caixa de entrada e o spam daqui a alguns minutos.",
      rs_bad: "Digite um e-mail válido.", rs_fail: "Não deu para pedir o reenvio agora. Tente de novo mais tarde ou fale com o organizador.",
      rs_busy: "Enviando pedido…",
      sim_tag: "Simulação"
    },
    "es": {
      tbl_sa6: "aciertos en el SA6", tbl_g4: "G4 en la posición exacta", tbl_z4: "Z4 en la posición exacta", tbl_exact: "marcadores exactos", tbl_r16: "clasificadas a octavos", tbl_champion: "acierto del campeón", tbl_runnerUp: "acierto del subcampeón",
      dist_btn: "Pronósticos del grupo ({n})", ev_opening: "antes del partido inaugural", ev_first: "1h antes del 1er partido de la fase",
      st_soon: "Próximamente", st_open: "Inscripciones abiertas", st_closing: "Cierra en {left}", st_closed: "Cerrado",
      st_live: "En curso", st_final: "Finalizado", st_preview: "Vista previa",
      dl_closes: "Cierra {when} ET", dl_closed: "Cerró {when} ET", dl_event: "({event})",
      dl_local: "En tu zona ({tz}): {when}", dl_none: "Plazo por definir: sale con el calendario oficial.",
      cd_days: "{d}d {h}h {m}min", cd_hours: "{h}h {m}min", cd_min: "{m} min", cd_lt1: "menos de 1 min",
      fr_ago: "Actualizado hace {ago}", fr_now: "Actualizado ahora", fr_next: "próxima actualización ~{at}",
      fr_none: "Aún sin resultados: la competición no empezó.", fr_source: "fuente: {src}",
      ago_min: "{n} min", ago_h: "{n} h", ago_d: "{n} d",
      upd_text: "Nueva versión disponible.", upd_btn: "Toca para actualizar",
      why_exact: "{p}: marcador exacto", why_result: "{p}: resultado correcto (marcador no exacto)",
      why_result_add: "+{p}: resultado correcto", why_goals: "+{p}: acertó los goles de {team}",
      why_goals_first: "{p}: acertó los goles de {team}",
      why_adv: "+{p}: acertó que {team} se clasificó", why_adv_first: "{p}: acertó que {team} se clasificó",
      why_zero: "0: falló el resultado y los goles", why_excl: "Las categorías de marcador no se suman.",
      why_total: "{p} puntos en este partido", why_title: "Por qué estos puntos, partido a partido",
      tb_by: "Desempatado de {other} por {crit} ({a} × {b})",
      tb_all: "Empatado con {other} en todos los criterios: dividen el premio de las posiciones",
      pz_title: "Premio en vivo", pz_total: "Total recaudado", pz_entries: "{paid} de {n} entradas pagadas · US$ {fee} cada una",
      pz_place: "{n}º lugar · {pct}", pz_rule: "Regla {a}/{b}/{c} del total pagado. Los empatados dividen la suma de las posiciones.",
      pz_empty: "Aún sin entradas pagadas: el premio aparece aquí cuando se confirme la primera.",
      dist_title: "Pronósticos del grupo", dist_a: "Gana {team}: {n}", dist_d: "Empate: {n}", dist_b: "Gana {team}: {n}",
      dist_top: "Más comunes: {list}", dist_closed_only: "La distribución aparece cuando cierran los pronósticos.",
      dist_none: "Ningún pronóstico para este partido.",
      ps_alive: "vivo", ps_out: "eliminado", ps_won: "asegurado",
      ps_champ: "Tu campeón", ps_vice: "Tu subcampeón", max_line: "Máximo posible: {max} · en juego: {left}",
      dup_text: "Este correo ya tiene {n} entrada(s): {list}. ¿Quieres editar una o crear otra (US$ {fee} más)?",
      dup_edit: "Editar la existente", dup_new: "Crear otra", dup_cancel: "Cancelar",
      err_title: "No se pudo guardar", err_field: "Revisa el campo resaltado.",
      wz_1: "Código", wz_2: "Cargar", wz_3: "Revisar y editar", wz_4: "Guardar",
      wz_code: "Código del comprobante", wz_load: "Cargar", wz_locked: "Para editar, escribe el código y toca Cargar. El formulario queda bloqueado hasta entonces.",
      wz_notfound: "Ninguna entrada con el código {code}. Revisa el correo del comprobante.",
      wz_loaded: "Entrada {name} cargada. Revisa, edita y guarda.", wz_saved: "Guardado a las {time}.",
      wz_title: "Editar una entrada existente",
      rs_title: "¿Perdiste el código del comprobante?", rs_email: "Tu correo", rs_btn: "Reenviar mi comprobante",
      rs_text: "El sitio reenvía los códigos solo al correo ya registrado y nunca muestra el código en pantalla.",
      rs_off: "Aún no disponible: el reenvío automático depende del servidor del bolão, que llega con la publicación. Mientras tanto, busca “Comprovante” en tu correo.",
      how_title: "Qué vas a pronosticar", how_multi: "Todas las entradas que quieras, US$ {fee} cada una.",
      how_prize: "Premio 70/20/10 del total pagado.",
      ko_note: "Marcador = {basis}. Los penales nunca entran en el marcador: solo deciden quién pasa.",
      ko_basis_pending: "90 min (si cuenta la prórroga aún depende del reglamento 2027)",
      ko_basis_et: "90 min + prórroga", ko_basis_90: "90 min",
      ko_note_90: "Vale el marcador de los 90 minutos (tiempo reglamentario con descuento). La prórroga y los penales no entran en el marcador: solo deciden quién pasa.",
      ex_title: "Ejemplos de puntuación en eliminatorias", ex_pick: "Tu pronóstico", ex_real: "Marcador a los 90 min", ex_pts: "Puntos",
      ex_why: "Por qué", ex_after: "{a}×{b} en la prórroga", ex_pens: "{team} en los penales", ex_adv: "{team} pasa",
      ex_note: "Los puntos de cada fila salen del mismo cálculo que puntúa el ranking.",
      ex_ta: "Equipo A", ex_tb: "Equipo B", ex_pen: "{a}×{b}, {team} en los penales",
      pay_title: "Cómo pagar", pay_copy: "Copiar", pay_copied: "Copiado: {v}", pay_copy_fail: "No se pudo copiar. Selecciona y copia: {v}",
      pay_open: "Abrir {m}", pay_pix_none: "Clave Pix: pídela al organizador (no se publica en el sitio).",
      c3_owner: "¿Necesitas corregir un pronóstico ya guardado? Habla con el organizador: en este bolão, las correcciones las hace solo él.",
      sim_note: "Marcadores completados por la simulación. Revísalos y ajústalos antes de guardar: solo valen después de guardar.",
      rs_ok: "Pedido recibido. Si este correo tiene entrada en este bolão, el comprobante va a la dirección registrada. Revisa la bandeja de entrada y el spam en unos minutos.",
      rs_bad: "Escribe un correo válido.", rs_fail: "No se pudo pedir el reenvío ahora. Inténtalo más tarde o habla con el organizador.",
      rs_busy: "Enviando pedido…",
      sim_tag: "Simulación"
    },
    "en-US": {
      tbl_sa6: "SA6 hits", tbl_g4: "G4 in the exact position", tbl_z4: "Z4 in the exact position", tbl_exact: "exact scores", tbl_r16: "round-of-16 qualifiers", tbl_champion: "champion hit", tbl_runnerUp: "runner-up hit",
      dist_btn: "Group picks ({n})", ev_opening: "before the opening match", ev_first: "1h before the round's 1st match",
      st_soon: "Coming soon", st_open: "Entries open", st_closing: "Closes in {left}", st_closed: "Closed",
      st_live: "In progress", st_final: "Finished", st_preview: "Preview",
      dl_closes: "Closes {when} ET", dl_closed: "Closed {when} ET", dl_event: "({event})",
      dl_local: "Your time zone ({tz}): {when}", dl_none: "Deadline to be set: it comes with the official schedule.",
      cd_days: "{d}d {h}h {m}min", cd_hours: "{h}h {m}min", cd_min: "{m} min", cd_lt1: "under 1 min",
      fr_ago: "Updated {ago} ago", fr_now: "Updated just now", fr_next: "next update ~{at}",
      fr_none: "No results yet: the competition has not started.", fr_source: "source: {src}",
      ago_min: "{n} min", ago_h: "{n} h", ago_d: "{n} d",
      upd_text: "A new version is available.", upd_btn: "Tap to update",
      why_exact: "{p}: exact score", why_result: "{p}: right result (score not exact)",
      why_result_add: "+{p}: right result", why_goals: "+{p}: got {team}'s goals right",
      why_goals_first: "{p}: got {team}'s goals right",
      why_adv: "+{p}: picked {team} to advance", why_adv_first: "{p}: picked {team} to advance",
      why_zero: "0: missed the result and the goals", why_excl: "Score categories do not add up.",
      why_total: "{p} points in this match", why_title: "Why these points, match by match",
      tb_by: "Tie with {other} broken by {crit} ({a} × {b})",
      tb_all: "Tied with {other} on every criterion: they split the prize for those places",
      pz_title: "Live prize", pz_total: "Total collected", pz_entries: "{paid} of {n} entries paid · US$ {fee} each",
      pz_place: "{n} place · {pct}", pz_rule: "{a}/{b}/{c} rule on the paid total. Ties split the sum of the places.",
      pz_empty: "No paid entries yet: the prize shows up here once the first one is confirmed.",
      dist_title: "Group picks", dist_a: "{team} wins: {n}", dist_d: "Draw: {n}", dist_b: "{team} wins: {n}",
      dist_top: "Most common: {list}", dist_closed_only: "The breakdown shows up once picks close.",
      dist_none: "No picks for this match.",
      ps_alive: "alive", ps_out: "eliminated", ps_won: "secured",
      ps_champ: "Your champion", ps_vice: "Your runner-up", max_line: "Max possible: {max} · still in play: {left}",
      dup_text: "This e-mail already has {n} entry(ies): {list}. Edit one of them or create another one (US$ {fee} more)?",
      dup_edit: "Edit the existing one", dup_new: "Create another", dup_cancel: "Cancel",
      err_title: "Could not save", err_field: "Check the highlighted field.",
      wz_1: "Code", wz_2: "Load", wz_3: "Review and edit", wz_4: "Save",
      wz_code: "Receipt code", wz_load: "Load", wz_locked: "To edit, type the code and tap Load. The form stays locked until then.",
      wz_notfound: "No entry with code {code}. Check the receipt e-mail.",
      wz_loaded: "Entry {name} loaded. Review, edit and save.", wz_saved: "Saved at {time}.",
      wz_title: "Edit an existing entry",
      rs_title: "Lost your receipt code?", rs_email: "Your e-mail", rs_btn: "Resend my receipt",
      rs_text: "The site resends the codes only to the e-mail on file and never shows the code on screen.",
      rs_off: "Not available yet: automatic resend depends on the pool server, which comes with publication. Meanwhile, search your e-mail for “Comprovante”.",
      how_title: "What you will pick", how_multi: "As many entries as you want, US$ {fee} each.",
      how_prize: "70/20/10 prize split of the paid total.",
      ko_note: "Score = {basis}. Penalties never count in the score: they only decide who advances.",
      ko_basis_pending: "90 min (whether extra time counts still depends on the 2027 rules)",
      ko_basis_et: "90 min + extra time", ko_basis_90: "90 min",
      ko_note_90: "The 90-minute score counts (regular time plus stoppage time). Extra time and penalties do not count in the score: they only decide who advances.",
      ex_title: "Knockout scoring examples", ex_pick: "Your pick", ex_real: "Score at 90 min", ex_pts: "Points",
      ex_why: "Why", ex_after: "{a}×{b} after extra time", ex_pens: "{team} on penalties", ex_adv: "{team} advances",
      ex_note: "Each row's points come from the same calculation that scores the ranking.",
      ex_ta: "Team A", ex_tb: "Team B", ex_pen: "{a}×{b}, {team} on penalties",
      pay_title: "How to pay", pay_copy: "Copy", pay_copied: "Copied: {v}", pay_copy_fail: "Could not copy. Select and copy: {v}",
      pay_open: "Open {m}", pay_pix_none: "Pix key: ask the organizer (it is not published on the site).",
      c3_owner: "Need to fix a pick you already saved? Talk to the organizer: in this pool, only the organizer makes corrections.",
      sim_note: "Scores filled in by the simulation. Check and adjust them before saving: they only count once you save.",
      rs_ok: "Request received. If this e-mail has an entry in this pool, the receipt goes to the address on file. Check your inbox and spam folder in a few minutes.",
      rs_bad: "Type a valid e-mail.", rs_fail: "Could not request the resend right now. Try again later or talk to the organizer.",
      rs_busy: "Sending request…",
      sim_tag: "Simulation"
    }
  };
  var ORD_EN = { 1: "1st", 2: "2nd", 3: "3rd" };

  function norm(lang) { return STR[lang] ? lang : (String(lang || "").indexOf("es") === 0 ? "es" : (String(lang || "").indexOf("en") === 0 ? "en-US" : "pt-BR")); }
  function t(lang, key, vars) {
    var dict = STR[norm(lang)], s = dict[key];
    if (s == null) s = STR["pt-BR"][key];
    if (s == null) return key;
    return String(s).replace(/\{(\w+)\}/g, function (_m, k) { return vars && vars[k] != null ? String(vars[k]) : ""; });
  }
  var ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* ── A1: status ─────────────────────────────────────────────────────── */
  var DEFAULT_CLOSING_MS = 48 * 3600 * 1000;
  // Ordem de precedência: encerrado > em andamento > (sem prazo | antes de abrir) > fechado > fecha em > aberto.
  function status(o) {
    o = o || {};
    var now = o.nowMs != null ? o.nowMs : Date.now();
    if (o.finished) return "final";
    if (o.live) return "live";
    var cut = o.cutoffMs;
    if (typeof cut !== "number" || !isFinite(cut)) return "soon";
    if (typeof o.opensMs === "number" && isFinite(o.opensMs) && now < o.opensMs) return "soon";
    if (now >= cut || o.forceClosed) return o.started ? "live" : "closed";
    if (cut - now <= (o.closingSoonMs || DEFAULT_CLOSING_MS)) return "closing";
    return "open";
  }
  function countdown(leftMs, lang) {
    if (!(leftMs > 0)) return t(lang, "cd_lt1");
    var mins = Math.floor(leftMs / 60000);
    if (mins < 1) return t(lang, "cd_lt1");
    var d = Math.floor(mins / 1440), h = Math.floor(mins / 60) % 24, m = mins % 60;
    if (d > 0) return t(lang, "cd_days", { d: d, h: pad2(h), m: pad2(m) });
    if (h > 0) return t(lang, "cd_hours", { h: h, m: pad2(m) });
    return t(lang, "cd_min", { m: m });
  }
  function statusLabel(id, lang, o) {
    if (id === "closing") return t(lang, "st_closing", { left: countdown(o && o.leftMs, lang) });
    return t(lang, "st_" + id);
  }
  function badgeHtml(id, lang, o) {
    var cls = "ux-badge ux-badge--" + id + (o && o.preview ? " ux-badge--preview" : "");
    return '<span class="' + cls + '" data-ux-status="' + esc(id) + '">' + esc(statusLabel(id, lang, o)) + "</span>";
  }

  /* ── A2: prazo absoluto (ET + fuso do aparelho) ─────────────────────── */
  var ET = "America/New_York";
  function fmtAbs(ms, lang, tz) {
    var L = norm(lang);
    try {
      var parts = new Intl.DateTimeFormat(L, { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
      var g = {}; parts.forEach(function (p) { g[p.type] = p.value; });
      var wd = String(g.weekday || "").replace(/\.$/, "");
      var date = L === "en-US" ? g.month + "/" + g.day : g.day + "/" + g.month;
      return wd + " " + date + " " + g.hour + ":" + g.minute;
    } catch (_e) { return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC"; } // Intl sem o fuso: ISO ainda é inequívoco
  }
  function deviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_e) { return ""; } // ambiente sem Intl: sem linha local
  }
  function deadline(cutoffMs, lang, o) {
    o = o || {};
    if (typeof cutoffMs !== "number" || !isFinite(cutoffMs)) return { main: t(lang, "dl_none"), local: "" };
    var now = o.nowMs != null ? o.nowMs : Date.now();
    var key = now >= cutoffMs ? "dl_closed" : "dl_closes";
    var main = t(lang, key, { when: fmtAbs(cutoffMs, lang, ET) }) + (o.event ? " " + t(lang, "dl_event", { event: o.event }) : "");
    var tz = o.deviceTz != null ? o.deviceTz : deviceTz();
    var local = "";
    if (tz && tz !== ET) {
      var a = fmtAbs(cutoffMs, lang, tz);
      if (a !== fmtAbs(cutoffMs, lang, ET)) local = t(lang, "dl_local", { tz: tz.split("/").pop().replace(/_/g, " "), when: a });
    }
    return { main: main, local: local };
  }
  // Monta selo + prazo + contagem. `get()` é chamado a cada 30 s e devolve
  // {cutoffMs, finished, live, started, opensMs, preview, event, lang}.
  function mountStatus(host, get) {
    if (!host) return;
    function paint() {
      var o = get() || {}, lang = o.lang, now = Date.now();
      var id = status(Object.assign({ nowMs: now }, o));
      var left = typeof o.cutoffMs === "number" ? o.cutoffMs - now : NaN;
      var dl = deadline(o.cutoffMs, lang, { event: o.event, nowMs: now });
      var count = (id === "open" || id === "closing") ? '<div class="ux-status__count" aria-hidden="true">' + esc(countdown(left, lang)) + "</div>" : "";
      host.innerHTML = '<div class="ux-status"><div class="ux-status__row">' + badgeHtml(id, lang, { leftMs: left }) +
        (o.preview ? badgeHtml("preview", lang, { preview: true }) : "") +
        "</div>" + count + '<p class="ux-status__deadline">' + esc(dl.main) + "</p>" +
        (dl.local ? '<p class="ux-status__local">' + esc(dl.local) + "</p>" : "") + "</div>";
    }
    paint();
    if (host._uxTimer) root.clearInterval(host._uxTimer);
    host._uxTimer = root.setInterval(paint, 30000);
    host._uxPaint = paint;
  }

  /* ── G1: frescor ────────────────────────────────────────────────────── */
  function ago(ms, lang) {
    var m = Math.floor(ms / 60000);
    if (m < 60) return t(lang, "ago_min", { n: Math.max(1, m) });
    var h = Math.floor(m / 60);
    if (h < 48) return t(lang, "ago_h", { n: h });
    return t(lang, "ago_d", { n: Math.floor(h / 24) });
  }
  function hhmm(ms, lang) {
    try { return new Intl.DateTimeFormat(norm(lang), { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)); }
    catch (_e) { var d = new Date(ms); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); } // sem Intl: hora local simples
  }
  // {text, stale}. Sem `updatedMs` = estado vazio honesto (nada a atualizar ainda).
  function fresh(o, lang) {
    o = o || {};
    if (typeof o.updatedMs !== "number" || !isFinite(o.updatedMs)) return { text: t(lang, "fr_none"), stale: false, empty: true };
    var now = o.nowMs != null ? o.nowMs : Date.now(), age = Math.max(0, now - o.updatedMs);
    var parts = [age < 60000 ? t(lang, "fr_now") : t(lang, "fr_ago", { ago: ago(age, lang) })];
    if (typeof o.nextMs === "number" && o.nextMs > now) parts.push(t(lang, "fr_next", { at: hhmm(o.nextMs, lang) }));
    if (o.source) parts.push(t(lang, "fr_source", { src: o.source }));
    var stale = typeof o.maxAgeMs === "number" && age > o.maxAgeMs;
    return { text: parts.join(" · "), stale: stale, empty: false };
  }
  function mountFreshness(host, get) {
    if (!host) return;
    function paint() {
      var o = get() || {}, f = fresh(o, o.lang);
      host.className = "ux-fresh" + (f.stale ? " ux-fresh--stale" : "");
      host.setAttribute("data-ux-fresh", f.empty ? "empty" : (f.stale ? "stale" : "ok"));
      host.innerHTML = "<b>" + esc(f.text) + "</b>";
    }
    paint();
    if (host._uxTimer) root.clearInterval(host._uxTimer);
    host._uxTimer = root.setInterval(paint, 30000);
  }

  /* ── G2: versão nova ────────────────────────────────────────────────── */
  // Tag `?v=` do js/app.js numa página HTML (a que o cachebust.mjs escreve). null se ausente.
  function versionTag(html) {
    var m = /src="js\/app\.js\?v=([^"&]+)"/.exec(String(html || ""));
    return m ? m[1] : null;
  }
  function currentTag(doc) {
    var s = doc && doc.querySelector('script[src*="js/app.js?v="]');
    var m = s && /\?v=([^&]+)/.exec(s.getAttribute("src"));
    return m ? m[1] : null;
  }
  function showUpdate(lang) {
    var doc = root.document;
    if (!doc || doc.querySelector(".ux-update")) return;
    var box = doc.createElement("div");
    box.className = "ux-update"; box.setAttribute("role", "status");
    box.innerHTML = "<span>" + esc(t(lang, "upd_text")) + '</span><button type="button" class="ux-update__btn">' + esc(t(lang, "upd_btn")) + "</button>";
    box.querySelector("button").addEventListener("click", function () { root.location.reload(); });
    doc.body.appendChild(box);
  }
  // Relê a própria página sem cache a cada `intervalMs` e quando a aba volta ao primeiro plano; se
  // o `?v=` do app.js mudou, mostra o aviso. Falha de rede = silêncio (o app continua funcionando).
  function watchVersion(o) {
    o = o || {};
    var doc = root.document, fetchImpl = o.fetch || root.fetch;
    var mine = o.current || currentTag(doc);
    if (!mine || typeof fetchImpl !== "function") return null;
    var busy = false;
    function check() {
      if (busy) return Promise.resolve(false);
      busy = true;
      var url = root.location.pathname + "?ux-version-check=" + Date.now();
      return Promise.resolve(fetchImpl(url, { cache: "no-store", credentials: "same-origin" }))
        .then(function (r) { return r && r.ok ? r.text() : ""; })
        .then(function (html) {
          busy = false;
          var tag = versionTag(html);
          if (tag && tag !== mine) { showUpdate(typeof o.lang === "function" ? o.lang() : o.lang); return true; }
          return false;
        }, function () { busy = false; return false; }); // offline ou CSP: sem aviso, nada quebra
    }
    root.setInterval(check, o.intervalMs || 5 * 60 * 1000);
    if (doc) doc.addEventListener("visibilitychange", function () { if (doc.visibilityState === "visible") check(); });
    return check;
  }

  /* ── D2: por que X pontos ───────────────────────────────────────────── */
  // mp: saída do motor para UM jogo ({pts, exact, resultCorrect?, goalsACorrect, goalsBCorrect, advanceCorrect?}).
  // c: {scoring:{exactScore, result?, oneTeamGoals, advance?}, combine:"exclusive"|"copa2026"|"slot",
  //     teamA, teamB, advanceTeam}. Devolve {lines:[texto], note, ok}. ok=false => só o total.
  function pointsWhy(mp, c, lang) {
    if (!mp) return { lines: [], note: "", ok: false };
    c = c || {};
    var sc = c.scoring || {}, lines = [], sum = 0;
    function add(key, firstKey, p, vars) {
      vars = Object.assign({ p: p }, vars || {});
      lines.push(t(lang, lines.length ? key : (firstKey || key), vars)); sum += p;
    }
    var exclusive = c.combine === "exclusive";
    if (mp.exact) add("why_exact", null, sc.exactScore || 0);
    else if (exclusive && mp.resultCorrect) add("why_result", null, sc.result || 0);
    else {
      if (mp.goalsACorrect) add("why_goals", "why_goals_first", sc.oneTeamGoals || 0, { team: c.teamA || "A" });
      if (mp.goalsBCorrect) add("why_goals", "why_goals_first", sc.oneTeamGoals || 0, { team: c.teamB || "B" });
    }
    if (!exclusive && mp.resultCorrect) add(lines.length ? "why_result_add" : "why_result", null, sc.result || 0);
    if (mp.advanceCorrect) add("why_adv", "why_adv_first", sc.advance || 0, { team: c.advanceTeam || "?" });
    if (!lines.length && mp.pts === 0) lines.push(t(lang, "why_zero"));
    var ok = sum === mp.pts;
    if (!ok) lines = [t(lang, "why_total", { p: mp.pts })];
    return { lines: lines, note: exclusive && ok && sum > 0 ? t(lang, "why_excl") : "", ok: ok };
  }
  function whyHtml(mp, c, lang) {
    var w = pointsWhy(mp, c, lang);
    if (!w.lines.length) return "";
    return '<ul class="ux-why">' + w.lines.map(function (l) { return "<li>" + esc(l).replace(/^(\+?\d+)/, "<b>$1</b>") + "</li>"; }).join("") +
      (w.note ? '<li class="ux-why__note">' + esc(w.note) + "</li>" : "") + "</ul>";
  }

  /* ── F1: critério de desempate ──────────────────────────────────────── */
  // ranked: [{entry:{id, entryName}, score:{total, ...}}] na ordem do ranking.
  // levels: [{label, get(score)->number}] na ordem da cascata do app.
  // Devolve {id: texto} para cada entrada empatada EM PONTOS com a anterior.
  function tiebreakNotes(ranked, levels, lang) {
    var out = {};
    for (var i = 1; i < (ranked || []).length; i++) {
      var prev = ranked[i - 1], cur = ranked[i];
      if (!prev || !cur || prev.score.total !== cur.score.total) continue;
      var other = (prev.entry && prev.entry.entryName) || "?", txt = null;
      for (var j = 0; j < (levels || []).length; j++) {
        var a = Number(levels[j].get(prev.score)) || 0, b = Number(levels[j].get(cur.score)) || 0;
        if (a !== b) { txt = t(lang, "tb_by", { other: other, crit: levels[j].label, a: a, b: b }); break; }
      }
      out[cur.entry.id] = txt || t(lang, "tb_all", { other: other });
    }
    return out;
  }

  /* ── F2: prêmio ao vivo ─────────────────────────────────────────────── */
  function prizeSplit(pot, prizes) {
    var pz = prizes || {};
    return [[1, pz.first], [2, pz.second], [3, pz.third]].map(function (x) {
      var pct = Number(x[1]) || 0;
      return { place: x[0], pct: pct, amount: Math.round(pot * pct * 100) / 100 };
    });
  }
  function usd(n) { return "US$ " + (Math.round(n * 100) / 100).toFixed(2); }
  function prizeHtml(o, lang) {
    o = o || {};
    var pct = function (x) { return Math.round(x * 100) + "%"; };
    var pz = o.prizes || {};
    var rule = t(lang, "pz_rule", { a: Math.round((pz.first || 0) * 100), b: Math.round((pz.second || 0) * 100), c: Math.round((pz.third || 0) * 100) });
    var head = '<h3>' + esc(t(lang, "pz_title")) + "</h3>";
    if (!(o.pot > 0)) return '<div class="ux-panel ux-prize" data-ux-prize="empty">' + head + "<p class=\"ux-muted\">" + esc(t(lang, "pz_empty")) + "</p><p class=\"ux-muted ux-small\">" + esc(rule) + "</p></div>";
    var L = norm(lang);
    var places = prizeSplit(o.pot, pz).map(function (p) {
      var n = L === "en-US" ? ORD_EN[p.place] : p.place;
      return "<li><b>" + esc(usd(p.amount)) + "</b><span>" + esc(t(lang, "pz_place", { n: n, pct: pct(p.pct) })) + "</span></li>";
    }).join("");
    return '<div class="ux-panel ux-prize" data-ux-prize="live">' + head +
      '<div class="ux-prize__total"><strong>' + esc(usd(o.pot)) + '</strong><span class="ux-muted">' + esc(t(lang, "pz_total")) + " · " +
      esc(t(lang, "pz_entries", { paid: o.paidCount || 0, n: o.entryCount || 0, fee: o.fee || 5 })) + "</span></div>" +
      '<ul class="ux-prize__places">' + places + '</ul><p class="ux-muted ux-small">' + esc(rule) + "</p></div>";
  }

  /* ── H1: distribuição dos palpites ──────────────────────────────────── */
  // picks: [{name, goalsA, goalsB}] (palpites válidos de UM jogo).
  function distribution(picks) {
    var n = 0, a = 0, d = 0, b = 0, by = {};
    (picks || []).forEach(function (p) {
      var x = parseInt(p.goalsA, 10), y = parseInt(p.goalsB, 10);
      if (!isFinite(x) || !isFinite(y)) return;
      n++;
      if (x > y) a++; else if (x < y) b++; else d++;
      var k = x + "×" + y;
      (by[k] = by[k] || { score: k, n: 0, names: [] }).n++;
      by[k].names.push(p.name || "?");
    });
    var top = Object.keys(by).map(function (k) { return by[k]; })
      .sort(function (p, q) { return q.n - p.n || (p.score < q.score ? -1 : 1); }).slice(0, 3);
    return { n: n, a: a, d: d, b: b, top: top };
  }
  function distHtml(dist, teamA, teamB, lang) {
    if (!dist || !dist.n) return '<div class="ux-dist ux-muted">' + esc(t(lang, "dist_none")) + "</div>";
    var w = function (x) { return (x / dist.n * 100).toFixed(1) + "%"; };
    var top = dist.top.map(function (x) { return x.score + " (" + x.n + ": " + x.names.join(", ") + ")"; }).join(" · ");
    return '<div class="ux-dist" data-ux-dist="' + dist.n + '"><div class="ux-dist__bar" aria-hidden="true">' +
      '<span class="a" style="width:' + w(dist.a) + '"></span><span class="d" style="width:' + w(dist.d) + '"></span><span class="b" style="width:' + w(dist.b) + '"></span></div>' +
      '<div class="ux-dist__legend"><span>' + esc(t(lang, "dist_a", { team: teamA, n: dist.a })) + "</span><span>" + esc(t(lang, "dist_d", { n: dist.d })) +
      "</span><span>" + esc(t(lang, "dist_b", { team: teamB, n: dist.b })) + '</span></div><div class="ux-dist__top">' + esc(t(lang, "dist_top", { list: top })) + "</div></div>";
  }

  /* ── E1/E2: campeão/vice em jogo e pontuação máxima ─────────────────── */
  // o: {eliminated: Set|Array de times fora, champion: campeão real (se houver), runnerUp}.
  function pickState(team, role, o) {
    if (!team) return "unknown";
    o = o || {};
    if (role === "champion" && o.champion) return o.champion === team ? "won" : "out";
    if (role === "runnerUp" && o.runnerUp) return o.runnerUp === team ? "won" : "out";
    var out = o.eliminated instanceof Set ? o.eliminated.has(team) : (o.eliminated || []).indexOf(team) >= 0;
    return out ? "out" : "alive";
  }
  function pickHtml(label, team, st, lang) {
    if (!team) return "";
    var stTxt = st === "won" ? t(lang, "ps_won") : st === "out" ? t(lang, "ps_out") : t(lang, "ps_alive");
    return '<span class="ux-pick" data-ux-pick="' + esc(st) + '">' + esc(label) + ": <b>" + esc(team) + "</b> (" + esc(stTxt) + ")</span>";
  }
  function maxHtml(current, inPlay, lang) {
    return '<span class="ux-max" data-ux-max="' + esc(current + inPlay) + '">' + esc(t(lang, "max_line", { max: current + inPlay, left: inPlay })) + "</span>";
  }

  /* ── J2: entrada duplicada ──────────────────────────────────────────── */
  function sameEmail(entries, email) {
    var e = String(email || "").trim().toLowerCase();
    if (!e) return [];
    return (entries || []).filter(function (x) { return String(x.participantEmail || "").trim().toLowerCase() === e; });
  }
  // Mostra o aviso em `host` e chama onEdit(entry) ou onNew(). Devolve true se mostrou.
  function askDuplicate(host, existing, o, lang) {
    if (!host || !existing || !existing.length) return false;
    o = o || {};
    var list = existing.map(function (x, i) { return "#" + (i + 1) + " " + (x.entryName || "?"); }).join(", ");
    host.innerHTML = '<div class="ux-dup" role="alertdialog" aria-live="assertive"><p>' + esc(t(lang, "dup_text", { n: existing.length, list: list, fee: o.fee || 5 })) +
      '</p><div class="ux-actions">' + (o.onEdit ? '<button type="button" class="secondary" data-ux-dup="edit">' + esc(t(lang, "dup_edit")) + "</button>" : "") +
      '<button type="button" data-ux-dup="new">' + esc(t(lang, "dup_new")) + '</button><button type="button" class="secondary" data-ux-dup="cancel">' + esc(t(lang, "dup_cancel")) + "</button></div></div>";
    host.hidden = false;
    var close = function () { host.innerHTML = ""; };
    var on = function (k, f) { var b = host.querySelector('[data-ux-dup="' + k + '"]'); if (b) b.addEventListener("click", function () { close(); if (f) f(); }); };
    on("edit", o.onEdit ? function () { o.onEdit(existing[existing.length - 1]); } : null);
    on("new", o.onNew); on("cancel", null);
    var first = host.querySelector("button"); if (first && first.focus) first.focus();
    if (host.scrollIntoView) host.scrollIntoView({ block: "center", behavior: "smooth" });
    return true;
  }

  /* ── I1: erro que diz o que e onde ──────────────────────────────────── */
  function clearFieldErrors(scope) {
    var doc = root.document; scope = scope || doc;
    Array.prototype.forEach.call(scope.querySelectorAll(".ux-error[data-ux-err]"), function (e) { e.remove(); });
    Array.prototype.forEach.call(scope.querySelectorAll(".ux-invalid"), function (e) { e.classList.remove("ux-invalid"); e.removeAttribute("aria-invalid"); });
  }
  // field: o elemento com problema (input/select/card). Sem field, o erro vai para `fallbackHost`.
  function showFieldError(field, message, lang, fallbackHost) {
    var doc = root.document;
    clearFieldErrors();
    var box = doc.createElement("div");
    box.className = "ux-error"; box.setAttribute("role", "alert"); box.setAttribute("data-ux-err", "1");
    box.innerHTML = "<strong>" + esc(t(lang, "err_title")) + "</strong>" + esc(message) + (field ? " " + esc(t(lang, "err_field")) : "");
    var anchor = field ? (field.closest && (field.closest("label") || field.closest("[data-gm],[data-match],[data-tie],.card")) || field) : fallbackHost;
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else if (fallbackHost) fallbackHost.appendChild(box);
    if (field) {
      field.classList.add("ux-invalid"); field.setAttribute("aria-invalid", "true");
      if (field.scrollIntoView) field.scrollIntoView({ block: "center", behavior: "smooth" });
      if (field.focus) try { field.focus({ preventScroll: true }); } catch (_e) { field.focus(); } // navegador antigo sem preventScroll
      var clear = function () { field.classList.remove("ux-invalid"); field.removeAttribute("aria-invalid"); box.remove(); field.removeEventListener("input", clear); field.removeEventListener("change", clear); };
      field.addEventListener("input", clear); field.addEventListener("change", clear);
    } else if (box.scrollIntoView) box.scrollIntoView({ block: "center", behavior: "smooth" });
    return box;
  }

  /* ── C3: assistente de edição ───────────────────────────────────────── */
  function wizardHtml(step, lang) {
    return '<ol class="ux-wizard" aria-label="' + esc(t(lang, "wz_title")) + '">' + [1, 2, 3, 4].map(function (i) {
      var cls = i < step ? "is-done" : i === step ? "is-current" : "";
      return '<li class="' + cls + '"' + (i === step ? ' aria-current="step"' : "") + ">" + esc(t(lang, "wz_" + i)) + "</li>";
    }).join("") + "</ol>";
  }
  // o: {find(code)->entry|null, onLoad(entry), step, lang, disabled}
  function mountEditWizard(host, o) {
    if (!host) return;
    var lang = o.lang;
    host.innerHTML = '<div class="ux-panel" data-ux-wizard="' + (o.step || 1) + '"><h3>' + esc(t(lang, "wz_title")) + "</h3>" + wizardHtml(o.step || 1, lang) +
      '<form class="ux-load" novalidate><label><span>' + esc(t(lang, "wz_code")) + '</span><input type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="BOLAO-XXXX" maxlength="20"' + (o.disabled ? " disabled" : "") + '></label>' +
      '<button type="submit"' + (o.disabled ? " disabled" : "") + ">" + esc(t(lang, "wz_load")) + '</button></form><p class="ux-muted ux-small" data-ux-wizard-msg aria-live="polite">' +
      esc(o.message || t(lang, "wz_locked")) + "</p></div>";
    var form = host.querySelector("form");
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var inp = form.querySelector("input"), code = String(inp.value || "").trim().toUpperCase();
      var e = code && o.find ? o.find(code) : null;
      var msg = host.querySelector("[data-ux-wizard-msg]");
      if (!e) { showFieldError(inp, t(lang, "wz_notfound", { code: code || "—" }), lang); return; }
      msg.textContent = t(lang, "wz_loaded", { name: e.entryName || "" });
      if (o.onLoad) o.onLoad(e);
    });
  }
  function savedAt(ms, lang) { return t(lang, "wz_saved", { time: hhmm(ms, lang) }); }

  /* ── C1: reenvio do comprovante ─────────────────────────────────────── */
  // backendReady=false: o formulário aparece, mas desabilitado e dizendo por quê (sem servidor não
  // há como enviar e-mail; o código NUNCA aparece na tela). o.onResend(email) quando houver backend.
  function mountResend(host, o) {
    if (!host) return;
    o = o || {};
    var lang = o.lang, on = !!o.backendReady;
    host.innerHTML = '<div class="ux-panel ux-resend" data-ux-resend="' + (on ? "on" : "off") + '"><h3>' + esc(t(lang, "rs_title")) + "</h3><p class=\"ux-muted ux-small\">" + esc(t(lang, "rs_text")) + "</p>" +
      '<form novalidate><label><span>' + esc(t(lang, "rs_email")) + '</span><input type="email" name="email" autocomplete="email"' + (on ? "" : " disabled") + "></label>" +
      '<button type="submit"' + (on ? "" : " disabled") + ">" + esc(t(lang, "rs_btn")) + "</button></form>" +
      (on ? '<p class="ux-resend__status" aria-live="polite"></p>' : '<p class="ux-resend__status ux-muted">' + esc(t(lang, "rs_off")) + "</p>") + "</div>";
    if (on && o.onResend) host.querySelector("form").addEventListener("submit", function (ev) {
      ev.preventDefault(); o.onResend(host.querySelector("input").value.trim(), host.querySelector(".ux-resend__status"));
    });
  }

  /* ── D5 + J1: o que você vai palpitar ───────────────────────────────── */
  function howToHtml(o, lang) {
    o = o || {};
    return '<div class="ux-panel ux-howto" data-ux-howto><h3>' + esc(t(lang, "how_title")) + '</h3><p class="ux-howto__what">' + esc(o.what || "") +
      '</p><ul class="ux-howto__facts"><li>' + esc(t(lang, "how_multi", { fee: o.fee || 5 })) + "</li><li>" + esc(t(lang, "how_prize")) + "</li>" +
      (o.extra ? "<li>" + esc(o.extra) + "</li>" : "") + "</ul></div>";
  }

  /* ── D3: nota de placar no mata-mata ────────────────────────────────── */
  // basis: "90" (decisão do organizador de 2026-12-18 para 2027: só os 90 minutos, com acréscimos;
  // prorrogação e pênaltis não contam) | "et" (90 + prorrogação) | "pending" (sem decisão).
  function koNote(basis, lang) {
    if (basis === "90") return t(lang, "ko_note_90");
    var k = basis === "et" ? "ko_basis_et" : "ko_basis_pending";
    return t(lang, "ko_note", { basis: t(lang, k) });
  }

  /* ── D4: tabela de exemplos nas regras ──────────────────────────────── */
  // rows: [{pick, real, after?, mp, c}] — `mp` é a saída do MOTOR do app para aquele palpite ×
  // resultado (nunca calculada aqui) e `c` o mesmo contexto de pointsWhy. A coluna "Por quê" vem de
  // pointsWhy: se as linhas não somarem o `pts` do motor, mostra só o total (como no D2). Assim a
  // tabela não tem como divergir da pontuação de verdade.
  function examplesHtml(rows, lang, o) {
    o = o || {};
    var body = (rows || []).map(function (r) {
      var w = pointsWhy(r.mp, r.c, lang);
      var real = esc(r.real) + (r.after ? '<span class="ux-ex__after">' + esc(r.after) + "</span>" : "");
      var lab = function (k) { return ' data-l="' + esc(t(lang, k)) + '"'; };
      return "<tr data-ux-ex-pts=\"" + esc(r.mp ? r.mp.pts : "") + "\"><td" + lab("ex_pick") + ">" + esc(r.pick) + "</td><td" + lab("ex_real") + ">" + real +
        "</td><td" + lab("ex_pts") + "><b>" + esc(r.mp ? r.mp.pts : 0) + "</b></td><td>" + w.lines.map(esc).join("<br>") + "</td></tr>";
    }).join("");
    return '<div class="' + (o.inCard ? "" : "ux-panel ") + 'ux-ex" data-ux-examples="' + (rows || []).length + '"><h3>' + esc(o.title || t(lang, "ex_title")) + "</h3>" +
      (o.lead ? '<p class="ux-small">' + esc(o.lead) + "</p>" : "") +
      '<div class="ux-ex__wrap"><table class="ux-ex__table"><thead><tr><th scope="col">' + esc(t(lang, "ex_pick")) + '</th><th scope="col">' + esc(t(lang, "ex_real")) +
      '</th><th scope="col">' + esc(t(lang, "ex_pts")) + '</th><th scope="col">' + esc(t(lang, "ex_why")) + "</th></tr></thead><tbody>" + body + "</tbody></table></div>" +
      '<p class="ux-muted ux-small">' + esc(t(lang, "ex_note")) + "</p></div>";
  }

  // Casos fixos de um jogo de mata-mata (A × B). `real` é o placar dos 90 minutos; `after` é o
  // que aconteceu depois (prorrogação ou pênaltis), que NÃO entra no placar (decisão de 2026-12-18).
  var KO_CASES = [
    { pick: { a: 2, b: 1 }, real: { a: 2, b: 1, adv: "A" } },
    { pick: { a: 1, b: 0 }, real: { a: 3, b: 1, adv: "A" } },
    { pick: { a: 1, b: 1, adv: "A" }, real: { a: 1, b: 1, adv: "A", after: { a: 2, b: 1 } } },
    { pick: { a: 2, b: 1 }, real: { a: 1, b: 1, adv: "A", after: { a: 2, b: 1 } } },
    { pick: { a: 0, b: 2 }, real: { a: 1, b: 1, adv: "A" } }
  ];
  // o: {score(pick, real) -> mp do MOTOR do app (pick/real = {goalsA, goalsB, advanceSide}),
  //     scoring, combine, extraTime (true: o torneio tem prorrogação; false: empate vai direto aos
  //     pênaltis)}. Devolve as linhas de examplesHtml.
  function koExamples(o, lang) {
    o = o || {};
    var TA = t(lang, "ex_ta"), TB = t(lang, "ex_tb"), nm = function (s) { return s === "A" ? TA : TB; };
    return KO_CASES.map(function (k) {
      var p = k.pick, r = k.real;
      var pick = { goalsA: p.a, goalsB: p.b, advanceSide: p.adv || (p.a > p.b ? "A" : p.a < p.b ? "B" : null) };
      var real = { goalsA: r.a, goalsB: r.b, advanceSide: r.adv };
      var after = "";
      if (r.a === r.b) after = r.after && o.extraTime ? t(lang, "ex_after", { a: r.after.a, b: r.after.b }) + " · " + t(lang, "ex_adv", { team: nm(r.adv) })
                                                   : t(lang, "ex_pens", { team: nm(r.adv) });
      return {
        pick: p.a === p.b ? t(lang, "ex_pen", { a: p.a, b: p.b, team: nm(p.adv) }) : p.a + "×" + p.b,
        real: r.a + "×" + r.b, after: after,
        mp: o.score(pick, real),
        c: { scoring: o.scoring, combine: o.combine, teamA: TA, teamB: TB, advanceTeam: nm(r.adv) }
      };
    });
  }

  /* ── J3: como pagar, com botão de copiar ────────────────────────────── */
  // o: {methods:{Nome: handle}, links:{Nome: url}, pix: chave (string; vazia = sem chave pública),
  //     intro: texto opcional (ex.: "pagamento ainda não abriu")}. Os handles vêm do js/config.js do
  //     app; nada é inventado aqui. Pix sem chave: a linha diz para pedir ao organizador (honesto).
  function payHtml(o, lang) {
    o = o || {};
    var methods = o.methods || {}, links = o.links || {};
    var row = function (name, handle, link) {
      return '<li class="ux-pay__row" data-ux-pay="' + esc(name) + '"><span class="ux-pay__name">' + esc(name) + '</span><code class="ux-pay__handle">' + esc(handle) + "</code>" +
        '<span class="ux-pay__acts"><button type="button" class="secondary ux-pay__copy" data-ux-copy="' + esc(handle) + '" aria-label="' + esc(t(lang, "pay_copy") + " " + name + ": " + handle) + '">' + esc(t(lang, "pay_copy")) + "</button>" +
        (link ? '<a class="ux-pay__link" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">' + esc(t(lang, "pay_open", { m: name })) + "</a>" : "") + "</span></li>";
    };
    var rows = Object.keys(methods).filter(function (k) { return methods[k]; }).map(function (k) { return row(k, methods[k], links[k]); });
    var pix = String(o.pix == null ? "" : o.pix).trim();
    rows.push(pix ? row("Pix", pix, "") :
      '<li class="ux-pay__row ux-pay__row--note" data-ux-pay="Pix"><span class="ux-pay__name">Pix</span><span class="ux-pay__none">' + esc(t(lang, "pay_pix_none")) + "</span></li>");
    return '<div class="ux-panel ux-pay" data-ux-pay-box><h3>' + esc(t(lang, "pay_title")) + "</h3>" + (o.intro ? '<p class="ux-muted ux-small">' + esc(o.intro) + "</p>" : "") +
      '<ul class="ux-pay__list">' + rows.join("") + '</ul><p class="ux-pay__status ux-small" aria-live="polite" data-ux-pay-status></p></div>';
  }
  function copyText(v) {
    var nav = root.navigator;
    if (nav && nav.clipboard && nav.clipboard.writeText) return nav.clipboard.writeText(v).then(function () { return true; }, function () { return legacyCopy(v); });
    return Promise.resolve(legacyCopy(v));
  }
  function legacyCopy(v) {
    var doc = root.document;
    if (!doc || !doc.execCommand) return false;
    var ta = doc.createElement("textarea");
    ta.value = v; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    doc.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = doc.execCommand("copy"); } catch (_e) { ok = false; } // navegador sem execCommand: cai na mensagem "selecione e copie"
    ta.remove();
    return ok;
  }
  // Liga os botões "Copiar" de `host` (delegação: sobrevive a re-render do conteúdo).
  function bindCopy(host, lang) {
    if (!host || host._uxCopy) return;
    host._uxCopy = true;
    host.addEventListener("click", function (ev) {
      var b = ev.target && ev.target.closest && ev.target.closest("[data-ux-copy]");
      if (!b) return;
      var v = b.getAttribute("data-ux-copy"), st = host.querySelector("[data-ux-pay-status]");
      var L = typeof lang === "function" ? lang() : lang;
      copyText(v).then(function (ok) { if (st) st.textContent = t(L, ok ? "pay_copied" : "pay_copy_fail", { v: v }); });
    });
  }

  /* ── C3: edição só pelo organizador (apps sem assistente de código) ─── */
  function ownerEditHtml(lang) {
    return '<div class="ux-panel ux-panel--note" data-ux-owner-edit><p class="ux-small">' + esc(t(lang, "c3_owner")) + "</p></div>";
  }

  /* ── G5: marca de placar simulado ───────────────────────────────────── */
  // Faixa ligada pelo app depois de "Simular" e desligada ao salvar/limpar. Não muda palpite nenhum.
  function simNote(host, on, lang) {
    if (!host) return;
    host.hidden = !on;
    host.className = "ux-sim";
    host.setAttribute("data-ux-sim", on ? "on" : "off");
    host.innerHTML = on ? '<span class="ux-sim__tag">' + esc(t(lang, "sim_tag")) + "</span><span>" + esc(t(lang, "sim_note")) + "</span>" : "";
  }

  /* ── C1: pedido de reenvio ao servidor ──────────────────────────────── */
  // Chama a RPC `request_receipt_resend` (supabase/migrations/20261218120000_*) com a chave
  // PÚBLICA do app. A resposta é a MESMA exista ou não entrada para o e-mail — a tela também mostra
  // sempre a mesma frase. O servidor envia só para o endereço já cadastrado; o e-mail digitado é
  // só a chave de busca. Só é usada quando o app tem `database.enabled` (prévias: desligado).
  function resendViaRpc(o) {
    o = o || {};
    return function (email, statusEl) {
      var L = typeof o.lang === "function" ? o.lang() : o.lang;
      var say = function (k) { if (statusEl) statusEl.textContent = t(L, k); };
      var e = String(email || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) { say("rs_bad"); return Promise.resolve(false); }
      var fetchImpl = o.fetch || root.fetch;
      if (typeof fetchImpl !== "function" || !o.url || !o.anonKey || !o.poolId) { say("rs_fail"); return Promise.resolve(false); }
      say("rs_busy");
      return Promise.resolve(fetchImpl(String(o.url).replace(/\/+$/, "") + "/rest/v1/rpc/request_receipt_resend", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: o.anonKey, Authorization: "Bearer " + o.anonKey },
        body: JSON.stringify({ p_pool_id: o.poolId, p_email: e })
      })).then(function (r) { var ok = !!(r && r.ok); say(ok ? "rs_ok" : "rs_fail"); return ok; },
                function () { say("rs_fail"); return false; }); // rede/CSP: mensagem honesta, nada quebra
    };
  }

  root.BOLAO_UX = {
    t: t, esc: esc,
    status: status, statusLabel: statusLabel, badgeHtml: badgeHtml, countdown: countdown,
    fmtAbs: fmtAbs, deadline: deadline, mountStatus: mountStatus,
    fresh: fresh, mountFreshness: mountFreshness,
    versionTag: versionTag, currentTag: currentTag, watchVersion: watchVersion, showUpdate: showUpdate,
    pointsWhy: pointsWhy, whyHtml: whyHtml,
    tiebreakNotes: tiebreakNotes,
    prizeSplit: prizeSplit, prizeHtml: prizeHtml,
    distribution: distribution, distHtml: distHtml,
    pickState: pickState, pickHtml: pickHtml, maxHtml: maxHtml,
    sameEmail: sameEmail, askDuplicate: askDuplicate,
    showFieldError: showFieldError, clearFieldErrors: clearFieldErrors,
    wizardHtml: wizardHtml, mountEditWizard: mountEditWizard, savedAt: savedAt,
    mountResend: mountResend, howToHtml: howToHtml, koNote: koNote,
    examplesHtml: examplesHtml, koExamples: koExamples, KO_CASES: KO_CASES, payHtml: payHtml, bindCopy: bindCopy, copyText: copyText,
    ownerEditHtml: ownerEditHtml, simNote: simNote, resendViaRpc: resendViaRpc,
    STRINGS: STR
  };
})(typeof window !== "undefined" ? window : globalThis);
