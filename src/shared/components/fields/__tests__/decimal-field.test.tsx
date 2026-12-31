import { useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { decimalSchema } from "@/shared/lib/numbers/decimal-schemas";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { DecimalField, type DecimalFieldProps } from "../decimal-field";

type Locale = "en" | "pl";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

function Page({
  locale = "pl",
  children,
}: {
  locale?: Locale;
  children: ReactNode;
}) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      {children}
    </TestIntlProvider>
  );
}

function Width({
  value: initial = "",
  onChange,
  ...props
}: Partial<DecimalFieldProps>) {
  const [value, setValue] = useState(initial);
  return (
    <DecimalField
      aria-label="Width"
      name="width"
      {...props}
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

function renderField(
  props: Partial<DecimalFieldProps> = {},
  { locale }: { locale?: Locale } = {},
) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  render(
    <Page locale={locale}>
      <form
        aria-label="Window"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget).getAll("width"));
        }}
      >
        <Width {...props} onChange={onChange} />
        <button type="submit">Send</button>
      </form>
    </Page>,
  );
  return { user: userEvent.setup(), onChange, onSubmit };
}

function renderLateField(initial = "") {
  const onChange = vi.fn();
  const tree = (value: string) => (
    <Page>
      <form aria-label="Window">
        <DecimalField
          aria-label="Width"
          name="width"
          minimumFractionDigits={2}
          value={value}
          onChange={onChange}
        />
      </form>
    </Page>
  );
  const { rerender } = render(tree(initial));
  return {
    user: userEvent.setup(),
    onChange,
    pageSets: (value: string) => rerender(tree(value)),
  };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", { name: "Width" });
}

function submittedWidth(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Window" }),
  ).getAll("width");
}

describe("DecimalField: the value", () => {
  it.each([
    ["en", "1,500.5"],
    ["pl", "1\u00a0500,5"],
  ] as const)(
    "shows in %s the number as %j and gives the form the number itself",
    (locale, shown) => {
      renderField({ value: "1500.5" }, { locale });

      expect(field()).toHaveValue(shown);
      expect(field()).toHaveAttribute("type", "text");
      expect(submittedWidth()).toEqual(["1500.5"]);
    },
  );

  it("is in the HTML of the server", () => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <Page>
        <Width value="1500.5" minimumFractionDigits={2} />
      </Page>,
    );

    expect(
      within(page).getByRole("textbox", { name: "Width" }),
    ).toHaveAttribute("value", "1\u00a0500,50");
  });

  it("shows as many digits after the separator as the page asks for, and never fewer than the number has", () => {
    render(
      <Page>
        <DecimalField
          aria-label="Short"
          value="2.5"
          minimumFractionDigits={3}
          onChange={() => {}}
        />
        <DecimalField
          aria-label="Long"
          value="2.50505"
          minimumFractionDigits={3}
          onChange={() => {}}
        />
      </Page>,
    );

    expect(screen.getByRole("textbox", { name: "Short" })).toHaveValue("2,500");
    expect(screen.getByRole("textbox", { name: "Long" })).toHaveValue(
      "2,50505",
    );
  });

  it("shows an empty value as an empty field and not as zero", () => {
    renderField({ value: "", minimumFractionDigits: 2 });

    expect(field()).toHaveValue("");
    expect(submittedWidth()).toEqual([""]);
  });

  it("without a name gives the form nothing", () => {
    renderField({ value: "1500.5", name: undefined });

    expect(
      Array.from(
        new FormData(
          screen.getByRole<HTMLFormElement>("form", { name: "Window" }),
        ).values(),
      ),
    ).toEqual([]);
  });
});

