"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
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
import { entriesForView } from "../contracts/console-view";
import { trackUnseenSeverity } from "../contracts/entry-store";
import { isPopoutPath, openPopout, popoutUrl } from "../contracts/popout";
import { isEditableTarget, matchesShortcut } from "../contracts/shortcut";
import { DEFAULT_SETTINGS } from "../contracts/storage";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { ConsoleButton } from "./button";
import { clearServerEntries } from "./clear-entries";
import { ConsoleViewContext } from "./console-view-context";
import { devtoolsEntryStore } from "./entry-store-instance";
import { createSettingsStore } from "./settings-store";
import { consoleMessages } from "./messages";
import { ConsolePanel } from "./panel";
import { useDevtoolsStream, useWindowSink } from "./use-console-stream";
import { useNarrowPupil } from "./use-pupil";
import { useStoreSnapshot } from "./use-entries";
import { CORE_TABS } from "./tabs";
import { MODULE_TABS, ModuleTabRoute } from "./tabs/module-tabs";
import { TabErrorBoundary } from "./tabs/tab-error-boundary";
import { SettingsTab } from "./tabs/settings-tab";

export type DevConsoleProps = {
  targetEnv: string;
  locale: string;
  appMessages?: Record<string, unknown>;
};

const POPOUT_POLL_MS = 1000;
const SETTINGS_TAB_ID = "settings";
const PADDING_VARIABLE = "--gato-devtools-height";
const INDICATOR_STYLE_ID = "gato-devtools-next-indicator";
const INDICATOR_CSS = `nextjs-portal { transform: translateY(calc(-1 * var(${PADDING_VARIABLE}))); }`;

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

function useNextIndicatorOffset(open: boolean) {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const style = document.createElement("style");
    style.id = INDICATOR_STYLE_ID;
    style.textContent = INDICATOR_CSS;
    document.head.appendChild(style);
    return () => style.remove();
  }, [open]);
}

