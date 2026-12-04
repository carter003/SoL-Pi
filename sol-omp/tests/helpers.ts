import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";

export async function temporary(t: TestContext): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "sol-omp-unit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

export function sessionContext(directory: string, id = "session-a", overrides: Record<string, unknown> = {}): ExtensionContext {
  // Deliberately a unit-test double, NOT an OMP session or compatibility proof.
  return { sessionManager: { getSessionDir: () => directory, getSessionId: () => id, ...overrides } } as unknown as ExtensionContext;
}

export async function fakeApi(t: TestContext) {
  const root = await temporary(t);
  const agent = join(root, "profile-agent");
  await mkdir(agent);
  const tools: unknown[] = [];
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const logs = { debug: [] as unknown[][], error: [] as unknown[][], info: [] as unknown[][], warn: [] as unknown[][] };
  let execCalls = 0;
  const api = {
    pi: { getAgentDir: () => agent },
    logger: {
      debug: (...args: unknown[]) => logs.debug.push(args),
      error: (...args: unknown[]) => logs.error.push(args),
      info: (...args: unknown[]) => logs.info.push(args),
      warn: (...args: unknown[]) => logs.warn.push(args),
    },
    registerTool: (tool: unknown) => tools.push(tool),
    on: (event: string, handler: (...args: unknown[]) => unknown) => {
      const previous = handlers.get(event);
      handlers.set(event, async (...args: unknown[]) => {
        const before = await previous?.(...args);
        const after = await handler(...args);
        return after ?? before;
      });
    },
    exec: () => { execCalls++; throw new Error("The usage extension must not execute commands"); },
  } as unknown as ExtensionAPI;
  return { root, agent, tools, handlers, api, logs, execCalls: () => execCalls };
}
