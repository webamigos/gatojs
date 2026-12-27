import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import type { ConsoleView } from "../../contracts/console-view";
import { DEFAULT_SETTINGS } from "../../contracts/storage";
import { ConsoleViewContext } from "../console-view-context";
import type { PanelTab } from "../panel";
import { CORE_TABS } from "./index";
import { MODULE_TABS, ModuleTabRoute } from "./module-tabs";
import { TabErrorBoundary } from "./tab-error-boundary";

const SETTINGS_TAB_ID = "settings";

export function useConsoleTabs(): (entries: DevtoolsEntry[]) => PanelTab[] {
  const t = useTranslations("tabs");
  const tApp = useTranslations();
  return (entries) => [
    ...CORE_TABS.map((tab) => ({
      id: tab.id,
      label: t(tab.id),
      errorCount: tab.errorCount?.(entries) ?? 0,
    })),
    ...MODULE_TABS.map(({ id, label, labelKey }) => ({
      id,
      label:
        labelKey !== undefined && tApp.has(labelKey) ? tApp(labelKey) : label,
    })),
    { id: SETTINGS_TAB_ID, label: t(SETTINGS_TAB_ID) },
  ];
}

export function availableTab(tabs: readonly PanelTab[], stored: string) {
  return tabs.some((tab) => tab.id === stored)
    ? stored
    : DEFAULT_SETTINGS.activeTab;
}

export function ActiveTab({
  id,
  view,
  entries,
  settings,
}: {
  id: string;
  view: ConsoleView;
  entries: DevtoolsEntry[];
  settings: ReactNode;
}) {
  const CoreTab = CORE_TABS.find((tab) => tab.id === id)?.component;
  const moduleTab = MODULE_TABS.find((tab) => tab.id === id);
  if (CoreTab !== undefined) {
    return (
      <ConsoleViewContext.Provider value={view}>
        <TabErrorBoundary key={id}>
          <CoreTab />
        </TabErrorBoundary>
      </ConsoleViewContext.Provider>
    );
  }
  if (moduleTab !== undefined) {
    return (
      <ConsoleViewContext.Provider value={view}>
        <ModuleTabRoute key={id} tab={moduleTab} entries={entries} />
      </ConsoleViewContext.Provider>
    );
  }
  return settings;
}
