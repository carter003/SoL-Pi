import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { installCodexUser, mergePostToolUseHook } from "../src/codex/user-install.ts";
import { temporary } from "./helpers.ts";

test("user installer preserves native output budgets and global instructions byte for byte", async t => {
  const codexHome = await temporary(t);
  const config = 'model = "gpt"\ntool_output_token_limit = 1000\n\n[profile.dev]\ntool_output_token_limit = 99\n';
  const agents = "# Existing\nKeep native tool output budgets.\n";
  await writeFile(join(codexHome, "config.toml"), config);
  await writeFile(join(codexHome, "AGENTS.md"), agents);
  const result = await installCodexUser(codexHome);
  assert.equal(result.budgetPolicy, "preserve-native");
  assert.equal(await readFile(join(codexHome, "config.toml"), "utf8"), config);
  assert.equal(await readFile(join(codexHome, "AGENTS.md"), "utf8"), agents);
});

test("user installer merges hooks idempotently and leaves unrelated hooks intact", () => {
  const existing = JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "existing" }] }] } });
  const once = mergePostToolUseHook(existing, "bun sol codex post-tool-use");
  const twice = mergePostToolUseHook(once, "bun sol codex post-tool-use");
  assert.deepEqual(JSON.parse(twice), JSON.parse(once));
  assert.deepEqual(JSON.parse(once).hooks.SessionStart, JSON.parse(existing).hooks.SessionStart);
});

test("user installer writes only hooks in a fresh isolated Codex home", async t => {
  const codexHome = await temporary(t);
  const result = await installCodexUser(codexHome);
  assert.equal(result.codexHome, codexHome);
  for (const name of ["config.toml", "AGENTS.md"]) {
    await assert.rejects(readFile(join(codexHome, name)), { code: "ENOENT" });
  }
  const hooks = JSON.parse(await readFile(result.hooksPath, "utf8"));
  assert.equal(hooks.hooks.PostToolUse[0].matcher, "^Bash$");
  assert.match(hooks.hooks.PostToolUse[0].hooks[0].command, /src\/codex\/cli\.ts.*post-tool-use/u);
});

test("malformed hook configuration is not overwritten", async t => {
  const codexHome = await temporary(t); const path = join(codexHome, "hooks.json");
  await writeFile(path, "not-json");
  await assert.rejects(installCodexUser(codexHome));
  assert.equal(await readFile(path, "utf8"), "not-json");
});
