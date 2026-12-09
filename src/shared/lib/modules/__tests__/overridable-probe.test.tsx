import type { ComponentType } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import type { ModuleDef } from "../define-module";

const { overrides } = vi.hoisted(() => ({
  overrides: new Map<string, unknown>(),
}));

vi.mock("@/modules.client.generated", () => {
  const modules: ModuleDef[] = [
    { key: "crm", nav: [], routePrefixes: ["/crm"], roles: ["owner"] },
    { key: "invoices", nav: [], routePrefixes: ["/invoices"] },
  ];
  return {
    clientComponentOverrides: overrides,
    clientModules: modules,
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { overridable } from "../overridable";

interface CardProps {
  label: string;
}

function RawCard(props: CardProps) {
  return <p>{`base ${props.label}`}</p>;
}

const anyOverridable = overridable as unknown as <P extends object>(
  handle: string,
  Base: ComponentType<P>,
) => ComponentType<P & { viewer: AccessContext }>;

const Card = anyOverridable<CardProps>("users.invite-dialog", RawCard);

const MEMBER: AccessContext = {
  userRole: "user",
  orgRole: "member",
  multiOrg: false,
};

function register(
  mode: "replace" | "wrap",
  source: string,
  Component: ComponentType<never>,
) {
  overrides.set("users.invite-dialog", {
    handle: "users.invite-dialog",
    mode,
    source,
    component: () => Promise.resolve({ default: Component }),
  });
}

function Replacement() {
  return <p>replaced</p>;
}

function Wrapper({
  Base,
  label,
}: {
  Base: ComponentType<CardProps>;
  label: string;
}) {
  return (
    <div>
      <Base label={label} />
    </div>
  );
}

function Boom(): never {
  throw new Error("boom");
}

function HostileBoom(): never {
  throw Object.create(null);
}

interface Recorded {
  kind: string;
  data: unknown;
}

const recorded: Recorded[] = [];
const onSinkError = vi.fn<(kind: string) => void>();
let consoleError: MockInstance<typeof console.error>;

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

function overrideEntries(): unknown[] {
  return recorded
    .filter((entry) => entry.kind === "override")
    .map((entry) => entry.data);
}

function outcomes(): string[] {
  return overrideEntries().map((data) => (data as { outcome: string }).outcome);
}

beforeEach(() => {
  overrides.clear();
  removeDevtoolsSink();
  recorded.length = 0;
  onSinkError.mockReset();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  removeDevtoolsSink();
  consoleError.mockRestore();
});

describe("overridable probe", () => {
  it("records applied with the module key of the override source when a replace override renders", async () => {
    register("replace", "invoices", Replacement as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");

    expect(overrideEntries()).toStrictEqual([
      { handle: "users.invite-dialog", source: "invoices", outcome: "applied" },
    ]);
  });

  it("records applied when a wrap override renders", async () => {
    register("wrap", "invoices", Wrapper as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("base a");

    expect(overrideEntries()).toStrictEqual([
      { handle: "users.invite-dialog", source: "invoices", outcome: "applied" },
    ]);
  });

  it("records the config file as the source of a config override", async () => {
    register(
      "replace",
      "src/gato.config.ts",
      Replacement as ComponentType<never>,
    );
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");

    expect(overrideEntries()).toStrictEqual([
      {
        handle: "users.invite-dialog",
        source: "src/gato.config.ts",
        outcome: "applied",
      },
    ]);
  });

  it("records core with a null source when no override is registered", () => {
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);

    expect(screen.getByText("base a")).toBeInTheDocument();
    expect(overrideEntries()).toStrictEqual([
      { handle: "users.invite-dialog", source: null, outcome: "core" },
    ]);
  });

  it("records core when the override belongs to a module the viewer cannot see, and renders the base", () => {
    register("replace", "crm", Replacement as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);

    expect(screen.getByText("base a")).toBeInTheDocument();
    expect(screen.queryByText("replaced")).not.toBeInTheDocument();
    expect(overrideEntries()).toStrictEqual([
      { handle: "users.invite-dialog", source: null, outcome: "core" },
    ]);
  });

  it("records once per mount, not once per render", async () => {
    register("replace", "invoices", Replacement as ComponentType<never>);
    installCapturingSink();

    const { rerender } = render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");
    rerender(<Card label="b" viewer={MEMBER} />);
    rerender(<Card label="c" viewer={MEMBER} />);

    expect(overrideEntries()).toHaveLength(1);
  });

  it("records a throwing override as fallback exactly once and renders the base", async () => {
    register("replace", "invoices", Boom as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("base a");

    expect(
      overrideEntries().filter(
        (data) => (data as { outcome: string }).outcome === "fallback",
      ),
    ).toStrictEqual([
      {
        handle: "users.invite-dialog",
        source: "invoices",
        outcome: "fallback",
      },
    ]);
  });

  it("records no fallback when the override renders", async () => {
    register("replace", "invoices", Replacement as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");

    expect(outcomes()).not.toContain("fallback");
  });

  it("falls back to the base when the override throws a value with no primitive conversion", async () => {
    register("replace", "invoices", HostileBoom as ComponentType<never>);
    installCapturingSink();

    render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("base a");

    expect(outcomes()).toContain("fallback");
  });

  it("renders the same output with a throwing sink as without a sink", async () => {
    register("replace", "invoices", Replacement as ComponentType<never>);
    const without = render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");
    const expected = without.container.innerHTML;
    without.unmount();
    installThrowingSink();

    const throwing = render(<Card label="a" viewer={MEMBER} />);
    await screen.findByText("replaced");

    expect(throwing.container.innerHTML).toBe(expected);
    expect(onSinkError).toHaveBeenCalledTimes(1);
    expect(onSinkError).toHaveBeenCalledWith("override");
  });

  it("still falls back to the base when the sink throws on a failing override", async () => {
    register("replace", "invoices", Boom as ComponentType<never>);
    installThrowingSink();

    render(<Card label="a" viewer={MEMBER} />);

    expect(await screen.findByText("base a")).toBeInTheDocument();
    expect(onSinkError).toHaveBeenCalledTimes(1);
  });
});
