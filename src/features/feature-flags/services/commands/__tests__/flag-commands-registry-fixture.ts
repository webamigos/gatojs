import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { aiSummary, pdfExport } from "../../../__tests__/flags-fixture";

type Registry = typeof import("@/server-registry.generated");

interface FlagEvent {
  payload: { key: string; next: string };
}

export const deliveredEvents: unknown[] = [];

export const queue = { refuses: false };

const recordEvent = {
  id: "probe.record-change",
  run: (event: unknown) => {
    deliveredEvents.push(event);
  },
};

const queueJob = {
  id: "probe.queue-change",
  queued: {
    job: "probe.flag-changed",
    payload: ({ payload }: FlagEvent) => {
      if (queue.refuses) {
        throw new Error("the queue refuses the job");
      }
      return { key: payload.key, next: payload.next };
    },
  },
};

const flags = { module: "projects", value: [aiSummary, pdfExport] };

const subscribers = {
  module: "probe",
  value: { "feature-flags.changed": [recordEvent, queueJob] },
};

const jobs = {
  module: "probe",
  value: {
    "probe.flag-changed": {
      scope: "organization",
      payload: z.object({ key: z.string(), next: z.string() }),
      run: () => undefined,
    },
  },
};

// WHY: the event bus loads while the registry loads, so it holds the lists of the registry and not
// of a copy. The bus is built at the first event, after this function.
export function registryWithFlags(original: Registry) {
  (original.moduleFlags as unknown[]).push(flags);
  (original.moduleSubscribers as unknown[]).push(subscribers);
  (original.moduleJobs as unknown[]).push(jobs);
  return { ...original };
}

const MESSAGE_FILES: Record<string, string> = {
  core: "src/app/messages/en.json",
  "feature-flags": "src/features/feature-flags/i18n/en.json",
};

async function englishMessages(namespace: string): Promise<unknown> {
  const messages = JSON.parse(
    await readFile(
      path.join(process.cwd(), MESSAGE_FILES[namespace] ?? ""),
      "utf8",
    ),
  ) as Record<string, unknown>;
  return namespace === "core" ? messages.core : messages;
}

export const englishIntl = {
  getLocale: async () => "en",
  getTranslations: async (namespace: string) => {
    const messages = await englishMessages(namespace);
    const text = (key: string) =>
      key
        .split(".")
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown> | undefined)?.[part],
          messages,
        );
    return Object.assign((key: string) => String(text(key)), {
      has: (key: string) => text(key) !== undefined,
    });
  },
};
