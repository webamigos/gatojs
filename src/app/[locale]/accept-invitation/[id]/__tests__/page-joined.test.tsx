import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";

const LINK_VALUE =
  "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";
const OTHER_LINK_VALUE =
  "22222222-2222-4222-8222-222222222222_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";

interface Joined {
  linkValue: string;
  userId: string;
  email: string;
}

const { state, mockGetSession, mockHasJoined } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown> },
  mockGetSession: vi.fn(),
  mockHasJoined: vi.fn<(input: Joined) => Promise<boolean>>(),
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return state.config;
  },
}));
vi.mock(
  "@/features/organizations/services/queries/get-joined-invitation-query",
  () => ({ hasJoinedByInvitation: mockHasJoined }),
);
vi.mock("@/features/organizations/components/accept-invitation-button", () => ({
  AcceptInvitationButton: ({ invitationId }: { invitationId: string }) => (
    <button type="button" data-invitation-id={invitationId}>
      accept-button
    </button>
  ),
}));

import AcceptInvitationPage from "../page";

function openPage(locale: "pl" | "en", id: string) {
  return AcceptInvitationPage({ params: Promise.resolve({ locale, id }) });
}

async function renderPage(locale: "pl" | "en", id: string) {
  const page = await openPage(locale, id);
  return render(
    <TestIntlProvider locale={locale} messages={{}}>
      {page}
    </TestIntlProvider>,
  );
}

async function redirectTarget(
  locale: "pl" | "en",
  id: string,
): Promise<string | undefined> {
  const thrown: unknown = await openPage(locale, id).then(
    () => null,
    (error: unknown) => error,
  );
  const digest = String((thrown as { digest?: unknown } | null)?.digest);
  return /^NEXT_REDIRECT;[a-z]+;([^;]+);/.exec(digest)?.[1];
}

describe("accept-invitation page after the invitation was joined", () => {
  beforeEach(() => {
    state.config = {};
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      user: { id: "user-1", email: "invitee@example.com" },
      session: { id: "session-1" },
    });
    mockHasJoined.mockReset();
    mockHasJoined.mockImplementation(
      async ({ linkValue, userId, email }) =>
        linkValue === LINK_VALUE &&
        userId === "user-1" &&
        email === "invitee@example.com",
    );
  });

  it.each([
    ["pl", "/dashboard"],
    ["en", "/en/dashboard"],
  ] as const)(
    "sends the user who joined by the link to the home page in %s",
    async (locale, target) => {
      expect(await redirectTarget(locale, LINK_VALUE)).toBe(target);
    },
  );

  it.each([
    ["pl", "/projects"],
    ["en", "/en/projects"],
  ] as const)(
    "sends the user to the home path of the config in %s",
    async (locale, target) => {
      state.config = { app: { homePath: "/projects" } };

      expect(await redirectTarget(locale, LINK_VALUE)).toBe(target);
    },
  );

  it.each([
    ["another invitation", OTHER_LINK_VALUE],
    ["a malformed link value", "inv-1"],
  ])("shows the button for %s", async (_label, id) => {
    await renderPage("en", id);

    expect(screen.getByText("accept-button")).toHaveAttribute(
      "data-invitation-id",
      id,
    );
  });

  it("shows the button to another signed-in user with the same link", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "user-2", email: "other@example.com" },
      session: { id: "session-2" },
    });

    await renderPage("en", LINK_VALUE);

    expect(screen.getByText("accept-button")).toBeInTheDocument();
  });

  it.each([
    ["no session", null],
    ["a session without a user", { user: null, session: null }],
  ])("shows sign-in and asks nothing with %s", async (_label, session) => {
    mockGetSession.mockResolvedValue(session);
    mockHasJoined.mockResolvedValue(true);

    await renderPage("en", LINK_VALUE);

    expect(
      screen.getByRole("link", { name: "accept-sign-in" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("accept-button")).toBeNull();
    expect(mockHasJoined).not.toHaveBeenCalled();
  });
});
