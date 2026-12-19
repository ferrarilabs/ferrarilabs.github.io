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
- `scripts/db/test_pools_2027_separation.mjs` (CI, estático, S1–S10: listas de pools, allowlist
  vazia + mutação, contrato com pool, projeção sem fonte de PII, sem toque em objeto do cdb2026,
  teto de literais 2026, ids 2026 nas pastas dos apps 2027, guardas presentes, contrato de
  ativação da allowlist com mutações);
- `scripts/db/test_pools_2027_separation_pglite.mjs` (local, executa a cadeia de DDL real num
  PostgreSQL 16 efêmero — PGlite — e exercita cada guarda, a ativação simulada, reaplicação e a
  imutabilidade de br2026/cdb2026/main). Inclui um teste A/B: as escritas reais de dia de jogo do
  cdb2026 (`cdb_apply_operator_mutation` create-tie/save-leg/lock-tie/clear-leg/set-payment, que
  grava `bolao_state`, `ties`, `matches`, `match_results`, `entry_payment_confirmation`; e o
  palpite via `cdb_mirror_entry_picks`, que grava `predictions`) rodam com as seis guardas ligadas
  e desligadas e produzem linhas idênticas. Instruções no cabeçalho. Último resultado: 16/16.
- `scripts/db/test_allowlist_activation_pglite.mjs` (local, PGlite: ativação documentada + reaplicação
  das migrações 2027 depois dela; ver "Ativação do BR2027"). Último resultado: 22/22.
- guardas "não publicado" dos apps: `copafem2027`, `lib2027`, `cdb2027` (todos estreitados igual: migração
  pode nomear o pool; `submit_entry` não pode aceitá-lo) e `br2027` (allowlist sem `br2027` ⇔
  `database.enabled:false`).

## Trilha de auditoria de palpites (`20261206120000_pools_2027_pick_audit_trail`, PR empilhada)

Pedido do organizador em 2026-12-06, depois que a auditoria da final do CDB2026 não conseguiu
provar que nenhum palpite de oitavas mudou depois do prazo (o estado só tem `updatedAt` por
entrada): "arrume isso para os próximos bolões para termos mais confiança".

- **Registro:** gatilho `pick_audit_trail` em `bolao.classification_predictions` (br2027, fase
  `entry` = `pools.entry_cutoff_at`) e `bolao.predictions` (fase = `competition_edition_phases`)
  grava em `bolao.pick_history` cada INSERT/UPDATE/DELETE de palpite de pool 2027: pool, entrada
  (id público), fase, chave (`g4:1`, `tie:<slug>`, `match:<slug>:<perna>`), valor antigo e novo,
  horário do servidor (`clock_timestamp()`), ator (papel do JWT ou usuário da sessão) e caminho.
  Mudança de prazo de pool/fase 2027 entra na mesma cadeia (`op = CUTOFF`).
- **Só-acrescenta:** sem GRANT para cliente; UPDATE/DELETE/TRUNCATE recusados por gatilho; cada
  linha encadeada por SHA-256 à anterior da mesma (pool, fase). Horário, ator, sequência e hashes
  são calculados no BEFORE INSERT — nem o dono consegue inserir linha com horário forjado.
- **Prazo no servidor:** palpite 2027 de fase fechada (ou sem prazo: NULL é fechado) falha com
  `PICK_CUTOFF_CLOSED`; prazo que já passou não muda. Única exceção, no editor SQL e na mesma
  transação: `select bolao.pick_cutoff_override_begin('<pool>', '<fase>', '<motivo>');` — fica em
  `bolao.pick_cutoff_overrides` (só-acrescenta) e público depois do prazo.
- **Leitura pública:** `POST /rest/v1/rpc/pool_pick_audit {"p_pool_id":"cdb2027"}` (anon) devolve,
  para cada fase cujo prazo JÁ passou, o histórico completo e os overrides; antes do prazo, nada.
  Sem e-mail/pagador/meio/participante.
- **Auditor:** `python3 bolao/shared/scripts/pick_history_audit.py --pool <pool>` recalcula a cadeia
  e reprova palpite mudado depois do prazo, override não reconhecido (`--acknowledge-override ID`)
  e (com `--anchor`) cadeia reescrita desde a última verificação.