describe("DecimalField: typing", () => {
  it("gives the number only after the person leaves the field, and only once", async () => {
    const calls: string[] = [];
    const { user, onChange } = renderField({
      minimumFractionDigits: 2,
      onBlur: () => calls.push("left"),
    });
    onChange.mockImplementation((value: string) => calls.push(value));

    await user.type(field(), "15000.00");
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("15000.00");

    await user.tab();
    expect(calls).toEqual(["15000", "left"]);
    expect(field()).toHaveValue("15\u00a0000,00");
    expect(submittedWidth()).toEqual(["15000"]);

    await user.click(field());
    await user.tab();
    expect(calls).toEqual(["15000", "left", "left"]);
  });

  it("gives the number on Enter and sends the form once with that number", async () => {
    const { user, onChange, onSubmit } = renderField();

    await user.type(field(), "1500,50");
    await user.keyboard("{Enter}");

    expect(onChange.mock.calls).toEqual([["1500.5"]]);
    expect(onSubmit.mock.calls).toEqual([[["1500.5"]]]);
    expect(field()).toHaveValue("1\u00a0500,5");

    await user.tab();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("sends the form on Enter also when nothing was typed", async () => {
    const { user, onChange, onSubmit } = renderField({ value: "1500.5" });

    await user.click(field());
    await user.keyboard("{Enter}");

    expect(onSubmit.mock.calls).toEqual([[["1500.5"]]]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "1,500", "1500", "1,500"],
    ["pl", "1,500", "1.5", "1,5"],
  ] as const)(
    "in %s reads %s as %s and shows %j",
    async (locale, text, value, shown) => {
      const { user, onChange } = renderField({}, { locale });

      await user.type(field(), text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[value]]);
      expect(field()).toHaveValue(shown);
    },
  );

  it("does not give the same number typed in another form", async () => {
    const { user, onChange } = renderField({
      value: "1500.5",
      minimumFractionDigits: 2,
    });

    await user.clear(field());
    await user.type(field(), "1500,50");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("1\u00a0500,50");
  });

  it.each(["abc", "15 00,50"])(
    "gives %j back unchanged and still shows it, because it is not certain what it means",
    async (text) => {
      const { user, onChange } = renderField({ minimumFractionDigits: 2 });

      await user.type(field(), text);
      await user.tab();
      expect(onChange.mock.calls).toEqual([[text]]);
      expect(field()).toHaveValue(text);
      expect(submittedWidth()).toEqual([text]);

      await user.click(field());
      await user.tab();
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(field()).toHaveValue(text);
    },
  );

  it("gives two cells of a spreadsheet back unchanged, and not as one number", async () => {
    const { user, onChange } = renderField();

    await user.click(field());
    await user.paste("12\t345");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["12\t345"]]);
    expect(submittedWidth()).toEqual(["12\t345"]);
  });

  it("gives a refused text that looks like a number with a space at the end, once, and still shows it", async () => {
    const { user, onChange } = renderField({ minimumFractionDigits: 2 });

    await user.type(field(), "1.500");
    await user.tab();
    expect(onChange.mock.calls).toEqual([["1.500 "]]);
    expect(field().value).toMatch(/^1\.500 ?$/);
    expect(submittedWidth()).toEqual(["1.500 "]);

    await user.click(field());
    await user.tab();
    await user.clear(field());
    await user.type(field(), "1.500");
    await user.tab();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(field().value).toMatch(/^1\.500 ?$/);
  });

  it("gives an empty text once, and not zero, when the whole text is deleted", async () => {
    const { user, onChange } = renderField({ value: "1500.5" });

    await user.clear(field());
    expect(onChange).not.toHaveBeenCalled();
    await user.tab();

    expect(onChange.mock.calls).toEqual([[""]]);
    expect(field()).toHaveValue("");
    expect(submittedWidth()).toEqual([""]);
  });

  it("gives zero when zero is typed", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "0");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["0"]]);
    expect(field()).toHaveValue("0");
  });

  it("forgets spaces typed in an empty field", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "   ");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("");
  });

  it.each([
    ["en", "Enter a number such as 1,500.50"],
    ["pl", "Wpisz liczb\u0119, na przyk\u0142ad 1500,50"],
  ] as const)(
    "lets the page say in %s what a number looks like: %s",
    async (locale, message) => {
      function CheckedWidth() {
        const t = useTranslations("common");
        const [value, setValue] = useState("");
        const isWrong =
          value !== "" &&
          !decimalSchema({ integerDigits: 10, fractionDigits: 2 }).safeParse(
            value,
          ).success;
        return (
          <>
            <DecimalField
              aria-label="Width"
              value={value}
              onChange={setValue}
              aria-invalid={isWrong}
              aria-describedby="width-error"
            />
            <p id="width-error">
              {isWrong &&
                t("number-invalid", {
                  example: locale === "pl" ? "1500,50" : "1,500.50",
                })}
            </p>
          </>
        );
      }
      const user = userEvent.setup();
      render(
        <Page locale={locale}>
          <CheckedWidth />
        </Page>,
      );

      await user.type(field(), "abc");
      expect(field()).toHaveAccessibleDescription("");
      await user.tab();

      expect(field()).toHaveAccessibleDescription(message);
      expect(field()).toBeInvalid();
    },
  );
});

