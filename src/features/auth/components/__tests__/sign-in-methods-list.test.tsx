import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { linkSocial, unlinkAccount, toastError, refresh, searchParams } =
  vi.hoisted(() => ({
    linkSocial: vi.fn(),
    unlinkAccount: vi.fn(),
    toastError: vi.fn(),
    refresh: vi.fn(),
    searchParams: { current: new URLSearchParams() },
  }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { linkSocial, unlinkAccount },
}));
vi.mock("sonner", () => ({
  toast: { error: toastError, success: vi.fn() },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  useSearchParams: () => searchParams.current,
  usePathname: () => "/account",
}));

import { SignInMethodsList } from "../sign-in-methods-list";

type Props = Parameters<typeof SignInMethodsList>[0];

const PASSWORD = {
  providerId: "credential",
  accountId: "row-password",
  label: "Password",
};
const GITHUB = {
  providerId: "github",
  accountId: "row-github",
  label: "GitHub",
};
const GOOGLE = {
  providerId: "google",
  accountId: "row-google",
  label: "Google",
};

function renderList(props: Partial<Props>, locale: "en" | "pl" = "en") {
  const merged: Props = {
    methods: [PASSWORD, GITHUB],
    available: [{ id: "google", label: "Google" }],
    canConnect: true,
    impersonating: false,
    ...props,
  };
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      <SignInMethodsList {...merged} />
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  searchParams.current = new URLSearchParams();
  linkSocial.mockResolvedValue({ data: {}, error: null });
  unlinkAccount.mockResolvedValue({ data: { status: true }, error: null });
});

describe("SignInMethodsList with a password and a linked provider", () => {
  it("shows the password row, the linked provider with Disconnect and the free provider with Connect", () => {
    renderList({});

    expect(screen.getByText("Password")).toBeVisible();
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(screen.getByText("Google")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole("button", { name: "Connect" })).toHaveLength(1);
    expect(
      screen.queryByText("You cannot disconnect your only sign-in method."),
    ).not.toBeInTheDocument();
  });

  it("shows the Polish button texts", () => {
    renderList({}, "pl");

    expect(screen.getByRole("button", { name: "Odłącz" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Połącz" })).toBeVisible();
    expect(screen.getByText("Hasło")).toBeVisible();
  });

  it("connects the provider of the Connect row and returns to the account page", async () => {
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(linkSocial).toHaveBeenCalledTimes(1));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/account",
      errorCallbackURL: "/account",
    });
    expect(unlinkAccount).not.toHaveBeenCalled();
  });

  it("disconnects the account of the Disconnect row", async () => {
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(unlinkAccount).toHaveBeenCalledTimes(1));
    expect(unlinkAccount).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "row-github" }),
    );
    expect(linkSocial).not.toHaveBeenCalled();
  });

  it("never offers to disconnect the password", () => {
    renderList({ methods: [PASSWORD, GITHUB, GOOGLE], available: [] });

    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      2,
    );
  });
});

describe("SignInMethodsList with a single sign-in method", () => {
  it("offers no Disconnect for the only linked provider and shows the hint", () => {
    renderList({
      methods: [GOOGLE],
      available: [{ id: "github", label: "GitHub" }],
    });

    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("You cannot disconnect your only sign-in method."),
    ).toBeVisible();
  });

  it("shows the hint in Polish", () => {
    renderList({ methods: [GOOGLE], available: [] }, "pl");

    expect(
      screen.getByText("Nie możesz odłączyć jedynej metody logowania."),
    ).toBeVisible();
  });

  it("still offers Connect for a free provider next to the only method", () => {
    renderList({
      methods: [GOOGLE],
      available: [{ id: "github", label: "GitHub" }],
    });

    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("offers Disconnect on both rows when two providers are linked and there is no password", () => {
    renderList({ methods: [GOOGLE, GITHUB], available: [] });

    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      2,
    );
    expect(
      screen.queryByText("You cannot disconnect your only sign-in method."),
    ).not.toBeInTheDocument();
  });

  it("offers no Disconnect when only the password remains", () => {
    renderList({ methods: [PASSWORD], available: [] });

    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
  });
});

