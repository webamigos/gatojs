import { Suspense, lazy, type ComponentType } from "react";
import { moduleDevtoolsTabs } from "@/devtools.generated";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  createDevtoolsTabRegistry,
  entriesForTab,
  type DevtoolsTabDefinition,
  type DevtoolsTabProps,
  type RegisteredDevtoolsTab,
} from "../../contracts/devtools-tabs";
import type { DevtoolsSnapshot } from "../../contracts/snapshot.types";
import { useSnapshot } from "./context/use-snapshot";
import { TabErrorBoundary } from "./tab-error-boundary";

export const MODULE_TABS: readonly RegisteredDevtoolsTab[] =
  createDevtoolsTabRegistry(moduleDevtoolsTabs);

const lazyTabs = new WeakMap<
  DevtoolsTabDefinition["component"],
  ComponentType<DevtoolsTabProps>
>();

function lazyTab(
  load: DevtoolsTabDefinition["component"],
): ComponentType<DevtoolsTabProps> {
  const cached = lazyTabs.get(load);
  if (cached !== undefined) {
    return cached;
  }
  const created = lazy(load);
  lazyTabs.set(load, created);
  return created;
}

export type DevtoolsTabViewProps = {
  tab: RegisteredDevtoolsTab;
  entries: DevtoolsEntry[];
  snapshot: DevtoolsSnapshot | null;
};

function renderDevtoolsTab({ tab, entries, snapshot }: DevtoolsTabViewProps) {
  const Component = lazyTab(tab.component);
  return (
    <TabErrorBoundary>
      <Suspense fallback={null}>
        <Component
          entries={entriesForTab(entries, tab.kinds)}
          snapshot={snapshot}
        />
      </Suspense>
    </TabErrorBoundary>
  );
}

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevtoolsTab = Object.assign(renderDevtoolsTab, {
  displayName: "__GATO_DEVTOOLS_CLIENT__",
});

export function ModuleTabRoute({
  tab,
  entries,
}: {
  tab: RegisteredDevtoolsTab;
  entries: DevtoolsEntry[];
}) {
  const { snapshot } = useSnapshot();
  return <DevtoolsTab tab={tab} entries={entries} snapshot={snapshot} />;
}
