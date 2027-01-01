import { render, screen } from "@testing-library/react";
import { isValidElement, type ComponentType, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleKey, PermissionKey } from "@/extension-points.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const io = vi.hoisted(() => ({
  modules: [] as ModuleDef[],
  exports: [] as unknown[],
  getSession: vi.fn(),
  findMember: vi.fn(),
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
} from "@/shared/lib/list/list-export";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES } from "../../__tests__/export-intl-fixture";
import listExportModule from "../../module";
import { slots } from "../../slots";
import { ListExportButton } from "../list-export-button";

const customersModule: ModuleDef = {
  key: "customers",
  nav: [],
  routePrefixes: ["/customers"],
  permissions: {
    "customers.export": { defaultRoles: ["owner"], labelKey: "export" },
  },
};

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

async function slotButton(list: string): Promise<ReactNode> {
  const button = slots.find(({ id }) => id === "list-export.button");
  const loaded = await button?.component();
  const Component = loaded?.default as unknown as (props: {
    list: string;
  }) => ReactNode | Promise<ReactNode>;
  const element = await Component({ list });
  return isValidElement<{ exportKey: string }>(element) &&
    element.type === (ListExportButton as unknown as ComponentType)
    ? ListExportButton(element.props)
    : element;
}

async function show(list: string) {
  const button = await slotButton(list);
  return render(
    <TestIntlProvider locale="en" messages={MESSAGES.en}>
      {button}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  useModules(listExportModule, customersModule);
  io.exports.splice(0, io.exports.length, {
    module: "customers",
    value: {
      load: async () => ({
        listExports: [
          defineListExport<string>({
            key: "customers.list",
            source: defineListSource<string>({
              module: "customers" as string as ModuleKey,
              groups: () => [{ count: async () => 0, find: async () => [] }],
            }),
            permission: "customers.export" as string as PermissionKey,
            columns: [{ key: "name", type: "text", value: (name) => name }],
          }),
        ],
      }),
    },
  });
  signIn("owner");
});

describe("the slots of the module list-export", () => {
  it("have one button of a list, for every role", () => {
    expect(
      slots.map(({ slot, id, priority, roles }) => ({
        slot,
        id,
        priority,
        roles,
      })),
    ).toEqual([
      {
        slot: "app.list.actions",
        id: "list-export.button",
        priority: 50,
        roles: undefined,
      },
    ]);
  });
});

describe("the button in the slot of a list", () => {
  it("exports the list of the slot", async () => {
    expect(await slotButton("customers.list")).toMatchObject({
      props: { exportKey: "customers.list", formats: ["xlsx", "csv"] },
    });

    await show("customers.list");

    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it.each(["customers.nothing", "invoices.list", "customers", ""])(
    "is not there for %j, a list without an export",
    async (list) => {
      expect((await show(list)).container).toBeEmptyDOMElement();
    },
  );

  it("is not there without the permission of the export", async () => {
    signIn("member");

    expect((await show("customers.list")).container).toBeEmptyDOMElement();
  });

  it("is not there when the module list-export is off", async () => {
    useModules(customersModule);

    expect((await show("customers.list")).container).toBeEmptyDOMElement();
  });
});
