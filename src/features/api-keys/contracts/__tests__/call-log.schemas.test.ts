import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { callListSchema } from "../call-log.schemas";

const KEY_ID = "0190a000-0000-7000-8000-0000000000c1";
const CALL_ID = "0190a000-0000-7000-8000-000000000007";

describe("the input of the list of calls", () => {
  it("keeps the key, the outcome and the cursor, and nothing else", () => {
    expect(
      callListSchema.parse({
        apiKeyId: KEY_ID,
        outcome: "denied",
        cursor: CALL_ID,
        organizationId: "org-b",
      }),
    ).toStrictEqual({
      apiKeyId: "0190a000-0000-7000-8000-0000000000c1",
      outcome: "denied",
      cursor: "0190a000-0000-7000-8000-000000000007",
    });
  });

  it("means every outcome when none is given", () => {
    expect(callListSchema.parse({ apiKeyId: KEY_ID }).outcome).toBeNull();
  });

  it("keeps a denied change, which the filter does not offer", () => {
    expect(
      callListSchema.parse({ apiKeyId: KEY_ID, outcome: "mutation_denied" })
        .outcome,
    ).toBe("mutation_denied");
  });

  it.each([
    ["no key", {}],
    ["a key that is not a UUID", { apiKeyId: "abc" }],
    ["a filter as the key", { apiKeyId: { not: "" } }],
    ["a cursor that is not a UUID", { apiKeyId: KEY_ID, cursor: "abc" }],
    ["a filter as the cursor", { apiKeyId: KEY_ID, cursor: { not: "" } }],
  ])("is refused with %s", (_name, input) => {
    expect(callListSchema.safeParse(input).success).toBe(false);
  });

  test.prop([fc.string().map((text) => `x${text}`)])(
    "means every outcome for an unknown one",
    (outcome) => {
      expect(
        callListSchema.parse({ apiKeyId: KEY_ID, outcome }).outcome,
      ).toBeNull();
    },
  );
});
