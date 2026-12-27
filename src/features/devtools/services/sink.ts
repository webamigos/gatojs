import { isCoreKind } from "@/shared/lib/devtools/kinds";
import type { DevtoolsSink } from "@/shared/lib/devtools/probe";
import { moduleByKey } from "@/shared/lib/auth/permissions";
import { redact } from "@/shared/lib/redaction/redact";
import type { Collector } from "./collector";

export interface Attribution {
  session: string | null;
  page: string | null;
  requestId: string | null;
}

export interface SinkDeps {
  secretValues: () => ReadonlyMap<string, string>;
  attribute: () => Promise<Attribution>;
  sqlParams: () => boolean;
  onUnknownKind: (kind: string) => void;
}

const MAIL_KIND = "devtools.mail";
const MAX_MAIL_HTML_LENGTH = 24_000;

function moduleOfKind(kind: string): string | null {
  const dot = kind.indexOf(".");
  return dot === -1 ? null : kind.slice(0, dot);
}

function isKnownKind(kind: string): boolean {
  const moduleKey = moduleOfKind(kind);
  return moduleKey === null
    ? isCoreKind(kind)
    : moduleByKey(moduleKey) !== null;
}

function commandDuration(data: unknown): number {
  const steps = (data as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(steps)) {
    return 0;
  }
  return steps.reduce(
    (total: number, step: { durationMs?: unknown } | null) =>
      total + (typeof step?.durationMs === "number" ? step.durationMs : 0),
    0,
  );
}

function withoutParams(data: unknown): unknown {
  if (typeof data !== "object" || data === null) {
    return data;
  }
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => key !== "params"),
  );
}

function redactMail(
  data: object,
  secretValues: ReadonlyMap<string, string>,
): unknown {
  const { html, ...rest } = data as { html?: unknown };
  return {
    ...(redact(rest, { secretValues }) as object),
    html: redact(html, { secretValues, maxStringLength: MAX_MAIL_HTML_LENGTH }),
  };
}

function redactEntry(
  kind: string,
  data: unknown,
  secretValues: ReadonlyMap<string, string>,
): unknown {
  return kind === MAIL_KIND && typeof data === "object" && data !== null
    ? redactMail(data, secretValues)
    : redact(data, { secretValues });
}

export function createSink(collector: Collector, deps: SinkDeps): DevtoolsSink {
  const reportedKinds = new Set<string>();
  let previousInsert: Promise<void> = Promise.resolve();

  function rejectKind(kind: string): void {
    if (!reportedKinds.has(kind)) {
      reportedKinds.add(kind);
      deps.onUnknownKind(kind);
    }
  }

  async function resolveAttribution(): Promise<Attribution> {
    try {
      return await deps.attribute();
    } catch {
      return { session: null, page: null, requestId: null };
    }
  }

  return {
    record(kind, data) {
      if (!isKnownKind(kind)) {
        rejectKind(kind);
        return;
      }
      const seq = collector.reserve();
      let safeData: unknown;
      let secretValues: ReadonlyMap<string, string>;
      try {
        secretValues = deps.secretValues();
        const kept =
          kind === "query" && !deps.sqlParams() ? withoutParams(data) : data;
        safeData = redactEntry(kind, kept, secretValues);
      } catch (error) {
        collector.release(seq);
        throw error;
      }
      const attribution = resolveAttribution();
      const before = previousInsert;
      const inserted = (async () => {
        const resolved = await attribution;
        await before;
        const session =
          resolved.session ?? collector.sessionOfRequest(resolved.requestId);
        try {
          collector.insert(seq, {
            session,
            requestId: resolved.requestId,
            page: redact(resolved.page, { secretValues }) as string | null,
            kind,
            module: moduleOfKind(kind),
            durationMs: kind === "command" ? commandDuration(safeData) : null,
            data: safeData,
          });
        } catch (error) {
          collector.release(seq);
          throw error;
        }
      })();
      previousInsert = inserted.catch(() => undefined);
      collector.track(inserted);
    },
  };
}
