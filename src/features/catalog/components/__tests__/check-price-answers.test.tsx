import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);

import {
  button,
  choose,
  prepareBrowser,
  retype,
  textbox,
  toast,
} from "./catalog-ui-fixture";
import {
  answerPriceLater,
  CHANGES,
  checkDesk,
  openCard,
  PRICED,
  shownAnswer,
} from "./check-price-fixture";
import { askPrice, resetPriceUi } from "./price-ui-fixture";

const refusal = (error: string, status = 422) =>
  Response.json({ error }, { status });

beforeAll(prepareBrowser);

beforeEach(resetPriceUi);

describe("the answer about a price", () => {
  it("has the price and a link to the list that gives it", async () => {
    askPrice.mockResolvedValue(Response.json(PRICED));

    await checkDesk();

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        /^€18\.50 net, from the list Spring$/,
      ),
    );
    expect(screen.getByRole("link", { name: "Spring" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000102",
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("is in Polish for a Polish address", async () => {
    askPrice.mockResolvedValue(Response.json(PRICED));
    const user = openCard({ locale: "pl" });
    await choose(user, /^Produkt/, "desk", /^DESK-S/);

    await user.click(button("Sprawdź"));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        /^18,50 € netto, z cennika Spring$/,
      ),
    );
  });

  it("is a price for a free product", async () => {
    askPrice.mockResolvedValue(Response.json({ ...PRICED, unitPrice: "0" }));

    await checkDesk();

    await waitFor(() => expect(shownAnswer()).toMatch(/^€0\.00 net/));
  });

  it.each([
    ["no-price", "No price"],
    ["not-found", "This product is not available"],
  ])("is a text for %s", async (status, text) => {
    askPrice.mockResolvedValue(Response.json({ status }));

    await checkDesk();

    await waitFor(() => expect(shownAnswer()).toBe(text));
    expect(screen.queryByRole("link")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("a refused question about a price", () => {
  it("marks a quantity that does not fit the unit, without a message", async () => {
    askPrice.mockResolvedValueOnce(refusal("catalog.invalid-quantity"));
    const user = await checkDesk();

    await waitFor(() =>
      expect(textbox(/^Quantity/)).toHaveAccessibleDescription(
        "Enter a quantity that fits the unit",
      ),
    );
    expect(textbox(/^Quantity/)).toBeInvalid();
    expect(textbox(/^Day/)).not.toBeInvalid();
    expect(shownAnswer()).toBe("");
    expect(toast.error).not.toHaveBeenCalled();

    askPrice.mockResolvedValueOnce(Response.json(PRICED));
    await retype(user, textbox(/^Quantity/), "2");
    await user.click(button("Check"));

    await waitFor(() => expect(shownAnswer()).not.toBe(""));
    expect(textbox(/^Quantity/)).not.toBeInvalid();
  });

  it.each([
    ["contacts.company-not-found", 422],
    ["forbidden", 403],
  ])("is a message for %s", async (code, status) => {
    askPrice.mockResolvedValue(refusal(code, status));

    await checkDesk();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
    expect(textbox(/^Quantity/)).not.toBeInvalid();
    expect(shownAnswer()).toBe("");
  });

  it.each([
    ["a lost connection", () => Promise.reject(new TypeError("offline"))],
    [
      "an answer that is not JSON",
      async () => new Response("<html>", { status: 502 }),
    ],
    ["an unknown status", async () => Response.json({ status: "sold-out" })],
    [
      "a price without its list",
      async () => Response.json({ status: "priced", unitPrice: "18.5" }),
    ],
  ])("is a message about the connection for %s", async (_, answer) => {
    askPrice.mockImplementationOnce(answer);
    askPrice.mockResolvedValueOnce(Response.json(PRICED));
    const user = await checkDesk();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(shownAnswer()).toBe("");

    await user.click(button("Check"));

    await waitFor(() => expect(shownAnswer()).toMatch(/^€18\.50 net/));
  });
});

describe("a question about a price that was changed", () => {
  it.each(CHANGES)(
    "has no answer any more after a change of %s",
    async (_, change) => {
      askPrice.mockResolvedValue(Response.json(PRICED));
      const user = await checkDesk();
      await waitFor(() => expect(shownAnswer()).toMatch(/^€18\.50 net/));

      await change(user);

      expect(shownAnswer()).toBe("");
    },
  );

  it.each(CHANGES)(
    "does not get a late answer after a change of %s",
    async (_, change) => {
      const answer = answerPriceLater();
      const user = await checkDesk();
      await change(user);

      await answer(Response.json(PRICED));

      await waitFor(() =>
        expect(button("Check")).not.toHaveAttribute("aria-disabled", "true"),
      );
      expect(shownAnswer()).toBe("");
    },
  );

  it.each(["catalog.invalid-quantity", "contacts.company-not-found"])(
    "does not get a late refusal %s",
    async (code) => {
      const answer = answerPriceLater();
      const user = await checkDesk();
      await retype(user, textbox(/^Quantity/), "2");
      await user.tab();

      await answer(refusal(code));

      await waitFor(() =>
        expect(button("Check")).not.toHaveAttribute("aria-disabled", "true"),
      );
      expect(textbox(/^Quantity/)).not.toBeInvalid();
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("is answered in the currency that was asked about", async () => {
    askPrice.mockResolvedValue(Response.json(PRICED));
    const user = openCard();
    await choose(user, /^Product/, "desk", /^DESK-S/);
    await choose(user, /^Currency/, "USD", /^USD/);

    await user.click(button("Check"));

    await waitFor(() => expect(shownAnswer()).toMatch(/^\$18\.50 net/));
  });
});
