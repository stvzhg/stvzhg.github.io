# Memory Palace (`memory.stvzhg.app`)

Quartz v4 static site for publishing public notes (`publish: true`) from the private Obsidian vault (`stvzhg/memory-palace`) to GitHub Pages.

## Bilingual Translation (Local NMT — CTranslate2 + NLLB-200)

The site builds a static bilingual tree with **English at `/`** and **Simplified Chinese at `/zh/`**, connected by a `LanguageSwitcher` (`EN` / `中文`) button.

- **Local translation (runs offline on your Mac, no cloud API, no LLM)**:
  ```bash
  npm run translate
  ```
  This uses `.venv-nmt` (`ctranslate2` + `winstxnhdw/nllb-200-distilled-1.3B-ct2-int8`) to translate only new or modified Markdown prose segments across `publish: true` notes (preserving YAML frontmatter, `[[Wikilinks]]`, `![[Embeds]]`, code blocks, URLs, and LaTeX) and updates `translations/cache.json`.
- **Manual polish**: Add any custom phrase overrides to `translations/overrides.json` (`en->zh` or `zh->en`), which always take precedence over NMT cache output.
- **CI speed**: GitHub Actions runs `scripts/build_bilingual_content.py` (pure Python stdlib, <0.2s) using the committed `translations/cache.json` and `translations/overrides.json`—no ML model download required in CI.

## Local Preview

```bash
npm run preview
```

This builds the bilingual content tree into `/tmp/memory-palace-content` (outside this public repo) and serves Quartz v4 locally.

## Deployment Architecture

1. **Private Vault (`stvzhg/memory-palace`)**: Stores all notes. Only notes with `publish: true` in YAML frontmatter are built by Quartz (`Plugin.ExplicitPublish()`).
2. **Site Repo (`stvzhg/stvzhg.github.io`)**: `.github/workflows/deploy.yml` checks out `stvzhg/memory-palace` into `content/`, runs `npx quartz build`, writes `public/CNAME` (`memory.stvzhg.app`), and deploys to GitHub Pages.
3. **Auto-trigger**: Pushing to `stvzhg/memory-palace` (`main`) triggers `.github/workflows/trigger-publish.yml`, which dispatches `vault-updated` to rebuild this site.

## Required GitHub Secrets (One-Time Setup)

- In **`stvzhg/stvzhg.github.io`** → Settings → Secrets → Actions:
  - `VAULT_READ_TOKEN`: Fine-grained PAT with **Contents: Read-only** on `stvzhg/memory-palace`.
- In **`stvzhg/memory-palace`** → Settings → Secrets → Actions:
  - `PUBLISH_DISPATCH_TOKEN`: Fine-grained PAT with **Contents: Read and write** on `stvzhg/stvzhg.github.io` (for triggering `repository_dispatch`).

## Cloudflare DNS (`memory.stvzhg.app`)

- Type: `CNAME` | Name: `memory` | Target: `stvzhg.github.io` | Proxy: **DNS only** (grey cloud) while GitHub Provisions HTTPS, then enable **Enforce HTTPS** in GitHub Pages settings and set Cloudflare SSL/TLS to **Full (Strict)**.
