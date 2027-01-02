import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormAddress } from "../form-address";
import {
  button,
  FORM_URL,
  open,
  textbox,
  type Locale,
} from "./inquiries-ui-fixture";

const COPIED = "Address copied";
const NOT_COPIED = "Could not copy. Select the address and copy it by hand.";

const show = (locale: Locale = "en") =>
  open(<FormAddress title="Website" url={FORM_URL} />, { locale });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the address of a form", () => {
  it.each([
    ["en", "Address of the form: Website", "Copy: Website", "Copy"],
    ["pl", "Adres formularza: Website", "Kopiuj: Website", "Kopiuj"],
  ] as const)(
    "has in %s a field and a button that name the form",
    (locale, field, copy, text) => {
      show(locale);

      expect(textbox(field)).toHaveValue(
        "https://app.example.com/forms/AZCgAAAAcACAAAAAAAAACgAAECAwQFBgcICQoLDA0ODw",
      );
      expect(button(copy)).toHaveTextContent(text);
    },
  );

  it("can be read and not changed", async () => {
    const user = show();
    const field = textbox("Address of the form: Website");

    await user.type(field, "x");

    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveValue(FORM_URL);
  });
});

it("the address is selected as a whole when it gets the focus", () => {
  show();
  const field = screen.getByRole<HTMLInputElement>("textbox");
  field.setSelectionRange(0, 0);

  act(() => field.focus());

  expect(
    field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0),
  ).toBe(FORM_URL);
});

describe("the button that copies the address", () => {
  it("copies the exact address and says so", async () => {
    const user = show();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    await user.click(button(/^Copy/));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(COPIED),
    );
    await expect(navigator.clipboard.readText()).resolves.toBe(FORM_URL);
  });

  it("says what to do when the browser refuses, and works the next time", async () => {
    const user = show();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      new Error("denied"),
    );

    await user.click(button(/^Copy/));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(NOT_COPIED),
    );
    expect(screen.queryByText(COPIED)).toBeNull();

    await user.click(button(/^Copy/));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(COPIED),
    );
    expect(screen.queryByText(NOT_COPIED)).toBeNull();
  });

  it("takes the old message away before the browser answers the next click", async () => {
    const user = show();
    const answer = Promise.withResolvers<void>();
    vi.spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("denied"))
      .mockReturnValueOnce(answer.promise);
    await user.click(button(/^Copy/));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(NOT_COPIED),
    );

    await user.click(button(/^Copy/));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    answer.resolve();
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(COPIED),
    );
  });

  it("says what to do in a browser without a clipboard", async () => {
    show();
    const user = userEvent.setup();
    vi.spyOn(navigator, "clipboard", "get").mockReturnValue(
      undefined as unknown as Clipboard,
    );

    await user.click(button(/^Copy/));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(NOT_COPIED),
    );
  });

  it("does not say that it copied after a refusal in Polish", async () => {
    const user = show("pl");
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      new Error("denied"),
    );

    await user.click(button(/^Kopiuj/));

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Nie udało się skopiować. Zaznacz adres i skopiuj go ręcznie.",
      ),
    );
  });
});
