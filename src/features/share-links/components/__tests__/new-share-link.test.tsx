import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN } from "../../__tests__/share-links-fixture";
import { NewShareLink } from "../new-share-link";
import { inLinksApp, type Locale } from "./links-ui-fixture";

const URL_OF_LINK = `https://app.example.com/shared/quotes/${TOKEN}`;
const COPIED = "Link copied";
const NOT_COPIED = "Could not copy. Select the link and copy it by hand.";

function show(locale: Locale = "en") {
  return render(inLinksApp(<NewShareLink url={URL_OF_LINK} />, { locale }));
}

async function copyByKeyboard(key: string) {
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "Copy" });
  while (document.activeElement !== button) {
    await user.tab();
    if (document.activeElement === document.body) {
      throw new Error("the keyboard does not reach the button");
    }
  }
  await user.keyboard(key);
}

beforeEach(() => {
  userEvent.setup();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a link that was just made", () => {
  it("is in a labelled field that can be read and not changed", async () => {
    show();
    const field = screen.getByRole("textbox", { name: "Address of the link" });

    expect(field).toHaveValue(URL_OF_LINK);
    expect(field).toHaveAttribute("readonly");
    await userEvent.setup().type(field, "x");
    expect(field).toHaveValue(URL_OF_LINK);
  });

  it.each([
    ["en", "Copy the link now. We do not keep it, so we cannot show it again."],
    [
      "pl",
      "Skopiuj link teraz. Nie przechowujemy go, więc nie pokażemy go ponownie.",
    ],
  ] as const)("says in %s that it is shown once", (locale, text) => {
    show(locale);

    expect(screen.getByText(text)).toBeVisible();
  });

  it("is not kept by the browser", () => {
    show();

    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe("the button Copy", () => {
  it.each(["{Enter}", " "])(
    "copies the exact address after the key '%s' and says so",
    async (key) => {
      show();
      expect(screen.getByRole("status")).toBeEmptyDOMElement();

      await copyByKeyboard(key);

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(COPIED),
      );
      await expect(navigator.clipboard.readText()).resolves.toBe(URL_OF_LINK);
    },
  );

  it("says what to do when the browser refuses, and works the next time", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      new Error("denied"),
    );
    show();

    await user.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(NOT_COPIED),
    );
    expect(screen.queryByText(COPIED)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(COPIED),
    );
    expect(screen.queryByText(NOT_COPIED)).not.toBeInTheDocument();
  });

  it("says what to do in a browser without a clipboard", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator, "clipboard", "get").mockReturnValue(
      undefined as unknown as Clipboard,
    );
    show();

    await user.click(screen.getByRole("button", { name: "Copy" }));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(NOT_COPIED),
    );
  });
});
