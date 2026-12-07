#!/usr/bin/env node
/** Recria o banco efêmero do `up.mjs` em execução (DDL do zero, ≈2 s). Relógio e e-mails capturados ficam. */
import { post } from "./lib/client.mjs";

try { console.log(JSON.stringify(await post("reset"), null, 2)); }
catch (e) { console.error(e.message); process.exit(1); }
