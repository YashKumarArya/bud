# Dub — Personal AI Advisor

Dub is a personal AI advisor powered by Ollama that remembers the people you interact with. It stores details, facts, and conversation history in Postgres so it can help you in real-time during conversations.

## Prerequisites

- [Bun](https://bun.sh) runtime
- [Ollama](https://ollama.ai) running locally with a model pulled
- [Docker](https://docker.com) (for Postgres)

## Quick Start

```bash
# 1. Start Postgres
bun run db:up

# 2. Install dependencies
bun install

# 3. Pull an Ollama model (if you haven't)
ollama pull llama3.1:8b-instruct-q4_0

# 4. Start the CLI
bun run dev
```

## Usage Modes

```bash
bun run dev        # Interactive CLI (REPL)
bun run serve      # HTTP API server on :3000
bun run dev:all    # Both CLI + API server
```

## CLI Commands

| Command           | Description                              |
| ----------------- | ---------------------------------------- |
| `/talk <name>`    | Start talking about/with a person        |
| `/who <name>`     | Show what Dub knows about someone        |
| `/people`         | List all known people                    |
| `/forget <name>`  | Remove a person's data                   |
| `/load <file>`    | Load a file into context                 |
| `/unload <file>`  | Remove a file from context               |
| `/files`          | Show loaded files                        |
| `/history`        | Show current conversation                |
| `/tokens`         | Show token usage                         |
| `/clear`          | Reset current context                    |
| `/new`            | Start a fresh conversation               |
| `/help`           | Show help                                |
| `/exit`           | Exit Dub                                 |

## API Endpoints

| Method | Path               | Description                    |
| ------ | ------------------ | ------------------------------ |
| POST   | `/chat`            | Send message (SSE stream)      |
| POST   | `/chat/start`      | Start conversation             |
| POST   | `/chat/end`        | End conversation               |
| GET    | `/people`          | List known people              |
| GET    | `/people/:name`    | Get person details + facts     |
| POST   | `/people`          | Create/find person             |
| POST   | `/context/file`    | Load file into context         |
| GET    | `/context`         | View context state             |
| DELETE | `/context`         | Clear context                  |
| GET    | `/conversations`   | List past conversations        |
| GET    | `/health`          | Health check                   |

## Architecture

```
src/
├── types.ts              # Type definitions
├── config.ts             # Configuration + system prompt
├── tokens.ts             # Token counting
├── client.ts             # Ollama streaming client (raw fetch)
├── db/
│   ├── schema.sql        # Postgres schema
│   ├── client.ts         # Database connection + migrations
│   └── conversations.ts  # Conversation persistence
├── people/
│   ├── manager.ts        # People CRUD + context building
│   └── extract.ts        # Fact extraction + summarization
├── context/
│   ├── manager.ts        # Context window management
│   ├── files.ts          # File ingestion for RAG
│   └── prompt.ts         # Prompt assembly + token budgeting
├── cli.ts                # Interactive REPL
├── server.ts             # HTTP API (Bun.serve + SSE)
├── main.ts               # Entry point
└── index.ts              # Library exports
```

## Configuration

Copy `.env` and adjust:

```env
OLLAMA_URL=http://127.0.0.1:11434
MODEL=llama3.1:8b-instruct-q4_0
KEEP_ALIVE=10m
DATABASE_URL=postgres://yashkumar@localhost:5432/dub
PORT=3000
MAX_CONTEXT_TOKENS=8192
```

## Deploy Options

### Option 1: GitHub Codespaces (Easiest)

The repo includes a `.devcontainer` config. Just:

1. Push this repo to GitHub
2. Go to the repo → Click **Code** → **Codespaces** → **Create codespace**
3. Wait for it to build (installs Bun, Postgres, Ollama, pulls the model)
4. Run `bun run dev` in the terminal

> **Note:** Free GitHub accounts get 60 hours/month of Codespaces. Use a 4-core machine for decent Ollama performance.

### Option 2: VPS (DigitalOcean, Hetzner, etc.)

For best Ollama performance, get a VPS with **8GB+ RAM** (Hetzner CX31 ~$7/mo is great).

```bash
# 1. Clone the repo
git clone <your-repo-url> && cd bud

# 2. Start everything (Postgres + Ollama + Dub API)
docker compose up -d

# 3. Pull the model (first time only, ~4.5GB)
./scripts/setup.sh

# 4. Test
curl http://localhost:3000/health
```

To use the CLI on a VPS:
```bash
docker compose exec app bun run src/main.ts
```

### Option 3: GPU Cloud (Fastest)

For serious speed, use a GPU instance (Lambda Labs, RunPod, vast.ai):

1. Get a machine with an NVIDIA GPU
2. Uncomment the GPU section in `docker-compose.yml`
3. `docker compose up -d && ./scripts/setup.sh`

Ollama will run 10-50x faster on GPU vs CPU.

## How It Works

1. **Context Management** — Maintains a sliding window of conversation history within the model's token limit. When the context gets too large, older messages are summarized and compressed.

2. **People Memory** — When you `/talk` about someone, Dub loads everything it knows about them into context. After each conversation, it automatically extracts new facts (non-blocking) and stores them in Postgres.

3. **Streaming** — Uses raw `fetch` with NDJSON parsing for maximum streaming speed. Tokens appear in real-time as Ollama generates them.

4. **RAG** — Load files with `/load` and Dub will include their content in the prompt context, chunked to fit the token budget.
