// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { EnqueueJob } from "@/shared/lib/jobs/enqueue";
import { createIntlMock } from "./intl-fixture";

const { mockLogger, enqueueJob, intl, timeline } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  enqueueJob: vi.fn<EnqueueJob>(),
  intl: {
    locale: "en" as "en" | "pl",
    failTranslations: false,
    translationCalls: 0,
  },
  timeline: [] as string[],
}));

const CONTEXT: OrgContext = {
  userId: "u-1",
  organizationId: "org-1",
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "UTC",
  impersonatedBy: null,
};

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next-intl/server", () => createIntlMock(intl));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({
  enqueueJob: (...args: Parameters<EnqueueJob>) => enqueueJob(...args),
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => CONTEXT,
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getAdminUserOrNull: vi.fn(async () => null),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(),
  checkModuleAccess: vi.fn(),
}));
vi.mock("@/server-registry.generated", () => {
  const plain = (id: string) => ({
    id,
    run: (event: { payload: Record<string, unknown> }) => {
      timeline.push(`plain ${String(event.payload.timezone ?? id)}`);
    },
  });
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "organizations.timezone-changed": [
            plain("probe.a-plain"),
            {
              id: "probe.b-queued",
              queued: {
                job: "probe.timezone",
                payload: (event: { payload: { timezone: string } }) => ({
                  timezone: event.payload.timezone,
                }),
                jobKey: (event: { payload: { timezone: string } }) =>
                  `zone-${event.payload.timezone}`,
              },
            },
          ],
          "users.role-changed": [
            plain("probe.role"),
            {
              id: "probe.role-queued",
              queued: {
                job: "probe.role",
                payload: () => ({ subject: "u-2" }),
                jobKey: () => "role-u-2",
              },
            },
          ],
          "organizations.deleted": {
            id: "probe.deleted-queued",
            queued: { job: "probe.deleted", payload: () => ({}) },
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
    {
      key: "organizations",
      nav: [],
      routePrefixes: [],
      commands: ["organizations.probe"],
    },
  ],
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { failure } from "../command-errors";
import { defineCommand, type CommandEmit } from "../define-command";
import { runCommand } from "../run-command";
import { JobPayloadError } from "@/shared/lib/jobs";
import type { OperationResult } from "@/shared/types/common";

type ProbeEvent = "organizations.timezone-changed" | "users.role-changed";
type ProbeRun = (emit: CommandEmit<ProbeEvent>) => Promise<OperationResult>;

const FAILED = {
  success: false,
  code: "organizations.timezone-failed",
  error: "Could not change the time zone",
};

let probeRun: ProbeRun;

const probeCommand = defineCommand({
  key: "organizations.probe",
  module: "organizations",
  access: "member",
  input: z.object({}),
  failureCode: "organizations.timezone-failed",
  events: ["organizations.timezone-changed", "users.role-changed"],
  run: async (_input, _context, emit): Promise<OperationResult> =>
    probeRun(emit),
});

function runProbe(run: ProbeRun) {
  probeRun = run;
  return runCommand(probeCommand, {}, undefined);
}

function zone(timezone: string) {
  return { previous: null, timezone };
}

beforeEach(() => {
  timeline.length = 0;
  mockLogger.error.mockReset();
  enqueueJob.mockReset();
  enqueueJob.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    timeline.push("enqueued");
    return { outboxId: "outbox-1", duplicate: false };
  });
});

