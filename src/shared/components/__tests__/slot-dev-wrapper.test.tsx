import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { RegisteredContribution } from "@/shared/lib/modules/slots";

const { registry } = vi.hoisted(() => {
  function Card() {
    return <p data-testid="contribution">card</p>;
  }
  return {
    registry: [
      {
        slot: "dashboard.sections",
        id: "dashboard.a",
        priority: 1,
        roles: undefined,
        component: () => Promise.resolve({ default: Card }),
        module: "dashboard",
        kind: "server",
      },
    ] as unknown as RegisteredContribution[],
  };
});

vi.mock("@/modules.generated", () => ({ moduleSlots: registry }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/modules.client.generated", () => {
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
  ];
  return {
    authClientPlugins: [],
    clientModules: modules,
    clientModuleSlots: registry,
    gatoBranding: {},
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { ClientSlot } from "../client-slot";
import { Slot } from "../slot";

const MEMBER: AccessContext = {
  userRole: "user",
  orgRole: "member",
  multiOrg: false,
};

const AnyClientSlot = ClientSlot as unknown as (props: {
  id: string;
  context: Record<string, unknown>;
  viewer: AccessContext;
}) => React.ReactNode;

async function renderServerSlot() {
  return render(
    <>
      {await Slot({
        id: "dashboard.sections",
        context: { organizationId: "org-1" },
        viewer: MEMBER,
      })}
    </>,
  );
}

function renderClientSlot() {
  return render(
    <AnyClientSlot
      id="dashboard.sections"
      context={{ organizationId: "org-1" }}
      viewer={MEMBER}
    />,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Slot wrapper", () => {
  it("wraps the output in a display contents element in development", async () => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = await renderServerSlot();

    const wrapper = container.querySelector<HTMLElement>(
      '[data-gato-slot="dashboard.sections"]',
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper?.style.display).toBe("contents");
    expect(wrapper?.contains(screen.getByTestId("contribution"))).toBe(true);
  });

  it("adds no wrapper in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const { container } = await renderServerSlot();

    expect(container.querySelector("[data-gato-slot]")).toBeNull();
    expect(container.innerHTML).toBe('<p data-testid="contribution">card</p>');
  });

  it("adds no wrapper under test", async () => {
    vi.stubEnv("NODE_ENV", "test");

    const { container } = await renderServerSlot();

    expect(container.querySelector("[data-gato-slot]")).toBeNull();
  });
});

describe("ClientSlot wrapper", () => {
  it("wraps the output in a display contents element in development", async () => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = renderClientSlot();

    await screen.findByTestId("contribution");
    const wrapper = container.querySelector<HTMLElement>(
      '[data-gato-slot="dashboard.sections"]',
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper?.style.display).toBe("contents");
    expect(wrapper?.contains(screen.getByTestId("contribution"))).toBe(true);
  });

  it("adds no wrapper in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const { container } = renderClientSlot();

    await screen.findByTestId("contribution");
    expect(container.querySelector("[data-gato-slot]")).toBeNull();
    expect(container.innerHTML).toBe('<p data-testid="contribution">card</p>');
  });

  it("adds no wrapper under test", async () => {
    vi.stubEnv("NODE_ENV", "test");

    const { container } = renderClientSlot();

    await screen.findByTestId("contribution");
    expect(container.querySelector("[data-gato-slot]")).toBeNull();
  });
});
