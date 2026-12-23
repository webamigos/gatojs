import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { createTwoFactorEventsPlugin } from "../two-factor-events-plugin";

function reportsAfter(path: string | undefined): boolean {
  const { hooks } = createTwoFactorEventsPlugin(async () => undefined);
  return hooks.after.some(({ matcher }) => matcher({ path } as never));
}

describe("the requests after which a change of the factor is reported", () => {
  it.each([
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
    "/two-factor/generate-backup-codes",
  ])("%s is one of them", (path) => {
    expect(reportsAfter(path)).toBe(true);
  });

  it.each([
    "/sign-in/email",
    "/change-password",
    "/two-factor/get-totp-uri",
    "/two-factor",
    "",
    undefined,
  ])("%s is not", (path) => {
    expect(reportsAfter(path)).toBe(false);
  });
});
