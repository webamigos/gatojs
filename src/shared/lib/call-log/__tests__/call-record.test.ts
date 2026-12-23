import { describe, expect, it } from "vitest";
import { CALL_OUTCOMES, CALL_REASONS } from "../call-record";

describe("the closed lists of the call log", () => {
  it("has the seven outcomes of the spec", () => {
    expect(CALL_OUTCOMES).toEqual([
      "ok",
      "failed",
      "denied",
      "invalid_input",
      "mutation_denied",
      "rate_limited",
      "error",
    ]);
  });

  it("has the three reasons of a refused key", () => {
    expect(CALL_REASONS).toEqual(["revoked", "expired", "scope"]);
  });
});
