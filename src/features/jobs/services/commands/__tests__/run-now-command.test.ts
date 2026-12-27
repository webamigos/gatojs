// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockTrackAudit,
  mockGetAdminUserOrNull,
  mockGetOrgContext,
  mockRetryFailedJob,
  mockEnqueueJob,
  auditState,
  intlState,
} = vi.hoisted(() => {
  process.env.REDIS_URL = "redis://localhost:6379";
  return {
    mockTrackAudit: vi.fn(),
    mockGetAdminUserOrNull: vi.fn(),
    mockGetOrgContext: vi.fn(),
    mockRetryFailedJob: vi.fn(),
    mockEnqueueJob: vi.fn(),
    auditState: { settled: 0 },
    intlState: {
      locale: "en" as "en" | "pl",
      failTranslations: false,
      translationCalls: 0,
    },
  };
});

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", async () => {
  const { createJobsIntlMock } = await import("./jobs-intl-fixture");
  return createJobsIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: () => mockGetAdminUserOrNull(),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({
  enqueueJob: (...args: unknown[]) => mockEnqueueJob(...args),
}));
vi.mock("../../../runtime/admin-queue", () => ({
  retryFailedJob: (...args: unknown[]) => mockRetryFailedJob(...args),
  queueCounts: vi.fn(),
  listFailedJobs: vi.fn(),
}));
vi.mock(
  "@/server-registry.generated",
  async () => (await import("./registry-fixture")).fixtureRegistry,
);

import { runNowCommand } from "../run-now-command";

const ADMIN_CONTEXT = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

function nextRedirect(): Error {
  return Object.assign(new Error("NEXT_REDIRECT"), {
    digest: "NEXT_REDIRECT;replace;/sign-in;307;",
  });
}

function auditedEvents(): Array<Record<string, unknown>> {
  return mockTrackAudit.mock.calls.map(
    (call) => call[0] as Record<string, unknown>,
  );
}

beforeEach(() => {
  intlState.locale = "en";
  intlState.failTranslations = false;
  auditState.settled = 0;
  mockTrackAudit.mockReset();
  mockTrackAudit.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
    auditState.settled += 1;
  });
  mockGetAdminUserOrNull.mockReset();
  mockGetAdminUserOrNull.mockResolvedValue({ id: "admin-1", role: "admin" });
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(ADMIN_CONTEXT);
  mockRetryFailedJob.mockReset();
  mockEnqueueJob.mockReset();
  mockEnqueueJob.mockResolvedValue({ outboxId: "outbox-9", duplicate: false });
});

describe("runNowCommand as a global admin", () => {
  it("enqueues an enabled app-wide schedule and returns the job and outbox id", async () => {
    const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(result).toEqual({
      success: true,
      data: { job: "jobs.fixture-system", outboxId: "outbox-9" },
    });
  });

  it("enqueues once with a system origin carrying the admin as actor, the job name and the schedule settings", async () => {
    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
    expect(mockEnqueueJob.mock.calls[0]).toEqual([
      {
        organizationId: null,
        actorUserId: "admin-1",
        serviceMode: false,
        reason: "jobs.run-now",
      },
      "jobs.fixture-system",
      { keepDays: 7 },
    ]);
  });

  it("writes exactly one job.triggered audit row in the admin's active organization", async () => {
    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-on",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: {
          outcome: "succeeded",
          job: "jobs.fixture-system",
          jobId: "outbox-9",
          scheduleId: "jobs.fixture-on",
        },
      },
    ]);
  });

  it("finishes the audit write before returning", async () => {
    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(auditState.settled).toBe(1);
  });

  it("files the row under the admin's active organization, whatever organization it is", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      organizationId: "org-77",
    });

    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(auditedEvents()[0]?.organizationId).toBe("org-77");
  });

  it("refuses a registered schedule that is disabled by default and does not enqueue", async () => {
    const result = await runNowCommand({ scheduleId: "jobs.fixture-off" });

    expect(result.success).toBe(false);
    expect(mockEnqueueJob).not.toHaveBeenCalled();
    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-off",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: { outcome: "refused", code: "schedule-disabled" },
      },
    ]);
  });

  it("refuses a schedule disabled through the project config and does not enqueue", async () => {
    const result = await runNowCommand({
      scheduleId: "jobs.fixture-config-off",
    });

    expect(result.success).toBe(false);
    expect(mockEnqueueJob).not.toHaveBeenCalled();
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]?.newData).toEqual({
      outcome: "refused",
      code: "schedule-disabled",
    });
  });

  it("refuses an unregistered schedule id as unknown-job", async () => {
    const result = await runNowCommand({ scheduleId: "jobs.nothing-here" });

    expect(result.success).toBe(false);
    expect(mockEnqueueJob).not.toHaveBeenCalled();
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]).toMatchObject({
      entityId: "jobs.nothing-here",
      newData: { outcome: "refused", code: "unknown-job" },
    });
  });

  it("does not record a success when enqueueing fails", async () => {
    mockEnqueueJob.mockRejectedValue(new Error("outbox down"));

    const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(result.success).toBe(false);
    expect(
      auditedEvents().filter(
        (event) =>
          (event.newData as { outcome?: string } | undefined)?.outcome ===
          "succeeded",
      ),
    ).toEqual([]);
  });

  it("audits both attempts when the same schedule is triggered twice", async () => {
    await runNowCommand({ scheduleId: "jobs.fixture-on" });
    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(mockEnqueueJob).toHaveBeenCalledTimes(2);
    expect(auditedEvents()).toHaveLength(2);
  });

  it("files the audit row with serviceMode true for a confirmed superadmin in service mode", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await runNowCommand(
      { scheduleId: "jobs.fixture-on" },
      { serviceModeConfirmed: true, organizationId: "org-1" },
    );

    expect(result.success).toBe(true);
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]?.serviceMode).toBe(true);
  });
});

