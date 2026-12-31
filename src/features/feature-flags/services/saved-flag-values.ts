import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { createFlagValues, type FlagValues } from "./flag-values";

const LOG_PAUSE_MS = 60_000;

const VALUES_KEY = Symbol.for("gatojs.feature-flags.values");

type GlobalWithValues = typeof globalThis & { [VALUES_KEY]?: FlagValues };

const now = () => performance.now();

function failureLog(): (error: unknown) => void {
  let loggedAt = Number.NEGATIVE_INFINITY;
  return (error) => {
    if (now() - loggedAt < LOG_PAUSE_MS) {
      return;
    }
    loggedAt = now();
    // WHY: the message of a database error can hold the address and the password.
    logger.error("Feature flags could not be read", {
      errorName: error instanceof Error ? error.name : typeof error,
    });
  };
}

// WHY: the production server bundles this module into several chunks, and a change of a flag must
// clear the memory that every copy reads.
export function savedFlagValues(): FlagValues {
  const store = globalThis as GlobalWithValues;
  store[VALUES_KEY] ??= createFlagValues(
    {
      readApp: () =>
        prisma.featureFlagValue.findMany({
          select: { key: true, state: true },
        }),
      readOrganization: (organizationId) =>
        prisma.featureFlagOrganizationValue.findMany({
          where: { organizationId },
          select: { key: true, enabled: true },
        }),
    },
    { now, reportFailure: failureLog() },
  );
  return store[VALUES_KEY];
}
