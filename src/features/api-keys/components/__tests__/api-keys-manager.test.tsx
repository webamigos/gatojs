import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expectFocusToSettleOn } from "@/test/browser-focus";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import coreMessagesEn from "@/app/messages/en.json";
import apiKeysPl from "../../i18n/pl.json";
import apiKeysEn from "../../i18n/en.json";
import type { ApiKeyRow } from "../../contracts/api-key.types";

const {
  mockCreate,
  mockRevoke,
  mockDelete,
  mockRefresh,
  mockToastSuccess,
  mockToastError,
} = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockRevoke: vi.fn(),
  mockDelete: vi.fn(),
  mockRefresh: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("../../services/commands/api-key-commands", () => ({
  createApiKeyCommand: mockCreate,
  revokeApiKeyCommand: mockRevoke,
  deleteApiKeyCommand: mockDelete,
}));
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { ApiKeysManager } from "../api-keys-manager";

const messages = {
  ...coreMessages,
  "api-keys": {
    ...apiKeysPl,
    title: "Klucze API",
    description:
      "Klucze dostępu do API organizacji. Sekret widać tylko raz, przy tworzeniu klucza.",
    empty: "Brak kluczy API.",
    create: "Nowy klucz",
    "form-name": "Nazwa",
    "form-scopes": "Zakresy",
    "form-expiry": "Wygaśnięcie",
    "expiry-30": "30 dni",
    "expiry-90": "90 dni",
    "expiry-365": "365 dni",
    "expiry-never": "Bez wygaśnięcia",
    submit: "Utwórz klucz",
    "secret-title": "Twój nowy klucz API",
    copy: "Kopiuj klucz",
    "secret-close": "Zamknij",
    "column-name": "Nazwa",
    "column-key": "Klucz",
    "column-scopes": "Zakresy",
    "column-last-used": "Ostatnie użycie",
    "column-status": "Status",
    "column-author": "Autor",
    "never-used": "Nigdy",
    "status-active": "Aktywny",
    "status-revoked": "Unieważniony",
    "status-expired": "Wygasły",
    revoke: "Unieważnij",
    delete: "Usuń",
    "revoke-confirm":
      "Unieważnić klucz „{name}”? Aplikacje używające go stracą dostęp.",
    "delete-confirm": "Usunąć klucz „{name}”? Tej operacji nie można cofnąć.",
  },
};

const REVOKE_QUESTION =
  "Unieważnić klucz „Integracja CRM”? Aplikacje używające go stracą dostęp.";
const DELETE_QUESTION =
  "Usunąć klucz „Integracja CRM”? Tej operacji nie można cofnąć.";

const SECRET = "wak_live_TAJNYKLUCZ1234567890abcdef";

function makeKey(overrides: Partial<ApiKeyRow> = {}): ApiKeyRow {
  return {
    id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111",
    name: "Integracja CRM",
    displayPrefix: "wak_live_ab12",
    scopes: ["organization:read"],
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    createdBy: { id: "u1", name: "Jan Kowalski" },
    ...overrides,
  };
}

function renderManager(keys: ApiKeyRow[] = [], serviceMode = false) {
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-7"
        organizationName="Acme Sp. z o.o."
      >
        <ApiKeysManager keys={keys} usage={{}} impersonating={false} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest("tr");
  if (!row) {
    throw new Error(`Brak wiersza dla ${text}`);
  }
  return row;
}

async function fillForm(
  user: ReturnType<typeof userEvent.setup>,
  expiry = "90 dni",
) {
  await user.click(screen.getByRole("button", { name: "Nowy klucz" }));
  const dialog = within(await screen.findByRole("dialog"));
  await user.type(dialog.getByLabelText("Nazwa"), "Integracja CRM");
  await user.click(
    dialog.getByRole("checkbox", { name: "Odczyt danych organizacji" }),
  );
  await user.click(dialog.getByRole("radio", { name: expiry }));
  return dialog;
}

async function findServiceModeDialog() {
  const heading = await screen.findByText("Tryb serwisowy");
  const dialog = heading.closest('[role="alertdialog"],[role="dialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error("Brak okna potwierdzenia trybu serwisowego");
  }
  return within(dialog);
}

