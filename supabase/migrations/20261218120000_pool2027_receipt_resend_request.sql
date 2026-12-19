--
-- 20261218120000_pool2027_receipt_resend_request.sql
--
-- ═══ "REENVIAR MEU COMPROVANTE" DOS POOLS 2027 — LADO DO SERVIDOR, CONSTRUÍDO E DESLIGADO ═══════
--
-- Decisão do organizador (2026-12-18): o próprio participante pode pedir o reenvio do comprovante.
-- Hoje o comprovante sai do NAVEGADOR (EmailJS) para o endereço digitado na inscrição, e o
-- navegador nunca recebe e-mail de volta (a projeção pública não tem PII). Então o reenvio não pode
-- ser do navegador: quem sabe o endereço é o servidor, e é o servidor que vai mandar — mesmo
-- desenho de bolao/cdb2026/scripts/send_entry_saved_confirmation.py ("o destinatário não vem do
-- evento").
--
-- ─── O CONTRATO ─────────────────────────────────────────────────────────────────────────────
--
--   public.request_receipt_resend(p_pool_id text, p_email text) → jsonb       (anon)
--
--   1. DESTINO = o e-mail JÁ REGISTRADO da entrada. O endereço digitado é só CHAVE DE BUSCA,
--      normalizado com lower(trim()), e nunca é gravado: no log ficam só hashes. A fila
--      (bolao.outbox_events) recebe `{pool, entryId}` — nenhum endereço viaja no payload. Quem
--      traduz entrada → endereço é public.op_pool2027_receipt_resend_recipient (só service_role).
--   2. A RESPOSTA NÃO REVELA NADA: `{"ok": true}` para e-mail que existe, que não existe e para
--      pedido barrado por limite. Só levantam erro (e não revelam existência): pool fora da
--      allowlist ("competicao invalida") e e-mail ausente/sintaxe inválida.
--   3. LIMITES (todos em bolao.receipt_resend_limits(), um lugar só):
--        · por ENTRADA: no máximo 1 reenvio enfileirado a cada 24h e 3 em 7 dias;
--        · por SOLICITANTE: 3 pedidos/hora por hash do e-mail normalizado (todos os pools);
--        · por REDE: 10 pedidos/hora por hash do IP do cliente — `cf-connecting-ip`, senão o
--          primeiro item de `x-forwarded-for`, lidos de current_setting('request.headers') do
--          PostgREST; sem cabeçalho, todos caem num balde COMPARTILHADO ("none") com o mesmo
--          limite (mais restritivo, nunca mais frouxo);
--        · no máximo 10 entradas enfileiradas por pedido.
--      Todo pedido conta para os baldes do solicitante, inclusive o que não acha nada e o
--      barrado — é isso que limita a enumeração. Um advisory lock por pool serializa a contagem.
--   4. DESLIGADO: `bolao.receipt_resend_allowed_pools()` é VAZIA nesta migração (provado abaixo,
--      dentro da própria transação: a RPC recusa todos os pools de 2026 e 2027). Só pools 2027
--      podem ser ativados: a RPC recusa pool fora de ('br2027','cdb2027','lib2027','copafem2027')
--      e pool cuja edição seja < 2027, mesmo que alguém o ponha na allowlist. A ativação é uma
--      migração curta por pool (`<ts>_receipt_resend_activate_<pool>.sql`, texto exato em
--      docs/bolao/2027_DB_MIGRATIONS.md) e tem de vir JUNTO com o consumidor de entrega — sem
--      consumidor, a fila só acumula (gate `receipt-resend-request`).
--   5. Log: bolao.receipt_resend_requests — sem e-mail cru (hash sha256 do e-mail normalizado e do
--      IP), resultado, ids das entradas enfileiradas e horário. RLS ligada e FORÇADA, zero
--      políticas, nenhum GRANT a cliente — igual às outras tabelas do esquema bolao.
--
-- ─── QUAL E-MAIL É O "REGISTRADO" ───────────────────────────────────────────────────────────
--
-- Entradas casadas = bolao.pool_entries NÃO removidas (deleted_at is null) DESTE pool cujo
-- bolao.participants.email, depois de lower(trim()), é igual ao digitado normalizado.
-- Por que participants e não public.bolao_entry_private como fonte primária:
--   · pool_entries → participants é ligação por FK, com pool_id (uuid) e deleted_at no mesmo
--     lugar; bolao_entry_private é chaveada por texto (slug, entry_ref) sem FK e sem marca de
--     remoção — casar por ela exigiria juntar de volta em pool_entries de qualquer jeito;
--   · os escritores 2027 (20261203120300, 20261207120000) gravam o MESMO valor nas duas, na mesma
--     transação, e a única correção de e-mail de operador (20260813230000) atualizou as duas;
--   · participants tem redação (redacted_at ⇒ email NULL): participante redigido nunca casa.
-- E, para falhar FECHADO se um dia as duas divergirem, o resolvedor só devolve endereço quando a
-- linha de bolao_entry_private da entrada (se existir) tem o MESMO e-mail normalizado.
--
-- ─── O QUE NÃO ESTÁ AQUI ────────────────────────────────────────────────────────────────────
--
-- O consumidor de entrega (renderizar o comprovante EXISTENTE e mandar) — PR própria, junto com a
-- ativação. Nenhum texto de e-mail é escrito aqui. Nada de 2026 é tocado; nenhuma função
-- existente é redefinida; bolao.outbox_events só recebe INSERT, pela RPC.
--
-- Reaplicável: `create table/index if not exists`, `create or replace function`, revoke/grant
-- explícitos. Reaplicar esta migração DEPOIS de uma ativação redefine a allowlist vazia (falha
-- FECHADO, como 20261203120300); a recuperação é reaplicar a migração de ativação.
--
-- ROLLBACK: supabase/rollbacks/20261218120000_pool2027_receipt_resend_request.rollback.sql
--

begin;

-- ── A ALLOWLIST — VAZIA POR DESENHO ─────────────────────────────────────────────────────────
create or replace function bolao.receipt_resend_allowed_pools()
returns text[]
language sql
immutable
set search_path = pg_catalog
as $$
  -- VAZIA. Um pool só entra aqui por migração de ativação (`<ts>_receipt_resend_activate_<pool>`),
  -- junto com o consumidor de entrega. Texto exato: docs/bolao/2027_DB_MIGRATIONS.md.
  select array[]::text[]
$$;
comment on function bolao.receipt_resend_allowed_pools() is
  'Allowlist do reenvio de comprovante (public.request_receipt_resend). VAZIA por desenho; so muda '
  'por migracao de ativacao, junto com o consumidor de entrega. Ver docs/bolao/2027_DB_MIGRATIONS.md.';
revoke all on function bolao.receipt_resend_allowed_pools() from public;

-- ── OS LIMITES — UM LUGAR SÓ ────────────────────────────────────────────────────────────────
create or replace function bolao.receipt_resend_limits()
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'entry_min_interval_hours', 24,   -- por entrada: 1 reenvio enfileirado a cada 24h
    'entry_week_cap',           3,    -- por entrada: no máximo 3 em 7 dias
    'email_per_hour',           3,    -- por hash do e-mail normalizado (todos os pools)
    'network_per_hour',         10,   -- por hash do IP (balde "none" compartilhado sem cabeçalho)
    'max_entries_per_request',  10    -- entradas enfileiradas por pedido
  )
