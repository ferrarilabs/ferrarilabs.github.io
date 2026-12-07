/**
 * Reescritas aplicadas SÓ na resposta servida pelo staging — nenhum arquivo do repositório muda.
 * Puras (texto → texto), testadas em `scripts/staging/test_staging_shim.mjs`.
 */

/** `https://<projeto>.supabase.co` em qualquer lugar do arquivo. */
export const SUPABASE_URL = /https:\/\/[a-z0-9-]+\.supabase\.co/g;

/**
 * config.js de um app: troca o host do Supabase pela origem do staging (mesma origem da página —
 * é o que o CSP `connect-src 'self'` permite sem tocar no CSP). Falha FECHADO: se depois da troca
 * ainda sobrar `supabase.co`, lança (o servidor responde 500 em vez de servir algo que fale com a
 * produção).
 *
 * `habilitar`: lista opcional de chaves de topo cujo `enabled: false` vira `true` — só `database`
 * e `emailjs` são aceitas. Simula a PR de ativação (que liga `database.enabled`), e é SEMPRE
 * explícita na linha de comando do `up.mjs`.
 */
export function reescreveConfig(texto, origem, habilitar = []) {
  const trocas = [];
  let out = texto.replace(SUPABASE_URL, () => { trocas.push("supabase-url"); return origem; });
  for (const bloco of habilitar) {
    if (!["database", "emailjs"].includes(bloco)) throw new Error(`habilitar: bloco não permitido: ${bloco}`);
    const ini = new RegExp(`\\n(\\s*)${bloco}\\s*:\\s*\\{`).exec(out);
    if (!ini) throw new Error(`habilitar ${bloco}: bloco "${bloco}: {" não encontrado no config.js`);
    const indent = ini[1];
    const depois = ini.index + ini[0].length;
    const fim = out.indexOf(`\n${indent}}`, depois);
    if (fim < 0) throw new Error(`habilitar ${bloco}: fim do bloco não encontrado`);
    const corpo = out.slice(depois, fim);
    // Só a chave `enabled` do PRÓPRIO bloco (mesma indentação + 2), fora de comentário.
    const re = new RegExp(`\\n${indent}  enabled\\s*:\\s*false\\b`, "g");
    const achados = [...corpo.matchAll(re)];
    if (achados.length !== 1) throw new Error(`habilitar ${bloco}: esperava exatamente 1 "enabled: false" no bloco, achei ${achados.length}`);
    const novo = corpo.replace(re, (m) => m.replace(/false$/, "true /* STAGING: ligado pelo up.mjs */"));
    out = out.slice(0, depois) + novo + out.slice(fim);
    trocas.push(`${bloco}.enabled`);
  }
  const semComentario = out.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/gm, "$1");
  if (/supabase\.co/.test(semComentario)) {
    throw new Error("config.js ainda referencia supabase.co depois da reescrita — recusando servir");
  }
  return { texto: out, trocas };
}

/** Tag do EmailJS (CDN) → stub local que só GRAVA. Com ou sem `integrity`. */
export const EMAILJS_TAG = /<script\b[^>]*@emailjs\/browser[^>]*>\s*<\/script>/gi;

/**
 * HTML servido: injeta o boot do staging (relógio + override de escrita) como PRIMEIRO script do
 * <head> — origem 'self', então o CSP não precisa mudar — e troca a tag do EmailJS pelo stub.
 */
export function reescreveHtml(texto) {
  const trocas = [];
  let out = texto.replace(EMAILJS_TAG, () => { trocas.push("emailjs-stub"); return '<script src="/__staging/emailjs-stub.js"></script>'; });
  const head = /<head\b[^>]*>/i.exec(out);
  if (head) {
    out = out.slice(0, head.index + head[0].length) + '\n  <script src="/__staging/boot.js"></script>' + out.slice(head.index + head[0].length);
    trocas.push("boot");
  }
  return { texto: out, trocas };
}

/** Chave do override de escrita declarada pelo próprio app (`const ALLOW_PROD_WRITES_KEY = "..."`). */
export function chaveDeOverride(appJs) {
  const m = /const\s+ALLOW_PROD_WRITES_KEY\s*=\s*"([a-z0-9_]+)"/.exec(appJs);
  return m ? m[1] : null;
}
