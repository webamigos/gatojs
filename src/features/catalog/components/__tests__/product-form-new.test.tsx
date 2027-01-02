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
import { ProductForm } from "../product-form";
import {
  answerLater,
  button,
  choose,
  combobox,
  commands,
  FULL_RATE_ID,
  inCatalogApp,
  navigate,
  PIECE_ID,
  prepareBrowser,
  RATES,
  resetCatalogUi,
  textAt,
  textbox,
  textboxes,
  toast,
  UNITS,
  type User,
} from "./catalog-ui-fixture";

const DEFAULTS = { unitId: PIECE_ID, taxRateId: FULL_RATE_ID };
const ADD = "Add a size, color or kind";

function openForm({
  serviceMode = false,
  defaults,
}: { serviceMode?: boolean; defaults?: typeof DEFAULTS } = {}): User {
  render(
    inCatalogApp(
      <ProductForm defaults={defaults} units={UNITS} rates={RATES} />,
      { serviceMode },
    ),
  );
  return userEvent.setup();
}

async function typeDesk(user: User) {
  await user.type(textbox(/^Name/), "Oak desk");
  await user.type(textbox(/^Code/), "DESK");
}

async function saveDesk(options: { serviceMode?: boolean } = {}) {
  const user = openForm({ ...options, defaults: DEFAULTS });
  await typeDesk(user);
  await user.click(button("Save"));
  return user;
}

function expectDeskStillTyped(): void {
  expect(textbox(/^Name/)).toHaveValue("Oak desk");
  expect(textbox(/^Code/)).toHaveValue("DESK");
}

beforeAll(prepareBrowser);

beforeEach(() => {
  resetCatalogUi();
  commands.createProduct.mockResolvedValue({
    success: true,
    data: { id: "0190a000-0000-7000-8000-000000000009" },
  });
});

