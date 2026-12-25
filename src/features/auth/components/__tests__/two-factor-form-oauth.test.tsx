import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockVerifyTotp, mockVerifyBackupCode, mockNavigate, toastSpies } =
  vi.hoisted(() => ({
    mockVerifyTotp: vi.fn(),
    mockVerifyBackupCode: vi.fn(),
    mockNavigate: vi.fn(),
    toastSpies: {
      error: vi.fn(),
      success: vi.fn(),
      message: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    },
  }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    twoFactor: {
      verifyTotp: mockVerifyTotp,
      verifyBackupCode: mockVerifyBackupCode,
    },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: mockNavigate,
    replace: mockNavigate,
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: toastSpies }));

import { TwoFactorForm } from "../two-factor-form";

const SIGNED_QUERY =
  "?client_id=client-1&scope=files%3Aread&ba_param=client_id&ba_param=scope&sig=s-1";
const CONTINUES = {
  data: { redirect: true, url: "/oauth/consent?a=1" },
  error: null,
};
const INVALID_SIGNATURE = {
  data: null,
  error: {
    error: "invalid_signature",
    status: 400,
    statusText: "Bad Request",
  },
};

function openAt(
  search: string,
  next?: string,
  locale: "en" | "pl" = "en",
): UserEvent {
  window.history.replaceState(
    null,
    "",
    locale === "en" ? `/en/two-factor${search}` : `/two-factor${search}`,
  );
  const user = userEvent.setup();
  render(
    <TestIntlProvider
      locale={locale}
      messages={
        locale === "en"
          ? { ...coreEn, auth: authEn }
          : { ...corePl, auth: authPl }
      }
    >
      <TwoFactorForm next={next} />
    </TestIntlProvider>,
  );
  return user;
}

