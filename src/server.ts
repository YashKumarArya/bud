// ─────────────────────────────────────────────
// Dub — HTTP API Server (Bun.serve + SSE)
// ─────────────────────────────────────────────

import { config } from "./config";
import { streamChat, checkOllamaHealth } from "./client";
import { ContextManager } from "./context/manager";
import { loadFile } from "./context/files";
import {
  findOrCreatePerson,
  listPeople,
  getPersonContext,
  findPerson,
} from "./people/manager";
import { getRecentConversations } from "./db/conversations";

/** In-memory session store (keyed by session ID header) */
const sessions = new Map<string, ContextManager>();

function getOrCreateSession(sessionId: string): ContextManager {
  let ctx = sessions.get(sessionId);
  if (!ctx) {
    ctx = new ContextManager(sessionId);
    sessions.set(sessionId, ctx);
  }
  return ctx;
}

function getSessionId(req: Request): string {
  return req.headers.get("x-session-id") ?? "default";
}

function jsonResponse(data: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-session-id",
  };
}

export async function startServer(): Promise<void> {
  const ollamaOk = await checkOllamaHealth();
  if (!ollamaOk) {
    console.error("✗ Cannot reach Ollama. Is it running?");
    console.error("  Start it with: ollama serve");
  }

  const server = Bun.serve({
    port: config.port,
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      const path = url.pathname;

      // CORS preflight
      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }

      try {
        // ─── POST /chat ───
        if (path === "/chat" && req.method === "POST") {
          return handleChat(req);
        }

        // ─── POST /chat/start ───
        if (path === "/chat/start" && req.method === "POST") {
          return handleStartChat(req);
        }

        // ─── POST /chat/end ───
        if (path === "/chat/end" && req.method === "POST") {
          return handleEndChat(req);
        }

        // ─── GET /people ───
        if (path === "/people" && req.method === "GET") {
          const people = await listPeople();
          return jsonResponse({ people });
        }

        // ─── GET /people/:name ───
        if (path.startsWith("/people/") && req.method === "GET") {
          const name = decodeURIComponent(path.split("/people/")[1] ?? "");
          return handleGetPerson(name);
        }

        // ─── POST /people ───
        if (path === "/people" && req.method === "POST") {
          const body = await req.json() as { name: string };
          const person = await findOrCreatePerson(body.name);
          return jsonResponse({ person });
        }

        // ─── POST /context/file ───
        if (path === "/context/file" && req.method === "POST") {
          return handleLoadFile(req);
        }

        // ─── GET /context ───
        if (path === "/context" && req.method === "GET") {
          return handleGetContext(req);
        }

        // ─── DELETE /context ───
        if (path === "/context" && req.method === "DELETE") {
          const sessionId = getSessionId(req);
          const ctx = getOrCreateSession(sessionId);
          ctx.reset();
          return jsonResponse({ ok: true });
        }

        // ─── GET /conversations ───
        if (path === "/conversations" && req.method === "GET") {
          const personId = url.searchParams.get("person_id");
          const conversations = await getRecentConversations(
            personId ? parseInt(personId) : null
          );
          return jsonResponse({ conversations });
        }

        // ─── GET /health ───
        if (path === "/health" && req.method === "GET") {
          const ollama = await checkOllamaHealth();
          return jsonResponse({
            status: ollama ? "healthy" : "degraded",
            ollama,
            sessions: sessions.size,
          });
        }

        return jsonResponse({ error: "Not Found" }, 404);
      } catch (err: any) {
        console.error("Server error:", err);
        return jsonResponse({ error: err.message }, 500);
      }
    },
  });

  console.log(`✓ Dub API server running on http://localhost:${server.port}`);
  console.log(`  Endpoints:`);
  console.log(`    POST /chat          — Send message (SSE stream)`);
  console.log(`    POST /chat/start    — Start conversation`);
  console.log(`    POST /chat/end      — End conversation`);
  console.log(`    GET  /people        — List known people`);
  console.log(`    GET  /people/:name  — Get person details`);
  console.log(`    POST /people        — Create/find person`);
  console.log(`    POST /context/file  — Load file into context`);
  console.log(`    GET  /context       — View context state`);
  console.log(`    DELETE /context     — Clear context`);
  console.log(`    GET  /conversations — List conversations`);
  console.log(`    GET  /health        — Health check`);
}

