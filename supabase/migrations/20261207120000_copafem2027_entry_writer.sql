--
-- 20261207120000_copafem2027_entry_writer.sql
--
-- ═══ ESCRITOR NORMALIZADO DO COPAFEM2027 — CONSTRUÍDO, E AINDA FECHADO ═══════════════════════
--
-- O `submit_entry` de 20261203120300 recusa qualquer pool que não seja o br2027 ("competicao sem
-- escritor normalizado"), e o pool copafem2027 (20261203120000) nasceu sem fase, sem jogo e sem
-- prazo. Esta migração dá ao Bolão Copa do Mundo Feminina - 2027 o MESMO caminho de criação de
-- entrada do br2027 — e NÃO abre inscrição: a allowlist continua VAZIA e o pool continua
-- `frozen`, com prazo NULL (= fechado). A ativação é migração própria, no PR de publicação do app
-- (texto em docs/bolao/2027_DB_MIGRATIONS.md, "Ativação do COPAFEM2027").
--
-- ─── O QUE ESTA MIGRAÇÃO CRIA ───────────────────────────────────────────────────────────────
--
--   1. FASES da edição 2027 da Copa Feminina (só desta edição): 'grupos' (ordinal 1) e
--      'mata-mata' (ordinal 2) — as duas etapas do app (bolao/copafem2027, "Fase de grupos" e
--      "Mata-mata"), ambas com `cutoff_at` NULL. A trilha de palpites (20261206120000) aplica o
--      prazo da FASE a cada palpite de jogo; sem prazo, a escrita é recusada. A ativação preenche
--      os três prazos (pool + duas fases) com o MESMO instante, numa transação só.
--   2. JOGOS (64) em bolao.matches, nas fases acima, com `provider_match_ref` PREFIXADO pelo pool
--      (`copafem2027:A-1` … `copafem2027:64`). O índice `matches_provider_match_ref_uidx` é GLOBAL
--      e os números de jogo se repetem entre torneios (a Copa 2026 usa 73..104 sem prefixo): o
--      prefixo torna a colisão com qualquer jogo de outra edição impossível por construção — a
--      mesma regra registrada para cdb2027 em 2027_DB_MIGRATIONS.md ("chaves têm de conter o pool").
--      Lados = os do app (bolao/copafem2027/js/data.js), nunca um time:
--        · grupos  A-1..H-6: a POSIÇÃO DO SORTEIO ('A1'..'H4'), a identidade da seleção no
--          palpite (a vencedora da repescagem herda a posição do marcador "Play-off N");
--        · oitavas 49..56: a CHAVE DE SEMENTE ('1A', '2B', …) — 1º/2º do grupo;
--        · quartas em diante 57..64: referência ESTRUTURAL (jogo de origem + winner|loser), o
--          padrão Q39-A1 da Copa 2026 (20260813000000_copa_bracket_forward_slots).
--      O teste estático scripts/db/test_copafem2027_entry_writer.mjs exige que esta lista seja
--      IGUAL à de data.js: se a FIFA mudar um pareamento (`pairingTbc`), o gate reprova até uma
--      migração nova acertar os jogos — antes de qualquer entrada.
--      Sem horário (`kickoff_at` NULL): a FIFA ainda não publicou os horários.
--   3. `submit_entry` com escritor para 'copafem2027' — o corpo do br2027 fica IDÊNTICO; o ramo
--      novo REVALIDA tudo no servidor e nunca confia no cliente:
--        · `p_picks` = exatamente {groupScores, groupTiebreaks, picks} (a forma da entrada do app);
--        · groupScores: EXATAMENTE os 48 jogos de grupo da edição (lidos de bolao.matches, não de
--          uma lista no código), cada um {goalsA, goalsB} inteiros 0..20;
--        · groupTiebreaks: só grupos da edição; cada lista com 2 a 4 posições do PRÓPRIO grupo
--          (lidas dos jogos daquele grupo), sem repetição;
--        · picks: EXATAMENTE os 16 jogos do mata-mata, cada um {goalsA, goalsB, advanceSide}
--          com placar 0..20, advanceSide 'A'|'B' OBRIGATÓRIO e coerente (placar decisivo ⇒ o lado
--          de quem venceu; empate ⇒ o lado escolhido);
--        · a CLASSIFICAÇÃO PREVISTA de cada grupo é RECALCULADA no servidor (regulamento FIFA
--          2027, art. 13.1 — `bolao.copafem2027_group_standings`, autorizado pelo Eduardo em
--          2026-12-07: "faz o servidor recalcular"): todo empate que decide 1º/2º tem de estar
--          escolhido e toda posição citada em groupTiebreaks tem de estar num empate escolhido —
--          nenhuma entrada aceita fica com o bracket indefinido.
--      NÃO grava seleção, semente nem confronto vindos do cliente. O bracket de cada entrada é
--      DERIVADO na pontuação dos próprios placares de grupo + escolhas de empate (é o que
--      audit_scoring.py `predicted_seeds` e o app `predict()` já fazem). O servidor só usa a
--      classificação para ACEITAR ou recusar (empate decisivo escolhido); não a grava.
--      Grava o mínimo canônico:
--        · bolao.predictions: 48 linhas de grupo (placar) + 16 do mata-mata (placar + lado que
--          avança), uma por jogo — as guardas G1 (jogo da MESMA edição do pool da entrada) e a
--          trilha de palpites (gatilho `predictions_pick_audit`, fase = 'grupos'/'mata-mata')
--          valem para cada linha;
--        · bolao.classification_predictions: as escolhas de empate, zona `tiebreak:<grupo>`,
--          ordinal = posição na ordem escolhida, valor = posição do sorteio (fase da trilha =
--          'entry', o prazo do pool) — a mesma tabela/forma de "lista ordenada" do br2027.
--      PII só em bolao.participants + public.bolao_entry_private; idempotência em
--      bolao.request_idempotency (contrato `submit_entry:copafem2027`); prazo pelo
--      bolao.pools.entry_cutoff_at com o MESMO relógio/comparação do br2027 (NULL = fechado).
--   4. A projeção pública (`bolao.pool2027_public_document`) passa a emitir, para o copafem2027,
--      `groupScores`, `groupTiebreaks` e `picks` de cada entrada — só a partir do modelo
--      normalizado, por lista de permissão. br2027/cdb2027/lib2027 continuam IDÊNTICOS.
--
-- ─── O QUE NÃO MUDA ─────────────────────────────────────────────────────────────────────────
--
--   · allowlist do submit_entry: VAZIA (`bolao.submit_entry_allowed_pools()` não é tocada);
--   · pool copafem2027: `frozen`, `entry_cutoff_at` NULL;
--   · br2027: mesmo corpo de validação/escrita, mesmas mensagens, mesmo contrato;
--   · 2026: nenhum objeto de br2026/cdb2026/copa2026 é tocado; os pools de 2026 continuam
--     recusados com o mesmo texto ('submit_entry: competicao invalida').
--
-- Idempotente: fases/jogos por `where not exists` (e um jogo já existente com forma diferente
-- ABORTA a migração — nunca é "corrigido" em silêncio), funções por `create or replace`.
--
-- ROLLBACK: supabase/rollbacks/20261207120000_copafem2027_entry_writer.rollback.sql
--

begin;

-- ── 1 e 2. FASES E JOGOS DA EDIÇÃO 2027 DA COPA FEMININA ────────────────────────────────────
do $copafem_jogos$
declare
  v_edition uuid;
  v_grupos  uuid;
  v_mm      uuid;
  v_src_a   uuid;
  v_src_b   uuid;
  r         record;
  m         record;
begin
  select pl.competition_edition_id into v_edition
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug = 'copafem2027' and ce.season_start_year = 2027;
  if v_edition is null then
    raise exception 'COPAFEM2027: pool/edicao 2027 ausente (20261203120000 nao aplicada)';
  end if;

  insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal, cutoff_at)
  select v_edition, 'grupos', 1, null
   where not exists (select 1 from bolao.competition_edition_phases ph
                      where ph.competition_edition_id = v_edition and ph.slug = 'grupos');
  insert into bolao.competition_edition_phases (competition_edition_id, slug, ordinal, cutoff_at)
  select v_edition, 'mata-mata', 2, null
   where not exists (select 1 from bolao.competition_edition_phases ph
                      where ph.competition_edition_id = v_edition and ph.slug = 'mata-mata');
  select ph.competition_edition_phase_id into v_grupos from bolao.competition_edition_phases ph
   where ph.competition_edition_id = v_edition and ph.slug = 'grupos' and ph.ordinal = 1;
  select ph.competition_edition_phase_id into v_mm from bolao.competition_edition_phases ph
   where ph.competition_edition_id = v_edition and ph.slug = 'mata-mata' and ph.ordinal = 2;
  if v_grupos is null or v_mm is null then
    raise exception 'COPAFEM2027: fases grupos/mata-mata com ordinal inesperado nesta edicao';
  end if;

  -- Jogos de grupo e oitavas: lado = posição do sorteio / chave de semente (texto, nunca um time).
  for r in
    select t.id, t.a, t.b, case when t.id ~ '^[A-H]-[1-6]$' then v_grupos else v_mm end as phase_id
      from (values
      ('A-1', 'A1', 'A2'), ('A-2', 'A3', 'A4'), ('A-3', 'A1', 'A3'), ('A-4', 'A4', 'A2'), ('A-5', 'A4', 'A1'), ('A-6', 'A2', 'A3'),
      ('B-1', 'B1', 'B2'), ('B-2', 'B3', 'B4'), ('B-3', 'B1', 'B3'), ('B-4', 'B4', 'B2'), ('B-5', 'B4', 'B1'), ('B-6', 'B2', 'B3'),
      ('C-1', 'C1', 'C2'), ('C-2', 'C3', 'C4'), ('C-3', 'C1', 'C3'), ('C-4', 'C4', 'C2'), ('C-5', 'C4', 'C1'), ('C-6', 'C2', 'C3'),
      ('D-1', 'D1', 'D2'), ('D-2', 'D3', 'D4'), ('D-3', 'D1', 'D3'), ('D-4', 'D4', 'D2'), ('D-5', 'D4', 'D1'), ('D-6', 'D2', 'D3'),
      ('E-1', 'E1', 'E2'), ('E-2', 'E3', 'E4'), ('E-3', 'E1', 'E3'), ('E-4', 'E4', 'E2'), ('E-5', 'E4', 'E1'), ('E-6', 'E2', 'E3'),
      ('F-1', 'F1', 'F2'), ('F-2', 'F3', 'F4'), ('F-3', 'F1', 'F3'), ('F-4', 'F4', 'F2'), ('F-5', 'F4', 'F1'), ('F-6', 'F2', 'F3'),
      ('G-1', 'G1', 'G2'), ('G-2', 'G3', 'G4'), ('G-3', 'G1', 'G3'), ('G-4', 'G4', 'G2'), ('G-5', 'G4', 'G1'), ('G-6', 'G2', 'G3'),
      ('H-1', 'H1', 'H2'), ('H-2', 'H3', 'H4'), ('H-3', 'H1', 'H3'), ('H-4', 'H4', 'H2'), ('H-5', 'H4', 'H1'), ('H-6', 'H2', 'H3'),
      ('49', '1A', '2B'), ('50', '1C', '2D'), ('51', '1B', '2A'), ('52', '1D', '2C'),
      ('53', '1E', '2F'), ('54', '1G', '2H'), ('55', '1F', '2E'), ('56', '1H', '2G')
      ) as t(id, a, b)
  loop
    insert into bolao.matches (competition_edition_phase_id, provider_match_ref, home_team, away_team)
    select r.phase_id, 'copafem2027:' || r.id, r.a, r.b
     where not exists (select 1 from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.id);
    select * into m from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.id;
    if m.competition_edition_phase_id is distinct from r.phase_id or m.home_team is distinct from r.a
       or m.away_team is distinct from r.b or m.home_source_match_id is not null or m.away_source_match_id is not null then
      raise exception 'COPAFEM2027_JOGO_DIVERGENTE: % ja existe com outra forma; nao e corrigido em silencio', r.id;
    end if;
  end loop;

  -- Quartas em diante: referência estrutural (Q39-A1), na ordem em que as origens já existem.
  for r in
    select t.* from (values
      ('57', '49', 'winner', '50', 'winner'),
      ('58', '53', 'winner', '54', 'winner'),
      ('59', '51', 'winner', '52', 'winner'),
      ('60', '55', 'winner', '56', 'winner'),
      ('61', '57', 'winner', '58', 'winner'),
      ('62', '59', 'winner', '60', 'winner'),
      ('63', '61', 'loser', '62', 'loser'),
      ('64', '61', 'winner', '62', 'winner')
    ) as t(id, sa, aa, sb, ab)
  loop
    select x.match_id into v_src_a from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.sa;
    select x.match_id into v_src_b from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.sb;
    insert into bolao.matches (competition_edition_phase_id, provider_match_ref,
                               home_source_match_id, home_advancement, away_source_match_id, away_advancement)
    select v_mm, 'copafem2027:' || r.id, v_src_a, r.aa::bolao.advancement_type, v_src_b, r.ab::bolao.advancement_type
     where not exists (select 1 from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.id);
    select * into m from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.id;
    if m.competition_edition_phase_id is distinct from v_mm or m.home_team is not null or m.away_team is not null
       or m.home_source_match_id is distinct from v_src_a or m.home_advancement::text is distinct from r.aa
       or m.away_source_match_id is distinct from v_src_b or m.away_advancement::text is distinct from r.ab then
      raise exception 'COPAFEM2027_JOGO_DIVERGENTE: % ja existe com outra forma; nao e corrigido em silencio', r.id;
    end if;
  end loop;
