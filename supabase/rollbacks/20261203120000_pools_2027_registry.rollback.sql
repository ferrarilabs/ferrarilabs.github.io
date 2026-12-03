-- Reversao de 20261203120000_pools_2027_registry.sql.
-- Efeito: os quatro pools 2027 deixam de existir (pool, taxa, edicao, linha legada). As
-- competicoes NOVAS (libertadores, copa-do-mundo-feminina) saem; as reaproveitadas de 2026 ficam.
-- So enquanto NENHUM pool 2027 tiver entrada, tombstone, confirmacao ou fase: recusa caso contrario.
-- Reverter 20261203120400, 0300, 0200 e 0100 antes (ordem inversa).
begin;
do $$ begin
  if exists (select 1 from bolao.pools pl where pl.slug in ('br2027','cdb2027','lib2027','copafem2027')
               and (exists (select 1 from bolao.pool_entries pe where pe.pool_id = pl.pool_id)
                 or exists (select 1 from bolao.pool_entry_tombstone t where t.pool_id = pl.pool_id)
                 or exists (select 1 from bolao.entry_payment_confirmation c where c.pool_id = pl.pool_id)
                 or exists (select 1 from bolao.competition_edition_phases ph where ph.competition_edition_id = pl.competition_edition_id))) then
    raise exception 'pool 2027 ja tem dado; reverter apagaria dado real';
  end if;
end $$;
delete from public.bolao_state where id in ('br2027','cdb2027','lib2027','copafem2027');
delete from bolao.pool_fee_schedule f using bolao.pools pl
 where f.pool_id = pl.pool_id and pl.slug in ('br2027','cdb2027','lib2027','copafem2027');
create temporary table _ed2027 on commit drop as
  select competition_edition_id from bolao.pools where slug in ('br2027','cdb2027','lib2027','copafem2027');
delete from bolao.pools where slug in ('br2027','cdb2027','lib2027','copafem2027');
delete from bolao.competition_editions ce using _ed2027 e where ce.competition_edition_id = e.competition_edition_id;
delete from bolao.competitions c where c.slug in ('libertadores','copa-do-mundo-feminina')
   and not exists (select 1 from bolao.competition_editions ce where ce.competition_id = c.competition_id);
commit;
