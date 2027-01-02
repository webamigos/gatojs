import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { CountryField, OwnerField } from "../company-form-fields";
import type { CompanyFormValues } from "../company-form-values";
import {
  button,
  combobox,
  FORMER_ID,
  inContactsApp,
  MARTA_ID,
  OWNERS,
  prepareBrowser,
  type Locale,
} from "./contacts-ui-fixture";

const EMPTY: CompanyFormValues = {
  name: "",
  identifierValue: "",
  country: "",
  ownerId: "",
  groupId: "",
  street: "",
  postalCode: "",
  city: "",
  email: "",
  phone: "",
  website: "",
};

const sent = vi.fn<(country: string, ownerId: string) => void>();

interface FieldsOptions {
  values?: Partial<CompanyFormValues>;
  owner?: SelectOption | null;
  isLocked?: boolean;
}

function Fields({
  field,
  values,
  owner = null,
  isLocked = false,
}: FieldsOptions & { field: "country" | "owner" }) {
  const form = useForm<CompanyFormValues>({
    defaultValues: { ...EMPTY, ...values },
  });
  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(({ country, ownerId }) =>
          sent(country, ownerId),
        )}
      >
        {field === "country" ? (
          <CountryField isLocked={isLocked} />
        ) : (
          <OwnerField owners={OWNERS} owner={owner} isLocked={isLocked} />
        )}
        <button type="submit">Send</button>
      </form>
    </FormProvider>
  );
}

function openField(
  field: "country" | "owner",
  { locale, ...options }: FieldsOptions & { locale?: Locale } = {},
) {
  render(inContactsApp(<Fields field={field} {...options} />, { locale }));
  return userEvent.setup();
}

beforeAll(prepareBrowser);

describe("the country of a company", () => {
  it.each([
    ["en", "Country", "Poland"],
    ["pl", "Kraj", "Polska"],
  ] as const)(
    "in %s is chosen in the field %s by the name %s and sent as PL",
    async (locale, label, name) => {
      const user = openField("country", { locale });

      await user.type(combobox(label), name);
      await user.click(await screen.findByRole("option", { name }));
      await user.click(button("Send"));

      expect(combobox(label)).toHaveValue(name);
      await waitFor(() => expect(sent).toHaveBeenCalledWith("PL", ""));
    },
  );

  it.each([
    ["en", "Country", "Germany"],
    ["pl", "Kraj", "Niemcy"],
  ] as const)(
    "in %s shows a saved DE in the field %s as %s",
    (locale, label, name) => {
      openField("country", { locale, values: { country: "DE" } });

      expect(combobox(label)).toHaveValue(name);
    },
  );

  it("can be cleared", async () => {
    const user = openField("country", { values: { country: "DE" } });

    await user.click(button("Clear"));
    await user.click(button("Send"));

    expect(combobox("Country")).toHaveValue("");
    await waitFor(() => expect(sent).toHaveBeenCalledWith("", ""));
  });

  it("cannot be changed or cleared while it is locked", () => {
    openField("country", { values: { country: "DE" }, isLocked: true });

    expect(combobox("Country")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });
});

describe("the owner of a company", () => {
  it("is described by a hint", () => {
    openField("owner");

    expect(combobox("Owner")).toHaveAccessibleDescription(
      "The person who looks after the company",
    );
  });

  it("is chosen by name from the people of the organization", async () => {
    const user = openField("owner");

    await user.click(combobox("Owner"));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Jan Kowalski",
      "Marta Nowak",
    ]);
    await user.click(screen.getByRole("option", { name: "Marta Nowak" }));
    await user.click(button("Send"));

    expect(combobox("Owner")).toHaveValue("Marta Nowak");
    await waitFor(() =>
      expect(sent).toHaveBeenCalledWith(
        "",
        "0190a000-0000-7000-8000-0000000000b1",
      ),
    );
  });

  it("can be cleared", async () => {
    const user = openField("owner", {
      values: { ownerId: MARTA_ID },
      owner: { value: MARTA_ID, label: "Marta Nowak" },
    });

    await user.click(button("Clear"));
    await user.click(button("Send"));

    expect(combobox("Owner")).toHaveValue("");
    await waitFor(() => expect(sent).toHaveBeenCalledWith("", ""));
  });

  it("is shown by name when the person is no longer on the list", () => {
    openField("owner", {
      values: { ownerId: FORMER_ID },
      owner: { value: FORMER_ID, label: "Former Person" },
    });

    expect(combobox("Owner")).toHaveValue("Former Person");
  });

  it("cannot be changed or cleared while it is locked", () => {
    openField("owner", {
      values: { ownerId: MARTA_ID },
      owner: { value: MARTA_ID, label: "Marta Nowak" },
      isLocked: true,
    });

    expect(combobox("Owner")).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });
});
