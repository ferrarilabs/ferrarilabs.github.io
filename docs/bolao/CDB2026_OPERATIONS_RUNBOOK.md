# CDB2026 — Operations Runbook

**Gerado:** 2026-08, Fase 2, item 16 (§26 do mega-prompt).
**Objetivo:** procedimentos operacionais reais para as situações mais prováveis, com o comando
ou tela exata a usar — não um runbook genérico.

## Sincronização com o servidor falhou (toast laranja "Salvo neste dispositivo, mas...")

**O que aconteceu:** `saveState()` salvou local mas `saveRemoteState()` rejeitou ou falhou
(`app.js:96-102`, toast `syncFailed` adicionado na Fase 1 desta auditoria).

**Ação:**
1. Não fechar a aba — o dado só existe em `localStorage` até a próxima tentativa de sync bem-sucedida.
2. Verificar conexão de rede do dispositivo.
3. Se persistir, verificar o status do Supabase (`https://cmhqkkfczotdnssupkni.supabase.co`) e/ou
   rodar a leitura read-only do backup (`CDB2026_BACKUP_AND_RECOVERY.md`) para confirmar se o
   remoto está acessível.
4. Assim que a rede voltar, qualquer ação que chame `saveState()` de novo (ex. reabrir a aba)
   tenta sincronizar novamente — não há botão de "retry manual" dedicado.

## Admin esqueceu a senha / bloqueado por 5 tentativas erradas

**Mecanismo:** `sessionStorage["cdb2026_loginAttempts"]`/`cdb2026_loginLockUntil"` —
bloqueio de 15 minutos após 5 tentativas (`CLAUDE.md` "Admin").

**Ação:**
1. Esperar 15 minutos, OU
2. Abrir em uma aba anônima/outro navegador (o bloqueio é por `sessionStorage`, local ao
   navegador — não é bloqueado no servidor).
3. Para trocar a senha: gerar um novo hash SHA-256 (comando em `CLAUDE.md` "Admin") e substituir
   `config.adminPasswordHash` em `bolao/cdb2026/js/config.js`, commitar e fazer deploy (push a
   `main`).

## Um confronto foi criado errado pela sincronização ESPN (times/fase errados)

**Ação:**
1. Ir em Admin → Fases/Confrontos.
2. Se nenhuma entrada ainda tem palpite para esse confronto: excluir e recriar manualmente.
3. Se já existem palpites: **não excluir sem avaliar impacto** — excluir um confronto com
   palpites órfãos os deixa sem aviso ao participante (ver `confirmRemoveTieWithPicks` em
   `i18n.js`, que já avisa o admin disso na própria UI antes de confirmar).
4. Registrar a correção manualmente se for uma situação incomum — não há um audit-log dedicado
   para "correção de confronto" além do genérico (ver `CDB2026_RISK_CONTROL_MATRIX.md` risco 6).

## Um jogo foi marcado como resultado errado pela sincronização automática da ESPN

**Ação:**
1. Ir em Admin → Resultados, localizar o confronto/perna.
2. Usar "Destravar" (`unlock-tie`, se já travado) para permitir edição.
3. Corrigir manualmente e salvar — isso grava um evento `save-leg`/`edit-leg` no audit log com
   o valor anterior preservado.
4. Se o erro já afetou pontuação exibida a participantes, considerar se uma comunicação é
   necessária (decisão de produto, não técnica).

## Preciso corrigir um pagamento marcado errado (`true` → `false`)

**Estado atual (sem mudança nesta modernização — ver `ADR` e `CDB2026_MODERNIZATION_REPORT`):**
um clique em Admin → Pagamentos já reverte e grava `from`/`to` no audit log, mas **sem** campo de
motivo e sem confirmação extra (diferente de excluir uma entrada, que usa `tripleConfirm`).

**Ação:**
1. Confirmar com a pessoa certa (ex. checar com quem processou o pagamento) antes de reverter.
2. Reverter em Admin → Pagamentos.
3. Registrar o motivo FORA do sistema (ex. mensagem para o Eduardo) até que o campo `reason`
   proposto em `CDB2026_MODERNIZATION_REPORT_2026-08.md` §5 seja implementado (não implementado
   nesta modernização).

## Preciso renomear/corrigir uma entrada existente (ex.: participante criou uma 2ª entrada)

**Precedente real (anonimizado):** um participante, 2026-08-01 — entrada de 2026-07-16 renomeada
para "Participante A #1", nova entrada de 2026-08-01 para "Participante A #2".

**Ação (procedimento seguido nesse caso real, seguro e reversível):**
1. Ler o estado remoto (read-only, ver `CDB2026_BACKUP_AND_RECOVERY.md` para o comando `curl`).
2. Identificar as entradas certas por `id`/`createdAt` (nunca por nome — dois participantes
   podem ter nomes parecidos).
