import { fireEvent, screen, waitFor } from "@testing-library/react";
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
  button,
  prepareBrowser,
  retype,
  toast,
  type User,
} from "./catalog-ui-fixture";
import {
  LARGE_DESK,
  PAINT,
  priceOf,
  quantityOf,
  resetPriceUi,
  sentPrices,
  SMALL_DESK,
} from "./price-ui-fixture";
import { openPrices } from "./prices-editor-fixture";

const SMALL = /^Oak desk, Small/;
const LARGE = /^Oak desk, Large/;
const RED = /^Paint/;
const WRONG = "Correct the marked prices";

async function save(user: User) {
  await user.tab();
  await user.click(button("Save"));
}

async function saveWrong(user: User) {
  await save(user);
  await waitFor(() => expect(toast.error.mock.calls).toEqual([[WRONG]]));
  expect(sentPrices()).toEqual([]);
}

beforeAll(prepareBrowser);

beforeEach(resetPriceUi);

describe("a wrong quantity", () => {
  it.each([
    ["more decimals than the unit has", "1.234", "l"],
    ["nothing", "", "l"],
    ["a negative number", "-1", "l"],
    ["a word", "many", "l"],
  ])("is marked: %s", async (_, typed) => {
    const user = openPrices([PAINT]);
    await user.clear(quantityOf(RED));
    if (typed !== "") {
      await user.type(quantityOf(RED), typed);
    }

    await saveWrong(user);

    expect(quantityOf(RED)).toHaveAccessibleDescription(
      "Enter a quantity that fits the unit l",
    );
    expect(quantityOf(RED)).toBeInvalid();
    expect(priceOf(RED)).not.toBeInvalid();
  });

  it("is a fraction of a unit that has whole numbers only", async () => {
    const user = openPrices([SMALL_DESK]);
    await retype(user, quantityOf(SMALL, 1), "1.5");

    await saveWrong(user);

    expect(quantityOf(SMALL, 1)).toHaveAccessibleDescription(
      "Enter a quantity that fits the unit pcs",
    );
    expect(quantityOf(SMALL, 0)).not.toBeInvalid();
  });

  it("is marked alone when a later quantity is correct", async () => {
    const user = openPrices([SMALL_DESK]);
    await user.clear(quantityOf(SMALL, 0));

    await saveWrong(user);

    expect(quantityOf(SMALL, 0)).toHaveAccessibleDescription(
      "Enter a quantity that fits the unit pcs",
    );
    expect(quantityOf(SMALL, 1)).not.toBeInvalid();
  });

  it("may have as many decimals as the unit", async () => {
    const user = openPrices([PAINT]);
    await retype(user, quantityOf(RED), "1.23");

    await save(user);

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("a quantity given twice", () => {
  it("is marked at the later row only", async () => {
    const user = openPrices([SMALL_DESK]);
    await retype(user, quantityOf(SMALL, 1), "0");

    await saveWrong(user);

    expect(quantityOf(SMALL, 1)).toHaveAccessibleDescription(
      "This quantity is given twice pcs",
    );
    expect(quantityOf(SMALL, 0)).not.toBeInvalid();
    expect(priceOf(SMALL, 1)).not.toBeInvalid();
  });

  it("is found between 1 and 1.0", async () => {
    const user = openPrices([
      {
        ...PAINT,
        steps: [
          { minQuantity: "1.0", unitPrice: "3" },
          { minQuantity: "5", unitPrice: "2" },
        ],
      },
    ]);
    await retype(user, quantityOf(RED, 1), "1");

    await saveWrong(user);

    expect(quantityOf(RED, 1)).toHaveAccessibleDescription(
      "This quantity is given twice l",
    );
  });

  it("is not two wrong quantities, and not the same quantity of two products", async () => {
    const user = openPrices([SMALL_DESK, PAINT]);
    await user.clear(quantityOf(SMALL, 0));
    await user.clear(quantityOf(SMALL, 1));
    await retype(user, priceOf(RED), "2");

    await saveWrong(user);

    for (const row of [0, 1]) {
      expect(quantityOf(SMALL, row)).toHaveAccessibleDescription(
        "Enter a quantity that fits the unit pcs",
      );
    }
    expect(quantityOf(RED)).not.toBeInvalid();
  });
});

describe("a wrong price", () => {
  it.each(["1.23456", "-1", "free"])("is marked: %s", async (typed) => {
    const user = openPrices([PAINT]);
    await retype(user, priceOf(RED), typed);

    await saveWrong(user);

    expect(priceOf(RED)).toHaveAccessibleDescription(
      /^Enter a price with up to 4 decimal places/,
    );
    expect(priceOf(RED)).toBeInvalid();
    expect(quantityOf(RED)).not.toBeInvalid();
  });

  it("is a missing one in any of several rows", async () => {
    const user = openPrices([SMALL_DESK]);
    await user.clear(priceOf(SMALL, 0));

    await saveWrong(user);

    expect(priceOf(SMALL, 0)).toBeInvalid();
    expect(priceOf(SMALL, 1)).not.toBeInvalid();
  });

  it("stops also the correct prices of other products", async () => {
    const user = openPrices([SMALL_DESK, LARGE_DESK, PAINT]);
    await retype(user, priceOf(SMALL), "21");
    await retype(user, priceOf(RED), "free");

    await saveWrong(user);

    expect(priceOf(SMALL)).not.toBeInvalid();
    expect(priceOf(LARGE)).not.toBeInvalid();
  });

  it("can be corrected and saved", async () => {
    const user = openPrices([PAINT]);
    await retype(user, priceOf(RED), "free");
    await saveWrong(user);

    await retype(user, priceOf(RED), "2.5");
    await save(user);

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(sentPrices()[0]).toMatchObject({
      variants: [{ steps: [{ minQuantity: "0", unitPrice: "2.5" }] }],
    });
    expect(priceOf(RED)).not.toBeInvalid();
  });

  it("is not marked any more after “Undo changes”", async () => {
    const user = openPrices([PAINT]);
    await retype(user, priceOf(RED), "free");
    await saveWrong(user);

    await user.click(button("Undo changes"));

    expect(priceOf(RED)).toHaveValue("1.05");
    expect(priceOf(RED)).not.toBeInvalid();
  });

  it("takes its mark away with its row", async () => {
    const user = openPrices([
      {
        ...PAINT,
        steps: [
          { minQuantity: "0", unitPrice: "3" },
          { minQuantity: "5", unitPrice: "2" },
          { minQuantity: "9", unitPrice: "1" },
        ],
      },
    ]);
    await retype(user, priceOf(RED, 1), "free");
    await saveWrong(user);

    await user.click(button("Remove price 2: Paint"));

    expect(priceOf(RED, 1)).toHaveValue("1.00");
    expect(priceOf(RED, 1)).not.toBeInvalid();
  });
});

describe("many prices at once", () => {
  function openMany(count: number) {
    openPrices([
      {
        ...PAINT,
        steps: Array.from({ length: count }, (_, index) => ({
          minQuantity: `${index}`,
          unitPrice: "5",
        })),
      },
    ]);
    // WHY: a query by role or label takes minutes among a thousand fields.
    const first = document.querySelectorAll('input[inputmode="decimal"]')[1];
    fireEvent.change(first, { target: { value: "6" } });
    fireEvent.blur(first);
    fireEvent.click(screen.getByText("Save"));
  }

  it("are saved when there are 500", async () => {
    openMany(500);

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(toast.error).not.toHaveBeenCalled();
  }, 30_000);

  it("are not sent when there are 501, and a message says so", async () => {
    openMany(501);

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Save at most 500 prices at once"],
      ]),
    );
    expect(sentPrices()).toEqual([]);
  }, 30_000);
});
