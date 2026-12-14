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

describe("src/shared/lib/logging-setup.ts", () => {
  const relative = "src/shared/lib/logging-setup.ts";

  it("imports nothing from next, react or the generated client registry", () => {
    const text = source(relative);

    expect(text).not.toMatch(/from "next(\/|-intl|")/);
    expect(text).not.toMatch(/from "react(\/|-dom|")/);
    expect(text).not.toContain("modules.client.generated");
  });
});