3. Fazer backup local do estado lido antes de qualquer escrita.
4. Editar SOMENTE o campo `entryName` das entradas certas (não tocar em `picks`, `paid`, ou
   qualquer outro campo).
5. Escrever de volta via `POST` com `Prefer: resolution=merge-duplicates`, o mesmo padrão do
   app.
6. Verificar com uma leitura de confirmação.

**Alternativa via UI (mais simples, para uso rotineiro sem acesso a terminal):** Admin →
Entradas → editar entrada (se a UI oferecer edição de nome) — usar o procedimento manual via
`curl` só quando a UI não cobrir o caso ou para correções em lote.

## Preciso restaurar de um backup depois de um erro grave

Ver `CDB2026_BACKUP_AND_RECOVERY.md` — procedimento completo de restauração com validação por
`audit_integrity.py` antes de escrever de volta.

## Suspeita de inconsistência nos dados (algo não bate)

**Ação:**
1. Baixar o estado atual (leitura read-only).
2. Rodar `python3 bolao/cdb2026/scripts/audit_integrity.py --file <arquivo>`.
3. Ler os achados por nível — `CRITICAL` exige ação imediata, `WARNING`/`INFO` são para revisão,
   não necessariamente um bug.
4. Se o achado envolver pontuação, cruzar com `python3 bolao/cdb2026/scripts/audit_scoring.py`
   e `node bolao/cdb2026/scripts/audit_golden_master.mjs` antes de concluir que é um bug de dado
   (pode ser um bug de fórmula, escopo diferente).

## Deploy de uma correção

Ver `CLAUDE.md` "Release process": editar em `bolao/cdb2026/`, bump `siteVersion` em
`config.js`, adicionar entrada no `CHANGELOG.md` do app, commit e push a `main` (GitHub Pages
faz deploy automático, sem etapa de build), rodar `docs/bolao/QA_CHECKLIST.md`.

**Antes de qualquer deploy que toque scoring/merge/orientação de dados**, rodar TODA a suíte:
```bash
python3 bolao/cdb2026/scripts/audit_scoring.py
node bolao/cdb2026/scripts/audit_state_merge.mjs
node bolao/cdb2026/scripts/audit_golden_master.mjs
python3 bolao/cdb2026/scripts/audit_integrity.py
```
E os das apps irmãs, por regra de propagação do `CLAUDE.md`:
```bash
python3 bolao/br2026/scripts/audit_scoring.py
python3 bolao/copa2026/scripts/audit_scoring.py
```

## Um participante diz que salvou os palpites e não recebeu o comprovante

**Não rode nada que envie antes de medir.** O caminho normal é: save seguro → evento durável →
consumidor agendado → um e-mail. Um comprovante que não chegou tem causas opostas com o mesmo
sintoma, e tratar uma pela outra faz procurar no lugar errado.

1. **Diagnóstico só-leitura** (workflow `CDB2026 — perícia do comprovante`, ou
   `forensics_entry_saved_confirmation.py`): separa "o save nunca criou a obrigação" (não havia
   permissão nominal na hora) de "a obrigação existe e ninguém a consumiu".

2. **Medir o catch-up** — workflow `CDB2026 — catch-up de comprovantes`, ação `medir`, com
   `target_date` (YYYY-MM-DD, America/New_York) preenchida à mão. É só leitura: classifica cada
   entrada, aplica o dedupe cross-path e grava o manifesto como artefato do run.

   Leia os rótulos do relatório:

   | rótulo | significado |
   |---|---|
   | `ELIGIBLE` | não tem recibo desta versão por caminho nenhum, e salvou na janela |
   | `SKIP_ALREADY_RECEIVED_SAME_VERSION` | **já recebeu** — por qualquer caminho reconhecido |
   | `SKIP_UNCERTAIN_NEEDS_OPERATOR_REVIEW` | pode ter recebido → decisão humana, ver abaixo |
   | `SKIP_FORA_DA_JANELA` | não tem recibo, mas salvou fora da `target_date` |
   | `SKIP_SEM_SAVE_DO_PARTICIPANTE` | nunca gravou pelo caminho seguro |

   O relatório também imprime até onde o participante palpitou usando a **leitura autoritativa**
   (confrontos virtuais de semifinal/final resolvidos). Nunca concluir "fulano não tem palpite de
   semifinal" a partir de contagem de confrontos registrados — ver
   `CDB2026_RECEIPT_IDENTITY_INCIDENT_2026-08-16.md` §6.

