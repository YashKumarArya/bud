// ─────────────────────────────────────────────
// Dub — Prompt Builder
// ─────────────────────────────────────────────

import { SYSTEM_PROMPT, config } from "../config";
import { countTokens, countMessageTokens } from "../tokens";
import { formatFileContext } from "./files";
import type { Message, FileContext } from "../types";

/** Token budget allocation ratios */
const BUDGET = {
  systemPrompt: 0.10,   // 10% for system prompt + personality
  personContext: 0.15,   // 15% for person details + facts
  fileContext: 0.15,     // 15% for loaded files
  history: 0.45,         // 45% for conversation history
  responseHeadroom: 0.15 // 15% reserved for model's response
};

/**
 * Build the final messages array for an Ollama /api/chat call.
 * Assembles context from multiple sources within the token budget.
 *
 * @param history       - Current conversation messages (user + assistant turns)
 * @param personContext - Context string about the person (from getPersonContext)
 * @param files         - Loaded file contexts
 * @param maxTokens     - Total token budget (from config)
 */
export function buildPrompt(
  history: Message[],
  personContext: string | null = null,
  files: FileContext[] = [],
  maxTokens: number = config.maxContextTokens
): Message[] {
  const result: Message[] = [];
  const responseReserve = Math.floor(maxTokens * BUDGET.responseHeadroom);
  const usableTokens = maxTokens - responseReserve;

  // 1. System prompt (always included)
  let systemContent = SYSTEM_PROMPT;
  const systemBudget = Math.floor(usableTokens * BUDGET.systemPrompt);

  // 2. Person context (injected into system prompt)
  if (personContext) {
    const personBudget = Math.floor(usableTokens * BUDGET.personContext);
    const personTokens = countTokens(personContext);

    if (personTokens <= personBudget) {
      systemContent += "\n\n" + personContext;
    } else {
      // Truncate person context (keep the most important parts at the top)
      const truncated = personContext.substring(0, personBudget * 3); // rough char estimate
      systemContent += "\n\n" + truncated;
    }
  }

  // 3. File context (injected into system prompt)
  if (files.length > 0) {
    const fileBudget = Math.floor(usableTokens * BUDGET.fileContext);
    const fileContent = formatFileContext(files, fileBudget);
    if (fileContent) {
      systemContent += "\n\n" + fileContent;
    }
  }

  // Add the combined system message
  result.push({ role: "system", content: systemContent });

  // 4. Conversation history (sliding window from the end)
  const systemTokensUsed = countTokens(systemContent) + 4;
  const historyBudget = usableTokens - systemTokensUsed;

  if (historyBudget > 0 && history.length > 0) {
    const fittingMessages = fitMessagesInBudget(history, historyBudget);
    result.push(...fittingMessages);
  }

  return result;
}

/**
 * Select messages from history that fit within the token budget.
 * Uses a sliding window from the end (most recent messages first).
 * Always includes the very first message if it's a system/context message.
 */
function fitMessagesInBudget(
  messages: Message[],
  budget: number
): Message[] {
  if (messages.length === 0) return [];

  // Start from the end and work backwards
  const selected: Message[] = [];
  let tokensUsed = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    const msgTokens = countTokens(msg.content) + 4;

    if (tokensUsed + msgTokens > budget) break;

    selected.unshift(msg);
    tokensUsed += msgTokens;
  }

  return selected;
}

/**
 * Get the current token usage stats for a prompt.
 */
export function getTokenStats(
  messages: Message[]
): {
  total: number;
  system: number;
  history: number;
  remaining: number;
} {
  let system = 0;
  let history = 0;

  for (const msg of messages) {
    const tokens = countTokens(msg.content) + 4;
    if (msg.role === "system") {
      system += tokens;
    } else {
      history += tokens;
    }
  }

  const total = system + history;
  return {
    total,
    system,
    history,
    remaining: config.maxContextTokens - total,
  };
}
