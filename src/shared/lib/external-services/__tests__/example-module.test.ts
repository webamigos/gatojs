import { readExternalServiceEnv } from "@gatojs/env";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import { assertServiceModeConfirmed } from "@/shared/lib/auth/service-mode";
import { defineExternalService } from "@/shared/lib/external-services";
import {
  fakeExternalService,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import {
  createJobEnqueuer,
  createJobRegistry,
  defineJobs,
} from "@/shared/lib/jobs";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";

const { session } = vi.hoisted(() => ({
  session: { context: {} as OrgContext },
}));

vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: async () => session.context,
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const reports = defineExternalService({
  id: "reports",
  env: () => readExternalServiceEnv("REPORTS", process.env),
});

const reportSchema = z.object({ id: z.string(), title: z.string() });
const createReportSchema = z.object({
  requestId: z.uuid(),
  title: z.string().min(1),
});

type Report = z.output<typeof reportSchema>;

async function getReportsQuery(): Promise<Report[]> {
  const context = await getOrgContext();
  return reports.call(context, {
    method: "GET",
    path: "/v1/reports",
    response: z.array(reportSchema),
  });
}

async function createReportCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<Report>> {
  try {
    const context = await getOrgContext();
    assertServiceModeConfirmed(context, confirmation);
    const { requestId, title } = createReportSchema.parse(input);
    const report = await reports.call(context, {
      method: "POST",
      path: "/v1/reports",
      body: { title },
      idempotencyKey: requestId,
      response: reportSchema,
      errors: { "quota-exceeded": "reports.quota-exceeded" },
    });
    return { success: true, data: report };
  } catch (error) {
    return handleCommandError(error, { code: "reports.create-failed" });
  }
}

const jobs = defineJobs({
  "reports.refresh": {
    scope: "organization",
    payload: z.object({ reportId: z.string() }),
    attempts: 3,
    run: ({ reportId }, ctx) =>
      reports.call(ctx, {
        method: "POST",
        path: "/v1/reports/{reportId}/refresh",
        params: { reportId },
        idempotencyKey: ctx.jobId,
        response: null,
      }),
  },
});

const ACME = "0190a000-0000-7000-8000-000000000001";
const ANN = "0190a000-0000-7000-8000-000000000002";
const GLOBEX = "0190a000-0000-7000-8000-000000000003";
const REQUEST_ID = "0190a000-0000-7000-8000-00000000000b";

function signIn(overrides: Partial<OrgContext> = {}): void {
  session.context = {
    userId: ANN,
    organizationId: ACME,
    orgRole: "member",
    memberRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
    ...overrides,
  };
}

let fake: ServiceFake;

beforeEach(() => {
  signIn();
  fake = fakeExternalService(reports);
});

afterEach(() => fake.restore());

describe("getReportsQuery", () => {
  it("shows each organization only its own reports", async () => {
    fake.on("GET", "/v1/reports", ({ context }) => ({
      status: 200,
      json:
        context.organizationId === ACME ? [{ id: "r-1", title: "Sales" }] : [],
    }));

    expect(await getReportsQuery()).toEqual([{ id: "r-1", title: "Sales" }]);

    signIn({ organizationId: GLOBEX });
    expect(await getReportsQuery()).toEqual([]);
  });
});

describe("createReportCommand", () => {
  it("sends the report on behalf of the signed-in user", async () => {
    fake.on("POST", "/v1/reports", {
      status: 201,
      json: { id: "r-2", title: "Costs" },
    });

    const result = await createReportCommand({
      requestId: REQUEST_ID,
      title: "Costs",
    });

    expect(result).toEqual({
      success: true,
      data: { id: "r-2", title: "Costs" },
    });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({
      body: { title: "Costs" },
      idempotencyKey: REQUEST_ID,
      context: { organizationId: ACME, actor: { type: "user", userId: ANN } },
    });
  });

  it("returns the module's own code for an error that the service names", async () => {
    fake.on("POST", "/v1/reports", {
      status: 422,
      json: { error: { code: "quota-exceeded" } },
    });

    const result = await createReportCommand({
      requestId: REQUEST_ID,
      title: "Costs",
    });

    expect(result).toEqual({
      success: false,
      code: "reports.quota-exceeded",
      error: "reports.quota-exceeded",
    });
  });

  it("returns a shared code when the service does not answer in time", async () => {
    fake.on("POST", "/v1/reports", { failure: "timeout" });

    const result = await createReportCommand({
      requestId: REQUEST_ID,
      title: "Costs",
    });

    expect(result).toMatchObject({
      success: false,
      code: "core.external-timeout",
    });
  });

  it("sends nothing for invalid input", async () => {
    const result = await createReportCommand({
      requestId: REQUEST_ID,
      title: "",
    });

    expect(result).toMatchObject({
      success: false,
      code: "reports.create-failed",
    });
    expect(fake.calls).toEqual([]);
  });

  it("sends nothing in service mode without the confirmation", async () => {
    signIn({ serviceMode: true });

    const result = await createReportCommand({
      requestId: REQUEST_ID,
      title: "Costs",
    });

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(fake.calls).toEqual([]);
  });
});

describe("the reports.refresh job", () => {
  it("runs again after 503 with the same idempotency key", async () => {
    const answers = [{ status: 503 }, { status: 202 }];
    fake.on(
      "POST",
      "/v1/reports/{reportId}/refresh",
      () => answers.shift() ?? { status: 500 },
    );
    const registry = createJobRegistry({
      jobs: [{ module: "reports", value: jobs }],
      schedules: [],
    });
    const runtime = createMemoryJobRuntime({ registry });
    const enqueueJob = createJobEnqueuer({
      registry: () => registry,
      runtimes: () => [runtime],
    });

    await enqueueJob(
      { organizationId: ACME, actorUserId: ANN, serviceMode: false },
      "reports.refresh",
      { reportId: "r-1" },
    );
    const [run] = await runtime.drain();

    expect(run).toMatchObject({ status: "completed", attempts: 2 });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[0]).toMatchObject({
      params: { reportId: "r-1" },
      context: { organizationId: ACME, actor: { type: "user", userId: ANN } },
    });
    expect(fake.calls.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      run?.jobId,
      run?.jobId,
    ]);
  });
});
