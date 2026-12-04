import assert from "node:assert/strict";
import { test } from "node:test";
import { registerUsageTelemetry, UsageLedger } from "../src/omp/usage.ts";
import { fakeApi, sessionContext } from "./helpers.ts";

const main = { role: "assistant", provider: "test", model: "test", timestamp: 1, stopReason: "stop",
  content: [{ type: "text", text: "PRIVATE_CONTENT_NOT_FOR_TELEMETRY" }],
  usage: { input: 100, output: 10, cacheRead: 20, cacheWrite: 3, totalTokens: 133, cost: { total: 0.02 } } };

test("main usage is deduplicated per session, without logging source content", () => {
  const ledger = new UsageLedger();
  ledger.startMain("a"); ledger.finishMain("a", main);
  ledger.finishMain("a", { ...main, usage: { ...main.usage } });
  const summary = ledger.summary("a");
  assert.deepEqual({ ...summary, elapsedMs: 0, main: { ...summary.main, durationMs: 0 } }, {
    schema: "sol-omp-usage/2", session: "a", scope: "observed-in-this-extension-process", elapsedMs: 0,
    main: { requests: 1, attempts: 1, input: 100, output: 10, cacheRead: 20, cacheWrite: 3,
      totalTokens: 133, knownCostEstimateUsd: 0.02, usageComplete: true, durationMs: 0,
      durationComplete: true, costEstimateUsd: 0.02 },
  });
  assert.ok(Number.isFinite(summary.elapsedMs) && summary.elapsedMs >= 0);
  assert.ok(Number.isFinite(summary.main.durationMs) && summary.main.durationMs >= 0);
  assert.equal(JSON.stringify(summary).includes("PRIVATE_CONTENT"), false);
  assert.equal(ledger.summary("b").main.requests, 0);
  ledger.startMain("b"); ledger.finishMain("b", main);
  assert.equal(ledger.summary("b").main.requests, 1, "deduplication must not cross sessions");
  assert.equal(new UsageLedger().summary("a").main.requests, 0, "restart must not invent historical usage");
});

test("failed, cancelled and unreported main usage stays incomplete instead of becoming zero cost", () => {
  for (const message of [
    { ...main, timestamp: 2, stopReason: "error" },
    { ...main, timestamp: 2, stopReason: "aborted" },
    { ...main, timestamp: 2, usage: undefined },
  ]) {
    const ledger = new UsageLedger();
    ledger.finishMain("a", main);
    ledger.startMain("a"); ledger.finishMain("a", message);
    const summary = ledger.summary("a");
    assert.equal(summary.main.requests, 2);
    assert.equal(summary.main.attempts, 2);
    assert.equal(summary.main.usageComplete, false);
    assert.equal(summary.main.costEstimateUsd, null);
    assert.equal(summary.main.knownCostEstimateUsd, message.usage ? 0.04 : 0.02);
    assert.equal(summary.main.input, message.usage ? 200 : 100);
    assert.equal(summary.main.durationComplete, false, "a missing start event must not invent duration");
  }
});

test("public event hooks report observed main usage through the host logger", async t => {
  const fake = await fakeApi(t);
  const ledger = new UsageLedger();
  const ctx = sessionContext(fake.root, "a");
  registerUsageTelemetry(fake.api, ledger);
  const user = { role: "user", content: "PRIVATE_USER_CONTENT" };
  await fake.handlers.get("message_start")!({ message: user }, ctx);
  await fake.handlers.get("message_end")!({ message: user }, ctx);
  await fake.handlers.get("message_start")!({ message: main }, ctx);
  await fake.handlers.get("message_end")!({ message: main }, ctx);
  await fake.handlers.get("message_end")!({ message: main }, ctx);
  await fake.handlers.get("session_stop")!({}, ctx);
  assert.equal(fake.logs.info.length, 1);
  const line = String(fake.logs.info[0]![0]);
  assert.ok(line.startsWith("SOL_OMP_USAGE="));
  const summary = JSON.parse(line.slice("SOL_OMP_USAGE=".length)) as Record<string, unknown>;
  const reportedMain = summary.main as Record<string, unknown>;
  assert.equal(summary.schema, "sol-omp-usage/2");
  assert.equal(reportedMain.requests, 1);
  assert.equal(reportedMain.attempts, 1);
  assert.equal(reportedMain.totalTokens, 133);
  assert.equal(reportedMain.durationComplete, true);
  assert.equal(reportedMain.usageComplete, true);
  assert.equal(line.includes("PRIVATE_"), false);
  assert.equal(fake.execCalls(), 0);
});
