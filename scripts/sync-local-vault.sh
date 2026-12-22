#!/usr/bin/env bash
set -euo pipefail

VAULT_DIR="${1:-/Users/stvzhg/Documents/Projects/Personal Knowledge Base}"
STAGE_DIR="${2:-/tmp/memory-palace-content}"

if [ ! -d "$VAULT_DIR" ]; then
  echo "Vault directory not found: $VAULT_DIR" >&2
  exit 1
fi

mkdir -p "$STAGE_DIR"
rsync -a --delete \
  --exclude='.git/' \
  --exclude='.obsidian/' \
  --exclude='.github/' \
  --exclude='.DS_Store' \
  --exclude='.gitkeep' \
  "$VAULT_DIR/" "$STAGE_DIR/"

if [ -f "$STAGE_DIR/Home.md" ] && [ ! -f "$STAGE_DIR/index.md" ]; then
  mv "$STAGE_DIR/Home.md" "$STAGE_DIR/index.md"
fi

echo "Staged vault from $VAULT_DIR into $STAGE_DIR"
