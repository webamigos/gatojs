import { describe, expect, it } from "vitest";
import { isOpen, statusSchema } from "../contracts/quote-status";

describe("the status of a version", () => {
  it.each([
    ["draft", false],
    ["pending_approval", true],
    ["approved", true],
    ["sent", true],
    ["accepted", false],
    ["rejected", false],
    ["expired", false],
    ["superseded", false],
  ] as const)("%s: somebody waits is %s", (status, open) => {
    expect(isOpen(status)).toBe(open);
    expect(statusSchema.parse(status)).toBe(status);
  });

  it.each(["", "Draft", "pending-approval", "closed", null])(
    "is not %j",
    (status) => {
      expect(statusSchema.safeParse(status).success).toBe(false);
    },
  );
});