- **Pré-envio dos e-mails de vencedores 2027:** `bolao/<app>/scripts/winners_precheck.py`
  roda o autoaudit de pontuação e depois o auditor com todas as fases fechadas; o gate
  `pick-audit-trail` reprova remetente/workflow de vencedores 2027 que não passe por ele.
- **Para os escritores de palpite que ainda vão existir (cdb2027/lib2027/copafem2027):** gravar em
  `bolao.predictions` (ou numa tabela `bolao.*predictions` nova COM o gatilho — o gate reprova sem),
  declarar `set_config('bolao.pick_write_path', '<nome da rpc>', true)`, e cadastrar o
  `cutoff_at` da fase ANTES de abrir palpites (sem prazo, a escrita é recusada).
- **Limite honesto:** o dono do banco pode desligar gatilhos; uma reescrita assim quebra a cadeia
  para quem guardou uma âncora antes (o pré-envio aceita `--anchor`).

Testes: `scripts/db/test_pick_audit_trail.mjs` (CI, forma), `bolao/shared/scripts/test_pick_history_audit.py`
(CI, auditor e pré-envio sobre fixtures gravados do banco real), `scripts/db/test_pick_audit_trail_pglite.mjs`
(local, comportamento no PostgreSQL + A/B do cdb2026).

Verificação pós-merge (somente leitura): `select count(*) from pg_trigger where tgname like '%pick%';`
→ 11; `has_table_privilege('anon','bolao.pick_history','select')` → f; anon
`rpc/pool_pick_audit {"p_pool_id":"cdb2027"}` → `history: []`; `{"p_pool_id":"cdb2026"}` → `null`.

## Ativação do BR2027 (PR própria, junto com `database.enabled:true`)

Não aplicar antes de o app ser publicado. Texto exato da migração (nome com timestamp do dia):

```sql
-- <timestamp>_submit_entry_activate_br2027.sql
begin;
create or replace function bolao.submit_entry_allowed_pools()
returns text[] language sql immutable set search_path = pg_catalog
as $$ select array['br2027']::text[] $$;
update bolao.pools set status = 'open' where slug = 'br2027' and status = 'frozen';
-- Prova REAPLICÁVEL (auditoria de 2026-12-07): nada aqui depende do relógio, do status nem de a
-- allowlist estar vazia — reaplicar este arquivo depois do prazo, ou com outro pool já ativo, passa.
do $verifica$
declare p text;
begin
  foreach p in array bolao.submit_entry_allowed_pools() loop
    begin
      perform public.submit_entry(p, 'x', 'x', '{}'::jsonb);
      raise exception 'ATIVACAO_SEM_ESCRITOR: % aceitou entrada invalida', p;
    exception when raise_exception then
      -- o endereço 'x' só é recusado DEPOIS da allowlist e do escritor normalizado
      if sqlerrm <> 'submit_entry: e-mail ausente ou com sintaxe invalida' then
        raise exception 'ATIVACAO_SEM_ESCRITOR: % (%)', p, sqlerrm;
      end if;
    end;
  end loop;
end
$verifica$;
commit;
```

**Contrato da migração de ativação** (auditoria de 2026-12-07; aplicado por
`activationProblems()` em `scripts/db/submit_entry_allowlist_state.mjs`, prova S10 de
`scripts/db/test_pools_2027_separation.mjs`):

- o NOME diz o que ela ativa: `<timestamp>_submit_entry_activate_<pool>[_<pool>…].sql`;
- A1: toda definição da allowlist, na cadeia inteira, é ⊆ pools ativados por migração de ativação
  até ali; A2: a de ativação põe na allowlist os pools do próprio nome e traz a prova reaplicável
  acima (marca `ATIVACAO_SEM_ESCRITOR`);
- A3: depois da primeira ativação, só migração de ativação redefine a allowlist;
- A4: nenhuma migração prova "allowlist vazia" sem tê-la redefinido vazia antes, no mesmo arquivo.

