#!/bin/bash
# ─────────────────────────────────────────────
# Dub — Post-deploy setup script
# Run after docker compose up to pull the model
# ─────────────────────────────────────────────

set -e

echo "⏳ Waiting for Ollama to be ready..."
until curl -s http://localhost:11434/api/tags > /dev/null 2>&1; do
  sleep 2
done

echo "📦 Pulling llama3.1:8b-instruct-q4_0 (this may take a few minutes)..."
docker compose exec ollama ollama pull llama3.1:8b-instruct-q4_0

echo "✓ Setup complete! Dub API is running on http://localhost:3000"
echo "  Test it: curl http://localhost:3000/health"
