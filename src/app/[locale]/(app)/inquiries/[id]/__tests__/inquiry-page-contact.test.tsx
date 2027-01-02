import { screen, within } from "@testing-library/react";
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
  Slot: ({
    id,
    context,
    viewer,
  }: {
    id: string;
    context: unknown;
    viewer: unknown;
  }) => (
    <section aria-label={id}>
      <p data-testid="context">{JSON.stringify(context)}</p>
      <p data-testid="viewer">{JSON.stringify(viewer)}</p>
    </section>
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
  prepareBrowser,
  region,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import {
  CONTACT,
  ERASED,
  INQUIRY,
  INQUIRY_ID,
  MATCH,
} from "@/features/inquiries/components/__tests__/inquiry-data";
import {
  queries,
  resetPages,
  showPage,
  signInAs,
} from "../../__tests__/inquiries-pages-fixture";
import InquiryPage from "../page";

const SLOT = "contacts.customer.actions";
const LINKED = { ...INQUIRY, contact: CONTACT };

const page = () =>
  InquiryPage({ params: Promise.resolve({ locale: "en", id: INQUIRY_ID }) });

const shownJson = (name: string): unknown =>
  JSON.parse(screen.getByTestId(name).textContent ?? "");

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("the contact on the page of an inquiry that is not linked", () => {
  it.each(["owner", "seller"] as const)(
    "can be linked or added by the %s, who may edit inquiries and contacts",
    async (person) => {
      signInAs(person);
      queries.matches.mockResolvedValue([MATCH]);

      showPage(await page());

      expect(button("Link: Anna Zielińska, Contoso")).toBeEnabled();
      expect(button("Add to contacts")).toBeEnabled();
      expect(queries.matches.mock.calls).toEqual([["anna@example.com"]]);
    },
  );

  it.each(["reader", "clerk", "visitor", "bookkeeper", "manager"] as const)(
    "is only a sentence for the %s, and nobody from contacts is read",
    async (person) => {
      signInAs(person);
      queries.matches.mockResolvedValue([MATCH]);

      showPage(await page());

      const card = within(region("Contact"));
      expect(
        card.getByText("This person is not in contacts yet."),
      ).toBeVisible();
      expect(card.queryByRole("button")).toBeNull();
      expect(region("Contact")).not.toHaveTextContent("Anna Zielińska");
      expect(queries.matches).not.toHaveBeenCalled();
    },
  );

  it("has nothing that other modules make for a contact", async () => {
    showPage(await page());

    expect(region("Contact")).toBeVisible();
    expect(screen.queryByRole("region", { name: SLOT })).toBeNull();
  });
});

describe("the contact on the page of a linked inquiry", () => {
  it.each(["owner", "bookkeeper", "visitor"] as const)(
    "has links for the %s, who may see contacts",
    async (person) => {
      signInAs(person);
      queries.inquiry.mockResolvedValue(LINKED);

      showPage(await page());

      expect(
        screen.getByRole("link", { name: "Anna Zielińska" }),
      ).toHaveAttribute(
        "href",
        "/contacts/people/0190a000-0000-7000-8000-000000000401",
      );
      expect(screen.getByRole("link", { name: "Contoso" })).toHaveAttribute(
        "href",
        "/contacts/companies/0190a000-0000-7000-8000-000000000301",
      );
    },
  );

  it.each(["reader", "clerk"] as const)(
    "has only names for the %s, who may not see contacts",
    async (person) => {
      signInAs(person);
      queries.inquiry.mockResolvedValue(LINKED);

      showPage(await page());

      expect(region("Contact")).toHaveTextContent("Anna Zielińska");
      expect(region("Contact")).toHaveTextContent("Contoso");
      expect(within(region("Contact")).queryByRole("link")).toBeNull();
    },
  );

  it("is not searched and cannot be added again", async () => {
    queries.inquiry.mockResolvedValue(LINKED);

    showPage(await page());

    expect(region("Contact")).toHaveTextContent("Anna Zielińska");
    expect(
      screen.queryByRole("button", { name: "Add to contacts" }),
    ).toBeNull();
    expect(queries.matches).not.toHaveBeenCalled();
  });

  it("gives other modules the person and the company, and who is looking", async () => {
    signInAs("seller");
    queries.inquiry.mockResolvedValue(LINKED);

    showPage(await page());

    expect(region(SLOT)).toBeVisible();
    expect(shownJson("context")).toEqual({
      personId: "0190a000-0000-7000-8000-000000000401",
      companyId: "0190a000-0000-7000-8000-000000000301",
    });
    expect(shownJson("viewer")).toEqual({
      userRole: "user",
      orgRole: "member",
      memberRole: "seller",
      multiOrg: true,
    });
  });

  it("gives other modules no company for a private person", async () => {
    queries.inquiry.mockResolvedValue({
      ...INQUIRY,
      contact: { ...CONTACT, company: null },
    });

    showPage(await page());

    expect(shownJson("context")).toEqual({
      personId: "0190a000-0000-7000-8000-000000000401",
      companyId: null,
    });
  });
});

describe("the page of an inquiry after the personal data was removed", () => {
  beforeEach(() => {
    queries.inquiry.mockResolvedValue(ERASED);
    queries.changes.mockResolvedValue([]);
  });

  it("says so in the title and has nobody to write to", async () => {
    const { container } = showPage(await page());

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /^Personal data removed\s*Done$/,
      }),
    ).toBeVisible();
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container).not.toHaveTextContent("null");
  });

  it("offers nothing for the contact and searches nobody", async () => {
    showPage(await page());

    expect(region("Contact")).toBeVisible();
    expect(screen.queryByRole("region", { name: SLOT })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add to contacts" }),
    ).toBeNull();
    expect(queries.matches).not.toHaveBeenCalled();
  });

  it("keeps how it ended and when it came", async () => {
    const { container } = showPage(await page());

    expect(container).toHaveTextContent("Answered");
    expect(container).toHaveTextContent("2/28/27, 10:30 PM");
  });
});
