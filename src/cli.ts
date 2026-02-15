// ─────────────────────────────────────────────
// Dub — Interactive CLI (REPL)
// ─────────────────────────────────────────────

import * as readline from "readline";
import chalk from "chalk";
import { streamChat, checkOllamaHealth } from "./client";
import { ContextManager } from "./context/manager";
import { loadFile } from "./context/files";
import {
  findOrCreatePerson,
  listPeople,
  getPersonContext,
  deletePerson,
  findPerson,
} from "./people/manager";

const COMMANDS: Record<string, string> = {
  "/talk <name>": "Start a conversation about/with a person",
  "/who <name>":  "Show what Dub knows about someone",
  "/people":      "List all known people",
  "/forget <name>": "Remove a person's data",
  "/load <file>": "Load a file into context",
  "/unload <file>": "Remove a file from context",
  "/files":       "Show loaded files",
  "/history":     "Show current conversation",
  "/tokens":      "Show token usage",
  "/clear":       "Reset current context",
  "/new":         "Start a fresh conversation",
  "/help":        "Show this help",
  "/exit":        "Exit Dub",
};

export async function startCli(): Promise<void> {
  const ctx = new ContextManager("cli");

  // Health check
  const ollamaOk = await checkOllamaHealth();
  if (!ollamaOk) {
    console.log(chalk.red("✗ Cannot reach Ollama. Is it running?"));
    console.log(chalk.dim("  Start it with: ollama serve"));
    process.exit(1);
  }

  // Start a default conversation
  await ctx.startConversation();

  console.log(chalk.bold.cyan("\n  ╔═══════════════════════════════════╗"));
  console.log(chalk.bold.cyan("  ║        🎙️  Dub — Your Advisor     ║"));
  console.log(chalk.bold.cyan("  ╚═══════════════════════════════════╝\n"));
  console.log(chalk.dim("  Type a message or /help for commands\n"));

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: chalk.green("you → "),
  });

  let abortController: AbortController | null = null;

  // Handle Ctrl+C during streaming
  process.on("SIGINT", () => {
    if (abortController) {
      abortController.abort();
      abortController = null;
      console.log(chalk.dim("\n[interrupted]"));
      rl.prompt();
    } else {
      console.log(chalk.dim("\n[use /exit to quit]"));
      rl.prompt();
    }
  });

  rl.prompt();

  rl.on("line", async (input: string) => {
    const trimmed = input.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }

    // ─── Handle Commands ───
    if (trimmed.startsWith("/")) {
      await handleCommand(trimmed, ctx, rl);
      return;
    }

    // ─── Chat with Dub ───
    try {
      await ctx.addUserMessage(trimmed);

      const messages = await ctx.buildMessages();

      abortController = new AbortController();

      process.stdout.write(chalk.blue("\ndub → "));

      let fullResponse = "";
      const stream = streamChat(messages, undefined, abortController.signal);

      for await (const token of stream) {
        process.stdout.write(token);
        fullResponse += token;
      }

      process.stdout.write("\n\n");
      abortController = null;

      // Store the response
      const msgId = await ctx.addAssistantMessage(fullResponse);

      // Extract facts in background (non-blocking)
      ctx.extractFactsInBackground(msgId);

      // Show token usage
      const usage = await ctx.getTokenUsage();
      console.log(
        chalk.dim(`  [${usage.total}/${usage.total + usage.remaining} tokens used]\n`)
      );
    } catch (err: any) {
      if (err.name === "AbortError") {
        // User cancelled — already handled
      } else {
        console.error(chalk.red(`\n✗ Error: ${err.message}\n`));
      }
      abortController = null;
    }

    rl.prompt();
  });

  rl.on("close", async () => {
    console.log(chalk.dim("\n\nEnding conversation..."));
    await ctx.endConversation();
    console.log(chalk.cyan("Bye! 👋\n"));
    process.exit(0);
  });
}

/**
 * Handle slash commands.
 */
