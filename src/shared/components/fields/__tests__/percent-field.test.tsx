import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import { PercentField, type PercentFieldProps } from "../percent-field";

type Locale = "en" | "pl";

function renderField(
  { value: initial = "", ...props }: Partial<PercentFieldProps> = {},
  locale: Locale = "pl",
) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  function Discount() {
    const [value, setValue] = useState(initial);
    return (
      <PercentField
        aria-label="Discount"
        name="discount"
        {...props}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      <p id="discount-help">Of the price</p>
      <form
        aria-label="Offer"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget).getAll("discount"));
        }}
      >
        <Discount />
      </form>
    </TestIntlProvider>,
  );
  return { user: userEvent.setup(), onChange, onSubmit };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", { name: "Discount" });
}

function submittedDiscount(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Offer" }),
  ).getAll("discount");
}

function sideOf(unit: string): string | null | undefined {
  return screen
    .getByText(unit)
    .closest("[data-slot='input-group-addon']")
    ?.getAttribute("data-align");
}

describe("PercentField", () => {
  it.each([
    ["pl", "7.25", "7,25"],
    ["en", "7.25", "7.25"],
    ["pl", "7", "7"],
    ["pl", "0.0725", "0,0725"],
    ["pl", "", ""],
  ] as const)(
    "in %s shows %j as %j with the percent sign after it",
    (locale, value, shown) => {
      renderField({ value }, locale);

      expect(field()).toHaveValue(shown);
      expect(sideOf("%")).toBe("inline-end");
      expect(submittedDiscount()).toEqual([value]);
    },
  );

  it.each([
    ["10%", "10", "10"],
    ["7,25 %", "7.25", "7,25"],
    ["7.5", "7.5", "7,5"],
    ["0", "0", "0"],
  ])(
    "reads %j as %s only after the person leaves the field",
    async (text, value, shown) => {
      const { user, onChange } = renderField();

      await user.type(field(), text);
      expect(onChange).not.toHaveBeenCalled();
      expect(field()).toHaveValue(text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[value]]);
      expect(field()).toHaveValue(shown);
    },
  );

  it("gives the percent on Enter before the form is sent", async () => {
    const { user, onSubmit } = renderField();

    await user.type(field(), "7,25{Enter}");

    expect(onSubmit.mock.calls).toEqual([[["7.25"]]]);
  });

  it("gives an empty text and not zero when the percent is deleted", async () => {
    const { user, onChange } = renderField({ value: "7.25" });

    await user.clear(field());
    await user.tab();

    expect(onChange.mock.calls).toEqual([[""]]);
  });

  it("gives a text that is not a number back unchanged", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "abc");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["abc"]]);
    expect(field()).toHaveValue("abc");
  });

  it("has the marks that the page gives, and the sign after the description", async () => {
    const ref = vi.fn();
    const onBlur = vi.fn();
    const { user } = renderField({
      id: "discount",
      ref,
      onBlur,
      "aria-required": true,
      "aria-invalid": true,
      "aria-describedby": "discount-help",
    });

    expect(field()).toHaveAttribute("id", "discount");
    expect(field()).toHaveAttribute("inputmode", "decimal");
    expect(field()).toHaveAttribute("autocomplete", "off");
    expect(field()).toBeRequired();
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription("Of the price %");
    expect(ref.mock.calls[0]?.[0]).toBe(field());

    await user.click(field());
    await user.tab();
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("that is read-only cannot be changed and is still sent", async () => {
    const { user, onChange } = renderField({ value: "7.25", readOnly: true });

    await user.type(field(), "1");
    await user.tab();

    expect(field()).toHaveValue("7,25");
    expect(onChange).not.toHaveBeenCalled();
    expect(submittedDiscount()).toEqual(["7.25"]);
  });

  it("that is disabled cannot be changed and is not sent", () => {
    renderField({ value: "7.25", disabled: true });

    expect(field()).toBeDisabled();
    expect(submittedDiscount()).toEqual([]);
  });
});
