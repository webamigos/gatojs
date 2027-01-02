import { screen, waitFor, within } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./contacts-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("../../services/commands/add-entry-command", async () => ({
  addEntryCommand: (await import("./contacts-ui-fixture")).commands.addEntry,
}));
vi.mock("../../services/commands/update-entry-command", async () => ({
  updateEntryCommand: (await import("./contacts-ui-fixture")).commands
    .updateEntry,
}));
vi.mock("../../services/commands/delete-entry-command", async () => ({
  deleteEntryCommand: (await import("./contacts-ui-fixture")).commands
    .deleteEntry,
}));

import {
  ABOUT_PERSON,
  openEntry,
  openHistory,
} from "./contact-history-fixture";
import {
  button,
  commands,
  prepareBrowser,
  refresh,
  resetContactsUi,
} from "./contacts-ui-fixture";

async function openSaved() {
  const user = openHistory({ about: ABOUT_PERSON });
  await openEntry(user, "Asked for a quote", /^Change/);
  return {
    user,
    dialog: within(
      await screen.findByRole("dialog", { name: "Change the entry" }),
    ),
  };
}

function clearButtonOf(field: HTMLElement): HTMLElement {
  const group = field.closest<HTMLElement>('[data-slot="input-group"]');
  if (group === null) {
    throw new Error("the field has no group");
  }
  return within(group).getByRole("button", { name: "Clear" });
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  vi.stubGlobal("fetch", async () =>
    Response.json({
      options: [
        {
          value: "0190a000-0000-7000-8000-000000000002",
          label: "Contoso",
        },
      ],
      hasMore: false,
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe("the company of an entry on the page of a person", () => {
  it("is sent when it is chosen in a new entry", async () => {
    const user = openHistory({ about: ABOUT_PERSON });
    await user.click(button("Add an entry"));
    const dialog = within(
      await screen.findByRole("dialog", { name: "New entry" }),
    );
    await user.type(
      dialog.getByRole("textbox", { name: /^What happened/ }),
      "Called",
    );
    await user.click(dialog.getByRole("combobox", { name: /^Company/ }));
    await user.click(await screen.findByRole("option", { name: "Contoso" }));

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.addEntry).toHaveBeenCalledTimes(1));
    expect(commands.addEntry.mock.calls[0]?.[0]).toEqual({
      kind: "note",
      text: "Called",
      companyId: "0190a000-0000-7000-8000-000000000002",
      personId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });

  it("is sent as none after it is cleared in a saved entry", async () => {
    const { user, dialog } = await openSaved();
    await user.click(
      clearButtonOf(dialog.getByRole("combobox", { name: /^Company/ })),
    );

    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(commands.updateEntry).toHaveBeenCalledTimes(1));
    expect(commands.updateEntry.mock.calls[0]?.[0]).toMatchObject({
      companyId: null,
      personId: "0190a000-0000-7000-8000-0000000000e1",
    });
  });
});

describe("the kind of an entry", () => {
  it("cannot be cleared, because it is always needed", async () => {
    const { dialog } = await openSaved();
    const kind = dialog.getByRole("combobox", { name: /^Kind/ });

    expect(kind).toHaveTextContent("Call");
    expect(kind).toHaveAttribute("aria-required", "true");
    expect(
      within(kind.parentElement ?? kind).queryByRole("button", {
        name: "Clear",
      }),
    ).toBeNull();
  });
});

describe("an entry that somebody else saved first", () => {
  it("closes the dialog when the current version is loaded", async () => {
    commands.updateEntry.mockResolvedValue({
      success: false,
      code: "core.record-changed",
      error: "Somebody saved this record first. Your changes are not saved.",
    });
    const { user, dialog } = await openSaved();
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await user.click(
      await dialog.findByRole("button", { name: "Load the current version" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
