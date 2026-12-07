-- PROVENANCE: trilha de auditoria de palpites dos bolões 2027 · 2026-12-06 · class APPEND_ONLY_AUDIT_TRAIL
--
-- 20261206120000_pools_2027_pick_audit_trail.sql
--
-- ═══ POR QUE ISTO EXISTE ═════════════════════════════════════════════════════════════════════
--
-- A auditoria da final do CDB2026 (2026-12-06) NÃO conseguiu provar que nenhum palpite de oitavas
-- mudou depois do prazo das oitavas: o estado público só tem um `updatedAt` por ENTRADA, e não
-- existe histórico por palpite com horário do servidor. Pedido do organizador: "arrume isso para
-- os próximos bolões para termos mais confiança".
--
-- Esta migração dá aos quatro pools de 2027 (br2027, cdb2027, lib2027, copafem2027 — modelo de
-- 20261203120000..120400) uma trilha de palpites que:
--
--   1. REGISTRA toda inserção/alteração/remoção de palpite — pool, entrada, fase, chave do
--      palpite, valor antigo, valor novo, horário do SERVIDOR (clock_timestamp()), papel e
--      caminho — por gatilho nas tabelas de palpite do modelo normalizado:
--        · bolao.classification_predictions  (br2027: g4/sa6/z4; fase 'entry' = prazo do pool)
--        · bolao.predictions                 (jogos/confrontos; fase = competition_edition_phases)
--      Não há outra tabela de palpite: os escritores de cdb2027/lib2027/copafem2027 ainda não
--      existem (2027_DB_MIGRATIONS.md, "Adiado" 1) e terão de gravar numa destas duas — o teste
--      estático `test_pick_audit_trail.mjs` reprova uma tabela nova de palpite sem o gatilho;
--   2. é SÓ-ACRESCENTA: sem GRANT para ninguém, UPDATE/DELETE/TRUNCATE recusados por gatilho, e
--      cada linha encadeada por SHA-256 à anterior da mesma (pool, fase). Apagar ou reescrever uma
--      linha quebra a cadeia que qualquer pessoa pode recalcular;
--   3. APLICA O PRAZO NO SERVIDOR: um palpite de pool 2027 cuja fase já fechou (ou não tem prazo —
--      NULL é FECHADO, como no submit_entry) é RECUSADO. A única exceção é um override de operador
--      explícito, registrado numa tabela também só-acrescenta e visível no público;
--   4. CONGELA O PRAZO: depois que um prazo de pool/fase 2027 passou, ele não muda (nem para trás
--      nem para frente) sem override; toda mudança de prazo entra na mesma cadeia;
--   5. EXPÕE AO PÚBLICO só o que já fechou: `public.pool_pick_audit(slug)` devolve, para cada
--      fase cujo prazo JÁ PASSOU no relógio do servidor, o histórico completo daquela fase (sem
--      e-mail, pagador, meio, participante — só o id público da entrada). Antes do prazo, nada.
--
-- ─── 2026 INTOCADO ──────────────────────────────────────────────────────────────────────────
--
-- Todo gatilho novo retorna na primeira decisão quando a entrada/edição é de temporada < 2027.
-- Nenhuma função de br2026/cdb2026/copa2026 é redefinida. O teste PGlite repete as escritas reais
-- do cdb2026 (cdb_mirror_entry_picks, cdb_apply_operator_mutation) com os gatilhos novos ligados e
-- desligados e exige resultado idêntico.
--
-- ─── OVERRIDE DE OPERADOR (o único caminho depois do prazo) ─────────────────────────────────
--
-- No editor SQL do Supabase (papel postgres), NA MESMA TRANSAÇÃO da escrita:
--
--     begin;
--     select bolao.pick_cutoff_override_begin('cdb2027', 'oitavas', 'motivo legível, sem e-mail');
--     update bolao.predictions set ... ;      -- a escrita corrigida
--     commit;
--
-- O override vale só para aquele pool+fase e só dentro daquela transação (txid). Ele fica na
-- tabela de overrides e cada linha de histórico escrita com ele carrega o override_id — o auditor
-- público recusa o envio de prêmio enquanto o organizador não reconhecer cada override pelo id.
-- Nenhum papel de cliente (anon/authenticated/service_role) executa a função.
--
-- ─── LIMITE HONESTO ─────────────────────────────────────────────────────────────────────────
--
-- O dono do banco (postgres) consegue, em tese, desligar gatilhos. O que esta migração garante é
-- que NENHUM caminho normal (RPCs, operador, PostgREST) altere histórico, e que uma reescrita
-- feita por fora quebre a cadeia de hashes — detectável por quem guardou uma cópia anterior da
-- saída pública (o auditor guarda a última cabeça de cadeia verificada; ver
-- bolao/shared/scripts/pick_history_audit.py).
--
-- Idempotente: `create table if not exists`, `create or replace function`, todo `create trigger`
-- e `create policy` precedido do `drop ... if exists` do mesmo nome.
--
-- ROLLBACK: supabase/rollbacks/20261206120000_pools_2027_pick_audit_trail.rollback.sql

