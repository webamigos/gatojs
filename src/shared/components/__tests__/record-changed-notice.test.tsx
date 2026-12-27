import type { FormEvent } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import enMessages from "@/app/messages/en.json";
import plMessages from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import { RecordChangedNotice } from "../record-changed-notice";

const MESSAGES = { en: enMessages, pl: plMessages };

function renderNotice(
  code: string | undefined,
  locale: "en" | "pl" = "en",
): {
  container: HTMLElement;
  onReload: ReturnType<typeof vi.fn<() => void>>;
  onSubmit: ReturnType<typeof vi.fn<(event: FormEvent) => void>>;
} {
  const onReload = vi.fn<() => void>();
  const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
  const { container } = render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <form onSubmit={onSubmit}>
        <RecordChangedNotice code={code} onReload={onReload} />
      </form>
    </TestIntlProvider>,
  );
  return { container, onReload, onSubmit };
}

describe("RecordChangedNotice for core.record-changed", () => {
  it.each([
    [
      "en",
      "Somebody saved this record first. Your changes are not saved.",
      "Load the current version",
    ],
    [
      "pl",
      "Ktoś zapisał ten rekord wcześniej. Twoje zmiany nie są zapisane.",
      "Wczytaj aktualną wersję",
    ],
  ] as const)(
    "is an alert with one button in %s",
    (locale, text, buttonName) => {
      renderNotice("core.record-changed", locale);

      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(
        screen.getAllByRole("button").map((button) => button.textContent),
      ).toEqual([buttonName]);
    },
  );

  it("asks for the current version once per click and does not submit the form around it", async () => {
    const { onReload, onSubmit } = renderNotice("core.record-changed");

    expect(onReload).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Load the current version" }),
    );

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("works with the keyboard alone", async () => {
    const { onReload } = renderNotice("core.record-changed");
    const user = userEvent.setup();

    await user.tab();
    expect(
      screen.getByRole("button", { name: "Load the current version" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onReload).toHaveBeenCalledTimes(1);
  });
});

describe("RecordChangedNotice for another code", () => {
  it.each([
    undefined,
    "",
    "record-changed",
    "core.record-not-found",
    "core.denied",
    "requests.record-changed",
    "core.record-changed-twice",
  ])("shows nothing for %j", (code) => {
    const { container } = renderNotice(code);

    expect(container.querySelector("form")).toBeEmptyDOMElement();
  });
});
