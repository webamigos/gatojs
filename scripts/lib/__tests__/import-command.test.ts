// @vitest-environment node
import { describe, expect, it } from "vitest";
import { codedError } from "@/shared/lib/commands/command-errors";
import { importErrorMessage } from "../import-command";

describe("the message of a failed import in a script", () => {
  it("shows only the name of an error with a declared domain code", () => {
    expect(importErrorMessage(codedError("core.invalid-input"))).toBe(
      "The import failed: DomainError",
    );
  });
});
