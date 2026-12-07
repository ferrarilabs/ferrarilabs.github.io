# Bolão Brasileirão - 2027 (`bolao/br2027/`)

**O que é:** classificação (G4/Z4 e posições) com tabela ao vivo da ESPN, cópia do app do BR2026.

**Estado:** esboço **não publicado** (`noindex`, sem link em nenhuma página, banco e e-mail desligados). Prazo previsto dos palpites: antes da 1ª rodada (`cutoffIso` em `js/config.js`).
A versão atual é o `siteVersion` de `js/config.js`; o histórico e as decisões do Eduardo estão em
`CHANGELOG.md`. Publicar este app é um PR deliberado: os guardas de "não publicado" reprovam
qualquer link, workflow ou menção em `supabase/` antes disso.

## Rodar localmente

```bash
python3 -m http.server 8080      # na raiz do repositório
# abrir http://localhost:8080/bolao/br2027/
```

## Onde está cada coisa

| Assunto | Onde |
|---|---|
| Regras e pontuação | `js/config.js` (constantes), `CHANGELOG.md` (decisões, itens `PENDENTE`), `docs/bolao/2027_PLAN.md` §0 |
| Dados oficiais (sorteio, horários) | `docs/DATA_INTAKE.md` (tabela `br2027.fixtures.v1`, importador `scripts/import_official.py`) |
| Banco (plano, nada aplicado pelo app) | `docs/DATABASE_PLAN.md`; migrações dos pools 2027 em `docs/bolao/2027_DB_MIGRATIONS.md` quando entrarem |
| Testes | `tests/test_unpublished_scaffold.mjs`, `scripts/audit_scoring.py` (inclui config.js = transcrição), os gates `br2027-*` do `node scripts/verify.mjs --list` |
| Plano da temporada 2027 | `docs/bolao/2027_PLAN.md` |

As constantes de pontuação, o motor e o `audit_scoring.py` deste app são superfícies críticas
(`bolao/shared/safety/critical_surfaces.json`): mudar uma constante exige `CHANGE_INTENT.json`.

## Release

1. Editar só `bolao/br2027/` (ou `bolao/shared/`, avaliando os outros apps).
2. `siteVersion` +1 em `js/config.js` e entrada no `CHANGELOG.md`.
3. `node bolao/scripts/cachebust.mjs write --app=br2027` quando um arquivo do cache-bust mudou
   (o gate de cache-bust reprova se esquecer).
4. `npm run test:scoring`, `npm run safety:classify` e `npm run check`; PR.

Runbook de operação: entra no PR de publicação do app (ainda não há operação ao vivo).
