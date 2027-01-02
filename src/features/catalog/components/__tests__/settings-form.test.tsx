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
  "../../services/commands/update-settings-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.updateSettings,
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { CatalogSettingsView } from "../../contracts/catalog.types";
import { SettingsForm } from "../settings-form";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  choose,
  combobox,
  commands,
  FULL_RATE_ID,
  inCatalogApp,
  NEW_VERSION,
  OLD_VERSION,
  page,
  PIECE_ID,
  prepareBrowser,
  RATES,
  refresh,
  resetCatalogUi,
  retype,
  textbox,
  toast,
  UNITS,
  type Locale,
  type User,
} from "./catalog-ui-fixture";

const SAVED: CatalogSettingsView = {
  version: OLD_VERSION,
  currency: "PLN",
  defaultUnitId: PIECE_ID,
  defaultTaxRateId: FULL_RATE_ID,
  defaultMinMarginPercent: "12.5",
};

const WITHOUT_MARGIN: CatalogSettingsView = {
  version: OLD_VERSION,
  currency: "PLN",
  defaultUnitId: PIECE_ID,
  defaultTaxRateId: FULL_RATE_ID,
};

const NOT_SET_YET: CatalogSettingsView = {
  version: null,
  currency: null,
  defaultUnitId: null,
  defaultTaxRateId: null,
  defaultMinMarginPercent: null,
};

let inDatabase: CatalogSettingsView;

function openForm(
  settings: CatalogSettingsView,
  options: { locale?: Locale; serviceMode?: boolean } = {},
): User {
  inDatabase = settings;
  const shown = () =>
    inCatalogApp(
      <SettingsForm settings={inDatabase} units={UNITS} rates={RATES} />,
      options,
    );
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

async function saveMargin(user: User, margin: string) {
  await retype(user, textbox("Lowest margin"), margin);
  await user.click(button("Save"));
}

async function refusedBecauseOfAnotherMargin(): Promise<User> {
  const user = openForm(SAVED);
  inDatabase = {
    ...SAVED,
    version: NEW_VERSION,
    defaultMinMarginPercent: "30",
  };
  commands.updateSettings.mockResolvedValue(CHANGED);
  await saveMargin(user, "20");
  await screen.findByRole("alert");
  return user;
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the settings of the catalog", () => {
  it("show the saved values", () => {
    openForm(SAVED);

    expect(combobox(/^Currency of costs/)).toHaveValue("PLN · Polish Zloty");
    expect(combobox(/^Currency of costs/)).toBeRequired();
    expect(combobox("Unit of a new product")).toHaveValue("pcs");
    expect(combobox("Tax rate of a new product")).toHaveValue("Full");
    expect(textbox("Lowest margin")).toHaveValue("12.5");
  });

  it("are in the language of the page", async () => {
    const user = openForm(SAVED, { locale: "pl" });
    expect(combobox(/^Waluta kosztów/)).toHaveValue("PLN · złoty polski");
    expect(textbox("Najniższa marża")).toHaveValue("12,5");

    await retype(user, textbox("Najniższa marża"), "7,25");
    await user.click(button("Zapisz"));

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[0]).toMatchObject({
      defaultMinMarginPercent: "7.25",
    });
  });

  it("are saved for the first time without a version, and then with the one that came back", async () => {
    const user = openForm(NOT_SET_YET);
    commands.updateSettings.mockImplementationOnce(async () => {
      inDatabase = {
        ...NOT_SET_YET,
        version: NEW_VERSION,
        currency: "EUR",
      };
      return { success: true };
    });
    await choose(user, /^Currency of costs/, "EUR", "EUR · Euro");

    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(commands.updateSettings.mock.calls[0]?.[0]).toStrictEqual({
      version: null,
      currency: "EUR",
      defaultUnitId: null,
      defaultTaxRateId: null,
      defaultMinMarginPercent: "",
    });
    expect(toast.success.mock.calls).toEqual([["Settings saved"]]);

    await waitFor(() =>
      expect(combobox(/^Currency of costs/)).not.toHaveAttribute("readonly"),
    );
    await saveMargin(user, "20");

    await waitFor(() =>
      expect(commands.updateSettings).toHaveBeenCalledTimes(2),
    );
    expect(commands.updateSettings.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
      currency: "EUR",
      defaultMinMarginPercent: "20",
    });
  });

  it("send the chosen unit and tax rate", async () => {
    const user = openForm(SAVED);
    await choose(user, "Unit of a new product", "h");
    await choose(user, "Tax rate of a new product", "Reduced");

    await user.click(button("Save"));

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[0]).toStrictEqual({
      version: "2027-03-01T10:00:00.123Z",
      currency: "PLN",
      defaultUnitId: "0190a000-0000-7000-8000-0000000000b2",
      defaultTaxRateId: "0190a000-0000-7000-8000-0000000000d2",
      defaultMinMarginPercent: "12.5",
    });
  });

  it("have no margin for a person who may not see costs, and send nothing about it", async () => {
    const user = openForm(WITHOUT_MARGIN);
    expect(document.body).not.toHaveTextContent(/margin/i);

    await user.click(button("Save"));

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[0]).toStrictEqual({
      version: "2027-03-01T10:00:00.123Z",
      currency: "PLN",
      defaultUnitId: "0190a000-0000-7000-8000-0000000000b1",
      defaultTaxRateId: "0190a000-0000-7000-8000-0000000000d1",
    });
  });

  it("lose the margin when its field is cleared", async () => {
    const user = openForm(SAVED);

    await user.clear(textbox("Lowest margin"));
    await user.click(button("Save"));

    await waitFor(() => expect(commands.updateSettings).toHaveBeenCalledOnce());
    expect(commands.updateSettings.mock.calls[0]?.[0]).toMatchObject({
      defaultMinMarginPercent: "",
    });
  });
});

