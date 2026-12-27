import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreMessagesEn from "@/app/messages/en.json";
import usersEn from "@/features/users/i18n/en.json";
import apiKeysEn from "../../i18n/en.json";
import type { ApiKeyRow } from "../../contracts/api-key.types";

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("../../services/commands/api-key-commands", () => ({
  createApiKeyCommand: vi.fn(),
  revokeApiKeyCommand: vi.fn(),
  deleteApiKeyCommand: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { ApiKeysManager } from "../api-keys-manager";

const HINT = "Not available while you act as another user";
const messages = {
  ...coreMessagesEn,
  users: usersEn,
  "api-keys": apiKeysEn,
};

const KEY: ApiKeyRow = {
  id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111",
  name: "CRM integration",
  displayPrefix: "wak_live_ab12",
  scopes: ["organization:read"],
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  createdBy: { id: "u1", name: "Jan Kowalski" },
};

function renderManager(impersonating: boolean) {
  return render(
    <TestIntlProvider locale="en" messages={messages}>
      <TimezoneProvider timezone="UTC">
        <ServiceModeProvider
          active={false}
          organizationId="org-7"
          organizationName="Acme"
        >
          <ApiKeysManager
            keys={[KEY]}
            usage={{}}
            impersonating={impersonating}
          />
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", { name: "Key actions: CRM integration" }),
  );
  await screen.findByRole("menu");
}

describe("ApiKeysManager while impersonating", () => {
  it("disables the create control and shows the hint", () => {
    renderManager(true);

    expect(screen.getByRole("button", { name: "New key" })).toBeDisabled();
    expect(screen.getByText(HINT)).toBeVisible();
  });

  it("disables the revoke control of an active key", async () => {
    renderManager(true);
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Revoke" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("disables the delete control", async () => {
    renderManager(true);
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });

  it("shows the hint exactly once", () => {
    renderManager(true);

    expect(screen.getAllByText(HINT)).toHaveLength(1);
  });
});

describe("ApiKeysManager while not impersonating", () => {
  it("keeps create, revoke and delete enabled", async () => {
    renderManager(false);

    expect(screen.getByRole("button", { name: "New key" })).toBeEnabled();
    await openMenu();
    for (const name of ["Revoke", "Delete"]) {
      expect(screen.getByRole("menuitem", { name })).not.toHaveAttribute(
        "aria-disabled",
        "true",
      );
    }
  });

  it("shows no hint", () => {
    renderManager(false);

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
