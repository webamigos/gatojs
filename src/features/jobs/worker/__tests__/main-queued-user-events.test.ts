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

const { state } = vi.hoisted(() => ({
  state: { subscribers: {} as Record<string, unknown> },
}));

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get moduleSubscribers() {
    return [{ module: "jobs", value: state.subscribers }];
  },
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
  vi.stubEnv("MAIL_PROVIDER", undefined);
}

async function runWorkerCheck() {
  const exit = vi
    .spyOn(process, "exit")
    .mockImplementation(() => undefined as never);
  const stderr = vi
    .spyOn(process.stderr, "write")
    .mockImplementation(() => true);
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  process.argv = [...originalArgv.slice(0, 2), "--check"];
  vi.resetModules();
  await import("@/features/jobs/worker/main");
  await vi.waitFor(() => expect(exit).toHaveBeenCalled(), { timeout: 20_000 });
  const written = stderr.mock.calls.map(([chunk]) => String(chunk)).join("");
  return { exitCodes: exit.mock.calls.map(([code]) => code), written };
}

function queued(id: string) {
  return {
    id,
    queued: { job: "jobs.outbox-prune", payload: () => ({}) },
  };
}

beforeEach(() => {
  clearProjectEnv();
});

describe("worker --check with a queued subscriber of a user event", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    process.argv = originalArgv;
    state.subscribers = {};
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("exits 0 when the subscriber names a system job", async () => {
    stubValidEnv();
    state.subscribers = {
      "account.profile-updated": queued("jobs.person"),
    };

    const { exitCodes, written } = await runWorkerCheck();

    expect(written).toBe("");
    expect(exitCodes).toEqual([0]);
  }, 60_000);

  it("exits 1 for an organization event with a system job, and names only that subscriber", async () => {
    stubValidEnv();
    state.subscribers = {
      "account.profile-updated": queued("jobs.person"),
      "organizations.timezone-changed": queued("jobs.zone"),
    };

    const { exitCodes, written } = await runWorkerCheck();

    expect(written).toBe(
      "- jobs.zone: a queued subscriber needs an organization job\n",
    );
    expect(exitCodes).toEqual([1]);
  }, 60_000);
});
