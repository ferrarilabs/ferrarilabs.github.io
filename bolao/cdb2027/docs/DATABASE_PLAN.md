# cdb2027 — plano de persistência (NÃO APLICADO)

Status: **plano**. Nada aqui foi executado em banco nenhum e nenhum arquivo foi criado em
`supabase/` (merge em `supabase/` implanta em produção). O app hoje é 100% local
(`database.enabled: false`, sem cliente Supabase na página, CSP `connect-src 'self'`).
Migrações exigem **autorização explícita do Eduardo** (autonomia RED) e cada uma vai em PR próprio
com `CHANGE_INTENT.json` declarando `SUPABASE_MIGRATIONS`.

Pré-requisitos: (1) Eduardo confirma os itens PENDENTE do CHANGELOG v0.1.0; (2) o REC 2027 da CBF
está publicado e `js/data.js` conferido; (3) o caminho de inscrição normalizado
(`docs/bolao/2027_PLAN.md` §4, item 2) existe para os pools de 2027.

## 1. Pool

- `pool_id = 'cdb2027'`, mesma família de `cdb2026`: documento legado `bolao_state` (`id =
  'cdb2027'`) + modelo normalizado `bolao.*` com espelho atômico na mesma transação + projeção
  pública `bolao_state_normalized_public` (sem `participantEmail`/`payerName`/`paymentMethod`/
  `diagnostics`; gates `pii-*` e `public-projection-privs`).
- Linha inicial (idempotente — gate `migration-idempotency`):
  ```sql
  insert into public.bolao_state (id, state)
  values ('cdb2027', jsonb_build_object(
    'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
    'phases', '{}'::jsonb, 'ties', '{}'::jsonb, 'rosterFrozen', false))
  on conflict (id) do nothing;
  ```

## 2. Confronto com FORMA explícita (lição R1)

O defeito de 2026: `create-tie` criava SEMPRE duas pernas e `save-leg` só aceitava
`first`/`second`; a final (jogo único) nasceu com `{first, second}` e `kickoff: null` e nada a
pontuava. Para 2027 o servidor espelha `js/engine.js`:

| Coluna / regra | Valor |
|---|---|
| `tie.shape` | `text not null check (shape in ('single','two_leg'))` — **derivada da fase no servidor**, nunca aceita do cliente |
| pernas | `single` → só a perna `single`; `two_leg` → `first` (mando lado A) e `second` (mando lado B) |
| `leg` em `bolao.match` | `check (leg in ('single','first','second'))` + trigger que recusa perna fora da forma do confronto |
| lados | `side_a`/`side_b`: clube **ou** `winner_of` (FK para outro confronto de fase anterior do mesmo bloco, consumido no máximo uma vez) |
| `qualified_side` | `A`/`B`, gravado só por `lock-tie` com as mesmas recusas do motor (placar decisivo, pênaltis coerentes, vantagem) |
| `penalties_a/b` | por LADO, nunca por mandante; nunca somados ao placar |

RPCs de operador (estreitas, `security definer` com allowlist, gates `operator-rpc-exposure` e
`security-definer-exposure`): `register-draw(phase, ties[])`, `save-leg(tie, leg, …)`,
`lock-tie(tie, side, penalties)`, `set-phase-cutoff(phase, iso)`, `freeze-roster()`. Toda leitura
de perna em SQL usa UMA função (`bolao.read_legs(tie_id)`), transcrição de `readLegs()`.

## 3. Prazo por fase (R2/R3)

- `phase.cutoff_at` manual opcional; prazo efetivo = `min(manual, primeiro kickoff − 1h)`; o
  kickoff só antecipa, nunca adia (CDB2026 v3.156).
- `submit_entry`/`save_picks` recusam no servidor palpite de confronto cuja fase não está aberta
  (`now() >= prazo efetivo` ou sorteio não cadastrado) e preservam os palpites de fases fechadas.
- Gate novo (a criar com o PR de banco): confronto de fase sorteada sem kickoff aparece como
  `KICKOFF_MISSING` (o mesmo `planResultEmails` do app).

## 4. Inscrição

- `submit_entry` com `'cdb2027'` na allowlist **só** enquanto `entryCreationStatus` permitir
  (há fase aberta e o sorteio das quartas não foi cadastrado — PENDENTE de confirmação).
- Formato da entrada (o que o navegador produz hoje em `localStorage`):
  ```json
  { "id": "cdb27-…", "entryName": "…", "code": "CDB27-XXXXXXXX", "createdAt": "…",
    "joinedOpenPhases": ["fase-5"],
    "picks": { "f1-1": { "advanceSide": "B", "teamA": "…", "teamB": "…",
                         "legs": { "single": { "goalsHome": 1, "goalsAway": 1 } } },
               "f5-1": { "advanceSide": "A", "teamA": "…", "teamB": "…",
                         "legs": { "first": {…}, "second": {…} } } } }
  ```
  O servidor revalida cada palpite com a regra de `validateTiePick` (pernas da forma, 0–20,
  agregado decisivo decide, empate exige `advanceSide`).

## 5. E-mails

Nenhum workflow até PR próprio (`NOTIFICATION_WORKFLOWS` é `DECLARE_TO_CHANGE`). O plano de envio
do app (`planResultEmails`) já define a chave de ledger por perna (`<fase>:<confronto>:<perna>`,
jogo único = `single`) e o item manual de vencedores; `audit_scoring.py` roda antes de qualquer
envio, como nos apps de 2026.

## Rollback

Enquanto não houver entrada real: `delete from public.bolao_state where id = 'cdb2027';`, o espelho
normalizado do pool, e retirar `cdb2027` da allowlist do `submit_entry`.
