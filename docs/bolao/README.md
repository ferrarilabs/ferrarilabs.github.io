# Documentação da plataforma Bolão — índice

Comece por `bolao/CLAUDE.md` (regras permanentes e o comando canônico `npm run check`) e por
[`APPS.md`](APPS.md) (os sete apps, versões e estado).

## Regras de trabalho (ler antes de mudar código)

| Doc | Para quê |
|---|---|
| [CHANGE_SAFETY_CONTRACT.md](CHANGE_SAFETY_CONTRACT.md) | Contrato permanente: superfícies críticas, `CHANGE_INTENT.json`, `npm run check` |
| [ENGINEERING_STANDARD.md](ENGINEERING_STANDARD.md) | Padrão de engenharia, fluxo audit-first |
| [PLATFORM_GOVERNANCE.md](PLATFORM_GOVERNANCE.md) | Classificação de mudança e regra de propagação entre apps |
| [AUDIT_PROTOCOL.md](AUDIT_PROTOCOL.md) | Auditoria antes de mudança de maior risco |
| [QA_MASTER_CHECKLIST.md](QA_MASTER_CHECKLIST.md) | QA cross-app (antes, durante e depois) |
| [QA_CHECKLIST.md](QA_CHECKLIST.md) | Checklist histórico da Copa (v4) com a seção cross-app |
| [UI_REGRESSION_PROTOCOL.md](UI_REGRESSION_PROTOCOL.md) | Regressão visual |
| [TEST_ISOLATION.md](TEST_ISOLATION.md) | Testes nunca gravam em produção |

## Estado e história

| Doc | Para quê |
|---|---|
| [APPS.md](APPS.md) | Tabela de versões, estado, dados, cache-bust, workflows por app |
| [PROJECT_MEMORY.md](PROJECT_MEMORY.md) | Memória permanente: decisões, limitações, dívidas |
| [LESSONS_LEARNED.md](LESSONS_LEARNED.md) | Bugs históricos: causa → correção → prevenção |
| [CONSISTENCY_MATRIX.md](CONSISTENCY_MATRIX.md) | Divergências entre apps, área por área |
| [CHANGELOG.md](CHANGELOG.md) | Histórico consolidado (o atual de cada app é `bolao/<app>/CHANGELOG.md`) |
| [2027_PLAN.md](2027_PLAN.md) | Temporada 2027: decisões, cronograma, banco |
| [REVAMP.md](REVAMP.md) | Revamp 2027: hub, anteriores e apps 2027 — P0 feitos, fase 2 e decisões pendentes |
| [RULES_2027.md](RULES_2027.md) | Regras dos quatro apps 2027 num lugar só (o código vale sobre o doc) |
| [ROADMAP.md](ROADMAP.md), [BUGS_AND_FEEDBACK.md](BUGS_AND_FEEDBACK.md), [REQUIREMENTS.md](REQUIREMENTS.md), [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Docs da Copa v4.0 (históricos) |

## Arquitetura e design

| Doc | Para quê |
|---|---|
| [PLATFORM_ARCHITECTURE.md](PLATFORM_ARCHITECTURE.md), [ARCHITECTURE.md](ARCHITECTURE.md) | Estrutura dos apps, estado, Supabase |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), [PLATFORM_DESIGN_SYSTEM.md](PLATFORM_DESIGN_SYSTEM.md) | Tokens e componentes compartilhados |
| [CANONICAL_VISUAL_COMPONENT_CATALOG.md](CANONICAL_VISUAL_COMPONENT_CATALOG.md), [CANONICAL_GAME_CARD_SKELETON.md](CANONICAL_GAME_CARD_SKELETON.md), [VISUAL_PARITY_MATRIX.md](VISUAL_PARITY_MATRIX.md) | Referência visual (Copa = golden master) |
| [MIGRATION_BASELINE.md](MIGRATION_BASELINE.md) | Baseline de migrações do Supabase |
| [SECURE_USER_REPORTING.md](SECURE_USER_REPORTING.md), [USER_REPORT_REQUIREMENTS_TRACEABILITY_MATRIX.md](USER_REPORT_REQUIREMENTS_TRACEABILITY_MATRIX.md) | "Reportar problema" |

## Segurança

[SECURITY.md](SECURITY.md) e a pasta [security/](security/) (RLS, injeção, riscos). Lidos por
gates (`audit_security_docs_match_reality.mjs`): não mover sem atualizar o gate.

## Operação ao vivo (2026, arquivado)

| Doc | Para quê |
|---|---|
| [LIVE_DATA_INCIDENT_RUNBOOK.md](LIVE_DATA_INCIDENT_RUNBOOK.md) | Hero ao vivo sumiu: diagnóstico |
| [BROADCAST_OPERATIONS.md](BROADCAST_OPERATIONS.md) | "Onde assistir" |
| [BR2026_LIVE_STANDINGS.md](BR2026_LIVE_STANDINGS.md), [BR2026_PROJECTION_MODEL.md](BR2026_PROJECTION_MODEL.md) | Brasileirão 2026 |
| `CDB2026_*.md` | Copa do Brasil 2026: regras e modelo (herdados por 2027), runbook, dados, riscos, backup |

## Relatórios pontuais (história) — [archive/](archive/)

`archive/CDB2026_MODERNIZATION_REPORT_2026-08.md`, `archive/CDB2026_CODE_AUDIT_2026-08.md`,
`archive/CDB2026_RECEIPT_IDENTITY_INCIDENT_2026-08-16.md`, `archive/FASE2.2_CORRECAO_FINAL_REPORT.md`,
`archive/VISUAL_STANDARDIZATION_REPORT.md`. Os docs da Copa v4.0 marcados "HISTÓRICO" no topo
(`QA_CHECKLIST`, `BUGS_AND_FEEDBACK`, `REQUIREMENTS`, `PROJECT_CONTEXT`, `ROADMAP`) ficam onde estão.

## Subpastas

- [adr/](adr/): decisões de arquitetura
- [db-modernization/](db-modernization/): programa de modernização do banco (fases, fingerprints, certificações)
- [evidence/](evidence/): evidência gerada pela suíte (não editar à mão)
- [loterias/](loterias/): loterias (Powerball/Mega Millions; fora do escopo dos bolões de futebol)
- [sentinel/](sentinel/)