$$;
comment on function bolao.receipt_resend_limits() is
  'Constantes de limite do reenvio de comprovante 2027. Mudar = migracao nova (e o teste PGlite).';
revoke all on function bolao.receipt_resend_limits() from public;

-- ── O LOG DE PEDIDOS — sem e-mail cru ───────────────────────────────────────────────────────
create table if not exists bolao.receipt_resend_requests (
  receipt_resend_request_id uuid        primary key default gen_random_uuid(),
  pool_id                   uuid        not null,
  requested_at              timestamptz not null default now(),
  email_hash                text        not null,
  network_hash              text        not null,
  network_source            text        not null,
  outcome                   text        not null,
  matched_count             integer     not null default 0,
  queued_entry_ids          uuid[]      not null default '{}'::uuid[],
  constraint receipt_resend_requests_pool_id_fkey
    foreign key (pool_id) references bolao.pools (pool_id) on update restrict on delete restrict,
  constraint rrr_email_hash_is_sha256   check (email_hash ~ '^[0-9a-f]{64}$'),
  constraint rrr_network_hash_is_sha256 check (network_hash ~ '^[0-9a-f]{64}$'),
  constraint rrr_network_source_known   check (network_source in ('cf-connecting-ip', 'x-forwarded-for', 'none')),
  constraint rrr_outcome_known          check (outcome in ('queued', 'no_match', 'throttled_requester', 'throttled_entry')),
  constraint rrr_matched_nonnegative    check (matched_count >= 0),
  constraint rrr_queued_iff_outcome     check ((outcome = 'queued') = (cardinality(queued_entry_ids) > 0))
);
comment on table bolao.receipt_resend_requests is
  'Log de pedidos de reenvio de comprovante dos pools 2027 (public.request_receipt_resend). Usado '
  'pelos limites por entrada, por e-mail e por rede. Sem e-mail nem IP crus: so sha256.';
