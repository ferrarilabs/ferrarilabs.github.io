-- Reversao de 20261203120100_pools_2027_isolation_guards.sql.
-- Efeito: as guardas de separacao saem do DADO; a separacao volta a depender so de cada funcao
-- filtrar o pool certo. A cerca G5 sai: as op_* legadas voltam a conseguir gravar as linhas 2027
-- do documento (divergindo do normalizado). Reverter ANTES de 20261203120300 exige reverter aquela
-- primeiro (o espelho legado depende da cerca so para passar por ela, nao para existir).
begin;
drop trigger if exists bolao_state_pool2027_fence on public.bolao_state;
drop trigger if exists pool_entries_pool_immutable_guard on bolao.pool_entries;
drop trigger if exists ties_slug_isolation_guard on bolao.ties;
drop trigger if exists entry_payment_confirmation_pool_scope_guard on bolao.entry_payment_confirmation;
drop trigger if exists predictions_pool_scope_guard on bolao.predictions;
drop function if exists bolao.guard_bolao_state_pool2027_fence();
drop function if exists bolao.guard_pool_entry_pool_immutable();
drop function if exists bolao.guard_tie_slug_isolation();
drop function if exists bolao.guard_payment_confirmation_pool_scope();
drop function if exists bolao.guard_prediction_pool_scope();
drop function if exists bolao.pool_season_year(uuid);
commit;
