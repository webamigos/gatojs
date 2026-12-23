import { describe, expect, it } from "vitest";
import {
  callerContext,
  encodeContext,
  systemContext,
  type ServiceCaller,
  type ServiceContext,
} from "@/shared/lib/external-services/caller-context";
import { ServiceRequestError } from "@/shared/lib/external-services/request-target";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";

const ORG_1 = "0190a000-0000-7000-8000-000000000001";
const USER_1 = "0190a000-0000-7000-8000-000000000002";
const ADMIN_1 = "0190a000-0000-7000-8000-000000000004";

const ORG_CONTEXT: OrgContext = {
  userId: USER_1,
  organizationId: ORG_1,
  orgRole: "admin",
  memberRole: "planted-accountant",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const JOB_CONTEXT: OrganizationJobContext = {
  organizationId: ORG_1,
  actorUserId: USER_1,
  serviceMode: false,
  timezone: "Europe/Warsaw",
  enqueuedAt: new Date("2026-12-22T09:00:00Z"),
  jobId: "job-1",
  attempt: 1,
  maxAttempts: 3,
  signal: new AbortController().signal,
  log: {} as OrganizationJobContext["log"],
  progress: async () => undefined,
  enqueue: async () => ({ outboxId: "outbox-1", duplicate: false }),
};

const JOB_ORIGIN = {
  organizationId: ORG_1,
  actorUserId: USER_1,
  serviceMode: false,
};

function sentJson(context: ServiceContext): string {
  return Buffer.from(encodeContext(context), "base64url").toString("utf8");
}

describe("callerContext from an OrgContext", () => {
  it("encodes the context of the published test vector", () => {
    expect(encodeContext(callerContext("reports", ORG_CONTEXT))).toBe(
      "eyJ2IjoxLCJzZXJ2aWNlIjoicmVwb3J0cyIsIm9yZ2FuaXphdGlvbklkIjoiMDE5MGEwMDAtMDAwMC03MDAwLTgwMDAtMDAwMDAwMDAwMDAxIiwiYWN0b3IiOnsidHlwZSI6InVzZXIiLCJ1c2VySWQiOiIwMTkwYTAwMC0wMDAwLTcwMDAtODAwMC0wMDAwMDAwMDAwMDIifSwic2VydmljZU1vZGUiOmZhbHNlLCJpbXBlcnNvbmF0ZWRCeSI6bnVsbH0",
    );
  });

  it("sends the impersonated user as the actor and names the real person", () => {
    expect(
      sentJson(
        callerContext("reports", { ...ORG_CONTEXT, impersonatedBy: ADMIN_1 }),
      ),
    ).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":false,"impersonatedBy":"0190a000-0000-7000-8000-000000000004"}',
    );
  });

  it("reports service mode of a superadmin", () => {
    expect(
      sentJson(
        callerContext("reports", {
          ...ORG_CONTEXT,
          orgRole: "owner",
          memberRole: "owner",
          userRole: "superadmin",
          serviceMode: true,
        }),
      ),
    ).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":true,"impersonatedBy":null}',
    );
  });

  it("never sends personal data, roles or the timezone", () => {
    const caller = {
      ...ORG_CONTEXT,
      email: "planted@example.com",
      name: "Planted Name",
      role: "planted-role",
    };
    const context = callerContext("reports", caller);

    expect(context).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: "0190a000-0000-7000-8000-000000000001",
      actor: {
        type: "user",
        userId: "0190a000-0000-7000-8000-000000000002",
      },
      serviceMode: false,
      impersonatedBy: null,
    });
    expect(sentJson(context)).not.toMatch(
      /planted|email|"name"|role|timezone|Warsaw/i,
    );
  });
});

describe("callerContext from a job", () => {
  it.each<[string, ServiceCaller]>([
    ["an organization job context", JOB_CONTEXT],
    ["a job origin", JOB_ORIGIN],
  ])("sends the user of %s without impersonatedBy", (_label, caller) => {
    expect(sentJson(callerContext("reports", caller))).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":false}',
    );
    expect(callerContext("reports", caller)).not.toHaveProperty(
      "impersonatedBy",
    );
  });

  it.each<[string, ServiceCaller]>([
    ["an organization job context", { ...JOB_CONTEXT, actorUserId: null }],
    ["a job origin", { ...JOB_ORIGIN, actorUserId: null }],
  ])("sends a system actor for %s without a user", (_label, caller) => {
    expect(sentJson(callerContext("reports", caller))).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"system"},"serviceMode":false}',
    );
  });

  it("returns a system actor for a job origin without a user", () => {
    expect(
      callerContext("reports", { ...JOB_ORIGIN, actorUserId: null }),
    ).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: "0190a000-0000-7000-8000-000000000001",
      actor: { type: "system" },
      serviceMode: false,
    });
  });

  it("explains that a caller needs an organization", () => {
    const caller = { ...JOB_ORIGIN, organizationId: "" };

    expect(() => callerContext("reports", caller)).toThrow(
      new ServiceRequestError(
        "A call on behalf of a caller needs an organizationId",
      ),
    );
  });

  it("never forwards the reason of a job origin", () => {
    const context = callerContext("reports", {
      ...JOB_ORIGIN,
      reason: "planted reason",
    });

    expect(context).not.toHaveProperty("reason");
    expect(sentJson(context)).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":false}',
    );
  });

  it("keeps service mode of a job origin", () => {
    expect(
      sentJson(callerContext("reports", { ...JOB_ORIGIN, serviceMode: true })),
    ).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":true}',
    );
  });

  it.each([
    ["null", null],
    ["an empty string", ""],
    ["undefined", undefined],
  ])("refuses a caller whose organization is %s", (_label, organizationId) => {
    const caller = { ...JOB_ORIGIN, organizationId } as ServiceCaller;

    expect(() => callerContext("reports", caller)).toThrow(ServiceRequestError);
  });
});

