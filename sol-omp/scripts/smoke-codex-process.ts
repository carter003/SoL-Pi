/** Real adapter subprocesses with synthetic input; NOT a Codex host/model E2E. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "src/codex/cli.ts");
const temporary = await mkdtemp(join(tmpdir(), "sol-codex-process-"));
try {
  const home = join(temporary, "home"); const project = join(temporary, "project");
  const other = join(temporary, "other");
  for (const path of [home, project, other]) await mkdir(path);
  const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, TMPDIR: temporary,
    CODEX_HOME: join(home, ".codex"), LANG: "C.UTF-8" };
  function run(args: string[], input = "", cwd = project) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, env, input, encoding: "utf8", timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    return result;
  }
  const source = "PASS synthetic check\n".repeat(450) + "ERROR MIDDLE_SENTINEL_证据🙂\n" + "PASS tail\n".repeat(450);
  const event = { hook_event_name: "PostToolUse", session_id: "process-smoke", tool_use_id: "diagnostic",
    tool_name: "Bash", tool_input: { command: "bun test" }, cwd: project,
    tool_response: { output: source, exit_code: 7 } };
  const reduced = run(["codex", "post-tool-use"], JSON.stringify(event));
  assert.equal(reduced.status, 0, reduced.stderr);
  const response = JSON.parse(reduced.stdout);
  assert.equal(response.decision, "block");
  assert.match(response.reason, /status=failure/);
  assert.match(response.reason, /exit_code=7/);
  assert.match(response.reason, /MIDDLE_SENTINEL_证据🙂/);
  const id = response.reason.match(/observation_id=(obs_[a-f0-9]{24})/)?.[1];
  assert.ok(id);
  const recalled = run(["observation", "read", id, "--all"]);
  assert.equal(recalled.status, 0, recalled.stderr);
  assert.equal(recalled.stdout, source);
  const crossProject = run(["observation", "read", id, "--all"], "", other);
  assert.notEqual(crossProject.status, 0, "another project must not recover this observation");
  const rawResponse = run(["codex", "post-tool-use"], JSON.stringify({ ...event, tool_use_id: "unknown-status", tool_response: source }));
  assert.equal(rawResponse.status, 0, rawResponse.stderr);
  assert.match(JSON.parse(rawResponse.stdout).reason, /exit_code=unknown/);
  for (const input of [
    { ...event, tool_response: "small" },
    { ...event, tool_input: { command: "cat src/example.ts" } },
  ]) {
    const bypassed = run(["codex", "post-tool-use"], JSON.stringify(input));
    assert.equal(bypassed.status, 0, bypassed.stderr);
    assert.equal(bypassed.stdout, "");
  }
  const malformed = run(["codex", "post-tool-use"], "not-json-SYNTHETIC_PRIVATE_SENTINEL");
  assert.equal(malformed.status, 0);
  assert.equal(malformed.stdout, "");
  assert.ok(!malformed.stderr.includes("SYNTHETIC_PRIVATE_SENTINEL"));
  const codex = spawnSync("codex", ["--version"], { env, cwd: project, encoding: "utf8", timeout: 10_000 });
  if (codex.error && (codex.error as NodeJS.ErrnoException).code !== "ENOENT") throw codex.error;
  if (!codex.error) assert.equal(codex.status, 0, "Codex version preflight failed");
  console.log(JSON.stringify({ status: "PASS", scope: "adapter-subprocess-contract",
    codexVersion: codex.error ? "NOT_AVAILABLE" : codex.stdout.trim(),
    sourceBytes: Buffer.byteLength(source), receiptBytes: Buffer.byteLength(response.reason),
    exactRecall: "PASS", projectIsolation: "PASS", structuredStatus: "PASS", failOpen: "PASS",
    hostHookE2E: "NOT_RUN", modelE2E: "NOT_RUN", userConfigurationChanged: false }));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
