import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { registered } = vi.hoisted(() => ({
  registered: {
    modules: [
      {
        key: "contacts",
        nav: [],
        routePrefixes: ["/contacts"],
        roles: ["owner", "admin", "member"],
        permissions: {
          "contacts.view": {
            defaultRoles: ["owner"],
            labelKey: "permission-view",
          },
          "contacts.edit": {
            defaultRoles: ["owner", "admin", "member"],
            labelKey: "permission-edit",
          },
        },
      },
    ],
  },
}));

vi.mock("next-intl/server", async () => ({
  ...(
    await import("@/app/[locale]/(app)/contacts/companies/__tests__/companies-pages-fixture")
  ).pageIntl,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./contacts-ui-fixture")).routing,
);
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", () => ({
  default: {
    organizationRoles: {
      seller: {
        base: "member",
        permissions: ["contacts.view"],
        label: { en: "Seller" },
      },
    },
  },
}));
vi.mock("@/modules.data.generated", () => registered);
vi.mock("@/shared/lib/auth/org-context", async () => ({
  getOrgContext: (
    await import("@/app/[locale]/(app)/contacts/companies/__tests__/companies-pages-fixture")
  ).session.resolveOrgContext,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(
    await import("@/app/[locale]/(app)/contacts/companies/__tests__/companies-pages-fixture")
  ).session,
}));
vi.mock("../../services/queries/count-follow-ups-query", async () => ({
  countFollowUpsQuery: (
    await import("@/app/[locale]/(app)/contacts/companies/__tests__/companies-pages-fixture")
  ).queries.followUpCounts,
}));

import {
  pageIntl,
  queries,
  session,
  showPage,
  signInAs,
} from "@/app/[locale]/(app)/contacts/companies/__tests__/companies-pages-fixture";
import type { FollowUpCounts } from "../../contracts/follow-up.types";
import { slots } from "../../slots";
import FollowUpsDashboardCard from "../follow-ups-dashboard-card";
import type { Locale } from "./contacts-ui-fixture";

const counts = (
  overdue: number,
  today: number,
  later: number,
): FollowUpCounts => ({
  states: { overdue, today, later },
  reasons: [],
  withoutReason: 0,
});

async function signInWith(role: {
  orgRole: "owner" | "member" | null;
  memberRole: string;
}) {
  signInAs("owner");
  const context = await session.resolveOrgContext();
  session.resolveOrgContext.mockResolvedValue({
    ...context,
    ...role,
    orgRole: role.orgRole as never,
  });
}

async function openCard(locale: Locale = "en") {
  pageIntl.setRequestLocale(locale);
  return showPage(await FollowUpsDashboardCard(), locale);
}

const links = () =>
  screen
    .getAllByRole("link")
    .map((link) => [
      (link.textContent ?? "").replace(/\s*(\d+)$/, " $1"),
      link.getAttribute("href"),
    ]);

beforeEach(() => {
  signInAs("owner");
  queries.followUpCounts.mockReset().mockImplementation(async (input) => {
    const {
      assignee = "mine",
      state,
      reason,
    } = (input ?? {}) as Record<string, unknown>;
    const isMine =
      assignee === "mine" ||
      assignee === "0190a000-0000-7000-8000-0000000000c1";
    return isMine && state === undefined && reason === undefined
      ? counts(2, 1, 9)
      : counts(77, 66, 55);
  });
});

describe("the follow-ups on the dashboard", () => {
  it.each([
    ["en", "Your follow-ups", "Overdue 2", "Today 1", "Open the list"],
    ["pl", "Twoje powroty", "Zaległe 2", "Na dziś 1", "Otwórz listę"],
  ] as const)(
    "have in %s the numbers of the signed-in person and links to the list",
    async (locale, title, overdue, today, list) => {
      await openCard(locale);

      expect(screen.getByText(title)).toBeVisible();
      expect(links()).toEqual([
        [overdue, "/contacts/follow-ups?state=overdue"],
        [today, "/contacts/follow-ups?state=today"],
        [list, "/contacts/follow-ups"],
      ]);
    },
  );

  it("stay when there is nothing to do", async () => {
    queries.followUpCounts.mockResolvedValue(counts(0, 0, 0));

    await openCard();

    expect(links()).toEqual([
      ["Overdue 0", "/contacts/follow-ups?state=overdue"],
      ["Today 0", "/contacts/follow-ups?state=today"],
      ["Open the list", "/contacts/follow-ups"],
    ]);
  });

  it("are there for a role of the organization that may see contacts", async () => {
    await signInWith({ orgRole: "member", memberRole: "seller" });

    await openCard();

    expect(screen.getByText("Your follow-ups")).toBeVisible();
  });

  it.each([
    ["a member without the right to see contacts", "member", "member"],
    ["a person without a role in the organization", null, "member"],
  ] as const)(
    "are not there for %s, and no numbers are read",
    async (_, orgRole, memberRole) => {
      await signInWith({ orgRole, memberRole });

      const { container } = await openCard();

      expect(container.textContent).toBe("");
      expect(screen.queryByRole("link")).toBeNull();
      expect(queries.followUpCounts).not.toHaveBeenCalled();
    },
  );
});

describe("the contribution of contacts to the dashboard", () => {
  it("is this card, and the right decides about it instead of a list of roles", async () => {
    expect(slots).toEqual([
      {
        slot: "dashboard.sections",
        id: "contacts.follow-ups",
        priority: expect.any(Number),
        component: expect.any(Function),
      },
    ]);
    expect((await slots[0]!.component()).default).toBe(FollowUpsDashboardCard);
  });
});
