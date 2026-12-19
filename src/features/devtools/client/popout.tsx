"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { DEFAULT_SETTINGS } from "../contracts/storage";
import { POPOUT_CHANNEL, parseChannelMessage } from "../contracts/popout";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import type { DevConsoleProps } from "./dev-console";
import { clearServerEntries } from "./clear-entries";
import { ConsoleViewContext } from "./console-view-context";
import { devtoolsEntryStore } from "./entry-store-instance";
import { consoleMessages } from "./messages";
import { ConsolePanel } from "./panel";
import { createSettingsStore } from "./settings-store";
import { CORE_TABS } from "./tabs";
import { SettingsTab } from "./tabs/settings-tab";
import { TabErrorBoundary } from "./tabs/tab-error-boundary";
import { useDevtoolsStream } from "./use-console-stream";
import { useStoreSnapshot } from "./use-entries";

const SETTINGS_TAB_ID = "settings";
const NO_PAGE_FILTER = false;

const noop = (): void => undefined;
const noSnapshot = (): null => null;

function subscribeToAppTabs(): () => void {
  if (typeof BroadcastChannel === "undefined") {
    return noop;
  }
  const channel = new BroadcastChannel(POPOUT_CHANNEL);
  const onMessage = (event: MessageEvent) => {
    const epoch = devtoolsEntryStore.snapshot().epoch;
    if (epoch === null) {
      return;
    }
    const entry = parseChannelMessage(event.data, epoch);
    if (entry !== null) {
      devtoolsEntryStore.append([entry]);
    }
  };
  channel.addEventListener("message", onMessage);
  return () => {
    channel.removeEventListener("message", onMessage);
    channel.close();
  };
}

function useAppTabChannel() {
  useSyncExternalStore(subscribeToAppTabs, noSnapshot, noSnapshot);
}

function PopoutShell() {
  const t = useTranslations("tabs");
  const [store] = useState(createSettingsStore);
  const settings = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const [frozen, setFrozen] = useState<DevtoolsEntry[] | null>(null);
  const entrySnapshot = useStoreSnapshot();

  useDevtoolsStream();
  useAppTabChannel();

  const view = useMemo(
    () => ({ frozen, thisPageOnly: NO_PAGE_FILTER }),
    [frozen],
  );

  const clearEntries = async () => {
    if (await clearServerEntries()) {
      devtoolsEntryStore.clear();
      setFrozen((current) => (current === null ? null : []));
    }
  };

  const tabs = [
    ...CORE_TABS.map((tab) => ({
      id: tab.id,
      label: t(tab.id),
      errorCount: tab.errorCount?.(entrySnapshot.entries) ?? 0,
    })),
    { id: SETTINGS_TAB_ID, label: t(SETTINGS_TAB_ID) },
  ];
  const activeTab = tabs.some((tab) => tab.id === settings.activeTab)
    ? settings.activeTab
    : DEFAULT_SETTINGS.activeTab;
  const ActiveCoreTab = CORE_TABS.find(
    (tab) => tab.id === activeTab,
  )?.component;

  return (
    <ConsolePanel
      windowed
      height={0}
      viewportHeight={0}
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={(id) =>
        store.update((current) => ({ ...current, activeTab: id }))
      }
      onResize={() => undefined}
      onToggleMaximize={() => undefined}
      onClose={() => undefined}
      actions={{
        paused: frozen !== null,
        onTogglePause: () =>
          setFrozen((current) =>
            current === null ? devtoolsEntryStore.snapshot().entries : null,
          ),
        onClear: () => void clearEntries(),
      }}
    >
      {ActiveCoreTab === undefined ? (
        <SettingsTab
          shortcut={settings.shortcut}
          thisPageOnly={settings.thisPageOnly}
          buttonHidden={false}
          onShortcutChange={(shortcut) =>
            store.update((current) => ({ ...current, shortcut }))
          }
          onThisPageOnlyChange={(thisPageOnly) =>
            store.update((current) => ({ ...current, thisPageOnly }))
          }
          onButtonHiddenChange={() => undefined}
        />
      ) : (
        <ConsoleViewContext.Provider value={view}>
          <TabErrorBoundary key={activeTab}>
            <ActiveCoreTab />
          </TabErrorBoundary>
        </ConsoleViewContext.Provider>
      )}
    </ConsolePanel>
  );
}

function renderDevConsolePopout({ locale, appMessages }: DevConsoleProps) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={consoleMessages(locale, appMessages ?? {})}
    >
      <PopoutShell />
    </NextIntlClientProvider>
  );
}

export const DevConsolePopout = Object.assign(renderDevConsolePopout, {
  displayName: "__GATO_DEVTOOLS_CLIENT_POPOUT__",
});
