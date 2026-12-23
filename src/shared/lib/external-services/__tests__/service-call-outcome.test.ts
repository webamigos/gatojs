import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineExternalService } from "@/shared/lib/external-services";
import type { ServiceCallOutcome } from "@/shared/lib/external-services/observe";
import {
  CALLER,
  endingOf,
  endWorld,
  freezeTime,
  header,
  ORG_1,
  reportsAt,
  startService,
  USER_1,
} from "./service-world";

const reported = vi.hoisted((): ServiceCallOutcome[] => []);

vi.mock("@/shared/lib/external-services/observe", () => ({
  reportServiceCall: (outcome: ServiceCallOutcome) => {
    reported.push(outcome);
  },
}));

const GET_REPORT = {
  method: "GET",
  path: "/v1/reports/{reportId}",
  params: { reportId: "r-1" },
  response: z.object({ id: z.string() }),
} as const;

beforeEach(() => {
  freezeTime();
  reported.length = 0;
});
afterEach(endWorld);

describe("the outcome that a call reports", () => {
  it("of a success names the organization and the user, without a code", async () => {
    const server = await startService({ status: 201, body: '{"id":"r-1"}' });

    await reportsAt(server.url).call(CALLER, GET_REPORT);

    expect(reported).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: 201,
        code: null,
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: header(server.arrivals[0], "webhook-id"),
        organizationId: ORG_1,
        actorUserId: USER_1,
      },
    ]);
  });

  it("of a failed system call has no organization and no user", async () => {
    const server = await startService({ status: 404 });

    await endingOf(
      reportsAt(server.url).callAsSystem("nightly cleanup", GET_REPORT),
    );

    expect(reported).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: 404,
        code: "core.external-not-found",
        problem: null,
        attempts: 1,
        durationMs: 0,
        requestId: header(server.arrivals[0], "webhook-id"),
        organizationId: null,
        actorUserId: null,
      },
    ]);
  });

  it("of a service that is not configured has no request id", async () => {
    const reports = defineExternalService({ id: "reports", env: () => null });

    await endingOf(reports.call(CALLER, GET_REPORT));

    expect(reported).toStrictEqual([
      {
        service: "reports",
        method: "GET",
        path: "/v1/reports/{reportId}",
        status: null,
        code: "core.external-unavailable",
        problem: "not-configured",
        attempts: 0,
        durationMs: 0,
        requestId: null,
        organizationId: ORG_1,
        actorUserId: USER_1,
      },
    ]);
  });
});
