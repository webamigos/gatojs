import { beforeEach, describe, expect, it, vi } from "vitest";
import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";
import { coreEvents } from "../core-events";
import { createEventBus } from "../event-bus";

const DISABLED = { modules: { invoices: { enabled: false } } };
const ENABLED = { modules: { invoices: { enabled: true } } };
const ORIGIN = { organizationId: "org-a", actorUserId: "u1" };
const INVITED = { invitationId: "i1", email: "a@b.c", role: "member" };

const ran: string[] = [];
const enqueueJob = vi.fn();

function recorder(id: string, flags: object = {}) {
  return {
    id,
    run: () => {
      ran.push(id);
    },
    ...flags,
  };
}

const FLAGGED = { runsWhileModuleDisabled: true };
const NOT_FLAGGED = { runsWhileModuleDisabled: false };

async function emitInvited(
  invoices: object,
  config: typeof DISABLED,
): Promise<void> {
  const entries = [
    { module: "invoices", value: { "users.invited": invoices } },
    { module: "probe", value: { "users.invited": recorder("probe.other") } },
  ];
  const bus = createEventBus({
    core: coreEvents,
    events: [],
    subscribers: enabledModuleEntries(entries, config) as Parameters<
      typeof createEventBus
    >[0]["subscribers"],
    enqueueJob,
  });
  await bus.emit(ORIGIN, "users.invited", INVITED);
}

beforeEach(() => {
  ran.length = 0;
});

describe("subscribers of a disabled module", () => {
  it("run when they are flagged to run while the module is disabled", async () => {
    await emitInvited(recorder("invoices.cleanup", FLAGGED), DISABLED);

    expect(ran).toEqual(["invoices.cleanup", "probe.other"]);
  });

  it("run only when flagged, also in a list for one event", async () => {
    await emitInvited(
      [
        recorder("invoices.a-plain"),
        recorder("invoices.b-cleanup", FLAGGED),
        recorder("invoices.c-off", NOT_FLAGGED),
      ],
      DISABLED,
    );

    expect(ran).toEqual(["invoices.b-cleanup", "probe.other"]);
  });

  it.each([
    ["one without the flag", recorder("invoices.plain")],
    ["one with the flag set to false", recorder("invoices.off", NOT_FLAGGED)],
    [
      "a list without a flag",
      [recorder("invoices.a-plain"), recorder("invoices.b-plain")],
    ],
  ])("stay silent: %s", async (_label, invoices) => {
    await emitInvited(invoices, DISABLED);

    expect(ran).toEqual(["probe.other"]);
  });

  it("enqueue no job without the flag", async () => {
    const queued = {
      id: "invoices.queued",
      queued: { job: "invoices.send", payload: () => ({}) },
    };

    await emitInvited(queued, DISABLED);

    expect(enqueueJob).not.toHaveBeenCalled();
    expect(ran).toEqual(["probe.other"]);
  });
});

describe("subscribers of an enabled module", () => {
  it("all run once, with and without the flag", async () => {
    await emitInvited(
      [recorder("invoices.a-plain"), recorder("invoices.b-cleanup", FLAGGED)],
      ENABLED,
    );

    expect(ran).toEqual([
      "invoices.a-plain",
      "invoices.b-cleanup",
      "probe.other",
    ]);
  });
});
