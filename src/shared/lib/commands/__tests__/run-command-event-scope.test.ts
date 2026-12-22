// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type * as EmitEventModule from "@/shared/lib/events/emit-event";
import { createIntlMock } from "./intl-fixture";

const { mockGetOrgContext, mockLogger, intl, origins, received } = vi.hoisted(
  () => ({
    mockGetOrgContext: vi.fn(),
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    intl: {
      locale: "en" as "en" | "pl",
      failTranslations: false,
      translationCalls: 0,
    },
    origins: [] as unknown[],
    received: [] as unknown[],
  }),
);

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: vi.fn(async () => null),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(),
  checkModuleAccess: vi.fn(),
}));
vi.mock("@/shared/lib/events/emit-event", async (importOriginal) => {
  const original = await importOriginal<typeof EmitEventModule>();
  return {
    ...original,
    emitEvent: (...args: Parameters<typeof original.emitEvent>) => {
      origins.push(args[0]);
      return original.emitEvent(...args);
    },
  };
});
vi.mock("@/server-registry.generated", () => {
  const record = (event: unknown) => {
    received.push(event);
  };
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.role-changed": { id: "probe.role", run: record },
          "organizations.timezone-changed": {
            id: "probe.timezone",
            run: record,
          },
        },
      },
    ],
  };
});
vi.mock("@/modules.client.generated", () => ({
  authClientPlugins: [],
  gatoBranding: {},
  clientModules: [
    { key: "probe", nav: [], routePrefixes: [], commands: ["probe.record"] },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { defineCommand } from "../define-command";
import { runCommand } from "../run-command";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const recordCommand = defineCommand({
  key: "probe.record",
  module: "probe",
  access: "member",
  input: z.object({ record: z.array(z.enum(["role", "timezone"])) }),
  failureMessage: "Probe failed",
  events: ["users.role-changed", "organizations.timezone-changed"],
  run: async (input, _context, emit) => {
    for (const event of input.record) {
      if (event === "role") {
        emit("users.role-changed", {
          userId: "u-1",
          previousRole: "user",
          role: "admin",
        });
      } else {
        emit("organizations.timezone-changed", {
          previous: null,
          timezone: "Europe/Warsaw",
        });
      }
    }
    return { success: true };
  },
});

function context(overrides: Partial<OrgContext> = {}): OrgContext {
  return {
    userId: "a-1",
    organizationId: "org-1",
    orgRole: "member",
    memberRole: "member",
    userRole: "admin",
    serviceMode: false,
    timezone: "UTC",
    impersonatedBy: null,
    ...overrides,
  };
}

beforeEach(() => {
  origins.length = 0;
  received.length = 0;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(context());
});

describe("runCommand: the event origin follows the scope of the event", () => {
  it("a recorded user event is emitted with a user origin and delivered without the organization", async () => {
    const result = await runCommand(
      recordCommand,
      { record: ["role"] },
      undefined,
    );

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      { organizationId: null, actorUserId: "a-1", impersonatedBy: null },
    ]);
    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.role-changed",
        scope: "user",
        organizationId: null,
        actorUserId: "a-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "u-1", previousRole: "user", role: "admin" },
      },
    ]);
  });

  it("the same command recording an organization event emits it with the organization origin", async () => {
    const result = await runCommand(
      recordCommand,
      { record: ["timezone"] },
      undefined,
    );

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      {
        organizationId: "org-1",
        actorUserId: "a-1",
        serviceMode: false,
        impersonatedBy: null,
      },
    ]);
    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.timezone-changed",
        scope: "organization",
        organizationId: "org-1",
        actorUserId: "a-1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { previous: null, timezone: "Europe/Warsaw" },
      },
    ]);
  });

  it("one run recording both chooses the origin per event, in record order", async () => {
    const result = await runCommand(
      recordCommand,
      { record: ["timezone", "role"] },
      undefined,
    );

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      {
        organizationId: "org-1",
        actorUserId: "a-1",
        serviceMode: false,
        impersonatedBy: null,
      },
      { organizationId: null, actorUserId: "a-1", impersonatedBy: null },
    ]);
  });

  it("a user event recorded in service mode carries neither the entered organization nor the service mode", async () => {
    mockGetOrgContext.mockResolvedValue(
      context({
        userId: "sa-1",
        organizationId: "org-2",
        orgRole: "owner",
        memberRole: "owner",
        userRole: "superadmin",
        serviceMode: true,
      }),
    );

    const result = await runCommand(
      recordCommand,
      { record: ["role"] },
      { serviceModeConfirmed: true, organizationId: "org-2" },
    );

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      { organizationId: null, actorUserId: "sa-1", impersonatedBy: null },
    ]);
  });

  it("a user event recorded while impersonating names the impersonator", async () => {
    mockGetOrgContext.mockResolvedValue(
      context({ userId: "u-target", impersonatedBy: "u-admin" }),
    );

    const result = await runCommand(
      recordCommand,
      { record: ["role"] },
      undefined,
    );

    expect(result).toEqual({ success: true });
    expect(origins).toStrictEqual([
      {
        organizationId: null,
        actorUserId: "u-target",
        impersonatedBy: "u-admin",
      },
    ]);
  });
});
