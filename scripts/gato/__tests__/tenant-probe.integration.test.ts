import { isValidElement, type ReactNode } from "react";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { withRequest } from "@/test/request-scope";
import {
  countInAction,
  countInScopedAction,
} from "../e2e/overlay/src/app/[locale]/(app)/tenant-probe/actions";
import { GET } from "../e2e/overlay/src/app/[locale]/(app)/tenant-probe/count/route";
import TenantProbePage from "../e2e/overlay/src/app/[locale]/(app)/tenant-probe/page";
import { ProbeChild } from "../e2e/overlay/src/app/[locale]/(app)/tenant-probe/probe-child";

let organizationA: string;
let organizationB: string;

function signInAs(userId: string, organizationId: string, role = "user"): void {
  currentSession.value = {
    user: { id: userId, role },
    session: { activeOrganizationId: organizationId },
  };
}

function textOf(node: ReactNode, testId: string): string | undefined {
  if (Array.isArray(node)) {
    return node
      .map((item: ReactNode) => textOf(item, testId))
      .find((text) => text !== undefined);
  }
  if (!isValidElement<Record<string, ReactNode>>(node)) {
    return undefined;
  }
  return node.props["data-testid"] === testId
    ? renderToStaticMarkup(node.props.children)
    : textOf(node.props.children, testId);
}

function renderProbe(organizationId: string) {
  return withRequest(async () => {
    const page = await TenantProbePage({
      searchParams: Promise.resolve({ organization: organizationId }),
    });
    const child = await ProbeChild({ organizationId, renderId: "render-1" });
    return {
      page: textOf(page, "probe-page"),
      child: textOf(child, "probe-child"),
    };
  });
}

function formFor(organizationId: string): FormData {
  const form = new FormData();
  form.set("organization", organizationId);
  return form;
}

async function askRoute(query: string): Promise<unknown> {
  const response = await GET(
    new NextRequest(`http://localhost/en/tenant-probe/count?${query}`),
  );
  return response.json();
}

beforeEach(async () => {
  await resetDatabase();
  const ada = await createUser({ email: "ada@a.example" });
  const bo = await createUser({ email: "bo@b.example" });
  const cy = await createUser({ email: "cy@b.example" });
  const a = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ada.id, role: "owner" }],
  });
  const b = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: bo.id, role: "owner" },
      { userId: cy.id, role: "member" },
    ],
  });
  organizationA = a.id;
  organizationB = b.id;
  signInAs(ada.id, a.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tenant probe of the fixture build on a real database", () => {
  it("counts the own organization in the page and its child", async () => {
    await expect(renderProbe(organizationA)).resolves.toEqual({
      page: "1",
      child: "1",
    });
  });

  it("refuses another organization in the page and its child", async () => {
    await expect(renderProbe(organizationB)).resolves.toEqual({
      page: "refused",
      child: "refused",
    });
  });

  it("follows the entered organization of a superadmin in service mode", async () => {
    const root = await createUser({
      email: "root@service.example",
      role: "superadmin",
    });
    signInAs(root.id, organizationB, "superadmin");

    await expect(renderProbe(organizationB)).resolves.toEqual({
      page: "2",
      child: "2",
    });
    await expect(renderProbe(organizationA)).resolves.toEqual({
      page: "refused",
      child: "refused",
    });
  });

  it("refuses another organization in an action only inside the wrapper", async () => {
    await expect(countInAction("idle", formFor(organizationB))).resolves.toBe(
      "2",
    );
    await expect(
      countInScopedAction("idle", formFor(organizationB)),
    ).resolves.toBe("refused");
    await expect(
      countInScopedAction("idle", formFor(organizationA)),
    ).resolves.toBe("1");
  });

  it("refuses another organization in a route handler only inside the wrapper", async () => {
    await expect(askRoute(`organization=${organizationB}`)).resolves.toEqual({
      members: "2",
    });
    await expect(
      askRoute(`organization=${organizationB}&scoped=true`),
    ).resolves.toEqual({ members: "refused" });
    await expect(
      askRoute(`organization=${organizationA}&scoped=true`),
    ).resolves.toEqual({ members: "1" });
  });
});
