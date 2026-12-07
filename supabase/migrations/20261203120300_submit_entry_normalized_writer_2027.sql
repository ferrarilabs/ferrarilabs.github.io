--
-- 20261203120300_submit_entry_normalized_writer_2027.sql
--
-- ═══ O CAMINHO NORMALIZADO DE CRIAÇÃO DE ENTRADA — CONSTRUÍDO, E AINDA FECHADO ════════════════
--
-- `20260813190000_submit_entry_pool_allowlist.sql` deixou a allowlist do `submit_entry` VAZIA e
-- escreveu que nenhum caminho normalizado de criação de entrada seria construído "até uma
-- competição reabrir", porque isso exigiria decidir qual id de entrada é canônico. O BR2027 é essa
-- reabertura. Esta migração constrói o caminho e toma a decisão — e NÃO abre inscrição nenhuma.
--
-- ─── AS QUATRO CONDIÇÕES DAQUELA MIGRAÇÃO, UMA A UMA ────────────────────────────────────────
--
--   1. janela de inscrição genuinamente aberta  → AINDA NÃO. O BR2027 não está publicado
--      (database.enabled:false). Por isso a allowlist continua VAZIA aqui. Ela agora mora numa
--      função própria, `bolao.submit_entry_allowed_pools()`, para que a ativação seja uma
--      migração curta e revisável (texto exato em docs/bolao/2027_DB_MIGRATIONS.md) — e o pool
--      também precisa estar `status = 'open'` em bolao.pools. Duas chaves, ambas por migração.
--   2. prazo com semântica definida e aplicada AQUI → bolao.pools.entry_cutoff_at, relógio do
--      SERVIDOR. Prazo NULO = FECHADO (antes, ausência de cutoffAt deixava o pool ABERTO — foi
--      exatamente o buraco do cdb2026/main que a migração de 13/08 descreveu).
--   3. escritor normalizado → existe: bolao.participants + bolao.pool_entries +
--      bolao.classification_predictions + public.bolao_entry_private + bolao.request_idempotency,
--      e o documento legado vira ESPELHO derivado do normalizado na mesma transação. Só o br2027
--      tem escritor de palpite; para qualquer outro pool a função recusa mesmo que alguém o ponha
--      na allowlist (falha fechado).
--   4. modelo de autorização → o MESMO ratificado do BR2026: chamável por anon (é a inscrição
--      pública), o servidor atribui o id, monta a entrada campo a campo, ignora tudo que o
--      cliente mandar fora dos argumentos; edição e pagamento são de OPERADOR (service_role).
--
-- ─── ID CANÔNICO DE ENTRADA (a decisão "Q33-A1-shaped") ─────────────────────────────────────
--
-- UM id, um uuid gerado pelo servidor, idêntico nos quatro lugares:
--     bolao.pool_entries.pool_entry_id = bolao.pool_entries.legacy_entry_id
--       = entries[].id no documento e na projeção = bolao_entry_private.entry_ref (texto)
-- Sem prefixo `e_`: `legacy_entry_id` e as chaves de `paid{}`/`deletedIds[]` são uuid no modelo
-- normalizado (20260813100000/120000), e um segundo formato reabriria o mapeamento que Q33-A1
-- precisou reconstruir para 25 de 46 entradas.
--
-- ─── SEPARAÇÃO ──────────────────────────────────────────────────────────────────────────────
--
--   · o pool é resolvido UMA vez (`p_pool_id` → bolao.pools.pool_id) e toda escrita usa esse
--     valor; a idempotência é por pool (contrato `submit_entry:<slug>`): o mesmo clientRef em dois
--     pools cria duas entradas e NUNCA devolve a entrada do outro pool;
--   · PII (e-mail, pagador, meio) só vai para bolao.participants e public.bolao_entry_private —
--     nunca para o documento legado (que espelha a projeção pública) nem para a projeção;
--   · as guardas de 20261203120100 recusam no dado qualquer referência cruzada.
--
-- ─── O QUE MUDA PARA OS POOLS DE 2026 ───────────────────────────────────────────────────────
--
-- Nada observável: a allowlist era vazia e continua vazia, e a recusa usa o MESMO texto
-- ('submit_entry: competicao invalida'). O ramo que gravava só o documento legado deixa de existir
-- — nenhuma competição pode voltar a receber entrada sem escritor normalizado.
--
-- ROLLBACK: supabase/rollbacks/20261203120300_submit_entry_normalized_writer_2027.rollback.sql
--

begin;

