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
  let controller = new AbortController();
  let notify: () => void = () => undefined;

  const publish = (next: SnapshotState) => {
    state = next;
    notify();
  };

  const load = () => {
    const request = controller;
    const fail = () => {
      if (controller === request) {
        publish({ status: "error" });
      }
    };
    fetch(SNAPSHOT_URL, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) {
          fail();
          return;
        }
        publish({
          status: "ready",
          snapshot: (await response.json()) as DevtoolsSnapshot,
        });
      })
      .catch(fail);
  };

  return {
    subscribe(listener: () => void) {
      notify = listener;
      load();
      return () => {
        controller.abort();
        controller = new AbortController();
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
      {module.routePrefixes.length > 0 && (
        <Section title={t("sections.routePrefixes")}>
          <CodeList items={module.routePrefixes} />
        </Section>
      )}
      {module.navIds.length > 0 && (
        <Section title={t("sections.navigation")}>
          <CodeList items={module.navIds} />
        </Section>
      )}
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
      {module.subscribes.length > 0 && (
        <Section title={t("sections.subscribers")}>
          <ul className="space-y-0.5 text-xs">
            {module.subscribes.map((subscriber, index) => (
              <li key={index} className="font-mono">
                {t("subscriberItem", {
                  event: subscriber.event,
                  id: subscriber.id,
                })}
              </li>
            ))}
          </ul>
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
                {permission.grantedBy.length > 0
                  ? t("permissionGrantedItem", {
                      key: permission.key,
                      roles: permission.defaultRoles.join(", "),
                      granted: permission.grantedBy.join(", "),
                    })
                  : t("permissionItem", {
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

function SnapshotView({
  snapshot,
  t,
}: {
  snapshot: DevtoolsSnapshot;
  t: Translate;
}): ReactNode {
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
      {snapshot.organizationRoles.length > 0 && (
        <Section title={t("sections.organizationRoles")}>
          <ul className="space-y-0.5 text-xs">
            {snapshot.organizationRoles.map((role) => (
              <li key={role.name} className="font-mono">
                {t("roleItem", {
                  name: role.name,
                  base: role.base,
                  permissions:
                    role.permissions.length === 0
                      ? t("none")
                      : role.permissions.join(", "),
                })}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

export function ModulesTab(): ReactNode {
  const t = useTranslate("modules");
  const state = useSnapshot();

  switch (state.status) {
    case "loading":
      return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
    case "error":
      return <InlineAlert variant="destructive" title={t("loadError")} />;
    case "ready":
      return <SnapshotView snapshot={state.snapshot} t={t} />;
  }
}
