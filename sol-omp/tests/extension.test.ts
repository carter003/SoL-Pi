import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import solOmp from "../src/index.ts";
import { fakeApi } from "./helpers.ts";

test("startup status uses the UI without terminal writes and retains headless diagnostics", async t => {
  const fake = await fakeApi(t);
  const file = join(fake.agent, "sol-omp.json");
  await solOmp(fake.api);
  const start = fake.handlers.get("session_start")!;
  const notices: { message: string; type: string }[] = [];
  const stderr: unknown[][] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { stderr.push(args); };
  try {
    await start({ type: "session_start" }, { hasUI: true, ui: {
      notify: (message: string, type: string) => notices.push({ message, type }),
    } });
    assert.deepEqual(stderr, [], "interactive startup must not write over the editor");
    assert.deepEqual(notices.map(notice => notice.type), ["info"]);
    assert.equal(notices[0]!.message, `[sol-omp] loaded actionFusion=false config=${file}`);
    await start({ type: "session_start" }, { hasUI: false, ui: {
      notify: () => assert.fail("headless diagnostics must not use the no-op UI"),
    } });
    assert.deepEqual(stderr, notices.map(notice => [notice.message]));
  } finally {
    console.error = originalError;
  }
});

test("fake-API unit test: the plugin only observes main usage and session startup", async t => {
  const fake = await fakeApi(t); await solOmp(fake.api);
  assert.deepEqual(fake.tools, []);
  assert.deepEqual([...fake.handlers.keys()].sort(), ["message_end", "message_start", "session_start", "session_stop"]);
  assert.equal(fake.execCalls(), 0);
});

test("fake-API unit test: unsupported fusion fails before registration or any command", async t => {
  const fake = await fakeApi(t);
  await writeFile(join(fake.agent, "sol-omp.json"), '{"version":1,"actionFusion":true}');
  await assert.rejects(solOmp(fake.api), /Action Fusion is unavailable/);
  assert.equal(fake.tools.length, 0); assert.equal(fake.handlers.size, 0); assert.equal(fake.execCalls(), 0);
});

test("fake-API unit test: invalid config fails before registration", async t => {
  const fake = await fakeApi(t);
  await writeFile(join(fake.agent, "sol-omp.json"), '{"version":1,"evidencePreservingReducer":false}');
  await assert.rejects(solOmp(fake.api), /unsupported key/);
  assert.equal(fake.tools.length, 0); assert.equal(fake.handlers.size, 0);
});

test("fake-API unit test: public API capability absence is explicit", async t => {
  const fake = await fakeApi(t);
  const broken = { ...fake.api, pi: {} };
  await assert.rejects(solOmp(broken as typeof fake.api), /injected/);
  assert.equal(fake.handlers.size, 0);
});

test("fake-API unit test: config changes take effect on restart only", async t => {
  const fake = await fakeApi(t); const file = join(fake.agent, "sol-omp.json");
  await writeFile(file, '{"version":1,"actionFusion":false}'); await solOmp(fake.api);
  const registered = [...fake.handlers];
  await writeFile(file, '{"version":1,"actionFusion":true}');
  const notices: string[] = [];
  await fake.handlers.get("session_start")!({ type: "session_start" }, { hasUI: true, ui: {
    notify: (message: string) => notices.push(message),
  } });
  assert.deepEqual(notices, [`[sol-omp] loaded actionFusion=false config=${file}`]);
  await assert.rejects(solOmp(fake.api), /Action Fusion is unavailable/);
  assert.deepEqual([...fake.handlers], registered, "failed restart must not register partial handlers");
});
