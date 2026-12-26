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

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    gatoConfig: {
      ...(original.gatoConfig as object),
      auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
    },
  };
});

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
  vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", undefined);
  vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", undefined);
  vi.stubEnv("AUTH_GITHUB_CLIENT_ID", undefined);
  vi.stubEnv("AUTH_GITHUB_CLIENT_SECRET", undefined);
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

describe("register: auth.socialProviders from gato.config against the provider env", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("listed google and github without keys on TARGET_ENV=test → a warning per provider, no exit", async () => {
    stubValidEnv();
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
    expect(output.warn.mock.calls.map((call) => call[0])).toEqual(
      expect.arrayContaining([
        "auth.socialProviders lists google but AUTH_GOOGLE_CLIENT_ID and AUTH_GOOGLE_CLIENT_SECRET are not set: its button is hidden",
        "auth.socialProviders lists github but AUTH_GITHUB_CLIENT_ID and AUTH_GITHUB_CLIENT_SECRET are not set: its button is hidden",
      ]),
    );
  });

  it("listed google with a half-set pair → exit(1) with the half-configured line", async () => {
    stubValidEnv();
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "google-id");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit.mock.calls).toEqual([[1]]);
    expect(output.error.mock.calls[0][0]).toContain(
      "- AUTH_GOOGLE_CLIENT_ID: social provider google is half-configured: AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET must all be set or all be omitted (missing: AUTH_GOOGLE_CLIENT_SECRET)",
    );
  });

  it("listed providers with complete pairs → no exit and no social warning", async () => {
    stubValidEnv();
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "google-id");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "google-secret");
    vi.stubEnv("AUTH_GITHUB_CLIENT_ID", "github-id");
    vi.stubEnv("AUTH_GITHUB_CLIENT_SECRET", "github-secret");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(
      output.warn.mock.calls.filter((call) =>
        String(call[0]).includes("auth.socialProviders"),
      ),
    ).toEqual([]);
  });
});
