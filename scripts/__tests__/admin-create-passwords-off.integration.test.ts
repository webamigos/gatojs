import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
}));

vi.mock("@/gato.config", () => ({
  default: Object.assign(settings, {
    security: { requestTenantGuard: "error" },
  }),
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleSetups: [],
}));

import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";

const originalArgv = process.argv;
const originalIsTty = process.stdout.isTTY;

type CliResult = { code: number; output: string };

async function runCli(args: string[], terminal = false): Promise<CliResult> {
  const lines: string[] = [];
  const codes: number[] = [];
  const record = (...values: unknown[]) => {
    lines.push(values.map(String).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    codes.push(code ?? 0);
  }) as never);
  process.argv = ["node", "scripts/admin-create.ts", ...args];
  process.stdout.isTTY = terminal;
  vi.resetModules();
  const script = await import("@/shared/lib/prisma");
  const disconnected = vi.spyOn(script.prisma, "$disconnect");
  await import("../admin-create");
  await vi.waitFor(() => expect(disconnected).toHaveBeenCalled(), {
    timeout: 15_000,
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  return { code: codes[0] ?? 0, output: lines.join("\n") };
}

beforeEach(async () => {
  vi.stubEnv("ADMIN_EMAIL", "");
  vi.stubEnv("ADMIN_PASSWORD", "");
  delete settings.auth;
  await resetDatabase();
});

afterEach(() => {
  process.argv = originalArgv;
  process.stdout.isTTY = originalIsTty;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("admin:create with passwords turned off", () => {
  beforeEach(() => {
    settings.auth = { magicLink: true, password: { enabled: false } };
  });

  it.each([
    ["without a terminal", false],
    ["in a terminal", true],
  ])(
    "%s and without --password: exits 0, prints the sign-in address and no password",
    async (_label, terminal) => {
      const { code, output } = await runCli(
        ["--email", "boss@example.com"],
        terminal,
      );

      expect(output).toContain("Created administrator boss@example.com");
      expect(output).toContain(
        "Sign in at http://localhost:3000/sign-in?email=boss%40example.com",
      );
      expect(output).not.toContain("Generated password");
      expect(code).toBe(0);
      expect(
        await prisma.user.findUnique({
          where: { email: "boss@example.com" },
          select: { role: true },
        }),
      ).toEqual({ role: "admin" });
    },
  );

  it.each([
    ["without a terminal", false],
    ["in a terminal", true],
  ])(
    "%s and with an explicit --password: prints the sign-in address and never the password",
    async (_label, terminal) => {
      const { code, output } = await runCli(
        ["--email", "boss@example.com", "--password", "Explicit-pass-1"],
        terminal,
      );

      expect(output).toContain("Created administrator boss@example.com");
      expect(output).toContain(
        "Sign in at http://localhost:3000/sign-in?email=boss%40example.com",
      );
      expect(output).not.toContain("Explicit-pass-1");
      expect(output).not.toContain("Generated password");
      expect(code).toBe(0);
    },
  );

  it.each([
    ["without --password", []],
    ["with an explicit --password", ["--password", "Explicit-pass-1"]],
  ])(
    "for an existing account %s: prints the sign-in address and never a password",
    async (_label, passwordArgs) => {
      await createUser({ email: "boss@example.com", role: "admin" });

      const { code, output } = await runCli([
        "--email",
        "boss@example.com",
        ...passwordArgs,
      ]);

      expect(output).toContain("Administrator boss@example.com is ready");
      expect(output).toContain(
        "Sign in at http://localhost:3000/sign-in?email=boss%40example.com",
      );
      expect(output).not.toContain("Explicit-pass-1");
      expect(output).not.toContain("Generated password");
      expect(code).toBe(0);
      expect(await prisma.user.count()).toBe(1);
    },
  );
});

describe("admin:create with magic link on and passwords left on", () => {
  beforeEach(() => {
    settings.auth = { magicLink: true };
  });

  it("without a terminal and without --password: still refuses and creates nobody", async () => {
    const { code, output } = await runCli(["--email", "boss@example.com"]);

    expect(code).toBe(1);
    expect(output).toContain(
      "No terminal to show a generated password: pass --password or set ADMIN_PASSWORD",
    );
    expect(await prisma.user.count()).toBe(0);
  });

  it("in a terminal: still prints the generated password and no sign-in address", async () => {
    const { code, output } = await runCli(
      ["--email", "boss@example.com"],
      true,
    );

    expect(code).toBe(0);
    expect(output).toMatch(
      /Generated password \(shown once\): [A-Za-z0-9_-]{20}/,
    );
    expect(output).not.toContain("Sign in at");
  });
});