begin;

-- ── TABELAS ─────────────────────────────────────────────────────────────────────────────────

create table if not exists bolao.pick_cutoff_overrides (
  override_id  bigint generated always as identity primary key,
  pool_id      uuid not null references bolao.pools (pool_id) on delete restrict on update restrict,
  pool_slug    text not null,
  phase_key    text not null,
  reason       text not null,
  txid         bigint not null,
  created_at   timestamptz not null,
  actor        text not null,
  constraint pick_cutoff_overrides_reason_ck
    check (length(btrim(reason)) between 10 and 300 and position('@' in reason) = 0)
);
comment on table bolao.pick_cutoff_overrides is
  'Override de operador do prazo de palpite de UM pool+fase 2027, valido so na transacao (txid) que '
  'o criou. So-acrescenta. Publico (motivo, horario) via public.pool_pick_audit depois do prazo.';

create table if not exists bolao.pick_history (
  pick_history_id  bigint generated always as identity primary key,
  pool_id          uuid not null references bolao.pools (pool_id) on delete restrict on update restrict,
  pool_slug        text not null,
  phase_key        text not null,
  chain_seq        integer not null,
  pool_entry_id    uuid references bolao.pool_entries (pool_entry_id) on delete restrict on update restrict,
  entry_ref        text,
  pick_key         text not null,
  op               text not null,
  old_value        text,
  new_value        text,
  recorded_at      timestamptz not null,
  recorded_at_txt  text not null,
  phase_cutoff_at  timestamptz,
  after_cutoff     boolean not null,
  override_id      bigint references bolao.pick_cutoff_overrides (override_id) on delete restrict on update restrict,
  actor            text not null,
  write_path       text not null,
  prev_hash        text not null,
  row_hash         text not null,
  constraint pick_history_op_ck check (op in ('INSERT', 'UPDATE', 'DELETE', 'CUTOFF')),
  constraint pick_history_chain_uq unique (pool_id, phase_key, chain_seq),
  constraint pick_history_override_ck check (not after_cutoff or override_id is not null)
);
comment on table bolao.pick_history is
  'Historico SO-ACRESCENTA de palpites dos pools 2027, uma cadeia SHA-256 por (pool, fase). Escrito '
  'so por gatilho; horario, ator, caminho, sequencia e hashes sao calculados pelo SERVIDOR no '
  'BEFORE INSERT, nunca aceitos de quem insere. Publico por fase so depois do prazo '
  '(public.pool_pick_audit).';

alter table bolao.pick_history enable row level security;
alter table bolao.pick_history force row level security;
alter table bolao.pick_cutoff_overrides enable row level security;
alter table bolao.pick_cutoff_overrides force row level security;

-- Ninguém além do dono escreve. O gatilho escreve como dono (SECURITY DEFINER).
revoke all on table bolao.pick_history from public, anon, authenticated, service_role;
revoke all on table bolao.pick_cutoff_overrides from public, anon, authenticated, service_role;

-- ── HELPERS ─────────────────────────────────────────────────────────────────────────────────

-- Codificação com prefixo de tamanho (sem ambiguidade de separador); NULL vira '-'. A mesma
-- função está em bolao/shared/scripts/pick_history_audit.py (`lp`).
create or replace function bolao.pick_history_lp(p_fields text[])
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select string_agg(case when u.x is null then '-' else length(u.x)::text || ':' || u.x end, '|' order by u.ord)
    from unnest(p_fields) with ordinality as u(x, ord)
$$;
revoke all on function bolao.pick_history_lp(text[]) from public;

