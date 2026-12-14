// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REDACTION_STATE = Symbol.for("gatojs.log-redaction");

function spyOnStdout() {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  return vi.spyOn(process.stdout, "write").mockImplementation(() => true);
}

function stubProduction(extra: Record<string, string | undefined> = {}) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TARGET_ENV", undefined);
  vi.stubEnv("LOG_FORMAT", "json");
  vi.stubEnv("LOG_LEVEL", "info");
  vi.stubEnv("OTEL_SERVICE_NAME", undefined);
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
  vi.stubEnv("BETTER_AUTH_SECRET", undefined);
  for (const [key, value] of Object.entries(extra)) {
    vi.stubEnv(key, value);
  }
}

async function freshLogger() {
  vi.resetModules();
  return (await import("@/shared/lib/logger")).logger;
}

function firstLine(stdout: ReturnType<typeof spyOnStdout>) {
  return JSON.parse(String(stdout.mock.calls[0][0]));
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, REDACTION_STATE);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, REDACTION_STATE);
});

describe("logger review: env secrets and keys", () => {
  it("redacts SMTP_PASS and ENCRYPTION_MASTER_KEY values inside a message", async () => {
    stubProduction({
      SMTP_PASS: "smtp-pass-value-1",
      ENCRYPTION_MASTER_KEY: "master-key-value-1",
    });
    const stdout = spyOnStdout();
    const logger = await freshLogger();

    logger.info("login smtp-pass-value-1 then master-key-value-1");

    expect(firstLine(stdout).msg).toBe(
      "login [REDACTED:SMTP_PASS] then [REDACTED:ENCRYPTION_MASTER_KEY]",
    );
  });

  it("redacts the pass, pwd, masterKey and credentials attributes", async () => {
    stubProduction();
    const stdout = spyOnStdout();
    const logger = await freshLogger();

    logger.info("cfg", {
      pass: "p1",
      pwd: "p2",
      masterKey: "p3",
      credentials: { user: "u" },
      monkey: "banana",
      keyboard: "en",
    });

    const line = firstLine(stdout);
    expect(line.pass).toBe("[REDACTED]");
    expect(line.pwd).toBe("[REDACTED]");
    expect(line.masterKey).toBe("[REDACTED]");
    expect(line.credentials).toBe("[REDACTED]");
    expect(line.monkey).toBe("banana");
    expect(line.keyboard).toBe("en");
  });
});

describe("logger review: attribute size cap", () => {
  it("replaces an attribute above 32768 bytes with a truncated marker and keeps its siblings", async () => {
    stubProduction();
    const stdout = spyOnStdout();
    const logger = await freshLogger();

    logger.info("big", {
      blob: Array.from({ length: 50 }, () => "x".repeat(2000)),
      ok: "yes",
    });

    const line = firstLine(stdout);
    expect(line.blob).toBe("[TRUNCATED]");
    expect(line.ok).toBe("yes");
  });

  it("keeps a small attribute as is", async () => {
    stubProduction();
    const stdout = spyOnStdout();
    const logger = await freshLogger();

    logger.info("small", { list: ["a", "b"] });

    expect(firstLine(stdout).list).toBe('["a","b"]');
  });

  it("renders a Buffer attribute as a byte count", async () => {
    stubProduction();
    const stdout = spyOnStdout();
    const logger = await freshLogger();

    logger.info("file", { content: Buffer.from("abcdef") });

    expect(firstLine(stdout).content).toBe("[Binary 6 bytes]");
  });

  it("does not hang on an attribute with 300000 keys", async () => {
    stubProduction();
    const stdout = spyOnStdout();
    const logger = await freshLogger();
    const huge: Record<string, number> = {};
    for (let index = 0; index < 300000; index += 1) {
      huge[`k${index}`] = index;
    }

    logger.info("huge", { huge });

    expect(String(firstLine(stdout).huge).length).toBeLessThan(32768);
  });
});
