// ─────────────────────────────────────────────
// Dub — File Ingestion for RAG Context
// ─────────────────────────────────────────────

import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve, extname } from "path";
import { countTokens } from "../tokens";
import type { FileContext } from "../types";

/** File extensions we'll read (skip binaries) */
const READABLE_EXTENSIONS = new Set([
  ".txt", ".md", ".json", ".js", ".ts", ".py", ".rs", ".go",
  ".java", ".c", ".cpp", ".h", ".css", ".html", ".xml", ".yaml",
  ".yml", ".toml", ".ini", ".cfg", ".sh", ".bash", ".zsh",
  ".sql", ".csv", ".log", ".env", ".gitignore", ".dockerfile",
  "",  // extensionless files like Makefile
]);

/**
 * Load a single file into a FileContext.
 * Reads the file, counts tokens, and returns a structured object.
 */
export function loadFile(filePath: string): FileContext {
  const absPath = resolve(filePath);
  const ext = extname(absPath).toLowerCase();

  if (!READABLE_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file type: ${ext || "(binary)"}`);
  }

  const content = readFileSync(absPath, "utf-8");
  const tokenCount = countTokens(content);

  return {
    path: absPath,
    content,
    tokenCount,
  };
}

/**
 * Load all readable files from a directory (non-recursive by default).
 */
export function loadDirectory(
  dirPath: string,
  recursive: boolean = false
): FileContext[] {
  const absDir = resolve(dirPath);
  const results: FileContext[] = [];

  const entries = readdirSync(absDir);
  for (const entry of entries) {
    const fullPath = join(absDir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      if (recursive && !entry.startsWith(".") && entry !== "node_modules") {
        results.push(...loadDirectory(fullPath, true));
      }
      continue;
    }

    const ext = extname(entry).toLowerCase();
    if (!READABLE_EXTENSIONS.has(ext)) continue;

    // Skip very large files (>100KB)
    if (stat.size > 100_000) continue;

    try {
      results.push(loadFile(fullPath));
    } catch {
      // Skip unreadable files
    }
  }

  return results;
}

/**
 * Chunk a file's content if it exceeds the token budget.
 * Returns chunks that each fit within the budget.
 */
export function chunkFileContent(
  content: string,
  maxTokens: number
): string[] {
  const totalTokens = countTokens(content);
  if (totalTokens <= maxTokens) return [content];

  // Split by double newlines first (natural sections)
  const sections = content.split(/\n\n+/);
  const chunks: string[] = [];
  let currentChunk = "";
  let currentTokens = 0;

  for (const section of sections) {
    const sectionTokens = countTokens(section);

    if (currentTokens + sectionTokens > maxTokens) {
      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
      // If a single section is too large, split by lines
      if (sectionTokens > maxTokens) {
        const lines = section.split("\n");
        currentChunk = "";
        currentTokens = 0;
        for (const line of lines) {
          const lineTokens = countTokens(line);
          if (currentTokens + lineTokens > maxTokens) {
            if (currentChunk.trim()) chunks.push(currentChunk.trim());
            currentChunk = line + "\n";
            currentTokens = lineTokens;
          } else {
            currentChunk += line + "\n";
            currentTokens += lineTokens;
          }
        }
      } else {
        currentChunk = section + "\n\n";
        currentTokens = sectionTokens;
      }
    } else {
      currentChunk += section + "\n\n";
      currentTokens += sectionTokens;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

/**
 * Format file contexts as system messages for injection.
 * Respects a token budget, truncating or skipping files as needed.
 */
export function formatFileContext(
  files: FileContext[],
  maxTokens: number
): string {
  if (files.length === 0) return "";

  let remaining = maxTokens;
  const parts: string[] = ["=== Loaded Files ==="];

  for (const file of files) {
    const header = `\n--- ${file.path} (${file.tokenCount} tokens) ---\n`;
    const headerTokens = countTokens(header);

    if (remaining <= headerTokens) break;
    remaining -= headerTokens;

    if (file.tokenCount <= remaining) {
      parts.push(header + file.content);
      remaining -= file.tokenCount;
    } else {
      // Truncate the file content to fit
      const chunks = chunkFileContent(file.content, remaining);
      if (chunks.length > 0) {
        parts.push(header + chunks[0] + "\n[... truncated ...]");
        remaining = 0;
      }
      break;
    }
  }

  return parts.join("\n");
}
