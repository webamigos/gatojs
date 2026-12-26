// @vitest-environment node
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { register } from "@/instrumentation";
import { clearProjectEnv } from "@/test/project-env";

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  mailTransportDescriptors: [{ id: "ses", module: "mail-ses", enabled: true }],
}));

function stubValidEnv() {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", undefined);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("TARGET_ENV", "test");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/wa",
  );
  vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("EMAIL_FROM", "Gato Project <noreply@example.com>");
  vi.stubEnv("AUTH_PUBLIC_SIGNUP", "");
  vi.stubEnv("MULTI_ORG", "");
  vi.stubEnv("ADMIN_IMPERSONATION", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", undefined);
  vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("REDIS_PASSWORD", undefined);
  vi.stubEnv("SMTP_URL", undefined);
  vi.stubEnv("SMTP_HOST", undefined);
  vi.stubEnv("RESEND_API_KEY", undefined);
}

function spyOnStartupOutput() {
  return {
    exit: vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined as never),
    error: vi.spyOn(console, "error").mockImplementation(() => {}),
    warn: vi.spyOn(console, "warn").mockImplementation(() => {}),
  };
}

beforeEach(() => {
  clearProjectEnv();
});

describe("register: MAIL_PROVIDER against the generated mail transport descriptors", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("MAIL_PROVIDER=ses with an enabled ses descriptor → no report and no exit", async () => {
    stubValidEnv();
    vi.stubEnv("MAIL_PROVIDER", "ses");
    vi.stubEnv("SES_REGION", "eu-west-1");
    const output = spyOnStartupOutput();

    await register();

    expect(output.error.mock.calls).toEqual([]);
    expect(output.exit).not.toHaveBeenCalled();
  });

  it("MAIL_PROVIDER=sess → exit(1) with a report naming the unknown provider and suggesting ses", async () => {
    stubValidEnv();
    vi.stubEnv("MAIL_PROVIDER", "sess");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit.mock.calls).toEqual([[1]]);
    expect(output.error).toHaveBeenCalledTimes(1);
    expect(output.error.mock.calls[0][0]).toContain(
      '- MAIL_PROVIDER: unknown mail provider; known: smtp, console, ses (did you mean "ses"?)',
    );
    expect(output.error.mock.calls[0][0]).not.toContain("sess");
  });
});
