// @vitest-environment node
import { logs } from "@opentelemetry/api-logs";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fc, test } from "@fast-check/vitest";
import { project } from "@/shared/config/project";

const exporter = new InMemoryLogRecordExporter();
const provider = new LoggerProvider({
  processors: [new SimpleLogRecordProcessor({ exporter })],
});

const REDACTION_STATE = Symbol.for("gatojs.log-redaction");
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln";
const TIME = "2026-12-14T10:00:00.000Z";

function spyOnOutputs() {
  return {
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    stdout: vi.spyOn(process.stdout, "write").mockImplementation(() => true),
    stderr: vi.spyOn(process.stderr, "write").mockImplementation(() => true),
  };
}

function stdoutLines(output: ReturnType<typeof spyOnOutputs>): string[] {
  return output.stdout.mock.calls.map((call) => String(call[0]));
}

function firstLine(output: ReturnType<typeof spyOnOutputs>) {
  return JSON.parse(stdoutLines(output)[0]);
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

async function freshModule() {
  vi.resetModules();
  return import("@/shared/lib/logger");
}

async function freshLogger() {
  return (await freshModule()).logger;
}

async function exportedRecords() {
  await provider.forceFlush();
  return exporter.getFinishedLogRecords();
}

beforeAll(() => {
  logs.setGlobalLoggerProvider(provider);
});

afterAll(async () => {
  logs.disable();
  await provider.shutdown();
});

beforeEach(() => {
  exporter.reset();
  Reflect.deleteProperty(globalThis, REDACTION_STATE);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(TIME));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, REDACTION_STATE);
});

