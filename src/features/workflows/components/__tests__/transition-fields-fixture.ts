import { screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect } from "vitest";
import type { TransitionView } from "../../contracts/status-view.types";
import { choose, RECORD_ID } from "./transition-actions-fixture";

export type User = ReturnType<typeof userEvent.setup>;

type Field = NonNullable<TransitionView["fields"]>[number];

export type Dialog = ReturnType<typeof within>;

export const PAID_ON: Field = {
  name: "paidOn",
  label: "Payment date",
  kind: "date",
  required: true,
};

export const METHOD: Field = {
  name: "method",
  label: "Method",
  kind: "choice",
  required: true,
  options: [
    { value: "transfer", label: "Transfer" },
    { value: "card", label: "Card" },
  ],
};

export const NOTE: Field = {
  name: "note",
  label: "Note",
  kind: "multiline",
  required: false,
  maxLength: 500,
};

export const MARK_PAID: TransitionView = {
  name: "mark-paid",
  to: "paid",
  label: "Mark as paid",
  reason: null,
  destructive: false,
  fields: [PAID_ON, METHOD, NOTE],
};

export const PAY_INPUT = {
  recordId: RECORD_ID,
  transition: "mark-paid",
  from: "approved",
};

export function withFields(...fields: Field[]): TransitionView {
  return { ...MARK_PAID, fields };
}

// WHY: a checkbox of the components has a second, hidden input with the same label.
export function control(dialog: Dialog, label: string): HTMLElement {
  const [field, ...others] = dialog
    .getAllByLabelText(new RegExp(`^${label}`))
    .filter((element: HTMLElement) => !element.matches("[aria-hidden='true']"));
  expect(others).toEqual([]);
  if (field === undefined) {
    throw new Error(`${label} has no field that a person can use`);
  }
  return field;
}

export async function openPayment(user: User): Promise<Dialog> {
  await choose(user, "Mark as paid");
  return within(await screen.findByRole("dialog", { name: "Mark as paid" }));
}

export async function confirm(user: User, dialog: Dialog): Promise<void> {
  await user.click(dialog.getByRole("button", { name: "Mark as paid" }));
}

// WHY: the tests do not decide between a native select and the one of the components.
export async function pick(
  user: User,
  dialog: Dialog,
  label: string,
  option: string,
): Promise<void> {
  const box = control(dialog, label);
  if (box instanceof HTMLSelectElement) {
    await user.selectOptions(box, option);
    return;
  }
  await user.click(box);
  await user.click(await screen.findByRole("option", { name: option }));
}

export function shownChoice(dialog: Dialog, label: string): string | null {
  const box = control(dialog, label);
  return box instanceof HTMLSelectElement
    ? (box.selectedOptions[0]?.textContent ?? null)
    : (box.textContent?.replace("▼", "") ?? null);
}

export async function fillPayment(user: User, dialog: Dialog): Promise<void> {
  await user.type(control(dialog, "Payment date"), "2027-03-05");
  await pick(user, dialog, "Method", "Transfer");
}

export async function expectError(
  field: HTMLElement,
  message: string,
): Promise<void> {
  await waitFor(() => expect(field).toHaveAttribute("aria-invalid", "true"));
  expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
}