describe("DecimalField: a value that the page changes", () => {
  it("shows the given number before the page gives it back, and does not give it twice", async () => {
    const { user, onChange, pageSets } = renderLateField();

    await user.type(field(), "1500,5");
    await user.tab();
    expect(onChange.mock.calls).toEqual([["1500.5"]]);
    expect(field()).toHaveValue("1\u00a0500,50");
    expect(submittedWidth()).toEqual(["1500.5"]);

    await user.click(field());
    await user.tab();
    pageSets("1500.5");
    await user.click(field());
    await user.tab();

    expect(field()).toHaveValue("1\u00a0500,50");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the text typed before the late value comes", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.type(field(), "1500,5");
    await user.tab();

    await user.clear(field());
    await user.type(field(), "7,");
    pageSets("1500.5");

    expect(field()).toHaveValue("7,");
    expect(onChange.mock.calls).toEqual([["1500.5"]]);
  });

  it("shows another value from the page also while the person types", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.type(field(), "15");

    pageSets("2000");

    expect(field()).toHaveValue("2\u00a0000,00");
    expect(submittedWidth()).toEqual(["2000"]);
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows another value from the page after a text that is not a number", async () => {
    const { user, pageSets } = renderLateField();
    await user.type(field(), "1.500");
    await user.tab();

    pageSets("1.500 ");
    expect(field().value).toMatch(/^1\.500 ?$/);
    pageSets("2000");

    expect(field()).toHaveValue("2\u00a0000,00");
    expect(submittedWidth()).toEqual(["2000"]);
  });

  it("becomes empty when the page clears it", () => {
    const { onChange, pageSets } = renderLateField("1500.5");

    pageSets("");

    expect(field()).toHaveValue("");
    expect(submittedWidth()).toEqual([""]);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("DecimalField: the unit", () => {
  it("stands after the number and joins the description after the text of the page", () => {
    render(
      <Page>
        <p id="width-help">Without the frame</p>
        <DecimalField
          aria-label="Width"
          value="1500.5"
          onChange={() => {}}
          unit="mm"
          aria-describedby="width-help"
        />
      </Page>,
    );

    expect(screen.getByText("mm")).toBeVisible();
    expect(
      screen.getByText("mm").closest("[data-slot='input-group-addon']"),
    ).toHaveAttribute("data-align", "inline-end");
    expect(field()).toHaveAccessibleDescription("Without the frame mm");
    expect(field()).toHaveValue("1\u00a0500,5");
  });

  it("stands before the number when the page asks for it", () => {
    renderField({ unit: "\u2300", unitPosition: "start" });

    expect(
      screen.getByText("\u2300").closest("[data-slot='input-group-addon']"),
    ).toHaveAttribute("data-align", "inline-start");
    expect(field()).toHaveAccessibleDescription("\u2300");
  });

  it("describes each of two fields with its own unit", () => {
    render(
      <Page>
        <DecimalField
          aria-label="Width"
          value=""
          onChange={() => {}}
          unit="mm"
        />
        <DecimalField
          aria-label="Weight"
          value=""
          onChange={() => {}}
          unit="kg"
        />
      </Page>,
    );

    expect(field()).toHaveAccessibleDescription("mm");
    expect(
      screen.getByRole("textbox", { name: "Weight" }),
    ).toHaveAccessibleDescription("kg");
  });

  it("is not there when the page gives none", () => {
    const { container } = render(
      <Page>
        <Width />
      </Page>,
    );

    expect(
      container.querySelector("[data-slot='input-group-addon']"),
    ).toBeNull();
    expect(field()).not.toHaveAttribute("aria-describedby");
  });

  it("can be typed after the number without a list of accepted units", async () => {
    const { user, onChange } = renderField({ unit: "mm" });

    await user.type(field(), "1500,5 mm");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["1500.5"]]);
    expect(field()).toHaveValue("1\u00a0500,5");
  });

  it("can be typed together with the other units that the page accepts", async () => {
    const { user, onChange } = renderField({
      unit: "mm",
      acceptedUnits: ["millimetres"],
    });

    await user.type(field(), "1500,5 MM");
    await user.tab();
    await user.clear(field());
    await user.type(field(), "20 millimetres");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["1500.5"], ["20"]]);
    expect(field()).toHaveValue("20");
  });

  it("makes the text unreadable when the page does not accept it", async () => {
    const { user, onChange } = renderField({
      unit: "mm",
      acceptedUnits: ["millimetres"],
    });

    await user.type(field(), "1500 kg");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["1500 kg"]]);
    expect(field()).toHaveValue("1500 kg");
  });
});

