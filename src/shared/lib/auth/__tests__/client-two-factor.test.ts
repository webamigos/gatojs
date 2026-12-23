import {
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from "vitest";

const assign = vi.fn();
let answer: Record<string, unknown>;

function openPage(pathname: string, search: string): void {
  const origin = "http://localhost:3000";
  vi.stubGlobal("window", {
    location: {
      origin,
      href: `${origin}${pathname}${search}`,
      pathname,
      search,
      assign,
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
}

async function signIn(): Promise<void> {
  const { authClient } = await import("../client");
  await authClient.signIn.email({
    email: "anna@example.com",
    password: "Password-123",
  });
}

beforeEach(() => {
  vi.resetModules();
  assign.mockReset();
  vi.stubGlobal("fetch", async () => Response.json(answer));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("authClient two-factor", () => {
  it("types the calls the code page and the account page send", () => {
    type TwoFactor = (typeof import("../client"))["authClient"]["twoFactor"];

    expectTypeOf<Parameters<TwoFactor["enable"]>[0]>().toHaveProperty(
      "password",
    );
    expectTypeOf<Parameters<TwoFactor["verifyTotp"]>[0]>().toHaveProperty(
      "code",
    );
    expectTypeOf<Parameters<TwoFactor["verifyBackupCode"]>[0]>().toHaveProperty(
      "code",
    );
  });

  it("leaves for the code page when the password needs a code", async () => {
    answer = { twoFactorRedirect: true, twoFactorMethods: ["totp"] };
    openPage("/en/sign-in", "?next=/invoices");

    await signIn();

    expect(assign.mock.calls).toEqual([["/en/two-factor?next=%2Finvoices"]]);
  });

  it("reads the address at the moment of the answer, not at load", async () => {
    answer = { twoFactorRedirect: true, twoFactorMethods: ["totp"] };
    openPage("/en/sign-in", "?next=/invoices");
    await import("../client");
    openPage("/sign-in", "?next=/account");

    await signIn();

    expect(assign.mock.calls).toEqual([["/two-factor?next=%2Faccount"]]);
  });

  it("stays on the page after a sign-in without a code", async () => {
    answer = { redirect: false, token: "t-1", user: { id: "u-1" } };
    openPage("/en/sign-in", "?next=/invoices");

    await signIn();

    expect(assign.mock.calls).toEqual([]);
  });
});
