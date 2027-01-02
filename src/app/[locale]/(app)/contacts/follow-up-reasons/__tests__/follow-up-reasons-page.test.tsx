import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", async () => ({
  toast: (
    await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
  ).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).routing,
);
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("../../companies/__tests__/companies-pages-fixture"))
    .session,
}));
vi.mock(
  "@/features/contacts/services/queries/list-follow-up-reasons-query",
  async () => ({
    listFollowUpReasonsQuery: (
      await import("../../companies/__tests__/companies-pages-fixture")
    ).queries.reasons,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/save-follow-up-reason-command",
  async () => ({
    saveFollowUpReasonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.saveReason,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/add-follow-up-reasons-command",
  async () => ({
    addFollowUpReasonsCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.addReasons,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/delete-follow-up-reason-command",
  async () => ({
    deleteFollowUpReasonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.deleteReason,
  }),
);

import {
  NO_ANSWER_ID,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import {
  NOT_FOUND,
  queries,
  session,
  showPage,
  signInAs,
  signOut,
} from "../../companies/__tests__/companies-pages-fixture";
import FollowUpReasonsPage from "../page";

const page = (locale: Locale = "en") =>
  FollowUpReasonsPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.reasons
    .mockReset()
    .mockResolvedValue([
      { id: NO_ANSWER_ID, name: "No answer", isUsed: false },
    ]);
});

describe("/contacts/follow-up-reasons", () => {
  it.each([
    ["en", "Reasons of follow-ups", "Follow-ups"],
    ["pl", "Powody powrotów", "Powroty"],
  ] as const)(
    "in %s has the heading %s, a way back to %s and the reasons",
    async (locale, title, list) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: list })).toHaveAttribute(
        "href",
        "/contacts/follow-ups",
      );
      expect(screen.getByText("No answer")).toBeInTheDocument();
    },
  );

  it.each([
    ["owner", 3],
    ["organizer", 3],
    ["assistant", 0],
    ["reader", 0],
  ] as const)("gives the %s this many buttons: %i", async (person, count) => {
    signInAs(person);

    showPage(await page());

    expect(screen.getByText("No answer")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(count);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.reasons).not.toHaveBeenCalled();
  });

  it("does not exist for a person without a role in the organization", async () => {
    const context = await session.resolveOrgContext();
    session.resolveOrgContext.mockResolvedValue({
      ...context,
      orgRole: null as never,
    });

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(queries.reasons).not.toHaveBeenCalled();
  });
});
