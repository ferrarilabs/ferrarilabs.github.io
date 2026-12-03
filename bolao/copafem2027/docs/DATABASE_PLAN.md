# copafem2027 — plano de persistência (NÃO APLICADO)

Status: **plano**. Nada aqui foi executado em nenhum banco e nenhum arquivo foi criado em
`supabase/` (merge em `supabase/` implanta em produção). O app hoje é 100% local
(`database.enabled: false`, sem cliente Supabase na página, CSP `connect-src 'self'`).

Executar só depois de: (1) Eduardo aprovar as regras; (2) as 16 classificadas/sorteio estarem no
`data.js`; (3) um PR próprio, com `CHANGE_INTENT.json` declarando `SUPABASE_MIGRATIONS`.

## Modelo proposto — mesmo caminho dos apps atuais, um pool novo

As três apps no ar compartilham `bolao_state` (documento legado, `id` por pool: `main`,
`br2026`, `cdb2026`), leitura pela projeção `bolao_state_normalized_public` e escrita de entrada
pela RPC `submit_entry(p_pool_id, …)` com **allowlist vazia por desenho**
(`20260813190000_submit_entry_pool_allowlist.sql`). O plano reaproveita isso, sem tabela nova:

1. **Pool id:** `copafem2027`.
2. **Linha do estado** (migração idempotente — o gate `migration-idempotency` exige):
   ```sql
   insert into public.bolao_state (id, state)
   values ('copafem2027', jsonb_build_object(
     'entries', '[]'::jsonb, 'deletedIds', '[]'::jsonb, 'paid', '{}'::jsonb,
     'results', '{}'::jsonb, 'officialSeeds', '{}'::jsonb,
     'cutoffAt', '2027-07-10T15:00:00Z'))          -- ajustar ao horário oficial do M49
   on conflict (id) do nothing;
   ```
   Mais o espelho normalizado `bolao.*` na mesma transação, como os outros pools (seguir o padrão
   vigente no momento — o modelo normalizado é a autoridade de leitura).
3. **Leitura:** confirmar que `bolao_state_normalized_public` projeta o pool novo sem
   `participantEmail`/`payerName`/`paymentMethod`/`diagnostics` (gates `pii-*`,
   `public-projection-privs`).
4. **Escrita de entrada:** adicionar `'copafem2027'` à allowlist de `submit_entry` **só quando as
   quatro condições do cabeçalho daquela migração valerem** (prazo no servidor, caminho
   normalizado, etc.). O `cutoffAt` de topo é o que a função consulta — por isso ele vai na linha.
5. **Formato da entrada** (o que o navegador já produz hoje, em `localStorage`):
   ```json
   { "id": "fem27-…", "entryName": "…", "seeds": {"1A": "Brazil", "…": "…"},
     "picks": {"49": {"goalsA": 2, "goalsB": 0, "advanceSide": "A", "teamA": "Brazil", "teamB": "Mexico"}},
     "createdAt": "…", "code": "FEM27-XXXXXXXX" }
   ```
   Servidor deve revalidar com a mesma regra do core (16 jogos completos, placar 0–20, empate com
   `advanceSide`) antes de aceitar.
6. **Resultados e classificadas:** só por caminho de operador (como `operator_cli.py` da Copa),
   nunca pelo navegador. `audit_scoring.py` roda antes de qualquer envio.
7. **E-mail:** nenhum workflow até um PR próprio (`NOTIFICATION_WORKFLOWS` é `DECLARE_TO_CHANGE`).

## Rollback

`delete from public.bolao_state where id = 'copafem2027';` (mais o espelho normalizado) e retirar o
pool da allowlist — enquanto não houver entrada real.
