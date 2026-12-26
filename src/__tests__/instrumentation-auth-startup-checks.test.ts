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

const { authConfig, fakeTransports, signupFields, projectAuthPlugins } =
  vi.hoisted(() => ({
    authConfig: { current: {} as Record<string, unknown> },
    fakeTransports: { current: undefined as unknown[] | undefined },
    signupFields: { current: undefined as unknown[] | undefined },
    projectAuthPlugins: { current: [] as { id: string }[] },
  }));

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    get mailTransportDescriptors() {
      return fakeTransports.current ?? original.mailTransportDescriptors;
    },
    get signupFieldDefinitions() {
      return signupFields.current ?? original.signupFieldDefinitions;
    },
    get authPlugins() {
      return projectAuthPlugins.current;
    },
    get gatoConfig() {
      return {
        ...(original.gatoConfig as object),
        auth: authConfig.current,
      };
    },
  };
});

const MAIL_NEVER_ARRIVES =
  'auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive';
const OPEN_GAP =
  'AUTH_PUBLIC_SIGNUP=true with MULTI_ORG=true and auth.emailVerification "off": anyone can sign up with another person\'s address; set auth.emailVerification to "required"';
const TWO_PLUGINS =
  'auth.twoFactor is on, but authPlugins already contains a "two-factor" plugin. Remove that plugin or turn the setting off.';
const NOBODY_CAN_REGISTER =
  "auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them";

function companyField(required: boolean) {
  return [
    {
      module: "fixture",
      value: [
        {
          id: "fixture.company",
          kind: "text",
          label: "fixture.company-label",
          required,
        },
      ],
    },
  ];
}

function stubValidEnv(targetEnv: "staging" | "production") {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", undefined);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TARGET_ENV", targetEnv);
  vi.stubEnv("DATABASE_URL", "postgresql://localhost:5432/app");
  vi.stubEnv("BETTER_AUTH_SECRET", "k".repeat(40));
  vi.stubEnv("APP_URL", "https://app.example.com");
  vi.stubEnv("EMAIL_FROM", "Gato Project <noreply@example.com>");
  vi.stubEnv("AUTH_PUBLIC_SIGNUP", "");
  vi.stubEnv("MULTI_ORG", "");
  vi.stubEnv("ADMIN_IMPERSONATION", "");
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("API_KEY_PEPPER", "q".repeat(40));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
  vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "cd".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://redis.internal:6379");
  vi.stubEnv("REDIS_PASSWORD", undefined);
  vi.stubEnv("MAIL_PROVIDER", undefined);
  vi.stubEnv("SMTP_URL", "smtp://mail.internal:587");
  vi.stubEnv("SMTP_HOST", undefined);
  vi.stubEnv("RESEND_API_KEY", undefined);
}