create or replace function bolao.pick_history_ts(p_ts timestamptz)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select to_char(p_ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
$$;
revoke all on function bolao.pick_history_ts(timestamptz) from public;

-- Quem escreveu: o papel do JWT do PostgREST (anon/authenticated/service_role) ou o usuário da
-- sessão (postgres no editor SQL). Nunca e-mail, nunca id de usuário.
create or replace function bolao.pick_audit_actor()
returns text
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  begin
    v := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  exception when others then
    v := null;
  end;
  return coalesce(nullif(v, ''), nullif(current_setting('request.jwt.claim.role', true), ''), session_user::text);
end
$$;
revoke all on function bolao.pick_audit_actor() from public;

-- Por onde: o escritor declara (`set_config('bolao.pick_write_path', '<rpc>', true)`); sem
-- declaração, só o NOME de uma RPC conhecida CHAMADA na consulta de topo (nunca o texto dela,
-- que pode conter e-mail); senão 'sql'. É RÓTULO de melhor esforço — quem tem SQL livre consegue
-- imitá-lo. O que não se imita é o ator (papel do JWT/sessão) e o horário do servidor.
create or replace function bolao.pick_audit_path()
returns text
language sql
stable
set search_path = pg_catalog
as $$
  select coalesce(
    nullif(current_setting('bolao.pick_write_path', true), ''),
    'rpc:' || substring(coalesce(current_query(), '')
                        from '(submit_entry|op_pool2027_[a-z_]+|cdb_[a-z_]+|[a-z0-9_]*save[a-z0-9_]*picks)"?\s*\('),
    'sql')
$$;
revoke all on function bolao.pick_audit_path() from public;

-- Prazo de uma fase de um pool: 'entry' é o prazo de inscrição do pool; qualquer outra chave é o
-- slug de uma fase da edição do pool.
create or replace function bolao.pick_phase_cutoff(p_pool_id uuid, p_phase_key text)
returns timestamptz
language sql
stable
set search_path = pg_catalog
as $$
  select case when p_phase_key = 'entry'
              then (select pl.entry_cutoff_at from bolao.pools pl where pl.pool_id = p_pool_id)
              else (select ph.cutoff_at
                      from bolao.pools pl
                      join bolao.competition_edition_phases ph on ph.competition_edition_id = pl.competition_edition_id
                     where pl.pool_id = p_pool_id and ph.slug = p_phase_key) end
$$;
revoke all on function bolao.pick_phase_cutoff(uuid, text) from public;

-- O que um registro de palpite É, para a trilha: pool, ano, entrada, fase, chave, valor.
create or replace function bolao.pick_audit_describe(
  p_table text, p_row jsonb,
  out pool_id uuid, out pool_slug text, out season_year integer, out pool_entry_id uuid,
  out entry_ref text, out phase_key text, out pick_key text, out pick_value text)
language plpgsql
stable
set search_path = pg_catalog
as $$
declare
  v_phase_id uuid;
  v_tie      uuid;
begin
  pool_entry_id := (p_row ->> 'pool_entry_id')::uuid;
  select pe.pool_id, pl.slug, ce.season_start_year, pe.legacy_entry_id::text
    into pool_id, pool_slug, season_year, entry_ref
    from bolao.pool_entries pe
    join bolao.pools pl on pl.pool_id = pe.pool_id
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pe.pool_entry_id = (p_row ->> 'pool_entry_id')::uuid;

  if coalesce(season_year, 0) < 2027 then
    return;  -- fora do escopo: quem chama retorna sem tocar em nada
  end if;

  if p_table = 'classification_predictions' then
    phase_key  := 'entry';
    pick_key   := (p_row ->> 'zone') || ':' || (p_row ->> 'ordinal');
    pick_value := p_row ->> 'club_name';
  elsif p_table = 'predictions' then
    if p_row ->> 'tie_id' is not null then
      select ti.competition_edition_phase_id, ti.slug into v_phase_id, pick_key
        from bolao.ties ti where ti.tie_id = (p_row ->> 'tie_id')::uuid;
      pick_key := 'tie:' || coalesce(pick_key, p_row ->> 'tie_id');
    else
      select m.competition_edition_phase_id, m.tie_id,
             case when ti.slug is not null then 'match:' || ti.slug || ':' || coalesce(m.leg::text, '?')
                  else 'match:' || coalesce(m.provider_match_ref, m.match_id::text) end
        into v_phase_id, v_tie, pick_key
        from bolao.matches m left join bolao.ties ti on ti.tie_id = m.tie_id
       where m.match_id = (p_row ->> 'match_id')::uuid;
      pick_key := coalesce(pick_key, 'match:' || (p_row ->> 'match_id'));
    end if;
    select ph.slug into phase_key from bolao.competition_edition_phases ph
     where ph.competition_edition_phase_id = v_phase_id;
    phase_key := coalesce(phase_key, '?');
    pick_value := jsonb_strip_nulls(jsonb_build_object(
                    'home',      p_row -> 'predicted_goals_home',
                    'away',      p_row -> 'predicted_goals_away',
                    'qualified', p_row -> 'predicted_qualified_side'))::text;
  else
    raise exception 'pick_audit_describe: tabela sem mapeamento: %', p_table;
  end if;
end
$$;
revoke all on function bolao.pick_audit_describe(text, jsonb) from public;

-- ── HISTÓRICO: O SERVIDOR CALCULA TUDO QUE IMPORTA ──────────────────────────────────────────
--
-- Quem insere informa só O QUÊ (pool, fase, entrada, chave, op, valores). QUANDO, QUEM, POR ONDE,
-- a posição na cadeia, o prazo em vigor, se foi depois do prazo e o override são calculados aqui,
-- sobrescrevendo qualquer coisa que tenha vindo no INSERT. Depois do prazo sem override válido
-- NESTA transação, a inserção — e com ela a escrita de palpite que a disparou — falha.
create or replace function bolao.pick_history_before_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_now       timestamptz := clock_timestamp();
  v_override  bigint;
  v_prev      text;
  v_seq       integer;
begin
  select pl.slug into new.pool_slug from bolao.pools pl where pl.pool_id = new.pool_id;
  if new.pool_slug is null or new.pool_slug not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'PICK_HISTORY: pool fora da lista 2027' using errcode = '42501';
  end if;

  new.recorded_at     := v_now;
  new.recorded_at_txt := bolao.pick_history_ts(v_now);
  new.actor           := bolao.pick_audit_actor();
  new.write_path      := bolao.pick_audit_path();

  if new.op = 'CUTOFF' then
    -- o prazo que estava em vigor é o ANTIGO (old_value); prazo ainda não definido pode ser definido
    new.phase_cutoff_at := new.old_value::timestamptz;
    new.after_cutoff    := new.phase_cutoff_at is not null and v_now >= new.phase_cutoff_at;
  else
    new.phase_cutoff_at := bolao.pick_phase_cutoff(new.pool_id, new.phase_key);
    -- sem prazo = FECHADO (mesma semântica do submit_entry)
    new.after_cutoff    := new.phase_cutoff_at is null or v_now >= new.phase_cutoff_at;
  end if;

  new.override_id := null;
  if new.after_cutoff then
    begin
      v_override := nullif(current_setting('bolao.pick_override', true), '')::bigint;
    exception when others then
      v_override := null;
    end;
    if v_override is null or not exists (
         select 1 from bolao.pick_cutoff_overrides o
          where o.override_id = v_override
            and o.txid = txid_current()
            and o.pool_id = new.pool_id
            and o.phase_key = new.phase_key) then
      raise exception 'PICK_CUTOFF_CLOSED: %/% fechou em % (relogio do servidor %); escrita recusada sem override de operador',
        new.pool_slug, new.phase_key, coalesce(new.phase_cutoff_at::text, 'prazo nao definido'), v_now
        using errcode = '42501';
    end if;
    new.override_id := v_override;
  end if;

  -- cadeia por (pool, fase), serializada
  perform pg_advisory_xact_lock(hashtextextended('pick_history|' || new.pool_id::text || '|' || new.phase_key, 0));
  select h.chain_seq, h.row_hash into v_seq, v_prev
    from bolao.pick_history h
   where h.pool_id = new.pool_id and h.phase_key = new.phase_key
   order by h.chain_seq desc
   limit 1;
  new.chain_seq := coalesce(v_seq, 0) + 1;
  new.prev_hash := coalesce(v_prev, repeat('0', 64));
  new.row_hash  := encode(sha256(convert_to(bolao.pick_history_lp(array[
                     'pick-history/1', new.pool_slug, new.phase_key, new.chain_seq::text, new.entry_ref,
                     new.pick_key, new.op, new.old_value, new.new_value, new.recorded_at_txt,
                     bolao.pick_history_ts(new.phase_cutoff_at), case when new.after_cutoff then 't' else 'f' end,
                     new.override_id::text, new.actor, new.write_path, new.prev_hash]), 'UTF8')), 'hex');
  return new;
end
$$;
revoke all on function bolao.pick_history_before_insert() from public;

drop trigger if exists pick_history_server_fields on bolao.pick_history;
create trigger pick_history_server_fields
  before insert on bolao.pick_history
  for each row execute function bolao.pick_history_before_insert();

create or replace function bolao.pick_cutoff_overrides_before_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  select pl.slug into new.pool_slug from bolao.pools pl where pl.pool_id = new.pool_id;
  if new.pool_slug is null or new.pool_slug not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'PICK_OVERRIDE: pool fora da lista 2027' using errcode = '42501';
  end if;
  new.txid       := txid_current();
  new.created_at := clock_timestamp();
  new.actor      := bolao.pick_audit_actor();
  return new;
end
$$;
revoke all on function bolao.pick_cutoff_overrides_before_insert() from public;

drop trigger if exists pick_cutoff_overrides_server_fields on bolao.pick_cutoff_overrides;
create trigger pick_cutoff_overrides_server_fields
  before insert on bolao.pick_cutoff_overrides
  for each row execute function bolao.pick_cutoff_overrides_before_insert();

-- ── SÓ-ACRESCENTA ───────────────────────────────────────────────────────────────────────────
create or replace function bolao.append_only_guard()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'APPEND_ONLY: % em %.% e proibido — historico so-acrescenta', tg_op, tg_table_schema, tg_table_name
    using errcode = '42501';
end
$$;
revoke all on function bolao.append_only_guard() from public;

drop trigger if exists pick_history_append_only on bolao.pick_history;
create trigger pick_history_append_only
  before update or delete on bolao.pick_history
  for each row execute function bolao.append_only_guard();
drop trigger if exists pick_history_no_truncate on bolao.pick_history;
create trigger pick_history_no_truncate
  before truncate on bolao.pick_history
  for each statement execute function bolao.append_only_guard();

drop trigger if exists pick_cutoff_overrides_append_only on bolao.pick_cutoff_overrides;
create trigger pick_cutoff_overrides_append_only
  before update or delete on bolao.pick_cutoff_overrides
  for each row execute function bolao.append_only_guard();
drop trigger if exists pick_cutoff_overrides_no_truncate on bolao.pick_cutoff_overrides;
create trigger pick_cutoff_overrides_no_truncate
  before truncate on bolao.pick_cutoff_overrides
  for each statement execute function bolao.append_only_guard();

-- ── GATILHO NAS TABELAS DE PALPITE ──────────────────────────────────────────────────────────
--
-- AFTER: registra a linha como ela ficou depois das guardas G1 etc. Uma alteração que não muda o
-- VALOR (ex.: `locked`) não é escrita de palpite e não gera linha. Uma alteração que muda a
-- IDENTIDADE (entrada, confronto, zona/posição) vira DELETE da antiga + INSERT da nova.
create or replace function bolao.pick_audit_trail()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  o record;
  n record;
  has_o boolean := tg_op in ('UPDATE', 'DELETE');
  has_n boolean := tg_op in ('INSERT', 'UPDATE');
  same_pick boolean := false;
begin
  if has_o then
    select * into o from bolao.pick_audit_describe(tg_table_name, to_jsonb(old));
    has_o := coalesce(o.season_year, 0) >= 2027;
  end if;
  if has_n then
    select * into n from bolao.pick_audit_describe(tg_table_name, to_jsonb(new));
    has_n := coalesce(n.season_year, 0) >= 2027;
  end if;
  if not has_o and not has_n then
    return null;  -- 2026: comportamento inalterado
  end if;

  -- (plpgsql avalia todos os campos de uma expressão: comparar só quando os dois registros existem)
  if has_o and has_n then
    same_pick := o.pool_entry_id = n.pool_entry_id and o.pick_key = n.pick_key and o.phase_key = n.phase_key;
  end if;
  if same_pick then
    if o.pick_value is not distinct from n.pick_value then
      return null;
    end if;
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pool_entry_id, entry_ref, pick_key, op,
                                    old_value, new_value, recorded_at, recorded_at_txt, after_cutoff, actor, write_path,
                                    prev_hash, row_hash)
    values (n.pool_id, n.pool_slug, n.phase_key, 0, n.pool_entry_id, n.entry_ref, n.pick_key, 'UPDATE',
            o.pick_value, n.pick_value, clock_timestamp(), '', false, '', '', '', '');
    return null;
  end if;

  if has_o then
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pool_entry_id, entry_ref, pick_key, op,
                                    old_value, new_value, recorded_at, recorded_at_txt, after_cutoff, actor, write_path,
                                    prev_hash, row_hash)
    values (o.pool_id, o.pool_slug, o.phase_key, 0, o.pool_entry_id, o.entry_ref, o.pick_key, 'DELETE',
            o.pick_value, null, clock_timestamp(), '', false, '', '', '', '');
  end if;
  if has_n then
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pool_entry_id, entry_ref, pick_key, op,
                                    old_value, new_value, recorded_at, recorded_at_txt, after_cutoff, actor, write_path,
                                    prev_hash, row_hash)
    values (n.pool_id, n.pool_slug, n.phase_key, 0, n.pool_entry_id, n.entry_ref, n.pick_key, 'INSERT',
            null, n.pick_value, clock_timestamp(), '', false, '', '', '', '');
  end if;
  return null;