end
$copafem_jogos$;

-- ── 3a. CLASSIFICAÇÃO PREVISTA DE UM GRUPO — regulamento FIFA 2027, art. 13.1 ───────────────
--
-- Autorizado pelo Eduardo em 2026-12-07 ("faz o servidor recalcular"). Implementação SQL da MESMA
-- regra de `groupStandings(..., {criteria: "fifaWwc2027"})` (bolao/shared/bracket/fixture_core.js)
-- e de `standings()` (bolao/copafem2027/scripts/audit_scoring.py); a paridade das três é provada
-- caso a caso em scripts/db/test_copafem2027_entry_pglite.mjs (milhares de grupos gerados + os
-- standingsCases da fixture). Só o que o placar decide:
--   empatadas em pontos (todos os jogos do grupo) ->
--   passo 1: a) pontos, b) saldo, c) gols pró nos jogos ENTRE elas;
--   passo 2: as que continuam empatadas -> a)–c) só entre elas, reaplicado enquanto separar alguém;
--            se não separar ninguém -> d) saldo e e) gols pró em TODOS os jogos, em ordem, sem
--            voltar ao passo 1.
--   O que ainda empata (fair play, ranking FIFA) = escolha do participante (`p_manual`): o bloco é
--   ordenado por ela quando ela cita TODAS as seleções do bloco; senão fica "sem escolha" (na ordem
--   do sorteio, como placeholder). Vitória 3, empate 1 (config.js `bracket.points`).
-- Funções puras (immutable), sem acesso a tabela, sem GRANT a ninguém.

