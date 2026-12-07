/**
 * Divide um script SQL em comandos, respeitando aspas simples/duplas, dollar-quotes ($$, $tag$) e
 * comentários (`--`, bloco). Usado SÓ para os baselines ADOTADOS (ver `db.mjs`), que vêm de
 * pg_dump e não têm sintaxe exótica. Puro: sem I/O, testado em `test_staging_shim.mjs`.
 */
export function divideSql(sql) {
  const out = [];
  let i = 0, inicio = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i], d = sql[i + 1];
    if (c === "-" && d === "-") { const f = sql.indexOf("\n", i); i = f < 0 ? n : f + 1; continue; }
    if (c === "/" && d === "*") { const f = sql.indexOf("*/", i + 2); i = f < 0 ? n : f + 2; continue; }
    if (c === "'" || c === '"') {
      i++;
      while (i < n) {
        if (sql[i] === c && sql[i + 1] === c) { i += 2; continue; }
        if (sql[i] === c) { i++; break; }
        i++;
      }
      continue;
    }
    if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 64));
      if (m) {
        const tag = m[0];
        const f = sql.indexOf(tag, i + tag.length);
        i = f < 0 ? n : f + tag.length;
        continue;
      }
    }
    if (c === ";") {
      const cmd = sql.slice(inicio, i + 1).trim();
      if (semConteudo(cmd) === false) out.push(cmd);
      inicio = i + 1;
    }
    i++;
  }
  const resto = sql.slice(inicio).trim();
  if (resto && !semConteudo(resto)) out.push(resto);
  return out;
}

/** true se o trecho só tem comentários/espaços/`;`. */
function semConteudo(s) {
  return s.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/[;\s]/g, "") === "";
}
