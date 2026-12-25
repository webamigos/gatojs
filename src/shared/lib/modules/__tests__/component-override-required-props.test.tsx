import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AccessContext } from "@/shared/lib/auth/permissions";

const { overrides } = vi.hoisted(() => ({
  overrides: new Map<string, unknown>(),
}));

vi.mock("@/modules.client.generated", () => ({
  clientComponentOverrides: overrides,
  clientModules: [],
}));

import {
  defineComponentOverride,
  type ComponentOverride,
  type WrapperProps,
} from "../component-overrides";
import { overridable } from "../overridable";

interface ProbeProps {
  total: number;
}

declare module "../component-overrides" {
  interface ComponentHandleMap {
    "users.required-props-probe": ProbeProps;
  }
}

const VIEWER: AccessContext = {
  userRole: "user",
  orgRole: "owner",
  multiOrg: false,
};

function Base({ total }: ProbeProps) {
  return <p>{`Base ${total}`}</p>;
}

function Replacement({ total }: ProbeProps) {
  return <p>{`Replaced ${total}`}</p>;
}

function Wrapper({ Base: Original, total }: WrapperProps<ProbeProps>) {
  return (
    <section>
      <span>Wrapped</span> <Original total={total} />
    </section>
  );
}

const Probe = overridable("users.required-props-probe", Base);

function register(override: ComponentOverride): void {
  overrides.set("users.required-props-probe", {
    ...override,
    source: "src/gato.components.ts",
  });
}

afterEach(() => {
  overrides.clear();
});

describe("a component handle whose props are an interface with a required field", () => {
  it("renders the base with the required prop when nothing overrides it", () => {
    const { container } = render(<Probe total={7} viewer={VIEWER} />);

    expect(container).toHaveTextContent(/^Base 7$/);
  });

  it("passes the required prop to a replacement", async () => {
    register(
      defineComponentOverride("users.required-props-probe", {
        replace: () => Promise.resolve({ default: Replacement }),
      }),
    );

    const { container } = render(<Probe total={7} viewer={VIEWER} />);

    await screen.findByText("Replaced 7");
    expect(container).toHaveTextContent(/^Replaced 7$/);
  });

  it("passes the required prop to a wrapper and through it to the base", async () => {
    register(
      defineComponentOverride("users.required-props-probe", {
        wrap: () => Promise.resolve({ default: Wrapper }),
      }),
    );

    const { container } = render(<Probe total={7} viewer={VIEWER} />);

    await screen.findByText("Base 7");
    expect(container).toHaveTextContent(/^Wrapped Base 7$/);
  });

  it("refuses at compile time a use without the required prop", () => {
    // @ts-expect-error total is required
    const element = <Probe viewer={VIEWER} />;

    expect(element.props).toEqual({ viewer: VIEWER });
  });
});
