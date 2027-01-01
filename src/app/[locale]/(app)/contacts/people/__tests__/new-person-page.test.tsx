import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  "@/features/contacts/services/commands/create-person-command",
  async () => ({
    createPersonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.createPerson,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/update-person-command",
  async () => ({
    updatePersonCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.updatePerson,
  }),
);

import {
  ANNA_ID,
  commands,
  navigate,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import {
  NOT_FOUND,
  showPage,
  signInAs,
  signOut,
} from "../../companies/__tests__/companies-pages-fixture";
import NewPersonPage from "../new/page";

const page = (locale: Locale = "en") =>
  NewPersonPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
});

describe("/contacts/people/new", () => {
  it.each([
    ["en", "New person", "People", "First name"],
    ["pl", "Nowa osoba", "Osoby", "Imię"],
  ] as const)(
    "in %s has the heading %s, a way back to %s and an empty form",
    async (locale, title, list, field) => {
      showPage(await page(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: list })).toHaveAttribute(
        "href",
        "/contacts/people",
      );
      expect(screen.getByRole("textbox", { name: field })).toHaveValue("");
    },
  );

  it("lets a custom role with the permission add a person", async () => {
    signInAs("assistant");
    commands.createPerson.mockResolvedValue({
      success: true,
      data: { id: ANNA_ID },
    });
    const user = userEvent.setup();
    showPage(await page());

    await user.type(
      screen.getByRole("textbox", { name: "First name" }),
      "Anna",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/contacts/people/0190a000-0000-7000-8000-0000000000e1"],
      ]),
    );
  });

  it.each(["reader", "archivist", "eraser"] as const)(
    "does not exist for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      await expect(page()).rejects.toMatchObject(NOT_FOUND);
    },
  );

  it("is closed to a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
  });
});