describe("DecimalField: the input", () => {
  it("opens the keyboard with digits and offers no texts that the browser remembers", () => {
    renderField();

    expect(field()).toHaveAttribute("inputmode", "decimal");
    expect(field()).toHaveAttribute("autocomplete", "off");
  });

  it("has the id, the name, the marks and the description that the page gives", () => {
    const ref = vi.fn();
    render(
      <Page>
        <p id="width-help">Without the frame</p>
        <DecimalField
          id="width"
          ref={ref}
          value=""
          onChange={() => {}}
          aria-label="Width"
          aria-required
          aria-invalid
          aria-describedby="width-help"
        />
      </Page>,
    );

    expect(field()).toHaveAttribute("id", "width");
    expect(field()).toBeRequired();
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription("Without the frame");
    expect(ref.mock.calls[0]?.[0]).toBe(field());
  });

  it("gives the class of the page to the group, so the unit is inside of it", () => {
    renderField({ className: "max-w-40", unit: "mm" });

    const group = field().closest("[data-slot='input-group']");

    expect(group).toHaveClass("max-w-40");
    expect(group).toContainElement(screen.getByText("mm"));
    expect(field()).not.toHaveClass("max-w-40");
  });

  it("gets the focus when a required empty field is sent", async () => {
    const onValid = vi.fn();
    function RequiredWidth() {
      const { control, handleSubmit } = useForm({
        defaultValues: { width: "" },
      });
      return (
        <form onSubmit={handleSubmit(onValid)}>
          <Controller
            control={control}
            name="width"
            rules={{ required: true }}
            render={({ field: { ref, value, onChange, onBlur } }) => (
              <DecimalField
                aria-label="Width"
                ref={ref}
                value={value}
                onChange={onChange}
                onBlur={onBlur}
              />
            )}
          />
          <button type="submit">Send</button>
        </form>
      );
    }
    const user = userEvent.setup();
    render(
      <Page>
        <RequiredWidth />
      </Page>,
    );

    await user.click(screen.getByRole("button", { name: "Send" }));

    await expectFocusToSettleOn(field);
    expect(onValid).not.toHaveBeenCalled();
  });
});

describe("DecimalField: a field that cannot be changed", () => {
  it("that is read-only keeps its text and its unit and is still sent", async () => {
    const { user, onChange } = renderField({
      value: "1500.5",
      unit: "mm",
      readOnly: true,
    });

    await user.type(field(), "1");
    await user.tab();

    expect(field()).toHaveAttribute("readonly");
    expect(field()).toHaveValue("1\u00a0500,5");
    expect(screen.getByText("mm")).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    expect(submittedWidth()).toEqual(["1500.5"]);
  });

  it("that is disabled keeps its text and is not sent", async () => {
    const { user, onChange } = renderField({
      value: "1500.5",
      disabled: true,
    });

    await user.type(field(), "1");

    expect(field()).toBeDisabled();
    expect(field()).toHaveValue("1\u00a0500,5");
    expect(onChange).not.toHaveBeenCalled();
    expect(submittedWidth()).toEqual([]);
  });
});
