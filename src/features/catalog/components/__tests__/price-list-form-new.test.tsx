import { screen, waitFor } from "@testing-library/react";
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

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { PriceListForm } from "../price-list-form";
import {
  answerLater,
  button,
  choose,
  combobox,
  navigate,
  prepareBrowser,
  retype,
  textbox,
  toast,
  type User,
} from "./catalog-ui-fixture";
import { GROUPS, open, priceCommands, resetPriceUi } from "./price-ui-fixture";

const INVALID_NAME = "Enter a name of up to 100 characters";
const INVALID_PERIOD = "The last day must not be before the first day";

function openForm({
  serviceMode = false,
  defaultCurrency = "PLN",
  groups = GROUPS,
}: {
  serviceMode?: boolean;
  defaultCurrency?: string | null;
  groups?: typeof GROUPS;
} = {}): User {
  return open(
    <PriceListForm groups={groups} defaultCurrency={defaultCurrency} />,
    { serviceMode },
  );
}

function checkbox(name: string): HTMLElement {
  return screen.getByRole("checkbox", { name });
}

async function saveSpring(options: { serviceMode?: boolean } = {}) {
  const user = openForm(options);
  await user.type(textbox(/^Name/), "Spring");
  await user.click(button("Save"));
  return user;
}

function sent(): unknown[] {
  return priceCommands.savePriceList.mock.calls.map(([input]) => input);
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetPriceUi();
  priceCommands.savePriceList.mockResolvedValue({
    success: true,
    data: { id: "0190a000-0000-7000-8000-000000000109" },
  });
});

describe("the form of a new price list", () => {
  it("is empty, for nobody, with the currency of the settings", () => {
    openForm();

    expect(textbox(/^Name/)).toHaveValue("");
    expect(textbox(/^Name/)).toBeRequired();
    expect(combobox(/^Currency/)).toHaveValue("PLN · Polish Zloty");
    expect(combobox(/^Currency/)).toBeRequired();
    expect(combobox(/^Currency/)).not.toHaveAttribute("readonly");
    expect(combobox(/^Currency/)).not.toHaveAccessibleDescription();
    expect(textbox("First day")).toHaveValue("");
    expect(textbox("First day")).not.toBeRequired();
    expect(textbox("First day")).toHaveAccessibleDescription(
      "Empty: from always",
    );
    expect(textbox("Last day")).toHaveValue("");
    expect(textbox("Last day")).not.toBeRequired();
    expect(textbox("Last day")).toHaveAccessibleDescription(
      "Empty: without an end",
    );
    for (const name of ["Everyone", "Partners", "Wholesale"]) {
      expect(checkbox(name)).not.toBeChecked();
    }
    expect(
      screen.queryByText("There are no groups of companies yet."),
    ).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/catalog/price-lists",
    );
  });

  it("says that there are no groups, and can still be for everyone", () => {
    openForm({ groups: [] });

    expect(
      screen.getByText("There are no groups of companies yet."),
    ).toBeVisible();
    expect(screen.getAllByRole("checkbox")).toEqual([checkbox("Everyone")]);
  });

  it("sends everything that was chosen once, tells about it and opens the list", async () => {
    const user = openForm({ defaultCurrency: null });
    expect(combobox(/^Currency/)).toHaveValue("");
    await user.type(textbox(/^Name/), "Spring");
    await choose(user, /^Currency/, "EUR", /^EUR/);
    await user.type(textbox("First day"), "3/1/2027");
    await user.type(textbox("Last day"), "3/31/2027");
    await user.click(checkbox("Everyone"));
    await user.click(checkbox("Partners"));
    await user.click(checkbox("Wholesale"));
    await user.click(checkbox("Partners"));

    await user.click(button("Save"));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/catalog/price-lists/0190a000-0000-7000-8000-000000000109"],
      ]),
    );
    expect(sent()).toEqual([
      {
        name: "Spring",
        currency: "EUR",
        forEveryone: true,
        groupIds: ["0190a000-0000-7000-8000-000000000201"],
        validFrom: "2027-03-01",
        validTo: "2027-03-31",
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Price list saved"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends no days and no groups when nothing was chosen", async () => {
    await saveSpring();

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(sent()).toEqual([
      {
        name: "Spring",
        currency: "PLN",
        forEveryone: false,
        groupIds: [],
        validFrom: null,
        validTo: null,
      },
    ]);
  });
});

