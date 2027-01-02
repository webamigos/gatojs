import { fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/save-note-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.saveNote,
);

import { NoteForm } from "../note-form";
import {
  answerLater,
  commands,
  formOf,
  open,
  resetInquiriesUi,
  textbox,
  toast,
} from "./inquiries-ui-fixture";
import { INQUIRY_ID } from "./inquiry-data";

function showForm(): HTMLFormElement {
  open(<NoteForm inquiryId={INQUIRY_ID} note="Call after 10" />);
  return formOf(textbox(/^Note/));
}

beforeEach(resetInquiriesUi);

describe("submitting the note of an inquiry", () => {
  it("does not load the page again", async () => {
    const isLeftToBrowser = fireEvent.submit(showForm());

    expect(isLeftToBrowser).toBe(false);
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("sends nothing and does not load the page while the note is being saved", async () => {
    const answer = answerLater(commands.saveNote);
    const form = showForm();
    fireEvent.submit(form);
    await waitFor(() => expect(commands.saveNote).toHaveBeenCalledOnce());

    const isLeftToBrowser = fireEvent.submit(form);

    expect(isLeftToBrowser).toBe(false);
    await answer({ success: true });
    expect(commands.saveNote).toHaveBeenCalledOnce();
  });

  it("works again after the note is saved", async () => {
    const answer = answerLater(commands.saveNote);
    const form = showForm();
    fireEvent.submit(form);
    await answer({ success: true });

    fireEvent.submit(form);

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(commands.saveNote).toHaveBeenCalledTimes(2);
  });
});
