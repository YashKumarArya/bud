// ─────────────────────────────────────────────
// Dub — Ollama Streaming Client
// ─────────────────────────────────────────────

import { config } from "./config";
import type {
  Message,
  OllamaChatRequest,
  OllamaChatChunk,
  OllamaGenerateRequest,
  OllamaGenerateChunk,
} from "./types";

/**
 * Stream a chat completion from Ollama.
 * Yields individual tokens as they arrive.
 *
 * @param messages - The conversation messages
 * @param options  - Override model, temperature, etc.
 * @param signal   - AbortSignal for cancellation
 */
export async function* streamChat(
  messages: Message[],
  options?: Partial<OllamaChatRequest["options"]>,
  signal?: AbortSignal
): AsyncGenerator<string, string, undefined> {
  const body: OllamaChatRequest = {
    model: config.model,
    messages,
    stream: true,
    keep_alive: config.keepAlive,
    options: {
      num_ctx: config.maxContextTokens,
      ...options,
    },
  };

  const res = await fetch(`${config.ollamaUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "unknown error");
    throw new Error(`Ollama /api/chat failed (${res.status}): ${text}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let fullResponse = "";
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // NDJSON: split on newlines
      const lines = buffer.split("\n");
      // Keep the last partial line in the buffer
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;

        try {
          const chunk: OllamaChatChunk = JSON.parse(line);

          if (chunk.message?.content) {
            yield chunk.message.content;
            fullResponse += chunk.message.content;
          }

          if (chunk.done) {
            return fullResponse;
          }
        } catch {
          // Skip malformed JSON lines
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullResponse;
}

/**
 * Stream a raw generation from Ollama.
 * Yields individual tokens.
 *
 * @param prompt  - The prompt string
 * @param system  - Optional system prompt
 * @param signal  - AbortSignal for cancellation
 */
export async function* streamGenerate(
  prompt: string,
  system?: string,
  signal?: AbortSignal
): AsyncGenerator<string, string, undefined> {
  const body: OllamaGenerateRequest = {
    model: config.model,
    prompt,
    system,
    stream: true,
    keep_alive: config.keepAlive,
    options: {
      num_ctx: config.maxContextTokens,
    },
  };

  const res = await fetch(`${config.ollamaUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "unknown error");
    throw new Error(`Ollama /api/generate failed (${res.status}): ${text}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let fullResponse = "";
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;

        try {
          const chunk: OllamaGenerateChunk = JSON.parse(line);

          if (chunk.response) {
            yield chunk.response;
            fullResponse += chunk.response;
          }

          if (chunk.done) {
            return fullResponse;
          }
        } catch {
          // Skip malformed JSON lines
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullResponse;
}

/**
 * Non-streaming chat call for internal use (summarization, fact extraction).
 * Returns the full response at once.
 */
export async function chatOnce(
  messages: Message[],
  options?: Partial<OllamaChatRequest["options"]>
): Promise<string> {
  const body: OllamaChatRequest = {
    model: config.model,
    messages,
    stream: false,
    keep_alive: config.keepAlive,
    options: {
      num_ctx: config.maxContextTokens,
      ...options,
    },
  };

  const res = await fetch(`${config.ollamaUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "unknown error");
    throw new Error(`Ollama /api/chat failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as OllamaChatChunk;
  return data.message?.content ?? "";
}

/**
 * Check if Ollama is reachable.
 */
export async function checkOllamaHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${config.ollamaUrl}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
