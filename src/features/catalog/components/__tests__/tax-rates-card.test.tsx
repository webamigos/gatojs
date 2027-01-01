import { render, screen, waitFor, within } from "@testing-library/react";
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
  "../../services/commands/save-tax-rate-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.saveTaxRate,
);
vi.mock(
  "../../services/commands/archive-tax-rate-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.archiveTaxRate,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { TaxRateView } from "../../contracts/catalog.types";
import { TaxRatesCard } from "../tax-rates-card";
import {
  button,
  commands,
  FULL_RATE_ID,
  inCatalogApp,
  LOW_RATE_ID,
  prepareBrowser,
  refresh,
  resetCatalogUi,
  retype,
  toast,
  type Locale,
  type User,
} from "./catalog-ui-fixture";

const FULL: TaxRateView = { id: FULL_RATE_ID, name: "Full", percent: "23" };
const LOW: TaxRateView = { id: LOW_RATE_ID, name: "Reduced", percent: "7.5" };

function openCard(
  rates: TaxRateView[],
  {
    canEdit = true,
    locale = "en",
  }: { canEdit?: boolean; locale?: Locale } = {},
): User {
  render(
    inCatalogApp(<TaxRatesCard rates={rates} canEdit={canEdit} />, { locale }),
  );
  return userEvent.setup();
}

async function openDialog(user: User, opener: string, title: string) {
  await user.click(button(opener));
  return within(await screen.findByRole("dialog", { name: title }));
}

async function saveNewRate(user: User, name: string, percent: string) {
  const dialog = await openDialog(user, "Add a tax rate", "New tax rate");
  await user.type(dialog.getByRole("textbox", { name: /^Name/ }), name);
  await user.type(dialog.getByRole("textbox", { name: /^Percent/ }), percent);
  await user.click(dialog.getByRole("button", { name: "Save" }));
  return dialog;
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the tax rates of the catalog", () => {
  it.each([
    ["en", "Tax rates", "7.5%"],
    ["pl", "Stawki podatku", "7,5%"],
  ] as const)(
    "are listed in %s with a percent in this language",
    (locale, title, percent) => {
      openCard([FULL, LOW], { locale });

      const section = screen.getByRole("region", { name: title });
      expect(section).toHaveTextContent("Full");
      expect(section).toHaveTextContent("Reduced");
      expect(section).toHaveTextContent(percent);
    },
  );

  it.each([true, false])(
    "say that there are none, with canEdit=%s",
    (canEdit) => {
      openCard([], { canEdit });

      expect(screen.getByText("No tax rates yet.")).toBeInTheDocument();
    },
  );

  it("have no controls for a person who may not edit", () => {
    openCard([FULL], { canEdit: false });

    expect(screen.getByText("Full")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("are archived after a question that says what happens", async () => {
    const user = openCard([FULL, LOW]);

    await user.click(button("Archive: Reduced"));
    expect(await findQuestion("Archive this record?")).toHaveTextContent(
      "Nobody will be able to choose this rate. Older records keep it.",
    );
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(commands.archiveTaxRate).toHaveBeenCalledOnce());
    expect(commands.archiveTaxRate.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-0000000000d2",
    });
  });
});

describe("the dialog of a tax rate", () => {
  it("adds a rate with a name and a percent", async () => {
    const user = openCard([]);

    await saveNewRate(user, "Reduced", "7.5");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveTaxRate.mock.calls.map(([input]) => input)).toEqual([
      { name: "Reduced", percent: "7.5" },
    ]);
    expect(toast.success.mock.calls).toEqual([["Tax rate saved"]]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("reads a decimal comma in Polish", async () => {
    const user = openCard([], { locale: "pl" });
    const dialog = await openDialog(
      user,
      "Dodaj stawkę podatku",
      "Nowa stawka podatku",
    );
    await user.type(dialog.getByRole("textbox", { name: /^Nazwa/ }), "Niższa");
    await user.type(dialog.getByRole("textbox", { name: /^Procent/ }), "7,5");

    await user.click(dialog.getByRole("button", { name: "Zapisz" }));

    await waitFor(() => expect(commands.saveTaxRate).toHaveBeenCalledOnce());
    expect(commands.saveTaxRate.mock.calls[0]?.[0]).toEqual({
      name: "Niższa",
      percent: "7.5",
    });
  });

  it("explains an empty name and an empty percent, and sends nothing", async () => {
    const user = openCard([]);
    const dialog = await openDialog(user, "Add a tax rate", "New tax rate");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        dialog.getByRole("textbox", { name: /^Name/ }),
      ).toHaveAccessibleDescription(/Enter a name of up to 40 characters/),
    );
    expect(
      dialog.getByRole("textbox", { name: /^Percent/ }),
    ).toHaveAccessibleDescription(/Enter a number from 0 to 100/);
    expect(commands.saveTaxRate).not.toHaveBeenCalled();
  });

  it("does not take a percent above 100", async () => {
    const user = openCard([]);

    const dialog = await saveNewRate(user, "Full", "100.01");

    await waitFor(() =>
      expect(dialog.getByRole("textbox", { name: /^Percent/ })).toBeInvalid(),
    );
    expect(dialog.getByRole("textbox", { name: /^Name/ })).not.toBeInvalid();
    expect(commands.saveTaxRate).not.toHaveBeenCalled();
  });

  it("changes only the name of a saved rate and shows its percent", async () => {
    const user = openCard([FULL, LOW]);
    const dialog = await openDialog(
      user,
      "Change Reduced",
      "Change the name of the tax rate",
    );
    expect(dialog.queryByRole("textbox", { name: /^Percent/ })).toBeNull();
    expect(
      dialog.getByText(
        "The percent stays 7.5%. For another one, add a new rate.",
      ),
    ).toBeInTheDocument();
    const name = dialog.getByRole("textbox", { name: /^Name/ });
    expect(name).toHaveValue("Reduced");

    await retype(user, name, "Lower");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.saveTaxRate).toHaveBeenCalledOnce());
    expect(commands.saveTaxRate.mock.calls[0]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-0000000000d2",
      name: "Lower",
    });
  });

  it("stays open with the typed values after a refusal", async () => {
    commands.saveTaxRate.mockResolvedValue({
      success: false,
      code: "core.denied",
      error: "You do not have permission",
    });
    const user = openCard([]);

    const dialog = await saveNewRate(user, "Reduced", "7.5");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["You do not have permission"]]),
    );
    expect(screen.getByRole("dialog", { name: "New tax rate" })).toBeVisible();
    expect(dialog.getByRole("textbox", { name: /^Name/ })).toHaveValue(
      "Reduced",
    );
    expect(dialog.getByRole("textbox", { name: /^Percent/ })).toHaveValue(
      "7.5",
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
