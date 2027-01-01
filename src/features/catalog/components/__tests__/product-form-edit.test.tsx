import { act, render, screen, waitFor, within } from "@testing-library/react";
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
  "../../services/commands/create-product-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.createProduct,
);
vi.mock(
  "../../services/commands/update-product-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.updateProduct,
);
vi.mock(
  "../../services/commands/archive-variant-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.archiveVariant,
);
vi.mock(
  "../../services/commands/restore-variant-command",
  async () =>
    (await import("./catalog-ui-fixture")).commandFiles.restoreVariant,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { ProductDetails } from "../../contracts/catalog.types";
import { ProductForm } from "../product-form";
import {
  button,
  CHANGED,
  CHANGED_TEXT,
  combobox,
  commands,
  DESK,
  DESK_IN_SIZES,
  FORMER_ID,
  inCatalogApp,
  LARGE_ID,
  NEW_VERSION,
  OLD_RATE_ID,
  page,
  prepareBrowser,
  RATES,
  refresh,
  resetCatalogUi,
  retype,
  SMALL_ID,
  textAt,
  textbox,
  textboxes,
  toast,
  UNITS,
  type User,
} from "./catalog-ui-fixture";

const ADD = "Add a size, color or kind";

const PINE_DESK: ProductDetails = {
  ...DESK,
  name: "Pine desk",
  version: NEW_VERSION,
};

const ONLY_LARGE: ProductDetails = {
  ...DESK_IN_SIZES,
  version: NEW_VERSION,
  variants: [
    { id: SMALL_ID, code: "DESK-S", name: "Small", isArchived: true },
    { id: LARGE_ID, code: "DESK-L", name: "Large", isArchived: false },
  ],
};

const ALL_SIZES: ProductDetails = {
  ...DESK_IN_SIZES,
  version: NEW_VERSION,
  variants: [
    { id: SMALL_ID, code: "DESK-S", name: "Small", isArchived: false },
    { id: LARGE_ID, code: "DESK-L", name: "Large", isArchived: false },
    { id: FORMER_ID, code: "DESK-XL", name: "Huge", isArchived: false },
  ],
};

let inDatabase: ProductDetails;

function openForm(product: ProductDetails, { serviceMode = false } = {}): User {
  inDatabase = product;
  const shown = () =>
    inCatalogApp(
      <ProductForm product={inDatabase} units={UNITS} rates={RATES} />,
      { serviceMode },
    );
  const { rerender } = render(shown());
  page.refresh = () => rerender(shown());
  return userEvent.setup();
}

async function saveName(user: User, name: string) {
  await retype(user, textbox(/^Name/), name);
  await user.click(button("Save"));
}

async function refusedBecauseOfPine(): Promise<User> {
  const user = openForm(DESK);
  inDatabase = PINE_DESK;
  commands.updateProduct.mockResolvedValue(CHANGED);
  await saveName(user, "Ash desk");
  await screen.findByRole("alert");
  return user;
}

function archiveButtons(): HTMLElement[] {
  return screen.queryAllByRole("button", { name: /^Archive/ });
}

function firstArchiveButton(): HTMLElement {
  return button(/^Archive: .*(Small|DESK-S)/);
}

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the form of a saved product", () => {
  it("shows the saved values of a simple product without a word about variants", () => {
    openForm(DESK);

    expect(textbox(/^Name/)).toHaveValue("Oak desk");
    expect(textbox("Description")).toHaveValue("Solid oak\nTwo drawers");
    expect(combobox(/^Unit/)).toHaveValue("pcs");
    expect(combobox(/^Tax rate/)).toHaveValue("Full");
    expect(textbox(/^Code/)).toHaveValue("DESK");
    expect(document.body).not.toHaveTextContent(/variant/i);
    expect(archiveButtons()).toEqual([]);
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("shows an empty description for a product without one", () => {
    openForm({ ...DESK, description: null });

    expect(textbox("Description")).toHaveValue("");
  });

  it("sends the id, the version and the active variants in the order of the screen", async () => {
    const user = openForm(DESK_IN_SIZES);
    await user.click(button(ADD));
    await user.type(textAt(/^Code/, 2), "DESK-M");
    await user.type(textAt(/^Variant name/, 2), "Medium");

    await saveName(user, "Ash desk");

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(commands.updateProduct.mock.calls.map(([input]) => input)).toEqual([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        version: "2027-03-01T10:00:00.123Z",
        name: "Ash desk",
        description: "Solid oak\nTwo drawers",
        unitId: "0190a000-0000-7000-8000-0000000000b1",
        taxRateId: "0190a000-0000-7000-8000-0000000000d1",
        variants: [
          {
            id: "0190a000-0000-7000-8000-0000000000e1",
            code: "DESK-S",
            name: "Small",
          },
          {
            id: "0190a000-0000-7000-8000-0000000000e2",
            code: "DESK-L",
            name: "Large",
          },
          { code: "DESK-M", name: "Medium" },
        ],
      },
    ]);
    expect(commands.createProduct).not.toHaveBeenCalled();
    expect(toast.success.mock.calls).toEqual([["Product saved"]]);
  });

  it("keeps the name of a tax rate that is archived, and sends it", async () => {
    const user = openForm({
      ...DESK,
      taxRate: { id: OLD_RATE_ID, name: "Former" },
    });
    expect(combobox(/^Tax rate/)).toHaveValue("Former");

    await saveName(user, "Ash desk");

    await waitFor(() => expect(commands.updateProduct).toHaveBeenCalledOnce());
    expect(commands.updateProduct.mock.calls[0]?.[0]).toMatchObject({
      taxRateId: "0190a000-0000-7000-8000-0000000000d3",
    });
  });

  it("sends the next save with the version that came after its own save", async () => {
    const user = openForm(DESK);
    commands.updateProduct.mockImplementationOnce(async () => {
      inDatabase = PINE_DESK;
      return { success: true };
    });
    await saveName(user, "Pine desk");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await waitFor(() =>
      expect(textbox(/^Name/)).not.toHaveAttribute("readonly"),
    );

    await saveName(user, "Ash desk");

    await waitFor(() =>
      expect(commands.updateProduct).toHaveBeenCalledTimes(2),
    );
    expect(commands.updateProduct.mock.calls[1]?.[0]).toMatchObject({
      name: "Ash desk",
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("does not send an empty name", async () => {
    const user = openForm(DESK);

    await user.clear(textbox(/^Name/));
    await user.click(button("Save"));

    expect(
      await screen.findByText("Enter a name of up to 200 characters"),
    ).toBeInTheDocument();
    expect(commands.updateProduct).not.toHaveBeenCalled();
  });

  it("shows another refusal as a message, without the notice and with the values", async () => {
    commands.updateProduct.mockResolvedValue({
      success: false,
      code: "catalog.code-taken",
      error: "Another product has this code",
    });
    const user = openForm(DESK);

    await saveName(user, "Ash desk");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Another product has this code"],
      ]),
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("tells about a lost connection and keeps the values", async () => {
    commands.updateProduct.mockRejectedValue(new Error("offline"));
    const user = openForm(DESK);

    await saveName(user, "Ash desk");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
  });

  it("is not saved in service mode when the question is cancelled", async () => {
    const user = openForm(DESK, { serviceMode: true });
    await saveName(user, "Ash desk");

    await answerQuestion("Service mode", "Cancel");

    expect(commands.updateProduct).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
  });
});

describe("a product that somebody else saved first", () => {
  it("shows the notice instead of a message and keeps what was typed", async () => {
    await refusedBecauseOfPine();

    expect(screen.getByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the fresh values after the button of the notice, and saves with their version", async () => {
    const user = await refusedBecauseOfPine();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox(/^Name/)).toHaveValue("Pine desk"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    commands.updateProduct.mockResolvedValue({ success: true });
    await saveName(user, "Ash desk");

    await waitFor(() =>
      expect(commands.updateProduct).toHaveBeenCalledTimes(2),
    );
    expect(commands.updateProduct.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("keeps what was typed, and its version, after a refresh that nobody asked for", async () => {
    const user = openForm(DESK);
    await retype(user, textbox(/^Name/), "Ash desk");

    inDatabase = PINE_DESK;
    act(() => page.refresh());

    expect(textbox(/^Name/)).toHaveValue("Ash desk");
    await user.click(button("Save"));
    await waitFor(() => expect(commands.updateProduct).toHaveBeenCalledOnce());
    expect(commands.updateProduct.mock.calls[0]?.[0]).toMatchObject({
      name: "Ash desk",
      version: "2027-03-01T10:00:00.123Z",
    });
  });
});

describe("the rows of a saved product", () => {
  it("can be archived when they are saved, and removed when they are not", async () => {
    const user = openForm(DESK_IN_SIZES);

    await user.click(button(ADD));

    expect(textboxes(/^Code/)).toHaveLength(3);
    expect(archiveButtons()).toHaveLength(2);
    expect(
      screen
        .getAllByRole("button", { name: /^Remove/ })
        .map((remove) => remove.getAttribute("aria-label")),
    ).toEqual(["Remove row 3"]);
  });

  it("cannot be archived while only one of them is saved", async () => {
    const user = openForm(DESK);

    await user.click(button(ADD));

    expect(textboxes(/^Code/)).toHaveLength(2);
    expect(archiveButtons()).toEqual([]);
  });

  it("keep the name of the only active variant that has one", () => {
    openForm(ONLY_LARGE);

    expect(textbox(/^Variant name/)).toHaveValue("Large");
    expect(archiveButtons()).toEqual([]);
  });

  it("are at most 100", () => {
    openForm({
      ...DESK,
      variants: Array.from({ length: 100 }, (_, index) => ({
        id: `0190a000-0000-7000-8000-${String(index).padStart(12, "0")}`,
        code: `DESK-${index}`,
        name: `Size ${index}`,
        isArchived: false,
      })),
    });

    expect(
      screen
        .queryAllByText(ADD)
        .filter(
          (add) => add.closest(":disabled, [aria-disabled=true]") === null,
        ),
    ).toEqual([]);
  });
});

describe("archiving a variant from the form", () => {
  it("asks without a word about unsaved changes, then works with the new version", async () => {
    const user = openForm(DESK_IN_SIZES);
    commands.archiveVariant.mockImplementationOnce(async () => {
      inDatabase = ONLY_LARGE;
      return { success: true };
    });

    await user.click(firstArchiveButton());
    expect(await findQuestion("Archive this record?")).toHaveTextContent(
      "Nobody will be able to choose this variant. You can restore it later.",
    );
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() => expect(textbox(/^Code/)).toHaveValue("DESK-L"));
    expect(commands.archiveVariant.mock.calls.map(([input]) => input)).toEqual([
      { recordId: "0190a000-0000-7000-8000-0000000000e1" },
    ]);

    await saveName(user, "Ash desk");

    await waitFor(() => expect(commands.updateProduct).toHaveBeenCalledOnce());
    expect(commands.updateProduct.mock.calls[0]?.[0]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
      variants: [
        {
          id: "0190a000-0000-7000-8000-0000000000e2",
          code: "DESK-L",
          name: "Large",
        },
      ],
    });
  });

  it("warns that unsaved changes will be lost, and a cancelled question keeps them", async () => {
    const user = openForm(DESK_IN_SIZES);
    await retype(user, textbox(/^Name/), "Ash desk");

    await user.click(firstArchiveButton());
    expect(await findQuestion("Archive this record?")).toHaveTextContent(
      "Nobody will be able to choose this variant. Changes in the form that are not saved will be lost.",
    );
    await answerQuestion("Archive this record?", "Cancel");

    expect(commands.archiveVariant).not.toHaveBeenCalled();
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
  });

  it("keeps what was typed when it is refused", async () => {
    commands.archiveVariant.mockResolvedValue({
      success: false,
      code: "catalog.last-variant",
      error: "A product needs at least one variant",
    });
    const user = openForm(DESK_IN_SIZES);
    await retype(user, textbox(/^Name/), "Ash desk");
    inDatabase = ONLY_LARGE;

    await user.click(firstArchiveButton());
    await answerQuestion("Archive this record?", "Archive");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["A product needs at least one variant"],
      ]),
    );
    expect(textbox(/^Name/)).toHaveValue("Ash desk");
    expect(textboxes(/^Code/)).toHaveLength(2);
  });
});

describe("the archived variants of a product", () => {
  it("are listed on their own, outside the fields", () => {
    openForm(DESK_IN_SIZES);

    const archived = screen.getByRole("region", { name: "Archived variants" });
    expect(archived).toHaveTextContent("DESK-XL");
    expect(archived).toHaveTextContent("Huge");
    expect(archived).not.toHaveTextContent("DESK-S");
    expect(within(archived).getAllByRole("button")).toHaveLength(1);
    expect(textboxes(/^Code/)).toHaveLength(2);
  });

  it("come back to the fields after a restore, with the new version", async () => {
    const user = openForm(DESK_IN_SIZES);
    commands.restoreVariant.mockImplementationOnce(async () => {
      inDatabase = ALL_SIZES;
      return { success: true };
    });

    await user.click(button(/^Restore: .*(Huge|DESK-XL)/));

    await waitFor(() => expect(textboxes(/^Code/)).toHaveLength(3));
    expect(commands.restoreVariant.mock.calls.map(([input]) => input)).toEqual([
      { recordId: "0190a000-0000-7000-8000-0000000000e3" },
    ]);
    expect(
      screen.queryByRole("region", { name: "Archived variants" }),
    ).toBeNull();

    await saveName(user, "Ash desk");

    await waitFor(() => expect(commands.updateProduct).toHaveBeenCalledOnce());
    expect(commands.updateProduct.mock.calls[0]?.[0]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
    });
  });
});
