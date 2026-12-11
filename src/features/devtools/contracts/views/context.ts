import type {
  ContextEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import type { DevtoolsSnapshot } from "../snapshot.types";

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

export function contextSummary(
  entries: DevtoolsEntry[],
  snapshot: DevtoolsSnapshot | null,
): ContextSummary {
  return {
    latest: latestContext(entries),
    envPresence: (snapshot?.modules ?? []).flatMap((module) =>
      module.env.map(({ name, present }) => ({ name, present })),
    ),
    flags: { ...snapshot?.flags },
  };
}
