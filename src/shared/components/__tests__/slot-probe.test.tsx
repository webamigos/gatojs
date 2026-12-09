import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { RegisteredContribution } from "@/shared/lib/modules/slots";

const { moduleSlots, slotReads, countingContribution } = vi.hoisted(() => {
  function text(value: string) {
    return function Text() {
      return <p data-testid="contribution">{value}</p>;
    };
  }
  function entry(
    module: string,
    id: string,
    slot: string,
    options: {
      roles?: string[];
      reject?: unknown;
      render?: ComponentType;
    } = {},
  ) {
    const Component = options.render ?? text(id);
    return {
      slot,
      id,
      priority: 1,
      roles: options.roles,
      component:
        "reject" in options
          ? () => Promise.reject(options.reject)
          : () => Promise.resolve({ default: Component }),
      module,
      kind: "server",
    };
  }
  const slotReads = { count: 0 };
  function countingContribution() {
    const base = entry("dashboard", "dashboard.counted", "counted.slot");
    const { slot, ...rest } = base;
    return {
      ...rest,
      get slot() {
        slotReads.count += 1;
        return slot;
      },
    } as unknown as RegisteredContribution;
  }
  const nullPrototypeReason = Object.create(null);
  return {
    slotReads,
    countingContribution,
    moduleSlots: [
      entry("dashboard", "dashboard.a", "dashboard.sections"),
      entry("users", "users.card", "dashboard.sections"),
      entry("dashboard", "dashboard.owner-card", "dashboard.sections", {
        roles: ["owner"],
      }),
      entry("invoices", "invoices.unpaid", "dashboard.sections"),
      entry("dashboard", "dashboard.fail", "dashboard.sections", {
        reject: new Error("load failed"),
      }),
      entry("dashboard", "dashboard.b", "dashboard.sections"),
      entry("dashboard", "dashboard.first", "account.sections"),
      entry("dashboard", "dashboard.second", "account.sections"),
      entry("users", "users.only", "app.header.actions"),
      entry("dashboard", "dashboard.hostile", "hostile.sections", {
        reject: nullPrototypeReason,
      }),
    ] as unknown as RegisteredContribution[],
  };
});

vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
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
    clientModuleSlots: [],
    gatoBranding: {},
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { Slot } from "../slot";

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

async function renderSlot(
  id: string,
  extra: { fallback?: React.ReactNode } = {},
): Promise<string> {
  const { container } = render(
    <>
      {await Slot({
        id: id as never,
        context: { organizationId: "org-1" } as never,
        viewer: MEMBER,
        ...extra,
      })}
    </>,
  );
  return container.innerHTML;
}

function slotEntries(): unknown[] {
  return recorded.filter((entry) => entry.kind === "slot");
}

function sortedById(data: unknown) {
  const { slot, contributions } = data as {
    slot: string;
    contributions: { id: string }[];
  };
  return {
    slot,
    contributions: [...contributions].sort((a, b) => a.id.localeCompare(b.id)),
  };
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

describe("Slot probe", () => {
  it("records one slot entry with every contribution rendered, in registry order", async () => {
    installCapturingSink();

    await renderSlot("account.sections");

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

  it("records hidden contributions with their reasons and a load failure as load-failed", async () => {
    installCapturingSink();

    await renderSlot("dashboard.sections");

    expect(slotEntries()).toHaveLength(1);
    expect(sortedById(recorded[0].data)).toStrictEqual({
      slot: "dashboard.sections",
      contributions: [
        { id: "dashboard.a", rendered: true, reason: null },
        { id: "dashboard.b", rendered: true, reason: null },
        { id: "dashboard.fail", rendered: false, reason: "load-failed" },
        { id: "dashboard.owner-card", rendered: false, reason: "roles" },
        { id: "invoices.unpaid", rendered: false, reason: "module-disabled" },
        { id: "users.card", rendered: false, reason: "not-visible" },
      ],
    });
  });

  it("does not render a hidden contribution while recording it", async () => {
    installCapturingSink();

    await renderSlot("dashboard.sections");

    expect(
      screen.queryAllByTestId("contribution").map((node) => node.textContent),
    ).toEqual(["dashboard.a", "dashboard.b"]);
  });

  it("renders identical output with a recording sink, a throwing sink and no sink", async () => {
    const without = await renderSlot("dashboard.sections");
    document.body.innerHTML = "";
    installCapturingSink();
    const recording = await renderSlot("dashboard.sections");
    document.body.innerHTML = "";
    removeDevtoolsSink();
    installThrowingSink();
    const throwing = await renderSlot("dashboard.sections");

    expect(recording).toBe(without);
    expect(throwing).toBe(without);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("slot");
  });

  it("records once per render of the slot", async () => {
    installCapturingSink();

    await renderSlot("account.sections");
    await renderSlot("account.sections");

    expect(slotEntries()).toHaveLength(2);
  });

  it("records a slot with no contributions and still renders its fallback", async () => {
    installCapturingSink();

    const html = await renderSlot("nothing.here", {
      fallback: <p>nothing here</p>,
    });

    expect(html).toBe("<p>nothing here</p>");
    expect(recorded).toStrictEqual([
      { kind: "slot", data: { slot: "nothing.here", contributions: [] } },
    ]);
  });

  it("records once and renders the fallback when every contribution is hidden", async () => {
    installCapturingSink();

    const html = await renderSlot("app.header.actions", {
      fallback: <p>nothing here</p>,
    });

    expect(html).toBe("<p>nothing here</p>");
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

  it("records a load failure whose rejection value has no primitive conversion", async () => {
    installCapturingSink();

    const html = await renderSlot("hostile.sections", {
      fallback: <p>fallback</p>,
    });

    expect(html).toBe("<p>fallback</p>");
    expect(recorded).toStrictEqual([
      {
        kind: "slot",
        data: {
          slot: "hostile.sections",
          contributions: [
            { id: "dashboard.hostile", rendered: false, reason: "load-failed" },
          ],
        },
      },
    ]);
  });

  it("records plain copies: changing a recorded entry does not change the next record", async () => {
    installCapturingSink();
    await renderSlot("account.sections");
    const first = recorded[0].data as { contributions: { id: string }[] };
    first.contributions[0].id = "tampered";
    first.contributions.length = 0;

    await renderSlot("account.sections");

    expect(recorded[1].data).toStrictEqual({
      slot: "account.sections",
      contributions: [
        { id: "dashboard.first", rendered: true, reason: null },
        { id: "dashboard.second", rendered: true, reason: null },
      ],
    });
  });

  it("does no recording work when no sink is installed", async () => {
    const contribution = countingContribution();
    moduleSlots.push(contribution);
    await renderSlot("counted.slot");
    const readsWithoutSink = slotReads.count;
    slotReads.count = 0;
    document.body.innerHTML = "";
    installCapturingSink();
    await renderSlot("counted.slot");
    const readsWithSink = slotReads.count;
    moduleSlots.pop();

    expect(readsWithoutSink).toBeLessThan(readsWithSink);
  });

  it("emits only the slot entry for a slot with hidden and visible contributions, no permission entries", async () => {
    installCapturingSink();

    await renderSlot("dashboard.sections");

    expect(recorded.map((entry) => entry.kind)).toEqual(["slot"]);
  });
});
