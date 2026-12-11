"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import {
  clampButtonOffset,
  clampPanelHeight,
  defaultPanelHeight,
  maxPanelHeight,
  resizePanel,
  toggleMaximize,
  togglePanel,
  type PanelState,
} from "../contracts/layout";
import { isEditableTarget, matchesShortcut } from "../contracts/shortcut";
import { DEFAULT_SETTINGS } from "../contracts/storage";
import { ConsoleButton } from "./button";
import { createSettingsStore } from "./settings-store";
import { messagesForLocale } from "./messages";
import { ConsolePanel } from "./panel";
import { CORE_TABS } from "./tabs";
import { SettingsTab } from "./tabs/settings-tab";

export type DevConsoleProps = { targetEnv: string; locale: string };

const SETTINGS_TAB_ID = "settings";
const PADDING_VARIABLE = "--gato-devtools-height";

function subscribeToResize(listener: () => void): () => void {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

function useViewportHeight(): number | null {
  return useSyncExternalStore(
    subscribeToResize,
    () => window.innerHeight,
    () => null,
  );
}

function useReservedPageSpace(open: boolean, height: number) {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const previousPadding = document.body.style.paddingBottom;
    document.body.style.paddingBottom = `${height}px`;
    document.documentElement.style.setProperty(PADDING_VARIABLE, `${height}px`);
    return () => {
      document.body.style.paddingBottom = previousPadding;
      document.documentElement.style.removeProperty(PADDING_VARIABLE);
    };
  }, [open, height]);
}

function ConsoleShell() {
  const t = useTranslations("tabs");
  const viewportHeight = useViewportHeight();
  const [store] = useState(createSettingsStore);
  const settings = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const updateSettings = store.update;
  const returnFocus = useRef<HTMLElement | null>(null);
  const previouslyOpen = useRef(settings.open);
  const openedByUser = useRef(false);
  const [buttonHidden, setButtonHidden] = useState(false);

  useEffect(() => {
    if (settings.open && openedByUser.current) {
      document
        .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus();
    }
    openedByUser.current = false;
    if (!settings.open && previouslyOpen.current) {
      const remembered = returnFocus.current;
      returnFocus.current = null;
      const target = remembered?.isConnected
        ? remembered
        : document.querySelector<HTMLElement>("[data-gato-devtools-button]");
      target?.focus();
    }
    previouslyOpen.current = settings.open;
  }, [settings.open]);

  const viewport = viewportHeight ?? 0;
  const restoredHeight = clampPanelHeight(
    settings.height ?? defaultPanelHeight(viewport),
    viewport,
  );
  const panelHeight = settings.maximized
    ? maxPanelHeight(viewport)
    : restoredHeight;
  const panel: PanelState = {
    open: settings.open,
    height: restoredHeight,
    maximized: settings.maximized,
  };

  const applyPanel = (next: PanelState) => {
    updateSettings((current) => ({
      ...current,
      open: next.open,
      height: next.height,
      maximized: next.maximized,
    }));
  };

  const shortcut = settings.shortcut;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (isEditableTarget(target as HTMLElement)) {
        return;
      }
      if (matchesShortcut(event, shortcut)) {
        event.preventDefault();
        const active = document.activeElement;
        openedByUser.current = true;
        returnFocus.current =
          !store.getSnapshot().open && active !== document.body
            ? (active as HTMLElement)
            : null;
        updateSettings((current) => ({ ...current, open: !current.open }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcut, store, updateSettings]);

  useReservedPageSpace(settings.open, panelHeight);

  if (viewportHeight === null) {
    return null;
  }

  const tabs = [
    ...CORE_TABS.map((tab) => ({ id: tab.id, label: t(tab.id) })),
    { id: SETTINGS_TAB_ID, label: t(SETTINGS_TAB_ID) },
  ];
  const activeTab = tabs.some((tab) => tab.id === settings.activeTab)
    ? settings.activeTab
    : DEFAULT_SETTINGS.activeTab;
  const ActiveCoreTab = CORE_TABS.find(
    (tab) => tab.id === activeTab,
  )?.component;

  if (!settings.open) {
    return buttonHidden ? null : (
      <ConsoleButton
        bottom={clampButtonOffset(settings.buttonOffset, viewportHeight)}
        viewportHeight={viewportHeight}
        onOpen={() => {
          openedByUser.current = true;
          applyPanel(togglePanel(panel));
        }}
        onMove={(buttonOffset) =>
          updateSettings((current) => ({ ...current, buttonOffset }))
        }
      />
    );
  }

  return (
    <ConsolePanel
      height={panelHeight}
      viewportHeight={viewportHeight}
      maximized={settings.maximized}
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={(id) =>
        updateSettings((current) => ({ ...current, activeTab: id }))
      }
      onResize={(height) => applyPanel(resizePanel(panel, height))}
      onToggleMaximize={() => applyPanel(toggleMaximize(panel))}
      onClose={() => applyPanel(togglePanel(panel))}
    >
      {ActiveCoreTab === undefined ? (
        <SettingsTab
          shortcut={settings.shortcut}
          thisPageOnly={settings.thisPageOnly}
          buttonHidden={buttonHidden}
          onShortcutChange={(next) =>
            updateSettings((current) => ({ ...current, shortcut: next }))
          }
          onThisPageOnlyChange={(thisPageOnly) =>
            updateSettings((current) => ({ ...current, thisPageOnly }))
          }
          onButtonHiddenChange={setButtonHidden}
        />
      ) : (
        <ActiveCoreTab />
      )}
    </ConsolePanel>
  );
}

function renderDevConsole({ locale }: DevConsoleProps) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messagesForLocale(locale)}
    >
      <ConsoleShell />
    </NextIntlClientProvider>
  );
}

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(renderDevConsole, {
  displayName: "__GATO_DEVTOOLS_CLIENT__",
});