-- {time: [pontos, saldo, gols pró]} nos jogos de `p_fixtures` ([{id,a,b}]) entre os times de `p_cluster`.
create or replace function bolao.copafem2027_tally(p_cluster text[], p_fixtures jsonb, p_scores jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  with f as (
    select x->>'a' as a, x->>'b' as b,
           (p_scores->(x->>'id')->>'goalsA')::int as ga, (p_scores->(x->>'id')->>'goalsB')::int as gb
      from jsonb_array_elements(p_fixtures) x
     where (x->>'a') = any (p_cluster) and (x->>'b') = any (p_cluster)
  ), lados as (
    select a as t, ga as pro, gb as contra from f where ga is not null and gb is not null
    union all
    select b, gb, ga from f where ga is not null and gb is not null
  ), soma as (
    select c.t,
           coalesce(sum(case when l.pro > l.contra then 3 when l.pro = l.contra then 1 else 0 end), 0)::int as pts,
           coalesce(sum(l.pro - l.contra), 0)::int as gd,
           coalesce(sum(l.pro), 0)::int as gf
      from unnest(p_cluster) as c(t) left join lados l on l.t = c.t
     group by c.t
  )
  select coalesce(jsonb_object_agg(t, jsonb_build_array(pts, gd, gf)), '{}'::jsonb) from soma
$$;
revoke all on function bolao.copafem2027_tally(text[], jsonb, jsonb) from public;

-- Passo 1/2 sobre um bloco empatado em pontos; devolve {order, ties} com `from` a partir de p_offset+1.
create or replace function bolao.copafem2027_h2h(p_cluster text[], p_teams text[], p_fixtures jsonb, p_scores jsonb,
                                                 p_all jsonb, p_manual text[], p_offset integer)
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_mini  jsonb := bolao.copafem2027_tally(p_cluster, p_fixtures, p_scores);
  v_order text[] := '{}';
  v_ties  jsonb := '[]'::jsonb;
  v_part  record;
  v_sub   jsonb;
  v_sc    text[];
  v_n     integer;
begin
  select count(*) into v_n from (
    select distinct array[(v_mini->t->>0)::int, (v_mini->t->>1)::int, (v_mini->t->>2)::int]
      from unnest(p_cluster) as c(t)) k;
  if v_n > 1 then
    -- o confronto separou alguém: cada parte, da melhor para a pior; parte com mais de um time
    -- volta ao passo 2 só entre ela.
    for v_part in
      select array_agg(t order by array_position(p_teams, t)) as cl
        from unnest(p_cluster) as c(t)
       group by array[(v_mini->t->>0)::int, (v_mini->t->>1)::int, (v_mini->t->>2)::int]
       order by array[(v_mini->t->>0)::int, (v_mini->t->>1)::int, (v_mini->t->>2)::int] desc
    loop
      if cardinality(v_part.cl) = 1 then
        v_order := v_order || v_part.cl;
      else
        v_sub := bolao.copafem2027_h2h(v_part.cl, p_teams, p_fixtures, p_scores, p_all, p_manual, p_offset + cardinality(v_order));
        v_order := v_order || array(select jsonb_array_elements_text(v_sub->'order'));
        v_ties := v_ties || (v_sub->'ties');
      end if;
    end loop;
    return jsonb_build_object('order', to_jsonb(v_order), 'ties', v_ties);
  end if;
  -- o confronto não separa ninguém: d) saldo e e) gols pró GERAIS, em ordem; o resto = escolha.
  for v_part in
    select array_agg(t order by array_position(p_teams, t)) as cl
      from unnest(p_cluster) as c(t)
     group by array[(p_all->t->>1)::int, (p_all->t->>2)::int]
     order by array[(p_all->t->>1)::int, (p_all->t->>2)::int] desc
  loop
    v_sc := v_part.cl;
    if cardinality(v_sc) = 1 then
      v_order := v_order || v_sc;
    else
      if v_sc <@ coalesce(p_manual, '{}'::text[]) then
        v_sc := array(select t from unnest(v_sc) as c(t) order by array_position(p_manual, t));
        v_ties := v_ties || jsonb_build_array(jsonb_build_object('teams', to_jsonb(v_sc),
                    'from', p_offset + cardinality(v_order) + 1, 'resolvedBy', 'choice'));
      else
        v_ties := v_ties || jsonb_build_array(jsonb_build_object('teams', to_jsonb(v_sc),
                    'from', p_offset + cardinality(v_order) + 1, 'resolvedBy', null));
      end if;
      v_order := v_order || v_sc;
    end if;
  end loop;
  return jsonb_build_object('order', to_jsonb(v_order), 'ties', v_ties);
