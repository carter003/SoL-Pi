import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { REDUCER_RECEIPT_SCHEMA, sha256 } from "../src/upstream/sol-pi/evidence-preserving-reducer/config.ts";
import { validateReceipt } from "../src/upstream/sol-pi/evidence-preserving-reducer/receipt.ts";

const BODY = "compiling synthetic target\nerror: 类型不匹配\n  expected integer\nfailed synthetic target\n";
const QUOTE = "error: 类型不匹配\n  expected integer";
const SOURCE_SHA256 = sha256(BODY);

function rawReceipt(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schema: REDUCER_RECEIPT_SCHEMA, source_sha256: SOURCE_SHA256,
    status: "failure", uncertain: false,
    evidence: [{ kind: "failure", quote: QUOTE }], ...overrides,
  });
}

test("receipt rejects a tampered source hash", () => {
  assert.equal(validateReceipt(rawReceipt({ source_sha256: sha256("different source") }), SOURCE_SHA256, BODY, true).ok, false);
});

test("receipt rejects invented or normalized quotes instead of accepting a paraphrase", () => {
  for (const quote of ["error: invented diagnostic", "error: 类型不匹配 expected integer"]) {
    assert.equal(validateReceipt(rawReceipt({ evidence: [{ kind: "failure", quote }] }), SOURCE_SHA256, BODY, true).ok, false);
  }
});

test("receipt status must agree with the observed exit in both directions", () => {
  assert.equal(validateReceipt(rawReceipt({ status: "success" }), SOURCE_SHA256, BODY, true).ok, false);
  assert.equal(validateReceipt(rawReceipt(), SOURCE_SHA256, BODY, false).ok, false);
});

test("failure logs cannot be accepted with missing or summary-only failure evidence", () => {
  for (const evidence of [[], [{ kind: "summary", quote: "compiling synthetic target" }]]) {
    assert.equal(validateReceipt(rawReceipt({ evidence }), SOURCE_SHA256, BODY, true).ok, false);
  }
});

test("verified evidence preserves exact Unicode multiline quotes, line locations and hashes", () => {
  const result = validateReceipt(rawReceipt({ evidence: [
    { kind: "failure", quote: QUOTE },
    { kind: "failure", quote: QUOTE },
    { kind: "target", quote: "failed synthetic target" },
  ] }), SOURCE_SHA256, BODY, true);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, {
    status: "failure", uncertain: false,
    evidence: [
      { kind: "failure", quote: QUOTE, line: 2,
        quoteSha256: createHash("sha256").update(QUOTE, "utf8").digest("hex") },
      { kind: "target", quote: "failed synthetic target", line: 4,
        quoteSha256: createHash("sha256").update("failed synthetic target", "utf8").digest("hex") },
    ],
  });
});