describe("wrong fields of a new price list", () => {
  it("have their own texts, and nothing is sent", async () => {
    const user = openForm({ defaultCurrency: null });
    await user.type(textbox("First day"), "sometime");
    await user.type(textbox("Last day"), "2/30/2027");

    await user.click(button("Save"));

    expect(textbox(/^Name/)).toHaveAccessibleDescription(INVALID_NAME);
    expect(combobox(/^Currency/)).toHaveAccessibleDescription(
      "Choose a currency",
    );
    for (const field of [textbox("First day"), textbox("Last day")]) {
      expect(field).toHaveAccessibleDescription("Enter a correct day");
      expect(field).toBeInvalid();
    }
    expect(textbox(/^Name/)).toBeInvalid();
    expect(combobox(/^Currency/)).toBeInvalid();
    expect(sent()).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("marks only the name when only the name is empty", async () => {
    const user = openForm();

    await user.click(button("Save"));

    expect(textbox(/^Name/)).toBeInvalid();
    expect(combobox(/^Currency/)).not.toBeInvalid();
    expect(textbox("First day")).not.toBeInvalid();
    expect(textbox("Last day")).not.toBeInvalid();
    expect(sent()).toEqual([]);
  });

  it("explains a last day before the first one at the last day", async () => {
    const user = openForm();
    await user.type(textbox(/^Name/), "Spring");
    await user.type(textbox("First day"), "3/31/2027");
    await user.type(textbox("Last day"), "3/30/2027");

    await user.click(button("Save"));

    expect(textbox("Last day")).toHaveAccessibleDescription(INVALID_PERIOD);
    expect(textbox("Last day")).toBeInvalid();
    expect(textbox("First day")).not.toBeInvalid();
    expect(sent()).toEqual([]);

    await retype(user, textbox("Last day"), "3/31/2027");
    await user.click(button("Save"));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({
      validFrom: "2027-03-31",
      validTo: "2027-03-31",
    });
    expect(textbox("Last day")).not.toBeInvalid();
  });
});

describe("a new price list that is not saved", () => {
  it("shows the reason of the refusal and keeps the values", async () => {
    priceCommands.savePriceList.mockResolvedValue({
      success: false,
      code: "catalog.invalid-period",
      error: INVALID_PERIOD,
    });

    await saveSpring();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[INVALID_PERIOD]]),
    );
    expect(textbox(/^Name/)).toHaveValue("Spring");
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tells about a lost connection, keeps the values and can be sent again", async () => {
    priceCommands.savePriceList.mockRejectedValueOnce(new Error("offline"));
    const user = await saveSpring();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox(/^Name/)).toHaveValue("Spring");

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  });

  it("is sent once and cannot be changed while it is saved", async () => {
    const answer = answerLater(priceCommands.savePriceList);
    const user = openForm();
    await user.type(textbox(/^Name/), "Spring");

    await user.dblClick(button("Save"));
    await user.type(textbox(/^Name/), " again{Enter}");
    await user.click(checkbox("Everyone"));
    await user.click(checkbox("Wholesale"));

    expect(sent()).toHaveLength(1);
    for (const field of [
      ...screen.getAllByRole("textbox"),
      ...screen.getAllByRole("combobox"),
    ]) {
      expect(field).toHaveAttribute("readonly");
    }

    await answer({ success: false, error: "No" });

    await waitFor(() =>
      expect(textbox(/^Name/)).not.toHaveAttribute("readonly"),
    );
    expect(textbox(/^Name/)).toHaveValue("Spring");
    expect(checkbox("Everyone")).not.toBeChecked();
    expect(checkbox("Wholesale")).not.toBeChecked();
  });
});

describe("a new price list in service mode", () => {
  it("is not saved when the question is cancelled", async () => {
    await saveSpring({ serviceMode: true });

    await answerQuestion("Service mode", "Cancel");

    expect(sent()).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(textbox(/^Name/)).toHaveValue("Spring");
  });

  it("is saved with the confirmation for this organization", async () => {
    await saveSpring({ serviceMode: true });
    await findQuestion("Service mode");
    expect(sent()).toEqual([]);

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(priceCommands.savePriceList.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
