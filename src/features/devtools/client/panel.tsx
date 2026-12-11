"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  FileIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/lib/utils";
import {
  MIN_PANEL_HEIGHT,
  clampPanelHeight,
  maxPanelHeight,
  nextHeightByKey,
  shouldFadeTabStrip,
} from "../contracts/layout";
import { GatoEye } from "./gato-eye";

// WHY: one below the button, so a toast (sonner, 999999999) covers both.
export const PANEL_Z_INDEX = 999999997;

export type PanelTab = { id: string; label: string };

export type PanelActions = {
  paused: boolean;
  onTogglePause: () => void;
  onClear: () => void;
  thisPageOnly: boolean;
  onToggleThisPageOnly: () => void;
};

export type ConsolePanelProps = {
  actions?: PanelActions;
  height: number;
  viewportHeight: number;
  maximized: boolean;
  tabs: readonly PanelTab[];
  activeTab: string;
  onSelectTab: (id: string) => void;
  onResize: (height: number) => void;
  onToggleMaximize: () => void;
  onClose: () => void;
  children: ReactNode;
};

export function ConsolePanel({
  height,
  viewportHeight,
  maximized,
  tabs,
  activeTab,
  onSelectTab,
  onResize,
  onToggleMaximize,
  onClose,
  actions,
  children,
}: ConsolePanelProps) {
  const t = useTranslations("panel");
  const dragging = useRef(false);
  const tablist = useRef<HTMLDivElement>(null);
  const [fadeEnd, setFadeEnd] = useState(false);

  const measureOverflow = () => {
    const strip = tablist.current;
    if (strip !== null) {
      setFadeEnd(shouldFadeTabStrip(strip));
    }
  };

  useEffect(() => {
    measureOverflow();
    window.addEventListener("resize", measureOverflow);
    return () => window.removeEventListener("resize", measureOverflow);
  }, [tabs.length]);

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
  };

  const continueResize = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) {
      onResize(
        clampPanelHeight(viewportHeight - event.clientY, viewportHeight),
      );
    }
  };

  const endResize = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const resizeByKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      onResize(nextHeightByKey(height, event.key, viewportHeight));
    }
  };

  const closeOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    }
  };

  const toggleLabel = maximized ? t("restore") : t("maximize");
  const ToggleIcon = maximized ? MinimizeIcon : MaximizeIcon;

  return (
    <section
      role="region"
      aria-label={t("label")}
      data-gato-devtools
      onKeyDown={closeOnEscape}
      style={{ height: `${height}px`, zIndex: PANEL_Z_INDEX }}
      className="fixed inset-x-0 bottom-0 flex flex-col border-t border-border bg-popover font-sans text-popover-foreground shadow-[0_-12px_32px_-16px_rgba(13,23,38,0.35)]"
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("resize")}
        aria-valuemin={MIN_PANEL_HEIGHT}
        aria-valuemax={maxPanelHeight(viewportHeight)}
        aria-valuenow={height}
        tabIndex={0}
        onPointerDown={startResize}
        onPointerMove={continueResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={resizeByKey}
        className="group absolute inset-x-0 -top-1.5 flex h-3 cursor-row-resize touch-none items-center justify-center outline-none"
      >
        <span className="h-0.5 w-full bg-transparent transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary group-active:bg-primary" />
      </div>
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border bg-surface-2 pr-2 pl-3">
        <GatoEye variant="brand" className="size-5 shrink-0" />
        <div
          ref={tablist}
          role="tablist"
          data-fade-end={fadeEnd}
          onScroll={measureOverflow}
          aria-label={t("tablist")}
          className="-mb-px flex h-full min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto data-[fade-end=true]:[mask-image:linear-gradient(to_right,#000_calc(100%_-_28px),transparent)] md:data-[fade-end=true]:[mask-image:none]"
        >
          {tabs.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`gato-devtools-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls="gato-devtools-tabpanel"
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelectTab(tab.id)}
                className={cn(
                  "relative shrink-0 cursor-pointer px-3 text-[13px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:bg-muted",
                  selected
                    ? "text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {actions === undefined ? null : (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={actions.paused ? t("resume") : t("pause")}
              title={actions.paused ? t("resume") : t("pause")}
              onClick={actions.onTogglePause}
            >
              {actions.paused ? <PlayIcon /> : <PauseIcon />}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("clear")}
              title={t("clear")}
              onClick={actions.onClear}
            >
              <Trash2Icon />
            </Button>
            <Button
              variant={actions.thisPageOnly ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={t("thisPageOnly")}
              title={t("thisPageOnly")}
              aria-pressed={actions.thisPageOnly}
              onClick={actions.onToggleThisPageOnly}
            >
              <FileIcon />
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={onToggleMaximize}
        >
          <ToggleIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("close")}
          title={t("close")}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>
      <div
        role="tabpanel"
        id="gato-devtools-tabpanel"
        aria-labelledby={`gato-devtools-tab-${activeTab}`}
        className="min-h-0 flex-1 overflow-auto p-4 text-sm"
      >
        {children}
      </div>
    </section>
  );
}