describe("settings that are not saved", () => {
  it("need a currency", async () => {
    const user = openForm(NOT_SET_YET);

    await user.click(button("Save"));

    await waitFor(() =>
      expect(combobox(/^Currency of costs/)).toHaveAccessibleDescription(
        /Choose a currency/,
      ),
    );
    expect(combobox(/^Currency of costs/)).toBeInvalid();
    expect(commands.updateSettings).not.toHaveBeenCalled();
  });

  it("do not take a margin of 100", async () => {
    const user = openForm(SAVED);

    await saveMargin(user, "100");

    await waitFor(() =>
      expect(textbox("Lowest margin")).toHaveAccessibleDescription(
        /Enter a number from 0 to 99\.99/,
      ),
    );
    expect(textbox("Lowest margin")).toHaveValue("100");
    expect(commands.updateSettings).not.toHaveBeenCalled();
  });

  it("show the reason of a refusal and keep the values", async () => {
    commands.updateSettings.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const user = openForm(SAVED);

    await saveMargin(user, "20");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(textbox("Lowest margin")).toHaveValue("20");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("tell about a lost connection", async () => {
    commands.updateSettings.mockRejectedValue(new Error("offline"));
    const user = openForm(SAVED);

    await saveMargin(user, "20");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
  });

  it("are sent once after a double press and Enter", async () => {
    const answer = answerLater(commands.updateSettings);
    const user = openForm(SAVED);

    await user.dblClick(button("Save"));
    await user.type(textbox("Lowest margin"), "{Enter}");

    expect(commands.updateSettings).toHaveBeenCalledOnce();
    await answer({ success: true });
  });

  it("stay as they were when the question of service mode is cancelled", async () => {
    const user = openForm(SAVED, { serviceMode: true });
    await saveMargin(user, "20");

    await answerQuestion("Service mode", "Cancel");

    expect(commands.updateSettings).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(textbox("Lowest margin")).toHaveValue("20");
  });
});

describe("settings that somebody else saved first", () => {
  it("show the notice and the typed values, and the fresh ones after its button", async () => {
    const user = await refusedBecauseOfAnotherMargin();
    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox("Lowest margin")).toHaveValue("20");
    expect(toast.error).not.toHaveBeenCalled();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox("Lowest margin")).toHaveValue("30"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("keep what was typed after a refresh that nobody asked for", async () => {
    const user = openForm(SAVED);
    await retype(user, textbox("Lowest margin"), "20");

    inDatabase = {
      ...SAVED,
      version: NEW_VERSION,
      defaultMinMarginPercent: "30",
    };
    act(() => page.refresh());

    expect(textbox("Lowest margin")).toHaveValue("20");
  });
});
