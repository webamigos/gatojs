import { screen, waitFor, within } from "@testing-library/react";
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
  combobox,
  prepareBrowser,
  retype,
  textbox,
  toast,
} from "./catalog-ui-fixture";
import {
  answerPriceLater,
  checkDesk,
  openCard,
  PRICED,
  shownAnswer,
} from "./check-price-fixture";
import { askedPrices, askPrice, resetPriceUi } from "./price-ui-fixture";

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  askPrice.mockImplementation(async () => Response.json(PRICED));
});

describe("the question about a price", () => {
  it("starts with quantity 1, today and the currency of the settings", () => {
    openCard();

    expect(combobox(/^Product/)).toHaveValue("");
    expect(combobox(/^Product/)).toBeRequired();
    expect(combobox("Customer")).toHaveValue("");
    expect(combobox("Customer")).not.toBeRequired();
    expect(combobox("Customer")).toHaveAccessibleDescription(
      "Empty: the price for everyone",
    );
    expect(textbox(/^Quantity/)).toHaveValue("1");
    expect(textbox(/^Quantity/)).toBeRequired();
    expect(textbox(/^Day/)).toHaveValue("03/15/2027");
    expect(textbox(/^Day/)).toBeRequired();
    expect(combobox(/^Currency/)).toHaveValue("EUR · Euro");
    expect(combobox(/^Currency/)).toBeRequired();
    expect(shownAnswer()).toBe("");
    expect(
      screen.getByRole("region", { name: "Check a price" }),
    ).toBeInTheDocument();
  });

  it("is asked without a company when no customer is chosen", async () => {
    await checkDesk();

    await waitFor(() => expect(shownAnswer()).not.toBe(""));
    expect(askedPrices()).toEqual([
      {
        variantId: "0190a000-0000-7000-8000-0000000000e1",
        quantity: "1",
        day: "2027-03-15",
        currency: "EUR",
      },
    ]);
  });

  it("is asked with everything that was chosen", async () => {
    const user = openCard({ defaultCurrency: null });
    await choose(user, /^Product/, "red", /^RED/);
    await choose(user, "Customer", "ini", "Initech");
    await retype(user, textbox(/^Quantity/), "2.5");
    await retype(user, textbox(/^Day/), "4/1/2027");
    await choose(user, /^Currency/, "PLN", /^PLN/);

    await user.click(button("Check"));

    await waitFor(() => expect(shownAnswer()).not.toBe(""));
    expect(askedPrices()).toEqual([
      {
        variantId: "0190a000-0000-7000-8000-0000000000e9",
        companyId: "0190a000-0000-7000-8000-000000000301",
        quantity: "2.5",
        day: "2027-04-01",
        currency: "PLN",
      },
    ]);
  });

  it("is asked without a company again after the customer is cleared", async () => {
    const user = openCard();
    await choose(user, /^Product/, "desk", /^DESK-S/);
    await choose(user, "Customer", "ini", "Initech");
    await user.clear(combobox("Customer"));

    await user.click(button("Check"));

    await waitFor(() => expect(askedPrices()).toHaveLength(1));
    expect(askedPrices()[0]).not.toHaveProperty("companyId");
  });

  it("asks for JSON and does not follow a redirect to the page of signing in", async () => {
    await checkDesk();

    await waitFor(() => expect(askPrice).toHaveBeenCalledOnce());
    const init = askPrice.mock.calls[0]?.[1];
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Accept")).toBe("application/json");
  });

  it("is asked once while the answer is on its way", async () => {
    const answer = answerPriceLater();
    const user = await checkDesk();

    await user.click(button("Check"));
    expect(askPrice).toHaveBeenCalledOnce();

    await answer(Response.json({ status: "no-price" }));
    expect(shownAnswer()).toBe("No price");
    await user.click(button("Check"));
    await waitFor(() => expect(askPrice).toHaveBeenCalledTimes(2));
  });
});

describe("wrong fields of the question about a price", () => {
  it("have their own texts, and nothing is asked", async () => {
    const user = openCard({ defaultCurrency: null });
    await retype(user, textbox(/^Quantity/), "many");
    await retype(user, textbox(/^Day/), "sometime");

    await user.click(button("Check"));

    for (const [field, text] of [
      [combobox(/^Product/), "Choose a product"],
      [textbox(/^Quantity/), "Enter a quantity that fits the unit"],
      [textbox(/^Day/), "Enter a correct day"],
      [combobox(/^Currency/), "Choose a currency"],
    ] as const) {
      expect(field).toHaveAccessibleDescription(text);
      expect(field).toBeInvalid();
    }
    expect(combobox("Customer")).not.toBeInvalid();
    expect(askPrice).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("marks only the product when only the product is missing", async () => {
    const user = openCard();

    await user.click(button("Check"));

    expect(combobox(/^Product/)).toBeInvalid();
    for (const field of [
      textbox(/^Quantity/),
      textbox(/^Day/),
      combobox(/^Currency/),
    ]) {
      expect(field).not.toBeInvalid();
    }

    await choose(user, /^Product/, "desk", /^DESK-S/);
    await user.click(button("Check"));

    await waitFor(() => expect(askPrice).toHaveBeenCalledOnce());
    expect(combobox(/^Product/)).not.toBeInvalid();
  });
});

describe("the field of a product and of a customer", () => {
  it("search on the server", async () => {
    const user = openCard();

    await user.click(combobox(/^Product/));
    const products = await screen.findByRole("listbox");
    await within(products).findByRole("option", { name: "RED · Paint" });
    expect(
      within(products)
        .getAllByRole("option")
        .map(({ textContent }) => textContent),
    ).toEqual(["DESK-S · Oak desk, Small", "RED · Paint"]);
    await user.keyboard("{Escape}");

    await user.click(combobox("Customer"));
    expect(
      await screen.findByRole("option", { name: "Initech" }),
    ).toBeInTheDocument();
  });
});
