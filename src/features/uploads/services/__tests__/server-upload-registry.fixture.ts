import type { AuditEvent } from "@/shared/lib/audit";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { queuedProbeRegistry } from "@/shared/lib/events/__tests__/queued-probe-registry";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { events } from "../../events";

export const audited: AuditEvent[] = [];
export const delivered: AnyDomainEvent[] = [];

export async function recordAudit(event: AuditEvent): Promise<void> {
  audited.push(event);
}

export function forgetAnnouncements(): void {
  audited.length = 0;
  delivered.length = 0;
}

function record(id: string) {
  return {
    id,
    run: async (event: AnyDomainEvent) => {
      delivered.push(event);
    },
  };
}

// WHY: a project may have uploads without the jobs and audit-logs modules, so this registry has
// one audit sink and two plain subscribers that only record.
export function recordingUploadsRegistry() {
  return {
    ...queuedProbeRegistry({
      module: "uploads",
      declared: events,
      subscribedTo: [],
      subjectField: "uploadId",
      auditSinks: [recordAudit],
    }),
    jobRuntimes: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "uploads.created": record("probe.created"),
          "uploads.deleted": record("probe.deleted"),
        },
      },
    ],
  };
}

const TEST_FILES: ModuleDef = {
  key: "test-files",
  nav: [],
  routePrefixes: [],
  uploadPurposes: [
    {
      key: "document",
      mimeTypes: ["application/pdf"],
      maxBytes: 1_048_576,
      visibility: "organization",
    },
    {
      key: "scan",
      mimeTypes: ["application/pdf"],
      maxBytes: 3_145_728,
      visibility: "organization",
    },
    {
      key: "avatar",
      mimeTypes: ["image/png"],
      maxBytes: 1_048_576,
      visibility: "public",
      resizeImage: { maxWidth: 100 },
    },
  ],
};

export function withTestPurposes<T extends { modules: readonly ModuleDef[] }>(
  original: T,
) {
  return { ...original, modules: [...original.modules, TEST_FILES] };
}
