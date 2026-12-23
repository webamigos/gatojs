import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";

// WHY: the auth client keeps the fetch it finds when its module loads, so the stub has to be there first.
const { mockNavigate, mockFetch } = vi.hoisted(() => {
  const mockFetch = vi.fn();
  vi.stubGlobal("fetch", mockFetch);
  return { mockNavigate: vi.fn(), mockFetch };
});

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: mockNavigate,
    replace: mockNavigate,
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { TwoFactorForm } from "../two-factor-form";

const SIGNED_QUERY =
  "?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1";

let seen: { step: string; search: string }[];
let answers: Response[];

function open(): UserEvent {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      <TwoFactorForm />
    </TestIntlProvider>,
  );
  return user;
}

async function send(user: UserEvent, code: string): Promise<void> {
  const input = screen.getByRole("textbox");
  await user.clear(input);
  await user.type(input, code);
  await user.click(screen.getByRole("button", { name: "Confirm" }));
}

function accepted(): Response {
  return Response.json({ token: "t-1", user: { id: "user-anna" } });
}

beforeEach(() => {
  seen = [];
  answers = [];
  window.history.replaceState(null, "", `/en/two-factor${SIGNED_QUERY}`);
  mockNavigate.mockReset();
  mockNavigate.mockImplementation((address: string) => {
    seen.push({ step: `go to ${address}`, search: window.location.search });
  });
  mockFetch.mockImplementation(async (input: RequestInfo | URL) => {
    const address = input instanceof Request ? input.url : String(input);
    seen.push({
      step: new URL(address, "http://localhost:3000").pathname,
      search: window.location.search,
    });
    return answers.shift() ?? Response.json(null);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("TwoFactorForm with the real auth client on a signed address", () => {
  it("still has the whole query when the code is accepted", async () => {
    answers = [accepted()];
    const user = open();

    await send(user, "559145");

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(seen).toEqual([
      { step: "/api/auth/two-factor/verify-totp", search: SIGNED_QUERY },
      { step: "go to /dashboard", search: SIGNED_QUERY },
    ]);
  });

  it("keeps the query through a wrong code and a switch to a backup code", async () => {
    answers = [
      Response.json(
        { code: "INVALID_CODE", message: "Invalid code" },
        { status: 401 },
      ),
      accepted(),
    ];
    const user = open();

    await send(user, "829898");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The code is wrong or was already used. Check that your phone sets its time automatically.",
    );
    await user.click(
      screen.queryByRole("button", { name: "Use a backup code" }) ??
        screen.getByRole("link", { name: "Use a backup code" }),
    );
    await send(user, "aB3dE-fG7hJ");

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(seen).toEqual([
      { step: "/api/auth/two-factor/verify-totp", search: SIGNED_QUERY },
      { step: "/api/auth/two-factor/verify-backup-code", search: SIGNED_QUERY },
      { step: "go to /dashboard", search: SIGNED_QUERY },
    ]);
  });
});