comment on column bolao.receipt_resend_requests.email_hash is
  'sha256 hex de ''email:'' || lower(trim(e-mail digitado)). O e-mail digitado nunca e guardado.';
comment on column bolao.receipt_resend_requests.network_hash is
  'sha256 hex de ''net:'' || IP do cliente (ou ''net:none'' sem cabecalho). O IP nunca e guardado.';

create index if not exists receipt_resend_requests_email_hash_requested_at_idx
  on bolao.receipt_resend_requests (email_hash, requested_at);
create index if not exists receipt_resend_requests_network_hash_requested_at_idx
  on bolao.receipt_resend_requests (network_hash, requested_at);
create index if not exists receipt_resend_requests_pool_id_requested_at_idx
  on bolao.receipt_resend_requests (pool_id, requested_at);

alter table bolao.receipt_resend_requests enable row level security;
alter table bolao.receipt_resend_requests force row level security;
revoke all on table bolao.receipt_resend_requests from public, anon, authenticated;

-- ── A RPC PÚBLICA ───────────────────────────────────────────────────────────────────────────
create or replace function public.request_receipt_resend(p_pool_id text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lim        jsonb := bolao.receipt_resend_limits();
  v_ok         constant jsonb := jsonb_build_object('ok', true);
  v_pool       uuid;
  v_year       integer;
  v_email      text;
  v_email_hash text;
  v_headers    jsonb;
  v_ip         text;
  v_source     text := 'none';
  v_net_hash   text;
  v_matched    uuid[] := '{}'::uuid[];
  v_queued     uuid[] := '{}'::uuid[];
  v_entry      uuid;
  v_bucket     bigint;
begin
  -- 1. Pool permitido. Allowlist VAZIA até a ativação; e só pool 2027, mesmo se allowlistado.
  if p_pool_id is null
     or not (p_pool_id = any (bolao.receipt_resend_allowed_pools()))
     or p_pool_id not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'request_receipt_resend: competicao invalida';
  end if;
  select pl.pool_id, ce.season_start_year into v_pool, v_year
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug = p_pool_id;
  if v_pool is null or v_year < 2027 then
    raise exception 'request_receipt_resend: competicao invalida';
  end if;

  -- 2. Sintaxe do e-mail (não revela existência). Normalizado: lower(trim()).
  v_email := lower(trim(p_email));
  if v_email is null or length(v_email) > 254
     or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'request_receipt_resend: e-mail ausente ou com sintaxe invalida';
  end if;
  v_email_hash := encode(sha256(convert_to('email:' || v_email, 'UTF8')), 'hex');

  -- 3. Rede: cf-connecting-ip, senão o primeiro de x-forwarded-for; sem nada, balde compartilhado.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  if jsonb_typeof(v_headers) = 'object' then
    v_ip := nullif(trim(v_headers->>'cf-connecting-ip'), '');
    if v_ip is not null then
      v_source := 'cf-connecting-ip';
    else
      v_ip := nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), '');
      if v_ip is not null then v_source := 'x-forwarded-for'; end if;
    end if;
  end if;
  if v_ip is null or length(v_ip) > 64 then
    v_ip := null;
    v_source := 'none';
  end if;
  v_net_hash := encode(sha256(convert_to('net:' || coalesce(lower(v_ip), 'none'), 'UTF8')), 'hex');

  -- Serializa a contagem dos limites (pedidos simultâneos não furam o teto).
  perform pg_advisory_xact_lock(hashtext('request_receipt_resend'));

  -- 4. Limites do SOLICITANTE: todo pedido conta, inclusive o que não acha nada e o barrado.
  if (select count(*) from bolao.receipt_resend_requests r
       where r.email_hash = v_email_hash and r.requested_at > now() - interval '1 hour')
       >= (v_lim->>'email_per_hour')::int
     or (select count(*) from bolao.receipt_resend_requests r
          where r.network_hash = v_net_hash and r.requested_at > now() - interval '1 hour')
       >= (v_lim->>'network_per_hour')::int then
    insert into bolao.receipt_resend_requests (pool_id, email_hash, network_hash, network_source, outcome)
    values (v_pool, v_email_hash, v_net_hash, v_source, 'throttled_requester');
    return v_ok;
  end if;

  -- 5. Entradas casadas: não removidas, DESTE pool, e-mail registrado = digitado normalizado.
  select coalesce(array_agg(pe.legacy_entry_id order by pe.submitted_at, pe.legacy_entry_id), '{}'::uuid[])
    into v_matched
    from bolao.pool_entries pe
    join bolao.participants p on p.participant_id = pe.participant_id
   where pe.pool_id = v_pool
     and pe.deleted_at is null
     and pe.legacy_entry_id is not null
     and p.redacted_at is null
     and p.email is not null
     and lower(trim(p.email::text)) = v_email;

  -- 6. Limites por ENTRADA e enfileiramento (só pool + id; nunca endereço).
  v_bucket := floor(extract(epoch from now()) / 86400)::bigint;
  foreach v_entry in array v_matched loop
    exit when cardinality(v_queued) >= (v_lim->>'max_entries_per_request')::int;
    continue when exists (
      select 1 from bolao.receipt_resend_requests r
       where r.pool_id = v_pool and v_entry = any (r.queued_entry_ids)
         and r.requested_at > now() - make_interval(hours => (v_lim->>'entry_min_interval_hours')::int));
    continue when (
      select count(*) from bolao.receipt_resend_requests r
       where r.pool_id = v_pool and v_entry = any (r.queued_entry_ids)
         and r.requested_at > now() - interval '7 days') >= (v_lim->>'entry_week_cap')::int;
    insert into bolao.outbox_events (idempotency_key, channel, event_type, payload)
    values ('pool2027.receipt_resend:' || p_pool_id || ':' || v_entry::text || ':d' || v_bucket::text,
            'email', 'pool2027.receipt_resend',
            jsonb_build_object('pool', p_pool_id, 'entryId', v_entry::text))
    on conflict (idempotency_key) do nothing;
    if found then
      v_queued := v_queued || v_entry;
    end if;
  end loop;

  insert into bolao.receipt_resend_requests
    (pool_id, email_hash, network_hash, network_source, outcome, matched_count, queued_entry_ids)
  values
    (v_pool, v_email_hash, v_net_hash, v_source,
     case when cardinality(v_queued) > 0 then 'queued'
          when cardinality(v_matched) > 0 then 'throttled_entry'
          else 'no_match' end,
     cardinality(v_matched), v_queued);

  -- A MESMA resposta para casou / não casou / barrado.
  return v_ok;
