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
  process.env.JOBS_PREFIX = "retry_unit_prefix";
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

import { retryJobCommand } from "../retry-job-command";

const ADMIN_CONTEXT = {
  userId: "admin-1",
  organizationId: "org-1",
  orgRole: "owner",
  userRole: "admin",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

const INPUT = { job: "jobs.fixture-system", jobId: "42" };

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
  mockRetryFailedJob.mockResolvedValue({ status: "retried" });
  mockEnqueueJob.mockReset();
});

describe("retryJobCommand as a global admin", () => {
  it("retries a failed job and returns the job and job id", async () => {
    const result = await retryJobCommand(INPUT);

    expect(result).toEqual({
      success: true,
      data: { job: "jobs.fixture-system", jobId: "42" },
    });
  });

  it("asks the queue to retry exactly the requested job once", async () => {
    await retryJobCommand(INPUT);

    expect(mockRetryFailedJob).toHaveBeenCalledTimes(1);
    expect(mockRetryFailedJob.mock.calls[0]?.slice(1)).toEqual([
      "jobs.fixture-system",
      "42",
    ]);
  });

  it("writes exactly one job.retried audit row in the admin's active organization", async () => {
    await retryJobCommand(INPUT);

    expect(auditedEvents()).toEqual([
      {
        action: "job.retried",
        entityType: "job",
        entityId: "42",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: {
          outcome: "succeeded",
          job: "jobs.fixture-system",
          jobId: "42",
        },
      },
    ]);
  });

  it("finishes the audit write before returning", async () => {
    await retryJobCommand(INPUT);

    expect(auditState.settled).toBe(1);
  });

  it("files the row under the admin's active organization, whatever organization it is", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      organizationId: "org-77",
    });

    await retryJobCommand(INPUT);

    expect(auditedEvents()[0]?.organizationId).toBe("org-77");
  });

  it("returns a failure and audits a refusal when the job is not failed", async () => {
    mockRetryFailedJob.mockResolvedValue({
      status: "refused",
      code: "not-failed",
    });

    const result = await retryJobCommand(INPUT);

    expect(result.success).toBe(false);
    expect(typeof result.error).toBe("string");
    expect(auditedEvents()).toEqual([
      {
        action: "job.retried",
        entityType: "job",
        entityId: "42",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: { outcome: "refused", code: "not-failed" },
      },
    ]);
  });

  it("returns a failure and audits a refusal when the job does not exist", async () => {
    mockRetryFailedJob.mockResolvedValue({
      status: "refused",
      code: "not-found",
    });

    const result = await retryJobCommand({ ...INPUT, jobId: "missing-7" });

    expect(result.success).toBe(false);
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]).toMatchObject({
      entityId: "missing-7",
      newData: { outcome: "refused", code: "not-found" },
    });
  });

  it("refuses an unregistered job name without touching the queue", async () => {
    const result = await retryJobCommand({
      job: "ghost.job",
      jobId: "42",
    });

    expect(result.success).toBe(false);
    expect(mockRetryFailedJob).not.toHaveBeenCalled();
    expect(auditedEvents()).toEqual([
      {
        action: "job.retried",
        entityType: "job",
        entityId: "42",
        actorUserId: "admin-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        impersonatedBy: null,
        newData: { outcome: "refused", code: "unknown-job" },
      },
    ]);
  });

  it("audits every attempt: a repeated retry of the same job is refused and audited again", async () => {
    mockRetryFailedJob
      .mockResolvedValueOnce({ status: "retried" })
      .mockResolvedValueOnce({ status: "refused", code: "not-failed" });

    const first = await retryJobCommand(INPUT);
    const second = await retryJobCommand(INPUT);

    expect(first.success).toBe(true);
    expect(second.success).toBe(false);
    expect(auditedEvents().map((event) => event.newData)).toEqual([
      { outcome: "succeeded", job: "jobs.fixture-system", jobId: "42" },
      { outcome: "refused", code: "not-failed" },
    ]);
  });

  it("does not record a success when the queue is unreachable", async () => {
    mockRetryFailedJob.mockRejectedValue(new Error("ECONNREFUSED"));

    const result = await retryJobCommand(INPUT);

    expect(result.success).toBe(false);
    expect(
      auditedEvents().filter(
        (event) =>
          (event.newData as { outcome?: string } | undefined)?.outcome ===
          "succeeded",
      ),
    ).toEqual([]);
  });

  it("files the row with serviceMode true for a superadmin in service mode who confirmed", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await retryJobCommand(INPUT, {
      serviceModeConfirmed: true,
      organizationId: "org-1",
    });

    expect(result.success).toBe(true);
    expect(auditedEvents()).toHaveLength(1);
    expect(auditedEvents()[0]?.serviceMode).toBe(true);
  });
});