describe("runNowCommand for a schedule of organizations", () => {
  const ORG_SCHEDULE = {
    scheduleId: "jobs.fixture-org-daily",
    shownOrganizationId: "org-1",
  };

  function inServiceMode() {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });
  }

  it("enqueues the job once for the active organization, with the admin as actor", async () => {
    const result = await runNowCommand(ORG_SCHEDULE);

    expect(result).toEqual({
      success: true,
      data: { job: "jobs.fixture-org", outboxId: "outbox-9" },
    });
    expect(mockEnqueueJob.mock.calls).toEqual([
      [
        { organizationId: "org-1", actorUserId: "admin-1", serviceMode: false },
        "jobs.fixture-org",
        {},
      ],
    ]);
  });

  it("follows the active organization of the session", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      organizationId: "org-77",
    });

    await runNowCommand({ ...ORG_SCHEDULE, shownOrganizationId: "org-77" });

    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
    expect(mockEnqueueJob.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-77",
      actorUserId: "admin-1",
      serviceMode: false,
    });
  });

  it("ignores another organization, actor and service mode sent in the input", async () => {
    await runNowCommand({
      ...ORG_SCHEDULE,
      organizationId: "org-2",
      actorUserId: "user-2",
      serviceMode: true,
    });

    expect(mockEnqueueJob.mock.calls).toEqual([
      [
        { organizationId: "org-1", actorUserId: "admin-1", serviceMode: false },
        "jobs.fixture-org",
        {},
      ],
    ]);
    expect(auditedEvents().map((event) => event.organizationId)).toEqual([
      "org-1",
    ]);
  });

  it.each([
    ["en", "You have switched to another organization. Refresh the page."],
    ["pl", "Przełączono na inną organizację. Odśwież stronę."],
  ] as const)(
    "refuses a button that names another organization than the active one, in %s",
    async (locale, error) => {
      intlState.locale = locale;

      const result = await runNowCommand({
        ...ORG_SCHEDULE,
        shownOrganizationId: "org-2",
      });

      expect(result).toEqual({
        success: false,
        code: "jobs.organization-switched",
        error,
      });
      expect(mockEnqueueJob).not.toHaveBeenCalled();
    },
  );

  it("audits the refusal in the active organization, without the other one", async () => {
    await runNowCommand({ ...ORG_SCHEDULE, shownOrganizationId: "org-2" });

    expect(auditState.settled).toBe(1);
    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-org-daily",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: { outcome: "refused", code: "organization-switched" },
      },
    ]);
  });

  it("in service mode refuses another organization on the button even with a valid confirmation", async () => {
    inServiceMode();

    const result = await runNowCommand(
      { ...ORG_SCHEDULE, shownOrganizationId: "org-2" },
      { serviceModeConfirmed: true, organizationId: "org-1" },
    );

    expect(result).toMatchObject({
      success: false,
      code: "jobs.organization-switched",
    });
    expect(mockEnqueueJob).not.toHaveBeenCalled();
  });

  it.each([
    ["no organization", {}],
    ["an empty organization", { shownOrganizationId: "" }],
    ["an organization that is not a text", { shownOrganizationId: 5 }],
    ["null as the organization", { shownOrganizationId: null }],
  ])(
    "refuses %s as invalid input: no job and no audit row",
    async (_label, organization) => {
      const result = await runNowCommand({
        scheduleId: "jobs.fixture-org-daily",
        ...organization,
      });

      expect(result).toEqual({
        success: false,
        code: "jobs.run-now-failed",
        error: "Could not run the schedule",
      });
      expect(mockEnqueueJob).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );

  it("ignores the organization for an app-wide schedule", async () => {
    const result = await runNowCommand({
      scheduleId: "jobs.fixture-on",
      shownOrganizationId: "org-2",
    });

    expect(result.success).toBe(true);
    expect(mockEnqueueJob.mock.calls.map(([origin]) => origin)).toEqual([
      {
        organizationId: null,
        actorUserId: "admin-1",
        serviceMode: false,
        reason: "jobs.run-now",
      },
    ]);
  });

  it("passes the settings that the project config gives the schedule", async () => {
    await runNowCommand({
      scheduleId: "jobs.fixture-org-settings",
      shownOrganizationId: "org-1",
    });

    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
    expect(mockEnqueueJob.mock.calls[0]?.[2]).toEqual({ keepDays: 14 });
  });

  it("writes one job.triggered audit row in the active organization", async () => {
    await runNowCommand(ORG_SCHEDULE);

    expect(auditState.settled).toBe(1);
    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-org-daily",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: {
          outcome: "succeeded",
          job: "jobs.fixture-org",
          jobId: "outbox-9",
          scheduleId: "jobs.fixture-org-daily",
        },
      },
    ]);
  });

  it.each(["jobs.fixture-org-off", "jobs.fixture-org-config-off"])(
    "refuses the disabled schedule %s, enqueues nothing and audits the refusal",
    async (scheduleId) => {
      const result = await runNowCommand({
        scheduleId,
        shownOrganizationId: "org-1",
      });

      expect(result).toEqual({
        success: false,
        code: "jobs.schedule-disabled",
        error: "The schedule is disabled",
      });
      expect(mockEnqueueJob).not.toHaveBeenCalled();
      expect(auditedEvents()).toHaveLength(1);
      expect(auditedEvents()[0]).toMatchObject({
        action: "job.triggered",
        entityId: scheduleId,
        organizationId: "org-1",
        newData: { outcome: "refused", code: "schedule-disabled" },
      });
    },
  );

  it.each([
    ["a member", { orgRole: "member", userRole: "user" }],
    ["the owner of the organization", { orgRole: "owner", userRole: "user" }],
  ])(
    "refuses %s without a global role: no job and no audit row",
    async (_label, roles) => {
      mockGetAdminUserOrNull.mockResolvedValue(null);
      mockGetOrgContext.mockResolvedValue({
        ...ADMIN_CONTEXT,
        userId: "member-1",
        ...roles,
      });

      const result = await runNowCommand(ORG_SCHEDULE);

      expect(result).toEqual({
        success: false,
        code: "jobs.run-now-denied",
        error: "You do not have permission to run schedules",
      });
      expect(mockEnqueueJob).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );

  it("redirects a caller without a session and enqueues nothing", async () => {
    mockGetAdminUserOrNull.mockRejectedValue(nextRedirect());

    await expect(runNowCommand(ORG_SCHEDULE)).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });

    expect(mockEnqueueJob).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it.each([
    ["no confirmation", undefined],
    [
      "a confirmation of another organization",
      { serviceModeConfirmed: true, organizationId: "org-2" },
    ],
    [
      "a confirmation that is not true",
      { serviceModeConfirmed: "true", organizationId: "org-1" },
    ],
  ])(
    "in service mode refuses %s and enqueues nothing",
    async (_label, confirmation) => {
      inServiceMode();

      const result = await runNowCommand(ORG_SCHEDULE, confirmation);

      expect(result).toEqual({
        success: false,
        code: "core.service-mode-confirmation-required",
        error: "Confirm the change in service mode",
      });
      expect(mockEnqueueJob).not.toHaveBeenCalled();
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );

  it("carries a confirmed service mode into the origin and the audit row", async () => {
    inServiceMode();

    const result = await runNowCommand(ORG_SCHEDULE, {
      serviceModeConfirmed: true,
      organizationId: "org-1",
    });

    expect(result.success).toBe(true);
    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
    expect(mockEnqueueJob.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-1",
      actorUserId: "admin-1",
      serviceMode: true,
    });
    expect(auditedEvents().map((event) => event.serviceMode)).toEqual([true]);
  });

  it("outside service mode refuses a confirmation made for another organization", async () => {
    const result = await runNowCommand(ORG_SCHEDULE, {
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(mockEnqueueJob).not.toHaveBeenCalled();
  });

  it("names the impersonator in the audit row and the impersonated admin as actor of the job", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      impersonatedBy: "root-1",
    });

    await runNowCommand(ORG_SCHEDULE);

    expect(mockEnqueueJob.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-1",
      actorUserId: "admin-1",
      serviceMode: false,
    });
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]).toMatchObject({
      actorUserId: "admin-1",
      impersonatedBy: "root-1",
      organizationId: "org-1",
      newData: { outcome: "succeeded" },
    });
  });

  it("enqueues and audits each of two calls, as for an app-wide schedule", async () => {
    await runNowCommand(ORG_SCHEDULE);
    await runNowCommand(ORG_SCHEDULE);

    expect(
      mockEnqueueJob.mock.calls.map(
        ([origin]) => (origin as { organizationId: unknown }).organizationId,
      ),
    ).toEqual(["org-1", "org-1"]);
    expect(auditedEvents()).toHaveLength(2);
  });

  it("records no success when enqueueing fails", async () => {
    mockEnqueueJob.mockRejectedValue(new Error("outbox down"));

    const result = await runNowCommand(ORG_SCHEDULE);

    expect(mockEnqueueJob).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      success: false,
      code: "jobs.run-now-failed",
      error: "Could not run the schedule",
    });
    expect(auditedEvents()).toEqual([]);
  });
});

