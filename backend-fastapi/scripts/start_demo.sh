#!/bin/sh
# Render start command for the public demo: migrate, seed (idempotent), serve.
set -e
python -m alembic upgrade head
python scripts/seed_demo.py
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-5002}"
