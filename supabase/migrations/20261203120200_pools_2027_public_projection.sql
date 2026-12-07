--
-- 20261203120200_pools_2027_public_projection.sql
--
-- ═══ A PROJEÇÃO PÚBLICA GANHA OS QUATRO POOLS DE 2027 — POR LISTA DE PERMISSÃO ═══════════════
--
-- `public.bolao_state_normalized_public` é a única superfície pública de leitura. Ela passa a ter
-- sete linhas: as três de hoje, INALTERADAS (cdb2026 por `bolao.cdb_public_document()`, br2026 e
-- main por `bolao.read_document()`), e uma por pool de 2027, servida por uma função NOVA e
-- separada: `bolao.pool2027_public_document(slug)`.
--
-- POR QUE UMA FUNÇÃO NOVA, E NÃO UM RAMO A MAIS EM `read_document`: `read_document` é GERADA
-- (scripts/db/emit_read_surface_migration.mjs) e serve os três pools no ar; editá-la à mão seria
-- uma terceira definição da forma do documento e mexeria em pool vivo. A função nova não toca em
-- nada de 2026.
--
-- ─── PRIVACIDADE — IGUAL A 2026, POR CONSTRUÇÃO ────────────────────────────────────────────
--
--   · lista de permissão: cada campo emitido é NOMEADO. Sai id, entryName, createdAt, updatedAt,
--     picks, diagnostics.demo, paid (só chaves = id público), deletedIds, meta e cutoffAt.
--     Não existe caminho para participantEmail, payerName, paymentMethod, paymentTo, clientRef,
--     auditLog nem diagnostics de dispositivo — nenhuma dessas colunas é lida.
--   · NÃO lê bolao.participants (onde mora e-mail/telefone) nem public.bolao_entry_private: o
--     nome público é pool_entries.display_label, como em `read_document`.
--   · NÃO lê public.bolao_state: a fonte é só o modelo normalizado.
--   · DONO = `bolao_public_reader` (NOLOGIN, NOBYPASSRLS, só SELECT nas relações da projeção),
--     o mesmo dono delimitado de `read_document` (20260813130000). SECURITY DEFINER com esse
--     dono significa "pode ler a projeção publicada", não "pode ler o que o postgres lê".
--   · argumento fechado: qualquer slug fora dos quatro devolve NULL. Um pool de 2026 nunca é
--     servido por aqui, e um pool de 2027 nunca é servido por `read_document`.
--
-- Os palpites: br2027 lê bolao.classification_predictions (mesma forma {g4,sa6,z4} do br2026).
-- cdb2027/lib2027/copafem2027 emitem `{}` — não há escritor de palpite deles ainda (a chave/
-- confrontos é a migração seguinte) e, portanto, não pode haver entrada.
--
-- A view é recriada com a MESMA forma (id, state, updated_at) e `security_invoker = true`; a ACL
-- existente (remediada em 20260822110933) é preservada pelo `create or replace`.
--
-- ROLLBACK: supabase/rollbacks/20261203120200_pools_2027_public_projection.rollback.sql
--

begin;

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

-- Dono delimitado — mesmo padrão de 20260813130000: CREATE no schema só pela duração do ALTER.
grant create on schema bolao to bolao_public_reader;
alter function bolao.pool2027_public_document(text) owner to bolao_public_reader;
revoke create on schema bolao from bolao_public_reader;

-- A view é security_invoker: quem lê precisa de EXECUTE na função (como em 20260813170000 para
-- read_document). Não precisa, e não ganha, USAGE no schema bolao.
grant execute on function bolao.pool2027_public_document(text) to anon, authenticated, service_role;
-- O espelho legado (20261203120300) roda como postgres; explícito em vez de depender de herança
-- de papel (bolao_public_reader é NOINHERIT e a herança de membro varia entre versões).
grant execute on function bolao.pool2027_public_document(text) to postgres;

create or replace view public.bolao_state_normalized_public
with (security_invoker = true) as
select
  d.doc_id as id,
  case when d.slug = 'cdb2026' then bolao.cdb_public_document()
       when d.slug in ('br2027', 'cdb2027', 'lib2027', 'copafem2027')
         then bolao.pool2027_public_document(d.slug)
       else bolao.read_document(d.slug) end as state,
  null::timestamptz as updated_at
from (values
  ('cdb2026', 'cdb2026'),
  ('br2026', 'br2026'),
  ('copa2026', 'main'),
  ('br2027', 'br2027'),
  ('cdb2027', 'cdb2027'),
  ('lib2027', 'lib2027'),
  ('copafem2027', 'copafem2027')
) as d(slug, doc_id);

comment on view public.bolao_state_normalized_public is
  'Sanitized public read surface in the legacy (id, state, updated_at) contract, so a client '
  'readTable can be re-pointed here with no application code change. Emits only whitelisted '
  'fields: no email, payer, payment method, payment reference, auth user id, ip, user agent, '
  'device metadata, lineage or provenance. updated_at is deliberately NULL. cdb2026 is served by '
  'bolao.cdb_public_document(); br2027/cdb2027/lib2027/copafem2027 by '
  'bolao.pool2027_public_document(slug), one row per pool, each from its own pool only.';

-- `create or replace view` sobre view existente PRESERVA a ACL: a remediação de 20260822110933
-- (anon/authenticated só com SELECT) continua valendo e não é repetida aqui — repeti-la mascararia
-- o controle negativo de test_public_projection_privs (remover a remediação tem de reprovar).
revoke all on table public.bolao_state_normalized_public from public;
grant select on table public.bolao_state_normalized_public to anon, authenticated;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
do $verifica$
declare
  v_txt   text;
  v_marca text;
begin
  -- (1) sete linhas, ids distintos
  if (select count(*) from public.bolao_state_normalized_public) <> 7
     or (select count(distinct id) from public.bolao_state_normalized_public) <> 7 then
    raise exception 'PROJECAO: esperava 7 linhas com ids distintos';
  end if;

  -- (2) cada pool 2027 tem documento, e nenhum campo privado atravessa
  select string_agg(state::text, ' ') into v_txt
    from public.bolao_state_normalized_public
   where id in ('br2027', 'cdb2027', 'lib2027', 'copafem2027');
  if (select count(*) from public.bolao_state_normalized_public
       where id in ('br2027', 'cdb2027', 'lib2027', 'copafem2027') and state is not null) <> 4 then
    raise exception 'PROJECAO: pool 2027 sem documento';
  end if;
  foreach v_marca in array array['participantEmail', 'payerName', 'paymentMethod', 'paymentTo',
                                 'clientRef', 'lastClientRef', 'accessToken', 'tokenHash',
                                 'auditLog', 'userAgent', '@'] loop
    if position(v_marca in coalesce(v_txt, '')) > 0 then
      raise exception 'PII_NA_PROJECAO_2027: % atravessou', v_marca;
    end if;
  end loop;

  -- (3) a função fechada não serve pool de 2026
  if bolao.pool2027_public_document('br2026') is not null
     or bolao.pool2027_public_document('cdb2026') is not null
     or bolao.pool2027_public_document('main') is not null then
    raise exception 'PROJECAO: pool2027_public_document serviu pool fora da lista';
  end if;
end
$verifica$;

commit;

select 'projecao publica: +4 linhas (br2027, cdb2027, lib2027, copafem2027), cada uma so do proprio pool' as resultado;
