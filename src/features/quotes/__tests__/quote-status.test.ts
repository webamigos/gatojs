import { describe, expect, it } from "vitest";
import {
  isInWork,
  isOpen,
  isReplaced,
  statusSchema,
} from "../contracts/quote-status";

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

  it.each([
    ["draft", true, false],
    ["pending_approval", true, false],
    ["approved", true, false],
    ["sent", false, true],
    ["accepted", false, false],
    ["rejected", false, true],
    ["expired", false, true],
    ["superseded", false, false],
  ] as const)(
    "%s: somebody prepares it is %s, a newer one replaces it is %s",
    (status, inWork, replaced) => {
      expect(isInWork(status)).toBe(inWork);
      expect(isReplaced(status)).toBe(replaced);
    },
  );

  it.each(["", "Draft", "pending-approval", "closed", null])(
    "is not %j",
    (status) => {
      expect(statusSchema.safeParse(status).success).toBe(false);
    },
  );
});
