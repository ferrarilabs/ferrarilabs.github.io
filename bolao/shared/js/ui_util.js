/**
 * ui_util.js — helpers de interface que estavam COPIADOS, corpo a corpo, nos apps de 2027.
 *
 * Só entra aqui o que era idêntico (ou trivialmente equivalente) em todas as cópias. Cada app
 * mantém o próprio nome local como um alias fino para estas funções, então nenhum ponto de chamada
 * mudou. Helpers cujos corpos diferem em comportamento (o toast com fade de um app, o download com
 * `charset` e revogação em 5 s de outro, `flag()` por clube x por seleção, `fmtDateTime` com
 * entradas e fallbacks diferentes) ficaram locais de propósito: unificar mudaria comportamento.
 *
 * Mesmo padrão de carga de `money.js`: script clássico, sem build, exposto em `window.BOLAO_UI`
 * (e em `globalThis` no Node, para `bolao/shared/scripts/test_ui_util.mjs`).
 *
 * Os apps de 2026 (arquivados) NÃO carregam este arquivo e não foram tocados.
 */
(function (root) {
  "use strict";

  var HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  // Escapa texto para interpolar em HTML (conteúdo e atributo entre aspas). null/undefined -> "".
  function escapeHtml(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return HTML_ESCAPES[c]; });
  }

  // Toast não-bloqueante. O contêiner `.bolao-toasts` é criado uma vez, com aria-live=polite.
  // A duração é por app (cada cópia tinha a sua) e chega como argumento.
  function showToast(msg, type, durationMs) {
    var doc = root.document;
    var box = doc.querySelector(".bolao-toasts");
    if (!box) {
      box = doc.createElement("div");
      box.className = "bolao-toasts";
      box.setAttribute("aria-live", "polite");
      doc.body.appendChild(box);
    }
    var el = doc.createElement("div");
    el.className = "bolao-toast " + (type || "info");
    el.textContent = msg;
    box.appendChild(el);
    root.setTimeout(function () { el.remove(); }, durationMs == null ? 3800 : durationMs);
  }

  // Baixa `content` como arquivo via Blob URL; revoga a URL depois de 1 s.
  function downloadBlob(filename, content, type) {
    var doc = root.document;
    var url = root.URL.createObjectURL(new root.Blob([content], { type: type }));
    var a = doc.createElement("a");
    a.href = url; a.download = filename; doc.body.appendChild(a); a.click(); a.remove();
    root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
  }

  // "AAAA-MM-DD" -> dia + mês curto no idioma `lang` (ex.: "17 de mar."). Meio-dia UTC evita que
  // o fuso desloque o dia. Sem Intl, devolve a data ISO, que continua legível.
  function fmtDay(ymd, lang) {
    try {
      return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" })
        .format(new Date(ymd + "T12:00:00Z"));
    } catch (_e) { return ymd; } // Intl indisponível ou data inválida: a data ISO ainda é legível
  }

  root.BOLAO_UI = { escapeHtml: escapeHtml, showToast: showToast, downloadBlob: downloadBlob, fmtDay: fmtDay };
})(typeof window !== "undefined" ? window : globalThis);
