import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/inquiries-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  ...(
    await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
  ).navigation,
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/inquiries-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/inquiries-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/inquiries-pages-fixture")).session,
}));
vi.mock(
  "@/features/inquiries/services/queries/get-inquiry-query",
  async () =>
    (await import("../../__tests__/inquiries-pages-fixture")).queryFiles
      .inquiry,
);
vi.mock(
  "@/features/inquiries/services/queries/get-status-changes-query",
  async () =>
    (await import("../../__tests__/inquiries-pages-fixture")).queryFiles
      .changes,
);
vi.mock(
  "@/features/inquiries/services/queries/list-members-query",
  async () =>
    (await import("../../__tests__/inquiries-pages-fixture")).queryFiles
      .members,
);
vi.mock(
  "@/features/inquiries/services/queries/list-contact-matches-query",
  async () =>
    (await import("../../__tests__/inquiries-pages-fixture")).queryFiles
      .matches,
);
vi.mock("@/shared/components/slot", () => ({
  Slot: ({ id, context }: { id: string; context: unknown }) => (
    <section aria-label={id}>{JSON.stringify(context)}</section>
  ),
}));
vi.mock("@/features/workflows/components/status-history", () => ({
  StatusHistory: ({ recordId }: { recordId: string }) => (
    <p>History of {recordId}</p>
  ),
}));
vi.mock(
  "sonner",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).sonner,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).routing,
);
vi.mock(
  "@/features/inquiries/services/commands/change-status-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.changeStatus,
);
vi.mock(
  "@/features/inquiries/services/commands/assign-inquiry-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.assignInquiry,
);
vi.mock(
  "@/features/inquiries/services/commands/save-note-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.saveNote,
);
vi.mock(
  "@/features/inquiries/services/commands/link-contact-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.linkContact,
);
vi.mock(
  "@/features/inquiries/services/commands/create-contact-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.createContact,
);

import {
  button,
  combobox,
  commands,
  prepareBrowser,
  region,
  textbox,
  type Locale,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import {
  INQUIRY,
  INQUIRY_ID,
} from "@/features/inquiries/components/__tests__/inquiry-data";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "../../__tests__/inquiries-pages-fixture";
import InquiryPage from "../page";

const page = (locale: Locale = "en") =>
  InquiryPage({ params: Promise.resolve({ locale, id: INQUIRY_ID }) });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/inquiries/<id>", () => {
  it.each([
    ["en", /^Anna Kowalska\s*New$/, "Inquiries", "2/28/27, 10:30 PM"],
    ["pl", /^Anna Kowalska\s*Nowe$/, "Zapytania", "28.02.2027, 22:30"],
  ] as const)(
    "has in %s the sender, the status, a way back and the time in the zone of the organization",
    async (locale, title, back, receivedAt) => {
      const { container } = showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/inquiries",
      );
      expect(container).toHaveTextContent(receivedAt);
      expect(queries.inquiry.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000101"],
      ]);
    },
  );

  it("has what the sender wrote and the history of this inquiry", async () => {
    showPage(await page());

    expect(region("Inquiry")).toHaveTextContent(
      "I need <b>ten</b> copper cables",
    );
    expect(region("History")).toHaveTextContent(
      "History of 0190a000-0000-7000-8000-000000000101",
    );
  });

  it("says how a finished inquiry ended", async () => {
    queries.inquiry.mockResolvedValue({
      ...INQUIRY,
      status: "done",
      result: "not-for-us",
    });

    const { container } = showPage(await page());

    expect(container).toHaveTextContent("Not for us");
  });

  it("does not exist when the query finds no inquiry", async () => {
    queries.inquiry.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("does not exist for a person who may not see inquiries", async () => {
    signInAs("stranger");

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(readQueries()).toEqual([]);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });

  it.each(["owner", "clerk"] as const)(
    "has the fields and the menu for the %s, who may edit",
    async (person) => {
      signInAs(person);

      showPage(await page());

      expect(combobox(/^In charge/)).toHaveValue("Marta Nowak");
      expect(textbox(/^Note/)).toHaveValue("Call after 10");
      expect(button("Change status: Anna Kowalska")).toBeEnabled();
      expect(queries.changes.mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000101"],
      ]);
    },
  );

  it.each(["reader", "manager"] as const)(
    "has only text for the %s, who may not edit",
    async (person) => {
      signInAs(person);
      queries.changes.mockResolvedValue([]);

      showPage(await page());

      expect(region("Work on the inquiry")).toHaveTextContent("Marta Nowak");
      expect(region("Work on the inquiry")).toHaveTextContent("Call after 10");
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("changes the status of this inquiry", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(button("Change status: Anna Kowalska"));
    await user.click(await screen.findByRole("menuitem", { name: "Start" }));

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000101",
      transition: "start",
      from: "new",
    });
  });
});