3. **Enviar** — mesmo workflow, ação `enviar`, com a **mesma** `target_date` e o `run id` do run
   de medição. Ele remede e aborta se o manifesto tiver mudado. Envio real sem `target-date`
   explícita é recusado por construção.

4. **`SKIP_FORA_DA_JANELA` legítimo?** Rode `medir` de novo com a `target_date` do dia em que a
   pessoa realmente salvou. A janela é recorte de população, não proteção — quem impede a
   duplicata é a identidade (entrada + versão), e ela vale em qualquer janela.

### Revisar um `SKIP_UNCERTAIN_NEEDS_OPERATOR_REVIEW`

Acontece quando existe uma reserva `uncertain`/`claimed` (o provedor pode ter sido chamado e a
resposta se perdeu) ou uma atestação legada sem versão provável. Decida com evidência — o e-mail
antigo na caixa da pessoa, o horário, o código do comprovante no corpo — e registre:

```bash
python3 - <<'PY'
import sys; sys.path.insert(0, "bolao/shared/scripts")
import m8m9
print(m8m9._rpc("cdb_attest_legacy_receipt", {
    "p_entry_id": "<uuid da entrada>",
    "p_picks_version": "<hash de 16 chars>",   # None quando a certeza é UNCERTAIN
    "p_certainty": "PROVEN",                    # ou "UNCERTAIN"
    "p_evidence": "e-mail de 2026-08-11 19:42 BRT; código do comprovante confere",
}))
PY
```

Não fabrique hash histórico para "destravar" o automático: `UNCERTAIN` sem versão é a resposta
honesta e o banco recusa as duas formas de mentira.

## Fim de temporada: retirar os apps de 2026 do sync da ESPN (passo pós-final)

Contexto (2026-12-03, branch `fix/espn-season-guard`): o sync da ESPN agora é preso à temporada de
cada app (`espn.season` no `js/config.js`; ver "GUARDA DE TEMPORADA" em
`bolao/shared/scripts/espn_provider.py`). Mesmo que ninguém faça nada, um app de 2026 não recebe
mais jogo nem tabela de 2027 — eventos de outra temporada são descartados e uma tabela de outro ano
é recusada (o snapshot anterior fica, marcado stale). Este passo é limpeza, não a proteção.

**Quando:** SÓ depois que o e-mail de vencedores do CDB2026 tiver saído (a final é 2026-12-06 e o
e-mail depende do snapshot ao vivo). Para o BR2026, depois do e-mail final do Brasileirão - 2026.
Nunca antes — tirar o app do cron antes congela o placar da final.

**O quê (um PR, uma vez por app):**

1. `.github/workflows/bolao_provider_snapshot.yml` — tirar o app da matriz agendada
   (`fromJSON('["br2026","cdb2026"]')`). Deixar a opção no `workflow_dispatch` para reprocesso
   histórico, como já é feito com o `copa2026`.
2. `.github/workflows/live_cache_producer.yml` — job `aciona-snapshot`: a alternância
   `APP=br2026 / APP=cdb2026` deixa de acionar o app retirado (e o job some quando os dois saírem).
   O `produce_live_cache.mjs` já para sozinho fora da janela do calendário commitado
   (`SKIPPED_OUT_OF_WINDOW`), mas a alternância continuaria acionando o snapshot.
3. `cdb2026_result_emails.yml` e o job `aciona-email-resultado-cdb2026` seguem a política própria de
   notificação — ver `bolao/shared/safety/notification_workflows.json`; não remover junto sem olhar.

Os três arquivos são superfície `NOTIFICATION_WORKFLOWS` (`DECLARE_TO_CHANGE`): declarar em
`CHANGE_INTENT.json`, e o gate `cron-coverage` / `audit_snapshot_window_coverage.mjs` precisa
concordar (o app retirado não tem mais jogo futuro, então a cobertura não exige o cron).

**Superfície ainda sem temporada (follow-up, `EDGE_FUNCTIONS`):** `supabase/functions/_shared/
normalize.js` (`ALLOWED_COMPETITIONS`: `br2026→bra.1`, `cdb2026→bra.copa_do_brazil`) e
`gateway_core.js` (`espnUrlFor`) montam a URL do scoreboard SEM temporada e sem filtro por evento.
Hoje isso é contido porque o produtor só busca dentro da janela de jogos de 2026 já commitados, e a
busca própria do gateway é bloqueada pela Akamai; mas um `force` manual do produtor em 2027, ou a
ESPN voltando a aceitar o egresso do Supabase, serviria jogos de 2027 ao app de 2026 pelo gateway.
Corrigir no mesmo molde (temporada por competição + descarte por `season.year`) num PR próprio com
autorização de deploy — merge em `supabase/functions/**` implanta em produção.
