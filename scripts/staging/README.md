# Homologação local (staging) dos bolões

Ferramenta **só de desenvolvimento**: nada desta pasta é servido pelo site, e nada aqui fala com a
produção. Serve para o QA de entradas, prazos, projeção pública, ranking e comprovantes **antes**
de publicar um app 2027 (alvo imediato: `bolao/copafem2027/`; o exemplo pronto é o `br2027`, único
pool que já tem escritor no banco).

Um processo Node sobe, numa origem só (`http://127.0.0.1:<porta>`):

1. **Banco efêmero real** — PGlite (PostgreSQL 16 em WASM, em memória) com a cadeia **completa**
   de DDL do repositório, na ordem do modelo canônico `scripts/db/ddl_execution_order.mjs`
   (`supabase/migrations/*` + `bolao/shared/sql/*`, cada arquivo no instante em que entrou em
   produção). ~1,5 s para montar do zero.
2. **Shim PostgREST** em `/rest/v1/…` — SQL de verdade, com `set local role anon|service_role`.
3. **Estático do repositório**, reescrevendo **só na resposta** o `url` do Supabase nos
   `js/config.js` para a própria origem do staging (o arquivo no disco não muda).
4. **Relógio controlável** no navegador e **captura de e-mail** (nada é enviado).

## Instalação (uma vez, fora do repositório)

`@electric-sql/pglite` **não** é dependência do repositório (CI hermético). Instale fora da árvore:

```bash
mkdir -p ~/.cache/fl-staging && (cd ~/.cache/fl-staging && npm i @electric-sql/pglite@0.2.17)
export PGLITE_DIR=~/.cache/fl-staging/node_modules
```

O Playwright já é `devDependency` do repositório (`npm run setup:browser` instala o Chromium).

## Uso

```bash
# Sobe tudo (Ctrl+C encerra). Enquanto a PR #847 (migrações 2027) não estiver em main:
node scripts/staging/up.mjs --ref=origin/feat/db-2027-pools

# Para testar inscrição pelo navegador no br2027 (simula a PR de ativação, SÓ na resposta servida):
node scripts/staging/up.mjs --ref=origin/feat/db-2027-pools \
  --enable-db=br2027 --enable-email=br2027 --allow-writes --seed=ativa-br2027
```

| Opção | Efeito |
|---|---|
| `--port=N` | porta (padrão 8471; `STAGING_PORT`). Porta ocupada = erro, nunca reuso. |
| `--ref=<git ref>` | lê a DDL daquele commit (`git archive` para `staging-out/trees/`). Sem ela: árvore de trabalho. |
| `--enable-db=<app,…>` | no `config.js` servido, `database.enabled: false` → `true` (exatamente 1 troca, senão 500). |
| `--enable-email=<app,…>` | idem para `emailjs.enabled`. O EmailJS continua sendo o stub que só grava. |
| `--allow-writes` | o `boot.js` grava o override de escrita do próprio app (`<app>_allow_production_writes`, lido do `app.js`). Sem isso, o guard de isolamento de teste do app bloqueia a RPC — como em produção sob automação. |
| `--seed=<cenário>` | aplica um cenário logo após subir. |

Com o servidor no ar:

```bash
node scripts/staging/reset.mjs                                   # banco do zero (~2 s)
node scripts/staging/seed.mjs ativa-br2027                       # texto EXATO de docs/bolao/2027_DB_MIGRATIONS.md
node scripts/staging/seed.mjs entradas pool=br2027 n=20          # 20 inscrições sintéticas via submit_entry (anon)
node scripts/staging/seed.mjs prazo pool=br2027 cutoff=2026-12-01T00:00:00Z
node scripts/staging/seed.mjs status pool=br2027 status=frozen
node scripts/staging/seed.mjs pagamento pool=br2027 entryId=<uuid>   # op_pool2027_confirm_payment (service_role)
node scripts/staging/seed.mjs remove pool=br2027 entryId=<uuid>      # op_pool2027_remove_entry (service_role)
curl -s -X POST localhost:8471/__staging/clock -d '{"now":"2027-01-27T14:30:00Z"}'   # ou {"now":null}
curl -s localhost:8471/__staging/status        # relatório da DDL (falhas incluídas), relógio, contadores
curl -s localhost:8471/__staging/calls         # rotas do shim chamadas, com papel e status
curl -s localhost:8471/__staging/emails        # e-mails capturados
curl -s -X POST localhost:8471/__staging/sql -d '{"sql":"select * from bolao.pool_entries"}'  # superusuário DO BANCO EFÊMERO
```

