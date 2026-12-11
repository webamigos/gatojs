import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { messagesForLocale } from "../../messages";
import { ContextTabRoute } from "../context";

const guardMocks = vi.hoisted(() => ({
  devtoolsGuardState: vi.fn(),
}));

vi.mock("../../../services/guard-state", () => ({
  devtoolsGuardState: guardMocks.devtoolsGuardState,
}));
vi.mock("@/shared/components/service-mode/use-service-mode-action", () => ({
  useServiceModeAction: () => ({
    run: (
      command: (input: unknown, confirmation?: unknown) => Promise<unknown>,
      input: unknown,
    ) => command(input),
    dialog: null,
    requestConfirmation: async () => null,
  }),
}));

afterEach(() => {
  vi.restoreAllMocks();
  guardMocks.devtoolsGuardState.mockReset();
});

function stubSnapshot() {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(async () => ({
      ok: true,
      json: async () => ({
        flags: { MULTI_ORG: true },
        modules: [{ env: [{ name: "SMTP_URL", present: true }] }],
      }),
    })),
  });
}

function mountRoute(locale: "en" | "pl") {
  return render(
    <TestIntlProvider locale={locale} messages={messagesForLocale(locale)}>
      <ContextTabRoute />
    </TestIntlProvider>,
  );
}

const headingTexts = () =>
  screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);

describe("context tab layout", () => {
  it("renders the guard state block first, before latest context, flags and environment variables", async () => {
    stubSnapshot();
    guardMocks.devtoolsGuardState.mockResolvedValue({
      success: true,
      data: {
        suspended: false,
        banExpires: null,
        sessionGate: { authoritative: true, path: "/admin/users" },
        activeAdmins: 2,
        isLastActiveAdmin: false,
      },
    });

    mountRoute("en");

    await screen.findByText("Page");
    await screen.findByText("SMTP_URL");
    expect(headingTexts()).toEqual([
      "Guard state",
      "Latest context",
      "Flags",
      "Environment variables",
    ]);
  });

  it("keeps the guard state heading first in Polish", async () => {
    stubSnapshot();
    guardMocks.devtoolsGuardState.mockResolvedValue({
      success: true,
      data: {
        suspended: false,
        banExpires: null,
        sessionGate: { authoritative: true, path: "/admin/users" },
        activeAdmins: 2,
        isLastActiveAdmin: false,
      },
    });

    mountRoute("pl");

    await screen.findByText("SMTP_URL");
    await waitFor(() => {
      expect(headingTexts()[0]).toBe("Stan zabezpieczeń");
    });
    expect(headingTexts().slice(1)).toEqual([
      "Ostatni kontekst",
      "Flagi",
      "Zmienne środowiskowe",
    ]);
  });
});
