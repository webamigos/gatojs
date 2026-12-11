import { describe, expect, it } from "vitest";
import type {
  CommandEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import { commandFailure, commandRow } from "../commands";
import { failedCommandCount } from "../error-counts";

const data = (overrides: Partial<CommandEntryData> = {}): CommandEntryData => ({
  key: "users.remove",
  module: "users",
  access: "module",
  permission: null,
  input: {},
  confirmationPassed: true,
  serviceMode: false,
  steps: [],
  success: false,
  code: null,
  error: null,
  thrown: null,
  failedAt: "run",
  organizationId: "org-1",
  userId: "user-1",
  ...overrides,
});

const entryOf = (
  payload: unknown,
  kind = "command",
  durationMs: number | null = 3,
): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page: "/dashboard",
  kind,
  module: null,
  durationMs,
  data: payload,
});

describe("commandFailure", () => {
  it("is null for a successful command", () => {
    expect(
      commandFailure(
        entryOf(data({ success: true, code: "x.y", error: "ignored" })),
      ),
    ).toBeNull();
  });

  it("returns the code and text of a coded failure without the legacy flag", () => {
    expect(
      commandFailure(
        entryOf(
          data({
            code: "users.last-admin",
            error: "Cannot remove the last active administrator",
          }),
        ),
      ),
    ).toEqual({
      code: "users.last-admin",
      message: "Cannot remove the last active administrator",
      legacy: false,
    });
  });

  it("flags a failure with text and no code as legacy", () => {
    expect(
      commandFailure(entryOf(data({ code: null, error: "Something broke" }))),
    ).toEqual({ code: null, message: "Something broke", legacy: true });
  });

  it("falls back to the thrown error text when there is no error text", () => {
    expect(
      commandFailure(
        entryOf(
          data({
            code: "x.crashed",
            error: null,
            thrown: { name: "TypeError", message: "boom" },
          }),
        ),
      ),
    ).toEqual({ code: "x.crashed", message: "TypeError: boom", legacy: false });
  });

  it("prefers the error text over the thrown text", () => {
    expect(
      commandFailure(
        entryOf(
          data({
            code: "x.failed",
            error: "Readable text",
            thrown: { name: "TypeError", message: "boom" },
          }),
        ),
      )?.message,
    ).toBe("Readable text");
  });

  it("has no message and is not legacy when nothing was recorded", () => {
    expect(commandFailure(entryOf(data()))).toEqual({
      code: null,
      message: null,
      legacy: false,
    });
  });
});

describe("commandRow edge cases", () => {
  it("shows a dash for an unknown duration and 0 ms for zero", () => {
    expect(commandRow(entryOf(data(), "command", null)).durationLabel).toBe(
      "-",
    );
    expect(commandRow(entryOf(data(), "command", 0)).durationLabel).toBe(
      "0 ms",
    );
  });

  it("names the step run when a failure recorded no failing step", () => {
    expect(commandRow(entryOf(data({ failedAt: null }))).subtitle).toEqual({
      key: "commands.failedAt",
      values: { step: "run" },
    });
  });

  it("uses an empty code for a denial recorded without a code", () => {
    expect(
      commandRow(entryOf(data({ failedAt: "permission", code: null })))
        .subtitle,
    ).toEqual({ key: "commands.denied", values: { code: "" } });
  });
});

describe("failedCommandCount", () => {
  it("counts only failed command entries", () => {
    expect(
      failedCommandCount([
        entryOf(data({ success: false })),
        entryOf(data({ success: true })),
        entryOf(data({ success: false })),
      ]),
    ).toBe(2);
  });

  it("does not count failures of other kinds", () => {
    expect(
      failedCommandCount([
        entryOf({ success: false }, "log"),
        entryOf({ success: false }, "event"),
        entryOf({ success: false }, "permission"),
      ]),
    ).toBe(0);
  });

  it("does not count a command entry without a recorded success flag", () => {
    expect(failedCommandCount([entryOf({})])).toBe(0);
  });

  it("tolerates a command entry with null data", () => {
    expect(failedCommandCount([entryOf(null), entryOf(undefined)])).toBe(0);
  });
});
