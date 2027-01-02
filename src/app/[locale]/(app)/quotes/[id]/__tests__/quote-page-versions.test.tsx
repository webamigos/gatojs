import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../__tests__/quotes-pages-fixture")).session,
}));
vi.mock(
  "@/features/quotes/services/queries/get-quote-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.quote,
);
vi.mock(
  "@/features/quotes/services/queries/get-status-changes-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.changes,
);
vi.mock(
  "@/features/quotes/services/queries/get-margins-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.margins,
);
vi.mock(
  "@/features/quotes/services/queries/get-answer-query",
  async () =>
    (await import("../../__tests__/quotes-pages-fixture")).queryFiles.answer,
);
vi.mock(
  "@/features/quotes/services/commands/record-answer-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.recordAnswer,
);
vi.mock("@/features/workflows/components/status-history", () => ({
  StatusHistory: ({ recordId }: { recordId: string }) => (
    <p>History of {recordId}</p>
  ),
}));
vi.mock("@/features/share-links/components/share-link-list", () => ({
  ShareLinkList: ({ target, targetId }: Record<string, string>) => (
    <p>
      Links to {target} {targetId}
    </p>
  ),
}));
vi.mock(
  "@/features/quotes/services/commands/create-version-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createVersion,
);
vi.mock(
  "@/features/quotes/services/commands/send-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.sendQuote,
);
vi.mock(
  "@/features/quotes/services/commands/create-link-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.createLink,
);
vi.mock(
  "@/features/quotes/services/commands/close-links-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.closeLinks,
);
vi.mock(
  "@/features/quotes/services/commands/change-status-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.changeStatus,
);
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/quotes/components/__tests__/quotes-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .routing,
);
vi.mock(
  "@/features/quotes/services/commands/archive-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.archiveQuote,
);
vi.mock(
  "@/features/quotes/services/commands/restore-quote-command",
  async () =>
    (await import("@/features/quotes/components/__tests__/quotes-ui-fixture"))
      .commandFiles.restoreQuote,
);

import {
  FIRST_OF_TWO,
  inStatus,
  TWO_VERSIONS,
} from "@/features/quotes/components/__tests__/quote-data";
import {
  prepareBrowser,
  QUOTE_ID,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import type { QuoteDetails } from "@/features/quotes/contracts/quote.types";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
} from "../../__tests__/quotes-pages-fixture";
import QuotePage from "../page";

const MAKE = "Make a new version";
const ARCHIVED_AT = new Date("2027-03-01T03:30:00.000Z");
const REJECTED = { ...inStatus("rejected"), canHaveNewVersion: true };

const page = (version?: string | string[]) =>
  QuotePage({
    params: Promise.resolve({ locale: "en", id: QUOTE_ID }),
    searchParams: Promise.resolve({ version }),
  });

async function show(quote: QuoteDetails, version?: string) {
  queries.quote.mockResolvedValue(quote);
  showPage(await page(version));
}

const title = () => screen.getByRole("heading", { level: 1 });
const hasButton = (name: string) =>
  screen.queryByRole("button", { name }) !== null;
const hasLink = (name: string) => screen.queryByRole("link", { name }) !== null;

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/quotes/<id>?version=", () => {
  it("asks every query for the same version, and has its history and number", async () => {
    await show(FIRST_OF_TWO, "1");

    for (const name of ["quote", "changes", "answer", "margins"] as const) {
      expect(queries[name].mock.calls).toEqual([
        ["0190a000-0000-7000-8000-000000000001", 1],
      ]);
    }
    expect(title()).toHaveTextContent(/Version 1\s*Sent$/);
    expect(
      screen.getByText("History of 0190a000-0000-7000-8000-000000000100"),
    ).toBeInTheDocument();
  });

  it.each([["abc"], ["0"], ["-1"], ["1.5"], [""], [["1", "2"]]])(
    "%j does not exist, and nothing is read",
    async (version) => {
      await expect(page(version)).rejects.toMatchObject(NOT_FOUND);
      expect(readQueries()).toEqual([]);
    },
  );

  it("a number that the quote does not have does not exist", async () => {
    queries.quote.mockResolvedValue(null);

    await expect(page("9")).rejects.toMatchObject(NOT_FOUND);
  });
});

describe("the versions on /quotes/<id>", () => {
  it("are a card, and the number is next to the title, only when there are more than one", async () => {
    await show(TWO_VERSIONS);

    expect(screen.getByRole("region", { name: "Versions" })).toBeVisible();
    expect(title()).toHaveTextContent(/^Quote Q\/1\/2027\s*Version 2\s*Draft$/);
  });

  it("have no card and no number when there is one", async () => {
    await show(REJECTED);

    expect(screen.queryByRole("region", { name: "Versions" })).toBeNull();
    expect(title()).not.toHaveTextContent("Version");
  });
});

describe("the button for a new version on /quotes/<id>", () => {
  it.each([
    ["owner", true],
    ["seller", true],
    ["reader", false],
    ["sender", false],
    ["manager", false],
  ] as const)("is there for the %s: %s", async (person, isThere) => {
    signInAs(person);

    await show(REJECTED);

    expect(hasButton(MAKE)).toBe(isThere);
  });

  it("is not there when the quote cannot have one", async () => {
    await show({ ...REJECTED, canHaveNewVersion: false });
    expect(hasButton(MAKE)).toBe(false);
  });

  it("is not there for an archived quote", async () => {
    await show({ ...REJECTED, archivedAt: ARCHIVED_AT });
    expect(hasButton(MAKE)).toBe(false);
  });

  it("is not there on a version that is not the latest", async () => {
    await show({ ...FIRST_OF_TWO, canHaveNewVersion: true }, "1");
    expect(hasButton(MAKE)).toBe(false);
  });
});

describe("what /quotes/<id> offers for one of two versions", () => {
  it("changes the current draft, and does not archive while the older one is sent", async () => {
    await show(TWO_VERSIONS);

    expect(hasLink("Change")).toBe(true);
    expect(hasButton("Archive: Q/1/2027")).toBe(false);
  });

  it("does not change an older version", async () => {
    await show(FIRST_OF_TWO, "1");
    expect(hasLink("Change")).toBe(false);
  });

  it("does not change a draft after the older version was accepted", async () => {
    await show({ ...TWO_VERSIONS, currentVersionNumber: 1 }, "2");
    expect(hasLink("Change")).toBe(false);
  });

  it("archives when no version waits for anything", async () => {
    await show({
      ...TWO_VERSIONS,
      versions: TWO_VERSIONS.versions.map((version) => ({
        ...version,
        status: "expired",
      })),
    });
    expect(hasButton("Archive: Q/1/2027")).toBe(true);
  });

  it("has the links only of a version that was sent", async () => {
    await show(FIRST_OF_TWO, "1");
    expect(
      screen.getByText(
        "Links to quotes.version 0190a000-0000-7000-8000-000000000100",
      ),
    ).toBeInTheDocument();
  });

  it("has no links for a draft after a sent version", async () => {
    await show(TWO_VERSIONS);
    expect(screen.queryByText(/^Links to/)).toBeNull();
  });
});