end
$$;
revoke all on function bolao.pick_audit_trail() from public;

drop trigger if exists classification_predictions_pick_audit on bolao.classification_predictions;
create trigger classification_predictions_pick_audit
  after insert or update or delete on bolao.classification_predictions
  for each row execute function bolao.pick_audit_trail();

drop trigger if exists predictions_pick_audit on bolao.predictions;
create trigger predictions_pick_audit
  after insert or update or delete on bolao.predictions
  for each row execute function bolao.pick_audit_trail();

-- ── PRAZO CONGELADO DEPOIS DE PASSAR, E TODA MUDANÇA DE PRAZO NA CADEIA ─────────────────────
create or replace function bolao.pick_cutoff_change_trail()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  r record;
begin
  if tg_table_name = 'pools' then
    if coalesce(bolao.pool_season_year(new.pool_id), 0) < 2027
       or old.entry_cutoff_at is not distinct from new.entry_cutoff_at then
      return null;
    end if;
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pick_key, op, old_value, new_value,
                                    recorded_at, recorded_at_txt, after_cutoff, actor, write_path, prev_hash, row_hash)
    values (new.pool_id, new.slug, 'entry', 0, '__cutoff__', 'CUTOFF',
            bolao.pick_history_ts(old.entry_cutoff_at), bolao.pick_history_ts(new.entry_cutoff_at),
            clock_timestamp(), '', false, '', '', '', '');
    return null;
  end if;

  -- competition_edition_phases
  if tg_op = 'UPDATE' and old.cutoff_at is not distinct from new.cutoff_at and old.slug = new.slug then
    return null;
  end if;
  for r in
    select pl.pool_id, pl.slug
      from bolao.pools pl
      join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
     where pl.competition_edition_id = new.competition_edition_id and ce.season_start_year >= 2027
  loop
    if tg_op = 'UPDATE' and old.slug <> new.slug
       and exists (select 1 from bolao.pick_history h where h.pool_id = r.pool_id and h.phase_key = old.slug) then
      raise exception 'PICK_HISTORY: fase %/% ja tem historico; slug nao muda', r.slug, old.slug using errcode = '42501';
    end if;
    if tg_op = 'INSERT' and new.cutoff_at is null then
      continue;
    end if;
    insert into bolao.pick_history (pool_id, pool_slug, phase_key, chain_seq, pick_key, op, old_value, new_value,
                                    recorded_at, recorded_at_txt, after_cutoff, actor, write_path, prev_hash, row_hash)
    values (r.pool_id, r.slug, new.slug, 0, '__cutoff__', 'CUTOFF',
            case when tg_op = 'UPDATE' and old.slug = new.slug then bolao.pick_history_ts(old.cutoff_at) end,
            bolao.pick_history_ts(new.cutoff_at),
            clock_timestamp(), '', false, '', '', '', '');
  end loop;
  return null;