-- ── A ALLOWLIST — VAZIA POR DESENHO ─────────────────────────────────────────────────────────
create or replace function bolao.submit_entry_allowed_pools()
returns text[]
language sql
immutable
set search_path = pg_catalog
as $$
  -- VAZIA. Um pool só entra aqui por migração, quando as quatro condições do cabeçalho de
  -- 20260813190000 valem para ele. Ativação do BR2027: docs/bolao/2027_DB_MIGRATIONS.md.
  select array[]::text[]
$$;
comment on function bolao.submit_entry_allowed_pools() is
  'Allowlist de submit_entry. VAZIA por desenho; so muda por migracao revisada. Ver o cabecalho '
  'de 20260813190000 (quatro condicoes) e docs/bolao/2027_DB_MIGRATIONS.md (ativacao do br2027).';
revoke all on function bolao.submit_entry_allowed_pools() from public;

-- ── ESPELHO LEGADO — derivado do normalizado, nunca o contrário ─────────────────────────────
--
-- Reescreve entries/paid/deletedIds (e cutoffAt) do documento legado a partir da projeção pública
-- do MESMO pool. Como a projeção é sem PII por lista de permissão, o espelho também é. Só passa
-- pela cerca G5 porque liga a flag de transação do escritor de 2027.
create or replace function bolao.pool2027_sync_legacy(p_pool_slug text)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_doc jsonb;
begin
  if p_pool_slug is null or p_pool_slug not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'pool2027_sync_legacy: pool fora da lista: %', p_pool_slug;
  end if;
  v_doc := bolao.pool2027_public_document(p_pool_slug);
  if v_doc is null then
    raise exception 'pool2027_sync_legacy: pool % sem registro normalizado', p_pool_slug;
  end if;

  perform set_config('bolao.pool2027_writer', 'on', true);
  update public.bolao_state s
     set state = public._bolao_touch(
                   s.state
                   || jsonb_build_object('entries',    v_doc->'entries',
                                         'paid',       v_doc->'paid',
                                         'deletedIds', v_doc->'deletedIds')
                   || case when v_doc->>'cutoffAt' is not null
                           then jsonb_build_object('cutoffAt', v_doc->'cutoffAt') else '{}'::jsonb end),
         updated_at = now()
   where s.id = p_pool_slug;
  if not found then
    perform set_config('bolao.pool2027_writer', 'off', true);
    raise exception 'pool2027_sync_legacy: linha legada % ausente', p_pool_slug;
  end if;
  perform set_config('bolao.pool2027_writer', 'off', true);
end
$$;
comment on function bolao.pool2027_sync_legacy(text) is
  'Espelha no documento legado (public.bolao_state, id = slug) as secoes entries/paid/deletedIds '
  'do pool 2027, derivadas de bolao.pool2027_public_document — logo sem PII. Unico caminho que '
  'passa pela cerca bolao_state_pool2027_fence.';
revoke all on function bolao.pool2027_sync_legacy(text) from public;