describe("runNowCommand during impersonation", () => {
  it("names the impersonator next to the acting user when the attempt succeeds", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      impersonatedBy: "root-1",
    });

    await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-on",
        actorUserId: "admin-1",
        impersonatedBy: "root-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        newData: {
          outcome: "succeeded",
          job: "jobs.fixture-system",
          jobId: "outbox-9",
          scheduleId: "jobs.fixture-on",
        },
      },
    ]);
  });

  it("names the impersonator next to the acting user when the attempt is refused", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      impersonatedBy: "root-1",
    });

    await runNowCommand({ scheduleId: "jobs.fixture-off" });

    expect(auditedEvents()).toEqual([
      {
        action: "job.triggered",
        entityType: "job",
        entityId: "jobs.fixture-off",
        actorUserId: "admin-1",
        impersonatedBy: "root-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        newData: { outcome: "refused", code: "schedule-disabled" },
      },
    ]);
  });
});

describe("runNowCommand denied callers", () => {
  it.each([
    ["a member", { orgRole: "member", userRole: "user" }],
    [
      "an organization owner without a global role",
      { orgRole: "owner", userRole: "user" },
    ],
  ])(
    "%s is refused with no audit row and no enqueue",
    async (_label, roles) => {
      mockGetAdminUserOrNull.mockResolvedValue(null);
      mockGetOrgContext.mockResolvedValue({
        ...ADMIN_CONTEXT,
        userId: "member-1",
        ...roles,
      });

      const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

      expect(result.success).toBe(false);
      expect(typeof result.error).toBe("string");
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(mockEnqueueJob).not.toHaveBeenCalled();
    },
  );

  it("an unauthenticated caller is redirected, with no audit row and no enqueue", async () => {
    mockGetAdminUserOrNull.mockRejectedValue(nextRedirect());

    await expect(
      runNowCommand({ scheduleId: "jobs.fixture-on" }),
    ).rejects.toMatchObject({ digest: "NEXT_REDIRECT;replace;/sign-in;307;" });

    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(mockEnqueueJob).not.toHaveBeenCalled();
  });
});

