-- Reversao de 20261206120000_pools_2027_pick_audit_trail.sql.
-- Efeito: somem os gatilhos de trilha/prazo, a leitura publica e o override. RECUSA se a trilha
-- ja tiver qualquer linha: historico de palpite real nao e descartado por rollback (exportar
-- antes e decisao do organizador).
begin;
do $recusa$
begin
  if to_regclass('bolao.pick_history') is not null and exists (select 1 from bolao.pick_history) then
    raise exception 'ROLLBACK_RECUSADO: bolao.pick_history tem linhas; exporte e decida antes';
  end if;
end
$recusa$;
drop trigger if exists classification_predictions_pick_audit on bolao.classification_predictions;
drop trigger if exists predictions_pick_audit on bolao.predictions;
drop trigger if exists pools_pick_cutoff_trail on bolao.pools;
drop trigger if exists competition_edition_phases_pick_cutoff_trail on bolao.competition_edition_phases;
drop trigger if exists competition_edition_phases_pick_delete_guard on bolao.competition_edition_phases;
drop function if exists public.pool_pick_audit(text);
drop function if exists bolao.pick_cutoff_override_begin(text, text, text);
drop table if exists bolao.pick_history;
drop table if exists bolao.pick_cutoff_overrides;
drop function if exists bolao.pick_audit_trail();
drop function if exists bolao.pick_cutoff_change_trail();
drop function if exists bolao.pick_phase_delete_guard();
drop function if exists bolao.pick_history_before_insert();
drop function if exists bolao.pick_cutoff_overrides_before_insert();
drop function if exists bolao.append_only_guard();
drop function if exists bolao.pick_audit_describe(text, jsonb);
drop function if exists bolao.pick_phase_cutoff(uuid, text);
drop function if exists bolao.pick_audit_path();
drop function if exists bolao.pick_audit_actor();
drop function if exists bolao.pick_history_lp(text[]);
drop function if exists bolao.pick_history_ts(timestamptz);
commit;