describe("the form of a new product", () => {
  it("has empty fields and one code, and only the description may stay empty", () => {
    openForm();

    for (const label of [/^Name/, /^Code/]) {
      expect(textbox(label)).toHaveValue("");
      expect(textbox(label)).toBeRequired();
    }
    for (const label of [/^Unit/, /^Tax rate/]) {
      expect(combobox(label)).toHaveValue("");
      expect(combobox(label)).toBeRequired();
    }
    expect(textbox("Description")).toHaveValue("");
    expect(textbox("Description")).not.toBeRequired();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says nothing about variants while there is one without a name", () => {
    openForm();

    expect(document.body).not.toHaveTextContent(/variant/i);
    expect(screen.queryByRole("textbox", { name: /variant/i })).toBeNull();
    expect(screen.queryByRole("region", { name: /variant/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  });

  it("starts with the unit and the tax rate of the settings", () => {
    openForm({ defaults: DEFAULTS });

    expect(combobox(/^Unit/)).toHaveValue("pcs");
    expect(combobox(/^Tax rate/)).toHaveValue("Full");
  });

  it("has a way back to the list", () => {
    openForm();

    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/catalog/products",
    );
  });

  it("sends everything that was typed once, tells about it and opens the product", async () => {
    const user = openForm();
    await typeDesk(user);
    await choose(user, /^Unit/, "pcs");
    await choose(user, /^Tax rate/, "Reduced");
    await user.type(textbox("Description"), "Solid oak{Enter}Two drawers");

    await user.click(button("Save"));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/catalog/products/0190a000-0000-7000-8000-000000000009"],
      ]),
    );
    expect(commands.createProduct.mock.calls.map(([input]) => input)).toEqual([
      {
        name: "Oak desk",
        description: "Solid oak\nTwo drawers",
        unitId: "0190a000-0000-7000-8000-0000000000b1",
        taxRateId: "0190a000-0000-7000-8000-0000000000d2",
        variants: [{ code: "DESK", name: "" }],
      },
    ]);
    expect(toast.success.mock.calls).toEqual([["Product added"]]);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("the variants of a new product", () => {
  it("are rows of a section, each with a required code and name", async () => {
    const user = openForm();

    await user.click(button(ADD));

    const section = within(screen.getByRole("region", { name: "Variants" }));
    const codes = section.getAllByRole("textbox", { name: /^Code/ });
    const names = section.getAllByRole("textbox", { name: /^Variant name/ });
    expect(codes).toHaveLength(2);
    expect(names).toHaveLength(2);
    for (const field of [...codes, ...names]) {
      expect(field).toBeRequired();
    }
    expect(textboxes(/^Code/)).toHaveLength(2);
  });

  it("are sent in the order of the screen", async () => {
    const user = openForm({ defaults: DEFAULTS });
    await typeDesk(user);
    await user.click(button(ADD));
    expect(textAt(/^Code/, 0)).toHaveValue("DESK");
    await user.type(textAt(/^Variant name/, 0), "Small");
    await user.type(textAt(/^Code/, 1), "DESK-L");
    await user.type(textAt(/^Variant name/, 1), "Large");

    await user.click(button("Save"));

    await waitFor(() => expect(commands.createProduct).toHaveBeenCalledOnce());
    expect(commands.createProduct.mock.calls[0]?.[0]).toMatchObject({
      variants: [
        { code: "DESK", name: "Small" },
        { code: "DESK-L", name: "Large" },
      ],
    });
  });

  it("are removed by the number of the row, until the product is simple again", async () => {
    const user = openForm();
    await user.click(button(ADD));
    await user.click(button(ADD));
    await user.type(textAt(/^Code/, 0), "FIRST");
    await user.type(textAt(/^Code/, 1), "SECOND");
    await user.type(textAt(/^Code/, 2), "THIRD");

    await user.click(button("Remove row 2"));

    expect(textboxes(/^Code/)).toHaveLength(2);
    expect(textAt(/^Code/, 0)).toHaveValue("FIRST");
    expect(textAt(/^Code/, 1)).toHaveValue("THIRD");

    await user.click(button("Remove row 1"));

    expect(textbox(/^Code/)).toHaveValue("THIRD");
    expect(document.body).not.toHaveTextContent(/variant/i);
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("empty fields of a new product", () => {
  it("have their own messages, and nothing is sent", async () => {
    const user = openForm();

    await user.click(button("Save"));

    await waitFor(() =>
      expect(textbox(/^Name/)).toHaveAccessibleDescription(
        "Enter a name of up to 200 characters",
      ),
    );
    expect(combobox(/^Unit/)).toHaveAccessibleDescription("Choose a unit");
    expect(combobox(/^Tax rate/)).toHaveAccessibleDescription(
      "Choose a tax rate",
    );
    expect(textbox(/^Code/)).toHaveAccessibleDescription(
      "Enter a code of up to 60 characters",
    );
    for (const field of [
      textbox(/^Name/),
      combobox(/^Unit/),
      combobox(/^Tax rate/),
      textbox(/^Code/),
    ]) {
      expect(field).toBeInvalid();
    }
    expect(textbox("Description")).not.toBeInvalid();
    expect(commands.createProduct).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("are explained in the row they belong to", async () => {
    const user = openForm({ defaults: DEFAULTS });
    await typeDesk(user);
    await user.click(button(ADD));
    await user.type(textAt(/^Variant name/, 1), "Large");

    await user.click(button("Save"));

    await waitFor(() =>
      expect(textAt(/^Code/, 1)).toHaveAccessibleDescription(
        "Enter a code of up to 60 characters",
      ),
    );
    expect(textAt(/^Variant name/, 0)).toHaveAccessibleDescription(
      "Enter a name of up to 100 characters",
    );
    expect(textAt(/^Code/, 0)).not.toBeInvalid();
    expect(textAt(/^Variant name/, 1)).not.toBeInvalid();
    expect(commands.createProduct).not.toHaveBeenCalled();
  });

  it("can be filled in and sent", async () => {
    const user = openForm({ defaults: DEFAULTS });
    await user.click(button("Save"));
    await screen.findByText("Enter a name of up to 200 characters");

    await typeDesk(user);
    await user.click(button("Save"));

    await waitFor(() => expect(commands.createProduct).toHaveBeenCalledOnce());
  });
});

describe("a new product that is not saved", () => {
  it("shows the reason of the refusal and keeps the values", async () => {
    commands.createProduct.mockResolvedValue({
      success: false,
      code: "catalog.code-taken",
      error: "Another product has this code",
    });

    await saveDesk();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Another product has this code"],
      ]),
    );
    expectDeskStillTyped();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("tells about a lost connection, keeps the values and can be sent again", async () => {
    commands.createProduct.mockRejectedValueOnce(new Error("offline"));
    const user = await saveDesk();

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    expectDeskStillTyped();

    await user.click(button("Save"));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  });

  it("is sent once and cannot be changed while it is saved", async () => {
    const answer = answerLater(commands.createProduct);
    const user = openForm({ defaults: DEFAULTS });
    await typeDesk(user);

    await user.dblClick(button("Save"));
    await user.type(textbox(/^Name/), " again{Enter}");

    expect(commands.createProduct).toHaveBeenCalledOnce();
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
    expectDeskStillTyped();
  });
});

describe("a new product in service mode", () => {
  it("is not saved when the question is cancelled, and the form stays as it was", async () => {
    await saveDesk({ serviceMode: true });

    await answerQuestion("Service mode", "Cancel");

    expect(commands.createProduct).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expectDeskStillTyped();
  });

  it("is saved with the confirmation for this organization", async () => {
    await saveDesk({ serviceMode: true });
    await findQuestion("Service mode");
    expect(commands.createProduct).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.createProduct).toHaveBeenCalledOnce());
    expect(commands.createProduct.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});
