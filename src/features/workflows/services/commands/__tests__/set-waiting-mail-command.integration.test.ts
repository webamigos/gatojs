import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () =>
  (await import("../../../__tests__/mail-setting-fixture")).settingRegistry(),
);
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("../../../__tests__/waiting-session-fixture")).waitingIntl,
);
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw Object.assign(new Error(`NEXT_REDIRECT ${href}`), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});
// WHY: request-auth imports auth on each read, and vitest gives the real module to parallel imports.
vi.mock("@/shared/lib/auth/request-auth", async (importOriginal) => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return {
    ...(await importOriginal<typeof RequestAuthModule>()),
    readAuthoritativeSession: async () => probe.session,
  };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import type * as RequestAuthModule from "@/shared/lib/auth/request-auth";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  lastSentOf,
  saveSetting,
} from "../../../__tests__/mail-setting-rows-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../../__tests__/invoice-world-fixture";
import {
  settingEvents,
  settingQueue,
} from "../../../__tests__/mail-setting-fixture";
import { requestLocale } from "../../../__tests__/request-intl-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import { contextOf } from "../../../__tests__/transition-world-fixture";
import { signInTo } from "../../../__tests__/waiting-session-fixture";
import { setWaitingMailCommand } from "../set-waiting-mail-command";

const NOW = "2027-03-10T09:30:00.000Z";

let world: InvoiceWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  probe.reset();
  settingEvents.length = 0;
  settingQueue.isDown = false;
  requestLocale.value = "en";
  world = await createInvoiceWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function settings() {
  return withoutTenantScope("the test reads every setting", () =>
    prisma.workflowMailSetting.findMany({
      select: { organizationId: true, userId: true, enabled: true },
      orderBy: { enabled: "asc" },
    }),
  );
}

async function expectNothingChanged(): Promise<void> {
  expect(await settings()).toEqual([]);
  expect(settingEvents).toEqual([]);
}

function impersonate({ userId, organizationId }: OrgContext): void {
  signInTo({ userId, organizationId });
  if (probe.session !== null) {
    probe.session.session.impersonatedBy = world.support;
  }
}

describe("the switch of the mail", () => {
  it("is saved for the signed-in person in the active organization, with one event", async () => {
    signInTo(world.head);

    expect(await setWaitingMailCommand({ enabled: false })).toMatchObject({
      success: true,
    });

    expect(await settings()).toEqual([
      {
        organizationId: world.orgA,
        userId: world.head.userId,
        enabled: false,
      },
    ]);
    expect(settingEvents).toMatchObject([
      {
        name: "workflows.waiting-mail-changed",
        organizationId: world.orgA,
        actorUserId: world.head.userId,
        serviceMode: false,
        impersonatedBy: null,
        payload: { enabled: false },
      },
    ]);
  });

  it("has one event for each real change, and none when it stays as it is", async () => {
    signInTo(world.head);

    for (const enabled of [true, true, false, false, true, true, false]) {
      expect(await setWaitingMailCommand({ enabled })).toMatchObject({
        success: true,
      });
    }

    expect(settingEvents.map(({ payload }) => payload)).toEqual([
      { enabled: false },
      { enabled: true },
      { enabled: false },
    ]);
  });

  it("is not saved when the job of a subscriber cannot be queued", async () => {
    signInTo(world.head);
    settingQueue.isDown = true;

    expect(await setWaitingMailCommand({ enabled: false })).toMatchObject({
      success: false,
      code: "workflows.mail-setting-failed",
    });

    await expectNothingChanged();
  });

  it("keeps one row after it was changed several times", async () => {
    signInTo(world.head);

    await setWaitingMailCommand({ enabled: false });
    await setWaitingMailCommand({ enabled: true });
    await setWaitingMailCommand({ enabled: false });
    await setWaitingMailCommand({ enabled: false });

    expect(await settings()).toMatchObject([{ enabled: false }]);
  });

  it("keeps one row when a person sends it several times at once", async () => {
    signInTo(world.head);

    const results = await Promise.all([
      setWaitingMailCommand({ enabled: false }),
      setWaitingMailCommand({ enabled: false }),
      setWaitingMailCommand({ enabled: false }),
      setWaitingMailCommand({ enabled: false }),
    ]);

    expect(results.map(({ success }) => success)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(await settings()).toMatchObject([{ enabled: false }]);
  });

  it("does not change the setting in another organization or of another person", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.orgB,
        userId: world.head.userId,
        role: "member",
      },
    });
    await saveSetting(contextOf(world.head.userId, world.orgB), {
      enabled: true,
      lastSentAt: "2027-03-01T06:59:00.000Z",
    });
    await saveSetting(world.fin, {
      enabled: true,
      lastSentAt: "2027-03-01T06:59:00.000Z",
    });
    signInTo(world.head);

    await setWaitingMailCommand({ enabled: false });

    expect(await settings()).toHaveLength(3);
    expect((await settings()).filter(({ enabled }) => !enabled)).toEqual([
      {
        organizationId: world.orgA,
        userId: world.head.userId,
        enabled: false,
      },
    ]);
  });
});