async function send(
  user: UserEvent,
  code: string,
  confirm = "Confirm",
): Promise<void> {
  await user.type(screen.getByRole("textbox"), code);
  await user.click(screen.getByRole("button", { name: confirm }));
  await waitFor(() =>
    expect(
      mockVerifyTotp.mock.calls.length + mockVerifyBackupCode.mock.calls.length,
    ).toBe(1),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function toasts(): unknown[][] {
  return Object.values(toastSpies).flatMap((spy) => spy.mock.calls);
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("TwoFactorForm after an answer that continues an OAuth flow", () => {
  it("leaves the navigation to the auth client and takes no second code", async () => {
    mockVerifyTotp.mockResolvedValue(CONTINUES);
    const user = openAt(SIGNED_QUERY, "/invoices");

    await send(user, "559145");

    expect(mockNavigate.mock.calls).toEqual([]);
    expect(toasts()).toEqual([]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
  });

  it("leaves the navigation to the auth client after a backup code", async () => {
    mockVerifyBackupCode.mockResolvedValue(CONTINUES);
    const user = openAt(SIGNED_QUERY);
    await user.click(screen.getByRole("button", { name: "Use a backup code" }));

    await send(user, "aB3dE-fG7hJ");

    expect(mockNavigate.mock.calls).toEqual([]);
    expect(toasts()).toEqual([]);
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
  });

  it.each([
    ["next", "/invoices", "/invoices"],
    ["the home path for an unsafe next", "//evil.example", "/dashboard"],
    ["the home path without next", undefined, "/dashboard"],
  ])(
    "goes to %s when the answer has no redirect",
    async (_case, next, target) => {
      mockVerifyTotp.mockResolvedValue({
        data: {
          redirect: false,
          url: "/oauth/consent?a=1",
          user: { id: "user-anna" },
        },
        error: null,
      });
      const user = openAt(
        `${SIGNED_QUERY}&redirect=true&url=https%3A%2F%2Fevil.example`,
        next,
      );

      await send(user, "559145");

      expect(mockNavigate.mock.calls).toEqual([[target]]);
    },
  );
});

describe("TwoFactorForm when the OAuth request expired", () => {
  it.each([
    [
      "English",
      "en",
      "Confirm",
      "This connection request expired. Start the connection again from your AI app.",
      "Sign in without connecting",
      "/en/sign-in",
    ],
    [
      "Polish",
      "pl",
      "Potwierdź",
      "Ta prośba o połączenie wygasła. Rozpocznij łączenie ponownie w swojej aplikacji AI.",
      "Zaloguj się bez łączenia",
      "/sign-in",
    ],
  ] as const)(
    "says so in %s and links to a sign-in without the query",
    async (_language, locale, confirm, expired, cleanLink, cleanAddress) => {
      mockVerifyTotp.mockResolvedValue(INVALID_SIGNATURE);
      const user = openAt(SIGNED_QUERY, "/invoices", locale);

      await send(user, "559145", confirm);

      const alert = screen.getByRole("alert");
      expect(within(alert).getByText(expired)).toBeInTheDocument();
      expect(
        within(alert).getByRole("link", { name: cleanLink }),
      ).toHaveAttribute("href", cleanAddress);
      expect(mockNavigate.mock.calls).toEqual([]);
    },
  );

  it.each([
    [
      "the same answer without an OAuth request",
      "?next=%2Finvoices",
      INVALID_SIGNATURE,
      "Something went wrong. Try again.",
    ],
    [
      "a wrong code on the signed address",
      SIGNED_QUERY,
      {
        data: null,
        error: {
          code: "INVALID_CODE",
          status: 401,
          statusText: "Unauthorized",
        },
      },
      "The code is wrong or was already used. Check that your phone sets its time automatically.",
    ],
  ])("keeps the usual text for %s", async (_case, search, answer, text) => {
    mockVerifyTotp.mockResolvedValue(answer);
    const user = openAt(search);

    await send(user, "559145");

    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByText(/AI app/)).not.toBeInTheDocument();
    expect(mockNavigate.mock.calls).toEqual([]);
  });
});

describe.each([
  [
    "the expired request",
    INVALID_SIGNATURE,
    "This connection request expired. Start the connection again from your AI app.",
  ],
  [
    "a wrong code",
    {
      data: null,
      error: { code: "INVALID_CODE", status: 401, statusText: "Unauthorized" },
    },
    "The code is wrong or was already used. Check that your phone sets its time automatically.",
  ],
])("TwoFactorForm after the message about %s", (_case, answer, text) => {
  it("drops it while the next code is checked", async () => {
    mockVerifyTotp.mockResolvedValueOnce(answer);
    mockVerifyTotp.mockReturnValueOnce(new Promise(() => undefined));
    const user = openAt(SIGNED_QUERY);
    await send(user, "829898");
    expect(screen.getByRole("alert")).toHaveTextContent(text);

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(mockVerifyTotp).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it("drops it when the user switches to a backup code", async () => {
    mockVerifyTotp.mockResolvedValueOnce(answer);
    const user = openAt(SIGNED_QUERY);
    await send(user, "829898");
    expect(screen.getByRole("alert")).toHaveTextContent(text);

    await user.click(screen.getByRole("button", { name: "Use a backup code" }));

    expect(
      screen.getByRole("textbox", { name: "Backup code" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });
});

describe("TwoFactorForm rendered on the server", () => {
  it("links to sign-in without a query and adds the query after hydration", async () => {
    window.history.replaceState(
      null,
      "",
      "/en/two-factor?client_id=client-1&sig=s-1",
    );
    const page = (
      <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
        <TwoFactorForm />
      </TestIntlProvider>
    );
    const container = document.createElement("div");
    document.body.append(container);
    container.innerHTML = renderToString(page);
    expect(
      within(container).getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/en/sign-in");
    const onRecoverableError = vi.fn();

    render(page, { container, hydrate: true, onRecoverableError });

    expect(
      await within(container).findByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/en/sign-in?client_id=client-1&sig=s-1");
    expect(onRecoverableError.mock.calls).toEqual([]);
  });
});
