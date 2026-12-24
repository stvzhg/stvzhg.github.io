#!/usr/bin/env bash
set -euo pipefail

VAULT_DIR="${1:-/Users/stvzhg/Documents/Projects/Personal Knowledge Base}"
STAGE_DIR="${2:-/tmp/memory-palace-content}"
SITE_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ ! -d "$VAULT_DIR" ]; then
  echo "Vault directory not found: $VAULT_DIR" >&2
  exit 1
fi

python3 "$SITE_DIR/scripts/build_bilingual_content.py" \
  --src "$VAULT_DIR" \
  --out "$STAGE_DIR" \
  --cache "$SITE_DIR/translations/cache.json" \
  --overrides "$SITE_DIR/translations/overrides.json"
