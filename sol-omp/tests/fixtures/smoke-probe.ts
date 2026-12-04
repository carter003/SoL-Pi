/** Test-only OMP extension. This does not emulate an OMP host or model. */
import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import solOmp from "../../src/index.ts";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

export default async function smokeProbe(api: ExtensionAPI): Promise<void> {
  const expectedAgent = process.env.PI_CODING_AGENT_DIR;
  assert.ok(expectedAgent, "run this fixture through scripts/smoke.ts");
  const hooks: string[] = [];
  const calls: string[] = [];
  const sdkCalls: string[] = [];
  const observeEntry = process.env.SOL_OMP_SMOKE_LOAD_ENTRY === "1";
  if (observeEntry) {
    // Observe calls without replacing the host API, its handlers, or their results.
    const sdk = new Proxy(api.pi, {
      get(target, key, receiver) {
        const value: unknown = Reflect.get(target, key, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          sdkCalls.push(String(key));
          return Reflect.apply(value, target, args);
        };
      },
    });
    const observed = new Proxy(api, {
      get(target, key, receiver) {
        if (key === "pi") return sdk;
        const value: unknown = Reflect.get(target, key, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (key === "on") {
            assert.equal(typeof args[0], "string");
            hooks.push(args[0] as string);
          } else calls.push(String(key));
          return Reflect.apply(value, target, args);
        };
      },
    });
    await solOmp(observed);
  }
  let requests = 0;
  let assistantMessages = 0;
  let started = false;
  api.on("before_provider_request", () => { requests++; });
  api.on("message_start", event => {
    if (event.message.role === "assistant") assistantMessages++;
  });
  const checkObservedCalls = () => {
    if (!observeEntry) return;
    assert.deepEqual([...hooks].sort(), ["message_end", "message_start", "session_start", "session_stop"],
      "sol-omp must not intercept context or tools");
    assert.deepEqual(calls, [], "sol-omp must not register tools, override tools, execute commands or send messages");
    assert.ok(sdkCalls.length > 0 && sdkCalls.every(name => name === "getAgentDir"),
      "sol-omp must not make helper model requests");
  };
  const fail = (error: unknown) => {
    console.error("SOL_OMP_SMOKE_PROBE=" + JSON.stringify({
      status: "FAIL", error: error instanceof Error ? error.message : String(error),
    }));
    process.exitCode = 1;
  };
  api.on("session_start", async (_event, ctx) => {
    try {
      assert.equal(await realpath(api.pi.getAgentDir()), await realpath(expectedAgent));
      const entryPath = await realpath(fileURLToPath(new URL("../../src/index.ts", import.meta.url)));
      const probePath = await realpath(fileURLToPath(import.meta.url));
      for (const tool of api.getAllTools()) {
        if (tool.sourceInfo.source !== "extension") continue;
        const source = await realpath(tool.sourceInfo.path).catch(() => tool.sourceInfo.path);
        assert.ok(source !== entryPath && source !== probePath,
          `sol-omp must not register or override tools; found ${tool.name}`);
      }
      const sessionDir = ctx.sessionManager.getSessionDir();
      assert.ok(sessionDir && isAbsolute(sessionDir), "persistent session directory must be public");
      assert.match(ctx.sessionManager.getSessionId(), /^[a-z0-9][a-z0-9._-]*$/iu);
      checkObservedCalls();
      started = true;
    } catch (error) {
      fail(error);
    } finally {
      // The parent closes RPC stdin after this marker; do not manufacture a shutdown.
      console.error("SOL_OMP_SMOKE_READY");
    }
  });
  api.on("session_shutdown", (_event, ctx) => {
    try {
      assert.equal(started, true, "real session startup must complete before EOF shutdown");
      assert.equal(requests, 0, "loading the plugin must not request a model");
      assert.equal(assistantMessages, 0, "the no-prompt smoke must not start a main request");
      checkObservedCalls();
      console.error("SOL_OMP_SMOKE_PROBE=" + JSON.stringify({
        status: "PASS", agentDir: api.pi.getAgentDir(), sessionDir: ctx.sessionManager.getSessionDir(),
        sessionId: ctx.sessionManager.getSessionId(), hostVersion: api.pi.VERSION, requests, assistantMessages,
        ...(observeEntry ? { hooks } : {}),
      }));
    } catch (error) {
      fail(error);
    }
  });
}
