// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { update, txFake, prismaFake, enqueue, timeline } = vi.hoisted(() => {
  const timeline: string[] = [];
  const read = vi.fn(async () => ({ timezone: null }));
  const update = vi.fn<
    (args: { where: unknown }) => Promise<{ timezone: string }>
  >(async () => {
    timeline.push("update");
    return { timezone: "Europe/Warsaw" };
  });
  const txFake = { organization: { findUniqueOrThrow: read, update } };
  const prismaFake = {
    organization: { findUniqueOrThrow: read },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      timeline.push("begin");
      const result = await work(txFake);
      timeline.push("commit");
      return result;
    },
  };
  return { update, txFake, prismaFake, enqueue: vi.fn(), timeline };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => ({
    userId: "owner-1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules.generated", () => ({ modules: [], moduleSlots: [] }));
vi.mock("@/modules.data.generated", async () => {
  const { default: organizationsModule } =
    await import("@/features/organizations/module");
  return { modules: [organizationsModule] };
});
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "organizations.timezone-changed": [
            { id: "probe.plain", run: () => void timeline.push("plain") },
            {
              id: "probe.queued",
              queued: {
                job: "probe.record",
                payload: (event: { payload: { timezone: string } }) => ({
                  subject: event.payload.timezone,
                }),
              },
            },
          ],
        },
      },
    ],
  };
});

import { updateOrganizationTimezoneCommand } from "../update-timezone-command";

beforeEach(() => {
  timeline.length = 0;
  update.mockClear();
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
});

describe("updateOrganizationTimezoneCommand: the queued subscriber joins the transaction of the update", () => {
  it("updates and enqueues in one transaction, the plain subscriber runs after the commit", async () => {
    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(timeline).toEqual(["begin", "update", "enqueue", "commit", "plain"]);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      organizationId: "org-1",
      envelope: { payload: { subject: "Europe/Warsaw" } },
    });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(txFake);
    expect(update.mock.lastCall?.[0]?.where).toEqual({ id: "org-1" });
  });

  it("a failing enqueue fails the command, commits nothing and runs no plain subscriber", async () => {
    enqueue.mockRejectedValue(new Error("insert failed"));

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-failed",
      error: "Could not change the time zone",
    });
    expect(timeline).toEqual(["begin", "update"]);
  });
});
