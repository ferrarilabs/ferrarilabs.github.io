# copafem2027 — banco: o que existe e o que falta

Status (2026-12-07): o caminho de inscrição está **construído e FECHADO**. Nada foi aplicado pelo
app: `database.enabled: false`, `emailjs.enabled: false`, `preview: true`, CSP `connect-src 'self'`.

| Migração | Estado | O que faz para o copafem2027 |
|---|---|---|
| `20261203120000_pools_2027_registry` | em produção (#847) | pool `copafem2027` (`frozen`, prazo `NULL` = fechado), edição 2027 própria da competição `copa-do-mundo-feminina`, taxa US$ 5, linha legada em `bolao_state` |
| `20261203120100_pools_2027_isolation_guards` | em produção (#847) | G1 (palpite ↔ jogo da mesma edição), G2, G4, G5 (linha legada só pelo escritor 2027) |
| `20261203120200_pools_2027_public_projection` | em produção (#847) | linha `copafem2027` na projeção pública (sem PII) |
| `20261203120300_submit_entry_normalized_writer_2027` | em produção (#847) | caminho normalizado do `submit_entry` (só br2027), `op_pool2027_*` de operador |
| `20261206120000_pools_2027_pick_audit_trail` | em produção (#892) | trilha só-acrescenta de palpites, prazo da fase aplicado no banco |
| `20261207120000_copafem2027_entry_writer` | **PR, NÃO mesclada** | fases + 64 jogos próprios, escritor do copafem2027 no `submit_entry`, projeção com palpites |

Detalhe e texto da ativação: `docs/bolao/2027_DB_MIGRATIONS.md` ("Escritor do COPAFEM2027" e
"Ativação do COPAFEM2027").

## Modelo (o que o servidor guarda)

- **Fases** da edição: `grupos` (ordinal 1) e `mata-mata` (ordinal 2). O prazo é ÚNICO (decisão de
  2026-12-03): a ativação grava o MESMO instante em `bolao.pools.entry_cutoff_at` e nas duas fases.
- **Jogos** (`bolao.matches`, 64): `provider_match_ref` = `copafem2027:<id do app>` (`A-1`..`H-6`,
  `49`..`64`); o prefixo evita colisão com os números de jogo de outros torneios (o índice é global).
  Lados: posição do sorteio nos grupos (`A1`..), chave de semente nas oitavas (`1A`..), referência
  estrutural (`winner`/`loser` de um jogo) das quartas à final. Sem horário até a FIFA publicar.
- **Entrada** (`submit_entry`, anon): `p_picks = {groupScores, groupTiebreaks, picks}` — exatamente a
  forma da entrada do app. O servidor revalida tudo (48 placares 0–20; desempates só com posições do
  próprio grupo, 2 a 4, sem repetição; 16 jogos com placar 0–20 e `advanceSide` coerente),
  **recalcula a classificação prevista de cada grupo** (regulamento FIFA 2027 art. 13.1, a mesma
  regra de `fixture_core.js` `fifaWwc2027` e de `audit_scoring.py`; decisão do Eduardo, 2026-12-07)
  e só aceita se todo empate que decide 1º/2º estiver escolhido e toda posição citada estiver num
  empate escolhido (é o que o app envia; escolha de empate de 3º/4º é aceita) — e grava:
  - `bolao.predictions`: 48 placares de grupo + 16 do mata-mata (placar + lado que avança);
  - `bolao.classification_predictions`: escolhas de empate, zona `tiebreak:<grupo>`;
  - PII (e-mail, pagador, meio) só em `bolao.participants` / `bolao_entry_private`;
  - idempotência em `bolao.request_idempotency` (`submit_entry:copafem2027`).
- **Seleções e sementes NÃO são gravadas.** O bracket de cada entrada é derivado na pontuação dos
  próprios placares + escolhas de empate (`audit_scoring.py predicted_seeds`, `app.js entrySeeds()`),
  sem gravar classificação. O critério (`standingsCriteria: "fifaWwc2027"`, PR #906) existe nos três
  motores (JS, Python, SQL); mudar o critério exige migração nova — o gate `copafem2027-entry-writer`
  reprova se o app mudar de critério/pontos sem o servidor.
- **Leitura**: `bolao_state_normalized_public` (`id=eq.copafem2027`) devolve `entries[]` com
  `id, entryName, createdAt, groupScores, groupTiebreaks, picks`, mais `paid`, `deletedIds`, `cutoffAt`.
- **Operador**: `op_pool2027_confirm_payment` / `op_pool2027_remove_entry` (service_role), já em
  produção, valem para o pool.

## No app (v0.6)

Mesmo padrão do br2027: `callNarrowRpc("submit_entry")` por `fetch` REST, `loadRemoteState()` da
projeção pública, comprovante por EmailJS (`sendReceipt`, participante + cópia do admin) — tudo atrás
de `database.enabled`/`emailjs.enabled` e dos portões `productionWritesAllowed()`/`emailSendAllowed()`.
O prazo é comparado como o servidor (`date_trunc('second', now()) >= cutoff` recusa; sem prazo =
fechado). Cada recusa do servidor vira mensagem específica nos 3 idiomas.

## O que falta (fora deste PR)

1. **Ativação** (PR de publicação): migração do texto documentado (allowlist + prazo FIFA − 1h + status
   `open`), `preview: false`, `database.enabled`/`emailjs.enabled: true`, CSP abrindo `connect-src`
   para o Supabase/EmailJS e a tag do `@emailjs/browser`, textos do e-mail aprovados, guarda "não
   publicado" substituída pelas asserções do estado publicado.
2. **Resultados e classificadas reais** só por caminho de operador (como `operator_cli.py` da Copa),
   nunca pelo navegador; `audit_scoring.py` roda antes de qualquer envio (`winners_precheck.py`).
3. **Pareamentos da FIFA** (`pairingTbc`): se o sorteio de 11/12/2026 mudar qual par joga em qual
   data, `data.js` muda e o gate `copafem2027-entry-writer` reprova até uma migração nova acertar os
   jogos — antes de qualquer entrada.
4. **E-mail de resultados/vencedores**: nenhum workflow até PR próprio (`NOTIFICATION_WORKFLOWS`).

## Rollback

`supabase/rollbacks/20261207120000_copafem2027_entry_writer.rollback.sql`: devolve `submit_entry` e a
projeção aos corpos anteriores e apaga os 64 jogos/2 fases — **recusa** se o pool tiver entrada.
