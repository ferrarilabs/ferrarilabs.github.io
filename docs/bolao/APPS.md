# Apps da plataforma Bolão — tabela de versões e estado

Fonte da versão: `siteVersion` em `bolao/<app>/js/config.js` (é ela que vale; esta tabela é o
retrato conferido na data abaixo). Ao subir `siteVersion`, atualize a linha do app aqui no mesmo PR. O gate
`apps-md-versions` (`scripts/test_apps_md_versions.mjs`) reprova a divergência.

Conferido em: **2026-12-18** (revamp 2027 fase 2 e fase 1: `docs/bolao/REVAMP.md`; antes, main depois de #894, #888, #881 e #891).

| App | Pasta | `siteVersion` | Estado | URL |
|---|---|---|---|---|
| Copa do Mundo 2026 | `bolao/copa2026/` | v4.191 | **arquivado** (`archived: true`; Espanha campeã, 2026-07-19) | `www.ferrarilabs.com/bolao/copa2026/` |
| Brasileirão 2026 | `bolao/br2026/` | v1.142 | **arquivado** (encerrado 2026-12; banner "Bolão encerrado") | `www.ferrarilabs.com/bolao/br2026/` |
| Copa do Brasil 2026 | `bolao/cdb2026/` | v3.160 | **arquivado** (final 2026-12-06; banner "Bolão encerrado") | `www.ferrarilabs.com/bolao/cdb2026/` |
| Brasileirão 2027 | `bolao/br2027/` | v0.10 | esboço **não publicado** (`noindex`, sem link) | — |
| Copa do Brasil 2027 | `bolao/cdb2027/` | v0.5.0-preview | prévia **não publicada** (`preview: true`) | — |
| Libertadores 2027 | `bolao/lib2027/` | v0.6.0-preview | prévia **não publicada** (`preview: true`) | — |
| Copa do Mundo Feminina 2027 | `bolao/copafem2027/` | v0.11.0-preview | prévia **não publicada** (`preview: true`) | — |

`www.ferrarilabs.com/bolao/` é o hub: cartões "Bolões 2027" ("Em breve", sem link até cada um ser
publicado) e o link para `/bolao/anteriores/`, o arquivo dos bolões de 2026. Os apps 2027 não têm
URL listada de propósito: os guardas de "não publicado" reprovam qualquer link para eles.

## Operação por app

| App | Fonte de dados | Cache-bust (`?v=`) | Workflows | Regras | Runbook |
|---|---|---|---|---|---|
| copa2026 | ESPN (snapshot) + correções manuais | `APPS` de `bolao/scripts/cachebust.mjs` (gate) | só disparo manual | `PROJECT_CONTEXT.md`, `bolao/copa2026/js/config.js` | `LIVE_DATA_INCIDENT_RUNBOOK.md` |
| br2026 | ESPN (snapshot) + grade de TV | `APPS` (gate) | só disparo manual (agendamentos aposentados em 2026-12-06) | `BR2026_PROJECTION_MODEL.md`, `BR2026_LIVE_STANDINGS.md` | `LIVE_DATA_INCIDENT_RUNBOOK.md`, `BROADCAST_OPERATIONS.md` |
| cdb2026 | ESPN (snapshot) + sorteio da CBF (`CDB2026_CBF_INGESTION.md`) | `APPS` (gate) | só disparo manual | `CDB2026_RULES_AND_MODEL.md` | `CDB2026_OPERATIONS_RUNBOOK.md` |
| br2027 | importador oficial (CBF/ESPN), `bolao/br2027/docs/DATA_INTAKE.md` | manual: `cachebust.mjs write --app=br2027` | nenhum | `RULES_2027.md` + `CHANGELOG.md` do app | no PR de publicação |
| cdb2027 | importador oficial (CBF), `bolao/cdb2027/docs/DATA_INTAKE.md` | manual: `--app=cdb2027` | nenhum | `RULES_2027.md` + `CHANGELOG.md` do app | no PR de publicação |
| lib2027 | importador oficial (CONMEBOL/ESPN), `bolao/lib2027/docs/DATA_INTAKE.md` | manual: `--app=lib2027` | nenhum | `RULES_2027.md` + `CHANGELOG.md` do app | no PR de publicação |
| copafem2027 | importador oficial (FIFA/ESPN), `bolao/copafem2027/docs/DATA_INTAKE.md` | manual: `--app=copafem2027` | nenhum | `RULES_2027.md` + `CHANGELOG.md` do app | no PR de publicação |

Cache-bust: os três apps de 2026 estão em `APPS` de `bolao/scripts/cachebust.mjs` e o gate reprova
`?v=` desatualizado. Os apps 2027 ficam fora de `APPS` enquanto não publicados; quem muda um
arquivo crítico deles roda `node bolao/scripts/cachebust.mjs write --app=<app>` no próprio PR.
Ninguém sobe `?v=` por bot: `sync_version.yml` virou só uma verificação manual em 2026-12-06 (#900).

Pontuação: `npm run test:scoring` roda o `audit_scoring.py` dos sete apps; `scripts/gates.mjs`
também. Os sete `config.js` estão no fingerprint de `SCORING_CONSTANTS`
(`bolao/shared/safety/critical_surfaces.json`).

## Proposta: registro único de apps (`bolao/shared/apps.json`) — NÃO implementado

Hoje há ~33 listas de apps escritas à mão. Exemplos:
- `bolao/scripts/cachebust.mjs` (`APPS`), `scripts/gates.mjs` (`SCORING_APPS`)
- `audit_structural_parity.mjs`, `audit_test_isolation.mjs`, `audit_state_invariants.mjs`,
  `audit_live_freshness.test.mjs`
- `bolao/shared/scripts/pipeline_health.mjs`, `produce_live_cache.mjs`
- os seletores de app de cada `js/app.js` e as `<option>` de cada `index.html`

Cada app novo exige achar todas; esta tabela mesma é mais uma.

Desenho proposto:
- `bolao/shared/apps.json`: `[{ "id": "cdb2026", "season": 2026, "name": "Copa do Brasil 2026",
  "status": "archived" | "live" | "unpublished", "cachebust": true, "scoring_audit": true,
  "live_feed": "espn" | null }]`.
- Scripts Node leem o JSON. Scripts Python leem via `json.load`. Navegador: não; os seletores ficam
  estáticos e um gate confere que batem com o registro.
- Um gate `audit_apps_registry.mjs` confere: cada pasta `bolao/<app>/` com `js/config.js` está no
  registro; `APPS` do cachebust = apps com `cachebust: true`; esta tabela (`APPS.md`) tem uma
  linha por app com o `siteVersion` real.

Por que não agora:
- toca superfícies críticas (QUALITY_INFRA, LIVE_MATCH_HEROES nos seletores);
- muda listas que gates append-only observam;
- o ganho só aparece no próximo app publicado.

Fazer antes de publicar o primeiro app 2027, num PR próprio, migrando uma lista por commit com
o teste da lista antiga = lista do registro.
