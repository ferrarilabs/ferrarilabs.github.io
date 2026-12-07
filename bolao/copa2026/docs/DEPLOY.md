# Deploy — v4.0-clean

> **HISTÓRICO.** Este documento descreve o app da Copa do Mundo 2026 como era em v4.0-clean (2026-06) e não foi
> mantido depois disso. A Copa está arquivada desde 2026-07-19 e a plataforma hoje tem sete apps.
> Estado atual: `bolao/CLAUDE.md` e o índice `docs/bolao/README.md`; QA atual:
> `docs/bolao/QA_MASTER_CHECKLIST.md`. Deploy atual: merge em `main` com `npm run check` verde.

## Prerequisites

- GitHub repo `ferrarilabs.github.io` with GitHub Pages enabled on `main` branch.
- No build step. Just push HTML/CSS/JS files.

## Steps

1. Make sure only files under `bolao/` changed — never touch the repo root site.
2. Commit:
   ```
   git add bolao/
   git commit -m "Release bolao v4.0-clean"
   git push
   ```
3. GitHub Pages deploys automatically (usually < 2 min).
4. Open https://ferrarilabs.github.io/bolao/ and run the QA checklist.

## Rollback

```
git revert HEAD
git push
```

Or revert to a specific commit:

```
git checkout <previous-commit> -- bolao/
git commit -m "Revert bolao to previous version"
git push
```

## Local preview

```
python3 -m http.server 8080
```

Open http://localhost:8080/bolao/

## What NOT to deploy

- Never push `.env` files, API keys, or service role keys.
- Never push the admin password in plain text.
- The `adminPasswordHash` in `config.js` is safe to push (it's a public one-way hash).
