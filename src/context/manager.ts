// ─────────────────────────────────────────────
// Dub — Context Manager
// ─────────────────────────────────────────────

import { config } from "../config";
import { countTokens, countMessageTokens } from "../tokens";
import { chatOnce } from "../client";
import { buildPrompt, getTokenStats } from "./prompt";
import { getPersonContext } from "../people/manager";
import {
  startConversation,
  saveMessage,
  endConversation as endConversationDb,
} from "../db/conversations";
import { summarizeConversation } from "../people/extract";
import { extractAndStoreFacts } from "../people/extract";
import type { Message, FileContext, Session } from "../types";

/**
 * The ContextManager maintains in-memory conversation state
 * and handles persistence, context windowing, and summarization.
 */
export class ContextManager {
  private session: Session;
  private summarizedMemory: string | null = null;

  constructor(sessionId: string = "default") {
    this.session = {
      id: sessionId,
      conversationId: null,
      personId: null,
      personName: null,
      messages: [],
      files: [],
    };
  }

  /** Get the current session state */
  getSession(): Readonly<Session> {
    return this.session;
  }

  /** Start a new conversation, optionally about a person */
  async startConversation(personId?: number | null, personName?: string | null): Promise<void> {
    this.session.personId = personId ?? null;
    this.session.personName = personName ?? null;
    this.session.messages = [];
    this.summarizedMemory = null;
    this.session.conversationId = await startConversation(personId);
  }

  /** Add a user message to the conversation */
  async addUserMessage(content: string): Promise<void> {
    const msg: Message = { role: "user", content };
    this.session.messages.push(msg);

    // Persist to DB
    if (this.session.conversationId) {
      await saveMessage(this.session.conversationId, "user", content);
    }
  }

  /** Add an assistant response to the conversation */
  async addAssistantMessage(content: string): Promise<number | null> {
    const msg: Message = { role: "assistant", content };
    this.session.messages.push(msg);

    // Persist to DB
    let msgId: number | null = null;
    if (this.session.conversationId) {
      msgId = await saveMessage(this.session.conversationId, "assistant", content);
    }

    // Check if we need to compact the history
    await this.maybeCompact();

    return msgId;
  }

  /**
   * Build the full prompt for the next Ollama call.
   * Assembles system prompt + person context + files + history.
   */
  async buildMessages(): Promise<Message[]> {
    let personCtx: string | null = null;

    if (this.session.personId) {
      personCtx = await getPersonContext(this.session.personId);
    }

    // If we have summarized memory, prepend it to history
    let history = [...this.session.messages];
    if (this.summarizedMemory) {
      history = [
        { role: "system", content: `Previous conversation context: ${this.summarizedMemory}` },
        ...history,
      ];
    }

    return buildPrompt(history, personCtx, this.session.files);
  }

  /**
   * Run fact extraction in the background (non-blocking).
   * Call this AFTER the response has been streamed to the user.
   */
  async extractFactsInBackground(lastMsgId?: number | null): Promise<void> {
    if (!this.session.personId || !this.session.personName) return;

    // Don't await — fire and forget
    extractAndStoreFacts(
      this.session.personName,
      this.session.personId,
      this.session.messages,
      lastMsgId
    ).catch((err) => {
      console.error("Background fact extraction error:", err);
    });
  }

  /** Load a file into the session context */
  addFile(file: FileContext): void {
    // Replace if same path already loaded
    this.session.files = this.session.files.filter((f) => f.path !== file.path);
    this.session.files.push(file);
  }

  /** Remove a loaded file */
  removeFile(path: string): void {
    this.session.files = this.session.files.filter((f) => f.path !== path);
  }

  /** Clear all loaded files */
  clearFiles(): void {
    this.session.files = [];
  }

  /** Get current token usage */
  async getTokenUsage(): Promise<{ total: number; remaining: number }> {
    const messages = await this.buildMessages();
    const stats = getTokenStats(messages);
    return { total: stats.total, remaining: stats.remaining };
  }

  /**
   * End the current conversation.
   * Generates a summary, stores it, and resets the session.
   */
  async endConversation(): Promise<void> {
    if (this.session.conversationId && this.session.messages.length > 0) {
      // Generate summary
      const summary = await summarizeConversation(
        this.session.messages,
        this.session.personName
      );

      await endConversationDb(this.session.conversationId, summary);
    }

    this.session.conversationId = null;
    this.session.personId = null;
    this.session.personName = null;
    this.session.messages = [];
    this.session.files = [];
    this.summarizedMemory = null;
  }

  /** Reset context without ending conversation in DB */
  reset(): void {
    this.session.messages = [];
    this.session.files = [];
    this.summarizedMemory = null;
  }

  /** Get conversation history as formatted text */
  getHistory(): string {
    return this.session.messages
      .map((m) => `[${m.role}] ${m.content}`)
      .join("\n\n");
  }

  /**
   * Compact the conversation if it exceeds 70% of the token budget.
   * Summarizes older messages and keeps recent ones.
   */
  private async maybeCompact(): Promise<void> {
    const currentTokens = countMessageTokens(this.session.messages);
    const threshold = config.maxContextTokens * 0.7;

    if (currentTokens <= threshold) return;

    // Keep the last 4 messages (2 exchanges), summarize the rest
    const keepCount = Math.min(4, this.session.messages.length);
    const toSummarize = this.session.messages.slice(0, -keepCount);
    const toKeep = this.session.messages.slice(-keepCount);

    if (toSummarize.length === 0) return;

    try {
      const summaryText = await chatOnce([
        {
          role: "system",
          content:
            "Summarize the following conversation in 2-3 concise sentences, preserving key information and decisions:",
        },
        {
          role: "user",
          content: toSummarize.map((m) => `${m.role}: ${m.content}`).join("\n"),
        },
      ], { temperature: 0.3 });

      this.summarizedMemory = this.summarizedMemory
        ? `${this.summarizedMemory}\n\n${summaryText}`
        : summaryText;

      this.session.messages = toKeep;
    } catch (err) {
      console.error("Context compaction failed:", err);
      // Fallback: just drop the oldest messages
      this.session.messages = toKeep;
    }
  }
}
