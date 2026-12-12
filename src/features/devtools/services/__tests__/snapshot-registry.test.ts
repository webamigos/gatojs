// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { CORE_ENV_NAMES } from "@gatojs/env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readSnapshot } from "../snapshot";
import { credentialUrl } from "./credential-url";

const state = JSON.parse(
  readFileSync(path.join(process.cwd(), ".gato/state.json"), "utf8"),
) as {
  gatoFormat: number;
  modules: Record<string, { version: string }>;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("readSnapshot over the assembled registry", () => {
  it("lists devtools with the core version from .gato/state.json", () => {
    const devtools = readSnapshot().modules.find(
      (entry) => entry.key === "devtools",
    );
    expect(devtools?.version).toBe(state.modules.core.version);
  });

  it("reports the core and the gatoFormat from .gato/state.json", () => {
    expect(readSnapshot().core).toEqual({
      version: state.modules.core.version,
      gatoFormat: state.gatoFormat,
    });
  });

  it("lists the core variable names on a core module", () => {
    const dashboard = readSnapshot().modules.find(
      (entry) => entry.key === "dashboard",
    );
    expect(dashboard?.env.map((entry) => entry.name)).toEqual([
      ...CORE_ENV_NAMES,
    ]);
  });

  it("marks DATABASE_URL present on a core module when it is set", () => {
    vi.stubEnv(
      "DATABASE_URL",
      credentialUrl("postgresql", "u", "p", "h:5432/d"),
    );
    const dashboard = readSnapshot().modules.find(
      (entry) => entry.key === "dashboard",
    );
    expect(dashboard?.env).toContainEqual({
      name: "DATABASE_URL",
      present: true,
    });
  });

  it("reads the target from the process environment", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "staging");
    expect(readSnapshot().target).toEqual({
      targetEnv: "staging",
      nodeEnv: "development",
    });
  });

  it("reads provider presence from the process environment without leaking it", () => {
    vi.stubEnv("MAIL_PROVIDER", "console");
    vi.stubEnv(
      "REDIS_URL",
      credentialUrl("redis", "user", "topsecret", "redishost:6379"),
    );
    const snapshot = readSnapshot();
    expect(snapshot.providers.mail).toBe("console");
    expect(snapshot.providers.redis).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain("topsecret");
    expect(JSON.stringify(snapshot)).not.toContain("redishost");
  });

  it.runIf("uploads" in state.modules)(
    "lists uploads with its commands, events and version when the module is installed",
    () => {
      const uploads = readSnapshot().modules.find(
        (entry) => entry.key === "uploads",
      );
      expect(uploads?.version).toBe(state.modules.uploads?.version);
      expect(uploads?.commands).toContain("uploads.delete");
      expect(uploads?.events).toContain("uploads.deleted");
    },
  );

  it.runIf("jobs" in state.modules)("marks jobs as admin-only", () => {
    const jobs = readSnapshot().modules.find((entry) => entry.key === "jobs");
    expect(jobs?.access).toBe("admin-only");
  });
});
