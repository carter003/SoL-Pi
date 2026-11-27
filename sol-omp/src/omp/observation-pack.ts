/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
 * SPDX-License-Identifier: MIT
 * OMP adapter derived from SoL-Pi observation-pack/index.ts; see UPSTREAM.md.
 */
import { lstat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { ContextEvent } from "@oh-my-pi/pi-coding-agent";
type AgentMessage = ContextEvent["messages"][number];
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import {
  countLines,
  createObservation,
  ensureStored,
  isObservationId,
  isPureTextResult,
  observationPath,
  placeholderFor,
  readRecallChunk,
  type Observation,
} from "../upstream/sol-pi/observation-pack/observation.ts";
import { detectTruncation, resolveArtifactContent } from "./artifact-source.ts";
import { searchArchive } from "./observation-search.ts";

export const RECALL_MAX_BYTES = 16 * 1024;
export const RECALL_MAX_LINES = 400;
const RECALL_LIMITS = { maxBytes: RECALL_MAX_BYTES - 512, maxLines: RECALL_MAX_LINES - 2 };
export function isCompressibleObservation(toolName: string, _input: unknown): boolean {
  return !["obs_recall", "obs_search"].includes(toolName.toLowerCase());
}

/** Re-evaluated on every context event/tool call; never cache the first session. */
export function runtimeRoot(ctx: ExtensionContext): string {
  const manager = ctx.sessionManager;
  const sessionDir = manager.getSessionDir();
  const sessionId = manager.getSessionId();
  if (typeof sessionDir !== "string" || !isAbsolute(sessionDir)) {
    throw new Error("sol-omp requires an absolute persistent OMP session directory");
  }
  if (typeof sessionId !== "string" || !/^[a-z0-9][a-z0-9._-]*$/iu.test(sessionId)) {
    throw new Error("sol-omp requires a safe OMP session id");
  }
  return join(sessionDir, "sol-omp", sessionId);
}

/** Refuse redirected directories below the host-provided storage anchor. */
async function checkArchiveDirectories(root: string): Promise<void> {
  if (!isAbsolute(root)) throw new Error("Observation runtime root is not absolute");
  for (const path of [dirname(root), root, join(root, "observation-pack"), join(root, "observation-pack", "objects")]) {
    try {
      const stat = await lstat(path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new Error("Observation archive contains a non-directory or a symbolic link");
      }
    } catch (error) {
      // If a parent is absent, all of its children are absent as well. ensureStored
      // creates them, with private modes, before any placeholder can be produced.
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
      throw error;
    }
  }
}

/** Provider-only projection; this never owns or edits session history. */
export class ObservationPack {
  private readonly cache = new Map<string, { parts: string[]; observation: Observation; placeholder: string; bytes: number }>();
  private cacheRoot?: string;
  private cacheBytes = 0;
  private cacheHits = 0;
  constructor(private readonly limits = { maxEntries: 128, maxBytes: 4 * 1024 * 1024 }) {}

  clear(): void {
    this.cache.clear();
    this.cacheBytes = 0;
    this.cacheRoot = undefined;
    this.cacheHits = 0;
  }

  /** Bounded, content-free diagnostics for regression checks and local benchmarks. */
  cacheStats() { return { entries: this.cache.size, retainedBytes: this.cacheBytes, hits: this.cacheHits }; }

  private forget(key: string): void {
    const old = this.cache.get(key);
    if (old) this.cacheBytes -= old.bytes;
    this.cache.delete(key);
  }

  private prepare(message: Parameters<typeof createObservation>[0], root: string) {
    if (this.cacheRoot !== root) { this.clear(); this.cacheRoot = root; }
    const key = JSON.stringify([message.toolName, message.toolCallId]);
    const parts = message.content.map(block => block.type === "text" ? block.text : "");
    const cached = this.cache.get(key);
    if (cached && cached.parts.length === parts.length && cached.parts.every((part, index) => part === parts[index])) {
      this.cache.delete(key); this.cache.set(key, cached);
      this.cacheHits++;
      return cached;
    }
    this.forget(key);
    const observation = createObservation(message, root);
    if (!observation) return undefined;
    const placeholder = placeholderFor(observation);
    // Conservatively count both input strings and the joined text in UTF-16 bytes.
    const bytes = 2 * (key.length + observation.text.length + placeholder.length + parts.reduce((sum, part) => sum + part.length, 0));
    const entry = { parts, observation, placeholder, bytes };
    if (this.limits.maxEntries > 0 && bytes <= this.limits.maxBytes) {
      while (this.cache.size >= this.limits.maxEntries || this.cacheBytes + bytes > this.limits.maxBytes) {
        this.forget(this.cache.keys().next().value!);
      }
      this.cache.set(key, entry); this.cacheBytes += bytes;
    }
    return entry;
  }

  async search(root: string, id: string, query: string, offset = 0, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (typeof id !== "string" || !isObservationId(id)) throw new Error("Invalid observation id");
    await checkArchiveDirectories(root);
    const result = await searchArchive(observationPath(root, id), query, offset, signal);
    const text = [
      `[obs_search id=${id} matches=${result.matches.length} next_offset=${result.nextOffset} eof=${result.eof}]`,
      "Literal case-sensitive matches; offsets are UTF-8 bytes. Use obs_recall at excerpt_offset for exact pages.",
      ...result.matches.map(match => `offset=${match.offset} excerpt_offset=${match.excerptOffset} text=${JSON.stringify(match.text)}`),
    ].join("\n");
    if (Buffer.byteLength(text, "utf8") > RECALL_MAX_BYTES || countLines(text) > RECALL_MAX_LINES) {
      throw new Error("Search output exceeded its hard limit");
    }
    return { content: [{ type: "text" as const, text }], details: { id, ...result } };
  }

  async project(
    messages: AgentMessage[],
    root: string,
    warn: (message: string) => void = message => console.error(message),
    retained?: ReadonlySet<AgentMessage>,
    ctx?: ExtensionContext,
  ): Promise<AgentMessage[]> {
    const projected = [...messages];
    for (let index = 0; index < messages.length; index++) {
      const message = messages[index];
      if (!message || retained?.has(message) || !isPureTextResult(message)
        || !isCompressibleObservation(message.toolName, undefined)) continue;
      try {
        let source = message;
        const truncation = detectTruncation(message);
        if (truncation.isTruncated) {
          // OMP legitimately paginates some tool results (notably read) without
          // creating an artifact. The preview is incomplete, so it must not be
          // archived as though it were the full observation, but this expected
          // host behavior is not an archive failure either.
          if (!truncation.artifactId) continue;
          if (!ctx) throw new Error(`OMP artifact ${truncation.artifactId} cannot be recovered without session context`);
          const full = await resolveArtifactContent(truncation.artifactId, ctx);
          if (!full) throw new Error(`OMP artifact ${truncation.artifactId} is unavailable or incomplete`);
          source = { ...message, content: [{ type: "text", text: full }] };
        }
        const prepared = this.prepare(source, root);
        if (!prepared) continue;
        await checkArchiveDirectories(root);
        // Cache only computation. Always verify the full on-disk bytes before reuse.
        await ensureStored(prepared.observation);
        projected[index] = { ...message, content: [{ type: "text", text: prepared.placeholder }] };
      } catch (error) {
        const reason = error instanceof Error ? error.message : "unknown archive error";
        warn(`[sol-omp] observation packing failed; original retained: ${reason}`);
      }
    }
    return projected;
  }

  async recall(root: string, id: string, offset = 0, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (typeof id !== "string" || !isObservationId(id)) throw new Error("Invalid observation id");
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("offset must be a non-negative safe integer");
    await checkArchiveDirectories(root);
    let chunk;
    try {
      chunk = await readRecallChunk(observationPath(root, id), offset, RECALL_LIMITS);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        throw new Error(`Unknown observation id in the current session: ${id}`);
      }
      throw error;
    }
    signal?.throwIfAborted();
    // A client that follows next_offset must be able to terminate: at eof the header
    // drops it and says so, instead of pointing at the same empty tail forever.
    const where = `[obs_recall id=${id} offset=${chunk.offset}${chunk.offset !== offset ? ` requested_offset=${offset}` : ""}`;
    const text = [
      chunk.eof ? `${where} eof=true]` : `${where} next_offset=${chunk.nextOffset} eof=false]`,
      `[chunk_bytes=${chunk.bytes} chunk_lines=${chunk.lines}; ${chunk.eof ? "final chunk; do not continue" : "use next_offset to continue"}]`,
      chunk.text,
    ].join("\n");
    if (Buffer.byteLength(text, "utf8") > RECALL_MAX_BYTES || countLines(text) > RECALL_MAX_LINES) {
      throw new Error("Recall output exceeded its hard limit");
    }
    return {
      content: [{ type: "text" as const, text }],
      details: { id, offset: chunk.offset, requestedOffset: offset, bytes: chunk.bytes, lines: chunk.lines, nextOffset: chunk.nextOffset, eof: chunk.eof },
    };
  }
}