Os dados de `seed` são sempre sintéticos (`qaNN@example.com`, "QA Staging NN"); os pools vêm das
próprias migrações. Nenhum dado de 2026 é criado: as linhas `main`/`br2026`/`cdb2026` de
`bolao_state` nascem vazias, só porque migrações antigas exigem que existam (as mesmas do teste
PGlite da PR #847).

### Smoke (exemplo Playwright)

```bash
PGLITE_DIR=… node scripts/staging/smoke.mjs
```

Abre `/bolao/br2027/` no staging, preenche o formulário de verdade e prova: `submit_entry` é
**recusado** com a allowlist vazia (HTTP 400 `submit_entry: competicao invalida`, 0 linhas);
aplica no banco efêmero a ativação documentada; salva de novo pelo navegador e confere a linha em
`bolao.pool_entries`, `bolao_entry_private` (PII só lá), `classification_predictions`, a projeção
pública como anon (sem PII), a tela (comprovante e Ranking), o comprovante **capturado**; depois
mostra o relógio do navegador (`?staging_now=`) travando o formulário e o prazo do servidor
recusando depois de mover `entry_cutoff_at`. Lista todas as requisições externas bloqueadas.
Fica fora do CI (precisa do PGlite). As partes puras (shim e reescritas) têm teste hermético no CI:
`scripts/staging/test_staging_shim.mjs` (gate `staging-shim`).

## Rotas emuladas (levantadas com grep nos apps)

| Rota | Quem usa hoje |
|---|---|
| `POST /rest/v1/rpc/<fn>` | br2026/br2027 `submit_entry`; cdb2026 `cdb_my_entry`, `cdb_save_my_picks`; powerball `lottery_public_open_draws` |
| `GET /rest/v1/<relação>?id=eq.X&select=…` | br2026/br2027/cdb2026 (`select=state`), copa2026 via supabase-js (`select=state,updated_at`) |
| `in.(…)`, `neq/gt/gte/lt/lte`, `is.null/true/false`, `order`, `limit`, `offset`, `Accept: application/vnd.pgrst.object+json` | verificações de `docs/bolao/2027_DB_MIGRATIONS.md` |

Comportamento: argumentos nomeados extraídos com `json_to_record` e escolha de sobrecarga como o
PostgREST (chaves = parâmetros nomeados; sem DEFAULT = obrigatório; 0 → 404 `PGRST202`); erro no
formato `{code,message,details,hint}` com o mapa SQLSTATE→HTTP publicado do PostgREST (`P0001`
→ 400, `42501` → 401 anon / 403 service_role, `23505` → 409 …); corpo das leituras via
`json_agg`, `Content-Range`. Chave: qualquer `sb_publishable_*` (a do `config.js`) ou a anon local
→ `anon`; a service local (`staging-out/keys.json`, nova a cada processo) → `service_role`; sem
chave/errada → 401.

**Recusado com `STAGING_UNSUPPORTED`** (nunca fingido): `or/and/not`, `like/ilike/fts`, embed,
alias, cast e caminho JSON em `select`, escrita em tabela (`POST/PATCH/DELETE /rest/v1/<tabela>`
— os apps só escrevem por RPC desde N22), RPC por GET, corpo de RPC que não é objeto, schema ≠
`public`, Edge Functions (`/functions/v1/*` → 501; o `liveGateway` dos apps cai no snapshot).

## Relógio

- **Navegador**: `boot.js` (injetado como 1º script do `<head>`, origem `'self'`, CSP inalterado)
  troca `Date`/`Date.now`. Fonte: `?staging_now=ISO` na URL da página, ou o valor definido em
  `POST /__staging/clock` (vale a partir da próxima carga de página). O tempo continua correndo a
  partir do instante definido.
- **SQL**: `now()` do PostgreSQL **não é trocável** — as funções têm `SET search_path` e
  `pg_catalog.now()` vem antes de qualquer `public.now()`. Os prazos checados no servidor
  (`submit_entry` → `bolao.pools.entry_cutoff_at`, `cdb_save_my_picks`, `cdb_update_entry_picks`,
  `cdb_apply_operator_mutation`; lista medida em `GET /__staging/clock`) só "passam" movendo o
  prazo: `seed prazo pool=… cutoff=…`. Atenção: a projeção pública publica esse `cutoffAt`, então
  mover o prazo também muda o que o app mostra.

## E-mail

Como os e-mails saem hoje (descoberto no código):

- **Navegador** (br2026, br2027, copa2026): biblioteca `@emailjs/browser` do CDN → `emailjs.send()`
  (comprovante do participante + aviso ao admin), atrás do mesmo guard de isolamento da escrita.
  cdb2027/lib2027/copafem2027 não carregam EmailJS (`connect-src 'self'`).
- **Servidor** (workflows do GitHub): scripts Python que fazem POST na API REST do EmailJS
  (`bolao/cdb2026/scripts/send_*.py`, `bolao/br2026/scripts/send_round_email.py`,
  `bolao/copa2026/scripts/send_*`, loterias). **O staging não executa nenhum deles** — exigem
  credenciais e o host da API é fixo no código.

No staging, toda página servida tem a tag do EmailJS trocada por `/__staging/emailjs-stub.js`,
que grava `{serviceId, templateId, params}` em `staging-out/emails/*.json` e devolve sucesso. No
Playwright (`smoke.mjs`), toda requisição para fora de `127.0.0.1` é abortada e listada, sem
exceção por host; se ela tiver corpo (ex.: uma chamada à API de e-mail por fora do stub), o corpo
é gravado em `staging-out/emails/` antes de abortar.

## O que é fiel à produção

- A DDL é a do repositório, na ordem real; as funções (`submit_entry`, guardas G1–G5, projeção,
  `op_pool2027_*`) são as mesmas, executadas pelo PostgreSQL.
- Privilégios: anon/service_role com os GRANT/REVOKE das migrações; anon não lê `bolao_state` cru,
  não executa `op_*`.
- O app servido é o arquivo do disco; só mudam o host do Supabase no `config.js`, os
  `enabled` pedidos explicitamente, a tag do EmailJS e o `boot.js`. O CSP é idêntico.

## Diferenças conhecidas (lista honesta)

1. **PostgreSQL 16 (PGlite 0.2.17) × 17 na produção.** O privilégio `MAINTAIN` (PG17) sai dos
   GRANT do baseline adotado; o resto do GRANT fica.
2. **Ambiente** (mesmas trocas do teste PGlite da PR #847): `CONCURRENTLY` removido; `CREATE
   EXTENSION pgcrypto` removido (`gen_random_uuid`/`sha256` são do núcleo).
3. **Baselines adotados** (`PROVENANCE: BASELINE_ADOPTED_AT_CURRENT_STATE`) nunca foram executados
   em produção (`migration repair`). Aqui rodam comando a comando, tolerando só "já existe"
   (contado em `/__staging/status`); executá-los inteiros abortaria no primeiro objeto duplicado e
   perderia RLS e GRANTs.
4. **Uma migração não aplica**: `20260813230000_operator_approved_email_canonicalization.sql`
   corrige UM endereço real e aborta se não o achar (banco vazio). Com ela some
   `audit.operator_cleansing_decision` e a troca da constraint `legacy_entry_field_rule_chk` —
   nenhum caminho de app usa.
5. **Gateway/Kong do Supabase não existe**: sem limite de taxa, sem `x-deploy-sha`, mensagens de
   chave inválida aproximadas; sem JWT de usuário (só os dois papéis). `auth.*` lê
   `request.jwt.claims` como no Supabase (nenhuma migração usa hoje).
6. **Versão do PostgREST não medida**: RPC `void` responde 204 (comportamento das versões
   recentes); formatação de `json_agg` é a do PostgreSQL.
7. **CDN**: o `supabase-js` (usado só pelo copa2026) e qualquer outro recurso externo ficam
   bloqueados no Playwright; num navegador comum eles carregam do CDN (só leitura de biblioteca).
   O EmailJS nunca carrega — é sempre o stub.
8. **Service worker**: os apps registram `/bolao/sw.js`; o smoke bloqueia service workers. Num
   navegador comum, use janela anônima para não misturar cache com a produção.
9. **copafem2027 hoje não tem banco nem e-mail** (`database.provider: "none"`, `connect-src
   'self'`): o staging serve o app e tem o pool `copafem2027` no banco (fechado, sem escritor —
   `submit_entry` recusa mesmo allowlistado), mas o app não chama o shim até ganhar integração.
10. **Dados de jogos/classificação** vêm dos snapshots commitados de cada app (`data/*.json`), não
    do banco: o staging não simula resultados ao vivo.
