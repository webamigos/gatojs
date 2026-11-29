// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { JobsOptions } from "bullmq";
import { describe, expect, it } from "vitest";
import type { QueueAddOptions } from "../outbox/relay";

const bullmqRoot = path.resolve(
  import.meta.dirname,
  "../../../../node_modules/bullmq",
);

function javascriptFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => path.join(directory, file));
}

describe("installed bullmq", () => {
  it("is 6.7.10", () => {
    const manifest: unknown = JSON.parse(
      readFileSync(path.join(bullmqRoot, "package.json"), "utf8"),
    );

    expect(manifest).toMatchObject({ version: "6.7.10" });
  });

  it("types deduplication with keepLastIfActive", () => {
    const options: JobsOptions = {
      deduplication: { id: "x", keepLastIfActive: true },
    };

    expect(options.deduplication).toEqual({ id: "x", keepLastIfActive: true });
  });

  it("accepts the relay's add options as JobsOptions", () => {
    const relayOptions: QueueAddOptions = {
      jobId: "invoices.render-pdf-0123456789abcdef0123456789abcdef01234567",
      attempts: 3,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 5000 },
      deduplication: { id: "c-hash", keepLastIfActive: true },
    };
    const options: JobsOptions = relayOptions;

    expect(options.deduplication).toEqual({
      id: "c-hash",
      keepLastIfActive: true,
    });
  });

  it("reads keepLastIfActive in its runtime code", () => {
    const readers = javascriptFiles(path.join(bullmqRoot, "dist/cjs")).filter(
      (file) => readFileSync(file, "utf8").includes("keepLastIfActive"),
    );

    expect(readers.length).toBeGreaterThan(0);
  });
});