end
$$;
revoke all on function bolao.copafem2027_h2h(text[], text[], jsonb, jsonb, jsonb, text[], integer) from public;

-- Classificação prevista de um grupo: {order: [...], ties: [{teams, from, resolvedBy}]}.
-- `p_teams` na ordem do sorteio (A1..A4) — é também a ordem-placeholder dentro de um bloco.
create or replace function bolao.copafem2027_group_standings(p_teams text[], p_fixtures jsonb, p_scores jsonb, p_manual text[])
returns jsonb
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_all   jsonb := bolao.copafem2027_tally(p_teams, p_fixtures, p_scores);
  v_order text[] := '{}';
  v_ties  jsonb := '[]'::jsonb;
  v_lvl   record;
  v_sub   jsonb;
begin
  for v_lvl in
    select array_agg(t order by array_position(p_teams, t)) as cl
      from unnest(p_teams) as c(t)
     group by (v_all->t->>0)::int
     order by (v_all->t->>0)::int desc
  loop
    if cardinality(v_lvl.cl) = 1 then
      v_order := v_order || v_lvl.cl;
    else
      v_sub := bolao.copafem2027_h2h(v_lvl.cl, p_teams, p_fixtures, p_scores, v_all, p_manual, cardinality(v_order));
      v_order := v_order || array(select jsonb_array_elements_text(v_sub->'order'));
      v_ties := v_ties || (v_sub->'ties');
    end if;
  end loop;
  return jsonb_build_object('order', to_jsonb(v_order), 'ties', v_ties);
end
$$;
revoke all on function bolao.copafem2027_group_standings(text[], jsonb, jsonb, text[]) from public;

