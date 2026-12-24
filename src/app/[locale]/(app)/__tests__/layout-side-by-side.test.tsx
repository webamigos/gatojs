import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import enMessages from "@/app/messages/en.json";

type Read = "context" | "user" | "switcher";

const { started, gates, results, mockRedirect, readShell } = vi.hoisted(() => {
  const started: string[] = [];
  const gates = {} as Record<string, Promise<void>>;
  const results = {} as Record<string, () => unknown>;
  return {
    started,
    gates,
    results,
    mockRedirect: vi.fn((args: unknown) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { args });
    }),
    readShell: (read: string) => async () => {
      started.push(read);
      await gates[read];
      return results[read]?.();
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUserWithImpersonation: readShell("user"),
}));
vi.mock("@/shared/lib/auth/org-context", () => {
  class NoOrganizationError extends Error {
    name = "NoOrganizationError";
  }
  return { NoOrganizationError, getOrgContext: readShell("context") };
});
vi.mock(
  "@/features/organizations/services/queries/switchable-organizations-query",
  () => ({ getSwitchableOrganizationsQuery: readShell("switcher") }),
);
vi.mock("@/shared/components/app-sidebar", () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => children,
  MobileHeader: () => null,
  AppSidebar: ({
    userName,
    organizationSwitcher,
  }: {
    userName: string;
    organizationSwitcher: React.ReactNode;
  }) => (
    <aside>
      <span>{userName}</span>
      {organizationSwitcher}
    </aside>
  ),
}));
vi.mock("@/features/users/components/impersonation-banner", () => ({
  ImpersonationBanner: () => null,
}));
vi.mock("@/features/organizations/components/org-switcher", () => ({
  OrgSwitcher: ({ organizations }: { organizations: { name: string }[] }) =>
    organizations.map(({ name }) => <span key={name}>{name}</span>),
}));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import AppLayout from "../layout";

const unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

function eventLoopTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function hold(...reads: Read[]): () => void {
  let release = () => undefined as void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  for (const read of reads) {
    gates[read] = gate;
  }
  return release;
}

function fail(error: Error): () => never {
  return () => {
    throw error;
  };
}

function openLayout() {
  return AppLayout({
    children: <p>page</p>,
    params: Promise.resolve({ locale: "en" }),
  });
}

function outcomeOfLayout(): Promise<unknown> {
  return openLayout().catch((error: unknown) => error);
}

beforeEach(() => {
  started.length = 0;
  unhandled.length = 0;
  hold("context", "user", "switcher")();
  results.context = () => ({
    userId: "u-ann",
    organizationId: "org-acme",
    orgRole: "member",
    memberRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
  });
  results.user = () => ({
    user: { id: "u-ann", name: "Ann", email: "ann@acme.example" },
    impersonatedBy: null,
    expiresAt: null,
    impersonationReason: null,
  });
  results.switcher = () => [{ id: "org-acme", name: "Acme", isMember: true }];
  process.on("unhandledRejection", recordUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", recordUnhandled);
});

describe("the three reads of the shell", () => {
  it.each(["context", "user", "switcher"] as const)(
    "have all started while the %s read is blocked, and the page renders after it",
    async (blocked) => {
      const release = hold(blocked);

      const layout = openLayout();
      await eventLoopTurn();
      const startedWhileBlocked = [...started];
      release();
      render(
        <TestIntlProvider locale="en" messages={enMessages}>
          {await layout}
        </TestIntlProvider>,
      );

      expect(startedWhileBlocked).toHaveLength(3);
      expect(startedWhileBlocked).toEqual(
        expect.arrayContaining(["context", "user", "switcher"]),
      );
      expect(started).toHaveLength(3);
      expect(screen.getByText("Ann")).toBeInTheDocument();
      expect(screen.getByText("Acme")).toBeInTheDocument();
      expect(screen.getByText("page")).toBeInTheDocument();
    },
  );
});

describe("a user without an organization", () => {
  const otherReads: [string, () => unknown, () => unknown][] = [
    [
      "return data",
      () => ({ user: { id: "u-ann", name: "Ann" }, impersonatedBy: null }),
      () => [{ id: "org-acme", name: "Acme", isMember: true }],
    ],
    [
      "return no user and no organizations",
      () => ({ user: null, impersonatedBy: null }),
      () => [],
    ],
    [
      "both fail",
      fail(new Error("user read failed")),
      fail(new Error("switcher read failed")),
    ],
  ];

  beforeEach(() => {
    results.context = () => {
      throw new NoOrganizationError();
    };
  });

  it.each(otherReads)(
    "is redirected to /no-organization when the other reads %s before the context is refused",
    async (_label, user, switcher) => {
      results.user = user;
      results.switcher = switcher;
      const refuseContext = hold("context");

      const outcome = outcomeOfLayout();
      await eventLoopTurn();
      refuseContext();

      expect(await outcome).toMatchObject({
        message: "NEXT_REDIRECT",
        args: { href: "/no-organization", locale: "en" },
      });
      await eventLoopTurn();
      expect(mockRedirect).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    },
  );

  it.each(otherReads)(
    "is redirected to /no-organization when the other reads %s after the context is refused",
    async (_label, user, switcher) => {
      results.user = user;
      results.switcher = switcher;
      const finishOtherReads = hold("user", "switcher");

      const outcome = outcomeOfLayout();
      await eventLoopTurn();
      finishOtherReads();

      expect(await outcome).toMatchObject({
        message: "NEXT_REDIRECT",
        args: { href: "/no-organization", locale: "en" },
      });
      await eventLoopTurn();
      expect(mockRedirect).toHaveBeenCalledTimes(1);
      expect(unhandled).toEqual([]);
    },
  );
});

describe("a visitor without a session", () => {
  it("gets the sign-in redirect of the context, also when the other reads answer first", async () => {
    const signInRedirect = Object.assign(new Error("NEXT_REDIRECT"), {
      args: { href: "/sign-in", locale: "en" },
    });
    results.context = fail(signInRedirect);
    results.user = () => ({ user: null, impersonatedBy: null });
    results.switcher = () => [];
    const redirectFromContext = hold("context");

    const outcome = outcomeOfLayout();
    await eventLoopTurn();
    redirectFromContext();

    expect(await outcome).toMatchObject({
      message: "NEXT_REDIRECT",
      args: { href: "/sign-in", locale: "en" },
    });
  });
});

describe("a read that fails for a user with an organization", () => {
  it.each([
    ["switcher", "before", ["context", "user"]],
    ["switcher", "after", ["switcher"]],
    ["user", "before", ["context", "switcher"]],
    ["user", "after", ["user"]],
  ] as ["switcher" | "user", string, Read[]][])(
    "the %s read, %s the others finish, ends in the error page and leaves no unhandled rejection",
    async (failing, _when, held) => {
      results[failing] = fail(new Error("db down"));
      const release = hold(...held);

      const outcome = outcomeOfLayout();
      await eventLoopTurn();
      release();

      expect(await outcome).toMatchObject({ message: "db down" });
      await eventLoopTurn();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(unhandled).toEqual([]);
    },
  );
});
