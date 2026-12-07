# br2027 — plano de persistência (NÃO APLICADO pelo app)

Status: **plano**. O app continua 100% inerte quanto a banco: `database.enabled: false` em
`js/config.js`, e nenhuma linha é lida ou gravada a partir dele. Os três irmãos de 2027
(`cdb2027`, `lib2027`, `copafem2027`) têm o mesmo documento; este faltava.

## Mesmo esquema do BR2026

O BR2027 é uma cópia do app do BR2026 e usa a mesma família de persistência:

- documento legado `public.bolao_state`, linha própria `id = 'br2027'` (sem PII);
- modelo normalizado `bolao.*` com espelho atômico na mesma transação;
- leitura pela projeção pública `bolao_state_normalized_public` (sem `participantEmail`/
  `payerName`/`paymentMethod`/`diagnostics`; gates `pii-*` e `public-projection-privs`).

A configuração de cliente (URL, chave publicável, nome da projeção) já está em `js/config.js`,
copiada do BR2026, e só passa a valer quando `database.enabled` virar `true` no PR de publicação.

## Pool `br2027`

O pool, a edição 2027 e o escritor normalizado de inscrição vêm da migração dos pools 2027 (PR #847,
autorizada pelo Eduardo em 2026-12-03; texto e ordem em `docs/bolao/2027_DB_MIGRATIONS.md` depois do
merge). Pontos que importam para este app:

- pool **separado** dos de 2026 e dos outros três de 2027; nasce fechado;
- prazo no banco = o mesmo do app (`cutoffIso`); taxa US$ 5;
- allowlist do `submit_entry` **vazia** até a publicação. Abrir inscrição é uma migração própria,
  no PR que publicar o app.

## Publicação (ordem)

1. Eduardo aprova as regras (itens `PENDENTE` do `CHANGELOG.md`).
2. A migração dos pools 2027 está aplicada e verificada em produção.
3. PR de publicação: `database.enabled: true`, migração de abertura da allowlist (`['br2027']`),
   remoção deliberada dos guardas de "não publicado", runbook de operação.

Migrações são autonomia **RED** (`bolao/CLAUDE.md`): cada uma em PR próprio, com
`CHANGE_INTENT.json` declarando `SUPABASE_MIGRATIONS`, e só com autorização explícita do Eduardo.
