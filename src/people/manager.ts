// ─────────────────────────────────────────────
// Dub — People Manager
// ─────────────────────────────────────────────

import { getDb } from "../db/client";
import { getLastConversationSummary } from "../db/conversations";
import type { Person, PersonFact } from "../types";

/**
 * Find a person by name (case-insensitive) or aliases.
 */
export async function findPerson(name: string): Promise<Person | null> {
  const db = getDb();
  const lower = name.toLowerCase();

  // Check exact name match first
  const [row] = await db`
    SELECT id, name, aliases, relationship, notes, first_seen, last_seen, metadata
    FROM people
    WHERE LOWER(name) = ${lower}
    LIMIT 1
  `;

  if (row) return row as unknown as Person;

  // Check aliases
  const [aliasRow] = await db`
    SELECT id, name, aliases, relationship, notes, first_seen, last_seen, metadata
    FROM people
    WHERE ${lower} = ANY(SELECT LOWER(unnest(aliases)))
    LIMIT 1
  `;

  return aliasRow ? (aliasRow as unknown as Person) : null;
}

/**
 * Find or create a person by name.
 * Returns the person record (existing or newly created).
 */
export async function findOrCreatePerson(name: string): Promise<Person> {
  const existing = await findPerson(name);
  if (existing) {
    // Update last_seen
    const db = getDb();
    await db`UPDATE people SET last_seen = NOW() WHERE id = ${existing.id}`;
    return existing;
  }

  const db = getDb();
  const [row] = await db`
    INSERT INTO people (name)
    VALUES (${name})
    RETURNING id, name, aliases, relationship, notes, first_seen, last_seen, metadata
  `;
  return row as unknown as Person;
}

/**
 * Update a person's relationship field.
 */
export async function updateRelationship(
  personId: number,
  relationship: string
): Promise<void> {
  const db = getDb();
  await db`
    UPDATE people SET relationship = ${relationship}
    WHERE id = ${personId}
  `;
}

/**
 * Update a person's notes.
 */
export async function updateNotes(
  personId: number,
  notes: string
): Promise<void> {
  const db = getDb();
  await db`
    UPDATE people SET notes = ${notes}
    WHERE id = ${personId}
  `;
}

/**
 * Add an alias for a person.
 */
export async function addAlias(
  personId: number,
  alias: string
): Promise<void> {
  const db = getDb();
  await db`
    UPDATE people
    SET aliases = array_append(aliases, ${alias})
    WHERE id = ${personId}
      AND NOT (${alias} = ANY(aliases))
  `;
}

/**
 * Add a fact about a person (deduplicates against existing facts).
 */
export async function addFact(
  personId: number,
  fact: string,
  sourceMessageId?: number | null
): Promise<boolean> {
  const db = getDb();

  // Check for duplicate (case-insensitive substring match)
  const [existing] = await db`
    SELECT id FROM people_facts
    WHERE person_id = ${personId}
      AND LOWER(fact) = LOWER(${fact})
    LIMIT 1
  `;

  if (existing) return false; // already known

  await db`
    INSERT INTO people_facts (person_id, fact, source_message_id)
    VALUES (${personId}, ${fact}, ${sourceMessageId ?? null})
  `;
  return true;
}

/**
 * Get all facts about a person.
 */
export async function getPersonFacts(personId: number): Promise<PersonFact[]> {
  const db = getDb();
  const rows = await db`
    SELECT id, person_id, fact, source_message_id, created_at
    FROM people_facts
    WHERE person_id = ${personId}
    ORDER BY created_at ASC
  `;
  return rows as unknown as PersonFact[];
}

/**
 * Build a context string about a person for injection into the prompt.
 * Combines their relationship, notes, facts, and last conversation summary.
 */
export async function getPersonContext(personId: number): Promise<string> {
  const db = getDb();

  // Get person
  const [person] = await db`
    SELECT name, relationship, notes FROM people WHERE id = ${personId}
  `;
  if (!person) return "";

  const parts: string[] = [];
  parts.push(`=== About ${person.name} ===`);

  if (person.relationship) {
    parts.push(`Relationship: ${person.relationship}`);
  }

  if (person.notes) {
    parts.push(`Notes: ${person.notes}`);
  }

  // Get facts
  const facts = await getPersonFacts(personId);
  if (facts.length > 0) {
    parts.push(`Known facts:`);
    for (const f of facts) {
      parts.push(`  - ${f.fact}`);
    }
  }

  // Get last conversation summary
  const lastSummary = await getLastConversationSummary(personId);
  if (lastSummary) {
    parts.push(`Last conversation summary: ${lastSummary}`);
  }

  return parts.join("\n");
}

/**
 * List all known people.
 */
export async function listPeople(): Promise<Person[]> {
  const db = getDb();
  const rows = await db`
    SELECT id, name, aliases, relationship, notes, first_seen, last_seen, metadata
    FROM people
    ORDER BY last_seen DESC
  `;
  return rows as unknown as Person[];
}

/**
 * Delete a person and all their facts.
 */
export async function deletePerson(personId: number): Promise<void> {
  const db = getDb();
  await db`DELETE FROM people WHERE id = ${personId}`;
}