describe("SignInMethodsList while impersonating", () => {
  it("shows the rows without any Connect or Disconnect button", () => {
    renderList({ impersonating: true });

    expect(screen.getByText("Password")).toBeVisible();
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
  });

  it("stays read-only even when connecting is otherwise allowed", () => {
    renderList({ impersonating: true, canConnect: true });

    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

describe("SignInMethodsList when connecting is not allowed", () => {
  it("hides Connect but keeps Disconnect for a removable method", () => {
    renderList({ canConnect: false });

    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeVisible();
  });
});

describe("SignInMethodsList when disconnecting fails", () => {
  beforeEach(() => {
    unlinkAccount.mockResolvedValue({
      data: null,
      error: { message: "boom", status: 400, statusText: "Bad Request" },
    });
  });

  it("shows the error toast and keeps the row and its button", async () => {
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not disconnect the sign-in method.",
      ),
    );
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows the error toast in Polish", async () => {
    renderList({}, "pl");

    fireEvent.click(screen.getByRole("button", { name: "Odłącz" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Nie udało się odłączyć metody logowania.",
      ),
    );
  });
});

describe("SignInMethodsList when disconnecting succeeds", () => {
  it("shows no error toast", async () => {
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(unlinkAccount).toHaveBeenCalledTimes(1));
    expect(toastError).not.toHaveBeenCalled();
  });
});

describe("SignInMethodsList hint for a password-only user", () => {
  it("shows no hint when the password is the only method", () => {
    renderList({ methods: [PASSWORD], available: [] });

    expect(
      screen.queryByText("You cannot disconnect your only sign-in method."),
    ).not.toBeInTheDocument();
  });

  it("shows no hint and does not crash when there are no methods", () => {
    renderList({ methods: [], available: [] });

    expect(
      screen.queryByText("You cannot disconnect your only sign-in method."),
    ).not.toBeInTheDocument();
  });
});

describe("SignInMethodsList refresh after disconnecting", () => {
  it("refreshes the page once after a successful disconnect", async () => {
    unlinkAccount.mockResolvedValue({ data: { status: true }, error: null });
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("does not refresh the page when the disconnect fails", async () => {
    unlinkAccount.mockResolvedValue({ data: null, error: { message: "x" } });
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("SignInMethodsList when connecting fails", () => {
  it("shows the English error toast", async () => {
    linkSocial.mockResolvedValue({ data: null, error: {} });
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not connect the sign-in method.",
      ),
    );
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("shows the Polish error toast", async () => {
    linkSocial.mockResolvedValue({ data: null, error: {} });
    renderList({}, "pl");

    fireEvent.click(screen.getByRole("button", { name: "Połącz" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Nie udało się połączyć metody logowania.",
      ),
    );
  });

  it("shows no error toast when connecting succeeds", async () => {
    renderList({});

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(linkSocial).toHaveBeenCalledTimes(1));
    expect(toastError).not.toHaveBeenCalled();
  });
});

describe("SignInMethodsList while a request is pending", () => {
  function allButtons() {
    return [
      ...screen.getAllByRole("button", { name: "Connect" }),
      ...screen.getAllByRole("button", { name: "Disconnect" }),
    ];
  }

  it("disables every Connect and Disconnect button while a disconnect is pending and enables them after", async () => {
    let settle: (value: unknown) => void = () => undefined;
    unlinkAccount.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    renderList({
      methods: [PASSWORD, GITHUB, GOOGLE],
      available: [{ id: "microsoft", label: "Microsoft" }],
    });
    expect(allButtons()).toHaveLength(3);

    fireEvent.click(screen.getAllByRole("button", { name: "Disconnect" })[0]!);

    await waitFor(() => expect(unlinkAccount).toHaveBeenCalledTimes(1));
    for (const button of allButtons()) {
      expect(button).toBeDisabled();
    }

    settle({ data: { status: true }, error: null });

    await waitFor(() => {
      for (const button of allButtons()) {
        expect(button).toBeEnabled();
      }
    });
  });

  it("disables every Connect and Disconnect button while a connect is pending and enables them after", async () => {
    let settle: (value: unknown) => void = () => undefined;
    linkSocial.mockReturnValue(
      new Promise((resolve) => {
        settle = resolve;
      }),
    );
    renderList({});
    expect(allButtons()).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(linkSocial).toHaveBeenCalledTimes(1));
    for (const button of allButtons()) {
      expect(button).toBeDisabled();
    }

    settle({ data: {}, error: null });

    await waitFor(() => {
      for (const button of allButtons()) {
        expect(button).toBeEnabled();
      }
    });
  });
});

describe("SignInMethodsList connect error returned in the address", () => {
  it("connects GitHub with the account page as the callback and the error callback", async () => {
    renderList({
      methods: [PASSWORD],
      available: [{ id: "github", label: "GitHub" }],
    });

    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(linkSocial).toHaveBeenCalledTimes(1));
    expect(linkSocial).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/account",
      errorCallbackURL: "/account",
    });
  });

  it("shows one connect error toast for error=email_doesn't_match", async () => {
    searchParams.current = new URLSearchParams("error=email_doesn't_match");

    renderList({});

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not connect the sign-in method.",
      ),
    );
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("shows the connect error toast in Polish", async () => {
    searchParams.current = new URLSearchParams("error=email_doesn't_match");

    renderList({}, "pl");

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Nie udało się połączyć metody logowania.",
      ),
    );
  });

  it("shows the toast for error=account_already_linked_to_different_user once, not again on re-render", async () => {
    searchParams.current = new URLSearchParams(
      "error=account_already_linked_to_different_user",
    );

    const { rerender } = renderList({});
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not connect the sign-in method.",
      ),
    );
    rerender(
      <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
        <SignInMethodsList
          methods={[PASSWORD]}
          available={[{ id: "github", label: "GitHub" }]}
          canConnect
          impersonating={false}
        />
      </TestIntlProvider>,
    );
    rerender(
      <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
        <SignInMethodsList
          methods={[PASSWORD, GITHUB]}
          available={[]}
          canConnect
          impersonating={false}
        />
      </TestIntlProvider>,
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("shows no toast for error=access_denied, the user cancelled at the provider", async () => {
    searchParams.current = new URLSearchParams("error=access_denied");

    renderList({});

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("shows no toast without an error parameter", async () => {
    searchParams.current = new URLSearchParams("tab=security");

    renderList({});

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(toastError).not.toHaveBeenCalled();
  });
});

describe("SignInMethodsList without a word about the second factor", () => {
  it("describes the email link as available and the provider without a refusal", () => {
    renderList({ magicLinkEnabled: true });

    expect(
      screen.getByText(
        "Always available: you sign in with a link sent to your email address.",
      ),
    ).toBeVisible();
    expect(
      screen.queryByText(
        "Not available while two-factor authentication is on.",
      ),
    ).not.toBeInTheDocument();
  });
});
