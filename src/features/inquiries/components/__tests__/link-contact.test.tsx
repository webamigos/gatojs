import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/link-contact-command",
  async () => (await import("./inquiries-ui-fixture")).commandFiles.linkContact,
);
vi.mock(
  "../../services/commands/create-contact-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.createContact,
);

import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { ContactMatch } from "../../contracts/inquiry.types";
import { LinkContact } from "../link-contact";
import {
  answerLater,
  button,
  commands,
  CONFIRMATION,
  CONNECTION_TEXT,
  open,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";
import { INQUIRY, MATCH, OTHER_COMPANY_ID } from "./inquiry-data";

const MATCHES: ContactMatch[] = [
  MATCH,
  { ...MATCH, company: { id: OTHER_COMPANY_ID, name: "Fabrikam" } },
  {
    personId: "0190a000-0000-7000-8000-000000000402",
    personName: "Ewa Adamska",
    company: null,
  },
];

const show = (options?: AppOptions): User =>
  open(<LinkContact inquiry={INQUIRY} matches={MATCHES} />, options);

const sent = () => commands.linkContact.mock.calls.map(([input]) => input);

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("people in contacts with the email of the sender", () => {
  it("are listed once for each of their companies, in the order from the server", () => {
    show();

    expect(screen.getByText("Contacts with the same email:")).toBeVisible();
    expect(screen.getAllByRole("button", { name: /^Link: / })).toEqual([
      button("Link: Anna Zielińska, Contoso"),
      button("Link: Anna Zielińska, Fabrikam"),
      button("Link: Ewa Adamska"),
    ]);
  });

  it("are no list at all when nobody has this email", () => {
    open(<LinkContact inquiry={INQUIRY} matches={[]} />);

    expect(
      screen.getByText("This person is not in contacts yet."),
    ).toBeVisible();
    expect(screen.queryByText("Contacts with the same email:")).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(button("Add to contacts")).toBeEnabled();
  });

  it("are listed in Polish", () => {
    show({ locale: "pl" });

    expect(
      screen.getByText("Kontakty z tym samym adresem e-mail:"),
    ).toBeVisible();
    expect(button("Połącz: Ewa Adamska")).toBeEnabled();
    expect(button("Dodaj do kontaktów")).toBeEnabled();
  });

  it.each([
    [
      "Link: Anna Zielińska, Contoso",
      "0190a000-0000-7000-8000-000000000401",
      "0190a000-0000-7000-8000-000000000301",
    ],
    [
      "Link: Anna Zielińska, Fabrikam",
      "0190a000-0000-7000-8000-000000000401",
      "0190a000-0000-7000-8000-000000000302",
    ],
    ["Link: Ewa Adamska", "0190a000-0000-7000-8000-000000000402", null],
  ])(
    "are linked with %s together with the company of that row",
    async (name, personId, companyId) => {
      const user = show();

      await user.click(button(name));

      await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      expect(sent()).toEqual([
        {
          id: "0190a000-0000-7000-8000-000000000101",
          personId,
          companyId,
        },
      ]);
      expect(toast.success.mock.calls).toEqual([
        ["Inquiry linked to the contact"],
      ]);
      expect(toast.error).not.toHaveBeenCalled();
      expect(commands.createContact).not.toHaveBeenCalled();
    },
  );

  it("are linked once after a double click", async () => {
    const answer = answerLater(commands.linkContact);
    const user = show();

    await user.dblClick(button("Link: Ewa Adamska"));
    await user.click(button("Link: Ewa Adamska"));

    expect(commands.linkContact).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    expect(commands.linkContact).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "a refusal",
      () =>
        Promise.resolve({
          success: false,
          code: "inquiries.already-linked",
          error: "This inquiry already has a person from contacts",
        }),
      "This inquiry already has a person from contacts",
    ],
    [
      "a lost connection",
      () => Promise.reject(new Error("offline")),
      CONNECTION_TEXT,
    ],
  ])("can be linked again after %s", async (_, answer, text) => {
    commands.linkContact.mockImplementationOnce(answer);
    const user = show();

    await user.click(button("Link: Ewa Adamska"));

    await waitFor(() => expect(toast.error.mock.calls).toEqual([[text]]));
    expect(toast.success).not.toHaveBeenCalled();
    await user.click(button("Link: Ewa Adamska"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("are linked in service mode only after the confirmation", async () => {
    const user = show({ serviceMode: true });
    await user.click(button("Link: Ewa Adamska"));
    await answerQuestion("Service mode", "Cancel");
    expect(commands.linkContact).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(button("Link: Ewa Adamska"));
    expect(await findQuestion("Service mode")).toBeVisible();
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.linkContact).toHaveBeenCalledOnce());
    expect(commands.linkContact.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });
});
