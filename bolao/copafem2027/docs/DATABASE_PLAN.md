# copafem2027 — plano de persistência (NÃO APLICADO)

Status: **plano**. Nada aqui foi executado em nenhum banco e nenhum arquivo foi criado em
`supabase/` (merge em `supabase/` implanta em produção). O app hoje é 100% local
(`database.enabled: false`, sem cliente Supabase na página, CSP `connect-src 'self'`).

Executar só depois de: (1) regras — **decididas** em 2026-12-03 (mesmas da Copa 2026; bolão
completo: grupos + mata-mata; prêmio só entre pagos; empate `sumPositions`); (2) sorteio dos grupos
e horários da FIFA no `data.js`/`config.js`; (3) **autorização explícita do Eduardo** para a migração;
(4) um PR próprio, com `CHANGE_INTENT.json` declarando `SUPABASE_MIGRATIONS`.

**Mudança da v0.2 (bolão completo):** a entrada passa a ter DUAS fases com DOIS prazos — e a 2ª
fase ATUALIZA uma entrada existente (mesmo código). Isso é novo em relação aos três pools no ar,
cujo `submit_entry` só INSERE antes de um único `cutoffAt`. Ver itens 2, 4 e 5.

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
     'results', '{}'::jsonb, 'groupResults', '{}'::jsonb, 'officialSeeds', '{}'::jsonb,
     -- 1ª fase (inscrição + 48 placares): até antes da abertura (A-1, 24/06/2027, horário FIFA ainda
     -- DESCONHECIDO). `cutoffAt` continua sendo o que submit_entry consulta para INSERIR.
     'cutoffAt', '2027-06-24T15:00:00Z',
     -- 2ª fase (bracket): até antes do M49 (10/07/2027, horário DESCONHECIDO). Só a RPC nova lê.
     'knockoutCutoffAt', '2027-07-10T15:00:00Z'))
   on conflict (id) do nothing;
   ```
   Mais o espelho normalizado `bolao.*` na mesma transação, como os outros pools (seguir o padrão
   vigente no momento — o modelo normalizado é a autoridade de leitura).
3. **Leitura:** confirmar que `bolao_state_normalized_public` projeta o pool novo sem
   `participantEmail`/`payerName`/`paymentMethod`/`diagnostics` (gates `pii-*`,
   `public-projection-privs`).
4. **Escrita de entrada (única):** adicionar `'copafem2027'` à allowlist de `submit_entry` **só
   quando as quatro condições do cabeçalho daquela migração valerem** (prazo no servidor, caminho
   normalizado, etc.). O `cutoffAt` de topo é o que a função consulta — por isso ele vai na linha.
   Desde a v0.4 (decisão do Eduardo, 2026-12-03: "entra só na fase de grupos, depois não entra
   mais. Palpites totais, sem abrir dessa vez") existe **um único INSERT, antes do `cutoffAt`**, com
   grupos E bracket: não há segunda janela, não há RPC de "completar por código" e não há entrada
   nova depois do prazo (`lateKnockoutEntries: false`). O servidor deve revalidar: 48 placares
   0–20; `seeds` = o 1º/2º que os PRÓPRIOS `groupScores` + `groupTiebreaks` produzem
   (`BolaoFixtures.groupSeeds`, recalculado no servidor, nunca confiado do cliente); os 16 jogos do
   bracket com a regra do core (empate com `advanceSide`, `advanceSide` coerente com placar
   decisivo, times = propagação dessas `seeds`).
5. **Formato da entrada** (o que o navegador já produz hoje, em `localStorage`):
   ```json
   { "id": "fem27-…", "entryName": "…", "code": "FEM27-XXXXXXXX", "createdAt": "…",
     "groupScores": {"A-1": {"goalsA": 2, "goalsB": 0}, "…": "48 jogos A-1..H-6"},
     "groupTiebreaks": {"B": ["B3", "B1"]},
     "seeds": {"1A": "A1", "2A": "A3", "…": "posições do sorteio"},
     "picks": {"49": {"goalsA": 2, "goalsB": 0, "advanceSide": "A", "teamA": "A1", "teamB": "B3"}} }
   ```
   Seleções nos palpites = **posição do sorteio** (`A1`..`H4`), não o nome: a vencedora da
   repescagem herda a posição do marcador "Play-off N", então o palpite não muda de sentido. O
   nome entra só na exibição e na pontuação (bônus de pódio e desempate de oitavas).
   `groupTiebreaks` guarda só a ordem escolhida para empates que o placar não desempata.
   Resultados: `results` (M49–M64, com `advanceSide`) e `groupResults` (`{goalsA, goalsB}`); as
   16 classificadas reais (`officialSeeds`, nomes) definem o mata-mata real.
6. **Resultados e classificadas:** só por caminho de operador (como `operator_cli.py` da Copa),
   nunca pelo navegador. `audit_scoring.py` roda antes de qualquer envio.
7. **E-mail:** nenhum workflow até um PR próprio (`NOTIFICATION_WORKFLOWS` é `DECLARE_TO_CHANGE`).

## Rollback

`delete from public.bolao_state where id = 'copafem2027';` (mais o espelho normalizado) e retirar o
pool das duas allowlists — enquanto não houver entrada real.

## Espelho normalizado (`bolao.*`) — o que muda com o bolão completo

O modelo normalizado precisa guardar palpites de jogo **sem** bracket (os 48 de grupos, chave
`A-1..H-6`) ao lado dos 16 do bracket (chave `49..64`). Proposta: mesma tabela de palpites por
jogo, com uma coluna de fase (`group` | `knockout`) e `advance_side` nulo na fase de grupos —
confirmar contra o esquema vigente antes de escrever a migração (nada aqui foi conferido contra
o banco).
