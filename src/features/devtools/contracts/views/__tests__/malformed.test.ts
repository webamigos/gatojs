import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { commandRow, commandSteps } from "../commands";
import { eventRow, eventSubscribers } from "../events";
import { permissionRow } from "../permissions";

const entryWith = (kind: string, data: unknown): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: null,
  kind,
  module: null,
  durationMs: 4,
  data,
});

const MALFORMED = [null, undefined, "text", 42, true, []];

describe("view models with malformed entries", () => {
  it.each(MALFORMED)("never throw for data %j", (data) => {
    expect(() => commandRow(entryWith("command", data))).not.toThrow();
    expect(() => commandSteps(entryWith("command", data))).not.toThrow();
    expect(() => eventRow(entryWith("event", data))).not.toThrow();
    expect(() => eventSubscribers(entryWith("event", data))).not.toThrow();
    expect(() => permissionRow(entryWith("permission", data))).not.toThrow();
  });

  it("treats missing or non-array steps as no steps", () => {
    expect(
      commandSteps(entryWith("command", { key: "a.b", success: true })),
    ).toEqual([]);
    expect(
      commandSteps(
        entryWith("command", { key: "a.b", success: true, steps: "nope" }),
      ),
    ).toEqual([]);
    expect(
      commandRow(entryWith("command", { key: "a.b", success: true })).subtitle,
    ).toEqual({ key: "commands.steps", values: { count: 0 } });
  });

  it("treats missing or non-array subscribers as none", () => {
    expect(
      eventSubscribers(
        entryWith("event", { name: "a.b", rejected: null, subscribers: 5 }),
      ),
    ).toEqual([]);
    expect(
      eventRow(entryWith("event", { name: "a.b", rejected: null })).subtitle,
    ).toEqual({
      key: "events.subscribers",
      values: { total: 0, failed: 0 },
    });
  });

  it("skips malformed steps entries without dropping valid ones", () => {
    expect(
      commandSteps(
        entryWith("command", {
          key: "a.b",
          success: true,
          steps: [null, { name: "run", durationMs: 3 }, "x"],
        }),
      ).map((step) => step.name),
    ).toEqual(["run"]);
  });
});
