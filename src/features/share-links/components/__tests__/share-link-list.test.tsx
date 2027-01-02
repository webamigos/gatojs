import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { world } = vi.hoisted(() => ({
  world: {
    modules: [] as object[],
    targets: [] as unknown[],
    links: [] as unknown[],
    orgRole: "admin",
  },
}));

vi.mock(
  "next-intl/server",
  async () => (await import("./links-ui-fixture")).intlServer,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./links-ui-fixture")).routing,
);
vi.mock("sonner", async () => (await import("./links-ui-fixture")).sonner);
vi.mock("@/modules.data.generated", () => ({ modules: world.modules }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  env: { MULTI_ORG: false },
  get moduleShareTargets() {
    return world.targets;
  },
}));
vi.mock("@/shared/lib/auth/org-context", () => ({
  NoOrganizationError: class extends Error {},
  getOrgContext: async () => ({
    userId: "user-paula",
    organizationId: "0190a000-0000-7000-8000-00000000a001",
    orgRole: world.orgRole,
    memberRole: world.orgRole,
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
  }),
}));
vi.mock("../../services/commands/revoke-share-link", () => ({
  revokeShareLink: vi.fn(),
}));
vi.mock("../../services/queries/list-share-links-query", async () => {
  const { DomainError } = await import("@/shared/utils/error-handling");
  return {
    listShareLinks: async (record: { target: string; targetId: string }) => {
      if (world.orgRole === "member") {
        throw new DomainError("core.denied", { code: "core.denied" });
      }
      return record.target === "quotes.version" &&
        record.targetId === "version-1"
        ? world.links
        : [];
    },
  };
});

import { quoteTarget, targetsOf } from "../../__tests__/share-links-fixture";
import type { ShareLinkRow } from "../../contracts/share-link.types";
import { ShareLinkList } from "../share-link-list";
import { inLinksApp, LINK_ID, page } from "./links-ui-fixture";

const CLOSE = /^Close the link: \S/;
const MAIL_NOTE = "A mail program can open a link on its own.";

const SHARE_LINKS = { key: "share-links", nav: [], routePrefixes: [] };
const QUOTES = {
  key: "quotes",
  nav: [],
  routePrefixes: [],
  permissions: {
    "quotes.send": { defaultRoles: ["owner", "admin"], labelKey: "send" },
  },
};

function row(overrides: Partial<ShareLinkRow> = {}): ShareLinkRow {
  return {
    id: LINK_ID,
    state: "active",
    createdAt: new Date("2027-02-20T08:05:00.000Z"),
    createdByName: "Anna Nowak",
    expiresAt: new Date("2027-04-01T22:30:00.000Z"),
    revokedAt: null,
    openings: 0,
    lastOpenedAt: null,
    ...overrides,
  };
}

async function show(...links: ShareLinkRow[]) {
  world.links = links;
  const list = await ShareLinkList({
    target: "quotes.version",
    targetId: "version-1",
  });
  return render(inLinksApp(<div data-testid="part">{list}</div>));
}

const part = () => screen.getByTestId("part");

beforeEach(() => {
  page.locale = "en";
  world.orgRole = "admin";
  world.targets = [targetsOf("quotes", quoteTarget)];
  world.modules.splice(0, world.modules.length, SHARE_LINKS, QUOTES);
});

