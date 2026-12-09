import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const { clientModuleSlots, slotReads, addCountingContribution } = vi.hoisted(
  () => {
    function text(value: string) {
      return function Text() {
        return <p data-testid="contribution">{value}</p>;
      };
    }
    function entry(module: string, id: string, slot: string, roles?: string[]) {
      const Component = text(id);
      return {
        slot,
        id,
        priority: 1,
        roles,
        component: () => Promise.resolve({ default: Component }),
        module,
        kind: "client",
      };
    }
    const slotReads = { count: 0 };
    const list: unknown[] = [
      entry("dashboard", "dashboard.a", "dashboard.sections"),
      entry("users", "users.card", "dashboard.sections"),
      entry("dashboard", "dashboard.owner-card", "dashboard.sections", [
        "owner",
      ]),
      entry("invoices", "invoices.unpaid", "dashboard.sections"),
      entry("dashboard", "dashboard.b", "dashboard.sections"),
      entry("dashboard", "dashboard.first", "account.sections"),
      entry("dashboard", "dashboard.second", "account.sections"),
      entry("users", "users.only", "app.header.actions"),
    ];
    function addCountingContribution() {
      const { slot, ...rest } = entry(
        "dashboard",
        "dashboard.counted",
        "counted.slot",
      );
      list.push({
        ...rest,
        get slot() {
          slotReads.count += 1;
          return slot;
        },
      });
    }
    return { clientModuleSlots: list, slotReads, addCountingContribution };
  },
);

vi.mock("@/modules.client.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    {
      key: "users",
      nav: [],
      routePrefixes: ["/users"],
      adminOnly: true,
      multiOrgRoles: ["owner", "admin"],
    },
  ];
  return {
    authClientPlugins: [],
    clientModules: modules,
    clientModuleSlots,
    gatoBranding: {},
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { ClientSlot } from "../client-slot";

const MEMBER: AccessContext = {
  userRole: "user",
  orgRole: "member",
  multiOrg: false,
};

interface Recorded {
  kind: string;
  data: unknown;
}

const recorded: Recorded[] = [];
const onSinkError = vi.fn<(kind: string) => void>();

function installCapturingSink(): void {
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data });
      },
    },
    onSinkError,
  );
}

function installThrowingSink(): void {
  installDevtoolsSink(
    {
      record: () => {
        throw new Error("sink down");
      },
    },
    onSinkError,
  );
}

function slotElement(id: string, fallback?: React.ReactNode) {
  return (
    <ClientSlot
      id={id as never}
      context={{ organizationId: "org-1" } as never}
      viewer={MEMBER}
      fallback={fallback}
    />
  );
}

async function renderedHtml(id: string): Promise<string> {
  const { container, unmount } = render(slotElement(id));
  if (container.innerHTML === "") {
    unmount();
    return "";
  }
  await screen.findAllByTestId("contribution");
  const html = container.innerHTML;
  unmount();
  return html;
}

beforeEach(() => {
  removeDevtoolsSink();
  recorded.length = 0;
  onSinkError.mockReset();
  slotReads.count = 0;
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("ClientSlot probe", () => {
  it("records one slot entry with every contribution rendered, in registry order", async () => {
    installCapturingSink();

    render(slotElement("account.sections"));
    await screen.findAllByTestId("contribution");

    expect(recorded).toStrictEqual([
      {
        kind: "slot",
        data: {
          slot: "account.sections",
          contributions: [
            { id: "dashboard.first", rendered: true, reason: null },
            { id: "dashboard.second", rendered: true, reason: null },
          ],
        },
      },
    ]);
  });

  it("records hidden contributions with their reasons and does not render them", async () => {
    installCapturingSink();

    render(slotElement("dashboard.sections"));
    await screen.findAllByTestId("contribution");

    const data = recorded[0].data as {
      slot: string;
      contributions: { id: string }[];
    };
    expect(recorded).toHaveLength(1);
    expect({
      slot: data.slot,
      contributions: [...data.contributions].sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
    }).toStrictEqual({
      slot: "dashboard.sections",
      contributions: [
        { id: "dashboard.a", rendered: true, reason: null },
        { id: "dashboard.b", rendered: true, reason: null },
        { id: "dashboard.owner-card", rendered: false, reason: "roles" },
        { id: "invoices.unpaid", rendered: false, reason: "module-disabled" },
        { id: "users.card", rendered: false, reason: "not-visible" },
      ],
    });
    expect(
      screen.getAllByTestId("contribution").map((node) => node.textContent),
    ).toEqual(["dashboard.a", "dashboard.b"]);
  });

  it("records once across re-renders of the same mount", async () => {
    installCapturingSink();

    const { rerender } = render(slotElement("account.sections"));
    await screen.findAllByTestId("contribution");
    rerender(slotElement("account.sections"));
    rerender(slotElement("account.sections"));

    expect(recorded).toHaveLength(1);
  });

  it("records again for a new mount", async () => {
    installCapturingSink();

    const first = render(slotElement("account.sections"));
    await screen.findAllByTestId("contribution");
    first.unmount();
    render(slotElement("account.sections"));
    await screen.findAllByTestId("contribution");

    expect(recorded).toHaveLength(2);
  });

  it("records once and renders the fallback when every contribution is hidden", () => {
    installCapturingSink();

    const { container } = render(
      slotElement("app.header.actions", <p>nothing here</p>),
    );

    expect(container.innerHTML).toBe("<p>nothing here</p>");
    expect(recorded).toStrictEqual([
      {
        kind: "slot",
        data: {
          slot: "app.header.actions",
          contributions: [
            { id: "users.only", rendered: false, reason: "not-visible" },
          ],
        },
      },
    ]);
  });

  it("renders identical output with a recording sink, a throwing sink and no sink", async () => {
    const without = await renderedHtml("dashboard.sections");
    installCapturingSink();
    const recording = await renderedHtml("dashboard.sections");
    removeDevtoolsSink();
    installThrowingSink();
    const throwing = await renderedHtml("dashboard.sections");

    expect(without).toBe(
      '<p data-testid="contribution">dashboard.a</p><p data-testid="contribution">dashboard.b</p>',
    );
    expect(recording).toBe(without);
    expect(throwing).toBe(without);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("slot");
  });

  it("does no recording work when no sink is installed", async () => {
    addCountingContribution();
    await renderedHtml("counted.slot");
    const readsWithoutSink = slotReads.count;
    slotReads.count = 0;
    installCapturingSink();
    await renderedHtml("counted.slot");
    const readsWithSink = slotReads.count;

    expect(readsWithoutSink).toBeLessThan(readsWithSink);
  });

  it("emits only the slot entry for a slot with hidden and visible contributions, no permission entries", async () => {
    installCapturingSink();

    render(slotElement("dashboard.sections"));
    await screen.findAllByTestId("contribution");

    expect(recorded.map((entry) => entry.kind)).toEqual(["slot"]);
  });
});