describe("systemContext", () => {
  it("sends the reason and no organization", () => {
    expect(sentJson(systemContext("reports", "nightly cleanup"))).toBe(
      '{"v":1,"service":"reports","organizationId":null,"reason":"nightly cleanup","actor":{"type":"system"},"serviceMode":false}',
    );
  });

  it("returns a system actor and no organization", () => {
    expect(systemContext("reports", "nightly cleanup")).toStrictEqual({
      v: 1,
      service: "reports",
      organizationId: null,
      reason: "nightly cleanup",
      actor: { type: "system" },
      serviceMode: false,
    });
  });

  it("explains that a system call needs a reason", () => {
    expect(() => systemContext("reports", " ")).toThrow(
      new ServiceRequestError("A system call needs a reason"),
    );
  });

  it.each([[""], ["   "], ["\n\t"]])(
    "refuses the blank reason %j",
    (reason) => {
      expect(() => systemContext("reports", reason)).toThrow(
        ServiceRequestError,
      );
    },
  );
});

describe("encodeContext", () => {
  it("writes the keys in the order of the contract", () => {
    expect(
      sentJson({
        impersonatedBy: null,
        serviceMode: false,
        actor: { userId: USER_1, type: "user" },
        reason: "manual run",
        organizationId: ORG_1,
        service: "reports",
        v: 1,
      }),
    ).toBe(
      '{"v":1,"service":"reports","organizationId":"0190a000-0000-7000-8000-000000000001","reason":"manual run","actor":{"type":"user","userId":"0190a000-0000-7000-8000-000000000002"},"serviceMode":false,"impersonatedBy":null}',
    );
  });

  it("uses the URL-safe alphabet without padding", () => {
    expect(encodeContext(systemContext("reports", "Zażółć ??? >>>"))).toBe(
      "eyJ2IjoxLCJzZXJ2aWNlIjoicmVwb3J0cyIsIm9yZ2FuaXphdGlvbklkIjpudWxsLCJyZWFzb24iOiJaYcW8w7PFgsSHID8_PyA-Pj4iLCJhY3RvciI6eyJ0eXBlIjoic3lzdGVtIn0sInNlcnZpY2VNb2RlIjpmYWxzZX0",
    );
  });
});

describe("callerContext of a caller without a usable identity", () => {
  it.each<[string, ServiceCaller]>([
    ["a session", { ...ORG_CONTEXT, organizationId: "  " }],
    ["a job", { ...JOB_CONTEXT, organizationId: "  " }],
    ["a job origin", { ...JOB_ORIGIN, organizationId: "  " }],
  ])("refuses a blank organization in %s", (_label, caller) => {
    expect(() => callerContext("reports", caller)).toThrow(
      new ServiceRequestError(
        "A call on behalf of a caller needs an organizationId",
      ),
    );
  });

  it.each<[string, ServiceCaller]>([
    ["an empty user in a session", { ...ORG_CONTEXT, userId: "" }],
    ["a blank user in a session", { ...ORG_CONTEXT, userId: "  " }],
    ["an empty user in a job", { ...JOB_CONTEXT, actorUserId: "" }],
    ["a blank user in a job", { ...JOB_CONTEXT, actorUserId: "  " }],
    ["an empty user in a job origin", { ...JOB_ORIGIN, actorUserId: "" }],
    ["a blank user in a job origin", { ...JOB_ORIGIN, actorUserId: "  " }],
    [
      "a session that lost its user",
      { ...ORG_CONTEXT, userId: undefined } as unknown as ServiceCaller,
    ],
  ])("refuses %s", (_label, caller) => {
    expect(() => callerContext("reports", caller)).toThrow(
      new ServiceRequestError("A call on behalf of a user needs a user id"),
    );
  });

  it.each([
    [USER_1, { type: "user", userId: USER_1 }],
    [null, { type: "system" }],
  ])(
    "reads a job origin with an undefined userId and the actor %s as a job origin",
    (actorUserId, actor) => {
      const origin = { ...JOB_ORIGIN, actorUserId, userId: undefined };

      expect(callerContext("reports", origin)).toStrictEqual({
        v: 1,
        service: "reports",
        organizationId: ORG_1,
        actor,
        serviceMode: false,
      });
    },
  );
});
