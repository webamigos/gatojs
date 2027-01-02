import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AnswerDetails } from "../../contracts/answer.types";
import { AnswerCard } from "../answer-card";
import { open, region, type Locale } from "./quotes-ui-fixture";

const ACCEPTED: AnswerDetails = {
  answer: "accepted",
  answeredOn: "2027-03-05",
  name: "Ewa Adamska",
  email: "ewa@northwind.example",
  comment: null,
  consentText: "I accept this quote.\nI may do it.",
  recordedBy: null,
};
const NOTHING_KNOWN: AnswerDetails = {
  answer: "rejected",
  answeredOn: "2027-03-05",
  name: null,
  email: null,
  comment: null,
  consentText: null,
  recordedBy: null,
};
const LABELS = ["Who", "Day", "Written down by", "Accepted text", "Comment"];

function openCard(answer: AnswerDetails, locale: Locale = "en") {
  open(<AnswerCard answer={answer} />, { locale });
}

function labelsShown(): string[] {
  return LABELS.filter((label) => screen.queryByText(label) !== null);
}

describe("the card with the answer of a customer", () => {
  it("has who accepted, when and what text", () => {
    openCard(ACCEPTED);

    const card = region("Answer of the customer");
    for (const fact of [
      "Accepted",
      "Mar 5, 2027",
      "Ewa Adamska",
      "ewa@northwind.example",
      "I accept this quote. I may do it.",
    ]) {
      expect(card).toHaveTextContent(fact);
    }
    expect(card).not.toHaveTextContent("Rejected");
    expect(labelsShown()).toEqual(["Who", "Day", "Accepted text"]);
  });

  it("has only the answer and the day when nothing else is known", () => {
    openCard(NOTHING_KNOWN);

    const card = region("Answer of the customer");
    expect(card).toHaveTextContent("Rejected");
    expect(card).toHaveTextContent("Mar 5, 2027");
    expect(card).not.toHaveTextContent(/null|undefined|Accepted/);
    expect(labelsShown()).toEqual(["Day"]);
  });

  it("has the comment and who wrote the answer down", () => {
    openCard({
      ...NOTHING_KNOWN,
      comment: "Too expensive",
      recordedBy: "Marta Nowak",
    });

    const card = region("Answer of the customer");
    expect(card).toHaveTextContent("Too expensive");
    expect(card).toHaveTextContent("Marta Nowak");
    expect(labelsShown()).toEqual(["Day", "Written down by", "Comment"]);
  });

  it.each<[string, Partial<AnswerDetails>]>([
    ["a name", { name: "Ewa Adamska" }],
    ["an email", { email: "ewa@northwind.example" }],
  ])("has who answered with only %s", (_name, known) => {
    openCard({ ...NOTHING_KNOWN, ...known });

    expect(labelsShown()).toEqual(["Who", "Day"]);
    expect(region("Answer of the customer")).not.toHaveTextContent(/null/);
  });

  it("is in Polish for a Polish reader", () => {
    openCard(ACCEPTED, "pl");

    const card = region("Odpowiedź klienta");
    for (const fact of ["Akceptacja", "5 mar 2027", "Zaakceptowana treść"]) {
      expect(card).toHaveTextContent(fact);
    }
  });

  it("shows HTML in a comment, a name and a text as text", () => {
    openCard({
      ...ACCEPTED,
      name: "<b>Ewa</b>",
      comment: "<script>alert(1)</script>",
      consentText: '<img src="x" onerror="alert(1)">',
    });

    const card = region("Answer of the customer");
    for (const text of [
      "<b>Ewa</b>",
      "<script>alert(1)</script>",
      '<img src="x" onerror="alert(1)">',
    ]) {
      expect(card).toHaveTextContent(text);
    }
    expect(card.querySelector("script, img, b")).toBeNull();
  });
});
