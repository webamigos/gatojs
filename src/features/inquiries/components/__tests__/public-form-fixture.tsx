import { screen } from "@testing-library/react";
import type { PublicForm } from "../../contracts/form.types";
import { PublicInquiryForm } from "../public-inquiry-form";
import {
  ADDRESS,
  button,
  commands,
  openWithRefresh,
  PUBLIC_FORM,
  textbox,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";

export const SEND = "Send the inquiry";
export const THANKS = "Thank you. Your inquiry was sent";
export const CONSENT_PROBLEM = "Tick the consent";

export const server = { form: PUBLIC_FORM };

export function openForm(
  changes: Partial<PublicForm> = {},
  options: AppOptions = {},
): User {
  server.form = { ...PUBLIC_FORM, ...changes };
  return openWithRefresh(
    () => <PublicInquiryForm address={ADDRESS} form={server.form} />,
    options,
  );
}

export const consent = () => screen.getByRole("checkbox");

export async function fill(user: User): Promise<void> {
  await user.type(textbox(/^Email/), "anna@example.com");
  await user.type(textbox(/^Message/), "Ten desks");
}

export async function send(user: User): Promise<void> {
  await user.click(button(SEND));
}

export async function fillAndSend(user: User): Promise<void> {
  await fill(user);
  await user.click(consent());
  await send(user);
}

export function sentInputs(): Record<string, unknown>[] {
  return commands.submitInquiry.mock.calls.map(([, input]) => input);
}