end
$$;
comment on function public.request_receipt_resend(text, text) is
  'Pedido publico (anon) de reenvio do comprovante de um pool 2027. Enfileira em bolao.outbox_events '
  '{pool, entryId} para cada entrada nao removida do pool cujo e-mail REGISTRADO = o digitado '
  '(lower/trim); o digitado e so chave de busca. Responde sempre {"ok": true}. Limites em '
  'bolao.receipt_resend_limits(). Allowlist bolao.receipt_resend_allowed_pools() VAZIA ate a ativacao.';
revoke all on function public.request_receipt_resend(text, text) from public;
grant execute on function public.request_receipt_resend(text, text) to anon, authenticated, service_role;

-- ── O RESOLVEDOR DO CONSUMIDOR — só service_role ────────────────────────────────────────────
create or replace function public.op_pool2027_receipt_resend_recipient(p_outbox_event_id uuid)
returns table (allowed boolean, recipient text, pool text, entry_id uuid, entry_name text, reason text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_ev     record;
  v_slug   text;
  v_entry  uuid;
  v_pool   uuid;
  v_year   integer;
  v_email  text;
  v_name   text;
  v_priv   text;
begin
  select e.event_type, e.status, e.channel, e.payload into v_ev
    from bolao.outbox_events e where e.outbox_event_id = p_outbox_event_id;
  if not found then
    return query select false, null::text, null::text, null::uuid, null::text, 'EVENTO_INEXISTENTE'; return;
  end if;
  if v_ev.event_type <> 'pool2027.receipt_resend' or v_ev.channel::text <> 'email' then
    return query select false, null::text, null::text, null::uuid, null::text, 'TIPO_ERRADO'; return;
  end if;
  if v_ev.status::text not in ('pending', 'in_flight') then
    return query select false, null::text, null::text, null::uuid, null::text, 'EVENTO_LIQUIDADO'; return;
  end if;
  if jsonb_typeof(v_ev.payload) <> 'object'
     or (select count(*) from jsonb_object_keys(v_ev.payload)) <> 2
     or jsonb_typeof(v_ev.payload->'pool') <> 'string'
     or jsonb_typeof(v_ev.payload->'entryId') <> 'string'
     or (v_ev.payload->>'entryId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return query select false, null::text, null::text, null::uuid, null::text, 'PAYLOAD_INVALIDO'; return;
  end if;
  v_slug  := v_ev.payload->>'pool';
  v_entry := (v_ev.payload->>'entryId')::uuid;

  -- O pool tem de ser 2027 E continuar ativo: desligar a allowlist para a entrega pendente.
  if v_slug not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')
     or not (v_slug = any (bolao.receipt_resend_allowed_pools())) then
    return query select false, null::text, v_slug, v_entry, null::text, 'POOL_NAO_ATIVO'; return;
  end if;
  select pl.pool_id, ce.season_start_year into v_pool, v_year
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug = v_slug;
  if v_pool is null or v_year < 2027 then
    return query select false, null::text, v_slug, v_entry, null::text, 'POOL_NAO_ATIVO'; return;
  end if;

  -- A entrada ainda existe NESTE pool, não removida, com e-mail registrado.
  select trim(p.email::text), pe.display_label into v_email, v_name
    from bolao.pool_entries pe
    join bolao.participants p on p.participant_id = pe.participant_id
   where pe.pool_id = v_pool and pe.legacy_entry_id = v_entry and pe.deleted_at is null
     and p.redacted_at is null;
  if v_email is null or v_email = '' then
    return query select false, null::text, v_slug, v_entry, null::text, 'ENTRADA_INDISPONIVEL'; return;
  end if;

  -- As duas cópias do e-mail têm de concordar (se a privada existir): divergência = fechado.
  select bep.participant_email into v_priv
    from public.bolao_entry_private bep
   where bep.pool_id = v_slug and bep.entry_ref = v_entry::text
   limit 1;
  if found and lower(trim(coalesce(v_priv, ''))) <> lower(v_email) then
    return query select false, null::text, v_slug, v_entry, null::text, 'EMAIL_DIVERGENTE'; return;
  end if;

  return query select true, v_email, v_slug, v_entry, v_name, 'OK';
end
$$;
comment on function public.op_pool2027_receipt_resend_recipient(uuid) is
  'Consumidor (service_role): traduz um evento pool2027.receipt_resend PENDENTE/EM VOO no e-mail '
  'REGISTRADO da entrada (bolao.participants), so se o pool for 2027 e estiver na allowlist, a '
  'entrada existir nesse pool sem remocao e bolao_entry_private concordar. Qualquer outro caso: '
  'allowed=false, recipient NULL (falha fechado).';
revoke all on function public.op_pool2027_receipt_resend_recipient(uuid) from public, anon, authenticated;
grant execute on function public.op_pool2027_receipt_resend_recipient(uuid) to service_role;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
-- A allowlist foi redefinida VAZIA logo acima, neste arquivo: a prova é sempre verdadeira aqui e
-- não aborta uma reaplicação depois de uma ativação (contrato A4 do submit_entry, mesma forma).
do $verifica$
declare p text;
begin
  if cardinality(bolao.receipt_resend_allowed_pools()) <> 0 then
    raise exception 'RESEND_ALLOWLIST_NAO_VAZIA: esta migracao nao liga o reenvio';
  end if;
  -- recusa todos os pools, de 2026 e de 2027, antes de qualquer escrita
  foreach p in array array['br2027', 'cdb2027', 'lib2027', 'copafem2027', 'br2026', 'cdb2026', 'main'] loop
    begin
      perform public.request_receipt_resend(p, 'qa-prova@resend.invalid');
      raise exception 'RESEND_ABERTO: % aceitou pedido com allowlist vazia', p;
    exception when raise_exception then
      if sqlerrm <> 'request_receipt_resend: competicao invalida' then raise; end if;
    end;
  end loop;
  if has_function_privilege('anon', 'public.op_pool2027_receipt_resend_recipient(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.op_pool2027_receipt_resend_recipient(uuid)', 'execute') then
    raise exception 'RESOLVEDOR_EXPOSTO: op_pool2027_receipt_resend_recipient executavel por cliente';
  end if;
  if has_table_privilege('anon', 'bolao.receipt_resend_requests', 'select')
     or has_table_privilege('authenticated', 'bolao.receipt_resend_requests', 'select') then
    raise exception 'LOG_EXPOSTO: bolao.receipt_resend_requests legivel por cliente';
  end if;
end
$verifica$;

commit;

select 'request_receipt_resend: construido e DESLIGADO (allowlist vazia); resolvedor so service_role' as resultado;
