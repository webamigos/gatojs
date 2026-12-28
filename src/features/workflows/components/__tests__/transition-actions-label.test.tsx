import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { choose, renderActions } from "./transition-actions-fixture";

describe("the menu of a record with a label", () => {
  it.each([
    ["en", "REQ/1/01/2027", "Change status", "Change status: REQ/1/01/2027"],
    ["pl", "REQ/1/01/2027", "Zmień status", "Zmień status: REQ/1/01/2027"],
    ["en", "{REQ} <b>1</b>", "Change status", "Change status: {REQ} <b>1</b>"],
  ] as const)(
    "names the record in %s for the label %s",
    async (locale, recordLabel, visible, name) => {
      renderActions({ locale, recordLabel });

      const button = screen.getByRole("button");

      expect(button).toHaveAccessibleName(name);
      expect(button).toHaveTextContent(new RegExp(`^${visible}`));
    },
  );

  it.each([
    ["Cancel request", "a reason"],
    ["Discard", "a confirmation"],
  ])(
    "describes the record in the dialog %s, which asks for %s",
    async (label) => {
      const { user } = renderActions({ recordLabel: "REQ/1/01/2027" });

      await choose(user, label, "Change status: REQ/1/01/2027");

      const dialog = await screen.findByRole("dialog", { name: label });
      expect(dialog).toHaveAccessibleDescription(
        expect.stringContaining("REQ/1/01/2027"),
      );
      expect(dialog).toHaveTextContent("REQ/1/01/2027");
    },
  );
});

describe("the place of a menu that has nothing left", () => {
  it.each([
    ["en", undefined, "Nothing more to do here right now"],
    ["pl", undefined, "Nie masz tu teraz nic więcej do zrobienia"],
    ["en", "REQ/1/01/2027", "Nothing more to do here right now: REQ/1/01/2027"],
    [
      "pl",
      "REQ/1/01/2027",
      "Nie masz tu teraz nic więcej do zrobienia: REQ/1/01/2027",
    ],
    [
      "en",
      "{REQ} <b>1</b>",
      "Nothing more to do here right now: {REQ} <b>1</b>",
    ],
  ] as const)(
    "says so to a screen reader in %s with the label %s",
    (locale, recordLabel, text) => {
      const { container, showNoTransitions } = renderActions({
        locale,
        recordLabel,
      });
      expect(container).not.toHaveTextContent(text);

      showNoTransitions();

      const place = container.querySelector('[tabindex="-1"]');
      expect(place?.textContent).toBe(text);
      expect(place).toHaveClass("sr-only");
      expect(container.textContent).toBe(text);
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it.each([undefined, "REQ/1/01/2027"])(
    "is not there when there was no transition from the start, with the label %s",
    (recordLabel) => {
      const { container } = renderActions({ transitions: [], recordLabel });

      expect(container).toBeEmptyDOMElement();
    },
  );
});

describe("the menu of a record without a label", () => {
  it.each([
    ["en", "Change status"],
    ["pl", "Zmień status"],
  ] as const)("has only its visible name in %s", (locale, name) => {
    renderActions({ locale });

    expect(screen.getByRole("button")).toHaveAccessibleName(name);
  });

  it("opens a dialog without a description", async () => {
    const { user } = renderActions();

    await choose(user, "Cancel request");

    expect(
      await screen.findByRole("dialog", { name: "Cancel request" }),
    ).not.toHaveAccessibleDescription();
  });
});
