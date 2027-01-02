import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/set-prices-command",
  async () => (await import("./price-ui-fixture")).priceCommandFiles.setPrices,
);

import {
  answerLater,
  button,
  prepareBrowser,
  refresh,
  retype,
  toast,
} from "./catalog-ui-fixture";
import {
  LARGE_DESK,
  PAINT,
  priceCommands,
  priceOf,
  product,
  quantityOf,
  resetPriceUi,
  sentPrices,
  SMALL_DESK,
} from "./price-ui-fixture";
import { openPrices } from "./prices-editor-fixture";

const SMALL = /^Oak desk, Small/;
const LARGE = /^Oak desk, Large/;
const RED = /^Paint/;
const ADD = "Add a price from a larger quantity";
const UNSAVED = "Save the changes to search or go to another page.";

function expectSearch(isShown: boolean): void {
  for (const control of [
    screen.queryByRole("searchbox"),
    screen.queryByRole("button", { name: "Without a price" }),
    screen.queryByRole("button", { name: "Next" }),
  ]) {
    expect(control !== null).toBe(isShown);
  }
  expect(screen.queryByText(UNSAVED) === null).toBe(isShown);
}

beforeAll(prepareBrowser);

beforeEach(resetPriceUi);

describe("saving prices", () => {
  it("sends only the changed product, with all its steps and the version of the list", async () => {
    const user = openPrices([SMALL_DESK, LARGE_DESK, PAINT]);

    await retype(user, priceOf(SMALL, 1), "12.3456");
    await user.tab();
    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(sentPrices()).toEqual([
      {
        priceListId: "0190a000-0000-7000-8000-000000000101",
        version: "2027-03-01T10:00:00.123Z",
        variants: [
          {
            variantId: "0190a000-0000-7000-8000-0000000000e1",
            steps: [
              { minQuantity: "0", unitPrice: "20" },
              { minQuantity: "100", unitPrice: "12.3456" },
            ],
          },
        ],
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Prices saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends a price on the first click right after it was typed", async () => {
    const user = openPrices([PAINT]);

    await retype(user, priceOf(RED), "2");
    await user.click(button("Save"));

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
  });

  it("sends a price after Enter in its field", async () => {
    const user = openPrices([PAINT]);

    await retype(user, priceOf(RED), "2{Enter}");

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [{ steps: [{ minQuantity: "0", unitPrice: "2" }] }],
    });
  });

  it("sends every changed product, a first price and a changed quantity too", async () => {
    const user = openPrices([SMALL_DESK, LARGE_DESK, PAINT]);

    await user.type(priceOf(LARGE), "0");
    await retype(user, quantityOf(RED), "1.25");
    await user.click(button("Save"));

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [
        {
          variantId: "0190a000-0000-7000-8000-0000000000e2",
          steps: [{ minQuantity: "0", unitPrice: "0" }],
        },
        {
          variantId: "0190a000-0000-7000-8000-0000000000e9",
          steps: [{ minQuantity: "1.25", unitPrice: "1.05" }],
        },
      ],
    });
  });

  it("sends no steps when the only price is cleared", async () => {
    const user = openPrices([PAINT]);

    await user.clear(priceOf(RED));
    await user.tab();
    await user.click(button("Save"));

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [
        { variantId: "0190a000-0000-7000-8000-0000000000e9", steps: [] },
      ],
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends an added step at the end", async () => {
    const user = openPrices([PAINT]);

    await user.click(button(`${ADD}: Paint`));
    expect(quantityOf(RED, 1)).toHaveValue("");
    expect(priceOf(RED, 1)).toHaveValue("");
    await user.type(quantityOf(RED, 1), "10");
    await user.type(priceOf(RED, 1), "0.95");
    await user.click(button("Save"));

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [
        {
          steps: [
            { minQuantity: "0", unitPrice: "1.05" },
            { minQuantity: "10", unitPrice: "0.95" },
          ],
        },
      ],
    });
  });

  it("sends what is left after a step is removed", async () => {
    const user = openPrices([SMALL_DESK]);
    await user.click(button(`${ADD}: Oak desk, Small`));
    await user.type(quantityOf(SMALL, 2), "500");
    await user.type(priceOf(SMALL, 2), "11");

    await user.click(button("Remove price 2: Oak desk, Small"));
    expect(
      product(SMALL)
        .getAllByRole("textbox")
        .map((field) => field.getAttribute("value")),
    ).toEqual(["0", "20.00", "500", "11.00"]);
    await user.click(button("Remove price 1: Oak desk, Small"));
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    await user.click(button("Save"));

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [{ steps: [{ minQuantity: "500", unitPrice: "11" }] }],
    });
  });

  it("keeps two added steps apart", async () => {
    const user = openPrices([PAINT]);
    await user.click(button(`${ADD}: Paint`));
    await user.click(button(`${ADD}: Paint`));

    await user.type(priceOf(RED, 1), "3");
    await user.type(priceOf(RED, 2), "2");

    expect(priceOf(RED, 0)).toHaveValue("1.05");
    expect(priceOf(RED, 1)).toHaveValue("3.00");
    expect(priceOf(RED, 2)).toHaveValue("2");
  });

  it("is sent once, and nothing can be changed meanwhile", async () => {
    const answer = answerLater(priceCommands.setPrices);
    const user = openPrices([SMALL_DESK, PAINT]);
    await retype(user, priceOf(RED), "2");
    await user.tab();

    await user.dblClick(button("Save"));

    expect(sentPrices()).toHaveLength(1);
    for (const field of screen.getAllByRole("textbox")) {
      expect(field).toHaveAttribute("readonly");
    }
    for (const name of [
      `${ADD}: Paint`,
      "Remove price 1: Oak desk, Small",
      "Undo changes",
    ]) {
      expect(button(name)).toBeDisabled();
    }

    await answer({ success: false, error: "No" });

    await waitFor(() => expect(priceOf(RED)).not.toHaveAttribute("readonly"));
    expect(priceOf(RED)).toHaveValue("2.00");
  });
});

describe("prices without changes", () => {
  it("cannot be saved, with a click or with Enter", async () => {
    const user = openPrices([PAINT]);

    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
    await user.click(button("Save"));
    await user.type(priceOf(RED), "{Enter}");

    expect(sentPrices()).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Undo changes" })).toBeNull();
    expect(screen.queryByText(UNSAVED)).toBeNull();
  });

  it.each(["1.05", "1.050"])(
    "are also those where the saved value is typed back as %s",
    async (saved) => {
      const user = openPrices([PAINT]);
      await retype(user, priceOf(RED), "2");
      await user.tab();
      expectSearch(false);

      await retype(user, priceOf(RED), saved);
      await user.tab();

      expectSearch(true);
      await user.click(button("Save"));
      expect(sentPrices()).toEqual([]);
    },
  );

  it("are also those of a product without a price where only the quantity changed", async () => {
    const user = openPrices([LARGE_DESK]);

    await retype(user, quantityOf(LARGE), "5");
    await user.tab();

    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
  });
});
