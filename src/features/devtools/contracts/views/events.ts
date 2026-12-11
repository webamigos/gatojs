import type {
  DevtoolsEntry,
  EventEntryData,
} from "@/shared/lib/devtools/kinds";
import type { RowBadge, ViewMessage } from "./message";
import { durationLabel } from "./message";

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
};

function dataOf(entry: DevtoolsEntry): EventEntryData {
  return entry.data as EventEntryData;
}

function badgeOf(data: EventEntryData, failed: number): RowBadge {
  if (data.rejected !== null) {
    return "rejected";
  }
  return failed > 0 ? "failed" : "ok";
}

export function eventRow(entry: DevtoolsEntry): EventRowView {
  const data = dataOf(entry);
  const failed = data.subscribers.filter(
    (subscriber) => subscriber.outcome === "error",
  ).length;
  return {
    title: data.name,
    badge: badgeOf(data, failed),
    subtitle: {
      key: "events.subscribers",
      values: { total: data.subscribers.length, failed },
    },
  };
}

export function eventSubscribers(entry: DevtoolsEntry): EventSubscriberView[] {
  return dataOf(entry).subscribers.map((subscriber) => ({
    id: subscriber.id,
    module: subscriber.module,
    outcome: subscriber.outcome,
    durationLabel: durationLabel(subscriber.durationMs),
    error: subscriber.error?.message ?? null,
  }));
}
