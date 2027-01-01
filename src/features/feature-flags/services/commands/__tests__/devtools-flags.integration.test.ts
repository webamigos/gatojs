import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const { aiSummary, pdfExport } =
    await import("../../../__tests__/flags-fixture");
  return {
    ...(await importOriginal<typeof import("@/server-registry.generated")>()),
    moduleFlags: [{ module: "projects", value: [pdfExport, aiSummary] }],
  };
});
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    (await import("./flag-commands-world-fixture")).currentHeaders(),
}));
vi.mock(
  "next-intl/server",
  async () => (await import("./flag-commands-registry-fixture")).englishIntl,
);
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { aiSummary } from "../../../__tests__/flags-fixture";
import { isFlagEnabled } from "../../../api";
import { savedFlagValues } from "../../saved-flag-values";
import { devtoolsFlags } from "../devtools-flags";
import {
  as,
  seedAppValue,
  seedOrganizationValue,
  signIn,
} from "./flag-commands-world-fixture";

const AI_SUMMARY = "projects.ai-summary";
const PDF_EXPORT = "projects.pdf-export";
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

let alfa: string;
let beta: string;
let admin: Headers;
let superadmin: Headers;
let owner: Headers;
let member: Headers;

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-15T12:00:00.000Z"),
  });
  await resetDatabase();
  await prisma.featureFlagValue.deleteMany();
  savedFlagValues().forget();

  const users = {
    admin: await createUser({ email: "admin@example.com", role: "admin" }),
    superadmin: await createUser({
      email: "service@example.com",
      role: "superadmin",
    }),
    owner: await createUser({ email: "owner@example.com" }),
    member: await createUser({ email: "member@example.com" }),
  };
  alfa = (
    await createOrganization({
      name: "Alfa",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [
        { userId: users.owner.id, role: "owner" },
        { userId: users.member.id, role: "member" },
        { userId: users.admin.id, role: "member" },
      ],
    })
  ).id;
  beta = (
    await createOrganization({
      name: "Beta",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: [],
    })
  ).id;
  admin = await signIn(users.admin.id, alfa);
  superadmin = await signIn(users.superadmin.id, alfa);
  owner = await signIn(users.owner.id, alfa);
  member = await signIn(users.member.id, alfa);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const asAdmin = () => as(admin, () => devtoolsFlags());

describe("the flags in the dev console", () => {
  it("are all flags of the code in the order of the keys, with the defaults", async () => {
    expect(await asAdmin()).toEqual({
      success: true,
      data: [
        {
          key: "projects.ai-summary",
          isOn: false,
          source: "code",
          removeBy: "2027-06-30",
          isPastRemoval: false,
        },
        {
          key: "projects.pdf-export",
          isOn: true,
          source: "code",
          removeBy: null,
          isPastRemoval: false,
        },
      ],
    });
  });

  it("have the value of the active organization and not of another one", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedOrganizationValue(alfa, AI_SUMMARY, false);
    await seedOrganizationValue(beta, AI_SUMMARY, true);
    await seedOrganizationValue(beta, PDF_EXPORT, false);

    expect(await asAdmin()).toMatchObject({
      data: [
        { key: AI_SUMMARY, isOn: false, source: "organization" },
        { key: PDF_EXPORT, isOn: true, source: "code" },
      ],
    });
  });

  it("are on for the app, or off for everybody whatever the organization has", async () => {
    await seedAppValue(AI_SUMMARY, "on");
    await seedAppValue(PDF_EXPORT, "off-for-everybody");
    await seedOrganizationValue(alfa, PDF_EXPORT, true);

    expect(await asAdmin()).toMatchObject({
      data: [
        { key: AI_SUMMARY, isOn: true, source: "app" },
        { key: PDF_EXPORT, isOn: false, source: "off-for-everybody" },
      ],
    });
  });

  it("have the default for a saved state that the code does not know", async () => {
    await seedAppValue(AI_SUMMARY, "maybe");

    expect(await asAdmin()).toMatchObject({
      data: [{ key: AI_SUMMARY, isOn: false, source: "code" }, {}],
    });
  });

  it("are read from the database, not from the memory of the process", async () => {
    expect(await isFlagEnabled(aiSummary, alfa)).toBe(false);
    await seedOrganizationValue(alfa, AI_SUMMARY, true);

    expect(await asAdmin()).toMatchObject({
      data: [{ key: AI_SUMMARY, isOn: true, source: "organization" }, {}],
    });
  });

  it("are past removal by the day in the time zone of the organization", async () => {
    vi.setSystemTime(new Date("2027-06-30T22:30:00.000Z"));
    const { id } = await prisma.user.findUniqueOrThrow({
      where: { email: "admin@example.com" },
      select: { id: true },
    });
    admin = await signIn(id, alfa);
    const setTimezone = (timezone: string) =>
      prisma.organization.update({
        where: { id: alfa },
        data: { timezone },
        select: { id: true },
      });

    await setTimezone("UTC");
    expect(await asAdmin()).toMatchObject({
      data: [{ key: AI_SUMMARY, isPastRemoval: false }, {}],
    });

    await setTimezone("Europe/Warsaw");
    expect(await asAdmin()).toMatchObject({
      data: [{ key: AI_SUMMARY, isPastRemoval: true }, {}],
    });
  });

  it("are a failure with a code when the database refuses the read", async () => {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE feature_flag_values RENAME TO feature_flag_values_away",
    );
    try {
      expect(await asAdmin()).toEqual({
        success: false,
        code: "feature-flags.devtools-failed",
        error: "Could not read the flags",
      });
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE feature_flag_values_away RENAME TO feature_flag_values",
      );
    }
  });
});

describe("access to the flags in the dev console", () => {
  it("is refused to an owner and to a member of the organization", async () => {
    await expect(as(owner, () => devtoolsFlags())).rejects.toMatchObject(
      NOT_FOUND,
    );
    await expect(as(member, () => devtoolsFlags())).rejects.toMatchObject(
      NOT_FOUND,
    );
  });

  it("sends a visitor without a session to the sign-in page", async () => {
    await expect(
      as(new Headers(), () => devtoolsFlags()),
    ).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  });

  it("needs a confirmation of the active organization in service mode", async () => {
    const confirmed = (organizationId: string) =>
      as(superadmin, () =>
        devtoolsFlags({ serviceModeConfirmed: true, organizationId }),
      );
    const refused = {
      success: false,
      code: "core.service-mode-confirmation-required",
    };

    expect(await as(superadmin, () => devtoolsFlags())).toMatchObject(refused);
    expect(await confirmed(beta)).toMatchObject(refused);
    expect(await confirmed(alfa)).toMatchObject({
      success: true,
      data: [{ key: AI_SUMMARY }, { key: PDF_EXPORT }],
    });
  });
});