describe("runNowCommand invalid input", () => {
  it.each([
    ["an empty object", {}],
    ["an empty schedule id", { scheduleId: "" }],
    ["a non-string schedule id", { scheduleId: 5 }],
    ["null", null],
  ])(
    "%s returns a failure with no audit row and no enqueue",
    async (_label, input) => {
      const result = await runNowCommand(input);

      expect(result.success).toBe(false);
      expect(typeof result.error).toBe("string");
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(mockEnqueueJob).not.toHaveBeenCalled();
    },
  );
});

describe("runNowCommand refusal results", () => {
  it.each([
    ["jobs.fixture-off", "jobs.schedule-disabled", "The schedule is disabled"],
    [
      "jobs.fixture-config-off",
      "jobs.schedule-disabled",
      "The schedule is disabled",
    ],
    ["jobs.nothing-here", "jobs.unknown-job", "Unknown job"],
    [
      "jobs.fixture-org-off",
      "jobs.schedule-disabled",
      "The schedule is disabled",
    ],
    [
      "jobs.fixture-org-config-off",
      "jobs.schedule-disabled",
      "The schedule is disabled",
    ],
  ])(
    "returns the refusal code and message for %s after the audit write finished",
    async (scheduleId, code, message) => {
      const result = await runNowCommand({
        scheduleId,
        shownOrganizationId: "org-1",
      });

      expect(result).toEqual({ success: false, code, error: message });
      expect(auditState.settled).toBe(1);
    },
  );

  it.each([
    ["jobs.fixture-off", "Harmonogram jest wyłączony"],
    ["jobs.nothing-here", "Nieznane zadanie"],
  ])("translates the refusal for %s into Polish", async (scheduleId, error) => {
    intlState.locale = "pl";

    const result = await runNowCommand({ scheduleId });

    expect(result.error).toBe(error);
  });

  it("keeps the internal refusal code in the audit row next to the public code", async () => {
    const result = await runNowCommand({ scheduleId: "jobs.fixture-off" });

    expect(result).toMatchObject({ code: "jobs.schedule-disabled" });
    expect(auditedEvents()[0]?.newData).toEqual({
      outcome: "refused",
      code: "schedule-disabled",
    });
  });
});

