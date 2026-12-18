import type { ComponentType } from "react";
import type { OrgRole } from "@/shared/lib/auth/roles";

export function textContribution(options: {
  slot: string;
  module: string;
  id: string;
  text: string;
  received?: Record<string, unknown>[];
  roles?: readonly OrgRole[];
}) {
  const Component = (props: Record<string, unknown>) => {
    options.received?.push(props);
    return <p>{options.text}</p>;
  };
  return {
    slot: options.slot,
    id: options.id,
    priority: 100,
    roles: options.roles,
    component: () =>
      Promise.resolve({ default: Component as ComponentType<never> }),
    module: options.module,
    kind: "server",
  };
}

export function throwingContribution(options: {
  slot: string;
  module: string;
  id: string;
}) {
  const Component = (): never => {
    throw new Error("contribution exploded");
  };
  return {
    slot: options.slot,
    id: options.id,
    priority: 50,
    component: () =>
      Promise.resolve({ default: Component as ComponentType<never> }),
    module: options.module,
    kind: "server",
  };
}