end
$$;
revoke all on function bolao.pick_cutoff_change_trail() from public;

drop trigger if exists pools_pick_cutoff_trail on bolao.pools;
create trigger pools_pick_cutoff_trail
  after update of entry_cutoff_at on bolao.pools
  for each row execute function bolao.pick_cutoff_change_trail();

drop trigger if exists competition_edition_phases_pick_cutoff_trail on bolao.competition_edition_phases;
create trigger competition_edition_phases_pick_cutoff_trail
  after insert or update of cutoff_at, slug on bolao.competition_edition_phases
  for each row execute function bolao.pick_cutoff_change_trail();

-- Fase 2027 com histórico não é apagada (recriá-la com outro prazo apagaria a prova).
create or replace function bolao.pick_phase_delete_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if exists (select 1 from bolao.pools pl
               join bolao.pick_history h on h.pool_id = pl.pool_id and h.phase_key = old.slug
              where pl.competition_edition_id = old.competition_edition_id) then
    raise exception 'PICK_HISTORY: fase % tem historico de palpites; nao pode ser apagada', old.slug
      using errcode = '42501';
  end if;
  return old;
end
$$;
revoke all on function bolao.pick_phase_delete_guard() from public;

drop trigger if exists competition_edition_phases_pick_delete_guard on bolao.competition_edition_phases;
create trigger competition_edition_phases_pick_delete_guard
  before delete on bolao.competition_edition_phases
  for each row execute function bolao.pick_phase_delete_guard();

