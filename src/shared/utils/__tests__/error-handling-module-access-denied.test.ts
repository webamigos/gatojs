// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "@/app/messages/en.json";
import pl from "@/app/messages/pl.json";
import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { captureLogs, type LogCapture } from "@/test/logs";
import { handleCommandError } from "../error-handling";

let logs: LogCapture;

beforeEach(() => {
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

describe("handleCommandError with ModuleAccessDeniedError", () => {
  it.each([["Nie udało się"], [{ code: "uploads.delete-failed" }]])(
    "says that the caller has no permission, whatever the fallback %j says",
    (fallback) => {
      expect(
        handleCommandError(new ModuleAccessDeniedError("audit-logs"), fallback),
      ).toEqual({
        success: false,
        code: "core.denied",
        error: "core.denied",
      });
    },
  );

  it("has a text in both languages", () => {
    expect(en.core.errors.denied).toBe("You do not have permission");
    expect(pl.core.errors.denied).toBe("Brak uprawnień");
  });

  it("is logged once as information, because a refusal is not a failure", () => {
    handleCommandError(new ModuleAccessDeniedError("audit-logs"), {
      code: "uploads.delete-failed",
    });

    expect(logs.records.map(({ level, message }) => [level, message])).toEqual([
      ["info", "uploads.delete-failed"],
    ]);
  });

  it("does not take another error with the same text for a refusal", () => {
    expect(
      handleCommandError(new Error("Module access denied: audit-logs"), {
        code: "uploads.delete-failed",
      }),
    ).toEqual({
      success: false,
      code: "uploads.delete-failed",
      error: "uploads.delete-failed",
    });
  });
});
