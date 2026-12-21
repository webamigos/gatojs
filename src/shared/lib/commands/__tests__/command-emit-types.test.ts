import { describe, expect, expectTypeOf, it } from "vitest";
import { emitEvent } from "@/shared/lib/events";
import type { CommandEmit } from "../define-command";

const CHANGED = { previous: null, timezone: "Europe/Warsaw" };

function commandEmits(
  emit: CommandEmit<"organizations.timezone-changed">,
  tx: unknown,
) {
  return {
    recorded: () => emit("organizations.timezone-changed", CHANGED),
    transactional: () =>
      emit("organizations.timezone-changed", CHANGED, { tx }),
    undeclared: () =>
      // @ts-expect-error the command does not declare organizations.deleted
      emit("organizations.deleted", { name: "Acme" }),
    undeclaredInTransaction: () =>
      // @ts-expect-error the command does not declare organizations.deleted
      emit("organizations.deleted", { name: "Acme" }, { tx }),
    withoutTransaction: () =>
      // @ts-expect-error the options of a command emit carry a transaction
      emit("organizations.timezone-changed", CHANGED, {}),
    wrongPayload: () =>
      // @ts-expect-error the payload belongs to the event
      emit("organizations.timezone-changed", { name: "Acme" }, { tx }),
  };
}

function eventEmits(tx: unknown) {
  const origin = { organizationId: "org-1", actorUserId: "u-1" };
  return {
    plain: () => emitEvent(origin, "organizations.timezone-changed", CHANGED),
    transactional: () =>
      emitEvent(origin, "organizations.timezone-changed", CHANGED, { tx }),
  };
}

type CommandEmits = ReturnType<typeof commandEmits>;
type EventEmits = ReturnType<typeof eventEmits>;

describe("types of a transactional emit", () => {
  it("a command emit returns nothing without tx and a promise with it", () => {
    expect(commandEmits).toBeTypeOf("function");
    expectTypeOf<ReturnType<CommandEmits["recorded"]>>().toEqualTypeOf<void>();
    expectTypeOf<ReturnType<CommandEmits["transactional"]>>().toEqualTypeOf<
      Promise<void>
    >();
  });

  it("emitEvent returns afterCommit with and without tx", () => {
    expect(eventEmits).toBeTypeOf("function");
    expectTypeOf<ReturnType<EventEmits["plain"]>>().toEqualTypeOf<
      Promise<{ afterCommit(): Promise<void> }>
    >();
    expectTypeOf<ReturnType<EventEmits["transactional"]>>().toEqualTypeOf<
      Promise<{ afterCommit(): Promise<void> }>
    >();
  });
});