describe("the date of the last mail, when a person", () => {
  beforeEach(() => {
    signInTo(world.head);
  });

  it("turns the mail on again, is that moment", async () => {
    await saveSetting(world.head, {
      enabled: false,
      lastSentAt: "2027-02-01T06:59:00.000Z",
    });

    await setWaitingMailCommand({ enabled: true });

    expect(await lastSentOf(world.head)).toBe("2027-03-10T09:30:00.000Z");
  });

  it("turns it on again, is that moment also when no mail was ever sent", async () => {
    await setWaitingMailCommand({ enabled: false });
    vi.setSystemTime(new Date("2027-03-12T08:00:00.000Z"));

    await setWaitingMailCommand({ enabled: true });

    expect(await lastSentOf(world.head)).toBe("2027-03-12T08:00:00.000Z");
  });

  it("turns it on while it is on, stays, so no record is lost", async () => {
    await saveSetting(world.head, {
      enabled: true,
      lastSentAt: "2027-03-09T06:59:00.000Z",
    });

    expect(await setWaitingMailCommand({ enabled: true })).toMatchObject({
      success: true,
    });

    expect(await lastSentOf(world.head)).toBe("2027-03-09T06:59:00.000Z");
  });

  it("turns it on without ever turning it off, stays empty", async () => {
    expect(await setWaitingMailCommand({ enabled: true })).toMatchObject({
      success: true,
    });

    expect(await lastSentOf(world.head)).toBeNull();
  });
});

describe("a wrong input", () => {
  it("with the id of another person changes nobody's setting", async () => {
    signInTo(world.head);

    expect(
      await setWaitingMailCommand({
        enabled: false,
        userId: world.fin.userId,
      }),
    ).toEqual({
      success: false,
      code: "workflows.mail-setting-failed",
      error: "The setting could not be saved",
    });
    await expectNothingChanged();
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["an empty object", {}],
    ["a text", { enabled: "false" }],
    ["a number", { enabled: 0 }],
    ["null as the value", { enabled: null }],
    [
      "an organization",
      {
        enabled: false,
        organizationId: "01a27925-0900-7000-8000-00000000000b",
      },
    ],
  ])("is refused: %s", async (_name, input) => {
    signInTo(world.head);

    expect(await setWaitingMailCommand(input)).toMatchObject({
      success: false,
      code: "workflows.mail-setting-failed",
    });
    await expectNothingChanged();
  });
});

describe("a person who cannot change a setting here", () => {
  it("has no session", async () => {
    await expect(
      setWaitingMailCommand({ enabled: false }),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT /sign-in" });
    await expectNothingChanged();
  });

  it("does not belong to the active organization", async () => {
    signInTo({ userId: world.head.userId, organizationId: world.orgB });

    await expect(
      setWaitingMailCommand({ enabled: false }),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT /no-organization" });
    await expectNothingChanged();
  });

  it("is in service mode and has not confirmed the change for this organization", async () => {
    signInTo(
      { userId: world.support, organizationId: world.orgA },
      "superadmin",
    );

    for (const confirmation of [
      undefined,
      { serviceModeConfirmed: true, organizationId: world.orgB },
    ]) {
      expect(
        await setWaitingMailCommand({ enabled: false }, confirmation),
      ).toMatchObject({
        success: false,
        code: "core.service-mode-confirmation-required",
      });
    }
    await expectNothingChanged();
  });

  it("is in service mode and has no membership, so there is no setting to change", async () => {
    signInTo(
      { userId: world.support, organizationId: world.orgA },
      "superadmin",
    );

    expect(
      await setWaitingMailCommand(
        { enabled: false },
        { serviceModeConfirmed: true, organizationId: world.orgA },
      ),
    ).toEqual({
      success: false,
      code: "workflows.mail-setting-members-only",
      error: "Only members of this organization get this e-mail",
    });
    await expectNothingChanged();
  });

  it("has a page of another organization open", async () => {
    signInTo(world.head);

    expect(
      await setWaitingMailCommand(
        { enabled: false },
        { serviceModeConfirmed: true, organizationId: world.orgB },
      ),
    ).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    await expectNothingChanged();
  });
});

describe("a member of the support team or a session of another user", () => {
  it("changes the own setting as a superadmin with a membership", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.orgA,
        userId: world.support,
        role: "member",
      },
    });
    signInTo(
      { userId: world.support, organizationId: world.orgA },
      "superadmin",
    );

    expect(await setWaitingMailCommand({ enabled: false })).toMatchObject({
      success: true,
    });
    expect(await settings()).toMatchObject([
      { userId: world.support, enabled: false },
    ]);
  });

  it("changes the setting of the impersonated person, like their name, and the event says who did it", async () => {
    impersonate(world.head);

    expect(await setWaitingMailCommand({ enabled: false })).toMatchObject({
      success: true,
    });

    expect(await settings()).toMatchObject([
      { userId: world.head.userId, enabled: false },
    ]);
    expect(settingEvents).toMatchObject([
      { actorUserId: world.head.userId, impersonatedBy: world.support },
    ]);
  });
});
