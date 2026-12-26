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

const telemetryLoads = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/features/devtools/services/telemetry", async (importOriginal) => {
  telemetryLoads.count += 1;
  return importOriginal();
});

beforeEach(() => {
  clearProjectEnv();
});

describe("register in production", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("never imports the devtools telemetry module, with every devtools switch on", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TARGET_ENV", "e2e");
    vi.stubEnv("GATO_DEVTOOLS", "true");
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
    vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
    vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
    vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("REDIS_PASSWORD", undefined);
    vi.stubEnv("SMTP_URL", "smtp://127.0.0.1:1025");
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined as never);
    vi.spyOn(console, "error").mockImplementation(() => {});

    await register();

    expect(exit).not.toHaveBeenCalled();
    expect(telemetryLoads.count).toBe(0);
  });
});
