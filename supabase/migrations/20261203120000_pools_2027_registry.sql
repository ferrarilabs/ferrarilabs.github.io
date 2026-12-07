--
-- 20261203120000_pools_2027_registry.sql
--
-- ═══ OS QUATRO BOLÕES DE 2027 EXISTEM — SEPARADOS, FECHADOS E SEM ENTRADA ═══════════════════
--
-- Autorizado pelo Eduardo em 2026-12-03 ("pode aplicar a migração do banco ... lembre-se que
-- tudo deve ser separado"). Plano: docs/bolao/2027_PLAN.md §4 e o DATABASE_PLAN.md de cada app.
--
-- Cria, para cada um de br2027, cdb2027, lib2027 e copafem2027:
--
--   · uma EDIÇÃO 2027 própria em bolao.competition_editions;
--   · um POOL próprio em bolao.pools (slug único, uuid próprio), status 'frozen';
--   · uma TAXA própria em bolao.pool_fee_schedule (US$5, decisão de 2026-12-03);
--   · uma LINHA própria em public.bolao_state (id = slug), documento vazio, SEM PII.
--
-- Nada é compartilhado entre pools: cada um tem seu pool_id, sua edição, sua taxa e sua linha.
-- A única coisa reaproveitada é a COMPETIÇÃO durável (Brasileirão, Copa do Brasil), que é a chave
-- de comparação ano a ano do modelo (M3) e não carrega entrada, pagamento nem resultado.
--
-- ─── O QUE ESTA MIGRAÇÃO NÃO FAZ ────────────────────────────────────────────────────────────
--
--   · NÃO abre inscrição. `submit_entry` continua com allowlist VAZIA (20261203120300 mantém isso)
--     e os quatro pools nascem 'frozen'.
--   · NÃO dá a `anon` acesso à linha crua de bolao_state: as políticas legadas de anon
--     (20260812080000) listam só 'main' e 'br2026' e NÃO são estendidas. A leitura pública dos
--     pools 2027 é só pela projeção sanitizada (20261203120200).
--   · NÃO cria fase, confronto, jogo nem resultado (item 3 do plano, migração seguinte).
--   · NÃO cria workflow nem e-mail.
--
-- ─── PRAZOS ─────────────────────────────────────────────────────────────────────────────────
--
-- br2027: entry_cutoff_at = 2027-01-27T15:00:00Z (12:00 de Brasília do dia da 1ª rodada), o MESMO
-- fallback conservador do app (bolao/br2027/js/config.js `cutoffIso`). Os horários oficiais da 1ª
-- rodada ainda NÃO foram publicados pela CBF; quando forem, o prazo é ANTECIPADO para kickoff − 1h
-- por migração própria (um prazo só antecipa, nunca adia — lição R3).
-- cdb2027 / lib2027 / copafem2027: entry_cutoff_at = NULL. Os horários são DESCONHECIDOS e não são
-- inventados aqui. NULL é FECHADO por construção no novo `submit_entry` (20261203120300).
--
-- ─── IDEMPOTÊNCIA ───────────────────────────────────────────────────────────────────────────
--
-- Reaplicável sem erro e sem efeito: toda escrita é `insert ... on conflict do nothing` ou
-- `insert ... where not exists`. Nenhuma linha existente é alterada — rodar de novo não move
-- prazo, taxa nem status que um operador já tenha ajustado.
--
-- ROLLBACK: supabase/rollbacks/20261203120000_pools_2027_registry.rollback.sql
--           (só enquanto nenhum pool 2027 tiver entrada real).
--

begin;

do $registro$
declare
  r          record;
  v_comp     uuid;
  v_edition  uuid;
  v_pool     uuid;
begin
  for r in
    select * from (values
      -- slug,          competição 2026 de referência, slug de competição nova, nome da competição,        tipo,                                      nome do pool,                               prazo
      ('br2027',      'br2026',  'brasileirao-serie-a',    'Brasileirão Série A',     'league'::bolao.competition_kind,              'Bolão Brasileirão - 2027',            '2027-01-27T15:00:00Z'::timestamptz),
      ('cdb2027',     'cdb2026', 'copa-do-brasil',         'Copa do Brasil',          'knockout'::bolao.competition_kind,            'Bolão Copa do Brasil - 2027',         null::timestamptz),
      ('lib2027',     null,      'libertadores',           'Copa Libertadores',       'group_then_knockout'::bolao.competition_kind, 'Bolão Libertadores - 2027',           null::timestamptz),
      ('copafem2027', null,      'copa-do-mundo-feminina', 'Copa do Mundo Feminina',  'group_then_knockout'::bolao.competition_kind, 'Bolão Copa do Mundo Feminina - 2027', null::timestamptz)
    ) as t(slug, ref_pool_2026, comp_slug, comp_name, comp_kind, pool_name, cutoff)
  loop
    -- 1. COMPETIÇÃO durável. Para BR e CDB é a MESMA competição do pool de 2026 (lida pelo pool,
    --    não por slug de competição, que o repositório não registra). Sem o pool de 2026 (uma
    --    reconstrução limpa), cai para a competição pelo slug, criando-a se faltar.
    v_comp := null;
    if r.ref_pool_2026 is not null then
      select ce.competition_id into v_comp
        from bolao.pools pl
        join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
       where pl.slug = r.ref_pool_2026;
    end if;
    if v_comp is null then
      insert into bolao.competitions (slug, name, kind)
      values (r.comp_slug, r.comp_name, r.comp_kind)
      on conflict (slug) do nothing;
      select c.competition_id into v_comp from bolao.competitions c where c.slug = r.comp_slug;
    end if;

    -- 2. EDIÇÃO 2027 — própria deste pool. Unicidade (competition_id, season_start_year).
    insert into bolao.competition_editions (competition_id, season_label, season_start_year, status)
    select v_comp, '2027', 2027, 'planned'
     where not exists (select 1 from bolao.competition_editions ce
                        where ce.competition_id = v_comp and ce.season_start_year = 2027);
    select ce.competition_edition_id into v_edition
      from bolao.competition_editions ce
     where ce.competition_id = v_comp and ce.season_start_year = 2027;

    -- 3. POOL — 'frozen' até a ativação (migração de ativação própria, depois da publicação).
    insert into bolao.pools (competition_edition_id, slug, name, status, entry_cutoff_at)
    select v_edition, r.slug, r.pool_name, 'frozen', r.cutoff
     where not exists (select 1 from bolao.pools pl where pl.slug = r.slug);
    select pl.pool_id into v_pool from bolao.pools pl where pl.slug = r.slug;

    -- Um pool 2027 que já existisse apontando para OUTRA edição seria exatamente o
    -- compartilhamento que esta migração existe para impedir. Falha fechado.
    if not exists (select 1 from bolao.pools pl
                    where pl.pool_id = v_pool and pl.competition_edition_id = v_edition) then
      raise exception 'POOL_2027_EDICAO_ERRADA: % não aponta para a edição 2027 própria', r.slug;
    end if;

    -- 4. TAXA — US$5 por entrada (decisão de 2026-12-03). No máximo UMA taxa vigente por pool
    --    (índice parcial pool_fee_schedule_pool_id_uidx).
    insert into bolao.pool_fee_schedule (pool_id, fee_amount, currency, basis, effective_from, confidence, source)
    select v_pool, 5.00, 'USD', 'per_entry', '2026-12-03T00:00:00Z', 'asserted',
           'Decisao do organizador em 2026-12-03: US$5 por bolao, cada competicao com sua inscricao (docs/bolao/2027_PLAN.md secao 0)'
     where not exists (select 1 from bolao.pool_fee_schedule f
                        where f.pool_id = v_pool and f.effective_to is null);
  end loop;
end
$registro$;

-- 5. LINHAS do documento legado — uma por pool, id = slug. Formas iniciais = emptyState() de cada
--    app (DATABASE_PLAN.md). Nenhuma traz PII, e nenhuma traz prazo inventado: só o br2027 leva
--    `cutoffAt`, igual ao bolao.pools.entry_cutoff_at acima.
insert into public.bolao_state (id, state)
values
  ('br2027', jsonb_build_object(
     'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
     'cutoffAt', '2027-01-27T15:00:00.000Z')),
  ('cdb2027', jsonb_build_object(
     'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
     'phases', '{}'::jsonb, 'ties', '{}'::jsonb, 'rosterFrozen', false)),
  ('lib2027', jsonb_build_object(
     'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
     'phases', '{}'::jsonb, 'groups', '{}'::jsonb, 'groupsFinal', '{}'::jsonb)),
  ('copafem2027', jsonb_build_object(
     'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
     'results', '{}'::jsonb, 'groupResults', '{}'::jsonb, 'officialSeeds', '{}'::jsonb))
on conflict (id) do nothing;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
do $verifica$
declare
  v_n int;
begin
  -- quatro pools, quatro uuids distintos, quatro edições distintas, todas de 2027
  select count(*), count(distinct pl.pool_id), count(distinct pl.competition_edition_id)
    into v_n
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug in ('br2027','cdb2027','lib2027','copafem2027')
     and ce.season_start_year = 2027;
  if v_n <> 4 then
    raise exception 'POOLS_2027: esperava 4 pools em edições 2027, achei %', v_n;
  end if;
  if (select count(distinct pl.competition_edition_id) from bolao.pools pl
       where pl.slug in ('br2027','cdb2027','lib2027','copafem2027')) <> 4 then
    raise exception 'POOLS_2027: dois pools 2027 compartilham edição';
  end if;
  -- nenhuma edição 2027 é compartilhada com pool de outro ano
  if exists (select 1 from bolao.pools a join bolao.pools b
                on a.competition_edition_id = b.competition_edition_id and a.pool_id <> b.pool_id
              where a.slug in ('br2027','cdb2027','lib2027','copafem2027')) then
    raise exception 'POOLS_2027: edição 2027 compartilhada com outro pool';
  end if;
  -- uma taxa vigente por pool
  if (select count(*) from bolao.pool_fee_schedule f join bolao.pools pl on pl.pool_id = f.pool_id
       where pl.slug in ('br2027','cdb2027','lib2027','copafem2027') and f.effective_to is null) <> 4 then
    raise exception 'POOLS_2027: taxa vigente ausente ou duplicada';
  end if;
  -- quatro linhas legadas, e nenhuma com endereço de e-mail
  if (select count(*) from public.bolao_state s
       where s.id in ('br2027','cdb2027','lib2027','copafem2027')) <> 4 then
    raise exception 'POOLS_2027: linha de bolao_state ausente';
  end if;
  if exists (select 1 from public.bolao_state s
              where s.id in ('br2027','cdb2027','lib2027','copafem2027')
                and s.state::text like '%@%') then
    raise exception 'POOLS_2027: documento 2027 contém valor com forma de e-mail';
  end if;
end
$verifica$;

commit;

select 'pools 2027 registrados: br2027, cdb2027, lib2027, copafem2027 — separados, frozen, sem entrada' as resultado;
