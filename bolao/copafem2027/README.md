# Bolão Copa do Mundo Feminina - 2027 (`bolao/copafem2027/`)

**O que é:** placares da fase de grupos + bracket completo (M49–M64) numa janela só, sobre o bracket compartilhado.

**Estado:** prévia **não publicada** (`preview: true`, `noindex`, palpites só no navegador, sem banco/e-mail ligados). Desde a v0.6 o caminho de inscrição pelo servidor (padrão br2027) existe e está DESLIGADO — `docs/DATABASE_PLAN.md`. Prazo único antes da abertura (`stages.groupCutoffIso` em `js/config.js`).
A versão atual é o `siteVersion` de `js/config.js`; o histórico e as decisões do Eduardo estão em
`CHANGELOG.md`. Publicar este app é um PR deliberado: os guardas de "não publicado" reprovam
qualquer link, workflow ou menção em `supabase/` antes disso.

## Rodar localmente

```bash
python3 -m http.server 8080      # na raiz do repositório
# abrir http://localhost:8080/bolao/copafem2027/
```

## Onde está cada coisa

| Assunto | Onde |
|---|---|
| Regras e pontuação | `js/config.js` (constantes), `CHANGELOG.md` (decisões, itens `PENDENTE`), `docs/bolao/2027_PLAN.md` §0 |
| Dados oficiais (sorteio, horários) | `docs/DATA_INTAKE.md` (`copafem2027.official.v1` e ESPN `fifa.wwc`; importador `scripts/import_official.mjs`) |
| Banco (plano, nada aplicado pelo app) | `docs/DATABASE_PLAN.md`; migrações dos pools 2027 em `docs/bolao/2027_DB_MIGRATIONS.md` quando entrarem |
| Testes | `scripts/audit_scoring.py`, `scripts/test_unpublished_guard.mjs`, `scripts/test_bracket_browser.mjs`, os gates `copafem-*` do `node scripts/verify.mjs --list` |
| Plano da temporada 2027 | `docs/bolao/2027_PLAN.md` |

As constantes de pontuação, o motor e o `audit_scoring.py` deste app são superfícies críticas
(`bolao/shared/safety/critical_surfaces.json`): mudar uma constante exige `CHANGE_INTENT.json`.

## Release

1. Editar só `bolao/copafem2027/` (ou `bolao/shared/`, avaliando os outros apps).
2. `siteVersion` +1 em `js/config.js` e entrada no `CHANGELOG.md`.
3. `node bolao/scripts/cachebust.mjs write --app=copafem2027` quando um arquivo do cache-bust mudou
   (o gate de cache-bust reprova se esquecer).
4. `npm run test:scoring`, `npm run safety:classify` e `npm run check`; PR.

Runbook de operação: entra no PR de publicação do app (ainda não há operação ao vivo).
