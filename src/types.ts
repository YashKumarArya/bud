// ─────────────────────────────────────────────
// Dub — Type Definitions
// ─────────────────────────────────────────────

/** Ollama /api/chat message format */
export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Ollama /api/chat request body */
export interface OllamaChatRequest {
  model: string;
  messages: Message[];
  stream?: boolean;
  keep_alive?: string;
  options?: {
    temperature?: number;
    top_p?: number;
    num_predict?: number;
    num_ctx?: number;
  };
}

/** Ollama /api/chat streamed response chunk */
export interface OllamaChatChunk {
  model: string;
  created_at: string;
  message: Message;
  done: boolean;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
  eval_duration?: number;
}

/** Ollama /api/generate request body */
export interface OllamaGenerateRequest {
  model: string;
  prompt: string;
  system?: string;
  stream?: boolean;
  keep_alive?: string;
  options?: {
    temperature?: number;
    top_p?: number;
    num_predict?: number;
    num_ctx?: number;
  };
}

/** Ollama /api/generate streamed response chunk */
export interface OllamaGenerateChunk {
  model: string;
  created_at: string;
  response: string;
  done: boolean;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
  eval_duration?: number;
}

/** Person stored in database */
export interface Person {
  id: number;
  name: string;
  aliases: string[];
  relationship: string | null;
  notes: string | null;
  first_seen: Date;
  last_seen: Date;
  metadata: Record<string, unknown>;
}

/** Fact learned about a person */
export interface PersonFact {
  id: number;
  person_id: number;
  fact: string;
  source_message_id: number | null;
  created_at: Date;
}

/** Conversation record */
export interface Conversation {
  id: number;
  person_id: number | null;
  started_at: Date;
  ended_at: Date | null;
  summary: string | null;
}

/** Stored message */
export interface StoredMessage {
  id: number;
  conversation_id: number;
  role: "system" | "user" | "assistant";
  content: string;
  token_count: number;
  created_at: Date;
}

/** File loaded into context */
export interface FileContext {
  path: string;
  content: string;
  tokenCount: number;
}

/** App configuration */
export interface DubConfig {
  ollamaUrl: string;
  model: string;
  keepAlive: string;
  databaseUrl: string;
  port: number;
  maxContextTokens: number;
}

/** Active session state (in-memory) */
export interface Session {
  id: string;
  conversationId: number | null;
  personId: number | null;
  personName: string | null;
  messages: Message[];
  files: FileContext[];
}
