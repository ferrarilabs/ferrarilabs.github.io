-- 20261213120000_copafem2027_draw_pairings.sql
--
-- ═══ COPAFEM2027 — CONFRONTOS DO SORTEIO OFICIAL (FIFA, 11/12/2026) ═════════════════════════
--
-- 20261207120000 gravou os 48 jogos de grupo com o pareamento PADRÃO da FIFA (R1 1x2 3x4,
-- R2 1x3 4x2, R3 4x1 2x3) por data+sede, marcado "pairingTbc" no app: só o Grupo A estava
-- confirmado. Depois do sorteio a FIFA publicou o calendário (api.fifa.com, idSeason 289120):
-- em 24 jogos (grupos B..G) o confronto que joga em cada data+sede é OUTRO. Esta migração troca
-- os LADOS (posição do sorteio, nunca um time) desses 24 jogos para os do app
-- (bolao/copafem2027/js/data.js, importado com import_official.mjs).
--
-- Seguro só porque o pool NÃO tem entrada (allowlist vazia, pool frozen, prazo NULL): um palpite
-- feito no jogo velho mudaria de sentido. Recusa (aborta sem mudar nada) se:
--   · existir entrada do copafem2027 ou palpite em qualquer jogo dele;
--   · algum jogo não estiver nem no lado antigo nem no novo (estado inesperado, nunca em silêncio).
-- Reaplicável: jogo já no lado novo fica como está. Nada mais muda (fases, prazos, mata-mata,
-- submit_entry, projeção).
begin;

do $cf$
declare
  r record;
  m bolao.matches%rowtype;
  v_n integer := 0;
begin
  if exists (select 1 from bolao.pool_entries pe join bolao.pools pl on pl.pool_id = pe.pool_id
              where pl.slug = 'copafem2027') then
    raise exception 'COPAFEM2027_PAREAMENTO_RECUSADO: o pool ja tem entrada; palpites mudariam de sentido';
  end if;
  if exists (select 1 from bolao.predictions p join bolao.matches x on x.match_id = p.match_id
              where x.provider_match_ref like 'copafem2027:%') then
    raise exception 'COPAFEM2027_PAREAMENTO_RECUSADO: existe palpite em jogo do copafem2027';
  end if;

  for r in
    select t.* from (values
      ('B-1', 'B1', 'B2', 'B3', 'B4'),
      ('B-2', 'B3', 'B4', 'B1', 'B2'),
      ('B-5', 'B4', 'B1', 'B2', 'B3'),
      ('B-6', 'B2', 'B3', 'B4', 'B1'),
      ('C-3', 'C1', 'C3', 'C4', 'C2'),
      ('C-4', 'C4', 'C2', 'C1', 'C3'),
      ('D-1', 'D1', 'D2', 'D3', 'D4'),
      ('D-2', 'D3', 'D4', 'D1', 'D2'),
      ('D-3', 'D1', 'D3', 'D4', 'D2'),
      ('D-4', 'D4', 'D2', 'D1', 'D3'),
      ('E-5', 'E4', 'E1', 'E2', 'E3'),
      ('E-6', 'E2', 'E3', 'E4', 'E1'),
      ('F-3', 'F1', 'F3', 'F4', 'F2'),
      ('F-4', 'F4', 'F2', 'F1', 'F3'),
      ('F-5', 'F4', 'F1', 'F2', 'F3'),
      ('F-6', 'F2', 'F3', 'F4', 'F1'),
      ('G-1', 'G1', 'G2', 'G3', 'G4'),
      ('G-2', 'G3', 'G4', 'G1', 'G2'),
      ('G-3', 'G1', 'G3', 'G4', 'G2'),
      ('G-4', 'G4', 'G2', 'G1', 'G3'),
      ('G-5', 'G4', 'G1', 'G2', 'G3'),
      ('G-6', 'G2', 'G3', 'G4', 'G1'),
      ('H-3', 'H1', 'H3', 'H4', 'H2'),
      ('H-4', 'H4', 'H2', 'H1', 'H3')
    ) as t(id, old_a, old_b, new_a, new_b)
  loop
    select * into m from bolao.matches x where x.provider_match_ref = 'copafem2027:' || r.id;
    if not found then
      raise exception 'COPAFEM2027_PAREAMENTO_RECUSADO: jogo % ausente (20261207120000 nao aplicada)', r.id;
    end if;
    if m.home_team = r.new_a and m.away_team = r.new_b then
      continue;
    end if;
    if m.home_team is distinct from r.old_a or m.away_team is distinct from r.old_b then
      raise exception 'COPAFEM2027_PAREAMENTO_RECUSADO: jogo % com lados inesperados (%, %)', r.id, m.home_team, m.away_team;
    end if;
    update bolao.matches set home_team = r.new_a, away_team = r.new_b where match_id = m.match_id;
    v_n := v_n + 1;
  end loop;
  raise notice 'copafem2027: % jogos com confronto do sorteio oficial', v_n;
end
$cf$;

commit;
