// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue, signUpEmail, timeline } = vi.hoisted(() => ({
  enqueue: vi.fn(),
  signUpEmail: vi.fn(),
  timeline: [] as string[],
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: { findUnique: async () => null },
    invitation: {
      create: async () => ({ id: "inv-1" }),
      delete: async () => ({}),
    },
  },
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: async () => ({ id: "admin-1", role: "admin" }),
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: async () => ({
    userId: "admin-1",
    organizationId: "org-1",
    orgRole: "admin",
    userRole: "admin",
    serviceMode: false,
    impersonatedBy: null,
  }),
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { api: { signUpEmail } } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/shared/lib/auth/welcome-set-password", () => ({
  createWelcomeSetPasswordUrl: async () => "http://localhost:3000/set-password",
}));
vi.mock("@/shared/lib/mail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/mail")>()),
  sendEmail: async () => ({ ok: true, queued: false, id: null }),
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({
  revalidatePath: () => {
    timeline.push("last step of run");
  },
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/audit", () => ({ trackAudit: vi.fn() }));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  return {
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSchedules: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({ invitationId: z.string() }),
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
          "users.invited": {
            id: "probe.queued",
            queued: {
              job: "probe.record",
              payload: (event: { payload: { invitationId: string } }) => ({
                invitationId: event.payload.invitationId,
              }),
            },
          },
        },
      },
    ],
  };
});

import { recordInviteSignupMember } from "@/shared/lib/auth/invite-signup-scope";
import { inviteUserCommand } from "../invite-user-command";

const INPUT = {
  name: "Jan Kowalski",
  email: "jan@example.com",
  role: "member",
};

beforeEach(() => {
  timeline.length = 0;
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
  signUpEmail.mockReset();
  signUpEmail.mockImplementation(async () => {
    recordInviteSignupMember("mem-1");
    return { user: { id: "new-user-1" } };
  });
});

describe("inviteUserCommand: a queued subscriber of users.invited", () => {
  it("is enqueued after run returned success, without a transaction", async () => {
    const result = await inviteUserCommand(INPUT);

    expect(result).toEqual({ success: true, data: { userId: "new-user-1" } });
    expect(timeline).toEqual(["last step of run", "enqueue"]);
    expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
      job: "probe.record",
      organizationId: "org-1",
      envelope: { payload: { invitationId: "inv-1" } },
    });
    expect(enqueue.mock.calls[0]?.[1]?.tx).toBeUndefined();
  });

  it("is not enqueued when the registration fails", async () => {
    signUpEmail.mockRejectedValue(new Error("sign-up failed"));

    const result = await inviteUserCommand(INPUT);

    expect(result.success).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
