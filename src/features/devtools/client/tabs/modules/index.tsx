"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { InlineAlert } from "@/components/ui/alert";
import type {
  DevtoolsSnapshot,
  ModuleSnapshot,
} from "../../../contracts/snapshot.types";
import {
  envRows,
  hintRow,
  moduleRow,
  providerBadges,
  snapshotHeader,
} from "../../../contracts/views/modules";
import type { Translate } from "../../../contracts/views/translate";
import { useTranslate } from "../../use-translate";

const SNAPSHOT_URL = "/api/gato/devtools/snapshot";

type SnapshotState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; snapshot: DevtoolsSnapshot };

const LOADING: SnapshotState = { status: "loading" };

function createSnapshotStore() {
  let state: SnapshotState = LOADING;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: SnapshotState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const load = () => {
    const request = new AbortController();
    controller = request;
    publish(LOADING);
    fetch(SNAPSHOT_URL, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("snapshot request failed");
        }
        return (await response.json()) as DevtoolsSnapshot;
      })
      .then((snapshot) => publish({ status: "ready", snapshot }))
      .catch(() => {
        if (controller === request) {
          publish({ status: "error" });
        }
      });
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        load();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          controller?.abort();
          controller = null;
        }
      };
    },
    snapshot: () => state,
  };
}

function useSnapshot(): SnapshotState {
  const [store] = useState(createSnapshotStore);
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </p>
      {children}
    </div>
  );
}

function CodeList({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1">
      {items.map((item) => (
        <li
          key={item}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

function ModuleCard({ module, t }: { module: ModuleSnapshot; t: Translate }) {
  const row = moduleRow(module, t);
  const env = envRows(module.env, t);
  return (
    <li className="space-y-3 rounded-lg border border-border bg-card p-3 text-card-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{row.title}</span>
        <span className="text-xs text-muted-foreground">{row.subtitle}</span>
        {row.badges.map((badge) => (
          <Badge
            key={badge.label}
            variant={badge.tone === "warning" ? "warning" : "secondary"}
          >
            {badge.label}
          </Badge>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("access", { access: module.access })}
      </p>
      {module.commands.length > 0 && (
        <Section title={t("sections.commands")}>
          <CodeList items={module.commands} />
        </Section>
      )}
      {module.events.length > 0 && (
        <Section title={t("sections.events")}>
          <CodeList items={module.events} />
        </Section>
      )}
      {module.slots.length > 0 && (
        <Section title={t("sections.slots")}>
          <ul className="space-y-0.5 text-xs">
            {module.slots.map((slot) => (
              <li key={slot.id} className="font-mono">
                {t("slotItem", {
                  slot: slot.slot,
                  id: slot.id,
                  priority: slot.priority,
                })}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {module.permissions.length > 0 && (
        <Section title={t("sections.permissions")}>
          <ul className="space-y-0.5 text-xs">
            {module.permissions.map((permission) => (
              <li key={permission.key} className="font-mono">
                {t("permissionItem", {
                  key: permission.key,
                  roles: permission.defaultRoles.join(", "),
                })}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {env.length > 0 && (
        <Section title={t("sections.env")}>
          <ul className="space-y-0.5 text-xs">
            {env.map((item) => (
              <li key={item.name} className="flex items-center gap-2">
                <span className="font-mono">{item.name}</span>
                <span className="text-muted-foreground">{item.status}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </li>
  );
}

export function ModulesTab(): ReactNode {
  const t = useTranslate("modules");
  const state = useSnapshot();

  if (state.status === "loading") {
    return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  }
  if (state.status === "error") {
    return <InlineAlert variant="destructive" title={t("loadError")} />;
  }
  const { snapshot } = state;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="space-y-2">
        <p className="font-mono text-xs text-muted-foreground">
          {snapshotHeader(snapshot, t)}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {providerBadges(snapshot.providers, t).map((badge) => (
            <Badge key={badge.label} variant="outline">
              {badge.label}
            </Badge>
          ))}
        </div>
      </div>
      {snapshot.hints.map((hint) => {
        const row = hintRow(hint, t);
        return (
          <InlineAlert key={row.text} variant={row.severity} title={row.text} />
        );
      })}
      <ul className="space-y-3">
        {snapshot.modules.map((module) => (
          <ModuleCard key={module.key} module={module} t={t} />
        ))}
      </ul>
    </div>
  );
}
