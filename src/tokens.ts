// ─────────────────────────────────────────────
// Dub — Token Counter
// ─────────────────────────────────────────────

import { encode } from "gpt-tokenizer";
import type { Message } from "./types";

/**
 * Count tokens in a string.
 * Uses GPT tokenizer as a close approximation for llama token counts.
 */
export function countTokens(text: string): number {
  return encode(text).length;
}

/**
 * Count total tokens across an array of chat messages.
 * Adds ~4 tokens per message for role/formatting overhead.
 */
export function countMessageTokens(messages: Message[]): number {
  let total = 0;
  for (const msg of messages) {
    total += countTokens(msg.content) + 4; // role + formatting overhead
  }
  return total;
}
