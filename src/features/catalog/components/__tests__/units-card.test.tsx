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
  "../../services/commands/save-unit-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.saveUnit,
);
vi.mock(
  "../../services/commands/delete-unit-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.deleteUnit,
);

import { answerQuestion } from "@/test/confirm-dialog";
import type { UnitView } from "../../contracts/catalog.types";
import { UnitsCard } from "../units-card";
import {
  answerLater,
  button,
  commands,
  HOUR_ID,
  inCatalogApp,
  PIECE_ID,
  prepareBrowser,
  refresh,
  resetCatalogUi,
  retype,
  toast,
  type User,
} from "./catalog-ui-fixture";

const HOUR: UnitView = {
  id: HOUR_ID,
  name: "h",
  quantityDigits: 2,
  isUsed: false,
};
const PIECE: UnitView = {
  id: PIECE_ID,
  name: "pcs",
  quantityDigits: 0,
  isUsed: true,
};

function openCard(
  units: UnitView[],
  { canEdit = true, serviceMode = false } = {},
): User {
  render(
    inCatalogApp(<UnitsCard units={units} canEdit={canEdit} />, {
      serviceMode,
    }),
  );
  return userEvent.setup();
}

async function openDialog(user: User, opener: string, title: string) {
  await user.click(button(opener));
  return within(await screen.findByRole("dialog", { name: title }));
}

async function typeKilogram(user: User) {
  const dialog = await openDialog(user, "Add a unit", "New unit");
  await user.type(dialog.getByRole("textbox", { name: /^Name/ }), "kg");
  await user.click(
    dialog.getByRole("radio", { name: "Up to 3 decimal places" }),
  );
  return dialog;
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the units of the catalog", () => {
  it("are listed in their section, or there is a text that there are none", () => {
    openCard([HOUR, PIECE]);

    const section = screen.getByRole("region", { name: "Units" });
    expect(within(section).getByText("h")).toBeInTheDocument();
    expect(within(section).getByText("pcs")).toBeInTheDocument();
    expect(screen.queryByText("No units yet.")).toBeNull();
  });

  it.each([true, false])(
    "say that there are none, with canEdit=%s",
    (canEdit) => {
      openCard([], { canEdit });

      expect(screen.getByText("No units yet.")).toBeInTheDocument();
    },
  );

  it("have no controls for a person who may not edit", () => {
    openCard([HOUR, PIECE], { canEdit: false });

    expect(screen.getByText("h")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("can be deleted only when nothing uses them", () => {
    openCard([HOUR, PIECE]);

    expect(button("Delete h")).toBeInTheDocument();
    expect(button("Change pcs")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete pcs" })).toBeNull();
  });
});

describe("the dialog of a unit", () => {
  it("adds a unit with its name and the decimal places of a quantity", async () => {
    const user = openCard([]);
    const dialog = await typeKilogram(user);

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveUnit.mock.calls.map(([input]) => input)).toEqual([
      { name: "kg", quantityDigits: 3 },
    ]);
    expect(toast.success.mock.calls).toEqual([["Unit saved"]]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("starts with the saved values and sends the id of the unit", async () => {
    const user = openCard([HOUR, PIECE]);
    const dialog = await openDialog(user, "Change h", "Change the unit");
    const name = dialog.getByRole("textbox", { name: /^Name/ });
    expect(name).toHaveValue("h");
    expect(
      dialog.getByRole("radio", { name: "Up to 2 decimal places" }),
    ).toBeChecked();

    await retype(user, name, "hour");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.saveUnit).toHaveBeenCalledOnce());
    expect(commands.saveUnit.mock.calls[0]?.[0]).toEqual({
      id: "0190a000-0000-7000-8000-0000000000b2",
      name: "hour",
      quantityDigits: 2,
    });
  });

  it("does not send an empty name", async () => {
    const user = openCard([]);
    const dialog = await openDialog(user, "Add a unit", "New unit");

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        dialog.getByRole("textbox", { name: /^Name/ }),
      ).toHaveAccessibleDescription(/Enter a name of up to 20 characters/),
    );
    expect(commands.saveUnit).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a refusal",
      () =>
        commands.saveUnit.mockResolvedValue({
          success: false,
          code: "catalog.unit-name-taken",
          error: "There already is a unit with this name",
        }),
      "There already is a unit with this name",
    ],
    [
      "a lost connection",
      () => commands.saveUnit.mockRejectedValue(new Error("offline")),
      "Connection error. Please try again.",
    ],
  ])("stays open with the typed values after %s", async (_, fail, text) => {
    fail();
    const user = openCard([]);
    const dialog = await typeKilogram(user);

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(screen.getByRole("dialog", { name: "New unit" })).toBeVisible();
    expect(dialog.getByRole("textbox", { name: /^Name/ })).toHaveValue("kg");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sends once after a double press and Enter", async () => {
    const answer = answerLater(commands.saveUnit);
    const user = openCard([]);
    const dialog = await typeKilogram(user);

    await user.dblClick(dialog.getByRole("button", { name: "Save" }));
    await user.type(dialog.getByRole("textbox", { name: /^Name/ }), "{Enter}");

    expect(commands.saveUnit).toHaveBeenCalledOnce();
    await answer({ success: true });
  });

  it("stays open when the question of service mode is cancelled", async () => {
    const user = openCard([], { serviceMode: true });
    const dialog = await typeKilogram(user);
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await answerQuestion("Service mode", "Cancel");

    expect(commands.saveUnit).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(dialog.getByRole("textbox", { name: /^Name/ })).toHaveValue("kg");
  });

  it("sends nothing after Cancel", async () => {
    const user = openCard([]);
    const dialog = await typeKilogram(user);

    await user.click(dialog.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.saveUnit).not.toHaveBeenCalled();
  });
});

describe("deleting a unit", () => {
  it("happens after a question with the name of the unit", async () => {
    const user = openCard([HOUR, PIECE]);

    await user.click(button("Delete h"));
    await answerQuestion("Delete the unit h?", "Delete");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Unit deleted"]]),
    );
    expect(commands.deleteUnit.mock.calls.map(([input]) => input)).toEqual([
      { id: "0190a000-0000-7000-8000-0000000000b2" },
    ]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not happen when the question is cancelled", async () => {
    const user = openCard([HOUR]);

    await user.click(button("Delete h"));
    await answerQuestion("Delete the unit h?", "Cancel");

    expect(commands.deleteUnit).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows the reason of a refusal", async () => {
    commands.deleteUnit.mockResolvedValue({
      success: false,
      code: "catalog.unit-in-use",
      error: "Products use this unit",
    });
    const user = openCard([HOUR]);

    await user.click(button("Delete h"));
    await answerQuestion("Delete the unit h?", "Delete");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([["Products use this unit"]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});
