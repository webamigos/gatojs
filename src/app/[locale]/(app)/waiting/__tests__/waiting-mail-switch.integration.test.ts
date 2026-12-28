import type { ComponentProps } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectState } from "@/features/workflows/__tests__/mail-switch-page-fixture";

vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("@/features/workflows/__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/i18n/routing", async () => {
  const { createElement: element } = await import("react");
  return {
    redirect: ({ href }: { href: string }) => {
      throw new Error(`NEXT_REDIRECT ${href}`);
    },
    useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
    Link: (props: ComponentProps<"a">) => element("a", props),
  };
});
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "@/features/workflows/__tests__/invoice-world-fixture";
import { saveSetting } from "@/features/workflows/__tests__/mail-setting-rows-fixture";
import type { TestLocale } from "@/features/workflows/__tests__/request-intl-fixture";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type * as RequestAuthModule from "@/shared/lib/auth/request-auth";
import { prisma } from "@/shared/lib/prisma";

const ON: ProjectState = { hasJobRuntime: true, schedule: { enabled: true } };
const NAME = "E-mail me when something new is waiting";

let world: InvoiceWorld;

beforeEach(async () => {
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

// WHY: the app reads its config once, at the start, so each state of the project loads the page anew;
// vitest keeps the result of a mock factory after resetModules, so these mocks are registered again.
function mockProject(state: ProjectState): void {
  vi.doMock("@/gato.config", async () => {
    const { projectConfig } =
      await import("@/features/workflows/__tests__/mail-switch-page-fixture");
    return {
      default: {
        ...projectConfig(state),
        security: { requestTenantGuard: "error" },
      },
    };
  });
  vi.doMock("@/server-registry.generated", async () => {
    const { switchRegistry } =
      await import("@/features/workflows/__tests__/mail-switch-page-fixture");
    return switchRegistry(state);
  });
  vi.doMock(
    "next-intl/server",
    async () =>
      (await import("@/features/workflows/__tests__/waiting-session-fixture"))
        .waitingIntl,
  );
  vi.doMock("@/shared/lib/auth", async () => {
    const { probe } =
      await import("@/features/workflows/__tests__/requests-module-fixture");
    return { auth: { api: { getSession: async () => probe.session } } };
  });
  // WHY: request-auth imports auth on each read, and vitest gives the real module to parallel imports.
  vi.doMock("@/shared/lib/auth/request-auth", async (importOriginal) => {
    const { probe } =
      await import("@/features/workflows/__tests__/requests-module-fixture");
    return {
      ...(await importOriginal<typeof RequestAuthModule>()),
      readAuthoritativeSession: async () => probe.session,
    };
  });
}

async function openPage(
  state: ProjectState,
  person: Pick<OrgContext, "userId" | "organizationId"> = world.head,
  { role = "user", locale = "en" }: { role?: string; locale?: TestLocale } = {},
) {
  vi.resetModules();
  mockProject(state);
  const { requestLocale } =
    await import("@/features/workflows/__tests__/request-intl-fixture");
  requestLocale.value = locale;
  const { signInTo } =
    await import("@/features/workflows/__tests__/waiting-session-fixture");
  signInTo(person, role);
  const { shownPage } =
    await import("@/features/workflows/__tests__/waiting-page-fixture");
  const { default: WaitingPage } = await import("../page");
  return shownPage(
    await WaitingPage({ params: Promise.resolve({ locale }) }),
    locale,
  );
}

function stateOf(page: Awaited<ReturnType<typeof openPage>>): string | null {
  return page.getByRole("switch", { name: NAME }).getAttribute("aria-checked");
}

describe("the switch of the mail on the waiting page", () => {
  it.each([
    ["en", "E-mail me when something new is waiting"],
    ["pl", "Wysyłaj mi e-mail, gdy czeka coś nowego"],
  ] as const)(
    "is on in %s for a person without a setting, also when nothing waits",
    async (locale, name) => {
      const page = await openPage(ON, world.head, { locale });

      expect(
        page.getByRole("switch", { name }).getAttribute("aria-checked"),
      ).toBe("true");
    },
  );

  it("is off after this person turned it off in this organization", async () => {
    await saveSetting(world.head, { enabled: false });

    expect(stateOf(await openPage(ON))).toBe("false");
    expect(stateOf(await openPage(ON, world.fin))).toBe("true");
  });

  it("does not follow the setting of another organization", async () => {
    await prisma.member.create({
      data: {
        organizationId: world.orgB,
        userId: world.head.userId,
        role: "member",
      },
    });
    await saveSetting(
      { userId: world.head.userId, organizationId: world.orgB },
      { enabled: false },
    );

    expect(stateOf(await openPage(ON))).toBe("true");
  });

  it("is there with a schedule that the project runs at another time", async () => {
    const page = await openPage({
      hasJobRuntime: true,
      schedule: { enabled: true, cron: "0 * * * *" },
    });

    expect(stateOf(page)).toBe("true");
  });
});

describe("a page without the switch", () => {
  it.each<[string, ProjectState]>([
    [
      "no job runtime is installed",
      { hasJobRuntime: false, schedule: { enabled: true } },
    ],
    [
      "the project does not name the schedule",
      { hasJobRuntime: true, schedule: undefined },
    ],
    [
      "the project turned the schedule off",
      { hasJobRuntime: true, schedule: { enabled: false } },
    ],
    [
      "the project removed the schedule",
      { hasJobRuntime: true, schedule: null },
    ],
    [
      "the project changed only the time of the schedule, which is off by default",
      { hasJobRuntime: true, schedule: { cron: "0 * * * *" } },
    ],
  ])("is shown when %s", async (_name, state) => {
    const page = await openPage(state);

    expect(
      page.getByRole("heading", { level: 1, name: "Waiting for me" }),
    ).toBeDefined();
    expect(page.queryByRole("switch")).toBeNull();
  });

  it("is shown in service mode without a membership, where no mail is ever sent", async () => {
    const page = await openPage(
      ON,
      { userId: world.support, organizationId: world.orgA },
      { role: "superadmin" },
    );

    expect(
      page.getByRole("heading", { level: 1, name: "Waiting for me" }),
    ).toBeDefined();
    expect(page.queryByRole("switch")).toBeNull();
  });
});
