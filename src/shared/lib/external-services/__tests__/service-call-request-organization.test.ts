import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ServiceRequestError } from "@/shared/lib/external-services";
import {
  runForOrganization,
  runInOrganizationScope,
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  CALLER,
  endWorld,
  freezeTime,
  ORG_1,
  ORG_2,
  reportsAt,
  sentContext,
  startService,
} from "./service-world";

const config = vi.hoisted(() => ({
  security: { requestTenantGuard: "error" },
}));

vi.mock("@/gato.config", () => ({ default: config }));

const FOUND = { status: 200, body: '{"id":"r-1"}' };
const LIST = {
  method: "GET",
  path: "/v1/reports",
  response: z.object({ id: z.string() }),
} as const;
const OTHER_SESSION = { ...CALLER, organizationId: ORG_2 };
const OTHER_ORIGIN = {
  organizationId: ORG_2,
  actorUserId: null,
  serviceMode: false,
};
const REFUSED = new ServiceRequestError(
  "caller belongs to another organization than the request",
);

let logs: LogCapture;

beforeEach(() => {
  freezeTime();
  config.security.requestTenantGuard = "error";
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await endWorld();
});

describe("a call in a request of an organization", () => {
  it.each([
    ["a session", "error", OTHER_SESSION],
    ["a job origin", "error", OTHER_ORIGIN],
    ["a session", "warn", OTHER_SESSION],
    ["a job origin", "warn", OTHER_ORIGIN],
  ])(
    "refuses %s of another organization, also with the guard on %s",
    async (_label, mode, caller) => {
      config.security.requestTenantGuard = mode;
      const server = await startService(FOUND);

      await expect(
        runInRequestOrganization({ organizationId: ORG_1 }, () =>
          reportsAt(server.url).call(caller, LIST),
        ),
      ).rejects.toThrow(REFUSED);

      expect(server.arrivals).toHaveLength(0);
      expect(logs.records).toEqual([]);
    },
  );

  it("sends a caller of the same organization", async () => {
    const server = await startService(FOUND);

    await runInRequestOrganization({ organizationId: ORG_1 }, () =>
      reportsAt(server.url).call(CALLER, LIST),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_1,
    });
  });

  it("sends a system call", async () => {
    const server = await startService(FOUND);

    await runInRequestOrganization({ organizationId: ORG_1 }, () =>
      reportsAt(server.url).callAsSystem("nightly cleanup", LIST),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: null,
      reason: "nightly cleanup",
    });
  });
});

describe("a deliberate step out of the organization of a request", () => {
  it("through withoutTenantScope sends a caller of another organization", async () => {
    const server = await startService(FOUND);

    await runInRequestOrganization({ organizationId: ORG_1 }, () =>
      withoutTenantScope("compare two organizations", () =>
        reportsAt(server.url).call(OTHER_SESSION, LIST),
      ),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_2,
    });
  });

  it("through runForOrganization sends a caller of that organization", async () => {
    const server = await startService(FOUND);

    await runInRequestOrganization({ organizationId: ORG_1 }, () =>
      runForOrganization(ORG_2, "copy a report", () =>
        reportsAt(server.url).call(OTHER_SESSION, LIST),
      ),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_2,
    });
  });

  it("through runForOrganization refuses a caller of the organization it left", async () => {
    const server = await startService(FOUND);

    await expect(
      runInRequestOrganization({ organizationId: ORG_1 }, () =>
        runForOrganization(ORG_2, "copy a report", () =>
          reportsAt(server.url).call(CALLER, LIST),
        ),
      ),
    ).rejects.toThrow(REFUSED);

    expect(server.arrivals).toHaveLength(0);
  });
});

describe("a call without an organization in the request", () => {
  it("sends the organization of its caller", async () => {
    const server = await startService(FOUND);

    await reportsAt(server.url).call(OTHER_ORIGIN, LIST);

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_2,
    });
  });
});

describe("an organization job inside a request", () => {
  it("names the job, not the request, when it refuses a caller", async () => {
    const server = await startService(FOUND);

    await expect(
      runInRequestOrganization({ organizationId: ORG_1 }, () =>
        runInOrganizationScope(ORG_1, () =>
          reportsAt(server.url).call(OTHER_SESSION, LIST),
        ),
      ),
    ).rejects.toThrow(
      new ServiceRequestError(
        "caller belongs to another organization than the running job",
      ),
    );

    expect(server.arrivals).toHaveLength(0);
  });

  it("of another organization sends a caller of the job's organization", async () => {
    const server = await startService(FOUND);

    await runInRequestOrganization({ organizationId: ORG_1 }, () =>
      runInOrganizationScope(ORG_2, () =>
        reportsAt(server.url).call(OTHER_SESSION, LIST),
      ),
    );

    expect(server.arrivals).toHaveLength(1);
    expect(sentContext(server.arrivals[0])).toMatchObject({
      organizationId: ORG_2,
    });
  });

  it("of another organization refuses a caller of the request's organization", async () => {
    const server = await startService(FOUND);

    await expect(
      runInRequestOrganization({ organizationId: ORG_1 }, () =>
        runInOrganizationScope(ORG_2, () =>
          reportsAt(server.url).call(CALLER, LIST),
        ),
      ),
    ).rejects.toThrow(
      new ServiceRequestError(
        "caller belongs to another organization than the running job",
      ),
    );

    expect(server.arrivals).toHaveLength(0);
  });
});