describe("retryJobCommand during impersonation", () => {
  it("names the impersonator next to the acting user when the attempt succeeds", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      impersonatedBy: "root-1",
    });

    await retryJobCommand(INPUT);

    expect(auditedEvents()).toEqual([
      {
        action: "job.retried",
        entityType: "job",
        entityId: "42",
        actorUserId: "admin-1",
        impersonatedBy: "root-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        newData: {
          outcome: "succeeded",
          job: "jobs.fixture-system",
          jobId: "42",
        },
      },
    ]);
  });

  it("names the impersonator next to the acting user when the attempt is refused", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      impersonatedBy: "root-1",
    });
    mockRetryFailedJob.mockResolvedValue({
      status: "refused",
      code: "not-failed",
    });

    await retryJobCommand(INPUT);

    expect(auditedEvents()).toEqual([
      {
        action: "job.retried",
        entityType: "job",
        entityId: "42",
        actorUserId: "admin-1",
        impersonatedBy: "root-1",
        organizationId: "org-1",
        channel: "WEB",
        serviceMode: false,
        newData: { outcome: "refused", code: "not-failed" },
      },
    ]);
  });
});

describe("retryJobCommand denied callers", () => {
  it.each([
    ["a member", { orgRole: "member", userRole: "user" }],
    [
      "an organization owner without a global role",
      { orgRole: "owner", userRole: "user" },
    ],
  ])("%s is refused with no audit row and no retry", async (_label, roles) => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userId: "member-1",
      ...roles,
    });

    const result = await retryJobCommand(INPUT);

    expect(result.success).toBe(false);
    expect(typeof result.error).toBe("string");
    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(mockRetryFailedJob).not.toHaveBeenCalled();
  });

  it("an unauthenticated caller is redirected, with no audit row and no retry", async () => {
    mockGetAdminUserOrNull.mockRejectedValue(nextRedirect());

    await expect(retryJobCommand(INPUT)).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });

    expect(mockTrackAudit).not.toHaveBeenCalled();
    expect(mockRetryFailedJob).not.toHaveBeenCalled();
  });
});

describe("retryJobCommand invalid input", () => {
  it.each([
    ["an empty object", {}],
    ["a missing job id", { job: "jobs.fixture-system" }],
    ["an empty job name", { job: "", jobId: "42" }],
    ["a non-object", "42"],
    ["null", null],
  ])(
    "%s returns a failure with no audit row and no retry",
    async (_label, input) => {
      const result = await retryJobCommand(input);

      expect(result.success).toBe(false);
      expect(typeof result.error).toBe("string");
      expect(mockTrackAudit).not.toHaveBeenCalled();
      expect(mockRetryFailedJob).not.toHaveBeenCalled();
    },
  );
});

