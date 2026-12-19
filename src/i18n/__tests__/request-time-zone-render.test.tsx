import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useFormatter } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

type RequestConfig = (input: {
  requestLocale: Promise<string | undefined>;
}) => Promise<{
  locale: string;
  messages: Record<string, unknown>;
  timeZone?: string;
}>;

async function loadRequestConfig(timezone: string): Promise<RequestConfig> {
  vi.resetModules();
  vi.doMock("next-intl/server", () => ({
    getRequestConfig: (config: RequestConfig) => config,
  }));
  vi.doMock("@/i18n/routing", () => ({
    routing: { locales: ["pl", "en"], defaultLocale: "pl" },
  }));
  vi.doMock("@/gato.config", () => ({ default: { timezone } }));
  vi.doMock("@/server-registry.generated", () => ({
    coreMessages: {
      en: async () => ({ common: { save: "Save" } }),
      pl: async () => ({ common: { save: "Zapisz" } }),
    },
    moduleMessages: { en: [], pl: [] },
    messageNamespaces: [],
    projectMessageOverrides: async () => ({ default: {} }),
  }));
  return (await import("../request")).default as unknown as RequestConfig;
}

afterEach(() => {
  vi.doUnmock("next-intl/server");
  vi.doUnmock("@/i18n/routing");
  vi.doUnmock("@/gato.config");
  vi.doUnmock("@/server-registry.generated");
});

function NewYearClock() {
  const format = useFormatter();
  return (
    <p>
      {format.dateTime(new Date("2026-01-01T00:00:00.000Z"), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })}
    </p>
  );
}

describe("request config time zone in the client provider", () => {
  it("formats dates in the project time zone without an environment fallback error", async () => {
    const config = await loadRequestConfig("Asia/Tokyo");
    const requestConfig = await config({
      requestLocale: Promise.resolve("en"),
    });
    const onError = vi.fn();

    render(
      <NextIntlClientProvider
        locale={requestConfig.locale}
        messages={requestConfig.messages}
        timeZone={requestConfig.timeZone}
        onError={onError}
      >
        <NewYearClock />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("09:00")).toBeInTheDocument();
    expect(
      onError.mock.calls.some(
        ([error]) =>
          (error as { code?: string }).code === "ENVIRONMENT_FALLBACK",
      ),
    ).toBe(false);
  });
});