describe("logger redaction: JSON output", () => {
  it("redacts a sensitive attribute key", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("login", { password: "hunter22" });

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"login","service":"${project.slug}","password":"[REDACTED]"}\n`,
    ]);
  });

  it("redacts keys inside nested objects before they are serialized", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("u", { user: { apiKey: "k1", id: "u1" } });

    expect(firstLine(output).user).toBe('{"apiKey":"[REDACTED]","id":"u1"}');
    expect(stdoutLines(output)[0]).toContain(
      '"user":"{\\"apiKey\\":\\"[REDACTED]\\",\\"id\\":\\"u1\\"}"',
    );
  });

  it("redacts keys inside arrays of objects", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("rows", { rows: [{ token: "t1", id: 1 }] });

    expect(firstLine(output).rows).toBe('[{"token":"[REDACTED]","id":1}]');
  });

  it.each([
    "password",
    "apiKey",
    "API_KEY",
    "x-api-key",
    "accessToken",
    "Authorization",
    "cookie",
    "privateKey",
    "hashedKey",
    "client_secret",
  ])("redacts the attribute key %s", async (key) => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("m", { [key]: "value-1" });

    expect(firstLine(output)[key]).toBe("[REDACTED]");
  });

  it("keeps identifiers readable and redacts secret shapes", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("x", {
      sessionId: "s-1",
      apiKeyId: "k-1",
      purposeKey: "avatar",
      sessionToken: "abc",
      invitationId: "inv-1",
    });

    const line = firstLine(output);
    expect(line.sessionId).toBe("s-1");
    expect(line.apiKeyId).toBe("k-1");
    expect(line.purposeKey).toBe("avatar");
    expect(line.sessionToken).toBe("[REDACTED]");
    expect(line.invitationId).toBe("[REDACTED]");
  });

  it("redacts credentials in a connection string in the message", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info(`connect ${["postgres://app", "pw@db:5432/app"].join(":")}`);

    expect(firstLine(output).msg).toBe(
      "connect postgres://[REDACTED]@db:5432/app",
    );
  });

  it("redacts credentials in a url attribute and keeps the rest", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("m", {
      url: ["https://user", "pass@example.com/path"].join(":"),
    });

    expect(firstLine(output).url).toBe("https://[REDACTED]@example.com/path");
  });

  it("redacts a jwt in the message and in an attribute", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info(`bearer ${JWT}`, { header: `x ${JWT}` });

    const line = firstLine(output);
    expect(line.msg).toBe("bearer [REDACTED:JWT]");
    expect(line.header).toBe("x [REDACTED:JWT]");
  });

  it("redacts the value of a secret env variable in the message and in attributes", async () => {
    stubProduction({ BETTER_AUTH_SECRET: "s3cr3t-value-123" });
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.warn("bad s3cr3t-value-123", { detail: "x s3cr3t-value-123 y" });

    const line = firstLine(output);
    expect(line.msg).toBe("bad [REDACTED:BETTER_AUTH_SECRET]");
    expect(line.detail).toBe("x [REDACTED:BETTER_AUTH_SECRET] y");
    expect(line.level).toBe("warn");
  });

  it("picks up a secret env value set after the module loaded but before the first entry", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();
    vi.stubEnv("BETTER_AUTH_SECRET", "late-secret-value-9");

    logger.info("late-secret-value-9");

    expect(firstLine(output).msg).toBe("[REDACTED:BETTER_AUTH_SECRET]");
  });

  it("does not redact a secret env value shorter than eight characters", async () => {
    stubProduction({ BETTER_AUTH_SECRET: "short" });
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("short");

    expect(firstLine(output).msg).toBe("short");
  });

  it("masks an address in an attribute and in the message", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("mail", { to: "john@example.com" });
    logger.info("from a@b.co");

    expect(firstLine(output).to).toBe("jo**@example.com");
    expect(JSON.parse(stdoutLines(output)[1]).msg).toBe("from *@b.co");
  });

  it("masks addresses inside nested attributes and arrays", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("m", {
      user: { email: "john@example.com" },
      cc: ["ann@example.com", "bob@example.com"],
    });

    const line = firstLine(output);
    expect(line.user).toBe('{"email":"jo**@example.com"}');
    expect(line.cc).toBe('["an*@example.com","bo*@example.com"]');
  });

  it("masks several addresses in one message", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.error("delivery to a@b.co, john@example.com failed");

    expect(firstLine(output).msg).toBe(
      "delivery to *@b.co, jo**@example.com failed",
    );
  });

  it("keeps text that only looks similar to an address", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("meet @ 5pm, ping @handle", { note: "trailing@" });

    const line = firstLine(output);
    expect(line.msg).toBe("meet @ 5pm, ping @handle");
    expect(line.note).toBe("trailing@");
  });

  it("passes harmless entries through unchanged", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("Application started", { port: 3000, ok: true, name: "Ann" });

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"Application started","service":"${project.slug}","port":3000,"ok":true,"name":"Ann"}\n`,
    ]);
  });

  it("writes a message-only entry without attributes", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("plain");

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"plain","service":"${project.slug}"}\n`,
    ]);
  });

  it("truncates a long string attribute", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("big", { note: "a".repeat(2500) });

    expect(firstLine(output).note).toBe(`${"a".repeat(2000)}[TRUNCATED 500]`);
  });

  it("does not mutate the caller's attributes", async () => {
    stubProduction();
    spyOnOutputs();
    const logger = await freshLogger();
    const attributes = { password: "hunter22", user: { token: "t" } };

    logger.info("login", attributes);

    expect(attributes).toEqual({ password: "hunter22", user: { token: "t" } });
  });

  test.prop(
    [
      fc.stringMatching(/^[a-z0-9]{1,12}$/),
      fc.stringMatching(/^[a-z]{2,8}\.[a-z]{2,3}$/),
    ],
    { numRuns: 15 },
  )(
    "an address never reaches the output in the clear",
    async (local, domain) => {
      vi.restoreAllMocks();
      stubProduction();
      const output = spyOnOutputs();
      const logger = await freshLogger();

      logger.info(`to ${local}@${domain}`, { to: `${local}@${domain}` });

      const written = stdoutLines(output).join("");
      expect(written).not.toContain(`${local}@${domain}`);
      expect(written).toContain(`@${domain}`);
    },
  );

  test.prop([fc.stringMatching(/^[a-zA-Z0-9]{8,24}$/)], { numRuns: 15 })(
    "a password value never reaches the output",
    async (tail) => {
      vi.restoreAllMocks();
      stubProduction();
      const output = spyOnOutputs();
      const logger = await freshLogger();
      const value = `pw-${tail}`;

      logger.info("login", { password: value, nested: { password: value } });

      expect(stdoutLines(output).join("")).not.toContain(value);
    },
  );
});

describe("logger redaction: errors", () => {
  it("keeps the class name and redacts the message and the stack", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.error("send", {
      error: new TypeError(`token ${JWT} for john@example.com`),
    });

    const line = firstLine(output);
    expect(line["error.type"]).toBe("TypeError");
    expect(line["error.message"]).toBe(
      "token [REDACTED:JWT] for jo**@example.com",
    );
    expect(
      line["error.stacktrace"].startsWith(
        "TypeError: token [REDACTED:JWT] for jo**@example.com",
      ),
    ).toBe(true);
    expect(stdoutLines(output)[0]).not.toContain(JWT);
    expect(stdoutLines(output)[0]).not.toContain("john@example.com");
  });

  it("redacts secrets in stack frames", async () => {
    stubProduction({ BETTER_AUTH_SECRET: "s3cr3t-value-123" });
    const output = spyOnOutputs();
    const logger = await freshLogger();
    const error = new RangeError("boom");
    error.stack = "RangeError: boom\n    at run (/srv/s3cr3t-value-123.js:1:1)";

    logger.error("x", { error });

    const line = firstLine(output);
    expect(line["error.type"]).toBe("RangeError");
    expect(line["error.stacktrace"]).toBe(
      "RangeError: boom\n    at run (/srv/[REDACTED:BETTER_AUTH_SECRET].js:1:1)",
    );
  });

  it("keeps a custom error name", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();
    const error = new Error("nope");
    error.name = "KeyLimitError";

    logger.error("x", { error });

    expect(firstLine(output)["error.type"]).toBe("KeyLimitError");
  });

  it("writes no stacktrace for an error without a stack", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();
    const error = new TypeError("plain");
    error.stack = undefined;

    logger.error("x", { error });

    const line = firstLine(output);
    expect(line["error.type"]).toBe("TypeError");
    expect(line["error.message"]).toBe("plain");
    expect(line).not.toHaveProperty("error.stacktrace");
  });

  it("redacts an error held under a sensitive key", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.error("x", { token: new Error("bad john@example.com") });

    const line = firstLine(output);
    expect(line.token).toBe("[REDACTED]");
    expect(stdoutLines(output)[0]).not.toContain("john@example.com");
  });
});

describe("logger redaction: every output", () => {
  it("redacts the record exported through OpenTelemetry", async () => {
    stubProduction();
    spyOnOutputs();
    const logger = await freshLogger();

    logger.info("login", { password: "hunter22" });

    const records = await exportedRecords();
    expect(records).toHaveLength(1);
    expect(records[0].body).toBe("login");
    expect(records[0].attributes).toStrictEqual({ password: "[REDACTED]" });
  });

  it("redacts the exported message, email, nested object and error", async () => {
    stubProduction();
    spyOnOutputs();
    const logger = await freshLogger();

    logger.error(`connect ${["postgres://app", "pw@db:5432/app"].join(":")}`, {
      to: "john@example.com",
      user: { apiKey: "k1" },
      error: new TypeError("x john@example.com"),
    });

    const [record] = await exportedRecords();
    expect(record.body).toBe("connect postgres://[REDACTED]@db:5432/app");
    expect(record.attributes.to).toBe("jo**@example.com");
    expect(record.attributes.user).toBe('{"apiKey":"[REDACTED]"}');
    expect(record.attributes["error.type"]).toBe("TypeError");
    expect(record.attributes["error.message"]).toBe("x jo**@example.com");
  });

  it("redacts the development console output", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("LOG_FORMAT", undefined);
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("login", { password: "hunter22" });

    expect(output.log).toHaveBeenCalledTimes(1);
    expect(output.log).toHaveBeenCalledWith("[INFO] login", {
      password: "[REDACTED]",
    });
    expect(output.stdout).not.toHaveBeenCalled();
  });

  it("redacts the console message and nested attributes in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("LOG_FORMAT", undefined);
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.warn("to john@example.com", { user: { apiKey: "k1", id: "u1" } });

    expect(output.warn).toHaveBeenCalledWith("[WARN] to jo**@example.com", {
      user: { apiKey: "[REDACTED]", id: "u1" },
    });
  });

  it("redacts an error shown on the development console and keeps it an error", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("LOG_FORMAT", undefined);
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.error("send", { error: new TypeError("x john@example.com") });

    const [message, attributes] = output.error.mock.calls[0];
    expect(message).toBe("[ERROR] send");
    expect(attributes.error).toBeInstanceOf(Error);
    expect(attributes.error.name).toBe("TypeError");
    expect(attributes.error.message).toBe("x jo**@example.com");
    expect(String(attributes.error.stack)).not.toContain("john@example.com");
  });
});

describe("logger redaction: project keys", () => {
  it("redacts configured keys, ignoring case and separators", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });
    logger.info("pay", {
      IBAN: "PL61109010140000071219812874",
      customer_iban: "x",
    });

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"pay","service":"${project.slug}","IBAN":"[REDACTED]","customer_iban":"[REDACTED]"}\n`,
    ]);
  });

  it("matches configured keys that carry separators against plain keys", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["vat_id"] });
    logger.info("x", { vatId: "1", VAT_ID: "2", "vat-id": "3" });

    const line = firstLine(output);
    expect(line.vatId).toBe("[REDACTED]");
    expect(line.VAT_ID).toBe("[REDACTED]");
    expect(line["vat-id"]).toBe("[REDACTED]");
  });

  it("redacts configured keys at depth and keeps the other keys", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });
    logger.info("x", { rows: [{ iban: "PL61", name: "Ann" }] });

    expect(firstLine(output).rows).toBe('[{"iban":"[REDACTED]","name":"Ann"}]');
  });

  it("redacts configured keys in the exported record and on the console", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("LOG_FORMAT", undefined);
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });
    logger.info("pay", { iban: "PL61" });

    expect(output.log).toHaveBeenCalledWith("[INFO] pay", {
      iban: "[REDACTED]",
    });
    const [record] = await exportedRecords();
    expect(record.attributes).toStrictEqual({ iban: "[REDACTED]" });
  });

  it("does not redact a project key before it is configured", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("pay", { iban: "PL61" });

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"pay","service":"${project.slug}","iban":"PL61"}\n`,
    ]);
  });

  it("keeps the built-in keys after configuring project keys", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });
    logger.info("x", { password: "p", iban: "i", name: "Ann" });

    const line = firstLine(output);
    expect(line.password).toBe("[REDACTED]");
    expect(line.iban).toBe("[REDACTED]");
    expect(line.name).toBe("Ann");
  });

  it("applies keys configured through another module instance", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const first = await freshModule();
    first.configureLogRedaction({ keys: ["iban"] });
    const second = await freshModule();

    second.logger.info("pay", { iban: "PL61" });

    expect(firstLine(output).iban).toBe("[REDACTED]");
  });

  it("stores the keys on globalThis under the shared symbol", async () => {
    stubProduction();
    const { configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });

    expect(Reflect.has(globalThis, REDACTION_STATE)).toBe(true);
  });

  it("replaces earlier keys when configured again", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: ["iban"] });
    configureLogRedaction({ keys: ["pesel"] });
    logger.info("x", { iban: "i", pesel: "p" });

    const line = firstLine(output);
    expect(line.iban).toBe("i");
    expect(line.pesel).toBe("[REDACTED]");
  });

  it("accepts an empty key list", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const { logger, configureLogRedaction } = await freshModule();

    configureLogRedaction({ keys: [] });
    logger.info("x", { iban: "i", password: "p" });

    const line = firstLine(output);
    expect(line.iban).toBe("i");
    expect(line.password).toBe("[REDACTED]");
  });
});

describe("logger redaction: failure", () => {
  function throwingAttributes() {
    return {
      get boom(): string {
        throw new Error("getter");
      },
    };
  }

  it("writes the entry with a fixed message and no attributes, and does not throw", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    expect(() => logger.info("x", throwingAttributes())).not.toThrow();

    expect(stdoutLines(output)).toEqual([
      `{"time":"${TIME}","level":"info","msg":"[REDACTION_FAILED]","service":"${project.slug}"}\n`,
    ]);
  });

  it("never writes the raw message when redaction fails", async () => {
    stubProduction();
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.error(`token ${JWT} for john@example.com`, throwingAttributes());

    const written = stdoutLines(output).join("");
    expect(written).not.toContain(JWT);
    expect(written).not.toContain("john@example.com");
    expect(firstLine(output).msg).toBe("[REDACTION_FAILED]");
    expect(firstLine(output).level).toBe("error");
  });

  it("exports the fallback entry too", async () => {
    stubProduction();
    spyOnOutputs();
    const logger = await freshLogger();

    logger.info("secret-ish text", throwingAttributes());

    const [record] = await exportedRecords();
    expect(record.body).toBe("[REDACTION_FAILED]");
    expect(record.attributes).toStrictEqual({});
  });

  it("prints the fallback entry on the development console", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("LOG_FORMAT", undefined);
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnOutputs();
    const logger = await freshLogger();

    logger.info("raw text john@example.com", throwingAttributes());

    expect(output.log).toHaveBeenCalledWith("[INFO] [REDACTION_FAILED]");
  });

  it("writes nothing and does not throw for an entry below the level", async () => {
    stubProduction({ LOG_LEVEL: "warn" });
    const output = spyOnOutputs();
    const logger = await freshLogger();

    expect(() => logger.info("x", throwingAttributes())).not.toThrow();

    expect(output.stdout).not.toHaveBeenCalled();
    expect(output.log).not.toHaveBeenCalled();
    expect(await exportedRecords()).toHaveLength(0);
  });
});
