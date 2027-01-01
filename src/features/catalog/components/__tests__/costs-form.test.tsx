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

import { answerQuestion } from "@/test/confirm-dialog";
import {
  answerLater,
  button,
  commands,
  NEW_VERSION,
  prepareBrowser,
  refresh,
  resetCatalogUi,
  retype,
  textbox,
  toast,
} from "./catalog-ui-fixture";
import {
  changeInDatabase,
  IN_SIZES,
  MINIMUM,
  NO_COST,
  ONE,
  openCosts,
} from "./costs-ui-fixture";

const sent = (call = 0) => commands.setCosts.mock.calls[call]?.[0];

beforeAll(prepareBrowser);

beforeEach(resetCatalogUi);

describe("the form of costs", () => {
  it("sends every cost and the lowest margin with the version", async () => {
    const user = openCosts(IN_SIZES);
    await retype(user, textbox("Cost: Large"), "7,331.4242");
    await retype(user, textbox(MINIMUM), "37.91");

    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toStrictEqual({
      productId: "0190a000-0000-7000-8000-000000000001",
      version: "2027-03-01T10:00:00.123Z",
      minMarginPercent: "37.91",
      variants: [
        { variantId: "0190a000-0000-7000-8000-0000000000e1", cost: "80" },
        {
          variantId: "0190a000-0000-7000-8000-0000000000e2",
          cost: "7331.4242",
        },
      ],
    });
    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Costs saved"]]),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("sends an empty text for what was cleared, and says what it means", async () => {
    const user = openCosts(ONE);
    await user.clear(textbox("Cost"));
    await user.clear(textbox(MINIMUM));

    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      minMarginPercent: "",
      variants: [{ cost: "" }],
    });
    expect(textbox("Cost")).toHaveAccessibleDescription(NO_COST);
  });

  it("does not say that the cost is missing after one is typed", async () => {
    const user = openCosts({
      ...ONE,
      variants: ONE.variants.map((variant) => ({ ...variant, cost: null })),
    });

    await retype(user, textbox("Cost"), "0");
    await user.tab();

    expect(textbox("Cost")).not.toHaveAccessibleDescription(NO_COST);
  });

  it("is saved for the first time without a version, and then with the one that came back", async () => {
    const user = openCosts({ ...ONE, version: null });
    commands.setCosts.mockImplementationOnce(async () => {
      changeInDatabase({ ...ONE, version: NEW_VERSION });
      return { success: true };
    });

    await user.click(button("Save"));

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(sent()).toMatchObject({ version: null });

    await waitFor(() =>
      expect(textbox("Cost")).not.toHaveAttribute("readonly"),
    );
    await retype(user, textbox("Cost"), "81");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledTimes(2));
    expect(sent(1)).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
      variants: [{ cost: "81" }],
    });
  });

  it("is in the language of the page", async () => {
    const user = openCosts({ ...ONE, currency: "PLN" }, { locale: "pl" });
    expect(textbox("Koszt")).toHaveValue("80,00");

    await retype(user, textbox("Koszt"), "7331,4242");
    await retype(user, textbox("Najniższa marża tego produktu"), "7,25");
    await user.click(button("Zapisz"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({
      minMarginPercent: "7.25",
      variants: [{ cost: "7331.4242" }],
    });
    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Koszty zapisane"]]),
    );
  });

  it("is sent once after a double press and Enter", async () => {
    const answer = answerLater(commands.setCosts);
    const user = openCosts(ONE);

    await user.dblClick(button("Save"));
    await user.type(textbox("Cost"), "{Enter}");

    expect(commands.setCosts).toHaveBeenCalledOnce();
    await answer({ success: true });
  });
});

describe("costs that are not sent", () => {
  it.each(["1.23456", "-1", "abc", "1000000000000000"])(
    "have the wrong amount %s, marked only at its own field",
    async (typed) => {
      const user = openCosts(IN_SIZES);
      await retype(user, textbox("Cost: Large"), typed);

      await user.click(button("Save"));

      await waitFor(() =>
        expect(textbox("Cost: Large")).toHaveAccessibleDescription(
          /Enter a cost with up to 4 decimal places/,
        ),
      );
      expect(textbox("Cost: Large")).toBeInvalid();
      expect(textbox("Cost: Small")).toBeValid();
      expect(textbox(MINIMUM)).toBeValid();
      expect(commands.setCosts).not.toHaveBeenCalled();
    },
  );

  it.each(["100", "-1", "1.234"])(
    "have the wrong lowest margin %s",
    async (typed) => {
      const user = openCosts(ONE);
      await retype(user, textbox(MINIMUM), typed);

      await user.click(button("Save"));

      await waitFor(() =>
        expect(textbox(MINIMUM)).toHaveAccessibleDescription(
          /Enter a number from 0 to 99\.99/,
        ),
      );
      expect(textbox(MINIMUM)).toBeInvalid();
      expect(textbox("Cost")).toBeValid();
      expect(commands.setCosts).not.toHaveBeenCalled();
    },
  );

  it("are sent after the mistake is corrected", async () => {
    const user = openCosts(ONE);
    await retype(user, textbox("Cost"), "abc");
    await user.click(button("Save"));
    await waitFor(() => expect(textbox("Cost")).toBeInvalid());

    await retype(user, textbox("Cost"), "81");
    await user.click(button("Save"));

    await waitFor(() => expect(commands.setCosts).toHaveBeenCalledOnce());
    expect(textbox("Cost")).toBeValid();
  });

  it("stay as they were when the question of service mode is cancelled", async () => {
    const user = openCosts(ONE, { serviceMode: true });
    await retype(user, textbox("Cost"), "81");
    await user.click(button("Save"));

    await answerQuestion("Service mode", "Cancel");

    expect(commands.setCosts).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(textbox("Cost")).toHaveValue("81.00");
  });
});

describe("costs that the server refuses", () => {
  it.each([
    [
      "the reason",
      () =>
        commands.setCosts.mockResolvedValue({
          success: false,
          code: "catalog.variant-not-found",
          error: "There is no such product",
        }),
      "There is no such product",
    ],
    [
      "a lost connection",
      () => commands.setCosts.mockRejectedValue(new Error("offline")),
      "Connection error. Please try again.",
    ],
  ])("show %s in a toast and keep the text", async (_name, refuse, text) => {
    refuse();
    const user = openCosts(ONE);
    await retype(user, textbox("Cost"), "81");

    await user.click(button("Save"));

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(textbox("Cost")).toHaveValue("81.00");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
