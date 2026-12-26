import { expect, it } from "vitest";
import { globalConfig } from "zod/v4/core";

it("loading the consent code sets no global Zod locale", async () => {
  expect(globalConfig.localeError).toBeUndefined();

  const { hasConsent } = await import("../consent");

  expect(hasConsent("analytics")).toBe(false);
  expect(globalConfig.localeError).toBeUndefined();
});
