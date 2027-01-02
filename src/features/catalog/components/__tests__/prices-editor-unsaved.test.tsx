import { act, screen, waitFor } from "@testing-library/react";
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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import {
  button,
  CHANGED,
  CHANGED_TEXT,
  NEW_VERSION,
  page,
  prepareBrowser,
  refresh,
  retype,
  toast,
  type User,
} from "./catalog-ui-fixture";
import {
  PAINT,
  priceCommands,
  priceOf,
  resetPriceUi,
  sentPrices,
  SMALL_DESK,
  STANDARD,
} from "./price-ui-fixture";
import { database, openPrices } from "./prices-editor-fixture";

const SMALL = /^Oak desk, Small/;
const RED = /^Paint/;
const UNSAVED = "Save the changes to search or go to another page.";

const PAINT_AT_9 = {
  list: { ...STANDARD, version: NEW_VERSION },
  variants: [{ ...PAINT, steps: [{ minQuantity: "0", unitPrice: "9" }] }],
};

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

async function savePaint(user: User, price: string) {
  await retype(user, priceOf(RED), price);
  await user.tab();
  await user.click(button("Save"));
}

beforeAll(prepareBrowser);

beforeEach(resetPriceUi);

describe("the search while there are unsaved prices", () => {
  it("is hidden with a reason, and comes back after “Undo changes” with the saved values", async () => {
    const user = openPrices([SMALL_DESK, PAINT]);
    expectSearch(true);

    await retype(user, priceOf(RED), "2");
    await retype(user, priceOf(SMALL), "3");
    await user.tab();
    expectSearch(false);
    await user.click(button("Undo changes"));

    expectSearch(true);
    expect(priceOf(RED)).toHaveValue("1.05");
    expect(priceOf(SMALL)).toHaveValue("20.00");
    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
    expect(sentPrices()).toEqual([]);
  });

  it("stays hidden while another product is still changed", async () => {
    const user = openPrices([SMALL_DESK, PAINT]);
    await retype(user, priceOf(RED), "2");
    await retype(user, priceOf(SMALL), "3");

    await retype(user, priceOf(SMALL), "20");
    await user.tab();

    expectSearch(false);
  });

  it("is there when the browser goes back to a page with other products", async () => {
    const user = openPrices([PAINT]);
    await retype(user, priceOf(RED), "2");
    await user.tab();
    expectSearch(false);

    database.current = { list: STANDARD, variants: [SMALL_DESK] };
    act(() => page.refresh());

    expect(priceOf(SMALL)).toHaveValue("20.00");
    expectSearch(true);
  });

  it("comes back after saving, and the next save has the new version", async () => {
    const user = openPrices([PAINT]);
    priceCommands.setPrices.mockImplementationOnce(async () => {
      database.current = PAINT_AT_9;
      return { success: true };
    });

    await savePaint(user, "9");

    await waitFor(() => expectSearch(true));
    expect(priceOf(RED)).toHaveValue("9.00");
    await savePaint(user, "8");
    await waitFor(() => expect(sentPrices()).toHaveLength(2));
    expect(sentPrices()[1]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
    });
  });
});

describe("prices that somebody else saved first", () => {
  async function refused(): Promise<User> {
    const user = openPrices([PAINT]);
    database.current = PAINT_AT_9;
    priceCommands.setPrices.mockResolvedValueOnce(CHANGED);
    await savePaint(user, "2");
    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    return user;
  }

  it("keep what was typed until the button of the notice", async () => {
    await refused();

    expect(priceOf(RED)).toHaveValue("2.00");
    expectSearch(false);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("are shown with the search after the button of the notice", async () => {
    const user = await refused();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(priceOf(RED)).toHaveValue("9.00"));
    expect(screen.queryByRole("alert")).toBeNull();
    expectSearch(true);
  });

  it("do not replace what was typed after a refresh that nobody asked for", async () => {
    const user = openPrices([PAINT]);
    await retype(user, priceOf(RED), "2");
    await user.tab();

    database.current = PAINT_AT_9;
    act(() => page.refresh());

    expect(priceOf(RED)).toHaveValue("2.00");
    expectSearch(false);
  });
});

describe("prices that are not saved", () => {
  it("stay typed after a lost connection", async () => {
    priceCommands.setPrices.mockRejectedValueOnce(new Error("offline"));
    const user = openPrices([PAINT]);

    await savePaint(user, "2");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(priceOf(RED)).toHaveValue("2.00");
    expectSearch(false);
  });

  it("are not sent in service mode before the confirmation", async () => {
    const user = openPrices([PAINT], { serviceMode: true });
    await savePaint(user, "2");
    await answerQuestion("Service mode", "Cancel");
    expect(sentPrices()).toEqual([]);
    expect(priceOf(RED)).toHaveValue("2.00");

    await user.click(button("Save"));
    await findQuestion("Service mode");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(sentPrices()).toHaveLength(1));
    expect(priceCommands.setPrices.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
