// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");

function source(relative: string): string {
  return fs.readFileSync(path.join(repoRoot, relative), "utf8");
}

function indexOfCall(text: string, call: string): number {
  return text.indexOf(call);
}

describe("src/features/jobs/worker/main.ts", () => {
  const text = source("src/features/jobs/worker/main.ts");

  it("installs logging before startTelemetry is called", () => {
    const install = indexOfCall(text, "installLogging(");
    const telemetry = indexOfCall(text, "startTelemetry(");

    expect(install).toBeGreaterThan(-1);
    expect(telemetry).toBeGreaterThan(-1);
    expect(install).toBeLessThan(telemetry);
  });

  it("installs logging once, with the generated sinks and the gato config", () => {
    expect(text.split("installLogging(")).toHaveLength(2);
    expect(text).toMatch(
      /installLogging\(\{\s*sinks: logSinks,\s*config: gatoConfig,/,
    );
  });

  it("names the worker service after OTEL_SERVICE_NAME or the project slug with a -worker suffix", () => {
    expect(text).toContain("-worker`");
    expect(text).toContain("OTEL_SERVICE_NAME");
    expect(text).toContain("project.slug");
  });

  it("flushes the log sinks on shutdown with the shared timeout constant", () => {
    expect(text).toMatch(
      /flushLogSinks:\s*\(\)\s*=>\s*flushLogSinks\(LOG_SINK_FLUSH_TIMEOUT_MS\)/,
    );
  });
});