function ConsoleShell({ locale }: { locale: string }) {
  const t = useTranslations("tabs");
  const tPopout = useTranslations("popout");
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
  const [focusRequest, setFocusRequest] = useState(0);
  const [buttonHidden, setButtonHidden] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [popup, setPopup] = useState<Window | null>(null);
  const [popoutBlocked, setPopoutBlocked] = useState(false);
  const [frozen, setFrozen] = useState<DevtoolsEntry[] | null>(null);
  const narrowPupil = useNarrowPupil();
  const entrySnapshot = useStoreSnapshot();
  const pathname = usePathname();

  useEffect(() => {
    if (!settings.open && previouslyOpen.current) {
      // WHY: every way of closing the panel passes through this transition,
      // so the seen marker is set in exactly one place.
      setSeenAt(new Date().toISOString());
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
        if (popup !== null) {
          popup.focus();
          return;
        }
        const active = document.activeElement;
        setFocusRequest((count) => count + 1);
        returnFocus.current =
          !store.getSnapshot().open && active !== document.body
            ? (active as HTMLElement)
            : null;
        updateSettings((current) => ({ ...current, open: !current.open }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcut, store, updateSettings, popup]);

  useEffect(() => {
    if (popup === null) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (popup.closed) {
        setPopup(null);
      }
    }, POPOUT_POLL_MS);
    return () => clearInterval(timer);
  }, [popup]);

  const openPopoutWindow = () =>
    openPopout(
      { open: (url, name, features) => window.open(url, name, features) },
      popoutUrl(locale),
    );

  const popOut = () => {
    const result = openPopoutWindow();
    if (result.status === "blocked") {
      setPopoutBlocked(true);
      return;
    }
    setPopoutBlocked(false);
    setPopup(result.window);
    updateSettings((current) => ({ ...current, open: false }));
  };

  const clearEntries = async () => {
    if (await clearServerEntries()) {
      devtoolsEntryStore.clear();
      setFrozen((current) => (current === null ? null : []));
    }
  };
  const togglePause = () =>
    setFrozen((current) =>
      current === null ? devtoolsEntryStore.snapshot().entries : null,
    );
  const view = useMemo(
    () => ({ frozen, thisPageOnly: settings.thisPageOnly }),
    [frozen, settings.thisPageOnly],
  );

  const unseenSeverity = useMemo(() => trackUnseenSeverity(seenAt), [seenAt]);
  const unseen = useMemo(
    () => (settings.open ? null : unseenSeverity(entrySnapshot.entries)),
    [settings.open, unseenSeverity, entrySnapshot.entries],
  );

  useReservedPageSpace(settings.open, panelHeight);
  useNextIndicatorOffset(settings.open);
  useWindowSink();
  useDevtoolsStream();

  if (viewportHeight === null) {
    return null;
  }

  if (!settings.open) {
    return buttonHidden ? null : (
      <ConsoleButton
        bottom={clampButtonOffset(settings.buttonOffset, viewportHeight)}
        viewportHeight={viewportHeight}
        status={unseen}
        narrowPupil={narrowPupil}
        poppedOut={popup !== null}
        onOpen={() => {
          if (popup !== null) {
            popup.focus();
            return;
          }
          setFocusRequest((count) => count + 1);
          applyPanel(togglePanel(panel));
        }}
        onMove={(buttonOffset) =>
          updateSettings((current) => ({ ...current, buttonOffset }))
        }
      />
    );
  }

  const visibleEntries = entriesForView(entrySnapshot.entries, view, {
    pathname: pathname ?? "",
  });
  const tabs = [
    ...CORE_TABS.map((tab) => ({
      id: tab.id,
      label: t(tab.id),
      errorCount: tab.errorCount?.(visibleEntries) ?? 0,
    })),
    ...MODULE_TABS.map((tab) => ({ id: tab.id, label: tab.label })),
    { id: SETTINGS_TAB_ID, label: t(SETTINGS_TAB_ID) },
  ];
  const activeTab = tabs.some((tab) => tab.id === settings.activeTab)
    ? settings.activeTab
    : DEFAULT_SETTINGS.activeTab;
  const ActiveCoreTab = CORE_TABS.find(
    (tab) => tab.id === activeTab,
  )?.component;
  const activeModuleTab = MODULE_TABS.find((tab) => tab.id === activeTab);

  const renderActiveTab = () => {
    if (ActiveCoreTab !== undefined) {
      return (
        <ConsoleViewContext.Provider value={view}>
          <TabErrorBoundary key={activeTab}>
            <ActiveCoreTab />
          </TabErrorBoundary>
        </ConsoleViewContext.Provider>
      );
    }
    if (activeModuleTab !== undefined) {
      return (
        <ConsoleViewContext.Provider value={view}>
          <ModuleTabRoute
            key={activeTab}
            tab={activeModuleTab}
            entries={visibleEntries}
          />
        </ConsoleViewContext.Provider>
      );
    }
    return (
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
    );
  };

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
      focusRequest={focusRequest}
      onPopOut={popOut}
      notice={popoutBlocked ? tPopout("blocked") : undefined}
      actions={{
        paused: frozen !== null,
        onTogglePause: togglePause,
        onClear: () => void clearEntries(),
        thisPageOnly: settings.thisPageOnly,
        onToggleThisPageOnly: () =>
          updateSettings((current) => ({
            ...current,
            thisPageOnly: !current.thisPageOnly,
          })),
      }}
    >
      {renderActiveTab()}
    </ConsolePanel>
  );
}

function DockedConsole({ locale }: { locale: string }) {
  return isPopoutPath(usePathname()) ? null : <ConsoleShell locale={locale} />;
}

function renderDevConsole({ locale, appMessages }: DevConsoleProps) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={consoleMessages(locale, appMessages ?? {})}
    >
      <DockedConsole locale={locale} />
    </NextIntlClientProvider>
  );
}

// WHY: Object.assign is a call the bundler keeps, so the marker survives
// even where NODE_ENV folding removes every use of the component.
export const DevConsole = Object.assign(renderDevConsole, {
  displayName: "__GATO_DEVTOOLS_CLIENT__",
});
