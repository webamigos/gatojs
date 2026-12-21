import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import {
  devtoolsSnapshot,
  moduleSnapshot,
} from "../../contracts/views/__tests__/fixtures";
import type { DevtoolsSnapshot } from "../../contracts/snapshot.types";
import { messagesForLocale } from "../messages";
import { ModulesTab } from "../tabs/modules";

function answerWith(snapshot: DevtoolsSnapshot) {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(
      async () => new Response(JSON.stringify(snapshot), { status: 200 }),
    ),
  });
}

function mount(locale: "en" | "pl" = "en") {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ModulesTab />
    </TestIntlProvider>,
  );
}

const cardOf = async (key: string) => {
  const card = (await screen.findByText(key)).closest("li");
  if (card === null) {
    throw new Error("no card");
  }
  return within(card);
};

const snapshotUnderF = () =>
  devtoolsSnapshot({
    modules: [
      moduleSnapshot({
        key: "organizations",
        permissions: [
          {
            key: "organizations.manage-settings",
            defaultRoles: ["owner", "admin"],
            grantedBy: [],
          },
        ],
      }),
      moduleSnapshot({
        key: "uploads",
        permissions: [
          {
            key: "uploads.delete-others",
            defaultRoles: ["owner"],
            grantedBy: ["accountant", "files-admin"],
          },
        ],
      }),
    ],
    organizationRoles: [
      {
        name: "accountant",
        base: "member",
        permissions: ["uploads.delete-others"],
        ownerOnly: false,
      },
      {
        name: "office-admin",
        base: "admin",
        permissions: [],
        ownerOnly: false,
      },
      {
        name: "files-admin",
        base: "admin",
        permissions: ["uploads.delete-others"],
        ownerOnly: false,
      },
      {
        name: "trusted-admin",
        base: "admin",
        permissions: [],
        ownerOnly: true,
      },
    ],
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ModulesTab role grants", () => {
  it("shows the custom roles that grant a permission after its default roles", async () => {
    answerWith(snapshotUnderF());

    mount();

    expect(
      (await cardOf("uploads")).getByText(
        "uploads.delete-others · owner + accountant, files-admin",
      ),
    ).toBeInTheDocument();
  });

  it("keeps a permission without grants to its default roles only", async () => {
    answerWith(snapshotUnderF());

    mount();

    expect(
      (await cardOf("organizations")).getByText(
        "organizations.manage-settings · owner, admin",
      ),
    ).toBeInTheDocument();
  });

  it("shows the custom roles that grant a permission in Polish", async () => {
    answerWith(snapshotUnderF());

    mount("pl");

    expect(
      (await cardOf("uploads")).getByText(
        "uploads.delete-others · owner + accountant, files-admin",
      ),
    ).toBeInTheDocument();
  });
});

describe("ModulesTab organization roles", () => {
  it("lists a custom role with its base and permissions under Organization roles", async () => {
    answerWith(snapshotUnderF());

    mount();

    expect(await screen.findByText("Organization roles")).toBeInTheDocument();
    expect(
      screen.getByText("accountant (based on member): uploads.delete-others"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("files-admin (based on admin): uploads.delete-others"),
    ).toBeInTheDocument();
  });

  it("lists organization roles in Polish", async () => {
    answerWith(snapshotUnderF());

    mount("pl");

    expect(await screen.findByText("Role w organizacji")).toBeInTheDocument();
    expect(
      screen.getByText("accountant (na bazie member): uploads.delete-others"),
    ).toBeInTheDocument();
  });

  it("names every declared custom role in the section", async () => {
    answerWith(snapshotUnderF());

    mount();

    await screen.findByText("Organization roles");
    expect(
      screen.getByText(/^office-admin \(based on admin\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^trusted-admin \(based on admin\)/),
    ).toBeInTheDocument();
  });

  it("shows none for a custom role without declared permissions", async () => {
    answerWith(snapshotUnderF());

    mount();

    await screen.findByText("Organization roles");
    expect(
      screen.getByText("office-admin (based on admin): none"),
    ).toBeInTheDocument();
  });

  it("shows none for a custom role without declared permissions in Polish", async () => {
    answerWith(snapshotUnderF());

    mount("pl");

    await screen.findByText("Role w organizacji");
    expect(
      screen.getByText("office-admin (na bazie admin): brak"),
    ).toBeInTheDocument();
  });

  it("hides the Organization roles section when the project declares no custom roles", async () => {
    answerWith(
      devtoolsSnapshot({
        modules: [moduleSnapshot({ key: "organizations" })],
        organizationRoles: [],
      }),
    );

    mount();

    await cardOf("organizations");
    expect(screen.queryByText("Organization roles")).toBeNull();
  });
});