-- ── 3. SUBMIT_ENTRY ─────────────────────────────────────────────────────────────────────────
--
-- Corpo do br2027 idêntico ao de 20261203120300 (mesmas mensagens, mesma ordem). O que muda:
-- a lista de escritores ganha 'copafem2027', a resolução do pool lê também a edição, e o ramo
-- de palpites passa a ser POR POOL.
CREATE OR REPLACE FUNCTION public.submit_entry(p_pool_id text, p_entry_name text, p_participant_email text, p_picks jsonb, p_payer_name text DEFAULT NULL::text, p_payment_method text DEFAULT NULL::text, p_client_ref text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  -- Allowlist: VAZIA até a migração de ativação. Ver bolao.submit_entry_allowed_pools().
  v_allowed_pools text[] := bolao.submit_entry_allowed_pools();
  v_now        timestamptz := date_trunc('second', now());
  v_pool       uuid;
  v_edition    uuid;
  v_status     bolao.pool_status;
  v_cutoff     timestamptz;
  v_year       integer;
  v_fee_id     uuid;
  v_fee_amount numeric(14,2);
  v_fee_cur    char(3);
  v_method     text;
  v_contract   text;
  v_prior      jsonb;
  v_participant uuid;
  v_id         uuid;
  v_g4 jsonb; v_sa6 jsonb; v_z4 jsonb;
  v_all text[];
  v_response   jsonb;
  -- copafem2027
  v_gs jsonb; v_tb jsonb; v_ko jsonb;
  v_r          record;
  v_a          numeric;
  v_b          numeric;
  v_side       text;
  v_slots      text[];
  v_fx         jsonb;
  v_st         jsonb;
  v_listed     text[];
  v_chosen     text[];
  v_pend       text;
begin
  -- Competição permitida. Lista fechada: nada de criar pool novo por parâmetro.
  if p_pool_id is null or not (p_pool_id = any (v_allowed_pools)) then
    raise exception 'submit_entry: competicao invalida';
  end if;

  -- Só existe escritor normalizado de palpite para os pools abaixo. Qualquer outro pool, mesmo
  -- allowlistado por engano, é recusado ANTES de qualquer escrita.
  if p_pool_id not in ('br2027', 'copafem2027') then
    raise exception 'submit_entry: competicao sem escritor normalizado';
  end if;

  if p_entry_name is null or length(trim(p_entry_name)) = 0 or length(p_entry_name) > 80 then
    raise exception 'submit_entry: entryName ausente ou fora do limite (1..80)';
  end if;

  if p_participant_email is null or length(p_participant_email) > 254
     or p_participant_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'submit_entry: e-mail ausente ou com sintaxe invalida';
  end if;

  if p_picks is null or jsonb_typeof(p_picks) <> 'object' then
    raise exception 'submit_entry: picks precisa ser objeto';
  end if;
  if length(p_picks::text) > 20000 then
    raise exception 'submit_entry: picks excede o tamanho maximo';
  end if;

  if p_payer_name is not null and length(p_payer_name) > 120 then
    raise exception 'submit_entry: payerName excede o limite';
  end if;
  -- O formulário manda 'CashApp'/'Zelle'/'Venmo'; a lista é comparada sem caixa e gravada em
  -- minúsculas. Não amplia a lista: só deixa de recusar a grafia que o próprio app envia.
  v_method := lower(nullif(trim(p_payment_method), ''));
  if v_method is not null and v_method not in ('zelle','venmo','cashapp','pix','other') then
    raise exception 'submit_entry: paymentMethod fora da lista permitida';
  end if;
  if p_client_ref is not null and (length(p_client_ref) = 0 or length(p_client_ref) > 100) then
    raise exception 'submit_entry: clientRef fora do limite (1..100)';
  end if;

  -- Pool resolvido UMA vez; a trava da linha serializa as inscrições deste pool (e só deste).
  select pl.pool_id, pl.competition_edition_id, pl.status, pl.entry_cutoff_at, ce.season_start_year
    into v_pool, v_edition, v_status, v_cutoff, v_year
    from bolao.pools pl
    join bolao.competition_editions ce on ce.competition_edition_id = pl.competition_edition_id
   where pl.slug = p_pool_id
     for update of pl;
  if v_pool is null or v_year < 2027 then
    raise exception 'submit_entry: estado inexistente para %', p_pool_id;
  end if;
  if v_status <> 'open' then
    raise exception 'submit_entry: competicao fechada';
  end if;

  -- Prazo, pelo relógio do servidor. Sem prazo = FECHADO.
  if v_cutoff is null or v_now >= v_cutoff then
    raise exception 'submit_entry: prazo encerrado em %', coalesce(v_cutoff::text, 'prazo nao definido');
  end if;

  -- Idempotência POR POOL: o mesmo clientRef devolve a entrada já criada NESTE pool.
  v_contract := 'submit_entry:' || p_pool_id;
  if p_client_ref is not null then
    select ri.response into v_prior
      from bolao.request_idempotency ri
     where ri.contract = v_contract and ri.idempotency_key = p_client_ref;
    if v_prior is not null then
      return v_prior || jsonb_build_object('created', false);
    end if;
  end if;

  if p_pool_id = 'br2027' then
    -- Palpites do br2027: exatamente {g4:[4], sa6:[6], z4:[4]}, 14 clubes distintos.
    if (select count(*) from jsonb_object_keys(p_picks)) <> 3
       or not (p_picks ? 'g4' and p_picks ? 'sa6' and p_picks ? 'z4') then
      raise exception 'submit_entry: picks precisa ter exatamente g4, sa6 e z4';
    end if;
    v_g4 := p_picks->'g4'; v_sa6 := p_picks->'sa6'; v_z4 := p_picks->'z4';
    if jsonb_typeof(v_g4) <> 'array' or jsonb_array_length(v_g4) <> 4
       or jsonb_typeof(v_sa6) <> 'array' or jsonb_array_length(v_sa6) <> 6
       or jsonb_typeof(v_z4) <> 'array' or jsonb_array_length(v_z4) <> 4 then
      raise exception 'submit_entry: picks com tamanho invalido (g4=4, sa6=6, z4=4)';
    end if;
    if exists (select 1 from jsonb_array_elements(v_g4 || v_sa6 || v_z4) e
                where jsonb_typeof(e) <> 'string'
                   or length(trim(e #>> '{}')) = 0 or length(e #>> '{}') > 60) then
      raise exception 'submit_entry: cada palpite precisa ser um clube (texto 1..60)';
    end if;
    select array_agg(lower(trim(e #>> '{}'))) into v_all from jsonb_array_elements(v_g4 || v_sa6 || v_z4) e;
    if (select count(distinct x) from unnest(v_all) x) <> 14 then
      raise exception 'submit_entry: clube repetido entre os palpites';
    end if;
  else
    -- Palpites do copafem2027: {groupScores, groupTiebreaks, picks}, tudo revalidado AQUI contra
    -- os jogos da edição gravados no banco. Seleções/sementes não entram: são derivadas na
    -- pontuação a partir dos próprios placares + escolhas de empate.
    if (select count(*) from jsonb_object_keys(p_picks)) <> 3
       or not (p_picks ? 'groupScores' and p_picks ? 'groupTiebreaks' and p_picks ? 'picks') then
      raise exception 'submit_entry: picks precisa ter exatamente groupScores, groupTiebreaks e picks';
    end if;
    v_gs := p_picks->'groupScores'; v_tb := p_picks->'groupTiebreaks'; v_ko := p_picks->'picks';
    if jsonb_typeof(v_gs) <> 'object' or jsonb_typeof(v_tb) <> 'object' or jsonb_typeof(v_ko) <> 'object' then
      raise exception 'submit_entry: groupScores, groupTiebreaks e picks precisam ser objetos';
    end if;

    -- 48 jogos de grupo: o conjunto de chaves é EXATAMENTE o dos jogos de grupo desta edição.
    if (select count(*) from jsonb_object_keys(v_gs)) <> 48
       or exists (select 1 from jsonb_object_keys(v_gs) k
                   where not exists (select 1 from bolao.matches m
                                       join bolao.competition_edition_phases ph
                                         on ph.competition_edition_phase_id = m.competition_edition_phase_id
                                      where ph.competition_edition_id = v_edition and ph.slug = 'grupos'
                                        and m.provider_match_ref = 'copafem2027:' || k))
       or (select count(*) from bolao.matches m
             join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
            where ph.competition_edition_id = v_edition and ph.slug = 'grupos') <> 48 then
      raise exception 'submit_entry: groupScores precisa ter exatamente os 48 jogos de grupos (A-1..H-6)';
    end if;
    for v_r in select e.key, e.value from jsonb_each(v_gs) e order by e.key loop
      v_a := null; v_b := null;
      if jsonb_typeof(v_r.value) = 'object' then
        if (select count(*) from jsonb_object_keys(v_r.value)) = 2
           and jsonb_typeof(v_r.value->'goalsA') = 'number' and jsonb_typeof(v_r.value->'goalsB') = 'number' then
          v_a := (v_r.value->>'goalsA')::numeric;
          v_b := (v_r.value->>'goalsB')::numeric;
        end if;
      end if;
      if v_a is null or v_b is null or v_a <> trunc(v_a) or v_b <> trunc(v_b)
         or v_a < 0 or v_a > 20 or v_b < 0 or v_b > 20 then
        raise exception 'submit_entry: placar invalido no jogo % (goalsA e goalsB inteiros de 0 a 20)', v_r.key;
      end if;
    end loop;

    -- Escolhas de empate: só grupos da edição; 2 a 4 posições do PRÓPRIO grupo, sem repetição.
    for v_r in select e.key, e.value from jsonb_each(v_tb) e order by e.key loop
      select array_agg(distinct s order by s) into v_slots
        from bolao.matches m
        join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
        cross join lateral (values (m.home_team), (m.away_team)) as lados(s)
       where ph.competition_edition_id = v_edition and ph.slug = 'grupos'
         and m.provider_match_ref like 'copafem2027:' || v_r.key || '-%'
         and v_r.key ~ '^[A-H]$';
      if v_slots is null then
        raise exception 'submit_entry: groupTiebreaks: grupo % inexistente', v_r.key;
      end if;
      if jsonb_typeof(v_r.value) <> 'array' then
        raise exception 'submit_entry: groupTiebreaks[%] precisa ser lista de 2 a 4 posicoes', v_r.key;
      end if;
      if jsonb_array_length(v_r.value) not between 2 and 4 then
        raise exception 'submit_entry: groupTiebreaks[%] precisa ser lista de 2 a 4 posicoes', v_r.key;
      end if;
      if exists (select 1 from jsonb_array_elements(v_r.value) x
                  where jsonb_typeof(x) <> 'string' or not ((x #>> '{}') = any (v_slots))) then
        raise exception 'submit_entry: groupTiebreaks[%]: posicao fora do grupo', v_r.key;
      end if;
      if (select count(distinct x #>> '{}') from jsonb_array_elements(v_r.value) x) <> jsonb_array_length(v_r.value) then
        raise exception 'submit_entry: groupTiebreaks[%]: posicao repetida', v_r.key;
      end if;
    end loop;

    -- O SERVIDOR RECALCULA a classificação prevista de cada grupo (regulamento FIFA 2027, art.
    -- 13.1 — bolao.copafem2027_group_standings) a partir dos 48 placares e das escolhas:
    --   · todo empate que o placar não desempata e que decide 1º ou 2º TEM de estar escolhido
    --     (a escolha cita todas as seleções do bloco) — senão o bracket da entrada fica indefinido;
    --   · cada posição citada em groupTiebreaks[g] TEM de pertencer a um bloco empatado que a
    --     escolha resolve. É exatamente o que o app envia: ele guarda só as escolhas "em vigor"
    --     (blocos resolvidos por escolha, inclusive os de 3º/4º que o simulador pré-ordena) e
    --     descarta escolhas antigas que ficaram para trás. Posição a mais = recusa.
    for v_r in
      select distinct substr(m.provider_match_ref, 13, 1) as g
        from bolao.matches m
        join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
       where ph.competition_edition_id = v_edition and ph.slug = 'grupos'
       order by 1
    loop
      select jsonb_agg(jsonb_build_object('id', substr(m.provider_match_ref, 13), 'a', m.home_team, 'b', m.away_team)
                       order by m.provider_match_ref),
             array(select distinct s from bolao.matches m2
                     join bolao.competition_edition_phases ph2 on ph2.competition_edition_phase_id = m2.competition_edition_phase_id
                     cross join lateral (values (m2.home_team), (m2.away_team)) as lados(s)
                    where ph2.competition_edition_id = v_edition and ph2.slug = 'grupos'
                      and m2.provider_match_ref like 'copafem2027:' || v_r.g || '-%'
                    order by s)
        into v_fx, v_slots
        from bolao.matches m
        join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
       where ph.competition_edition_id = v_edition and ph.slug = 'grupos'
         and m.provider_match_ref like 'copafem2027:' || v_r.g || '-%';
      v_listed := array(select jsonb_array_elements_text(coalesce(v_tb->v_r.g, '[]'::jsonb)));
      v_st := bolao.copafem2027_group_standings(v_slots, v_fx, v_gs, v_listed);
      select string_agg(x.teams, ', ' order by x.ord) into v_pend
        from (select t->>'from' as ord,
                     (select string_agg(e, '/') from jsonb_array_elements_text(t->'teams') e) as teams
                from jsonb_array_elements(v_st->'ties') t
               where t->>'resolvedBy' is null and (t->>'from')::int <= 2) x;
      if v_pend is not null then
        raise exception 'submit_entry: groupTiebreaks[%]: empate que decide 1o/2o sem escolha (%)', v_r.g, v_pend;
      end if;
      select array_agg(e) into v_chosen
        from jsonb_array_elements(v_st->'ties') t
        cross join lateral jsonb_array_elements_text(t->'teams') e
       where t->>'resolvedBy' = 'choice';
      select string_agg(x, ', ' order by x) into v_pend
        from unnest(v_listed) x where not (x = any (coalesce(v_chosen, '{}'::text[])));
      if v_pend is not null then
        raise exception 'submit_entry: groupTiebreaks[%]: posicao fora de empate escolhido (%)', v_r.g, v_pend;
      end if;
    end loop;

    -- 16 jogos do mata-mata: placar 0..20 e lado que avança obrigatório e coerente.
    if (select count(*) from jsonb_object_keys(v_ko)) <> 16
       or exists (select 1 from jsonb_object_keys(v_ko) k
                   where not exists (select 1 from bolao.matches m
                                       join bolao.competition_edition_phases ph
                                         on ph.competition_edition_phase_id = m.competition_edition_phase_id
                                      where ph.competition_edition_id = v_edition and ph.slug = 'mata-mata'
                                        and m.provider_match_ref = 'copafem2027:' || k))
       or (select count(*) from bolao.matches m
             join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
            where ph.competition_edition_id = v_edition and ph.slug = 'mata-mata') <> 16 then
      raise exception 'submit_entry: picks precisa ter exatamente os 16 jogos do mata-mata (49..64)';
    end if;
    for v_r in select e.key, e.value from jsonb_each(v_ko) e order by e.key loop
      v_a := null; v_b := null; v_side := null;
      if jsonb_typeof(v_r.value) = 'object' then
        if (select count(*) from jsonb_object_keys(v_r.value)) = 3
           and jsonb_typeof(v_r.value->'goalsA') = 'number' and jsonb_typeof(v_r.value->'goalsB') = 'number' then
          v_a := (v_r.value->>'goalsA')::numeric;
          v_b := (v_r.value->>'goalsB')::numeric;
        end if;
      end if;
      if v_a is null or v_b is null or v_a <> trunc(v_a) or v_b <> trunc(v_b)
         or v_a < 0 or v_a > 20 or v_b < 0 or v_b > 20 then
        raise exception 'submit_entry: placar invalido no jogo % (goalsA, goalsB e advanceSide; placar inteiro de 0 a 20)', v_r.key;
      end if;
      if jsonb_typeof(v_r.value->'advanceSide') = 'string' then
        v_side := v_r.value->>'advanceSide';
      end if;
      if v_side is null or v_side not in ('A', 'B') then
        raise exception 'submit_entry: advanceSide ausente ou invalido no jogo %', v_r.key;
      end if;
      if (v_a > v_b and v_side <> 'A') or (v_a < v_b and v_side <> 'B') then
        raise exception 'submit_entry: advanceSide incoerente com o placar no jogo %', v_r.key;
      end if;
    end loop;
  end if;

  -- Taxa vigente do pool (snapshot na entrada).
  select f.pool_fee_schedule_id, f.fee_amount, f.currency into v_fee_id, v_fee_amount, v_fee_cur
    from bolao.pool_fee_schedule f
   where f.pool_id = v_pool and f.effective_to is null and f.effective_from <= v_now;
  if v_fee_id is null then
    raise exception 'submit_entry: taxa vigente ausente para %', p_pool_id;
  end if;

  v_id := gen_random_uuid();

  -- Participante novo por inscrição: e-mail NÃO é identidade (20260812230000, Q33-A1). A fusão de
  -- pessoas é decisão de operador, nunca inferida aqui.
  insert into bolao.participants (display_name, email)
  values (coalesce(nullif(trim(p_payer_name), ''), trim(p_entry_name)), p_participant_email)
  returning participant_id into v_participant;

  insert into bolao.pool_entries
    (pool_entry_id, pool_id, participant_id, entry_label, expected_fee_amount, expected_fee_currency,
     pool_fee_schedule_id, state, submitted_at, legacy_entry_id, display_label, is_demo)
  values
    (v_id, v_pool, v_participant, 'main', v_fee_amount, v_fee_cur,
     v_fee_id, 'submitted', v_now, v_id, trim(p_entry_name), false);

  if p_pool_id = 'br2027' then
    insert into bolao.classification_predictions (pool_entry_id, zone, ordinal, club_name)
    select v_id, z.zone, e.ord::int, trim(e.v #>> '{}')
      from (values ('g4', v_g4), ('sa6', v_sa6), ('z4', v_z4)) as z(zone, arr)
      cross join lateral jsonb_array_elements(z.arr) with ordinality as e(v, ord);
  else
    -- Caminho declarado para a trilha de palpites (20261206120000), no mesmo formato do rótulo
    -- automático ('rpc:submit_entry') que o br2027 recebe.
    perform set_config('bolao.pick_write_path', 'rpc:submit_entry', true);
    insert into bolao.predictions (pool_entry_id, match_id, predicted_goals_home, predicted_goals_away, predicted_qualified_side)
    select v_id, m.match_id, (e.value->>'goalsA')::int, (e.value->>'goalsB')::int,
           case when ph.slug = 'mata-mata' then e.value->>'advanceSide' end
      from (select k.key, k.value from jsonb_each(v_gs) k
            union all
            select k.key, k.value from jsonb_each(v_ko) k) e
      join bolao.matches m on m.provider_match_ref = 'copafem2027:' || e.key
      join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
     where ph.competition_edition_id = v_edition;
    insert into bolao.classification_predictions (pool_entry_id, zone, ordinal, club_name)
    select v_id, 'tiebreak:' || t.key, x.ord::int, x.v #>> '{}'
      from jsonb_each(v_tb) t
      cross join lateral jsonb_array_elements(t.value) with ordinality as x(v, ord);
  end if;

  insert into bolao_entry_private (pool_id, entry_ref, participant_email, payer_name, payment_method)
  values (p_pool_id, v_id::text, p_participant_email, nullif(trim(p_payer_name), ''), v_method);

  v_response := jsonb_build_object('entryId', v_id::text, 'created', true);

  if p_client_ref is not null then
    insert into bolao.request_idempotency
      (contract, idempotency_key, payload_fingerprint, payload_version, response, money_bearing)
    values
      (v_contract, p_client_ref,
       encode(sha256(convert_to(p_pool_id || '|' || trim(p_entry_name) || '|' || p_picks::text, 'UTF8')), 'hex'),
       'submit_entry/2027.1', jsonb_build_object('entryId', v_id::text), false);
  end if;

  -- Documento legado: espelho derivado do normalizado, na MESMA transação.
  perform bolao.pool2027_sync_legacy(p_pool_id);

  return v_response;
end $function$;

-- O mesmo conjunto de papéis ratificado (ratified_rpc_exposure.json: public.submit_entry/7).
revoke all on function public.submit_entry(text, text, text, jsonb, text, text, text) from public;
grant execute on function public.submit_entry(text, text, text, jsonb, text, text, text) to anon, authenticated, service_role;

-- ── 4. PROJEÇÃO PÚBLICA — o copafem2027 passa a ter palpites; os outros três idênticos ──────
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
                       when p_pool_slug = 'copafem2027' then
                    -- mata-mata: placar + lado que avança, chave = número do jogo (49..64)
                    (select coalesce(jsonb_object_agg(substr(m.provider_match_ref, 13),
                              jsonb_build_object('goalsA', p.predicted_goals_home, 'goalsB', p.predicted_goals_away,
                                                 'advanceSide', p.predicted_qualified_side)), '{}'::jsonb)
                       from bolao.predictions p
                       join bolao.matches m on m.match_id = p.match_id
                       join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
                      where p.pool_entry_id = pe.pool_entry_id and ph.slug = 'mata-mata'
                        and m.provider_match_ref like 'copafem2027:%')
                  else '{}'::jsonb end
              )
              || case when p_pool_slug = 'copafem2027' then jsonb_build_object(
                   -- grupos: placar, chave = id do jogo (A-1..H-6)
                   'groupScores',
                     (select coalesce(jsonb_object_agg(substr(m.provider_match_ref, 13),
                               jsonb_build_object('goalsA', p.predicted_goals_home, 'goalsB', p.predicted_goals_away)), '{}'::jsonb)
                        from bolao.predictions p
                        join bolao.matches m on m.match_id = p.match_id
                        join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
                       where p.pool_entry_id = pe.pool_entry_id and ph.slug = 'grupos'
                         and m.provider_match_ref like 'copafem2027:%'),
                   -- escolhas de empate: grupo -> posições na ordem escolhida
                   'groupTiebreaks',
                     (select coalesce(jsonb_object_agg(substr(z.zone, 10), z.slots), '{}'::jsonb)
                        from (select cp.zone, jsonb_agg(cp.club_name order by cp.ordinal) as slots
                                from bolao.classification_predictions cp
                               where cp.pool_entry_id = pe.pool_entry_id and cp.zone like 'tiebreak:%'
                               group by cp.zone) z))
                 else '{}'::jsonb end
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
  'nem bolao_state. Qualquer outro slug devolve NULL. Dono: bolao_public_reader. copafem2027: '
  'groupScores/groupTiebreaks/picks (placares, escolhas de empate, lado que avanca) — selecoes e '
  'sementes sao derivadas na pontuacao, nunca gravadas.';

revoke all on function bolao.pool2027_public_document(text) from public;

-- Dono delimitado — o mesmo de 20261203120200 (reaplicar é inócuo).
grant create on schema bolao to bolao_public_reader;
alter function bolao.pool2027_public_document(text) owner to bolao_public_reader;
revoke create on schema bolao from bolao_public_reader;

grant execute on function bolao.pool2027_public_document(text) to anon, authenticated, service_role;
grant execute on function bolao.pool2027_public_document(text) to postgres;

-- ── PROVA, DENTRO DA PRÓPRIA MIGRAÇÃO ───────────────────────────────────────────────────────
do $verifica$
declare
  v_edition uuid;
  v_txt     text;
  v_marca   text;
begin
  -- Esta migração não toca a allowlist nem o status do pool. As provas de recusa abaixo valem
  -- enquanto o pool NÃO estiver allowlistado — e só nesse caso rodam, para que reaplicar o
  -- arquivo DEPOIS da ativação (gate migration-idempotency) não aborte o pipeline.

  select pl.competition_edition_id into v_edition from bolao.pools pl where pl.slug = 'copafem2027';
  -- 64 jogos, todos desta edição, todos prefixados; 48 em 'grupos', 16 em 'mata-mata'
  if (select count(*) from bolao.matches m where m.provider_match_ref like 'copafem2027:%') <> 64
     or exists (select 1 from bolao.matches m
                  join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
                 where m.provider_match_ref like 'copafem2027:%' and ph.competition_edition_id <> v_edition)
     or (select count(*) from bolao.matches m
           join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
          where ph.competition_edition_id = v_edition and ph.slug = 'grupos') <> 48
     or (select count(*) from bolao.matches m
           join bolao.competition_edition_phases ph on ph.competition_edition_phase_id = m.competition_edition_phase_id
          where ph.competition_edition_id = v_edition and ph.slug = 'mata-mata') <> 16
     or (select count(*) from bolao.competition_edition_phases ph where ph.competition_edition_id = v_edition) <> 2 then
    raise exception 'COPAFEM2027: esperava 2 fases e 64 jogos (48 + 16) so desta edicao';
  end if;

  -- recusa antes de qualquer escrita, para todo pool fora da allowlist (hoje: todos)
  if not ('copafem2027' = any (bolao.submit_entry_allowed_pools())) then
    begin
      perform public.submit_entry('copafem2027', 'x', 'x', '{}'::jsonb);
      raise exception 'SUBMIT_ABERTO: copafem2027 aceitou entrada fora da allowlist';
    exception when raise_exception then
      if sqlerrm <> 'submit_entry: competicao invalida' then raise; end if;
    end;
  end if;
  if not ('br2027' = any (bolao.submit_entry_allowed_pools())) then
    begin
      perform public.submit_entry('br2027', 'x', 'x', '{}'::jsonb);
      raise exception 'SUBMIT_ABERTO: br2027 aceitou entrada fora da allowlist';
    exception when raise_exception then
      if sqlerrm <> 'submit_entry: competicao invalida' then raise; end if;
    end;
  end if;

  -- projeção: os quatro pools 2027 com documento, sem campo privado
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
end
$verifica$;

commit;

select 'copafem2027: 2 fases + 64 jogos proprios, escritor normalizado em submit_entry (revalida tudo), projecao com palpites; allowlist VAZIA, pool frozen' as resultado;
