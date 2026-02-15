// ─────────────────────────────────────────────
// Dub — Configuration
// ─────────────────────────────────────────────

import type { DubConfig } from "./types";

function env(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export const config: DubConfig = {
  ollamaUrl: env("OLLAMA_URL", "http://127.0.0.1:11434"),
  model: env("MODEL", "llama3.1:8b-instruct-q4_0"),
  keepAlive: env("KEEP_ALIVE", "10m"),
  databaseUrl: env("DATABASE_URL", "postgres://postgres:dub@localhost:5432/dub"),
  port: parseInt(env("PORT", "3000"), 10),
  maxContextTokens: parseInt(env("MAX_CONTEXT_TOKENS", "8192"), 10),
};

/** System prompt that defines Dub's personality */
export const SYSTEM_PROMPT = `You are Dub, a highly intelligent personal AI advisor. You help your user navigate conversations, recall details about people they interact with, and provide real-time thoughtful advice.

Key behaviors:
- You remember details about people the user has talked about before
- You provide concise, actionable advice
- When given context about a person, you use it naturally without being creepy about it
- You think step by step when the question is complex
- You are direct and honest, never sycophantic
- When the user is in a live conversation with someone, you help them with quick, practical responses`;
