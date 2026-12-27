import { useEffect, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreMessagesEn from "@/app/messages/en.json";
import coreMessagesPl from "@/app/messages/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { TestIntlProvider } from "@/test/intl";
import type { ApiKeyRow } from "../../contracts/api-key.types";
import apiKeysEn from "../../i18n/en.json";
import apiKeysPl from "../../i18n/pl.json";

const mocks = vi.hoisted(() => ({
  revoke: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("../../services/commands/api-key-commands", () => ({
  createApiKeyCommand: vi.fn(),
  revokeApiKeyCommand: mocks.revoke,
  deleteApiKeyCommand: mocks.remove,
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ApiKeysManager } from "../api-keys-manager";

const MESSAGES = {
  en: { ...coreMessagesEn, users: usersEn, "api-keys": apiKeysEn },
  pl: { ...coreMessagesPl, users: usersPl, "api-keys": apiKeysPl },
};

const CRM_ID = "0190a000-0000-7000-8000-0000000000c1";
const REVOKE_CRM = "Revoke key “CRM”? Applications using it will lose access.";
const DELETE_CRM = "Delete key “CRM”? This cannot be undone.";

function key(overrides: Partial<ApiKeyRow> = {}): ApiKeyRow {
  return {
    id: CRM_ID,
    name: "CRM",
    displayPrefix: "gato_live_ab12",
    scopes: ["organization:read"],
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: new Date("2027-01-01T00:00:00.000Z"),
    createdBy: { id: "u1", name: "Jan Kowalski" },
    ...overrides,
  };
}

const A = key({ id: "key-a", name: "A" });
const B = key({ id: "key-b", name: "B" });
const C = key({ id: "key-c", name: "C" });

const page: { show(keys: ApiKeyRow[]): void } = { show: () => undefined };

function Page({
  first,
  impersonating,
}: {
  first: ApiKeyRow[];
  impersonating: boolean;
}) {
  const [keys, setKeys] = useState(first);
  useEffect(() => {
    page.show = setKeys;
  }, []);
  return (
    <ApiKeysManager keys={keys} usage={{}} impersonating={impersonating} />
  );
}

function renderKeys(
  keys: ApiKeyRow[],
  {
    impersonating = false,
    locale = "en",
  }: { impersonating?: boolean; locale?: "en" | "pl" } = {},
) {
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <TimezoneProvider timezone="UTC">
        <ServiceModeProvider
          active={false}
          organizationId="org-7"
          organizationName="Acme"
        >
          <Page first={keys} impersonating={impersonating} />
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

function menuButton(name: string): HTMLElement {
  return screen.getByRole("button", { name: `Key actions: ${name}` });
}

function item(name: string): HTMLElement {
  return screen.getByRole("menuitem", { name });
}

async function openMenu(name: string) {
  const user = userEvent.setup();
  await user.click(menuButton(name));
  await screen.findByRole("menu");
  return user;
}

async function choose(name: string, action: "Revoke" | "Delete") {
  const user = await openMenu(name);
  await user.click(item(action));
}

async function pageArrives(keys: ApiKeyRow[]) {
  await act(async () => page.show(keys));
}

// WHY: React skips the busy state of a command that answers at once, and a real one never does.
function answerLater<T>(result: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(result), 20));
}

let restoreFocus: () => void;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.revoke.mockImplementation(() => answerLater({ success: true }));
  mocks.remove.mockImplementation(() => answerLater({ success: true }));
  restoreFocus = focusLikeABrowser();
});

afterEach(() => {
  restoreFocus();
});

describe("the menu of an API key", () => {
  it("is the only control of the row and has Activity, Revoke and Delete, in this order", async () => {
    renderKeys([key()]);
    const row = within(screen.getByRole("row", { name: /CRM/ }));

    expect(row.getAllByRole("button")).toEqual([menuButton("CRM")]);
    expect(row.queryByRole("link")).not.toBeInTheDocument();

    await openMenu("CRM");

    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Activity", "Revoke", "Delete"]);
    expect(item("Activity").tagName).toBe("A");
    expect(item("Activity")).toHaveAttribute(
      "href",
      "/api-keys/0190a000-0000-7000-8000-0000000000c1",
    );
  });

  it("is written in Polish", async () => {
    const user = userEvent.setup();
    renderKeys([key()], { locale: "pl" });

    await user.click(screen.getByRole("button", { name: "Akcje klucza: CRM" }));
    await screen.findByRole("menu");

    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Aktywność", "Unieważnij", "Usuń"]);
  });

  it("has no Revoke for a revoked key", async () => {
    renderKeys([key({ revokedAt: new Date("2027-01-02T00:00:00.000Z") })]);

    await openMenu("CRM");

    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Activity", "Delete"]);
  });

  it("opens during impersonation, with Activity as the only action that works", async () => {
    renderKeys([key()], { impersonating: true });

    expect(menuButton("CRM")).toBeEnabled();
    const user = await openMenu("CRM");

    for (const action of ["Revoke", "Delete"]) {
      expect(item(action)).toHaveAttribute("aria-disabled", "true");
      await user.click(item(action));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    }
    const activity = item("Activity");
    expect(activity).not.toHaveAttribute("aria-disabled", "true");
    expect(activity).toHaveAttribute(
      "href",
      "/api-keys/0190a000-0000-7000-8000-0000000000c1",
    );
    let wasPrevented: boolean | undefined;
    document.addEventListener(
      "click",
      (event) => {
        wasPrevented = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    fireEvent(activity, createEvent.click(activity));
    expect(wasPrevented).toBe(false);
  });
});

describe("the key in the table", () => {
  function keyCell(displayPrefix: string): HTMLElement {
    renderKeys([key({ displayPrefix })]);
    return screen.getByRole("cell", { name: `${displayPrefix}…` });
  }

  it("is shown whole and wraps", () => {
    const cell = keyCell("a_long_project_name_for_a_large_company_live_abc123");

    expect(cell.textContent).toBe(
      "a_long_project_name_for_a_large_company_live_abc123…",
    );
    expect(cell.firstElementChild).toHaveClass(
      "whitespace-normal",
      "wrap-anywhere",
    );
    expect(cell.querySelector(".truncate")).toBeNull();
  });

  it.each([
    ["a_long_project_name_live_a1b2c3", /^a1b2c3…?$/],
    ["a_long_project_name_live_a-b_c3", /^a-b_c3…?$/],
  ])(
    "keeps only the last six characters of %s together on one line",
    (displayPrefix, suffix) => {
      const together =
        keyCell(displayPrefix).querySelectorAll(".whitespace-nowrap");

      expect(together).toHaveLength(1);
      expect(together[0].textContent).toMatch(suffix);
    },
  );
});

describe("the row of a key when the order of the list changes", () => {
  it("keeps its open menu", async () => {
    renderKeys([A, B]);
    const user = await openMenu("A");

    await pageArrives([B, A]);

    expect(item("Activity")).toHaveAttribute("href", "/api-keys/key-a");
    await user.click(item("Delete"));
    expect(
      await findQuestion("Delete key “A”? This cannot be undone."),
    ).toBeVisible();
  });

  it("keeps the focus", async () => {
    renderKeys([A, B]);
    act(() => menuButton("A").focus());

    await pageArrives([B, A]);

    await expectFocusToSettleOn(() => menuButton("A"));
  });
});

describe("the focus after an action of the menu", () => {
  it("is on the menu button of the key after Revoke and the refresh", async () => {
    renderKeys([key()]);

    await choose("CRM", "Revoke");
    await answerQuestion(REVOKE_CRM, "Revoke");
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    await pageArrives([
      key({ revokedAt: new Date("2027-01-02T00:00:00.000Z") }),
    ]);

    expect(screen.getByText("Revoked")).toBeVisible();
    await expectFocusToSettleOn(() => menuButton("CRM"));
    expect(mocks.revoke.mock.calls).toEqual([[{ id: CRM_ID }]]);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("is on the menu button after a no to Delete, and nothing runs", async () => {
    renderKeys([key()]);

    await choose("CRM", "Delete");
    await answerQuestion(DELETE_CRM, "Cancel");

    await expectFocusToSettleOn(() => menuButton("CRM"));
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  const deletes: [string, ApiKeyRow[], ApiKeyRow, ApiKeyRow[], string][] = [
    ["next key", [A, B, C], B, [A, C], "Key actions: C"],
    ["previous key after the last one", [A, B, C], C, [A, B], "Key actions: B"],
    ["button New key after the only one", [A], A, [], "New key"],
  ];

  it.each(deletes)(
    "goes to the %s when the list without the deleted key comes later",
    async (_target, keys, deleted, left, focused) => {
      renderKeys(keys);

      await choose(deleted.name, "Delete");
      await answerQuestion(
        `Delete key “${deleted.name}”? This cannot be undone.`,
        "Delete",
      );
      await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
      await expectFocusToSettleOn(() => menuButton(deleted.name));
      await pageArrives(left);

      await expectFocusToSettleOn(() =>
        screen.getByRole("button", { name: focused }),
      );
      expect(mocks.remove.mock.calls).toEqual([[{ id: deleted.id }]]);
    },
  );

  it.each(deletes)(
    "goes to the %s when the refresh shows the new list at once",
    async (_target, keys, deleted, left, focused) => {
      mocks.refresh.mockImplementation(() => flushSync(() => page.show(left)));
      renderKeys(keys);

      await choose(deleted.name, "Delete");
      await answerQuestion(
        `Delete key “${deleted.name}”? This cannot be undone.`,
        "Delete",
      );

      await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
      await expectFocusToSettleOn(() =>
        screen.getByRole("button", { name: focused }),
      );
    },
  );

  it("follows the current list after a second delete on the same page", async () => {
    const D = key({ id: "key-d", name: "D" });
    renderKeys([A, B, C]);
    await choose("A", "Delete");
    await answerQuestion("Delete key “A”? This cannot be undone.", "Delete");
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    await expectFocusToSettleOn(() => menuButton("A"));
    await pageArrives([B, C, D]);
    await expectFocusToSettleOn(() => menuButton("B"));

    await choose("D", "Delete");
    await answerQuestion("Delete key “D”? This cannot be undone.", "Delete");
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(2));
    await expectFocusToSettleOn(() => menuButton("D"));
    await pageArrives([B, C]);

    await expectFocusToSettleOn(() => menuButton("C"));
    expect(mocks.remove.mock.calls).toEqual([
      [{ id: "key-a" }],
      [{ id: "key-d" }],
    ]);
  });

  it("stays on the menu button when the delete fails", async () => {
    mocks.remove.mockImplementation(() =>
      answerLater({ success: false, error: "Could not delete the key" }),
    );
    renderKeys([key()]);

    await choose("CRM", "Delete");
    await answerQuestion(DELETE_CRM, "Delete");

    await waitFor(() =>
      expect(mocks.toastError.mock.calls).toEqual([
        ["Could not delete the key"],
      ]),
    );
    await expectFocusToSettleOn(() => menuButton("CRM"));
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});

describe("the menus while a command runs", () => {
  it("open, but Revoke and Delete of every key are disabled until it ends", async () => {
    let finish: (result: { success: boolean }) => void = () => undefined;
    mocks.remove.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderKeys([key(), B]);

    await choose("CRM", "Delete");
    await answerQuestion(DELETE_CRM, "Delete");
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1));
    await expectFocusToSettleOn(() => menuButton("CRM"));

    for (const name of ["CRM", "B"]) {
      expect(menuButton(name)).toBeEnabled();
      const user = await openMenu(name);
      expect(item("Activity")).not.toHaveAttribute("aria-disabled", "true");
      for (const action of ["Revoke", "Delete"]) {
        expect(item(action)).toHaveAttribute("aria-disabled", "true");
        await user.click(item(action));
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      }
      await user.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
      );
    }
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.revoke).not.toHaveBeenCalled();

    await act(async () => finish({ success: true }));

    await choose("B", "Revoke");
    expect(
      await findQuestion(
        "Revoke key “B”? Applications using it will lose access.",
      ),
    ).toBeVisible();
  });
});
