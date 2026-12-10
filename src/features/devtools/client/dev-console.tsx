"use client";

import { useCallback, useEffect, useState } from "react";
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
import {
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
  type Settings,
} from "../contracts/storage";
import { ConsoleButton } from "./button";
import { messagesForLocale } from "./messages";
import { ConsolePanel } from "./panel";
import { CORE_TABS } from "./tabs";
import { SettingsTab } from "./tabs/settings-tab";

export type DevConsoleProps = { targetEnv: string; locale: string };

const SETTINGS_TAB_ID = "settings";
const PADDING_VARIABLE = "--gato-devtools-height";

function useViewportHeight(): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setHeight(window.innerHeight);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return height;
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
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [buttonHidden, setButtonHidden] = useState(false);

  useEffect(() => {
    // WHY: storage is unreadable on the server, so the first client render
    // must match it; the stored settings are applied right after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(readSettings());
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) {
      writeSettings(settings);
    }
  }, [loaded, settings]);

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

  const applyPanel = useCallback((next: PanelState) => {
    setSettings((current) => ({
      ...current,
      open: next.open,
      height: next.height,
      maximized: next.maximized,
    }));
  }, []);

  const shortcut = settings.shortcut;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        isEditableTarget(target as HTMLElement)
      ) {
        return;
      }
      if (matchesShortcut(event, shortcut)) {
        event.preventDefault();
        setSettings((current) => ({ ...current, open: !current.open }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcut]);

  useReservedPageSpace(settings.open && viewportHeight !== null, panelHeight);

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
        onOpen={() => applyPanel(togglePanel(panel))}
        onMove={(buttonOffset) =>
          setSettings((current) => ({ ...current, buttonOffset }))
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
        setSettings((current) => ({ ...current, activeTab: id }))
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
            setSettings((current) => ({ ...current, shortcut: next }))
          }
          onThisPageOnlyChange={(thisPageOnly) =>
            setSettings((current) => ({ ...current, thisPageOnly }))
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