describe("the links on the page of a record", () => {
  it("are not shown to a person without the permission", async () => {
    world.orgRole = "member";
    await show(row());

    expect(part()).toBeEmptyDOMElement();
  });

  it("are not shown while the module is off", async () => {
    world.modules.splice(0, world.modules.length, QUOTES);
    await show(row());

    expect(part()).toBeEmptyDOMElement();
  });

  it.each([
    ["en", "Public links", "No link yet.", MAIL_NOTE],
    [
      "pl",
      "Linki publiczne",
      "Nie ma jeszcze linku.",
      "Program pocztowy może sam otworzyć link.",
    ],
  ] as const)(
    "say in %s that there is none, without the note",
    async (locale, title, none, note) => {
      page.locale = locale;
      await show();

      expect(part()).toHaveTextContent(title);
      expect(part()).toHaveTextContent(none);
      expect(part()).not.toHaveTextContent(note);
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );

  it("have one note about mail programs under them", async () => {
    await show(
      row(),
      row({ id: "0190a000-0000-7000-8000-00000000b002", state: "expired" }),
    );

    expect(screen.getAllByText(MAIL_NOTE)).toHaveLength(1);
    expect(part()).not.toHaveTextContent("No link yet.");
  });
});

describe("a link in the list", () => {
  it("that works has its start, author and end in the time of the organization", async () => {
    await show(row());

    expect(part()).toHaveTextContent("Made on 2/20/27, 9:05 AM by Anna Nowak");
    expect(part()).toHaveTextContent("Works until 4/2/27, 12:30 AM");
    expect(part()).not.toHaveTextContent(/Ended on|Closed on/);
    expect(screen.getByRole("button", { name: CLOSE })).toBeEnabled();
  });

  it("made by a person who is gone has no name", async () => {
    await show(row({ createdByName: null }));

    expect(part()).toHaveTextContent("Made on 2/20/27, 9:05 AM");
    expect(part()).not.toHaveTextContent(/ by |null/);
  });

  it("that ended says when, and cannot be closed", async () => {
    await show(
      row({
        state: "expired",
        expiresAt: new Date("2027-03-01T12:40:00.000Z"),
      }),
    );

    expect(part()).toHaveTextContent("Ended on 3/1/27, 1:40 PM");
    expect(part()).not.toHaveTextContent(/Works until|Closed on/);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("that was closed says when, and cannot be closed again", async () => {
    await show(
      row({
        state: "revoked",
        revokedAt: new Date("2027-03-01T12:40:00.000Z"),
      }),
    );

    expect(part()).toHaveTextContent("Closed on 3/1/27, 1:40 PM");
    expect(part()).not.toHaveTextContent(/Works until|Ended on/);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    ["en", 0, "Not opened yet"],
    ["en", 1, "Opened once, on 3/1/27, 1:40 PM"],
    ["en", 3, "Opened 3 times, last on 3/1/27, 1:40 PM"],
    ["pl", 0, "Jeszcze nie otwarto"],
    ["pl", 1, "Otwarto raz, 1.03.2027, 13:40"],
    ["pl", 3, "Otwarto 3 razy, ostatnio 1.03.2027, 13:40"],
    ["pl", 5, "Otwarto 5 razy, ostatnio 1.03.2027, 13:40"],
  ] as const)(
    "says in %s after %i openings: %s",
    async (locale, openings, text) => {
      page.locale = locale;
      await show(
        row({
          openings,
          lastOpenedAt:
            openings === 0 ? null : new Date("2027-03-01T12:40:00.000Z"),
        }),
      );

      expect(part()).toHaveTextContent(text);
    },
  );

  it("says in Polish when it was made, how long it works and how to close it", async () => {
    page.locale = "pl";
    await show(row());

    expect(part()).toHaveTextContent("Utworzono 20.02.2027, 09:05, Anna Nowak");
    expect(part()).toHaveTextContent("Działa do 2.04.2027, 00:30");
    expect(
      screen.getByRole("button", { name: /^Zamknij link: \S/ }),
    ).toBeVisible();
  });

  it("has a button with another name than the button of the next link", async () => {
    await show(
      row(),
      row({
        id: "0190a000-0000-7000-8000-00000000b002",
        createdAt: new Date("2027-02-21T08:05:00.000Z"),
      }),
    );
    const names = screen
      .getAllByRole("button", { name: CLOSE })
      .map((button) => button.getAttribute("aria-label"));

    expect(names).toHaveLength(2);
    expect(names[0]).not.toBe(names[1]);
  });
});