-- ── OVERRIDE DE OPERADOR ────────────────────────────────────────────────────────────────────
create or replace function bolao.pick_cutoff_override_begin(p_pool_slug text, p_phase_key text, p_reason text)
returns bigint
language plpgsql
set search_path = pg_catalog
as $$
declare
  v_pool uuid;
  v_id   bigint;
begin
  if p_pool_slug is null or p_pool_slug not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    raise exception 'pick_cutoff_override_begin: pool fora da lista: %', p_pool_slug;
  end if;
  select pl.pool_id into v_pool from bolao.pools pl where pl.slug = p_pool_slug;
  if v_pool is null then
    raise exception 'pick_cutoff_override_begin: pool % sem registro', p_pool_slug;
  end if;
  if p_phase_key is null or (p_phase_key <> 'entry' and not exists (
       select 1 from bolao.pools pl join bolao.competition_edition_phases ph
           on ph.competition_edition_id = pl.competition_edition_id
        where pl.pool_id = v_pool and ph.slug = p_phase_key)) then
    raise exception 'pick_cutoff_override_begin: fase % inexistente em %', p_phase_key, p_pool_slug;
  end if;
  insert into bolao.pick_cutoff_overrides (pool_id, pool_slug, phase_key, reason, txid, created_at, actor)
  values (v_pool, p_pool_slug, p_phase_key, p_reason, 0, clock_timestamp(), '')
  returning override_id into v_id;
  perform set_config('bolao.pick_override', v_id::text, true);
  return v_id;
