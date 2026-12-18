import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const { mockSignInForm, moduleSlots } = vi.hoisted(() => ({
  mockSignInForm: vi.fn(),
  moduleSlots: [] as Record<string, unknown>[],
}));

vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
}));

vi.mock("@/features/auth/components/sign-in-form", () => ({
  SignInForm: (props: { next?: string }) => {
    mockSignInForm(props);
    return <div data-testid="sign-in-form" />;
  },
}));

import SignInPage from "../page";

async function renderPage(searchParams: Record<string, string | string[]>) {
  const page = await SignInPage({
    params: Promise.resolve({ locale: "pl" }),
    searchParams: Promise.resolve(searchParams),
  });
  return render(page);
}

function receivedNext(): unknown {
  expect(mockSignInForm).toHaveBeenCalled();
  return mockSignInForm.mock.calls[0]?.[0].next;
}

describe("sign-in page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders the sign-in form", async () => {
    const { getByTestId } = await renderPage({});

    expect(getByTestId("sign-in-form")).toBeInTheDocument();
  });

  it("passes the next query parameter to the form", async () => {
    await renderPage({ next: "/accept-invitation/inv-1" });

    expect(receivedNext()).toBe("/accept-invitation/inv-1");
  });

  it("uses the first entry when next is repeated", async () => {
    await renderPage({ next: ["a", "b"] });

    expect(receivedNext()).toBe("a");
  });

  it("passes undefined without a query", async () => {
    await renderPage({});

    expect(receivedNext()).toBeUndefined();
  });

  it("ignores unrelated query parameters", async () => {
    await renderPage({ other: "/accept-invitation/inv-1" });

    expect(receivedNext()).toBeUndefined();
  });

  it("passes the raw value through and leaves validation to the form", async () => {
    await renderPage({ next: "//evil.example" });

    expect(receivedNext()).toBe("//evil.example");
  });
});
