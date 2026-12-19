import type {
  ContextEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import type { GuardState } from "../guard-state.types";
import type { DevtoolsSnapshot } from "../snapshot.types";
import type { Translate } from "./translate";

export type ContextSummary = {
  latest: ContextEntryData | null;
  envPresence: { name: string; present: boolean }[];
  flags: Record<string, boolean>;
};

function latestContext(entries: DevtoolsEntry[]): ContextEntryData | null {
  const contexts = entries.filter((entry) => entry.kind === "context");
  if (contexts.length === 0) {
    return null;
  }
  const newest = contexts.reduce((best, entry) =>
    entry.seq > best.seq ? entry : best,
  );
  return newest.data as ContextEntryData;
}

function uniqueByName<T extends { name: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.name)) {
      return false;
    }
    seen.add(item.name);
    return true;
  });
}

export function contextSummary(
  entries: DevtoolsEntry[],
  snapshot: DevtoolsSnapshot | null,
): ContextSummary {
  return {
    latest: latestContext(entries),
    envPresence: uniqueByName(
      (snapshot?.modules ?? []).flatMap((module) =>
        module.env.map(({ name, present }) => ({ name, present })),
      ),
    ),
    flags: { ...snapshot?.flags },
  };
}

export type GuardRow = { label: string; value: string; tone: "ok" | "warn" };

function suspensionValue(state: GuardState, t: Translate): string {
  if (!state.suspended) {
    return t("guard.notSuspended");
  }
  return state.banExpires === null
    ? t("guard.suspendedNoEnd")
    : t("guard.suspendedUntil", { date: state.banExpires.slice(0, 10) });
}

export function guardRows(state: GuardState, t: Translate): GuardRow[] {
  const rows: GuardRow[] = [
    {
      label: t("guard.suspension"),
      value: suspensionValue(state, t),
      tone: state.suspended ? "warn" : "ok",
    },
    {
      label: t("guard.sessionGate"),
      value: state.sessionGate.authoritative
        ? t("guard.authoritative")
        : t("guard.cookieCache"),
      tone: "ok",
    },
    {
      label: t("guard.path"),
      value: state.sessionGate.path,
      tone: "ok",
    },
    {
      label: t("guard.activeAdmins"),
      value: String(state.activeAdmins),
      tone: state.activeAdmins <= 1 ? "warn" : "ok",
    },
  ];
  if (state.isLastActiveAdmin) {
    rows.push({
      label: t("guard.lastActiveAdmin"),
      value: t("yes"),
      tone: "warn",
    });
  }
  return rows;
}
