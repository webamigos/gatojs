// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));

vi.mock("@/server-registry.generated", () => ({ auditSinks: [] }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "@/shared/lib/auth/request-principal";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { trackAudit, type AuditEvent, type AuditSink } from "../audit";

const BASIA_IN_A: RequestPrincipal = {
  channel: "mcp",
  userId: "user-basia",
  organizationId: "org-a",
  accountRole: "user",
  credentialId: "client-1",
  scopes: ["mcp:read"],
  correlationId: "0190a000-0000-7000-8000-000000000001",
};

const ANNA_IN_B: RequestPrincipal = {
  ...BASIA_IN_A,
  userId: "user-anna",
  organizationId: "org-b",
  credentialId: "client-2",
  correlationId: "0190a000-0000-7000-8000-000000000002",
};

const ROW_OF_A_SUBSCRIBER: AuditEvent = {
  organizationId: "org-a",
  actorUserId: "user-basia",
  serviceMode: false,
  impersonatedBy: null,
  action: "organization.timezone_changed",
  entityType: "organization",
  entityId: "org-a",
};

let delivered: AuditEvent[];

const sink: AuditSink = async (event) => {
  delivered.push(event);
};

beforeEach(() => {
  delivered = [];
  logError.mockReset();
});

describe("trackAudit under a request principal, for an event that names no channel", () => {
  it("adds the MCP channel, the client and the correlation id, and keeps the rest", async () => {
    await runWithRequestPrincipal(BASIA_IN_A, () =>
      trackAudit(ROW_OF_A_SUBSCRIBER, [sink]),
    );

    expect(delivered).toStrictEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-basia",
        serviceMode: false,
        impersonatedBy: null,
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: "org-a",
        channel: "MCP",
        credentialId: "client-1",
        correlationId: "0190a000-0000-7000-8000-000000000001",
      },
    ]);
  });

  it("keeps two principals that run at the same time apart", async () => {
    const track = async (event: AuditEvent, waitMs: number) => {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      await trackAudit(event, [sink]);
    };

    await Promise.all([
      runWithRequestPrincipal(BASIA_IN_A, () => track(ROW_OF_A_SUBSCRIBER, 20)),
      runWithRequestPrincipal(ANNA_IN_B, () =>
        track({ ...ROW_OF_A_SUBSCRIBER, organizationId: "org-b" }, 5),
      ),
    ]);

    expect(delivered).toHaveLength(2);
    expect(delivered[0]).toMatchObject({
      organizationId: "org-b",
      credentialId: "client-2",
      correlationId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(delivered[1]).toMatchObject({
      organizationId: "org-a",
      credentialId: "client-1",
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
  });

  it("gives an account event the MCP channel and no field it does not declare", async () => {
    await runWithRequestPrincipal(BASIA_IN_A, () =>
      trackAudit(
        {
          organizationId: null,
          subjectUserId: "user-basia",
          actorUserId: "user-basia",
          impersonatedBy: null,
          action: "account.profile_updated",
        },
        [sink],
      ),
    );

    expect(delivered).toStrictEqual([
      {
        organizationId: null,
        subjectUserId: "user-basia",
        actorUserId: "user-basia",
        impersonatedBy: null,
        action: "account.profile_updated",
        channel: "MCP",
      },
    ]);
  });

  it("does not fail when a sink fails, and logs the failure", async () => {
    await expect(
      runWithRequestPrincipal(BASIA_IN_A, () =>
        trackAudit(ROW_OF_A_SUBSCRIBER, [
          async () => {
            throw new Error("the database is down");
          },
          sink,
        ]),
      ),
    ).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledTimes(1);
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({ channel: "MCP" });
  });
});

describe("trackAudit without a reason to name an AI app", () => {
  it("leaves an event with its own channel as it is, also under a principal", async () => {
    await runWithRequestPrincipal(BASIA_IN_A, () =>
      trackAudit(
        { ...ROW_OF_A_SUBSCRIBER, channel: "API", credentialId: "key-1" },
        [sink],
      ),
    );

    expect(delivered).toStrictEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-basia",
        serviceMode: false,
        impersonatedBy: null,
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: "org-a",
        channel: "API",
        credentialId: "key-1",
      },
    ]);
  });

  it("adds none of the three keys after the run of a principal ended", async () => {
    await runWithRequestPrincipal(BASIA_IN_A, async () => undefined);
    await trackAudit(ROW_OF_A_SUBSCRIBER, [sink]);

    expect(delivered).toStrictEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-basia",
        serviceMode: false,
        impersonatedBy: null,
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: "org-a",
      },
    ]);
  });

  it("adds only SYSTEM in a job that has no principal", async () => {
    await runInJobScope(() => trackAudit(ROW_OF_A_SUBSCRIBER, [sink]));

    expect(delivered).toStrictEqual([
      {
        organizationId: "org-a",
        actorUserId: "user-basia",
        serviceMode: false,
        impersonatedBy: null,
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: "org-a",
        channel: "SYSTEM",
      },
    ]);
  });
});
