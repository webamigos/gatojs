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
import { clearProjectEnv } from "@/test/project-env";

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  mailTransportDescriptors: [{ id: "ses", module: "mail-ses", enabled: true }],
}));

const originalArgv = process.argv;

function stubValidEnv() {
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

async function runWorker(args: readonly string[]) {
  const exitCodes: Parameters<typeof process.exit>[0][] = [];
  let hasStopped = false;
  // WHY: a real exit ends the process, so a clean one must not run on into the worker start;
  // main() reports the thrown stop with a second exit, which a stopped process never reaches.
  vi.spyOn(process, "exit").mockImplementation((code) => {
    if (hasStopped) {
      return undefined as never;
    }
    exitCodes.push(code);
    if (code === 0) {
      hasStopped = true;
      throw new Error("the process has exited");
    }
    return undefined as never;
  });
  const stderr = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  process.argv = [...originalArgv.slice(0, 2), ...args];
  vi.resetModules();
  await import("@/features/jobs/worker/main");
  await vi.waitFor(() => expect(exitCodes).not.toEqual([]), {
    timeout: 20_000,
  });
  const written = stderr.mock.calls.map(([chunk]) => String(chunk)).join("");
  return { exitCodes, written };
}

const runWorkerCheck = () => runWorker(["--check"]);

beforeEach(() => {
  clearProjectEnv();
});

describe("worker --check: MAIL_PROVIDER against the generated mail transport descriptors", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    process.argv = originalArgv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("MAIL_PROVIDER=ses with an enabled ses descriptor → the env check passes and the worker exits 0", async () => {
    stubValidEnv();
    vi.stubEnv("MAIL_PROVIDER", "ses");
    vi.stubEnv("SES_REGION", "eu-west-1");

    const { exitCodes, written } = await runWorkerCheck();

    expect(written).not.toContain("MAIL_PROVIDER");
    expect(exitCodes).toEqual([0]);
  }, 60_000);

  it("MAIL_PROVIDER=sess → verifyEnv throws naming the unknown provider with ses among the known ids, and the worker exits 1", async () => {
    stubValidEnv();
    vi.stubEnv("MAIL_PROVIDER", "sess");

    const { exitCodes, written } = await runWorkerCheck();

    expect(written).toContain(
      '- MAIL_PROVIDER: unknown mail provider; known: smtp, console, ses (did you mean "ses"?)',
    );
    expect(exitCodes).toEqual([1]);
  }, 60_000);
});

describe("worker start with an invalid environment", () => {
  afterEach(() => {
    process.argv = originalArgv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("exits 1 and names the variable before it connects to anything", async () => {
    stubValidEnv();
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    vi.stubEnv("DATABASE_URL", "postgresql://127.0.0.1:1/unused");
    vi.stubEnv("MAIL_PROVIDER", "sess");

    const { exitCodes, written } = await runWorker([]);

    expect(written).toContain("- MAIL_PROVIDER: unknown mail provider; known:");
    expect(exitCodes).toEqual([1]);
  }, 60_000);
});