-- ── SUBMIT_ENTRY ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_entry(p_pool_id text, p_entry_name text, p_participant_email text, p_picks jsonb, p_payer_name text DEFAULT NULL::text, p_payment_method text DEFAULT NULL::text, p_client_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- Allowlist: VAZIA até a migração de ativação. Ver bolao.submit_entry_allowed_pools().
  v_allowed_pools text[] := bolao.submit_entry_allowed_pools();
  v_now        timestamptz := date_trunc('second', now());
  v_pool       uuid;
  v_status     bolao.pool_status;
  v_cutoff     timestamptz;
  v_year       integer;
  v_fee_id     uuid;
  v_fee_amount numeric(14,2);
  v_fee_cur    char(3);
  v_method     text;
  v_contract   text;
  v_prior      jsonb;
  v_participant uuid;
  v_id         uuid;
  v_g4 jsonb; v_sa6 jsonb; v_z4 jsonb;
  v_all text[];
  v_response   jsonb;
begin
  -- Competição permitida. Lista fechada: nada de criar pool novo por parâmetro.
  if p_pool_id is null or not (p_pool_id = any (v_allowed_pools)) then
    raise exception 'submit_entry: competicao invalida';
  end if;

  -- Só existe escritor normalizado de palpite para o br2027. Qualquer outro pool, mesmo
  -- allowlistado por engano, é recusado ANTES de qualquer escrita.
  if p_pool_id not in ('br2027') then
    raise exception 'submit_entry: competicao sem escritor normalizado';
  end if;

  if p_entry_name is null or length(trim(p_entry_name)) = 0 or length(p_entry_name) > 80 then
    raise exception 'submit_entry: entryName ausente ou fora do limite (1..80)';
  end if;

  if p_participant_email is null or length(p_participant_email) > 254
     or p_participant_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'submit_entry: e-mail ausente ou com sintaxe invalida';
  end if;

  if p_picks is null or jsonb_typeof(p_picks) <> 'object' then
    raise exception 'submit_entry: picks precisa ser objeto';
  end if;
  if length(p_picks::text) > 20000 then
    raise exception 'submit_entry: picks excede o tamanho maximo';
  end if;

  if p_payer_name is not null and length(p_payer_name) > 120 then
    raise exception 'submit_entry: payerName excede o limite';
  end if;
  -- O formulário manda 'CashApp'/'Zelle'/'Venmo'; a lista é comparada sem caixa e gravada em
  -- minúsculas. Não amplia a lista: só deixa de recusar a grafia que o próprio app envia.
  v_method := lower(nullif(trim(p_payment_method), ''));
  if v_method is not null and v_method not in ('zelle','venmo','cashapp','pix','other') then
    raise exception 'submit_entry: paymentMethod fora da lista permitida';
  end if;
  if p_client_ref is not null and (length(p_client_ref) = 0 or length(p_client_ref) > 100) then
    raise exception 'submit_entry: clientRef fora do limite (1..100)';
  end if;

  -- Pool resolvido UMA vez; a trava da linha serializa as inscrições deste pool (e só deste).
  select pl.pool_id, pl.status, pl.entry_cutoff_at, ce.season_start_year
    into v_pool, v_status, v_cutoff, v_year
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug = p_pool_id
     for update of pl;
  if v_pool is null or v_year < 2027 then
    raise exception 'submit_entry: estado inexistente para %', p_pool_id;
  end if;
  if v_status <> 'open' then
    raise exception 'submit_entry: competicao fechada';
  end if;

  -- Prazo, pelo relógio do servidor. Sem prazo = FECHADO.
  if v_cutoff is null or v_now >= v_cutoff then
    raise exception 'submit_entry: prazo encerrado em %', coalesce(v_cutoff::text, 'prazo nao definido');
  end if;

  -- Idempotência POR POOL: o mesmo clientRef devolve a entrada já criada NESTE pool.
  v_contract := 'submit_entry:' || p_pool_id;
  if p_client_ref is not null then
    select ri.response into v_prior
      from bolao.request_idempotency ri
     where ri.contract = v_contract and ri.idempotency_key = p_client_ref;
    if v_prior is not null then
      return v_prior || jsonb_build_object('created', false);
    end if;
  end if;

  -- Palpites do br2027: exatamente {g4:[4], sa6:[6], z4:[4]}, 14 clubes distintos.
  if (select count(*) from jsonb_object_keys(p_picks)) <> 3
     or not (p_picks ? 'g4' and p_picks ? 'sa6' and p_picks ? 'z4') then
    raise exception 'submit_entry: picks precisa ter exatamente g4, sa6 e z4';
  end if;
  v_g4 := p_picks->'g4'; v_sa6 := p_picks->'sa6'; v_z4 := p_picks->'z4';
  if jsonb_typeof(v_g4) <> 'array' or jsonb_array_length(v_g4) <> 4
     or jsonb_typeof(v_sa6) <> 'array' or jsonb_array_length(v_sa6) <> 6
     or jsonb_typeof(v_z4) <> 'array' or jsonb_array_length(v_z4) <> 4 then
    raise exception 'submit_entry: picks com tamanho invalido (g4=4, sa6=6, z4=4)';
  end if;
  if exists (select 1 from jsonb_array_elements(v_g4 || v_sa6 || v_z4) e
              where jsonb_typeof(e) <> 'string'
                 or length(trim(e #>> '{}')) = 0 or length(e #>> '{}') > 60) then
    raise exception 'submit_entry: cada palpite precisa ser um clube (texto 1..60)';
  end if;
  select array_agg(lower(trim(e #>> '{}'))) into v_all from jsonb_array_elements(v_g4 || v_sa6 || v_z4) e;
  if (select count(distinct x) from unnest(v_all) x) <> 14 then
    raise exception 'submit_entry: clube repetido entre os palpites';
  end if;

  -- Taxa vigente do pool (snapshot na entrada).
  select f.pool_fee_schedule_id, f.fee_amount, f.currency into v_fee_id, v_fee_amount, v_fee_cur
    from bolao.pool_fee_schedule f
   where f.pool_id = v_pool and f.effective_to is null and f.effective_from <= v_now;
  if v_fee_id is null then
    raise exception 'submit_entry: taxa vigente ausente para %', p_pool_id;
  end if;

  v_id := gen_random_uuid();

  -- Participante novo por inscrição: e-mail NÃO é identidade (20260812230000, Q33-A1). A fusão de
  -- pessoas é decisão de operador, nunca inferida aqui.
  insert into bolao.participants (display_name, email)
  values (coalesce(nullif(trim(p_payer_name), ''), trim(p_entry_name)), p_participant_email)
  returning participant_id into v_participant;

  insert into bolao.pool_entries
    (pool_entry_id, pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency,
     pool_fee_schedule_id, state, submitted_at, legacy_entry_id, display_label, is_demo)
  values
    (v_id, v_pool, v_participant, 'main', v_fee_amount, v_fee_cur,
     v_fee_id, 'submitted', v_now, v_id, trim(p_entry_name), false);

  insert into bolao.classification_predictions (pool_entry_id, zone, ordinal, club_name)
  select v_id, z.zone, e.ord::int, trim(e.v #>> '{}')
    from (values ('g4', v_g4), ('sa6', v_sa6), ('z4', v_z4)) as z(zone, arr)
    cross join lateral jsonb_array_elements(z.arr) with ordinality as e(v, ord);

  insert into bolao_entry_private (pool_id, entry_ref, participant_email, payer_name, payment_method)
  values (p_pool_id, v_id::text, p_participant_email, nullif(trim(p_payer_name), ''), v_method);

  v_response := jsonb_build_object('entryId', v_id::text, 'created', true);

  if p_client_ref is not null then
    insert into bolao.request_idempotency
      (contract, idempotency_key, payload_fingerprint, payload_version, response, money_bearing)
    values
      (v_contract, p_client_ref,
       encode(sha256(convert_to(p_pool_id || '|' || trim(p_entry_name) || '|' || p_picks::text, 'UTF8')), 'hex'),
       'submit_entry/2027.1', jsonb_build_object('entryId', v_id::text), false);
  end if;

  -- Documento legado: espelho derivado do normalizado, na MESMA transação.
  perform bolao.pool2027_sync_legacy(p_pool_id);

  return v_response;
end $function$;

-- O mesmo conjunto de papéis ratificado (ratified_rpc_exposure.json: public.submit_entry/7), agora
-- explícito em vez de herdado de PUBLIC.
revoke all on function public.submit_entry(text, text, text, jsonb, text, text, text) from public;
grant execute on function public.submit_entry(text, text, text, jsonb, text, text, text) to anon, authenticated, service_role;

-- ── OPERADOR: PAGAMENTO E REMOÇÃO DE ENTRADA DOS POOLS 2027 — só service_role ───────────────
--
-- As `op_*` legadas (bolao/shared/sql/017) aceitam qualquer p_pool_id e gravam só o documento;
-- para os pools 2027 a cerca G5 as recusa. Estas duas gravam o normalizado e espelham o legado na
-- mesma transação, e só aceitam entrada QUE PERTENCE ao pool informado.

create or replace function public.op_pool2027_confirm_payment(p_pool_id text, p_entry_id uuid, p_paid boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_pool  uuid;
  v_entry uuid;
begin
  if p_pool_id is null or p_pool_id not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'op_pool2027_confirm_payment: pool fora da lista: %', p_pool_id;
  end if;
  if p_entry_id is null or p_paid is null then
    raise exception 'op_pool2027_confirm_payment: entrada e valor obrigatorios';
  end if;
  select pl.pool_id into v_pool from bolao.pools pl where pl.slug = p_pool_id for update;
  if v_pool is null then
    raise exception 'op_pool2027_confirm_payment: pool % sem registro', p_pool_id;
  end if;
  select pe.pool_entry_id into v_entry
    from bolao.pool_entries pe
   where pe.pool_id = v_pool and pe.legacy_entry_id = p_entry_id and pe.deleted_at is null;
  if v_entry is null then
    raise exception 'op_pool2027_confirm_payment: entrada % inexistente em %', p_entry_id, p_pool_id;
  end if;

  if p_paid then
    insert into bolao.entry_payment_confirmation
      (pool_id, source_entry_key, pool_entry_id, entry_disposition, confirmed_paid,
       source_relation, source_path, source_fingerprint, migration_run_id, transform_version)
    values
      (v_pool, p_entry_id, v_entry, 'CURRENT_ENTRY', true,
       'bolao.pool_entries', 'op_pool2027_confirm_payment[' || p_pool_id || '][' || p_entry_id || ']',
       encode(sha256(convert_to(p_pool_id || '|' || p_entry_id::text, 'UTF8')), 'hex'),
       '00000000-0000-0000-0000-000000000000'::uuid, 'runtime-operator-pool2027/1')
    on conflict (pool_id, source_entry_key) do nothing;
  else
    -- Confirmação é afirmação POSITIVA (epc_positive_assertions_only): desmarcar REMOVE a afirmação.
    delete from bolao.entry_payment_confirmation c
     where c.pool_id = v_pool and c.source_entry_key = p_entry_id;
  end if;

  perform bolao.pool2027_sync_legacy(p_pool_id);
  return jsonb_build_object('entryRef', p_entry_id::text, 'paid', p_paid);
end
$$;
comment on function public.op_pool2027_confirm_payment(text, uuid, boolean) is
  'Operador (service_role): marca/desmarca pagamento de UMA entrada de UM pool 2027. Recusa entrada '
  'de outro pool. Grava bolao.entry_payment_confirmation e espelha o legado na mesma transacao.';
revoke all on function public.op_pool2027_confirm_payment(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.op_pool2027_confirm_payment(text, uuid, boolean) to service_role;

create or replace function public.op_pool2027_remove_entry(p_pool_id text, p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_pool  uuid;
  v_entry uuid;
begin
  if p_pool_id is null or p_pool_id not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'op_pool2027_remove_entry: pool fora da lista: %', p_pool_id;
  end if;
  if p_entry_id is null then
    raise exception 'op_pool2027_remove_entry: entrada obrigatoria';
  end if;
  select pl.pool_id into v_pool from bolao.pools pl where pl.slug = p_pool_id for update;
  if v_pool is null then
    raise exception 'op_pool2027_remove_entry: pool % sem registro', p_pool_id;
  end if;
  select pe.pool_entry_id into v_entry
    from bolao.pool_entries pe
   where pe.pool_id = v_pool and pe.legacy_entry_id = p_entry_id and pe.deleted_at is null;
  if v_entry is null then
    raise exception 'op_pool2027_remove_entry: entrada % inexistente em %', p_entry_id, p_pool_id;
  end if;

  -- Remoção LÓGICA: nada é destruído. A entrada sai da projeção e entra em deletedIds.
  update bolao.pool_entries set deleted_at = now(), state = 'withdrawn' where pool_entry_id = v_entry;
  insert into bolao.pool_entry_tombstone (pool_id, legacy_entry_id)
  values (v_pool, p_entry_id)
  on conflict (pool_id, legacy_entry_id) do nothing;
  -- Uma confirmação de pagamento de entrada removida vira HISTORICAL_TOMBSTONED (epc_link_matches_disposition).
  update bolao.entry_payment_confirmation
     set pool_entry_id = null, entry_disposition = 'HISTORICAL_TOMBSTONED'
   where pool_id = v_pool and source_entry_key = p_entry_id;

  perform bolao.pool2027_sync_legacy(p_pool_id);
  return jsonb_build_object('entryRef', p_entry_id::text, 'removed', true);
end
$$;
comment on function public.op_pool2027_remove_entry(text, uuid) is
  'Operador (service_role): remocao logica de UMA entrada de UM pool 2027 (deleted_at + tombstone). '
  'Recusa entrada de outro pool. Espelha o legado na mesma transacao.';
revoke all on function public.op_pool2027_remove_entry(text, uuid) from public, anon, authenticated;
grant execute on function public.op_pool2027_remove_entry(text, uuid) to service_role;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
do $verifica$
begin
  if cardinality(bolao.submit_entry_allowed_pools()) <> 0 then
    raise exception 'ALLOWLIST_NAO_VAZIA: esta migracao nao abre inscricao';
  end if;
  -- recusa todos os pools, de 2026 e de 2027, antes de qualquer escrita
  begin
    perform public.submit_entry('br2027', 'x', 'x', '{}'::jsonb);
    raise exception 'SUBMIT_ABERTO: br2027 aceitou entrada com allowlist vazia';
  exception when raise_exception then
    if sqlerrm <> 'submit_entry: competicao invalida' then raise; end if;
  end;
  begin
    perform public.submit_entry('br2026', 'x', 'x', '{}'::jsonb);
    raise exception 'SUBMIT_ABERTO: br2026 aceitou entrada';
  exception when raise_exception then
    if sqlerrm <> 'submit_entry: competicao invalida' then raise; end if;
  end;
end
$verifica$;

commit;

select 'submit_entry: escritor normalizado do br2027 pronto; allowlist VAZIA; op_pool2027_* so service_role' as resultado;
