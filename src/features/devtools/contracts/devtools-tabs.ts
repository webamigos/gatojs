import type { ComponentType } from "react";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import type { DevtoolsSnapshot } from "./snapshot.types";

export type DevtoolsTabProps = {
  entries: DevtoolsEntry[];
  snapshot: DevtoolsSnapshot | null;
};

export type DevtoolsTabDefinition = {
  id: string;
  priority: number;
  label: string;
  kinds: readonly string[];
  component: () => Promise<{ default: ComponentType<DevtoolsTabProps> }>;
};

export type RegisteredDevtoolsTab = DevtoolsTabDefinition & { module: string };

export class DevtoolsTabError extends Error {
  name = "DevtoolsTabError";
}

export function defineDevtoolsTab(
  tab: DevtoolsTabDefinition,
): DevtoolsTabDefinition {
  return tab;
}

function problemsOf(
  module: string,
  tabs: readonly DevtoolsTabDefinition[],
  seen: Set<string>,
): string[] {
  const prefix = `${module}.`;
  return tabs.flatMap((tab) => {
    const duplicate = seen.has(tab.id);
    seen.add(tab.id);
    return [
      ...(tab.id.startsWith(prefix)
        ? []
        : [`devtools tab id must start with "${prefix}": ${tab.id}`]),
      ...(duplicate ? [`duplicate devtools tab: ${tab.id}`] : []),
      ...tab.kinds
        .filter((kind) => !kind.startsWith(prefix))
        .map(
          (kind) =>
            `devtools tab ${tab.id} has a kind outside "${prefix}": ${kind}`,
        ),
      ...(tab.kinds.length === 0
        ? [`devtools tab ${tab.id} must list at least one kind`]
        : []),
    ];
  });
}

function compareIds(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

export function createDevtoolsTabRegistry(
  input: readonly { module: string; value: readonly DevtoolsTabDefinition[] }[],
): readonly RegisteredDevtoolsTab[] {
  const seen = new Set<string>();
  const problems = input.flatMap(({ module, value }) =>
    problemsOf(module, value, seen),
  );
  if (problems.length > 0) {
    throw new DevtoolsTabError(problems.join("\n"));
  }
  return input
    .flatMap(({ module, value }) => value.map((tab) => ({ ...tab, module })))
    .sort((a, b) => a.priority - b.priority || compareIds(a.id, b.id));
}

export function entriesForTab(
  entries: DevtoolsEntry[],
  kinds: readonly string[],
): DevtoolsEntry[] {
  return entries.filter((entry) => kinds.includes(entry.kind));
}
