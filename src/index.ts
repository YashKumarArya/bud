// ─────────────────────────────────────────────
// Dub — Public API Exports
// ─────────────────────────────────────────────

// Core client
export { streamChat, streamGenerate, chatOnce, checkOllamaHealth } from "./client";

// Context management
export { ContextManager } from "./context/manager";
export { buildPrompt, getTokenStats } from "./context/prompt";
export { loadFile, loadDirectory, formatFileContext } from "./context/files";

// People
export {
  findPerson,
  findOrCreatePerson,
  listPeople,
  getPersonContext,
  addFact,
  getPersonFacts,
  deletePerson,
  updateRelationship,
  updateNotes,
  addAlias,
} from "./people/manager";
export { extractAndStoreFacts, summarizeConversation } from "./people/extract";

// Database
export { getDb, migrate, closeDb } from "./db/client";
export {
  startConversation,
  saveMessage,
  endConversation,
  getConversationMessages,
  getRecentConversations,
  searchMessages,
} from "./db/conversations";

// Tokens
export { countTokens, countMessageTokens } from "./tokens";

// Config
export { config, SYSTEM_PROMPT } from "./config";

// Types
export type {
  Message,
  OllamaChatRequest,
  OllamaChatChunk,
  OllamaGenerateRequest,
  OllamaGenerateChunk,
  Person,
  PersonFact,
  Conversation,
  StoredMessage,
  FileContext,
  DubConfig,
  Session,
} from "./types";
