// @vitest-environment node
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@/app/messages/en.json";
import pl from "@/app/messages/pl.json";

const { request } = vi.hoisted(() => ({
  request: { locale: "en" as "en" | "pl" },
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: request.locale,
      messages: request.locale === "en" ? en : pl,
      namespace: namespace as never,
    }),
}));

import { ServiceCallError } from "@/shared/lib/external-services/service-call-error";
import { handleCommandError } from "@/shared/utils/error-handling";
import { translateActionResult } from "../command-errors";

describe("translateActionResult of a failed service call", () => {
  it.each([
    ["en", "The service is busy. Try again in a moment."],
    ["pl", "Usługa jest przeciążona. Spróbuj ponownie za chwilę."],
  ] as const)(
    "shows the shipped %s message of core.external-busy",
    async (locale, text) => {
      request.locale = locale;
      const result = handleCommandError(
        new ServiceCallError({
          service: "reports",
          code: "core.external-busy",
          retryable: true,
          status: 429,
        }),
        { code: "reports.failed" },
      );

      expect(await translateActionResult(result)).toEqual({
        success: false,
        code: "core.external-busy",
        error: text,
      });
    },
  );
});
