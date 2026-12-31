import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, timezonesSeenByModules } = vi.hoisted(() => ({
  settings: {} as Record<string, unknown>,
  timezonesSeenByModules: [] as unknown[],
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
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "organizations.created": {
          id: "probe.timezone",
          run: async ({ organizationId }: { organizationId: string }) => {
            const { prisma: client } = await import("@/shared/lib/prisma");
            const organization = await client.organization.findUniqueOrThrow({
              where: { id: organizationId },
              select: { timezone: true },
            });
            timezonesSeenByModules.push(organization.timezone);
          },
        },
      },
    },
  ],
  moduleSetups: [],
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const originalArgv = process.argv;

const WARSAW_LINE =
  "Timezone of the organization: Europe/Warsaw, taken from this computer. Change it in the organization settings.";

const ADMINISTRATOR_LINE =
  /^(Created administrator boss@example\.com|Administrator boss@example\.com is ready)$/;

async function runCli(
  timezoneOfComputer: string,
  args: string[] = [],
): Promise<string[]> {
  vi.stubEnv("TZ", timezoneOfComputer);
  const lines: string[] = [];
  const codes: number[] = [];
  const record = (...values: unknown[]) => {
    lines.push(...values.map(String).join(" ").split("\n"));
  };
  vi.spyOn(console, "log").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    codes.push(code ?? 0);
  }) as never);
  process.argv = [
    "node",
    "scripts/admin-create.ts",
    "--email",
    "boss@example.com",
    "--password",
    "Explicit-pass-1",
    ...args,
  ];
  vi.resetModules();
  const script = await import("@/shared/lib/prisma");
  const disconnected = vi.spyOn(script.prisma, "$disconnect");
  await import("../admin-create");
  await vi.waitFor(
    () => expect(disconnected.mock.settledResults[0]?.type).toBe("fulfilled"),
    { timeout: 15_000 },
  );
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect({ codes, lines }).toEqual({
    codes: [],
    lines: expect.arrayContaining([
      expect.stringMatching(ADMINISTRATOR_LINE),
    ]) as string[],
  });
  return lines;
}

function timezoneLines(lines: string[]): string[] {
  return lines.filter((line) => line.includes("Timezone"));
}

function savedTimezones() {
  return prisma.organization.findMany({
    orderBy: { createdAt: "asc" },
    select: { name: true, timezone: true },
  });
}

async function existingOrganization(timezone: string | null): Promise<void> {
  const owner = await createUser({ email: "owner@example.com" });
  const { id } = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  await prisma.organization.update({ where: { id }, data: { timezone } });
}

beforeEach(async () => {
  vi.stubEnv("ADMIN_EMAIL", "");
  vi.stubEnv("ADMIN_PASSWORD", "");
  delete settings.timezone;
  timezonesSeenByModules.length = 0;
  await resetDatabase();
});

afterEach(() => {
  process.argv = originalArgv;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("admin:create and the timezone of the first organization", () => {
  it("saves the timezone of the computer and prints it once", async () => {
    const lines = await runCli("Europe/Warsaw", ["--org-name", "Globex"]);

    expect(await savedTimezones()).toEqual([
      { name: "Globex", timezone: "Europe/Warsaw" },
    ]);
    expect(timezoneLines(lines)).toEqual([WARSAW_LINE]);
  });

  it("has saved it before other modules hear that the organization exists", async () => {
    await runCli("Europe/Warsaw");

    expect(timezonesSeenByModules).toEqual(["Europe/Warsaw"]);
  });

  it("saves and prints nothing on a computer in UTC", async () => {
    const lines = await runCli("UTC", ["--org-name", "Globex"]);

    expect(await savedTimezones()).toEqual([
      { name: "Globex", timezone: null },
    ]);
    expect(timezoneLines(lines)).toEqual([]);
  });

  it.each(["America/New_York", "UTC"])(
    "saves and prints nothing when the project config sets %s",
    async (appTimezone) => {
      settings.timezone = appTimezone;

      const lines = await runCli("Europe/Warsaw", ["--org-name", "Globex"]);

      expect(await savedTimezones()).toEqual([
        { name: "Globex", timezone: null },
      ]);
      expect(timezoneLines(lines)).toEqual([]);
    },
  );

  it.each([null, "Asia/Tokyo"])(
    "leaves an existing organization with the timezone %s alone",
    async (timezone) => {
      await existingOrganization(timezone);

      const lines = await runCli("Europe/Warsaw");

      expect(lines).toContain("Created administrator boss@example.com");
      expect(await savedTimezones()).toEqual([{ name: "Acme", timezone }]);
      expect(timezoneLines(lines)).toEqual([]);
    },
  );

  it("keeps the first timezone when the command runs again on another computer", async () => {
    await runCli("Europe/Warsaw", ["--org-name", "Globex"]);

    const lines = await runCli("Asia/Tokyo", ["--org-name", "Globex"]);

    expect(await savedTimezones()).toEqual([
      { name: "Globex", timezone: "Europe/Warsaw" },
    ]);
    expect(timezoneLines(lines)).toEqual([]);
  });
});
