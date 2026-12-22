import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  return deliveryRegistry();
});

import { shouldAutoDisable } from "../endpoint-health";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const A_MONTH_AGO = new Date("2026-11-19T10:00:00.000Z");
const TEN_DAYS_AGO = new Date("2026-12-09T10:00:00.000Z");
const FIVE_DAYS_AGO = new Date("2026-12-14T10:00:00.000Z");
const ALMOST_FIVE_DAYS_AGO = new Date("2026-12-14T10:00:00.001Z");
const FOUR_DAYS_AGO = new Date("2026-12-15T10:00:00.000Z");
const A_MINUTE_AGO = new Date("2026-12-19T09:59:00.000Z");

describe("shouldAutoDisable", () => {
  it.each([
    ["20 failures that began exactly 5 days ago", 20, FIVE_DAYS_AGO, true],
    [
      "20 failures that began a millisecond less than 5 days ago",
      20,
      ALMOST_FIVE_DAYS_AGO,
      false,
    ],
    ["19 failures that began 30 days ago", 19, A_MONTH_AGO, false],
    ["100 failures that began 4 days ago", 100, FOUR_DAYS_AGO, false],
    ["20 failures without a first one", 20, null, false],
  ])("%s", (_label, consecutiveFailures, firstFailureAt, expected) => {
    expect(
      shouldAutoDisable(
        {
          consecutiveFailures,
          firstFailureAt,
          lastSuccessAt: A_MONTH_AGO,
          createdAt: A_MONTH_AGO,
        },
        NOW,
      ),
    ).toBe(expected);
  });

  it.each([
    ["the last success was 10 days ago", A_MINUTE_AGO, TEN_DAYS_AGO, false],
    ["there was no success", A_MINUTE_AGO, null, false],
    ["the last success was a minute ago", FIVE_DAYS_AGO, A_MINUTE_AGO, true],
  ])(
    "20 failures count from the first one when %s",
    (_label, firstFailureAt, lastSuccessAt, expected) => {
      expect(
        shouldAutoDisable(
          {
            consecutiveFailures: 20,
            firstFailureAt,
            lastSuccessAt,
            createdAt: A_MONTH_AGO,
          },
          NOW,
        ),
      ).toBe(expected);
    },
  );

  it("does not wait for an endpoint that was created later than its first failure", () => {
    expect(
      shouldAutoDisable(
        {
          consecutiveFailures: 20,
          firstFailureAt: FIVE_DAYS_AGO,
          lastSuccessAt: null,
          createdAt: A_MINUTE_AGO,
        },
        NOW,
      ),
    ).toBe(true);
  });
});