describe("runNowCommand error codes", () => {
  it.each([
    ["member", { orgRole: "member", userRole: "user" }],
    ["owner without a global role", { orgRole: "owner", userRole: "user" }],
  ])("%s gets jobs.run-now-denied in English", async (_label, roles) => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userId: "member-1",
      ...roles,
    });

    const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(result).toEqual({
      success: false,
      code: "jobs.run-now-denied",
      error: "You do not have permission to run schedules",
    });
  });

  it("a denied caller gets the Polish denial text", async () => {
    intlState.locale = "pl";
    mockGetAdminUserOrNull.mockResolvedValue(null);

    const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(result).toEqual({
      success: false,
      code: "jobs.run-now-denied",
      error: "Brak uprawnień do uruchamiania harmonogramów",
    });
  });

  it("a failing enqueue gets jobs.run-now-failed in English and Polish", async () => {
    mockEnqueueJob.mockRejectedValue(new Error("outbox down"));

    const english = await runNowCommand({ scheduleId: "jobs.fixture-on" });
    intlState.locale = "pl";
    const polish = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(english).toEqual({
      success: false,
      code: "jobs.run-now-failed",
      error: "Could not run the schedule",
    });
    expect(polish).toEqual({
      success: false,
      code: "jobs.run-now-failed",
      error: "Nie udało się uruchomić harmonogramu",
    });
  });

  it.each([{}, { scheduleId: "" }, { scheduleId: 5 }, null])(
    "invalid input %j gets jobs.run-now-failed",
    async (input) => {
      const result = await runNowCommand(input);

      expect(result).toEqual({
        success: false,
        code: "jobs.run-now-failed",
        error: "Could not run the schedule",
      });
    },
  );

  it("service mode without confirmation gets the core code and enqueues nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await runNowCommand({ scheduleId: "jobs.fixture-on" });

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(mockEnqueueJob).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("a confirmation for another organization gets the core code and enqueues nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await runNowCommand(
      { scheduleId: "jobs.fixture-on" },
      { serviceModeConfirmed: true, organizationId: "org-2" },
    );

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(mockEnqueueJob).not.toHaveBeenCalled();
  });
});
