#!/bin/sh
# Prepares a fresh git worktree (branch or lander) for Epoch. Safe to repeat.
export PATH="$HOME/.local/bin:$PATH"

(cd backend && uv sync --frozen)
(cd frontend && npm ci --prefer-offline --no-audit --no-fund)

# .env: reuse the source checkout's, else make one with a fresh key.
if [ ! -f .env ]; then
  if [ -f "$ULTIMATE_SOURCE/.env" ]; then
    cp "$ULTIMATE_SOURCE/.env" .env
  else
    printf 'SECRET_KEY=%s\n' "$(python3 -c 'import secrets; print(secrets.token_urlsafe(50))')" > .env
  fi
fi
