# Banco 2027 — migrações dos pools separados

Autorização: Eduardo, 2026-12-03 ("pode aplicar a migração do banco ... lembre-se que tudo deve
ser separado"). Plano de origem: `docs/bolao/2027_PLAN.md` §4 e o `docs/DATABASE_PLAN.md` de cada
app. A integração Supabase–GitHub aplica as migrações no merge em `main`, antes do deploy de
funções; por isso todas são reaplicáveis (gate `migration-idempotency` e teste executado).

**Janela de merge:** decisão do coordenador — NÃO antes da final do CDB2026 (2026-12-06); alvo
2026-12-07, depois do e-mail de vencedores, porque as guardas são gatilhos em tabelas do caminho
de escrita vivo do cdb2026.

## O que foi aplicado (5 migrações)

| Migração | O que faz |
|---|---|
| `20261203120000_pools_2027_registry` | Edição 2027 própria, pool próprio (`frozen`), taxa US$5 e linha legada em `bolao_state` para `br2027`, `cdb2027`, `lib2027`, `copafem2027`. BR/CDB reaproveitam só a *competição* durável de 2026 (chave ano a ano); Libertadores e Copa Feminina ganham competição nova. Prazo: só `br2027` (2027-01-27T15:00Z, fallback do app); os outros ficam `NULL` (horários DESCONHECIDOS) — e `NULL` é fechado. |
| `20261203120100_pools_2027_isolation_guards` | Separação no DADO (G1–G5), ver abaixo. Só atua quando um dos lados é de edição ≥ 2027: linhas 100% de 2026 seguem iguais. |
| `20261203120200_pools_2027_public_projection` | `bolao_state_normalized_public` passa de 3 para 7 linhas. As 3 de 2026 continuam servidas pelas mesmas funções; as 4 de 2027 por `bolao.pool2027_public_document(slug)` — lista de permissão de campos, só modelo normalizado, dono delimitado `bolao_public_reader`, slug fora da lista devolve `NULL`. |
| `20261203120300_submit_entry_normalized_writer_2027` | Caminho normalizado de criação de entrada (participante + `pool_entries` + `classification_predictions` + `bolao_entry_private` + `request_idempotency`), documento legado como espelho derivado da projeção. **Allowlist continua VAZIA** (agora em `bolao.submit_entry_allowed_pools()`). Operador: `op_pool2027_confirm_payment` e `op_pool2027_remove_entry`, só `service_role`. |
| `20261203120400_pool_entry_access_scope` | `bolao.pool_entry_access`: credencial de entrada com `pool_id` obrigatório, token único por `(pool_id, token_hash)`, guarda de mesmo pool, sem GRANT. Sem consumidor ainda — existe para que nenhum app 2027 reaproveite `cdb_entry_access` (sem coluna de pool). |

Rollbacks: `supabase/rollbacks/<mesmo nome>.rollback.sql`, ordem inversa, cada um recusa se
houver dado real de 2027.

## Como a separação é garantida

1. **Ids próprios:** quatro `pool_id` (uuid), quatro `competition_edition_id`, quatro linhas
   `bolao_state` com `id = slug`, uma taxa vigente por pool. A migração de registro aborta se um
   pool 2027 apontar para edição que não é a sua ou se dois pools dividirem edição.
2. **Id canônico de entrada:** um uuid gerado pelo servidor, igual em `pool_entry_id`,
   `legacy_entry_id`, `entries[].id` e `bolao_entry_private.entry_ref`. Global e não reaproveitável.
3. **Escrita escopada:** `submit_entry` resolve o pool uma vez e todas as escritas usam esse
   valor; idempotência no contrato `submit_entry:<slug>` (o mesmo `clientRef` em dois pools nunca
   devolve a entrada do outro). Só `br2027` tem escritor; qualquer outro pool é recusado mesmo se
   allowlistado por engano.
4. **Guardas no dado** (falham com `POOL_SCOPE_VIOLATION` / `POOL_2027_LEGACY_FENCE`):
   - G1 `bolao.predictions`: palpite e jogo/confronto da mesma edição do pool da entrada;
   - G2 `bolao.entry_payment_confirmation`: confirmação e entrada do mesmo pool;
   - G3 `bolao.ties`: slug de confronto de edição ≥ 2027 não colide com slug de outra edição (as
     funções do cdb2026 juntam palpite a confronto por slug sem filtrar edição);
   - G4 `bolao.pool_entries`: entrada ≥ 2027 não troca de pool;
   - G5 `public.bolao_state`: linhas 2027 só mudam pelo escritor normalizado (as `op_*` legadas
     aceitam qualquer `p_pool_id` e divergiriam do normalizado).
5. **Operador escopado:** `op_pool2027_*` só aceita entrada que pertence ao pool informado.
6. **PII:** e-mail/pagador/meio só em `bolao.participants` e `bolao_entry_private`. Nem o
   espelho legado nem a projeção têm caminho para eles (a projeção não lê essas tabelas).
7. **2026 intocado:** nenhuma função do cdb2026/copa2026/br2026 é redefinida; as políticas de
   `anon` sobre `bolao_state` (só `main`/`br2026`) não são estendidas.

**Testes que provam:**
- `scripts/db/test_pools_2027_separation.mjs` (CI, estático, S1–S9: listas de pools, allowlist
  vazia + mutação, contrato com pool, projeção sem fonte de PII, sem toque em objeto do cdb2026,
  teto de literais 2026, ids 2026 nas pastas dos apps 2027, guardas presentes);
- `scripts/db/test_pools_2027_separation_pglite.mjs` (local, executa a cadeia de DDL real num
  PostgreSQL 16 efêmero — PGlite — e exercita cada guarda, a ativação simulada, reaplicação e a
  imutabilidade de br2026/cdb2026/main). Inclui um teste A/B: as escritas reais de dia de jogo do
  cdb2026 (`cdb_apply_operator_mutation` create-tie/save-leg/lock-tie/clear-leg/set-payment, que
  grava `bolao_state`, `ties`, `matches`, `match_results`, `entry_payment_confirmation`; e o
  palpite via `cdb_mirror_entry_picks`, que grava `predictions`) rodam com as seis guardas ligadas
  e desligadas e produzem linhas idênticas. Instruções no cabeçalho. Último resultado: 16/16.
- guardas "não publicado" dos apps: `copafem2027`, `lib2027`, `cdb2027` (todos estreitados igual: migração
  pode nomear o pool; `submit_entry` não pode aceitá-lo) e `br2027` (allowlist sem `br2027` ⇔
  `database.enabled:false`).

## Ativação do BR2027 (PR própria, junto com `database.enabled:true`)

Não aplicar antes de o app ser publicado. Texto exato da migração (nome com timestamp do dia):

```sql
-- <timestamp>_submit_entry_activate_br2027.sql
begin;
create or replace function bolao.submit_entry_allowed_pools()
returns text[] language sql immutable set search_path = pg_catalog
as $$ select array['br2027']::text[] $$;
update bolao.pools set status = 'open' where slug = 'br2027' and status = 'frozen';
commit;
```

Na mesma PR: `bolao/br2027/js/config.js` `database.enabled: true` e o teste
`bolao/br2027/tests/test_unpublished_scaffold.mjs` substituído pelas asserções do estado publicado
(nunca apagado). Quando a CBF publicar os horários, antecipar `entry_cutoff_at` (e o `cutoffAt` do
app) para kickoff − 1h — prazo só antecipa (R3).

## Adiado (próximas migrações)

1. **Chave/confrontos de cdb2027, lib2027, copafem2027 (lição R1).** `bolao.ties.shape text not
   null check (shape in ('single','two_leg'))` derivado da fase no servidor; `bolao.matches.leg`
   coerente com a forma (gatilho); RPCs de operador por slot; `submit_entry`/atualização de palpite
   com escritor por pool. Decisão pendente imposta por G3: os slugs de confronto 2027 têm de ser
   distintos dos de 2026 (prefixo do pool, ex. `cdb2027:f5-1`) **ou** as funções do cdb2026 passam a
   filtrar edição — G3 recusa a colisão até lá.
2. **`deletedResults` do copa2026** lista todo resultado substituído do banco, de qualquer edição.
   Não vaza hoje (não há resultado 2027); a migração de resultados 2027 deve escopar esse ramo
   (ou provar que nenhum resultado 2027 é substituído) antes do primeiro resultado.
3. **Chaves de ledger/e-mail dos apps 2027** têm de conter o pool (`cdb2027:<fase>:<confronto>:<perna>`),
   porque as fases repetem os ids de 2026; idem qualquer busca de comprovante/código, que deve usar
   `bolao.pool_entry_access` filtrando por pool.
4. **Edge Function `live-football`**: mapa `br2027 → bra.1`, `cdb2027 → bra.copa_do_brazil`,
   `lib2027 → conmebol.libertadores` (dos DATABASE_PLAN.md), `copafem2027 → <slug ESPN DESCONHECIDO,
   conferir>` (superfície `EDGE_FUNCTIONS`, PR própria).

## Verificação pós-merge (somente leitura)

1. Check `Supabase Preview` do commit de merge verde.
2. SQL (editor do Supabase, leitura):
   ```sql
   select version from supabase_migrations.schema_migrations where version like '20261203%' order by 1;  -- 5 linhas
   select pl.slug, pl.status, pl.entry_cutoff_at, ce.season_start_year, f.fee_amount, f.currency
     from bolao.pools pl join bolao.competition_editions ce using (competition_edition_id)
     join bolao.pool_fee_schedule f on f.pool_id = pl.pool_id and f.effective_to is null
    where pl.slug like '%2027' order by 1;                       -- 4 linhas, frozen, 2027, 5.00 USD
   select count(distinct competition_edition_id) from bolao.pools where slug like '%2027';  -- 4
   select bolao.submit_entry_allowed_pools();                    -- {}
   select tgname from pg_trigger where tgname in ('predictions_pool_scope_guard',
     'entry_payment_confirmation_pool_scope_guard','ties_slug_isolation_guard',
     'pool_entries_pool_immutable_guard','bolao_state_pool2027_fence','pool_entry_access_scope_guard');  -- 6
   select has_function_privilege('anon','public.op_pool2027_confirm_payment(text,uuid,boolean)','execute'),
          has_function_privilege('anon','public.submit_entry(text,text,text,jsonb,text,text,text)','execute');  -- f, t
   select count(*) from bolao.pool_entries pe join bolao.pools pl using (pool_id) where pl.slug like '%2027';  -- 0
   ```
3. Anon (como o navegador): `GET /rest/v1/bolao_state_normalized_public?select=id` → 7 ids;
   `?id=in.(br2027,cdb2027,lib2027,copafem2027)&select=id,state` → `entries: []`, sem
   `participantEmail`/`payerName`/`paymentMethod`/`@`.
4. 2026 inalterado: `select id, md5(state::text) from public.bolao_state_normalized_public where
   id in ('br2026','cdb2026','main')` antes e depois do merge — mesmos hashes.
5. `POST /rest/v1/rpc/submit_entry` com `p_pool_id: "br2027"` → HTTP 400
   `submit_entry: competicao invalida` (recusa antes de qualquer escrita).
