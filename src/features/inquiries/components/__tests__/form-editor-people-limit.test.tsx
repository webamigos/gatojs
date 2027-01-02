import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/create-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.createForm,
);
vi.mock(
  "../../services/commands/update-form-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.updateForm,
);

import { FormEditor } from "../form-editor";
import {
  button,
  combobox,
  commands,
  OLGA_ID,
  open,
  prepareBrowser,
  resetInquiriesUi,
  WEBSITE,
  type Locale,
} from "./inquiries-ui-fixture";

const PEOPLE = Array.from({ length: 51 }, (_, index) => ({
  value: `0190a000-0000-7000-8000-0000000005${String(index).padStart(2, "0")}`,
  label: `Person ${index}`,
}));

const show = (locale: Locale = "en") =>
  open(
    <FormEditor
      form={{ ...WEBSITE, notifiedUserIds: PEOPLE.map(({ value }) => value) }}
      members={PEOPLE}
      currentUserId={OLGA_ID}
    />,
    { locale },
  );

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("a form with 51 people who get a mail", () => {
  it.each([
    ["en", "Save", /^Who gets a mail/, "Choose at most 50 people"],
    ["pl", "Zapisz", /^Kto dostaje mail/, "Wybierz najwyżej 50 osób"],
  ] as const)(
    "is not sent, and says in %s next to the field why",
    async (locale, save, field, problem) => {
      const user = show(locale);
      expect(screen.queryByText(problem)).toBeNull();

      await user.click(button(save));

      expect(combobox(field)).toBeInvalid();
      expect(combobox(field)).toHaveAccessibleDescription(problem);
      expect(commands.updateForm).not.toHaveBeenCalled();
    },
  );

  it("is saved after one of them is removed", async () => {
    const user = show();
    await user.click(button("Save"));

    await user.click(button("Remove: Person 50"));
    await user.click(button("Save"));

    await waitFor(() => expect(commands.updateForm).toHaveBeenCalledOnce());
    expect(screen.queryByText("Choose at most 50 people")).toBeNull();
    expect(commands.updateForm.mock.calls[0]?.[0]).toHaveProperty(
      "notifiedUserIds.length",
      50,
    );
  });
});
