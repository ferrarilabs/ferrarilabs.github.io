--
-- 20261203120100_pools_2027_isolation_guards.sql
--
-- ═══ SEPARAÇÃO POR CONSTRUÇÃO: NENHUMA LINHA DE UM POOL 2027+ APONTA PARA OUTRO POOL ══════════
--
-- "lembre-se que tudo deve ser separado" (Eduardo, 2026-12-03). Separar por convenção — cada
-- função lembrar de filtrar pelo pool certo — é o que o modelo atual faz, e ele tem pelo menos
-- dois pontos que NÃO filtram:
--
--   · `bolao.cdb_mirror_entry_picks` (20260813160000) junta palpite a confronto por
--     `bolao.ties.slug` SEM filtrar edição. `ties.slug` é único só dentro da fase. Um confronto
--     de 2027 com o mesmo slug de um de 2026 ('f5-1', 'qf-1', ...) faria o salvamento de um
--     participante do cdb2026 gravar palpite no confronto de 2027.
--   · o ramo copa2026 de `bolao.read_document` lista em `deletedResults` TODO resultado
--     substituído do banco, de qualquer edição.
--
-- Nenhum dos dois vaza hoje — não existe confronto nem resultado de 2027. Mas o próximo passo
-- (chave do CDB2027/Libertadores) os cria. Em vez de reescrever funções vivas do cdb2026/copa2026
-- (proibido: comportamento dos apps no ar não muda), esta migração põe a regra NO DADO, onde
-- nenhuma função consegue esquecê-la:
--
--   G1  bolao.predictions            o palpite e o jogo/confronto são da MESMA edição do pool da
--                                     entrada.
--   G2  bolao.entry_payment_confirmation   a confirmação e a entrada são do MESMO pool.
--   G3  bolao.ties                   um confronto de edição 2027+ não pode ter slug igual ao de
--                                     confronto de OUTRA edição (e vice-versa) — fecha o join
--                                     por slug sem edição do cdb2026 antes que ele possa errar.
--   G4  bolao.pool_entries           entrada de pool 2027+ não troca de pool depois de criada.
--   G5  public.bolao_state           as linhas legadas dos pools 2027 são ESPELHO: só os
--                                     escritores normalizados de 2027 (20261203120300) as
--                                     atualizam ou apagam. As RPCs legadas `op_*`
--                                     (bolao/shared/sql/017) aceitam qualquer p_pool_id e gravariam
--                                     só o documento, divergindo do modelo normalizado.
--
-- ESCOPO: as regras G1–G4 só atuam quando ALGUM lado é de edição com season_start_year >= 2027.
-- Para linhas 100% de 2026 a função retorna na primeira linha: o comportamento dos pools no ar não
-- muda, e um dado de 2026 que hoje é aceito continua aceito. G5 só olha os quatro ids de 2027.
-- O que muda é exatamente o que se quer impedir: um caminho de 2026 que tente tocar um objeto de
-- 2027 passa a FALHAR em vez de vazar (falha fechado).
--
-- Idempotente: `create or replace function`, e todo `create trigger` é precedido do
-- `drop trigger if exists` do mesmo nome.
--
-- ROLLBACK: supabase/rollbacks/20261203120100_pools_2027_isolation_guards.rollback.sql
--

begin;

-- ── Helpers ─────────────────────────────────────────────────────────────────────────────────

-- Ano da edição de um pool. NULL se o pool não existe.
create or replace function bolao.pool_season_year(p_pool_id uuid)
returns integer
language sql
stable
set search_path = pg_catalog, public
as $$
  select ce.season_start_year
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.pool_id = p_pool_id
$$;
comment on function bolao.pool_season_year(uuid) is
  'Ano da edicao de um pool. Usado pelas guardas de separacao de 2027 (20261203120100).';
revoke all on function bolao.pool_season_year(uuid) from public;

-- ── G1: palpite ↔ jogo/confronto da mesma edição ────────────────────────────────────────────
create or replace function bolao.guard_prediction_pool_scope()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_entry_edition uuid;
  v_entry_year    integer;
  v_subj_edition  uuid;
  v_subj_year     integer;
begin
  select pl.competition_edition_id, ce.season_start_year
    into v_entry_edition, v_entry_year
    from bolao.pool_entries pe
    join bolao.pools pl on pl.pool_id = pe.pool_id
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pe.pool_entry_id = new.pool_entry_id;

  if new.match_id is not null then
    select ph.competition_edition_id, ce.season_start_year into v_subj_edition, v_subj_year
      from bolao.matches m
      join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
      join bolao.competition_editions ce on ce.competition_edition_id = ph.competition_edition_id
     where m.match_id = new.match_id;
  elsif new.tie_id is not null then
    select ph.competition_edition_id, ce.season_start_year into v_subj_edition, v_subj_year
      from bolao.ties ti
      join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = ti.competition_edition_phase_id
      join bolao.competition_editions ce on ce.competition_edition_id = ph.competition_edition_id
     where ti.tie_id = new.tie_id;
  end if;

  -- 2026 com 2026: fora do escopo, comportamento inalterado.
  if coalesce(v_entry_year, 0) < 2027 and coalesce(v_subj_year, 0) < 2027 then
    return new;
  end if;

  if v_entry_edition is null or v_subj_edition is null or v_entry_edition <> v_subj_edition then
    raise exception 'POOL_SCOPE_VIOLATION: palpite da entrada % aponta para jogo/confronto de outra edicao', new.pool_entry_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function bolao.guard_prediction_pool_scope() from public;

