import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  reserveTotpCode,
  TOTP_CODE_RESERVED_SECONDS,
  totpCodeIdentifier,
} from "../two-factor-code-use";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";
const CODE = "559145";
const IDENTIFIER =
  "two-factor-code:d1c126ed6a8d7aa1672f032608c9a4796a14ef2a3f85370ce843d0ae62b6dd48";
const NOW = new Date("2027-01-15T10:00:00.000Z");

type CodeAdapter = Parameters<typeof reserveTotpCode>[0];

type Row = { identifier: string; value: string; expiresAt: Date };

const sixDigits = fc.stringMatching(/^\d{6}$/);

function failingStore(error: Error): CodeAdapter {
  return {
    findVerificationValue: async () => null,
    reserveVerificationValue: async () => {
      throw error;
    },
  } as unknown as CodeAdapter;
}

function recordingStore() {
  const rows: Row[] = [];
  return {
    rows,
    adapter: {
      findVerificationValue: async () => null,
      reserveVerificationValue: async (row: Row) => {
        rows.push(row);
        return true;
      },
    } as unknown as CodeAdapter,
  };
}

describe("totpCodeIdentifier", () => {
  it("is two-factor-code: and the SHA-256 hex of the user and the code", () => {
    expect(totpCodeIdentifier(USER_ID, CODE)).toBe(IDENTIFIER);
  });

  test.prop([fc.uuid(), sixDigits])(
    "always ends with 64 hex characters and never carries the user",
    (userId, code) => {
      const identifier = totpCodeIdentifier(userId, code);

      expect(identifier).toMatch(/^two-factor-code:[0-9a-f]{64}$/);
      expect(identifier).not.toContain(userId);
    },
  );

  test.prop([sixDigits])("differs between two users", (code) => {
    expect(totpCodeIdentifier(USER_ID, code)).not.toBe(
      totpCodeIdentifier(OTHER_USER_ID, code),
    );
  });

  test.prop([fc.uniqueArray(sixDigits, { minLength: 2, maxLength: 2 })])(
    "differs between two codes",
    ([first = "", second = ""]) => {
      expect(totpCodeIdentifier(USER_ID, first)).not.toBe(
        totpCodeIdentifier(USER_ID, second),
      );
    },
  );
});

describe("reserveTotpCode", () => {
  it("keeps a code for 120 seconds", () => {
    expect(TOTP_CODE_RESERVED_SECONDS).toBe(120);
  });

  it("stores the identifier until 10:02:00 and no code in clear text", async () => {
    const { adapter, rows } = recordingStore();

    expect(
      await reserveTotpCode(adapter, { userId: USER_ID, code: CODE, now: NOW }),
    ).toBe(true);
    expect(rows).toEqual([
      {
        identifier: IDENTIFIER,
        value: expect.not.stringContaining(CODE),
        expiresAt: new Date("2027-01-15T10:02:00.000Z"),
      },
    ]);
  });

  it("does not swallow a failed write", async () => {
    await expect(
      reserveTotpCode(failingStore(new Error("database down")), {
        userId: USER_ID,
        code: CODE,
        now: NOW,
      }),
    ).rejects.toThrow("database down");
  });
});
