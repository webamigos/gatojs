import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("./companies-pages-fixture")).pageIntl,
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
  ...(await import("./companies-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("./companies-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("./companies-pages-fixture")).session,
}));
vi.mock("@/features/contacts/services/queries/list-owners-query", async () => ({
  listOwnersQuery: (await import("./companies-pages-fixture")).queries.owners,
}));
vi.mock(
  "@/features/contacts/services/queries/list-group-options-query",
  async () => ({
    listGroupOptionsQuery: (await import("./companies-pages-fixture")).queries
      .groupOptions,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/create-company-command",
  async () => ({
    createCompanyCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.create,
  }),
);
vi.mock(
  "@/features/contacts/services/commands/update-company-command",
  async () => ({
    updateCompanyCommand: (
      await import("@/features/contacts/components/__tests__/contacts-ui-fixture")
    ).commands.update,
  }),
);

import {
  commands,
  GROUPS,
  navigate,
  OWNERS,
  prepareBrowser,
  resetContactsUi,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import NewCompanyPage from "../new/page";
import {
  NOT_FOUND,
  queries,
  showPage,
  signInAs,
  signOut,
} from "./companies-pages-fixture";

const page = (locale: Locale = "en") =>
  NewCompanyPage({ params: Promise.resolve({ locale }) });

beforeAll(prepareBrowser);

beforeEach(() => {
  resetContactsUi();
  signInAs("owner");
  queries.owners.mockReset().mockResolvedValue(OWNERS);
  queries.groupOptions.mockReset().mockResolvedValue(GROUPS);
});

describe("/contacts/companies/new", () => {
  it("has a heading, a way back and an empty form", async () => {
    showPage(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "New company" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Companies" })).toHaveAttribute(
      "href",
      "/contacts/companies",
    );
    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("");
  });

  it("is in the language of the address", async () => {
    showPage(await page("pl"), "pl");

    expect(
      screen.getByRole("heading", { level: 1, name: "Nowa firma" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Firmy" })).toBeInTheDocument();
  });

  it("offers the people of the organization as owners", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("combobox", { name: "Owner" }));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Jan Kowalski",
      "Marta Nowak",
    ]);
  });

  it("offers the groups of the organization", async () => {
    const user = userEvent.setup();
    showPage(await page());

    await user.click(screen.getByRole("combobox", { name: "Group" }));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Partners",
      "Resellers",
    ]);
  });

  it("lets a custom role with the permission add a company", async () => {
    signInAs("assistant");
    commands.create.mockResolvedValue({
      success: true,
      data: { id: "0190a000-0000-7000-8000-000000000009" },
    });
    const user = userEvent.setup();
    showPage(await page());

    await user.type(
      screen.getByRole("textbox", { name: /^Name/ }),
      "Northwind Traders",
    );
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(navigate.mock.calls).toEqual([
        ["/contacts/companies/0190a000-0000-7000-8000-000000000009"],
      ]),
    );
  });

  it.each(["reader", "archivist"] as const)(
    "does not exist for the %s, who may not edit",
    async (person) => {
      signInAs(person);

      await expect(page()).rejects.toMatchObject(NOT_FOUND);
      expect(queries.owners).not.toHaveBeenCalled();
      expect(queries.groupOptions).not.toHaveBeenCalled();
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(queries.owners).not.toHaveBeenCalled();
    expect(queries.groupOptions).not.toHaveBeenCalled();
  });
});