/**
 * POST /chat — Send a message and receive a streamed SSE response.
 *
 * Body: { "message": "string", "person_id"?: number }
 * Headers: x-session-id (optional)
 *
 * Response: Server-Sent Events stream
 */
async function handleChat(req: Request): Promise<Response> {
  const body = await req.json() as { message: string; person_id?: number };
  const sessionId = getSessionId(req);
  const ctx = getOrCreateSession(sessionId);

  // Ensure conversation is started
  if (!ctx.getSession().conversationId) {
    await ctx.startConversation(body.person_id);
  }

  await ctx.addUserMessage(body.message);
  const messages = await ctx.buildMessages();

  // Create SSE stream
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let fullResponse = "";

      try {
        const gen = streamChat(messages);

        for await (const token of gen) {
          fullResponse += token;
          const data = JSON.stringify({ token, done: false });
          controller.enqueue(encoder.encode(`data: ${data}\n\n`));
        }

        // Store the response
        const msgId = await ctx.addAssistantMessage(fullResponse);

        // Background fact extraction
        ctx.extractFactsInBackground(msgId);

        // Get token usage
        const usage = await ctx.getTokenUsage();

        // Send done event
        const doneData = JSON.stringify({
          done: true,
          fullResponse,
          tokens: usage,
        });
        controller.enqueue(encoder.encode(`data: ${doneData}\n\n`));
      } catch (err: any) {
        const errData = JSON.stringify({ error: err.message, done: true });
        controller.enqueue(encoder.encode(`data: ${errData}\n\n`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/**
 * POST /chat/start — Start a new conversation.
 *
 * Body: { "person_name"?: string }
 */
async function handleStartChat(req: Request): Promise<Response> {
  const body = await req.json() as { person_name?: string };
  const sessionId = getSessionId(req);
  const ctx = getOrCreateSession(sessionId);

  // End any existing conversation
  await ctx.endConversation();

  let personId: number | null = null;
  let personName: string | null = null;

  if (body.person_name) {
    const person = await findOrCreatePerson(body.person_name);
    personId = person.id;
    personName = person.name;
  }

  await ctx.startConversation(personId, personName);

  return jsonResponse({
    ok: true,
    conversationId: ctx.getSession().conversationId,
    person: personName,
  });
}

/**
 * POST /chat/end — End the current conversation.
 */
async function handleEndChat(req: Request): Promise<Response> {
  const sessionId = getSessionId(req);
  const ctx = getOrCreateSession(sessionId);
  await ctx.endConversation();
  return jsonResponse({ ok: true });
}

/**
 * GET /people/:name — Get detailed info about a person.
 */
async function handleGetPerson(name: string): Promise<Response> {
  const person = await findPerson(name);
  if (!person) {
    return jsonResponse({ error: `Person "${name}" not found` }, 404);
  }

  const context = await getPersonContext(person.id);
  const conversations = await getRecentConversations(person.id, 5);

  return jsonResponse({ person, context, conversations });
}

/**
 * POST /context/file — Load a file into the session context.
 *
 * Body: { "path": "string" }
 */
async function handleLoadFile(req: Request): Promise<Response> {
  const body = await req.json() as { path: string };
  const sessionId = getSessionId(req);
  const ctx = getOrCreateSession(sessionId);

  try {
    const file = loadFile(body.path);
    ctx.addFile(file);
    return jsonResponse({
      ok: true,
      file: { path: file.path, tokenCount: file.tokenCount },
    });
  } catch (err: any) {
    return jsonResponse({ error: err.message }, 400);
  }
}

/**
 * GET /context — View current context state.
 */
async function handleGetContext(req: Request): Promise<Response> {
  const sessionId = getSessionId(req);
  const ctx = getOrCreateSession(sessionId);
  const session = ctx.getSession();
  const usage = await ctx.getTokenUsage();

  return jsonResponse({
    sessionId: session.id,
    conversationId: session.conversationId,
    person: session.personName,
    messageCount: session.messages.length,
    files: session.files.map((f) => ({ path: f.path, tokens: f.tokenCount })),
    tokens: usage,
  });
}