export function registerObservationPack(api: ExtensionAPI, enabled: boolean, reducer?: {
  project(messages: AgentMessage[], root: string): Promise<{ messages: AgentMessage[]; retained: Set<AgentMessage> }>;
}): void {
  const pack = new ObservationPack();
  const warnedFailures = new Set<string>();
  const clear = () => { pack.clear(); warnedFailures.clear(); };
  api.on("session_switch", clear);
  api.on("session_shutdown", clear);
  const { Type } = api.typebox;
  api.registerTool({
    name: "obs_recall",
    label: "Recall Observation",
    description: "Read an archived tool observation from this session by id and byte offset. Start at 0; follow returned next_offset for exact pages until eof=true. Mid-character offsets automatically align backward to a UTF-8 boundary.",
    approval: "read",
    loadMode: "essential",
    parameters: Type.Object({
      id: Type.String({ description: "Observation id from a sol-omp placeholder", pattern: "^obs_[a-f0-9]{24}$" }),
      offset: Type.Optional(Type.Integer({ minimum: 0, description: "UTF-8 byte offset, not a character or line count; default 0. Use returned next_offset to continue until eof=true. Mid-character offsets align backward automatically." })),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      return pack.recall(runtimeRoot(ctx), params.id, params.offset ?? 0, signal);
    },
  });
  api.registerTool({
    name: "obs_search",
    label: "Search Observation",
    description: "Find literal, case-sensitive text in a session observation without reading every page. Returns up to 10 bounded excerpts and exact byte offsets. Continue with next_offset until eof, or use obs_recall at excerpt_offset.",
    approval: "read",
    loadMode: "essential",
    parameters: Type.Object({
      id: Type.String({ pattern: "^obs_[a-f0-9]{24}$", description: "Observation id from a sol-omp placeholder" }),
      query: Type.String({ minLength: 1, maxLength: 256, description: "Literal text, 1–256 UTF-8 bytes; no regular expressions" }),
      offset: Type.Optional(Type.Integer({ minimum: 0, description: "Start searching at this byte offset; default 0. Use next_offset to continue." })),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      return pack.search(runtimeRoot(ctx), params.id, params.query, params.offset ?? 0, signal);
    },
  });
  // Retain read-only recall when disabled; do NOT install a context hook.
  if (!enabled && !reducer) return;
  api.on("context", async (event, ctx) => {
    let root: string;
    try {
      root = runtimeRoot(ctx);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "session storage unavailable";
      const message = `[sol-omp] original context retained: ${reason}`;
      if (ctx.hasUI && typeof ctx.ui?.notify === "function") {
        ctx.ui.notify(message, "warning");
      } else {
        console.error(message);
      }
      return { messages: [...event.messages] };
    }
    const reduced = await reducer?.project(event.messages, root);
    const messages = reduced?.messages ?? event.messages;
    const warn = (message: string) => {
      if (warnedFailures.has(message)) return;
      if (warnedFailures.size >= 128) warnedFailures.delete(warnedFailures.values().next().value!);
      warnedFailures.add(message);
      if (ctx.hasUI && typeof ctx.ui?.notify === "function") {
        ctx.ui.notify(message, "warning");
      } else {
        console.error(message);
      }
    };
    return { messages: enabled ? await pack.project(messages, root, warn, reduced?.retained, ctx) : messages };
  });
}