end
$$;
comment on function bolao.pick_cutoff_override_begin(text, text, text) is
  'Operador (postgres, editor SQL): abre um override do prazo de palpite de UM pool+fase 2027 valido '
  'so nesta transacao. Fica registrado (so-acrescenta) e publico depois do prazo. Sem GRANT a cliente.';
revoke all on function bolao.pick_cutoff_override_begin(text, text, text) from public;

-- ── LEITURA PÚBLICA: SÓ FASES FECHADAS ──────────────────────────────────────────────────────
grant select on table bolao.pick_history to bolao_public_reader;
drop policy if exists pick_history_public_reader_select on bolao.pick_history;
create policy pick_history_public_reader_select on bolao.pick_history
  for select to bolao_public_reader using (true);
grant select on table bolao.pick_cutoff_overrides to bolao_public_reader;
drop policy if exists pick_cutoff_overrides_public_reader_select on bolao.pick_cutoff_overrides;
create policy pick_cutoff_overrides_public_reader_select on bolao.pick_cutoff_overrides
  for select to bolao_public_reader using (true);

create or replace function public.pool_pick_audit(p_pool_id text)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $pool_pick_audit$
with pool as (
  select pl.pool_id, pl.slug, pl.entry_cutoff_at, pl.competition_edition_id
    from bolao.pools pl
   where pl.slug = p_pool_id
     and p_pool_id in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')
),
phases as (
  select 'entry'::text as phase_key, pool.entry_cutoff_at as cutoff_at, -1 as ordinal from pool
  union all
  select ph.slug, ph.cutoff_at, ph.ordinal
    from bolao.competition_edition_phases ph join pool using (competition_edition_id)
),
closed as (
  select p.phase_key, p.cutoff_at from phases p where p.cutoff_at is not null and p.cutoff_at <= now()
)
select jsonb_build_object(
  'format', 'pick-history/1',
  'pool', pool.slug,
  'generatedAt', bolao.pick_history_ts(now()),
  'phases',
    (select coalesce(jsonb_agg(jsonb_build_object(
              'phase', p.phase_key,
              'cutoffAt', bolao.pick_history_ts(p.cutoff_at),
              'closed', p.phase_key in (select c.phase_key from closed c)) order by p.ordinal), '[]'::jsonb)
       from phases p),
  'history',
    (select coalesce(jsonb_agg(jsonb_build_object(
              'phase', h.phase_key, 'seq', h.chain_seq, 'entryId', h.entry_ref, 'pickKey', h.pick_key,
              'op', h.op, 'oldValue', h.old_value, 'newValue', h.new_value,
              'recordedAt', h.recorded_at_txt, 'cutoffAtWrite', bolao.pick_history_ts(h.phase_cutoff_at),
              'afterCutoff', h.after_cutoff, 'overrideId', h.override_id,
              'actor', h.actor, 'path', h.write_path, 'prevHash', h.prev_hash, 'rowHash', h.row_hash)
              order by h.phase_key, h.chain_seq), '[]'::jsonb)
       from bolao.pick_history h
      where h.pool_id = pool.pool_id and h.phase_key in (select c.phase_key from closed c)),
  'overrides',
    (select coalesce(jsonb_agg(jsonb_build_object(
              'overrideId', o.override_id, 'phase', o.phase_key, 'reason', o.reason,
              'createdAt', bolao.pick_history_ts(o.created_at), 'actor', o.actor)
              order by o.override_id), '[]'::jsonb)
       from bolao.pick_cutoff_overrides o
      where o.pool_id = pool.pool_id and o.phase_key in (select c.phase_key from closed c))
)
from pool;
$pool_pick_audit$;

