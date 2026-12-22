import { cloneElement, isValidElement, type ReactNode } from "react";
import { Slot } from "@/shared/components/slot";

type AnyProps = { children?: ReactNode; slots?: Record<string, ReactNode> };
type AsyncComponent = (props: never) => Promise<ReactNode>;

export async function resolveSlots(
  node: ReactNode,
  asyncComponents: readonly AsyncComponent[] = [],
): Promise<ReactNode> {
  if (Array.isArray(node)) {
    return Promise.all(
      node.map((child: ReactNode) => resolveSlots(child, asyncComponents)),
    );
  }
  if (!isValidElement<AnyProps>(node)) {
    return node;
  }
  if (node.type === Slot) {
    return resolveSlots(
      await Slot(node.props as Parameters<typeof Slot>[0]),
      asyncComponents,
    );
  }
  const asyncComponent = asyncComponents.find(
    (component) => component === node.type,
  );
  if (asyncComponent !== undefined) {
    return resolveSlots(
      await asyncComponent(node.props as never),
      asyncComponents,
    );
  }
  const { slots, children } = node.props;
  const resolvedSlots =
    slots === undefined
      ? undefined
      : Object.fromEntries(
          await Promise.all(
            Object.entries(slots).map(
              async ([name, value]) =>
                [name, await resolveSlots(value, asyncComponents)] as const,
            ),
          ),
        );
  const resolvedChildren =
    children === undefined
      ? undefined
      : await resolveSlots(children, asyncComponents);
  if (resolvedSlots === undefined && resolvedChildren === undefined) {
    return node;
  }
  return cloneElement(
    node,
    resolvedSlots === undefined ? undefined : { slots: resolvedSlots },
    ...(resolvedChildren === undefined ? [] : [resolvedChildren]),
  );
}
