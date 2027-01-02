import { screen } from "@testing-library/react";
import { AnswerForm } from "../answer-form";
import {
  button,
  open,
  radio,
  textbox,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

export const TOKEN = "AZCgAAAAcACAAAAAAAAACg-token";
export const CONSENT = "I accept this quote.\nI may do it for the company.";
export const ACCEPT = "Accept the quote";
export const REJECT = "Reject the quote";

export const ACCEPTED_INPUT = {
  token: TOKEN,
  locale: "en",
  answer: "accepted",
  firstName: "Ewa",
  lastName: "Adamska",
  email: "ewa@northwind.example",
  consent: true,
};

export function openForm(options: AppOptions = {}): User {
  return open(<AnswerForm token={TOKEN} consentText={CONSENT} />, options);
}

export async function fillAcceptance(user: User): Promise<void> {
  await user.click(radio(ACCEPT));
  await user.type(textbox(/^First name/), "Ewa");
  await user.type(textbox(/^Last name/), "Adamska");
  await user.type(textbox(/^Email/), "ewa@northwind.example");
  await user.click(screen.getByRole("checkbox"));
}

export async function sendAcceptance(user: User): Promise<void> {
  await fillAcceptance(user);
  await user.click(button(ACCEPT));
}

export async function sendRejection(user: User): Promise<void> {
  await user.click(radio(REJECT));
  await user.type(textbox(/^Comment/), "Too expensive");
  await user.click(button(REJECT));
}
