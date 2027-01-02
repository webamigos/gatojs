import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./catalog-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./catalog-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/save-price-list-command",
  async () =>
    (await import("./price-ui-fixture")).priceCommandFiles.savePriceList,
);

import type { PriceListDetails } from "../../contracts/price.types";
import { PriceListForm } from "../price-list-form";
import {
  button,
  CHANGED,
  CHANGED_TEXT,
  combobox,
  inCatalogApp,
  navigate,
  NEW_VERSION,
  page,
  prepareBrowser,
  refresh,
  retype,
  textbox,
  toast,
  type User,
} from "./catalog-ui-fixture";
import {
  GROUPS,
  priceCommands,
  resetPriceUi,
  STANDARD,
  STANDARD_ID,
  WHOLESALE_ID,
} from "./price-ui-fixture";

const SPRING: PriceListDetails = {
  ...STANDARD,
  name: "Spring",
  currency: "EUR",
  forEveryone: false,
  groups: [{ id: WHOLESALE_ID, name: "Wholesale" }],
  validFrom: "2027-03-01",
  validTo: "2027-03-31",
};

const RENAMED: PriceListDetails = {
  ...SPRING,
  name: "Early spring",
  version: NEW_VERSION,
};

let inDatabase: PriceListDetails;

function openForm(list: PriceListDetails): User {
  inDatabase = list;
  const shown = () =>
    inCatalogApp(<PriceListForm list={inDatabase} groups={GROUPS} />);
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

async function saveName(user: User, name: string) {
  await retype(user, textbox(/^Name/), name);
  await user.click(button("Save"));
}

async function refusedBecauseOfRenamed(): Promise<User> {
  const user = openForm(SPRING);
  inDatabase = RENAMED;
  priceCommands.savePriceList.mockResolvedValueOnce(CHANGED);
  await saveName(user, "Late spring");
  await screen.findByRole("alert");
  return user;
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  priceCommands.savePriceList.mockResolvedValue({
    success: true,
    data: { id: STANDARD_ID },
  });
});

describe("the form of a saved price list", () => {
  it("shows the saved values", () => {
    openForm(SPRING);

    expect(textbox(/^Name/)).toHaveValue("Spring");
    expect(combobox(/^Currency/)).toHaveValue("EUR · Euro");
    expect(textbox("First day")).toHaveValue("03/01/2027");
    expect(textbox("Last day")).toHaveValue("03/31/2027");
    expect(
      screen.getByRole("checkbox", { name: "Everyone" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Partners" }),
    ).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Wholesale" })).toBeChecked();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/catalog/price-lists/0190a000-0000-7000-8000-000000000101",
    );
  });

  it("sends the id, the version and every value, and opens the page of the list", async () => {
    const user = openForm(SPRING);
    await user.click(screen.getByRole("checkbox", { name: "Partners" }));
    await user.clear(textbox("Last day"));

    await saveName(user, "Late spring");

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/catalog/price-lists/0190a000-0000-7000-8000-000000000101"],
      ]),
    );
    expect(
      priceCommands.savePriceList.mock.calls.map(([input]) => input),
    ).toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000101",
        version: "2027-03-01T10:00:00.123Z",
        name: "Late spring",
        currency: "EUR",
        forEveryone: false,
        groupIds: [
          "0190a000-0000-7000-8000-000000000201",
          "0190a000-0000-7000-8000-000000000202",
        ],
        validFrom: "2027-03-01",
        validTo: null,
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Price list saved"]]);
  });

  it("locks the currency of a list with prices, says why and still sends it", async () => {
    const user = openForm({ ...SPRING, hasPrices: true });

    expect(combobox(/^Currency/)).toHaveAttribute("readonly");
    expect(combobox(/^Currency/)).toHaveAccessibleDescription(
      "The currency of a list with prices cannot change",
    );
    expect(textbox(/^Name/)).not.toHaveAttribute("readonly");
    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(priceCommands.savePriceList.mock.calls[0]?.[0]).toMatchObject({
      currency: "EUR",
    });
  });

  it("has a free currency and no explanation while there are no prices", () => {
    openForm(SPRING);

    expect(combobox(/^Currency/)).not.toHaveAttribute("readonly");
    expect(
      screen.queryByText("The currency of a list with prices cannot change"),
    ).toBeNull();
  });
});

describe("a price list that somebody else saved first", () => {
  it("shows the notice instead of a message and keeps what was typed", async () => {
    await refusedBecauseOfRenamed();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox(/^Name/)).toHaveValue("Late spring");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refusedBecauseOfRenamed();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox(/^Name/)).toHaveValue("Early spring"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await saveName(user, "Late spring");

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(priceCommands.savePriceList.mock.calls[1]?.[0]).toMatchObject({
      name: "Late spring",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("keeps what was typed after a refresh that nobody asked for", async () => {
    const user = openForm(SPRING);
    await retype(user, textbox(/^Name/), "Late spring");

    inDatabase = RENAMED;
    act(() => page.refresh());

    expect(textbox(/^Name/)).toHaveValue("Late spring");
    await user.click(button("Save"));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(priceCommands.savePriceList.mock.calls[0]?.[0]).toMatchObject({
      version: "2027-03-01T10:00:00.123Z",
    });
  });
});
