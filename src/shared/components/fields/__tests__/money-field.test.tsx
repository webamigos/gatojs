import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import { MoneyField, type MoneyFieldProps } from "../money-field";

type Locale = "en" | "pl";

function renderField(
  { value: initial = "", ...props }: Partial<MoneyFieldProps> = {},
  locale: Locale = "pl",
) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  function Price() {
    const [value, setValue] = useState(initial);
    return (
      <MoneyField
        aria-label="Price"
        name="price"
        currency="PLN"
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
      <p id="price-help">Without tax</p>
      <form
        aria-label="Offer"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget).getAll("price"));
        }}
      >
        <Price />
      </form>
    </TestIntlProvider>,
  );
  return { user: userEvent.setup(), onChange, onSubmit };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", { name: "Price" });
}

function submittedPrice(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Offer" }),
  ).getAll("price");
}

function sideOf(unit: string): string | null | undefined {
  return screen
    .getByText(unit)
    .closest("[data-slot='input-group-addon']")
    ?.getAttribute("data-align");
}

describe("MoneyField: the shown amount", () => {
  it.each([
    ["pl", "PLN", "1500.5", "1\u00a0500,50", "z\u0142", "inline-end"],
    ["en", "USD", "1500.5", "1,500.50", "$", "inline-start"],
    ["pl", "USD", "1500.5", "1\u00a0500,50", "USD", "inline-end"],
    ["pl", "JPY", "1500", "1\u00a0500", "JPY", "inline-end"],
    ["en", "KWD", "1500.5", "1,500.500", "KWD", "inline-start"],
  ] as const)(
    "in %s with %s and the amount %s is %j with %s at %s",
    (locale, currency, value, shown, unit, side) => {
      renderField({ value, currency }, locale);

      expect(field()).toHaveValue(shown);
      expect(sideOf(unit)).toBe(side);
      expect(submittedPrice()).toEqual([value]);
    },
  );

  it("keeps more digits than the currency has", () => {
    renderField({ value: "1500.505" });

    expect(field()).toHaveValue("1\u00a0500,505");
  });

  it("is empty for an empty amount", () => {
    renderField();

    expect(field()).toHaveValue("");
  });
});

describe("MoneyField: typing", () => {
  it("gives the amount once, after the person leaves the field", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "15000.00");
    expect(field()).toHaveValue("15000.00");
    expect(onChange).not.toHaveBeenCalled();
    await user.tab();

    expect(onChange.mock.calls).toEqual([["15000"]]);
    expect(field()).toHaveValue("15\u00a0000,00");
  });

  it("gives the amount on Enter before the form is sent", async () => {
    const { user, onChange, onSubmit } = renderField();

    await user.type(field(), "1500,50{Enter}");

    expect(onChange.mock.calls).toEqual([["1500.5"]]);
    expect(onSubmit.mock.calls).toEqual([[["1500.5"]]]);
  });

  it("gives nothing when the amount stays the same", async () => {
    const { user, onChange } = renderField({ value: "1500.5" });

    await user.click(field());
    await user.tab();
    await user.clear(field());
    await user.type(field(), "1500,50");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("1\u00a0500,50");
  });

  it("gives an empty text and not zero when the amount is deleted", async () => {
    const { user, onChange } = renderField({ value: "1500.5" });

    await user.clear(field());
    await user.tab();

    expect(onChange.mock.calls).toEqual([[""]]);
    expect(field()).toHaveValue("");
  });

  it.each(["abc", "1.500 z\u0142", "1500 EUR"])(
    "gives %j back unchanged and still shows it",
    async (text) => {
      const { user, onChange } = renderField();

      await user.type(field(), text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[text]]);
      expect(field()).toHaveValue(text);
    },
  );

  it("gives a refused text that looks like a number with a space at the end, and still shows it", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "1.500");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["1.500 "]]);
    expect(field().value).toMatch(/^1\.500 ?$/);
  });

  it.each([
    ["pl", "USD", "1500,50 $", "1500.5", "1\u00a0500,50"],
    ["pl", "PLN", "1 500 z\u0142", "1500", "1\u00a0500,00"],
    ["pl", "PLN", "1500,50 PLN", "1500.5", "1\u00a0500,50"],
    ["pl", "PLN", "pln 1500", "1500", "1\u00a0500,00"],
    ["en", "USD", "$1,500.50", "1500.5", "1,500.50"],
  ] as const)(
    "in %s with %s reads the pasted text %j as %s and shows %j",
    async (locale, currency, text, value, shown) => {
      const { user, onChange } = renderField({ currency }, locale);

      await user.click(field());
      await user.paste(text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[value]]);
      expect(field()).toHaveValue(shown);
    },
  );
});

describe("MoneyField: the input", () => {
  it("has the marks that the page gives, and the currency after the description", () => {
    const ref = vi.fn();
    renderField({
      id: "price",
      ref,
      "aria-required": true,
      "aria-invalid": true,
      "aria-describedby": "price-help",
    });

    expect(field()).toHaveAttribute("id", "price");
    expect(field()).toHaveAttribute("inputmode", "decimal");
    expect(field()).toHaveAttribute("autocomplete", "off");
    expect(field()).toBeRequired();
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription("Without tax z\u0142");
    expect(ref.mock.calls[0]?.[0]).toBe(field());
  });

  it("tells the page when the person leaves it", async () => {
    const onBlur = vi.fn();
    const { user } = renderField({ onBlur });

    await user.click(field());
    expect(onBlur).not.toHaveBeenCalled();
    await user.tab();

    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("that is read-only cannot be changed and is still sent", async () => {
    const { user, onChange } = renderField({ value: "1500.5", readOnly: true });

    await user.type(field(), "1");
    await user.tab();

    expect(field()).toHaveValue("1\u00a0500,50");
    expect(onChange).not.toHaveBeenCalled();
    expect(submittedPrice()).toEqual(["1500.5"]);
  });

  it("that is disabled cannot be changed and is not sent", () => {
    renderField({ value: "1500.5", disabled: true });

    expect(field()).toBeDisabled();
    expect(submittedPrice()).toEqual([]);
  });
});
