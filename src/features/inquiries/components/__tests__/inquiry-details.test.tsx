import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { InquiryDetails } from "../../contracts/inquiry.types";
import { InquiryDetailsView } from "../inquiry-details";
import {
  open,
  region,
  resetInquiriesUi,
  type AppOptions,
} from "./inquiries-ui-fixture";
import { ERASED, INQUIRY } from "./inquiry-data";

const show = (changed: Partial<InquiryDetails> = {}, options?: AppOptions) =>
  open(
    <InquiryDetailsView
      inquiry={{ ...INQUIRY, ...changed }}
      receivedAt="2/28/27, 10:30 PM"
    />,
    options,
  );

beforeEach(resetInquiriesUi);

describe("what the sender wrote", () => {
  it.each([
    ["Name", "Anna Kowalska"],
    ["Email", "anna@example.com"],
    ["Phone", "+48 600 100 200"],
    ["Company", "Northwind Traders"],
    ["Message", "I need <b>ten</b> copper cables"],
    ["Consent", "I agree to everything"],
    ["Form", "Website"],
    ["Received", "2/28/27, 10:30 PM"],
  ])("has the field %s with the value exactly as it came", (label, value) => {
    show();

    expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText(value)).toBeVisible();
    expect(screen.queryByText("Not given")).toBeNull();
  });

  it.each([{ name: null }, { phone: null }, { company: null }])(
    "says once that a value was not given: %j",
    (changed) => {
      show(changed);

      expect(screen.getAllByText("Not given")).toHaveLength(1);
    },
  );

  it("has nothing about a consent when the form had none", () => {
    show({ consentText: null });

    expect(region("Inquiry")).toHaveTextContent("anna@example.com");
    expect(region("Inquiry")).not.toHaveTextContent("Consent");
  });

  it("is in the language of the page", () => {
    show({ phone: null }, { locale: "pl" });

    expect(region("Zapytanie")).toHaveTextContent("Nie podano");
  });
});

describe("an inquiry after the personal data was removed", () => {
  it("says so and has no address to write to", () => {
    show(ERASED);

    expect(screen.getByText("Personal data removed")).toBeVisible();
    expect(
      screen.getByText(
        "The personal data of this person was removed, together with the message and the note.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
    expect(region("Inquiry")).not.toHaveTextContent("null");
  });

  it.each(["Name", "Email", "Phone", "Company", "Message", "Not given"])(
    "does not have %s as if the sender had not given it",
    (text) => {
      show(ERASED);

      expect(screen.getByText("Personal data removed")).toBeVisible();
      expect(screen.queryByText(text)).toBeNull();
    },
  );

  it.each([
    ["Received", "2/28/27, 10:30 PM"],
    ["Form", "Website"],
    ["How it ended", "Answered"],
    ["Consent", "I agree to everything"],
  ])("keeps the field %s", (label, value) => {
    show(ERASED);

    expect(screen.getByText(label)).toBeVisible();
    expect(screen.getByText(value)).toBeVisible();
  });

  it("says so in the language of the page", () => {
    show(ERASED, { locale: "pl" });

    expect(region("Zapytanie")).toHaveTextContent("Dane osobowe usunięte");
  });
});

describe("the address of the sender", () => {
  it("is a link that starts a mail", () => {
    show();

    expect(
      screen.getByRole("link", { name: "anna@example.com" }),
    ).toHaveAttribute("href", "mailto:anna@example.com");
  });
});
