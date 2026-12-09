import { modules } from "@/modules.data.generated";
import { logger } from "@/shared/lib/logger";
import type {
  ModuleDef,
  ModuleUploadPurpose,
} from "@/shared/lib/modules/define-module";

export const FORBIDDEN_MIME_TYPES: readonly string[] = [
  "image/svg+xml",
  "text/html",
  "application/xhtml+xml",
  "application/xml",
  "text/xml",
];

const NAMESPACE_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;

function collectPurposes(): ModuleUploadPurpose[] {
  const purposes: ModuleUploadPurpose[] = [];
  const seenKeys = new Set<string>();
  const definitions: readonly ModuleDef[] = modules;
  for (const definition of definitions) {
    for (const purpose of definition.uploadPurposes ?? []) {
      if (seenKeys.has(purpose.key)) {
        throw new Error(`Duplicate upload purpose key: ${purpose.key}`);
      }
      const forbidden = purpose.mimeTypes.find((type) =>
        FORBIDDEN_MIME_TYPES.includes(type),
      );
      if (forbidden) {
        throw new Error(
          `Upload purpose ${purpose.key} declares forbidden type ${forbidden}`,
        );
      }
      seenKeys.add(purpose.key);
      purposes.push(purpose);
    }
  }
  return purposes;
}

function assertNoModuleKeyCollision(purposeKey: string): void {
  const definitions: readonly ModuleDef[] = modules;
  if (definitions.some((definition) => definition.key === purposeKey)) {
    throw new Error(
      `Upload purpose key ${purposeKey} collides with module key ${purposeKey}`,
    );
  }
}

function assertNamespaceShape(purposeKey: string): void {
  if (!NAMESPACE_PATTERN.test(purposeKey)) {
    throw new Error(
      `Upload purpose key ${purposeKey} is not a valid storage namespace`,
    );
  }
}

export function validateUploadPurposes(): void {
  for (const purpose of collectPurposes()) {
    assertNoModuleKeyCollision(purpose.key);
    assertNamespaceShape(purpose.key);
  }
}

export function listUploadPurposes(): ModuleUploadPurpose[] {
  const valid: ModuleUploadPurpose[] = [];
  for (const purpose of collectPurposes()) {
    assertNoModuleKeyCollision(purpose.key);
    if (NAMESPACE_PATTERN.test(purpose.key)) {
      valid.push(purpose);
    } else {
      logger.error("Upload purpose skipped: not a valid storage namespace", {
        purposeKey: purpose.key,
      });
    }
  }
  return valid;
}

export function resolveUploadPurpose(key: string): ModuleUploadPurpose | null {
  return listUploadPurposes().find((purpose) => purpose.key === key) ?? null;
}

export function maxUploadBytes(): number {
  return Math.max(...listUploadPurposes().map((purpose) => purpose.maxBytes));
}
