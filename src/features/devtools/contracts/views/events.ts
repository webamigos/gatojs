import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  durationLabel,
  isDataRecord,
  recordOf,
  recordsIn,
  textOf,
  textOrNull,
  type RowBadge,
  type ViewMessage,
} from "./message";

export type EventRowView = {
  title: string;
  badge: RowBadge;
  subtitle: ViewMessage;
};

export type EventSubscriberView = {
  id: string;
  module: string;
  outcome: "ok" | "error" | "queued";
  durationLabel: string;
  error: string | null;
  job: string | null;
};

export function eventSubscribers(entry: DevtoolsEntry): EventSubscriberView[] {
  return recordsIn(recordOf(entry.data).subscribers).map((subscriber) => ({
    id: textOf(subscriber.id),
    module: textOf(subscriber.module),
    outcome: subscriber.outcome as EventSubscriberView["outcome"],
    durationLabel: durationLabel(subscriber.durationMs),
    error: isDataRecord(subscriber.error)
      ? textOrNull(subscriber.error.message)
      : null,
    job: textOrNull(subscriber.job),
  }));
}

function badgeOf(rejected: unknown, failed: number): RowBadge {
  if (rejected !== null && rejected !== undefined) {
    return "rejected";
  }
  return failed > 0 ? "failed" : "ok";
}

export function eventRow(entry: DevtoolsEntry): EventRowView {
  const data = recordOf(entry.data);
  const subscribers = eventSubscribers(entry);
  const failed = subscribers.filter(
    (subscriber) => subscriber.outcome === "error",
  ).length;
  return {
    title: textOf(data.name),
    badge: badgeOf(data.rejected, failed),
    subtitle: {
      key: "events.subscribers",
      values: { total: subscribers.length, failed },
    },
  };
}
