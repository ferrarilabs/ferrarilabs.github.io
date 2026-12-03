-- Reversao de 20261203120200_pools_2027_public_projection.sql.
-- Efeito: a projecao publica volta as TRES linhas de 20260816020000 (cdb2026, br2026, main) e a
-- funcao bolao.pool2027_public_document sai. Os pools 2027 deixam de ter leitura publica.
-- Reverter 20261203120300 ANTES (o espelho legado chama esta funcao).
--
begin;
create or replace view public.bolao_state_normalized_public
with (security_invoker = true) as
select
  d.doc_id as id,
  case when d.slug = 'cdb2026' then bolao.cdb_public_document()
       else bolao.read_document(d.slug) end as state,
  null::timestamptz as updated_at
from (values
  ('cdb2026', 'cdb2026'),
  ('br2026', 'br2026'),
  ('copa2026', 'main')
) as d(slug, doc_id);

comment on view public.bolao_state_normalized_public is
  'Sanitized public read surface in the legacy (id, state, updated_at) contract, so a client '
  'readTable can be re-pointed here with no application code change. Emits only whitelisted '
  'fields: no email, payer, payment method, payment reference, auth user id, ip, user agent, '
  'device metadata, lineage or provenance. updated_at is deliberately NULL. cdb2026 is served by '
  'bolao.cdb_public_document(), which additionally exposes picks stored against virtual tie slugs '
  '(sf-1/sf-2/final-1) that the normalized model cannot hold.';

revoke all on table public.bolao_state_normalized_public from public;
grant select on table public.bolao_state_normalized_public to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on table public.bolao_state_normalized_public from anon, authenticated;

drop function if exists bolao.pool2027_public_document(text);
commit;