describe("ApiKeysManager", () => {
  beforeEach(() => {
    mockCreate.mockResolvedValue({
      success: true,
      data: { id: "new-1", plaintext: SECRET },
    });
    mockRevoke.mockResolvedValue({ success: true });
    mockDelete.mockResolvedValue({ success: true });
  });

  describe("nagłówek strony", () => {
    function pageHeaderOf(container: HTMLElement): HTMLElement {
      const header = container.querySelector<HTMLElement>(
        'header[data-slot="page-header"]',
      );
      if (!header) {
        throw new Error("Brak nagłówka strony");
      }
      return header;
    }

    it("tytuł Klucze API jest jedynym nagłówkiem h1 w nagłówku strony", () => {
      const { container } = renderManager();
      const headings = screen.getAllByRole("heading", { level: 1 });
      expect(headings).toHaveLength(1);
      expect(headings[0]).toHaveTextContent("Klucze API");
      expect(pageHeaderOf(container)).toContainElement(headings[0]);
    });

    it("opis jest w nagłówku strony", () => {
      const { container } = renderManager();
      expect(pageHeaderOf(container)).toContainElement(
        screen.getByText(
          "Klucze dostępu do API organizacji. Sekret widać tylko raz, przy tworzeniu klucza.",
        ),
      );
    });

    it("przycisk Nowy klucz jest w nagłówku strony", () => {
      const { container } = renderManager([makeKey()]);
      expect(pageHeaderOf(container)).toContainElement(
        screen.getByRole("button", { name: "Nowy klucz" }),
      );
    });

    it("tabela kluczy nie jest częścią nagłówka strony", () => {
      const { container } = renderManager([makeKey()]);
      expect(pageHeaderOf(container)).not.toContainElement(
        screen.getByRole("table"),
      );
    });
  });

  describe("wybór wygaśnięcia w dialogu", () => {
    async function openDialog(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole("button", { name: "Nowy klucz" }));
      return within(await screen.findByRole("dialog"));
    }

    it("grupa radiowa Wygaśnięcie ma cztery opcje z etykietami", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);

      const group = within(
        dialog.getByRole("radiogroup", { name: "Wygaśnięcie" }),
      );
      expect(group.getAllByRole("radio")).toHaveLength(4);
      for (const name of ["30 dni", "90 dni", "365 dni", "Bez wygaśnięcia"]) {
        expect(group.getByRole("radio", { name })).toBeInTheDocument();
      }
    });

    it("na start zaznaczona jest opcja 90 dni i tylko ona", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);

      expect(dialog.getByRole("radio", { name: "90 dni" })).toBeChecked();
      for (const name of ["30 dni", "365 dni", "Bez wygaśnięcia"]) {
        expect(dialog.getByRole("radio", { name })).not.toBeChecked();
      }
    });

    it("wybór Bez wygaśnięcia przenosi zaznaczenie z 90 dni", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);

      await user.click(dialog.getByRole("radio", { name: "Bez wygaśnięcia" }));

      expect(
        dialog.getByRole("radio", { name: "Bez wygaśnięcia" }),
      ).toBeChecked();
      expect(dialog.getByRole("radio", { name: "90 dni" })).not.toBeChecked();
    });

    it("opcje nie są natywnymi radiami przeglądarki", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);

      const radios = dialog.getAllByRole("radio");
      expect(radios).toHaveLength(4);
      for (const radio of radios) {
        expect(radio.tagName).not.toBe("INPUT");
      }
      const dialogElement = screen.getByRole("dialog");
      for (const input of dialogElement.querySelectorAll(
        'input[type="radio"]',
      )) {
        expect(input).toHaveAttribute("aria-hidden", "true");
      }
    });

    it("bez zmiany wyboru wysyła expiresInDays 90", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);
      await user.type(dialog.getByLabelText("Nazwa"), "Integracja CRM");
      await user.click(
        dialog.getByRole("checkbox", { name: "Odczyt danych organizacji" }),
      );
      await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

      await waitFor(() =>
        expect(mockCreate).toHaveBeenCalledWith({
          name: "Integracja CRM",
          scopes: ["organization:read"],
          expiresInDays: 90,
        }),
      );
    });

    it("wybór Bez wygaśnięcia wysyła dokładnie null, nie 0 ani undefined", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await fillForm(user, "Bez wygaśnięcia");
      await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

      await waitFor(() =>
        expect(mockCreate).toHaveBeenCalledWith({
          name: "Integracja CRM",
          scopes: ["organization:read"],
          expiresInDays: null,
        }),
      );
      expect(mockCreate.mock.calls[0][0].expiresInDays).toBeNull();
    });

    it("pole zakresu jest checkboxem z etykietą i domyślnie jest odznaczone", async () => {
      const user = userEvent.setup();
      renderManager();
      const dialog = await openDialog(user);

      const scope = dialog.getByRole("checkbox", {
        name: "Odczyt danych organizacji",
      });
      expect(scope).not.toBeChecked();
      await user.click(scope);
      expect(scope).toBeChecked();
    });
  });

  it("pokazuje pusty stan bez tabeli", () => {
    renderManager();
    expect(screen.getByText("Brak kluczy API.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("wiersz listy pokazuje nazwę, prefiks z wielokropkiem, etykietę scope'a, autora i status", () => {
    renderManager([makeKey()]);
    const row = within(rowOf("Integracja CRM"));
    expect(row.getByText("wak_live_ab12…")).toBeInTheDocument();
    expect(row.getByText("Odczyt danych organizacji")).toBeInTheDocument();
    expect(row.getByText("Jan Kowalski")).toBeInTheDocument();
    expect(row.getByText("Aktywny")).toBeInTheDocument();
    expect(row.getByText("Nigdy")).toBeInTheDocument();
  });

  it("nagłówki kolumn listy", () => {
    renderManager([makeKey()]);
    for (const name of [
      "Nazwa",
      "Klucz",
      "Zakresy",
      "Ostatnie użycie",
      "Status",
      "Autor",
    ]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
  });

  it("klucz unieważniony ma status Unieważniony", () => {
    renderManager([makeKey({ revokedAt: new Date("2026-02-01T00:00:00Z") })]);
    expect(
      within(rowOf("Integracja CRM")).getByText("Unieważniony"),
    ).toBeInTheDocument();
  });

  it("klucz z datą wygaśnięcia w przeszłości ma status Wygasły", () => {
    renderManager([makeKey({ expiresAt: new Date("2020-01-01T00:00:00Z") })]);
    expect(
      within(rowOf("Integracja CRM")).getByText("Wygasły"),
    ).toBeInTheDocument();
  });

  it("klucz z datą wygaśnięcia w przyszłości jest Aktywny", () => {
    renderManager([makeKey({ expiresAt: new Date("2099-01-01T00:00:00Z") })]);
    expect(
      within(rowOf("Integracja CRM")).getByText("Aktywny"),
    ).toBeInTheDocument();
  });

  it("tworzenie wywołuje komendę z nazwą, scope'ami i dniami wygaśnięcia", async () => {
    const user = userEvent.setup();
    renderManager();
    const dialog = await fillForm(user, "30 dni");
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith({
        name: "Integracja CRM",
        scopes: ["organization:read"],
        expiresInDays: 30,
      }),
    );
  });

  it("opcja Bez wygaśnięcia wysyła expiresInDays null", async () => {
    const user = userEvent.setup();
    renderManager();
    const dialog = await fillForm(user, "Bez wygaśnięcia");
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ expiresInDays: null }),
      ),
    );
  });

  it.each([
    ["90 dni", 90],
    ["365 dni", 365],
  ])("opcja %s wysyła expiresInDays %i", async (label, days) => {
    const user = userEvent.setup();
    renderManager();
    const dialog = await fillForm(user, label);
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ expiresInDays: days }),
      ),
    );
  });

  it("po sukcesie pokazuje pełny klucz i odświeża widok", async () => {
    const user = userEvent.setup();
    renderManager();
    const dialog = await fillForm(user);
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

    expect(await screen.findByText(SECRET)).toBeInTheDocument();
    expect(screen.getByText("Twój nowy klucz API")).toBeInTheDocument();
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("przycisk kopiowania zapisuje pełny klucz do schowka", async () => {
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    renderManager();
    const dialog = await fillForm(user);
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));
    await screen.findByText(SECRET);

    await user.click(screen.getByRole("button", { name: "Kopiuj klucz" }));

    expect(writeText).toHaveBeenCalledWith(SECRET);
  });

  it("po zamknięciu dialogu klucz znika z DOM i nie ma go w liście", async () => {
    const user = userEvent.setup();
    renderManager([makeKey({ id: "new-1", displayPrefix: "wak_live_TAJN" })]);
    const dialog = await fillForm(user);
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));
    await screen.findByText(SECRET);

    await user.click(screen.getByText("Zamknij", { selector: "button" }));

    await waitFor(() =>
      expect(screen.queryByText(SECRET)).not.toBeInTheDocument(),
    );
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("pełny klucz nie pojawia się w liście kluczy, tylko prefiks", () => {
    renderManager([makeKey({ displayPrefix: "wak_live_TAJN" })]);
    expect(document.body.textContent).not.toContain(SECRET);
    expect(screen.getByText("wak_live_TAJN…")).toBeInTheDocument();
  });

  it("błąd komendy tworzenia → toast z komunikatem, bez dialogu klucza", async () => {
    mockCreate.mockResolvedValue({
      success: false,
      error: "Osiągnięto limit 10 aktywnych kluczy",
    });
    const user = userEvent.setup();
    renderManager();
    const dialog = await fillForm(user);
    await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Osiągnięto limit 10 aktywnych kluczy",
      ),
    );
    expect(screen.queryByText("Twój nowy klucz API")).not.toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  describe("tryb serwisowy", () => {
    it("tworzenie nie woła komendy przed potwierdzeniem", async () => {
      const user = userEvent.setup();
      renderManager([], true);
      const dialog = await fillForm(user);
      await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));

      await findServiceModeDialog();
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it("potwierdzenie przekazuje komendzie potwierdzenie z organizationId", async () => {
      const user = userEvent.setup();
      renderManager([], true);
      const dialog = await fillForm(user);
      await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));
      const confirmation = await findServiceModeDialog();
      await user.click(confirmation.getByRole("button", { name: "Zmień" }));

      await waitFor(() =>
        expect(mockCreate).toHaveBeenCalledWith(
          {
            name: "Integracja CRM",
            scopes: ["organization:read"],
            expiresInDays: 90,
          },
          { serviceModeConfirmed: true, organizationId: "org-7" },
        ),
      );
    });

    it("anulowanie (run zwraca null) → bez toasta, bez dialogu klucza, formularz zostaje", async () => {
      const user = userEvent.setup();
      renderManager([], true);
      const dialog = await fillForm(user);
      await user.click(dialog.getByRole("button", { name: "Utwórz klucz" }));
      const confirmation = await findServiceModeDialog();
      await user.click(confirmation.getByRole("button", { name: "Anuluj" }));

      await waitFor(() =>
        expect(screen.queryByText("Tryb serwisowy")).not.toBeInTheDocument(),
      );
      expect(mockCreate).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(screen.queryByText("Twój nowy klucz API")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Nazwa")).toHaveValue("Integracja CRM");
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    it("anulowanie unieważnienia → komenda niewołana, bez toasta", async () => {
      const user = userEvent.setup();
      renderManager([makeKey()], true);
      await user.click(
        within(rowOf("Integracja CRM")).getByRole("button", {
          name: "Unieważnij",
        }),
      );
      await answerQuestion(REVOKE_QUESTION, "Unieważnij");
      const confirmation = await findServiceModeDialog();
      await user.click(confirmation.getByRole("button", { name: "Anuluj" }));

      await waitFor(() =>
        expect(screen.queryByText("Tryb serwisowy")).not.toBeInTheDocument(),
      );
      expect(mockRevoke).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    it("usuwanie przechodzi przez potwierdzenie trybu serwisowego", async () => {
      const user = userEvent.setup();
      renderManager([makeKey()], true);
      await user.click(
        within(rowOf("Integracja CRM")).getByRole("button", { name: "Usuń" }),
      );
      await answerQuestion(DELETE_QUESTION, "Usuń");
      const confirmation = await findServiceModeDialog();
      expect(mockDelete).not.toHaveBeenCalled();
      await user.click(confirmation.getByRole("button", { name: "Zmień" }));

      await waitFor(() =>
        expect(mockDelete).toHaveBeenCalledWith(
          { id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111" },
          { serviceModeConfirmed: true, organizationId: "org-7" },
        ),
      );
    });
  });

  it("unieważnienie woła komendę z id klucza i odświeża widok", async () => {
    const user = userEvent.setup();
    renderManager([makeKey()]);
    await user.click(
      within(rowOf("Integracja CRM")).getByRole("button", {
        name: "Unieważnij",
      }),
    );
    await answerQuestion(REVOKE_QUESTION, "Unieważnij");

    await waitFor(() =>
      expect(mockRevoke).toHaveBeenCalledWith({
        id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111",
      }),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("błąd unieważnienia → toast z komunikatem bez odświeżania", async () => {
    mockRevoke.mockResolvedValue({
      success: false,
      error: "Nie znaleziono klucza",
    });
    const user = userEvent.setup();
    renderManager([makeKey()]);
    await user.click(
      within(rowOf("Integracja CRM")).getByRole("button", {
        name: "Unieważnij",
      }),
    );
    await answerQuestion(REVOKE_QUESTION, "Unieważnij");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith("Nie znaleziono klucza"),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("usunięcie woła komendę z id klucza i odświeża widok", async () => {
    const user = userEvent.setup();
    renderManager([makeKey()]);
    await user.click(
      within(rowOf("Integracja CRM")).getByRole("button", { name: "Usuń" }),
    );
    await answerQuestion(DELETE_QUESTION, "Usuń");

    await waitFor(() =>
      expect(mockDelete).toHaveBeenCalledWith({
        id: "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111",
      }),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("błąd usunięcia → toast z komunikatem", async () => {
    mockDelete.mockResolvedValue({
      success: false,
      error: "Nie udało się usunąć klucza",
    });
    const user = userEvent.setup();
    renderManager([makeKey()]);
    await user.click(
      within(rowOf("Integracja CRM")).getByRole("button", { name: "Usuń" }),
    );
    await answerQuestion(DELETE_QUESTION, "Usuń");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Nie udało się usunąć klucza",
      ),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  describe("potwierdzenie przed unieważnieniem i usunięciem", () => {
    const KEY_ID = "6f1c1e0e-5b7a-4a52-9a43-0d6a3a0f1111";

    const REVOKE = {
      command: mockRevoke,
      button: "Unieważnij",
      question: REVOKE_QUESTION,
      success: "Klucz unieważniony",
    };
    const DELETE = {
      command: mockDelete,
      button: "Usuń",
      question: DELETE_QUESTION,
      success: "Klucz usunięty",
    };

    function rowButton(name: string): HTMLElement {
      return within(rowOf("Integracja CRM")).getByRole("button", {
        name,
        hidden: true,
      });
    }

    it.each([REVOKE, DELETE])(
      "$button asks with the name of the key and runs nothing before the answer",
      async ({ command, button, question }) => {
        const user = userEvent.setup();
        renderManager([makeKey()]);

        await user.click(rowButton(button));

        const dialog = within(await findQuestion(question));
        expect(
          dialog.getAllByRole("button").map(({ textContent }) => textContent),
        ).toEqual(["Anuluj", button]);
        expect(dialog.getByRole("button", { name: button })).toHaveClass(
          "bg-destructive",
        );
        expect(rowButton(button)).toBeEnabled();
        expect(command).not.toHaveBeenCalled();
      },
    );

    it.each([
      {
        button: "Revoke",
        question:
          "Revoke key “Integracja CRM”? Applications using it will lose access.",
      },
      {
        button: "Delete",
        question: "Delete key “Integracja CRM”? This cannot be undone.",
      },
    ])("$button asks in English", async ({ button, question }) => {
      const user = userEvent.setup();
      render(
        <TestIntlProvider
          locale="en"
          messages={{ ...coreMessagesEn, "api-keys": apiKeysEn }}
        >
          <ApiKeysManager keys={[makeKey()]} usage={{}} impersonating={false} />
        </TestIntlProvider>,
      );

      await user.click(rowButton(button));

      const dialog = within(await findQuestion(question));
      expect(
        dialog.getAllByRole("button").map(({ textContent }) => textContent),
      ).toEqual(["Cancel", button]);
    });

    it.each([REVOKE, DELETE])(
      "a no to $button runs no command, opens no service mode dialog and gives the focus back",
      async ({ command, button, question }) => {
        const user = userEvent.setup();
        renderManager([makeKey()], true);

        await user.click(rowButton(button));
        await answerQuestion(question, "Anuluj");

        await expectFocusToSettleOn(() => rowButton(button));
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(command).not.toHaveBeenCalled();
        expect(mockToastSuccess).not.toHaveBeenCalled();
        expect(mockToastError).not.toHaveBeenCalled();
        expect(mockRefresh).not.toHaveBeenCalled();
      },
    );

    it.each([REVOKE, DELETE])(
      "a yes to $button runs its command once with the id",
      async ({ command, button, question, success }) => {
        const user = userEvent.setup();
        renderManager([makeKey()]);

        await user.click(rowButton(button));
        await answerQuestion(question, button);

        await waitFor(() =>
          expect(mockToastSuccess.mock.calls).toEqual([[success]]),
        );
        expect(command.mock.calls).toEqual([[{ id: KEY_ID }]]);
        expect(
          mockRevoke.mock.calls.length + mockDelete.mock.calls.length,
        ).toBe(1);
      },
    );

    it.each([REVOKE, DELETE])(
      "in service mode a yes to $button is followed by the service mode dialog, which confirms the organization",
      async ({ command, button, question }) => {
        const user = userEvent.setup();
        renderManager([makeKey()], true);

        await user.click(rowButton(button));
        await findQuestion(question);
        expect(screen.queryByText("Tryb serwisowy")).not.toBeInTheDocument();
        await answerQuestion(question, button);
        await findQuestion("Tryb serwisowy");
        expect(command).not.toHaveBeenCalled();
        await answerQuestion("Tryb serwisowy", "Zmień");

        await waitFor(() =>
          expect(command.mock.calls).toEqual([
            [
              { id: KEY_ID },
              { serviceModeConfirmed: true, organizationId: "org-7" },
            ],
          ]),
        );
      },
    );
  });

  describe("format daty ostatniego użycia zależy od języka", () => {
    const USED_AT = new Date("2026-03-15T10:30:00Z");

    function renderInLocale(locale: string, localeMessages: object) {
      return render(
        <TestIntlProvider locale={locale} messages={localeMessages}>
          <ServiceModeProvider
            active={false}
            organizationId="org-7"
            organizationName="Acme Sp. z o.o."
          >
            <TimezoneProvider timezone="Europe/Warsaw">
              <ApiKeysManager
                keys={[makeKey({ lastUsedAt: USED_AT })]}
                usage={{}}
                impersonating={false}
              />
            </TimezoneProvider>
          </ServiceModeProvider>
        </TestIntlProvider>,
      );
    }

    it("w języku en pokazuje format angielski w strefie organizacji", () => {
      renderInLocale("en", { ...coreMessagesEn, "api-keys": apiKeysEn });

      expect(screen.getByText("3/15/26, 11:30 AM")).toBeInTheDocument();
      expect(screen.queryByText("15.03.2026, 11:30")).not.toBeInTheDocument();
    });

    it("w języku pl pokazuje format polski w strefie organizacji", () => {
      renderInLocale("pl", messages);

      expect(screen.getByText("15.03.2026, 11:30")).toBeInTheDocument();
    });

    it("inny język używa własnego formatu Intl w strefie organizacji", () => {
      renderInLocale("de", { ...coreMessagesEn, "api-keys": apiKeysEn });

      expect(screen.getByText("15.03.26, 11:30")).toBeInTheDocument();
    });
  });
});

describe("ApiKeysManager table layout", () => {
  it("has one Columns button, in the page header before the button that adds a key", () => {
    renderManager([makeKey()]);

    const columns = screen.getByRole("button", { name: "Kolumny" });
    const create = screen.getByRole("button", { name: "Nowy klucz" });
    const header = screen
      .getByRole("heading", { level: 1, name: "Klucze API" })
      .closest('[data-slot="page-header"]');
    expect(header).toContainElement(columns);
    expect(header).toContainElement(create);
    expect(columns).toAppearBefore(create);
  });

  it("hides a column of the table", async () => {
    const user = userEvent.setup();
    renderManager([makeKey()]);
    expect(
      screen.getByRole("columnheader", { name: "Status" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Kolumny" }));
    await user.click(await screen.findByRole("switch", { name: /^status$/i }));

    expect(
      screen.queryByRole("columnheader", { name: "Status" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Nazwa" }),
    ).toBeInTheDocument();
  });

  it("puts the table alone in a card", () => {
    renderManager([makeKey()]);

    const card = screen.getByRole("table").closest('[data-slot="card"]');
    expect(card).toBeInTheDocument();
    expect(card).not.toContainElement(
      screen.getByRole("heading", { level: 1 }),
    );
    expect(card).not.toContainElement(
      screen.getByRole("button", { name: "Kolumny" }),
    );
  });

  it("without keys has neither the Columns button nor a card", () => {
    const { container } = renderManager([]);

    expect(screen.getByText("Brak kluczy API.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Kolumny" }),
    ).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"]')).toBeNull();
  });
});

it("lists the translated column names in the Columns panel", async () => {
  const user = userEvent.setup();
  renderManager([makeKey()]);
  await user.click(screen.getByRole("button", { name: "Kolumny" }));
  await screen.findAllByRole("switch");
  expect(
    screen
      .getAllByRole("switch")
      .map((item) => item.getAttribute("aria-label")),
  ).toEqual([
    "Nazwa",
    "Klucz",
    "Zakresy",
    "Ostatnie użycie",
    "Wywołania (24 h)",
    "Status",
    "Autor",
  ]);
});
