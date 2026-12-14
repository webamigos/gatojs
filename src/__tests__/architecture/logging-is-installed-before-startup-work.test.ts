// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function source(relative: string): string {
  return fs.readFileSync(path.join(repoRoot, relative), "utf8");
}

function indexOfCall(text: string, call: string): number {
  return text.indexOf(call);
}

describe("src/instrumentation.ts", () => {
  const text = source("src/instrumentation.ts");

  it("calls installLogging with the generated sinks and the gato config", () => {
    expect(text).toMatch(
      /installLogging\(\{\s*sinks: logSinks,\s*config: gatoConfig,?\s*\}\)/,
    );
  });

  it("installs logging before the endpoint early return", () => {
    const install = indexOfCall(text, "installLogging(");
    const earlyReturn = indexOfCall(text, "if (!endpoint && !hasDevtools)");

    expect(install).toBeGreaterThan(-1);
    expect(earlyReturn).toBeGreaterThan(-1);
    expect(install).toBeLessThan(earlyReturn);
  });

  it("installs logging after the environment is verified", () => {
    const verify = indexOfCall(text, "verifyEnvOnStartup(process.env");
    const install = indexOfCall(text, "installLogging(");

    expect(verify).toBeGreaterThan(-1);
    expect(verify).toBeLessThan(install);
  });

  it("installs logging once", () => {
    expect(text.split("installLogging(")).toHaveLength(2);
  });
});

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

describe("src/shared/lib/logging-setup.ts", () => {
  const relative = "src/shared/lib/logging-setup.ts";

  it("imports nothing from next, react or the generated client registry", () => {
    const text = source(relative);

    expect(text).not.toMatch(/from "next(\/|-intl|")/);
    expect(text).not.toMatch(/from "react(\/|-dom|")/);
    expect(text).not.toContain("modules.client.generated");
  });
});
