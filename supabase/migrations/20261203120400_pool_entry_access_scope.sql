--
-- 20261203120400_pool_entry_access_scope.sql
--
-- ═══ CREDENCIAL DE ENTRADA COM ESCOPO DE POOL — para 2027 não herdar a do cdb2026 ═══════════
--
-- `public.cdb_entry_access` + `_cdb_entry_id_from_token` (20260812070000) não têm coluna de pool:
-- um token resolve para um entry id e as funções `cdb_*` gravam no documento 'cdb2026'. Servem só
-- ao cdb2026 e assim continuam. Os apps de 2027 vão precisar de "editar por código"/comprovante
-- (palpites por fase do CDB2027/Libertadores, chave da Copa Feminina) — e esse acesso NÃO pode
-- reaproveitar aquela tabela.
--
-- Esta migração cria o lugar certo ANTES de existir consumidor, para que a decisão de escopo
-- esteja no esquema e não na memória de quem escrever a RPC:
--
--   bolao.pool_entry_access (pool_id, pool_entry_id, token_hash, …)
--     · pool_id NOT NULL, FK para bolao.pools;
--     · token único POR POOL — unique (pool_id, token_hash); o mesmo segredo em dois pools são
--       duas credenciais, e uma busca que não filtre por pool não tem índice que a sirva;
--     · guarda: a entrada referida pertence AO MESMO pool (POOL_SCOPE_VIOLATION);
--     · só o hash é guardado; nunca o token;
--     · RLS ligada e FORÇADA, zero políticas, nenhum GRANT a anon/authenticated: só dono e
--       service_role por função definida em migração futura.
--
-- Nenhuma função lê ou grava esta tabela ainda. Nenhuma RPC é criada.
--
-- Idempotente: `create table if not exists`, `create unique index if not exists`, e o gatilho
-- precedido do `drop trigger if exists`.
--
-- ROLLBACK: supabase/rollbacks/20261203120400_pool_entry_access_scope.rollback.sql
--

begin;

create table if not exists bolao.pool_entry_access (
  pool_entry_access_id uuid        primary key default gen_random_uuid(),
  pool_id              uuid        not null,
  pool_entry_id        uuid        not null,
  token_hash           text        not null,
  created_at           timestamptz not null default now(),
  revoked_at           timestamptz,
  constraint pool_entry_access_pool_id_fkey
    foreign key (pool_id) references bolao.pools (pool_id) on update restrict on delete restrict,
  constraint pool_entry_access_pool_entry_id_fkey
    foreign key (pool_entry_id) references bolao.pool_entries (pool_entry_id) on update restrict on delete restrict,
  constraint pea_token_hash_is_sha256 check (token_hash ~ '^[0-9a-f]{64}$')
);

comment on table bolao.pool_entry_access is
  'Credencial de acesso a UMA entrada de UM pool (editar por codigo, comprovante). Escopo de pool '
  'obrigatorio: token unico por (pool_id, token_hash) e a entrada tem de ser do mesmo pool. Criada '
  'para os pools 2027 nao reaproveitarem a credencial do cdb2026 (20260812070000), que nao tem coluna de pool.';
comment on column bolao.pool_entry_access.token_hash is
  'sha256 hex do token. O token em si nunca e guardado.';

create unique index if not exists pool_entry_access_pool_id_token_hash_uidx
  on bolao.pool_entry_access (pool_id, token_hash);
create index if not exists pool_entry_access_pool_entry_id_idx
  on bolao.pool_entry_access (pool_entry_id);

alter table bolao.pool_entry_access enable row level security;
alter table bolao.pool_entry_access force row level security;
revoke all on table bolao.pool_entry_access from public;

create or replace function bolao.guard_pool_entry_access_scope()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from bolao.pool_entries pe
                  where pe.pool_entry_id = new.pool_entry_id and pe.pool_id = new.pool_id) then
    raise exception 'POOL_SCOPE_VIOLATION: credencial do pool % aponta para entrada de outro pool', new.pool_id
      using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function bolao.guard_pool_entry_access_scope() from public;

drop trigger if exists pool_entry_access_scope_guard on bolao.pool_entry_access;
create trigger pool_entry_access_scope_guard
  before insert or update on bolao.pool_entry_access
  for each row execute function bolao.guard_pool_entry_access_scope();

commit;

select 'bolao.pool_entry_access: credencial com escopo de pool, sem consumidor ainda' as resultado;