async function handleCommand(
  input: string,
  ctx: ContextManager,
  rl: readline.Interface
): Promise<void> {
  const parts = input.split(/\s+/);
  const cmd = (parts[0] ?? "").toLowerCase();
  const arg = parts.slice(1).join(" ").trim();

  switch (cmd) {
    case "/talk": {
      if (!arg) {
        console.log(chalk.yellow("Usage: /talk <person name>"));
        break;
      }
      const person = await findOrCreatePerson(arg);
      await ctx.endConversation();
      await ctx.startConversation(person.id, person.name);
      console.log(chalk.cyan(`\n  Now talking about ${chalk.bold(person.name)}`));

      const personCtx = await getPersonContext(person.id);
      if (personCtx && personCtx.includes("Known facts")) {
        console.log(chalk.dim(`  ${personCtx.split("\n").join("\n  ")}`));
      } else {
        console.log(chalk.dim("  (No info yet — I'll learn as we talk)"));
      }
      console.log();
      break;
    }

    case "/who": {
      if (!arg) {
        console.log(chalk.yellow("Usage: /who <person name>"));
        break;
      }
      const person = await findPerson(arg);
      if (!person) {
        console.log(chalk.dim(`  I don't know anyone named "${arg}"`));
      } else {
        const info = await getPersonContext(person.id);
        console.log(chalk.cyan(`\n  ${info || "No details yet."}\n`));
      }
      break;
    }

    case "/people": {
      const people = await listPeople();
      if (people.length === 0) {
        console.log(chalk.dim("  No people tracked yet. Use /talk <name> to start."));
      } else {
        console.log(chalk.cyan("\n  Known People:"));
        for (const p of people) {
          const rel = p.relationship ? ` (${p.relationship})` : "";
          console.log(chalk.white(`    • ${p.name}${chalk.dim(rel)}`));
        }
        console.log();
      }
      break;
    }

    case "/forget": {
      if (!arg) {
        console.log(chalk.yellow("Usage: /forget <person name>"));
        break;
      }
      const person = await findPerson(arg);
      if (!person) {
        console.log(chalk.dim(`  I don't know anyone named "${arg}"`));
      } else {
        await deletePerson(person.id);
        console.log(chalk.red(`  Forgot everything about ${person.name}`));
      }
      break;
    }

    case "/load": {
      if (!arg) {
        console.log(chalk.yellow("Usage: /load <file path>"));
        break;
      }
      try {
        const file = loadFile(arg);
        ctx.addFile(file);
        console.log(
          chalk.green(`  ✓ Loaded ${file.path} (${file.tokenCount} tokens)`)
        );
      } catch (err: any) {
        console.log(chalk.red(`  ✗ ${err.message}`));
      }
      break;
    }

    case "/unload": {
      if (!arg) {
        console.log(chalk.yellow("Usage: /unload <file path>"));
        break;
      }
      ctx.removeFile(arg);
      console.log(chalk.dim(`  Unloaded ${arg}`));
      break;
    }

    case "/files": {
      const session = ctx.getSession();
      if (session.files.length === 0) {
        console.log(chalk.dim("  No files loaded. Use /load <file> to add one."));
      } else {
        console.log(chalk.cyan("\n  Loaded Files:"));
        for (const f of session.files) {
          console.log(chalk.white(`    • ${f.path} (${f.tokenCount} tokens)`));
        }
        console.log();
      }
      break;
    }

    case "/history": {
      const history = ctx.getHistory();
      if (!history) {
        console.log(chalk.dim("  No messages yet."));
      } else {
        console.log(chalk.dim("\n" + history + "\n"));
      }
      break;
    }

    case "/tokens": {
      const usage = await ctx.getTokenUsage();
      const pct = Math.round((usage.total / (usage.total + usage.remaining)) * 100);
      const bar = "█".repeat(Math.round(pct / 5)) + "░".repeat(20 - Math.round(pct / 5));
      console.log(
        chalk.cyan(`\n  Token Usage: ${usage.total} / ${usage.total + usage.remaining}`)
      );
      console.log(chalk.cyan(`  [${bar}] ${pct}%`));
      console.log(chalk.dim(`  ${usage.remaining} tokens remaining\n`));
      break;
    }

    case "/clear": {
      ctx.reset();
      console.log(chalk.dim("  Context cleared."));
      break;
    }

    case "/new": {
      await ctx.endConversation();
      await ctx.startConversation();
      console.log(chalk.cyan("  Fresh conversation started.\n"));
      break;
    }

    case "/help": {
      console.log(chalk.cyan("\n  Commands:"));
      for (const [cmd, desc] of Object.entries(COMMANDS)) {
        console.log(chalk.white(`    ${cmd.padEnd(18)} ${chalk.dim(desc)}`));
      }
      console.log();
      break;
    }

    case "/exit":
    case "/quit": {
      rl.close();
      return;
    }

    default: {
      console.log(chalk.yellow(`  Unknown command: ${cmd}. Type /help for commands.`));
    }
  }

  rl.prompt();
}