drop trigger if exists predictions_pool_scope_guard on bolao.predictions;
create trigger predictions_pool_scope_guard
  before insert or update on bolao.predictions
  for each row execute function bolao.guard_prediction_pool_scope();

-- ── G2: confirmação de pagamento ↔ entrada do mesmo pool ────────────────────────────────────
create or replace function bolao.guard_payment_confirmation_pool_scope()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_entry_pool uuid;
begin
  if new.pool_entry_id is null then
    return new;
  end if;
  select pe.pool_id into v_entry_pool from bolao.pool_entries pe where pe.pool_entry_id = new.pool_entry_id;
  if coalesce(bolao.pool_season_year(new.pool_id), 0) < 2027
     and coalesce(bolao.pool_season_year(v_entry_pool), 0) < 2027 then
    return new;
  end if;
  if v_entry_pool is distinct from new.pool_id then
    raise exception 'POOL_SCOPE_VIOLATION: confirmacao de pagamento do pool % aponta para entrada de outro pool', new.pool_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function bolao.guard_payment_confirmation_pool_scope() from public;

drop trigger if exists entry_payment_confirmation_pool_scope_guard on bolao.entry_payment_confirmation;
create trigger entry_payment_confirmation_pool_scope_guard
  before insert or update on bolao.entry_payment_confirmation
  for each row execute function bolao.guard_payment_confirmation_pool_scope();

-- ── G3: slug de confronto de 2027+ não colide com slug de outra edição ──────────────────────
create or replace function bolao.guard_tie_slug_isolation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_edition uuid;
  v_year    integer;
begin
  select ph.competition_edition_id, ce.season_start_year into v_edition, v_year
    from bolao.competition_edition_phases ph
    join bolao.competition_editions ce on ce.competition_edition_id = ph.competition_edition_id
   where ph.competition_edition_phase_id = new.competition_edition_phase_id;

  if exists (
    select 1
      from bolao.ties ti
      join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = ti.competition_edition_phase_id
      join bolao.competition_editions ce on ce.competition_edition_id = ph.competition_edition_id
     where ti.slug = new.slug
       and ti.tie_id <> new.tie_id
       and ph.competition_edition_id <> v_edition
       and (coalesce(v_year, 0) >= 2027 or ce.season_start_year >= 2027)
  ) then
    raise exception 'POOL_SCOPE_VIOLATION: slug de confronto % ja existe em outra edicao; funcoes do cdb2026 juntam por slug sem edicao', new.slug
      using errcode = '23505';
  end if;
  return new;
end
$$;
revoke all on function bolao.guard_tie_slug_isolation() from public;

drop trigger if exists ties_slug_isolation_guard on bolao.ties;
create trigger ties_slug_isolation_guard
  before insert or update of slug, competition_edition_phase_id on bolao.ties
  for each row execute function bolao.guard_tie_slug_isolation();

-- ── G4: entrada de 2027+ não muda de pool ───────────────────────────────────────────────────
create or replace function bolao.guard_pool_entry_pool_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.pool_id is distinct from old.pool_id
     and (coalesce(bolao.pool_season_year(old.pool_id), 0) >= 2027
          or coalesce(bolao.pool_season_year(new.pool_id), 0) >= 2027) then
    raise exception 'POOL_SCOPE_VIOLATION: entrada % nao pode trocar de pool', old.pool_entry_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function bolao.guard_pool_entry_pool_immutable() from public;

drop trigger if exists pool_entries_pool_immutable_guard on bolao.pool_entries;
create trigger pool_entries_pool_immutable_guard
  before update of pool_id on bolao.pool_entries
  for each row execute function bolao.guard_pool_entry_pool_immutable();

-- ── G5: linha legada de pool 2027 é espelho — só escritor normalizado de 2027 a altera ───────
--
-- O escritor sinaliza com `set_config('bolao.pool2027_writer', 'on', true)` — LOCAL à transação,
-- some no commit/rollback. INSERT fica fora de propósito: a criação das linhas é da migração de
-- registro (`on conflict do nothing`, reaplicável), e um BEFORE INSERT dispararia mesmo quando o
-- conflito transforma o insert em nada.
create or replace function bolao.guard_bolao_state_pool2027_fence()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if old.id not in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if coalesce(current_setting('bolao.pool2027_writer', true), '') <> 'on' then
    raise exception 'POOL_2027_LEGACY_FENCE: % em bolao_state[%] fora do escritor normalizado de 2027', tg_op, old.id
      using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'POOL_2027_LEGACY_FENCE: id de bolao_state[%] nao muda', old.id using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
comment on function bolao.guard_bolao_state_pool2027_fence() is
  'Gatilho: as linhas br2027/cdb2027/lib2027/copafem2027 de bolao_state sao espelho do modelo '
  'normalizado; so os escritores de 2027 (flag de transacao bolao.pool2027_writer) as alteram. '
  'Para qualquer outro id retorna na primeira linha.';
revoke all on function bolao.guard_bolao_state_pool2027_fence() from public;

drop trigger if exists bolao_state_pool2027_fence on public.bolao_state;
create trigger bolao_state_pool2027_fence
  before update or delete on public.bolao_state
  for each row execute function bolao.guard_bolao_state_pool2027_fence();

commit;

select 'guardas de separacao 2027: predictions, confirmacoes, slugs de confronto, pool da entrada, cerca do documento legado' as resultado;
