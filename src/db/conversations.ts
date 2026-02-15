// ─────────────────────────────────────────────
// Dub — Conversation Persistence
// ─────────────────────────────────────────────

import { getDb } from "./client";
import { countTokens } from "../tokens";
import type { Conversation, StoredMessage } from "../types";

/**
 * Start a new conversation, optionally linked to a person.
 */
export async function startConversation(personId?: number | null): Promise<number> {
  const db = getDb();
  const [row] = await db`
    INSERT INTO conversations (person_id)
    VALUES (${personId ?? null})
    RETURNING id
  `;
  return row!.id;
}

/**
 * Save a message to a conversation.
 */
export async function saveMessage(
  conversationId: number,
  role: "system" | "user" | "assistant",
  content: string
): Promise<number> {
  const db = getDb();
  const tokenCount = countTokens(content);
  const [row] = await db`
    INSERT INTO messages (conversation_id, role, content, token_count)
    VALUES (${conversationId}, ${role}, ${content}, ${tokenCount})
    RETURNING id
  `;
  return row!.id;
}

/**
 * End a conversation and store its summary.
 */
export async function endConversation(
  conversationId: number,
  summary: string | null = null
): Promise<void> {
  const db = getDb();
  await db`
    UPDATE conversations
    SET ended_at = NOW(), summary = ${summary}
    WHERE id = ${conversationId}
  `;
}

/**
 * Get all messages for a conversation, ordered by time.
 */
export async function getConversationMessages(
  conversationId: number
): Promise<StoredMessage[]> {
  const db = getDb();
  const rows = await db`
    SELECT id, conversation_id, role, content, token_count, created_at
    FROM messages
    WHERE conversation_id = ${conversationId}
    ORDER BY created_at ASC
  `;
  return rows as unknown as StoredMessage[];
}

/**
 * Get recent conversations, optionally filtered by person.
 */
export async function getRecentConversations(
  personId?: number | null,
  limit: number = 10
): Promise<Conversation[]> {
  const db = getDb();

  if (personId) {
    const rows = await db`
      SELECT id, person_id, started_at, ended_at, summary
      FROM conversations
      WHERE person_id = ${personId}
      ORDER BY started_at DESC
      LIMIT ${limit}
    `;
    return rows as unknown as Conversation[];
  }

  const rows = await db`
    SELECT id, person_id, started_at, ended_at, summary
    FROM conversations
    ORDER BY started_at DESC
    LIMIT ${limit}
  `;
  return rows as unknown as Conversation[];
}

/**
 * Search messages by content (full-text search).
 */
export async function searchMessages(
  query: string,
  limit: number = 20
): Promise<StoredMessage[]> {
  const db = getDb();
  const rows = await db`
    SELECT id, conversation_id, role, content, token_count, created_at
    FROM messages
    WHERE content ILIKE ${"%" + query + "%"}
    ORDER BY created_at DESC
    LIMIT ${limit}
  `;
  return rows as unknown as StoredMessage[];
}

/**
 * Get the last conversation summary for a person (for context injection).
 */
export async function getLastConversationSummary(
  personId: number
): Promise<string | null> {
  const db = getDb();
  const [row] = await db`
    SELECT summary
    FROM conversations
    WHERE person_id = ${personId} AND summary IS NOT NULL
    ORDER BY ended_at DESC NULLS LAST
    LIMIT 1
  `;
  return row?.summary ?? null;
}
