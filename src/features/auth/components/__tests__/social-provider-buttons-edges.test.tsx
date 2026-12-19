import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import { useSocialErrorToast } from "../use-social-error-toast";

const { mockSocial, toastError } = vi.hoisted(() => ({
  mockSocial: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: toastError } }));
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
const GENERIC_EN =
  "Could not sign in with the external provider. Try again or use your password.";
const messages = { ...coreEn, auth: authEn };

type Props = React.ComponentProps<typeof SocialProviderButtons>;

function renderButtons(props: Partial<Props>) {
  return render(
    <TestIntlProvider locale="en" messages={messages}>
      <SocialProviderButtons
        providers={[{ id: "google", label: "Google" }]}
        mode="sign-in"
        locale="en"
        {...props}
      />
    </TestIntlProvider>,
  );
}

async function clickGoogle() {
  await userEvent.click(
    screen.getByRole("button", { name: "Continue with Google" }),
  );
}

describe("SocialProviderButtons additionalData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSocial.mockResolvedValue({ data: {}, error: null });
  });

  it("sends empty additionalData in sign-in mode even with an invitationId", async () => {
    renderButtons({ mode: "sign-in", invitationId: INV_A });

    await clickGoogle();

    expect(mockSocial).toHaveBeenCalledTimes(1);
    expect(mockSocial.mock.calls[0][0].additionalData).toStrictEqual({});
  });

  it("sends empty additionalData in sign-up mode without an invitationId", async () => {
    renderButtons({ mode: "sign-up" });

    await clickGoogle();

    expect(mockSocial.mock.calls[0][0].additionalData).toStrictEqual({});
  });

  it("sends the invitationId in sign-up mode", async () => {
    renderButtons({ mode: "sign-up", invitationId: INV_A });

    await clickGoogle();

    expect(mockSocial.mock.calls[0][0].additionalData).toStrictEqual({
      invitationId: INV_A,
    });
  });
});

describe("SocialProviderButtons failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows only the generic toast when sign-in resolves with an error", async () => {
    mockSocial.mockResolvedValue({ error: { message: "x" } });
    renderButtons({});

    await clickGoogle();

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(toastError).toHaveBeenCalledWith(GENERIC_EN);
    expect(JSON.stringify(toastError.mock.calls)).not.toContain('"x"');
  });

  it("shows the generic toast once when sign-in rejects", async () => {
    mockSocial.mockRejectedValue(new Error("network down"));
    renderButtons({});

    await clickGoogle();

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(toastError).toHaveBeenCalledWith(GENERIC_EN);
    expect(JSON.stringify(toastError.mock.calls)).not.toContain("network down");
  });

  it("shows no toast when sign-in resolves with undefined", async () => {
    mockSocial.mockResolvedValue(undefined);
    renderButtons({});

    await clickGoogle();

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("shows no toast when sign-in resolves with a null error", async () => {
    mockSocial.mockResolvedValue({ data: {}, error: null });
    renderButtons({});

    await clickGoogle();

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(toastError).not.toHaveBeenCalled();
  });
});

function ErrorToastProbe() {
  useSocialErrorToast({ key: "auth.error-social-generic" });
  return null;
}

describe("social error toast under StrictMode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the callback error toast exactly once", () => {
    render(
      <StrictMode>
        <TestIntlProvider locale="en" messages={messages}>
          <ErrorToastProbe />
        </TestIntlProvider>
      </StrictMode>,
    );

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(GENERIC_EN);
  });
});
