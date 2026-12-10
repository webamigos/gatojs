// @vitest-environment node
import { describe, expect, it } from "vitest";
import { slots } from "../slots";

describe("devtools slots", () => {
  it("contributes one console to app.root at priority 900", () => {
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({
      slot: "app.root",
      id: "devtools.console",
      priority: 900,
    });
    expect(typeof slots[0]?.component).toBe("function");
  });

  it("loads the console slot component lazily", async () => {
    const loaded = await (
      slots[0]?.component as unknown as () => Promise<{ default: unknown }>
    )();
    const { default: ConsoleSlot } = await import("../components/console-slot");

    expect(loaded.default).toBe(ConsoleSlot);
  });
});