comment on function public.pool_pick_audit(text) is
  'Leitura publica do historico de palpites de UM pool 2027, so das fases cujo prazo ja passou no '
  'relogio do servidor. Sem e-mail, pagador, meio ou participante: so o id publico da entrada. '
  'Qualquer slug fora de br2027/cdb2027/lib2027/copafem2027 devolve NULL. Dono: bolao_public_reader.';

revoke all on function public.pool_pick_audit(text) from public;

grant execute on function bolao.pick_history_ts(timestamptz) to bolao_public_reader;
grant create on schema public to bolao_public_reader;
alter function public.pool_pick_audit(text) owner to bolao_public_reader;
revoke create on schema public from bolao_public_reader;

grant execute on function public.pool_pick_audit(text) to anon, authenticated, service_role;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
do $verifica$
declare
  v_doc jsonb;
begin
  if (select count(*) from pg_trigger where not tgisinternal and tgname in (
        'classification_predictions_pick_audit', 'predictions_pick_audit', 'pick_history_server_fields',
        'pick_history_append_only', 'pick_history_no_truncate', 'pick_cutoff_overrides_server_fields',
        'pick_cutoff_overrides_append_only', 'pick_cutoff_overrides_no_truncate', 'pools_pick_cutoff_trail',
        'competition_edition_phases_pick_cutoff_trail', 'competition_edition_phases_pick_delete_guard')) <> 11 then
    raise exception 'PICK_AUDIT: gatilho ausente';
  end if;
  if has_table_privilege('anon', 'bolao.pick_history', 'select')
     or has_table_privilege('service_role', 'bolao.pick_history', 'insert')
     or has_table_privilege('service_role', 'bolao.pick_history', 'update')
     or has_table_privilege('authenticated', 'bolao.pick_cutoff_overrides', 'insert') then
    raise exception 'PICK_AUDIT: papel de cliente com privilegio na trilha';
  end if;
  if has_function_privilege('anon', 'bolao.pick_cutoff_override_begin(text, text, text)', 'execute')
     or has_function_privilege('service_role', 'bolao.pick_cutoff_override_begin(text, text, text)', 'execute') then
    raise exception 'PICK_AUDIT: override executavel por papel de cliente';
  end if;
  if public.pool_pick_audit('cdb2026') is not null or public.pool_pick_audit('main') is not null then
    raise exception 'PICK_AUDIT: leitura publica serviu pool fora da lista';
  end if;
  v_doc := public.pool_pick_audit('br2027');
  if v_doc is null or v_doc::text like '%@%' then
    raise exception 'PICK_AUDIT: documento publico ausente ou com forma de e-mail';
  end if;
end
$verifica$;

commit;

select 'trilha de palpites 2027: historico so-acrescenta encadeado, prazo no servidor, override registrado, leitura publica so de fases fechadas' as resultado;
