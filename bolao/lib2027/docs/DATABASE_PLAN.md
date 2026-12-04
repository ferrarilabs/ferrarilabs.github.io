# lib2027 — plano de persistência (NÃO APLICADO)

Status: **plano**. Nada aqui foi executado em nenhum banco e nenhum arquivo foi criado em
`supabase/` (merge em `supabase/` implanta em produção). O app hoje é 100% local
(`database.enabled: false`, sem cliente Supabase na página, CSP `connect-src 'self'`).
Migrações exigem **autorização explícita do Eduardo** (autonomia RED), cada uma em PR próprio,
com `CHANGE_INTENT.json` declarando `SUPABASE_MIGRATIONS` e idempotentes (gate
`migration-idempotency`).

Ordem: (1) Eduardo aprova as pendências da seção "Pendente" do CHANGELOG; (2) sorteio dos
grupos conhecido (17/03/2027 — o bolão começa na fase de grupos, decisão de 2026-12-03); (3) PR de banco; (4) PR de publicação (link no seletor, cache-bust em
`APPS`/`sync_version.yml`, workflows).

## 1. Pool e documento de estado

Mesmo caminho dos apps no ar: documento por pool em `bolao_state` + espelho normalizado `bolao.*`
+ projeção pública `bolao_state_normalized_public` + RPCs estreitas. Pool id: **`lib2027`**.

```sql
insert into public.bolao_state (id, state)
values ('lib2027', jsonb_build_object(
  'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
  'phases', '{}'::jsonb, 'groups', '{}'::jsonb, 'groupsFinal', '{}'::jsonb))
on conflict (id) do nothing;
```

Forma do estado = `Lib2027Engine.emptyState()` (`js/engine.js`). Só fases de grupos e mata-mata
(as preliminares não fazem parte do bolão). Por fase:

```json
"phases": {
  "grupos-1": { "officialDraw": {"source": "CONMEBOL …", "at": "…"}, "cutoffAt": null, "matches": { "A1-1": {"group": "A", "round": 1, "home": "<id>", "away": "<id>", "kickoff": "…",
                                      "goalsHome": null, "goalsAway": null, "status": "SCHEDULED"} } },
  "oitavas": { "ties": { "O1": { "teamA": "<id ESPN>", "teamB": "<id ESPN>", "advanceSide": null,
                                "legs": { "first":  {"kickoff": "…", "home": "A", "goalsA": null, "goalsB": null, "status": "SCHEDULED"},
                                          "second": {"kickoff": "…", "home": "B", "goalsA": null, "goalsB": null, "status": "SCHEDULED"} } } } },
  "final": { "ties": { "F": { "sideA": "W:S1", "sideB": "W:S2", "legs": { "single": { … } } } } }
}
```

## 2. Requisitos para o normalizado (lições de 2026)

- **R1 — jogo único de primeira classe:** a coluna/enum de perna aceita `single`, e a RPC de
  criação de confronto cria a final com **uma** perna `single` (nunca `first`+`second`). A RPC de
  gravar resultado recusa perna fora do formato da fase — a mesma regra de
  `createTie()`/`saveLegResult()` do motor. Leitores usam `singleMatchOf()`
  (`audit_scoring.single_match_of()` em Python).
- **Placar A/B:** `goals_a`/`goals_b` relativos ao confronto; `home` por perna só para exibição.
- **R2/R3:** fase não abre sem kickoff; prazo derivado só antecipa um prazo manual. O servidor
  tem de recalcular o prazo com a mesma função antes de aceitar palpite (`submit_entry` /
  atualização de palpite), não confiar no navegador.
- **Clubes por id ESPN** (`text`, ex. `'819'`), nunca por nome.
- **Chave:** a topologia das quartas/semi/final vive em `sideA`/`sideB` (`W:<tie>`), registrada
  no sorteio das oitavas.

## 3. Entradas

- Uma entrada por pessoa/pagamento para o bolão INTEIRO (`entries[]`, como CDB2026).
- `submit_entry` (allowlist vazia desde `20260813190000_submit_entry_pool_allowlist.sql`):
  adicionar `'lib2027'` **só** entre o sorteio dos grupos (rodada 1 aberta) e o prazo da rodada 1
  dos grupos (1º kickoff − 1h; inscrição fecha ali — regra `registrationState()`); a partir daí só **atualização de palpites** de janelas abertas
  (`mergePicksForSave()`), nunca entrada nova (invariante do CDB2026 `entryRosterFrozen`).
- A projeção pública NÃO expõe `participantEmail`/`payerName`/`paymentMethod`/`diagnostics`
  (gates `pii-*`, `public-projection-privs`).
- Formato de `entry.picks`:
  ```json
  { "ties": { "O1": { "legs": { "first": {"goalsA": 1, "goalsB": 0}, "second": {"goalsA": 0, "goalsB": 0} },
                      "advanceSide": "A", "teamA": "<id>", "teamB": "<id>" } },
    "groupMatches": { "A1-1": { "goalsHome": 2, "goalsAway": 1 } } }
  ```

## 4. Provedor e operador

- Edge Function `live-football`: mapa `lib2027 → conmebol.libertadores` em
  `supabase/functions/_shared/normalize.js` (superfície `EDGE_FUNCTIONS`, DECLARE_TO_CHANGE).
  Casamento de evento por par de ids ESPN (`espnEventToLeg()`), placar traduzido por id.
- Resultados e sorteios só por caminho de operador (como `operator_cli.py` do CDB2026), com
  `audit_scoring.py` antes de qualquer envio.
- **E-mail:** nenhum workflow até PR próprio (`NOTIFICATION_WORKFLOWS` é DECLARE_TO_CHANGE).

## 5. Rollback

Enquanto não houver entrada real: `delete from public.bolao_state where id = 'lib2027';`, o
espelho normalizado e a retirada do pool da allowlist.
