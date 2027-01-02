import { within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ApprovalReason } from "../../contracts/approval-reason";
import { ApprovalCard } from "../approval-card";
import { open, region, type Locale } from "./quotes-ui-fixture";

const ALL: ApprovalReason[] = [
  "discount",
  "margin",
  "margin-unknown",
  "no-list-price",
];

function reasonsShown(
  reasons: ApprovalReason[],
  title = "Approval",
  locale: Locale = "en",
): (string | null)[] {
  open(<ApprovalCard reasons={reasons} />, { locale });
  return within(region(title))
    .getAllByRole("listitem")
    .map(({ textContent }) => textContent);
}

describe("the card about an approval", () => {
  it("has every reason in words, in the order it got them", () => {
    expect(reasonsShown(ALL)).toEqual([
      "The discount is above the limit.",
      "The margin is too low.",
      "The margin cannot be counted.",
      "The product has no price on any list.",
    ]);
    expect(region("Approval")).toHaveTextContent(
      "This quote needs an approval:",
    );
  });

  it("has the same reasons in Polish", () => {
    expect(reasonsShown(ALL, "Akceptacja", "pl")).toEqual([
      "Rabat przekracza dozwolony próg.",
      "Marża jest za niska.",
      "Nie da się policzyć marży.",
      "Produkt nie ma ceny w żadnym cenniku.",
    ]);
  });

  it.each<[ApprovalReason, string]>([
    ["discount", "The discount is above the limit."],
    ["margin", "The margin is too low."],
    ["margin-unknown", "The margin cannot be counted."],
    ["no-list-price", "The product has no price on any list."],
  ])("has only the reason %s", (reason, text) => {
    expect(reasonsShown([reason])).toEqual([text]);
  });
});
