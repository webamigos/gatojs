import { render, screen } from "@testing-library/react";
import { IntlError, IntlErrorCode, useTranslations } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { strictIntlOnError, TestIntlProvider } from "../intl";

function Greeting({ messageKey }: { messageKey: string }) {
  const t = useTranslations();
  return <p>{t(messageKey)}</p>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TestIntlProvider", () => {
  it("fails the render with MISSING_MESSAGE naming the key when a message is absent", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() =>
      render(
        <TestIntlProvider locale="pl" messages={{}}>
          <Greeting messageKey="nav" />
        </TestIntlProvider>,
      ),
    ).toThrow(/MISSING_MESSAGE[\s\S]*nav/);
  });

  it("fails the render when a nested key is absent from an existing namespace", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() =>
      render(
        <TestIntlProvider locale="en" messages={{ nav: { home: "Home" } }}>
          <Greeting messageKey="nav.settings" />
        </TestIntlProvider>,
      ),
    ).toThrow(/nav\.settings/);
  });

  it("renders a present message and writes nothing to stderr", () => {
    const stderr = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    render(
      <TestIntlProvider locale="en" messages={{ greeting: "Hello" }}>
        <Greeting messageKey="greeting" />
      </TestIntlProvider>,
    );

    expect(screen.getByText("Hello")).toBeInTheDocument();
    expect(stderr).not.toHaveBeenCalled();
  });

  it("renders its children with the given locale", () => {
    function Locale() {
      const t = useTranslations();
      return <p>{t("word")}</p>;
    }

    render(
      <TestIntlProvider locale="pl" messages={{ word: "Cześć" }}>
        <Locale />
      </TestIntlProvider>,
    );

    expect(screen.getByText("Cześć")).toBeInTheDocument();
  });
});

describe("strictIntlOnError", () => {
  it("throws the error message for MISSING_MESSAGE", () => {
    const error = new IntlError(
      IntlErrorCode.MISSING_MESSAGE,
      "Could not resolve `organizations.nav-settings` in messages for locale `pl`.",
    );

    expect(() => strictIntlOnError(error)).toThrow(
      "Could not resolve `organizations.nav-settings` in messages for locale `pl`.",
    );
  });

  it("throws for FORMATTING_ERROR", () => {
    const error = new IntlError(
      IntlErrorCode.FORMATTING_ERROR,
      "The intl string context variable `count` was not provided",
    );

    expect(() => strictIntlOnError(error)).toThrow(
      "The intl string context variable `count` was not provided",
    );
  });

  it("throws for INVALID_MESSAGE", () => {
    const error = new IntlError(
      IntlErrorCode.INVALID_MESSAGE,
      "Invalid message syntax",
    );

    expect(() => strictIntlOnError(error)).toThrow("Invalid message syntax");
  });

  it.each([
    "ENVIRONMENT_FALLBACK",
    "INSUFFICIENT_PATH",
    "INVALID_KEY",
    "MISSING_FORMAT",
  ] as const)("throws for the %s code too", (code) => {
    const error = new IntlError(IntlErrorCode[code], `problem ${code}`);

    expect(() => strictIntlOnError(error)).toThrow(`problem ${code}`);
  });
});