**Reaplicação depois da ativação — o que de fato acontece** (executado no PGlite,
`scripts/db/test_allowlist_activation_pglite.mjs`). A auditoria temia que a prova
`ALLOWLIST_NAO_VAZIA` de `20261203120300` abortasse qualquer reaplicação depois da ativação. Ela
NÃO aborta: a mesma migração redefine `bolao.submit_entry_allowed_pools()` vazia logo antes da
prova, então a prova é sempre verdadeira (é vácua, não frágil). O efeito real de reaplicar
`20261203120300` FORA DE ORDEM, sozinha, num banco ativado, é outro e falha FECHADO: a allowlist
volta a `[]` (o br2027 deixa de aceitar inscrição, `competicao invalida`) e o `submit_entry` volta ao
corpo de 12-03 (sem o ramo do copafem2027). Reaplicar as migrações 2027 EM ORDEM, com a de ativação
no lugar dela, termina com o br2027 certo (allowlist `['br2027']`, `open`, entradas intactas, nova
inscrição aceita). **Ressalva pré-existente, fora do escopo da allowlist:** nessa reaplicação,
`20261207120000_copafem2027_entry_writer` recusa de propósito (`COPAFEM2027_JOGO_DIVERGENTE`, depois
dos confrontos de `20261213120000` — C11 de `test_copafem2027_entry_pglite.mjs`) e a transação dela
volta inteira; então o `submit_entry` fica no corpo de 12-03, sem o ramo do copafem2027 (fechado
para ele, que ainda não está ativo). Recuperação de uma reaplicação fora de ordem: reaplicar as
migrações de ativação (restaura o br2027 — R6); o ramo do copafem2027 só volta com uma migração NOVA
que redefina o `submit_entry` (a de 12-07 não reaplica depois de 12-13) — decisão do organizador
antes da ativação do copafem2027. A migração de 12-03 não foi editada (está em produção desde #847).

Na mesma PR: `bolao/br2027/js/config.js` `database.enabled: true` e o teste
`bolao/br2027/tests/test_unpublished_scaffold.mjs` substituído pelas asserções do estado publicado
(nunca apagado). Quando a CBF publicar os horários, antecipar `entry_cutoff_at` (e o `cutoffAt` do
app) para kickoff − 1h — prazo só antecipa (R3).

## Escritor do COPAFEM2027 (`20261207120000_copafem2027_entry_writer`) — construído, FECHADO

Mesmo caminho de criação de entrada do br2027 (`submit_entry` → normalizado → espelho legado),
sem abrir nada: allowlist VAZIA, pool `frozen`, prazo `NULL`. NÃO MESCLAR sem autorização do
Eduardo (merge em `supabase/` implanta em produção).

- **Fases e jogos próprios:** a edição 2027 da Copa Feminina ganha as fases `grupos` (1) e
  `mata-mata` (2), ambas com `cutoff_at` NULL, e 64 jogos em `bolao.matches` com
  `provider_match_ref` prefixado pelo pool (`copafem2027:A-1` … `copafem2027:64`) — o índice de
  `provider_match_ref` é global e a Copa 2026 usa 73..104 sem prefixo; o prefixo impede colisão
  por construção. Lados: posição do sorteio (`A1`..`H4`) nos grupos, chave de semente (`1A`..)
  nas oitavas e referência estrutural (jogo de origem + `winner`/`loser`, padrão Q39-A1) das
  quartas à final. Nenhum time. Sem confronto (`bolao.ties`): jogo único, então G3 não se aplica.
  `scripts/db/test_copafem2027_entry_writer.mjs` exige a lista IGUAL à de
  `bolao/copafem2027/js/data.js`: se a FIFA mudar um pareamento (`pairingTbc`), o gate reprova até
  uma migração nova acertar os jogos (antes de qualquer entrada).
- **`submit_entry` revalida tudo no servidor:** `p_picks` = exatamente
  `{groupScores, groupTiebreaks, picks}`; 48 placares de grupo (as chaves são as dos jogos de
  grupo DA EDIÇÃO no banco), inteiros 0–20; `groupTiebreaks` só com grupos da edição, listas de 2
  a 4 posições do próprio grupo, sem repetição; 16 jogos do mata-mata com placar 0–20 e
  `advanceSide` A/B obrigatório e coerente com placar decisivo. Uma mensagem por regra
  (`submit_entry: placar invalido no jogo …`, `… advanceSide incoerente com o placar no jogo …`,
  `… groupTiebreaks[X]: posicao fora do grupo`, etc.). O ramo do br2027 é o mesmo texto.
- **O servidor recalcula a classificação prevista** (autorização do Eduardo, 2026-12-07: "faz o
  servidor recalcular") — `bolao.copafem2027_group_standings` (+ `_h2h`, `_tally`, funções puras sem
  GRANT), regulamento FIFA 2027 art. 13.1, a MESMA regra de `fixture_core.js` (`criteria:
  "fifaWwc2027"`) e de `audit_scoring.py standings()`: empatadas em pontos → pontos/saldo/gols pró
  entre elas, reaplicado às que restarem enquanto separar alguém; senão saldo e gols pró gerais, em
  ordem; o resto = escolha do participante. Regra de aceitação:
  - todo empate que decide 1º/2º tem de estar ESCOLHIDO (a ordem cita todas as seleções do bloco)
    → senão `groupTiebreaks[X]: empate que decide 1o/2o sem escolha (X1/X2…)`;
  - toda posição citada tem de estar num bloco resolvido pela escolha → senão
    `groupTiebreaks[X]: posicao fora de empate escolhido (…)`. É o que o app envia (ele guarda só as
    escolhas em vigor, inclusive as de empate de 3º/4º que o simulador pré-ordena, e descarta as que
    ficaram para trás). Escolha de 3º/4º é aceita; posição a mais, recusada.
  Nenhuma entrada aceita fica com o bracket indefinido. Paridade SQL == JS == Python provada em mais
  de 12 mil grupos gerados (`test_copafem2027_entry_pglite.mjs`, C14).
- **O que é gravado (mínimo canônico):** `bolao.predictions` — 48 linhas de grupo (placar) + 16
  do mata-mata (placar + lado que avança); `bolao.classification_predictions` — escolhas de
  empate, zona `tiebreak:<grupo>`, ordinal = ordem escolhida, valor = posição do sorteio. PII só
  em `bolao.participants`/`bolao_entry_private`; idempotência `submit_entry:copafem2027`.
  **Seleções e sementes NÃO são gravadas:** o bracket de cada entrada é derivado na pontuação dos
  próprios placares + escolhas de empate (`audit_scoring.py predicted_seeds`, app `predict()`),
  e não são gravadas; o servidor só usa a classificação para aceitar/recusar (item acima). Se o
  critério mudar de novo, a função SQL muda junto (migração) — o gate `copafem2027-entry-writer`
  (W8) reprova se o `standingsCriteria`/pontos do app deixarem de ser os implementados no servidor.
- **Trilha:** cada linha passa pelo gatilho `predictions_pick_audit` (fase `grupos`/`mata-mata`,
  prazo da fase) ou `classification_predictions_pick_audit` (fase `entry`, prazo do pool), com
  caminho `rpc:submit_entry`; G1 recusa palpite apontando para jogo de outra edição.
- **Projeção:** `bolao.pool2027_public_document('copafem2027')` emite `groupScores`,
  `groupTiebreaks` e `picks` de cada entrada (mesma forma do app); br2027/cdb2027/lib2027 iguais.
- Testes: `scripts/db/test_copafem2027_entry_writer.mjs` (CI, estático),
  `scripts/db/test_copafem2027_entry_pglite.mjs` (local, PGlite) e
  `scripts/staging/e2e_copafem2027.mjs` (local, Playwright no staging).

## Ativação do COPAFEM2027 (PR de publicação, junto com `database.enabled:true`)

Não aplicar antes de o app ser publicado. Texto da migração (nome com timestamp do dia). O prazo é
ÚNICO (decisão de 2026-12-03): pool e as duas fases recebem o MESMO instante, na mesma transação.
`<PRAZO_UTC>` = 1h antes do pontapé inicial da abertura (A-1, 24/06/2027) quando a FIFA publicar os
horários — **decisão pendente** (horário ainda DESCONHECIDO); deve ser igual a `stages.groupCutoffIso`
do app. Se o br2027 já estiver ativo, a allowlist vira `array['br2027','copafem2027']`.

```sql
-- <timestamp>_submit_entry_activate_copafem2027.sql
begin;
create or replace function bolao.submit_entry_allowed_pools()
returns text[] language sql immutable set search_path = pg_catalog
as $$ select array['copafem2027']::text[] $$;
update bolao.pools set entry_cutoff_at = '<PRAZO_UTC>'::timestamptz
 where slug = 'copafem2027' and entry_cutoff_at is null;
update bolao.competition_edition_phases ph set cutoff_at = pl.entry_cutoff_at
  from bolao.pools pl
 where pl.slug = 'copafem2027' and ph.competition_edition_id = pl.competition_edition_id
   and ph.slug in ('grupos', 'mata-mata') and ph.cutoff_at is null;
update bolao.pools set status = 'open' where slug = 'copafem2027' and status = 'frozen';
-- Prova REAPLICÁVEL — a mesma da ativação do br2027 (ver lá).
do $verifica$
declare p text;
begin
  foreach p in array bolao.submit_entry_allowed_pools() loop
    begin
      perform public.submit_entry(p, 'x', 'x', '{}'::jsonb);
      raise exception 'ATIVACAO_SEM_ESCRITOR: % aceitou entrada invalida', p;
    exception when raise_exception then
      if sqlerrm <> 'submit_entry: e-mail ausente ou com sintaxe invalida' then
        raise exception 'ATIVACAO_SEM_ESCRITOR: % (%)', p, sqlerrm;
      end if;
    end;
  end loop;
end
$verifica$;
commit;
```

Na mesma PR: `bolao/copafem2027/js/config.js` `preview: false`, `database.enabled: true`,
`emailjs.enabled: true` (com os textos do e-mail aprovados), o CSP do `index.html` abrindo
`connect-src` para o Supabase/EmailJS e a tag do `@emailjs/browser`, e o
`scripts/test_unpublished_guard.mjs` substituído pelas asserções do estado publicado (nunca apagado).

## Reenvio de comprovante (`20261218120000_pool2027_receipt_resend_request`) — construído, DESLIGADO

Decisão do organizador (2026-12-18): o participante pode pedir o reenvio do próprio comprovante.
Hoje o comprovante sai do navegador (EmailJS) para o endereço digitado na inscrição, e o navegador
nunca recebe e-mail de volta. O reenvio, então, é do SERVIDOR: o navegador só pede.

- **RPC (anon):** `POST /rest/v1/rpc/request_receipt_resend {"p_pool_id":"br2027","p_email":"…"}`
  → `{"ok": true}` SEMPRE que o pool está ativo e o e-mail tem sintaxe válida — e-mail registrado,
  não registrado ou pedido barrado por limite dão a MESMA resposta. Erros (não revelam existência):
  `request_receipt_resend: competicao invalida` (pool fora da allowlist, fora da lista 2027 ou de
  edição < 2027) e `request_receipt_resend: e-mail ausente ou com sintaxe invalida`.
- **Destino = e-mail REGISTRADO.** O digitado é só chave de busca (`lower(trim())`) contra
  `bolao.participants.email` das `pool_entries` NÃO removidas daquele pool; nunca é gravado. A fila
  (`bolao.outbox_events`, `event_type = 'pool2027.receipt_resend'`) recebe só
  `{"pool": "<slug>", "entryId": "<uuid>"}`, chave `pool2027.receipt_resend:<slug>:<entryId>:d<dia UTC>`,
  `on conflict do nothing`.
- **Limites** (`bolao.receipt_resend_limits()`, o único lugar; mudar = migração nova):

  | chave | valor | o quê |
  |---|---|---|
  | `entry_min_interval_hours` | 24 | por entrada: 1 reenvio enfileirado a cada 24h |
  | `entry_week_cap` | 3 | por entrada: no máximo 3 em 7 dias |
  | `email_per_hour` | 3 | pedidos/hora por hash do e-mail normalizado (todos os pools) |
  | `network_per_hour` | 10 | pedidos/hora por hash do IP (`cf-connecting-ip`, senão 1º de `x-forwarded-for`); sem cabeçalho = balde compartilhado `none` |
  | `max_entries_per_request` | 10 | entradas enfileiradas por pedido |

  Todo pedido conta nos baldes do solicitante (inclusive o que não acha nada e o barrado).
- **Log:** `bolao.receipt_resend_requests` — sha256 do e-mail normalizado e do IP, origem do IP,
  resultado (`queued`/`no_match`/`throttled_requester`/`throttled_entry`), quantas casaram, ids
  enfileirados, horário. Sem e-mail nem IP crus. RLS forçada, zero políticas, sem GRANT a cliente.
- **Resolvedor do consumidor (só service_role):**
  `public.op_pool2027_receipt_resend_recipient(p_outbox_event_id uuid)` →
  `(allowed, recipient, pool, entry_id, entry_name, reason)`. Só devolve o endereço REGISTRADO
  (`bolao.participants.email`, aparado) para evento `pool2027.receipt_resend`, canal `email`,
  `pending`/`in_flight`, payload exatamente `{pool, entryId}`, pool 2027 AINDA na allowlist,
  entrada desse pool não removida, participante não redigido e `bolao_entry_private` (se houver)
  com o mesmo e-mail. Senão `allowed = false`, `recipient = NULL` e `reason` ∈
  `EVENTO_INEXISTENTE`, `TIPO_ERRADO`, `EVENTO_LIQUIDADO`, `PAYLOAD_INVALIDO`, `POOL_NAO_ATIVO`,
  `ENTRADA_INDISPONIVEL`, `EMAIL_DIVERGENTE`.
- **Fora do escopo desta migração:** o consumidor de entrega. Ele (PR própria, junto com a
  ativação) faz `claim_outbox_event(p_event_type => 'pool2027.receipt_resend')` → resolvedor →
  renderiza o comprovante EXISTENTE do app → `reserve_delivery` → `settle_outbox_event`
  (`permanent_failure` quando `allowed = false`). Nenhum texto de e-mail novo.
- **Ressalvas conhecidas:** o tempo de resposta difere um pouco entre casou/não casou (há INSERT
  na fila); o hash do e-mail é sha256 sem segredo (quem tem o log e um palpite confirma o palpite —
  o log não tem GRANT para cliente); o IP vem de cabeçalho repassado pelo proxy (se um cliente
  conseguir forjá-lo, o limite por rede cai, mas o por e-mail e o por entrada continuam); um
  terceiro que digite o e-mail de alguém pode gastar o limite daquela entrada (o comprovante vai,
  no máximo, para o dono, 1×/24h).
- Testes: `scripts/db/test_receipt_resend_request.mjs` (CI, estático: allowlist vazia + contrato de
  ativação com mutações) e `scripts/db/test_receipt_resend_pglite.mjs` (local, PGlite).

### Ativação do reenvio (PR própria, JUNTO com o consumidor de entrega)

Não aplicar sem o consumidor no mesmo PR: sem ele a fila só acumula e a resposta `{"ok": true}`
vira promessa vazia. Texto exato (nome com timestamp do dia; `<POOLS>` = os pools ativados,
ex. `'br2027'` ou `'br2027','copafem2027'` — a lista inteira, porque a função é redefinida):

```sql
-- <timestamp>_receipt_resend_activate_<pool>[_<pool>…].sql
begin;
create or replace function bolao.receipt_resend_allowed_pools()
returns text[] language sql immutable set search_path = pg_catalog
as $$ select array[<POOLS>]::text[] $$;
-- Prova REAPLICÁVEL: todo pool da allowlist passa pela allowlist, pela lista 2027 e pela edição
-- e só então é recusado pela sintaxe do e-mail. Pool de 2026 (ou desconhecido) aborta a migração.
do $verifica$
declare p text;
begin
  foreach p in array bolao.receipt_resend_allowed_pools() loop
    begin
      perform public.request_receipt_resend(p, 'x');
      raise exception 'RESEND_ATIVACAO_INVALIDA: % aceitou e-mail invalido', p;
    exception when raise_exception then
      if sqlerrm <> 'request_receipt_resend: e-mail ausente ou com sintaxe invalida' then
        raise exception 'RESEND_ATIVACAO_INVALIDA: % (%)', p, sqlerrm;
      end if;
    end;
  end loop;
end
$verifica$;
commit;
```

Contrato (gate `receipt-resend-request`): o NOME diz o que ativa
(`<timestamp>_receipt_resend_activate_<pool>[_<pool>…].sql`); só migração de ativação põe pool na
allowlist, e só pool 2027 nomeado em alguma ativação até ali; a de ativação traz a prova acima
(`RESEND_ATIVACAO_INVALIDA`); allowlist não vazia exige um consumidor no repositório (arquivo em
`bolao/` que não seja teste e cite `pool2027.receipt_resend` e
`op_pool2027_receipt_resend_recipient`). Reaplicar `20261218120000` depois da ativação devolve a
allowlist VAZIA (falha fechado); recuperação = reaplicar a migração de ativação.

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