function useConsoleMail() {
  vi.stubEnv("SMTP_URL", undefined);
  vi.stubEnv("MAIL_PROVIDER", "console");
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

function printed(spy: { mock: { calls: unknown[][] } }): string {
  return spy.mock.calls.map((call) => String(call[0])).join("\n");
}

beforeEach(() => {
  clearProjectEnv();
});

describe("register: auth startup checks", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterEach(() => {
    authConfig.current = {};
    fakeTransports.current = undefined;
    signupFields.current = undefined;
    projectAuthPlugins.current = [];
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("required verification with SMTP in production starts without an auth finding", async () => {
    stubValidEnv("production");
    authConfig.current = { emailVerification: "required" };
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.error)).not.toContain("auth.emailVerification");
    expect(printed(output.warn)).not.toContain("auth.emailVerification");
  });

  it("required verification with MAIL_PROVIDER=console in production prints the error and exits with 1", async () => {
    stubValidEnv("production");
    useConsoleMail();
    authConfig.current = { emailVerification: "required" };
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit.mock.calls).toEqual([[1]]);
    expect(printed(output.error)).toContain(MAIL_NEVER_ARRIVES);
    expect(printed(output.warn)).not.toContain(MAIL_NEVER_ARRIVES);
  });

  it("required verification with MAIL_PROVIDER=console in staging warns and keeps running", async () => {
    stubValidEnv("staging");
    useConsoleMail();
    authConfig.current = { emailVerification: "required" };
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.warn)).toContain(MAIL_NEVER_ARRIVES);
    expect(printed(output.error)).not.toContain(MAIL_NEVER_ARRIVES);
  });

  it("public multi-org sign-up with verification off in production warns and keeps running", async () => {
    stubValidEnv("production");
    vi.stubEnv("AUTH_PUBLIC_SIGNUP", "true");
    vi.stubEnv("MULTI_ORG", "true");
    authConfig.current = {};
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.warn)).toContain(OPEN_GAP);
    expect(printed(output.error)).not.toContain(OPEN_GAP);
  });

  it("public sign-up with a single organization and verification off adds no gap warning", async () => {
    stubValidEnv("production");
    vi.stubEnv("AUTH_PUBLIC_SIGNUP", "true");
    vi.stubEnv("MULTI_ORG", "false");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.warn)).not.toContain("auth.emailVerification");
  });

  it("public multi-org sign-up with required verification and SMTP adds no gap warning", async () => {
    stubValidEnv("staging");
    vi.stubEnv("AUTH_PUBLIC_SIGNUP", "true");
    vi.stubEnv("MULTI_ORG", "true");
    authConfig.current = { emailVerification: "required" };
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.warn)).not.toContain("auth.emailVerification");
  });

  it("the production build phase skips the auth checks even with required verification and console mail", async () => {
    stubValidEnv("production");
    useConsoleMail();
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    authConfig.current = { emailVerification: "required" };
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.error)).not.toContain(MAIL_NEVER_ARRIVES);
    expect(printed(output.warn)).not.toContain(MAIL_NEVER_ARRIVES);
  });

  it("a configured mail transport keeps the env valid so the open sign-up gap warning is still printed", async () => {
    stubValidEnv("production");
    vi.stubEnv("SMTP_URL", undefined);
    fakeTransports.current = [
      {
        id: "fake",
        module: "mail-fake",
        enabled: true,
        detectFrom: "FAKE_MAIL_TOKEN",
      },
    ];
    vi.stubEnv("FAKE_MAIL_TOKEN", "fake-token");
    vi.stubEnv("AUTH_PUBLIC_SIGNUP", "true");
    vi.stubEnv("MULTI_ORG", "true");
    authConfig.current = {};
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.warn)).toContain(OPEN_GAP);
  });

  it.each(["production", "staging"] as const)(
    "passwords off with a module's required sign-up field warns in %s and keeps running",
    async (targetEnv) => {
      stubValidEnv(targetEnv);
      authConfig.current = { magicLink: true, password: { enabled: false } };
      signupFields.current = companyField(true);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit).not.toHaveBeenCalled();
      expect(printed(output.warn)).toContain(NOBODY_CAN_REGISTER);
      expect(printed(output.error)).not.toContain(NOBODY_CAN_REGISTER);
    },
  );

  it.each([
    [
      "passwords off and an optional field",
      { magicLink: true, password: { enabled: false } },
      false,
    ],
    ["passwords on and a required field", { magicLink: true }, true],
  ] as const)(
    "%s adds no required sign-up field warning",
    async (_label, auth, required) => {
      stubValidEnv("production");
      authConfig.current = auth;
      signupFields.current = companyField(required);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit).not.toHaveBeenCalled();
      expect(printed(output.warn)).not.toContain(NOBODY_CAN_REGISTER);
    },
  );

  it.each(["production", "staging", "local"])(
    "two-factor on with a project's own two-factor plugin prints the error and exits with 1 in %s",
    async (targetEnv) => {
      stubValidEnv("production");
      vi.stubEnv("TARGET_ENV", targetEnv);
      authConfig.current = { twoFactor: true };
      projectAuthPlugins.current = [{ id: "passkey" }, { id: "two-factor" }];
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(printed(output.error)).toContain(TWO_PLUGINS);
      expect(printed(output.warn)).not.toContain(TWO_PLUGINS);
    },
  );

  it.each([
    ["off with an own plugin", {}, ["two-factor"]],
    ["set to false with an own plugin", { twoFactor: false }, ["two-factor"]],
    ["on without project plugins", { twoFactor: true }, []],
    [
      "on with plugins of other names",
      { twoFactor: true },
      ["passkey", "two-factor-log", "my-two-factor"],
    ],
  ])("two-factor %s starts", async (_label, auth, pluginIds) => {
    stubValidEnv("production");
    authConfig.current = auth;
    projectAuthPlugins.current = pluginIds.map((id) => ({ id }));
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.error)).not.toContain(TWO_PLUGINS);
    expect(printed(output.warn)).not.toContain(TWO_PLUGINS);
  });

  it("the production build phase does not look at the project's two-factor plugin", async () => {
    stubValidEnv("production");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    authConfig.current = { twoFactor: true };
    projectAuthPlugins.current = [{ id: "two-factor" }];
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(printed(output.error)).not.toContain(TWO_PLUGINS);
  });
});
