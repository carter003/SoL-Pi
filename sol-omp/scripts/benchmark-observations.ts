/** Synthetic local CPU/I/O benchmark. No model requests or cost/quality claims. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ContextEvent } from "@oh-my-pi/pi-coding-agent";
import { ObservationPack } from "../src/omp/observation-pack.ts";

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--baseline")) {
  throw new Error("Usage: bun run benchmark:observations [--baseline /absolute/path/to/baseline/sol-omp]");
}
const original = args[1] ? await import(pathToFileURL(join(resolve(args[1]), "src/omp/observation-pack.ts")).href) : undefined;
const root = await mkdtemp(join(tmpdir(), "sol-omp-benchmark-"));
const source = "PASS synthetic diagnostic with Unicode 证据🙂\n".repeat(1600);
const messages = Array.from({ length: 6 }, (_, index) => ({ role: "toolResult", toolName: "bash",
  toolCallId: `benchmark-${index}`, isError: false, timestamp: index,
  content: [{ type: "text", text: source + `END ${index}\n` }] })) as ContextEvent["messages"];
const runs = [
  ...(original ? [{ name: "baseline", pack: new original.ObservationPack() as ObservationPack }] : []),
  { name: "optimized-cache-disabled", pack: new ObservationPack({ maxEntries: 0, maxBytes: 0 }) },
  { name: "optimized", pack: new ObservationPack() },
];
const passes = 20; const samples = 5;
const timings = new Map<string, number[]>();
try {
  let reference: string | undefined;
  for (const run of runs) {
    const warm = await run.pack.project(structuredClone(messages), join(root, run.name));
    const output = JSON.stringify(warm);
    if (reference === undefined) reference = output;
    else assert.equal(output, reference, "projection must remain byte-identical");
    timings.set(run.name, []);
  }
  // Alternate ordering to reduce systematic filesystem-cache/order bias.
  for (let sample = 0; sample < samples; sample++) {
    for (const run of sample % 2 ? [...runs].reverse() : runs) {
      const start = performance.now();
      for (let pass = 0; pass < passes; pass++) await run.pack.project(structuredClone(messages), join(root, run.name));
      timings.get(run.name)!.push(performance.now() - start);
    }
  }
  const results = runs.map(run => {
    const values = timings.get(run.name)!;
    return { name: run.name, samplesMs: values, medianMs: [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!,
      cache: typeof run.pack.cacheStats === "function" ? run.pack.cacheStats() : null };
  });
  console.log(JSON.stringify({ schema: "sol-omp-local-benchmark/1", scope: "synthetic-repeated-projection",
    messages: messages.length, sourceBytesEach: Buffer.byteLength(source), passesPerSample: passes, samples,
    identicalProjection: "PASS", fullArchiveVerification: true, modelCalls: 0, costComparison: "NOT_RUN", results }, null, 2));
} finally { await rm(root, { recursive: true, force: true }); }
