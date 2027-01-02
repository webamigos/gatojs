import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { visitor } = vi.hoisted(() => ({
  visitor: { address: null as string | null },
}));

vi.mock(
  "next-intl/server",
  async () => (await import("./links-ui-fixture")).intlServer,
);
vi.mock("../../services/visitor-address", () => ({
  visitorAddress: async () => visitor.address,
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
}));

import { countFailedCall } from "../../services/failed-openings";
import { ClosedLinkPage } from "../closed-link-page";
import { LinkErrorPage } from "../link-error-page";
import { inLinksApp, type Locale, page } from "./links-ui-fixture";

const TEXTS = [
  [
    "en",
    "This link does not work. Ask the person who sent it for a new one.",
    "Too many attempts. Try again in a minute.",
  ],
  [
    "pl",
    "Ten link nie działa. Poproś osobę, która go wysłała, o nowy.",
    "Za dużo prób. Spróbuj ponownie za minutę.",
  ],
] as const;

let lastAddress = 0;

async function failTimes(times: number) {
  for (let attempt = 0; attempt < times; attempt += 1) {
    await countFailedCall(visitor.address, "invalid");
  }
}

async function headingOfClosedPage(locale: Locale) {
  page.locale = locale;
  const { container, unmount } = render(<>{await ClosedLinkPage()}</>);
  const headings = screen
    .getAllByRole("heading")
    .map(({ textContent }) => textContent);
  const text = container.textContent;
  unmount();
  return { headings, text };
}

beforeEach(() => {
  page.locale = "en";
  lastAddress += 1;
  visitor.address = `198.51.100.${lastAddress}`;
});

describe("the page of a closed link", () => {
  it.each(TEXTS)(
    "says in %s only that it does not work",
    async (locale, text) => {
      await failTimes(59);

      expect(await headingOfClosedPage(locale)).toEqual({
        headings: [text],
        text,
      });
    },
  );

  it.each(TEXTS)(
    "says in %s that there were too many attempts after 60 of them",
    async (locale, _closed, text) => {
      await failTimes(60);

      expect(await headingOfClosedPage(locale)).toEqual({
        headings: [text],
        text,
      });
    },
  );

  it("does not blame one visitor for the attempts of another", async () => {
    await failTimes(60);
    visitor.address = "192.0.2.1";

    expect(await headingOfClosedPage("en")).toMatchObject({
      headings: [TEXTS[0][1]],
    });
  });

  it("works for a visitor whose address is not known", async () => {
    visitor.address = null;

    expect(await headingOfClosedPage("en")).toMatchObject({
      headings: [TEXTS[0][1]],
    });
  });
});

describe("the page after an error", () => {
  it.each([
    ["en", "Something went wrong. Try again.", "Try again"],
    ["pl", "Coś poszło nie tak. Spróbuj ponownie.", "Spróbuj ponownie"],
  ] as const)(
    "says so in %s and tries again only after a click",
    async (locale, text, button) => {
      const onRetry = vi.fn();
      render(inLinksApp(<LinkErrorPage onRetry={onRetry} />, { locale }));

      expect(screen.getByText(text)).toBeVisible();
      expect(onRetry).not.toHaveBeenCalled();
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: button }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    },
  );
});
