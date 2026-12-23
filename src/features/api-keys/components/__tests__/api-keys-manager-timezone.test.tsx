import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import apiKeysPl from "../../i18n/pl.json";
import type { ApiKeyRow } from "../../contracts/api-key.types";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ApiKeysManager } from "../api-keys-manager";

const messages = { ...coreMessages, "api-keys": apiKeysPl };

function key(): ApiKeyRow {
  return {
    id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111",
    name: "Integracja CRM",
    displayPrefix: "wak_live_ab12",
    scopes: ["organization:read"],
    lastUsedAt: new Date("2026-03-29T01:30:00Z"),
    expiresAt: null,
    revokedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    createdBy: { id: "u1", name: "Jan Kowalski" },
  };
}

function renderIn(timezone: string) {
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <ServiceModeProvider
        active={false}
        organizationId="org-1"
        organizationName="Acme"
      >
        <TimezoneProvider timezone={timezone}>
          <ApiKeysManager keys={[key()]} usage={{}} impersonating={false} />
        </TimezoneProvider>
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ApiKeysManager dates in organization time", () => {
  it("renders last use 2026-03-29T01:30:00Z as 29.03.2026, 03:30 for Europe/Warsaw", () => {
    renderIn("Europe/Warsaw");

    expect(screen.getByText("29.03.2026, 03:30")).toBeInTheDocument();
  });

  it("renders last use 2026-03-29T01:30:00Z as 28.03.2026, 21:30 (previous day) for America/New_York", () => {
    renderIn("America/New_York");

    expect(screen.getByText("28.03.2026, 21:30")).toBeInTheDocument();
  });

  it("does not render the server zone (Asia/Tokyo) time", () => {
    renderIn("Europe/Warsaw");

    expect(screen.queryByText(/10:30/)).toBeNull();
  });
});
