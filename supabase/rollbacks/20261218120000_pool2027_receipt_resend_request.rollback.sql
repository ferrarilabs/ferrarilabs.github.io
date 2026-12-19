-- Reversao de 20261218120000_pool2027_receipt_resend_request.sql.
-- Efeito: somem a RPC publica de reenvio de comprovante, o resolvedor do consumidor, a allowlist,
-- os limites e o log de pedidos. Um consumidor de entrega que ainda esteja agendado passa a falhar
-- FECHADO (sem resolvedor nao ha endereco). RECUSA se ja houver pedido registrado ou evento
-- `pool2027.receipt_resend` na fila: pedido real nao e descartado por rollback (exportar/drenar
-- antes e decisao do organizador). Nao toca bolao.outbox_events.
begin;
do $recusa$
begin
  if to_regclass('bolao.receipt_resend_requests') is not null
     and exists (select 1 from bolao.receipt_resend_requests) then
    raise exception 'ROLLBACK_RECUSADO: bolao.receipt_resend_requests tem linhas; exporte e decida antes';
  end if;
  if exists (select 1 from bolao.outbox_events where event_type = 'pool2027.receipt_resend') then
    raise exception 'ROLLBACK_RECUSADO: ha eventos pool2027.receipt_resend em bolao.outbox_events';
  end if;
end
$recusa$;
drop function if exists public.request_receipt_resend(text, text);
drop function if exists public.op_pool2027_receipt_resend_recipient(uuid);
drop table if exists bolao.receipt_resend_requests;
drop function if exists bolao.receipt_resend_limits();
drop function if exists bolao.receipt_resend_allowed_pools();
commit;
