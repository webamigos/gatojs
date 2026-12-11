import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type {
  CommandEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import { commandRow, commandSteps } from "../commands";

const commandData = (
  overrides: Partial<CommandEntryData> = {},
): CommandEntryData => ({
  key: "users.invite",
  module: "users",
  access: "module",
  permission: null,
  input: {},
  confirmationPassed: true,
  serviceMode: false,
  steps: [
    { name: "run", durationMs: 12.4 },
    { name: "hook:audit.after", durationMs: 0.3 },
    { name: "commit", durationMs: 0.2 },
  ],
  success: true,
  code: null,
  error: null,
  thrown: null,
  failedAt: null,
  organizationId: "org-1",
  userId: "user-1",
  ...overrides,
});

const commandEntry = (
  data: CommandEntryData,
  durationMs: number | null = 12.4,
): DevtoolsEntry => ({
  seq: 1,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: "r1",
  page: "/dashboard",
  kind: "command",
  module: data.module,
  durationMs,
  data,
});

describe("commandRow", () => {
  it("describes a successful command with its step count and rounded duration", () => {
    expect(commandRow(commandEntry(commandData()))).toEqual({
      title: "users.invite",
      badge: "ok",
      subtitle: { key: "commands.steps", values: { count: 3 } },
      durationLabel: "12 ms",
    });
  });

  it("rounds the duration to the nearest millisecond", () => {
    expect(commandRow(commandEntry(commandData(), 12.6)).durationLabel).toBe(
      "13 ms",
    );
  });

  it("names the failing step of a failed command", () => {
    const row = commandRow(
      commandEntry(
        commandData({
          success: false,
          code: "acme.rename-blocked",
          error: "Rename blocked",
          failedAt: "hook:acme.rename",
        }),
      ),
    );

    expect(row.badge).toBe("failed");
    expect(row.subtitle).toEqual({
      key: "commands.failedAt",
      values: { step: "hook:acme.rename" },
    });
  });

  it("shows the code of a permission denial", () => {
    const row = commandRow(
      commandEntry(
        commandData({
          success: false,
          code: "users.not-allowed",
          error: "Not allowed",
          failedAt: "permission",
        }),
      ),
    );

    expect(row.badge).toBe("failed");
    expect(row.subtitle).toEqual({
      key: "commands.denied",
      values: { code: "users.not-allowed" },
    });
  });

  it("does not call a failure outside the permission step a denial", () => {
    const row = commandRow(
      commandEntry(
        commandData({
          success: false,
          code: "users.last-admin",
          error: "Cannot remove the last active administrator",
          failedAt: "run",
        }),
      ),
    );

    expect(row.subtitle).toEqual({
      key: "commands.failedAt",
      values: { step: "run" },
    });
  });

  test.prop([fc.string({ minLength: 1 }), fc.boolean()])(
    "always titles the row with the command key and maps success to the badge",
    (key, success) => {
      const row = commandRow(
        commandEntry(
          commandData({
            key,
            success,
            failedAt: success ? null : "run",
            code: success ? null : "x.failed",
            error: success ? null : "failed",
          }),
        ),
      );

      expect(row.title).toBe(key);
      expect(row.badge).toBe(success ? "ok" : "failed");
    },
  );
});

describe("commandSteps", () => {
  it("keeps the recorded order and rounds durations", () => {
    const steps = commandSteps(
      commandEntry(
        commandData({
          steps: [
            { name: "zeta", durationMs: 5.2 },
            { name: "alpha", durationMs: 1.1, changed: true },
            { name: "mid", durationMs: 30 },
          ],
        }),
      ),
    );

    expect(steps).toEqual([
      { name: "zeta", durationLabel: "5 ms", changed: false, failed: false },
      { name: "alpha", durationLabel: "1 ms", changed: true, failed: false },
      { name: "mid", durationLabel: "30 ms", changed: false, failed: false },
    ]);
  });

  it("marks only the failing step", () => {
    const steps = commandSteps(
      commandEntry(
        commandData({
          success: false,
          code: "acme.rename-blocked",
          error: "Rename blocked",
          failedAt: "hook:acme.rename",
          steps: [
            { name: "permission", durationMs: 1 },
            { name: "hook:acme.rename", durationMs: 2 },
          ],
        }),
      ),
    );

    expect(steps.map((step) => step.failed)).toEqual([false, true]);
  });

  it("marks no step of a successful command", () => {
    const steps = commandSteps(commandEntry(commandData()));

    expect(steps.every((step) => step.failed === false)).toBe(true);
  });

  test.prop([
    fc.array(
      fc.record({
        name: fc.string({ minLength: 1 }),
        durationMs: fc.double({ min: 0, max: 5000, noNaN: true }),
      }),
      { maxLength: 12 },
    ),
  ])("never reorders or drops steps", (recorded) => {
    const steps = commandSteps(commandEntry(commandData({ steps: recorded })));

    expect(steps.map((step) => step.name)).toEqual(
      recorded.map((step) => step.name),
    );
  });
});
