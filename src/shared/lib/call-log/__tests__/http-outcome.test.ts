import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { outcomeOfStatus } from "../http-outcome";

describe("outcomeOfStatus", () => {
  it.each([
    [200, "ok"],
    [204, "ok"],
    [304, "ok"],
    [399, "ok"],
    [400, "invalid_input"],
    [401, "denied"],
    [402, "failed"],
    [403, "denied"],
    [404, "failed"],
    [409, "failed"],
    [421, "failed"],
    [422, "invalid_input"],
    [423, "failed"],
    [499, "failed"],
    [500, "error"],
    [503, "error"],
    [599, "error"],
  ])("reads %i as %s", (status, outcome) => {
    expect(outcomeOfStatus(status)).toBe(outcome);
  });

  it("reads a 429 of a handler as failed, because only the limiter writes rate_limited", () => {
    expect(outcomeOfStatus(429)).toBe("failed");
  });

  test.prop([fc.integer({ min: 200, max: 399 })])(
    "every status from 200 to 399 is ok",
    (status) => {
      expect(outcomeOfStatus(status)).toBe("ok");
    },
  );

  test.prop([fc.integer({ min: 500, max: 599 })])(
    "every status from 500 to 599 is an error",
    (status) => {
      expect(outcomeOfStatus(status)).toBe("error");
    },
  );

  test.prop([fc.integer({ min: 200, max: 599 })])(
    "no status is rate_limited or mutation_denied",
    (status) => {
      expect(["rate_limited", "mutation_denied"]).not.toContain(
        outcomeOfStatus(status),
      );
    },
  );
});
