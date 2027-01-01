// @vitest-environment node
import { AsyncLocalStorage } from "node:async_hooks";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession } = vi.hoisted(() => ({ mockGetSession: vi.fn() }));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "session=anna" }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/shared/lib/prisma", async () => ({
  prisma: (await import("./request-principal-fixture")).database.prisma,
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));

import { withRequest } from "@/test/request-scope";
import { getOrgContext } from "../org-context";
import { readAuthoritativeSession } from "../request-auth";
import { runWithRequestPrincipal } from "../request-principal";
import { NoSessionHereError, runWithoutSession } from "../without-session";
import {
  annaSession,
  basiaInA,
  seedDatabase,
} from "./request-principal-fixture";

const NO_SESSION = {
  name: "NoSessionHereError",
  message: expect.stringContaining("no session here"),
};

const readers: [string, () => Promise<unknown>][] = [
  ["getOrgContext", () => getOrgContext()],
  ["readAuthoritativeSession", () => readAuthoritativeSession()],
];

beforeEach(() => {
  seedDatabase();
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue(annaSession());
});

describe.each(readers)("%s without a session", (_name, read) => {
  it("is refused with an error that says why", async () => {
    await expect(runWithoutSession(async () => read())).rejects.toMatchObject(
      NO_SESSION,
    );
    await expect(runWithoutSession(async () => read())).rejects.toBeInstanceOf(
      NoSessionHereError,
    );
  });

  it("is refused after an await", async () => {
    await expect(
      runWithoutSession(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        return read();
      }),
    ).rejects.toMatchObject(NO_SESSION);
  });

  it("is refused when the request has a principal, set outside or inside", async () => {
    await expect(
      runWithRequestPrincipal(basiaInA(), () =>
        runWithoutSession(async () => read()),
      ),
    ).rejects.toMatchObject(NO_SESSION);
    await expect(
      runWithoutSession(async () =>
        runWithRequestPrincipal(basiaInA(), async () => read()),
      ),
    ).rejects.toMatchObject(NO_SESSION);
  });

  it("is refused when the same request read the session before", async () => {
    await withRequest(async () => {
      await expect(read()).resolves.not.toBeNull();
      await expect(runWithoutSession(async () => read())).rejects.toMatchObject(
        NO_SESSION,
      );
      await expect(read()).resolves.not.toBeNull();
    });
  });
});

describe("outside of a run without a session", () => {
  async function expectAnna(): Promise<void> {
    await expect(readAuthoritativeSession()).resolves.toMatchObject({
      user: { id: "user-anna" },
    });
    await expect(getOrgContext()).resolves.toMatchObject({
      userId: "user-anna",
      organizationId: "org-b",
    });
  }

  it("the session is there before and after the run", async () => {
    await expectAnna();
    await expect(runWithoutSession(async () => "done")).resolves.toBe("done");
    await expectAnna();
  });

  it("the session is there after a run that failed, with its own error", async () => {
    const failure = new Error("the page failed");

    await expect(
      runWithoutSession(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    await expectAnna();
  });

  it("the session is there while another run still goes on", async () => {
    let finish: () => void = () => undefined;
    const running = runWithoutSession(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await expectAnna();
    finish();
    await running;
  });

  it("a principal keeps its context", async () => {
    await runWithoutSession(async () => undefined);

    await expect(
      runWithRequestPrincipal(basiaInA(), () => getOrgContext()),
    ).resolves.toMatchObject({ userId: "user-basia", organizationId: "org-a" });
  });
});

describe("two bundled copies of the module", () => {
  it("find the run under a name that nothing else uses", async () => {
    const shared = globalThis as { [key: symbol]: unknown };
    const store = shared[Symbol.for("gatojs.without-session")];

    expect(store).toBeInstanceOf(AsyncLocalStorage);
    await runWithoutSession(async () => {
      expect((store as AsyncLocalStorage<unknown>).getStore()).toBe(true);
    });
  });

  it("share one run, so the readers of the other copy refuse too", async () => {
    vi.resetModules();
    const copy = await import("../without-session");

    expect(copy.runWithoutSession).not.toBe(runWithoutSession);
    for (const [, read] of readers) {
      await expect(
        copy.runWithoutSession(async () => read()),
      ).rejects.toMatchObject(NO_SESSION);
    }
  });
});
