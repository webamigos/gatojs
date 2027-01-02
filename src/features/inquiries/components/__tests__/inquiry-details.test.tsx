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
import { INQUIRY } from "./inquiry-data";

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
