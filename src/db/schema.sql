-- ─────────────────────────────────────────────
-- Dub — Database Schema
-- ─────────────────────────────────────────────

-- People that Dub learns about
CREATE TABLE IF NOT EXISTS people (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  aliases       TEXT[] NOT NULL DEFAULT '{}',
  relationship  TEXT,
  notes         TEXT,
  first_seen    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata      JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_people_name ON people (LOWER(name));

-- Conversations (optionally linked to a person)
CREATE TABLE IF NOT EXISTS conversations (
  id          SERIAL PRIMARY KEY,
  person_id   INT REFERENCES people(id) ON DELETE SET NULL,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at    TIMESTAMPTZ,
  summary     TEXT
);

CREATE INDEX IF NOT EXISTS idx_conversations_person ON conversations (person_id);

-- Individual messages within a conversation
CREATE TABLE IF NOT EXISTS messages (
  id              SERIAL PRIMARY KEY,
  conversation_id INT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant')),
  content         TEXT NOT NULL,
  token_count     INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages (conversation_id, created_at);

-- Facts extracted about people from conversations
CREATE TABLE IF NOT EXISTS people_facts (
  id                SERIAL PRIMARY KEY,
  person_id         INT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  fact              TEXT NOT NULL,
  source_message_id INT REFERENCES messages(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_facts_person ON people_facts (person_id);

-- Files loaded into context (optional persistence)
CREATE TABLE IF NOT EXISTS files (
  id          SERIAL PRIMARY KEY,
  path        TEXT NOT NULL UNIQUE,
  content     TEXT NOT NULL,
  token_count INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