describe("runCommand: emit with tx", () => {
  it("enqueues through the transaction before run returns and runs the plain subscriber once after success", async () => {
    const result = await runProbe(async (emit) => {
      await emit("organizations.timezone-changed", zone("Europe/Warsaw"), {
        tx: "tx-1",
      });
      timeline.push("run returns");
      return { success: true };
    });

    expect(result).toEqual({ success: true });
    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: "org-1", actorUserId: "u-1", serviceMode: false },
        "probe.timezone",
        { timezone: "Europe/Warsaw" },
        { tx: "tx-1", jobKey: "zone-Europe/Warsaw" },
      ],
    ]);
    expect(timeline).toEqual([
      "enqueued",
      "run returns",
      "plain Europe/Warsaw",
    ]);
  });

  it("a command that returns a failure after the emit runs no plain subscriber", async () => {
    const result = await runProbe(async (emit) => {
      await emit("organizations.timezone-changed", zone("Europe/Warsaw"), {
        tx: "tx-1",
      });
      return failure("organizations.timezone-failed");
    });

    expect(result).toEqual(FAILED);
    expect(timeline).toEqual(["enqueued"]);
  });

  it("a command that throws after the emit runs no plain subscriber", async () => {
    const result = await runProbe(async (emit) => {
      await emit("organizations.timezone-changed", zone("Europe/Warsaw"), {
        tx: "tx-1",
      });
      throw new Error("commit failed");
    });

    expect(result).toEqual(FAILED);
    expect(timeline).toEqual(["enqueued"]);
  });

  it("a failing enqueue rejects the emit, so run throws and the command fails", async () => {
    const rejection = new JobPayloadError("payload does not match");
    enqueueJob.mockRejectedValue(rejection);
    let seen: unknown;

    const result = await runProbe(async (emit) => {
      try {
        await emit("organizations.timezone-changed", zone("Europe/Warsaw"), {
          tx: "tx-1",
        });
      } catch (error) {
        seen = error;
        throw error;
      }
      return { success: true };
    });

    expect(seen).toBe(rejection);
    expect(result).toEqual(FAILED);
    expect(timeline).toEqual([]);
  });

  it("a user event keeps its user origin and enqueues a system job through the transaction", async () => {
    const result = await runProbe(async (emit) => {
      await emit(
        "users.role-changed",
        { userId: "u-2", previousRole: "user", role: "admin" },
        { tx: "tx-1" },
      );
      return { success: true };
    });

    expect(result).toEqual({ success: true });
    expect(enqueueJob.mock.calls).toStrictEqual([
      [
        { organizationId: null, actorUserId: "u-1", serviceMode: false },
        "probe.role",
        { subject: "u-2" },
        { tx: "tx-1", jobKey: "role-u-2" },
      ],
    ]);
    expect(timeline).toEqual(["enqueued", "plain probe.role"]);
  });

  it("an event the command does not declare is refused with tx too and enqueues nothing", async () => {
    const result = await runProbe(async (emit) => {
      await (emit as unknown as CommandEmit<"organizations.deleted">)(
        "organizations.deleted",
        { name: "Acme" },
        { tx: "tx-1" },
      );
      return { success: true };
    });

    expect(result).toEqual(FAILED);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});

describe("runCommand: recording order", () => {
  it.each([
    [
      "with tx, then without",
      [true, false],
      ["plain Europe/Warsaw", "plain Asia/Tokyo"],
    ],
    [
      "without tx, then with",
      [false, true],
      ["plain Europe/Warsaw", "plain Asia/Tokyo"],
    ],
  ])(
    "events recorded %s reach the plain subscribers in recording order",
    async (_case, [first, second], expected) => {
      const result = await runProbe(async (emit) => {
        const record = async (timezone: string, withTx: boolean) =>
          withTx
            ? emit("organizations.timezone-changed", zone(timezone), {
                tx: "tx-1",
              })
            : emit("organizations.timezone-changed", zone(timezone));
        await record("Europe/Warsaw", first);
        await record("Asia/Tokyo", second);
        return { success: true };
      });

      expect(result).toEqual({ success: true });
      expect(timeline.filter((step) => step.startsWith("plain"))).toEqual(
        expected,
      );
      const transactions = Object.fromEntries(
        enqueueJob.mock.calls.map(([, , payload, options]) => [
          (payload as { timezone: string }).timezone,
          options?.tx,
        ]),
      );
      expect(transactions).toEqual({
        "Europe/Warsaw": first ? "tx-1" : undefined,
        "Asia/Tokyo": second ? "tx-1" : undefined,
      });
    },
  );
});

describe("runCommand: emit without tx", () => {
  it("enqueues only after run returned success and without a transaction", async () => {
    const result = await runProbe(async (emit) => {
      emit("organizations.timezone-changed", zone("Europe/Warsaw"));
      timeline.push("run returns");
      return { success: true };
    });

    expect(result).toEqual({ success: true });
    expect(timeline).toEqual([
      "run returns",
      "plain Europe/Warsaw",
      "enqueued",
    ]);
    expect(enqueueJob.mock.calls[0]?.[3]?.tx).toBeUndefined();
  });

  it("a failing enqueue is only logged and the command still succeeds", async () => {
    enqueueJob.mockRejectedValue(new JobPayloadError("payload does not match"));

    const result = await runProbe(async (emit) => {
      emit("organizations.timezone-changed", zone("Europe/Warsaw"));
      return { success: true };
    });

    expect(result).toEqual({ success: true });
    expect(timeline).toEqual(["plain Europe/Warsaw"]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      "Event subscriber failed",
      expect.objectContaining({ subscriber: "probe.b-queued" }),
    );
  });
});
