-- Reversao de 20261207120000_copafem2027_entry_writer.sql.
--
-- Efeito: public.submit_entry e bolao.pool2027_public_document voltam EXATAMENTE aos corpos de
-- 20261203120300 e 20261203120200 (copiados de la, sem edicao): o copafem2027 volta a ser
-- recusado com 'submit_entry: competicao sem escritor normalizado' (atras da allowlist vazia) e
-- a projecao volta a emitir picks {} para ele. br2027/cdb2027/lib2027 nao mudam.
-- Os 64 jogos e as 2 fases do copafem2027 e as 3 funcoes de classificacao prevista
-- (bolao.copafem2027_*) sao apagados — so enquanto o pool NAO tem entrada.
--
-- RECUSA (aborta sem mudar nada) se existir qualquer entrada do copafem2027, removida ou nao:
-- os palpites dela apontam para esses jogos, e a trilha de palpites e so-acrescenta.
-- Uma fase com historico de prazo (a ativacao grava CUTOFF na trilha) nao pode ser apagada
-- (gatilho competition_edition_phases_pick_delete_guard): nesse caso a fase FICA, sem jogos.
begin;

do $recusa$
begin
  if exists (select 1 from bolao.pool_entries pe join bolao.pools pl on pl.pool_id = pe.pool_id
              where pl.slug = 'copafem2027') then
    raise exception 'ROLLBACK_RECUSADO: copafem2027 tem entrada; os palpites apontam para os jogos desta migracao';
  end if;
end
$recusa$;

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

revoke all on function public.submit_entry(text, text, text, jsonb, text, text, text) from public;
grant execute on function public.submit_entry(text, text, text, jsonb, text, text, text) to anon, authenticated, service_role;

create or replace function bolao.pool2027_public_document(p_pool_slug text)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $pool2027_public$
with pool as (
  select pl.pool_id, pl.entry_cutoff_at
    from bolao.pools pl
   where pl.slug = p_pool_slug
     -- lista FECHADA: fora dela não há documento, nem para pool de 2026
     and p_pool_slug in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')
)
select jsonb_build_object(
  'cutoffAt',
    (select to_char(pool.entry_cutoff_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  'results', null::jsonb,
  'entries',
    (select coalesce(jsonb_agg(
              jsonb_build_object(
                'id',        pe.legacy_entry_id,
                'entryName', pe.display_label,
                'createdAt', to_char(pe.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'picks',
                  case when p_pool_slug = 'br2027' then
                    (select coalesce(jsonb_object_agg(z.zone, z.clubs), '{}'::jsonb)
                       from (select cp.zone, jsonb_agg(cp.club_name order by cp.ordinal) as clubs
                               from bolao.classification_predictions cp
                              where cp.pool_entry_id = pe.pool_entry_id
                              group by cp.zone) z)
                  else '{}'::jsonb end
              )
              || case when pe.content_updated_at is not null
                      then jsonb_build_object('updatedAt',
                             to_char(pe.content_updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
                      else '{}'::jsonb end
              || case when pe.is_demo then jsonb_build_object('diagnostics', jsonb_build_object('demo', true))
                      else '{}'::jsonb end
              order by pe.submitted_at, pe.legacy_entry_id), '[]'::jsonb)
       from bolao.pool_entries pe
      where pe.pool_id = pool.pool_id and pe.deleted_at is null),
  'paid',
    (select coalesce(jsonb_object_agg(c.source_entry_key::text, true), '{}'::jsonb)
       from bolao.entry_payment_confirmation c
      where c.pool_id = pool.pool_id),
  'deletedIds',
    (select coalesce(jsonb_agg(t.legacy_entry_id::text order by t.legacy_entry_id), '[]'::jsonb)
       from bolao.pool_entry_tombstone t
      where t.pool_id = pool.pool_id),
  'meta',
    (select jsonb_build_object(
              'updatedAt', to_char(greatest(max(pe.content_updated_at), max(pe.submitted_at)) at time zone 'UTC',
                                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
              'version',   'normalized/1')
       from bolao.pool_entries pe
      where pe.pool_id = pool.pool_id and pe.deleted_at is null)
)
from pool;
$pool2027_public$;

comment on function bolao.pool2027_public_document(text) is
  'Superficie publica dos pools 2027 (br2027, cdb2027, lib2027, copafem2027), so a partir do '
  'modelo normalizado e por lista de permissao de campos. Nao le participants, bolao_entry_private '
  'nem bolao_state. Qualquer outro slug devolve NULL. Dono: bolao_public_reader.';

revoke all on function bolao.pool2027_public_document(text) from public;

grant create on schema bolao to bolao_public_reader;
alter function bolao.pool2027_public_document(text) owner to bolao_public_reader;
revoke create on schema bolao from bolao_public_reader;
grant execute on function bolao.pool2027_public_document(text) to anon, authenticated, service_role;
grant execute on function bolao.pool2027_public_document(text) to postgres;

-- Classificação prevista no servidor (só o submit_entry desta migração a usava).
drop function if exists bolao.copafem2027_group_standings(text[], jsonb, jsonb, text[]);
drop function if exists bolao.copafem2027_h2h(text[], text[], jsonb, jsonb, jsonb, text[], integer);
drop function if exists bolao.copafem2027_tally(text[], jsonb, jsonb);

-- Jogos: primeiro os que referenciam outros (quartas em diante), depois o resto.
delete from bolao.matches m
 using bolao.competition_edition_phases ph, bolao.pools pl
 where ph.competition_edition_phase_id = m.competition_edition_phase_id
   and pl.competition_edition_id = ph.competition_edition_id and pl.slug = 'copafem2027'
   and m.provider_match_ref like 'copafem2027:%'
   and (m.home_source_match_id is not null or m.away_source_match_id is not null);
delete from bolao.matches m
 using bolao.competition_edition_phases ph, bolao.pools pl
 where ph.competition_edition_phase_id = m.competition_edition_phase_id
   and pl.competition_edition_id = ph.competition_edition_id and pl.slug = 'copafem2027'
   and m.provider_match_ref like 'copafem2027:%';
delete from bolao.competition_edition_phases ph
 using bolao.pools pl
 where pl.competition_edition_id = ph.competition_edition_id and pl.slug = 'copafem2027'
   and ph.slug in ('grupos', 'mata-mata')
   and not exists (select 1 from bolao.pick_history h where h.pool_id = pl.pool_id and h.phase_key = ph.slug);

commit;
