import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockSocial } = vi.hoisted(() => ({ mockSocial: vi.fn() }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { social: mockSocial, email: vi.fn() } },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { SocialProviderButtons } from "../social-provider-buttons";

const INV_A = "11111111-1111-4111-8111-111111111111";

const google = { id: "google", label: "Google" };
const github = { id: "github", label: "GitHub" };
const gitlab = { id: "gitlab", label: "GitLab" };

type Props = React.ComponentProps<typeof SocialProviderButtons>;

function renderButtons(props: Partial<Props>, locale: "en" | "pl" = "en") {
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      <SocialProviderButtons
        providers={[google]}
        mode="sign-in"
        locale={locale}
        {...props}
      />
    </TestIntlProvider>,
  );
}

describe("SocialProviderButtons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSocial.mockResolvedValue({ data: {}, error: null });
  });

  it("renders one button per provider in the given order with English labels", () => {
    renderButtons({ providers: [github, google] });

    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Continue with GitHub", "Continue with Google"]);
  });

  it("renders Polish labels", () => {
    renderButtons({ providers: [google, github] }, "pl");

    expect(
      screen.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Kontynuuj przez Google", "Kontynuuj przez GitHub"]);
  });

  it("uses the configured label for a provider without a bundled icon", () => {
    renderButtons({ providers: [gitlab] });

    expect(
      screen.getByRole("button", { name: "Continue with GitLab" }),
    ).toBeInTheDocument();
  });

  it("renders nothing without providers", () => {
    const { container } = renderButtons({ providers: [] });

    expect(container).toBeEmptyDOMElement();
  });

  it("renders every button as a non-submitting button", () => {
    renderButtons({ providers: [google, github, gitlab] });

    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveAttribute("type", "button");
    }
  });

  it("starts a sign-in with the locale-prefixed callback and error urls", async () => {
    const user = userEvent.setup();
    renderButtons({ next: "/users" });

    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    expect(mockSocial).toHaveBeenCalledTimes(1);
    expect(mockSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/en/users",
      errorCallbackURL: "/en/sign-in?provider=google&next=%2Fusers",
      requestSignUp: false,
      additionalData: {},
    });
  });

  it("sends the clicked provider only", async () => {
    const user = userEvent.setup();
    renderButtons({ providers: [google, github], locale: "pl" }, "pl");

    await user.click(
      screen.getByRole("button", { name: "Kontynuuj przez GitHub" }),
    );

    expect(mockSocial).toHaveBeenCalledTimes(1);
    expect(mockSocial).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in?provider=github",
      requestSignUp: false,
      additionalData: {},
    });
  });

  it.each([
    ["a protocol-relative url", "//evil.example"],
    ["an absolute url", "https://evil.example"],
    ["a slash and a backslash", "/\\evil.example"],
    ["a control character", "/ok\nx"],
    ["600 characters", `/${"a".repeat(599)}`],
  ])("falls back to the home path when next is %s", async (_label, next) => {
    const user = userEvent.setup();
    renderButtons({ next, locale: "pl" }, "pl");

    await user.click(
      screen.getByRole("button", { name: "Kontynuuj przez Google" }),
    );

    expect(mockSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in?provider=google",
      requestSignUp: false,
      additionalData: {},
    });
  });

  it("requests sign-up and carries the invitation id on sign-up", async () => {
    const user = userEvent.setup();
    renderButtons({ mode: "sign-up", invitationId: INV_A, locale: "pl" }, "pl");

    await user.click(
      screen.getByRole("button", { name: "Kontynuuj przez Google" }),
    );

    expect(mockSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: `/sign-up?invitationId=${INV_A}&provider=google`,
      requestSignUp: true,
      additionalData: { invitationId: INV_A },
    });
  });

  it("requests sign-up without additional data when there is no invitation", async () => {
    const user = userEvent.setup();
    renderButtons({ mode: "sign-up", locale: "pl" }, "pl");

    await user.click(
      screen.getByRole("button", { name: "Kontynuuj przez Google" }),
    );

    expect(mockSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-up?provider=google",
      requestSignUp: true,
      additionalData: {},
    });
  });

  it("never renders a form and never posts to a provider host", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    const { container } = renderButtons({ providers: [google, github] });

    await user.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );

    expect(container.querySelector("form")).toBeNull();
    expect(within(container).queryByRole("link")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockSocial).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });
});
