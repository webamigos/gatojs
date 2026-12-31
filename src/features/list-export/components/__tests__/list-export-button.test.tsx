import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleKey, PermissionKey } from "@/extension-points.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const io = vi.hoisted(() => ({
  modules: [] as ModuleDef[],
  exports: [] as unknown[],
  getSession: vi.fn(),
  findMember: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock("@/modules.data.generated", () => ({ modules: io.modules }));
vi.mock("@/modules.generated", () => ({ moduleListExports: io.exports }));
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: {},
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/export-intl-fixture")).exportIntl,
);
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: io.getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: { findFirst: io.findMember },
    organization: { findUnique: async () => ({ timezone: null }) },
  },
}));

import {
  defineListExport,
  defineListSource,
  type ListExport,
} from "@/shared/lib/list/list-export";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES } from "../../__tests__/export-intl-fixture";
import listExportModule from "../../module";
import { ListExportButton } from "../list-export-button";

const EVERY_ROLE = ["owner", "admin", "member"] as const;

const customersModule: ModuleDef = {
  key: "customers",
  nav: [],
  routePrefixes: ["/customers"],
  permissions: {
    "customers.export": { defaultRoles: ["owner"], labelKey: "export" },
  },
};
const customersForOwners: ModuleDef = {
  ...customersModule,
  roles: ["owner"],
  permissions: {
    "customers.export": { defaultRoles: [...EVERY_ROLE], labelKey: "export" },
  },
};
const reportsModule: ModuleDef = {
  key: "reports",
  nav: [],
  routePrefixes: [],
  permissions: {
    "reports.export": { defaultRoles: [...EVERY_ROLE], labelKey: "export" },
  },
};

function register(change: Partial<ListExport<string>> = {}) {
  const definition = defineListExport<string>({
    key: "customers.list",
    source: defineListSource<string>({
      module: "customers" as string as ModuleKey,
      groups: () => [{ count: async () => 0, find: async () => [] }],
    }),
    permission: "customers.export" as string as PermissionKey,
    columns: [{ key: "name", type: "text", value: (name) => name }],
    ...change,
  });
  io.exports.splice(0, io.exports.length, {
    module: "customers",
    value: { load: async () => ({ listExports: [definition] }) },
  });
}

function useModules(...modules: ModuleDef[]) {
  io.modules.splice(0, io.modules.length, ...modules);
}

function signIn(memberRole: "owner" | "member") {
  io.getSession.mockResolvedValue({
    user: {
      id: "01a27925-0900-7000-8000-000000000001",
      role: "user",
      banned: false,
      banExpires: null,
    },
    session: {
      id: "session-1",
      activeOrganizationId: "01a27925-0900-7000-8000-0000000000a1",
    },
  });
  io.findMember.mockResolvedValue({ role: memberRole });
}

async function show() {
  const button = await ListExportButton({ exportKey: "customers.list" });
  return render(
    <TestIntlProvider locale="en" messages={MESSAGES.en}>
      {button}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  useModules(listExportModule, customersModule, reportsModule);
  register();
  signIn("owner");
  io.fetch.mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", io.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ListExportButton without the right to export", () => {
  it("shows nothing without the permission of the export", async () => {
    signIn("member");

    expect((await show()).container).toBeEmptyDOMElement();
  });

  it("shows nothing with a permission of an open module when the module of the list is closed to the person", async () => {
    signIn("member");
    useModules(listExportModule, customersForOwners, reportsModule);
    register({ permission: "reports.export" as string as PermissionKey });

    expect((await show()).container).toBeEmptyDOMElement();
  });

  it("shows nothing when the module of the list is off", async () => {
    useModules(listExportModule, reportsModule);
    register({ permission: "reports.export" as string as PermissionKey });

    expect((await show()).container).toBeEmptyDOMElement();
  });

  it("shows nothing when the module list-export is off", async () => {
    useModules(customersModule, reportsModule);

    expect((await show()).container).toBeEmptyDOMElement();
  });
});

describe("ListExportButton with the right to export", () => {
  it.each([
    [
      "the formats of the export",
      { formats: ["csv", "xlsx"] as const },
      ["CSV (.csv)", "Excel (.xlsx)"],
    ],
    [
      "both formats of an export that names none",
      {},
      ["Excel (.xlsx)", "CSV (.csv)"],
    ],
  ])("shows a menu with %s in their order", async (_label, change, items) => {
    register(change);
    await show();

    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent),
    ).toEqual(items);
  });

  it("asks for its own export in the only format", async () => {
    register({ formats: ["csv"] });
    await show();

    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(io.fetch).toHaveBeenCalledTimes(1));
    expect(String(io.fetch.mock.calls[0][0])).toMatch(
      /\/api\/list-exports\/customers\.list\?/,
    );
  });
});

describe("ListExportButton with a wrong key", () => {
  it.each([
    ["customers.nothing", "There is no export customers.nothing"],
    ["invoices.list", "There is no export invoices.list"],
  ])("refuses %s as a mistake in the code", async (exportKey, message) => {
    await expect(ListExportButton({ exportKey })).rejects.toMatchObject({
      name: "ListExportError",
      message,
    });
  });
});
