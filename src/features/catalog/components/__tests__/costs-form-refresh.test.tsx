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
  "../../services/commands/set-costs-command",
  async () => (await import("./catalog-ui-fixture")).commandFiles.setCosts,
);

import {
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  NEW_VERSION,
  prepareBrowser,
  resetCatalogUi,
  retype,
  textbox,
  toast,
} from "./catalog-ui-fixture";
import {
  changeInDatabase,
  IN_SIZES,
  LARGE,
  MINIMUM,
  ONE,
  openCosts,
  refreshWith,
  SMALL,
} from "./costs-ui-fixture";

const sent = () => commands.setCosts.mock.calls[0]?.[0];

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("costs that somebody else saved first", () => {
  it("show the notice and the typed text, and the fresh costs after its button", async () => {
    const user = openCosts(ONE);
    changeInDatabase({
      ...ONE,
      version: NEW_VERSION,
      minMarginPercent: "30",
      variants: ONE.variants.map((variant) => ({ ...variant, cost: "90" })),
    });
    commands.setCosts.mockResolvedValue(CHANGED);
    await retype(user, textbox("Cost"), "81");
    await user.click(button("Save"));

    expect(await screen.findByRole("alert")).toHaveTextContent(CHANGED_TEXT);
    expect(textbox("Cost")).toHaveValue("81.00");
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button("Load the current version"));

    await waitFor(() => expect(textbox("Cost")).toHaveValue("90.00"));
    expect(textbox(MINIMUM)).toHaveValue("30");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("do not replace what was typed after a refresh that nobody asked for, nor its version", async () => {
    const user = openCosts(ONE);
    await retype(user, textbox("Cost"), "81");

    refreshWith({
      ...ONE,
      version: NEW_VERSION,
      minMarginPercent: "30",
      variants: ONE.variants.map((variant) => ({ ...variant, cost: "90" })),
    });

    expect(textbox("Cost")).toHaveValue("81");
    expect(textbox(MINIMUM)).toHaveValue("20");

    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      version: "2027-03-01T10:00:00.123Z",
      minMarginPercent: "20",
      variants: [{ cost: "81" }],
    });
  });
});

describe("the variants after a change in the form of the product", () => {
  it("have a field for a new one, and the typed text stays", async () => {
    const user = openCosts(ONE);
    await retype(user, textbox(MINIMUM), "25");
    await retype(user, textbox("Cost"), "81");

    refreshWith({ ...ONE, variants: [SMALL, LARGE] });

    expect(textbox("Cost: Small")).toHaveValue("81");
    expect(textbox(MINIMUM)).toHaveValue("25");
    await retype(user, textbox("Cost: Large"), "95");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      version: "2027-03-01T10:00:00.123Z",
      minMarginPercent: "25",
      variants: [
        { variantId: "0190a000-0000-7000-8000-0000000000e1", cost: "81" },
        { variantId: "0190a000-0000-7000-8000-0000000000e2", cost: "95" },
      ],
    });
  });

  it("lose the field of an archived one, which is not sent", async () => {
    const user = openCosts(IN_SIZES);
    await retype(user, textbox("Cost: Large"), "95");
    await retype(user, textbox("Cost: Small"), "81");

    refreshWith({ ...IN_SIZES, variants: [SMALL] });

    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(textbox("Cost")).toHaveValue("81");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toStrictEqual({
      productId: "0190a000-0000-7000-8000-000000000001",
      version: "2027-03-01T10:00:00.123Z",
      minMarginPercent: "20",
      variants: [
        { variantId: "0190a000-0000-7000-8000-0000000000e1", cost: "81" },
      ],
    });
  });

  it("lose the field of an archived one also when its text was wrong", async () => {
    const user = openCosts(IN_SIZES);
    await retype(user, textbox("Cost: Large"), "abc");
    await user.click(button("Save"));
    await waitFor(() => expect(textbox("Cost: Large")).toBeInvalid());

    refreshWith({ ...IN_SIZES, variants: [SMALL] });
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
  });

  it("have the saved cost of one that came back from the archive, and do not remove it", async () => {
    const user = openCosts({ ...IN_SIZES, variants: [SMALL] });

    refreshWith({ ...IN_SIZES, variants: [SMALL, { ...LARGE, cost: "55" }] });

    expect(textbox("Cost: Large")).toHaveValue("55.00");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      variants: [{ cost: "80" }, { cost: "55" }],
    });
  });
});
