import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, readFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const CREATE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;

interface HookHandler {
  readonly type?: unknown;
  readonly command?: unknown;
  readonly [key: string]: unknown;
}

interface HookEntry {
  readonly matcher?: unknown;
  readonly hooks?: unknown;
  readonly [key: string]: unknown;
}

interface HooksFile {
  readonly description?: unknown;
  readonly hooks?: unknown;
  readonly [key: string]: unknown;
}

export interface CodexUserInstallResult {
  readonly codexHome: string;
  readonly hooksPath: string;
  readonly hookCommand: string;
  readonly budgetPolicy: "preserve-native";
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

async function readOptional(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.sol-${process.pid}-${randomUUID()}.tmp`;
  const handle = await open(temporary, CREATE_FLAGS, 0o600);
  try {
    await handle.writeFile(content, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, path);
}

export function mergePostToolUseHook(source: string | undefined, command: string): string {
  const parsed = source === undefined ? {} : JSON.parse(source) as HooksFile;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("hooks.json must contain an object");
  const hooks = parsed.hooks === undefined ? {} : parsed.hooks;
  if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) throw new Error("hooks.json hooks must contain an object");
  const hookRecord = hooks as Record<string, unknown>;
  const existing = hookRecord.PostToolUse === undefined ? [] : hookRecord.PostToolUse;
  if (!Array.isArray(existing)) throw new Error("hooks.json PostToolUse must contain an array");
  const alreadyPresent = existing.some(value => {
    const entry = value as HookEntry;
    return Array.isArray(entry?.hooks) && entry.hooks.some(handler => (handler as HookHandler)?.command === command);
  });
  const postToolUse = alreadyPresent ? existing : [
    ...existing,
    {
      matcher: "^Bash$",
      hooks: [{
        type: "command",
        command,
        timeout: 30,
        statusMessage: "Reducing large tool output with SoL",
      }],
    },
  ];
  return `${JSON.stringify({
    ...parsed,
    description: parsed.description ?? "User-level Codex hooks",
    hooks: { ...hookRecord, PostToolUse: postToolUse },
  }, null, 2)}\n`;
}

export async function installCodexUser(codexHome = process.env.CODEX_HOME ?? join(homedir(), ".codex")):
Promise<CodexUserInstallResult> {
  if (!isAbsolute(codexHome)) throw new Error("CODEX_HOME must be absolute");
  const cliPath = fileURLToPath(new URL("./cli.ts", import.meta.url));
  const hookCommand = `${shellQuote(process.execPath)} ${shellQuote(cliPath)} codex post-tool-use`;
  const hooksPath = join(codexHome, "hooks.json");
  const hooks = await readOptional(hooksPath);
  // Capturing more output also expands unreplaced history. Preserve native
  // budgets and instructions instead of restoring the removed global override.
  await atomicWrite(hooksPath, mergePostToolUseHook(hooks, hookCommand));
  return { codexHome, hooksPath, hookCommand, budgetPolicy: "preserve-native" };
}
