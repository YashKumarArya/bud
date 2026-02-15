// ─────────────────────────────────────────────
// Dub — Fact Extraction (post-response)
// ─────────────────────────────────────────────

import { chatOnce } from "../client";
import { addFact } from "./manager";
import type { Message } from "../types";

/**
 * Extract personal facts from a conversation about a person.
 * This runs AFTER the main response is delivered (non-blocking).
 *
 * @param personName - Name of the person being discussed
 * @param personId   - Database ID of the person
 * @param messages   - Recent conversation messages to analyze
 * @param lastMsgId  - ID of the last stored message (for source tracking)
 */
export async function extractAndStoreFacts(
  personName: string,
  personId: number,
  messages: Message[],
  lastMsgId?: number | null
): Promise<string[]> {
  // Only analyze the last few messages (the recent exchange)
  const recentMessages = messages.slice(-6);

  const extractionPrompt: Message[] = [
    {
      role: "system",
      content: `You are a fact extraction assistant. Extract any NEW personal facts about "${personName}" from the conversation below. 

Rules:
- Only extract concrete, specific facts (e.g., "works at Google", "has 2 kids", "prefers tea over coffee")
- Do NOT extract opinions, guesses, or vague statements
- Do NOT extract facts about the user, only about "${personName}"
- Return a JSON array of strings, each being one fact
- If there are no new facts, return an empty array []
- Keep each fact concise (under 15 words)

Return ONLY valid JSON, no other text.`,
    },
    {
      role: "user",
      content: `Conversation:\n${recentMessages
        .map((m) => `${m.role}: ${m.content}`)
        .join("\n")}\n\nExtract facts about ${personName}:`,
    },
  ];

  try {
    const response = await chatOnce(extractionPrompt, { temperature: 0.1 });

    // Parse the JSON response
    const jsonMatch = response.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) return [];

    const facts: string[] = JSON.parse(jsonMatch[0]);
    const stored: string[] = [];

    for (const fact of facts) {
      if (typeof fact === "string" && fact.trim().length > 0) {
        const wasNew = await addFact(personId, fact.trim(), lastMsgId);
        if (wasNew) stored.push(fact.trim());
      }
    }

    return stored;
  } catch (err) {
    // Fact extraction is non-critical — don't crash the app
    console.error("Fact extraction failed:", err);
    return [];
  }
}

/**
 * Generate a summary of a conversation for storage.
 *
 * @param messages - All messages in the conversation
 * @param personName - Optional person name for context
 */
export async function summarizeConversation(
  messages: Message[],
  personName?: string | null
): Promise<string> {
  const personContext = personName
    ? ` The conversation involves ${personName}.`
    : "";

  const summaryPrompt: Message[] = [
    {
      role: "system",
      content: `Summarize the following conversation in 2-3 sentences. Focus on key topics discussed, decisions made, and any important information shared.${personContext} Be concise and factual.`,
    },
    {
      role: "user",
      content: messages
        .filter((m) => m.role !== "system")
        .map((m) => `${m.role}: ${m.content}`)
        .join("\n"),
    },
  ];

  try {
    return await chatOnce(summaryPrompt, { temperature: 0.3 });
  } catch {
    return "Summary generation failed.";
  }
}
