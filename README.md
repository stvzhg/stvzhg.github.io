# Memory Palace (`memory.stvzhg.app`)

Quartz v4 static site for publishing public notes (`publish: true`) from the private Obsidian vault (`stvzhg/memory-palace`) to GitHub Pages.

## Local Preview

```bash
npm run preview
```

This stages `/Users/stvzhg/Documents/Projects/Personal Knowledge Base` into `/tmp/memory-palace-content` (outside this public repo) and serves the Quartz v4 site locally using the vault's dedicated public `index.md` landing page.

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
