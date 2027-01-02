import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { InquiryResult } from "../../contracts/inquiry-status";
import { InquiryDetailsView } from "../inquiry-details";
import {
  open,
  region,
  resetInquiriesUi,
  type Locale,
} from "./inquiries-ui-fixture";
import { INQUIRY } from "./inquiry-data";

const show = (result: InquiryResult | null, locale: Locale = "en") =>
  open(
    <InquiryDetailsView
      inquiry={{
        ...INQUIRY,
        status: result === null ? "in_progress" : "done",
        result,
      }}
      receivedAt="2/28/27, 10:30 PM"
    />,
    { locale },
  );

beforeEach(resetInquiriesUi);

describe("the end of an inquiry on its page", () => {
  it.each<[InquiryResult, string]>([
    ["quote", "How it endedQuote"],
    ["answered", "How it endedAnswered"],
    ["not-for-us", "How it endedNot for us"],
  ])("with the result %s is named next to its label", (result, text) => {
    show(result);

    expect(region("Inquiry")).toHaveTextContent(text);
  });

  it("is in the language of the page", () => {
    show("not-for-us", "pl");

    expect(region("Zapytanie")).toHaveTextContent(
      "Jak się zakończyłoNie dla nas",
    );
  });

  it("is not there before the inquiry is finished", () => {
    show(null);

    expect(screen.getByText("Website")).toBeVisible();
    expect(screen.queryByText("How it ended")).toBeNull();
  });
});

describe("the email of the sender", () => {
  it("is a link that starts a mail to this address", () => {
    show(null);

    expect(
      screen.getByRole("link", { name: "anna@example.com" }),
    ).toHaveAttribute("href", "mailto:anna@example.com");
  });
});