describe("retryJobCommand refusal results", () => {
  it.each([
    ["not-found", "jobs.job-not-found", "The job no longer exists"],
    ["not-failed", "jobs.job-not-failed", "The job is no longer failed"],
  ])(
    "returns the %s refusal code and message after the audit write finished",
    async (internal, code, message) => {
      mockRetryFailedJob.mockResolvedValue({
        status: "refused",
        code: internal,
      });

      const result = await retryJobCommand(INPUT);

      expect(result).toEqual({ success: false, code, error: message });
      expect(auditState.settled).toBe(1);
      expect(auditedEvents()[0]?.newData).toEqual({
        outcome: "refused",
        code: internal,
      });
    },
  );

  it("returns the unknown-job refusal code and message after the audit write finished", async () => {
    const result = await retryJobCommand({ job: "ghost.job", jobId: "42" });

    expect(result).toEqual({
      success: false,
      code: "jobs.unknown-job",
      error: "Unknown job",
    });
    expect(auditState.settled).toBe(1);
  });

  it.each([
    ["not-found", "Zadanie już nie istnieje"],
    ["not-failed", "Zadanie nie jest już nieudane"],
  ])("translates the %s refusal into Polish", async (internal, error) => {
    intlState.locale = "pl";
    mockRetryFailedJob.mockResolvedValue({
      status: "refused",
      code: internal,
    });

    const result = await retryJobCommand(INPUT);

    expect(result.error).toBe(error);
  });

  it("builds the queue options from the jobs env", async () => {
    await retryJobCommand(INPUT);

    expect(mockRetryFailedJob.mock.calls[0]?.[0]).toMatchObject({
      connection: { url: "redis://localhost:6379" },
      prefix: "retry_unit_prefix",
    });
  });
});

describe("retryJobCommand error codes", () => {
  it.each([
    ["member", { orgRole: "member", userRole: "user" }],
    ["owner without a global role", { orgRole: "owner", userRole: "user" }],
  ])("%s gets jobs.retry-denied in English", async (_label, roles) => {
    mockGetAdminUserOrNull.mockResolvedValue(null);
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userId: "member-1",
      ...roles,
    });

    const result = await retryJobCommand(INPUT);

    expect(result).toEqual({
      success: false,
      code: "jobs.retry-denied",
      error: "You do not have permission to retry jobs",
    });
  });

  it("a denied caller gets the Polish denial text", async () => {
    intlState.locale = "pl";
    mockGetAdminUserOrNull.mockResolvedValue(null);

    const result = await retryJobCommand(INPUT);

    expect(result).toEqual({
      success: false,
      code: "jobs.retry-denied",
      error: "Brak uprawnień do ponawiania zadań",
    });
  });

  it("an unreachable queue gets jobs.retry-failed in English and Polish", async () => {
    mockRetryFailedJob.mockRejectedValue(new Error("ECONNREFUSED"));

    const english = await retryJobCommand(INPUT);
    intlState.locale = "pl";
    const polish = await retryJobCommand(INPUT);

    expect(english).toEqual({
      success: false,
      code: "jobs.retry-failed",
      error: "Could not retry the job",
    });
    expect(polish).toEqual({
      success: false,
      code: "jobs.retry-failed",
      error: "Nie udało się ponowić zadania",
    });
  });

  it.each([{}, { job: "jobs.fixture-system" }, { job: "", jobId: "42" }, null])(
    "invalid input %j gets jobs.retry-failed",
    async (input) => {
      const result = await retryJobCommand(input);

      expect(result).toEqual({
        success: false,
        code: "jobs.retry-failed",
        error: "Could not retry the job",
      });
    },
  );

  it("service mode without confirmation gets the core code and retries nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await retryJobCommand(INPUT);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Confirm the change in service mode",
    });
    expect(mockRetryFailedJob).not.toHaveBeenCalled();
    expect(mockTrackAudit).not.toHaveBeenCalled();
  });

  it("a confirmation for another organization gets the core code and retries nothing", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userRole: "superadmin",
      serviceMode: true,
    });

    const result = await retryJobCommand(INPUT, {
      serviceModeConfirmed: true,
      organizationId: "org-2",
    });

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(mockRetryFailedJob).not.toHaveBeenCalled();
  });
});
