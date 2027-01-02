import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClosedFormPage } from "../closed-form-page";
import { FormErrorPage } from "../form-error-page";
import { button, inInquiriesApp, open } from "./inquiries-ui-fixture";

describe("the page of a closed form", () => {
  it.each([
    ["en", "This form is closed"],
    ["pl", "Ten formularz jest nieczynny"],
  ] as const)("says in %s only that the form is closed", (locale, text) => {
    const { container } = render(
      inInquiriesApp(<ClosedFormPage />, { locale }),
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(text);
    expect(container.textContent).toBe(text);
  });
});

describe("the page after an error", () => {
  it.each([
    ["en", "Something went wrong. Try again.", "Try again"],
    ["pl", "Coś poszło nie tak. Spróbuj jeszcze raz.", "Spróbuj ponownie"],
  ] as const)(
    "says so in %s and tries again only after a click",
    async (locale, text, retry) => {
      const onRetry = vi.fn();
      const user = open(<FormErrorPage onRetry={onRetry} />, { locale });

      expect(screen.getByText(text)).toBeVisible();
      expect(onRetry).not.toHaveBeenCalled();

      await user.click(button(retry));

      expect(onRetry).toHaveBeenCalledOnce();
    },
  );
});
