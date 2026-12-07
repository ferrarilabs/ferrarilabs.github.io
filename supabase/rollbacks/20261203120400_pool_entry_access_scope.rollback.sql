-- Reversao de 20261203120400_pool_entry_access_scope.sql.
-- Efeito: some a credencial com escopo de pool. Seguro enquanto nenhuma RPC a usar (nenhuma usa
-- nesta versao). Recusa se ja houver credencial gravada: apagar credencial viva e decisao de operador.
begin;
do $$ begin
  if to_regclass('bolao.pool_entry_access') is not null
     and exists (select 1 from bolao.pool_entry_access) then
    raise exception 'pool_entry_access tem linhas; reverter apagaria credenciais vivas';
  end if;
end $$;
drop trigger if exists pool_entry_access_scope_guard on bolao.pool_entry_access;
drop function if exists bolao.guard_pool_entry_access_scope();
drop table if exists bolao.pool_entry_access;
commit;
