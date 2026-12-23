import { inspect } from "node:util";
import { symmetricEncrypt } from "better-auth/crypto";
import { describe, expect, it } from "vitest";
import { countBackupCodes } from "../two-factor-backup-codes";

const KEY = {
  keys: new Map([[1, "first-secret-of-at-least-32-characters"]]),
  currentVersion: 1,
};
const ROTATED_KEY = {
  keys: new Map([
    [2, "second-secret-of-at-least-32-characters"],
    [1, "first-secret-of-at-least-32-characters"],
  ]),
  currentVersion: 2,
};
const OTHER_KEY = {
  keys: new Map([[1, "another-secret-of-at-least-32-characters"]]),
  currentVersion: 1,
};

function stored(text: string): Promise<string> {
  return symmetricEncrypt({ key: KEY, data: text });
}

describe("countBackupCodes", () => {
  it.each([
    ['["aB3dE-fG7hJ","Kx9Lm-2PqRs"]', 2],
    ['["Kx9Lm-2PqRs"]', 1],
    ["[]", 0],
  ])("counts the codes in %s as %i", async (text, count) => {
    expect(await countBackupCodes(await stored(text), KEY)).toBe(count);
  });

  it("reads codes stored before the secret was rotated", async () => {
    const encrypted = await stored('["aB3dE-fG7hJ","Kx9Lm-2PqRs"]');

    expect(await countBackupCodes(encrypted, ROTATED_KEY)).toBe(2);
  });

  it("does not count codes it cannot decrypt", async () => {
    const encrypted = await stored('["aB3dE-fG7hJ"]');

    await expect(countBackupCodes(encrypted, OTHER_KEY)).rejects.toThrow();
  });

  it("never puts a code in the error for a damaged value", async () => {
    const encrypted = await stored("aB3dE-fG7hJ");

    const outcome = await countBackupCodes(encrypted, KEY).catch(
      (error: unknown) => error,
    );

    expect(inspect(outcome, { depth: null })).not.toContain("aB3dE");
  });
});
