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
const LONG_AGO = new Date("2026-11-19T10:00:00.000Z");
const FIVE_DAYS_AGO = new Date("2026-12-14T10:00:00.000Z");
const ALMOST_FIVE_DAYS_AGO = new Date("2026-12-14T10:00:00.001Z");
const FOUR_DAYS_AGO = new Date("2026-12-15T10:00:00.000Z");

describe("shouldAutoDisable", () => {
  it.each([
    ["20 failures, last success 5 days ago", 20, FIVE_DAYS_AGO, LONG_AGO, true],
    [
      "20 failures, last success a millisecond less than 5 days ago",
      20,
      ALMOST_FIVE_DAYS_AGO,
      LONG_AGO,
      false,
    ],
    ["19 failures, last success 30 days ago", 19, LONG_AGO, LONG_AGO, false],
    [
      "100 failures, last success 4 days ago",
      100,
      FOUR_DAYS_AGO,
      LONG_AGO,
      false,
    ],
    ["never a success, created 5 days ago", 20, null, FIVE_DAYS_AGO, true],
    ["never a success, created 4 days ago", 100, null, FOUR_DAYS_AGO, false],
    [
      "created after the last success on record",
      20,
      LONG_AGO,
      FOUR_DAYS_AGO,
      false,
    ],
  ])(
    "%s",
    (_label, consecutiveFailures, lastSuccessAt, createdAt, expected) => {
      expect(
        shouldAutoDisable(
          {
            consecutiveFailures,
            lastSuccessAt,
            createdAt,
            firstFailureAt: FOUR_DAYS_AGO,
          },
          NOW,
        ),
      ).toBe(expected);
    },
  );
});
