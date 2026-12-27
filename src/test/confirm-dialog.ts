import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";

export function findQuestion(question: string): Promise<HTMLElement> {
  return screen.findByRole("alertdialog", { name: question });
}

export async function answerQuestion(
  question: string,
  button: string,
): Promise<void> {
  const user = userEvent.setup();
  const dialog = await findQuestion(question);
  await user.click(within(dialog).getByRole("button", { name: button }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}
